import { create } from 'zustand';
import type { EncounterEnemy, ZoneId } from '../types';
import { ENCOUNTERS } from '../data/quests';

export type CombatEnemy = EncounterEnemy & { hp: number; maxHp: number };

/** Identify Bimo boss entries (kept in reserve until all non-Bimo grunts are KO). */
export function isBimoEnemy(e: { id: string; name: string }): boolean {
  const id = e.id.toLowerCase();
  const name = e.name.trim().toLowerCase();
  if (name === 'bimo' || /^bimo(\s|$|[—–-])/.test(name)) return true;
  if (id === 'bimo' || id === 'bimo_boss' || id === 'secret_bimo') return true;
  return false;
}

/**
 * Compute active simultaneous enemy indices for the current wave:
 * - While any non-Bimo grunt is alive, ALL non-Bimo grunts fight simultaneously.
 * - Once all non-Bimo grunts are KO, Bimo enters (if present in the encounter).
 */
export function activeWaveIndices(enemies: CombatEnemy[]): number[] {
  if (!enemies.length) return [];
  const grunts: number[] = [];
  const bosses: number[] = [];
  for (let i = 0; i < enemies.length; i++) {
    if (isBimoEnemy(enemies[i])) bosses.push(i);
    else grunts.push(i);
  }
  const hasAliveGrunt = grunts.some((i) => enemies[i].hp > 0);
  if (hasAliveGrunt) return grunts;
  if (bosses.length > 0) return bosses;
  return grunts;
}

type Store = {
  encounterId: string | null;
  arena: ZoneId | null;
  enemies: CombatEnemy[];
  index: number;
  phase: 'fighting' | 'won' | 'lost' | null;
  lastPlayerHitAt: number; // ms epoch for red flash
  totalDamageDealt: number;

  start: (encounterId: string) => void;
  enemy: () => CombatEnemy | null;
  activeIndices: () => number[];
  aliveActiveIndices: () => number[];
  allDefeated: () => boolean;
  wave: () => 'grunts' | 'boss';
  setFocusIndex: (idx: number) => void;
  hitEnemy: (dmg: number, targetIndex?: number) => void;
  hitPlayer: (dmg: number) => void;
  finish: (phase: 'won' | 'lost') => void;
  reset: () => void;
};

export const useCombat = create<Store>((set, get) => ({
  encounterId: null,
  arena: null,
  enemies: [],
  index: 0,
  phase: null,
  lastPlayerHitAt: 0,
  totalDamageDealt: 0,

  start: (encounterId) => {
    const def = ENCOUNTERS[encounterId];
    if (!def) return;
    const enemies = def.enemies.map((e) => ({ ...e, hp: e.hp, maxHp: e.hp }));
    const active = activeWaveIndices(enemies);
    set({
      encounterId,
      arena: def.arena,
      enemies,
      index: active[0] ?? 0,
      phase: 'fighting',
      lastPlayerHitAt: 0,
      totalDamageDealt: 0,
    });
  },

  enemy: () => {
    const s = get();
    return s.enemies[s.index] ?? null;
  },

  activeIndices: () => activeWaveIndices(get().enemies),

  aliveActiveIndices: () => {
    const s = get();
    return activeWaveIndices(s.enemies).filter((i) => s.enemies[i].hp > 0);
  },

  allDefeated: () => {
    const s = get();
    return s.enemies.length > 0 && s.enemies.every((e) => e.hp <= 0);
  },

  wave: () => {
    const s = get();
    const active = activeWaveIndices(s.enemies);
    if (active.length > 0 && isBimoEnemy(s.enemies[active[0]])) return 'boss';
    return 'grunts';
  },

  setFocusIndex: (idx) => {
    const s = get();
    if (idx >= 0 && idx < s.enemies.length && idx !== s.index) {
      set({ index: idx });
    }
  },

  hitEnemy: (dmg, targetIndex) => {
    const s = get();
    const idx = targetIndex ?? s.index;
    const enemy = s.enemies[idx];
    if (!enemy || s.phase !== 'fighting' || enemy.hp <= 0) return;
    const hp = Math.max(0, enemy.hp - dmg);
    const enemies = [...s.enemies];
    enemies[idx] = { ...enemy, hp };
    let nextIndex = s.index;
    if (enemies[nextIndex]?.hp <= 0) {
      const nextWave = activeWaveIndices(enemies);
      const nextAlive = nextWave.find((i) => enemies[i].hp > 0);
      if (nextAlive !== undefined) nextIndex = nextAlive;
    }
    set({ enemies, totalDamageDealt: s.totalDamageDealt + dmg, index: nextIndex });
  },

  hitPlayer: (_dmg) => set({ lastPlayerHitAt: Date.now() }),

  finish: (phase) => set({ phase }),

  reset: () =>
    set({ encounterId: null, arena: null, enemies: [], index: 0, phase: null, totalDamageDealt: 0 }),
}));
