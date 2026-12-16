import { useEffect, useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { useCombat, activeWaveIndices, type CombatEnemy } from '../../stores/combatStore';
import { useGame } from '../../stores/gameStore';
import { playerPos, requestShake } from '../runtime';
import { Figure, makeAnim } from '../npc/Character';
import {
  enemySlots,
  spawnWaveSlots,
  resetCombatRuntime,
  resetEnemyRuntime,
  finishCombatWin,
  camYaw,
} from './combat';
import { audio } from '../audio';

function CombatEnemyMesh({ idx, enemy }: { idx: number; enemy: CombatEnemy }) {
  const group = useRef<THREE.Group>(null);
  const fallbackAnim = useRef(makeAnim());

  useFrame(() => {
    const g = group.current;
    const slot = enemySlots.get(idx);
    if (!g || !slot) return;
    g.position.x = THREE.MathUtils.lerp(g.position.x, slot.pos.x, 0.5);
    g.position.z = THREE.MathUtils.lerp(g.position.z, slot.pos.z, 0.5);
    const dx = playerPos.x - g.position.x;
    const dz = playerPos.z - g.position.z;
    if (Math.hypot(dx, dz) > 0.1) g.rotation.y = Math.atan2(dx, dz);
  });

  const slot = enemySlots.get(idx);
  const initX = slot?.pos.x ?? playerPos.x;
  const initZ = slot?.pos.z ?? playerPos.z + 3.2;
  const animRef = slot?.anim ?? fallbackAnim;

  return (
    <group ref={group} position={[initX, 0.03, initZ]}>
      <Figure
        anim={animRef}
        color={enemy.color}
        accent="#111827"
        scale={enemy.scale ?? 1.05}
        nameTag={enemy.name}
      />
    </group>
  );
}

// Renders all active simultaneous encounter enemies ("keroyokan") and drives
// wave transitions (Bimo enters once all grunts are KO) + victory transition.
export function CombatScene() {
  const winTimer = useRef(-1);
  const encounterId = useCombat((s) => s.encounterId);
  const enemies = useCombat((s) => s.enemies);
  const sceneLoading = useGame((s) => s.sceneLoading);
  const placedWave = useRef<string | null>(null);

  const activeIndices = useMemo(() => activeWaveIndices(enemies), [enemies]);
  const waveKey = useMemo(
    () => (encounterId ? `${encounterId}:${activeIndices.join(',')}` : null),
    [encounterId, activeIndices],
  );

  useEffect(() => {
    if (!encounterId || !waveKey || sceneLoading || !activeIndices.length) return;
    if (placedWave.current === waveKey) return;
    const isBossWaveEntry = placedWave.current !== null && placedWave.current.startsWith(`${encounterId}:`);
    placedWave.current = waveKey;

    if (isBossWaveEntry) {
      resetEnemyRuntime();
      useGame.getState().notify('Semua anak buah tumbang — Bimo maju!', 'warn');
    } else {
      resetCombatRuntime();
    }
    spawnWaveSlots(activeIndices, camYaw());
    winTimer.current = -1;
    audio.combatStart();
  }, [encounterId, waveKey, activeIndices, sceneLoading]);

  useFrame((_, dt) => {
    const combat = useCombat.getState();
    if (combat.phase !== 'fighting') return;

    if (combat.allDefeated()) {
      if (winTimer.current < 0) {
        winTimer.current = 1.4;
        requestShake(0.3);
      } else {
        winTimer.current -= dt;
        if (winTimer.current <= 0) finishCombatWin();
      }
    }
  });

  return (
    <>
      {activeIndices.map((idx) => {
        const enemy = enemies[idx];
        if (!enemy) return null;
        return <CombatEnemyMesh key={`${encounterId}-${idx}`} idx={idx} enemy={enemy} />;
      })}
    </>
  );
}
