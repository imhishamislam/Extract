import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  ArrowRight,
  Check,
  ChevronDown,
  ChevronUp,
  Columns2,
  Download,
  Globe,
  History,
  Image as ImageIcon,
  Layers,
  Loader2,
  RotateCcw,
  Save,
  SlidersHorizontal,
  Sparkles,
  SplitSquareHorizontal,
  Upload,
} from 'lucide-react';
import { BeforeAfterSlider } from '../components/BeforeAfterSlider';
import { FileInfoPanel } from '../components/FileInfoPanel';
import {
  ASSETS,
  DEFAULT_EXTRACTION_SYSTEM_PROMPT,
  EXTRACTION_MODES,
  ExtractionModeId,
} from '../lib/constants';
import {
  VisionExtractGuide,
  applyWhiteKnockoutAndSharpen,
  downloadDataUrl,
  fileToDataUrl,
  isolateGarmentPrintCanvas,
  measureDataUrl,
  superResolveDtfPrint,
  urlToDataUrl,
} from '../lib/canvasEngine';
import { ImageFileInfo, inspectImageDataUrl } from '../lib/imageMetadata';
import {
  AUTOSAVE_INTERVAL_MS,
  EXTRACTOR_AUTOSAVE_KEY,
  ExtractorAutosaveDraft,
  clearAutosaveDraft,
  formatAutosaveTime,
  loadAutosaveDraft,
  saveAutosaveDraft,
} from '../lib/autosave';
import { runDtfExtraction } from '../lib/aiClient';
import { useArtwork } from '../context/ArtworkContext';
import { useAuth } from '../context/AuthContext';
import { useShortcuts } from '../context/ShortcutContext';
import { AppRoute } from '../hooks/useHashRouter';

interface ExtractorPageProps {
  onNavigate: (route: AppRoute, options?: { next?: AppRoute }) => void;
  onOpenProxySettings: () => void;
}

const EXTRACTION_STAGES = [
  'Analyzing garment silhouette & fabric weave',
  'Flattening perspective & isolating ink artwork',
  'Applying alpha knock-out & edge sharpening',
];

export function ExtractorPage({ onNavigate, onOpenProxySettings }: ExtractorPageProps) {
  const { extractorInput, clearExtractorTransfer, sendToTools, notify } = useArtwork();
  const { user } = useAuth();
  const { registerHandlers } = useShortcuts();

  const [sourceDataUrl, setSourceDataUrl] = useState<string>('');
  const [sourceName, setSourceName] = useState<string>('');
  const [sourceFileSize, setSourceFileSize] = useState<number | undefined>(undefined);
  const [sourceDims, setSourceDims] = useState<{ width: number; height: number } | null>(null);
  const [sourceFileInfo, setSourceFileInfo] = useState<ImageFileInfo | null>(null);
  const [isBuiltInSample, setIsBuiltInSample] = useState(false);

  const [mode, setMode] = useState<ExtractionModeId | null>(null);
  const [customInstructions, setCustomInstructions] = useState('');
  const [backgroundMode, setBackgroundMode] = useState<'transparent' | 'white'>('transparent');
  const [knockoutTolerance, setKnockoutTolerance] = useState(24);
  const [inkSharpness, setInkSharpness] = useState(true);
  const [systemPrompt, setSystemPrompt] = useState(DEFAULT_EXTRACTION_SYSTEM_PROMPT);
  const [promptExpanded, setPromptExpanded] = useState(false);

  const [recoverableDraft, setRecoverableDraft] = useState<ExtractorAutosaveDraft | null>(() =>
    loadAutosaveDraft<ExtractorAutosaveDraft>(EXTRACTOR_AUTOSAVE_KEY)
  );
  const [lastAutosavedAt, setLastAutosavedAt] = useState<number | null>(null);

  const [extracting, setExtracting] = useState(false);
  const [stageIndex, setStageIndex] = useState(0);
  const [rawExtractedUrl, setRawExtractedUrl] = useState<string>('');
  const [processedUrl, setProcessedUrl] = useState<string>('');
  const [outputDims, setOutputDims] = useState<{ width: number; height: number } | null>(null);
  const [extractNotice, setExtractNotice] = useState<string>('');
  const [extractSource, setExtractSource] = useState<
    'gemini' | 'gemini-vision' | 'proxy' | 'canvas' | null
  >(null);
  const [activeVisionGuide, setActiveVisionGuide] = useState<VisionExtractGuide | null>(null);
  const [superResRunning, setSuperResRunning] = useState(false);
  const [superResBaseUrl, setSuperResBaseUrl] = useState<string>('');
  const [superResMeta, setSuperResMeta] = useState<{
    scaleFactor: number;
    printWidthIn: number;
    printHeightIn: number;
  } | null>(null);

  const [viewMode, setViewMode] = useState<'slider' | 'side-by-side'>('slider');
  const [zoom, setZoom] = useState<1 | 2 | 4>(1);
  const [canvasBackdrop, setCanvasBackdrop] = useState<'checkerboard' | 'white' | 'dark'>(
    'checkerboard'
  );
  const [dragActive, setDragActive] = useState(false);

  const fileInputRef = useRef<HTMLInputElement>(null);
  const draftStateRef = useRef({
    sourceDataUrl,
    sourceName,
    sourceFileSize,
    isBuiltInSample,
    mode,
    customInstructions,
    backgroundMode,
    knockoutTolerance,
    inkSharpness,
    systemPrompt,
    hasPendingRecovery: Boolean(recoverableDraft),
  });

  draftStateRef.current = {
    sourceDataUrl,
    sourceName,
    sourceFileSize,
    isBuiltInSample,
    mode,
    customInstructions,
    backgroundMode,
    knockoutTolerance,
    inkSharpness,
    systemPrompt,
    hasPendingRecovery: Boolean(recoverableDraft),
  };

  // Inspect imported image metadata (dimensions, file size, color profile, 300 DPI size)
  useEffect(() => {
    if (!sourceDataUrl) {
      setSourceFileInfo(null);
      return;
    }
    let cancelled = false;
    void inspectImageDataUrl(sourceDataUrl, sourceName || 'garment-photo.png', sourceFileSize)
      .then((info) => {
        if (!cancelled) setSourceFileInfo(info);
      })
      .catch(() => {
        if (!cancelled) setSourceFileInfo(null);
      });
    return () => {
      cancelled = true;
    };
  }, [sourceDataUrl, sourceName, sourceFileSize]);

  const persistWorkspaceDraft = useCallback(
    (manual = false, skipStateUpdate = false) => {
      const s = draftStateRef.current;
      // Avoid overwriting a previously saved draft before the user restores or discards it
      if (!manual && s.hasPendingRecovery) return;

      const hasMeaningfulWork =
        Boolean(s.sourceDataUrl) ||
        s.customInstructions.trim().length > 0 ||
        s.systemPrompt !== DEFAULT_EXTRACTION_SYSTEM_PROMPT;

      if (!hasMeaningfulWork) {
        if (manual) {
          notify('Upload a garment photo or edit extraction settings before saving a draft.', 'info');
        }
        return;
      }

      const now = Date.now();
      const fullDraft: ExtractorAutosaveDraft = {
        savedAt: now,
        sourceDataUrl: s.sourceDataUrl,
        sourceName: s.sourceName,
        sourceFileSize: s.sourceFileSize,
        isBuiltInSample: s.isBuiltInSample,
        mode: s.mode,
        customInstructions: s.customInstructions,
        backgroundMode: s.backgroundMode,
        knockoutTolerance: s.knockoutTolerance,
        inkSharpness: s.inkSharpness,
        systemPrompt: s.systemPrompt,
      };
      const settingsOnlyFallback: ExtractorAutosaveDraft = {
        ...fullDraft,
        sourceDataUrl: '',
        sourceFileSize: undefined,
      };

      const result = saveAutosaveDraft(EXTRACTOR_AUTOSAVE_KEY, fullDraft, settingsOnlyFallback);
      if (skipStateUpdate) return;

      if (result.ok) {
        setLastAutosavedAt(result.savedAt);
        if (manual) {
          setRecoverableDraft(null);
          notify(
            result.trimmedImage
              ? 'Extractor settings saved (image exceeded browser LocalStorage quota).'
              : 'Extractor workspace draft saved to LocalStorage.',
            'success'
          );
        }
      } else if (manual) {
        notify('Could not save draft to LocalStorage.', 'warning');
      }
    },
    [notify]
  );

  // Persist workspace to LocalStorage every 30 seconds and when navigating away
  useEffect(() => {
    const intervalId = window.setInterval(() => {
      persistWorkspaceDraft(false);
    }, AUTOSAVE_INTERVAL_MS);

    const handleVisibilityChange = () => {
      if (document.visibilityState === 'hidden') {
        persistWorkspaceDraft(false);
      }
    };
    const handleBeforeUnload = () => {
      persistWorkspaceDraft(false, true);
    };

    document.addEventListener('visibilitychange', handleVisibilityChange);
    window.addEventListener('beforeunload', handleBeforeUnload);
    return () => {
      persistWorkspaceDraft(false, true);
      window.clearInterval(intervalId);
      document.removeEventListener('visibilitychange', handleVisibilityChange);
      window.removeEventListener('beforeunload', handleBeforeUnload);
    };
  }, [persistWorkspaceDraft]);

  const handleRestoreDraft = useCallback(() => {
    if (!recoverableDraft) return;
    setSourceDataUrl(recoverableDraft.sourceDataUrl || '');
    setSourceName(recoverableDraft.sourceName || '');
    setSourceFileSize(recoverableDraft.sourceFileSize);
    setIsBuiltInSample(Boolean(recoverableDraft.isBuiltInSample));
    setMode(recoverableDraft.mode ?? null);
    setCustomInstructions(recoverableDraft.customInstructions || '');
    setBackgroundMode(recoverableDraft.backgroundMode || 'transparent');
    setKnockoutTolerance(
      typeof recoverableDraft.knockoutTolerance === 'number'
        ? recoverableDraft.knockoutTolerance
        : 24
    );
    setInkSharpness(
      typeof recoverableDraft.inkSharpness === 'boolean' ? recoverableDraft.inkSharpness : true
    );
    setSystemPrompt(recoverableDraft.systemPrompt || DEFAULT_EXTRACTION_SYSTEM_PROMPT);
    setRawExtractedUrl('');
    setProcessedUrl('');
    setExtractNotice('');
    setExtractSource(null);
    setActiveVisionGuide(null);
    setSuperResBaseUrl('');
    setSuperResMeta(null);
    if (recoverableDraft.sourceDataUrl) {
      void measureDataUrl(recoverableDraft.sourceDataUrl)
        .then((dims) => setSourceDims(dims))
        .catch(() => setSourceDims(null));
    } else {
      setSourceDims(null);
    }
    setLastAutosavedAt(recoverableDraft.savedAt);
    setRecoverableDraft(null);
    notify('Restored autosaved Extractor workspace.', 'success');
  }, [recoverableDraft, notify]);

  const handleDiscardDraft = useCallback(() => {
    clearAutosaveDraft(EXTRACTOR_AUTOSAVE_KEY);
    setRecoverableDraft(null);
    notify('Discarded autosaved Extractor draft.', 'info');
  }, [notify]);

  // Accept incoming artwork handed off from AI Studio or Global Drop Zone
  useEffect(() => {
    if (!extractorInput) return;
    setSourceDataUrl(extractorInput.dataUrl);
    setSourceName(extractorInput.label);
    setSourceFileSize(extractorInput.fileSize);
    setIsBuiltInSample(false);
    setRecoverableDraft(null);
    setRawExtractedUrl('');
    setProcessedUrl('');
    setExtractNotice('');
    setExtractSource(null);
    setActiveVisionGuide(null);
    setSuperResBaseUrl('');
    setSuperResMeta(null);
    void measureDataUrl(extractorInput.dataUrl)
      .then((dims) => setSourceDims(dims))
      .catch(() => setSourceDims(null));
    clearExtractorTransfer();
    notify(`Loaded "${extractorInput.label}" into DTF Print Extractor.`, 'info');
  }, [extractorInput, clearExtractorTransfer, notify]);

  // Reset Super-Resolution cache when core extraction controls change so live edits stay accurate
  useEffect(() => {
    setSuperResBaseUrl('');
    setSuperResMeta(null);
  }, [knockoutTolerance, mode, inkSharpness]);

  // Real-time post-processing whenever tolerance, sharpness, Super-Resolution, or export background changes
  useEffect(() => {
    if (!rawExtractedUrl) return;
    let cancelled = false;
    const timer = setTimeout(async () => {
      try {
        if (superResBaseUrl) {
          const composed =
            backgroundMode === 'white'
              ? await applyWhiteKnockoutAndSharpen(superResBaseUrl, {
                  backgroundMode: 'white',
                  tolerance: 0,
                  sharpen: false,
                })
              : superResBaseUrl;
          if (!cancelled) {
            setProcessedUrl(composed);
            const dims = await measureDataUrl(composed);
            if (!cancelled) setOutputDims(dims);
          }
          return;
        }

        let baseUrl = rawExtractedUrl;
        if (
          !isBuiltInSample &&
          sourceDataUrl &&
          (extractSource === 'gemini-vision' || extractSource === 'canvas')
        ) {
          baseUrl = await isolateGarmentPrintCanvas(
            sourceDataUrl,
            mode,
            knockoutTolerance,
            activeVisionGuide ?? undefined
          );
        }
        const processed = await applyWhiteKnockoutAndSharpen(baseUrl, {
          backgroundMode,
          tolerance: knockoutTolerance,
          sharpen: inkSharpness,
        });
        if (!cancelled) {
          setProcessedUrl(processed);
          const dims = await measureDataUrl(processed);
          if (!cancelled) setOutputDims(dims);
        }
      } catch {
        if (!cancelled) setProcessedUrl(superResBaseUrl || rawExtractedUrl);
      }
    }, 85);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [
    rawExtractedUrl,
    superResBaseUrl,
    sourceDataUrl,
    mode,
    isBuiltInSample,
    extractSource,
    activeVisionGuide,
    backgroundMode,
    knockoutTolerance,
    inkSharpness,
  ]);

  const handleFile = useCallback(
    async (file: File) => {
      if (!file.type.startsWith('image/')) {
        notify('Please upload a PNG, JPG, or WebP garment photo.', 'error');
        return;
      }
      try {
        const dataUrl = await fileToDataUrl(file);
        const dims = await measureDataUrl(dataUrl);
        setSourceDataUrl(dataUrl);
        setSourceName(file.name);
        setSourceFileSize(file.size);
        setSourceDims(dims);
        setIsBuiltInSample(false);
        setRecoverableDraft(null);
        setRawExtractedUrl('');
        setProcessedUrl('');
        setExtractNotice('');
        setExtractSource(null);
        setActiveVisionGuide(null);
        setSuperResBaseUrl('');
        setSuperResMeta(null);
      } catch {
        notify('Could not read the selected image file.', 'error');
      }
    },
    [notify]
  );

  const handleLoadSample = async () => {
    try {
      const dataUrl = await urlToDataUrl(ASSETS.sampleGarment);
      const dims = await measureDataUrl(dataUrl);
      setSourceDataUrl(dataUrl);
      setSourceName('sample-koi-streetwear-tee.jpg');
      setSourceFileSize(undefined);
      setSourceDims(dims);
      setIsBuiltInSample(true);
      setRecoverableDraft(null);
      setRawExtractedUrl('');
      setProcessedUrl('');
      setExtractNotice('');
      setExtractSource(null);
      setActiveVisionGuide(null);
      setSuperResBaseUrl('');
      setSuperResMeta(null);
      notify('Sample garment photo loaded. Click Extract DTF Print to isolate artwork.', 'info');
    } catch {
      notify('Failed to load sample garment photo.', 'error');
    }
  };

  const handleExtract = async () => {
    if (!sourceDataUrl) {
      notify('Upload a garment photo or load the sample first.', 'warning');
      return;
    }
    if (mode === 'custom' && !customInstructions.trim()) {
      notify('Enter custom area instructions before extracting.', 'warning');
      return;
    }

    setExtracting(true);
    setStageIndex(0);
    setExtractNotice('');
    setSuperResBaseUrl('');
    setSuperResMeta(null);

    const t1 = setTimeout(() => setStageIndex(1), 650);
    const t2 = setTimeout(() => setStageIndex(2), 1450);

    try {
      const result = await runDtfExtraction({
        imageDataUrl: sourceDataUrl,
        mode,
        customInstructions,
        systemPrompt,
        backgroundMode,
        tolerance: knockoutTolerance,
        isBuiltInSample,
      });

      setStageIndex(2);
      setRawExtractedUrl(result.imageDataUrl);
      setExtractSource(result.source);
      setActiveVisionGuide(result.visionGuide ?? null);
      setExtractNotice(result.notice || '');

      if (result.visionGuide?.isDarkGarment) {
        setCanvasBackdrop('dark');
      }

      const finalImg = await applyWhiteKnockoutAndSharpen(result.imageDataUrl, {
        backgroundMode,
        tolerance: knockoutTolerance,
        sharpen: inkSharpness,
      });
      setProcessedUrl(finalImg);
      const dims = await measureDataUrl(finalImg);
      setOutputDims(dims);
      notify('DTF print extracted and ready for inspection.', 'success');
    } catch {
      notify('Extraction failed unexpectedly. Please try again.', 'error');
    } finally {
      clearTimeout(t1);
      clearTimeout(t2);
      setExtracting(false);
    }
  };

  const resolveLatestBaseUrl = useCallback(async () => {
    if (
      !isBuiltInSample &&
      sourceDataUrl &&
      (extractSource === 'gemini-vision' || extractSource === 'canvas')
    ) {
      return isolateGarmentPrintCanvas(
        sourceDataUrl,
        mode,
        knockoutTolerance,
        activeVisionGuide ?? undefined
      );
    }
    return rawExtractedUrl;
  }, [isBuiltInSample, sourceDataUrl, extractSource, mode, knockoutTolerance, activeVisionGuide, rawExtractedUrl]);

  const handleSuperResolution = useCallback(async () => {
    if (!rawExtractedUrl || superResRunning) return;
    setSuperResRunning(true);
    try {
      // Yield one frame so the loading state renders smoothly before Lanczos-3 filtering runs
      await new Promise<void>((resolve) => window.requestAnimationFrame(() => resolve()));
      const baseUrl = await resolveLatestBaseUrl();
      const transparentBase = await applyWhiteKnockoutAndSharpen(baseUrl, {
        backgroundMode: 'transparent',
        tolerance: knockoutTolerance,
        sharpen: false,
      });
      const result = await superResolveDtfPrint(transparentBase, {
        targetLongestSide: 3000,
        maxDimension: 3600,
        sharpenBlend: 0.72,
      });

      setSuperResBaseUrl(result.dataUrl);
      setSuperResMeta({
        scaleFactor: result.scaleFactor,
        printWidthIn: result.printWidthIn,
        printHeightIn: result.printHeightIn,
      });

      const finalOutput =
        backgroundMode === 'white'
          ? await applyWhiteKnockoutAndSharpen(result.dataUrl, {
              backgroundMode: 'white',
              tolerance: 0,
              sharpen: false,
            })
          : result.dataUrl;

      setProcessedUrl(finalOutput);
      setOutputDims({ width: result.width, height: result.height });
      notify(
        `Super-Resolution HD complete (${result.width} × ${result.height} px · ${result.printWidthIn}" × ${result.printHeightIn}" @ 300 DPI).`,
        'success'
      );
    } catch {
      notify('Super-Resolution processing failed. Please try again.', 'error');
    } finally {
      setSuperResRunning(false);
    }
  }, [rawExtractedUrl, superResRunning, resolveLatestBaseUrl, knockoutTolerance, backgroundMode, notify]);

  const handleResetSuperResolution = useCallback(() => {
    setSuperResBaseUrl('');
    setSuperResMeta(null);
    notify('Reverted to standard extraction resolution.', 'info');
  }, [notify]);

  const handleDownloadTransparent = useCallback(async () => {
    if (!rawExtractedUrl) return;
    const base = (sourceName || 'dtf-print').replace(/\.[^.]+$/, '');
    if (superResBaseUrl) {
      downloadDataUrl(superResBaseUrl, `${base}-dtf-300dpi-hd-transparent.png`);
      notify('300 DPI HD Transparent PNG downloaded.', 'success');
      return;
    }
    const baseUrl = await resolveLatestBaseUrl();
    const png = await applyWhiteKnockoutAndSharpen(baseUrl, {
      backgroundMode: 'transparent',
      tolerance: knockoutTolerance,
      sharpen: inkSharpness,
    });
    downloadDataUrl(png, `${base}-dtf-transparent.png`);
    notify('Transparent PNG downloaded.', 'success');
  }, [
    rawExtractedUrl,
    superResBaseUrl,
    resolveLatestBaseUrl,
    knockoutTolerance,
    inkSharpness,
    sourceName,
    notify,
  ]);

  const handleDownloadWhite = useCallback(async () => {
    if (!rawExtractedUrl) return;
    const base = (sourceName || 'dtf-print').replace(/\.[^.]+$/, '');
    if (superResBaseUrl) {
      const png = await applyWhiteKnockoutAndSharpen(superResBaseUrl, {
        backgroundMode: 'white',
        tolerance: 0,
        sharpen: false,
      });
      downloadDataUrl(png, `${base}-dtf-300dpi-hd-white.png`);
      notify('300 DPI HD Pure White (#FFFFFF) PNG downloaded.', 'success');
      return;
    }
    const baseUrl = await resolveLatestBaseUrl();
    const png = await applyWhiteKnockoutAndSharpen(baseUrl, {
      backgroundMode: 'white',
      tolerance: knockoutTolerance,
      sharpen: inkSharpness,
    });
    downloadDataUrl(png, `${base}-dtf-white.png`);
    notify('Pure White (#FFFFFF) PNG downloaded.', 'success');
  }, [
    rawExtractedUrl,
    superResBaseUrl,
    resolveLatestBaseUrl,
    knockoutTolerance,
    inkSharpness,
    sourceName,
    notify,
  ]);

  useEffect(() => {
    registerHandlers({
      saveLabel: rawExtractedUrl
        ? backgroundMode === 'transparent'
          ? 'Download extracted Transparent PNG'
          : 'Download extracted Pure White PNG'
        : 'Extract a print first to download',
      onSave: () => {
        if (!rawExtractedUrl) {
          notify('Run Extract DTF Print first before saving.', 'info');
          return;
        }
        if (backgroundMode === 'transparent') {
          void handleDownloadTransparent();
        } else {
          void handleDownloadWhite();
        }
      },
    });
    return () => registerHandlers({});
  }, [
    rawExtractedUrl,
    backgroundMode,
    handleDownloadTransparent,
    handleDownloadWhite,
    registerHandlers,
    notify,
  ]);

  const handleSendToPrintTools = () => {
    if (!processedUrl) return;
    sendToTools({
      dataUrl: processedUrl,
      label: sourceName ? `${sourceName.replace(/\.[^.]+$/, '')}-extracted.png` : 'extracted-dtf.png',
      width: outputDims?.width,
      height: outputDims?.height,
    });
    if (user) {
      onNavigate('tools');
    } else {
      onNavigate('login', { next: 'tools' });
    }
  };

  const backdropBgClass =
    canvasBackdrop === 'white'
      ? 'bg-white'
      : canvasBackdrop === 'dark'
        ? 'bg-[#0F172A]'
        : 'checkerboard-bg';

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-8 lg:py-10">
      {/* Page Header */}
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 pb-6 border-b border-slate-200 mb-6">
        <div>
          <div className="flex flex-wrap items-center gap-2 text-xs font-medium text-slate-500 mb-1.5">
            <span>Member Workspace</span>
            <span aria-hidden="true">·</span>
            <span>Garment-to-Print Isolation</span>
            <span aria-hidden="true">·</span>
            <span className="font-mono tabular-nums">
              {lastAutosavedAt
                ? `Autosaved ${formatAutosaveTime(lastAutosavedAt)}`
                : 'Autosaves every 30s'}
            </span>
          </div>
          <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-[#0F172A]">
            DTF Print Extractor
          </h1>
        </div>
        <div className="flex flex-wrap items-center gap-2.5">
          <button
            type="button"
            onClick={handleLoadSample}
            className="inline-flex items-center gap-2 px-3.5 py-2 text-sm font-medium text-slate-700 bg-white border border-slate-300 hover:border-slate-400 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <ImageIcon className="w-4 h-4 text-[#1D4ED8]" />
            Load Sample
          </button>
          <button
            type="button"
            onClick={() => persistWorkspaceDraft(true)}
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
        <div className="mb-6 bg-blue-50/70 border border-blue-200 rounded-xl px-4 py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-start gap-3 min-w-0">
            <History className="w-4 h-4 text-[#1D4ED8] shrink-0 mt-0.5" />
            <div className="text-xs text-slate-700 min-w-0">
              <p className="font-semibold text-[#0F172A]">
                Autosaved Extractor workspace found ({formatAutosaveTime(recoverableDraft.savedAt)})
              </p>
              <p className="text-slate-600 mt-0.5 truncate">
                {recoverableDraft.sourceName
                  ? `Includes "${recoverableDraft.sourceName}" and your prepress settings.`
                  : 'Includes your custom extraction mode, tolerance, and prompt settings.'}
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
        {/* Left Configuration Column */}
        <div className="lg:col-span-5 space-y-6">
          {/* Upload Dropzone */}
          <div className="bg-white border border-slate-200 rounded-xl p-5">
            <div className="flex items-center justify-between mb-3">
              <h2 className="text-sm font-bold text-slate-900">1. Garment Photo Input</h2>
              {sourceDims && (
                <span className="font-mono text-xs tabular-nums text-slate-500">
                  {sourceDims.width} × {sourceDims.height} px
                </span>
              )}
            </div>

            <div
              onDragOver={(e) => {
                e.preventDefault();
                setDragActive(true);
              }}
              onDragLeave={() => setDragActive(false)}
              onDrop={(e) => {
                e.preventDefault();
                setDragActive(false);
              }}
              onClick={() => fileInputRef.current?.click()}
              className={`border-2 border-dashed rounded-xl p-5 text-center transition-colors cursor-pointer ${
                dragActive
                  ? 'border-[#1D4ED8] bg-blue-50/60'
                  : 'border-slate-300 hover:border-[#1D4ED8] bg-[#FAFBFD]'
              }`}
            >
              <input
                ref={fileInputRef}
                type="file"
                accept="image/png,image/jpeg,image/webp"
                className="hidden"
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  if (f) void handleFile(f);
                  e.target.value = '';
                }}
              />

              {sourceDataUrl ? (
                <div className="flex items-center gap-4 text-left">
                  <img
                    src={sourceDataUrl}
                    alt="Uploaded garment preview"
                    className="w-16 h-16 rounded-lg object-cover border border-slate-200 shrink-0 bg-white"
                  />
                  <div className="min-w-0 flex-1">
                    <p className="text-sm font-semibold text-slate-900 truncate">{sourceName}</p>
                    <p className="text-xs text-slate-500 mt-0.5">
                      Click or drag another garment photo to replace
                    </p>
                  </div>
                </div>
              ) : (
                <div className="py-3">
                  <Upload className="w-6 h-6 text-[#1D4ED8] mx-auto mb-2.5" />
                  <p className="text-sm font-semibold text-slate-900">
                    Drop t-shirt, hoodie, shirt, or pants photo
                  </p>
                  <p className="text-xs text-slate-500 mt-1">
                    PNG, JPG, or WebP converted client-side to Base64
                  </p>
                </div>
              )}
            </div>
          </div>

          {/* File Info Side Panel (300 DPI Prepress Metadata) */}
          <FileInfoPanel
            info={sourceFileInfo}
            contextLabel="Garment Input · 300 DPI"
            emptyText="Upload a garment photo or load the sample to inspect original pixel dimensions, file size, color profile, and 300 DPI print readiness."
          />

          {/* 4 Optional Extraction Modes */}
          <div className="bg-white border border-slate-200 rounded-xl p-5">
            <div className="flex items-center justify-between gap-2 mb-1.5">
              <h2 className="text-sm font-bold text-slate-900">
                2. Extraction Mode{' '}
                <span className="font-normal text-slate-500">(Optional)</span>
              </h2>
              {mode ? (
                <button
                  type="button"
                  onClick={() => setMode(null)}
                  className="text-xs font-medium text-[#1D4ED8] hover:text-[#1E40AF] cursor-pointer"
                >
                  Clear (Auto)
                </button>
              ) : (
                <span className="text-xs font-medium text-slate-500">Auto Detect</span>
              )}
            </div>
            <p className="text-xs text-slate-500 mb-3">
              Leave unselected for automatic garment print detection, or pick a specific region.
            </p>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              {EXTRACTION_MODES.map((m) => {
                const selected = mode === m.id;
                return (
                  <button
                    key={m.id}
                    type="button"
                    aria-pressed={selected}
                    onClick={() => setMode((prev) => (prev === m.id ? null : m.id))}
                    className={`p-3 rounded-lg border text-left transition-colors cursor-pointer ${
                      selected
                        ? 'border-[#1D4ED8] bg-blue-50/70'
                        : 'border-slate-200 hover:border-slate-300 bg-white'
                    }`}
                  >
                    <p
                      className={`text-xs font-bold ${
                        selected ? 'text-[#1D4ED8]' : 'text-slate-900'
                      }`}
                    >
                      {m.label}
                    </p>
                    <p className="text-xs text-slate-500 mt-1 leading-snug">{m.shortDesc}</p>
                  </button>
                );
              })}
            </div>

            {mode === 'custom' && (
              <div className="mt-4 pt-4 border-t border-slate-100">
                <label
                  htmlFor="custom-area-input"
                  className="block text-xs font-semibold text-slate-800 mb-1.5"
                >
                  Custom Area Instructions
                </label>
                <input
                  id="custom-area-input"
                  type="text"
                  value={customInstructions}
                  onChange={(e) => setCustomInstructions(e.target.value)}
                  placeholder="e.g., Extract only the left pocket emblem and ignore back text"
                  className="w-full px-3.5 py-2 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:border-[#1D4ED8] focus:ring-2 focus:ring-[#1D4ED8]/15"
                />
              </div>
            )}
          </div>

          {/* Configurable Prepress Settings */}
          <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-5">
            <div className="flex items-center gap-2">
              <SlidersHorizontal className="w-4 h-4 text-[#1D4ED8]" />
              <h2 className="text-sm font-bold text-slate-900">3. Export &amp; Prepress Controls</h2>
            </div>

            {/* Export Background Toggle */}
            <div>
              <span className="block text-xs font-semibold text-slate-700 mb-2">
                Export Background
              </span>
              <div className="grid grid-cols-2 p-1 bg-slate-100 rounded-lg">
                <button
                  type="button"
                  onClick={() => setBackgroundMode('transparent')}
                  className={`py-2 text-xs font-semibold rounded-md transition-colors cursor-pointer whitespace-nowrap ${
                    backgroundMode === 'transparent'
                      ? 'bg-white text-slate-900 shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  Transparent PNG
                </button>
                <button
                  type="button"
                  onClick={() => setBackgroundMode('white')}
                  className={`py-2 text-xs font-semibold rounded-md transition-colors cursor-pointer whitespace-nowrap ${
                    backgroundMode === 'white'
                      ? 'bg-white text-slate-900 shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  Pure White #FFFFFF
                </button>
              </div>
            </div>

            {/* White Knock-out Tolerance Slider */}
            <div>
              <div className="flex items-center justify-between mb-1.5">
                <label htmlFor="tolerance-range" className="text-xs font-semibold text-slate-700">
                  Garment / White Knock-out Tolerance
                </label>
                <span className="font-mono text-xs tabular-nums font-semibold text-[#1D4ED8]">
                  {knockoutTolerance}%
                </span>
              </div>
              <input
                id="tolerance-range"
                type="range"
                min={0}
                max={80}
                value={knockoutTolerance}
                onChange={(e) => setKnockoutTolerance(Number(e.target.value))}
                className="w-full studio-range"
              />
              <div className="flex justify-between text-[11px] text-slate-400 mt-1">
                <span>Strict (#FFFFFF)</span>
                <span>Aggressive Edge Trim</span>
              </div>
            </div>

            {/* Ink Sharpness Enhance Toggle */}
            <div className="flex items-center justify-between pt-2 border-t border-slate-100">
              <div>
                <p className="text-xs font-semibold text-slate-800">Ink Sharpness Enhance</p>
                <p className="text-xs text-slate-500">
                  Applies unsharp-mask edge crisping to typography and outlines
                </p>
              </div>
              <button
                type="button"
                role="switch"
                aria-checked={inkSharpness}
                onClick={() => setInkSharpness((v) => !v)}
                className={`relative inline-flex h-6 w-11 shrink-0 rounded-full transition-colors cursor-pointer ${
                  inkSharpness ? 'bg-[#1D4ED8]' : 'bg-slate-300'
                }`}
              >
                <span
                  className={`inline-block h-5 w-5 transform rounded-full bg-white shadow-xs transition-transform mt-0.5 ${
                    inkSharpness ? 'translate-x-5.5' : 'translate-x-0.5'
                  }`}
                />
              </button>
            </div>

            {/* Inspectable / Editable System Prompt */}
            <div className="pt-2 border-t border-slate-100">
              <button
                type="button"
                onClick={() => setPromptExpanded((v) => !v)}
                className="w-full flex items-center justify-between text-xs font-semibold text-slate-700 hover:text-slate-900 cursor-pointer"
              >
                <span>System Extraction Prompt (Inspect / Edit)</span>
                {promptExpanded ? (
                  <ChevronUp className="w-4 h-4 text-slate-500" />
                ) : (
                  <ChevronDown className="w-4 h-4 text-slate-500" />
                )}
              </button>
              {promptExpanded && (
                <div className="mt-3 space-y-2">
                  <textarea
                    rows={6}
                    value={systemPrompt}
                    onChange={(e) => setSystemPrompt(e.target.value)}
                    className="w-full p-3 text-xs font-mono leading-relaxed bg-[#FAFBFD] border border-slate-300 rounded-lg focus:outline-none focus:border-[#1D4ED8]"
                  />
                  <div className="flex justify-end">
                    <button
                      type="button"
                      onClick={() => setSystemPrompt(DEFAULT_EXTRACTION_SYSTEM_PROMPT)}
                      className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-600 hover:text-slate-900 cursor-pointer"
                    >
                      <RotateCcw className="w-3.5 h-3.5" />
                      Reset Default Prompt
                    </button>
                  </div>
                </div>
              )}
            </div>

            {/* Primary Extract Action */}
            <button
              type="button"
              disabled={extracting || !sourceDataUrl}
              onClick={handleExtract}
              className="w-full py-3.5 px-5 text-sm font-semibold text-white bg-[#1D4ED8] hover:bg-[#1E40AF] disabled:opacity-50 rounded-lg transition-colors flex items-center justify-center gap-2 cursor-pointer"
            >
              {extracting ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" />
                  Extracting DTF Print...
                </>
              ) : (
                'Extract DTF Print'
              )}
            </button>
          </div>
        </div>

        {/* Right Inspection & Export Column */}
        <div className="lg:col-span-7 space-y-5">
          {/* Inspection Toolbar */}
          <div className="bg-white border border-slate-200 rounded-xl p-4 flex flex-wrap items-center justify-between gap-3">
            {/* View Mode Toggle */}
            <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg">
              <button
                type="button"
                onClick={() => setViewMode('slider')}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-md transition-colors whitespace-nowrap cursor-pointer ${
                  viewMode === 'slider'
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <SplitSquareHorizontal className="w-3.5 h-3.5" />
                Before / After
              </button>
              <button
                type="button"
                onClick={() => setViewMode('side-by-side')}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-md transition-colors whitespace-nowrap cursor-pointer ${
                  viewMode === 'side-by-side'
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <Columns2 className="w-3.5 h-3.5" />
                Side-by-Side
              </button>
            </div>

            {/* Zoom Selector */}
            <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg">
              {([1, 2, 4] as const).map((z) => (
                <button
                  key={z}
                  type="button"
                  onClick={() => setZoom(z)}
                  className={`px-2.5 py-1.5 text-xs font-mono font-semibold rounded-md transition-colors whitespace-nowrap cursor-pointer ${
                    zoom === z
                      ? 'bg-white text-[#1D4ED8] shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {z === 1 ? 'Fit' : `${z * 100}%`}
                </button>
              ))}
            </div>

            {/* Canvas Background Switcher */}
            <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg">
              {(
                [
                  { id: 'checkerboard', label: 'Alpha' },
                  { id: 'white', label: 'White' },
                  { id: 'dark', label: 'Dark' },
                ] as const
              ).map((bg) => (
                <button
                  key={bg.id}
                  type="button"
                  onClick={() => setCanvasBackdrop(bg.id)}
                  className={`px-2.5 py-1.5 text-xs font-semibold rounded-md transition-colors whitespace-nowrap cursor-pointer ${
                    canvasBackdrop === bg.id
                      ? 'bg-white text-slate-900 shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {bg.label}
                </button>
              ))}
            </div>
          </div>

          {/* Main Proofing Viewport */}
          <div className="bg-white border border-slate-200 rounded-xl p-5">
            {extracting ? (
              <div className="aspect-square max-h-[540px] mx-auto flex flex-col items-center justify-center p-8 text-center">
                <Loader2 className="w-9 h-9 text-[#1D4ED8] animate-spin mb-5" />
                <h3 className="text-lg font-bold text-slate-900 mb-5">
                  Isolating Press-Ready Artwork
                </h3>
                <div className="w-full max-w-sm space-y-3 text-left">
                  {EXTRACTION_STAGES.map((stage, i) => {
                    const done = i < stageIndex;
                    const active = i === stageIndex;
                    return (
                      <div
                        key={stage}
                        className={`flex items-center gap-3 px-3.5 py-2.5 rounded-lg border text-xs font-medium ${
                          active
                            ? 'border-[#1D4ED8] bg-blue-50/70 text-[#1E3A8A]'
                            : done
                              ? 'border-emerald-200 bg-emerald-50/60 text-emerald-800'
                              : 'border-slate-200 text-slate-400'
                        }`}
                      >
                        {done ? (
                          <Check className="w-4 h-4 text-emerald-600 shrink-0" />
                        ) : active ? (
                          <Loader2 className="w-4 h-4 text-[#1D4ED8] animate-spin shrink-0" />
                        ) : (
                          <span className="w-4 h-4 rounded-full border border-slate-300 shrink-0" />
                        )}
                        <span>{stage}</span>
                      </div>
                    );
                  })}
                </div>
              </div>
            ) : processedUrl && sourceDataUrl ? (
              <div className="space-y-4">
                {viewMode === 'slider' ? (
                  <BeforeAfterSlider
                    beforeSrc={sourceDataUrl}
                    afterSrc={processedUrl}
                    beforeLabel="Original Garment"
                    afterLabel={
                      backgroundMode === 'transparent' ? 'Transparent DTF PNG' : 'White #FFFFFF PNG'
                    }
                    backdrop={canvasBackdrop}
                    zoom={zoom}
                    aspectClassName="aspect-square max-h-[540px]"
                  />
                ) : (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <div className="space-y-1.5">
                      <p className="text-xs font-semibold text-slate-600">Original Garment</p>
                      <div className="aspect-square rounded-xl border border-slate-200 overflow-hidden bg-slate-100">
                        <img
                          src={sourceDataUrl}
                          alt="Original garment"
                          className="w-full h-full object-contain transition-transform duration-150"
                          style={{ transform: `scale(${zoom})` }}
                        />
                      </div>
                    </div>
                    <div className="space-y-1.5">
                      <p className="text-xs font-semibold text-[#1D4ED8]">Extracted DTF Print</p>
                      <div
                        className={`aspect-square rounded-xl border border-slate-200 overflow-hidden p-3 ${backdropBgClass}`}
                      >
                        <img
                          src={processedUrl}
                          alt="Extracted DTF print"
                          className="w-full h-full object-contain transition-transform duration-150"
                          style={{ transform: `scale(${zoom})` }}
                        />
                      </div>
                    </div>
                  </div>
                )}

                {extractNotice && (
                  <p
                    className={`text-xs rounded-lg px-3.5 py-2.5 border ${
                      extractSource === 'gemini-vision'
                        ? 'text-[#1E3A8A] bg-blue-50/70 border-blue-200'
                        : 'text-amber-800 bg-amber-50 border-amber-200'
                    }`}
                  >
                    {extractNotice}
                  </p>
                )}

                {/* Output Metadata, Super-Resolution & Download Actions */}
                <div className="pt-3 border-t border-slate-200 space-y-3.5">
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                    <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500">
                      {outputDims && (
                        <span className="font-mono tabular-nums font-semibold text-slate-800">
                          {outputDims.width} × {outputDims.height} px
                        </span>
                      )}
                      {superResMeta && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span className="font-mono tabular-nums font-semibold text-[#1D4ED8]">
                            {superResMeta.printWidthIn}&quot; × {superResMeta.printHeightIn}&quot; @ 300 DPI
                          </span>
                          <span aria-hidden="true">·</span>
                          <span className="text-slate-700 font-medium">
                            Lanczos-3 + HD Kernel ({superResMeta.scaleFactor}×)
                          </span>
                        </>
                      )}
                      <span aria-hidden="true">·</span>
                      <span>
                        Engine:{' '}
                        {extractSource === 'gemini'
                          ? 'Gemini Flash Image'
                          : extractSource === 'gemini-vision'
                            ? 'Free Gemini Vision'
                            : extractSource === 'proxy'
                              ? 'Cloudflare Worker Proxy'
                              : 'Canvas Isolator'}
                      </span>
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        disabled={superResRunning || Boolean(superResBaseUrl)}
                        onClick={handleSuperResolution}
                        className={`inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold rounded-lg transition-colors whitespace-nowrap cursor-pointer ${
                          superResBaseUrl
                            ? 'bg-emerald-50 text-emerald-800 border border-emerald-200 cursor-default'
                            : 'bg-[#0F172A] hover:bg-slate-800 text-white disabled:opacity-60'
                        }`}
                      >
                        {superResRunning ? (
                          <>
                            <Loader2 className="w-3.5 h-3.5 animate-spin" />
                            Running Lanczos-3 HD...
                          </>
                        ) : superResBaseUrl ? (
                          <>
                            <Check className="w-3.5 h-3.5 text-emerald-600" />
                            Super-Resolution 300 DPI Ready
                          </>
                        ) : (
                          <>
                            <Sparkles className="w-3.5 h-3.5 text-blue-300" />
                            Super-Resolution (300 DPI HD)
                          </>
                        )}
                      </button>

                      {superResBaseUrl && (
                        <button
                          type="button"
                          onClick={handleResetSuperResolution}
                          className="inline-flex items-center gap-1 px-2.5 py-2 text-xs font-medium text-slate-600 hover:text-slate-900 bg-white border border-slate-200 hover:border-slate-300 rounded-lg transition-colors whitespace-nowrap cursor-pointer"
                        >
                          <RotateCcw className="w-3.5 h-3.5" />
                          Reset 1×
                        </button>
                      )}
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center justify-end gap-2.5 pt-2 border-t border-slate-100">
                    <button
                      type="button"
                      onClick={handleDownloadTransparent}
                      className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold text-white bg-[#1D4ED8] hover:bg-[#1E40AF] rounded-lg transition-colors whitespace-nowrap cursor-pointer"
                    >
                      <Download className="w-3.5 h-3.5" />
                      {superResBaseUrl ? 'Transparent PNG (300 DPI)' : 'Transparent PNG'}
                    </button>
                    <button
                      type="button"
                      onClick={handleDownloadWhite}
                      className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold text-slate-800 bg-white border border-slate-300 hover:border-slate-400 rounded-lg transition-colors whitespace-nowrap cursor-pointer"
                    >
                      <Download className="w-3.5 h-3.5" />
                      {superResBaseUrl ? 'Pure White PNG (300 DPI)' : 'Pure White PNG'}
                    </button>
                    <button
                      type="button"
                      onClick={handleSendToPrintTools}
                      className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-[#DC2626] bg-red-50 hover:bg-red-100 rounded-lg transition-colors whitespace-nowrap cursor-pointer"
                    >
                      <Layers className="w-3.5 h-3.5" />
                      Print Tools
                      <ArrowRight className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              </div>
            ) : (
              <div className="aspect-square max-h-[500px] mx-auto flex flex-col items-center justify-center text-center p-8 border border-dashed border-slate-200 rounded-xl bg-[#FAFBFD]">
                {sourceDataUrl ? (
                  <>
                    <img
                      src={sourceDataUrl}
                      alt="Ready garment photo"
                      className="max-h-72 rounded-lg border border-slate-200 mb-5 object-contain bg-white"
                    />
                    <p className="text-sm font-semibold text-slate-900">
                      Garment ready for extraction
                    </p>
                    <p className="text-xs text-slate-500 mt-1 max-w-sm">
                      Click <strong className="text-slate-700">Extract DTF Print</strong> on the left
                      to isolate automatically, or optionally pick a specific extraction mode.
                    </p>
                  </>
                ) : (
                  <>
                    <div className="w-12 h-12 rounded-xl bg-blue-50 text-[#1D4ED8] flex items-center justify-center mb-4">
                      <SplitSquareHorizontal className="w-6 h-6" />
                    </div>
                    <h3 className="text-base font-bold text-slate-900 mb-1.5">
                      Inspection canvas waiting for garment input
                    </h3>
                    <p className="text-xs text-slate-500 max-w-sm mb-5 leading-relaxed">
                      Upload any apparel photograph on the left, or load our studio sample shirt to
                      test full DTF extraction, white knock-out tolerance, and 400% edge zoom.
                    </p>
                    <button
                      type="button"
                      onClick={handleLoadSample}
                      className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold text-white bg-[#1D4ED8] hover:bg-[#1E40AF] rounded-lg transition-colors cursor-pointer"
                    >
                      <ImageIcon className="w-3.5 h-3.5" />
                      Load Sample Garment
                    </button>
                  </>
                )}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
