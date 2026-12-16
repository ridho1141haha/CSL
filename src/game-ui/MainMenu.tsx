import { useEffect, useRef, useState } from 'react';
import { useGame } from '../stores/gameStore';
import { hasSave, slotInfo } from '../game/save';
import { audio } from '../game/audio';

// Kredit tim (v0.11.0): panel overlay dari laporan final project —
// pembagian peran resmi TEAM CHAOS untuk demo/presentasi.
const TEAM_CREDITS: { name: string; role: string; detail: string }[] = [
  { name: 'RIDHO', role: 'Lead Programmer / Integrator', detail: 'Integrasi sistem game, struktur project, gameplay, debugging, koordinasi pengembangan' },
  { name: 'NAUFAL', role: 'Game Designer / Narrative Designer', detail: 'Alur cerita GARIS MERAH, karakter, konflik, pilihan pemain, percabangan & ending' },
  { name: 'FADLAN', role: 'UI/UX Designer', detail: 'Desain antarmuka game — HUD, menu, status, inventory — dengan Stitch AI' },
  { name: 'MARCELL', role: 'Game/Level Support & Testing', detail: 'Pengembangan & pengujian game, masukan gameplay/level/fitur' },
];

// Main menu — implementasi mockup Stitch "01-main-menu":
// judul gradient amber, daftar menu Indonesia dengan sub-label mono,
// kartu profil kanan-bawah, chip status di atas, hint tombol di bawah.
export function MainMenu({ onStart, onLoad }: { onStart: () => void; onLoad: () => void }) {
  const ref = useRef<HTMLDivElement>(null);
  const auto = hasSave('auto');
  const info = slotInfo('auto');
  const [credits, setCredits] = useState(false);
  // review-fix: MULAI BARU langsung menimpa slot AUTO (startGame → saveGame)
  // tanpa konfirmasi. Kalau ada progres, minta konfirmasi dulu.
  const [confirmNew, setConfirmNew] = useState(false);
  const requestNew = () => {
    if (auto) setConfirmNew(true);
    else onStart();
  };

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const onKey = (e: KeyboardEvent) => {
      if (['ArrowDown', 'ArrowUp', 'ArrowLeft', 'ArrowRight'].includes(e.key)) {
        const btns = Array.from(el.querySelectorAll('.menu-nav button')) as HTMLButtonElement[];
        const idx = btns.indexOf(document.activeElement as HTMLButtonElement);
        if (idx >= 0) {
          e.preventDefault();
          const nextIdx = e.key === 'ArrowDown' ? (idx + 1) % btns.length : (idx - 1 + btns.length) % btns.length;
          btns[nextIdx]?.focus();
        }
      }
      // review-fix: Enter di mana saja (fokus bukan di tombol) dulu langsung
      // memanggil onStart → game baru + autosave tertimpa. Kini Enter hanya
      // memfokuskan tombol menu pertama; aksi tetap lewat tombol.
      if (e.key === 'Enter' && document.activeElement?.tagName !== 'BUTTON') {
        e.preventDefault();
        (el.querySelector('.menu-nav button') as HTMLButtonElement | null)?.focus();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  return (
    <div className="menu" ref={ref}>
      <div className="menu-top">
        <span className="chip chip-amber">CHAOS SCHOOL LIFE</span>
        <span className="chip">BUILD 0.18.0 <i>//</i> TEAM CHAOS</span>
        <span className="spacer" />
        <span className="chip">SLOT STATUS <i>//</i> {auto ? `BAB ${info.chapter}` : 'KOSONG'}</span>
        <span className="chip chip-green">{auto ? 'TERSINKRON' : 'MULAI BARU'}</span>
      </div>

      <div className="menu-body">
        <div className="menu-main">
          <div className="menu-kicker">PROLOG // SMA YUSON <span>SEMESTER GANJIL</span></div>
          <h1>CHAOS SCHOOL <em>LIFE</em></h1>
          <div className="menu-sub">A NARRATIVE ACTION GAME <b>BY TEAM CHAOS</b></div>
          <nav className="menu-nav">
            <button className="active" onClick={() => { audio.click(); requestNew(); }}>
              <strong>MULAI BARU</strong>
              <small>PROLOG // GERBANG SMA YUSON 06:45</small>
            </button>
            <button disabled={!auto} onClick={() => { audio.click(); onLoad(); }}>
              <strong>LANJUTKAN</strong>
              <small>{auto ? `BAB ${info.chapter} // ${info.savedAt ? new Date(info.savedAt).toLocaleDateString('id-ID') : '—'}` : 'TIDAK ADA DATA SIMPANAN'}</small>
            </button>
            <button onClick={() => { audio.click(); useGame.getState().setMode('SAVELOAD_MENU'); }}>
              <strong>MUAT PERMAINAN</strong>
              <small>3 SLOT</small>
            </button>
            <button onClick={() => { audio.click(); useGame.getState().setMode('SETTINGS'); }}>
              <strong>PENGATURAN</strong>
              <small>GRAFIS · AUDIO · KONTROL</small>
            </button>
            <button onClick={() => { audio.click(); setCredits(true); }}>
              <strong>KREDIT</strong>
              <small>TIM CHAOS — PEMBAGIAN PERAN</small>
            </button>
          </nav>
        </div>
      </div>

      <aside className="profile-card panel-cut brackets">
        <div className="pc-head">PROFIL AKTIF <span className="right">{auto ? `BAB ${info.chapter}` : 'PROLOG'}</span></div>
        <div className="pc-body">
          <span className="pc-num">01</span>
          <div className="pc-name">
            REN PRATAMA
            <small>Murid Pindahan — Kelas 12-B</small>
          </div>
          <div className="tag-row">
            <span className="chip chip-amber">MURID PINDAHAN</span>
            <span className="chip">KELAS 12-B</span>
            <span className="chip chip-red">DIPANTAU</span>
          </div>
        </div>
      </aside>

      <div className="menu-hints">
        <span className="key">[↑↓]</span> NAVIGASI
        <span className="key">[ENTER]</span> PILIH
      </div>
      <div className="menu-version">BUILD 0.18.0 <span className="menu-input-note">KEYBOARD + MOUSE / SENTUH</span> <span>CHAOS SCHOOL LIFE © 2025</span></div>

      {confirmNew && (
        <div className="credits-overlay" onClick={() => setConfirmNew(false)}>
          <div className="credits-panel panel-cut brackets" role="dialog" aria-modal="true" onClick={(e) => e.stopPropagation()}>
            <div className="pc-head">MULAI BARU? <span className="right">SLOT AUTO</span></div>
            <div className="credits-body">
              <p className="credits-note">Progres di slot AUTO (BAB {info.chapter}) akan tertimpa. Slot 1–3 tidak berubah.</p>
            </div>
            <div className="ending-actions">
              <button onClick={() => { audio.click(); setConfirmNew(false); }}>BATAL</button>
              <button onClick={() => { audio.click(); setConfirmNew(false); onStart(); }}>MULAI BARU</button>
            </div>
          </div>
        </div>
      )}

      {credits && (
        <div className="credits-overlay" onClick={() => setCredits(false)}>
          <div className="credits-panel panel-cut brackets" onClick={(e) => e.stopPropagation()}>
            <div className="pc-head">KREDIT <span className="right">TEAM CHAOS</span></div>
            <div className="credits-body">
              <p className="credits-note">CHAOS SCHOOL LIFE — proyek final: game naratif aksi 3D "GARIS MERAH" (web, React-Three-Fiber).</p>
              {TEAM_CREDITS.map((m) => (
                <div className="credits-row" key={m.name}>
                  <b>{m.name}</b>
                  <div>
                    <span className="credits-role">{m.role}</span>
                    <small>{m.detail}</small>
                  </div>
                </div>
              ))}
            </div>
            <div className="ending-actions">
              <button onClick={() => { audio.click(); setCredits(false); }}>TUTUP</button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
