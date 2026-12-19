import { useEffect, useMemo, useRef } from 'react';
import * as THREE from 'three';
import { useFrame } from '@react-three/fiber';
import { useGLTF } from '@react-three/drei';
import { RigidBody, CuboidCollider } from '@react-three/rapier';
import { registerOccluders } from '../runtime';
import { useGame } from '../../stores/gameStore';
import { useSettings } from '../../stores/settingsStore';
import { resolveQuality, qualityConfig } from '../quality';
import { mobile } from '../mobile';
import { skyStateFor } from '../daynight';
import { WallColliders, Blockers, SchoolSign, isDoorMeshName, type Seg } from './props';

export const CAMPUS_GLB_PATH = '/models/csl_campus_world.glb';

const MAIN_SHELL: Seg[] = [
  { x: -8.8, z: 28, w: 14.4, d: 0.3 },
  { x: 8.8, z: 28, w: 14.4, d: 0.3 },
  { x: -8.5, z: 4, w: 15, d: 0.3 },
  { x: 8.5, z: 4, w: 15, d: 0.3 },
  { x: -16, z: 16, w: 0.3, d: 24.3 },
  { x: 16, z: 16, w: 0.3, d: 24.3 },
  { x: -9.25, z: 21, w: 13.5, d: 0.25 },
  { x: 9.25, z: 21, w: 13.5, d: 0.25 },
  { x: -2, z: 18.5, w: 0.25, d: 5.25 },
  { x: 2, z: 18.5, w: 0.25, d: 5.25 },
  { x: -12.75, z: 14, w: 6.5, d: 0.25 },
  { x: -0.25, z: 14, w: 15.5, d: 0.25 },
  { x: 13, z: 14, w: 6, d: 0.25 },
  { x: -2, z: 9.7, w: 0.25, d: 8.6 },
  { x: 2, z: 9.7, w: 0.25, d: 8.6 },
];

const CANTEEN_WALLS: Seg[] = [
  { x: 22, z: 4.5, w: 0.3, d: 5 },
  { x: 22, z: 11.5, w: 0.3, d: 5 },
  { x: 28, z: 2, w: 12.3, d: 0.3 },
  { x: 28, z: 14, w: 12.3, d: 0.3 },
  { x: 34, z: 8, w: 0.3, d: 12.3 },
];

const WAREHOUSE_WALLS: Seg[] = [
  { x: -26, z: -32.5, w: 0.4, d: 7, h: 5.5 },
  { x: -26, z: -21.5, w: 0.4, d: 7, h: 5.5 },
  { x: -36, z: -36, w: 20.4, d: 0.4, h: 5.5 },
  { x: -36, z: -18, w: 20.4, d: 0.4, h: 5.5 },
  { x: -46, z: -27, w: 0.4, d: 18.4, h: 5.5 },
  { x: -27.3, z: -27, w: 1.8, d: 3.6, h: 4.2 },
];

const LIBRARY_WALLS: Seg[] = [
  { x: 23, z: 17.5, w: 0.3, d: 3.5 },
  { x: 23, z: 22.5, w: 0.3, d: 3.5 },
  { x: 31, z: 16, w: 16.3, d: 0.3 },
  { x: 31, z: 24, w: 16.3, d: 0.3 },
  { x: 39, z: 20, w: 0.3, d: 8.3 },
];

const GEDUNG_B_FLOOR_SHELL: Seg[] = [
  { x: 24, z: -7.8, w: 0.3, d: 11.6 },
  { x: 44, z: -9, w: 0.3, d: 14.3 },
  { x: 34, z: -2, w: 20.6, d: 0.3 },
  { x: 26.5, z: -13.6, w: 5, d: 0.25 },
  { x: 33.2, z: -13.6, w: 5.6, d: 0.25 },
  { x: 36.3, z: -13.6, w: 0.6, d: 0.25 },
  { x: 41, z: -13.6, w: 6, d: 0.25 },
  { x: 36, z: -7.8, w: 0.25, d: 11.6 },
];

const NON_SHADOW_CASTERS = new Set([
  'node_grass',
  'node_grass_field',
  'node_dirt',
  'node_asphalt',
  'node_pavers',
  'node_pavers_dark',
  'node_tile_floor',
  'node_terrazzo',
]);

function gedungBShellAt(y0: number): Seg[] {
  return GEDUNG_B_FLOOR_SHELL.map((s) => ({ ...s, y0: s.y0 ? s.y0 + y0 : y0 }));
}

function GedungBFlightColliders({ x0, z, dir, y0 }: { x0: number; z: number; dir: 1 | -1; y0: number }) {
  const STEP_H = 0.35;
  const STEP_RUN = 0.62;
  const steps = [0, 1, 2, 3, 4];
  return (
    <RigidBody type="fixed" colliders={false} friction={1}>
      {steps.map((i) => {
        const x = x0 + dir * (i + 0.5) * STEP_RUN;
        const h = (i + 1) * STEP_H;
        return <CuboidCollider key={i} args={[STEP_RUN / 2, h / 2, 0.52]} position={[x, y0 + h / 2, z]} />;
      })}
    </RigidBody>
  );
}

// ============================================================================
// Custom GLSL shaders for the sun corona halo and moon surface.
// ============================================================================
const HALO_VERT = /* glsl */ `
varying vec2 vUv;
void main() {
  vUv = uv;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}
`;

const HALO_FRAG = /* glsl */ `
uniform vec3 uColor;
uniform float uOpacity;
varying vec2 vUv;
void main() {
  float d = length(vUv - vec2(0.5)) * 2.0;
  float alpha = pow(max(0.0, 1.0 - d), 3.2) * uOpacity;
  if (alpha < 0.005) discard;
  gl_FragColor = vec4(uColor, alpha);
}
`;

export function SkyAtmosphere() {
  const sunGroupRef = useRef<THREE.Group>(null);
  const moonGroupRef = useRef<THREE.Group>(null);
  const quality = useSettings((s) => s.quality);
  // drei <Sky> (World.tsx) already paints its own sun disc at the sun direction; a second
  // solid sun sphere on top of it shows up as a duplicate sun. Only draw the mesh sun when
  // the Sky shader is off (low quality).
  const skyShaderOn = qualityConfig(quality, mobile.tier).sky;

  const sunHaloUniforms = useMemo(
    () => ({
      uColor: { value: new THREE.Color('#ffdfa0') },
      uOpacity: { value: 0.85 },
    }),
    [],
  );

  const moonHaloUniforms = useMemo(
    () => ({
      uColor: { value: new THREE.Color('#9ec5ff') },
      uOpacity: { value: 0.0 },
    }),
    [],
  );

  useFrame(({ camera }) => {
    const mins = useGame.getState().clock.minutes;
    const st = skyStateFor(mins);
    const nightMix = mins >= 1110 ? Math.min(1, (mins - 1110) / 120) : mins < 360 ? 1 - Math.max(0, (mins - 300) / 60) : 0;

    sunHaloUniforms.uColor.value.setHex(st.sunColor);
    sunHaloUniforms.uOpacity.value = (1 - nightMix) * 0.85;
    moonHaloUniforms.uOpacity.value = nightMix * 0.65;

    if (sunGroupRef.current) {
      // camera-relative: the sky is at infinity, so the sun must not parallax against the
      // <Sky> dome when the player walks away from the world origin (was: double sun).
      sunGroupRef.current.position.set(
        camera.position.x + st.sun[0] * 1.4,
        camera.position.y + Math.max(8, st.sun[1] * 1.4),
        camera.position.z + st.sun[2] * 1.4,
      );
      sunGroupRef.current.lookAt(camera.position);
      sunGroupRef.current.visible = !skyShaderOn && nightMix < 0.98;
    }
    if (moonGroupRef.current) {
      // at night st.sun IS the moon-light direction and <Sky> draws its disc there: converge
      // the moon onto it (w -> 1) instead of the mirrored dusk position (was: double moon).
      const w = THREE.MathUtils.smoothstep(nightMix, 0.3, 0.8);
      const my = Math.max(24, Math.abs(st.sun[1]) * 1.25);
      moonGroupRef.current.position.set(
        camera.position.x + THREE.MathUtils.lerp(-st.sun[0] * 1.3, st.sun[0] * 1.3, w),
        camera.position.y + THREE.MathUtils.lerp(my, Math.max(24, st.sun[1] * 1.25), w),
        camera.position.z + THREE.MathUtils.lerp(-st.sun[2] * 1.3, st.sun[2] * 1.3, w),
      );
      moonGroupRef.current.lookAt(camera.position);
      moonGroupRef.current.visible = !skyShaderOn && nightMix > 0.05;
    }
  });

  return (
    <group name="SkyAtmosphere_Root">
      {/* MATAHARI REALISTIS DENGAN CORONA GLOW */}
      <group ref={sunGroupRef} name="Sky_Sun_Dynamic" position={[65, 50, 45]}>
        <mesh visible={!skyShaderOn}>
          <sphereGeometry args={[3.4, 24, 24]} />
          <meshBasicMaterial color="#fffbeb" fog={false} />
        </mesh>
        <mesh position={[0, 0, -0.5]}>
          <planeGeometry args={[26, 26]} />
          <shaderMaterial
            vertexShader={HALO_VERT}
            fragmentShader={HALO_FRAG}
            uniforms={sunHaloUniforms}
            transparent
            depthWrite={false}
            blending={THREE.AdditiveBlending}
          />
        </mesh>
      </group>

      {/* BULAN REALISTIS DENGAN EARTHSHINE HALO */}
      <group ref={moonGroupRef} name="Sky_Moon_Dynamic" position={[-55, 45, -35]}>
        <mesh>
          <sphereGeometry args={[2.6, 24, 24]} />
          <meshStandardMaterial
            color="#e2e8f0"
            emissive="#93c5fd"
            emissiveIntensity={0.65}
            roughness={0.85}
            fog={false}
          />
        </mesh>
        <mesh position={[0, 0, -0.4]}>
          <planeGeometry args={[18, 18]} />
          <shaderMaterial
            vertexShader={HALO_VERT}
            fragmentShader={HALO_FRAG}
            uniforms={moonHaloUniforms}
            transparent
            depthWrite={false}
            blending={THREE.AdditiveBlending}
          />
        </mesh>
      </group>

    </group>
  );
}

function CampusPhysicsAndSigns() {
  const classDeskX = [-13.2, -10.4, -7.6, -4.8];
  const classDeskZ = [6.3, 8.8, 11.3];
  const gbDeskX = [26.5, 29.0, 31.5, 34.0];
  const gbDeskZ = [-9.6, -7.4, -5.2];
  const canteenTables: [number, number][] = [
    [25.5, 5],
    [25.5, 9],
    [29.5, 7],
  ];
  const treeTrunks: [number, number][] = [
    [-42, 27], [-38, 36], [-30, -10], [-24, 4],
    [-20, 40], [-14, 33], [-12, -14], [-9, 41],
    [14, -10], [17, 30], [20, 27.5], [20.5, 13],
    [21, 40], [26, -20], [41, -21], [44, 1],
  ];
  const hallLockersX = [-12, -7, 7, 12];

  return (
    <group>
      {/* Lantai dasar kampus & pagar pembatas luar */}
      <RigidBody type="fixed" colliders={false} friction={1}>
        <CuboidCollider args={[60, 0.25, 60]} position={[0, -0.25, 8]} />
        <CuboidCollider args={[27, 1.2, 0.3]} position={[-23, 1.2, 46]} />
        <CuboidCollider args={[27, 1.2, 0.3]} position={[37, 1.2, 46]} />
        <CuboidCollider args={[48.5, 2, 0.4]} position={[0, 2, -37.8]} />
        <CuboidCollider args={[0.4, 2, 46]} position={[-47.8, 2, 8]} />
        <CuboidCollider args={[0.4, 2, 46]} position={[47.8, 2, 8]} />
        <CuboidCollider args={[48.5, 2, 0.4]} position={[0, 2, 53.8]} />
        {/* Pelat lantai atas Gedung Utama (Lantai 2) agar ada pijakan penuh */}
        <CuboidCollider args={[16.2, 0.2, 12.2]} position={[0, 3.3, 16]} />
      </RigidBody>

      {/* Kolider Dinding Utama, Kantin, Gudang & Perpustakaan */}
      <WallColliders segs={MAIN_SHELL} defaultH={3.3} />
      <WallColliders segs={CANTEEN_WALLS} defaultH={3.1} />
      <WallColliders segs={WAREHOUSE_WALLS} defaultH={5.5} />
      <WallColliders segs={LIBRARY_WALLS} defaultH={3.2} />

      {/* Kolider Luar Ruangan: Parkiran, Lapangan, Gang Belakang, Pohon & Tiang Bendera */}
      <Blockers
        segs={[
          { x: -43.5, z: 15, w: 2.7, d: 10.5, h: 1.35 },
          { x: -33, z: 6, w: 5.3, d: 0.18, h: 2.05 },
          { x: -33, z: 24, w: 5.3, d: 0.18, h: 2.05 },
          // Parked cars (aligned with visual GLB at z=31.5) & motorbikes (z=37.5 & near Gedung B)
          { x: 29, z: 31.5, w: 1.9, d: 3.8, h: 1.35 },
          { x: 32, z: 31.5, w: 1.9, d: 3.8, h: 1.35 },
          { x: 35, z: 31.5, w: 1.9, d: 3.8, h: 1.35 },
          { x: 38, z: 31.5, w: 1.9, d: 3.8, h: 1.35 },
          { x: 31, z: 37.5, w: 5.0, d: 1.5, h: 1.1 },
          { x: 19.1, z: -2.6, w: 2.2, d: 1.6, h: 1.1 },
          { x: 34, z: 28.5, w: 10.4, d: 2.6, h: 2.2 },
          { x: -20.5, z: 15, w: 2.2, d: 14, h: 1.8 },
          { x: -36, z: -27, w: 20.4, d: 18.4, h: 2.6 },
          { x: -23, z: -22, w: 6.2, d: 2.6, h: 2.6 },
          { x: 6, z: -25.8, w: 18, d: 1, h: 1.4 },
          { x: -3.2, z: -21, w: 1.8, d: 3.6, h: 1.2 },
          { x: 14.5, z: -18, w: 2.4, d: 2.4, h: 1 },
          { x: 7, z: 36, w: 0.55, d: 0.55, h: 3.2 }, // Tiang bendera
          ...treeTrunks.map(([tx, tz]) => ({ x: tx, z: tz, w: 0.65, d: 0.65, h: 2.4 })),
        ]}
      />

      {/* Kolider Interior Gedung Utama & Kantin (per-meja ketat agar lorong bisa dilalui) */}
      <RigidBody type="fixed" colliders={false} friction={1}>
        {classDeskZ.flatMap((z) =>
          classDeskX.map((x) => (
            <CuboidCollider key={`c1d-${x}-${z}`} args={[0.26, 0.36, 0.35]} position={[x, 0.36, z]} />
          )),
        )}
        <CuboidCollider args={[0.27, 0.36, 0.37]} position={[-14.1, 0.36, 12.4]} />
        {/* Loker koridor Gedung Utama */}
        {hallLockersX.map((lx) => (
          <CuboidCollider key={`hlk-${lx}`} args={[1.25, 0.96, 0.26]} position={[lx, 0.96, 21.45]} />
        ))}
        <CuboidCollider args={[1.65, 0.38, 0.72]} position={[8.5, 0.38, 9]} />
        <CuboidCollider args={[0.38, 0.9, 3.0]} position={[15.1, 0.9, 9]} />
        <CuboidCollider args={[0.95, 0.55, 2.65]} position={[32.4, 0.55, 8]} />
        {canteenTables.map(([x, z], i) => (
          <CuboidCollider key={`cnt-${i}`} args={[0.62, 0.38, 0.62]} position={[x, 0.38, z]} />
        ))}
        {/* Kolider Perpustakaan */}
        <CuboidCollider args={[3.8, 1.1, 0.32]} position={[31, 1.1, 16.55]} />
        <CuboidCollider args={[3.8, 1.1, 0.32]} position={[31, 1.1, 23.45]} />
        <CuboidCollider args={[0.32, 1.1, 3.2]} position={[38.45, 1.1, 20]} />
        <CuboidCollider args={[1.25, 0.38, 0.48]} position={[29.5, 0.38, 20]} />
        <CuboidCollider args={[1.25, 0.38, 0.48]} position={[34.2, 0.38, 20]} />
        <CuboidCollider args={[0.6, 0.5, 1.1]} position={[25.2, 0.5, 21.8]} />
      </RigidBody>

      {/* Kolider Gedung B (Lantai 1, Lantai 2, dan Lantai 3 Lengkap dengan Pelat Lantai Utuh) */}
      {[0, 3.5, 7].map((y0, idx) => (
        <group key={`gb-lvl-${idx}`}>
          <WallColliders segs={gedungBShellAt(y0)} defaultH={3.2} />
          <RigidBody type="fixed" colliders={false} friction={1}>
            <CuboidCollider args={[10.2, 0.18, 6.0]} position={[34, y0 - 0.15, -7.8]} />
            <CuboidCollider args={[7.3, 0.18, 1.25]} position={[31.3, y0 - 0.15, -14.8]} />
            <CuboidCollider args={[10.0, 0.65, 0.1]} position={[34, y0 + 0.6, -15.95]} />
            {gbDeskZ.flatMap((z) =>
              gbDeskX.map((x) => (
                <CuboidCollider key={`gbd-${idx}-${x}-${z}`} args={[0.35, 0.36, 0.26]} position={[x, y0 + 0.36, z]} />
              )),
            )}
            <CuboidCollider args={[0.37, 0.36, 0.27]} position={[26, y0 + 0.36, -3.4]} />
            {/* Loker koridor Gedung B */}
            <CuboidCollider args={[1.7, 0.96, 0.22]} position={[26.4, y0 + 0.96, -13.96]} />
            <CuboidCollider args={[1.7, 0.96, 0.22]} position={[32.4, y0 + 0.96, -13.96]} />
            <CuboidCollider args={[1.25, 0.38, 0.48]} position={[40, y0 + 0.38, -7.5]} />
            <CuboidCollider args={[0.38, 0.95, 2.2]} position={[43.3, y0 + 0.95, -8]} />
            <CuboidCollider args={[1.7, 1, 0.3]} position={[40, y0 + 1, -2.45]} />
          </RigidBody>
        </group>
      ))}

      {/* Tangga Switchback Gedung B Lantai 1 -> 2 -> 3 */}
      <GedungBFlightColliders x0={38.6} z={-15.3} dir={1} y0={0} />
      <GedungBFlightColliders x0={41.7} z={-14.25} dir={-1} y0={1.75} />
      <GedungBFlightColliders x0={38.6} z={-15.3} dir={1} y0={3.5} />
      <GedungBFlightColliders x0={41.7} z={-14.25} dir={-1} y0={5.25} />
      <RigidBody type="fixed" colliders={false} friction={1}>
        {[1.75, 5.25].map((top, i) => (
          <CuboidCollider key={`mid-${i}`} args={[1.25, 0.18, 1.25]} position={[42.85, top - 0.15, -14.8]} />
        ))}
      </RigidBody>

      {/* Plang Teks Sekolah */}
      <SchoolSign position={[7, 3.55, 46.25]} text="SMA YUSON" size={0.42} />
      <SchoolSign position={[0, 3.05, 28.22]} text="GEDUNG UTAMA" size={0.32} />
      <SchoolSign position={[21.82, 2.65, 8]} text="KANTIN" size={0.28} color="#8a4b2a" rotY={-Math.PI / 2} />
      <SchoolSign position={[-25.75, 3.2, -27]} text="GUDANG TUA" size={0.26} color="#6b4a3a" rotY={Math.PI / 2} />
      <SchoolSign position={[33.6, 2.2, 8]} text="ROTI · TEH · MI" size={0.2} color="#d8e4f0" rotY={-Math.PI / 2} />
      <SchoolSign position={[22.82, 2.7, 20]} text="PERPUSTAKAAN" size={0.24} color="#31547a" rotY={-Math.PI / 2} />
      <SchoolSign position={[24, 3.05, -15.8]} text="GEDUNG B" size={0.28} rotY={Math.PI} />
    </group>
  );
}

const ROOFTOP_STAIR_MESHES = new Set([
  'node_concrete',
  'node_concrete_dark',
  'node_plaster_warm',
  'node_roof_dark',
  'node_door_navy',
  'node_metal_grey',
]);

function stripRooftopStairTriangles(mesh: THREE.Mesh) {
  const geo = mesh.geometry;
  const pos = geo.attributes.position;
  if (!pos) return;
  const idx = geo.index;
  if (!idx) return;
  const src = idx.array;
  const kept: number[] = [];
  let removed = 0;
  for (let i = 0; i < src.length; i += 3) {
    const a = src[i];
    const b = src[i + 1];
    const c = src[i + 2];
    const cx = (pos.getX(a) + pos.getX(b) + pos.getX(c)) / 3;
    const cy = (pos.getY(a) + pos.getY(b) + pos.getY(c)) / 3;
    const cz = (pos.getZ(a) + pos.getZ(b) + pos.getZ(c)) / 3;
    if (cx >= -4.35 && cx <= 4.35 && cz >= -2.3 && cz <= 3.94 && cy > 0.05) {
      removed++;
    } else {
      kept.push(a, b, c);
    }
  }
  if (removed > 0) {
    const nextGeo = geo.clone();
    nextGeo.setIndex(kept);
    nextGeo.computeBoundingSphere();
    mesh.geometry = nextGeo;
  }
}

function makeMuralTexture(tagTop: string, tagSub: string, accent: string, altAccent: string): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 192;
  const ctx = c.getContext('2d');
  if (ctx) {
    // Peeling plaster backing
    ctx.fillStyle = '#c8c1b4';
    ctx.fillRect(0, 0, c.width, c.height);
    // Grime & weathering blotches
    for (let i = 0; i < 48; i++) {
      const gx = ((i * 73) % 500) + 6;
      const gy = ((i * 41) % 180) + 6;
      const r = 10 + (i % 4) * 9;
      ctx.fillStyle = i % 3 === 0 ? 'rgba(92,74,56,0.22)' : 'rgba(60,55,48,0.16)';
      ctx.beginPath();
      ctx.arc(gx, gy, r, 0, Math.PI * 2);
      ctx.fill();
    }
    // Spray paint splash backdrop
    ctx.fillStyle = accent;
    ctx.globalAlpha = 0.28;
    ctx.fillRect(22, 26, 468, 138);
    ctx.globalAlpha = 1;
    // Diagonal hazard streaks
    ctx.strokeStyle = altAccent;
    ctx.lineWidth = 7;
    for (let x = 28; x < 480; x += 48) {
      ctx.beginPath();
      ctx.moveTo(x, 166);
      ctx.lineTo(x + 22, 138);
      ctx.stroke();
    }
    // Bold spray tag
    ctx.save();
    ctx.translate(256, 92);
    ctx.rotate(-0.045);
    ctx.font = '900 54px Impact, "Arial Black", sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.lineWidth = 8;
    ctx.strokeStyle = '#18181b';
    ctx.strokeText(tagTop, 0, 0);
    ctx.fillStyle = accent;
    ctx.fillText(tagTop, 0, 0);
    ctx.restore();
    // Sub tag
    ctx.font = '700 22px monospace';
    ctx.textAlign = 'center';
    ctx.fillStyle = '#1f2937';
    ctx.fillText(tagSub, 256, 150);
    // Paint drips
    ctx.fillStyle = accent;
    for (let i = 0; i < 14; i++) {
      const dx = 62 + i * 31;
      const dh = 14 + ((i * 19) % 34);
      ctx.fillRect(dx, 108, 4, dh);
    }
    // Peeling plaster chips on edges
    ctx.fillStyle = '#a89f91';
    ctx.fillRect(0, 0, 512, 10);
    ctx.fillRect(0, 182, 512, 10);
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

function OpeningGateRustAndMurals() {
  const { muralLeft, muralRight } = useMemo(() => {
    if (typeof document === 'undefined') return { muralLeft: null, muralRight: null };
    return {
      muralLeft: makeMuralTexture('YUSON // 12', 'WILAYAH UTARA · BIMO CREW', '#dc2626', '#f59e0b'),
      muralRight: makeMuralTexture('NO MERCY', 'TANPA ATURAN · GENG LAMA', '#ea580c', '#111827'),
    };
  }, []);

  useEffect(() => () => {
    muralLeft?.dispose();
    muralRight?.dispose();
  }, [muralLeft, muralRight]);

  // Pagar tembok + besi berkarat kiri (-X: dari pos satpam X=-5.4 ke pilar X=3.6)
  // dan kanan (+X: dari pilar X=10.4 ke X=19.4), menapak penuh di tanah (Y=0) pada Z=45.95.
  const leftPickets = useMemo(() => {
    const xs: number[] = [];
    for (let x = -5.05; x <= -1.25; x += 0.38) xs.push(Number(x.toFixed(2)));
    for (let x = -0.55; x <= 3.25; x += 0.38) xs.push(Number(x.toFixed(2)));
    return xs;
  }, []);
  const rightPickets = useMemo(() => {
    const xs: number[] = [];
    for (let x = 10.75; x <= 14.65; x += 0.38) xs.push(Number(x.toFixed(2)));
    for (let x = 15.35; x <= 19.05; x += 0.38) xs.push(Number(x.toFixed(2)));
    return xs;
  }, []);
  const leafBars = useMemo(() => Array.from({ length: 7 }, (_, i) => 0.2 + i * 0.32), []);
  const pilasters = [-5.4, -0.9, 15.0, 19.4];

  return (
    <group name="Opening_Gate_Rust_And_Murals">
      {/* Tembok pagar beton bawah + teralis besi berkarat menapak di tanah (z = 45.95) */}
      <group position={[0, 0, 45.95]}>
        {/* Tembok bawah sisi kiri (-X: X=-5.4..3.6, panjang 9.0m) */}
        <mesh position={[-0.9, 0.62, 0]} castShadow receiveShadow>
          <boxGeometry args={[9.0, 1.24, 0.56]} />
          <meshStandardMaterial color="#b8b2a6" roughness={0.95} metalness={0.04} />
        </mesh>
        {/* Plint bawah gelap agar menyatu dengan pondasi pilar */}
        <mesh position={[-0.9, 0.18, 0]} receiveShadow>
          <boxGeometry args={[9.04, 0.36, 0.6]} />
          <meshStandardMaterial color="#8c7a6b" roughness={0.96} metalness={0.02} />
        </mesh>
        {/* Topi beton tembok kiri */}
        <mesh position={[-0.9, 1.27, 0]} castShadow receiveShadow>
          <boxGeometry args={[9.12, 0.08, 0.64]} />
          <meshStandardMaterial color="#918b80" roughness={0.92} metalness={0.05} />
        </mesh>

        {/* Tembok bawah sisi kanan (+X: X=10.4..19.4, panjang 9.0m; menutup rapi pagar rendah lama) */}
        <mesh position={[14.9, 0.62, 0]} castShadow receiveShadow>
          <boxGeometry args={[9.0, 1.24, 0.56]} />
          <meshStandardMaterial color="#b8b2a6" roughness={0.95} metalness={0.04} />
        </mesh>
        <mesh position={[14.9, 0.18, 0]} receiveShadow>
          <boxGeometry args={[9.04, 0.36, 0.6]} />
          <meshStandardMaterial color="#8c7a6b" roughness={0.96} metalness={0.02} />
        </mesh>
        <mesh position={[14.9, 1.27, 0]} castShadow receiveShadow>
          <boxGeometry args={[9.12, 0.08, 0.64]} />
          <meshStandardMaterial color="#918b80" roughness={0.92} metalness={0.05} />
        </mesh>

        {/* Tiang/pilaster beton penopang pagar agar kokoh menapak tanah */}
        {pilasters.map((px, i) => (
          <group key={`pilaster-${i}`} position={[px, 0, 0]}>
            <mesh position={[0, 1.22, 0]} castShadow receiveShadow>
              <boxGeometry args={[0.42, 2.44, 0.64]} />
              <meshStandardMaterial color="#9c968b" roughness={0.94} metalness={0.04} />
            </mesh>
            <mesh position={[0, 0.45, 0]} receiveShadow>
              <boxGeometry args={[0.48, 0.9, 0.7]} />
              <meshStandardMaterial color="#877366" roughness={0.96} metalness={0.02} />
            </mesh>
            <mesh position={[0, 2.47, 0]} castShadow>
              <boxGeometry args={[0.5, 0.08, 0.72]} />
              <meshStandardMaterial color="#7d776d" roughness={0.9} metalness={0.05} />
            </mesh>
          </group>
        ))}

        {/* Teralis besi berkarat kiri (tertanam langsung di atas topi tembok Y=1.28..2.32) */}
        {leftPickets.map((x, i) => (
          <mesh key={`lp-${i}`} position={[x, 1.8, 0]} castShadow>
            <boxGeometry args={[0.055, 1.04, 0.055]} />
            <meshStandardMaterial color={i % 3 === 0 ? '#7c3a1d' : '#4a291a'} roughness={0.92} metalness={0.55} />
          </mesh>
        ))}
        <mesh position={[-0.9, 2.22, 0]} castShadow>
          <boxGeometry args={[9.0, 0.07, 0.08]} />
          <meshStandardMaterial color="#6b341b" roughness={0.9} metalness={0.58} />
        </mesh>
        <mesh position={[-0.9, 1.42, 0]} castShadow>
          <boxGeometry args={[9.0, 0.07, 0.08]} />
          <meshStandardMaterial color="#592c17" roughness={0.92} metalness={0.55} />
        </mesh>

        {/* Teralis besi berkarat kanan */}
        {rightPickets.map((x, i) => (
          <mesh key={`rp-${i}`} position={[x, 1.8, 0]} castShadow>
            <boxGeometry args={[0.055, 1.04, 0.055]} />
            <meshStandardMaterial color={i % 3 === 1 ? '#7c3a1d' : '#4a291a'} roughness={0.92} metalness={0.55} />
          </mesh>
        ))}
        <mesh position={[14.9, 2.22, 0]} castShadow>
          <boxGeometry args={[9.0, 0.07, 0.08]} />
          <meshStandardMaterial color="#6b341b" roughness={0.9} metalness={0.58} />
        </mesh>
        <mesh position={[14.9, 1.42, 0]} castShadow>
          <boxGeometry args={[9.0, 0.07, 0.08]} />
          <meshStandardMaterial color="#592c17" roughness={0.92} metalness={0.55} />
        </mesh>

        {/* Daun gerbang besi berkarat kiri (berengsel di sisi dalam pilar X=4.42, terbuka ke dalam) */}
        <group position={[4.42, 0, 0]} rotation={[0, -1.24, 0]}>
          <mesh position={[1.15, 2.32, 0]} castShadow>
            <boxGeometry args={[2.3, 0.085, 0.085]} />
            <meshStandardMaterial color="#6e361c" roughness={0.88} metalness={0.6} />
          </mesh>
          <mesh position={[1.15, 0.24, 0]} castShadow>
            <boxGeometry args={[2.3, 0.085, 0.085]} />
            <meshStandardMaterial color="#5c2d17" roughness={0.9} metalness={0.58} />
          </mesh>
          <mesh position={[1.15, 1.28, 0]} castShadow>
            <boxGeometry args={[2.3, 0.07, 0.07]} />
            <meshStandardMaterial color="#7a3b1e" roughness={0.9} metalness={0.55} />
          </mesh>
          <mesh position={[0.04, 1.28, 0]} castShadow>
            <boxGeometry args={[0.085, 2.16, 0.085]} />
            <meshStandardMaterial color="#592c17" roughness={0.9} metalness={0.58} />
          </mesh>
          <mesh position={[2.26, 1.28, 0]} castShadow>
            <boxGeometry args={[0.085, 2.16, 0.085]} />
            <meshStandardMaterial color="#592c17" roughness={0.9} metalness={0.58} />
          </mesh>
          {leafBars.map((bx, i) => (
            <mesh key={`glb-${i}`} position={[bx, 1.28, 0]} castShadow>
              <boxGeometry args={[0.055, 2.1, 0.055]} />
              <meshStandardMaterial color={i % 2 === 0 ? '#5c2e19' : '#7a3e20'} roughness={0.92} metalness={0.58} />
            </mesh>
          ))}
        </group>

        {/* Daun gerbang besi berkarat kanan (berengsel di sisi dalam pilar X=9.58) */}
        <group position={[9.58, 0, 0]} rotation={[0, 1.24, 0]}>
          <mesh position={[-1.15, 2.32, 0]} castShadow>
            <boxGeometry args={[2.3, 0.085, 0.085]} />
            <meshStandardMaterial color="#6e361c" roughness={0.88} metalness={0.6} />
          </mesh>
          <mesh position={[-1.15, 0.24, 0]} castShadow>
            <boxGeometry args={[2.3, 0.085, 0.085]} />
            <meshStandardMaterial color="#5c2d17" roughness={0.9} metalness={0.58} />
          </mesh>
          <mesh position={[-1.15, 1.28, 0]} castShadow>
            <boxGeometry args={[2.3, 0.07, 0.07]} />
            <meshStandardMaterial color="#7a3b1e" roughness={0.9} metalness={0.55} />
          </mesh>
          <mesh position={[-0.04, 1.28, 0]} castShadow>
            <boxGeometry args={[0.085, 2.16, 0.085]} />
            <meshStandardMaterial color="#592c17" roughness={0.9} metalness={0.58} />
          </mesh>
          <mesh position={[-2.26, 1.28, 0]} castShadow>
            <boxGeometry args={[0.085, 2.16, 0.085]} />
            <meshStandardMaterial color="#592c17" roughness={0.9} metalness={0.58} />
          </mesh>
          {leafBars.map((bx, i) => (
            <mesh key={`grb-${i}`} position={[-bx, 1.28, 0]} castShadow>
              <boxGeometry args={[0.055, 2.1, 0.055]} />
              <meshStandardMaterial color={i % 2 === 1 ? '#5c2e19' : '#7a3e20'} roughness={0.92} metalness={0.58} />
            </mesh>
          ))}
        </group>

        {/* Mural cat semprot geng menempel rata di permukaan luar tembok (menghadap jalan +Z) */}
        {muralLeft && (
          <mesh position={[1.35, 0.78, 0.29]}>
            <planeGeometry args={[3.9, 0.86]} />
            <meshStandardMaterial map={muralLeft} roughness={0.88} metalness={0.05} />
          </mesh>
        )}
        {muralRight && (
          <mesh position={[12.7, 0.78, 0.29]}>
            <planeGeometry args={[3.9, 0.86]} />
            <meshStandardMaterial map={muralRight} roughness={0.88} metalness={0.05} />
          </mesh>
        )}
      </group>
    </group>
  );
}

function ClassroomWindowGlass() {
  const windowZs = [8.0, 12.0];
  return (
    <group name="Classroom_Window_Glass">
      {windowZs.map((wz) => (
        <group key={`cw-${wz}`} position={[-15.82, 1.65, wz]} rotation={[0, Math.PI / 2, 0]}>
          {/* Kusen jendela kelas */}
          <mesh position={[0, 0.84, 0]}>
            <boxGeometry args={[2.3, 0.08, 0.1]} />
            <meshStandardMaterial color="#334155" roughness={0.5} metalness={0.4} />
          </mesh>
          <mesh position={[0, -0.84, 0]}>
            <boxGeometry args={[2.3, 0.08, 0.12]} />
            <meshStandardMaterial color="#334155" roughness={0.5} metalness={0.4} />
          </mesh>
          <mesh position={[-1.12, 0, 0]}>
            <boxGeometry args={[0.08, 1.72, 0.1]} />
            <meshStandardMaterial color="#334155" roughness={0.5} metalness={0.4} />
          </mesh>
          <mesh position={[1.12, 0, 0]}>
            <boxGeometry args={[0.08, 1.72, 0.1]} />
            <meshStandardMaterial color="#334155" roughness={0.5} metalness={0.4} />
          </mesh>
          {/* Mullion tengah */}
          <mesh position={[0, 0, 0.01]}>
            <boxGeometry args={[0.05, 1.64, 0.07]} />
            <meshStandardMaterial color="#475569" roughness={0.45} metalness={0.45} />
          </mesh>
          <mesh position={[0, 0.35, 0.01]}>
            <boxGeometry args={[2.2, 0.04, 0.06]} />
            <meshStandardMaterial color="#475569" roughness={0.45} metalness={0.45} />
          </mesh>
          {/* Kaca jendela reflektif yang terlihat jelas dari dalam kelas */}
          <mesh position={[0, 0, 0]}>
            <planeGeometry args={[2.16, 1.6]} />
            <meshStandardMaterial
              color="#b8d4ee"
              emissive="#1e3a5f"
              emissiveIntensity={0.22}
              roughness={0.08}
              metalness={0.85}
              transparent
              opacity={0.56}
              side={THREE.DoubleSide}
            />
          </mesh>
          {/* Garis kilau refleksi diagonal kaca */}
          <mesh position={[-0.38, 0.12, 0.015]} rotation={[0, 0, -0.45]}>
            <planeGeometry args={[0.18, 1.3]} />
            <meshBasicMaterial color="#e2f1ff" transparent opacity={0.22} depthWrite={false} />
          </mesh>
          <mesh position={[0.45, -0.08, 0.015]} rotation={[0, 0, -0.45]}>
            <planeGeometry args={[0.1, 1.1]} />
            <meshBasicMaterial color="#e2f1ff" transparent opacity={0.18} depthWrite={false} />
          </mesh>
        </group>
      ))}
    </group>
  );
}

function LibraryStudyChairsAndBooks() {
  // Kursi baca di sekitar 3 meja baca perpustakaan GLB ([25.3, 18.6], [25.3, 21.4], [37.0, 21.0])
  // plus buku catatan terbuka di meja [25.3, 18.6] untuk adegan kerja kelompok Ren & Aris.
  const chairs: { x: number; z: number; rotY: number }[] = [
    // Meja baca barat-utara ([25.3, 18.6]) — kursi Aris [24.75, 17.65] & Ren [25.85, 17.65]
    { x: 24.75, z: 17.65, rotY: 0 },
    { x: 25.85, z: 17.65, rotY: 0 },
    { x: 24.75, z: 19.55, rotY: Math.PI },
    { x: 25.85, z: 19.55, rotY: Math.PI },
    // Meja baca barat-selatan ([25.3, 21.4])
    { x: 24.75, z: 20.45, rotY: 0 },
    { x: 25.85, z: 20.45, rotY: 0 },
    { x: 24.75, z: 22.35, rotY: Math.PI },
    { x: 25.85, z: 22.35, rotY: Math.PI },
    // Meja baca timur ([37.0, 21.0])
    { x: 36.05, z: 20.45, rotY: Math.PI / 2 },
    { x: 36.05, z: 21.55, rotY: Math.PI / 2 },
  ];
  return (
    <group>
      {chairs.map((c, i) => (
        <group key={`lib-ch-${i}`} position={[c.x, 0, c.z]} rotation={[0, c.rotY, 0]}>
          {/* Dudukan kursi */}
          <mesh position={[0, 0.44, 0]} castShadow receiveShadow>
            <boxGeometry args={[0.44, 0.05, 0.42]} />
            <meshStandardMaterial color="#d8a878" roughness={0.75} />
          </mesh>
          {/* Sandaran belakang (di sisi -z lokal agar karakter menghadap +z ke meja) */}
          <mesh position={[0, 0.72, -0.19]} castShadow>
            <boxGeometry args={[0.42, 0.34, 0.045]} />
            <meshStandardMaterial color="#c99666" roughness={0.78} />
          </mesh>
          {/* 4 kaki kursi besi */}
          {[
            [-0.18, -0.17],
            [0.18, -0.17],
            [-0.18, 0.17],
            [0.18, 0.17],
          ].map(([lx, lz], j) => (
            <mesh key={j} position={[lx, 0.22, lz]}>
              <boxGeometry args={[0.035, 0.44, 0.035]} />
              <meshStandardMaterial color="#475569" roughness={0.5} metalness={0.55} />
            </mesh>
          ))}
        </group>
      ))}
      {/* Buku terbuka & catatan kerja kelompok di atas meja [25.3, 18.6] (top y = 0.79) */}
      <group position={[25.3, 0.805, 18.42]}>
        <mesh position={[-0.45, 0, 0.04]} rotation={[0, 0.14, 0]} castShadow>
          <boxGeometry args={[0.38, 0.025, 0.27]} />
          <meshStandardMaterial color="#f8fafc" roughness={0.9} />
        </mesh>
        <mesh position={[-0.45, -0.008, 0.04]} rotation={[0, 0.14, 0]}>
          <boxGeometry args={[0.4, 0.014, 0.29]} />
          <meshStandardMaterial color="#2563eb" roughness={0.8} />
        </mesh>
        <mesh position={[0.42, 0, -0.02]} rotation={[0, -0.18, 0]} castShadow>
          <boxGeometry args={[0.36, 0.025, 0.26]} />
          <meshStandardMaterial color="#fefce8" roughness={0.9} />
        </mesh>
        <mesh position={[0.42, -0.008, -0.02]} rotation={[0, -0.18, 0]}>
          <boxGeometry args={[0.38, 0.014, 0.28]} />
          <meshStandardMaterial color="#8b1e24" roughness={0.8} />
        </mesh>
        <mesh position={[0.02, 0.018, 0.16]} rotation={[0, 0.05, 0]} castShadow>
          <boxGeometry args={[0.28, 0.045, 0.2]} />
          <meshStandardMaterial color="#0f766e" roughness={0.75} />
        </mesh>
      </group>
    </group>
  );
}

export function CampusWorld() {
  const meshGroupRef = useRef<THREE.Group>(null);
  const { scene } = useGLTF(CAMPUS_GLB_PATH);
  const quality = useSettings((s) => s.quality);
  const isHigh = resolveQuality(quality, mobile.tier) === 'high';

  const clonedCampus = useMemo(() => {
    const c = scene.clone(true);
    const doorsToRemove: THREE.Object3D[] = [];
    c.traverse((obj) => {
      if ((obj as THREE.Mesh).isMesh) {
        const m = obj as THREE.Mesh;
        if (isDoorMeshName(m.name)) {
          doorsToRemove.push(m);
          return;
        }
        if (ROOFTOP_STAIR_MESHES.has(m.name)) {
          stripRooftopStairTriangles(m);
        }
        m.castShadow = !NON_SHADOW_CASTERS.has(m.name);
        m.receiveShadow = true;
        const mat = m.material as THREE.MeshStandardMaterial;
        if (mat && mat.isMeshStandardMaterial) {
          mat.envMapIntensity = isHigh ? 1.25 : 0.85;
          mat.needsUpdate = true;
        }
      }
    });
    for (const d of doorsToRemove) d.removeFromParent();
    return c;
  }, [scene, isHigh]);

  useEffect(() => {
    const t = setTimeout(() => {
      if (meshGroupRef.current) {
        registerOccluders([meshGroupRef.current]);
      }
    }, 600);
    return () => clearTimeout(t);
  }, []);

  return (
    <group>
      <SkyAtmosphere />
      <group ref={meshGroupRef}>
        <primitive object={clonedCampus} />
      </group>
      <OpeningGateRustAndMurals />
      <ClassroomWindowGlass />
      <LibraryStudyChairsAndBooks />
      <CampusPhysicsAndSigns />
    </group>
  );
}

useGLTF.preload(CAMPUS_GLB_PATH);
