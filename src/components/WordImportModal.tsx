import React, { useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  Download,
  FileText,
  Loader2,
  Upload,
  X,
} from 'lucide-react';
import {
  EDUCATION_LEVELS,
  OPTION_LETTERS,
  type CbtQuestion,
  type EducationLevel,
  type OptionLetter,
  type TrueFalseValue,
} from '../types/cbt';
import {
  downloadWordTemplate,
  parseQuestionsFromWordFile,
} from '../lib/wordQuestionParser';
import { RichContent } from './RichContent';

interface WordImportModalProps {
  isOpen: boolean;
  defaultLevel?: EducationLevel;
  defaultSubjectSuggestions: string[];
  onClose: () => void;
  onImport: (
    questions: CbtQuestion[],
    replaceExisting: boolean,
    targetLevel: EducationLevel
  ) => Promise<void>;
}

export function WordImportModal({
  isOpen,
  defaultLevel = 'SD/MI',
  defaultSubjectSuggestions,
  onClose,
  onImport,
}: WordImportModalProps) {
  const [targetLevel, setTargetLevel] = useState<EducationLevel>(defaultLevel);
  const [subjectInput, setSubjectInput] = useState('');
  const [overrideAllSubjects, setOverrideAllSubjects] = useState(true);
  const [hasExplicitTags, setHasExplicitTags] = useState(false);
  const [replaceExisting, setReplaceExisting] = useState(false);
  const [fileName, setFileName] = useState('');
  const [parsing, setParsing] = useState(false);
  const [importing, setImporting] = useState(false);
  const [rawParsedQuestions, setRawParsedQuestions] = useState<CbtQuestion[]>(
    []
  );
  const [missingKeyIds, setMissingKeyIds] = useState<Set<string>>(new Set());
  const [warnings, setWarnings] = useState<string[]>([]);
  const [error, setError] = useState('');

  const fileInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (isOpen) {
      setTargetLevel(defaultLevel);
      setSubjectInput('');
      setOverrideAllSubjects(true);
      setHasExplicitTags(false);
      setFileName('');
      setParsing(false);
      setImporting(false);
      setRawParsedQuestions([]);
      setMissingKeyIds(new Set());
      setWarnings([]);
      setError('');
      setReplaceExisting(false);
    }
  }, [isOpen, defaultLevel]);

  useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !importing) onClose();
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, importing, onClose]);

  if (!isOpen) return null;

  const trimmedSubjectInput = subjectInput.trim();
  const parsedQuestions = rawParsedQuestions.map((q) => {
    const resolvedSubject = overrideAllSubjects
      ? trimmedSubjectInput || q.subject.trim()
      : q.subject.trim() || trimmedSubjectInput;
    return {
      ...q,
      level: targetLevel,
      subject: resolvedSubject,
    };
  });

  const anyQuestionMissingSubject = parsedQuestions.some(
    (q) => !q.subject.trim()
  );

  const processFile = async (file: File) => {
    const lowerName = file.name.toLowerCase();
    if (!lowerName.endsWith('.docx')) {
      setError(
        'Format file harus .docx (Microsoft Word modern). Jika file masih .doc, simpan ulang sebagai .docx di Word.'
      );
      setRawParsedQuestions([]);
      setMissingKeyIds(new Set());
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
        subjectInput.trim(),
        targetLevel
      );
      setRawParsedQuestions(result.questions);
      setMissingKeyIds(new Set(result.missingKeyQuestionIds));
      setWarnings(result.warnings);
      setHasExplicitTags(result.hasExplicitSubjectTags);

      if (result.hasExplicitSubjectTags) {
        setOverrideAllSubjects(false);
      } else {
        setOverrideAllSubjects(true);
      }

      if (result.detectedLevel) {
        setTargetLevel(result.detectedLevel);
      }

      if (!subjectInput.trim() && result.detectedSubject) {
        setSubjectInput(result.detectedSubject);
      }

      if (result.questions.length === 0) {
        setError(
          'Tidak ditemukan soal pada file Word ini. Pastikan naskah memiliki nomor soal (1., 2., ...) serta pilihan A–D atau tabel Pernyataan Benar/Salah.'
        );
      }
    } catch {
      setError(
        'Gagal membaca file Word. Pastikan file tidak rusak atau terproteksi kata sandi.'
      );
      setRawParsedQuestions([]);
      setMissingKeyIds(new Set());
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

  const toggleQuestionKey = (qId: string, letter: OptionLetter) => {
    setRawParsedQuestions((prev) =>
      prev.map((q) => {
        if (q.id !== qId) return q;
        if (q.questionType === 'multiple_response') {
          const currentKeys = q.correctAnswers?.length
            ? q.correctAnswers
            : [q.correctAnswer];
          const exists = currentKeys.includes(letter);
          const nextKeys = exists
            ? currentKeys.filter((k) => k !== letter)
            : OPTION_LETTERS.filter(
                (l) => l === letter || currentKeys.includes(l)
              );
          if (nextKeys.length === 0) return q;
          return {
            ...q,
            correctAnswer: nextKeys[0],
            correctAnswers: nextKeys,
          };
        }
        return {
          ...q,
          correctAnswer: letter,
        };
      })
    );
    setMissingKeyIds((prev) => {
      const next = new Set(prev);
      next.delete(qId);
      return next;
    });
  };

  const setTrueFalseKey = (
    qId: string,
    rowIdx: number,
    value: TrueFalseValue
  ) => {
    setRawParsedQuestions((prev) =>
      prev.map((q) => {
        if (q.id !== qId || !q.statements) return q;
        return {
          ...q,
          statements: q.statements.map((stmt, idx) =>
            idx === rowIdx ? { ...stmt, correctAnswer: value } : stmt
          ),
        };
      })
    );
    setMissingKeyIds((prev) => {
      const next = new Set(prev);
      next.delete(qId);
      return next;
    });
  };

  const handleConfirmImport = async () => {
    if (parsedQuestions.length === 0 || importing) return;
    if (anyQuestionMissingSubject) {
      setError(
        'Silakan isi nama Mata Pelajaran soal terlebih dahulu sebelum menyimpan ke sistem.'
      );
      return;
    }

    setImporting(true);
    setError('');
    try {
      await onImport(parsedQuestions, replaceExisting, targetLevel);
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
      <div className="flex max-h-[90vh] w-full max-w-4xl flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-xl">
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
                Mengolah naskah Word lengkap (PG, PG Kompleks, Tabel Benar–Salah,
                Tabel Data, dan Gambar) sesuai mata pelajaran soal yang diunggah.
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
              <p className="font-bold">Mendukung format naskah Word langsung:</p>
              <p>
                Pilihan Ganda (<span className="font-mono">A–D</span>), Pilihan
                Ganda Kompleks (<span className="font-mono">□ A–D</span>), Tabel
                Kategori <span className="font-mono">Pernyataan | Benar | Salah</span>,
                stimulus tabel/gambar untuk beberapa nomor, serta bagian{' '}
                <span className="font-mono">Kunci jawaban dan pembahasan</span>{' '}
                di akhir dokumen.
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

          {/* Level, Subject & Storage Mode */}
          <div className="space-y-4">
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div>
                <span className="mb-1.5 block text-sm font-semibold text-slate-800">
                  Jenjang Ujian
                </span>
                <div className="grid grid-cols-2 gap-2">
                  {EDUCATION_LEVELS.map((lvl) => (
                    <button
                      key={lvl}
                      type="button"
                      onClick={() => setTargetLevel(lvl)}
                      className={`min-h-[42px] rounded-xl border px-3 py-2 text-xs font-bold transition-colors ${
                        targetLevel === lvl
                          ? 'border-sky-600 bg-sky-50 text-sky-800'
                          : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                      }`}
                    >
                      {lvl}
                    </button>
                  ))}
                </div>
                <p className="mt-1 text-xs text-slate-500">
                  Terdeteksi otomatis jika naskah menyebut SD/MI atau SMP/MTs,
                  dan dapat diubah manual kapan saja.
                </p>
              </div>

              <div>
                <label
                  htmlFor="word-default-subject"
                  className="mb-1.5 block text-sm font-semibold text-slate-800"
                >
                  Mata Pelajaran Soal
                </label>
                <input
                  id="word-default-subject"
                  type="text"
                  list="word-subject-list"
                  value={subjectInput}
                  onChange={(e) => {
                    setSubjectInput(e.target.value);
                    if (error) setError('');
                  }}
                  placeholder={
                    targetLevel === 'SMP/MTs'
                      ? 'Otomatis dari file, misal: IPA, IPS, Matematika'
                      : 'Otomatis dari file, misal: IPAS, Bahasa Indonesia'
                  }
                  className="w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2.5 text-sm font-medium text-slate-900 placeholder:text-slate-400 focus:border-sky-600 focus:outline-none focus:ring-2 focus:ring-sky-600/20"
                />
                <datalist id="word-subject-list">
                  {defaultSubjectSuggestions.map((sub) => (
                    <option key={sub} value={sub} />
                  ))}
                </datalist>
                {hasExplicitTags && rawParsedQuestions.length > 0 ? (
                  <label className="mt-2 flex cursor-pointer items-center gap-2 text-xs text-slate-600">
                    <input
                      type="checkbox"
                      checked={overrideAllSubjects}
                      onChange={(e) => setOverrideAllSubjects(e.target.checked)}
                      className="h-4 w-4 rounded border-slate-300 text-sky-600 focus:ring-sky-600"
                    />
                    <span>Terapkan mata pelajaran ini ke semua soal di file</span>
                  </label>
                ) : (
                  <p className="mt-1 text-xs text-slate-500">
                    Anda dapat mengetik atau mengubah nama mata pelajaran sebelum
                    maupun sesudah memilih file Word.
                  </p>
                )}
              </div>
            </div>

            <div>
              <span className="mb-1.5 block text-sm font-semibold text-slate-800">
                Mode Penyimpanan
              </span>
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                <button
                  type="button"
                  onClick={() => setReplaceExisting(false)}
                  className={`min-h-[42px] rounded-xl border px-3 py-2 text-xs font-bold transition-colors ${
                    !replaceExisting
                      ? 'border-sky-600 bg-sky-50 text-sky-800'
                      : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                  }`}
                >
                  Tambahkan ke Bank Soal ({targetLevel})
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
                  Ganti Semua Soal {targetLevel}
                </button>
              </div>
              <p className="mt-1 text-xs text-slate-500">
                Pilih &quot;Ganti Semua Soal {targetLevel}&quot; jika ingin
                mengganti seluruh soal jenjang {targetLevel} saja (soal jenjang
                lain tetap aman).
              </p>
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
                    Membaca isi, tabel, dan gambar dari file Word...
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
                    Mendukung file Microsoft Word (.docx) lengkap dengan tabel,
                    gambar, dan pembahasan kunci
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
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="font-display text-base font-bold text-slate-900">
                  Pratinjau Soal Terbaca ({parsedQuestions.length} Soal)
                </h3>
                <span className="text-xs font-semibold text-emerald-700">
                  Klik opsi atau kotak Benar/Salah jika ingin menyesuaikan kunci
                </span>
              </div>

              <div className="max-h-96 space-y-3 overflow-y-auto rounded-2xl border border-slate-200 bg-slate-50 p-3.5">
                {parsedQuestions.map((q, idx) => {
                  const isMissingKey = missingKeyIds.has(q.id);
                  return (
                    <div
                      key={q.id}
                      className={`rounded-xl border bg-white p-4 text-sm ${
                        isMissingKey ? 'border-amber-300' : 'border-slate-200'
                      }`}
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <p className="text-xs font-semibold text-slate-500">
                          <span className="text-sky-700">Soal {idx + 1}</span>
                          <span aria-hidden="true"> · </span>
                          <span className="text-slate-700">{targetLevel}</span>
                          <span aria-hidden="true"> · </span>
                          <span
                            className={
                              q.subject.trim()
                                ? 'text-slate-700'
                                : 'text-rose-600'
                            }
                          >
                            {q.subject.trim() || 'Mata pelajaran belum diisi'}
                          </span>
                          {q.questionType === 'multiple_response' && (
                            <>
                              <span aria-hidden="true"> · </span>
                              <span className="text-emerald-700">
                                Pilihan Ganda Kompleks
                              </span>
                            </>
                          )}
                          {q.questionType === 'true_false_table' && (
                            <>
                              <span aria-hidden="true"> · </span>
                              <span className="text-sky-700">
                                Tabel Benar–Salah
                              </span>
                            </>
                          )}
                        </p>
                        {isMissingKey && (
                          <span className="text-xs font-bold text-amber-700">
                            Kunci belum terdeteksi — silakan pilih
                          </span>
                        )}
                      </div>

                      <div
                        className={`mt-2 leading-relaxed ${
                          ((q.questionHtml?.match(/<p\b/gi)?.length ?? 0) > 1) ||
                          /<(?:table|ul|ol|blockquote)\b/i.test(
                            q.questionHtml || ''
                          ) ||
                          q.question.includes('\n') ||
                          q.question.length > 220
                            ? 'font-normal text-slate-800'
                            : 'font-semibold text-slate-900'
                        }`}
                      >
                        <RichContent
                          html={q.questionHtml}
                          fallbackText={q.question}
                          variant="compact"
                        />
                      </div>

                      {q.questionType === 'true_false_table' &&
                      q.statements?.length ? (
                        <div className="mt-3 overflow-x-auto rounded-xl border border-slate-300">
                          <table className="w-full min-w-[380px] border-collapse text-left text-xs">
                            <thead>
                              <tr className="border-b border-slate-300 bg-sky-50/90 font-bold text-slate-900">
                                <th className="px-3 py-2">Pernyataan</th>
                                <th className="w-20 border-l border-slate-300 px-2 py-2 text-center">
                                  Benar
                                </th>
                                <th className="w-20 border-l border-slate-300 px-2 py-2 text-center">
                                  Salah
                                </th>
                              </tr>
                            </thead>
                            <tbody className="divide-y divide-slate-200">
                              {q.statements.map((stmt, rowIdx) => (
                                <tr key={`${stmt.label}-${rowIdx}`}>
                                  <td className="px-3 py-2 text-slate-800">
                                    <span className="font-bold">
                                      {stmt.label}.
                                    </span>{' '}
                                    <RichContent
                                      html={stmt.textHtml}
                                      fallbackText={stmt.text}
                                      variant="inline"
                                    />
                                  </td>
                                  {(['Benar', 'Salah'] as const).map((col) => {
                                    const isKey = stmt.correctAnswer === col;
                                    return (
                                      <td
                                        key={col}
                                        className={`border-l border-slate-200 p-0 text-center ${
                                          isKey ? 'bg-emerald-50' : ''
                                        }`}
                                      >
                                        <button
                                          type="button"
                                          onClick={() =>
                                            setTrueFalseKey(q.id, rowIdx, col)
                                          }
                                          aria-label={`Setel kunci pernyataan ${stmt.label} menjadi ${col}`}
                                          className="flex min-h-[38px] w-full items-center justify-center p-1.5"
                                        >
                                          <span
                                            className={`inline-flex h-5 w-5 items-center justify-center rounded border ${
                                              isKey
                                                ? 'border-emerald-600 bg-emerald-600 text-white'
                                                : 'border-slate-300 bg-white'
                                            }`}
                                          >
                                            {isKey && (
                                              <Check
                                                className="h-3.5 w-3.5 stroke-[3]"
                                                aria-hidden="true"
                                              />
                                            )}
                                          </span>
                                        </button>
                                      </td>
                                    );
                                  })}
                                </tr>
                              ))}
                            </tbody>
                          </table>
                        </div>
                      ) : (
                        <div className="mt-2.5 grid grid-cols-1 gap-1.5 sm:grid-cols-2">
                          {OPTION_LETTERS.map((letter, optIdx) => {
                            const keys =
                              q.questionType === 'multiple_response' &&
                              q.correctAnswers?.length
                                ? q.correctAnswers
                                : [q.correctAnswer];
                            const isKey = keys.includes(letter);
                            return (
                              <button
                                key={letter}
                                type="button"
                                onClick={() => toggleQuestionKey(q.id, letter)}
                                className={`flex items-center justify-between gap-2 rounded-lg border px-2.5 py-2 text-left text-xs transition-colors ${
                                  isKey
                                    ? 'border-emerald-300 bg-emerald-50 font-semibold text-emerald-950'
                                    : 'border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100'
                                }`}
                              >
                                <span className="flex items-start gap-1.5 break-words">
                                  {q.questionType === 'multiple_response' && (
                                    <span
                                      className={`mt-0.5 inline-flex h-3.5 w-3.5 shrink-0 items-center justify-center rounded border ${
                                        isKey
                                          ? 'border-emerald-600 bg-emerald-600 text-white'
                                          : 'border-slate-400 bg-white'
                                      }`}
                                    >
                                      {isKey && (
                                        <Check
                                          className="h-2.5 w-2.5 stroke-[3]"
                                          aria-hidden="true"
                                        />
                                      )}
                                    </span>
                                  )}
                                  <span>
                                    <strong>{letter}.</strong>{' '}
                                    <RichContent
                                      html={q.optionsHtml?.[optIdx]}
                                      fallbackText={q.options[optIdx]}
                                      variant="inline"
                                    />
                                  </span>
                                </span>
                                {isKey && (
                                  <CheckCircle2
                                    className="h-3.5 w-3.5 shrink-0 text-emerald-600"
                                    aria-hidden="true"
                                  />
                                )}
                              </button>
                            );
                          })}
                        </div>
                      )}
                    </div>
                  );
                })}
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
            disabled={
              parsedQuestions.length === 0 ||
              anyQuestionMissingSubject ||
              parsing ||
              importing
            }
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
