import React, { useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Download,
  FileText,
  Loader2,
  Upload,
  X,
} from 'lucide-react';
import { OPTION_LETTERS, type CbtQuestion } from '../types/cbt';
import {
  downloadWordTemplate,
  parseQuestionsFromWordFile,
} from '../lib/wordQuestionParser';

interface WordImportModalProps {
  isOpen: boolean;
  defaultSubjectSuggestions: string[];
  onClose: () => void;
  onImport: (
    questions: CbtQuestion[],
    replaceExisting: boolean
  ) => Promise<void>;
}

export function WordImportModal({
  isOpen,
  defaultSubjectSuggestions,
  onClose,
  onImport,
}: WordImportModalProps) {
  const [defaultSubject, setDefaultSubject] = useState('Matematika');
  const [replaceExisting, setReplaceExisting] = useState(false);
  const [fileName, setFileName] = useState('');
  const [parsing, setParsing] = useState(false);
  const [importing, setImporting] = useState(false);
  const [parsedQuestions, setParsedQuestions] = useState<CbtQuestion[]>([]);
  const [warnings, setWarnings] = useState<string[]>([]);
  const [error, setError] = useState('');

  const fileInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (isOpen) {
      setFileName('');
      setParsing(false);
      setImporting(false);
      setParsedQuestions([]);
      setWarnings([]);
      setError('');
      setReplaceExisting(false);
    }
  }, [isOpen]);

  useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !importing) onClose();
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, importing, onClose]);

  if (!isOpen) return null;

  const processFile = async (file: File) => {
    const lowerName = file.name.toLowerCase();
    if (!lowerName.endsWith('.docx')) {
      setError(
        'Format file harus .docx (Microsoft Word modern). Jika file masih .doc, simpan ulang sebagai .docx di Word.'
      );
      setParsedQuestions([]);
      setWarnings([]);
      return;
    }

    setParsing(true);
    setError('');
    setWarnings([]);
    setFileName(file.name);

    try {
      const result = await parseQuestionsFromWordFile(
        file,
        defaultSubject.trim() || 'Matematika'
      );
      setParsedQuestions(result.questions);
      setWarnings(result.warnings);
      if (result.questions.length === 0) {
        setError(
          'Tidak ditemukan soal lengkap dengan opsi A–D dan kunci jawaban di file Word ini. Silakan unduh contoh template untuk melihat format yang didukung.'
        );
      }
    } catch {
      setError(
        'Gagal membaca file Word. Pastikan file tidak rusak atau terproteksi kata sandi.'
      );
      setParsedQuestions([]);
    } finally {
      setParsing(false);
    }
  };

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (file) {
      void processFile(file);
    }
  };

  const handleConfirmImport = async () => {
    if (parsedQuestions.length === 0 || importing) return;
    setImporting(true);
    setError('');
    try {
      await onImport(parsedQuestions, replaceExisting);
      onClose();
    } catch {
      setError('Gagal mengunggah soal ke sistem. Periksa koneksi internet.');
      setImporting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4 backdrop-blur-xs"
      role="dialog"
      aria-modal="true"
      aria-labelledby="word-import-title"
    >
      <div className="flex max-h-[90vh] w-full max-w-3xl flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-xl">
        {/* Modal Header */}
        <div className="flex items-start justify-between gap-4 border-b border-slate-200 px-6 py-5">
          <div className="flex items-center gap-3">
            <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-sky-200 bg-sky-50 text-sky-600">
              <FileText className="h-5 w-5" aria-hidden="true" />
            </div>
            <div>
              <h2
                id="word-import-title"
                className="font-display text-xl font-bold text-slate-900"
              >
                Upload Soal dari File Word (.docx)
              </h2>
              <p className="text-sm text-slate-500">
                Impor banyak soal sekaligus tanpa mengetik satu per satu.
              </p>
            </div>
          </div>

          <button
            type="button"
            disabled={importing}
            onClick={onClose}
            aria-label="Tutup modal upload soal Word"
            className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl text-slate-400 transition-colors hover:bg-slate-100 hover:text-slate-700"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Scrollable Body */}
        <div className="flex-1 space-y-5 overflow-y-auto p-6">
          {/* Format Help & Template Download */}
          <div className="flex flex-col justify-between gap-4 rounded-2xl border border-sky-200 bg-sky-50/70 p-4 sm:flex-row sm:items-center">
            <div className="space-y-1 text-xs leading-relaxed text-sky-950 sm:text-sm">
              <p className="font-bold">Format yang didukung:</p>
              <p>
                Nomor soal (<span className="font-mono">1. ...</span>), opsi (
                <span className="font-mono">A.</span> s/d{' '}
                <span className="font-mono">D.</span>), dan kunci (
                <span className="font-mono">Kunci: B</span> atau tanda{' '}
                <span className="font-mono">*</span> pada opsi benar), atau
                tabel Word 6–8 kolom.
              </p>
            </div>
            <button
              type="button"
              onClick={() => void downloadWordTemplate()}
              className="inline-flex min-h-[40px] shrink-0 items-center gap-2 rounded-xl border border-sky-300 bg-white px-4 py-2 text-xs font-bold text-sky-800 transition-colors hover:bg-sky-100 whitespace-nowrap"
            >
              <Download className="h-4 w-4" aria-hidden="true" />
              <span>Download Contoh (.docx)</span>
            </button>
          </div>

          {/* Default Subject & File Picker */}
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <label
                htmlFor="word-default-subject"
                className="mb-1.5 block text-sm font-semibold text-slate-800"
              >
                Mata Pelajaran Default
              </label>
              <input
                id="word-default-subject"
                type="text"
                list="word-subject-list"
                value={defaultSubject}
                onChange={(e) => setDefaultSubject(e.target.value)}
                placeholder="Contoh: Matematika"
                className="w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2.5 text-sm font-medium text-slate-900 focus:border-sky-600 focus:outline-none focus:ring-2 focus:ring-sky-600/20"
              />
              <datalist id="word-subject-list">
                {defaultSubjectSuggestions.map((sub) => (
                  <option key={sub} value={sub} />
                ))}
              </datalist>
              <p className="mt-1 text-xs text-slate-500">
                Dipakai jika file Word tidak mencantumkan baris Mapel.
              </p>
            </div>

            <div>
              <span className="mb-1.5 block text-sm font-semibold text-slate-800">
                Mode Penyimpanan
              </span>
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => setReplaceExisting(false)}
                  className={`min-h-[42px] rounded-xl border px-3 py-2 text-xs font-bold transition-colors ${
                    !replaceExisting
                      ? 'border-sky-600 bg-sky-50 text-sky-800'
                      : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                  }`}
                >
                  Tambahkan ke Bank Soal
                </button>
                <button
                  type="button"
                  onClick={() => setReplaceExisting(true)}
                  className={`min-h-[42px] rounded-xl border px-3 py-2 text-xs font-bold transition-colors ${
                    replaceExisting
                      ? 'border-amber-500 bg-amber-50 text-amber-900'
                      : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                  }`}
                >
                  Ganti Semua Soal Lama
                </button>
              </div>
            </div>
          </div>

          {/* File Upload Dropzone */}
          <div>
            <input
              ref={fileInputRef}
              type="file"
              accept=".docx,application/vnd.openxmlformats-officedocument.wordprocessingml.document"
              onChange={handleFileChange}
              className="hidden"
            />
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              disabled={parsing || importing}
              className="flex w-full flex-col items-center justify-center rounded-2xl border-2 border-dashed border-slate-300 bg-slate-50 px-6 py-8 text-center transition-colors hover:border-sky-400 hover:bg-sky-50/40"
            >
              {parsing ? (
                <>
                  <Loader2
                    className="h-8 w-8 animate-spin text-sky-600"
                    aria-hidden="true"
                  />
                  <p className="mt-2.5 text-sm font-semibold text-slate-700">
                    Membaca isi file Word...
                  </p>
                </>
              ) : (
                <>
                  <Upload
                    className="h-8 w-8 text-sky-600"
                    aria-hidden="true"
                  />
                  <p className="mt-2.5 text-sm font-bold text-slate-900">
                    {fileName
                      ? `File terpilih: ${fileName}`
                      : 'Klik untuk memilih file Word (.docx)'}
                  </p>
                  <p className="mt-1 text-xs text-slate-500">
                    Mendukung file Microsoft Word (.docx) hingga ratusan soal
                  </p>
                </>
              )}
            </button>
          </div>

          {error && (
            <div
              role="alert"
              className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm font-medium text-rose-700"
            >
              {error}
            </div>
          )}

          {warnings.length > 0 && (
            <div className="rounded-xl border border-amber-200 bg-amber-50 p-4 text-xs text-amber-900">
              <div className="flex items-center gap-2 font-bold">
                <AlertTriangle className="h-4 w-4 shrink-0" aria-hidden="true" />
                <span>Catatan Pembacaan ({warnings.length})</span>
              </div>
              <ul className="mt-2 list-disc space-y-1 pl-5">
                {warnings.map((w, idx) => (
                  <li key={idx}>{w}</li>
                ))}
              </ul>
            </div>
          )}

          {/* Parsed Questions Preview */}
          {parsedQuestions.length > 0 && (
            <div className="space-y-3">
              <div className="flex items-center justify-between">
                <h3 className="font-display text-base font-bold text-slate-900">
                  Pratinjau Soal Terbaca ({parsedQuestions.length} Soal)
                </h3>
                <span className="text-xs font-semibold text-emerald-700">
                  Siap disimpan ke sistem
                </span>
              </div>

              <div className="max-h-72 space-y-2.5 overflow-y-auto rounded-2xl border border-slate-200 bg-slate-50 p-3">
                {parsedQuestions.map((q, idx) => (
                  <div
                    key={q.id}
                    className="rounded-xl border border-slate-200 bg-white p-3.5 text-sm"
                  >
                    <p className="text-xs font-semibold text-slate-500">
                      <span className="text-sky-700">Soal {idx + 1}</span>
                      <span aria-hidden="true"> · </span>
                      <span>{q.subject}</span>
                      {q.questionType === 'multiple_response' && (
                        <>
                          <span aria-hidden="true"> · </span>
                          <span className="text-emerald-700">
                            Pilihan Ganda Kompleks
                          </span>
                        </>
                      )}
                    </p>
                    <p className="mt-1 font-semibold text-slate-900">
                      {q.question}
                    </p>
                    <div className="mt-2 grid grid-cols-1 gap-1.5 sm:grid-cols-2">
                      {OPTION_LETTERS.map((letter, optIdx) => {
                        const keys =
                          q.questionType === 'multiple_response' &&
                          q.correctAnswers?.length
                            ? q.correctAnswers
                            : [q.correctAnswer];
                        const isKey = keys.includes(letter);
                        return (
                          <div
                            key={letter}
                            className={`flex items-center justify-between gap-2 rounded-lg border px-2.5 py-1.5 text-xs ${
                              isKey
                                ? 'border-emerald-300 bg-emerald-50 font-semibold text-emerald-950'
                                : 'border-slate-200 bg-slate-50 text-slate-700'
                            }`}
                          >
                            <span className="truncate">
                              <strong>{letter}.</strong> {q.options[optIdx]}
                            </span>
                            {isKey && (
                              <CheckCircle2
                                className="h-3.5 w-3.5 shrink-0 text-emerald-600"
                                aria-hidden="true"
                              />
                            )}
                          </div>
                        );
                      })}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="flex items-center justify-end gap-3 border-t border-slate-200 bg-slate-50 px-6 py-4">
          <button
            type="button"
            disabled={importing}
            onClick={onClose}
            className="min-h-[44px] rounded-xl border border-slate-200 bg-white px-4 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-100 whitespace-nowrap shrink-0"
          >
            Batal
          </button>
          <button
            type="button"
            disabled={parsedQuestions.length === 0 || parsing || importing}
            onClick={() => void handleConfirmImport()}
            className="inline-flex min-h-[44px] items-center gap-2 rounded-xl bg-emerald-600 px-5 py-2 text-sm font-bold text-white transition-colors hover:bg-emerald-700 disabled:cursor-not-allowed disabled:opacity-45 whitespace-nowrap shrink-0"
          >
            {importing ? (
              <>
                <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                <span>Mengimpor Soal...</span>
              </>
            ) : (
              <>
                <Upload className="h-4 w-4" aria-hidden="true" />
                <span>
                  Simpan {parsedQuestions.length > 0 ? parsedQuestions.length : ''}{' '}
                  Soal ke Sistem
                </span>
              </>
            )}
          </button>
        </div>
      </div>
    </div>
  );
}
