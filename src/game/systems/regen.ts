// ============================================================================
// regen.ts — Out-of-combat full HP recovery (15 seconds outside combat).
// Pure math, no store/three imports — unit-testable in node.
// ============================================================================

export const OUT_OF_COMBAT_REGEN_SEC = 15;

export function stepOutOfCombatRegen(
  timer: number,
  dt: number,
  inCombat: boolean,
  hp: number,
  maxHp: number,
): { timer: number; restored: boolean } {
  if (inCombat || hp <= 0 || hp >= maxHp) {
    return { timer: 0, restored: false };
  }
  const next = timer + Math.max(0, dt);
  if (next >= OUT_OF_COMBAT_REGEN_SEC) {
    return { timer: 0, restored: true };
  }
  return { timer: next, restored: false };
}
