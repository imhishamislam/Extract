import React, { useEffect, useRef, useState } from 'react';
import { ChevronDown, Globe, Lock, LogOut, Menu, X } from 'lucide-react';
import { AppRoute } from '../hooks/useHashRouter';
import { useAuth } from '../context/AuthContext';

interface HeaderProps {
  currentRoute: AppRoute;
  onNavigate: (route: AppRoute, options?: { next?: AppRoute }) => void;
  onOpenProxySettings: () => void;
}

export function Header({ currentRoute, onNavigate, onOpenProxySettings }: HeaderProps) {
  const { user, profile, logout } = useAuth();
  const [menuOpen, setMenuOpen] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);
  const dropdownRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const onDocClick = (e: MouseEvent) => {
      if (dropdownRef.current && !dropdownRef.current.contains(e.target as Node)) {
        setMenuOpen(false);
      }
    };
    document.addEventListener('mousedown', onDocClick);
    return () => document.removeEventListener('mousedown', onDocClick);
  }, []);

  const navItems: Array<{ id: AppRoute; label: string; memberOnly?: boolean }> = [
    { id: 'home', label: 'Home' },
    { id: 'extractor', label: 'Extractor', memberOnly: true },
    { id: 'studio', label: 'AI Studio', memberOnly: true },
    { id: 'tools', label: 'Print Tools', memberOnly: true },
  ];

  const handleNavClick = (item: { id: AppRoute; memberOnly?: boolean }) => {
    setMobileOpen(false);
    if (item.memberOnly && !user) {
      onNavigate('login', { next: item.id });
      return;
    }
    onNavigate(item.id);
  };

  const displayName = profile?.displayName || user?.displayName || user?.email?.split('@')[0] || 'Member';

  return (
    <header className="sticky top-0 z-40 bg-white/95 backdrop-blur-sm border-b border-slate-200">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 h-16 flex items-center justify-between gap-8">
        {/* Zone 1: Single text element Brand Wordmark */}
        <a
          href="#/home"
          onClick={(e) => {
            e.preventDefault();
            onNavigate('home');
          }}
          className="text-xl font-extrabold tracking-tight text-[#0F172A] whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-[#1D4ED8] focus-visible:outline-offset-4 rounded"
          style={{ fontFamily: 'var(--font-display)' }}
        >
          Ink<span className="text-[#1D4ED8]">Extract</span>
        </a>

        {/* Zone 2: 4 concise single-line text links */}
        <nav aria-label="Main navigation" className="hidden md:flex items-center gap-7">
          {navItems.map((item) => {
            const active = currentRoute === item.id;
            return (
              <a
                key={item.id}
                href={`#/${item.id}`}
                onClick={(e) => {
                  e.preventDefault();
                  handleNavClick(item);
                }}
                className={`relative py-1 text-sm font-medium transition-colors whitespace-nowrap shrink-0 inline-flex items-center gap-1.5 ${
                  active
                    ? 'text-[#1D4ED8]'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <span>{item.label}</span>
                {item.memberOnly && !user && (
                  <Lock className="w-3.5 h-3.5 text-slate-400" aria-label="Member login required" />
                )}
                {active && (
                  <span className="absolute left-0 right-0 -bottom-[21px] h-[2px] bg-[#1D4ED8]" />
                )}
              </a>
            );
          })}
        </nav>

        {/* Zone 3: 1 primary action */}
        <div className="flex items-center gap-3 shrink-0">
          {user ? (
            <div className="relative" ref={dropdownRef}>
              <button
                type="button"
                onClick={() => setMenuOpen((v) => !v)}
                className="inline-flex items-center gap-2 px-3.5 py-2 text-sm font-medium text-slate-900 bg-slate-100 hover:bg-slate-200/80 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                <span className="w-6 h-6 rounded-md bg-[#1D4ED8] text-white text-xs font-bold flex items-center justify-center shrink-0">
                  {displayName.charAt(0).toUpperCase()}
                </span>
                <span className="max-w-[120px] truncate hidden sm:inline">{displayName}</span>
                <ChevronDown className="w-4 h-4 text-slate-500" />
              </button>

              {menuOpen && (
                <div className="absolute right-0 mt-2 w-60 bg-white border border-slate-200 rounded-xl shadow-lg py-1.5 z-50">
                  <div className="px-4 py-2.5 border-b border-slate-100">
                    <p className="text-sm font-semibold text-slate-900 truncate">{displayName}</p>
                    <p className="text-xs text-slate-500 truncate">{profile?.email || user.email}</p>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      setMenuOpen(false);
                      onOpenProxySettings();
                    }}
                    className="w-full px-4 py-2.5 text-left text-sm text-slate-700 hover:bg-slate-50 flex items-center gap-2.5 cursor-pointer"
                  >
                    <Globe className="w-4 h-4 text-slate-500" />
                    Worker Proxy Endpoint
                  </button>
                  <button
                    type="button"
                    onClick={async () => {
                      setMenuOpen(false);
                      await logout();
                      onNavigate('home');
                    }}
                    className="w-full px-4 py-2.5 text-left text-sm text-[#DC2626] hover:bg-red-50 flex items-center gap-2.5 cursor-pointer"
                  >
                    <LogOut className="w-4 h-4" />
                    Sign Out
                  </button>
                </div>
              )}
            </div>
          ) : (
            <button
              type="button"
              onClick={() => onNavigate('login')}
              className="px-4 py-2 text-sm font-semibold text-white bg-[#1D4ED8] hover:bg-[#1E40AF] rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              Sign In
            </button>
          )}

          <button
            type="button"
            onClick={() => setMobileOpen((v) => !v)}
            aria-label={mobileOpen ? 'Close navigation menu' : 'Open navigation menu'}
            className="md:hidden p-2 text-slate-600 hover:text-slate-900 hover:bg-slate-100 rounded-lg cursor-pointer"
          >
            {mobileOpen ? <X className="w-5 h-5" /> : <Menu className="w-5 h-5" />}
          </button>
        </div>
      </div>

      {/* Mobile Navigation Drawer */}
      {mobileOpen && (
        <div className="md:hidden border-t border-slate-200 bg-white px-4 py-3 space-y-1">
          {navItems.map((item) => {
            const active = currentRoute === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => handleNavClick(item)}
                className={`w-full px-3 py-2.5 rounded-lg text-left text-sm font-medium flex items-center justify-between cursor-pointer ${
                  active ? 'bg-blue-50 text-[#1D4ED8]' : 'text-slate-700 hover:bg-slate-50'
                }`}
              >
                <span>{item.label}</span>
                {item.memberOnly && !user && <Lock className="w-3.5 h-3.5 text-slate-400" />}
              </button>
            );
          })}
          <button
            type="button"
            onClick={() => {
              setMobileOpen(false);
              onOpenProxySettings();
            }}
            className="w-full px-3 py-2.5 rounded-lg text-left text-sm font-medium text-slate-600 hover:bg-slate-50 flex items-center gap-2 cursor-pointer"
          >
            <Globe className="w-4 h-4" />
            Worker Proxy Endpoint
          </button>
        </div>
      )}
    </header>
  );
}
