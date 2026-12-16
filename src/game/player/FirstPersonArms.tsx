import { useEffect, useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import { useGLTF } from '@react-three/drei';
import * as THREE from 'three';
import { clone as cloneSkinned } from 'three/examples/jsm/utils/SkeletonUtils.js';
import { CHAR_GLB_PATHS } from '../npc/Character';
import { playerCombat } from '../combat/combat';
import { playerPos } from '../runtime';

const TARGET_HEIGHT = 1.65;

const ARM_BONE_RX =
  /^J_Bip_[LR]_(UpperArm|LowerArm|Hand|Thumb|Index|Middle|Ring|Little)/i;

const FINGER_BONE_RX = /^J_Bip_[LR]_(Thumb|Index|Middle|Ring|Little)[123]/i;

type BoneState = {
  node: THREE.Object3D;
  rest: THREE.Quaternion;
};

function grabBone(root: THREE.Object3D, name: string): BoneState | null {
  const node = root.getObjectByName(name);
  return node ? { node, rest: node.quaternion.clone() } : null;
}

const _eul = new THREE.Euler();
const _qDelta = new THREE.Quaternion();
const _qTarget = new THREE.Quaternion();

function setBoneOffset(
  b: BoneState | null,
  rx: number,
  ry: number,
  rz: number,
  damp: number,
) {
  if (!b) return;
  _eul.set(rx, ry, rz, 'XYZ');
  _qDelta.setFromEuler(_eul);
  _qTarget.copy(b.rest).multiply(_qDelta);
  b.node.quaternion.slerp(_qTarget, damp);
}

/**
 * First-person combat viewmodel built directly from Ren's real 3D GLB model.
 * Keeps only triangles weighted to Ren's left/right arms & hands so there is
 * zero torso/head clipping while preserving Ren's real uniform sleeves & hands.
 */
export function FirstPersonArms() {
  const { scene } = useGLTF(CHAR_GLB_PATHS.ren);
  const rootRef = useRef<THREE.Group>(null);
  const rigRef = useRef<THREE.Group>(null);

  const { cloned, normScale, bones, clonedGeos } = useMemo(() => {
    const clone = cloneSkinned(scene);
    const clonedGeos: THREE.BufferGeometry[] = [];

    clone.updateMatrixWorld(true);
    const bbox = new THREE.Box3().setFromObject(clone);
    const h = bbox.max.y - bbox.min.y;
    const normScale = h > 0.5 && h < 3.0 ? TARGET_HEIGHT / h : 1;

    clone.traverse((obj) => {
      if (!(obj as THREE.Mesh).isMesh) return;
      const mesh = obj as THREE.Mesh;
      mesh.castShadow = false;
      mesh.receiveShadow = false;
      mesh.frustumCulled = false;

      // Hide face & hair completely — only keep arm/hand triangles from Body
      if (/face|hair/i.test(mesh.name)) {
        mesh.visible = false;
        return;
      }

      const skinned = mesh as THREE.SkinnedMesh;
      if (skinned.isSkinnedMesh && skinned.skeleton) {
        const armBoneIndices = new Set<number>();
        skinned.skeleton.bones.forEach((b, idx) => {
          if (ARM_BONE_RX.test(b.name)) armBoneIndices.add(idx);
        });

        const geo = skinned.geometry;
        const skinIdx = geo.attributes.skinIndex;
        const skinWgt = geo.attributes.skinWeight;
        const idxAttr = geo.index;

        if (armBoneIndices.size > 0 && skinIdx && skinWgt && idxAttr) {
          const isArmVert = (vi: number) => {
            let armW = 0;
            if (armBoneIndices.has(skinIdx.getX(vi))) armW += skinWgt.getX(vi);
            if (armBoneIndices.has(skinIdx.getY(vi))) armW += skinWgt.getY(vi);
            if (armBoneIndices.has(skinIdx.getZ(vi))) armW += skinWgt.getZ(vi);
            if (armBoneIndices.has(skinIdx.getW(vi))) armW += skinWgt.getW(vi);
            return armW >= 0.45;
          };

          const src = idxAttr.array;
          const kept: number[] = [];
          for (let i = 0; i < src.length; i += 3) {
            const a = src[i];
            const b = src[i + 1];
            const c = src[i + 2];
            if (isArmVert(a) && isArmVert(b) && isArmVert(c)) {
              kept.push(a, b, c);
            }
          }

          if (kept.length > 0) {
            const filtered = geo.clone();
            filtered.setIndex(kept);
            filtered.computeBoundingSphere();
            skinned.geometry = filtered;
            clonedGeos.push(filtered);
          }
        }
      }
    });

    // Curl all fingers into combat fists once at setup
    clone.traverse((obj) => {
      if (!FINGER_BONE_RX.test(obj.name)) return;
      const isLeft = obj.name.includes('_L_');
      const isThumb = obj.name.includes('Thumb');
      if (isThumb) {
        obj.rotation.y += isLeft ? -0.45 : 0.45;
        obj.rotation.z += isLeft ? 0.35 : -0.35;
      } else {
        obj.rotation.z += isLeft ? 0.95 : -0.95;
      }
    });

    const bones = {
      upperArmL: grabBone(clone, 'J_Bip_L_UpperArm'),
      lowerArmL: grabBone(clone, 'J_Bip_L_LowerArm'),
      handL: grabBone(clone, 'J_Bip_L_Hand'),
      upperArmR: grabBone(clone, 'J_Bip_R_UpperArm'),
      lowerArmR: grabBone(clone, 'J_Bip_R_LowerArm'),
      handR: grabBone(clone, 'J_Bip_R_Hand'),
    };

    return { cloned: clone, normScale, bones, clonedGeos };
  }, [scene]);

  useEffect(() => {
    return () => {
      clonedGeos.forEach((g) => g.dispose());
    };
  }, [clonedGeos]);

  useFrame(({ camera, clock }, dtRaw) => {
    const root = rootRef.current;
    const rig = rigRef.current;
    if (!root || !rig) return;

    const dt = Math.min(dtRaw, 0.05);
    const damp = 1 - Math.exp(-16 * dt);
    const t = clock.elapsedTime;

    root.position.copy(camera.position);
    root.quaternion.copy(camera.quaternion);

    const atk = playerCombat.attack;
    const blk = playerCombat.block;
    const moving = playerPos.speed > 0.4;
    const sway = Math.sin(t * (moving ? 9.5 : 2.3)) * (moving ? 0.016 : 0.005);
    const bob = Math.abs(Math.cos(t * (moving ? 9.5 : 2.3))) * (moving ? 0.014 : 0.004);

    // Base first-person boxing guard pose (VRoid T-pose -> arms raised forward)
    let lUpX = -0.82;
    let lUpY = 0.58;
    let lUpZ = 0.72;
    let lLoX = -0.25;
    let lLoY = 1.25;
    let lLoZ = 0.25;

    let rUpX = -0.86;
    let rUpY = -0.58;
    let rUpZ = -0.72;
    let rLoX = -0.25;
    let rLoY = -1.25;
    let rLoZ = -0.25;

    let rigZ = 0.16;
    let rigY = -1.36 - bob;
    let rigX = sway;

    if (blk) {
      // Tight defensive guard across face
      lUpX = -1.18;
      lUpY = 0.92;
      lUpZ = 0.48;
      lLoY = 1.65;
      rUpX = -1.18;
      rUpY = -0.92;
      rUpZ = -0.48;
      rLoY = -1.65;
      rigY = -1.31;
      rigZ = 0.2;
    } else if (atk) {
      const total = atk.heavy ? 0.82 : 0.44;
      const p = Math.min(1, atk.t / total);
      const thrust = Math.sin(p * Math.PI);
      if (atk.heavy) {
        // Heavy right cross / haymaker
        rUpX = -0.95 - thrust * 0.45;
        rUpY = -0.45 - thrust * 0.65;
        rUpZ = -0.6 + thrust * 0.42;
        rLoY = -1.25 + thrust * 1.05;
        lUpX = -0.7 + thrust * 0.25;
        lUpY = 0.52 - thrust * 0.18;
        rigZ = 0.16 - thrust * 0.08;
      } else {
        // Snappy right jab
        rUpX = -0.92 - thrust * 0.35;
        rUpY = -0.52 - thrust * 0.55;
        rUpZ = -0.65 + thrust * 0.35;
        rLoY = -1.25 + thrust * 0.95;
        rigZ = 0.16 - thrust * 0.05;
      }
    }

    rig.position.x = THREE.MathUtils.lerp(rig.position.x, rigX, damp);
    rig.position.y = THREE.MathUtils.lerp(rig.position.y, rigY, damp);
    rig.position.z = THREE.MathUtils.lerp(rig.position.z, rigZ, damp);

    setBoneOffset(bones.upperArmL, lUpX, lUpY, lUpZ, damp);
    setBoneOffset(bones.lowerArmL, lLoX, lLoY, lLoZ, damp);
    setBoneOffset(bones.handL, 0.1, 0.15, 0.05, damp);

    setBoneOffset(bones.upperArmR, rUpX, rUpY, rUpZ, damp);
    setBoneOffset(bones.lowerArmR, rLoX, rLoY, rLoZ, damp);
    setBoneOffset(bones.handR, 0.1, -0.15, -0.05, damp);
  });

  return (
    <group ref={rootRef}>
      <group ref={rigRef} position={[0, -1.36, 0.16]} rotation={[0, Math.PI, 0]}>
        <group scale={normScale}>
          <primitive object={cloned} />
        </group>
      </group>
    </group>
  );
}
