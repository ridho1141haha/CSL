import { Suspense, useEffect, useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { useGame } from '../../stores/gameStore';
import { useStory } from '../../stores/storyStore';
import { useDialogue } from '../../stores/dialogueStore';
import { useSettings } from '../../stores/settingsStore';
import { playerPos, npcPositions, crowdPositions, actorPositions } from '../runtime';
import { mobile } from '../mobile';
import { lowSpecProfile, qualityConfig } from '../quality';
import { dampFacing } from '../systems/facing';
import { resolveWallCollisions, segmentHitsWall, steerAroundWalls } from '../systems/collision';
import { Figure, makeAnim, BOOT_LOW } from './Character';
import { NPCS, AMBIENT_STUDENTS, NPC_BY_ID } from '../../data/npcs';
import { periodFor } from '../systems/time';
import type { HoldKind } from '../../types';

// v0.14.3: crowd/figures are the heaviest draw-call source (each Figure is
// ~30 meshes — 14 students ≈ 420 calls). Weak GPU profile (device tier low
// OR preset RENDAH) gets the halved crowd — see <Npcs> below (live-reactive).

/** Hide radius: NPCs past it sit deep inside fog — invisible anyway. */
function figureHideR(): number {
  return Math.max(45, qualityConfig(useSettings.getState().quality, mobile.tier).fogFar - 25);
}

// Ambient students: light wanderers for crowd life.
// v0.16.0: no longer "non-collidable" — each student registers its live
// position into crowdPositions (consumed by the player collision system)
// and steps AROUND the player instead of walking through them.
function Student({ home, wander, color, seed, outfitTint }: { home: [number, number]; wander: number; color: string; seed: number; outfitTint?: string }) {
  const group = useRef<THREE.Group>(null);
  const anim = useRef(makeAnim());
  const t = useRef(seed * 7.3);
  const pauseRef = useRef(0.6 + (seed % 4) * 0.45);
  const target = useRef({ x: home[0], z: home[1] });
  const key = `s${seed}`;

  // stale-position guard (same contract as ScheduledNpc/StoryActor)
  useEffect(() => () => { delete crowdPositions[key]; }, [key]);

  const pickWanderTarget = (curX: number, curZ: number) => {
    for (let attempt = 0; attempt < 6; attempt++) {
      const ang = t.current * 0.37 + seed * 1.9 + attempt * 1.1;
      const rad = wander * (0.45 + ((seed + attempt) % 3) * 0.22);
      const tx = home[0] + Math.sin(ang) * rad;
      const tz = home[1] + Math.cos(ang * 0.85) * rad * 0.7;
      if (!segmentHitsWall(curX, curZ, tx, tz)) {
        target.current.x = tx;
        target.current.z = tz;
        return;
      }
    }
    target.current.x = home[0];
    target.current.z = home[1];
  };

  useFrame((state, dtRaw) => {
    const dt = Math.min(dtRaw, 0.05);
    const g = group.current;
    if (!g) return;
    // v0.14.3 distance visibility — checked before mode freezes so the flag
    // also settles during cutscenes (story shots stay ≤ ~20 m from the cast,
    // far inside the hide radius; fog masks the pop at ~85-90% fogged).
    const R = figureHideR();
    const c = state.camera.position;
    const cd2 = (g.position.x - c.x) ** 2 + (g.position.z - c.z) ** 2;
    g.visible = cd2 < R * R;
    const game = useGame.getState();
    if (game.mode === 'CINEMATIC') return; // frozen during cutscenes
    t.current += dt;
    const dx = target.current.x - g.position.x;
    const dz = target.current.z - g.position.z;
    const d = Math.hypot(dx, dz);
    // v0.16.0 anti-overlap: never step closer than CHAR_RADIUS+margin to the
    // player — wait instead of walking through them.
    const pdx = g.position.x - playerPos.x;
    const pdz = g.position.z - playerPos.z;
    const pd = Math.hypot(pdx, pdz);
    let desiredSpeed = 0;
    if (pauseRef.current > 0) {
      pauseRef.current -= dt;
    } else if (d < 0.25) {
      pickWanderTarget(g.position.x, g.position.z);
      pauseRef.current = 1.2 + ((seed * 17) % 10) * 0.14;
    } else if (pd < 0.75) {
      desiredSpeed = 0; // too close to the player — hold position
    } else {
      const sp = 0.95;
      const next = steerAroundWalls(
        { x: g.position.x, z: g.position.z },
        target.current,
        sp * dt,
      );
      if (next.blocked) {
        pickWanderTarget(g.position.x, g.position.z);
        pauseRef.current = 0.5;
      } else {
        const safe = resolveWallCollisions({ x: next.x, z: next.z });
        const mvx = safe.x - g.position.x;
        const mvz = safe.z - g.position.z;
        g.position.x = safe.x;
        g.position.z = safe.z;
        if (Math.hypot(mvx, mvz) > 1e-4) {
          g.rotation.y = dampFacing(g.rotation.y, Math.atan2(mvx, mvz), dt);
          desiredSpeed = sp;
        }
      }
    }
    anim.current.speed = THREE.MathUtils.lerp(anim.current.speed, desiredSpeed, 1 - Math.exp(-10 * dt));
    // v0.17.0 perf: mutate the registry entry in place — a fresh {x,z} per
    // student per frame was constant GC churn (audit M1). The unmount cleanup
    // (delete crowdPositions[key]) still works: identity is stable now.
    let reg = crowdPositions[key];
    if (!reg) reg = crowdPositions[key] = { x: 0, z: 0 };
    reg.x = g.position.x;
    reg.z = g.position.z;
  });

  const modelPool = ['npc_female', 'npc_male', 'npc_female2', 'npc_male2'] as const;
  const studentModel = modelPool[seed % modelPool.length];
  return (
    <group ref={group} position={[home[0], 0.03, home[1]]} scale={0.96}>
      {/* v0.14.4: trim — ambient wanderers never get a close-up; on weak boot
          profiles drop their micro-detail meshes (buttons/catchlights/hem) */}
      <Figure anim={anim} color={color} accent="#e5e7eb" trim={BOOT_LOW} outfitTint={outfitTint} modelId={studentModel} />
    </group>
  );
}

const CLASSROOM_SEATS: { pos: [number, number]; color: string; female: boolean }[] = [
  { pos: [-9.48, 6.3], color: '#475569', female: false },
  { pos: [-6.68, 6.3], color: '#64748b', female: true },
  { pos: [-3.88, 6.3], color: '#5b6b7a', female: false },
  { pos: [-9.48, 8.8], color: '#6b7280', female: true },
  { pos: [-6.68, 8.8], color: '#52606d', female: false },
  { pos: [-9.48, 11.3], color: '#64748b', female: false },
  { pos: [-6.68, 11.3], color: '#475569', female: true },
];

function SeatedClassmate({ pos, color, female, idx = 0 }: { pos: [number, number]; color: string; female: boolean; idx?: number }) {
  const anim = useRef(makeAnim());
  anim.current.sit = true;
  anim.current.speed = 0;
  const modelId = female
    ? (idx % 2 === 0 ? 'npc_female' : 'npc_female2')
    : (idx % 2 === 0 ? 'npc_male' : 'npc_male2');
  return (
    <group position={[pos[0], 0.03, pos[1]]} rotation={[0, -Math.PI / 2, 0]} scale={0.95}>
      <Figure anim={anim} color={color} accent="#e5e7eb" trim={BOOT_LOW} modelId={modelId} />
    </group>
  );
}

function ClassroomCrowd({ lowSpec, forceVisible = false }: { lowSpec: boolean; forceVisible?: boolean }) {
  const minutes = useGame((s) => s.clock.minutes);
  const mode = useGame((s) => s.mode);
  const period = periodFor(minutes).id;
  const inClass = forceVisible || mode === 'EXAM' || period === 'class' || period === 'class2' || period === 'class3';
  if (!inClass) return null;
  const seats = lowSpec ? CLASSROOM_SEATS.filter((_, i) => i % 2 === 0) : CLASSROOM_SEATS;
  return (
    <>
      {seats.map((s, i) => (
        <SeatedClassmate key={`cm-${i}`} pos={s.pos} color={s.color} female={s.female} idx={i} />
      ))}
    </>
  );
}

// Scheduled main NPCs. Stand at their period waypoint; glide there on change.
export function Npcs({ hideMain = false }: { hideMain?: boolean }) {
  // v0.17.0: story visibility is DATA (NpcDef.hiddenWhen) — the engine filter
  // is generic. Was: hardcoded `def.id === 'aris' && route === 'neutral' &&
  // chapter >= 4` (Aris mengundurkan diri di akhir bab 3 rute netral).
  const route = useStory((s) => s.route);
  const chapter = useStory((s) => s.chapter);
  const activeNodeId = useDialogue((s) => s.nodeId);
  const keepClassCrowd = activeNodeId === 'n1_1' || activeNodeId === 'ch4_bad_2';
  const nodes = useMemo(
    () =>
      NPCS.filter((def) => {
        const hw = def.hiddenWhen;
        if (!hw) return true;
        if (hw.route !== undefined && hw.route !== route) return true;
        if (hw.chapterMin !== undefined && chapter < hw.chapterMin) return true;
        return false;
      }).map((def) => ({ def })),
    [route, chapter],
  );
  // v0.5.0 mobile tier: halve the ambient crowd on phones (draw-call budget —
  // each figure is ~30 meshes; 14 figures ≈ 420 calls is too much for low GPUs)
  // v0.14.3: preset RENDAH now gets the same treatment — and LIVE (subscribes
  // to quality; tier alone used to give weak laptops the full-fat crowd).
  const quality = useSettings((s) => s.quality);
  const isLowSpec = lowSpecProfile(quality, mobile.tier);
  const ambient = useMemo(
    () =>
      isLowSpec
        ? AMBIENT_STUDENTS.filter((_, i) => i % 2 === 0)
        : AMBIENT_STUDENTS,
    [isLowSpec],
  );

  return (
    <>
      {!hideMain && nodes.map(({ def }) => (
        <Suspense key={def.id} fallback={null}>
          <ScheduledNpc id={def.id} />
        </Suspense>
      ))}
      {(!hideMain || keepClassCrowd) && (
        <Suspense fallback={null}>
          <ClassroomCrowd lowSpec={isLowSpec} forceVisible={keepClassCrowd} />
        </Suspense>
      )}
      {ambient.map((s, i) => (
        <Suspense key={i} fallback={null}>
          <Student home={s.pos} wander={s.wander} color={s.color} seed={i + 1} outfitTint={s.outfitTint} />
        </Suspense>
      ))}
    </>
  );
}

function ScheduledNpc({ id }: { id: string }) {
  const def = NPC_BY_ID[id];
  const group = useRef<THREE.Group>(null);
  const anim = useRef(makeAnim());
  const dest = useRef<[number, number]>(def.schedule.arrive ?? [0, 0]);

  // stale-position guard: when the scheduled NPC unmounts (cinematic hideMain,
  // scene switch) its last written position must not leak into npcPositions —
  // the dialogue camera and acting system would aim at a ghost.
  useEffect(() => () => { delete npcPositions[id]; }, [id]);

  useFrame((state, dtRaw) => {
    const dt = Math.min(dtRaw, 0.05);
    const g = group.current;
    if (!g || !def) return;
    // v0.14.3 distance visibility (same contract as Student above)
    const R = figureHideR();
    const c = state.camera.position;
    const cd2 = (g.position.x - c.x) ** 2 + (g.position.z - c.z) ** 2;
    g.visible = cd2 < R * R;
    const game = useGame.getState();

    // period waypoint
    const period = periodFor(game.clock.minutes).id;
    const wp = def.schedule[period] ?? def.schedule.arrive;
    if (wp && (wp[0] !== dest.current[0] || wp[1] !== dest.current[1])) dest.current = wp;

    if (game.mode === 'CINEMATIC') {
      anim.current.speed = 0;
    } else {
      const dx = dest.current[0] - g.position.x;
      const dz = dest.current[1] - g.position.z;
      const d = Math.hypot(dx, dz);
      // v0.16.0 anti-overlap: hold position instead of gliding through the
      // player when they stand on the waypoint path.
      const pdx = g.position.x - playerPos.x;
      const pdz = g.position.z - playerPos.z;
      const playerTooClose = Math.hypot(pdx, pdz) < 0.7;
      if (d > 0.15 && !playerTooClose) {
        // Never walk through solid walls on cross-building schedule transitions:
        // if straight line crosses a wall, place cleanly at the scheduled waypoint.
        if (segmentHitsWall(g.position.x, g.position.z, dest.current[0], dest.current[1])) {
          const resolved = resolveWallCollisions({ x: dest.current[0], z: dest.current[1] });
          g.position.x = resolved.x;
          g.position.z = resolved.z;
          anim.current.speed = 0;
        } else {
          const sp = 1.4;
          const next = steerAroundWalls(
            { x: g.position.x, z: g.position.z },
            { x: dest.current[0], z: dest.current[1] },
            sp * dt,
          );
          if (next.blocked) {
            const resolved = resolveWallCollisions({ x: dest.current[0], z: dest.current[1] });
            g.position.x = resolved.x;
            g.position.z = resolved.z;
            anim.current.speed = 0;
          } else {
            const safe = resolveWallCollisions({ x: next.x, z: next.z });
            const mvx = safe.x - g.position.x;
            const mvz = safe.z - g.position.z;
            g.position.x = safe.x;
            g.position.z = safe.z;
            if (Math.hypot(mvx, mvz) > 1e-4) {
              g.rotation.y = dampFacing(g.rotation.y, Math.atan2(mvx, mvz), dt);
            }
            anim.current.speed = THREE.MathUtils.lerp(anim.current.speed, sp, 1 - Math.exp(-10 * dt));
          }
        }
        anim.current.sit = false; // berdiri selama berjalan
      } else {
        // v0.12.0: duduk di bangku saat periode kelas (def.sitAt) — menghadap
        // titik sitFace (papan tulis). Blend duduk ditangani Figure.
        const sitting = !!def.sitAt?.includes(period);
        anim.current.sit = sitting;
        if (sitting && def.sitFace) {
          g.rotation.y = dampFacing(
            g.rotation.y,
            Math.atan2(def.sitFace[0] - g.position.x, def.sitFace[1] - g.position.z),
            dt,
          );
        } else {
          // face the player when nearby
          const pdx = playerPos.x - g.position.x;
          const pdz = playerPos.z - g.position.z;
          if (Math.hypot(pdx, pdz) < 3.5) {
            g.rotation.y = dampFacing(g.rotation.y, Math.atan2(pdx, pdz), dt);
          }
        }
        anim.current.speed = THREE.MathUtils.lerp(anim.current.speed, 0, 1 - Math.exp(-10 * dt));
      }
      // v0.17.0 perf: in-place registry write (identity stable, no GC churn)
      let reg = npcPositions[id];
      if (!reg) reg = npcPositions[id] = { x: 0, z: 0 };
      reg.x = g.position.x;
      reg.z = g.position.z;
    }
  });

  const start = def.schedule.arrive ?? [0, 0];
  return (
    <group ref={group} position={[start[0], 0.03, start[1]]} userData={{ npcId: id }}>
      <Figure
        anim={anim}
        color={def.color}
        accent={def.accent}
        scale={def.height / 1.65}
        nameTag={def.name}
        tag={def.role}
        skin={def.skin}
        pants={def.pants}
        skirt={def.skirt}
        hair={def.hair}
        actId={def.id}
      />
    </group>
  );
}

// Cinematic-only extras: bullies (opening) + story actors placed by the director.
// v0.12.0: placements bisa membawa sit/crouch (pose) + hold (prop tangan).
export type StoryPlacement = {
  id: string; x: number; z: number; color: string; faceTo?: [number, number];
  sit?: boolean; crouch?: boolean; hold?: HoldKind;
};
export function StoryActors({ placements }: { placements: StoryPlacement[] }) {
  return (
    <>
      {placements.map((p, i) => (
        <Suspense key={`${p.id}-${i}`} fallback={null}>
          <StoryActor {...p} />
        </Suspense>
      ))}
    </>
  );
}

function StoryActor({ id, x, z, color, faceTo, sit, crouch, hold }: StoryPlacement) {
  const group = useRef<THREE.Group>(null);
  const anim = useRef(makeAnim());
  // stale-position guard (v0.14.1, mirrors ScheduledNpc): when a story actor
  // unmounts (scene change / next node without this actor) its last written
  // position must not linger in actorPositions — a ghost from an older scene
  // used to be picked up as a camera/acting target for unrelated scenes.
  useEffect(() => () => { delete actorPositions[id]; }, [id]);
  useFrame(() => {
    const g = group.current;
    if (!g) return;
    if (faceTo) g.rotation.y = Math.atan2(faceTo[0] - g.position.x, faceTo[1] - g.position.z);
    // pose + prop cerita per frame (blend halus dilakukan di Figure)
    anim.current.sit = !!sit;
    anim.current.crouch = !!crouch;
    // expose the placement to the dialogue camera + acting system
    // (v0.17.0 perf: in-place write — see the Student note above)
    let areg = actorPositions[id];
    if (!areg) areg = actorPositions[id] = { x: 0, z: 0 };
    areg.x = g.position.x;
    areg.z = g.position.z;
  });
  return (
    <group ref={group} position={[x, 0.03, z]} scale={0.98}>
      <Figure anim={anim} color={color} accent="#94a3b8" actId={id} hold={hold} />
    </group>
  );
}
