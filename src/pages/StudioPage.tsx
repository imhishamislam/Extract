import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  ArrowRight,
  Clock,
  Download,
  Globe,
  History,
  ImagePlus,
  Layers,
  Loader2,
  Save,
  Scissors,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import {
  collection,
  deleteDoc,
  doc,
  limit,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  where,
} from 'firebase/firestore';
import { FileInfoPanel } from '../components/FileInfoPanel';
import {
  ASPECT_RATIOS,
  AspectRatioOption,
  STUDIO_STYLE_PRESETS,
  StylePreset,
} from '../lib/constants';
import {
  createCompactPreview,
  downloadDataUrl,
  fileToDataUrl,
} from '../lib/canvasEngine';
import { ImageFileInfo, inspectImageDataUrl } from '../lib/imageMetadata';
import {
  AUTOSAVE_INTERVAL_MS,
  STUDIO_AUTOSAVE_KEY,
  StudioAutosaveDraft,
  clearAutosaveDraft,
  formatAutosaveTime,
  loadAutosaveDraft,
  saveAutosaveDraft,
} from '../lib/autosave';
import { runStudioGeneration } from '../lib/aiClient';
import {
  cacheFullResArtwork,
  deleteCachedArtwork,
  getCachedFullResArtwork,
} from '../lib/indexedDbCache';
import { OperationType, db, handleFirestoreError } from '../lib/firebase';
import { useAuth } from '../context/AuthContext';
import { useArtwork } from '../context/ArtworkContext';
import { useShortcuts } from '../context/ShortcutContext';
import { AppRoute } from '../hooks/useHashRouter';

interface StudioPageProps {
  onNavigate: (route: AppRoute) => void;
  onOpenProxySettings: () => void;
}

interface GenerationRecord {
  id: string;
  uid: string;
  mode: 'text-to-image' | 'image-to-image';
  prompt: string;
  stylePreset: string;
  aspectRatio: AspectRatioOption;
  previewDataUrl: string;
  width: number;
  height: number;
  source: 'gemini' | 'proxy' | 'public-api' | 'canvas';
  createdAt?: { seconds?: number } | null;
}

export function StudioPage({ onNavigate, onOpenProxySettings }: StudioPageProps) {
  const { user } = useAuth();
  const { studioInput, clearStudioTransfer, sendToExtractor, sendToTools, notify } = useArtwork();
  const { registerHandlers } = useShortcuts();

  const [mode, setMode] = useState<'text-to-image' | 'image-to-image'>('text-to-image');
  const [prompt, setPrompt] = useState('');
  const [selectedPreset, setSelectedPreset] = useState<StylePreset>(STUDIO_STYLE_PRESETS[0]);
  const [aspectRatio, setAspectRatio] = useState<AspectRatioOption>('1:1');
  const [referenceDataUrl, setReferenceDataUrl] = useState('');
  const [referenceName, setReferenceName] = useState('');
  const [referenceFileSize, setReferenceFileSize] = useState<number | undefined>(undefined);
  const [fileInfo, setFileInfo] = useState<ImageFileInfo | null>(null);

  const [recoverableDraft, setRecoverableDraft] = useState<StudioAutosaveDraft | null>(() =>
    loadAutosaveDraft<StudioAutosaveDraft>(STUDIO_AUTOSAVE_KEY)
  );
  const [lastAutosavedAt, setLastAutosavedAt] = useState<number | null>(null);

  const [generating, setGenerating] = useState(false);
  const [activeImage, setActiveImage] = useState<{
    id: string;
    dataUrl: string;
    prompt: string;
    stylePreset: string;
    aspectRatio: AspectRatioOption;
    width: number;
    height: number;
    source: string;
    notice?: string;
  } | null>(null);

  const [history, setHistory] = useState<GenerationRecord[]>([]);
  const [historyLoading, setHistoryLoading] = useState(true);

  const refInputRef = useRef<HTMLInputElement>(null);
  const draftStateRef = useRef({
    mode,
    prompt,
    stylePresetId: selectedPreset.id,
    aspectRatio,
    referenceDataUrl,
    referenceName,
    referenceFileSize,
    hasPendingRecovery: Boolean(recoverableDraft),
  });

  draftStateRef.current = {
    mode,
    prompt,
    stylePresetId: selectedPreset.id,
    aspectRatio,
    referenceDataUrl,
    referenceName,
    referenceFileSize,
    hasPendingRecovery: Boolean(recoverableDraft),
  };

  // Inspect imported reference image (or active generated studio artwork) for 300 DPI prepress specs
  const inspectedSourceUrl = referenceDataUrl || activeImage?.dataUrl || '';
  const inspectedFileName = referenceDataUrl
    ? referenceName || 'reference-artwork.png'
    : activeImage
      ? `inkextract-${activeImage.stylePreset.toLowerCase().replace(/\s+/g, '-')}.png`
      : '';
  const inspectedExactSize = referenceDataUrl ? referenceFileSize : undefined;
  const fileInfoContextLabel = referenceDataUrl
    ? 'Imported Reference · 300 DPI'
    : activeImage
      ? 'Active Artwork · 300 DPI'
      : '300 DPI Prepress Specs';

  useEffect(() => {
    if (!inspectedSourceUrl) {
      setFileInfo(null);
      return;
    }
    let cancelled = false;
    void inspectImageDataUrl(inspectedSourceUrl, inspectedFileName, inspectedExactSize)
      .then((info) => {
        if (!cancelled) setFileInfo(info);
      })
      .catch(() => {
        if (!cancelled) setFileInfo(null);
      });
    return () => {
      cancelled = true;
    };
  }, [inspectedSourceUrl, inspectedFileName, inspectedExactSize]);

  const persistStudioDraft = useCallback(
    (manual = false, skipStateUpdate = false) => {
      const s = draftStateRef.current;
      if (!manual && s.hasPendingRecovery) return;

      const hasMeaningfulWork = s.prompt.trim().length > 0 || Boolean(s.referenceDataUrl);
      if (!hasMeaningfulWork) {
        if (manual) {
          notify('Enter a prompt or import a reference image before saving a draft.', 'info');
        }
        return;
      }

      const now = Date.now();
      const fullDraft: StudioAutosaveDraft = {
        savedAt: now,
        mode: s.mode,
        prompt: s.prompt,
        stylePresetId: s.stylePresetId,
        aspectRatio: s.aspectRatio,
        referenceDataUrl: s.referenceDataUrl,
        referenceName: s.referenceName,
        referenceFileSize: s.referenceFileSize,
      };
      const settingsOnlyFallback: StudioAutosaveDraft = {
        ...fullDraft,
        referenceDataUrl: '',
        referenceFileSize: undefined,
      };

      const result = saveAutosaveDraft(STUDIO_AUTOSAVE_KEY, fullDraft, settingsOnlyFallback);
      if (skipStateUpdate) return;

      if (result.ok) {
        setLastAutosavedAt(result.savedAt);
        if (manual) {
          setRecoverableDraft(null);
          notify(
            result.trimmedImage
              ? 'Studio prompt & style saved (large reference skipped due to browser storage limit).'
              : 'Studio workspace draft saved to LocalStorage.',
            'success'
          );
        }
      } else if (manual) {
        notify('Could not save Studio draft to LocalStorage.', 'warning');
      }
    },
    [notify]
  );

  // Persist Studio workspace to LocalStorage every 30 seconds and when navigating away
  useEffect(() => {
    const intervalId = window.setInterval(() => {
      persistStudioDraft(false);
    }, AUTOSAVE_INTERVAL_MS);

    const handleVisibilityChange = () => {
      if (document.visibilityState === 'hidden') {
        persistStudioDraft(false);
      }
    };
    const handleBeforeUnload = () => {
      persistStudioDraft(false, true);
    };

    document.addEventListener('visibilitychange', handleVisibilityChange);
    window.addEventListener('beforeunload', handleBeforeUnload);
    return () => {
      persistStudioDraft(false, true);
      window.clearInterval(intervalId);
      document.removeEventListener('visibilitychange', handleVisibilityChange);
      window.removeEventListener('beforeunload', handleBeforeUnload);
    };
  }, [persistStudioDraft]);

  const handleRestoreDraft = useCallback(() => {
    if (!recoverableDraft) return;
    setMode(recoverableDraft.mode || 'text-to-image');
    setPrompt(recoverableDraft.prompt || '');
    const matchedPreset =
      STUDIO_STYLE_PRESETS.find((p) => p.id === recoverableDraft.stylePresetId) ||
      STUDIO_STYLE_PRESETS[0];
    setSelectedPreset(matchedPreset);
    setAspectRatio(recoverableDraft.aspectRatio || '1:1');
    setReferenceDataUrl(recoverableDraft.referenceDataUrl || '');
    setReferenceName(recoverableDraft.referenceName || '');
    setReferenceFileSize(recoverableDraft.referenceFileSize);
    setLastAutosavedAt(recoverableDraft.savedAt);
    setRecoverableDraft(null);
    notify('Restored autosaved Studio workspace.', 'success');
  }, [recoverableDraft, notify]);

  const handleDiscardDraft = useCallback(() => {
    clearAutosaveDraft(STUDIO_AUTOSAVE_KEY);
    setRecoverableDraft(null);
    notify('Discarded autosaved Studio draft.', 'info');
  }, [notify]);

  // Accept images dropped onto the global drop zone while Studio is active
  useEffect(() => {
    if (!studioInput) return;
    setMode('image-to-image');
    setReferenceDataUrl(studioInput.dataUrl);
    setReferenceName(studioInput.label);
    setReferenceFileSize(studioInput.fileSize);
    setRecoverableDraft(null);
    clearStudioTransfer();
    notify(`Loaded "${studioInput.label}" as AI Studio reference image.`, 'success');
  }, [studioInput, clearStudioTransfer, notify]);

  // Register global Ctrl+S shortcut to download active generated artwork
  useEffect(() => {
    registerHandlers({
      saveLabel: activeImage
        ? `Download "${activeImage.stylePreset}" PNG`
        : 'Generate artwork first to download',
      onSave: () => {
        if (!activeImage) {
          notify('Generate or select an artwork from history first.', 'info');
          return;
        }
        downloadDataUrl(
          activeImage.dataUrl,
          `inkextract-${activeImage.stylePreset.toLowerCase().replace(/\s+/g, '-')}.png`
        );
        notify('Artwork PNG downloaded (Ctrl+S).', 'success');
      },
    });
    return () => registerHandlers({});
  }, [activeImage, registerHandlers, notify]);

  // Subscribe to synced Firestore member history
  useEffect(() => {
    if (!user) return;
    const colPath = `users/${user.uid}/generations`;
    const q = query(
      collection(db, 'users', user.uid, 'generations'),
      where('uid', '==', user.uid),
      limit(40)
    );

    const unsubscribe = onSnapshot(
      q,
      (snapshot) => {
        const items: GenerationRecord[] = snapshot.docs
          .map((d) => d.data() as GenerationRecord)
          .sort((a, b) => (b.createdAt?.seconds ?? Date.now() / 1000) - (a.createdAt?.seconds ?? Date.now() / 1000));
        setHistory(items);
        setHistoryLoading(false);
      },
      (error) => {
        setHistoryLoading(false);
        handleFirestoreError(error, OperationType.LIST, colPath);
      }
    );

    return () => unsubscribe();
  }, [user]);

  const handleReferenceUpload = async (file: File) => {
    if (!file.type.startsWith('image/')) {
      notify('Please upload a PNG, JPG, or WebP reference image.', 'error');
      return;
    }
    try {
      const dataUrl = await fileToDataUrl(file);
      setReferenceDataUrl(dataUrl);
      setReferenceName(file.name);
      setReferenceFileSize(file.size);
      setRecoverableDraft(null);
    } catch {
      notify('Unable to read reference image.', 'error');
    }
  };

  const handleGenerate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user) return;
    const cleanPrompt = prompt.trim();
    if (!cleanPrompt) {
      notify('Describe the DTF graphic you want to create.', 'warning');
      return;
    }
    if (mode === 'image-to-image' && !referenceDataUrl) {
      notify('Upload a reference image for Image-to-Image generation.', 'warning');
      return;
    }

    setGenerating(true);
    try {
      const result = await runStudioGeneration({
        mode,
        prompt: cleanPrompt,
        stylePreset: selectedPreset.name,
        styleDirective: selectedPreset.directive,
        aspectRatio,
        referenceDataUrl: mode === 'image-to-image' ? referenceDataUrl : undefined,
      });

      const genId = `gen_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
      setActiveImage({
        id: genId,
        dataUrl: result.imageDataUrl,
        prompt: cleanPrompt,
        stylePreset: selectedPreset.name,
        aspectRatio,
        width: result.width,
        height: result.height,
        source: result.source,
        notice: result.notice,
      });

      // Cache full-resolution locally and sync compact preview + metadata to Firestore
      await cacheFullResArtwork(genId, result.imageDataUrl);
      const compactPreview = await createCompactPreview(result.imageDataUrl, 420, 0.76);
      const docPath = `users/${user.uid}/generations/${genId}`;

      try {
        await setDoc(doc(db, 'users', user.uid, 'generations', genId), {
          id: genId,
          uid: user.uid,
          mode,
          prompt: cleanPrompt.slice(0, 1000),
          stylePreset: selectedPreset.name.slice(0, 80),
          aspectRatio,
          previewDataUrl: compactPreview,
          width: Math.max(1, Math.min(16384, Math.round(result.width))),
          height: Math.max(1, Math.min(16384, Math.round(result.height))),
          source: result.source,
          createdAt: serverTimestamp(),
        });
      } catch (err) {
        handleFirestoreError(err, OperationType.CREATE, docPath);
      }

      notify('Artwork generated and saved to your cloud history.', 'success');
    } catch (err) {
      console.error(err);
      notify('Generation could not complete. Please try again.', 'error');
    } finally {
      setGenerating(false);
    }
  };

  const handleSelectHistoryItem = async (item: GenerationRecord) => {
    const cachedFull = await getCachedFullResArtwork(item.id);
    setActiveImage({
      id: item.id,
      dataUrl: cachedFull || item.previewDataUrl,
      prompt: item.prompt,
      stylePreset: item.stylePreset,
      aspectRatio: item.aspectRatio,
      width: item.width,
      height: item.height,
      source: item.source,
    });
  };

  const handleDeleteHistory = async (item: GenerationRecord) => {
    if (!user) return;
    const docPath = `users/${user.uid}/generations/${item.id}`;
    try {
      await deleteDoc(doc(db, 'users', user.uid, 'generations', item.id));
      await deleteCachedArtwork(item.id);
      if (activeImage?.id === item.id) {
        setActiveImage(null);
      }
      notify('Removed item from studio history.', 'info');
    } catch (err) {
      handleFirestoreError(err, OperationType.DELETE, docPath);
    }
  };

  const handleTransferToExtractor = () => {
    if (!activeImage) return;
    sendToExtractor({
      dataUrl: activeImage.dataUrl,
      label: `${activeImage.stylePreset.toLowerCase().replace(/\s+/g, '-')}.png`,
      width: activeImage.width,
      height: activeImage.height,
    });
    onNavigate('extractor');
  };

  const handleTransferToTools = () => {
    if (!activeImage) return;
    sendToTools({
      dataUrl: activeImage.dataUrl,
      label: `${activeImage.stylePreset.toLowerCase().replace(/\s+/g, '-')}.png`,
      width: activeImage.width,
      height: activeImage.height,
    });
    onNavigate('tools');
  };

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-8 lg:py-10 space-y-10">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 pb-6 border-b border-slate-200">
        <div>
          <div className="flex flex-wrap items-center gap-2 text-xs font-medium text-slate-500 mb-1.5">
            <span>Member Workspace</span>
            <span aria-hidden="true">·</span>
            <span>12 Commercial DTF Presets</span>
            <span aria-hidden="true">·</span>
            <span className="font-mono tabular-nums">
              {lastAutosavedAt
                ? `Autosaved ${formatAutosaveTime(lastAutosavedAt)}`
                : 'Autosaves every 30s'}
            </span>
          </div>
          <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-[#0F172A]">
            AI Image &amp; Style Studio
          </h1>
        </div>
        <div className="flex flex-wrap items-center gap-2.5 self-start sm:self-auto">
          <button
            type="button"
            onClick={() => persistStudioDraft(true)}
            className="inline-flex items-center gap-2 px-3.5 py-2 text-sm font-medium text-slate-700 bg-white border border-slate-300 hover:border-slate-400 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Save className="w-4 h-4 text-slate-500" />
            Save Draft
          </button>
          <button
            type="button"
            onClick={onOpenProxySettings}
            className="inline-flex items-center gap-2 px-3.5 py-2 text-sm font-medium text-slate-700 bg-white border border-slate-300 hover:border-slate-400 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Globe className="w-4 h-4 text-slate-500" />
            Endpoint Settings
          </button>
        </div>
      </div>

      {/* LocalStorage Autosave Recovery Banner */}
      {recoverableDraft && (
        <div className="-mt-4 bg-blue-50/70 border border-blue-200 rounded-xl px-4 py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-start gap-3 min-w-0">
            <History className="w-4 h-4 text-[#1D4ED8] shrink-0 mt-0.5" />
            <div className="text-xs text-slate-700 min-w-0">
              <p className="font-semibold text-[#0F172A]">
                Autosaved Studio draft found ({formatAutosaveTime(recoverableDraft.savedAt)})
              </p>
              <p className="text-slate-600 mt-0.5 truncate">
                {recoverableDraft.prompt
                  ? `Prompt: "${recoverableDraft.prompt.slice(0, 80)}${recoverableDraft.prompt.length > 80 ? '…' : ''}"`
                  : recoverableDraft.referenceName
                    ? `Reference image: "${recoverableDraft.referenceName}"`
                    : 'Includes your saved style preset and aspect ratio.'}
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={handleRestoreDraft}
              className="px-3.5 py-1.5 text-xs font-semibold text-white bg-[#1D4ED8] hover:bg-[#1E40AF] rounded-lg transition-colors whitespace-nowrap cursor-pointer"
            >
              Restore Draft
            </button>
            <button
              type="button"
              onClick={handleDiscardDraft}
              className="px-3 py-1.5 text-xs font-semibold text-slate-700 bg-white border border-slate-300 hover:border-slate-400 rounded-lg transition-colors whitespace-nowrap cursor-pointer"
            >
              Discard
            </button>
          </div>
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
        {/* Left Controls */}
        <form onSubmit={handleGenerate} className="lg:col-span-6 space-y-6">
          {/* Mode Switch + Prompt */}
          <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
            <div className="grid grid-cols-2 p-1 bg-slate-100 rounded-lg">
              <button
                type="button"
                onClick={() => setMode('text-to-image')}
                className={`py-2 text-xs font-semibold rounded-md transition-colors cursor-pointer ${
                  mode === 'text-to-image'
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Text-to-Image
              </button>
              <button
                type="button"
                onClick={() => setMode('image-to-image')}
                className={`py-2 text-xs font-semibold rounded-md transition-colors cursor-pointer ${
                  mode === 'image-to-image'
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Image-to-Image
              </button>
            </div>

            {mode === 'image-to-image' && (
              <div>
                <span className="block text-xs font-semibold text-slate-800 mb-1.5">
                  Reference Image (Base64 Upload)
                </span>
                <input
                  ref={refInputRef}
                  type="file"
                  accept="image/png,image/jpeg,image/webp"
                  className="hidden"
                  onChange={(e) => {
                    const f = e.target.files?.[0];
                    if (f) void handleReferenceUpload(f);
                    e.target.value = '';
                  }}
                />
                {referenceDataUrl ? (
                  <div className="flex items-center gap-3 p-3 bg-[#FAFBFD] border border-slate-200 rounded-lg">
                    <img
                      src={referenceDataUrl}
                      alt="Reference artwork"
                      className="w-14 h-14 rounded-md object-cover border border-slate-200 bg-white"
                    />
                    <div className="min-w-0 flex-1">
                      <p className="text-xs font-semibold text-slate-900 truncate">
                        {referenceName}
                      </p>
                      <button
                        type="button"
                        onClick={() => refInputRef.current?.click()}
                        className="text-xs text-[#1D4ED8] hover:underline mt-0.5 cursor-pointer"
                      >
                        Replace reference
                      </button>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        setReferenceDataUrl('');
                        setReferenceName('');
                        setReferenceFileSize(undefined);
                      }}
                      aria-label="Remove reference image"
                      className="p-1.5 text-slate-400 hover:text-[#DC2626] cursor-pointer"
                    >
                      <X className="w-4 h-4" />
                    </button>
                  </div>
                ) : (
                  <button
                    type="button"
                    onClick={() => refInputRef.current?.click()}
                    className="w-full py-5 border-2 border-dashed border-slate-300 hover:border-[#1D4ED8] rounded-lg bg-[#FAFBFD] flex flex-col items-center justify-center gap-1.5 text-slate-600 cursor-pointer transition-colors"
                  >
                    <ImagePlus className="w-5 h-5 text-[#1D4ED8]" />
                    <span className="text-xs font-semibold text-slate-800">
                      Upload Reference Image
                    </span>
                    <span className="text-[11px] text-slate-500">
                      PNG, JPG, or WebP converted client-side to Base64
                    </span>
                  </button>
                )}
              </div>
            )}

            <div>
              <label htmlFor="studio-prompt" className="block text-xs font-semibold text-slate-800 mb-1.5">
                Artwork Prompt
              </label>
              <textarea
                id="studio-prompt"
                rows={3}
                maxLength={1000}
                value={prompt}
                onChange={(e) => setPrompt(e.target.value)}
                placeholder="e.g., Roaring Bengal tiger surrounded by electric cobalt waves and bold varsity arch lettering 'APEX CLUB'"
                className="w-full p-3.5 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:border-[#1D4ED8] focus:ring-2 focus:ring-[#1D4ED8]/15"
              />
            </div>

            {/* Aspect Ratio Selector */}
            <div>
              <span className="block text-xs font-semibold text-slate-800 mb-2">
                Aspect Ratio
              </span>
              <div className="grid grid-cols-5 gap-2">
                {ASPECT_RATIOS.map((ar) => {
                  const active = aspectRatio === ar.id;
                  return (
                    <button
                      key={ar.id}
                      type="button"
                      onClick={() => setAspectRatio(ar.id)}
                      className={`py-2 px-1.5 rounded-lg border text-center transition-colors cursor-pointer ${
                        active
                          ? 'border-[#1D4ED8] bg-blue-50 text-[#1D4ED8]'
                          : 'border-slate-200 hover:border-slate-300 text-slate-700 bg-white'
                      }`}
                    >
                      <p className="font-mono text-xs font-bold tabular-nums">{ar.label}</p>
                      <p className="text-[10px] text-slate-500 mt-0.5 truncate">{ar.ratioHint}</p>
                    </button>
                  );
                })}
              </div>
            </div>
          </div>

          {/* 12 One-Click Member Style Presets */}
          <div className="bg-white border border-slate-200 rounded-xl p-5">
            <div className="flex items-center justify-between mb-3">
              <h2 className="text-sm font-bold text-slate-900">Member Style Presets</h2>
              <span className="text-xs font-medium text-[#1D4ED8]">{selectedPreset.name}</span>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
              {STUDIO_STYLE_PRESETS.map((preset) => {
                const selected = selectedPreset.id === preset.id;
                return (
                  <button
                    key={preset.id}
                    type="button"
                    onClick={() => setSelectedPreset(preset)}
                    className={`p-3 rounded-lg border text-left transition-colors cursor-pointer ${
                      selected
                        ? 'border-[#1D4ED8] bg-blue-50/75'
                        : 'border-slate-200 hover:border-slate-300 bg-white'
                    }`}
                  >
                    <div className="flex items-center gap-2 mb-1">
                      <span
                        className="w-2.5 h-2.5 rounded-xs shrink-0"
                        style={{ backgroundColor: preset.accentHex }}
                      />
                      <span
                        className={`text-xs font-bold truncate ${
                          selected ? 'text-[#1D4ED8]' : 'text-slate-900'
                        }`}
                      >
                        {preset.name}
                      </span>
                    </div>
                    <p className="text-[11px] text-slate-500 leading-snug line-clamp-2">
                      {preset.tagline}
                    </p>
                  </button>
                );
              })}
            </div>

            <button
              type="submit"
              disabled={generating || !prompt.trim()}
              className="mt-5 w-full py-3.5 px-5 text-sm font-semibold text-white bg-[#1D4ED8] hover:bg-[#1E40AF] disabled:opacity-50 rounded-lg transition-colors flex items-center justify-center gap-2 cursor-pointer"
            >
              {generating ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" />
                  Generating {selectedPreset.name}...
                </>
              ) : (
                <>
                  <Sparkles className="w-4 h-4" />
                  Generate Artwork
                </>
              )}
            </button>
          </div>
        </form>

        {/* Right Preview & File Info Side Column */}
        <div className="lg:col-span-6 space-y-6">
          <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-bold text-slate-900">Studio Proofing Stage</h2>
              {activeImage && (
                <span className="font-mono text-xs tabular-nums text-slate-500">
                  {activeImage.width} × {activeImage.height} px · {activeImage.aspectRatio}
                </span>
              )}
            </div>

            <div className="min-h-[400px] rounded-xl border border-slate-200 checkerboard-bg flex items-center justify-center p-5 overflow-hidden">
              {generating ? (
                <div className="text-center p-6 bg-white/95 rounded-xl border border-slate-200 max-w-xs">
                  <Loader2 className="w-8 h-8 text-[#1D4ED8] animate-spin mx-auto mb-3" />
                  <p className="text-sm font-bold text-slate-900">Rendering DTF Artwork</p>
                  <p className="text-xs text-slate-500 mt-1">
                    Applying {selectedPreset.name} at {aspectRatio} aspect ratio...
                  </p>
                </div>
              ) : activeImage ? (
                <img
                  src={activeImage.dataUrl}
                  alt={activeImage.prompt}
                  className="max-h-[440px] w-auto object-contain rounded-lg shadow-xs"
                />
              ) : (
                <div className="text-center max-w-sm p-6 bg-white/90 rounded-xl border border-slate-200">
                  <Sparkles className="w-7 h-7 text-[#1D4ED8] mx-auto mb-3" />
                  <p className="text-sm font-bold text-slate-900">Ready to generate</p>
                  <p className="text-xs text-slate-500 mt-1 leading-relaxed">
                    Enter a prompt, pick any of the 12 DTF style presets, and click{' '}
                    <strong className="text-slate-700">Generate Artwork</strong>. Finished pieces
                    sync directly to your member gallery below.
                  </p>
                </div>
              )}
            </div>

            {activeImage && (
              <>
                <div className="text-xs text-slate-600 space-y-1">
                  <p className="font-semibold text-slate-900">{activeImage.stylePreset}</p>
                  <p className="line-clamp-2">{activeImage.prompt}</p>
                </div>

                {activeImage.notice && (
                  <p className="text-xs text-amber-800 bg-amber-50 border border-amber-200 rounded-lg px-3.5 py-2">
                    {activeImage.notice}
                  </p>
                )}

                <div className="pt-3 border-t border-slate-200 flex flex-wrap items-center gap-2.5">
                  <button
                    type="button"
                    onClick={() => {
                      downloadDataUrl(
                        activeImage.dataUrl,
                        `inkextract-${activeImage.stylePreset.toLowerCase().replace(/\s+/g, '-')}.png`
                      );
                      notify('Artwork PNG downloaded.', 'success');
                    }}
                    className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold text-white bg-[#1D4ED8] hover:bg-[#1E40AF] rounded-lg transition-colors whitespace-nowrap cursor-pointer"
                  >
                    <Download className="w-3.5 h-3.5" />
                    Download PNG
                  </button>
                  <button
                    type="button"
                    onClick={handleTransferToExtractor}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-slate-800 bg-white border border-slate-300 hover:border-slate-400 rounded-lg transition-colors whitespace-nowrap cursor-pointer"
                  >
                    <Scissors className="w-3.5 h-3.5 text-[#1D4ED8]" />
                    Send to Extractor
                    <ArrowRight className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={handleTransferToTools}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-[#DC2626] bg-red-50 hover:bg-red-100 rounded-lg transition-colors whitespace-nowrap cursor-pointer"
                  >
                    <Layers className="w-3.5 h-3.5" />
                    Send to Print Tools
                    <ArrowRight className="w-3.5 h-3.5" />
                  </button>
                </div>
              </>
            )}
          </div>

          {/* File Info Side Panel (300 DPI Prepress Metadata) */}
          <FileInfoPanel
            info={fileInfo}
            contextLabel={fileInfoContextLabel}
            emptyText="Import a reference image (or generate artwork) to inspect original pixel dimensions, file size, color profile, and 300 DPI print readiness."
          />
        </div>
      </div>

      {/* Synced Firestore Generation History Gallery */}
      <section className="pt-6 border-t border-slate-200">
        <div className="flex items-center justify-between mb-5">
          <div className="flex items-center gap-2">
            <Clock className="w-4 h-4 text-[#1D4ED8]" />
            <h2 className="text-lg font-bold text-[#0F172A]">Generation History Gallery</h2>
          </div>
          <span className="font-mono text-xs tabular-nums text-slate-500">
            {history.length} saved {history.length === 1 ? 'artwork' : 'artworks'}
          </span>
        </div>

        {historyLoading ? (
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-4">
            {[1, 2, 3, 4].map((n) => (
              <div
                key={n}
                className="aspect-square rounded-xl border border-slate-200 bg-slate-100 animate-pulse"
              />
            ))}
          </div>
        ) : history.length === 0 ? (
          <div className="bg-white border border-slate-200 rounded-xl p-10 text-center">
            <p className="text-sm font-semibold text-slate-900">No studio artworks yet</p>
            <p className="text-xs text-slate-500 mt-1">
              Every graphic you generate is automatically synced to your member cloud gallery.
            </p>
          </div>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-5">
            {history.map((item) => {
              const selected = activeImage?.id === item.id;
              return (
                <div
                  key={item.id}
                  className={`bg-white border rounded-xl overflow-hidden flex flex-col transition-colors ${
                    selected ? 'border-[#1D4ED8]' : 'border-slate-200 hover:border-slate-300'
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => void handleSelectHistoryItem(item)}
                    className="aspect-square w-full checkerboard-bg p-3 flex items-center justify-center overflow-hidden cursor-pointer"
                  >
                    <img
                      src={item.previewDataUrl}
                      alt={item.prompt}
                      className="w-full h-full object-contain"
                    />
                  </button>
                  <div className="p-3.5 border-t border-slate-100 flex-1 flex flex-col justify-between gap-2">
                    <div>
                      <div className="flex items-center justify-between gap-2 text-[11px] text-slate-500">
                        <span className="font-semibold text-slate-800 truncate">
                          {item.stylePreset}
                        </span>
                        <span className="font-mono tabular-nums shrink-0">{item.aspectRatio}</span>
                      </div>
                      <p className="text-xs text-slate-600 line-clamp-2 mt-1">{item.prompt}</p>
                    </div>
                    <div className="flex items-center justify-between pt-2 border-t border-slate-100">
                      <button
                        type="button"
                        onClick={() => void handleSelectHistoryItem(item)}
                        className="text-xs font-semibold text-[#1D4ED8] hover:underline cursor-pointer"
                      >
                        Inspect
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleDeleteHistory(item)}
                        aria-label="Delete artwork from history"
                        className="p-1 text-slate-400 hover:text-[#DC2626] cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
}
