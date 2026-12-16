import { create } from 'zustand';

type Store = {
  hp: number;
  maxHp: number;
  focus: number;
  maxFocus: number;
  x: number;
  z: number;
  facing: number;
  defeated: boolean;

  spawn: (x: number, z: number) => void;
  setPos: (x: number, z: number) => void;
  setFacing: (f: number) => void;
  damage: (n: number) => void;
  heal: (n: number) => void;
  addFocus: (n: number) => void;
  setFocus: (n: number) => void;
  boostMaxFocus: (n: number) => void;
  setDefeated: (v: boolean) => void;
  resetAll: () => void;
};

const START = { hp: 100, maxHp: 100, focus: 100, maxFocus: 100, x: 7, z: 29, facing: Math.PI, defeated: false };

export const usePlayer = create<Store>((set) => ({
  ...START,
  spawn: (x, z) => set((s) => ({ x, z, hp: s.maxHp, focus: s.maxFocus, defeated: false })),
  setPos: (x, z) => set({ x, z }),
  setFacing: (facing) => set({ facing }),
  damage: (n) => set((s) => ({ hp: Math.max(0, s.hp - Math.max(0, Math.round(n))) })),
  heal: (n) => set((s) => ({ hp: Math.min(s.maxHp, s.hp + Math.max(0, Math.round(n))) })),
  addFocus: (n) => set((s) => ({ focus: Math.max(0, Math.min(s.maxFocus, s.focus + Math.round(n))) })),
  // v0.15.1: tanpa Math.round — drain block (12/dtk) & regen Fokus (7/dtk)
  // butuh akumulasi fraksional per frame; pembulatan per-set membuat +0.11
  // per frame selalu terbulatkan balik ke nilai lama (regen tak pernah jalan).
  // HUD sendiri membulatkan saat menampilkan.
  setFocus: (n) => set((s) => ({ focus: Math.max(0, Math.min(s.maxFocus, n)) })),
  boostMaxFocus: (n) =>
    set((s) => {
      const nextMax = Math.min(160, s.maxFocus + Math.max(0, Math.round(n)));
      return { maxFocus: nextMax, focus: Math.min(nextMax, s.focus + Math.max(0, Math.round(n))) };
    }),
  setDefeated: (defeated) => set({ defeated }),
  resetAll: () => set({ ...START }),
}));
