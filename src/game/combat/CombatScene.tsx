import { useEffect, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { useCombat } from '../../stores/combatStore';
import { useGame } from '../../stores/gameStore';
import { usePlayer } from '../../stores/playerStore';
import { enemyPos, playerPos, requestShake } from '../runtime';
import { Figure } from '../npc/Character';
import { enemyAnim, resetCombatRuntime, resetEnemyRuntime, finishCombatWin, camYaw } from './combat';
import { camForwardAngle } from '../systems/facing';
import { audio } from '../audio';

// Renders the encounter enemy + drives victory transition. The enemy FSM runs
// inside combatTick (called from Player's frame); this component only mirrors
// enemyPos into the render graph and watches for KO.
export function CombatScene() {
  const group = useRef<THREE.Group>(null);
  const winTimer = useRef(-1);
  const encounterId = useCombat((s) => s.encounterId);
  // BUG-FIX: subscribe to index so component re-renders when enemy advances.
  // Previously, when enemy #1 died and index advanced to #2, the Figure
  // kept enemy #1's color/scale/name because the component didn't re-render.
  const enemyIndex = useCombat((s) => s.index);
  // review-fix: beberapa duel dimulai di node yang SAMA dengan efek pindah
  // scene (mis. ch4_bad_warehouse → gudang). Pindah scene asinkron (480 ms),
  // jadi musuh dulu ditempatkan relatif posisi pemain di kampus lalu pemain
  // diteleport ke gudang → musuh bisa di balik tembok. Tunggu transisi selesai.
  const sceneLoading = useGame((s) => s.sceneLoading);
  const placedFor = useRef<string | null>(null);

  // (re)initialize when a new encounter or enemy starts
  useEffect(() => {
    if (!encounterId) return;
    if (sceneLoading) return;
    const key = `${encounterId}:${enemyIndex}`;
    if (placedFor.current === key) return;
    placedFor.current = key;
    // v0.15.1: lawan berikutnya maju (enemyIndex > 0, encounter sama) → hanya
    // sisi MUSUH yang di-reset. resetCombatRuntime penuh membatalkan attack/
    // dodge/invuln/block pemain di tengah pukulan pembunuh lawan sebelumnya.
    if (enemyIndex > 0) resetEnemyRuntime();
    else resetCombatRuntime();
    // v0.20.1 First-Person fix: spawn enemy directly in front of player's camera
    const fwd = camForwardAngle(camYaw()) + (Math.random() - 0.5) * 0.35;
    enemyPos.x = playerPos.x + Math.sin(fwd) * 3.2;
    enemyPos.z = playerPos.z + Math.cos(fwd) * 3.2;
    enemyPos.active = true;
    enemyAnim.current.down = false;
    winTimer.current = -1;
    audio.combatStart();
    inputRelease();
  }, [encounterId, enemyIndex, sceneLoading]);

  useFrame((_, dt) => {
    const g = group.current;
    if (g) {
      g.position.x = THREE.MathUtils.lerp(g.position.x, enemyPos.x, 0.5);
      g.position.z = THREE.MathUtils.lerp(g.position.z, enemyPos.z, 0.5);
      const dx = playerPos.x - g.position.x;
      const dz = playerPos.z - g.position.z;
      if (Math.hypot(dx, dz) > 0.1) g.rotation.y = Math.atan2(dx, dz);
    }

    const combat = useCombat.getState();
    if (combat.phase !== 'fighting') return;
    const enemy = combat.enemy();
    if (!enemy) return;

    if (enemy.hp <= 0) {
      if (winTimer.current < 0) {
        winTimer.current = 1.4;
        requestShake(0.3);
      } else {
        // v0.15.1: pakai delta frame nyata — dulu 1/60 tetap, jadi jeda kemenangan
        // memanjang di perangkat low-FPS (iGPU 30fps ≈ 2.8 dtk menunggu).
        winTimer.current -= dt;
        if (winTimer.current <= 0) finishCombatWin();
      }
    }
  });

  const combat = useCombat.getState();
  const enemy = combat.enemy();

  return (
    <>
      {enemy && (
        <group ref={group} position={[enemyPos.x, 0.03, enemyPos.z]}>
          <Figure anim={enemyAnim} color={enemy.color} accent="#111827" scale={enemy.scale ?? 1.05} nameTag={enemy.name} />
        </group>
      )}
    </>
  );
}

function inputRelease() {
  // nudge: ensure right-mouse block doesn't stick from the click that started combat
  // (handled by input module state naturally)
  void usePlayer;
  void useGame;
}
