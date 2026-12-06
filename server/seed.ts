import crypto from 'node:crypto';
import { db } from './db.ts';

export function hashSha256(input: string): string {
  return crypto.createHash('sha256').update(input).digest('hex');
}

interface QuestionSeed {
  id: string;
  subject: 'matematika' | 'bahasa-indonesia';
  number: number;
  question_type: 'PG' | 'PGK-MCMA' | 'PGK-KATEGORI';
  prompt: string;
  options: Array<{ id: string; text: string }>;
  answer: unknown;
  explanation: string;
}

const MATEMATIKA_QUESTIONS: QuestionSeed[] = [
  {
    id: 'MAT-001',
    subject: 'matematika',
    number: 1,
    question_type: 'PG',
    prompt: 'Hasil dari 125 + 275 adalah ...',
    options: [
      { id: 'A', text: '300' },
      { id: 'B', text: '350' },
      { id: 'C', text: '400' },
      { id: 'D', text: '450' },
    ],
    answer: 'C',
    explanation: '125 + 275 = 400.',
  },
  {
    id: 'MAT-002',
    subject: 'matematika',
    number: 2,
    question_type: 'PG',
    prompt: 'Hasil dari 2.450 - 875 + 325 adalah ...',
    options: [
      { id: 'A', text: '1.800' },
      { id: 'B', text: '1.900' },
      { id: 'C', text: '1.950' },
      { id: 'D', text: '2.000' },
    ],
    answer: 'B',
    explanation: '2.450 - 875 = 1.575, lalu 1.575 + 325 = 1.900.',
  },
  {
    id: 'MAT-003',
    subject: 'matematika',
    number: 3,
    question_type: 'PG',
    prompt: 'FPB dari bilangan 24, 36, dan 48 adalah ...',
    options: [
      { id: 'A', text: '6' },
      { id: 'B', text: '8' },
      { id: 'C', text: '12' },
      { id: 'D', text: '24' },
    ],
    answer: 'C',
    explanation: 'Faktorisasi prima: 24 = 2³ × 3, 36 = 2² × 3², 48 = 2⁴ × 3. FPB = 2² × 3 = 12.',
  },
  {
    id: 'MAT-004',
    subject: 'matematika',
    number: 4,
    question_type: 'PG',
    prompt: 'Lampu A menyala setiap 6 detik, lampu B setiap 8 detik, dan lampu C setiap 12 detik. Jika ketiga lampu menyala bersamaan pada pukul 08.00.00, pada pukul berapa ketiganya menyala bersamaan lagi?',
    options: [
      { id: 'A', text: '08.00.18' },
      { id: 'B', text: '08.00.24' },
      { id: 'C', text: '08.00.36' },
      { id: 'D', text: '08.00.48' },
    ],
    answer: 'B',
    explanation: 'KPK dari 6, 8, dan 12 adalah 24 detik. Jadi menyala bersamaan lagi pada 08.00.24.',
  },
  {
    id: 'MAT-005',
    subject: 'matematika',
    number: 5,
    question_type: 'PGK-MCMA',
    prompt: 'Perhatikan bilangan-bilangan berikut: 3/4, 0,72, 78%, dan 4/5. Pilihlah DUA pernyataan yang BENAR mengenai perbandingan nilai bilangan tersebut!',
    options: [
      { id: 'A', text: '0,72 merupakan bilangan dengan nilai paling kecil' },
      { id: 'B', text: '3/4 lebih besar daripada 78%' },
      { id: 'C', text: '4/5 merupakan bilangan dengan nilai paling besar' },
      { id: 'D', text: '78% lebih kecil daripada 3/4' },
    ],
    answer: ['A', 'C'],
    explanation: 'Dalam desimal: 3/4 = 0,75; 0,72 = 0,72; 78% = 0,78; 4/5 = 0,80. Terkecil adalah 0,72 (A) dan terbesar adalah 4/5 (C).',
  },
  {
    id: 'MAT-006',
    subject: 'matematika',
    number: 6,
    question_type: 'PG',
    prompt: 'Hasil dari 2 1/4 + 1,5 - 3/4 adalah ...',
    options: [
      { id: 'A', text: '2,5' },
      { id: 'B', text: '3,0' },
      { id: 'C', text: '3,25' },
      { id: 'D', text: '3,5' },
    ],
    answer: 'B',
    explanation: '2,25 + 1,50 - 0,75 = 3,00.',
  },
  {
    id: 'MAT-007',
    subject: 'matematika',
    number: 7,
    question_type: 'PG',
    prompt: 'Sebuah toko memberikan diskon 20% untuk sebuah tas seharga Rp150.000,00. Harga tas yang harus dibayar setelah diskon adalah ...',
    options: [
      { id: 'A', text: 'Rp115.000,00' },
      { id: 'B', text: 'Rp120.000,00' },
      { id: 'C', text: 'Rp125.000,00' },
      { id: 'D', text: 'Rp130.000,00' },
    ],
    answer: 'B',
    explanation: 'Diskon = 20% × Rp150.000 = Rp30.000. Harga bayar = Rp150.000 - Rp30.000 = Rp120.000,00.',
  },
  {
    id: 'MAT-008',
    subject: 'matematika',
    number: 8,
    question_type: 'PGK-KATEGORI',
    prompt: 'Perbandingan banyak kelereng Arman dan Budi adalah 3 : 5. Jumlah kelereng mereka berdua adalah 40 butir. Tentukan Benar atau Salah untuk setiap pernyataan berikut!',
    options: [
      { id: 'S1', text: 'Banyak kelereng Arman adalah 15 butir' },
      { id: 'S2', text: 'Banyak kelereng Budi adalah 24 butir' },
      { id: 'S3', text: 'Selisih kelereng mereka adalah 10 butir' },
    ],
    answer: { S1: 'B', S2: 'S', S3: 'B' },
    explanation: 'Total bagian = 3 + 5 = 8. 1 bagian = 40/8 = 5. Arman = 3 × 5 = 15 (Benar), Budi = 5 × 5 = 25 (S2 Salah), Selisih = 25 - 15 = 10 (Benar).',
  },
  {
    id: 'MAT-009',
    subject: 'matematika',
    number: 9,
    question_type: 'PG',
    prompt: 'Jarak antara Kota P dan Kota Q pada peta berskala 1 : 500.000 adalah 6 cm. Jarak sebenarnya kedua kota tersebut adalah ...',
    options: [
      { id: 'A', text: '3 km' },
      { id: 'B', text: '30 km' },
      { id: 'C', text: '300 km' },
      { id: 'D', text: '3.000 km' },
    ],
    answer: 'B',
    explanation: 'Jarak sebenarnya = 6 × 500.000 cm = 3.000.000 cm = 30 km.',
  },
  {
    id: 'MAT-010',
    subject: 'matematika',
    number: 10,
    question_type: 'PG',
    prompt: 'Sebuah mobil berangkat dari Purwokerto pukul 07.15 menuju Yogyakarta dengan kecepatan rata-rata 60 km/jam. Jika jarak yang ditempuh 150 km, pukul berapa mobil tersebut tiba di Yogyakarta?',
    options: [
      { id: 'A', text: '09.15' },
      { id: 'B', text: '09.30' },
      { id: 'C', text: '09.45' },
      { id: 'D', text: '10.15' },
    ],
    answer: 'C',
    explanation: 'Waktu tempuh = 150 / 60 = 2,5 jam = 2 jam 30 menit. 07.15 + 02.30 = 09.45.',
  },
  {
    id: 'MAT-011',
    subject: 'matematika',
    number: 11,
    question_type: 'PGK-MCMA',
    prompt: 'Manakah DUA operasi hitung berikut yang menghasilkan bilangan bulat negatif?',
    options: [
      { id: 'A', text: '-18 + 12' },
      { id: 'B', text: '-15 - (-20)' },
      { id: 'C', text: '4 × (-7) + 10' },
      { id: 'D', text: '-36 : (-6)' },
    ],
    answer: ['A', 'C'],
    explanation: '-18 + 12 = -6 (negatif) dan 4 × (-7) + 10 = -28 + 10 = -18 (negatif). Sedangkan B = 5 dan D = 6.',
  },
  {
    id: 'MAT-012',
    subject: 'matematika',
    number: 12,
    question_type: 'PG',
    prompt: 'Hasil dari 15² - √144 adalah ...',
    options: [
      { id: 'A', text: '203' },
      { id: 'B', text: '213' },
      { id: 'C', text: '223' },
      { id: 'D', text: '237' },
    ],
    answer: 'B',
    explanation: '15² = 225 dan √144 = 12. Jadi 225 - 12 = 213.',
  },
  {
    id: 'MAT-013',
    subject: 'matematika',
    number: 13,
    question_type: 'PG',
    prompt: 'Keliling sebuah taman berbentuk persegi panjang dengan panjang 28 m dan lebar 16 m adalah ...',
    options: [
      { id: 'A', text: '44 m' },
      { id: 'B', text: '72 m' },
      { id: 'C', text: '88 m' },
      { id: 'D', text: '448 m' },
    ],
    answer: 'C',
    explanation: 'Keliling = 2 × (p + l) = 2 × (28 + 16) = 2 × 44 = 88 m.',
  },
  {
    id: 'MAT-014',
    subject: 'matematika',
    number: 14,
    question_type: 'PG',
    prompt: 'Sebuah segitiga memiliki alas 18 cm dan tinggi 14 cm. Luas segitiga tersebut adalah ...',
    options: [
      { id: 'A', text: '126 cm²' },
      { id: 'B', text: '136 cm²' },
      { id: 'C', text: '252 cm²' },
      { id: 'D', text: '262 cm²' },
    ],
    answer: 'A',
    explanation: 'Luas = 1/2 × alas × tinggi = 1/2 × 18 × 14 = 9 × 14 = 126 cm².',
  },
  {
    id: 'MAT-015',
    subject: 'matematika',
    number: 15,
    question_type: 'PGK-KATEGORI',
    prompt: 'Sebuah lingkaran memiliki panjang jari-jari 14 cm (gunakan π = 22/7). Tentukan Benar atau Salah untuk setiap pernyataan berikut!',
    options: [
      { id: 'S1', text: 'Diameter lingkaran tersebut adalah 28 cm' },
      { id: 'S2', text: 'Keliling lingkaran tersebut adalah 88 cm' },
      { id: 'S3', text: 'Luas lingkaran tersebut adalah 308 cm²' },
    ],
    answer: { S1: 'B', S2: 'B', S3: 'S' },
    explanation: 'd = 2 × 14 = 28 cm (Benar). Keliling = 22/7 × 28 = 88 cm (Benar). Luas = 22/7 × 14 × 14 = 616 cm², bukan 308 cm² (Salah).',
  },
  {
    id: 'MAT-016',
    subject: 'matematika',
    number: 16,
    question_type: 'PG',
    prompt: 'Sebuah bak mandi berbentuk balok berukuran panjang 80 cm, lebar 50 cm, dan tinggi 60 cm. Volume air maksimal yang dapat ditampung bak mandi tersebut adalah ... liter.',
    options: [
      { id: 'A', text: '24 liter' },
      { id: 'B', text: '190 liter' },
      { id: 'C', text: '240 liter' },
      { id: 'D', text: '2.400 liter' },
    ],
    answer: 'C',
    explanation: 'Volume = 80 × 50 × 60 = 240.000 cm³ = 240 dm³ = 240 liter.',
  },
  {
    id: 'MAT-017',
    subject: 'matematika',
    number: 17,
    question_type: 'PG',
    prompt: 'Luas permukaan sebuah kubus yang memiliki panjang rusuk 9 cm adalah ...',
    options: [
      { id: 'A', text: '324 cm²' },
      { id: 'B', text: '486 cm²' },
      { id: 'C', text: '540 cm²' },
      { id: 'D', text: '729 cm²' },
    ],
    answer: 'B',
    explanation: 'Luas permukaan kubus = 6 × s² = 6 × 81 = 486 cm².',
  },
  {
    id: 'MAT-018',
    subject: 'matematika',
    number: 18,
    question_type: 'PGK-MCMA',
    prompt: 'Pilihlah DUA sifat yang dimiliki oleh bangun datar belah ketupat!',
    options: [
      { id: 'A', text: 'Keempat sisinya sama panjang' },
      { id: 'B', text: 'Keempat sudutnya siku-siku' },
      { id: 'C', text: 'Kedua diagonalnya saling berpotongan tegak lurus' },
      { id: 'D', text: 'Memiliki tepat satu pasang sisi sejajar' },
    ],
    answer: ['A', 'C'],
    explanation: 'Belah ketupat memiliki keempat sisi sama panjang (A) dan diagonal saling berpotongan tegak lurus (C).',
  },
  {
    id: 'MAT-019',
    subject: 'matematika',
    number: 19,
    question_type: 'PG',
    prompt: 'Sebuah tabung memiliki jari-jari alas 7 cm dan tinggi 10 cm (π = 22/7). Volume tabung tersebut adalah ...',
    options: [
      { id: 'A', text: '440 cm³' },
      { id: 'B', text: '770 cm³' },
      { id: 'C', text: '1.540 cm³' },
      { id: 'D', text: '3.080 cm³' },
    ],
    answer: 'C',
    explanation: 'Volume = π × r² × t = 22/7 × 7 × 7 × 10 = 154 × 10 = 1.540 cm³.',
  },
  {
    id: 'MAT-020',
    subject: 'matematika',
    number: 20,
    question_type: 'PG',
    prompt: 'Data nilai ulangan Matematika 8 siswa adalah: 75, 80, 90, 85, 70, 80, 95, 85. Rata-rata (mean) nilai ulangan tersebut adalah ...',
    options: [
      { id: 'A', text: '80,5' },
      { id: 'B', text: '82,5' },
      { id: 'C', text: '83,5' },
      { id: 'D', text: '85,0' },
    ],
    answer: 'B',
    explanation: 'Jumlah nilai = 75+80+90+85+70+80+95+85 = 660. Rata-rata = 660 / 8 = 82,5.',
  },
  {
    id: 'MAT-021',
    subject: 'matematika',
    number: 21,
    question_type: 'PGK-KATEGORI',
    prompt: 'Berikut adalah data tinggi badan (cm) 7 siswa: 142, 145, 140, 145, 148, 145, 150. Tentukan Benar atau Salah pernyataan berikut!',
    options: [
      { id: 'S1', text: 'Modus dari data tersebut adalah 145 cm' },
      { id: 'S2', text: 'Median dari data tersebut adalah 148 cm' },
      { id: 'S3', text: 'Selisih tinggi tertinggi dan terendah adalah 10 cm' },
    ],
    answer: { S1: 'B', S2: 'S', S3: 'B' },
    explanation: 'Data urut: 140, 142, 145, 145, 145, 148, 150. Modus = 145 (Benar). Median = data ke-4 = 145 (S2 Salah). Jangkauan = 150 - 140 = 10 cm (Benar).',
  },
  {
    id: 'MAT-022',
    subject: 'matematika',
    number: 22,
    question_type: 'PG',
    prompt: 'Sebuah akuarium terisi air 3/4 bagian. Jika volume penuh akuarium adalah 160 liter, berapa liter air lagi yang diperlukan untuk memenuhi akuarium?',
    options: [
      { id: 'A', text: '30 liter' },
      { id: 'B', text: '40 liter' },
      { id: 'C', text: '80 liter' },
      { id: 'D', text: '120 liter' },
    ],
    answer: 'B',
    explanation: 'Sisa yang belum terisi = 1 - 3/4 = 1/4 bagian. 1/4 × 160 liter = 40 liter.',
  },
  {
    id: 'MAT-023',
    subject: 'matematika',
    number: 23,
    question_type: 'PGK-MCMA',
    prompt: 'Sebuah konveksi menerima pesanan seragam sekolah. Dalam 4 hari, 5 penjahit dapat menyelesaikan 60 potong seragam. Pilihlah DUA pernyataan yang BENAR!',
    options: [
      { id: 'A', text: 'Rata-rata hasil jahitan seluruh penjahit adalah 15 potong per hari' },
      { id: 'B', text: 'Satu penjahit rata-rata menghasilkan 3 potong seragam per hari' },
      { id: 'C', text: 'Dalam 6 hari, 5 penjahit dapat menyelesaikan 100 potong seragam' },
      { id: 'D', text: 'Dalam 2 hari, 5 penjahit dapat menyelesaikan 40 potong seragam' },
    ],
    answer: ['A', 'B'],
    explanation: 'Total per hari untuk 5 penjahit = 60 / 4 = 15 potong (A Benar). Per penjahit per hari = 15 / 5 = 3 potong (B Benar). Dalam 6 hari = 6 × 15 = 90 potong.',
  },
  {
    id: 'MAT-024',
    subject: 'matematika',
    number: 24,
    question_type: 'PG',
    prompt: 'Besar sudut terkecil yang dibentuk oleh jarum panjang dan jarum pendek pada pukul 04.00 adalah ...',
    options: [
      { id: 'A', text: '90°' },
      { id: 'B', text: '100°' },
      { id: 'C', text: '120°' },
      { id: 'D', text: '150°' },
    ],
    answer: 'C',
    explanation: 'Setiap 1 jam = 360° / 12 = 30°. Pada pukul 04.00 jaraknya 4 angka jam = 4 × 30° = 120°.',
  },
  {
    id: 'MAT-025',
    subject: 'matematika',
    number: 25,
    question_type: 'PGK-KATEGORI',
    prompt: 'Sebuah kebun berbentuk persegi memiliki panjang sisi 16 m. Di sekeliling kebun akan dipasang pagar dengan jarak antar tiang 2 m. Tentukan Benar atau Salah pernyataan berikut!',
    options: [
      { id: 'S1', text: 'Keliling kebun tersebut adalah 64 m' },
      { id: 'S2', text: 'Luas kebun tersebut adalah 256 m²' },
      { id: 'S3', text: 'Banyak tiang pagar yang dibutuhkan adalah 30 buah' },
    ],
    answer: { S1: 'B', S2: 'B', S3: 'S' },
    explanation: 'Keliling = 4 × 16 = 64 m (Benar). Luas = 16 × 16 = 256 m² (Benar). Jumlah tiang pada lintasan tertutup = 64 / 2 = 32 buah, bukan 30 (Salah).',
  },
];

const BAHASA_INDONESIA_QUESTIONS: QuestionSeed[] = [
  {
    id: 'BIN-001',
    subject: 'bahasa-indonesia',
    number: 1,
    question_type: 'PG',
    prompt: 'Bacalah paragraf berikut!\n\n"Kebiasaan membaca buku sejak dini memberikan banyak manfaat bagi siswa sekolah dasar. Membaca dapat memperkaya kosakata sekaligus melatih daya imajinasi anak. Selain itu, anak yang gemar membaca umumnya lebih mudah memahami pelajaran di kelas."\n\nKalimat utama paragraf tersebut terletak pada ...',
    options: [
      { id: 'A', text: 'Kalimat pertama' },
      { id: 'B', text: 'Kalimat kedua' },
      { id: 'C', text: 'Kalimat ketiga' },
      { id: 'D', text: 'Kalimat pertama dan ketiga' },
    ],
    answer: 'A',
    explanation: 'Paragraf tersebut bersifat deduktif; gagasan pokok disampaikan di kalimat pertama dan dijelaskan oleh kalimat kedua dan ketiga.',
  },
  {
    id: 'BIN-002',
    subject: 'bahasa-indonesia',
    number: 2,
    question_type: 'PG',
    prompt: '"Hutan bakau di pesisir pantai memiliki peran vital dalam mencegah abrasi. Akar bakau yang kuat mampu menahan terjangan ombak besar agar tidak mengikis daratan."\n\nMakna kata "vital" pada paragraf tersebut adalah ...',
    options: [
      { id: 'A', text: 'Sangat penting' },
      { id: 'B', text: 'Sangat tinggi' },
      { id: 'C', text: 'Cukup luas' },
      { id: 'D', text: 'Mudah rusak' },
    ],
    answer: 'A',
    explanation: 'Dalam KBBI, kata "vital" bermakna sangat penting untuk kehidupan atau keberlangsungan sesuatu.',
  },
  {
    id: 'BIN-003',
    subject: 'bahasa-indonesia',
    number: 3,
    question_type: 'PG',
    prompt: 'Sinonim kata "inovatif" dalam kalimat "Siswa SD itu menciptakan alat penyiram tanaman yang inovatif" adalah ...',
    options: [
      { id: 'A', text: 'Kuno' },
      { id: 'B', text: 'Kreatif' },
      { id: 'C', text: 'Sederhana' },
      { id: 'D', text: 'Mahal' },
    ],
    answer: 'B',
    explanation: 'Inovatif berarti bersifat memperkenalkan sesuatu yang baru atau penuh daya cipta (kreatif).',
  },
  {
    id: 'BIN-004',
    subject: 'bahasa-indonesia',
    number: 4,
    question_type: 'PG',
    prompt: 'Antonim kata "hemat" adalah ...',
    options: [
      { id: 'A', text: 'Cermat' },
      { id: 'B', text: 'Irit' },
      { id: 'C', text: 'Boros' },
      { id: 'D', text: 'Kikir' },
    ],
    answer: 'C',
    explanation: 'Lawan kata (antonim) dari hemat adalah boros.',
  },
  {
    id: 'BIN-005',
    subject: 'bahasa-indonesia',
    number: 5,
    question_type: 'PGK-MCMA',
    prompt: 'Perhatikan kalimat-kalimat berikut! Pilihlah DUA kalimat yang menggunakan tanda baca dan huruf kapital dengan BENAR sesuai EYD V!',
    options: [
      { id: 'A', text: 'Ibu membeli jeruk, apel, dan mangga di Pasar Wage.' },
      { id: 'B', text: 'Pada hari senin kami melaksanakan upacara bendera.' },
      { id: 'C', text: 'Dimana rumah pamanmu sekarang.' },
      { id: 'D', text: 'Rani bertanya, "Kapan kita berangkat ke perpustakaan?"' },
    ],
    answer: ['A', 'D'],
    explanation: 'Kalimat A benar menggunakan koma sebelum "dan" serta kapital pada nama tempat. Kalimat D benar menggunakan tanda kutip dan tanda tanya. Kalimat B kurang kapital pada "Senin" dan C salah tanda baca akhir.',
  },
  {
    id: 'BIN-006',
    subject: 'bahasa-indonesia',
    number: 6,
    question_type: 'PG',
    prompt: 'Bacalah kutipan cerita berikut!\n\n"Meskipun hujan turun deras, Bima tetap mengayuh sepedanya untuk mengantarkan buku catatan milik Edo yang tertinggal di sekolah. Edo sangat terharu melihat Bima basah kuyup demi menolongnya."\n\nWatak tokoh Bima dalam kutipan cerita tersebut adalah ...',
    options: [
      { id: 'A', text: 'Pemarah dan ceroboh' },
      { id: 'B', text: 'Setia kawan dan rela berkorban' },
      { id: 'C', text: 'Pemalu dan pendiam' },
      { id: 'D', text: 'Sombong dan acuh' },
    ],
    answer: 'B',
    explanation: 'Bima rela menerjang hujan deras demi mengembalikan buku temannya, menunjukkan sifat setia kawan dan rela berkorban.',
  },
  {
    id: 'BIN-007',
    subject: 'bahasa-indonesia',
    number: 7,
    question_type: 'PG',
    prompt: 'Amanat yang dapat dipetik dari kutipan cerita Bima dan Edo pada soal nomor 6 adalah ...',
    options: [
      { id: 'A', text: 'Kita harus selalu membawa payung saat musim hujan.' },
      { id: 'B', text: 'Jangan pernah meminjamkan buku kepada teman.' },
      { id: 'C', text: 'Kita hendaknya saling membantu teman yang sedang kesulitan.' },
      { id: 'D', text: 'Bersepeda saat hujan sangat menyenangkan.' },
    ],
    answer: 'C',
    explanation: 'Pesan moral cerita menekankan sikap tolong-menolong antarteman.',
  },
  {
    id: 'BIN-008',
    subject: 'bahasa-indonesia',
    number: 8,
    question_type: 'PGK-KATEGORI',
    prompt: 'Bacalah pantun berikut!\n\nJalan-jalan ke Kota Baru,\nJangan lupa membeli duku.\nRajinlah kamu membaca buku,\nAgar bertambah luas ilmumu.\n\nTentukan Benar atau Salah pernyataan berikut mengenai pantun di atas!',
    options: [
      { id: 'S1', text: 'Pantun tersebut bersajak a-b-a-b' },
      { id: 'S2', text: 'Baris pertama dan kedua merupakan isi pantun' },
      { id: 'S3', text: 'Pantun tersebut termasuk jenis pantun nasihat' },
    ],
    answer: { S1: 'B', S2: 'S', S3: 'B' },
    explanation: 'Rima akhir -ru, -ku, -ku, -mu (pada pantun a-b-a-b/a-a-a-a; di sini baris 1 & 2 sampiran sehingga S2 Salah). Isi mengajak rajin belajar (pantun nasihat, S3 Benar).',
  },
  {
    id: 'BIN-009',
    subject: 'bahasa-indonesia',
    number: 9,
    question_type: 'PG',
    prompt: 'Perhatikan kalimat rumpang berikut!\n\n"Para siswa kelas VI sedang ... data hasil pengamatan pertumbuhan kacang hijau di halaman sekolah."\n\nKata berimbuhan yang paling tepat untuk melengkapi kalimat tersebut adalah ...',
    options: [
      { id: 'A', text: 'dicatat' },
      { id: 'B', text: 'mencatat' },
      { id: 'C', text: 'catatan' },
      { id: 'D', text: 'tercatat' },
    ],
    answer: 'B',
    explanation: 'Kalimat aktif transitif dengan subjek pelaku "Para siswa" membutuhkan predikat kata kerja aktif "mencatat".',
  },
  {
    id: 'BIN-010',
    subject: 'bahasa-indonesia',
    number: 10,
    question_type: 'PG',
    prompt: 'Manakah kalimat berikut yang merupakan kalimat efektif?',
    options: [
      { id: 'A', text: 'Para hadirin sekalian dimohon untuk segera duduk di kursi masing-masing.' },
      { id: 'B', text: 'Bagi seluruh siswa-siswi kelas enam wajib mengikuti tryout hari ini.' },
      { id: 'C', text: 'Seluruh peserta didik kelas VI mengikuti tryout dengan tertib.' },
      { id: 'D', text: 'Dia masuk ke dalam ruang kelas lalu duduk.' },
    ],
    answer: 'C',
    explanation: 'Kalimat C hemat kata dan jelas strukturnya. A boros ("Para hadirin sekalian"), B ada preposisi di depan subjek ("Bagi"), D pleonasme ("masuk ke dalam").',
  },
  {
    id: 'BIN-011',
    subject: 'bahasa-indonesia',
    number: 11,
    question_type: 'PGK-MCMA',
    prompt: 'Pilihlah DUA kalimat yang mengandung kata tidak baku!',
    options: [
      { id: 'A', text: 'Apotek di depan puskesmas buka selama dua puluh empat jam.' },
      { id: 'B', text: 'Dokter memberikan nasehat agar pasien rutin berolahraga.' },
      { id: 'C', text: 'Siswa berlatih menyusun jadwal kegiatan secara sistematis.' },
      { id: 'D', text: 'Praktek laboratorium IPA dimulai pukul delapan pagi.' },
    ],
    answer: ['B', 'D'],
    explanation: 'Bentuk baku dari "nasehat" adalah "nasihat", dan bentuk baku dari "praktek" adalah "praktik". Kata "apotek" dan "sistematis" sudah baku.',
  },
  {
    id: 'BIN-012',
    subject: 'bahasa-indonesia',
    number: 12,
    question_type: 'PG',
    prompt: 'Perhatikan petunjuk penggunaan termometer badan digital berikut secara acak!\n(1) Tunggu hingga terdengar bunyi bip.\n(2) Tekan tombol daya hingga layar menyala.\n(3) Letakkan ujung sensor di ketiak dan jepit perlahan.\n(4) Baca angka suhu yang tertera pada layar.\n\nUrutan petunjuk yang tepat adalah ...',
    options: [
      { id: 'A', text: '(2) - (3) - (1) - (4)' },
      { id: 'B', text: '(2) - (1) - (3) - (4)' },
      { id: 'C', text: '(3) - (2) - (1) - (4)' },
      { id: 'D', text: '(1) - (2) - (3) - (4)' },
    ],
    answer: 'A',
    explanation: 'Nyalakan alat (2), letakkan sensor (3), tunggu bunyi bip (1), lalu baca hasil suhu (4).',
  },
  {
    id: 'BIN-013',
    subject: 'bahasa-indonesia',
    number: 13,
    question_type: 'PG',
    prompt: '"Walaupun berasal dari keluarga sederhana, Fajar dikenal sebagai anak yang ringan tangan membantu warga sekitar."\n\nArti ungkapan "ringan tangan" pada kalimat di atas adalah ...',
    options: [
      { id: 'A', text: 'Suka memukul' },
      { id: 'B', text: 'Suka menolong' },
      { id: 'C', text: 'Cepat bekerja' },
      { id: 'D', text: 'Mudah menyerah' },
    ],
    answer: 'B',
    explanation: 'Dalam konteks membantu warga sekitar, ungkapan "ringan tangan" berarti suka menolong.',
  },
  {
    id: 'BIN-014',
    subject: 'bahasa-indonesia',
    number: 14,
    question_type: 'PG',
    prompt: '"Daun-daun kelapa di pinggir pantai melambai-lambai seakan menyapa para pengunjung yang datang."\n\nKalimat tersebut menggunakan majas ...',
    options: [
      { id: 'A', text: 'Hiperbola' },
      { id: 'B', text: 'Metafora' },
      { id: 'C', text: 'Personifikasi' },
      { id: 'D', text: 'Simile' },
    ],
    answer: 'C',
    explanation: 'Majas personifikasi memberikan sifat atau perilaku manusia (melambai, menyapa) kepada benda mati/tumbuhan.',
  },
  {
    id: 'BIN-015',
    subject: 'bahasa-indonesia',
    number: 15,
    question_type: 'PGK-KATEGORI',
    prompt: 'Bacalah kutipan teks berita berikut!\n\n"Banjir setinggi 40 sentimeter merendam Jalan Sudirman, Purwokerto, pada Minggu (15/11) sore akibat saluran air tersumbat sampah plastik. Petugas kebersihan bersama warga segera bergotong royong membersihkan gorong-gorong sehingga air surut dua jam kemudian."\n\nTentukan Benar atau Salah untuk pernyataan berikut!',
    options: [
      { id: 'S1', text: 'Penyebab banjir dalam teks adalah tersumbatnya saluran air oleh sampah plastik' },
      { id: 'S2', text: 'Peristiwa banjir terjadi pada Minggu pagi hari' },
      { id: 'S3', text: 'Air mulai surut setelah petugas dan warga membersihkan gorong-gorong' },
    ],
    answer: { S1: 'B', S2: 'S', S3: 'B' },
    explanation: 'S1 sesuai teks (Benar). S2 salah karena kejadian terjadi pada Minggu sore, bukan pagi. S3 sesuai teks (Benar).',
  },
  {
    id: 'BIN-016',
    subject: 'bahasa-indonesia',
    number: 16,
    question_type: 'PG',
    prompt: 'Jenis paragraf yang berfungsi meyakinkan pembaca dengan menyertakan alasan logis dan fakta pendukung disebut paragraf ...',
    options: [
      { id: 'A', text: 'Narasi' },
      { id: 'B', text: 'Deskripsi' },
      { id: 'C', text: 'Argumentasi' },
      { id: 'D', text: 'Fiksi' },
    ],
    answer: 'C',
    explanation: 'Paragraf argumentasi bertujuan meyakinkan pembaca berdasarkan alasan, bukti, dan fakta yang logis.',
  },
  {
    id: 'BIN-017',
    subject: 'bahasa-indonesia',
    number: 17,
    question_type: 'PG',
    prompt: '"Ayah selalu mengingatkan kami agar tidak menjadi orang yang besar kepala ketika meraih juara."\n\nMakna ungkapan "besar kepala" adalah ...',
    options: [
      { id: 'A', text: 'Pemalas' },
      { id: 'B', text: 'Sombong' },
      { id: 'C', text: 'Pemberani' },
      { id: 'D', text: 'Keras hati' },
    ],
    answer: 'B',
    explanation: 'Ungkapan "besar kepala" berarti sombong atau tinggi hati.',
  },
  {
    id: 'BIN-018',
    subject: 'bahasa-indonesia',
    number: 18,
    question_type: 'PGK-MCMA',
    prompt: 'Perhatikan kutipan pidato berikut!\n\n"Hadirin yang berbahagia, marilah kita jaga kebersihan lingkungan sekolah dengan membuang sampah pada tempatnya dan memilah sampah organik serta anorganik."\n\nPilihlah DUA bagian informasi yang sesuai dengan kutipan pidato tersebut!',
    options: [
      { id: 'A', text: 'Pidato berisi ajakan menjaga kebersihan lingkungan sekolah' },
      { id: 'B', text: 'Pembicara mengajak siswa menanam seribu pohon di taman kota' },
      { id: 'C', text: 'Salah satu cara menjaga kebersihan adalah memilah sampah organik dan anorganik' },
      { id: 'D', text: 'Pidato disampaikan dalam acara perpisahan kelas VI' },
    ],
    answer: ['A', 'C'],
    explanation: 'Teks secara eksplisit mengajak menjaga kebersihan sekolah (A) dan memilah sampah organik serta anorganik (C).',
  },
  {
    id: 'BIN-019',
    subject: 'bahasa-indonesia',
    number: 19,
    question_type: 'PG',
    prompt: 'Penulisan tempat dan tanggal surat resmi yang tepat adalah ...',
    options: [
      { id: 'A', text: 'Kembaran, 12 November 2026.' },
      { id: 'B', text: 'Kembaran, 12 November 2026' },
      { id: 'C', text: 'kembaran: 12 November 2026' },
      { id: 'D', text: 'Kembaran - 12 november 2026' },
    ],
    answer: 'B',
    explanation: 'Penulisan tempat dan tanggal surat diawali huruf kapital, dipisah tanda koma, bulan kapital, dan tidak diakhiri tanda titik.',
  },
  {
    id: 'BIN-020',
    subject: 'bahasa-indonesia',
    number: 20,
    question_type: 'PG',
    prompt: 'Penggunaan kata depan "di" yang tepat terdapat pada kalimat ...',
    options: [
      { id: 'A', text: 'Buku cerita itu diletakkan dimeja guru.' },
      { id: 'B', text: 'Siswa berkumpul di halaman sekolah sejak pagi.' },
      { id: 'C', text: 'Surat undangan sudah di kirim kemarin sore.' },
      { id: 'D', text: 'Pameran lukisan dilaksanakan digedung serbaguna.' },
    ],
    answer: 'B',
    explanation: 'Kata depan "di" yang menunjukkan tempat ditulis terpisah ("di halaman"), sedangkan awalan "di-" ditulis serangkai ("dikirim").',
  },
  {
    id: 'BIN-021',
    subject: 'bahasa-indonesia',
    number: 21,
    question_type: 'PGK-KATEGORI',
    prompt: 'Bacalah informasi iklan layanan masyarakat berikut!\n\n"Hemat Energi, Selamatkan Bumi! Matikan lampu dan keran air bila tidak digunakan."\n\nTentukan Benar atau Salah pernyataan berikut!',
    options: [
      { id: 'S1', text: 'Teks tersebut bertujuan mengajak masyarakat menghemat listrik dan air' },
      { id: 'S2', text: 'Kalimat yang digunakan bersifat persuasif (ajakan)' },
      { id: 'S3', text: 'Iklan tersebut menawarkan produk lampu hemat energi bermerek tertentu' },
    ],
    answer: { S1: 'B', S2: 'B', S3: 'S' },
    explanation: 'Iklan layanan masyarakat mengajak publik berhemat energi (S1, S2 Benar) dan tidak mempromosikan merek dagang tertentu (S3 Salah).',
  },
  {
    id: 'BIN-022',
    subject: 'bahasa-indonesia',
    number: 22,
    question_type: 'PG',
    prompt: 'Kalimat iklan yang paling tepat untuk mempromosikan kegiatan "Lomba Menggambar Tingkat SD" adalah ...',
    options: [
      { id: 'A', text: 'Ayo tunjukkan bakat senimu! Ikuti Lomba Menggambar SD se-Kecamatan Kembaran!' },
      { id: 'B', text: 'Lomba menggambar kemarin berlangsung sangat meriah sekali.' },
      { id: 'C', text: 'Setiap siswa wajib membeli cat air baru sebelum lomba.' },
      { id: 'D', text: 'Menggambar adalah kegiatan mengisi waktu luang di rumah.' },
    ],
    answer: 'A',
    explanation: 'Kalimat iklan harus singkat, menarik, dan persuasif mengajak audiens berpartisipasi.',
  },
  {
    id: 'BIN-023',
    subject: 'bahasa-indonesia',
    number: 23,
    question_type: 'PGK-MCMA',
    prompt: 'Perhatikan daftar formulir pendaftaran berikut: (1) Nama Lengkap, (2) Tempat dan Tanggal Lahir, (3) Asal Sekolah, (4) Nomor Telepon Orang Tua. Pilihlah DUA isian yang sesuai untuk data identitas peserta tryout!',
    options: [
      { id: 'A', text: 'Nama Lengkap: Nadia Kartika Sari' },
      { id: 'B', text: 'Asal Sekolah: Jalan Merdeka No. 14' },
      { id: 'C', text: 'Tempat dan Tanggal Lahir: Banyumas, 14 Mei 2014' },
      { id: 'D', text: 'Nomor Telepon Orang Tua: SD Muhammadiyah Kembaran' },
    ],
    answer: ['A', 'C'],
    explanation: 'Isian A sesuai dengan kolom Nama Lengkap dan C sesuai dengan kolom Tempat dan Tanggal Lahir. B dan D tertukar antara alamat, sekolah, dan telepon.',
  },
  {
    id: 'BIN-024',
    subject: 'bahasa-indonesia',
    number: 24,
    question_type: 'PG',
    prompt: 'Peribahasa "Air beriak tanda tak dalam" memiliki arti ...',
    options: [
      { id: 'A', text: 'Orang yang banyak bicara biasanya kurang berilmu' },
      { id: 'B', text: 'Sungai yang berbatu selalu dangkal dan jernih' },
      { id: 'C', text: 'Seseorang yang rajin bekerja akan mendapat hasil melimpah' },
      { id: 'D', text: 'Setiap kesulitan pasti memiliki jalan keluar' },
    ],
    answer: 'A',
    explanation: 'Peribahasa "Air beriak tanda tak dalam" mengibaratkan orang yang banyak membual biasanya tidak memiliki banyak pengetahuan.',
  },
  {
    id: 'BIN-025',
    subject: 'bahasa-indonesia',
    number: 25,
    question_type: 'PGK-KATEGORI',
    prompt: 'Bacalah ringkasan laporan kunjungan berikut!\n\n"Pada hari Rabu, siswa kelas VI mengunjungi Museum Panglima Besar Jenderal Soedirman di Purwokerto. Mereka mencatat sejarah perjuangan sang jenderal dan mengamati benda-benda peninggalan bersejarah dengan tertib."\n\nTentukan Benar atau Salah pernyataan berikut!',
    options: [
      { id: 'S1', text: 'Kunjungan museum dilaksanakan oleh siswa kelas VI pada hari Rabu' },
      { id: 'S2', text: 'Lokasi museum yang dikunjungi berada di Kota Semarang' },
      { id: 'S3', text: 'Siswa mencatat sejarah perjuangan dan mengamati benda bersejarah' },
    ],
    answer: { S1: 'B', S2: 'S', S3: 'B' },
    explanation: 'S1 dan S3 sesuai isi laporan (Benar). S2 salah karena museum berada di Purwokerto, bukan Semarang.',
  },
];

export function seedDatabase(): void {
  const insertParticipant = db.prepare(`
    INSERT OR IGNORE INTO participants(participant_no, full_name, school_name, access_code_hash, active)
    VALUES (?, ?, ?, ?, 1)
  `);

  // Remove legacy DEMO001 account if present
  const demoRow = db.prepare(`SELECT id FROM participants WHERE participant_no = 'DEMO001'`).get() as { id: number } | undefined;
  if (demoRow) {
    db.prepare(`DELETE FROM exam_sessions WHERE participant_id = ?`).run(demoRow.id);
    db.prepare(`DELETE FROM auth_tokens WHERE participant_id = ?`).run(demoRow.id);
    db.prepare(`DELETE FROM participants WHERE id = ?`).run(demoRow.id);
  }

  const defaultHash = hashSha256('MUHAMKA123');
  const initialParticipants = [
    ['2026002', 'Aisyah Putri Rahmawati', 'SD Muhammadiyah Kembaran', defaultHash],
    ['2026003', 'Bagas Pratama', 'SDN 1 Kembaran', defaultHash],
    ['2026004', 'Citra Dewi Lestari', 'MI Muhammadiyah Pliken', defaultHash],
    ['2026005', 'Dimas Aditya Saputra', 'SDN 2 Purbadana', defaultHash],
  ];

  for (const [no, name, school, hash] of initialParticipants) {
    insertParticipant.run(no, name, school, hash);
  }

  const insertQuestion = db.prepare(`
    INSERT OR IGNORE INTO questions(id, subject, number, question_type, prompt, options_json, answer_json, explanation, active)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, 1)
  `);

  for (const q of [...MATEMATIKA_QUESTIONS, ...BAHASA_INDONESIA_QUESTIONS]) {
    insertQuestion.run(
      q.id,
      q.subject,
      q.number,
      q.question_type,
      q.prompt,
      JSON.stringify(q.options),
      JSON.stringify(q.answer),
      q.explanation
    );
  }

  // Seed realistic sample exam activity for 2026002 & 2026003 only if exam_sessions is empty
  const sessionCountRow = db.prepare(`SELECT COUNT(*) AS count FROM exam_sessions`).get() as { count: number };
  if (sessionCountRow.count === 0) {
    const now = Date.now();
    const getParticipant = db.prepare(`SELECT id FROM participants WHERE participant_no = ?`);
    const p2 = getParticipant.get('2026002') as { id: number } | undefined;
    const p3 = getParticipant.get('2026003') as { id: number } | undefined;
    const p4 = getParticipant.get('2026004') as { id: number } | undefined;

    const insertSession = db.prepare(`
      INSERT OR IGNORE INTO exam_sessions(participant_id, subject, started_at, ends_at, submitted_at, score, correct_count, wrong_count, blank_count)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);

    if (p2) {
      // Aisyah completed Matematika (88.0) and Bahasa Indonesia (92.0)
      insertSession.run(p2.id, 'matematika', now - 7200_000, now - 1800_000, now - 2400_000, 88.0, 22, 3, 0);
      insertSession.run(p2.id, 'bahasa-indonesia', now - 14000_000, now - 8600_000, now - 9500_000, 92.0, 23, 2, 0);
    }

    if (p3) {
      // Bagas is currently in progress on Matematika with 8 answered questions
      const res = insertSession.run(p3.id, 'matematika', now - 1200_000, now + 4200_000, null, null, null, null, null);
      const sessionId = Number(res.lastInsertRowid);
      const insertAns = db.prepare(`
        INSERT OR IGNORE INTO answers(session_id, question_id, answer_json, updated_at)
        VALUES (?, ?, ?, ?)
      `);
      for (let i = 1; i <= 8; i++) {
        const q = MATEMATIKA_QUESTIONS[i - 1];
        if (q) {
          insertAns.run(sessionId, q.id, JSON.stringify(q.answer), now - 600_000);
        }
      }
    }

    if (p4) {
      // Citra completed Matematika (76.0)
      insertSession.run(p4.id, 'matematika', now - 6000_000, now - 600_000, now - 1200_000, 76.0, 19, 5, 1);
    }
  }
}
