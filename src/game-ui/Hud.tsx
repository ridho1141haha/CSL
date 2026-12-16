import { useEffect, useRef, useState } from 'react';
import { useGame } from '../stores/gameStore';
import { usePlayer } from '../stores/playerStore';
import { useCombat } from '../stores/combatStore';
import { useQuests } from '../stores/questStore';
import { useStory } from '../stores/storyStore';
import { useInventory } from '../stores/inventoryStore';
import { QUESTS } from '../data/quests';
import { ITEM_BY_ID } from '../data/items';
import { DAYS, formatHhmm, periodFor } from '../game/systems/time';
import { ZONE_BY_ID } from '../data/world';
import { audio, notifySound } from '../game/audio';
import { input } from '../game/input';
import { anyEnemyWindup, playerCombat } from '../game/combat/combat';
import { pickActiveQuest, questTargetFor, distanceToTarget, type WaypointTarget } from '../game/waypoint';

const COMBAT_QUICK_PRIORITY = ['perban', 'minuman_berenergi', 'medicine', 'water', 'snack'] as const;

function MiniMap({ target }: { target: WaypointTarget | null }) {
  const scene = useGame((s) => s.scene);
  const [pos, setPos] = useState(() => {
    const p = usePlayer.getState();
    return { x: p.x, z: p.z, facing: p.facing };
  });
  useEffect(() => {
    let alive = true;
    const tick = () => {
      if (!alive) return;
      const p = usePlayer.getState();
      setPos((prev) => {
        const rx = Math.round(p.x);
        const rz = Math.round(p.z);
        const rf = Math.round(p.facing * 20) / 20;
        if (prev.x === rx && prev.z === rz && prev.facing === rf) return prev;
        return { x: rx, z: rz, facing: rf };
      });
    };
    tick();
    const id = window.setInterval(tick, 300);
    return () => {
      alive = false;
      window.clearInterval(id);
    };
  }, []);

  if (scene !== 'campus') return null;
  const deg = (Math.atan2(Math.sin(pos.facing), -Math.cos(pos.facing)) * 180) / Math.PI;
  return (
    <button
      type="button"
      className="hud-minimap"
      onClick={() => { audio.click(); useGame.getState().setMode('MAP_MENU'); }}
      title="Buka Peta SMA Yuson (M)"
      aria-label="Buka Peta SMA Yuson"
    >
      <svg viewBox="-50 -40 100 98" aria-hidden="true">
        <rect x="-48" y="46" width="96" height="8" fill="#1e2430" />
        <rect x="-10" y="28" width="34" height="17" fill="#171d29" />
        <rect x="-44" y="4" width="22" height="22" fill="#102925" stroke="#34d39955" strokeWidth="0.9" />
        <rect x="-16" y="4" width="32" height="24" fill="#1a2842" stroke="#38bdf877" strokeWidth="1" />
        <rect x="-4" y="-2" width="8" height="6" fill="#1a2842" stroke="#38bdf855" strokeWidth="0.8" />
        <rect x="22" y="2" width="12" height="12" fill="#1a2842" stroke="#38bdf866" strokeWidth="0.9" />
        <rect x="23" y="16" width="16" height="8" fill="#1a2842" stroke="#38bdf866" strokeWidth="0.9" />
        <rect x="24" y="-16" width="20" height="14" fill="#23203d" stroke="#a78bfa77" strokeWidth="0.9" />
        <rect x="26" y="26" width="16" height="16" fill="#191e28" stroke="#64748b55" strokeWidth="0.8" />
        <rect x="-6" y="-30" width="24" height="18" fill="#2a161b" stroke="#f8717166" strokeWidth="0.9" />
        <rect x="-46" y="-36" width="20" height="18" fill="#2a161b" stroke="#f8717166" strokeWidth="0.9" />
        {target && (
          <>
            <line x1={pos.x} y1={pos.z} x2={target.pos[0]} y2={target.pos[1]} stroke="#f59e0b88" strokeWidth="1.2" strokeDasharray="2.5 2.5" />
            <circle cx={target.pos[0]} cy={target.pos[1]} r="3.2" fill="#f59e0b" />
          </>
        )}
        <g transform={`translate(${pos.x}, ${pos.z}) rotate(${deg})`}>
          <polygon points="0,-5.5 3.4,3.6 0,1.6 -3.4,3.6" fill="#fbbf24" stroke="#090b10" strokeWidth="0.8" />
        </g>
      </svg>
      <span className="mm-tag"><kbd>M</kbd> PETA</span>
    </button>
  );
}

// v0.10.0: live objective distance for the HUD mission card. Polls (400ms,
// getState-based) instead of per-frame store subscriptions — position changes
// every frame but the readout only needs meter-ish resolution.
export function useObjective(): { target: WaypointTarget | null; dist: number } {
  const [state, setState] = useState<{ target: WaypointTarget | null; dist: number }>({ target: null, dist: 0 });
  useEffect(() => {
    let alive = true;
    const tick = () => {
      if (!alive) return;
      const quests = useQuests.getState().quests;
      const game = useGame.getState();
      const { x, z } = usePlayer.getState();
      const q = pickActiveQuest(quests);
      const target = q && game.scene === 'campus' ? questTargetFor(q, { visited: game.visitedZones, px: x, pz: z }) : null;
      setState((prev) => {
        const dist = Math.round(distanceToTarget(target, x, z));
        if (
          prev.target?.questId === target?.questId &&
          prev.target?.zoneId === target?.zoneId &&
          prev.dist === dist
        ) {
          return prev; // avoid churn
        }
        return { target, dist };
      });
    };
    tick();
    const id = window.setInterval(tick, 400);
    return () => {
      alive = false;
      window.clearInterval(id);
    };
  }, []);
  return state;
}

function Meter({ label, value, color, width }: { label: string; value: string; color: 'red' | 'amber' | 'cyan' | 'green'; width: string }) {
  return (
    <div className="meter">
      <div><span>{label}</span><b>{value}</b></div>
      <i><b className={color} style={{ width }} /></i>
    </div>
  );
}

// HUD eksplorasi — implementasi mockup Stitch "03-exploration":
// top bar (brand + jam), kartu vitals, kartu misi, tag zona,
// prompt interaksi ber-bracket, dan chip kontrol bawah.
// v0.14.0: kartu misi punya pilihan navigasi [TELEPORT] / [JALAN].
export function Hud() {
  // Bolt optimization: Math.round() prevents 60fps re-renders during fractional regen
  const hp = usePlayer((s) => Math.round(s.hp));
  const maxHp = usePlayer((s) => s.maxHp);
  const focus = usePlayer((s) => Math.round(s.focus));
  const maxFocus = usePlayer((s) => s.maxFocus);
  const clock = useGame((s) => s.clock);
  const zone = useGame((s) => s.currentZone);
  const interactTarget = useGame((s) => s.interactTarget);
  const chapter = useStory((s) => s.chapter);
  const gameMode = useGame((s) => s.mode);
  const lastHit = useCombat((s) => s.lastPlayerHitAt);
  const hurtFlash = Date.now() - lastHit < 400;
  // v0.10.0: waypoint-backed mission card — title, objective AND live distance
  const { target, dist } = useObjective();
  const activeQuest = target ? QUESTS.find((q) => q.id === target.questId) ?? null : null;
  // v0.14.0: mission navigation (Task 1). Teleport memindahkan Ren ke target
  // via requestScene (fade out → place → fade in) — objective TIDAK otomatis
  // selesai; kondisi objective tetap dievaluasi sistem yang ada (zona/flag/
  // periode). Walk tidak mengambil alih kontrol — waypoint ◆ + jarak di HUD
  // sudah aktif, jadi cukup menegaskan arah ke pemain.
  const [walkHint, setWalkHint] = useState(false);
  const walkTimerRef = useRef<number | null>(null);
  useEffect(() => () => {
    if (walkTimerRef.current !== null) window.clearTimeout(walkTimerRef.current);
  }, []);
  const sceneLoading = useGame((s) => s.sceneLoading);
  const teleportToMission = () => {
    const g = useGame.getState();
    if (!target || g.sceneLoading) return;
    audio.click();
    g.requestScene('campus', [target.pos[0], target.pos[1] + 1.4]);
    g.notify(`Menuju misi: ${target.label}`, 'info');
  };
  const walkToMission = () => {
    if (!target) return;
    audio.click();
    setWalkHint(true);
    if (walkTimerRef.current !== null) window.clearTimeout(walkTimerRef.current);
    walkTimerRef.current = window.setTimeout(() => {
      setWalkHint(false);
      walkTimerRef.current = null;
    }, 3200);
    useGame.getState().notify(`Ikuti penanda ◆ ke ${target.label} (${dist}m)`, 'info');
  };

  return (
    <div className={`minimal-hud ${hurtFlash ? 'hurt' : ''}`}>
      <header className="hud-top">
        <span className="hud-brand">CHAOS <i>//</i> 01</span>
        <span className="hud-act">ACT I <i>//</i> {`BAB ${chapter}`}</span>
        <span className="spacer" />
        <div className="hud-clock">
          <b>{DAYS[clock.day]}</b> {formatHhmm(clock.minutes)} WIB
          <i>//</i>
          <span className="period">{periodFor(clock.minutes).label}</span>
        </div>
        <div className="hud-avatar">R</div>
      </header>

      <div className="vitals">
        <div className="vitals-head">
          <b>REN</b>
          <span>LVL 01 // KELAS 12-B</span>
        </div>
        <Meter label="HP" value={`${Math.round(hp)} / ${maxHp}`} color="red" width={`${(hp / maxHp) * 100}%`} />
        <Meter label="FOKUS" value={`${Math.round(focus)} / ${maxFocus}`} color="amber" width={`${Math.max(0, Math.min(100, (focus / Math.max(1, maxFocus)) * 100))}%`} />
      </div>

      <div className={`obj-card ${walkHint ? 'walk-hint' : ''}`}>
        <div className="obj-marker">M</div>
        <div className="obj-body">
          <b>{activeQuest?.type === 'side' ? 'MISI SAMPINGAN' : 'MISI UTAMA'}</b>
          <strong>{activeQuest ? activeQuest.objective : 'Ikuti alur cerita'}</strong>
          <span>
            {activeQuest ? activeQuest.title : 'PROLOG SMA YUSON'}
            {target && <i className="obj-dist">{dist > 4 ? ` // ${dist}m` : ' // DI SINI'}</i>}
          </span>
          {target && (
            <span className="obj-actions">
              <button onClick={teleportToMission} disabled={sceneLoading} title="Pindah langsung ke lokasi misi">
                TELEPORT
              </button>
              <button onClick={walkToMission} title="Tandai arah — jalan sendiri via waypoint">
                JALAN
              </button>
            </span>
          )}
        </div>
      </div>

      {zone && (
        <div className="zone-tag">
          LOKASI <b>//</b> {ZONE_BY_ID[zone]?.label ?? ''}
        </div>
      )}

      {gameMode === 'GAMEPLAY' && <MiniMap target={target} />}

      {(gameMode === 'GAMEPLAY' || gameMode === 'COMBAT') && (
        <div className="fp-crosshair" />
      )}

      {interactTarget && (
        <button
          type="button"
          className="interact brackets"
          onClick={() => { audio.click(); input.injectPress('interact'); }}
        >
          <kbd>E</kbd> BICARA <i>//</i> <span>{interactTarget.toUpperCase()}</span>
        </button>
      )}

      <footer className="hud-controls">
        <span><kbd>WASD</kbd> GERAK</span>
        <span><kbd>SHIFT</kbd> LARI</span>
        <span><kbd>SPACE</kbd> LOMPAT</span>
        <span><kbd>LMB</kbd> SERANG</span>
        <span><kbd>E</kbd> INTERAKSI</span>
        <span><kbd>ESC</kbd> JEDA</span>
      </footer>
    </div>
  );
}

export function Notifications() {
  const notifications = useGame((s) => s.notifications);
  const dismiss = useGame((s) => s.dismissNotification);

  // review-fix: dulu efek ini memutar suara untuk "notifikasi terbaru" setiap
  // kali daftar berubah — saat toast terbaru ditutup, toast LAMA jadi
  // "terbaru" dan suaranya terputar ulang. Kini suara hanya untuk id baru,
  // dan tiap toast punya timer tutup sendiri.
  const lastSounded = useRef(0);
  const timers = useRef(new Map<number, number>());
  useEffect(() => {
    for (const n of notifications) {
      if (n.id > lastSounded.current) {
        lastSounded.current = n.id;
        notifySound(n.kind);
      }
      if (!timers.current.has(n.id)) {
        timers.current.set(n.id, window.setTimeout(() => {
          timers.current.delete(n.id);
          dismiss(n.id);
        }, 3600));
      }
    }
  }, [notifications, dismiss]);
  useEffect(() => () => {
    for (const t of timers.current.values()) window.clearTimeout(t);
    timers.current.clear();
  }, []);

  return (
    <div className="notifications">
      {notifications.map((n) => (
        <div key={n.id} className={`notif kind-${n.kind}`} onClick={() => dismiss(n.id)}>{n.text}</div>
      ))}
    </div>
  );
}

// Combat HUD — implementasi mockup Stitch "08-combat":
// panel pemain kiri-atas, panel musuh kanan-atas, chip mode tengah,
// bar aksi kanan-bawah.
export function CombatHud() {
  const enemies = useCombat((s) => s.enemies);
  const index = useCombat((s) => s.index);
  const activeIndices = useCombat.getState().activeIndices();
  const aliveActive = activeIndices.filter((i) => (enemies[i]?.hp ?? 0) > 0);
  const cur = enemies[index] ?? enemies[aliveActive[0] ?? activeIndices[0] ?? 0];
  const wave = useCombat.getState().wave();
  const waitingBimo = wave === 'grunts' && enemies.length > activeIndices.length;
  // Bolt optimization: Math.round() prevents 60fps re-renders during fractional regen
  const hp = usePlayer((s) => Math.round(s.hp));
  const maxHp = usePlayer((s) => s.maxHp);
  const focus = usePlayer((s) => Math.round(s.focus));
  const maxFocus = usePlayer((s) => s.maxFocus);
  const invItems = useInventory((s) => s.items);

  // Quick-use consumables selama combat (tombol [1] / [2] atau klik)
  const quickItems = COMBAT_QUICK_PRIORITY
    .filter((id) => invItems.includes(id))
    .slice(0, 2)
    .map((id) => ITEM_BY_ID[id])
    .filter((it): it is NonNullable<typeof it> => Boolean(it && it.use));

  const useQuickItem = (id: string) => {
    const it = ITEM_BY_ID[id];
    if (!it?.use || !useInventory.getState().has(id)) return;
    audio.click();
    const eff = it.use;
    if (eff.hp) usePlayer.getState().heal(eff.hp);
    if (eff.maxFocusBoost) usePlayer.getState().boostMaxFocus(eff.maxFocusBoost);
    if (eff.focus) usePlayer.getState().addFocus(eff.focus);
    useInventory.getState().remove(id);
    const parts: string[] = [];
    if (eff.hp) parts.push(`+${eff.hp} HP`);
    if (eff.focus) parts.push(`+${eff.focus} Fokus`);
    if (eff.maxFocusBoost) parts.push(`+${eff.maxFocusBoost} Maks Stamina`);
    useGame.getState().notify(`${it.name} dipakai (${parts.join(', ')})`, 'info');
  };

  // v0.15.2: tandai body saat combat — notifikasi digeser turun supaya tidak
  // menumpuk panel darah musuh (anti-bertumpuk; CSS body.in-combat).
  const [windup, setWindup] = useState(false);
  const [hitConfirm, setHitConfirm] = useState(false);

  useEffect(() => {
    document.body.classList.add('in-combat');
    const iv = window.setInterval(() => {
      setWindup(anyEnemyWindup());
      setHitConfirm(Date.now() - playerCombat.lastHitAt < 220);
    }, 60);
    return () => {
      window.clearInterval(iv);
      document.body.classList.remove('in-combat');
    };
  }, []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.repeat) return;
      if (useGame.getState().mode !== 'COMBAT') return;
      if (e.code === 'Digit1' && quickItems[0]) {
        e.preventDefault();
        useQuickItem(quickItems[0].id);
      } else if (e.code === 'Digit2' && quickItems[1]) {
        e.preventDefault();
        useQuickItem(quickItems[1].id);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [invItems]);

  const lowHp = hp / Math.max(1, maxHp) <= 0.3;
  const enemyLowHp = cur ? cur.hp / Math.max(1, cur.maxHp) <= 0.3 : false;

  return (
    <div className={`combat-ui ${lowHp ? 'low-hp' : ''} ${windup ? 'enemy-windup' : ''}`}>
      <div className="cb-top">
        <div className={`cb-panel player ${lowHp ? 'danger' : ''}`}>
          <div className="cb-head">
            <span className="cb-avatar player-av">R</span>
            <div className="cb-id">
              <b>REN PRATAMA</b>
              <span>12-B // STREET BRAWLER</span>
            </div>
          </div>
          <div className="cb-meters">
            <Meter label="HP" value={`${Math.round(hp)} / ${maxHp}`} color="red" width={`${Math.max(0, Math.min(100, (hp / maxHp) * 100))}%`} />
            <Meter label="FOKUS" value={`${Math.round(focus)} / ${maxFocus}`} color="amber" width={`${Math.max(0, Math.min(100, (focus / Math.max(1, maxFocus)) * 100))}%`} />
          </div>
        </div>
        <div className="cb-mid">
          <span className="cb-mode">
            {aliveActive.length > 1 ? <>SKIRMISH <i>//</i> KEROYOKAN</> : wave === 'boss' ? <>BOSS <i>//</i> DUEL</> : <>SKIRMISH <i>//</i> DUEL</>}
          </span>
          <span className="cb-round">
            {aliveActive.length > 1
              ? `1 VS ${aliveActive.length}${waitingBimo ? ' · BIMO MENUNGGU' : ''}`
              : waitingBimo
                ? `SISA ${aliveActive.length} · BIMO MENUNGGU`
                : '1 VS 1'}
          </span>
        </div>
        {cur && (
          <div className={`cb-panel enemy ${enemyLowHp ? 'danger' : ''}`}>
            <div className="cb-head">
              <div className="cb-id">
                <b>{cur.name.toUpperCase()}</b>
                <span>
                  {aliveActive.length > 1
                    ? `${aliveActive.length} LAWAN AKTIF`
                    : wave === 'boss'
                      ? 'BOSS AKTIF'
                      : 'TARGET AKTIF'}
                </span>
              </div>
              <span className="cb-avatar enemy-av">{cur.name[0]?.toUpperCase() ?? '!'}</span>
            </div>
            <div className="cb-meters">
              {activeIndices.map((idx) => {
                const e = enemies[idx];
                if (!e) return null;
                return (
                  <Meter
                    key={e.id}
                    label={activeIndices.length > 1 ? e.name.toUpperCase() : 'HP LAWAN'}
                    value={`${Math.max(0, Math.round(e.hp))} / ${e.maxHp}`}
                    color="red"
                    width={`${Math.max(0, Math.min(100, (e.hp / e.maxHp) * 100))}%`}
                  />
                );
              })}
            </div>
          </div>
        )}
      </div>
      {windup && (
        <div className="cb-telegraph" role="status">
          <span>!</span> SERANGAN MASUK — TANGKIS / ELAK
        </div>
      )}
      <div className={`fp-crosshair cb-crosshair ${hitConfirm ? 'hit' : ''}`} />
      {quickItems.length > 0 && (
        <div className="cb-quick-items" aria-label="Item cepat pertarungan">
          {quickItems.map((it, idx) => (
            <button
              key={it.id}
              type="button"
              className="cb-qitem"
              onClick={() => useQuickItem(it.id)}
              title={it.desc}
            >
              <kbd>{idx + 1}</kbd> {it.name.toUpperCase()}
              <i>
                {it.use?.hp ? ` +${it.use.hp} HP` : ''}
                {it.use?.focus ? ` +${it.use.focus} FOKUS` : ''}
              </i>
            </button>
          ))}
        </div>
      )}
      <div className="cb-actions">
        <span><kbd>LMB</kbd> PUKUL</span>
        <span><kbd>Q</kbd> HEAVY <i>−10</i></span>
        <span><kbd>RMB</kbd> TANGKIS</span>
        <span><kbd>SHIFT</kbd> MENGELAK <i>−6</i></span>
      </div>
    </div>
  );
}
