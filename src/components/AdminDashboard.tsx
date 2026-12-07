import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Clock,
  Download,
  Eye,
  EyeOff,
  FileSearch,
  KeyRound,
  Lock,
  RefreshCw,
  RotateCcw,
  Search,
  Trash2,
  Unlock,
  X,
} from 'lucide-react';
import { ApiError } from '../api.ts';
import {
  cbtService,
  subscribeAdminStream,
  subscribeLocalSync,
  type BackendStatusInfo,
} from '../services/cbtService.ts';
import type {
  AdminDashboardData,
  AdminParticipantDetailResponse,
  AdminParticipantRow,
  AdminParticipantSubjectDetail,
  AdminQuestionItem,
  AdminSubjectProgress,
  QuestionOption,
  QuestionType,
  SubjectId,
} from '../types.ts';

type AdminTab = 'participants' | 'results' | 'questions' | 'settings';
type StatusFilter = 'all' | 'in_progress' | 'submitted' | 'not_started';
type ResultSortBy = 'avg_desc' | 'mat_desc' | 'bin_desc' | 'name_asc' | 'school_asc';

function renderSubjectCell(progress: AdminSubjectProgress) {
  if (progress.status === 'submitted') {
    return (
      <div className="space-y-0.5">
        <div className="inline-flex items-center gap-1.5 text-xs font-semibold text-emerald-700">
          <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
          <span>Selesai</span>
        </div>
        <div className="font-mono text-xs text-slate-600 tabular-nums">
          Skor: <strong className="text-slate-900">{progress.score?.toFixed(1) ?? '-'}</strong> (
          {progress.correctCount ?? 0}B/{progress.wrongCount ?? 0}S)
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

function formatParticipantAnswer(
  questionType: QuestionType,
  ans: unknown,
  options: QuestionOption[]
): string {
  if (ans === null || ans === undefined) return 'Tidak dijawab';
  if (questionType === 'PG') {
    if (typeof ans !== 'string' || !ans) return 'Tidak dijawab';
    const opt = options.find((o) => o.id === ans);
    return opt ? `${ans}. ${opt.text}` : ans;
  }
  if (questionType === 'PGK-MCMA') {
    if (!Array.isArray(ans) || ans.length === 0) return 'Tidak dijawab';
    return ans.join(', ');
  }
  if (questionType === 'PGK-KATEGORI') {
    if (typeof ans !== 'object' || Array.isArray(ans)) return 'Tidak dijawab';
    const entries = Object.entries(ans as Record<string, unknown>);
    if (entries.length === 0) return 'Tidak dijawab';
    return entries.map(([k, v]) => `${k}: ${v === 'B' ? 'Benar' : v === 'S' ? 'Salah' : '-'}`).join(' · ');
  }
  return String(ans);
}

function computeAverageScore(p: AdminParticipantRow): number | null {
  const mat = p.matematika.status === 'submitted' ? p.matematika.score : null;
  const bin = p.bahasaIndonesia.status === 'submitted' ? p.bahasaIndonesia.score : null;
  const scores = [mat, bin].filter((s): s is number => s !== null);
  if (scores.length === 0) return null;
  return Math.round((scores.reduce((a, b) => a + b, 0) / scores.length) * 10) / 10;
}

function formatDurationMinutes(startedAt: number | null, submittedAt: number | null): string {
  if (!startedAt || !submittedAt) return '-';
  const mins = Math.max(1, Math.round((submittedAt - startedAt) / 60_000));
  return `${mins} menit`;
}

interface AdminDashboardProps {
  adminToken: string | null;
  onAuthenticated: (token: string) => void;
  onClearToken: () => void;
}

export function AdminDashboard({
  adminToken,
  onAuthenticated,
  onClearToken,
}: AdminDashboardProps) {
  const [tab, setTab] = useState<AdminTab>('participants');
  const [data, setData] = useState<AdminDashboardData | null>(null);
  const [loadingData, setLoadingData] = useState(false);
  const [lastSyncedAt, setLastSyncedAt] = useState<number | null>(null);
  const [dataError, setDataError] = useState<string | null>(null);
  const [backendStatus, setBackendStatus] = useState<BackendStatusInfo | null>(null);
  const [streamConnected, setStreamConnected] = useState(false);

  // Admin login state
  const [loginPassword, setLoginPassword] = useState('');
  const [showLoginPassword, setShowLoginPassword] = useState(false);
  const [loginError, setLoginError] = useState<string | null>(null);
  const [loggingIn, setLoggingIn] = useState(false);

  // Filters & sorting
  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('all');
  const [schoolFilter, setSchoolFilter] = useState<string>('all');
  const [resultSortBy, setResultSortBy] = useState<ResultSortBy>('avg_desc');

  // Participant Detail modal state
  const [detailData, setDetailData] = useState<AdminParticipantDetailResponse | null>(null);
  const [detailSubject, setDetailSubject] = useState<SubjectId>('matematika');
  const [loadingDetail, setLoadingDetail] = useState(false);
  const openDetailIdRef = useRef<number | null>(null);
  openDetailIdRef.current = detailData?.participant.id ?? null;

  // Reset & Delete confirmation
  const [resetTarget, setResetTarget] = useState<{
    participant: AdminParticipantRow;
    subject: SubjectId;
  } | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<AdminParticipantRow | null>(null);
  const [deletingParticipant, setDeletingParticipant] = useState(false);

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
      onAuthenticated(res.token);
    } catch (err) {
      setLoginError(err instanceof Error ? err.message : 'Gagal masuk ke portal admin.');
    } finally {
      setLoggingIn(false);
    }
  };

  const fetchDashboard = useCallback(
    async (silent = false) => {
      if (!adminToken) return;
      if (!silent) {
        setLoadingData(true);
        setDataError(null);
      }
      try {
        const res = await cbtService.getAdminDashboard(adminToken);
        setData(res);
        setLastSyncedAt(Date.now());
        if (!silent) {
          setDurationMinutesInput(String(Math.round(res.settings.examDurationSeconds / 60)));
        }
      } catch (err) {
        if (err instanceof ApiError && err.status === 401) {
          onClearToken();
          return;
        }
        if (!silent) {
          handleAdminApiError(err, 'Gagal memuat data admin.');
        }
      } finally {
        if (!silent) {
          setLoadingData(false);
        }
      }
    },
    [adminToken, handleAdminApiError, onClearToken]
  );

  useEffect(() => {
    if (!adminToken) return;
    fetchDashboard(false);
    void cbtService.getBackendStatus().then(setBackendStatus);

    let debounceTimer: number | null = null;
    const triggerSync = (participantId?: number) => {
      if (debounceTimer !== null) {
        window.clearTimeout(debounceTimer);
      }
      debounceTimer = window.setTimeout(() => {
        void fetchDashboard(true);
        const activeDetailId = openDetailIdRef.current;
        if (activeDetailId && (!participantId || participantId === activeDetailId)) {
          void cbtService
            .getParticipantDetail(adminToken, activeDetailId)
            .then((fresh) => {
              if (openDetailIdRef.current === activeDetailId) {
                setDetailData(fresh);
              }
            })
            .catch(() => {
              // ignore transient background detail refresh error
            });
        }
      }, 150);
    };

    const unsubscribeStream = subscribeAdminStream(adminToken, {
      onSync: (ev) => triggerSync(ev.participantId),
      onUnauthorized: onClearToken,
      onStateChange: setStreamConnected,
    });

    const unsubscribeLocal = subscribeLocalSync(() => {
      triggerSync();
    });

    const handleVisibility = () => {
      if (document.visibilityState === 'visible') {
        fetchDashboard(true);
      }
    };
    document.addEventListener('visibilitychange', handleVisibility);

    return () => {
      if (debounceTimer !== null) {
        window.clearTimeout(debounceTimer);
      }
      unsubscribeStream();
      unsubscribeLocal();
      document.removeEventListener('visibilitychange', handleVisibility);
    };
  }, [adminToken, fetchDashboard, onClearToken]);

  useEffect(() => {
    if (!adminToken) return;
    const pollMs = streamConnected ? 30_000 : 4_000;
    const interval = window.setInterval(() => {
      fetchDashboard(true);
    }, pollMs);
    return () => window.clearInterval(interval);
  }, [adminToken, fetchDashboard, streamConnected]);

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

  const handleOpenDetail = async (participant: AdminParticipantRow) => {
    if (!adminToken) return;
    setLoadingDetail(true);
    setDetailSubject(
      participant.matematika.status !== 'not_started' ? 'matematika' : 'bahasa-indonesia'
    );
    try {
      const res = await cbtService.getParticipantDetail(adminToken, participant.id);
      setDetailData(res);
    } catch (err) {
      handleAdminApiError(err, 'Gagal memuat detail hasil peserta.');
    } finally {
      setLoadingDetail(false);
    }
  };

  const handleToggleRelease = async (subject: SubjectId, released: boolean) => {
    if (!adminToken) return;
    try {
      await cbtService.setRelease(adminToken, subject, released);
      await fetchDashboard(false);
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
      await fetchDashboard(false);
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
      setPwdSuccess('Password admin berhasil diperbarui.');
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

  const handleDownloadCsv = async (subject: SubjectId | 'all') => {
    if (!adminToken) return;
    try {
      await cbtService.downloadExportCsv(adminToken, subject);
    } catch (err) {
      handleAdminApiError(err, 'Gagal ekspor CSV.');
    }
  };

  const handleResetSession = async () => {
    if (!resetTarget || !adminToken) return;
    try {
      await cbtService.resetSession(adminToken, resetTarget.participant.id, resetTarget.subject);
      setResetTarget(null);
      await fetchDashboard(false);
    } catch (err) {
      handleAdminApiError(err, 'Gagal mereset sesi peserta.');
    }
  };

  const handleDeleteParticipant = async () => {
    if (!deleteTarget || !adminToken) return;
    setDeletingParticipant(true);
    try {
      await cbtService.deleteParticipant(adminToken, deleteTarget.id);
      setDeleteTarget(null);
      if (detailData?.participant.id === deleteTarget.id) {
        setDetailData(null);
      }
      await fetchDashboard(false);
    } catch (err) {
      handleAdminApiError(err, 'Gagal menghapus data peserta.');
    } finally {
      setDeletingParticipant(false);
    }
  };

  const schoolOptions = useMemo(() => {
    if (!data) return [];
    const set = new Set<string>();
    for (const p of data.participants) {
      const s = p.schoolName.trim();
      if (s) set.add(s);
    }
    return Array.from(set).sort((a, b) => a.localeCompare(b, 'id'));
  }, [data]);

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
      if (schoolFilter !== 'all' && p.schoolName.trim() !== schoolFilter) return false;
      if (statusFilter === 'all') return true;
      return p.matematika.status === statusFilter || p.bahasaIndonesia.status === statusFilter;
    });
  }, [data, searchQuery, schoolFilter, statusFilter]);

  const rankedResults = useMemo(() => {
    if (!data) return [];
    const base = data.participants
      .filter((p) => schoolFilter === 'all' || p.schoolName.trim() === schoolFilter)
      .map((p) => ({
        participant: p,
        matScore: p.matematika.status === 'submitted' ? p.matematika.score : null,
        binScore: p.bahasaIndonesia.status === 'submitted' ? p.bahasaIndonesia.score : null,
        avgScore: computeAverageScore(p),
      }));

    base.sort((a, b) => {
      if (resultSortBy === 'name_asc') {
        return a.participant.fullName.localeCompare(b.participant.fullName, 'id');
      }
      if (resultSortBy === 'school_asc') {
        return (
          a.participant.schoolName.localeCompare(b.participant.schoolName, 'id') ||
          a.participant.fullName.localeCompare(b.participant.fullName, 'id')
        );
      }
      if (resultSortBy === 'mat_desc') {
        if (a.matScore === null && b.matScore === null) return a.participant.id - b.participant.id;
        if (a.matScore === null) return 1;
        if (b.matScore === null) return -1;
        return b.matScore - a.matScore;
      }
      if (resultSortBy === 'bin_desc') {
        if (a.binScore === null && b.binScore === null) return a.participant.id - b.participant.id;
        if (a.binScore === null) return 1;
        if (b.binScore === null) return -1;
        return b.binScore - a.binScore;
      }
      // avg_desc
      if (a.avgScore === null && b.avgScore === null) return a.participant.id - b.participant.id;
      if (a.avgScore === null) return 1;
      if (b.avgScore === null) return -1;
      return b.avgScore - a.avgScore || a.participant.id - b.participant.id;
    });

    return base;
  }, [data, schoolFilter, resultSortBy]);

  const schoolSummary = useMemo(() => {
    if (!data) return [];
    const groups = new Map<
      string,
      {
        schoolName: string;
        participantCount: number;
        matScores: number[];
        binScores: number[];
      }
    >();

    for (const p of data.participants) {
      const key = p.schoolName.trim() || 'Tidak Diketahui';
      let entry = groups.get(key);
      if (!entry) {
        entry = { schoolName: key, participantCount: 0, matScores: [], binScores: [] };
        groups.set(key, entry);
      }
      entry.participantCount += 1;
      if (p.matematika.status === 'submitted' && p.matematika.score !== null) {
        entry.matScores.push(p.matematika.score);
      }
      if (p.bahasaIndonesia.status === 'submitted' && p.bahasaIndonesia.score !== null) {
        entry.binScores.push(p.bahasaIndonesia.score);
      }
    }

    const avgOf = (arr: number[]) =>
      arr.length > 0 ? arr.reduce((a, b) => a + b, 0) / arr.length : null;

    return Array.from(groups.values())
      .map((g) => {
        const matAvg = avgOf(g.matScores);
        const binAvg = avgOf(g.binScores);
        const combined = avgOf([...g.matScores, ...g.binScores]);
        return {
          ...g,
          matAvg,
          binAvg,
          combinedAvg: combined,
        };
      })
      .sort((a, b) => {
        if (a.combinedAvg === null && b.combinedAvg === null) {
          return a.schoolName.localeCompare(b.schoolName, 'id');
        }
        if (a.combinedAvg === null) return 1;
        if (b.combinedAvg === null) return -1;
        return b.combinedAvg - a.combinedAvg;
      });
  }, [data]);

  const metrics = useMemo(() => {
    if (!data) {
      return {
        total: 0,
        matDone: 0,
        binDone: 0,
        avgScore: '-',
        matAvg: '-',
        binAvg: '-',
        highestAvg: '-',
      };
    }
    const total = data.participants.length;
    const matScores = data.participants
      .map((p) => (p.matematika.status === 'submitted' ? p.matematika.score : null))
      .filter((s): s is number => s !== null);
    const binScores = data.participants
      .map((p) => (p.bahasaIndonesia.status === 'submitted' ? p.bahasaIndonesia.score : null))
      .filter((s): s is number => s !== null);
    const allScores = [...matScores, ...binScores];
    const avgList = data.participants
      .map(computeAverageScore)
      .filter((s): s is number => s !== null);

    const fmtAvg = (arr: number[]) =>
      arr.length > 0 ? (arr.reduce((a, b) => a + b, 0) / arr.length).toFixed(1) : '-';

    return {
      total,
      matDone: matScores.length,
      binDone: binScores.length,
      avgScore: fmtAvg(allScores),
      matAvg: fmtAvg(matScores),
      binAvg: fmtAvg(binScores),
      highestAvg: avgList.length > 0 ? Math.max(...avgList).toFixed(1) : '-',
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
              Masukkan password admin untuk mengelola peserta, melihat hasil, dan mengolah nilai ujian.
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

  const activeDetailSubject: AdminParticipantSubjectDetail | null = detailData
    ? detailSubject === 'matematika'
      ? detailData.matematika
      : detailData.bahasaIndonesia
    : null;

  return (
    <main className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-8 space-y-6">
      {/* Header & Top Actions */}
      <div className="flex flex-col md:flex-row md:items-end justify-between gap-4">
        <div className="space-y-1">
          <p className="text-xs font-medium text-emerald-800">
            Dashboard Panitia · SMP Muhammadiyah Kembaran
            {backendStatus?.persistent && (
              <span className="text-slate-600 font-normal">
                {' '}
                · Penyimpanan Permanen ({backendStatus.storage === 'postgres' ? 'PostgreSQL' : 'SQLite'})
              </span>
            )}
            {lastSyncedAt && (
              <span className="text-slate-500 font-normal">
                {' '}
                · {streamConnected ? 'Real-time aktif' : 'Tersinkron'}{' '}
                <span className="font-mono tabular-nums">
                  {new Date(lastSyncedAt).toLocaleTimeString('id-ID')}
                </span>
              </span>
            )}
          </p>
          <h1 className="font-display text-2xl sm:text-3xl font-bold text-slate-900">
            Pemantauan & Pengolahan Hasil Tryout TKA SD
          </h1>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <button
            type="button"
            onClick={() => handleDownloadCsv('all')}
            className="h-10 px-3.5 rounded-lg bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap"
          >
            <Download className="w-3.5 h-3.5" />
            <span>Rekap Gabungan CSV</span>
          </button>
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
            onClick={() => fetchDashboard(false)}
            disabled={loadingData}
            className="h-10 px-3.5 rounded-lg bg-slate-900 hover:bg-slate-800 text-white text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loadingData ? 'animate-spin' : ''}`} />
            <span>Segarkan</span>
          </button>
        </div>
      </div>

      {dataError && (
        <div className="px-4 py-3 rounded-lg bg-red-50 border border-red-200 text-sm text-red-800">
          {dataError}
        </div>
      )}

      {backendStatus && !backendStatus.persistent && (
        <div className="px-4 py-3 rounded-lg bg-amber-50 border border-amber-200 text-xs sm:text-sm text-amber-900 flex items-start gap-2.5">
          <AlertTriangle className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" />
          <p className="leading-relaxed">
            Server berjalan dengan penyimpanan sementara ({backendStatus.storage}). Agar data peserta
            dari berbagai perangkat tersimpan permanen di Vercel, hubungkan database PostgreSQL
            (misalnya Neon / Vercel Postgres) dengan variabel{' '}
            <code className="font-mono text-xs bg-amber-100 px-1 py-0.5 rounded">
              POSTGRES_URL
            </code>{' '}
            atau{' '}
            <code className="font-mono text-xs bg-amber-100 px-1 py-0.5 rounded">
              DATABASE_URL
            </code>{' '}
            di Environment Variables Vercel.
          </p>
        </div>
      )}

      {/* 4 Summary Metrics */}
      <section className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-1">
          <p className="text-xs text-slate-500">Total Peserta Masuk</p>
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
      <div className="inline-flex flex-wrap items-center gap-1 p-1 bg-slate-200/70 rounded-lg">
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
          onClick={() => setTab('results')}
          className={`px-4 py-2 text-xs font-semibold rounded-md transition-colors whitespace-nowrap ${
            tab === 'results'
              ? 'bg-white text-slate-900 shadow-xs'
              : 'text-slate-600 hover:text-slate-900'
          }`}
        >
          Olah Hasil & Peringkat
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

      {/* Tab 1: Live Participants Table */}
      {tab === 'participants' && (
        <section className="bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="p-4 sm:p-5 border-b border-slate-200 flex flex-col xl:flex-row xl:items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-3">
              <div className="relative">
                <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="search"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Cari nama, sekolah, atau ID..."
                  className="h-10 pl-9 pr-3 w-64 sm:w-72 rounded-lg border border-slate-300 text-sm focus:outline-none focus:border-emerald-700"
                />
              </div>

              {schoolOptions.length > 0 && (
                <select
                  aria-label="Filter Asal Sekolah"
                  value={schoolFilter}
                  onChange={(e) => setSchoolFilter(e.target.value)}
                  className="h-10 px-3 rounded-lg border border-slate-300 bg-white text-xs font-medium text-slate-700 focus:outline-none focus:border-emerald-700"
                >
                  <option value="all">Semua Sekolah</option>
                  {schoolOptions.map((s) => (
                    <option key={s} value={s}>
                      {s}
                    </option>
                  ))}
                </select>
              )}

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

            <span className="text-xs text-slate-500">
              Data peserta terunggah dan tersinkron otomatis secara real-time
            </span>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="bg-slate-50 border-b border-slate-200 text-xs font-semibold text-slate-600">
                  <th className="py-3 px-4">ID Peserta</th>
                  <th className="py-3 px-4">Nama Peserta & Asal Sekolah</th>
                  <th className="py-3 px-4">Sesi Matematika</th>
                  <th className="py-3 px-4">Sesi Bahasa Indonesia</th>
                  <th className="py-3 px-4 text-right">Kelola & Detail</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 text-sm">
                {filteredParticipants.length === 0 ? (
                  <tr>
                    <td colSpan={5} className="py-10 text-center text-sm text-slate-500">
                      {data && data.participants.length === 0
                        ? 'Belum ada peserta yang masuk ke ruang ujian.'
                        : 'Tidak ada peserta yang sesuai filter pencarian.'}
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
                        <div className="inline-flex flex-wrap items-center justify-end gap-1.5">
                          <button
                            type="button"
                            onClick={() => handleOpenDetail(p)}
                            disabled={loadingDetail}
                            className="h-8 px-2.5 rounded border border-emerald-200 bg-emerald-50 hover:bg-emerald-100 text-xs font-medium text-emerald-800 inline-flex items-center gap-1 whitespace-nowrap"
                          >
                            <FileSearch className="w-3 h-3" />
                            <span>Detail</span>
                          </button>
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
                          <button
                            type="button"
                            onClick={() => setDeleteTarget(p)}
                            aria-label={`Hapus data ${p.fullName}`}
                            className="h-8 px-2 rounded border border-red-200 bg-white hover:bg-red-50 text-xs text-red-700 inline-flex items-center justify-center"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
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

      {/* Tab 2: Olah Hasil & Peringkat */}
      {tab === 'results' && (
        <section className="space-y-6">
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
            <div className="bg-white border border-slate-200 rounded-xl p-4 space-y-1">
              <p className="text-xs text-slate-500">Rata-rata Matematika</p>
              <p className="font-mono text-xl font-bold text-slate-900 tabular-nums">
                {metrics.matAvg}
              </p>
            </div>
            <div className="bg-white border border-slate-200 rounded-xl p-4 space-y-1">
              <p className="text-xs text-slate-500">Rata-rata B. Indonesia</p>
              <p className="font-mono text-xl font-bold text-slate-900 tabular-nums">
                {metrics.binAvg}
              </p>
            </div>
            <div className="bg-white border border-slate-200 rounded-xl p-4 space-y-1">
              <p className="text-xs text-slate-500">Rata-rata Gabungan</p>
              <p className="font-mono text-xl font-bold text-emerald-700 tabular-nums">
                {metrics.avgScore}
              </p>
            </div>
            <div className="bg-white border border-slate-200 rounded-xl p-4 space-y-1">
              <p className="text-xs text-slate-500">Rata-rata Tertinggi</p>
              <p className="font-mono text-xl font-bold text-emerald-700 tabular-nums">
                {metrics.highestAvg}
              </p>
            </div>
          </div>

          <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
            <div className="p-4 sm:p-5 border-b border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div>
                <h2 className="font-display text-lg font-bold text-slate-900">
                  Peringkat & Rekap Nilai Peserta
                </h2>
                <p className="text-xs text-slate-500">
                  Urutkan hasil berdasarkan rata-rata atau mata pelajaran untuk pengolahan nilai akhir.
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-2.5">
                {schoolOptions.length > 0 && (
                  <select
                    aria-label="Filter Asal Sekolah"
                    value={schoolFilter}
                    onChange={(e) => setSchoolFilter(e.target.value)}
                    className="h-9 px-3 rounded-lg border border-slate-300 bg-white text-xs font-medium text-slate-700 focus:outline-none focus:border-emerald-700"
                  >
                    <option value="all">Semua Sekolah</option>
                    {schoolOptions.map((s) => (
                      <option key={s} value={s}>
                        {s}
                      </option>
                    ))}
                  </select>
                )}

                <select
                  aria-label="Urutkan Hasil"
                  value={resultSortBy}
                  onChange={(e) => setResultSortBy(e.target.value as ResultSortBy)}
                  className="h-9 px-3 rounded-lg border border-slate-300 bg-white text-xs font-medium text-slate-700 focus:outline-none focus:border-emerald-700"
                >
                  <option value="avg_desc">Urutkan: Rata-Rata Tertinggi</option>
                  <option value="mat_desc">Urutkan: Nilai Matematika</option>
                  <option value="bin_desc">Urutkan: Nilai B. Indonesia</option>
                  <option value="name_asc">Urutkan: Nama (A–Z)</option>
                  <option value="school_asc">Urutkan: Sekolah (A–Z)</option>
                </select>
              </div>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="bg-slate-50 border-b border-slate-200 text-xs font-semibold text-slate-600">
                    <th className="py-3 px-4 w-20">Peringkat</th>
                    <th className="py-3 px-4">Nama Peserta & Asal Sekolah</th>
                    <th className="py-3 px-4">Matematika</th>
                    <th className="py-3 px-4">Bahasa Indonesia</th>
                    <th className="py-3 px-4">Rata-Rata</th>
                    <th className="py-3 px-4 text-right">Detail Jawaban</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200 text-sm">
                  {rankedResults.length === 0 ? (
                    <tr>
                      <td colSpan={6} className="py-10 text-center text-sm text-slate-500">
                        Belum ada data nilai peserta yang tercatat.
                      </td>
                    </tr>
                  ) : (
                    rankedResults.map(({ participant: p, matScore, binScore, avgScore }, idx) => (
                      <tr key={p.id} className="hover:bg-slate-50/70">
                        <td className="py-3.5 px-4 font-mono text-xs font-bold text-slate-700 tabular-nums align-top">
                          {avgScore !== null &&
                          (resultSortBy === 'avg_desc' ||
                            resultSortBy === 'mat_desc' ||
                            resultSortBy === 'bin_desc')
                            ? `#${idx + 1}`
                            : '-'}
                        </td>
                        <td className="py-3.5 px-4 align-top">
                          <div className="font-medium text-slate-900">{p.fullName}</div>
                          <div className="text-xs text-slate-500">
                            {p.schoolName || '-'} ·{' '}
                            <span className="font-mono tabular-nums">{p.participantNo}</span>
                          </div>
                        </td>
                        <td className="py-3.5 px-4 align-top font-mono text-xs tabular-nums">
                          {matScore !== null ? (
                            <span className="text-slate-900 font-semibold">
                              {matScore.toFixed(1)}{' '}
                              <span className="text-slate-500 font-normal">
                                ({p.matematika.correctCount ?? 0}B/{p.matematika.wrongCount ?? 0}S)
                              </span>
                            </span>
                          ) : (
                            <span className="font-sans text-slate-400">
                              {p.matematika.status === 'in_progress'
                                ? `Sedang (${p.matematika.answeredCount}/${p.matematika.totalQuestions})`
                                : 'Belum selesai'}
                            </span>
                          )}
                        </td>
                        <td className="py-3.5 px-4 align-top font-mono text-xs tabular-nums">
                          {binScore !== null ? (
                            <span className="text-slate-900 font-semibold">
                              {binScore.toFixed(1)}{' '}
                              <span className="text-slate-500 font-normal">
                                ({p.bahasaIndonesia.correctCount ?? 0}B/
                                {p.bahasaIndonesia.wrongCount ?? 0}S)
                              </span>
                            </span>
                          ) : (
                            <span className="font-sans text-slate-400">
                              {p.bahasaIndonesia.status === 'in_progress'
                                ? `Sedang (${p.bahasaIndonesia.answeredCount}/${p.bahasaIndonesia.totalQuestions})`
                                : 'Belum selesai'}
                            </span>
                          )}
                        </td>
                        <td className="py-3.5 px-4 align-top font-mono text-sm font-bold text-emerald-800 tabular-nums">
                          {avgScore !== null ? avgScore.toFixed(1) : '-'}
                        </td>
                        <td className="py-3.5 px-4 align-top text-right">
                          <button
                            type="button"
                            onClick={() => handleOpenDetail(p)}
                            disabled={loadingDetail}
                            className="h-8 px-3 rounded border border-slate-300 bg-white hover:bg-slate-50 text-xs font-medium text-slate-800 inline-flex items-center gap-1.5 whitespace-nowrap"
                          >
                            <FileSearch className="w-3.5 h-3.5" />
                            <span>Lihat Jawaban</span>
                          </button>
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>

          {/* Per-School Aggregation */}
          <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
            <div className="p-4 sm:p-5 border-b border-slate-200">
              <h2 className="font-display text-lg font-bold text-slate-900">
                Rekap Rata-Rata per Asal Sekolah
              </h2>
              <p className="text-xs text-slate-500">
                Perbandingan capaian peserta berdasarkan sekolah asal.
              </p>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="bg-slate-50 border-b border-slate-200 text-xs font-semibold text-slate-600">
                    <th className="py-3 px-4">Asal Sekolah</th>
                    <th className="py-3 px-4">Jumlah Peserta</th>
                    <th className="py-3 px-4">Rata-Rata Matematika</th>
                    <th className="py-3 px-4">Rata-Rata B. Indonesia</th>
                    <th className="py-3 px-4">Rata-Rata Sekolah</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200 text-sm">
                  {schoolSummary.length === 0 ? (
                    <tr>
                      <td colSpan={5} className="py-8 text-center text-sm text-slate-500">
                        Belum ada data sekolah yang tercatat.
                      </td>
                    </tr>
                  ) : (
                    schoolSummary.map((row) => (
                      <tr key={row.schoolName} className="hover:bg-slate-50/70">
                        <td className="py-3.5 px-4 font-medium text-slate-900">{row.schoolName}</td>
                        <td className="py-3.5 px-4 font-mono text-xs text-slate-700 tabular-nums">
                          {row.participantCount} siswa
                        </td>
                        <td className="py-3.5 px-4 font-mono text-xs text-slate-800 tabular-nums">
                          {row.matAvg !== null ? `${row.matAvg.toFixed(1)} (${row.matScores.length})` : '-'}
                        </td>
                        <td className="py-3.5 px-4 font-mono text-xs text-slate-800 tabular-nums">
                          {row.binAvg !== null ? `${row.binAvg.toFixed(1)} (${row.binScores.length})` : '-'}
                        </td>
                        <td className="py-3.5 px-4 font-mono text-sm font-bold text-emerald-800 tabular-nums">
                          {row.combinedAvg !== null ? row.combinedAvg.toFixed(1) : '-'}
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </section>
      )}

      {/* Tab 3: Question Bank & Keys */}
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

      {/* Tab 4: Release Keys & Duration Settings */}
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
                  Ganti password login Portal Admin panitia (minimal 6 karakter).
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

      {/* Participant Detail Answers Modal */}
      {detailData && activeDetailSubject && (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-50 bg-slate-950/50 flex items-center justify-center p-4"
        >
          <div className="bg-white border border-slate-200 rounded-xl max-w-3xl w-full max-h-[88vh] flex flex-col overflow-hidden">
            <div className="p-5 border-b border-slate-200 flex items-start justify-between gap-4">
              <div className="space-y-1">
                <p className="text-xs font-mono text-slate-500 tabular-nums">
                  {detailData.participant.participantNo} · {detailData.participant.schoolName || '-'}
                </p>
                <h3 className="font-display text-xl font-bold text-slate-900">
                  Detail Hasil: {detailData.participant.fullName}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setDetailData(null)}
                aria-label="Tutup detail hasil"
                className="p-2 rounded-lg text-slate-500 hover:text-slate-900 hover:bg-slate-100"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="px-5 pt-4 pb-3 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3 bg-slate-50">
              <div className="inline-flex items-center gap-1 p-1 bg-slate-200/70 rounded-lg">
                <button
                  type="button"
                  onClick={() => setDetailSubject('matematika')}
                  className={`px-3.5 py-1.5 text-xs font-semibold rounded-md transition-colors whitespace-nowrap ${
                    detailSubject === 'matematika'
                      ? 'bg-white text-slate-900 shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  Matematika
                </button>
                <button
                  type="button"
                  onClick={() => setDetailSubject('bahasa-indonesia')}
                  className={`px-3.5 py-1.5 text-xs font-semibold rounded-md transition-colors whitespace-nowrap ${
                    detailSubject === 'bahasa-indonesia'
                      ? 'bg-white text-slate-900 shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  Bahasa Indonesia
                </button>
              </div>

              <div className="flex flex-wrap items-center gap-4 text-xs font-mono tabular-nums">
                {activeDetailSubject.status === 'submitted' ? (
                  <>
                    <span className="text-slate-600">
                      Nilai:{' '}
                      <strong className="text-emerald-800 text-sm">
                        {activeDetailSubject.score?.toFixed(1) ?? '-'}
                      </strong>
                    </span>
                    <span className="text-emerald-700">
                      Benar: <strong>{activeDetailSubject.correctCount ?? 0}</strong>
                    </span>
                    <span className="text-red-700">
                      Salah: <strong>{activeDetailSubject.wrongCount ?? 0}</strong>
                    </span>
                    <span className="text-slate-500">
                      Kosong: <strong>{activeDetailSubject.blankCount ?? 0}</strong>
                    </span>
                    <span className="text-slate-500 font-sans">
                      Durasi:{' '}
                      {formatDurationMinutes(
                        activeDetailSubject.startedAt,
                        activeDetailSubject.submittedAt
                      )}
                    </span>
                  </>
                ) : activeDetailSubject.status === 'in_progress' ? (
                  <span className="text-amber-700 font-sans font-medium">
                    Sedang mengerjakan ({activeDetailSubject.answeredCount}/
                    {activeDetailSubject.totalQuestions} terjawab)
                  </span>
                ) : (
                  <span className="text-slate-500 font-sans">Belum memulai sesi ini</span>
                )}
              </div>
            </div>

            <div className="flex-1 overflow-y-auto p-5 space-y-3">
              {activeDetailSubject.status === 'not_started' ? (
                <p className="py-10 text-center text-sm text-slate-500">
                  Peserta belum memulai sesi {activeDetailSubject.title}.
                </p>
              ) : (
                activeDetailSubject.items.map((item) => (
                  <div
                    key={item.id}
                    className="border border-slate-200 rounded-lg p-4 space-y-2 text-sm"
                  >
                    <div className="flex items-center justify-between gap-2 text-xs">
                      <span className="font-mono font-bold text-slate-900 tabular-nums">
                        No. {item.number} · {item.questionType}
                      </span>
                      <span
                        className={`font-semibold ${
                          item.isBlank
                            ? 'text-slate-500'
                            : item.isCorrect
                              ? 'text-emerald-700'
                              : 'text-red-700'
                        }`}
                      >
                        {item.isBlank ? 'Kosong' : item.isCorrect ? 'Benar' : 'Salah'}
                      </span>
                    </div>
                    <p className="text-slate-800 whitespace-pre-line leading-relaxed text-xs sm:text-sm">
                      {item.prompt}
                    </p>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 pt-1 text-xs">
                      <div className="bg-slate-50 border border-slate-200 rounded px-3 py-2">
                        <span className="text-slate-500 block">Jawaban Peserta:</span>
                        <strong className="text-slate-900">
                          {formatParticipantAnswer(item.questionType, item.userAnswer, item.options)}
                        </strong>
                      </div>
                      <div className="bg-emerald-50/60 border border-emerald-200 rounded px-3 py-2">
                        <span className="text-emerald-800 block">Kunci Jawaban:</span>
                        <strong className="text-emerald-950">
                          {formatParticipantAnswer(
                            item.questionType,
                            item.correctAnswer,
                            item.options
                          )}
                        </strong>
                      </div>
                    </div>
                  </div>
                ))
              )}
            </div>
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

      {/* Delete Participant Confirmation Modal */}
      {deleteTarget && (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-50 bg-slate-950/50 flex items-center justify-center p-4"
        >
          <div className="bg-white border border-slate-200 rounded-xl max-w-md w-full p-6 space-y-4">
            <h3 className="font-display text-lg font-bold text-slate-900">
              Hapus Data Peserta?
            </h3>
            <p className="text-sm text-slate-600 leading-relaxed">
              Seluruh data dan hasil ujian milik{' '}
              <strong className="text-slate-900">{deleteTarget.fullName}</strong> (
              <span className="font-mono">{deleteTarget.participantNo}</span>) akan dihapus permanen
              dari sistem.
            </p>
            <div className="flex items-center justify-end gap-2.5 pt-2">
              <button
                type="button"
                disabled={deletingParticipant}
                onClick={() => setDeleteTarget(null)}
                className="h-10 px-4 rounded-lg border border-slate-300 text-sm font-medium text-slate-700"
              >
                Batal
              </button>
              <button
                type="button"
                disabled={deletingParticipant}
                onClick={handleDeleteParticipant}
                className="h-10 px-4 rounded-lg bg-red-600 hover:bg-red-700 disabled:opacity-60 text-white text-sm font-semibold"
              >
                {deletingParticipant ? 'Menghapus...' : 'Ya, Hapus Permanen'}
              </button>
            </div>
          </div>
        </div>
      )}
    </main>
  );
}
