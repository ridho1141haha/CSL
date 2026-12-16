import { useEffect, useRef, useState, type ReactNode } from 'react';
import { useGame } from '../../stores/gameStore';
import { usePlayer } from '../../stores/playerStore';
import { useStats } from '../../stores/statsStore';
import { useStory } from '../../stores/storyStore';
import { useSocial } from '../../stores/socialStore';
import { useQuests } from '../../stores/questStore';
import { useInventory } from '../../stores/inventoryStore';
import { useSettings } from '../../stores/settingsStore';
import { QUALITY_LABELS } from '../../game/quality';
import { QUESTS } from '../../data/quests';
import { ITEM_BY_ID } from '../../data/items';
import { NPCS } from '../../data/npcs';
import { SCENES, ZONE_BY_ID } from '../../data/world';
import { STUDY_QUESTIONS } from '../../data/chapters';
import { HIDDEN_EVENTS } from '../../data/hiddenEvents';
import { isDiscovered, HIDDEN_EVENT_COUNT } from '../../game/systems/hiddenEvents';
import { relLabel } from '../../game/systems/relationship';
import { repLabel } from '../../game/systems/reputation';
import { DAYS, formatHhmm } from '../../game/systems/time';
import { pickActiveQuest, questTargetFor, distanceToTarget } from '../../game/waypoint';
import { saveGame, deleteSave, hasSave, slotInfo, SAVE_SLOTS, type SlotId } from '../../game/save';
import { loadGame } from '../../game/loadFlow';
import { applyEffects } from '../../game/systems/effects';
import { scoreStudy } from '../../game/systems/study';
import { audio } from '../../game/audio';

// Shared full-screen menu shell with keyboard navigation (arrows/WASD, Esc).
// Shell mengikuti bahas desain Stitch: eyebrow mono + judul display + footer hint.
export function FullMenu({ title, onClose, children, eyebrow = 'DOSSIER // YUSON_SYS_V1.04' }: { title: ReactNode; onClose: () => void; children: ReactNode; eyebrow?: string }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const first = el.querySelector('button');
    first?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
      }
      if (['ArrowDown', 'ArrowUp', 'ArrowLeft', 'ArrowRight'].includes(e.key)) {
        const btns = Array.from(el.querySelectorAll('button')) as HTMLButtonElement[];
        const idx = btns.indexOf(document.activeElement as HTMLButtonElement);
        if (idx >= 0) {
          e.preventDefault();
          const nextIdx = e.key === 'ArrowDown' ? (idx + 1) % btns.length : (idx - 1 + btns.length) % btns.length;
          btns[nextIdx]?.focus();
        }
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  return (
    <div className="full-menu" ref={ref}>
      <header>
        <span className="fm-eyebrow">
          <span className="eyebrow">CHAOS // 01</span>
          <span className="eyebrow" style={{ color: 'var(--faint)' }}>{eyebrow}</span>
        </span>
        <h1>{title}</h1>
        <button onClick={() => { audio.click(); onClose(); }}>TUTUP <span className="fm-close-kbd">[ESC]</span></button>
      </header>
      <main>{children}</main>
      <footer className="fm-foot">
        <span><kbd>ESC</kbd> KEMBALI</span>
        <span><kbd>↑↓←→</kbd> NAVIGASI</span>
        <span className="right">CHAOS SCHOOL LIFE // UI STITCH</span>
      </footer>
    </div>
  );
}

// Status — implementasi mockup Stitch "04-status" (TACTICAL DOSSIER):
// kartu identitas kiri, deretan vitals 3 kolom kanan, chip metrik, catatan.
export function StatusPanel() {
  // v0.17.0 (audit L1): field selectors — the whole-store subscriptions here
  // re-rendered on EVERY playerStore write (incl. throttled position updates).
  // ⚡ Bolt optimization: Math.round() prevents 60fps re-renders during fractional regen
  const hp = usePlayer((s) => Math.round(s.hp));
  const maxHp = usePlayer((s) => s.maxHp);
  const focus = usePlayer((s) => Math.round(s.focus));
  const maxFocus = usePlayer((s) => s.maxFocus);
  const academic = useStats((s) => s.academic);
  const violence = useStats((s) => s.violence);
  const diplomacy = useStats((s) => s.diplomacy);
  const reputation = useStats((s) => s.reputation);
  const flags = useStory((s) => s.flags.length);
  const clock = useGame((s) => s.clock);
  const rel = useSocial((s) => s.relationships);
  // v0.17.0: story average derives from the NPC registry (storyCast flag,
  // Pak Budi excluded — preserved behavior). Was hardcoded aris+siti+bimo/3.
  const cast = NPCS.filter((n) => n.storyCast);
  const relAvg = Math.round(cast.reduce((a, n) => a + (rel[n.id] ?? 0), 0) / Math.max(1, cast.length));
  const violenceTag = violence < 30 ? 'TERKENDALI' : violence < 60 ? 'MEMPRIHATINKAN' : 'TIDAK STABIL';
  const meter = (v: number, max: number, color: string) => (
    <div className="meter">
      <i><b className={color} style={{ width: `${Math.max(0, Math.min(100, (v / max) * 100))}%` }} /></i>
    </div>
  );
  return (
    <section className="dossier">
      <div className="sec-head">PERSONNEL ACADEMIC RECORD <span className="right">DIPERBARUI // {DAYS[clock.day]} {formatHhmm(clock.minutes)} WIB</span></div>
      <div className="dossier-grid">
        <aside className="dossier-aside panel-cut">
          <div className="dossier-frame"><span className="dossier-initial">R</span></div>
          <div className="dossier-id">
            <h3>REN PRATAMA</h3>
            <span className="sub">NIS 23090188 // KELAS 12-B</span>
            <div className="tag-row">
              <span className="chip chip-amber">MURID PINDAHAN</span>
              <span className="chip">KELAS 12-B</span>
              <span className="chip chip-cyan">{repLabel(reputation, { violence, diplomacy })}</span>
            </div>
            <div className="dossier-mini">
              <span>HARI SEKOLAH <b>{clock.day + 1} / {DAYS.length}</b></span>
              <span>STORY FLAGS <b>{flags}</b></span>
              <span>REPUTASI <b>{repLabel(reputation, { violence, diplomacy })}</b></span>
              <span>SINERGI SOSIAL <b>{relAvg >= 0 ? `+${relAvg}` : relAvg}</b></span>
            </div>
          </div>
        </aside>
        <div className="dossier-main">
          <div className="vitals3">
            <div className="v3-card c-red">
              <div className="v3-head"><span>VITALITY // HP</span><b>{Math.round(hp)}<em> / {maxHp}</em></b></div>
              {meter(hp, maxHp, 'red')}
              <span className="v3-sub">COMBAT ENDURANCE // DAYA TAHAN FISIK</span>
            </div>
            <div className="v3-card c-amber">
              <div className="v3-head"><span>MENTAL // FOKUS</span><b>{Math.round(focus)}<em> / {maxFocus}</em></b></div>
              {meter(focus, maxFocus, 'amber')}
              <span className="v3-sub">DECISION INTUITION // KEJERNIHAN KEPUTUSAN</span>
            </div>
            <div className="v3-card c-cyan">
              <div className="v3-head"><span>AKADEMIK // GPA</span><b>{academic}<em> / 100</em></b></div>
              {meter(academic, 100, 'cyan')}
              <span className="v3-sub">SCHOLASTIC STATUS // STATUS KELULUSAN</span>
            </div>
          </div>
          <div className="vitals3">
            <div className="v3-card c-red">
              <div className="v3-head"><span>KEKERASAN // VIOLENCE</span><b>{violence}<em>%</em></b></div>
              {meter(violence, 100, 'red')}
              <span className="v3-sub">INSTINK BERTAHAN // {violenceTag}</span>
            </div>
            <div className="v3-card c-green">
              <div className="v3-head"><span>DIPLOMASI // DIPL</span><b>{diplomacy}<em> / 100</em></b></div>
              {meter(diplomacy, 100, 'green')}
              <span className="v3-sub">NEGOSIASI & BICARA // JALAN DAMAI</span>
            </div>
            <div className="v3-card">
              <div className="v3-head"><span>PROFIL SIKAP</span></div>
              <div className="metric-row">
                <span className="chip">SIKAP: <b>AKTIF</b></span>
                <span className="chip">AMBISI: <b>{academic >= 70 ? 'TINGGI' : academic >= 40 ? 'SEDANG' : 'RENDAH'}</b></span>
                <span className="chip">TAHAP: <b>LEVEL 01</b></span>
              </div>
              <span className="v3-sub">KESIMPULAN WALI KELAS // OBSERVASI</span>
            </div>
          </div>
          <div className="dossier-note">
            <b>Catatan observasi:</b> murid pindahan dengan profil psikologis stabil —
            terpantau mampu menjaga ketenangan di bawah tekanan sosial sekolah baru.
            Perkembangan relasi dengan elemen kelas 12-B perlu dipantau pekan ini.
          </div>
        </div>
      </div>
    </section>
  );
}

// Relationships — implementasi bagian "CAMPUS SYNDICATE & RELATIONSHIP LOG"
// dari mockup Stitch "04-status": kartu per karakter + kutipan + meter relasi.
// v0.17.0: per-NPC quote/chip live on NpcDef (relQuote/relTag) — the local
// REL_QUOTES/REL_TAGS literal tables are gone; a new cast member needs no UI
// edit (missing relQuote falls back to '…….' exactly as before).

export function RelationshipsPanel() {
  const relationships = useSocial((s) => s.relationships);
  return (
    <div className="relationship-list">
      <div className="sec-head">CAMPUS SYNDICATE & RELATIONSHIP LOG <span className="right">DATA RELASI // PERSISTEN</span></div>
      {NPCS.map((n) => {
        const v = relationships[n.id] ?? 0;
        const pct = Math.max(0, Math.min(100, ((v + 100) / 200) * 100));
        const tone = v < -10 ? 'hostile' : v >= 40 ? 'warm' : '';
        const tag = n.relTag ?? { text: 'SISWA', cls: '' };
        return (
          <div className="relationship-row" key={n.id}>
            <div className="rel-top">
              <span className="portrait" style={{ background: n.color }}>{n.name[0]}</span>
              <div className="rel-info">
                <strong>{n.name}</strong>
                <span>{n.role} // SMA YUSON</span>
              </div>
            </div>
            <p className="rel-quote">{n.relQuote ?? '“…….”'}</p>
            <div className="rel-meter">
              <div className="track"><b className={tone} style={{ width: `${pct}%` }} /></div>
              <span className="rel-val">{v > 0 ? '+' : ''}{v}</span>
            </div>
            <div className="rel-tag">
              <span className={`chip ${tag.cls}`}>{tag.text}</span>
              <span className="chip">{relLabel(v)}</span>
            </div>
          </div>
        );
      })}
    </div>
  );
}

export function QuestsPanel() {
  const quests = useQuests((s) => s.quests);
  const discovered = HIDDEN_EVENTS.filter((e) => isDiscovered(e));
  const groups: [string, string][] = [['main', 'MAIN QUEST // MISI UTAMA'], ['side', 'SIDE QUEST // MISI SAMPINGAN']];
  const statusChip = (st: string) =>
    st === 'completed' ? <span className="chip chip-green q-status">SELESAI</span>
    : st === 'failed' ? <span className="chip chip-red q-status">GAGAL</span>
    : <span className="chip chip-amber q-status">AKTIF</span>;
  return (
    <div className="quest-list">
      {groups.map(([type, label]) => (
        <div key={type}>
          <div className="sec-head" style={{ marginBottom: 10 }}>{label}</div>
          {QUESTS.filter((q) => q.type === type).map((q) => {
            const st = quests[q.id] ?? 'locked';
            if (st === 'locked') return null;
            return (
              <div className={`quest-row st-${st}`} key={q.id}>
                <div className="q-top">
                  <strong>{q.title}</strong>
                  {statusChip(st)}
                </div>
                <span>{st === 'completed' ? 'Tujuan tercapai. Catatan arsip ditutup.' : st === 'failed' ? 'Peluang hilang. Arsip ditandai merah.' : q.objective}</span>
              </div>
            );
          })}
        </div>
      ))}
      {/* hidden events journal (mentor feedback #5) — rewards exploration */}
      <div>
        <div className="sec-head" style={{ marginBottom: 10 }}>
          TEMUAN TERSEMBUNYI <span className="right">{discovered.length} / {HIDDEN_EVENT_COUNT} DITEMUKAN</span>
        </div>
        {discovered.map((e) => (
          <div className="quest-row st-completed" key={e.id}>
            <div className="q-top">
              <strong>{e.title}</strong>
              <span className="chip chip-cyan q-status">TERCATAT</span>
            </div>
            <span>Temuan opsional. Detailnya tersimpan di arsip pribadi Ren.</span>
          </div>
        ))}
        {!discovered.length && (
          <p className="empty">Belum ada. Bicara dengan orang. Menyimpang dari jalur. Yuson menyimpan lebih banyak daripada yang terlihat.</p>
        )}
      </div>
    </div>
  );
}

export function InventoryPanel() {
  const items = useInventory((s) => s.items);
  const [filter, setFilter] = useState<'all' | 'consumable' | 'equipment' | 'quest' | 'key' | 'misc'>('all');
  const shown = items.map((id) => ITEM_BY_ID[id]).filter(Boolean).filter((i) => filter === 'all' || i.category === filter);
  const useItem = (id: string) => {
    const item = ITEM_BY_ID[id];
    if (!item?.use) return;
    if (item.use.maxFocusBoost) {
      usePlayer.getState().boostMaxFocus(item.use.maxFocusBoost);
    }
    applyEffects([{ k: 'hp', delta: item.use.hp ?? 0 }, { k: 'stat', stat: 'focus', delta: item.use.focus ?? 0 }, { k: 'item', id, remove: true }]);
    audio.click();
  };
  return (
    <div className="inventory-panel">
      <div className="inv-filters">
        {(['all', 'consumable', 'equipment', 'quest', 'key', 'misc'] as const).map((f) => (
          <button key={f} className={filter === f ? 'active' : ''} onClick={() => { setFilter(f); audio.click(); }}>{f.toUpperCase()}</button>
        ))}
      </div>
      <div className="inv-grid">
        {shown.map((item) => (
          <div className="inv-item" key={item.id}>
            <strong>{item.name}</strong>
            <span className={`cat cat-${item.category}`}>{item.category}</span>
            <p>{item.desc}</p>
            {item.category === 'equipment' && (
              <span className="eq-passive">PASIF AKTIF · +5 ATK</span>
            )}
            {item.use && <button onClick={() => useItem(item.id)}>GUNAKAN</button>}
          </div>
        ))}
        {!shown.length && <p className="empty">Tidak ada item pada kategori ini.</p>}
      </div>
    </div>
  );
}

// Map — implementasi mockup Stitch "07-map" (SCHEMATIC CAMPUS OVERVIEW):
// header dengan tag scene, grid node, panel samping target & statistik.
// v0.10.0 fixes (feedback "fix fitur map"):
//   - hitungan zona dikunjungi kini PER-SCENE (dulu global — di atap bisa
//     muncul "20 / 2" karena visitedZones mencampur zona lintas scene)
//   - node zona yang berbagi titik pusat (Kelas 10-A / 12-A / 12-B Gedung B)
//     ditumpuk rapi dengan chip lantai, bukan menimpa satu sama lain
//   - marker TUJUAN mision aktif (sejalan dengan waypoint dunia) + sorotan
//     zona yang sedang diinjak + panah arah hadap Ren
//   - tag header mengikuti scene (GND / ROOF / GUDANG), bukan statis GND
const SCENE_TAG: Record<string, string> = { campus: 'GND', rooftop: 'ROOF', warehouse: 'GUDANG' };
const MAP_FLOOR_RX = /\s*\(Lantai (\d+)\)$/;

export function MapPanel() {
  // zustand v5: object-literal selectors create a new snapshot every poll and
  // crash React with "Maximum update depth exceeded" — select primitives.
  // ⚡ Bolt: Replace unthrottled usePlayer.subscribe with interval polling
  // Player position updates at 60fps causing map calculations to consume CPU unnecessarily.
  // Using a throttled setInterval for spatial checks prevents main thread flooding while
  // still providing a responsive map display.
  const [pos, setPos] = useState(() => {
    const s = usePlayer.getState();
    return { px: Math.round(s.x), pz: Math.round(s.z), facing: s.facing };
  });
  useEffect(() => {
    let alive = true;
    const tick = () => {
      if (!alive) return;
      const state = usePlayer.getState();
      setPos(prev => {
        const rx = Math.round(state.x);
        const rz = Math.round(state.z);
        // Only trigger React render if the rounded coordinates or facing angle changed
        if (prev.px === rx && prev.pz === rz && prev.facing === state.facing) return prev;
        return { px: rx, pz: rz, facing: state.facing };
      });
    };
    tick();
    const id = window.setInterval(tick, 400); // 400ms polling matches useObjective HUD
    return () => {
      alive = false;
      window.clearInterval(id);
    };
  }, []);
  const { px, pz, facing } = pos;
  const [selectedZoneId, setSelectedZoneId] = useState<string | null>(null);
  const sceneId = useGame((s) => s.scene);
  const sceneLoading = useGame((s) => s.sceneLoading);
  const visited = useGame((s) => s.visitedZones);
  const currentZone = useGame((s) => s.currentZone);
  const quests = useQuests((s) => s.quests);
  const def = SCENES[sceneId] ?? SCENES.campus;
  const b = def.bounds;

  const activeQuest = pickActiveQuest(quests);
  const target = activeQuest && sceneId === 'campus'
    ? questTargetFor(activeQuest, { visited, px, pz })
    : null;
  const targetDist = target ? Math.round(distanceToTarget(target, px, pz)) : 0;

  // scene-local coords → normalized 0..100 map coords (top = minZ / north)
  const toMapNum = (x: number, z: number): [number, number] => [
    50 + ((x - (b.minX + b.maxX) / 2) / (b.maxX - b.minX)) * 46,
    50 + ((z - (b.minZ + b.maxZ) / 2) / (b.maxZ - b.minZ)) * 44,
  ];
  const toMap = (x: number, z: number): [string, string] => {
    const [nx, nz] = toMapNum(x, z);
    return [`${nx}%`, `${nz}%`];
  };
  const svgRect = (x0: number, z0: number, x1: number, z1: number) => {
    const [lx, ty] = toMapNum(x0, z0);
    const [rx, by] = toMapNum(x1, z1);
    return { x: lx, y: ty, width: Math.max(0.1, rx - lx), height: Math.max(0.1, by - ty) };
  };

  // group zones that share a center so stacked floors don't overlap:
  // each extra member is offset vertically around the shared point
  const zoneGroups: { zone: (typeof def.zones)[number]; offset: number }[][] = [];
  const groupIndex = new Map<string, number>();
  def.zones.forEach((zone) => {
    const key = `${zone.center[0]}|${zone.center[1]}`;
    let gi = groupIndex.get(key);
    if (gi === undefined) {
      gi = zoneGroups.length;
      groupIndex.set(key, gi);
      zoneGroups.push([]);
    }
    zoneGroups[gi].push({ zone, offset: 0 });
  });
  zoneGroups.forEach((members) => {
    members.forEach((m, idx) => {
      m.offset = (idx - (members.length - 1) / 2) * 19; // px, ± around center
    });
  });

  const visitedInScene = def.zones.filter((z) => visited.includes(z.id)).length;
  // facing = atan2(dx, dz) (model forward +z) → compass clockwise from north(-z)
  const headingDeg = (Math.atan2(Math.sin(facing), -Math.cos(facing)) * 180) / Math.PI;
  const selectedZone = selectedZoneId ? def.zones.find((z) => z.id === selectedZoneId) ?? null : null;
  const selectedDist = selectedZone
    ? Math.round(Math.hypot(selectedZone.center[0] - px, selectedZone.center[1] - pz))
    : 0;
  const [renMx, renMy] = toMapNum(px, pz);
  const tgtMap = target ? toMapNum(target.pos[0], target.pos[1]) : null;

  const teleportToZone = (zone: (typeof def.zones)[number]) => {
    const g = useGame.getState();
    if (sceneId !== 'campus' || g.sceneLoading) return;
    audio.click();
    g.setMode('GAMEPLAY');
    g.requestScene('campus', [zone.center[0], zone.center[1] + 1.2]);
    g.notify(`Fast travel: ${zone.label}`, 'info');
  };

  return (
    <div className="map-wrap">
      <section className="map-panel panel-cut">
        <div className="map-head">
          <span className="mh-tag">MAP // {SCENE_TAG[sceneId] ?? 'GND'}</span>
          <b>{sceneId === 'campus' ? 'PETA DENAH SMA YUSON' : def.label.toUpperCase()}</b>
          <span className="right">
            <span className="chip">ZONA: {def.zones.length}</span>
            <span className="chip chip-cyan">DIKUNJUNGI: {visitedInScene}</span>
          </span>
        </div>
        <div className="map-grid">
          {activeQuest && <div className="map-objective">OBJEKTIF: {activeQuest.objective}</div>}
          <div className="map-compass" aria-hidden="true"><span>U</span><i>▲</i></div>
          <div className="map-scale" aria-hidden="true"><i /><span>10M</span></div>

          <svg className="map-svg" viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
            <defs>
              <pattern id="mapHazard" width="3" height="3" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
                <line x1="0" y1="0" x2="0" y2="3" stroke="#f59e0b33" strokeWidth="0.7" />
              </pattern>
            </defs>
            {sceneId === 'campus' ? (
              <>
                {/* Jalan Depan + Marka + Zebra Cross */}
                <rect {...svgRect(-48, 46, 48, 54)} className="msvg-road" />
                <line x1={toMapNum(-46, 50)[0]} y1={toMapNum(-46, 50)[1]} x2={toMapNum(46, 50)[0]} y2={toMapNum(46, 50)[1]} className="msvg-road-dash" />
                <rect {...svgRect(4.5, 46.5, 9.5, 53.5)} className="msvg-zebra" />

                {/* Pagar Depan + Bukaan Gerbang */}
                <line x1={toMapNum(-48, 45.95)[0]} y1={toMapNum(-48, 45.95)[1]} x2={toMapNum(4, 45.95)[0]} y2={toMapNum(4, 45.95)[1]} className="msvg-fence" />
                <line x1={toMapNum(10, 45.95)[0]} y1={toMapNum(10, 45.95)[1]} x2={toMapNum(48, 45.95)[0]} y2={toMapNum(48, 45.95)[1]} className="msvg-fence" />

                {/* Halaman Utama + Tiang Bendera + Lorong Kantin */}
                <rect {...svgRect(-10, 28, 24, 45)} className="msvg-plaza" />
                <circle cx={toMapNum(7, 36)[0]} cy={toMapNum(7, 36)[1]} r="0.9" className="msvg-flag" />
                <rect {...svgRect(10.75, 0.75, 21.25, 5.35)} className="msvg-plaza" />

                {/* Lapangan Olahraga + Garis Tengah + Lingkaran */}
                <rect {...svgRect(-44, 4, -22, 26)} className="msvg-field" />
                <line x1={toMapNum(-44, 15)[0]} y1={toMapNum(-44, 15)[1]} x2={toMapNum(-22, 15)[0]} y2={toMapNum(-22, 15)[1]} className="msvg-field-line" />
                <ellipse cx={toMapNum(-33, 15)[0]} cy={toMapNum(-33, 15)[1]} rx="3.4" ry="3.2" className="msvg-field-line" />

                {/* Gedung Utama + Sekat Ruang (Kelas 12-B / Lobi / Ruang Guru) */}
                <rect {...svgRect(-16, 4, 16, 28)} className="msvg-bldg" />
                <line x1={toMapNum(-16, 16)[0]} y1={toMapNum(-16, 16)[1]} x2={toMapNum(16, 16)[0]} y2={toMapNum(16, 16)[1]} className="msvg-room-div" />
                <line x1={toMapNum(0, 4)[0]} y1={toMapNum(0, 4)[1]} x2={toMapNum(0, 16)[0]} y2={toMapNum(0, 16)[1]} className="msvg-room-div" />
                <rect {...svgRect(-4, -2, 4, 4)} className="msvg-bldg-sec" />

                {/* Kantin, Perpustakaan, Gedung B */}
                <rect {...svgRect(22, 2, 34, 14)} className="msvg-bldg" />
                <rect {...svgRect(23, 16, 39, 24)} className="msvg-bldg" />
                <rect {...svgRect(24, -16, 44, -2)} className="msvg-bldg-accent" />

                {/* Area Parkir + Garis Slot */}
                <rect {...svgRect(26, 26, 42, 42)} className="msvg-parking" />
                {[29, 32, 35, 38].map((pxLine) => (
                  <line
                    key={pxLine}
                    x1={toMapNum(pxLine, 27.5)[0]}
                    y1={toMapNum(pxLine, 27.5)[1]}
                    x2={toMapNum(pxLine, 33)[0]}
                    y2={toMapNum(pxLine, 33)[1]}
                    className="msvg-room-div"
                  />
                ))}

                {/* Gang Belakang & Gudang Tua (Zona Rawan) */}
                <rect {...svgRect(-6, -30, 18, -12)} className="msvg-danger" />
                <rect {...svgRect(-46, -36, -26, -18)} className="msvg-danger" />
              </>
            ) : (
              <rect {...svgRect(b.minX + 1, b.minZ + 1, b.maxX - 1, b.maxZ - 1)} className="msvg-bldg" />
            )}

            {/* Garis rute aktif dari Ren ke Tujuan */}
            {tgtMap && (
              <line x1={renMx} y1={renMy} x2={tgtMap[0]} y2={tgtMap[1]} className="map-route-line" />
            )}
          </svg>

          {zoneGroups.flat().map(({ zone, offset }) => {
            const [left, top] = toMap(zone.center[0], zone.center[1]);
            const fl = zone.label.match(MAP_FLOOR_RX);
            const name = zone.label.replace(MAP_FLOOR_RX, '');
            const isCurrent = zone.id === currentZone;
            const isTarget = target?.zoneId === zone.id;
            const isSelected = zone.id === selectedZoneId;
            return (
              <button
                key={zone.id}
                type="button"
                className={`node ${visited.includes(zone.id) ? '' : 'unvisited'} ${isCurrent ? 'current' : ''} ${isTarget ? 'target' : ''} ${isSelected ? 'selected' : ''}`}
                style={{ left, top, transform: `translate(-50%, calc(-50% + ${offset}px))` }}
                onClick={() => { audio.click(); setSelectedZoneId(zone.id); }}
                title={`Pilih zona ${zone.label}`}
              >
                {name.toUpperCase()}
                {fl && <em className="fl">L{fl[1]}</em>}
              </button>
            );
          })}
          {target && (
            <div className="map-target" style={{ left: toMap(target.pos[0], target.pos[1])[0], top: toMap(target.pos[0], target.pos[1])[1] }}>
              ◆ TUJUAN
            </div>
          )}
          <div className="map-player" style={{ left: toMap(px, pz)[0], top: toMap(px, pz)[1] }}>
            <i className="map-heading" style={{ transform: `rotate(${headingDeg}deg)` }} />
          </div>
        </div>
      </section>
      <aside className="map-side">
        <div className="panel-cut">
          <span className="ms-title">// TARGET AKTIF</span>
          <div className="ms-target">{activeQuest ? activeQuest.title : 'JELAJAHI SEKOLAH'}</div>
          {target && (
            <div className="ms-target-loc">{target.label.toUpperCase()} · {targetDist} M</div>
          )}
        </div>
        {selectedZone && (
          <div className="panel-cut ms-selected">
            <span className="ms-title">// ZONA DIPILIH</span>
            <div className="ms-sel-name">{selectedZone.label.toUpperCase()}</div>
            <div className="ms-row"><span>JARAK</span><b>{selectedDist} M</b></div>
            <div className="ms-row"><span>STATUS</span><b>{visited.includes(selectedZone.id) ? 'DIKUNJUNGI' : 'BELUM DIJELAJAH'}</b></div>
            {sceneId === 'campus' && !selectedZone.y && (
              <button
                type="button"
                className="ms-tp-btn"
                disabled={sceneLoading}
                onClick={() => teleportToZone(selectedZone)}
              >
                TELEPORT KE ZONA INI
              </button>
            )}
          </div>
        )}
        <div className="panel-cut">
          <span className="ms-title">// VEKTOR NAVIGASI</span>
          <div className="ms-row"><span>SCENE</span><b>{def.label.toUpperCase()}</b></div>
          <div className="ms-row"><span>POSISI REN</span><b>X {Math.round(px)} · Z {Math.round(pz)}</b></div>
          <div className="ms-row"><span>ZONA DIKUNJUNGI</span><b>{visitedInScene} / {def.zones.length}</b></div>
          {currentZone && <div className="ms-row"><span>SEDANG DI</span><b>{ZONE_BY_ID[currentZone]?.label.toUpperCase() ?? '—'}</b></div>}
        </div>
        <div className="panel-cut">
          <span className="ms-title">// LEGENDA</span>
          <div className="map-legend">
            <span className="chip chip-amber">POSISI REN</span>
            <span className="chip chip-amber">◆ TUJUAN MISI</span>
            <span className="chip chip-cyan">ZONA DIKUNJUNGI</span>
            <span className="chip">BELUM DIJELAJAH</span>
          </div>
          <p className="hint" style={{ marginTop: 8 }}>Klik nama zona di peta untuk melihat detail atau teleport cepat.</p>
        </div>
        {sceneId !== 'campus' && <p className="hint">Kembali ke kampus lewat pintu bertanda di scene ini.</p>}
      </aside>
    </div>
  );
}

export { PhonePanel } from './PhonePanel';

export function SettingsPanel() {
  const s = useSettings();
  const rows: [keyof typeof s, string, number, number, number][] = [
    ['sensitivity', 'SENSITIVITAS KAMERA', 0.4, 2, 0.05],
    ['master', 'MASTER VOLUME', 0, 1, 0.05],
    ['music', 'MUSIC', 0, 1, 0.05],
    ['sfx', 'SFX', 0, 1, 0.05],
    ['ui', 'UI', 0, 1, 0.05],
    ['ambient', 'AMBIENT', 0, 1, 0.05],
    ['typewriterCps', 'KECEPATAN TEKS DIALOG', 10, 80, 2],
    ['subtitleScale', 'UKURAN SUBTITLE', 0.85, 1.5, 0.05],
  ];
  return (
    <div className="settings-panel">
      {/* v0.9.0: graphics quality preset — applied live by GraphicsManager */}
      <label>
        <span>KUALITAS GRAFIK</span>
        <select
          className="settings-select"
          value={s.quality}
          onChange={(e) => s.set('quality', e.target.value as typeof s.quality)}
        >
          {(Object.keys(QUALITY_LABELS) as (keyof typeof QUALITY_LABELS)[]).map((q) => (
            <option key={q} value={q}>{QUALITY_LABELS[q]}</option>
          ))}
        </select>
      </label>
      {rows.map(([key, label, min, max, step]) => (
        <label key={String(key)}>
          <span>{label}</span>
          <input
            type="range"
            min={min}
            max={max}
            step={step}
            value={s[key] as number}
            onChange={(e) => {
              s.set(key as never, Number(e.target.value) as never);
              if (key === 'master' || key === 'sfx') audio.applyVolumes();
              if (key === 'sfx') audio.hover();
            }}
          />
        </label>
      ))}
      <label><span>INVERT Y</span><input type="checkbox" checked={s.invertY} onChange={(e) => s.set('invertY', e.target.checked)} /></label>
      <label><span>REDUCED MOTION</span><input type="checkbox" checked={s.reducedMotion} onChange={(e) => s.set('reducedMotion', e.target.checked)} /></label>
      <label><span>SCREEN SHAKE</span><input type="checkbox" checked={s.screenShake} onChange={(e) => s.set('screenShake', e.target.checked)} /></label>
      <p>CONTROLS: WASD MOVE · SHIFT RUN · SPACE JUMP · MOUSE CAMERA · LMB ATTACK · Q HEAVY · RMB BLOCK · E INTERACT</p>
    </div>
  );
}

export function SaveLoadPanel() {
  const [tick, setTick] = useState(0);
  const inGame = useGame((s) => s.phase) === 'play';
  void tick;
  return (
    <div className="saveload-panel">
      {SAVE_SLOTS.map((slot: SlotId) => {
        const info = slotInfo(slot);
        return (
          <div className="save-slot" key={slot}>
            <strong>SLOT {slot.toUpperCase()}</strong>
            <span>{info.savedAt ? `BAB ${info.chapter} · ${new Date(info.savedAt).toLocaleString()}` : '— kosong —'}</span>
            <div className="slot-actions">
              {/* review-fix: di menu utama tidak ada game aktif — SIMPAN di sini
                  menulis state kosong/sisa sesi lama ke slot. */}
              {inGame && <button onClick={() => { saveGame(slot); setTick((t) => t + 1); }}>SIMPAN</button>}
              <button disabled={!hasSave(slot)} onClick={() => { const err = loadGame(slot); if (err) useGame.getState().notify(err, 'warn'); setTick((t) => t + 1); }}>MUAT</button>
              <button disabled={!hasSave(slot)} onClick={() => { if (!window.confirm(`Hapus save slot ${slot.toUpperCase()}?`)) return; deleteSave(slot); setTick((t) => t + 1); }}>HAPUS</button>
            </div>
          </div>
        );
      })}
      <p className="hint">Slot "AUTO" diperbarui otomatis di momen cerita penting.</p>
    </div>
  );
}

export function StudyPanel() {
  const [idx, setIdx] = useState(0);
  const [picked, setPicked] = useState<number | null>(null);
  const [correct, setCorrect] = useState(0);
  const [done, setDone] = useState(false);
  const studyTimerRef = useRef<number | null>(null);
  useEffect(() => () => {
    if (studyTimerRef.current !== null) window.clearTimeout(studyTimerRef.current);
  }, []);
  const questions = STUDY_QUESTIONS;

  if (done) {
    return (
      <div className="study-panel panel-cut">
        <div className="eyebrow">BELAJAR // SESI SELESAI</div>
        <h2>{correct} / {questions.length} BENAR</h2>
        <p>Ren menutup bukunya. Kepalanya lebih jernih dari sebelumnya.</p>
        <button onClick={() => { useGame.getState().setMode('GAMEPLAY'); }}>KEMBALI</button>
      </div>
    );
  }

  const q = questions[idx];
  return (
    <div className="study-panel panel-cut">
      <div className="eyebrow">BELAJAR // PERTANYAAN {idx + 1}/{questions.length}</div>
      <h2>{q.question}</h2>
      <div className="study-options">
        {q.options.map((opt, i) => (
          <button
            key={i}
            className={picked === i ? (i === q.correctIndex ? 'good' : 'bad') : picked != null && i === q.correctIndex ? 'good' : ''}
            disabled={picked != null}
            onClick={() => {
              setPicked(i);
              audio.click();
              if (i === q.correctIndex) setCorrect((c) => c + 1);
              studyTimerRef.current = window.setTimeout(() => {
                if (idx + 1 >= questions.length) {
                  // v0.18.0: delta stat kini dari scoreStudy() — SATU rumus
                  // skoring untuk sesi belajar sukarela DAN PTS mini-game
                  // (angka identik dengan math inline yang dulu: 3/benar,
                  // +2/benar −1/salah untuk fokus).
                  const r = scoreStudy(correct + (i === q.correctIndex ? 1 : 0), questions.length);
                  applyEffects([
                    { k: 'stat', stat: 'academic', delta: r.academicDelta },
                    { k: 'stat', stat: 'focus', delta: r.focusDelta },
                    { k: 'flag', id: 'studied_once' },
                    ...(useQuests.getState().quests.aris_notes === 'active'
                      ? [{ k: 'flag' as const, id: 'studied_with_aris_notes' }]
                      : []),
                    { k: 'quest', id: 'study_habit', state: 'completed' },
                    { k: 'time', minutes: 25 },
                    { k: 'notify', text: `Sesi belajar selesai: ${r.correct}/${r.total} benar. (Akademik +${r.academicDelta})` },
                  ]);
                  setDone(true);
                } else {
                  setIdx(idx + 1);
                  setPicked(null);
                }
              }, 900);
            }}
          >
            {opt}
          </button>
        ))}
      </div>
    </div>
  );
}
