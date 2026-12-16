import { useEffect, useMemo, useState } from 'react';
import { useGame } from '../../stores/gameStore';
import { usePlayer } from '../../stores/playerStore';
import { useStats } from '../../stores/statsStore';
import { useStory } from '../../stores/storyStore';
import { useSocial } from '../../stores/socialStore';
import { useQuests } from '../../stores/questStore';
import { NPCS } from '../../data/npcs';
import { ZONE_BY_ID } from '../../data/world';
import { HIDDEN_EVENTS } from '../../data/hiddenEvents';
import { isDiscovered, HIDDEN_EVENT_COUNT } from '../../game/systems/hiddenEvents';
import { relLabel } from '../../game/systems/relationship';
import { clockLabel, DAYS, formatHhmm, periodFor } from '../../game/systems/time';
import { applyEffects } from '../../game/systems/effects';
import { npcPositions } from '../../game/runtime';
import { pickActiveQuest } from '../../game/waypoint';
import { audio } from '../../game/audio';

type PhoneApp = 'home' | 'messages' | 'contacts' | 'schedule' | 'notes';

type PhoneBubble = {
  sender: 'them' | 'me' | 'sys';
  label?: string;
  text: string;
  time: string;
};

type PhoneThread = {
  id: string;
  from: string;
  role: string;
  color: string;
  time: string;
  unread: boolean;
  unknown?: boolean;
  sideQuestBadge?: string;
  sideQuestDone?: boolean;
  preview: string;
  bubbles: PhoneBubble[];
};

const SCHOOL_TIMETABLE = [
  { time: '07:00', min: 420, end: 480, title: 'Kedatangan & Apel Pagi', loc: 'Gerbang / Halaman Utama' },
  { time: '08:00', min: 480, end: 600, title: 'Jam Pelajaran I', loc: 'Kelas 12-B · Gedung Utama' },
  { time: '10:00', min: 600, end: 720, title: 'Istirahat Pertama', loc: 'Kantin / Perpustakaan' },
  { time: '12:00', min: 720, end: 840, title: 'Istirahat Makan Siang', loc: 'Kantin & Koridor Tengah' },
  { time: '14:00', min: 840, end: 960, title: 'Bel Pulang & Ekskul', loc: 'Area Kampus SMA Yuson' },
];

function buildStoryThreads(chapter: number, route: string | null, flags: string[]): PhoneThread[] {
  const sq1Found = flags.includes('kunci_gudang_found');
  const sq1Done = flags.includes('kunci_gudang_handed');
  const sq2Gertak = flags.includes('bekas_luka_dion_gertak');
  const sq2Fight = flags.includes('bekas_luka_dion_fight');
  const sq2Acted = sq2Gertak || sq2Fight;
  const sq2Done = flags.includes('bekas_luka_dion_done');
  const sq3Found = flags.includes('rekaman_cctv_found');
  const sq3Done = flags.includes('rekaman_cctv_handed');

  // ---- PAK BUDI (SIDE QUEST 1: Perlengkapan Latihan yang Terkunci) ----
  const budiBubbles: PhoneBubble[] = [
    {
      sender: 'sys',
      text: 'SIDE QUEST 1 · Perlengkapan Latihan yang Terkunci (Lorong Lapangan → Gudang Olahraga Tua)',
      time: '09:18',
    },
    {
      sender: 'them',
      text: '(Menghela napas sambil memeriksa gantungan kuncinya) Ren, sempat lihat kunci gudang olahraga yang ada pita merahnya, nggak? Tadi pagi masih ditaruh di meja piket, tahu-tahu raib.',
      time: '09:18',
    },
    {
      sender: 'me',
      text: 'Jangan-jangan kebawa anak-anak yang tadi bolos lewat lorong belakang, Pak?',
      time: '09:19',
    },
    {
      sender: 'them',
      text: 'Bapak juga curiganya ke sana, pasti dibawa nongkrong ke arah parkiran tua. Bapak masih harus ngawas kelas sebelah. Kalau kamu sempat, tolong bantu cek ke sekitar parkiran ya—ambil kalau pas lagi sepi aja, jangan sampai ribut.',
      time: '09:20',
    },
  ];
  if (sq1Found) {
    budiBubbles.push({
      sender: 'sys',
      text: 'Ren menyusup ke area parkiran tua saat anak-anak tongkrongan sedang pergi dan mengambil kunci di atas tembok.',
      time: '09:32',
    });
  }
  if (sq1Done) {
    budiBubbles.push(
      {
        sender: 'me',
        text: '(Menyerahkan kunci) Ini kuncinya, Pak. Tadi kegeletak di atas tembok dekat parkiran tua.',
        time: '09:34',
      },
      {
        sender: 'them',
        text: 'Wah, ketemu juga akhirnya! Makasih banyak ya, Ren. Kebetulan di gudang ada sarung tinju cadangan yang masih bagus banget—bawa aja buat kamu pakai latihan fisik di rumah.',
        time: '09:35',
      },
    );
  }

  // ---- DION (SIDE QUEST 2: Bekas Luka Adik Kelas) ----
  const dionBubbles: PhoneBubble[] = [
    {
      sender: 'sys',
      text: 'SIDE QUEST 2 · Bekas Luka Adik Kelas (Area Belakang Toilet Lantai 1)',
      time: '12:14',
    },
    {
      sender: 'them',
      label: 'KROCO 1',
      text: 'Hah, goceng doang?! Kemarin aja ceban! Mau kacamata lo gue bikin retak lagi kayak minggu lalu?!',
      time: '12:14',
    },
    {
      sender: 'them',
      label: 'DION',
      text: 'S-sumpah sisa uang jajan saya tinggal segitu, Bang...',
      time: '12:14',
    },
  ];
  if (sq2Gertak) {
    dionBubbles.push(
      {
        sender: 'me',
        text: 'Tadi anak-anak Bimo nyariin kalian berdua di depan kantin, katanya urusan kemarin belum kelar. Masih mau nongkrong di sini?',
        time: '12:15',
      },
      {
        sender: 'sys',
        text: 'Kedua kroco saling pandang panik lalu bergegas pergi.',
        time: '12:15',
      },
    );
  } else if (sq2Fight) {
    dionBubbles.push({
      sender: 'sys',
      text: 'Ren melangkah maju dan menjatuhkan kedua kroco tersebut dalam hitungan detik.',
      time: '12:15',
    });
  }
  if (sq2Done) {
    dionBubbles.push({
      sender: 'them',
      label: 'DION',
      text: '(Merapikan seragamnya dengan gugup) M-makasih banyak, Kak Ren! Saya sering lihat nama Kakak di papan peringkat paralel. Ini... saya selalu bawa kotak P3K kecil di tas sejak minggu lalu. Ambil aja perbannya, Kak, buat jaga-jaga kalau Kakak luka.',
      time: '12:16',
    });
  }

  // ---- SITI (Story + SIDE QUEST 3: Stok Logistik OSIS yang Terjebak) ----
  const sitiBubbles: PhoneBubble[] = [
    { sender: 'them', text: 'Pagi Ren, sudah sampai sekolah?', time: '07:10' },
    { sender: 'me', text: 'Baru masuk gerbang. Ada apa?', time: '07:11' },
    { sender: 'them', text: 'Jangan lupa formulir OSIS kalau kamu yang bawa.', time: '07:12' },
  ];
  if (chapter >= 2) {
    sitiBubbles.push({
      sender: 'them',
      text: 'Ren, anak-anak Bimo lagi sering nongkrong dekat halaman belakang. Hati-hati ya.',
      time: '10:04',
    });
  }
  if (chapter >= 3 && route === 'resistance') {
    sitiBubbles.push({
      sender: 'them',
      text: 'Aku sudah siapin rekaman & saksi OSIS. Kalau jadi naik ke atap, kabari aku.',
      time: '13:40',
    });
  }
  sitiBubbles.push(
    {
      sender: 'sys',
      text: 'SIDE QUEST 3 · Stok Logistik OSIS yang Terjebak (Ruang Logistik / Arsip OSIS Lantai 2 · Khusus Rute Aksi)',
      time: '14:10',
    },
    {
      sender: 'them',
      text: 'Ren, bantuin gue bentar dong. Pintu ruang logistik OSIS macet parah nih, lubang kuncinya sengaja disumbat lem sama kroconya Bimo. Padahal flashdisk rekaman lama sama kotak logistik OSIS buat acara besok masih kekunci di dalem.',
      time: '14:10',
    },
    {
      sender: 'me',
      text: 'Berarti gak bisa dibuka pake kunci cadangan? Harus dibuka paksa?',
      time: '14:11',
    },
    {
      sender: 'them',
      text: 'Iya, atau lu coba cari celah lewat ventilasi samping. Tolong banget, Ren—kalau gak kebuka hari ini, jadwal OSIS bakal berantakan.',
      time: '14:12',
    },
  );
  if (sq3Done) {
    sitiBubbles.push(
      {
        sender: 'me',
        text: '(Menyerahkan kotak logistik dan flashdisk ke meja Siti) Nih. Pintunya udah kebuka, barang-barang di dalem masih aman semua.',
        time: '14:22',
      },
      {
        sender: 'them',
        text: '(Tersenyum lega) Gila, gercep banget. Lu emang paling bisa diandelin, Ren. Nih, ambil aja beberapa botol minuman berenergi dari stok logistik OSIS—kelihatan lu butuh tenaga ekstra buat ngadepin anak-anak Bimo belakangan ini.',
        time: '14:23',
      },
    );
  }

  const arisBubbles: PhoneBubble[] = [
    { sender: 'them', text: 'Ren, buku catatan aku titipin ya kalau ada kuis.', time: '06:58' },
    { sender: 'me', text: 'Aman, nanti aku bawa ke kelas.', time: '06:59' },
  ];
  if (flags.includes('pts_quiz_done')) {
    arisBubbles.push({
      sender: 'them',
      text: 'Gila sih PTS tadi. Makasih ya udah bantu belajar bareng!',
      time: '11:20',
    });
  }
  if (chapter >= 2) {
    arisBubbles.push({
      sender: 'them',
      text: 'Ren… kalau aku nggak balas di jam istirahat, cek koridor halaman belakang.',
      time: '10:02',
    });
  }

  const unknownBubbles: PhoneBubble[] = [
    { sender: 'them', text: 'Kami melihatmu di gerbang. Hati-hati di jalan pulang.', time: '06:46' },
  ];
  if (chapter >= 2) {
    unknownBubbles.push({
      sender: 'them',
      text: 'Anak baru seharusnya tahu batas. Jangan ikut campur urusan kelas 12-B.',
      time: '12:45',
    });
  }
  if (chapter >= 3) {
    unknownBubbles.push({
      sender: 'them',
      text: route === 'bad'
        ? 'Pilihan bagus. Temui kami di belakang sekolah nanti.'
        : 'Atap sekolah. Pulang sekolah nanti. Sendirian.',
      time: '14:02',
    });
  }

  return [
    {
      id: 'budi',
      from: 'Pak Budi',
      role: 'Guru Olahraga / Guru Piket',
      color: '#0ea5e9',
      time: budiBubbles[budiBubbles.length - 1].time,
      unread: !sq1Done,
      sideQuestBadge: sq1Done ? 'SQ 1 · SELESAI' : 'SIDE QUEST 1',
      sideQuestDone: sq1Done,
      preview: budiBubbles[budiBubbles.length - 1].text,
      bubbles: budiBubbles,
    },
    {
      id: 'dion',
      from: 'Dion',
      role: 'Murid Kelas 10',
      color: '#f59e0b',
      time: dionBubbles[dionBubbles.length - 1].time,
      unread: !sq2Done,
      sideQuestBadge: sq2Done ? 'SQ 2 · SELESAI' : 'SIDE QUEST 2',
      sideQuestDone: sq2Done,
      preview: dionBubbles[dionBubbles.length - 1].text,
      bubbles: dionBubbles,
    },
    {
      id: 'siti',
      from: 'Siti',
      role: 'Ketua OSIS',
      color: '#10b981',
      time: sitiBubbles[sitiBubbles.length - 1].time,
      unread: !sq3Done,
      sideQuestBadge: sq3Done ? 'SQ 3 · SELESAI' : 'SIDE QUEST 3',
      sideQuestDone: sq3Done,
      preview: sitiBubbles[sitiBubbles.length - 1].text,
      bubbles: sitiBubbles,
    },
    {
      id: 'aris',
      from: 'Aris',
      role: 'Teman Sekelas 12-B',
      color: '#3b82f6',
      time: arisBubbles[arisBubbles.length - 1].time,
      unread: true,
      preview: arisBubbles[arisBubbles.length - 1].text,
      bubbles: arisBubbles,
    },
    {
      id: 'unknown',
      from: 'UNKNOWN',
      role: 'Nomor Tidak Dikenal',
      color: '#ef4444',
      time: unknownBubbles[unknownBubbles.length - 1].time,
      unread: true,
      unknown: true,
      preview: unknownBubbles[unknownBubbles.length - 1].text,
      bubbles: unknownBubbles,
    },
  ];
}

export function PhonePanel() {
  const [app, setApp] = useState<PhoneApp>('home');
  const [threadId, setThreadId] = useState<string | null>(null);
  const [readIds, setReadIds] = useState<Record<string, boolean>>({});
  const [qteActive, setQteActive] = useState(false);
  const [qteProgress, setQteProgress] = useState(0);

  const clock = useGame((s) => s.clock);
  const zone = useGame((s) => s.currentZone);
  const hp = usePlayer((s) => Math.round(s.hp));
  const maxHp = usePlayer((s) => s.maxHp);
  const focus = usePlayer((s) => Math.round(s.focus));
  const maxFocus = usePlayer((s) => s.maxFocus);
  const academic = useStats((s) => s.academic);
  const chapter = useStory((s) => s.chapter);
  const route = useStory((s) => s.route);
  const flags = useStory((s) => s.flags);
  const relationships = useSocial((s) => s.relationships);
  const quests = useQuests((s) => s.quests);

  const threads = useMemo(
    () => buildStoryThreads(chapter, route, flags),
    [chapter, route, flags],
  );

  // QTE decay timer for Side Quest 3 (Dobrak Pintu / Paksa Masuk)
  useEffect(() => {
    if (!qteActive) return;
    const id = window.setInterval(() => {
      setQteProgress((prev) => Math.max(0, prev - 5));
    }, 160);
    return () => window.clearInterval(id);
  }, [qteActive]);

  const sq1Found = flags.includes('kunci_gudang_found');
  const sq1Done = flags.includes('kunci_gudang_handed');
  const sq2Gertak = flags.includes('bekas_luka_dion_gertak');
  const sq2Fight = flags.includes('bekas_luka_dion_fight');
  const sq2Acted = sq2Gertak || sq2Fight;
  const sq2Done = flags.includes('bekas_luka_dion_done');
  const sq3Found = flags.includes('rekaman_cctv_found');
  const sq3Done = flags.includes('rekaman_cctv_handed');
  const isActionRoute = route === 'resistance' || flags.includes('defended_aris');
  const hasHighGrade = academic >= 75;

  // Action-before-claim location gates
  const atParking = zone === 'parking';
  const nearBudi = (() => {
    const bp = npcPositions.budi;
    const p = usePlayer.getState();
    const closeToBudi = bp ? Math.hypot(bp.x - p.x, bp.z - p.z) <= 6.5 : false;
    return closeToBudi || zone === 'teacher_room' || zone === 'classroom';
  })();
  const atToiletBack = zone === 'back_stairs' || zone === 'back_alley';
  const atOsis = zone === 'ruang_osis' || zone === 'gedung_b' || zone === 'kelas_10a';

  const closePhoneAndGuide = (msg: string) => {
    audio.click();
    const g = useGame.getState();
    g.setMode('GAMEPLAY');
    g.notify(msg, 'quest');
  };

  const periodInfo = periodFor(clock.minutes);
  const periodText = clockLabel(clock);
  const activeQuest = pickActiveQuest(quests);
  const discoveredCount = HIDDEN_EVENTS.filter((e) => isDiscovered(e)).length;
  const unreadCount = threads.filter((t) => t.unread && !readIds[t.id]).length;
  const activeThread = threadId ? threads.find((t) => t.id === threadId) ?? null : null;

  const openApp = (next: PhoneApp) => {
    audio.click();
    setApp(next);
    if (next !== 'messages') {
      setThreadId(null);
      setQteActive(false);
      setQteProgress(0);
    }
  };

  const openThread = (id: string) => {
    audio.click();
    setThreadId(id);
    setQteActive(false);
    setQteProgress(0);
    setReadIds((prev) => ({ ...prev, [id]: true }));
  };

  // ---- Side Quest 1 Actions (Pak Budi) ----
  const handleSq1Stealth = () => {
    if (sq1Found || sq1Done || !atParking) return;
    audio.click();
    applyEffects([
      { k: 'quest', id: 'kunci_gudang', state: 'active', silent: true },
      { k: 'flag', id: 'kunci_gudang_found' },
      { k: 'notify', text: 'Kunci gudang olahraga diambil diam-diam di Parkiran Tua! Temui Pak Budi untuk klaim hadiah.', kind: 'quest' },
    ]);
  };

  const handleSq1Handover = () => {
    if (!sq1Found || sq1Done || !nearBudi) return;
    audio.click();
    applyEffects([
      { k: 'quest', id: 'kunci_gudang', state: 'completed' },
      { k: 'flag', id: 'kunci_gudang_handed' },
      { k: 'item', id: 'sarung_tinju' },
      { k: 'rel', target: 'budi', delta: 2 },
      { k: 'notify', text: 'Hadiah: Sarung Tinju (Equipment · Attack +5 Permanen)', kind: 'quest' },
    ]);
  };

  // ---- Side Quest 2 Actions (Dion) ----
  const handleSq2Gertak = () => {
    if (sq2Acted || sq2Done || !hasHighGrade || !atToiletBack) return;
    audio.click();
    applyEffects([
      { k: 'quest', id: 'bekas_luka_dion', state: 'active', silent: true },
      { k: 'flag', id: 'bekas_luka_dion_gertak' },
      { k: 'stat', stat: 'diplomacy', delta: 2 },
      { k: 'notify', text: 'Kedua kroco kabur! Sekarang kamu bisa klaim hadiah Perban dari Dion.', kind: 'quest' },
    ]);
  };

  const handleSq2Fight = () => {
    if (sq2Acted || sq2Done || !isActionRoute || !atToiletBack) return;
    audio.hit();
    applyEffects([
      { k: 'quest', id: 'bekas_luka_dion', state: 'active', silent: true },
      { k: 'flag', id: 'bekas_luka_dion_fight' },
      { k: 'stat', stat: 'violence', delta: 2 },
      { k: 'notify', text: 'Kroco tumbang! Sekarang kamu bisa klaim hadiah Perban dari Dion.', kind: 'quest' },
    ]);
  };

  const handleSq2Claim = () => {
    if (!sq2Acted || sq2Done) return;
    audio.click();
    applyEffects([
      { k: 'quest', id: 'bekas_luka_dion', state: 'completed' },
      { k: 'flag', id: 'bekas_luka_dion_done' },
      { k: 'item', id: 'perban' },
      { k: 'notify', text: 'Hadiah: Perban (Consumable · Pulihkan +35 HP)', kind: 'quest' },
    ]);
  };

  // ---- Side Quest 3 Actions (Siti — QTE Dobrak Pintu) ----
  const handleSq3QteTap = () => {
    if (sq3Found || sq3Done || !atOsis) return;
    audio.hit();
    const next = Math.min(100, qteProgress + 22);
    if (next >= 100) {
      setQteActive(false);
      setQteProgress(0);
      applyEffects([
        { k: 'quest', id: 'rekaman_cctv', state: 'active', silent: true },
        { k: 'flag', id: 'rekaman_cctv_found' },
        { k: 'notify', text: 'Pintu ruang logistik OSIS terbuka! Serahkan kotak logistik ke Siti untuk klaim hadiah.', kind: 'quest' },
      ]);
    } else {
      setQteProgress(next);
    }
  };

  const handleSq3Claim = () => {
    if (!sq3Found || sq3Done) return;
    audio.click();
    applyEffects([
      { k: 'quest', id: 'rekaman_cctv', state: 'completed' },
      { k: 'flag', id: 'rekaman_cctv_handed' },
      { k: 'item', id: 'minuman_berenergi' },
      { k: 'stat', stat: 'diplomacy', delta: 3 },
      { k: 'rel', target: 'siti', delta: 3 },
      { k: 'notify', text: 'Hadiah: Minuman Berenergi (Pulihkan & Naikkan Stamina)', kind: 'quest' },
    ]);
  };

  return (
    <div className="phone-stage">
      <div className="phone-device">
        <span className="ph-hw-btn ph-vol-up" aria-hidden="true" />
        <span className="ph-hw-btn ph-vol-dn" aria-hidden="true" />
        <span className="ph-hw-btn ph-power" aria-hidden="true" />

        <div className="phone-screen">
          <div className="ph-statusbar">
            <span className="ph-sb-time">{formatHhmm(clock.minutes)}</span>
            <div className="ph-island" aria-hidden="true">
              <span className="ph-speaker" />
              <span className="ph-cam" />
            </div>
            <div className="ph-sb-icons">
              <span className="ph-sig" aria-hidden="true"><i /><i /><i /><i /></span>
              <span className="ph-net">5G</span>
              <span className="ph-bat" aria-label="Baterai 84%"><b><i>84</i></b></span>
            </div>
          </div>

          <div className="ph-viewport">
            {app === 'home' && (
              <div className="ph-home">
                <div className="ph-hero-clock">
                  <span className="ph-date-pill">{DAYS[clock.day].toUpperCase()} · {periodInfo.label.toUpperCase()}</span>
                  <div className="ph-big-time">{formatHhmm(clock.minutes)}</div>
                  <div className="ph-loc-line">
                    <span className="ph-dot" />
                    {zone ? (ZONE_BY_ID[zone]?.label ?? 'SMA Yuson') : 'SMA Yuson'}
                  </div>
                </div>

                <div className="ph-widget">
                  <div className="ph-widget-head">
                    <span>YUSON ID // REN · BAB {chapter}</span>
                    <b>12-B</b>
                  </div>
                  <div className="ph-widget-stats">
                    <div><span>HP</span><b className="c-red">{hp}/{maxHp}</b></div>
                    <div><span>STAMINA</span><b className="c-amber">{focus}/{maxFocus}</b></div>
                    <div><span>AKADEMIK</span><b className="c-cyan">{academic}</b></div>
                  </div>
                  {activeQuest && (
                    <div className="ph-widget-quest">
                      <span>AGENDA:</span> {activeQuest.title}
                    </div>
                  )}
                </div>

                <div className="ph-app-grid">
                  <button type="button" className="ph-app-tile" onClick={() => openApp('messages')}>
                    <span className="ph-app-ico ico-msg">
                      <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z" /></svg>
                      {unreadCount > 0 && <em className="ph-badge">{unreadCount}</em>}
                    </span>
                    <small>Pesan</small>
                  </button>
                  <button type="button" className="ph-app-tile" onClick={() => openApp('contacts')}>
                    <span className="ph-app-ico ico-cnt">
                      <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2" /><circle cx="9" cy="7" r="4" /><path d="M23 21v-2a4 4 0 0 0-3-3.87" /><path d="M16 3.13a4 4 0 0 1 0 7.75" /></svg>
                    </span>
                    <small>Kontak</small>
                  </button>
                  <button type="button" className="ph-app-tile" onClick={() => openApp('schedule')}>
                    <span className="ph-app-ico ico-sch">
                      <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><rect x="3" y="4" width="18" height="18" rx="2" /><line x1="16" y1="2" x2="16" y2="6" /><line x1="8" y1="2" x2="8" y2="6" /><line x1="3" y1="10" x2="21" y2="10" /></svg>
                    </span>
                    <small>Jadwal</small>
                  </button>
                  <button type="button" className="ph-app-tile" onClick={() => openApp('notes')}>
                    <span className="ph-app-ico ico-not">
                      <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" /><polyline points="14 2 14 8 20 8" /><line x1="8" y1="13" x2="16" y2="13" /><line x1="8" y1="17" x2="13" y2="17" /></svg>
                    </span>
                    <small>Catatan</small>
                  </button>
                </div>
              </div>
            )}

            {app === 'messages' && !activeThread && (
              <div className="ph-app-view">
                <div className="ph-app-bar">
                  <button type="button" className="ph-back" onClick={() => openApp('home')}>‹</button>
                  <strong>Pesan</strong>
                  <span className="ph-bar-meta">{unreadCount} BARU</span>
                </div>
                <div className="ph-list">
                  {threads.map((t) => {
                    const isUnread = t.unread && !readIds[t.id];
                    return (
                      <button
                        type="button"
                        key={t.id}
                        className={`ph-chat-item ${t.unknown ? 'is-unknown' : ''}`}
                        onClick={() => openThread(t.id)}
                      >
                        <span className="ph-av" style={{ background: t.color }}>
                          {t.unknown ? '?' : t.from[0]}
                        </span>
                        <div className="ph-chat-meta">
                          <div className="ph-chat-top">
                            <b>{t.from}</b>
                            {t.sideQuestBadge && (
                              <span className={`ph-sq-pill ${t.sideQuestDone ? 'done' : ''}`}>
                                {t.sideQuestBadge}
                              </span>
                            )}
                            <small>{t.time}</small>
                          </div>
                          <p>{t.preview}</p>
                        </div>
                        {isUnread && <span className="ph-unread-dot" />}
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            {app === 'messages' && activeThread && (
              <div className="ph-app-view ph-thread-view">
                <div className="ph-app-bar">
                  <button type="button" className="ph-back" onClick={() => { audio.click(); setThreadId(null); setQteActive(false); setQteProgress(0); }}>‹</button>
                  <span className="ph-av sm" style={{ background: activeThread.color }}>
                    {activeThread.unknown ? '?' : activeThread.from[0]}
                  </span>
                  <div className="ph-thread-head">
                    <strong>{activeThread.from}</strong>
                    <small>{activeThread.role}</small>
                  </div>
                </div>
                {activeThread.unknown && (
                  <div className="ph-warn-strip">NOMOR TIDAK DIKENAL · HATI-HATI</div>
                )}
                <div className="ph-bubbles">
                  {activeThread.bubbles.map((b, idx) => (
                    <div
                      key={idx}
                      className={`ph-bubble ${b.sender === 'me' ? 'out' : b.sender === 'sys' ? 'sys' : 'in'}`}
                    >
                      {b.label && <span className="ph-bubble-sender">{b.label}</span>}
                      <p>{b.text}</p>
                      {b.sender !== 'sys' && <time>{b.time}</time>}
                    </div>
                  ))}
                </div>

                {/* Aksi Side Quest 1 — Pak Budi */}
                {activeThread.id === 'budi' ? (
                  <div className="ph-sq-actions">
                    {!sq1Found && !sq1Done && (
                      atParking ? (
                        <button type="button" className="ph-sq-btn primary" onClick={handleSq1Stealth}>
                          Ambil Kunci secara Diam-diam di Parkiran Tua
                        </button>
                      ) : (
                        <>
                          <div className="ph-sq-locked">
                            Aksi wajib: Pergi ke Area Parkir (Parkiran Tua) dulu untuk mengambil kunci.
                          </div>
                          <button
                            type="button"
                            className="ph-sq-btn"
                            onClick={() => closePhoneAndGuide('Side Quest 1: Pergi ke Area Parkir (timur sekolah), lalu buka HP [P] untuk ambil kunci.')}
                          >
                            Menuju Area Parkir (Tutup HP)
                          </button>
                        </>
                      )
                    )}
                    {sq1Found && !sq1Done && (
                      nearBudi ? (
                        <button type="button" className="ph-sq-btn primary" onClick={handleSq1Handover}>
                          Serahkan Kunci & Klaim Sarung Tinju (+5 ATK)
                        </button>
                      ) : (
                        <>
                          <div className="ph-sq-locked">
                            Kunci sudah diambil! Temui Pak Budi (Ruang Guru / Kelas 12-B) untuk klaim hadiah.
                          </div>
                          <button
                            type="button"
                            className="ph-sq-btn"
                            onClick={() => closePhoneAndGuide('Side Quest 1: Temui Pak Budi di Ruang Guru / Kelas 12-B untuk menyerahkan kunci.')}
                          >
                            Cari Pak Budi (Tutup HP)
                          </button>
                        </>
                      )
                    )}
                    {sq1Done && (
                      <div className="ph-sq-done">
                        Side Quest 1 Selesai · Hadiah: Sarung Tinju (+5 ATK Permanen)
                      </div>
                    )}
                  </div>
                ) : activeThread.id === 'dion' ? (
                  /* Aksi Side Quest 2 — Dion */
                  <div className="ph-sq-actions">
                    {sq2Done ? (
                      <div className="ph-sq-done">
                        Side Quest 2 Selesai · Hadiah: Perban (Consumable +35 HP)
                      </div>
                    ) : sq2Acted ? (
                      <button type="button" className="ph-sq-btn primary" onClick={handleSq2Claim}>
                        Klaim Hadiah Perban dari Dion (+35 HP)
                      </button>
                    ) : !atToiletBack ? (
                      <>
                        <div className="ph-sq-locked">
                          Aksi wajib: Pergi ke Halaman Belakang / Gang Belakang dulu untuk menolong Dion.
                        </div>
                        <button
                          type="button"
                          className="ph-sq-btn"
                          onClick={() => closePhoneAndGuide('Side Quest 2: Pergi ke Halaman Belakang / Gang Belakang untuk menolong Dion.')}
                        >
                          Menuju Halaman Belakang (Tutup HP)
                        </button>
                      </>
                    ) : (
                      <>
                        <button
                          type="button"
                          className="ph-sq-btn primary"
                          disabled={!hasHighGrade}
                          onClick={handleSq2Gertak}
                        >
                          [Opsi A] Intervensi Gertak {hasHighGrade ? '(Akademik OK)' : `(Butuh Akademik 75 · Kini ${academic})`}
                        </button>
                        <button
                          type="button"
                          className="ph-sq-btn danger"
                          disabled={!isActionRoute}
                          onClick={handleSq2Fight}
                        >
                          [Opsi B] Perkelahian Singkat {isActionRoute ? '(Rute Aksi)' : '(Khusus Rute Aksi)'}
                        </button>
                      </>
                    )}
                  </div>
                ) : activeThread.id === 'siti' ? (
                  /* Aksi Side Quest 3 — Siti (QTE Dobrak Pintu) */
                  <div className="ph-sq-actions">
                    {sq3Done ? (
                      <div className="ph-sq-done">
                        Side Quest 3 Selesai · Hadiah: Minuman Berenergi (+Stamina)
                      </div>
                    ) : !isActionRoute ? (
                      <div className="ph-sq-locked">
                        Side Quest 3 Khusus Rute Aksi (bela Aris / masuk Rute Aksi)
                      </div>
                    ) : sq3Found ? (
                      <button type="button" className="ph-sq-btn primary" onClick={handleSq3Claim}>
                        Serahkan Logistik & Klaim Minuman Berenergi (+Stamina)
                      </button>
                    ) : !atOsis ? (
                      <>
                        <div className="ph-sq-locked">
                          Aksi wajib: Pergi ke Ruang OSIS / Gedung B dulu untuk mendobrak pintu logistik.
                        </div>
                        <button
                          type="button"
                          className="ph-sq-btn"
                          onClick={() => closePhoneAndGuide('Side Quest 3: Pergi ke Ruang OSIS di Gedung B untuk membuka paksa pintu logistik.')}
                        >
                          Menuju Gedung B / Ruang OSIS (Tutup HP)
                        </button>
                      </>
                    ) : !qteActive ? (
                      <button
                        type="button"
                        className="ph-sq-btn primary"
                        onClick={() => {
                          audio.click();
                          setQteActive(true);
                          setQteProgress(18);
                        }}
                      >
                        Dobrak Pintu / Paksa Masuk (QTE)
                      </button>
                    ) : (
                      <div className="ph-qte-box">
                        <div className="ph-qte-bar">
                          <span style={{ width: `${qteProgress}%` }} />
                        </div>
                        <button type="button" className="ph-sq-btn danger" onClick={handleSq3QteTap}>
                          DOBRAK PINTU! TAP CEPAT ({qteProgress}%)
                        </button>
                      </div>
                    )}
                  </div>
                ) : (
                  <div className="ph-composer" aria-hidden="true">
                    <span>Tidak dapat membalas sekarang…</span>
                  </div>
                )}
              </div>
            )}

            {app === 'contacts' && (
              <div className="ph-app-view">
                <div className="ph-app-bar">
                  <button type="button" className="ph-back" onClick={() => openApp('home')}>‹</button>
                  <strong>Kontak</strong>
                  <span className="ph-bar-meta">{NPCS.length} ORANG</span>
                </div>
                <div className="ph-list">
                  {NPCS.map((n) => {
                    const rel = relationships[n.id] ?? 0;
                    const hasChat = threads.some((t) => t.id === n.id);
                    return (
                      <div className="ph-contact-row" key={n.id}>
                        <span className="ph-av" style={{ background: n.color }}>{n.name[0]}</span>
                        <div className="ph-contact-info">
                          <b>{n.name}</b>
                          <small>{n.role}</small>
                        </div>
                        <span className={`ph-rel-pill ${rel < -10 ? 'hostile' : rel >= 40 ? 'warm' : ''}`}>
                          {relLabel(rel)}
                        </span>
                        {hasChat && (
                          <button
                            type="button"
                            className="ph-mini-chat"
                            onClick={() => { setApp('messages'); openThread(n.id); }}
                            title="Buka pesan"
                          >
                            MSG
                          </button>
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>
            )}

            {app === 'schedule' && (
              <div className="ph-app-view">
                <div className="ph-app-bar">
                  <button type="button" className="ph-back" onClick={() => openApp('home')}>‹</button>
                  <strong>Jadwal</strong>
                  <span className="ph-bar-meta">{DAYS[clock.day].toUpperCase()}</span>
                </div>
                <div className="ph-sch-now">
                  <span>SEKARANG</span>
                  <b>{periodText}</b>
                </div>
                <div className="ph-timeline">
                  {SCHOOL_TIMETABLE.map((slot) => {
                    const active = clock.minutes >= slot.min && clock.minutes < slot.end;
                    return (
                      <div key={slot.time} className={`ph-tl-row ${active ? 'active' : ''}`}>
                        <span className="ph-tl-time">{slot.time}</span>
                        <div className="ph-tl-card">
                          <b>{slot.title}</b>
                          <small>{slot.loc}</small>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}

            {app === 'notes' && (
              <div className="ph-app-view">
                <div className="ph-app-bar">
                  <button type="button" className="ph-back" onClick={() => openApp('home')}>‹</button>
                  <strong>Catatan</strong>
                  <span className="ph-bar-meta">2 ARSIP</span>
                </div>
                <div className="ph-notes-wrap">
                  <article className="ph-note-card pinned">
                    <div className="ph-note-head">
                      <b>ATURAN BERTAHAN</b>
                      <span>DISEMATKAN</span>
                    </div>
                    <ul>
                      <li>Jaga nilai akademik tetap aman.</li>
                      <li>Jangan lewat gang belakang sendirian.</li>
                      <li className="ph-note-warn">Jangan ikut campur. <em>(garis bawah dua kali)</em></li>
                    </ul>
                  </article>
                  <article className="ph-note-card">
                    <div className="ph-note-head">
                      <b>ARSIP TEMUAN</b>
                      <span>{discoveredCount}/{HIDDEN_EVENT_COUNT}</span>
                    </div>
                    <p>
                      {discoveredCount > 0
                        ? `Ren mencatat ${discoveredCount} kejadian janggal di sekitar SMA Yuson.`
                        : 'Belum ada catatan temuan baru. Perhatikan sekitar sekolah.'}
                    </p>
                  </article>
                </div>
              </div>
            )}
          </div>

          <nav className="ph-dock" aria-label="Navigasi Ponsel">
            <button type="button" className={app === 'home' ? 'active' : ''} onClick={() => openApp('home')}>HOME</button>
            <button type="button" className={app === 'messages' ? 'active' : ''} onClick={() => openApp('messages')}>
              PESAN{unreadCount > 0 ? ` (${unreadCount})` : ''}
            </button>
            <button type="button" className={app === 'contacts' ? 'active' : ''} onClick={() => openApp('contacts')}>KONTAK</button>
            <button type="button" className={app === 'schedule' ? 'active' : ''} onClick={() => openApp('schedule')}>JADWAL</button>
            <button type="button" className={app === 'notes' ? 'active' : ''} onClick={() => openApp('notes')}>CATATAN</button>
          </nav>

          <button
            type="button"
            className="ph-homebar"
            onClick={() => openApp('home')}
            aria-label="Kembali ke Layar Utama Ponsel"
          >
            <span />
          </button>
        </div>
      </div>
    </div>
  );
}
