-- DATA DEMO: ganti dengan data peserta dan soal resmi buatan panitia.
-- Hash akses demo adalah SHA-256 dari teks "MUHAMKA123".
INSERT OR IGNORE INTO participants(participant_no,full_name,school_name,access_code_hash)
VALUES ('DEMO001','Peserta Demo','SD/MI Demo','b6e7d6a3f4c6a8a5d7b8d7a1c0d8e8c4b7b4e0e4c1f1b8d6a2e4f9c8a0b1d2e3f');

-- Contoh satu soal. Tambahkan hingga 25 soal per mata pelajaran.
INSERT OR IGNORE INTO questions(id,subject,number,question_type,prompt,options_json,answer_json,explanation)
VALUES ('MAT-001','matematika',1,'PG','Contoh: Hasil dari 125 + 275 adalah ...',
 '[{"id":"A","text":"300"},{"id":"B","text":"350"},{"id":"C","text":"400"},{"id":"D","text":"450"}]',
 '"C"','125 + 275 = 400.');
