import { describe, it, expect, beforeEach } from 'vitest';
import {
  resolveWallCollisions,
  segmentHitsWall,
  steerAroundWalls,
} from '../game/systems/collision';
import { stepOutOfCombatRegen, OUT_OF_COMBAT_REGEN_SEC } from '../game/systems/regen';
import { useCombat, activeWaveIndices, isBimoEnemy } from '../stores/combatStore';
import { CAM_BY_NODE, OPENING_ACTORS, REN_STAGING, SCENE_ACTORS } from '../data/chapters';
import { CAMERA_POSES, ZONE_BY_ID } from '../data/world';
import { isDoorMeshName } from '../game/world/props';
import {
  GAMEPLAY_FOV,
  resolveCinematicProfile,
  computeCinematicOffset,
} from '../game/camera/cinematic';

describe('NPC wall collision (anti tembus tembok)', () => {
  it('resolveWallCollisions pushes NPC out of main north wall z=4', () => {
    const res = resolveWallCollisions({ x: -8.5, z: 4.0 });
    expect(res.hit).toBe(true);
    expect(Math.abs(res.z - 4.0)).toBeGreaterThanOrEqual(0.5);
  });

  it('segmentHitsWall detects path crossing classroom wall', () => {
    // From inside classroom (-8, 10) straight north to outside (-8, 1) crosses z=4 wall
    expect(segmentHitsWall(-8, 10, -8, 1)).toBe(true);
    // Open courtyard walk has clear line of sight
    expect(segmentHitsWall(5, 34, 12, 34)).toBe(false);
  });

  it('steerAroundWalls never penetrates wall when moving straight into it', () => {
    let pos = { x: -8, z: 5.0 };
    for (let i = 0; i < 40; i++) {
      const next = steerAroundWalls(pos, { x: -8, z: 1.0 }, 0.15);
      pos = { x: next.x, z: next.z };
    }
    expect(pos.z).toBeGreaterThan(4.15);
  });
});

describe('Out-of-combat 15s full HP regen', () => {
  it('restores HP to full after 15 seconds continuously out of combat', () => {
    let timer = 0;
    let restored = false;
    for (let i = 0; i < 14; i++) {
      const r = stepOutOfCombatRegen(timer, 1, false, 45, 100);
      timer = r.timer;
      restored = r.restored;
      expect(restored).toBe(false);
    }
    const finalStep = stepOutOfCombatRegen(timer, 1.05, false, 45, 100);
    expect(finalStep.restored).toBe(true);
    expect(finalStep.timer).toBe(0);
    expect(OUT_OF_COMBAT_REGEN_SEC).toBe(15);
  });

  it('resets timer when in combat or already at full HP', () => {
    expect(stepOutOfCombatRegen(12, 1, true, 50, 100)).toEqual({ timer: 0, restored: false });
    expect(stepOutOfCombatRegen(12, 1, false, 100, 100)).toEqual({ timer: 0, restored: false });
  });
});

describe('Keroyokan multi-enemy combat + Bimo wave gating', () => {
  beforeEach(() => useCombat.getState().reset());

  it('stair_fight spawns both grunts simultaneously (2v1)', () => {
    useCombat.getState().start('stair_fight');
    expect(useCombat.getState().activeIndices()).toEqual([0, 1]);
    expect(useCombat.getState().wave()).toBe('grunts');
  });

  it('secret_fight spawns 3 grunts simultaneously and holds Bimo until all 3 are KO', () => {
    useCombat.getState().start('secret_fight');
    const st0 = useCombat.getState();
    expect(st0.enemies.length).toBe(4);
    expect(isBimoEnemy(st0.enemies[3])).toBe(true);
    expect(st0.activeIndices()).toEqual([0, 1, 2]);
    expect(st0.wave()).toBe('grunts');

    // KO grunts 0 and 1 → grunt 2 still alive, Bimo still held back
    st0.hitEnemy(999, 0);
    st0.hitEnemy(999, 1);
    expect(useCombat.getState().activeIndices()).toEqual([0, 1, 2]);
    expect(useCombat.getState().wave()).toBe('grunts');

    // KO last grunt (2) → Bimo wave activates!
    useCombat.getState().hitEnemy(999, 2);
    expect(useCombat.getState().activeIndices()).toEqual([3]);
    expect(useCombat.getState().wave()).toBe('boss');
    expect(useCombat.getState().enemy()?.id).toBe('secret_bimo');

    // KO Bimo → encounter defeated
    useCombat.getState().hitEnemy(999, 3);
    expect(useCombat.getState().allDefeated()).toBe(true);
    expect(activeWaveIndices(useCombat.getState().enemies)).toEqual([3]);
  });
});

describe('Story staging, cameras, classroom crowd & Grade 12 timeline', () => {
  it('o2_3b places both bullies right beside Aris and uses fp_class_bully camera', () => {
    const cast = OPENING_ACTORS.o2_3b;
    expect(cast.bullies?.length).toBe(2);
    expect(CAM_BY_NODE.o2_3b).toBe('fp_class_bully');
    for (const b of cast.bullies ?? []) {
      const distToAris = Math.hypot(b.pos[0] - cast.aris!.pos[0], b.pos[1] - cast.aris!.pos[1]);
      expect(distToAris).toBeLessThan(2.2);
    }
  });

  it('Bab 2 stairs_aris and stairs_away cameras stay outside the z=4 building wall', () => {
    expect(CAMERA_POSES.stairs_aris.pos[2]).toBeLessThan(3.8);
    expect(CAMERA_POSES.stairs_away.pos[2]).toBeLessThan(3.8);
  });

  it('ch4_bad_after_2 stages Ren in campus classroom facing the window glass', () => {
    expect(CAM_BY_NODE.ch4_bad_after_2).toBe('classroom_window');
    expect(REN_STAGING.ch4_bad_after_2.scene).toBeUndefined(); // campus
    expect(REN_STAGING.ch4_bad_after_2.pos[0]).toBeLessThan(-13);
  });

  it('classroom lessons & PTS exams include seated classmates', () => {
    expect((OPENING_ACTORS.o2_1.followers?.length ?? 0)).toBeGreaterThanOrEqual(6);
    expect((SCENE_ACTORS.ch1_pts_exam.followers?.length ?? 0)).toBeGreaterThanOrEqual(6);
  });

  it('classroom zone label uses Kelas 12-B timeline', () => {
    expect(ZONE_BY_ID.classroom.label).toBe('Kelas 12-B');
  });
});

describe('Door mesh removal & Cinematic story camera', () => {
  it('identifies GLB door meshes (node_door_navy) without matching non-door meshes', () => {
    expect(isDoorMeshName('node_door_navy')).toBe(true);
    expect(isDoorMeshName('DoorLeaf_01')).toBe(true);
    expect(isDoorMeshName('node_plaster_ext')).toBe(false);
    expect(isDoorMeshName('node_glass_window')).toBe(false);
  });

  it('resolves tighter telephoto FOV and Dutch tilt for tense/bully story beats', () => {
    const tense = resolveCinematicProfile({
      nodeId: 'o2_3b',
      emotion: 'angry',
      poseKey: 'fp_class_bully',
    });
    expect(tense.mood).toBe('tense');
    expect(tense.targetFov).toBeLessThan(GAMEPLAY_FOV);
    expect(Math.abs(tense.dutchRoll)).toBeGreaterThan(0);

    const calm = resolveCinematicProfile({
      nodeId: 'o1_1',
      speaker: 'NARATOR',
      shotKind: 'wide',
    });
    expect(calm.mood).toBe('calm');
    expect(calm.move).toBe('pull_back');
    expect(calm.dutchRoll).toBe(0);
  });

  it('produces living non-zero cinematic motion over time and respects reducedMotion', () => {
    const profile = resolveCinematicProfile({
      nodeId: 'ch4_bad_after_2',
      emotion: 'sad',
      poseKey: 'classroom_window',
    });
    const basePos: [number, number, number] = [-12.2, 1.55, 6.4];
    const baseLook: [number, number, number] = [-15.82, 1.5, 8.0];

    const moving = computeCinematicOffset(profile, 2.5, basePos, baseLook, 0, false);
    const mag = Math.hypot(...moving.posOffset);
    expect(mag).toBeGreaterThan(0.05);
    expect(mag).toBeLessThan(0.6);

    const staticMode = computeCinematicOffset(profile, 2.5, basePos, baseLook, 0.8, true);
    expect(staticMode.posOffset).toEqual([0, 0, 0]);
    expect(staticMode.roll).toBe(0);
  });
});
