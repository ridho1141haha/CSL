import { describe, it, expect } from 'vitest';
import { SCENES, CAMPUS_ZONES, ROOFTOP_ZONES, WAREHOUSE_ZONES, zoneAt, PLAYER_SPAWN } from '../data/world';
import { NPCS } from '../data/npcs';
import { DIALOGUE } from '../data/dialogue';
import { CAMERA_POSES } from '../data/world';
import { CAM_BY_NODE } from '../data/chapters';

// World v2: multi-scene layout rebuilt without the school GLB. These specs
// pin the scene registry, scene-aware zone lookup, NPC placement inside the
// campus bounds, and the scene-transition effects wired into the story graph.

describe('world v2 — scene registry', () => {
  it('exposes exactly three scenes with complete definitions', () => {
    expect(Object.keys(SCENES).sort()).toEqual(['campus', 'rooftop', 'warehouse']);
    for (const scene of Object.values(SCENES)) {
      expect(scene.label.length).toBeGreaterThan(0);
      expect(scene.bounds.minX).toBeLessThan(scene.bounds.maxX);
      expect(scene.bounds.minZ).toBeLessThan(scene.bounds.maxZ);
      expect(scene.zones.length).toBeGreaterThan(0);
    }
  });

  it('spawns the player inside every scene bounds', () => {
    for (const scene of Object.values(SCENES)) {
      const [x, z] = scene.spawn;
      expect(x).toBeGreaterThanOrEqual(scene.bounds.minX);
      expect(x).toBeLessThanOrEqual(scene.bounds.maxX);
      expect(z).toBeGreaterThanOrEqual(scene.bounds.minZ);
      expect(z).toBeLessThanOrEqual(scene.bounds.maxZ);
    }
    expect(PLAYER_SPAWN).toEqual(SCENES.campus.spawn);
  });

  it('keeps zone ids unique per scene and zones inside bounds', () => {
    for (const scene of Object.values(SCENES)) {
      const ids = scene.zones.map((z) => z.id);
      expect(new Set(ids).size).toBe(ids.length);
      for (const z of scene.zones) {
        const [x, zz] = z.center;
        expect(x).toBeGreaterThanOrEqual(scene.bounds.minX - z.radius);
        expect(x).toBeLessThanOrEqual(scene.bounds.maxX + z.radius);
        expect(zz).toBeGreaterThanOrEqual(scene.bounds.minZ - z.radius);
        expect(zz).toBeLessThanOrEqual(scene.bounds.maxZ + z.radius);
        expect(z.label.length).toBeGreaterThan(0);
      }
    }
  });
});

describe('world v2 — zoneAt is scene-aware', () => {
  it('finds campus zones with campus coords', () => {
    expect(zoneAt(7, 44.5, 'campus')?.id).toBe('gate');
    expect(zoneAt(7, 36, 'campus')?.id).toBe('courtyard');
    expect(zoneAt(-9, 9, 'campus')?.id).toBe('classroom');
    expect(zoneAt(28, 8, 'campus')?.id).toBe('canteen');
    expect(zoneAt(-36, -27, 'campus')?.id).toBe('warehouse');
  });

  it('finds rooftop and warehouse zones with scene-local coords', () => {
    expect(zoneAt(0, 8.5, 'rooftop')?.id).toBe('rooftop_door');
    expect(zoneAt(0, -2, 'rooftop')?.id).toBe('rooftop');
    expect(zoneAt(0, 9.5, 'warehouse')?.id).toBe('warehouse_door');
    expect(zoneAt(0, -1, 'warehouse')?.id).toBe('warehouse_in');
  });

  it('does not leak zones across scenes', () => {
    // (0, 8.5) in the warehouse is open floor, not the rooftop door
    expect(zoneAt(0, 8.5, 'warehouse')?.id).not.toBe('rooftop_door');
    // campus gate coords are meaningless on the rooftop
    expect(zoneAt(7, 44.5, 'rooftop')).toBeNull();
  });

  it('finds the v0.8.0 buildings (library + Gedung B)', () => {
    expect(zoneAt(31, 20, 'campus')?.id).toBe('library');
    expect(zoneAt(30, -14.8, 'campus')?.id).toBe('gedung_b');
    expect(zoneAt(30, -7.8, 'campus', 1)?.id).toBe('kelas_10a');
    expect(zoneAt(40, -7.8, 'campus', 0.5)?.id).toBe('ruang_osis');
  });

  it('resolves upper floors of Gedung B via the y window (v0.8.0)', () => {
    // same (x, z) footprint on every floor — y disambiguates
    expect(zoneAt(30, -7.8, 'campus', 1)?.id).toBe('kelas_10a');
    expect(zoneAt(30, -7.8, 'campus', 4.2)?.id).toBe('kelas_12a');
    expect(zoneAt(30, -7.8, 'campus', 7.6)?.id).toBe('kelas_12b');
    // without a y the y-windowed floors are skipped (ground zone wins)
    expect(zoneAt(30, -7.8, 'campus')?.id).toBe('kelas_10a');
  });
});

describe('world v2 — NPC placement', () => {
  it('keeps every scheduled waypoint inside the campus bounds', () => {
    const b = SCENES.campus.bounds;
    for (const npc of NPCS) {
      for (const [period, wp] of Object.entries(npc.schedule)) {
        const [x, z] = wp as [number, number];
        expect(x, `${npc.id}.${period}`).toBeGreaterThanOrEqual(b.minX + 1);
        expect(x, `${npc.id}.${period}`).toBeLessThanOrEqual(b.maxX - 1);
        expect(z, `${npc.id}.${period}`).toBeGreaterThanOrEqual(b.minZ + 1);
        expect(z, `${npc.id}.${period}`).toBeLessThanOrEqual(b.maxZ - 1);
      }
    }
  });
});

describe('world v2 — camera poses', () => {
  it('defines a pose for every node that requests one', () => {
    for (const [node, poseKey] of Object.entries(CAM_BY_NODE)) {
      expect(CAMERA_POSES[poseKey], `pose ${poseKey} for ${node}`).toBeDefined();
    }
  });

  it('frames library dialogue along the clear aisle and keeps alley shots in the alley', () => {
    for (const key of ['library_wide', 'library_shelf', 'library_close', 'library_pull']) {
      expect(CAMERA_POSES[key].pos[2], key).toBe(20);
      expect(CAMERA_POSES[key].look[2], key).toBe(20);
    }
    expect(CAMERA_POSES.alley_wide.pos[2]).toBeGreaterThan(-25.3);
    expect(CAMERA_POSES.alley_wide.pos[2]).toBeLessThan(-12);
  });

  it('places Pak Budi in the classroom during class periods', () => {
    const budi = NPCS.find((npc) => npc.id === 'budi')!;
    for (const period of ['arrive', 'class', 'class2', 'class3'] as const) {
      const [x, z] = budi.schedule[period]!;
      expect(zoneAt(x, z)?.id).toBe('classroom');
    }
  });
});

describe('world v2 — scene transitions in the story graph', () => {
  it('returns the player to campus after the rooftop chapter 3 branch', () => {
    for (const id of ['ch3_accept_2', 'ch3_reject_2']) {
      const effects = DIALOGUE[id]?.effects ?? [];
      expect(
        effects.some((e) => e.k === 'scene' && (e as { id: string }).id === 'campus'),
        `${id} should send the player back to campus`
      ).toBe(true);
    }
  });

  it('moves the bad route into the warehouse scene for the duel', () => {
    const effects = DIALOGUE['ch4_bad_warehouse']?.effects ?? [];
    expect(
      effects.some((e) => e.k === 'scene' && (e as { id: string }).id === 'warehouse'),
      'ch4_bad_warehouse should transition into the warehouse scene'
    ).toBe(true);
  });
});

describe('world v2 — zone registries', () => {
  it('splits interior zones from legacy outdoor ids', () => {
    const campusIds = CAMPUS_ZONES.map((z) => z.id);
    for (const id of ['hall', 'classroom', 'teacher_room']) expect(campusIds).toContain(id);
    // v0.8.0: Gedung B + library zones registered on campus
    for (const id of ['gedung_b', 'kelas_10a', 'kelas_12a', 'kelas_12b', 'ruang_osis', 'library']) {
      expect(campusIds).toContain(id);
    }
    expect(ROOFTOP_ZONES.map((z) => z.id)).toEqual(['rooftop', 'rooftop_door']);
    expect(WAREHOUSE_ZONES.map((z) => z.id)).toEqual(['warehouse_in', 'warehouse_door']);
  });
});
