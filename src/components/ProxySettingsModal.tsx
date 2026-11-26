import React, { useState } from 'react';
import { Globe, X } from 'lucide-react';
import { getCustomProxyUrl, isValidProxyUrl, setCustomProxyUrl } from '../lib/aiClient';
import { useArtwork } from '../context/ArtworkContext';

interface ProxySettingsModalProps {
  open: boolean;
  onClose: () => void;
}

export function ProxySettingsModal({ open, onClose }: ProxySettingsModalProps) {
  const { notify } = useArtwork();
  const [proxyUrl, setProxyUrl] = useState(() => getCustomProxyUrl());
  const [error, setError] = useState('');

  if (!open) return null;

  const handleSave = (e: React.FormEvent) => {
    e.preventDefault();
    if (!isValidProxyUrl(proxyUrl)) {
      setError('Enter a valid https:// Cloudflare Worker URL (or leave empty to use built-in server routes).');
      return;
    }
    setCustomProxyUrl(proxyUrl);
    setError('');
    notify(
      proxyUrl.trim()
        ? 'Cloudflare Worker proxy endpoint saved.'
        : 'Reverted to built-in server API proxy.',
      'success'
    );
    onClose();
  };

  return (
    <div className="fixed inset-0 z-50 bg-slate-900/45 backdrop-blur-xs flex items-center justify-center p-4">
      <div className="w-full max-w-lg bg-white border border-slate-200 rounded-xl shadow-xl overflow-hidden">
        <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <Globe className="w-5 h-5 text-[#1D4ED8]" />
            <h2 className="text-base font-bold text-slate-900">Worker Proxy Endpoint</h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close settings"
            className="p-1.5 text-slate-500 hover:text-slate-900 hover:bg-slate-100 rounded-lg cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={handleSave} className="p-6 space-y-5">
          <p className="text-sm text-slate-600 leading-relaxed">
            InkExtract routes AI requests through its server proxy by default and automatically falls
            back to client-side HTML5 Canvas tools when cloud quota is unavailable. When hosting
            statically on GitHub Pages or blitz.cloud, you can point requests to your own Cloudflare
            Worker proxy URL.
          </p>

          <div>
            <label htmlFor="proxy-url-input" className="block text-sm font-medium text-slate-800 mb-1.5">
              Cloudflare Worker Base URL (Optional)
            </label>
            <input
              id="proxy-url-input"
              type="url"
              value={proxyUrl}
              onChange={(e) => {
                setProxyUrl(e.target.value);
                setError('');
              }}
              placeholder="https://inkextract-proxy.your-worker.workers.dev"
              className="w-full px-3.5 py-2.5 text-sm font-mono bg-white border border-slate-300 rounded-lg focus:outline-none focus:border-[#1D4ED8] focus:ring-2 focus:ring-[#1D4ED8]/15"
            />
            {error && <p className="mt-1.5 text-xs text-[#DC2626] font-medium">{error}</p>}
            <p className="mt-2 text-xs text-slate-500">
              Leave blank to use built-in <span className="font-mono">/api/gemini/*</span> routes with automatic client-side fallback.
            </p>
          </div>

          <div className="flex items-center justify-end gap-3 pt-2 border-t border-slate-100">
            <button
              type="button"
              onClick={() => {
                setProxyUrl('');
                setCustomProxyUrl('');
                notify('Reset to default built-in server route.', 'info');
                onClose();
              }}
              className="px-3.5 py-2 text-sm font-medium text-slate-600 hover:text-slate-900 hover:bg-slate-100 rounded-lg transition-colors cursor-pointer"
            >
              Use Default
            </button>
            <button
              type="submit"
              className="px-4 py-2 text-sm font-semibold text-white bg-[#1D4ED8] hover:bg-[#1E40AF] rounded-lg transition-colors cursor-pointer"
            >
              Save Endpoint
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
