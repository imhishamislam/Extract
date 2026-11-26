import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import JSZip from 'jszip';
import {
  AlertTriangle,
  Archive,
  CheckCircle2,
  Download,
  Droplet,
  Eraser,
  Grid2x2,
  Image as ImageIcon,
  Loader2,
  Maximize2,
  Plus,
  Redo2,
  RotateCcw,
  Shirt,
  Trash2,
  Undo2,
  Upload,
} from 'lucide-react';
import {
  APPAREL_SWATCHES,
  ASSETS,
  ApparelSwatch,
  GANG_SHEET_SIZES,
  GangSheetPreset,
} from '../lib/constants';
import {
  GangSheetLayoutResult,
  applyColorKnockout,
  computeGangSheetLayout,
  downloadDataUrl,
  fileToDataUrl,
  loadImage,
  measureDataUrl,
  renderGangSheetPng,
  stripDataUrlPrefix,
  upscaleCanvasImage,
  urlToDataUrl,
} from '../lib/canvasEngine';
import { useArtwork } from '../context/ArtworkContext';
import { useShortcuts } from '../context/ShortcutContext';

type ToolTab = 'bg-remover' | 'upscaler' | 'knockout' | 'mockup' | 'gang-sheet';

interface CanvasHistoryEntry {
  dataUrl: string;
  dims: { width: number; height: number };
  note: string;
}

interface QueuedGangSheet {
  id: string;
  jobName: string;
  artworkDataUrl: string;
  sheet: GangSheetPreset;
  marginIn: number;
  copies: number;
  layout: GangSheetLayoutResult;
}

const TOOL_TABS: Array<{ id: ToolTab; label: string; icon: React.ComponentType<{ className?: string }> }> = [
  { id: 'bg-remover', label: 'BG Remover', icon: Eraser },
  { id: 'upscaler', label: '2x / 4x Upscaler', icon: Maximize2 },
  { id: 'knockout', label: 'Color Knock-out', icon: Droplet },
  { id: 'mockup', label: 'Apparel Mockup', icon: Shirt },
  { id: 'gang-sheet', label: '300 DPI & Gang Sheet', icon: Grid2x2 },
];

export function ToolsPage() {
  const { toolsInput, clearToolsTransfer, notify } = useArtwork();
  const { registerHandlers } = useShortcuts();

  const [activeTab, setActiveTab] = useState<ToolTab>('bg-remover');
  const [originalUrl, setOriginalUrl] = useState('');
  const [activeUrl, setActiveUrl] = useState('');
  const [artName, setArtName] = useState('');
  const [dims, setDims] = useState<{ width: number; height: number } | null>(null);

  // Tool 1: Background Remover
  const [bgEngine, setBgEngine] = useState<'imgly' | 'canvas'>('imgly');
  const [bgProgress, setBgProgress] = useState<string>('');
  const [bgRunning, setBgRunning] = useState(false);
  const [bgCanvasTolerance, setBgCanvasTolerance] = useState(26);
  const [bgPreviewUrl, setBgPreviewUrl] = useState('');

  // Tool 2: 2x / 4x Upscaler
  const [upscaleFactor, setUpscaleFactor] = useState<2 | 4>(2);
  const [sharpenPct, setSharpenPct] = useState(65);
  const [upscaling, setUpscaling] = useState(false);
  const [upscaledResult, setUpscaledResult] = useState<{
    dataUrl: string;
    width: number;
    height: number;
  } | null>(null);

  // Tool 3: DTF Color Knock-out
  const [koTarget, setKoTarget] = useState<'white' | 'black'>('white');
  const [koTolerance, setKoTolerance] = useState(28);
  const [koFeather, setKoFeather] = useState(20);
  const [koBackdrop, setKoBackdrop] = useState<'checkerboard' | 'black-shirt'>('checkerboard');
  const [koPreviewUrl, setKoPreviewUrl] = useState('');

  // Tool 4: Live Apparel Mockup
  const [garmentType, setGarmentType] = useState<'tshirt' | 'hoodie'>('tshirt');
  const [swatch, setSwatch] = useState<ApparelSwatch>(APPAREL_SWATCHES[0]);
  const [printScale, setPrintScale] = useState(36);
  const [verticalPos, setVerticalPos] = useState(34);
  const mockupCanvasRef = useRef<HTMLCanvasElement>(null);

  // Tool 5: 300 DPI Checker & Gang Sheet Builder + Batch Queue
  const [selectedSheet, setSelectedSheet] = useState<GangSheetPreset>(GANG_SHEET_SIZES[0]);
  const [targetPrintWidthIn, setTargetPrintWidthIn] = useState(10);
  const [marginIn, setMarginIn] = useState(0.5);
  const [copies, setCopies] = useState(4);
  const [exportingSheet, setExportingSheet] = useState(false);
  const [batchJobLabel, setBatchJobLabel] = useState('');
  const [batchQueue, setBatchQueue] = useState<QueuedGangSheet[]>([]);
  const [exportingZip, setExportingZip] = useState(false);
  const [zipProgress, setZipProgress] = useState('');

  // Undo / Redo Canvas History Stack
  const [canvasHistory, setCanvasHistory] = useState<CanvasHistoryEntry[]>([]);
  const [historyIdx, setHistoryIdx] = useState(-1);

  const fileInputRef = useRef<HTMLInputElement>(null);

  const loadArtworkIntoBench = useCallback(
    async (dataUrl: string, label: string, resetHistory = true) => {
      const measured = await measureDataUrl(dataUrl);
      setOriginalUrl(dataUrl);
      setActiveUrl(dataUrl);
      setArtName(label);
      setDims(measured);
      setBgPreviewUrl('');
      setUpscaledResult(null);
      setKoPreviewUrl('');
      const naturalIn = Math.max(2, Math.min(12, Number((measured.width / 300).toFixed(1))));
      setTargetPrintWidthIn(naturalIn);
      if (resetHistory) {
        setCanvasHistory([{ dataUrl, dims: measured, note: 'original artwork' }]);
        setHistoryIdx(0);
      }
    },
    []
  );

  // Receive artwork handed off from Extractor or AI Studio
  useEffect(() => {
    if (!toolsInput) return;
    void loadArtworkIntoBench(toolsInput.dataUrl, toolsInput.label).then(() => {
      notify(`Loaded "${toolsInput.label}" into Print Tools.`, 'info');
    });
    clearToolsTransfer();
  }, [toolsInput, clearToolsTransfer, loadArtworkIntoBench, notify]);

  // Preload sample artwork on initial visit if bench is empty
  useEffect(() => {
    if (activeUrl || toolsInput) return;
    let cancelled = false;
    void urlToDataUrl(ASSETS.sampleExtracted)
      .then((dataUrl) => {
        if (!cancelled) {
          void loadArtworkIntoBench(dataUrl, 'sample-koi-dtf-print.png');
        }
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [activeUrl, toolsInput, loadArtworkIntoBench]);

  // Live Color Knock-out preview
  useEffect(() => {
    if (activeTab !== 'knockout' || !activeUrl) return;
    let cancelled = false;
    const t = setTimeout(async () => {
      try {
        const out = await applyColorKnockout(activeUrl, koTarget, koTolerance, koFeather);
        if (!cancelled) setKoPreviewUrl(out);
      } catch {
        // Ignore
      }
    }, 65);
    return () => {
      cancelled = true;
      clearTimeout(t);
    };
  }, [activeTab, activeUrl, koTarget, koTolerance, koFeather]);

  // Live Apparel Mockup canvas renderer
  useEffect(() => {
    if (activeTab !== 'mockup') return;
    const canvas = mockupCanvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    let cancelled = false;
    const drawMockup = async () => {
      const W = 720;
      const H = 760;
      canvas.width = W;
      canvas.height = H;

      // Studio light backdrop
      ctx.fillStyle = '#F1F5F9';
      ctx.fillRect(0, 0, W, H);

      // Subtle floor radial shadow
      const rad = ctx.createRadialGradient(W / 2, H * 0.52, 60, W / 2, H * 0.52, 340);
      rad.addColorStop(0, 'rgba(15, 23, 42, 0.14)');
      rad.addColorStop(1, 'rgba(15, 23, 42, 0)');
      ctx.fillStyle = rad;
      ctx.fillRect(0, 0, W, H);

      ctx.save();
      ctx.beginPath();

      if (garmentType === 'tshirt') {
        // Tailored heavyweight tee silhouette
        ctx.moveTo(285, 118);
        ctx.quadraticCurveTo(360, 152, 435, 118); // neckline
        ctx.lineTo(522, 146); // right shoulder
        ctx.lineTo(650, 260); // right sleeve outer
        ctx.lineTo(578, 355); // right sleeve cuff
        ctx.lineTo(528, 312); // right underarm
        ctx.lineTo(528, 668); // right torso
        ctx.quadraticCurveTo(360, 682, 192, 668); // bottom hem
        ctx.lineTo(192, 312); // left underarm
        ctx.lineTo(142, 355); // left sleeve cuff
        ctx.lineTo(70, 260); // left sleeve outer
        ctx.lineTo(198, 146); // left shoulder
        ctx.closePath();
      } else {
        // Pullover hoodie silhouette with hood & long sleeves
        ctx.moveTo(260, 138);
        ctx.bezierCurveTo(255, 58, 465, 58, 460, 138); // hood crown
        ctx.lineTo(536, 168); // right shoulder
        ctx.lineTo(648, 498); // right long sleeve outer
        ctx.lineTo(576, 514); // right wrist cuff
        ctx.lineTo(522, 316); // right underarm
        ctx.lineTo(522, 666); // right torso
        ctx.quadraticCurveTo(360, 680, 198, 666); // ribbed hem
        ctx.lineTo(198, 316); // left underarm
        ctx.lineTo(144, 514); // left wrist cuff
        ctx.lineTo(72, 498); // left long sleeve outer
        ctx.lineTo(184, 168); // left shoulder
        ctx.closePath();
      }

      // Garment base gradient fill
      const grad = ctx.createLinearGradient(120, 120, 600, 660);
      grad.addColorStop(0, swatch.hex);
      grad.addColorStop(1, swatch.shadeHex);
      ctx.fillStyle = grad;
      ctx.fill();
      ctx.lineWidth = 2;
      ctx.strokeStyle = swatch.isDark ? 'rgba(255,255,255,0.12)' : 'rgba(15,23,42,0.18)';
      ctx.stroke();

      // Clip interior details + artwork
      ctx.clip();

      // Subtle vertical fabric drape shading
      const foldGrad = ctx.createLinearGradient(180, 0, 540, 0);
      foldGrad.addColorStop(0, 'rgba(0,0,0,0.14)');
      foldGrad.addColorStop(0.25, 'rgba(255,255,255,0.06)');
      foldGrad.addColorStop(0.5, 'rgba(0,0,0,0.02)');
      foldGrad.addColorStop(0.75, 'rgba(255,255,255,0.05)');
      foldGrad.addColorStop(1, 'rgba(0,0,0,0.16)');
      ctx.fillStyle = foldGrad;
      ctx.fillRect(0, 0, W, H);

      // Collar / Hood inner detail & kangaroo pocket for hoodie
      if (garmentType === 'tshirt') {
        ctx.beginPath();
        ctx.moveTo(278, 114);
        ctx.quadraticCurveTo(360, 168, 442, 114);
        ctx.lineWidth = 14;
        ctx.strokeStyle = swatch.shadeHex;
        ctx.stroke();
      } else {
        // Hood inner shadow + drawstrings
        ctx.beginPath();
        ctx.moveTo(286, 134);
        ctx.quadraticCurveTo(360, 185, 434, 134);
        ctx.lineWidth = 12;
        ctx.strokeStyle = 'rgba(0,0,0,0.28)';
        ctx.stroke();

        ctx.strokeStyle = swatch.isDark ? 'rgba(255,255,255,0.55)' : 'rgba(15,23,42,0.45)';
        ctx.lineWidth = 3.5;
        ctx.beginPath();
        ctx.moveTo(334, 158);
        ctx.lineTo(330, 240);
        ctx.moveTo(386, 158);
        ctx.lineTo(390, 240);
        ctx.stroke();

        // Kangaroo pocket outline
        ctx.beginPath();
        ctx.moveTo(255, 505);
        ctx.lineTo(465, 505);
        ctx.lineTo(485, 622);
        ctx.lineTo(235, 622);
        ctx.closePath();
        ctx.fillStyle = 'rgba(0,0,0,0.08)';
        ctx.fill();
        ctx.lineWidth = 1.5;
        ctx.strokeStyle = swatch.isDark ? 'rgba(255,255,255,0.12)' : 'rgba(15,23,42,0.12)';
        ctx.stroke();
      }

      // Draw active print artwork positioned on chest
      if (activeUrl) {
        try {
          const artImg = await loadImage(activeUrl);
          if (cancelled) return;
          const targetW = (printScale / 100) * 480;
          const aspect = artImg.height / Math.max(1, artImg.width);
          const targetH = targetW * aspect;
          const drawX = (W - targetW) / 2;
          const drawY = (verticalPos / 100) * H - targetH / 2 + 65;

          ctx.save();
          ctx.globalAlpha = 0.96;
          ctx.drawImage(artImg, drawX, drawY, targetW, targetH);
          ctx.restore();
        } catch {
          // Artwork failed to load
        }
      }

      ctx.restore();
    };

    void drawMockup();
    return () => {
      cancelled = true;
    };
  }, [activeTab, activeUrl, garmentType, swatch, printScale, verticalPos]);

  const handleUploadNew = async (file: File) => {
    if (!file.type.startsWith('image/')) {
      notify('Please select a PNG, JPG, or WebP artwork file.', 'error');
      return;
    }
    try {
      const dataUrl = await fileToDataUrl(file);
      await loadArtworkIntoBench(dataUrl, file.name);
      notify(`Loaded "${file.name}" into Print Lab.`, 'success');
    } catch {
      notify('Could not read the selected file.', 'error');
    }
  };

  const handleRunBgRemoval = async () => {
    if (!activeUrl) return;
    setBgRunning(true);
    setBgProgress('');

    if (bgEngine === 'canvas') {
      try {
        const out = await applyColorKnockout(activeUrl, 'white', bgCanvasTolerance, 16);
        setBgPreviewUrl(out);
        notify('Canvas white-to-alpha background removal complete.', 'success');
      } catch {
        notify('Canvas background removal failed.', 'error');
      } finally {
        setBgRunning(false);
      }
      return;
    }

    try {
      setBgProgress('Loading @imgly WebGPU/WASM segmentation model...');
      const { removeBackground } = await import('@imgly/background-removal');
      const resultBlob = await removeBackground(activeUrl, {
        model: 'isnet_fp16',
        progress: (key: string, current: number, total: number) => {
          if (total > 0) {
            const pct = Math.min(100, Math.round((current / total) * 100));
            setBgProgress(`Loading ${key.split('/').pop() || 'model'} (${pct}%)...`);
          }
        },
        output: { format: 'image/png', quality: 1 },
      });

      const reader = new FileReader();
      const dataUrl = await new Promise<string>((resolve, reject) => {
        reader.onload = () => resolve(String(reader.result));
        reader.onerror = () => reject(new Error('Blob read failed'));
        reader.readAsDataURL(resultBlob);
      });
      setBgPreviewUrl(dataUrl);
      setBgProgress('');
      notify('Transparent background extracted via @imgly neural engine.', 'success');
    } catch {
      // Automatic fallback to HTML5 Canvas white-to-alpha
      setBgProgress('WebGPU/WASM unavailable — applying HTML5 Canvas white-to-alpha fallback...');
      const fallback = await applyColorKnockout(activeUrl, 'white', bgCanvasTolerance, 16);
      setBgPreviewUrl(fallback);
      setBgProgress('');
      notify('Completed using HTML5 Canvas white-to-alpha fallback.', 'warning');
    } finally {
      setBgRunning(false);
    }
  };

  const handleRunUpscale = async () => {
    if (!activeUrl) return;
    setUpscaling(true);
    try {
      const res = await upscaleCanvasImage(activeUrl, upscaleFactor, sharpenPct / 100);
      setUpscaledResult(res);
      notify(`Upscaled to ${res.width} × ${res.height} px with unsharp ink sharpening.`, 'success');
    } catch {
      notify('Upscaling failed. Try a smaller input image.', 'error');
    } finally {
      setUpscaling(false);
    }
  };

  const applyProcessedToWorkspace = useCallback(
    async (newDataUrl: string, labelNote: string) => {
      const measured = await measureDataUrl(newDataUrl);
      setActiveUrl(newDataUrl);
      setDims(measured);
      setCanvasHistory((prev) => {
        const sliced = prev.slice(0, historyIdx + 1);
        const next = [...sliced, { dataUrl: newDataUrl, dims: measured, note: labelNote }].slice(-15);
        setHistoryIdx(next.length - 1);
        return next;
      });
      notify(`Applied ${labelNote} to active workspace artwork.`, 'success');
    },
    [historyIdx, notify]
  );

  const canUndo = historyIdx > 0;
  const canRedo = historyIdx >= 0 && historyIdx < canvasHistory.length - 1;

  const handleUndo = useCallback(() => {
    if (historyIdx <= 0) {
      notify('Nothing left to undo on the canvas.', 'info');
      return;
    }
    const prevEntry = canvasHistory[historyIdx - 1];
    const undoneEntry = canvasHistory[historyIdx];
    if (!prevEntry) return;
    setHistoryIdx(historyIdx - 1);
    setActiveUrl(prevEntry.dataUrl);
    setDims(prevEntry.dims);
    setBgPreviewUrl('');
    setUpscaledResult(null);
    notify(`Undid ${undoneEntry?.note || 'canvas change'}.`, 'info');
  }, [canvasHistory, historyIdx, notify]);

  const handleRedo = useCallback(() => {
    if (historyIdx < 0 || historyIdx >= canvasHistory.length - 1) return;
    const nextEntry = canvasHistory[historyIdx + 1];
    if (!nextEntry) return;
    setHistoryIdx(historyIdx + 1);
    setActiveUrl(nextEntry.dataUrl);
    setDims(nextEntry.dims);
    setBgPreviewUrl('');
    setUpscaledResult(null);
    notify(`Redid ${nextEntry.note}.`, 'info');
  }, [canvasHistory, historyIdx, notify]);

  // Gang sheet layout computation
  const gangLayout = useMemo(() => {
    return computeGangSheetLayout({
      sheetWidthIn: selectedSheet.widthIn,
      sheetHeightIn: selectedSheet.heightIn,
      artWidthPx: dims?.width || 1024,
      artHeightPx: dims?.height || 1024,
      targetArtWidthIn: targetPrintWidthIn,
      marginIn,
      desiredCopies: copies,
    });
  }, [selectedSheet, dims, targetPrintWidthIn, marginIn, copies]);

  const effectiveDpi = useMemo(() => {
    if (!dims || targetPrintWidthIn <= 0) return 300;
    return Math.round(dims.width / targetPrintWidthIn);
  }, [dims, targetPrintWidthIn]);

  const naturalWidthIn = dims ? dims.width / 300 : 0;
  const naturalHeightIn = dims ? dims.height / 300 : 0;

  const handleDownloadGangSheet = useCallback(async () => {
    if (!activeUrl) return;
    setExportingSheet(true);
    try {
      const png = await renderGangSheetPng({
        artworkDataUrl: activeUrl,
        sheetWidthIn: selectedSheet.widthIn,
        sheetHeightIn: selectedSheet.heightIn,
        layout: gangLayout,
        dpi: 300,
      });
      downloadDataUrl(
        png,
        `inkextract-gang-sheet-${selectedSheet.id}-${gangLayout.placedCount}x.png`
      );
      notify(
        `Exported ${selectedSheet.label} transparent gang sheet (${gangLayout.placedCount} copies).`,
        'success'
      );
    } catch {
      notify('Failed to render gang sheet PNG.', 'error');
    } finally {
      setExportingSheet(false);
    }
  }, [activeUrl, selectedSheet, gangLayout, notify]);

  const handleAddToBatchQueue = () => {
    if (!activeUrl) {
      notify('Load artwork before queueing a gang sheet.', 'warning');
      return;
    }
    const baseName = (batchJobLabel.trim() || artName || 'dtf-sheet')
      .replace(/\.[^.]+$/, '')
      .slice(0, 48);
    const queued: QueuedGangSheet = {
      id: `q_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      jobName: baseName,
      artworkDataUrl: activeUrl,
      sheet: selectedSheet,
      marginIn,
      copies: gangLayout.placedCount,
      layout: { ...gangLayout, rects: [...gangLayout.rects] },
    };
    setBatchQueue((prev) => [...prev, queued]);
    setBatchJobLabel('');
    notify(
      `Queued "${baseName}" (${selectedSheet.label}, ${gangLayout.placedCount} copies) for ZIP export.`,
      'success'
    );
  };

  const handleExportBatchZip = useCallback(async () => {
    if (batchQueue.length === 0) {
      notify('Add at least one gang sheet configuration to the batch queue first.', 'warning');
      return;
    }
    setExportingZip(true);
    setZipProgress(`Preparing ${batchQueue.length} gang sheets...`);

    try {
      const zip = new JSZip();
      const manifestLines: string[] = [
        'InkExtract — DTF Gang Sheet Batch Export Manifest',
        `Generated: ${new Date().toISOString()}`,
        `Total Sheets: ${batchQueue.length}`,
        '',
      ];

      for (let i = 0; i < batchQueue.length; i++) {
        const item = batchQueue[i];
        setZipProgress(`Rendering sheet ${i + 1} of ${batchQueue.length} (${item.sheet.label})...`);
        const pngDataUrl = await renderGangSheetPng({
          artworkDataUrl: item.artworkDataUrl,
          sheetWidthIn: item.sheet.widthIn,
          sheetHeightIn: item.sheet.heightIn,
          layout: item.layout,
          dpi: 300,
        });
        const { base64 } = stripDataUrlPrefix(pngDataUrl);
        const safeSlug =
          item.jobName
            .toLowerCase()
            .replace(/[^a-z0-9]+/g, '-')
            .replace(/^-|-$/g, '') || 'gang-sheet';
        const filename = `${String(i + 1).padStart(2, '0')}-${safeSlug}-${item.sheet.id}-${item.copies}x.png`;
        zip.file(filename, base64, { base64: true });
        manifestLines.push(
          `${String(i + 1).padStart(2, '0')}. ${filename} | Sheet: ${item.sheet.label} | Copies: ${item.copies} (${item.layout.artWidthIn.toFixed(1)}" × ${item.layout.artHeightIn.toFixed(1)}") | Margin: ${item.marginIn.toFixed(2)}" | Utilization: ${item.layout.utilizationPct}%`
        );
      }

      zip.file('batch-manifest.txt', manifestLines.join('\n'));
      setZipProgress('Compressing ZIP archive...');
      const blob = await zip.generateAsync({ type: 'blob', compression: 'DEFLATE' });
      const blobUrl = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = blobUrl;
      link.download = `inkextract-gang-sheets-batch-${batchQueue.length}x.zip`;
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      setTimeout(() => URL.revokeObjectURL(blobUrl), 3000);
      notify(`Downloaded batch ZIP containing ${batchQueue.length} gang sheet PNGs.`, 'success');
    } catch {
      notify('Batch ZIP export failed. Try exporting fewer large rolls at once.', 'error');
    } finally {
      setExportingZip(false);
      setZipProgress('');
    }
  }, [batchQueue, notify]);

  // Context-aware Ctrl+S export handler across all 5 Print Lab tabs
  const handleQuickSave = useCallback(() => {
    if (activeTab === 'bg-remover') {
      const target = bgPreviewUrl || activeUrl;
      if (!target) return;
      downloadDataUrl(target, 'inkextract-transparent-cutout.png');
      notify('Downloaded transparent cutout PNG (Ctrl+S).', 'success');
    } else if (activeTab === 'upscaler') {
      const target = upscaledResult?.dataUrl || activeUrl;
      if (!target) return;
      downloadDataUrl(target, `inkextract-upscaled-${upscaleFactor}x-300dpi.png`);
      notify('Downloaded upscaled 300 DPI PNG (Ctrl+S).', 'success');
    } else if (activeTab === 'knockout') {
      const target = koPreviewUrl || activeUrl;
      if (!target) return;
      downloadDataUrl(target, `inkextract-knockout-${koTarget}.png`);
      notify('Downloaded color knock-out PNG (Ctrl+S).', 'success');
    } else if (activeTab === 'mockup') {
      const canvas = mockupCanvasRef.current;
      if (!canvas) return;
      downloadDataUrl(
        canvas.toDataURL('image/png'),
        `inkextract-mockup-${garmentType}-${swatch.id}.png`
      );
      notify('Exported apparel mockup PNG (Ctrl+S).', 'success');
    } else {
      void handleDownloadGangSheet();
    }
  }, [
    activeTab,
    bgPreviewUrl,
    activeUrl,
    upscaledResult,
    upscaleFactor,
    koPreviewUrl,
    koTarget,
    garmentType,
    swatch.id,
    handleDownloadGangSheet,
    notify,
  ]);

  // Register global keyboard shortcuts while Print Tools is mounted
  useEffect(() => {
    const saveDescriptions: Record<ToolTab, string> = {
      'bg-remover': 'Download transparent cutout PNG',
      upscaler: `Download ${upscaleFactor}× upscaled 300 DPI PNG`,
      knockout: `Download ${koTarget} knock-out PNG`,
      mockup: 'Export live apparel mockup PNG',
      'gang-sheet': 'Download active transparent gang sheet PNG',
    };

    registerHandlers({
      saveLabel: saveDescriptions[activeTab],
      onSave: handleQuickSave,
      undoLabel: canUndo
        ? `Undo ${canvasHistory[historyIdx]?.note || 'last edit'}`
        : 'No canvas edits to undo yet',
      canUndo,
      onUndo: handleUndo,
      redoLabel: canRedo
        ? `Redo ${canvasHistory[historyIdx + 1]?.note || 'edit'}`
        : 'Nothing to redo',
      canRedo,
      onRedo: handleRedo,
      extraHints: [{ keys: 'Alt + 1–5', description: 'Switch between the 5 Print Lab tools' }],
    });
    return () => registerHandlers({});
  }, [
    activeTab,
    upscaleFactor,
    koTarget,
    canUndo,
    canRedo,
    canvasHistory,
    historyIdx,
    handleQuickSave,
    handleUndo,
    handleRedo,
    registerHandlers,
  ]);

  // Alt + 1..5 tab switching inside Print Lab
  useEffect(() => {
    const onAltTab = (e: KeyboardEvent) => {
      if (!e.altKey || e.ctrlKey || e.metaKey) return;
      const idx = Number(e.key) - 1;
      if (idx >= 0 && idx < TOOL_TABS.length) {
        e.preventDefault();
        setActiveTab(TOOL_TABS[idx].id);
      }
    };
    window.addEventListener('keydown', onAltTab);
    return () => window.removeEventListener('keydown', onAltTab);
  }, []);

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-8 lg:py-10 space-y-6">
      {/* Page Header & Active Artwork Bar */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 pb-6 border-b border-slate-200">
        <div>
          <div className="flex items-center gap-2 text-xs font-medium text-slate-500 mb-1.5">
            <span>Member Print Lab</span>
            <span aria-hidden="true">·</span>
            <span>100% Client-Side Processing</span>
          </div>
          <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-[#0F172A]">
            DTF Print Tools &amp; Gang Sheet Lab
          </h1>
        </div>

        {/* Shared Active Artwork Controls */}
        <div className="flex flex-wrap items-center gap-3 bg-white border border-slate-200 rounded-xl px-4 py-2.5">
          <input
            ref={fileInputRef}
            type="file"
            accept="image/png,image/jpeg,image/webp"
            className="hidden"
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (f) void handleUploadNew(f);
              e.target.value = '';
            }}
          />
          {activeUrl && (
            <img
              src={activeUrl}
              alt="Active artwork thumbnail"
              className="w-10 h-10 rounded-md border border-slate-200 checkerboard-bg object-contain shrink-0"
            />
          )}
          <div className="min-w-0 mr-2">
            <p className="text-xs font-semibold text-slate-900 truncate max-w-[170px]">
              {artName || 'No artwork loaded'}
            </p>
            {dims && (
              <p className="font-mono text-[11px] tabular-nums text-slate-500">
                {dims.width} × {dims.height} px
              </p>
            )}
          </div>
          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-[#1D4ED8] hover:bg-[#1E40AF] rounded-lg transition-colors whitespace-nowrap cursor-pointer"
          >
            <Upload className="w-3.5 h-3.5" />
            Upload Artwork
          </button>

          {/* Undo / Redo Canvas History Controls */}
          <div className="flex items-center gap-1 pl-2 border-l border-slate-200">
            <button
              type="button"
              disabled={!canUndo}
              onClick={handleUndo}
              title="Undo canvas edit (Ctrl+Z)"
              aria-label="Undo canvas edit"
              className="p-1.5 text-slate-600 hover:text-slate-900 hover:bg-slate-100 disabled:opacity-35 disabled:cursor-not-allowed rounded-lg transition-colors cursor-pointer"
            >
              <Undo2 className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              disabled={!canRedo}
              onClick={handleRedo}
              title="Redo canvas edit (Ctrl+Shift+Z)"
              aria-label="Redo canvas edit"
              className="p-1.5 text-slate-600 hover:text-slate-900 hover:bg-slate-100 disabled:opacity-35 disabled:cursor-not-allowed rounded-lg transition-colors cursor-pointer"
            >
              <Redo2 className="w-3.5 h-3.5" />
            </button>
          </div>

          {originalUrl && activeUrl !== originalUrl && (
            <button
              type="button"
              onClick={() => void applyProcessedToWorkspace(originalUrl, 'reset to original')}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-slate-600 hover:text-slate-900 hover:bg-slate-100 rounded-lg transition-colors whitespace-nowrap cursor-pointer"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              Reset
            </button>
          )}
        </div>
      </div>

      {/* 5-Tool Segmented Bar */}
      <div className="flex items-center gap-1.5 p-1.5 bg-slate-100 rounded-xl overflow-x-auto">
        {TOOL_TABS.map((t) => {
          const Icon = t.icon;
          const active = activeTab === t.id;
          return (
            <button
              key={t.id}
              type="button"
              onClick={() => setActiveTab(t.id)}
              className={`inline-flex items-center gap-2 px-4 py-2.5 text-xs sm:text-sm font-semibold rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                active
                  ? 'bg-white text-[#1D4ED8] shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <Icon className="w-4 h-4" />
              <span>{t.label}</span>
            </button>
          );
        })}
      </div>

      {/* TOOL 1: CLIENT-SIDE TRANSPARENT BACKGROUND REMOVER */}
      {activeTab === 'bg-remover' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
          <div className="lg:col-span-4 bg-white border border-slate-200 rounded-xl p-6 space-y-5">
            <div>
              <h2 className="text-base font-bold text-slate-900">Transparent Background Remover</h2>
              <p className="text-xs text-slate-600 mt-1 leading-relaxed">
                Uses <span className="font-mono">@imgly/background-removal</span> (WebGPU/WASM) in
                your browser with an instant HTML5 Canvas white-to-alpha fallback.
              </p>
            </div>

            <div>
              <span className="block text-xs font-semibold text-slate-800 mb-2">
                Processing Engine
              </span>
              <div className="grid grid-cols-2 p-1 bg-slate-100 rounded-lg">
                <button
                  type="button"
                  onClick={() => setBgEngine('imgly')}
                  className={`py-2 text-xs font-semibold rounded-md cursor-pointer ${
                    bgEngine === 'imgly'
                      ? 'bg-white text-slate-900 shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  @imgly Neural
                </button>
                <button
                  type="button"
                  onClick={() => setBgEngine('canvas')}
                  className={`py-2 text-xs font-semibold rounded-md cursor-pointer ${
                    bgEngine === 'canvas'
                      ? 'bg-white text-slate-900 shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  Canvas Fallback
                </button>
              </div>
            </div>

            <div>
              <div className="flex items-center justify-between mb-1.5">
                <label htmlFor="bg-tol" className="text-xs font-semibold text-slate-700">
                  Fallback White-to-Alpha Tolerance
                </label>
                <span className="font-mono text-xs tabular-nums font-semibold text-[#1D4ED8]">
                  {bgCanvasTolerance}%
                </span>
              </div>
              <input
                id="bg-tol"
                type="range"
                min={5}
                max={80}
                value={bgCanvasTolerance}
                onChange={(e) => setBgCanvasTolerance(Number(e.target.value))}
                className="w-full studio-range"
              />
            </div>

            <button
              type="button"
              disabled={bgRunning || !activeUrl}
              onClick={handleRunBgRemoval}
              className="w-full py-3 px-4 text-sm font-semibold text-white bg-[#1D4ED8] hover:bg-[#1E40AF] disabled:opacity-50 rounded-lg transition-colors flex items-center justify-center gap-2 cursor-pointer"
            >
              {bgRunning ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" />
                  Removing Background...
                </>
              ) : (
                'Remove Background'
              )}
            </button>

            {bgProgress && (
              <p className="text-xs text-[#1D4ED8] bg-blue-50 border border-blue-200 rounded-lg px-3 py-2 font-mono">
                {bgProgress}
              </p>
            )}
          </div>

          <div className="lg:col-span-8 bg-white border border-slate-200 rounded-xl p-6 space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <p className="text-xs font-semibold text-slate-600 mb-2">Active Input</p>
                <div className="aspect-square rounded-xl border border-slate-200 checkerboard-bg p-4 flex items-center justify-center">
                  {activeUrl ? (
                    <img src={activeUrl} alt="Input artwork" className="w-full h-full object-contain" />
                  ) : (
                    <ImageIcon className="w-8 h-8 text-slate-400" />
                  )}
                </div>
              </div>
              <div>
                <p className="text-xs font-semibold text-[#1D4ED8] mb-2">Transparent Result</p>
                <div className="aspect-square rounded-xl border border-slate-200 checkerboard-bg p-4 flex items-center justify-center">
                  {bgPreviewUrl ? (
                    <img
                      src={bgPreviewUrl}
                      alt="Transparent background result"
                      className="w-full h-full object-contain"
                    />
                  ) : (
                    <span className="text-xs text-slate-500 text-center px-4">
                      Click Remove Background to process alpha transparency
                    </span>
                  )}
                </div>
              </div>
            </div>

            {bgPreviewUrl && (
              <div className="pt-3 border-t border-slate-200 flex flex-wrap justify-end gap-2.5">
                <button
                  type="button"
                  onClick={() => void applyProcessedToWorkspace(bgPreviewUrl, 'transparent cutout')}
                  className="px-4 py-2 text-xs font-semibold text-slate-800 bg-white border border-slate-300 hover:border-slate-400 rounded-lg cursor-pointer"
                >
                  Apply to Active Artwork
                </button>
                <button
                  type="button"
                  onClick={() => downloadDataUrl(bgPreviewUrl, 'inkextract-transparent-cutout.png')}
                  className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-[#1D4ED8] hover:bg-[#1E40AF] rounded-lg cursor-pointer"
                >
                  <Download className="w-3.5 h-3.5" />
                  Download Transparent PNG
                </button>
              </div>
            )}
          </div>
        </div>
      )}

      {/* TOOL 2: 2X / 4X PRINT UPSCALER */}
      {activeTab === 'upscaler' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
          <div className="lg:col-span-4 bg-white border border-slate-200 rounded-xl p-6 space-y-5">
            <div>
              <h2 className="text-base font-bold text-slate-900">2x / 4x Print Upscaler</h2>
              <p className="text-xs text-slate-600 mt-1 leading-relaxed">
                Multi-step high-quality bicubic canvas scaling paired with unsharp-mask ink edge
                sharpening for crisp 300 DPI transfers.
              </p>
            </div>

            <div>
              <span className="block text-xs font-semibold text-slate-800 mb-2">
                Upscale Factor
              </span>
              <div className="grid grid-cols-2 gap-2.5">
                {([2, 4] as const).map((factor) => (
                  <button
                    key={factor}
                    type="button"
                    onClick={() => setUpscaleFactor(factor)}
                    className={`p-3 rounded-lg border text-left cursor-pointer transition-colors ${
                      upscaleFactor === factor
                        ? 'border-[#1D4ED8] bg-blue-50 text-[#1D4ED8]'
                        : 'border-slate-200 hover:border-slate-300 text-slate-800'
                    }`}
                  >
                    <p className="font-mono text-base font-bold">{factor}× Scale</p>
                    <p className="text-[11px] text-slate-500 mt-0.5">
                      {dims
                        ? `${Math.min(4800, dims.width * factor)} × ${Math.min(
                            4800,
                            dims.height * factor
                          )} px`
                        : 'High-res 300 DPI'}
                    </p>
                  </button>
                ))}
              </div>
            </div>

            <div>
              <div className="flex items-center justify-between mb-1.5">
                <label htmlFor="sharp-range" className="text-xs font-semibold text-slate-700">
                  Unsharp-Mask Ink Sharpening
                </label>
                <span className="font-mono text-xs tabular-nums font-semibold text-[#1D4ED8]">
                  {sharpenPct}%
                </span>
              </div>
              <input
                id="sharp-range"
                type="range"
                min={0}
                max={100}
                value={sharpenPct}
                onChange={(e) => setSharpenPct(Number(e.target.value))}
                className="w-full studio-range"
              />
            </div>

            <button
              type="button"
              disabled={upscaling || !activeUrl}
              onClick={handleRunUpscale}
              className="w-full py-3 px-4 text-sm font-semibold text-white bg-[#1D4ED8] hover:bg-[#1E40AF] disabled:opacity-50 rounded-lg transition-colors flex items-center justify-center gap-2 cursor-pointer"
            >
              {upscaling ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" />
                  Upscaling Canvas...
                </>
              ) : (
                `Run ${upscaleFactor}× Print Upscale`
              )}
            </button>
          </div>

          <div className="lg:col-span-8 bg-white border border-slate-200 rounded-xl p-6 space-y-5">
            <div className="grid grid-cols-2 gap-4 pb-4 border-b border-slate-200">
              <div>
                <p className="text-xs text-slate-500">Current Resolution</p>
                <p className="font-mono tabular-nums text-base font-bold text-slate-900 mt-0.5">
                  {dims ? `${dims.width} × ${dims.height} px` : '—'}
                </p>
                <p className="font-mono tabular-nums text-xs text-slate-500">
                  {dims
                    ? `${(dims.width / 300).toFixed(2)}" × ${(dims.height / 300).toFixed(2)}" @ 300 DPI`
                    : ''}
                </p>
              </div>
              <div>
                <p className="text-xs text-slate-500">Upscaled Output</p>
                <p className="font-mono tabular-nums text-base font-bold text-[#1D4ED8] mt-0.5">
                  {upscaledResult
                    ? `${upscaledResult.width} × ${upscaledResult.height} px`
                    : 'Not run yet'}
                </p>
                <p className="font-mono tabular-nums text-xs text-slate-500">
                  {upscaledResult
                    ? `${(upscaledResult.width / 300).toFixed(2)}" × ${(
                        upscaledResult.height / 300
                      ).toFixed(2)}" @ 300 DPI`
                    : 'Run upscale to calculate'}
                </p>
              </div>
            </div>

            <div className="min-h-[360px] rounded-xl border border-slate-200 checkerboard-bg p-4 flex items-center justify-center">
              <img
                src={upscaledResult?.dataUrl || activeUrl}
                alt="Upscaled artwork preview"
                className="max-h-[400px] w-auto object-contain"
              />
            </div>

            {upscaledResult && (
              <div className="flex flex-wrap justify-end gap-2.5">
                <button
                  type="button"
                  onClick={() =>
                    void applyProcessedToWorkspace(
                      upscaledResult.dataUrl,
                      `${upscaleFactor}x upscaled artwork`
                    )
                  }
                  className="px-4 py-2 text-xs font-semibold text-slate-800 bg-white border border-slate-300 hover:border-slate-400 rounded-lg cursor-pointer"
                >
                  Apply to Active Artwork
                </button>
                <button
                  type="button"
                  onClick={() =>
                    downloadDataUrl(
                      upscaledResult.dataUrl,
                      `inkextract-upscaled-${upscaleFactor}x-300dpi.png`
                    )
                  }
                  className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-[#1D4ED8] hover:bg-[#1E40AF] rounded-lg cursor-pointer"
                >
                  <Download className="w-3.5 h-3.5" />
                  Download 300 DPI PNG
                </button>
              </div>
            )}
          </div>
        </div>
      )}

      {/* TOOL 3: DTF COLOR KNOCK-OUT TOOL */}
      {activeTab === 'knockout' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
          <div className="lg:col-span-4 bg-white border border-slate-200 rounded-xl p-6 space-y-5">
            <div>
              <h2 className="text-base font-bold text-slate-900">DTF Color Knock-out Tool</h2>
              <p className="text-xs text-slate-600 mt-1 leading-relaxed">
                Strip solid white backgrounds or knock out black ink channels so dark garments show
                through naturally for softer breathability.
              </p>
            </div>

            <div>
              <span className="block text-xs font-semibold text-slate-800 mb-2">
                Knock-out Channel
              </span>
              <div className="grid grid-cols-1 gap-2">
                <button
                  type="button"
                  onClick={() => setKoTarget('white')}
                  className={`p-3 rounded-lg border text-left cursor-pointer transition-colors ${
                    koTarget === 'white'
                      ? 'border-[#1D4ED8] bg-blue-50/70'
                      : 'border-slate-200 hover:border-slate-300'
                  }`}
                >
                  <p className="text-xs font-bold text-slate-900">Knock Out White Background</p>
                  <p className="text-[11px] text-slate-500 mt-0.5">
                    Removes #FFFFFF backdrop for universal DTF film transfer
                  </p>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setKoTarget('black');
                    setKoBackdrop('black-shirt');
                  }}
                  className={`p-3 rounded-lg border text-left cursor-pointer transition-colors ${
                    koTarget === 'black'
                      ? 'border-[#DC2626] bg-red-50/70'
                      : 'border-slate-200 hover:border-slate-300'
                  }`}
                >
                  <p className="text-xs font-bold text-slate-900">
                    Knock Out Black Ink (Black Shirts)
                  </p>
                  <p className="text-[11px] text-slate-500 mt-0.5">
                    Removes #000000 ink so black cotton acts as the dark ink channel
                  </p>
                </button>
              </div>
            </div>

            <div>
              <div className="flex items-center justify-between mb-1.5">
                <label htmlFor="ko-tol" className="text-xs font-semibold text-slate-700">
                  Knock-out Tolerance
                </label>
                <span className="font-mono text-xs tabular-nums font-semibold text-[#1D4ED8]">
                  {koTolerance}%
                </span>
              </div>
              <input
                id="ko-tol"
                type="range"
                min={0}
                max={85}
                value={koTolerance}
                onChange={(e) => setKoTolerance(Number(e.target.value))}
                className="w-full studio-range"
              />
            </div>

            <div>
              <div className="flex items-center justify-between mb-1.5">
                <label htmlFor="ko-feather" className="text-xs font-semibold text-slate-700">
                  Edge Anti-Alias Feather
                </label>
                <span className="font-mono text-xs tabular-nums font-semibold text-slate-700">
                  {koFeather}%
                </span>
              </div>
              <input
                id="ko-feather"
                type="range"
                min={0}
                max={80}
                value={koFeather}
                onChange={(e) => setKoFeather(Number(e.target.value))}
                className="w-full studio-range"
              />
            </div>
          </div>

          <div className="lg:col-span-8 bg-white border border-slate-200 rounded-xl p-6 space-y-4">
            <div className="flex items-center justify-between">
              <p className="text-xs font-semibold text-slate-700">Live Knock-out Proof</p>
              <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg">
                <button
                  type="button"
                  onClick={() => setKoBackdrop('checkerboard')}
                  className={`px-3 py-1 text-xs font-semibold rounded-md cursor-pointer ${
                    koBackdrop === 'checkerboard'
                      ? 'bg-white text-slate-900 shadow-xs'
                      : 'text-slate-600'
                  }`}
                >
                  Alpha Grid
                </button>
                <button
                  type="button"
                  onClick={() => setKoBackdrop('black-shirt')}
                  className={`px-3 py-1 text-xs font-semibold rounded-md cursor-pointer ${
                    koBackdrop === 'black-shirt'
                      ? 'bg-white text-slate-900 shadow-xs'
                      : 'text-slate-600'
                  }`}
                >
                  Black Garment Test
                </button>
              </div>
            </div>

            <div
              className={`min-h-[400px] rounded-xl border border-slate-200 p-6 flex items-center justify-center ${
                koBackdrop === 'black-shirt' ? 'bg-[#111318]' : 'checkerboard-bg'
              }`}
            >
              {koPreviewUrl ? (
                <img
                  src={koPreviewUrl}
                  alt="Color knock-out preview"
                  className="max-h-[420px] w-auto object-contain"
                />
              ) : (
                <span className="text-xs text-slate-500">Processing live preview...</span>
              )}
            </div>

            {koPreviewUrl && (
              <div className="flex flex-wrap justify-end gap-2.5 pt-2">
                <button
                  type="button"
                  onClick={() =>
                    void applyProcessedToWorkspace(koPreviewUrl, `${koTarget} color knock-out`)
                  }
                  className="px-4 py-2 text-xs font-semibold text-slate-800 bg-white border border-slate-300 hover:border-slate-400 rounded-lg cursor-pointer"
                >
                  Apply to Active Artwork
                </button>
                <button
                  type="button"
                  onClick={() =>
                    downloadDataUrl(koPreviewUrl, `inkextract-knockout-${koTarget}.png`)
                  }
                  className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-[#1D4ED8] hover:bg-[#1E40AF] rounded-lg cursor-pointer"
                >
                  <Download className="w-3.5 h-3.5" />
                  Download Knock-out PNG
                </button>
              </div>
            )}
          </div>
        </div>
      )}

      {/* TOOL 4: LIVE APPAREL MOCKUP PREVIEW */}
      {activeTab === 'mockup' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
          <div className="lg:col-span-4 bg-white border border-slate-200 rounded-xl p-6 space-y-5">
            <div>
              <h2 className="text-base font-bold text-slate-900">Live Apparel Mockup Preview</h2>
              <p className="text-xs text-slate-600 mt-1">
                Verify print scale, chest placement, and garment color contrast before printing.
              </p>
            </div>

            <div>
              <span className="block text-xs font-semibold text-slate-800 mb-2">Garment Style</span>
              <div className="grid grid-cols-2 p-1 bg-slate-100 rounded-lg">
                <button
                  type="button"
                  onClick={() => setGarmentType('tshirt')}
                  className={`py-2 text-xs font-semibold rounded-md cursor-pointer ${
                    garmentType === 'tshirt'
                      ? 'bg-white text-slate-900 shadow-xs'
                      : 'text-slate-600'
                  }`}
                >
                  Heavyweight T-Shirt
                </button>
                <button
                  type="button"
                  onClick={() => setGarmentType('hoodie')}
                  className={`py-2 text-xs font-semibold rounded-md cursor-pointer ${
                    garmentType === 'hoodie'
                      ? 'bg-white text-slate-900 shadow-xs'
                      : 'text-slate-600'
                  }`}
                >
                  Pullover Hoodie
                </button>
              </div>
            </div>

            <div>
              <div className="flex items-center justify-between mb-2">
                <span className="text-xs font-semibold text-slate-800">Garment Colorway</span>
                <span className="text-xs font-medium text-slate-600">{swatch.name}</span>
              </div>
              <div className="grid grid-cols-3 gap-2">
                {APPAREL_SWATCHES.map((s) => {
                  const selected = swatch.id === s.id;
                  return (
                    <button
                      key={s.id}
                      type="button"
                      onClick={() => setSwatch(s)}
                      className={`p-2 rounded-lg border flex items-center gap-2 cursor-pointer transition-colors ${
                        selected
                          ? 'border-[#1D4ED8] bg-blue-50/70'
                          : 'border-slate-200 hover:border-slate-300 bg-white'
                      }`}
                    >
                      <span
                        className="w-4 h-4 rounded-full border border-slate-300 shrink-0"
                        style={{ backgroundColor: s.hex }}
                      />
                      <span className="text-[11px] font-medium text-slate-800 truncate">
                        {s.name}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>

            <div>
              <div className="flex items-center justify-between mb-1.5">
                <label htmlFor="mockup-scale" className="text-xs font-semibold text-slate-700">
                  Print Scale
                </label>
                <span className="font-mono text-xs tabular-nums font-semibold text-[#1D4ED8]">
                  {printScale}%
                </span>
              </div>
              <input
                id="mockup-scale"
                type="range"
                min={14}
                max={62}
                value={printScale}
                onChange={(e) => setPrintScale(Number(e.target.value))}
                className="w-full studio-range"
              />
            </div>

            <div>
              <div className="flex items-center justify-between mb-1.5">
                <label htmlFor="mockup-pos" className="text-xs font-semibold text-slate-700">
                  Vertical Chest Position
                </label>
                <span className="font-mono text-xs tabular-nums font-semibold text-[#1D4ED8]">
                  {verticalPos}%
                </span>
              </div>
              <input
                id="mockup-pos"
                type="range"
                min={18}
                max={58}
                value={verticalPos}
                onChange={(e) => setVerticalPos(Number(e.target.value))}
                className="w-full studio-range"
              />
            </div>

            <button
              type="button"
              onClick={() => {
                const canvas = mockupCanvasRef.current;
                if (!canvas) return;
                downloadDataUrl(
                  canvas.toDataURL('image/png'),
                  `inkextract-mockup-${garmentType}-${swatch.id}.png`
                );
                notify('Apparel mockup PNG exported.', 'success');
              }}
              className="w-full py-3 px-4 text-sm font-semibold text-white bg-[#1D4ED8] hover:bg-[#1E40AF] rounded-lg transition-colors flex items-center justify-center gap-2 cursor-pointer"
            >
              <Download className="w-4 h-4" />
              Export Mockup PNG
            </button>
          </div>

          <div className="lg:col-span-8 bg-white border border-slate-200 rounded-xl p-6 flex items-center justify-center">
            <canvas
              ref={mockupCanvasRef}
              className="max-h-[560px] w-auto max-w-full rounded-xl border border-slate-200"
            />
          </div>
        </div>
      )}

      {/* TOOL 5: 300 DPI SIZE CHECKER & DTF GANG SHEET BUILDER */}
      {activeTab === 'gang-sheet' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
          <div className="lg:col-span-5 space-y-5">
            {/* 300 DPI Size Checker Card */}
            <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
              <div className="flex items-center justify-between">
                <h2 className="text-sm font-bold text-slate-900">300 DPI Size Checker</h2>
                <span
                  className={`inline-flex items-center gap-1.5 text-xs font-semibold ${
                    effectiveDpi >= 300
                      ? 'text-emerald-700'
                      : effectiveDpi >= 200
                        ? 'text-amber-700'
                        : 'text-[#DC2626]'
                  }`}
                >
                  {effectiveDpi >= 300 ? (
                    <CheckCircle2 className="w-3.5 h-3.5" />
                  ) : (
                    <AlertTriangle className="w-3.5 h-3.5" />
                  )}
                  <span className="font-mono tabular-nums">{effectiveDpi} DPI</span>
                </span>
              </div>

              <div className="grid grid-cols-2 gap-4 pt-2 border-t border-slate-100">
                <div>
                  <p className="text-[11px] text-slate-500">Native Size @ 300 DPI (in)</p>
                  <p className="font-mono tabular-nums text-sm font-bold text-slate-900 mt-0.5">
                    {naturalWidthIn.toFixed(2)}&quot; × {naturalHeightIn.toFixed(2)}&quot;
                  </p>
                </div>
                <div>
                  <p className="text-[11px] text-slate-500">Native Size @ 300 DPI (cm)</p>
                  <p className="font-mono tabular-nums text-sm font-bold text-slate-900 mt-0.5">
                    {(naturalWidthIn * 2.54).toFixed(1)} × {(naturalHeightIn * 2.54).toFixed(1)} cm
                  </p>
                </div>
              </div>

              <p className="text-xs text-slate-600 leading-relaxed">
                {effectiveDpi >= 300
                  ? 'Optimal print density. Safe for commercial DTF film printing at the selected target width.'
                  : effectiveDpi >= 200
                    ? 'Acceptable print density, though running the 2x Print Upscaler tab first will sharpen fine lines.'
                    : 'Below 200 DPI at this target print width. Switch to the 2x / 4x Upscaler tab before exporting your gang sheet.'}
              </p>
            </div>

            {/* Gang Sheet Packing Controls */}
            <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-5">
              <h2 className="text-sm font-bold text-slate-900">DTF Gang Sheet Configuration</h2>

              <div>
                <span className="block text-xs font-semibold text-slate-800 mb-2">
                  Selectable Sheet / Roll Size
                </span>
                <div className="grid grid-cols-3 gap-2">
                  {GANG_SHEET_SIZES.map((sheet) => {
                    const active = selectedSheet.id === sheet.id;
                    return (
                      <button
                        key={sheet.id}
                        type="button"
                        onClick={() => setSelectedSheet(sheet)}
                        className={`p-2.5 rounded-lg border text-left cursor-pointer transition-colors ${
                          active
                            ? 'border-[#1D4ED8] bg-blue-50/75 text-[#1D4ED8]'
                            : 'border-slate-200 hover:border-slate-300 text-slate-900'
                        }`}
                      >
                        <p className="font-mono text-xs font-bold tabular-nums">{sheet.label}</p>
                        <p className="text-[10px] text-slate-500 mt-0.5 truncate">
                          {sheet.description}
                        </p>
                      </button>
                    );
                  })}
                </div>
              </div>

              <div>
                <div className="flex items-center justify-between mb-1.5">
                  <label htmlFor="target-width" className="text-xs font-semibold text-slate-700">
                    Print Width per Copy (inches)
                  </label>
                  <span className="font-mono text-xs tabular-nums font-semibold text-[#1D4ED8]">
                    {gangLayout.artWidthIn.toFixed(1)}&quot; × {gangLayout.artHeightIn.toFixed(1)}&quot; (
                    {(gangLayout.artWidthIn * 2.54).toFixed(1)} ×{' '}
                    {(gangLayout.artHeightIn * 2.54).toFixed(1)} cm)
                  </span>
                </div>
                <input
                  id="target-width"
                  type="range"
                  min={2}
                  max={Math.max(4, selectedSheet.widthIn - marginIn * 2)}
                  step={0.5}
                  value={targetPrintWidthIn}
                  onChange={(e) => setTargetPrintWidthIn(Number(e.target.value))}
                  className="w-full studio-range"
                />
              </div>

              <div className="grid grid-cols-2 gap-4">
                <div>
                  <div className="flex items-center justify-between mb-1.5">
                    <label htmlFor="sheet-copies" className="text-xs font-semibold text-slate-700">
                      Copies (Max {gangLayout.maxCapacity})
                    </label>
                    <button
                      type="button"
                      onClick={() => setCopies(gangLayout.maxCapacity)}
                      className="text-[11px] font-semibold text-[#1D4ED8] hover:underline cursor-pointer"
                    >
                      Fill Max
                    </button>
                  </div>
                  <input
                    id="sheet-copies"
                    type="number"
                    min={1}
                    max={Math.max(1, gangLayout.maxCapacity)}
                    value={copies}
                    onChange={(e) => setCopies(Math.max(1, Number(e.target.value) || 1))}
                    className="w-full px-3 py-2 text-sm font-mono tabular-nums border border-slate-300 rounded-lg focus:outline-none focus:border-[#1D4ED8]"
                  />
                </div>

                <div>
                  <div className="flex items-center justify-between mb-1.5">
                    <label htmlFor="sheet-margin" className="text-xs font-semibold text-slate-700">
                      Margin Spacing
                    </label>
                    <span className="font-mono text-xs tabular-nums text-slate-600">
                      {marginIn.toFixed(2)}&quot;
                    </span>
                  </div>
                  <input
                    id="sheet-margin"
                    type="range"
                    min={0.25}
                    max={1.5}
                    step={0.125}
                    value={marginIn}
                    onChange={(e) => setMarginIn(Number(e.target.value))}
                    className="w-full studio-range mt-2"
                  />
                </div>
              </div>

              <div>
                <label htmlFor="batch-job-name" className="block text-xs font-semibold text-slate-700 mb-1.5">
                  Batch Job Label (Optional)
                </label>
                <input
                  id="batch-job-name"
                  type="text"
                  maxLength={48}
                  value={batchJobLabel}
                  onChange={(e) => setBatchJobLabel(e.target.value)}
                  placeholder={`${(artName || 'dtf-sheet').replace(/\.[^.]+$/, '')}-${selectedSheet.id}`}
                  className="w-full px-3 py-2 text-xs bg-white border border-slate-300 rounded-lg focus:outline-none focus:border-[#1D4ED8]"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                <button
                  type="button"
                  disabled={!activeUrl}
                  onClick={handleAddToBatchQueue}
                  className="py-3 px-4 text-xs sm:text-sm font-semibold text-[#1D4ED8] bg-blue-50 hover:bg-blue-100 border border-blue-200 disabled:opacity-50 rounded-lg transition-colors flex items-center justify-center gap-1.5 whitespace-nowrap cursor-pointer"
                >
                  <Plus className="w-4 h-4" />
                  Add to Batch Queue
                </button>

                <button
                  type="button"
                  disabled={exportingSheet || !activeUrl}
                  onClick={() => void handleDownloadGangSheet()}
                  title="Download active gang sheet PNG (Ctrl+S)"
                  className="py-3 px-4 text-xs sm:text-sm font-semibold text-white bg-[#1D4ED8] hover:bg-[#1E40AF] disabled:opacity-50 rounded-lg transition-colors flex items-center justify-center gap-1.5 whitespace-nowrap cursor-pointer"
                >
                  {exportingSheet ? (
                    <>
                      <Loader2 className="w-4 h-4 animate-spin" />
                      Rendering PNG...
                    </>
                  ) : (
                    <>
                      <Download className="w-4 h-4" />
                      Download PNG
                    </>
                  )}
                </button>
              </div>
            </div>
          </div>

          {/* Right Column: Live Gang Sheet Preview + Batch Processing Queue */}
          <div className="lg:col-span-7 space-y-5">
            <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-slate-100">
                <div className="flex items-center gap-2 text-xs text-slate-600">
                  <span className="font-bold text-slate-900">{selectedSheet.label} Film Sheet</span>
                  <span aria-hidden="true">·</span>
                  <span className="font-mono tabular-nums">
                    {gangLayout.placedCount} placed ({gangLayout.cols} cols × {gangLayout.rows} rows)
                  </span>
                </div>
                <span className="font-mono tabular-nums text-xs font-semibold text-[#1D4ED8]">
                  {gangLayout.utilizationPct}% sheet utilization
                </span>
              </div>

              <div className="flex justify-center bg-slate-100 rounded-xl p-5 overflow-auto max-h-[540px]">
                <div
                  className="relative checkerboard-bg border-2 border-[#1D4ED8]/60 shadow-sm shrink-0"
                  style={{
                    width: selectedSheet.heightIn > 30 ? '260px' : '380px',
                    aspectRatio: `${selectedSheet.widthIn} / ${selectedSheet.heightIn}`,
                  }}
                >
                  {gangLayout.rects.map((rect, idx) => (
                    <div
                      key={idx}
                      className="absolute border border-dashed border-[#DC2626]/65 overflow-hidden"
                      style={{
                        left: `${(rect.xIn / selectedSheet.widthIn) * 100}%`,
                        top: `${(rect.yIn / selectedSheet.heightIn) * 100}%`,
                        width: `${(rect.wIn / selectedSheet.widthIn) * 100}%`,
                        height: `${(rect.hIn / selectedSheet.heightIn) * 100}%`,
                      }}
                    >
                      {activeUrl && (
                        <img
                          src={activeUrl}
                          alt={`Copy ${idx + 1}`}
                          className="w-full h-full object-contain"
                        />
                      )}
                    </div>
                  ))}
                </div>
              </div>
            </div>

            {/* Batch Processing Queue Panel */}
            <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-slate-100">
                <div>
                  <h3 className="text-sm font-bold text-slate-900">
                    Batch Processing Queue
                  </h3>
                  <p className="text-xs text-slate-500 mt-0.5">
                    Queue multiple sheet sizes or artworks and download all transparent PNGs in a single ZIP archive.
                  </p>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  {batchQueue.length > 0 && (
                    <button
                      type="button"
                      disabled={exportingZip}
                      onClick={() => setBatchQueue([])}
                      className="px-2.5 py-1.5 text-xs font-medium text-slate-600 hover:text-[#DC2626] hover:bg-red-50 rounded-lg transition-colors cursor-pointer"
                    >
                      Clear Queue
                    </button>
                  )}
                  <button
                    type="button"
                    disabled={batchQueue.length === 0 || exportingZip}
                    onClick={() => void handleExportBatchZip()}
                    className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold text-white bg-[#DC2626] hover:bg-[#B91C1C] disabled:opacity-45 rounded-lg transition-colors whitespace-nowrap cursor-pointer"
                  >
                    {exportingZip ? (
                      <>
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        Building ZIP...
                      </>
                    ) : (
                      <>
                        <Archive className="w-3.5 h-3.5" />
                        Export Batch ZIP ({batchQueue.length})
                      </>
                    )}
                  </button>
                </div>
              </div>

              {zipProgress && (
                <p className="text-xs font-mono text-[#1D4ED8] bg-blue-50 border border-blue-200 rounded-lg px-3 py-2">
                  {zipProgress}
                </p>
              )}

              {batchQueue.length === 0 ? (
                <div className="py-6 text-center text-xs text-slate-500 bg-[#FAFBFD] border border-dashed border-slate-200 rounded-lg">
                  Queue is empty. Configure a gang sheet on the left and click{' '}
                  <strong className="text-slate-700">Add to Batch Queue</strong>.
                </div>
              ) : (
                <div className="divide-y divide-slate-100 border border-slate-200 rounded-lg overflow-hidden">
                  {batchQueue.map((item, idx) => (
                    <div
                      key={item.id}
                      className="px-3.5 py-2.5 bg-white hover:bg-slate-50 flex items-center justify-between gap-3"
                    >
                      <div className="flex items-center gap-3 min-w-0">
                        <span className="font-mono text-xs tabular-nums text-slate-400 w-5 shrink-0">
                          {String(idx + 1).padStart(2, '0')}
                        </span>
                        <img
                          src={item.artworkDataUrl}
                          alt={item.jobName}
                          className="w-9 h-9 rounded border border-slate-200 checkerboard-bg object-contain shrink-0"
                        />
                        <div className="min-w-0">
                          <p className="text-xs font-semibold text-slate-900 truncate">
                            {item.jobName}
                          </p>
                          <div className="flex flex-wrap items-center gap-1.5 text-[11px] text-slate-500 font-mono tabular-nums">
                            <span>{item.sheet.label}</span>
                            <span aria-hidden="true">·</span>
                            <span>{item.copies} copies</span>
                            <span aria-hidden="true">·</span>
                            <span>
                              {item.layout.artWidthIn.toFixed(1)}&quot; × {item.layout.artHeightIn.toFixed(1)}&quot;
                            </span>
                            <span aria-hidden="true">·</span>
                            <span>{item.layout.utilizationPct}% fill</span>
                          </div>
                        </div>
                      </div>
                      <button
                        type="button"
                        disabled={exportingZip}
                        onClick={() =>
                          setBatchQueue((prev) => prev.filter((entry) => entry.id !== item.id))
                        }
                        aria-label={`Remove ${item.jobName} from queue`}
                        className="p-1.5 text-slate-400 hover:text-[#DC2626] rounded cursor-pointer shrink-0"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
