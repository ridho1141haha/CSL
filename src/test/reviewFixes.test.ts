import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { saveGame, SAVE_VERSION } from '../game/save';
import { loadGame } from '../game/loadFlow';
import { applyEffects } from '../game/systems/effects';
import { useGame, getPendingScene } from '../stores/gameStore';
import { usePlayer } from '../stores/playerStore';
import { useSocial } from '../stores/socialStore';
import { useQuests } from '../stores/questStore';
import { useStory } from '../stores/storyStore';

// Regression tests for the code-review fixes (scene-transition timers, save
// during a transition, load leaking state, completed quests regressing).
const mem = new Map<string, string>();
(globalThis as { localStorage?: unknown }).localStorage = {
  getItem: (k: string) => (mem.has(k) ? mem.get(k)! : null),
  setItem: (k: string, v: string) => void mem.set(k, String(v)),
  removeItem: (k: string) => void mem.delete(k),
  clear: () => void mem.clear(),
};
// gameStore schedules transitions with window.setTimeout — vitest runs in node
(globalThis as { window?: unknown }).window ??= globalThis;

beforeEach(() => {
  vi.useFakeTimers();
  mem.clear();
  useGame.getState().resetAll();
  useStory.getState().resetAll();
  useSocial.getState().resetAll();
  useQuests.getState().resetAll();
  usePlayer.getState().resetAll();
  useGame.setState({ phase: 'play', mode: 'GAMEPLAY', scene: 'campus' });
});
afterEach(() => {
  vi.useRealTimers();
});

describe('scene transitions', () => {
  it('save during a transition stores the TARGET scene and spawn', () => {
    usePlayer.setState({ x: 1, z: 2 });
    useGame.getState().requestScene('rooftop', [3, 4]);
    expect(getPendingScene()).toEqual({ id: 'rooftop', spawn: [3, 4] });
    expect(saveGame('1')).toBe('');
    const saved = JSON.parse(mem.get('csl-save-v2:1')!);
    expect(saved.scene).toBe('rooftop');
    expect(saved.player.x).toBe(3);
    expect(saved.player.z).toBe(4);
  });

  it('loading a save cancels a pending transition (old timer must not fire)', () => {
    usePlayer.setState({ x: 5, z: 6 });
    saveGame('1'); // campus @ (5,6)
    useGame.getState().requestScene('rooftop', [3, 4]);
    expect(loadGame('1')).toBe('');
    vi.advanceTimersByTime(5000);
    expect(useGame.getState().scene).toBe('campus');
    expect(usePlayer.getState().x).toBe(5);
    expect(useGame.getState().sceneLoading).toBe(false);
    expect(useGame.getState().fade).toBe('none');
  });

  it('resetAll cancels a pending transition', () => {
    useGame.getState().requestScene('rooftop', [3, 4]);
    useGame.getState().resetAll();
    vi.advanceTimersByTime(5000);
    expect(useGame.getState().scene).toBe('campus');
    expect(getPendingScene()).toBeNull();
  });
});

describe('load does not leak current-session state', () => {
  it('relationships/quests missing from an old save fall back to defaults', () => {
    mem.set(
      'csl-save-v2:1',
      JSON.stringify({
        version: SAVE_VERSION,
        savedAt: 1,
        clock: { day: 0, minutes: 480 },
        visitedZones: [],
        player: { hp: 100, focus: 100, x: 7, z: 29 },
        stats: { academic: 68, violence: 5, diplomacy: 8, reputation: 0 },
        story: { chapter: 1, beat: 'ch1_explore', route: 'none', flags: [], choices: {} },
        relationships: {},
        visitedNpc: {},
        quests: { explore_school: 'active' },
        inventory: [],
      }),
    );
    useSocial.getState().addRel('aris', 50);
    useQuests.getState().setState('aris_notes', 'completed');
    expect(loadGame('1')).toBe('');
    expect(useSocial.getState().relationships.aris).toBe(0);
    expect(useQuests.getState().quests.aris_notes).toBe('locked');
  });
});

describe('quest effects', () => {
  it('a completed quest is not reverted to active by story effects', () => {
    useQuests.getState().setState('study_habit', 'completed');
    applyEffects([{ k: 'quest', id: 'study_habit', state: 'active' }]);
    expect(useQuests.getState().quests.study_habit).toBe('completed');
  });
});
