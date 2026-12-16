import { beforeEach, describe, expect, it } from 'vitest';
import { DIALOGUE } from '../data/story';
import { ITEM_BY_ID } from '../data/items';
import { applySave, saveGame, parseSave, SAVE_VERSION, type SaveV2 } from '../game/save';
import { useGame } from '../stores/gameStore';
import { usePlayer } from '../stores/playerStore';
import { useStory } from '../stores/storyStore';
import { useSocial } from '../stores/socialStore';
import { useQuests } from '../stores/questStore';
import { useInventory } from '../stores/inventoryStore';

const mem = new Map<string, string>();
(globalThis as { localStorage?: unknown }).localStorage = {
  getItem: (k: string) => (mem.has(k) ? mem.get(k)! : null),
  setItem: (k: string, v: string) => void mem.set(k, String(v)),
  removeItem: (k: string) => void mem.delete(k),
  clear: () => void mem.clear(),
};

beforeEach(() => {
  mem.clear();
  useGame.getState().resetAll();
  usePlayer.getState().resetAll();
  useStory.setState({ chapter: 1, beat: 'ch1_explore', route: 'none', flags: [], choices: {} });
  useSocial.getState().resetAll();
  useQuests.setState({ quests: {} });
  useInventory.getState().resetAll();
});

describe('Side Quests — anti-softlock & rewards', () => {
  it('sq_dion_choice always has at least one unconditional fallback choice', () => {
    const node = DIALOGUE.sq_dion_choice;
    expect(node).toBeDefined();
    const choices = node.choices ?? [];
    expect(choices.length).toBeGreaterThanOrEqual(3);
    const unconditional = choices.filter((c) => !c.condition);
    expect(unconditional.length).toBeGreaterThanOrEqual(1);
    expect(unconditional.some((c) => c.id === 'dion_later' && c.end === true)).toBe(true);
  });

  it('defines side quest reward items with expected stats and categories', () => {
    expect(ITEM_BY_ID.sarung_tinju).toBeDefined();
    expect(ITEM_BY_ID.sarung_tinju.category).toBe('equipment');

    expect(ITEM_BY_ID.perban).toBeDefined();
    expect(ITEM_BY_ID.perban.category).toBe('consumable');
    expect(ITEM_BY_ID.perban.use?.hp).toBe(35);

    expect(ITEM_BY_ID.minuman_berenergi).toBeDefined();
    expect(ITEM_BY_ID.minuman_berenergi.category).toBe('consumable');
    expect(ITEM_BY_ID.minuman_berenergi.use?.focus).toBe(60);
    expect(ITEM_BY_ID.minuman_berenergi.use?.maxFocusBoost).toBe(20);
  });

  it('3D NPC handover nodes complete side quests 1 and 3 cleanly', () => {
    const sq1Done = DIALOGUE.sq_kunci_done_2;
    const sq3Done = DIALOGUE.sq_cctv_done_2;
    expect(sq1Done?.effects?.some((e) => e.k === 'quest' && e.id === 'kunci_gudang' && e.state === 'completed')).toBe(true);
    expect(sq3Done?.effects?.some((e) => e.k === 'quest' && e.id === 'rekaman_cctv' && e.state === 'completed')).toBe(true);
  });
});

describe('SaveV2 — maxFocus persistence & legacy compatibility', () => {
  it('persists boosted maxFocus across saveGame -> reset -> applySave roundtrip', () => {
    usePlayer.getState().boostMaxFocus(20);
    expect(usePlayer.getState().maxFocus).toBe(120);
    expect(usePlayer.getState().focus).toBe(120);

    saveGame('1');
    const raw = mem.get('csl-save-v2:1');
    expect(raw).toBeTruthy();
    const parsed = parseSave(JSON.parse(raw!));
    expect(parsed?.player.maxFocus).toBe(120);

    usePlayer.getState().resetAll();
    expect(usePlayer.getState().maxFocus).toBe(100);

    applySave(parsed!);
    expect(usePlayer.getState().maxFocus).toBe(120);
    expect(usePlayer.getState().focus).toBe(120);
  });

  it('defaults legacy SaveV2 without maxFocus cleanly to 100', () => {
    const legacy: SaveV2 = {
      version: SAVE_VERSION,
      savedAt: 1,
      clock: { day: 1, minutes: 480 },
      visitedZones: ['courtyard'],
      player: { hp: 85, focus: 70, x: 7, z: 29 },
      stats: { academic: 70, violence: 5, diplomacy: 8, reputation: 0 },
      story: { chapter: 2, beat: 'ch2_key_error', route: 'neutral', flags: [], choices: {} },
      relationships: { aris: 0, siti: 0, bimo: 0, budi: 0 },
      visitedNpc: { aris: false, siti: false, bimo: false, budi: false },
      quests: {},
      inventory: ['student_card', 'phone'],
      scene: 'campus',
    };
    applySave(legacy);
    expect(usePlayer.getState().maxFocus).toBe(100);
    expect(usePlayer.getState().focus).toBe(70);
  });
});
