import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { Backpack, BookOpen, Compass, Home, User } from 'lucide-react';
import { useEffect } from 'react';
import { BrowserRouter, NavLink, Route, Routes } from 'react-router-dom';
import { AppErrorBoundary } from './components/ErrorBoundary.tsx';
import { BagPage } from './pages/BagPage.tsx';
import { HomePage } from './pages/HomePage.tsx';
import { JourneyPage } from './pages/JourneyPage.tsx';
import { MePage } from './pages/MePage.tsx';
import { WordPage } from './pages/WordPage.tsx';
import { useAuthSessionStore } from './stores/auth-session.ts';
import { useUiPreferencesStore } from './stores/ui-preferences.ts';

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      retry: 1,
      staleTime: 30_000,
    },
  },
});

const NAV_ITEMS = [
  { to: '/', label: '홈', Icon: Home },
  { to: '/journey', label: '순례', Icon: Compass },
  { to: '/word', label: '말씀', Icon: BookOpen },
  { to: '/bag', label: '가방', Icon: Backpack },
  { to: '/me', label: '나', Icon: User },
] as const;

function ShellLayout() {
  const theme = useUiPreferencesStore((s) => s.theme);
  const highContrast = useUiPreferencesStore((s) => s.highContrast);

  useEffect(() => {
    const root = document.documentElement;
    root.dataset['theme'] = theme;
    root.dataset['contrast'] = highContrast ? 'true' : 'false';
  }, [theme, highContrast]);

  useEffect(() => {
    void useAuthSessionStore.getState().initializeSession();
    if (typeof window === 'undefined') {
      return;
    }
    const handleOnline = () => {
      const store = useAuthSessionStore.getState();
      if (store.mode === 'AUTHENTICATED') {
        void store.syncNow();
      } else {
        void store.refreshOfflinePolicy();
      }
    };
    window.addEventListener('online', handleOnline);
    return () => {
      window.removeEventListener('online', handleOnline);
    };
  }, []);

  return (
    <div className="min-h-screen pb-20 lg:flex lg:pb-0">
      <aside
        className="hidden lg:flex lg:w-52 lg:flex-col lg:border-r lg:p-4"
        style={{ backgroundColor: 'var(--surface)', borderColor: 'var(--border)' }}
        aria-label="주 메뉴"
      >
        <div className="mb-6">
          <p className="text-xs font-semibold tracking-wider" style={{ color: 'var(--ochre)' }}>
            THE PILGRIM v3
          </p>
          <p className="text-sm font-semibold">말씀 순례</p>
        </div>
        <nav className="space-y-1">
          {NAV_ITEMS.map(({ to, label, Icon }) => (
            <NavLink
              key={to}
              to={to}
              end={to === '/'}
              className="pilgrim-focus-ring flex items-center gap-3 rounded-lg px-3 py-2 text-sm font-medium"
              style={({ isActive }) => ({
                backgroundColor: isActive ? 'var(--soft)' : 'transparent',
                color: isActive ? 'var(--accent)' : 'var(--text)',
              })}
            >
              <Icon className="h-4 w-4" aria-hidden="true" />
              <span>{label}</span>
            </NavLink>
          ))}
        </nav>
      </aside>

      <main className="mx-auto w-full max-w-7xl flex-1 p-4 sm:p-6">
        <Routes>
          <Route path="/" element={<HomePage />} />
          <Route path="/journey" element={<JourneyPage />} />
          <Route path="/word" element={<WordPage />} />
          <Route path="/bag" element={<BagPage />} />
          <Route path="/me" element={<MePage />} />
        </Routes>
      </main>

      <nav
        className="fixed inset-x-0 bottom-0 z-30 flex border-t pb-[env(safe-area-inset-bottom)] lg:hidden"
        style={{ backgroundColor: 'var(--surface)', borderColor: 'var(--border)' }}
        aria-label="모바일 주 메뉴"
      >
        {NAV_ITEMS.map(({ to, label, Icon }) => (
          <NavLink
            key={to}
            to={to}
            end={to === '/'}
            className="pilgrim-focus-ring flex flex-1 flex-col items-center gap-1 py-2 text-xs font-medium"
            style={({ isActive }) => ({
              color: isActive ? 'var(--accent)' : 'var(--muted)',
            })}
          >
            <Icon className="h-4 w-4" aria-hidden="true" />
            <span>{label}</span>
          </NavLink>
        ))}
      </nav>
    </div>
  );
}

export function App() {
  return (
    <AppErrorBoundary>
      <QueryClientProvider client={queryClient}>
        <BrowserRouter>
          <ShellLayout />
        </BrowserRouter>
      </QueryClientProvider>
    </AppErrorBoundary>
  );
}
