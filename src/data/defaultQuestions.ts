import type { CbtQuestion, EducationLevel } from '../types/cbt';

const RAW_SD_QUESTIONS: CbtQuestion[] = [
  {
    id: 'q-mat-1',
    subject: 'Matematika',
    question:
      'Perpustakaan menerima 18 kotak buku. Setiap kotak berisi 24 buku. Sebanyak 175 buku dibagikan ke kelas. Banyak buku yang belum dibagikan adalah ....',
    options: ['247 buku', '257 buku', '267 buku', '607 buku'],
    correctAnswer: 'B',
  },
  {
    id: 'q-mat-2',
    subject: 'Matematika',
    question: 'Urutan bilangan dari yang terkecil adalah ....',
    options: [
      '0,6 ; 55% ; 1/2 ; 3/4',
      '3/4 ; 0,6 ; 55% ; 1/2',
      '1/2 ; 55% ; 0,6 ; 3/4',
      '55% ; 1/2 ; 3/4 ; 0,6',
    ],
    correctAnswer: 'C',
  },
  {
    id: 'q-mat-3',
    subject: 'Matematika',
    question:
      'Ibu memiliki 2 1/2 kg tepung. Sebanyak 3/4 kg digunakan untuk membuat kue dan 1/2 kg untuk membuat roti. Sisa tepung adalah ....',
    options: ['3/4 kg', '1 kg', '1 3/4 kg', '1 1/4 kg'],
    correctAnswer: 'D',
  },
  {
    id: 'q-mat-4',
    subject: 'Matematika',
    questionType: 'multiple_response',
    question: 'Bilangan yang nilainya sama dengan 3/5 adalah ....',
    options: ['0,6', '35%', '60%', '6/10'],
    correctAnswer: 'A',
    correctAnswers: ['A', 'C', 'D'],
  },
  {
    id: 'q-mat-5',
    subject: 'Matematika',
    question:
      'Tiga liter jus dibagikan sama banyak ke dalam 8 botol. Isi setiap botol adalah ....',
    options: ['1/8 liter', '3/8 liter', '3/5 liter', '8/3 liter'],
    correctAnswer: 'B',
  },
  {
    id: 'q-mat-6',
    subject: 'Matematika',
    question:
      'Dua lampu menyala berkala. Lampu merah menyala setiap 12 detik dan lampu biru setiap 18 detik. Keduanya menyala bersama pukul 08.00.00. Kapan keduanya pertama kali menyala bersama lagi?',
    options: ['08.00.06', '08.00.24', '08.00.36', '08.00.30'],
    correctAnswer: 'C',
  },
  {
    id: 'q-mat-7',
    subject: 'Matematika',
    question:
      'Panitia memiliki 48 pensil dan 36 penghapus. Semua barang dibagikan ke dalam paket sebanyak mungkin. Setiap paket berisi pensil dan penghapus dengan jumlah masing-masing sama antarpaket. Banyak paket yang dapat dibuat adalah ....',
    options: ['6 paket', '8 paket', '9 paket', '12 paket'],
    correctAnswer: 'D',
  },
  {
    id: 'q-mat-8',
    subject: 'Matematika',
    question:
      'Sebuah tas berharga Rp80.000,00 mendapat potongan 25% dari harga awal. Pembeli membayar dengan uang Rp100.000,00. Uang kembaliannya adalah ....',
    options: ['Rp20.000,00', 'Rp40.000,00', 'Rp60.000,00', 'Rp75.000,00'],
    correctAnswer: 'B',
  },
  {
    id: 'q-mat-9',
    subject: 'Matematika',
    question:
      'Sebuah taman berbentuk persegi panjang. Panjangnya 18 m dan lebarnya 12 m. Pagar dipasang di seluruh tepi taman, kecuali pintu selebar 3 m. Panjang pagar yang dibutuhkan adalah ....',
    options: ['57 m', '60 m', '63 m', '213 m'],
    correctAnswer: 'A',
  },
  {
    id: 'q-mat-10',
    subject: 'Matematika',
    question:
      'Lantai kelas berukuran 8 m × 6 m. Lantai ditutup ubin persegi dengan sisi 40 cm. Jika tidak ada ubin yang terbuang, banyak ubin yang diperlukan adalah ....',
    options: ['120 ubin', '240 ubin', '300 ubin', '480 ubin'],
    correctAnswer: 'C',
  },
  {
    id: 'q-mat-11',
    subject: 'Matematika',
    question:
      'Sebuah kotak berbentuk balok memiliki panjang 12 cm, lebar 8 cm, dan tinggi 5 cm. Volume kotak adalah ....',
    options: ['25 cm³', '96 cm³', '200 cm³', '480 cm³'],
    correctAnswer: 'D',
  },
  {
    id: 'q-mat-12',
    subject: 'Matematika',
    question:
      'Sebuah tangki berkapasitas 120 liter terisi air sebanyak 3/4 kapasitasnya. Kemudian 25 liter air digunakan. Air yang masih ada adalah ....',
    options: ['55 liter', '65 liter', '90 liter', '95 liter'],
    correctAnswer: 'B',
  },
  {
    id: 'q-mat-13',
    subject: 'Matematika',
    question:
      'Kegiatan dimulai pukul 07.35 dan selesai pukul 10.10. Di dalamnya terdapat waktu istirahat 20 menit. Lama kegiatan tanpa istirahat adalah ....',
    options: ['2 jam 15 menit', '2 jam 35 menit', '2 jam 55 menit', '3 jam 15 menit'],
    correctAnswer: 'A',
  },
  {
    id: 'q-mat-14',
    subject: 'Matematika',
    question:
      'Dina membawa pita sepanjang 2,4 m. Ia memotongnya menjadi 6 bagian sama panjang. Panjang setiap bagian adalah ....',
    options: ['4 cm', '24 cm', '40 cm', '144 cm'],
    correctAnswer: 'C',
  },
  {
    id: 'q-mat-15',
    subject: 'Matematika',
    questionType: 'multiple_response',
    question:
      'Perhatikan sifat bangun datar berikut. Pernyataan yang benar adalah ....',
    options: [
      'Persegi mempunyai empat sisi sama panjang.',
      'Setiap persegi panjang mempunyai empat sisi sama panjang.',
      'Segitiga mempunyai tiga sisi.',
      'Persegi panjang mempunyai empat sudut siku-siku.',
    ],
    correctAnswer: 'A',
    correctAnswers: ['A', 'C', 'D'],
  },
  {
    id: 'q-mat-16',
    subject: 'Matematika',
    questionType: 'true_false_table',
    question:
      'Informasi: Sebuah balok berukuran panjang 10 cm, lebar 6 cm, dan tinggi 4 cm diletakkan dengan alas berukuran 10 cm × 6 cm. Sisi depan berukuran 10 cm × 4 cm.\n\nTentukan benar atau salah setiap pernyataan berdasarkan teks.',
    options: ['Benar', 'Salah', '-', '-'],
    correctAnswer: 'A',
    statements: [
      {
        label: 'a',
        text: 'Jika dilihat tepat dari atas, bentuk permukaannya persegi panjang berukuran 10 cm × 6 cm.',
        correctAnswer: 'Benar',
      },
      {
        label: 'b',
        text: 'Jika dilihat tepat dari depan, bentuk permukaannya persegi berukuran 4 cm × 4 cm.',
        correctAnswer: 'Salah',
      },
      {
        label: 'c',
        text: 'Jika dilihat tepat dari samping kanan, bentuk permukaannya persegi panjang berukuran 6 cm × 4 cm.',
        correctAnswer: 'Benar',
      },
    ],
  },
  {
    id: 'q-mat-17',
    subject: 'Matematika',
    question:
      'Gunakan tabel berikut untuk menjawab soal. Tabel menunjukkan jumlah buku yang dipinjam dari perpustakaan selama lima hari.\nSenin: 24 | Selasa: 32 | Rabu: 28 | Kamis: 36 | Jumat: 20\n\nHari dengan jumlah peminjaman terbanyak adalah ....',
    questionHtml:
      '<p>Gunakan tabel berikut untuk menjawab soal. Tabel menunjukkan jumlah buku yang dipinjam dari perpustakaan selama lima hari.</p><table><thead><tr><th>Hari</th><th>Jumlah buku</th></tr></thead><tbody><tr><td>Senin</td><td>24</td></tr><tr><td>Selasa</td><td>32</td></tr><tr><td>Rabu</td><td>28</td></tr><tr><td>Kamis</td><td>36</td></tr><tr><td>Jumat</td><td>20</td></tr></tbody></table><p><strong>Hari dengan jumlah peminjaman terbanyak adalah ....</strong></p>',
    options: ['Senin', 'Selasa', 'Kamis', 'Jumat'],
    correctAnswer: 'C',
  },
  {
    id: 'q-mat-18',
    subject: 'Matematika',
    question:
      'Gunakan tabel berikut untuk menjawab soal. Tabel menunjukkan jumlah buku yang dipinjam dari perpustakaan selama lima hari.\nSenin: 24 | Selasa: 32 | Rabu: 28 | Kamis: 36 | Jumat: 20\n\nSelisih jumlah buku yang dipinjam pada Selasa dan Jumat adalah ....',
    questionHtml:
      '<p>Gunakan tabel berikut untuk menjawab soal. Tabel menunjukkan jumlah buku yang dipinjam dari perpustakaan selama lima hari.</p><table><thead><tr><th>Hari</th><th>Jumlah buku</th></tr></thead><tbody><tr><td>Senin</td><td>24</td></tr><tr><td>Selasa</td><td>32</td></tr><tr><td>Rabu</td><td>28</td></tr><tr><td>Kamis</td><td>36</td></tr><tr><td>Jumat</td><td>20</td></tr></tbody></table><p><strong>Selisih jumlah buku yang dipinjam pada Selasa dan Jumat adalah ....</strong></p>',
    options: ['8 buku', '12 buku', '16 buku', '52 buku'],
    correctAnswer: 'B',
  },
  {
    id: 'q-mat-19',
    subject: 'Matematika',
    questionType: 'multiple_response',
    question:
      'Gunakan tabel berikut untuk menjawab soal. Tabel menunjukkan jumlah buku yang dipinjam dari perpustakaan selama lima hari.\nSenin: 24 | Selasa: 32 | Rabu: 28 | Kamis: 36 | Jumat: 20\n\nPernyataan yang sesuai dengan data adalah ....',
    questionHtml:
      '<p>Gunakan tabel berikut untuk menjawab soal. Tabel menunjukkan jumlah buku yang dipinjam dari perpustakaan selama lima hari.</p><table><thead><tr><th>Hari</th><th>Jumlah buku</th></tr></thead><tbody><tr><td>Senin</td><td>24</td></tr><tr><td>Selasa</td><td>32</td></tr><tr><td>Rabu</td><td>28</td></tr><tr><td>Kamis</td><td>36</td></tr><tr><td>Jumat</td><td>20</td></tr></tbody></table><p><strong>Pernyataan yang sesuai dengan data adalah ....</strong></p>',
    options: [
      'Total peminjaman selama lima hari adalah 140 buku.',
      'Peminjaman pada Rabu lebih banyak daripada Selasa.',
      'Jumlah peminjaman Kamis dan Jumat adalah 56 buku.',
      'Jumlah peminjaman Senin dan Rabu sama dengan peminjaman Selasa dan Jumat.',
    ],
    correctAnswer: 'A',
    correctAnswers: ['A', 'C', 'D'],
  },
  {
    id: 'q-mat-20',
    subject: 'Matematika',
    questionType: 'true_false_table',
    question:
      'Informasi: Sebanyak 30 siswa memilih tepat satu kegiatan ekstrakurikuler. Hasilnya: pramuka 12 siswa, seni tari 8 siswa, dan olahraga 10 siswa.\n\nTentukan benar atau salah setiap pernyataan berdasarkan teks.',
    options: ['Benar', 'Salah', '-', '-'],
    correctAnswer: 'A',
    statements: [
      {
        label: 'a',
        text: 'Pramuka dipilih siswa paling banyak.',
        correctAnswer: 'Benar',
      },
      {
        label: 'b',
        text: 'Jumlah pemilih seni tari dan olahraga adalah 18 siswa.',
        correctAnswer: 'Benar',
      },
      {
        label: 'c',
        text: 'Lebih dari separuh seluruh siswa memilih pramuka.',
        correctAnswer: 'Salah',
      },
    ],
  },
  {
    id: 'q-bin-1',
    subject: 'Bahasa Indonesia',
    question:
      'Kalimat di bawah ini yang menggunakan tanda baca tanya (?) dengan tepat adalah ...',
    options: [
      'Tolong ambilkan buku di atas meja?',
      'Siapa nama wali kelas kita sekarang?',
      'Hari ini cuaca sangat cerah?',
      'Ibu sedang memasak sayur di dapur?',
    ],
    correctAnswer: 'B',
  },
  {
    id: 'q-bin-2',
    subject: 'Bahasa Indonesia',
    question: 'Sinonim (persamaan kata) dari kata "rajin" adalah ...',
    options: ['Malas', 'Giat', 'Lambat', 'Lemah'],
    correctAnswer: 'B',
  },
  {
    id: 'q-bin-3',
    subject: 'Bahasa Indonesia',
    question:
      'Perhatikan pantun: "Berakit-rakit ke hulu, berenang-renang ke tepian. Bersakit-sakit dahulu, bersenang-senang kemudian." Pesan utama dari pantun tersebut adalah ...',
    options: [
      'Kita harus selalu bermain di sungai bersama teman',
      'Kesuksesan diraih setelah berusaha dan bekerja keras',
      'Beristirahatlah sebelum memulai pekerjaan berat',
      'Jangan pernah pergi berenang sendirian ke hulu',
    ],
    correctAnswer: 'B',
  },
  {
    id: 'q-ipas-1',
    subject: 'IPAS',
    question:
      'Bagian tumbuhan yang berfungsi menyerap air dan zat hara dari dalam tanah adalah ...',
    options: ['Daun', 'Bunga', 'Batang', 'Akar'],
    correctAnswer: 'D',
  },
  {
    id: 'q-ipas-2',
    subject: 'IPAS',
    question: 'Perubahan wujud benda dari cair menjadi gas disebut ...',
    options: ['Membeku', 'Mencair', 'Menguap', 'Mengembun'],
    correctAnswer: 'C',
  },
  {
    id: 'q-ipas-3',
    subject: 'IPAS',
    question: 'Sumber energi utama bagi kehidupan makhluk hidup di Bumi adalah ...',
    options: ['Angin', 'Matahari', 'Baterai', 'Minyak bumi'],
    correctAnswer: 'B',
  },
];

export const DEFAULT_SD_QUESTIONS: CbtQuestion[] = RAW_SD_QUESTIONS.map(
  (q) => ({
    ...q,
    level: 'SD/MI',
  })
);

export const DEFAULT_SMP_QUESTIONS: CbtQuestion[] = [
  {
    id: 'q-smp-mat-1',
    level: 'SMP/MTs',
    subject: 'Matematika',
    question:
      'Hasil dari (-12) + 8 × 3 - (-6) adalah ...',
    options: ['18', '6', '12', '-6'],
    correctAnswer: 'A',
  },
  {
    id: 'q-smp-mat-2',
    level: 'SMP/MTs',
    subject: 'Matematika',
    questionType: 'multiple_response',
    question:
      'Diketahui himpunan A = {x | 2 ≤ x < 10, x bilangan prima}. Pernyataan yang benar tentang himpunan A adalah ...',
    options: [
      '2 merupakan anggota himpunan A',
      '9 merupakan anggota himpunan A',
      'Banyak anggota himpunan A adalah 4',
      '5 dan 7 merupakan anggota himpunan A',
    ],
    correctAnswer: 'A',
    correctAnswers: ['A', 'C', 'D'],
  },
  {
    id: 'q-smp-mat-3',
    level: 'SMP/MTs',
    subject: 'Matematika',
    question:
      'Sebuah peta memiliki skala 1 : 250.000. Jika jarak dua kota pada peta adalah 6 cm, jarak sebenarnya kedua kota tersebut adalah ...',
    options: ['1,5 km', '15 km', '150 km', '25 km'],
    correctAnswer: 'B',
  },
  {
    id: 'q-smp-bin-1',
    level: 'SMP/MTs',
    subject: 'Bahasa Indonesia',
    question:
      'Bacalah kutipan teks berikut!\n"Pengelolaan sampah plastik di lingkungan sekolah perlu melibatkan seluruh warga sekolah agar tercipta budaya bersih dan sehat secara berkelanjutan."\nMakna kata "berkelanjutan" pada kalimat tersebut adalah ...',
    options: [
      'Berlangsung terus-menerus',
      'Dilakukan sesekali saja',
      'Memerlukan biaya besar',
      'Hanya dikerjakan petugas',
    ],
    correctAnswer: 'A',
  },
  {
    id: 'q-smp-bin-2',
    level: 'SMP/MTs',
    subject: 'Bahasa Indonesia',
    questionType: 'true_false_table',
    question:
      'Perhatikan kalimat-kalimat berikut dan tentukan apakah penggunaan kata bakunya Benar atau Salah.',
    options: ['Benar', 'Salah', '-', '-'],
    correctAnswer: 'A',
    statements: [
      {
        label: 'a',
        text: 'Para siswa melakukan praktik laboratorium IPA di ruang sebelah.',
        correctAnswer: 'Benar',
      },
      {
        label: 'b',
        text: 'Apotik sekolah menyediakan perlengkapan pertolongan pertama.',
        correctAnswer: 'Salah',
      },
      {
        label: 'c',
        text: 'Hasil analisis data percobaan ditulis dalam laporan resmi.',
        correctAnswer: 'Benar',
      },
    ],
  },
  {
    id: 'q-smp-ipa-1',
    level: 'SMP/MTs',
    subject: 'IPA',
    question:
      'Organel sel yang berfungsi sebagai tempat berlangsungnya respirasi seluler dan penghasil energi utama pada sel eukariotik adalah ...',
    options: ['Ribosom', 'Mitokondria', 'Lisosom', 'Badan Golgi'],
    correctAnswer: 'B',
  },
  {
    id: 'q-smp-ipa-2',
    level: 'SMP/MTs',
    subject: 'IPA',
    question:
      'Sebuah benda bermassa 4 kg didorong dengan gaya sebesar 24 N pada permukaan licin. Percepatan yang dialami benda tersebut adalah ...',
    options: ['4 m/s²', '6 m/s²', '20 m/s²', '96 m/s²'],
    correctAnswer: 'B',
  },
  {
    id: 'q-smp-ips-1',
    level: 'SMP/MTs',
    subject: 'IPS',
    question:
      'Interaksi sosial yang terjadi karena adanya pertukaran budaya dan kerja sama antarnegara dalam bidang ekonomi disebut ...',
    options: [
      'Isolasi budaya',
      'Globalisasi dan kerja sama internasional',
      'Urbanisasi penduduk',
      'Diferensiasi sosial',
    ],
    correctAnswer: 'B',
  },
  {
    id: 'q-smp-eng-1',
    level: 'SMP/MTs',
    subject: 'Bahasa Inggris',
    question:
      'Rina: "Congratulations on winning the science olympiad!"\nBima: "____. I really appreciate your support."',
    options: [
      'Thank you very much',
      'Never mind',
      'Good luck to you',
      'See you tomorrow',
    ],
    correctAnswer: 'A',
  },
];

export const DEFAULT_QUESTIONS: CbtQuestion[] = [
  ...DEFAULT_SD_QUESTIONS,
  ...DEFAULT_SMP_QUESTIONS,
];

export function getDefaultQuestionsByLevel(
  level?: EducationLevel
): CbtQuestion[] {
  if (level === 'SMP/MTs') return DEFAULT_SMP_QUESTIONS;
  if (level === 'SD/MI') return DEFAULT_SD_QUESTIONS;
  return DEFAULT_QUESTIONS;
}
