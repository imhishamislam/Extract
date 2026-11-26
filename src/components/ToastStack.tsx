import React from 'react';
import { AlertCircle, CheckCircle2, Info, X } from 'lucide-react';
import { useArtwork } from '../context/ArtworkContext';

export function ToastStack() {
  const { toasts, dismissToast } = useArtwork();

  if (toasts.length === 0) return null;

  return (
    <div
      aria-live="polite"
      className="fixed bottom-5 right-5 z-50 flex flex-col gap-2 max-w-sm w-[calc(100vw-2.5rem)]"
    >
      {toasts.map((toast) => {
        const icon =
          toast.tone === 'success' ? (
            <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
          ) : toast.tone === 'error' ? (
            <AlertCircle className="w-4 h-4 text-[#DC2626] shrink-0" />
          ) : toast.tone === 'warning' ? (
            <AlertCircle className="w-4 h-4 text-amber-600 shrink-0" />
          ) : (
            <Info className="w-4 h-4 text-[#1D4ED8] shrink-0" />
          );

        return (
          <div
            key={toast.id}
            className="bg-white border border-slate-200 shadow-lg rounded-xl px-4 py-3 flex items-start gap-3 text-xs text-slate-800"
          >
            <div className="mt-0.5">{icon}</div>
            <p className="flex-1 leading-relaxed font-medium">{toast.message}</p>
            <button
              type="button"
              onClick={() => dismissToast(toast.id)}
              aria-label="Dismiss notification"
              className="text-slate-400 hover:text-slate-700 cursor-pointer"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        );
      })}
    </div>
  );
}
