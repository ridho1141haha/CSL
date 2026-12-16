import { input } from '../input';
import { usePlayer } from '../../stores/playerStore';
import { useCombat } from '../../stores/combatStore';
import { useGame } from '../../stores/gameStore';
import { useDialogue } from '../../stores/dialogueStore';
import { useStats } from '../../stores/statsStore';
import { useInventory } from '../../stores/inventoryStore';
import { audio } from '../audio';
import { playerPos, enemyPos, requestShake, camState } from '../runtime';
import { camForwardAngle } from '../systems/facing';
import { makeAnim, type FigureAnim } from '../npc/Character';
import { ENCOUNTERS } from '../../data/quests';

// Real-time combat runtime (GDD §5.2). Physics handles locomotion only;
// hit detection is gameplay-level (range + facing cone).
// Supports simultaneous multi-enemy ("keroyokan") waves while keeping Bimo in
// reserve until all non-Bimo grunts are defeated.

export type PlayerCombatState = {
  attack: { t: number; dur: number; heavy: boolean; hitDone: boolean } | null;
  block: boolean;
  dodge: { t: number; dirX: number; dirZ: number } | null;
  invuln: number;
  stagger: number;
  hitPause: number;
  stepTimer: number;
  lastHitAt: number;
};

export const playerCombat: PlayerCombatState = {
  attack: null,
  block: false,
  dodge: null,
  invuln: 0,
  stagger: 0,
  hitPause: 0,
  stepTimer: 0,
  lastHitAt: 0,
};

export const playerAnim = { current: makeAnim() };
export const enemyAnim = { current: makeAnim() };

export type EnemyState = {
  state: 'idle' | 'approach' | 'windup' | 'strike' | 'recover' | 'hurt' | 'stagger' | 'ko' | 'spawn';
  t: number;
  facing: number;
  cooldown: number;
  // v0.15.1: satu pukulan = satu hit.
  hitDone: boolean;
};

export type EnemySlot = {
  pos: { x: number; z: number };
  state: EnemyState;
  anim: { current: FigureAnim };
};

const ENEMY_PERCEPTION = 6.0;
const ENEMY_IDLE_TURN_RATE = 1.2; // radians/sec slow turn toward player

export const enemyRuntime: { state: EnemyState } = {
  state: { state: 'spawn', t: 0, facing: 0, cooldown: 1.2, hitDone: false },
};

/** Per-enemy live runtime slots keyed by index in useCombat.enemies. */
export const enemySlots = new Map<number, EnemySlot>();

// Track last mirrored values for legacy single-enemy globals (enemyPos / enemyRuntime)
// so unit tests or callers mutating enemyPos/enemyRuntime directly still work seamlessly.
let lastMirroredIdx = -1;
let lastMirroredX = Number.NaN;
let lastMirroredZ = Number.NaN;
let lastMirroredStateRef: EnemyState | null = null;

function makeSlot(x: number, z: number, cooldown = 1.2): EnemySlot {
  return {
    pos: { x, z },
    state: { state: 'spawn', t: 0, facing: 0, cooldown, hitDone: false },
    anim: { current: makeAnim() },
  };
}

function mirrorToLegacy(idx: number, slot: EnemySlot) {
  enemyPos.x = slot.pos.x;
  enemyPos.z = slot.pos.z;
  enemyRuntime.state = slot.state;
  enemyAnim.current = slot.anim.current;
  lastMirroredIdx = idx;
  lastMirroredX = enemyPos.x;
  lastMirroredZ = enemyPos.z;
  lastMirroredStateRef = enemyRuntime.state;
}

/** Spawn/position all enemies in the active wave in a spread arc in front of the player. */
export function spawnWaveSlots(indices: number[], baseYaw: number) {
  const fwd = camForwardAngle(baseYaw);
  const n = indices.length;
  for (let k = 0; k < n; k++) {
    const idx = indices[k];
    const spread = n === 1 ? 0 : ((k / (n - 1)) - 0.5) * Math.min(1.35, 0.55 * n);
    const ang = fwd + spread;
    const dist = 3.2 + (k % 2) * 0.45;
    const sx = playerPos.x + Math.sin(ang) * dist;
    const sz = playerPos.z + Math.cos(ang) * dist;
    const slot = makeSlot(sx, sz, 0.75 + k * 0.55);
    enemySlots.set(idx, slot);
  }
  const primary = indices[0];
  if (primary !== undefined) {
    const slot = enemySlots.get(primary)!;
    enemyPos.active = true;
    mirrorToLegacy(primary, slot);
  }
}

/** True if any active alive enemy is telegraphing a strike (windup). */
export function anyEnemyWindup(): boolean {
  const combat = useCombat.getState();
  for (const idx of combat.activeIndices()) {
    const e = combat.enemies[idx];
    const slot = enemySlots.get(idx);
    if (e && e.hp > 0 && slot && slot.state.state === 'windup') return true;
  }
  return enemyRuntime.state.state === 'windup';
}

// v0.15.1: reset sisi musuh SAJA — state pertarungan pemain tetap jalan.
export function resetEnemyRuntime() {
  enemyAnim.current = makeAnim();
  enemyRuntime.state = { state: 'spawn', t: 0, facing: 0, cooldown: 1.2, hitDone: false };
  enemySlots.clear();
  lastMirroredIdx = -1;
  lastMirroredX = Number.NaN;
  lastMirroredZ = Number.NaN;
  lastMirroredStateRef = null;
}

export function resetCombatRuntime() {
  playerCombat.attack = null;
  playerCombat.block = false;
  playerCombat.dodge = null;
  playerCombat.invuln = 0;
  playerCombat.stagger = 0;
  playerCombat.hitPause = 0;
  playerAnim.current = makeAnim();
  resetEnemyRuntime();
}

const LIGHT = { windup: 0.1, active: 0.12, recover: 0.22, dmg: 9, range: 2.0, arc: 1.15 };
const HEAVY = { windup: 0.26, active: 0.14, recover: 0.42, dmg: 19, range: 2.2, arc: 1.3, focusCost: 10 };
const DODGE = { dur: 0.34, speed: 7.2, invuln: 0.3, focusCost: 6 };
const BLOCK_FOCUS_DRAIN = 12;
const FOCUS_REGEN = 7;       // per detik, saat bebas gerak & tidak menangkis
const HIT_FOCUS_REWARD = 4;  // per pukulan yang menghubungkan (light/heavy)

// Called per frame while mode === COMBAT. dt is unclamped frame delta.
export function combatTick(
  dt: number,
  body: {
    setLinvel: (v: { x: number; y: number; z: number }, wake?: boolean) => void;
    linvel: () => { x: number; y: number; z: number };
    setTranslation: (t: { x: number; y: number; z: number }, wake?: boolean) => void;
    translation: () => { x: number; y: number; z: number };
  } | null,
) {
  const combat = useCombat.getState();
  const active = combat.activeIndices();
  if (!active.length) return;
  const primaryIdx = active.includes(combat.index) ? combat.index : active[0];
  const primaryEnemy = combat.enemies[primaryIdx];
  if (!primaryEnemy) return;
  if (useGame.getState().sceneLoading) return;

  // Ensure every active enemy has a runtime slot
  for (let k = 0; k < active.length; k++) {
    const idx = active[k];
    if (!enemySlots.has(idx)) {
      if (idx === primaryIdx) {
        const slot = makeSlot(enemyPos.x, enemyPos.z, enemyRuntime.state.cooldown);
        slot.state = enemyRuntime.state;
        slot.anim.current = enemyAnim.current;
        enemySlots.set(idx, slot);
      } else {
        const ang = camForwardAngle(camYaw()) + (k % 2 === 0 ? 0.6 : -0.6) * Math.ceil(k / 2);
        enemySlots.set(idx, makeSlot(playerPos.x + Math.sin(ang) * 3.5, playerPos.z + Math.cos(ang) * 3.5, 0.9 + k * 0.5));
      }
    }
  }

  // Pull external test/caller mutations on enemyPos or enemyRuntime into primary slot
  const primarySlot = enemySlots.get(primaryIdx)!;
  if (
    lastMirroredIdx === primaryIdx &&
    (enemyPos.x !== lastMirroredX || enemyPos.z !== lastMirroredZ)
  ) {
    primarySlot.pos.x = enemyPos.x;
    primarySlot.pos.z = enemyPos.z;
  } else if (lastMirroredIdx !== primaryIdx && enemySlots.size === active.length) {
    // First tick before mirror: honor externally set enemyPos/enemyRuntime on primary
    if (enemyRuntime.state !== primarySlot.state) {
      primarySlot.state = enemyRuntime.state;
    }
    primarySlot.pos.x = enemyPos.x;
    primarySlot.pos.z = enemyPos.z;
  }
  if (enemyRuntime.state !== lastMirroredStateRef && enemyRuntime.state !== primarySlot.state) {
    primarySlot.state = enemyRuntime.state;
  }

  if (playerCombat.hitPause > 0) {
    playerCombat.hitPause -= dt;
    return; // world holds still for a beat
  }

  const px = playerPos.x;
  const pz = playerPos.z;
  const pdxPrimary = primarySlot.pos.x - px;
  const pdzPrimary = primarySlot.pos.z - pz;
  const pDistPrimary = Math.hypot(pdxPrimary, pdzPrimary);
  const pNx = pDistPrimary > 0.001 ? pdxPrimary / pDistPrimary : 0;
  const pNz = pDistPrimary > 0.001 ? pdzPrimary / pDistPrimary : 0;

  const player = usePlayer.getState();
  // Combat is first-person: attacks and blocks always follow the current view.
  playerPos.facing = camForwardAngle(camYaw());

  // ---------------- player ----------------
  let moveX = 0;
  let moveZ = 0;
  playerAnim.current.speed = playerPos.speed;

  if (playerCombat.stagger > 0) {
    playerCombat.stagger -= dt;
    playerAnim.current.speed = 0;
  } else if (playerCombat.dodge) {
    playerCombat.dodge.t += dt;
    moveX = playerCombat.dodge.dirX * DODGE.speed;
    moveZ = playerCombat.dodge.dirZ * DODGE.speed;
    if (playerCombat.dodge.t >= DODGE.dur) playerCombat.dodge = null;
    playerAnim.current.speed = DODGE.speed * 0.9;
  } else if (playerCombat.attack) {
    const a = playerCombat.attack;
    a.t += dt;
    const total = a.heavy ? HEAVY.windup + HEAVY.active + HEAVY.recover : LIGHT.windup + LIGHT.active + LIGHT.recover;
    playerAnim.current.attackT = a.t / total;
    if (!a.hitDone && a.t >= (a.heavy ? HEAVY.windup : LIGHT.windup)) {
      a.hitDone = true;
      const cfg = a.heavy ? HEAVY : LIGHT;
      const bonus = player.focus >= 60 ? 3 : 0;
      const gloveBonus = useInventory.getState().has('sarung_tinju') ? 5 : 0;
      const dmg = cfg.dmg + bonus + gloveBonus;
      let hitAny = false;
      for (const idx of active) {
        const eData = useCombat.getState().enemies[idx];
        const slot = enemySlots.get(idx);
        if (!eData || eData.hp <= 0 || !slot) continue;
        const edx = slot.pos.x - px;
        const edz = slot.pos.z - pz;
        const edist = Math.hypot(edx, edz);
        if (edist < cfg.range && Math.abs(angleDiff(Math.atan2(edx, edz), playerPos.facing)) < cfg.arc) {
          useCombat.getState().hitEnemy(dmg, idx);
          slot.anim.current.hurtT = 0;
          onEnemyHitSlot(slot, eData.hp - dmg, a.heavy);
          hitAny = true;
        }
      }
      if (hitAny) {
        audio.hit();
        requestShake(a.heavy ? 0.3 : 0.16);
        playerCombat.hitPause = a.heavy ? 0.08 : 0.05;
        playerCombat.lastHitAt = Date.now();
        usePlayer.getState().addFocus(HIT_FOCUS_REWARD);
      } else {
        audio.attack();
      }
    }
    if (a.t >= total) {
      playerCombat.attack = null;
      playerAnim.current.attackT = -1;
    }
  } else {
    // free movement + actions
    const wantBlock = (input.mouse.right || input.touch.block) && player.focus > 0;
    if (wantBlock && playerCombat.block) {
      const fresh = usePlayer.getState();
      const nextFocus = Math.max(0, fresh.focus - BLOCK_FOCUS_DRAIN * dt);
      fresh.setFocus(nextFocus);
      if (nextFocus <= 0) {
        playerCombat.block = false;
        playerAnim.current.block = false;
      }
    } else if (wantBlock && !playerCombat.block) {
      if (player.focus > 1) {
        playerCombat.block = true;
        playerAnim.current.block = true;
        player.setFocus(player.focus - 1);
      } else {
        playerCombat.block = false;
        playerAnim.current.block = false;
      }
    } else {
      playerCombat.block = false;
      playerAnim.current.block = false;
    }
    if (!playerCombat.block) {
      const fresh = usePlayer.getState();
      if (fresh.focus < fresh.maxFocus) fresh.setFocus(Math.min(fresh.maxFocus, fresh.focus + FOCUS_REGEN * dt));
      const speed = input.isDown('run') ? 5.0 : 3.4;
      let ix = 0;
      let iz = 0;
      if (input.isDown('forward')) iz += 1;
      if (input.isDown('back')) iz -= 1;
      if (input.isDown('left')) ix -= 1;
      if (input.isDown('right')) ix += 1;
      if (ix || iz) {
        const yaw = camYaw();
        const fX = -Math.sin(yaw);
        const fZ = -Math.cos(yaw);
        const rX = -fZ;
        const rZ = fX;
        moveX = (fX * iz + rX * ix) * speed;
        moveZ = (fZ * iz + rZ * ix) * speed;
        playerAnim.current.speed = speed;
      } else {
        playerAnim.current.speed = 0;
      }
      if (input.leftPressed && player.focus >= 0) {
        playerCombat.attack = { t: 0, dur: 0, heavy: false, hitDone: false };
        audio.attack();
      } else if (input.isDown('attack_heavy') && player.focus >= HEAVY.focusCost) {
        playerCombat.attack = { t: 0, dur: 0, heavy: true, hitDone: false };
        player.setFocus(player.focus - HEAVY.focusCost);
        audio.attack();
      } else if (input.justPressed('dodge') && player.focus >= DODGE.focusCost) {
        let ddx = -pNx;
        let ddz = -pNz;
        const dIx = (input.isDown('right') ? 1 : 0) - (input.isDown('left') ? 1 : 0);
        const dIz = (input.isDown('forward') ? 1 : 0) - (input.isDown('back') ? 1 : 0);
        if (dIx || dIz) {
          const yaw = camYaw();
          const fX = -Math.sin(yaw);
          const fZ = -Math.cos(yaw);
          const rX = -fZ;
          const rZ = fX;
          const mx = fX * dIz + rX * dIx;
          const mz = fZ * dIz + rZ * dIx;
          const mlen = Math.hypot(mx, mz) || 1;
          ddx = mx / mlen;
          ddz = mz / mlen;
        }
        playerCombat.dodge = { t: 0, dirX: ddx, dirZ: ddz };
        player.setFocus(player.focus - DODGE.focusCost);
        playerCombat.invuln = DODGE.invuln;
        audio.dodge();
      }
    } else {
      playerAnim.current.speed = 0;
    }
  }

  if (playerCombat.invuln > 0) playerCombat.invuln -= dt;

  // Player personal-space collision against all alive active enemies
  for (const idx of active) {
    const eData = useCombat.getState().enemies[idx];
    const slot = enemySlots.get(idx);
    if (!eData || eData.hp <= 0 || !slot) continue;
    const edx = slot.pos.x - playerPos.x;
    const edz = slot.pos.z - playerPos.z;
    const edist = Math.hypot(edx, edz);
    if (edist < 0.95 && edist > 1e-4) {
      const enx = edx / edist;
      const enz = edz / edist;
      const into = moveX * enx + moveZ * enz;
      if (into > 0) {
        moveX -= enx * into;
        moveZ -= enz * into;
      }
      if (edist < 0.8) {
        const push = 0.8 - edist;
        playerPos.x -= enx * push;
        playerPos.z -= enz * push;
        if (body) {
          const tr = body.translation();
          body.setTranslation({ x: playerPos.x, y: tr.y, z: playerPos.z }, true);
        }
      }
    }
  }
  if (body) {
    const lv = body.linvel();
    body.setLinvel({ x: moveX, y: lv.y, z: moveZ }, true);
  }

  // ---------------- multi-enemy FSM ----------------
  const liveCombat = useCombat.getState();
  for (const idx of active) {
    const eData = liveCombat.enemies[idx];
    const slot = enemySlots.get(idx);
    if (!eData || !slot) continue;

    if (slot.anim.current.hurtT >= 0) {
      slot.anim.current.hurtT += dt * 4;
      if (slot.anim.current.hurtT > 1) slot.anim.current.hurtT = -1;
    }

    const st = slot.state;
    st.t += dt;
    slot.anim.current.speed = 0;

    if (eData.hp <= 0) {
      st.state = 'ko';
      slot.anim.current.down = true;
      slot.anim.current.attackT = -1;
      continue;
    }

    const dx = slot.pos.x - playerPos.x;
    const dz = slot.pos.z - playerPos.z;
    const dist = Math.hypot(dx, dz);
    const nx = dist > 0.001 ? dx / dist : 0;
    const nz = dist > 0.001 ? dz / dist : 0;

    switch (st.state) {
      case 'spawn':
        if (st.t > 0.6) {
          st.state = 'idle';
          st.t = 0;
        }
        break;
      case 'idle': {
        const targetFacing = Math.atan2(dx, dz);
        const dFacing = angleDiff(targetFacing, st.facing);
        st.facing += Math.sign(dFacing) * Math.min(Math.abs(dFacing), ENEMY_IDLE_TURN_RATE * dt);
        slot.anim.current.speed = 0;
        if (dist < ENEMY_PERCEPTION) {
          st.state = 'approach';
          st.t = 0;
        }
        break;
      }
      case 'approach': {
        const sp = dist > 3.5 ? Math.max(eData.speed, 3.6) : eData.speed;
        slot.pos.x -= nx * sp * dt;
        slot.pos.z -= nz * sp * dt;
        slot.anim.current.speed = sp;
        st.facing = Math.atan2(dx, dz);
        if (dist < 1.7 && st.cooldown <= 0) {
          st.state = 'windup';
          st.t = 0;
        }
        break;
      }
      case 'windup':
        st.facing = Math.atan2(dx, dz);
        if (st.t > 0.42) {
          st.state = 'strike';
          st.t = 0;
          st.hitDone = false;
        }
        break;
      case 'strike': {
        if (!st.hitDone && st.t < 0.12 && dist < 2.1) {
          if (playerCombat.invuln <= 0) {
            st.hitDone = true;
            const blocked = playerCombat.block && Math.abs(angleDiff(Math.atan2(dx, dz), playerPos.facing)) < 1.4;
            const dmg = blocked ? Math.max(1, Math.round(eData.dmg * 0.3)) : eData.dmg;
            usePlayer.getState().damage(dmg);
            useCombat.getState().hitPlayer(dmg);
            audio.hurt();
            requestShake(0.22);
            if (!blocked) {
              playerCombat.stagger = 0.28;
              playerCombat.block = false;
              playerAnim.current.block = false;
            }
            const hp = usePlayer.getState().hp;
            if (hp <= 0) {
              const encId = useCombat.getState().encounterId;
              const onLose = encId ? ENCOUNTERS[encId]?.onLose : undefined;
              useCombat.getState().finish('lost');
              audio.defeat();
              if (onLose) {
                useCombat.getState().reset();
                resetCombatRuntime();
                enemyPos.active = false;
                useDialogue.getState().open(onLose, true);
                return;
              }
              playerAnim.current.down = true;
              useGame.getState().setMode('GAME_OVER');
              return;
            }
          }
        }
        if (st.t > 0.16) {
          st.state = 'recover';
          st.t = 0;
        }
        break;
      }
      case 'recover':
        if (st.t > 0.5) {
          st.state = 'approach';
          st.t = 0;
          st.cooldown = 0.9 + Math.random() * 1.1;
        }
        break;
      case 'hurt':
      case 'stagger':
        if (st.t > 0.32) {
          st.state = dist < ENEMY_PERCEPTION ? 'approach' : 'idle';
          st.t = 0;
        }
        break;
      case 'ko':
        break;
    }
    if (st.cooldown > 0) st.cooldown -= dt;
    slot.anim.current.attackT =
      st.state === 'windup'
        ? (st.t / 0.42) * 0.4
        : st.state === 'strike'
          ? 0.4 + (st.t / 0.16) * 0.6
          : -1;

    // Keep enemy out of player's personal space (0.8m ring)
    const rdx = slot.pos.x - playerPos.x;
    const rdz = slot.pos.z - playerPos.z;
    const rdist = Math.hypot(rdx, rdz);
    if (rdist < 0.8 && rdist > 1e-4) {
      const push = 0.8 - rdist;
      slot.pos.x += (rdx / rdist) * push;
      slot.pos.z += (rdz / rdist) * push;
    }
  }

  // Keep simultaneous enemies separated from each other so they surround instead of stacking
  for (let i = 0; i < active.length; i++) {
    const aIdx = active[i];
    const aData = liveCombat.enemies[aIdx];
    const aSlot = enemySlots.get(aIdx);
    if (!aData || aData.hp <= 0 || !aSlot) continue;
    for (let j = i + 1; j < active.length; j++) {
      const bIdx = active[j];
      const bData = liveCombat.enemies[bIdx];
      const bSlot = enemySlots.get(bIdx);
      if (!bData || bData.hp <= 0 || !bSlot) continue;
      const sx = bSlot.pos.x - aSlot.pos.x;
      const sz = bSlot.pos.z - aSlot.pos.z;
      const sd = Math.hypot(sx, sz);
      if (sd < 0.9 && sd > 1e-4) {
        const push = (0.9 - sd) * 0.5;
        const ux = sx / sd;
        const uz = sz / sd;
        aSlot.pos.x -= ux * push;
        aSlot.pos.z -= uz * push;
        bSlot.pos.x += ux * push;
        bSlot.pos.z += uz * push;
      }
    }
  }

  // Sync primary slot back to legacy single-enemy globals
  const focusIdx = useCombat.getState().index;
  const focusSlot = enemySlots.get(focusIdx) ?? primarySlot;
  mirrorToLegacy(focusIdx, focusSlot);
}

function onEnemyHitSlot(slot: EnemySlot, hpAfter: number, heavy: boolean) {
  const st = slot.state;
  if (hpAfter <= 0) {
    st.state = 'ko';
    slot.anim.current.down = true;
    slot.anim.current.attackT = -1;
  } else {
    const committed = st.state === 'windup' || st.state === 'strike' || st.state === 'recover';
    if (committed && !heavy) return;
    st.state = 'hurt';
    st.t = 0;
    if (heavy && Math.random() < 0.35) {
      st.state = 'stagger';
    }
  }
}

export function angleDiff(a: number, b: number) {
  let d = a - b;
  while (d > Math.PI) d -= Math.PI * 2;
  while (d < -Math.PI) d += Math.PI * 2;
  return d;
}

export function camYaw() {
  return camState.yaw;
}

// Victory/defeat flow is driven by CombatScene watching the store.
export function finishCombatWin() {
  const combat = useCombat.getState();
  const game = useGame.getState();
  const onWin = combat.encounterId ? ENCOUNTERS[combat.encounterId]?.onWin : undefined;
  audio.victory();
  useStats.getState().addStat('violence', 1);
  combat.reset();
  resetCombatRuntime();
  enemyPos.active = false;
  game.setMode('GAMEPLAY');
  if (onWin) useDialogue.getState().open(onWin, true);
}
