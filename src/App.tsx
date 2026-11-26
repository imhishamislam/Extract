import React, { useEffect, useState } from 'react';
import { Loader2 } from 'lucide-react';
import { ErrorBoundary } from './components/ErrorBoundary';
import { GlobalDropZone } from './components/GlobalDropZone';
import { Header } from './components/Header';
import { ProxySettingsModal } from './components/ProxySettingsModal';
import { ShortcutLegend } from './components/ShortcutLegend';
import { ToastStack } from './components/ToastStack';
import { AuthProvider, useAuth } from './context/AuthContext';
import { ArtworkProvider } from './context/ArtworkContext';
import { ShortcutProvider } from './context/ShortcutContext';
import { useHashRouter } from './hooks/useHashRouter';
import { HomePage } from './pages/HomePage';
import { LoginPage } from './pages/LoginPage';
import { ExtractorPage } from './pages/ExtractorPage';
import { StudioPage } from './pages/StudioPage';
import { ToolsPage } from './pages/ToolsPage';

function InkExtractShell() {
  const { route, nextRoute, navigate } = useHashRouter();
  const { user, loading } = useAuth();
  const [proxyModalOpen, setProxyModalOpen] = useState(false);

  // Strict route guard: lock #/extractor, #/studio, and #/tools behind Member Authentication
  useEffect(() => {
    if (loading) return;
    if ((route === 'extractor' || route === 'studio' || route === 'tools') && !user) {
      navigate('login', { next: route });
    } else if (route === 'login' && user) {
      navigate(nextRoute || 'extractor');
    }
  }, [route, nextRoute, user, loading, navigate]);

  const isGuardedWaiting =
    (route === 'extractor' || route === 'studio' || route === 'tools') && (loading || !user);

  return (
    <div className="min-h-screen flex flex-col bg-[#FAFBFD] text-[#0F172A]">
      <Header
        currentRoute={route}
        onNavigate={navigate}
        onOpenProxySettings={() => setProxyModalOpen(true)}
      />

      <main className="flex-1">
        {isGuardedWaiting ? (
          <div className="min-h-[60vh] flex flex-col items-center justify-center gap-3 text-slate-500">
            <Loader2 className="w-6 h-6 text-[#1D4ED8] animate-spin" />
            <p className="text-sm font-medium">Verifying member session...</p>
          </div>
        ) : route === 'home' ? (
          <HomePage onNavigate={navigate} />
        ) : route === 'login' ? (
          <LoginPage nextRoute={nextRoute} onNavigate={navigate} />
        ) : route === 'extractor' ? (
          <ExtractorPage
            onNavigate={navigate}
            onOpenProxySettings={() => setProxyModalOpen(true)}
          />
        ) : route === 'studio' ? (
          <StudioPage
            onNavigate={navigate}
            onOpenProxySettings={() => setProxyModalOpen(true)}
          />
        ) : (
          <ToolsPage />
        )}
      </main>

      <footer className="bg-white border-t border-slate-200 mt-12">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-8 flex flex-col sm:flex-row items-center justify-between gap-4 text-xs text-slate-500">
          <div className="flex items-center gap-2">
            <span
              className="font-extrabold text-sm text-[#0F172A]"
              style={{ fontFamily: 'var(--font-display)' }}
            >
              Ink<span className="text-[#1D4ED8]">Extract</span>
            </span>
            <span aria-hidden="true">·</span>
            <span>DTF Prepress &amp; Gang Sheet Suite</span>
          </div>

          <div className="flex flex-wrap items-center gap-5">
            <a
              href="#/home"
              onClick={(e) => {
                e.preventDefault();
                navigate('home');
              }}
              className="hover:text-slate-900 transition-colors"
            >
              Home
            </a>
            <a
              href="#/extractor"
              onClick={(e) => {
                e.preventDefault();
                user ? navigate('extractor') : navigate('login', { next: 'extractor' });
              }}
              className="hover:text-slate-900 transition-colors"
            >
              DTF Extractor
            </a>
            <a
              href="#/studio"
              onClick={(e) => {
                e.preventDefault();
                user ? navigate('studio') : navigate('login', { next: 'studio' });
              }}
              className="hover:text-slate-900 transition-colors"
            >
              AI Studio
            </a>
            <a
              href="#/tools"
              onClick={(e) => {
                e.preventDefault();
                user ? navigate('tools') : navigate('login', { next: 'tools' });
              }}
              className="hover:text-slate-900 transition-colors"
            >
              Print Tools
            </a>
            <button
              type="button"
              onClick={() => setProxyModalOpen(true)}
              className="hover:text-[#1D4ED8] transition-colors cursor-pointer"
            >
              Worker Proxy
            </button>
          </div>
        </div>
      </footer>

      <GlobalDropZone currentRoute={route} onNavigate={navigate} />
      <ProxySettingsModal open={proxyModalOpen} onClose={() => setProxyModalOpen(false)} />
      <ShortcutLegend />
      <ToastStack />
    </div>
  );
}

export default function App() {
  return (
    <ErrorBoundary>
      <AuthProvider>
        <ArtworkProvider>
          <ShortcutProvider>
            <InkExtractShell />
          </ShortcutProvider>
        </ArtworkProvider>
      </AuthProvider>
    </ErrorBoundary>
  );
}
