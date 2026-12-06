import { useState } from 'react';
import { BookOpen } from 'lucide-react';

export type ActiveRoute = 'home' | 'guide' | 'admin' | 'exam' | 'result';

interface TopBarProps {
  activeRoute: ActiveRoute;
  isParticipantLoggedIn: boolean;
  isAdminLoggedIn: boolean;
  isExamLocked: boolean;
  onNavigate: (route: ActiveRoute) => void;
  onLogoutParticipant: () => void;
  onLogoutAdmin: () => void;
}

export function TopBar({
  activeRoute,
  isParticipantLoggedIn,
  isAdminLoggedIn,
  isExamLocked,
  onNavigate,
  onLogoutParticipant,
  onLogoutAdmin,
}: TopBarProps) {
  const [crestFailed, setCrestFailed] = useState(false);

  const handleActionClick = () => {
    if (isExamLocked) {
      onNavigate('home');
      return;
    }
    if (activeRoute === 'admin' && isAdminLoggedIn) {
      onLogoutAdmin();
      return;
    }
    if (isParticipantLoggedIn) {
      onLogoutParticipant();
      return;
    }
    onNavigate('home');
  };

  const showActionButton =
    isExamLocked || isParticipantLoggedIn || (activeRoute === 'admin' && isAdminLoggedIn);

  const actionLabel = isExamLocked
    ? 'Daftar Sesi'
    : activeRoute === 'admin' && isAdminLoggedIn
      ? 'Keluar Admin'
      : 'Keluar';

  return (
    <header className="bg-white border-b border-slate-200 sticky top-0 z-30">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 h-16 flex items-center justify-between gap-8">
        {/* Zone 1: Brand Wordmark */}
        <button
          type="button"
          onClick={() => onNavigate('home')}
          className="flex items-center gap-2.5 text-left focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-700 rounded-md whitespace-nowrap shrink-0"
        >
          {!crestFailed ? (
            <img
              src="/src/assets/images/crest_muhamka_tka_1796562233894.jpg"
              alt="Lambang MUHAMKA Tryout TKA"
              referrerPolicy="no-referrer"
              onError={() => setCrestFailed(true)}
              className="w-8 h-8 rounded object-cover border border-slate-200 shrink-0"
            />
          ) : (
            <span className="w-8 h-8 rounded bg-emerald-700 text-white flex items-center justify-center shrink-0">
              <BookOpen className="w-4 h-4" />
            </span>
          )}
          <span className="font-display text-lg font-bold tracking-tight text-slate-900 whitespace-nowrap shrink-0">
            MUHAMKA Tryout TKA
          </span>
        </button>

        {/* Zone 2: Clean Text Navigation Links */}
        <nav className="hidden md:flex items-center gap-6 text-sm font-medium">
          <button
            type="button"
            onClick={() => onNavigate('home')}
            className={`py-1 border-b-2 transition-colors whitespace-nowrap shrink-0 ${
              activeRoute === 'home' || activeRoute === 'exam' || activeRoute === 'result'
                ? 'border-emerald-700 text-slate-900'
                : 'border-transparent text-slate-600 hover:text-slate-900 hover:border-slate-300'
            }`}
          >
            {isParticipantLoggedIn ? 'Sesi Ujian' : 'Beranda Peserta'}
          </button>
          <button
            type="button"
            onClick={() => onNavigate('guide')}
            className={`py-1 border-b-2 transition-colors whitespace-nowrap shrink-0 ${
              activeRoute === 'guide'
                ? 'border-emerald-700 text-slate-900'
                : 'border-transparent text-slate-600 hover:text-slate-900 hover:border-slate-300'
            }`}
          >
            Panduan CBT
          </button>
          <button
            type="button"
            onClick={() => onNavigate('admin')}
            className={`py-1 border-b-2 transition-colors whitespace-nowrap shrink-0 ${
              activeRoute === 'admin'
                ? 'border-emerald-700 text-slate-900'
                : 'border-transparent text-slate-600 hover:text-slate-900 hover:border-slate-300'
            }`}
          >
            Portal Admin
          </button>
        </nav>

        {/* Zone 3: Session Action (hidden when unauthenticated) */}
        {showActionButton && (
          <div className="flex items-center shrink-0">
            <button
              type="button"
              onClick={handleActionClick}
              className={`px-4 py-2 text-sm font-medium rounded-lg transition-colors whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-700 ${
                isExamLocked
                  ? 'bg-emerald-700 text-white hover:bg-emerald-800'
                  : 'bg-slate-100 text-slate-900 hover:bg-slate-200 border border-slate-200'
              }`}
            >
              {actionLabel}
            </button>
          </div>
        )}
      </div>

      {/* Mobile Secondary Navigation Row */}
      <div className="md:hidden border-t border-slate-100 px-4 py-2 flex items-center gap-5 overflow-x-auto text-xs font-medium">
        <button
          type="button"
          onClick={() => onNavigate('home')}
          className={`whitespace-nowrap shrink-0 ${
            activeRoute === 'home' || activeRoute === 'exam' || activeRoute === 'result'
              ? 'text-emerald-700 font-semibold'
              : 'text-slate-600'
          }`}
        >
          {isParticipantLoggedIn ? 'Sesi Ujian' : 'Beranda Peserta'}
        </button>
        <button
          type="button"
          onClick={() => onNavigate('guide')}
          className={`whitespace-nowrap shrink-0 ${
            activeRoute === 'guide' ? 'text-emerald-700 font-semibold' : 'text-slate-600'
          }`}
        >
          Panduan CBT
        </button>
        <button
          type="button"
          onClick={() => onNavigate('admin')}
          className={`whitespace-nowrap shrink-0 ${
            activeRoute === 'admin' ? 'text-emerald-700 font-semibold' : 'text-slate-600'
          }`}
        >
          Portal Admin
        </button>
      </div>
    </header>
  );
}
