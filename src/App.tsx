import { useCallback, useEffect, useState } from 'react';
import { AdminDashboard } from './components/AdminDashboard.tsx';
import { ExamWorkspace } from './components/ExamWorkspace.tsx';
import { GuideSection } from './components/GuideSection.tsx';
import { LoginPortal } from './components/LoginPortal.tsx';
import { ResultReviewView } from './components/ResultReviewView.tsx';
import { SubjectDashboard } from './components/SubjectDashboard.tsx';
import { TopBar, type ActiveRoute } from './components/TopBar.tsx';
import { cbtService } from './services/cbtService.ts';
import type { Participant, SubjectId, SubjectSummary } from './types.ts';

export default function App() {
  const [route, setRoute] = useState<ActiveRoute>('home');
  const [participantToken, setParticipantToken] = useState<string | null>(null);
  const [participant, setParticipant] = useState<Participant | null>(null);
  const [subjects, setSubjects] = useState<SubjectSummary[]>([]);
  const [loadingSubjects, setLoadingSubjects] = useState(false);

  const [activeSubject, setActiveSubject] = useState<SubjectId>('matematika');

  const [adminToken, setAdminToken] = useState<string | null>(null);
  const [adminIsDefaultPassword, setAdminIsDefaultPassword] = useState<boolean>(false);

  const loadSubjects = useCallback(async (token: string) => {
    setLoadingSubjects(true);
    try {
      const res = await cbtService.getSubjects(token);
      setSubjects(res.subjects);
    } catch {
      setParticipantToken(null);
      setParticipant(null);
      setSubjects([]);
    } finally {
      setLoadingSubjects(false);
    }
  }, []);

  useEffect(() => {
    if (participantToken) {
      loadSubjects(participantToken);
    }
  }, [participantToken, loadSubjects]);

  const handleLoginSuccess = (token: string, p: Participant) => {
    setParticipantToken(token);
    setParticipant(p);
    setRoute('home');
  };

  const handleLogoutParticipant = async () => {
    if (participantToken) {
      try {
        await cbtService.logoutParticipant(participantToken);
      } catch {
        // ignore network error on logout
      }
    }
    setParticipantToken(null);
    setParticipant(null);
    setSubjects([]);
    setRoute('home');
  };

  const handleLogoutAdmin = async () => {
    if (adminToken) {
      try {
        await cbtService.logoutAdmin(adminToken);
      } catch {
        // ignore network error on logout
      }
    }
    setAdminToken(null);
    setAdminIsDefaultPassword(false);
    setRoute('home');
  };

  const handleStartExam = async (subject: SubjectId) => {
    if (!participantToken) return;
    await cbtService.startExam(participantToken, subject);
    setActiveSubject(subject);
    setRoute('exam');
  };

  const handleOpenExam = (subject: SubjectId) => {
    setActiveSubject(subject);
    setRoute('exam');
  };

  const handleViewResult = (subject: SubjectId) => {
    setActiveSubject(subject);
    setRoute('result');
  };

  const handleExamSubmitted = (subject: SubjectId) => {
    if (participantToken) {
      loadSubjects(participantToken);
    }
    setActiveSubject(subject);
    setRoute('result');
  };

  return (
    <div className="min-h-screen flex flex-col bg-slate-50 text-slate-900">
      <TopBar
        activeRoute={route}
        isParticipantLoggedIn={Boolean(participantToken && participant)}
        isAdminLoggedIn={Boolean(adminToken)}
        isExamLocked={route === 'exam'}
        onNavigate={(nextRoute) => {
          setRoute(nextRoute);
          if (nextRoute === 'home' && participantToken) {
            loadSubjects(participantToken);
          }
        }}
        onLogoutParticipant={handleLogoutParticipant}
        onLogoutAdmin={handleLogoutAdmin}
      />

      <div className="flex-1">
        {route === 'guide' && <GuideSection onBack={() => setRoute('home')} />}

        {route === 'admin' && (
          <AdminDashboard
            adminToken={adminToken}
            isDefaultPassword={adminIsDefaultPassword}
            onAuthenticated={(token, isDefault) => {
              setAdminToken(token);
              setAdminIsDefaultPassword(isDefault);
            }}
            onPasswordChanged={() => setAdminIsDefaultPassword(false)}
            onClearToken={() => {
              setAdminToken(null);
              setAdminIsDefaultPassword(false);
            }}
          />
        )}

        {route === 'home' && (!participantToken || !participant) && (
          <LoginPortal
            onLoginSuccess={handleLoginSuccess}
            onOpenAdmin={() => setRoute('admin')}
          />
        )}

        {route === 'home' && participantToken && participant && (
          <SubjectDashboard
            participant={participant}
            subjects={subjects}
            loading={loadingSubjects}
            onStartExam={handleStartExam}
            onOpenExam={handleOpenExam}
            onViewResult={handleViewResult}
          />
        )}

        {route === 'exam' && participantToken && participant && (
          <ExamWorkspace
            token={participantToken}
            participant={participant}
            subject={activeSubject}
            onSubmitted={handleExamSubmitted}
            onExitToDashboard={() => {
              loadSubjects(participantToken);
              setRoute('home');
            }}
          />
        )}

        {route === 'result' && participantToken && participant && (
          <ResultReviewView
            token={participantToken}
            subject={activeSubject}
            onBack={() => {
              loadSubjects(participantToken);
              setRoute('home');
            }}
          />
        )}
      </div>

      <footer className="border-t border-slate-200 bg-white mt-12">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-5 flex flex-col sm:flex-row items-center justify-between gap-2 text-xs text-slate-500">
          <span>SMP Muhammadiyah Kembaran · MUHAMKA Tryout TKA SD 2026/2027</span>
          <span>Sesi Matematika & Bahasa Indonesia</span>
        </div>
      </footer>
    </div>
  );
}
