import React, { useEffect, useRef } from 'react';
import { Keyboard, X } from 'lucide-react';
import { useShortcuts } from '../context/ShortcutContext';

function KeyCap({ children }: { children: React.ReactNode }) {
  return (
    <kbd className="inline-flex items-center justify-center min-w-[22px] px-1.5 py-0.5 text-[11px] font-mono font-semibold text-slate-800 bg-slate-100 border border-slate-300 rounded shadow-[0_1px_0_rgba(15,23,42,0.12)]">
      {children}
    </kbd>
  );
}

export function ShortcutLegend() {
  const { handlers, legendOpen, setLegendOpen } = useShortcuts();
  const containerRef = useRef<HTMLDivElement>(null);

  const isMac =
    typeof navigator !== 'undefined' && /mac|iphone|ipad/i.test(navigator.platform || '');
  const modKey = isMac ? '⌘' : 'Ctrl';

  useEffect(() => {
    if (!legendOpen) return;
    const onOutsideClick = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setLegendOpen(false);
      }
    };
    document.addEventListener('mousedown', onOutsideClick);
    return () => document.removeEventListener('mousedown', onOutsideClick);
  }, [legendOpen, setLegendOpen]);

  return (
    <div ref={containerRef} className="fixed bottom-5 left-5 z-40">
      {legendOpen && (
        <div
          role="dialog"
          aria-label="Keyboard shortcuts legend"
          className="mb-2.5 w-80 sm:w-96 bg-white border border-slate-200 rounded-xl shadow-xl overflow-hidden"
        >
          <div className="px-4 py-3 border-b border-slate-200 flex items-center justify-between bg-[#FAFBFD]">
            <div className="flex items-center gap-2">
              <Keyboard className="w-4 h-4 text-[#1D4ED8]" />
              <h3 className="text-xs font-bold text-[#0F172A]">Keyboard Shortcuts</h3>
            </div>
            <button
              type="button"
              onClick={() => setLegendOpen(false)}
              aria-label="Close shortcuts legend"
              className="p-1 text-slate-400 hover:text-slate-700 rounded cursor-pointer"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>

          <div className="p-4 space-y-3 text-xs">
            <div className="flex items-center justify-between gap-3">
              <div>
                <p className="font-semibold text-slate-900">Download / Export</p>
                <p className="text-[11px] text-slate-500">
                  {handlers.saveLabel || 'Export active output on tool pages'}
                </p>
              </div>
              <div className="flex items-center gap-1 shrink-0">
                <KeyCap>{modKey}</KeyCap>
                <span className="text-slate-400">+</span>
                <KeyCap>S</KeyCap>
              </div>
            </div>

            <div className="flex items-center justify-between gap-3 pt-2.5 border-t border-slate-100">
              <div>
                <p className="font-semibold text-slate-900">Undo Canvas Change</p>
                <p className="text-[11px] text-slate-500">
                  {handlers.undoLabel || 'Step back edits in Print Tools Lab'}
                </p>
              </div>
              <div className="flex items-center gap-1 shrink-0">
                <KeyCap>{modKey}</KeyCap>
                <span className="text-slate-400">+</span>
                <KeyCap>Z</KeyCap>
              </div>
            </div>

            <div className="flex items-center justify-between gap-3 pt-2.5 border-t border-slate-100">
              <div>
                <p className="font-semibold text-slate-900">Redo Canvas Change</p>
                <p className="text-[11px] text-slate-500">
                  {handlers.redoLabel || 'Re-apply undone canvas step'}
                </p>
              </div>
              <div className="flex items-center gap-1 shrink-0">
                <KeyCap>{modKey}</KeyCap>
                <span className="text-slate-400">+</span>
                <KeyCap>Shift</KeyCap>
                <span className="text-slate-400">+</span>
                <KeyCap>Z</KeyCap>
              </div>
            </div>

            {handlers.extraHints && handlers.extraHints.length > 0 && (
              <div className="pt-2.5 border-t border-slate-100 space-y-2.5">
                {handlers.extraHints.map((hint) => (
                  <div key={hint.keys} className="flex items-center justify-between gap-3">
                    <p className="text-slate-700 font-medium">{hint.description}</p>
                    <KeyCap>{hint.keys}</KeyCap>
                  </div>
                ))}
              </div>
            )}

            <div className="flex items-center justify-between gap-3 pt-2.5 border-t border-slate-100 text-slate-500">
              <span>Toggle this shortcut legend</span>
              <KeyCap>?</KeyCap>
            </div>
          </div>
        </div>
      )}

      <button
        type="button"
        onClick={() => setLegendOpen((v) => !v)}
        aria-expanded={legendOpen}
        title="View keyboard shortcuts (?)"
        className={`inline-flex items-center gap-2 px-3 py-2 text-xs font-semibold rounded-lg border shadow-sm transition-colors cursor-pointer ${
          legendOpen
            ? 'bg-[#0F172A] text-white border-[#0F172A]'
            : 'bg-white text-slate-700 border-slate-300 hover:border-[#1D4ED8] hover:text-[#1D4ED8]'
        }`}
      >
        <Keyboard className="w-3.5 h-3.5" />
        <span className="hidden sm:inline">Shortcuts</span>
        <kbd
          className={`px-1 py-0.2 font-mono text-[10px] rounded border ${
            legendOpen
              ? 'bg-slate-800 border-slate-600 text-slate-200'
              : 'bg-slate-100 border-slate-200 text-slate-500'
          }`}
        >
          ?
        </kbd>
      </button>
    </div>
  );
}
