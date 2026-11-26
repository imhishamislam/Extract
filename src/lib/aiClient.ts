import { ASSETS, AspectRatioOption, ExtractionModeId } from './constants';
import {
  VisionExtractGuide,
  isolateGarmentPrintCanvas,
  measureDataUrl,
  rasterizeSvgToPngDataUrl,
  stripDataUrlPrefix,
  synthesizeStudioCanvasArtwork,
  urlToDataUrl,
} from './canvasEngine';

const PROXY_STORAGE_KEY = 'inkextract_worker_proxy_url';

export function getCustomProxyUrl(): string {
  try {
    return localStorage.getItem(PROXY_STORAGE_KEY) || '';
  } catch {
    return '';
  }
}

export function setCustomProxyUrl(url: string): void {
  try {
    const trimmed = url.trim().replace(/\/+$/, '');
    if (!trimmed) {
      localStorage.removeItem(PROXY_STORAGE_KEY);
      return;
    }
    localStorage.setItem(PROXY_STORAGE_KEY, trimmed);
  } catch {
    // Ignore storage quota issues
  }
}

export function isValidProxyUrl(url: string): boolean {
  if (!url.trim()) return true;
  try {
    const parsed = new URL(url.trim());
    return parsed.protocol === 'https:' || parsed.hostname === 'localhost' || parsed.hostname === '127.0.0.1';
  } catch {
    return false;
  }
}

function resolveApiEndpoint(path: string): { url: string; usingCustomProxy: boolean } {
  const custom = getCustomProxyUrl();
  if (custom) {
    return { url: `${custom}${path}`, usingCustomProxy: true };
  }
  return { url: path, usingCustomProxy: false };
}

export interface ExtractPrintResult {
  imageDataUrl: string;
  source: 'gemini' | 'gemini-vision' | 'proxy' | 'canvas';
  visionGuide?: VisionExtractGuide;
  notice?: string;
}

export async function runDtfExtraction(params: {
  imageDataUrl: string;
  mode?: ExtractionModeId | null;
  customInstructions: string;
  systemPrompt: string;
  backgroundMode: 'transparent' | 'white';
  tolerance: number;
  isBuiltInSample?: boolean;
}): Promise<ExtractPrintResult> {
  const { base64, mimeType } = stripDataUrlPrefix(params.imageDataUrl);
  const { url, usingCustomProxy } = resolveApiEndpoint('/api/gemini/extract');

  try {
    const res = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        imageBase64: base64,
        mimeType,
        mode: params.mode ?? 'auto',
        customInstructions: params.customInstructions,
        systemPrompt: params.systemPrompt,
        backgroundMode: params.backgroundMode,
      }),
    });

    if (res.ok) {
      const json = await res.json();
      if (json.ok && typeof json.imageDataUrl === 'string') {
        return {
          imageDataUrl: json.imageDataUrl,
          source: usingCustomProxy ? 'proxy' : 'gemini',
        };
      }
      if (json.ok && json.visionGuide) {
        const guide = json.visionGuide as VisionExtractGuide;
        if (params.isBuiltInSample) {
          const sampleExtractedUrl = await urlToDataUrl(ASSETS.sampleExtracted);
          return {
            imageDataUrl: sampleExtractedUrl,
            source: 'gemini-vision',
            visionGuide: guide,
            notice: json.notice,
          };
        }
        const isolated = await isolateGarmentPrintCanvas(
          params.imageDataUrl,
          params.mode,
          params.tolerance,
          guide
        );
        return {
          imageDataUrl: isolated,
          source: 'gemini-vision',
          visionGuide: guide,
          notice: json.notice,
        };
      }
      // Server signaled graceful fallback
      if (params.isBuiltInSample) {
        const sampleExtractedUrl = await urlToDataUrl(ASSETS.sampleExtracted);
        return {
          imageDataUrl: sampleExtractedUrl,
          source: 'canvas',
          notice: json.reason || 'Using client-side DTF print isolator fallback.',
        };
      }
      const isolated = await isolateGarmentPrintCanvas(
        params.imageDataUrl,
        params.mode,
        params.tolerance
      );
      return {
        imageDataUrl: isolated,
        source: 'canvas',
        notice: json.reason || 'Using client-side DTF print isolator fallback.',
      };
    }
  } catch {
    // Static host (GitHub Pages / blitz.cloud) without server proxy -> clean fallback
  }

  if (params.isBuiltInSample) {
    const sampleExtractedUrl = await urlToDataUrl(ASSETS.sampleExtracted);
    return {
      imageDataUrl: sampleExtractedUrl,
      source: 'canvas',
      notice: 'Processed with client-side DTF print isolator (connect a Cloudflare Worker proxy URL in Endpoint Settings for cloud Gemini extraction on static hosting).',
    };
  }

  const isolated = await isolateGarmentPrintCanvas(
    params.imageDataUrl,
    params.mode,
    params.tolerance
  );
  return {
    imageDataUrl: isolated,
    source: 'canvas',
    notice: 'Processed with client-side HTML5 Canvas DTF isolator.',
  };
}

export interface StudioGenerateResult {
  imageDataUrl: string;
  width: number;
  height: number;
  source: 'gemini' | 'proxy' | 'public-api' | 'canvas';
  notice?: string;
}

export async function runStudioGeneration(params: {
  mode: 'text-to-image' | 'image-to-image';
  prompt: string;
  stylePreset: string;
  styleDirective: string;
  aspectRatio: AspectRatioOption;
  referenceDataUrl?: string;
}): Promise<StudioGenerateResult> {
  const { url, usingCustomProxy } = resolveApiEndpoint('/api/gemini/studio-generate');
  const ref = params.referenceDataUrl ? stripDataUrlPrefix(params.referenceDataUrl) : null;

  try {
    const res = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        mode: params.mode,
        prompt: params.prompt,
        stylePreset: params.stylePreset,
        styleDirective: params.styleDirective,
        aspectRatio: params.aspectRatio,
        referenceBase64: ref?.base64 ?? '',
        referenceMimeType: ref?.mimeType ?? 'image/png',
      }),
    });

    if (res.ok) {
      const json = await res.json();
      if (json.ok && typeof json.imageDataUrl === 'string') {
        const dims =
          json.width && json.height
            ? { width: Number(json.width), height: Number(json.height) }
            : await measureDataUrl(json.imageDataUrl);
        return {
          imageDataUrl: json.imageDataUrl,
          width: dims.width,
          height: dims.height,
          source: usingCustomProxy ? 'proxy' : (json.source ?? 'gemini'),
          notice: json.notice,
        };
      }
      if (json.ok && typeof json.svgMarkup === 'string') {
        const width = Number(json.width) || 1024;
        const height = Number(json.height) || 1024;
        const pngDataUrl = await rasterizeSvgToPngDataUrl(json.svgMarkup, width, height);
        return {
          imageDataUrl: pngDataUrl,
          width,
          height,
          source: usingCustomProxy ? 'proxy' : 'gemini',
          notice: json.notice,
        };
      }
    }
  } catch {
    // Fall through to browser-native fallback
  }

  const fallback = await synthesizeStudioCanvasArtwork(
    params.prompt,
    params.stylePreset,
    params.aspectRatio,
    params.mode === 'image-to-image' ? params.referenceDataUrl : undefined
  );
  return {
    imageDataUrl: fallback.dataUrl,
    width: fallback.width,
    height: fallback.height,
    source: 'canvas',
    notice: 'Generated with local client-side DTF graphic renderer.',
  };
}
