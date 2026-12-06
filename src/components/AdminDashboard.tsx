import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react';
import {
  CheckCircle2,
  Clock,
  Download,
  Eye,
  EyeOff,
  KeyRound,
  Lock,
  Plus,
  RefreshCw,
  RotateCcw,
  Search,
  Unlock,
} from 'lucide-react';
import { ApiError } from '../api.ts';
import { cbtService } from '../services/cbtService.ts';
import type {
  AdminDashboardData,
  AdminParticipantRow,
  AdminQuestionItem,
  AdminSubjectProgress,
  SubjectId,
} from '../types.ts';

type AdminTab = 'participants' | 'questions' | 'settings';
type StatusFilter = 'all' | 'in_progress' | 'submitted' | 'not_started';

function renderSubjectCell(progress: AdminSubjectProgress) {
  if (progress.status === 'submitted') {
    return (
      <div className="space-y-0.5">
        <div className="inline-flex items-center gap-1.5 text-xs font-semibold text-emerald-700">
          <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
          <span>Selesai</span>
        </div>
        <div className="font-mono text-xs text-slate-600 tabular-nums">
          Skor: <strong className="text-slate-900">{progress.score?.toFixed(1) ?? '-'}</strong> ({progress.correctCount ?? 0}B/{progress.wrongCount ?? 0}S)
        </div>
      </div>
    );
  }
  if (progress.status === 'in_progress') {
    return (
      <div className="space-y-0.5">
        <div className="inline-flex items-center gap-1.5 text-xs font-semibold text-amber-700">
          <Clock className="w-3.5 h-3.5 shrink-0" />
          <span>Mengerjakan</span>
        </div>
        <div className="font-mono text-xs text-slate-600 tabular-nums">
          {progress.answeredCount}/{progress.totalQuestions} terjawab
        </div>
      </div>
    );
  }
  return <span className="text-xs text-slate-400">Belum mulai</span>;
}

interface AdminDashboardProps {
  adminToken: string | null;
  isDefaultPassword: boolean;
  onAuthenticated: (token: string, isDefaultPassword: boolean) => void;
  onPasswordChanged: () => void;
  onClearToken: () => void;
}

export function AdminDashboard({
  adminToken,
  isDefaultPassword,
  onAuthenticated,
  onPasswordChanged,
  onClearToken,
}: AdminDashboardProps) {
  const [tab, setTab] = useState<AdminTab>('participants');
  const [data, setData] = useState<AdminDashboardData | null>(null);
  const [loadingData, setLoadingData] = useState(false);
  const [dataError, setDataError] = useState<string | null>(null);

  // Admin login state
  const [loginPassword, setLoginPassword] = useState('');
  const [showLoginPassword, setShowLoginPassword] = useState(false);
  const [loginError, setLoginError] = useState<string | null>(null);
  const [loggingIn, setLoggingIn] = useState(false);
  const [serverDefaultStatus, setServerDefaultStatus] = useState<boolean>(isDefaultPassword);

  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('all');

  // Add Participant modal state
  const [showAddModal, setShowAddModal] = useState(false);
  const [newNo, setNewNo] = useState('');
  const [newName, setNewName] = useState('');
  const [newSchool, setNewSchool] = useState('');
  const [newCode, setNewCode] = useState('');
  const [addError, setAddError] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);

  // Reset confirmation
  const [resetTarget, setResetTarget] = useState<{
    participant: AdminParticipantRow;
    subject: SubjectId;
  } | null>(null);

  // Question bank tab state
  const [questionSubject, setQuestionSubject] = useState<SubjectId>('matematika');
  const [questions, setQuestions] = useState<AdminQuestionItem[]>([]);
  const [loadingQuestions, setLoadingQuestions] = useState(false);

  // Duration setting state
  const [durationMinutesInput, setDurationMinutesInput] = useState('90');
  const [settingsSavedMsg, setSettingsSavedMsg] = useState<string | null>(null);

  // Change password setting state
  const [currentPwd, setCurrentPwd] = useState('');
  const [newPwd, setNewPwd] = useState('');
  const [confirmPwd, setConfirmPwd] = useState('');
  const [showPwdFields, setShowPwdFields] = useState(false);
  const [pwdError, setPwdError] = useState<string | null>(null);
  const [pwdSuccess, setPwdSuccess] = useState<string | null>(null);
  const [savingPwd, setSavingPwd] = useState(false);

  useEffect(() => {
    setServerDefaultStatus(isDefaultPassword);
  }, [isDefaultPassword]);

  useEffect(() => {
    if (!adminToken) {
      cbtService
        .getAdminStatus()
        .then((res) => setServerDefaultStatus(res.isDefaultPassword))
        .catch(() => {
          // ignore status fetch error
        });
    }
  }, [adminToken]);

  const handleAdminApiError = useCallback(
    (err: unknown, fallbackMessage: string) => {
      if (err instanceof ApiError && err.status === 401) {
        onClearToken();
        return;
      }
      setDataError(err instanceof Error ? err.message : fallbackMessage);
    },
    [onClearToken]
  );

  const handleAdminLogin = async (e: FormEvent) => {
    e.preventDefault();
    setLoginError(null);
    setLoggingIn(true);
    try {
      const res = await cbtService.loginAdmin(loginPassword);
      setLoginPassword('');
      onAuthenticated(res.token, res.isDefaultPassword);
    } catch (err) {
      setLoginError(err instanceof Error ? err.message : 'Gagal masuk ke portal admin.');
    } finally {
      setLoggingIn(false);
    }
  };

  const fetchDashboard = useCallback(async () => {
    if (!adminToken) return;
    setLoadingData(true);
    setDataError(null);
    try {
      const res = await cbtService.getAdminDashboard(adminToken);
      setData(res);
      setDurationMinutesInput(String(Math.round(res.settings.examDurationSeconds / 60)));
    } catch (err) {
      handleAdminApiError(err, 'Gagal memuat data admin.');
    } finally {
      setLoadingData(false);
    }
  }, [adminToken, handleAdminApiError]);

  useEffect(() => {
    if (adminToken) {
      fetchDashboard();
    }
  }, [adminToken, fetchDashboard]);

  const fetchQuestions = useCallback(async () => {
    if (!adminToken) return;
    setLoadingQuestions(true);
    try {
      const items = await cbtService.getAdminQuestions(adminToken, questionSubject);
      setQuestions(items);
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) {
        onClearToken();
        return;
      }
      setQuestions([]);
    } finally {
      setLoadingQuestions(false);
    }
  }, [adminToken, questionSubject, onClearToken]);

  useEffect(() => {
    if (adminToken && tab === 'questions') {
      fetchQuestions();
    }
  }, [adminToken, tab, fetchQuestions]);

  const handleToggleRelease = async (subject: SubjectId, released: boolean) => {
    if (!adminToken) return;
    try {
      await cbtService.setRelease(adminToken, subject, released);
      await fetchDashboard();
    } catch (err) {
      handleAdminApiError(err, 'Gagal mengubah status rilis.');
    }
  };

  const handleSaveDuration = async (e: FormEvent) => {
    e.preventDefault();
    if (!adminToken) return;
    setSettingsSavedMsg(null);
    try {
      await cbtService.setDurationMinutes(adminToken, Number(durationMinutesInput));
      setSettingsSavedMsg('Durasi ujian berhasil diperbarui.');
      await fetchDashboard();
    } catch (err) {
      handleAdminApiError(err, 'Gagal menyimpan pengaturan.');
    }
  };

  const handleChangePassword = async (e: FormEvent) => {
    e.preventDefault();
    if (!adminToken) return;
    setPwdError(null);
    setPwdSuccess(null);

    if (!currentPwd) {
      setPwdError('Password saat ini wajib diisi.');
      return;
    }
    if (newPwd.trim().length < 6) {
      setPwdError('Password baru minimal 6 karakter.');
      return;
    }
    if (newPwd !== confirmPwd) {
      setPwdError('Konfirmasi password baru tidak cocok.');
      return;
    }

    setSavingPwd(true);
    try {
      await cbtService.changeAdminPassword(adminToken, currentPwd, newPwd);
      setCurrentPwd('');
      setNewPwd('');
      setConfirmPwd('');
      setServerDefaultStatus(false);
      setPwdSuccess('Password admin berhasil diperbarui.');
      onPasswordChanged();
    } catch (err) {
      if (err instanceof ApiError && err.status === 401 && err.message.includes('Sesi admin')) {
        onClearToken();
        return;
      }
      setPwdError(err instanceof Error ? err.message : 'Gagal memperbarui password admin.');
    } finally {
      setSavingPwd(false);
    }
  };

  const handleDownloadCsv = async (subject: SubjectId) => {
    if (!adminToken) return;
    try {
      await cbtService.downloadExportCsv(adminToken, subject);
    } catch (err) {
      handleAdminApiError(err, 'Gagal ekspor CSV.');
    }
  };

  const handleAddParticipant = async (e: FormEvent) => {
    e.preventDefault();
    if (!adminToken) return;
    setAddError(null);
    setAdding(true);
    try {
      await cbtService.addParticipant(adminToken, {
        participantNo: newNo,
        fullName: newName,
        schoolName: newSchool,
        accessCode: newCode,
      });
      setShowAddModal(false);
      setNewNo('');
      setNewName('');
      setNewSchool('');
      setNewCode('');
      await fetchDashboard();
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) {
        onClearToken();
        return;
      }
      setAddError(err instanceof Error ? err.message : 'Gagal menambah peserta.');
    } finally {
      setAdding(false);
    }
  };

  const handleResetSession = async () => {
    if (!resetTarget || !adminToken) return;
    try {
      await cbtService.resetSession(adminToken, resetTarget.participant.id, resetTarget.subject);
      setResetTarget(null);
      await fetchDashboard();
    } catch (err) {
      handleAdminApiError(err, 'Gagal mereset sesi peserta.');
    }
  };

  const filteredParticipants = useMemo(() => {
    if (!data) return [];
    const q = searchQuery.trim().toLowerCase();
    return data.participants.filter((p) => {
      const matchesSearch =
        !q ||
        p.participantNo.toLowerCase().includes(q) ||
        p.fullName.toLowerCase().includes(q) ||
        p.schoolName.toLowerCase().includes(q);

      if (!matchesSearch) return false;
      if (statusFilter === 'all') return true;
      return p.matematika.status === statusFilter || p.bahasaIndonesia.status === statusFilter;
    });
  }, [data, searchQuery, statusFilter]);

  const metrics = useMemo(() => {
    if (!data) return { total: 0, matDone: 0, binDone: 0, avgScore: '-' };
    const total = data.participants.length;
    const matScores = data.participants
      .map((p) => p.matematika.score)
      .filter((s): s is number => s !== null);
    const binScores = data.participants
      .map((p) => p.bahasaIndonesia.score)
      .filter((s): s is number => s !== null);
    const allScores = [...matScores, ...binScores];
    const avg =
      allScores.length > 0
        ? (allScores.reduce((a, b) => a + b, 0) / allScores.length).toFixed(1)
        : '-';
    return {
      total,
      matDone: matScores.length,
      binDone: binScores.length,
      avgScore: avg,
    };
  }, [data]);

  if (!adminToken) {
    return (
      <main className="max-w-md mx-auto px-4 py-14">
        <div className="bg-white border border-slate-200 rounded-xl p-6 sm:p-8 space-y-6">
          <div className="space-y-2">
            <div className="inline-flex items-center gap-2 text-xs font-semibold text-emerald-800">
              <KeyRound className="w-4 h-4 shrink-0" />
              <span>Portal Panitia SMP Muhammadiyah Kembaran</span>
            </div>
            <h1 className="font-display text-2xl font-bold text-slate-900">
              Masuk Portal Admin
            </h1>
            <p className="text-sm text-slate-600 leading-relaxed">
              Masukkan password admin untuk mengelola peserta, merilis kunci jawaban, dan mengunduh rekap nilai.
            </p>
          </div>

          <form onSubmit={handleAdminLogin} className="space-y-4">
            <div>
              <label
                htmlFor="adminPassword"
                className="block text-sm font-medium text-slate-800 mb-1.5"
              >
                Password Admin
              </label>
              <div className="relative">
                <input
                  id="adminPassword"
                  type={showLoginPassword ? 'text' : 'password'}
                  required
                  autoComplete="current-password"
                  value={loginPassword}
                  onChange={(e) => setLoginPassword(e.target.value)}
                  placeholder="Masukkan password admin"
                  className="w-full h-11 pl-3.5 pr-10 rounded-lg border border-slate-300 text-sm focus:outline-none focus:border-emerald-700"
                />
                <button
                  type="button"
                  onClick={() => setShowLoginPassword((prev) => !prev)}
                  aria-label={showLoginPassword ? 'Sembunyikan password' : 'Tampilkan password'}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-slate-500 hover:text-slate-800"
                >
                  {showLoginPassword ? (
                    <EyeOff className="w-4 h-4" />
                  ) : (
                    <Eye className="w-4 h-4" />
                  )}
                </button>
              </div>
            </div>

            {serverDefaultStatus && (
              <div className="rounded-lg bg-slate-50 border border-slate-200 px-3.5 py-2.5 text-xs text-slate-600 leading-relaxed">
                Password bawaan awal:{' '}
                <code className="font-mono font-semibold text-slate-900">admin123</code>. Setelah
                masuk, silakan ubah di tab{' '}
                <strong className="text-slate-800">Rilis Kunci &amp; Pengaturan</strong>.
              </div>
            )}

            {loginError && (
              <div className="px-3.5 py-2.5 rounded-lg bg-red-50 border border-red-200 text-sm text-red-800">
                {loginError}
              </div>
            )}

            <button
              type="submit"
              disabled={loggingIn}
              className="w-full h-11 rounded-lg bg-emerald-700 hover:bg-emerald-800 disabled:opacity-60 text-white text-sm font-semibold transition-colors"
            >
              {loggingIn ? 'Memeriksa...' : 'Masuk Dashboard Admin'}
            </button>
          </form>
        </div>
      </main>
    );
  }

  return (
    <main className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-8 space-y-6">
      {/* Header & Top Actions */}
      <div className="flex flex-col md:flex-row md:items-end justify-between gap-4">
        <div className="space-y-1">
          <p className="text-xs font-medium text-emerald-800">
            Dashboard Panitia · SMP Muhammadiyah Kembaran
          </p>
          <h1 className="font-display text-2xl sm:text-3xl font-bold text-slate-900">
            Pemantauan Tryout TKA SD 2026/2027
          </h1>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <button
            type="button"
            onClick={() => handleDownloadCsv('matematika')}
            className="h-10 px-3.5 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-slate-800 text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap"
          >
            <Download className="w-3.5 h-3.5" />
            <span>CSV Matematika</span>
          </button>
          <button
            type="button"
            onClick={() => handleDownloadCsv('bahasa-indonesia')}
            className="h-10 px-3.5 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-slate-800 text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap"
          >
            <Download className="w-3.5 h-3.5" />
            <span>CSV Bahasa Indonesia</span>
          </button>
          <button
            type="button"
            onClick={fetchDashboard}
            disabled={loadingData}
            className="h-10 px-3.5 rounded-lg bg-slate-900 hover:bg-slate-800 text-white text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loadingData ? 'animate-spin' : ''}`} />
            <span>Segarkan</span>
          </button>
        </div>
      </div>

      {isDefaultPassword && (
        <div className="px-4 py-3 rounded-lg bg-amber-50 border border-amber-200 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-sm text-amber-900">
          <span>
            Anda masih menggunakan password bawaan admin. Demi keamanan, segera ganti password di
            menu pengaturan.
          </span>
          <button
            type="button"
            onClick={() => setTab('settings')}
            className="text-xs font-semibold text-amber-900 underline underline-offset-2 self-start sm:self-auto shrink-0"
          >
            Ubah Password Sekarang
          </button>
        </div>
      )}

      {dataError && (
        <div className="px-4 py-3 rounded-lg bg-red-50 border border-red-200 text-sm text-red-800">
          {dataError}
        </div>
      )}

      {/* 4 Summary Metrics */}
      <section className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-1">
          <p className="text-xs text-slate-500">Total Peserta Terdaftar</p>
          <p className="font-mono text-2xl font-bold text-slate-900 tabular-nums">
            {metrics.total}
          </p>
        </div>
        <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-1">
          <p className="text-xs text-slate-500">Selesai Matematika</p>
          <p className="font-mono text-2xl font-bold text-emerald-700 tabular-nums">
            {metrics.matDone}
          </p>
        </div>
        <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-1">
          <p className="text-xs text-slate-500">Selesai Bahasa Indonesia</p>
          <p className="font-mono text-2xl font-bold text-emerald-700 tabular-nums">
            {metrics.binDone}
          </p>
        </div>
        <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-1">
          <p className="text-xs text-slate-500">Rata-rata Nilai Terkumpul</p>
          <p className="font-mono text-2xl font-bold text-slate-900 tabular-nums">
            {metrics.avgScore}
          </p>
        </div>
      </section>

      {/* Segmented Navigation Tabs */}
      <div className="inline-flex items-center gap-1 p-1 bg-slate-200/70 rounded-lg">
        <button
          type="button"
          onClick={() => setTab('participants')}
          className={`px-4 py-2 text-xs font-semibold rounded-md transition-colors whitespace-nowrap ${
            tab === 'participants'
              ? 'bg-white text-slate-900 shadow-xs'
              : 'text-slate-600 hover:text-slate-900'
          }`}
        >
          Pemantauan Peserta
        </button>
        <button
          type="button"
          onClick={() => setTab('questions')}
          className={`px-4 py-2 text-xs font-semibold rounded-md transition-colors whitespace-nowrap ${
            tab === 'questions'
              ? 'bg-white text-slate-900 shadow-xs'
              : 'text-slate-600 hover:text-slate-900'
          }`}
        >
          Bank Soal & Kunci
        </button>
        <button
          type="button"
          onClick={() => setTab('settings')}
          className={`px-4 py-2 text-xs font-semibold rounded-md transition-colors whitespace-nowrap ${
            tab === 'settings'
              ? 'bg-white text-slate-900 shadow-xs'
              : 'text-slate-600 hover:text-slate-900'
          }`}
        >
          Rilis Kunci & Pengaturan
        </button>
      </div>

      {/* Tab 1: Participants Table */}
      {tab === 'participants' && (
        <section className="bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="p-4 sm:p-5 border-b border-slate-200 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-3">
              <div className="relative">
                <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="search"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Cari nomor, nama, atau sekolah..."
                  className="h-10 pl-9 pr-3 w-64 sm:w-72 rounded-lg border border-slate-300 text-sm focus:outline-none focus:border-emerald-700"
                />
              </div>

              <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg">
                {(
                  [
                    ['all', 'Semua'],
                    ['in_progress', 'Mengerjakan'],
                    ['submitted', 'Selesai'],
                    ['not_started', 'Belum Mulai'],
                  ] as const
                ).map(([key, label]) => (
                  <button
                    key={key}
                    type="button"
                    onClick={() => setStatusFilter(key)}
                    className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                      statusFilter === key
                        ? 'bg-white text-slate-900 shadow-xs'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>
            </div>

            <button
              type="button"
              onClick={() => setShowAddModal(true)}
              className="h-10 px-4 rounded-lg bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap self-start lg:self-auto"
            >
              <Plus className="w-4 h-4" />
              <span>Tambah Peserta</span>
            </button>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="bg-slate-50 border-b border-slate-200 text-xs font-semibold text-slate-600">
                  <th className="py-3 px-4">No. Peserta</th>
                  <th className="py-3 px-4">Nama & Asal Sekolah</th>
                  <th className="py-3 px-4">Sesi Matematika</th>
                  <th className="py-3 px-4">Sesi Bahasa Indonesia</th>
                  <th className="py-3 px-4 text-right">Reset Sesi</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 text-sm">
                {filteredParticipants.length === 0 ? (
                  <tr>
                    <td colSpan={5} className="py-10 text-center text-sm text-slate-500">
                      Tidak ada peserta yang sesuai filter pencarian.
                    </td>
                  </tr>
                ) : (
                  filteredParticipants.map((p) => (
                    <tr key={p.id} className="hover:bg-slate-50/70">
                      <td className="py-3.5 px-4 font-mono text-xs font-semibold text-slate-900 tabular-nums align-top">
                        {p.participantNo}
                      </td>
                      <td className="py-3.5 px-4 align-top">
                        <div className="font-medium text-slate-900">{p.fullName}</div>
                        <div className="text-xs text-slate-500">{p.schoolName || '-'}</div>
                      </td>
                      <td className="py-3.5 px-4 align-top">{renderSubjectCell(p.matematika)}</td>
                      <td className="py-3.5 px-4 align-top">
                        {renderSubjectCell(p.bahasaIndonesia)}
                      </td>
                      <td className="py-3.5 px-4 align-top text-right">
                        <div className="inline-flex items-center gap-1.5">
                          {p.matematika.status !== 'not_started' && (
                            <button
                              type="button"
                              onClick={() =>
                                setResetTarget({ participant: p, subject: 'matematika' })
                              }
                              className="h-8 px-2.5 rounded border border-slate-200 bg-white hover:bg-slate-100 text-xs text-slate-700 inline-flex items-center gap-1 whitespace-nowrap"
                            >
                              <RotateCcw className="w-3 h-3" />
                              <span>Mat</span>
                            </button>
                          )}
                          {p.bahasaIndonesia.status !== 'not_started' && (
                            <button
                              type="button"
                              onClick={() =>
                                setResetTarget({ participant: p, subject: 'bahasa-indonesia' })
                              }
                              className="h-8 px-2.5 rounded border border-slate-200 bg-white hover:bg-slate-100 text-xs text-slate-700 inline-flex items-center gap-1 whitespace-nowrap"
                            >
                              <RotateCcw className="w-3 h-3" />
                              <span>B.Ind</span>
                            </button>
                          )}
                          {p.matematika.status === 'not_started' &&
                            p.bahasaIndonesia.status === 'not_started' && (
                              <span className="text-xs text-slate-400">-</span>
                            )}
                        </div>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {/* Tab 2: Question Bank & Keys */}
      {tab === 'questions' && (
        <section className="space-y-4">
          <div className="flex items-center justify-between gap-4">
            <div className="inline-flex items-center gap-1 p-1 bg-slate-200/70 rounded-lg">
              <button
                type="button"
                onClick={() => setQuestionSubject('matematika')}
                className={`px-3.5 py-1.5 text-xs font-semibold rounded-md transition-colors ${
                  questionSubject === 'matematika'
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Matematika (25 Soal)
              </button>
              <button
                type="button"
                onClick={() => setQuestionSubject('bahasa-indonesia')}
                className={`px-3.5 py-1.5 text-xs font-semibold rounded-md transition-colors ${
                  questionSubject === 'bahasa-indonesia'
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Bahasa Indonesia (25 Soal)
              </button>
            </div>
          </div>

          {loadingQuestions ? (
            <div className="bg-white border border-slate-200 rounded-xl p-8 h-64 animate-pulse" />
          ) : (
            <div className="space-y-3">
              {questions.map((q) => (
                <article
                  key={q.id}
                  className="bg-white border border-slate-200 rounded-xl p-5 space-y-2.5"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                    <span className="font-mono font-bold text-slate-900 tabular-nums">
                      {q.id} · No. {q.number} · {q.questionType}
                    </span>
                    <span className="font-mono font-semibold text-emerald-800">
                      Kunci: {JSON.stringify(q.answer)}
                    </span>
                  </div>
                  <p className="text-sm text-slate-800 whitespace-pre-line leading-relaxed">
                    {q.prompt}
                  </p>
                  {q.explanation && (
                    <p className="text-xs text-slate-600 bg-slate-50 border border-slate-200 rounded-lg p-3">
                      <strong className="text-slate-800">Pembahasan:</strong> {q.explanation}
                    </p>
                  )}
                </article>
              ))}
            </div>
          )}
        </section>
      )}

      {/* Tab 3: Release Keys & Duration Settings */}
      {tab === 'settings' && data && (
        <section className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-5">
            <div className="space-y-1">
              <h2 className="font-display text-lg font-bold text-slate-900">
                Rilis Kunci Jawaban & Pembahasan
              </h2>
              <p className="text-sm text-slate-600 leading-relaxed">
                Kunci jawaban dan pembahasan hanya ditampilkan ke peserta setelah panitia mengaktifkan status rilis di bawah ini.
              </p>
            </div>

            <div className="divide-y divide-slate-200 border-t border-slate-200">
              <div className="py-4 flex items-center justify-between gap-4">
                <div>
                  <p className="text-sm font-semibold text-slate-900">Sesi Matematika</p>
                  <p className="text-xs text-slate-500">
                    {data.settings.matematikaReleased
                      ? 'Terbuka — Peserta yang sudah selesai dapat melihat kunci'
                      : 'Terkunci — Hanya nilai akhir yang ditampilkan'}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() =>
                    handleToggleRelease('matematika', !data.settings.matematikaReleased)
                  }
                  className={`h-10 px-4 rounded-lg text-xs font-semibold inline-flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0 ${
                    data.settings.matematikaReleased
                      ? 'bg-emerald-700 hover:bg-emerald-800 text-white'
                      : 'border border-slate-300 bg-white hover:bg-slate-50 text-slate-800'
                  }`}
                >
                  {data.settings.matematikaReleased ? (
                    <>
                      <Unlock className="w-3.5 h-3.5" />
                      <span>Dirilis (Klik untuk Tutup)</span>
                    </>
                  ) : (
                    <>
                      <Lock className="w-3.5 h-3.5" />
                      <span>Rilis Kunci Matematika</span>
                    </>
                  )}
                </button>
              </div>

              <div className="py-4 flex items-center justify-between gap-4">
                <div>
                  <p className="text-sm font-semibold text-slate-900">Sesi Bahasa Indonesia</p>
                  <p className="text-xs text-slate-500">
                    {data.settings.bahasaIndonesiaReleased
                      ? 'Terbuka — Peserta yang sudah selesai dapat melihat kunci'
                      : 'Terkunci — Hanya nilai akhir yang ditampilkan'}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() =>
                    handleToggleRelease(
                      'bahasa-indonesia',
                      !data.settings.bahasaIndonesiaReleased
                    )
                  }
                  className={`h-10 px-4 rounded-lg text-xs font-semibold inline-flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0 ${
                    data.settings.bahasaIndonesiaReleased
                      ? 'bg-emerald-700 hover:bg-emerald-800 text-white'
                      : 'border border-slate-300 bg-white hover:bg-slate-50 text-slate-800'
                  }`}
                >
                  {data.settings.bahasaIndonesiaReleased ? (
                    <>
                      <Unlock className="w-3.5 h-3.5" />
                      <span>Dirilis (Klik untuk Tutup)</span>
                    </>
                  ) : (
                    <>
                      <Lock className="w-3.5 h-3.5" />
                      <span>Rilis Kunci B. Indonesia</span>
                    </>
                  )}
                </button>
              </div>
            </div>
          </div>

          <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-5">
            <div className="space-y-1">
              <h2 className="font-display text-lg font-bold text-slate-900">
                Konfigurasi Durasi Ujian
              </h2>
              <p className="text-sm text-slate-600 leading-relaxed">
                Menentukan durasi waktu pengerjaan untuk sesi ujian baru yang dimulai peserta.
              </p>
            </div>

            <form onSubmit={handleSaveDuration} className="space-y-4">
              <div>
                <label
                  htmlFor="durationMinutes"
                  className="block text-sm font-medium text-slate-800 mb-1.5"
                >
                  Durasi per Sesi (Menit)
                </label>
                <input
                  id="durationMinutes"
                  type="number"
                  min={5}
                  max={240}
                  value={durationMinutesInput}
                  onChange={(e) => setDurationMinutesInput(e.target.value)}
                  className="w-40 h-11 px-3.5 rounded-lg border border-slate-300 font-mono text-sm tabular-nums focus:outline-none focus:border-emerald-700"
                />
              </div>

              {settingsSavedMsg && (
                <p className="text-sm text-emerald-700 font-medium">{settingsSavedMsg}</p>
              )}

              <button
                type="submit"
                className="h-10 px-5 rounded-lg bg-slate-900 hover:bg-slate-800 text-white text-sm font-semibold transition-colors"
              >
                Simpan Durasi
              </button>
            </form>
          </div>

          <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-5 lg:col-span-2">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
              <div className="space-y-1">
                <h2 className="font-display text-lg font-bold text-slate-900">
                  Ubah Password Admin
                </h2>
                <p className="text-sm text-slate-600 leading-relaxed">
                  Ganti password login Portal Admin panitia. Gunakan minimal 6 karakter yang mudah diingat panitia tetapi aman.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowPwdFields((prev) => !prev)}
                className="h-9 px-3 rounded-lg border border-slate-200 text-xs font-medium text-slate-700 hover:bg-slate-50 inline-flex items-center gap-1.5 self-start sm:self-auto shrink-0"
              >
                {showPwdFields ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                <span>{showPwdFields ? 'Sembunyikan' : 'Tampilkan Karakter'}</span>
              </button>
            </div>

            <form onSubmit={handleChangePassword} className="grid grid-cols-1 md:grid-cols-3 gap-4 items-end">
              <div>
                <label
                  htmlFor="currentAdminPwd"
                  className="block text-sm font-medium text-slate-800 mb-1.5"
                >
                  Password Saat Ini
                </label>
                <input
                  id="currentAdminPwd"
                  type={showPwdFields ? 'text' : 'password'}
                  required
                  autoComplete="current-password"
                  value={currentPwd}
                  onChange={(e) => setCurrentPwd(e.target.value)}
                  placeholder="Masukkan password saat ini"
                  className="w-full h-11 px-3.5 rounded-lg border border-slate-300 text-sm focus:outline-none focus:border-emerald-700"
                />
              </div>

              <div>
                <label
                  htmlFor="newAdminPwd"
                  className="block text-sm font-medium text-slate-800 mb-1.5"
                >
                  Password Baru
                </label>
                <input
                  id="newAdminPwd"
                  type={showPwdFields ? 'text' : 'password'}
                  required
                  minLength={6}
                  autoComplete="new-password"
                  value={newPwd}
                  onChange={(e) => setNewPwd(e.target.value)}
                  placeholder="Minimal 6 karakter"
                  className="w-full h-11 px-3.5 rounded-lg border border-slate-300 text-sm focus:outline-none focus:border-emerald-700"
                />
              </div>

              <div>
                <label
                  htmlFor="confirmAdminPwd"
                  className="block text-sm font-medium text-slate-800 mb-1.5"
                >
                  Konfirmasi Password Baru
                </label>
                <input
                  id="confirmAdminPwd"
                  type={showPwdFields ? 'text' : 'password'}
                  required
                  minLength={6}
                  autoComplete="new-password"
                  value={confirmPwd}
                  onChange={(e) => setConfirmPwd(e.target.value)}
                  placeholder="Ulangi password baru"
                  className="w-full h-11 px-3.5 rounded-lg border border-slate-300 text-sm focus:outline-none focus:border-emerald-700"
                />
              </div>

              <div className="md:col-span-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-1">
                <div>
                  {pwdError && <p className="text-sm text-red-700 font-medium">{pwdError}</p>}
                  {pwdSuccess && (
                    <p className="text-sm text-emerald-700 font-medium">{pwdSuccess}</p>
                  )}
                </div>
                <button
                  type="submit"
                  disabled={savingPwd}
                  className="h-10 px-5 rounded-lg bg-emerald-700 hover:bg-emerald-800 disabled:opacity-60 text-white text-sm font-semibold transition-colors self-start sm:self-auto"
                >
                  {savingPwd ? 'Menyimpan...' : 'Simpan Password Baru'}
                </button>
              </div>
            </form>
          </div>
        </section>
      )}

      {/* Add Participant Modal */}
      {showAddModal && (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-50 bg-slate-950/50 flex items-center justify-center p-4"
        >
          <div className="bg-white border border-slate-200 rounded-xl max-w-md w-full p-6 space-y-5">
            <div className="space-y-1">
              <h3 className="font-display text-lg font-bold text-slate-900">
                Tambah Peserta Tryout
              </h3>
              <p className="text-xs text-slate-500">
                Buat nomor peserta dan kode akses untuk login peserta ujian.
              </p>
            </div>

            <form onSubmit={handleAddParticipant} className="space-y-3.5">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Nomor Peserta
                </label>
                <input
                  type="text"
                  required
                  value={newNo}
                  onChange={(e) => setNewNo(e.target.value)}
                  placeholder="Contoh: 2026006"
                  className="w-full h-10 px-3 rounded-lg border border-slate-300 font-mono text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Nama Lengkap
                </label>
                <input
                  type="text"
                  required
                  value={newName}
                  onChange={(e) => setNewName(e.target.value)}
                  placeholder="Nama siswa"
                  className="w-full h-10 px-3 rounded-lg border border-slate-300 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Asal Sekolah SD/MI
                </label>
                <input
                  type="text"
                  value={newSchool}
                  onChange={(e) => setNewSchool(e.target.value)}
                  placeholder="Contoh: SDN 1 Kembaran"
                  className="w-full h-10 px-3 rounded-lg border border-slate-300 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Kode Akses
                </label>
                <input
                  type="text"
                  required
                  minLength={4}
                  value={newCode}
                  onChange={(e) => setNewCode(e.target.value)}
                  placeholder="Minimal 4 karakter"
                  className="w-full h-10 px-3 rounded-lg border border-slate-300 font-mono text-sm"
                />
              </div>

              {addError && (
                <div className="text-xs text-red-700 bg-red-50 border border-red-200 rounded p-2.5">
                  {addError}
                </div>
              )}

              <div className="flex items-center justify-end gap-2.5 pt-2">
                <button
                  type="button"
                  onClick={() => setShowAddModal(false)}
                  className="h-10 px-4 rounded-lg border border-slate-300 text-sm font-medium text-slate-700"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={adding}
                  className="h-10 px-4 rounded-lg bg-emerald-700 hover:bg-emerald-800 text-white text-sm font-semibold"
                >
                  {adding ? 'Menyimpan...' : 'Simpan Peserta'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Reset Session Confirmation Modal */}
      {resetTarget && (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-50 bg-slate-950/50 flex items-center justify-center p-4"
        >
          <div className="bg-white border border-slate-200 rounded-xl max-w-md w-full p-6 space-y-4">
            <h3 className="font-display text-lg font-bold text-slate-900">
              Reset Sesi Ujian Peserta?
            </h3>
            <p className="text-sm text-slate-600 leading-relaxed">
              Sesi{' '}
              <strong className="text-slate-900">
                {resetTarget.subject === 'matematika' ? 'Matematika' : 'Bahasa Indonesia'}
              </strong>{' '}
              milik <strong className="text-slate-900">{resetTarget.participant.fullName}</strong> (
              <span className="font-mono">{resetTarget.participant.participantNo}</span>) akan dihapus
              sehingga peserta dapat mengerjakan ulang dari awal.
            </p>
            <div className="flex items-center justify-end gap-2.5 pt-2">
              <button
                type="button"
                onClick={() => setResetTarget(null)}
                className="h-10 px-4 rounded-lg border border-slate-300 text-sm font-medium text-slate-700"
              >
                Batal
              </button>
              <button
                type="button"
                onClick={handleResetSession}
                className="h-10 px-4 rounded-lg bg-red-600 hover:bg-red-700 text-white text-sm font-semibold"
              >
                Ya, Reset Sesi
              </button>
            </div>
          </div>
        </div>
      )}
    </main>
  );
}
