import type { CbtQuestion } from '../types/cbt';

export const DEFAULT_QUESTIONS: CbtQuestion[] = [
  {
    id: 'q-mat-1',
    subject: 'Matematika',
    question: 'Hasil penjumlahan dari 245 + 178 adalah ...',
    options: ['413', '423', '433', '323'],
    correctAnswer: 'B',
  },
  {
    id: 'q-mat-2',
    subject: 'Matematika',
    question:
      'Sebuah taman berbentuk persegi memiliki panjang sisi 12 meter. Berapakah keliling taman tersebut?',
    options: ['24 meter', '36 meter', '48 meter', '144 meter'],
    correctAnswer: 'C',
  },
  {
    id: 'q-mat-3',
    subject: 'Matematika',
    question:
      'Ibu membeli 4 kotak kue. Setiap kotak berisi 15 kue. Banyak seluruh kue yang dibeli Ibu adalah ...',
    options: ['45 kue', '50 kue', '60 kue', '65 kue'],
    correctAnswer: 'C',
  },
  {
    id: 'q-mat-4',
    subject: 'Matematika',
    question: 'Pecahan yang senilai dengan 1/2 adalah ...',
    options: ['2/3', '3/6', '2/5', '4/6'],
    correctAnswer: 'B',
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
