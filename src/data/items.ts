import type { ItemDef } from '../types';

export const ITEMS: ItemDef[] = [
  { id: 'student_card', name: 'Kartu Pelajar', category: 'key', desc: 'Identitas murid SMA Yuson. Nama: Ren.' },
  { id: 'notebook', name: 'Buku Catatan', category: 'misc', desc: 'Catatan pelajaran rapi. Nilai lebih penting dari apapun.' },
  { id: 'phone', name: 'Ponsel', category: 'key', desc: 'Untuk pesan, jadwal, dan catatan.' },
  { id: 'water', name: 'Air Minum', category: 'consumable', desc: 'Menyegarkan kepala.', use: { focus: 15 } },
  { id: 'snack', name: 'Roti Kantin', category: 'consumable', desc: 'Cepat, murah, mengenyangkan.', use: { hp: 10 } },
  { id: 'medicine', name: 'Obat Luka', category: 'consumable', desc: 'Plester dan antiseptik dari UKS.', use: { hp: 35 } },
  { id: 'osis_form', name: 'Formulir OSIS', category: 'quest', desc: 'Surat edaran OSIS untuk Pak Budi.' },
  { id: 'rekaman', name: 'Rekaman Bukti', category: 'quest', desc: 'Rekaman aktivitas geng Bimo. Disimpan Siti.' },
  { id: 'sarung_tangan', name: 'Sarung Tinju Tua', category: 'misc', desc: 'Ditinggal di lapangan saat senja. Pelukisnya dalam, tapi masih layak.' },
  { id: 'coretan_atap', name: 'Coretan dari Atap', category: 'quest', desc: 'Potongan kayu dengan tanda geng. Ditulis dengan cepat, ditinggalkan dengan sengaja.' },
  // Hadiah 3 Side Quest terbaru (dokumen Final project)
  { id: 'sarung_tinju', name: 'Sarung Tinju', category: 'equipment', desc: 'Sarung tinju cadangan dari Pak Budi. Meningkatkan Attack (serangan jarak dekat) Ren secara permanen (+5 ATK).' },
  { id: 'perban', name: 'Perban', category: 'consumable', desc: 'Perban P3K pemberian Dion (Kelas 10). Memulihkan +35 HP Ren saat eksplorasi maupun pertarungan.', use: { hp: 35 } },
  { id: 'minuman_berenergi', name: 'Minuman Berenergi', category: 'consumable', desc: 'Stok logistik OSIS pemberian Siti. Memulihkan dan meningkatkan kapasitas Stamina/Fokus Ren (+60 Fokus, +20 Maks Stamina).', use: { focus: 60, maxFocusBoost: 20 } },
  { id: 'buku_ptn', name: 'Buku Latihan PTN', category: 'misc', desc: 'Kumpulan soal ujian PTN tahun lalu dari Pak Budi. Memberikan Academic Boost.' },
  { id: 'perban_roti', name: 'Perban & Roti Kantin', category: 'consumable', desc: 'Roti lebih dan plester cadangan pemberian Dion kelas 10.', use: { hp: 25 } },
  { id: 'peta_gang', name: 'Peta Intelijen Gang Belakang', category: 'key', desc: 'Catatan jadwal nongkrong anak-anak Bimo dan jalur penyergapan dari balkon kantin.' },
];

export const ITEM_BY_ID: Record<string, ItemDef> = Object.fromEntries(ITEMS.map((i) => [i.id, i]));

export const STARTING_INVENTORY = ['student_card', 'notebook', 'phone', 'water', 'snack'];
