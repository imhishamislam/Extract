import { AspectRatioOption, ExtractionModeId } from './constants';

export interface ImageDimensions {
  width: number;
  height: number;
}

export function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('Failed to load image resource.'));
    img.src = src;
  });
}

export function fileToDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        resolve(reader.result);
      } else {
        reject(new Error('Could not read file as data URL.'));
      }
    };
    reader.onerror = () => reject(new Error('File read error.'));
    reader.readAsDataURL(file);
  });
}

export async function urlToDataUrl(url: string): Promise<string> {
  const img = await loadImage(url);
  const canvas = document.createElement('canvas');
  canvas.width = img.naturalWidth || img.width;
  canvas.height = img.naturalHeight || img.height;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas context unavailable.');
  ctx.drawImage(img, 0, 0);
  return canvas.toDataURL('image/png');
}

export async function measureDataUrl(dataUrl: string): Promise<ImageDimensions> {
  const img = await loadImage(dataUrl);
  return {
    width: img.naturalWidth || img.width,
    height: img.naturalHeight || img.height,
  };
}

export function stripDataUrlPrefix(dataUrl: string): { base64: string; mimeType: string } {
  const match = dataUrl.match(/^data:([^;]+);base64,(.+)$/);
  if (!match) {
    return { base64: dataUrl, mimeType: 'image/png' };
  }
  return { mimeType: match[1], base64: match[2] };
}

export async function createCompactPreview(
  dataUrl: string,
  maxDim = 420,
  quality = 0.76
): Promise<string> {
  const img = await loadImage(dataUrl);
  const scale = Math.min(1, maxDim / Math.max(img.width, img.height));
  const w = Math.max(1, Math.round(img.width * scale));
  const h = Math.max(1, Math.round(img.height * scale));
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  if (!ctx) return dataUrl.slice(0, 200000);
  ctx.fillStyle = '#FFFFFF';
  ctx.fillRect(0, 0, w, h);
  ctx.drawImage(img, 0, 0, w, h);
  let out = canvas.toDataURL('image/jpeg', quality);
  if (out.length > 220000) {
    out = canvas.toDataURL('image/jpeg', 0.52);
  }
  return out;
}

function applyUnsharpMask(imageData: ImageData, amount = 0.28): ImageData {
  const { width, height, data } = imageData;
  const copy = new Uint8ClampedArray(data);
  const clamp = (v: number) => (v < 0 ? 0 : v > 255 ? 255 : v);

  for (let y = 1; y < height - 1; y++) {
    for (let x = 1; x < width - 1; x++) {
      const idx = (y * width + x) * 4;
      // Only sharpen interior opaque ink pixels so semi-transparent anti-aliased edges stay clean
      if (copy[idx + 3] < 220) continue;
      if (
        copy[((y - 1) * width + x) * 4 + 3] < 200 ||
        copy[((y + 1) * width + x) * 4 + 3] < 200 ||
        copy[(y * width + (x - 1)) * 4 + 3] < 200 ||
        copy[(y * width + (x + 1)) * 4 + 3] < 200
      ) {
        continue;
      }

      for (let c = 0; c < 3; c++) {
        const center = copy[idx + c];
        const blur =
          (copy[((y - 1) * width + x) * 4 + c] +
            copy[((y + 1) * width + x) * 4 + c] +
            copy[(y * width + (x - 1)) * 4 + c] +
            copy[(y * width + (x + 1)) * 4 + c] +
            center * 2) /
          6;
        const sharpened = center + (center - blur) * amount * 1.8;
        data[idx + c] = clamp(Math.round(sharpened));
      }
    }
  }
  return imageData;
}

/**
 * Checks whether an image already has a transparent background (e.g., from true RGBA fabric isolation).
 */
function hasTransparentBorder(data: Uint8ClampedArray, width: number, height: number): boolean {
  let sampled = 0;
  let transparent = 0;
  const stepX = Math.max(1, Math.floor(width / 24));
  const stepY = Math.max(1, Math.floor(height / 24));

  for (let x = 0; x < width; x += stepX) {
    sampled += 2;
    if (data[(x) * 4 + 3] < 200) transparent++;
    if (data[((height - 1) * width + x) * 4 + 3] < 200) transparent++;
  }
  for (let y = 0; y < height; y += stepY) {
    sampled += 2;
    if (data[(y * width) * 4 + 3] < 200) transparent++;
    if (data[(y * width + (width - 1)) * 4 + 3] < 200) transparent++;
  }
  return sampled > 0 && transparent / sampled > 0.25;
}

export async function applyWhiteKnockoutAndSharpen(
  dataUrl: string,
  options: {
    backgroundMode: 'transparent' | 'white';
    tolerance: number;
    sharpen: boolean;
  }
): Promise<string> {
  const img = await loadImage(dataUrl);
  const width = img.naturalWidth || img.width;
  const height = img.naturalHeight || img.height;

  // Read original source first so we preserve true alpha and never destroy white ink!
  const srcCanvas = document.createElement('canvas');
  srcCanvas.width = width;
  srcCanvas.height = height;
  const srcCtx = srcCanvas.getContext('2d', { willReadFrequently: true });
  if (!srcCtx) return dataUrl;
  srcCtx.drawImage(img, 0, 0);

  const imageData = srcCtx.getImageData(0, 0, width, height);
  const data = imageData.data;
  const alreadyTransparent = hasTransparentBorder(data, width, height);

  // Only perform white-to-alpha background knock-out when the input is an opaque white-background graphic.
  // Use edge-connected flood-fill so interior white ink/highlights inside the artwork stay 100% protected!
  if (options.backgroundMode === 'transparent' && !alreadyTransparent) {
    const tol = Math.max(0, Math.min(100, options.tolerance));
    const threshold = 10 + (tol / 100) * 120;
    const featherRange = Math.max(14, threshold * 0.45);
    const total = width * height;
    const visited = new Uint8Array(total);
    const queue = new Int32Array(total);
    let qHead = 0;
    let qTail = 0;

    const whiteDist = (p: number) => {
      const i = p * 4;
      const dr = 255 - data[i];
      const dg = 255 - data[i + 1];
      const db = 255 - data[i + 2];
      return Math.sqrt(dr * dr + dg * dg + db * db);
    };

    const enqueueIfNearWhite = (p: number) => {
      if (visited[p]) return;
      if (whiteDist(p) <= threshold + featherRange) {
        visited[p] = 1;
        queue[qTail++] = p;
      }
    };

    for (let x = 0; x < width; x++) {
      enqueueIfNearWhite(x);
      enqueueIfNearWhite((height - 1) * width + x);
    }
    for (let y = 0; y < height; y++) {
      enqueueIfNearWhite(y * width);
      enqueueIfNearWhite(y * width + (width - 1));
    }

    while (qHead < qTail) {
      const p = queue[qHead++];
      const d = whiteDist(p);
      const i = p * 4;
      if (d <= threshold) {
        data[i + 3] = 0;
      } else {
        const ratio = (d - threshold) / featherRange;
        data[i + 3] = Math.round(data[i + 3] * ratio * ratio * (3 - 2 * ratio));
      }

      // Only expand flood-fill through pixels strongly matching white background
      if (d <= threshold + featherRange * 0.6) {
        const x = p % width;
        const y = (p - x) / width;
        if (x > 0) enqueueIfNearWhite(p - 1);
        if (x < width - 1) enqueueIfNearWhite(p + 1);
        if (y > 0) enqueueIfNearWhite(p - width);
        if (y < height - 1) enqueueIfNearWhite(p + width);
      }
    }
  }

  if (options.sharpen) {
    applyUnsharpMask(imageData, 0.28);
  }

  srcCtx.putImageData(imageData, 0, 0);

  if (options.backgroundMode === 'white') {
    const outCanvas = document.createElement('canvas');
    outCanvas.width = width;
    outCanvas.height = height;
    const outCtx = outCanvas.getContext('2d');
    if (!outCtx) return srcCanvas.toDataURL('image/png');
    outCtx.fillStyle = '#FFFFFF';
    outCtx.fillRect(0, 0, width, height);
    outCtx.drawImage(srcCanvas, 0, 0);
    return outCanvas.toDataURL('image/png');
  }

  return srcCanvas.toDataURL('image/png');
}

export interface VisionExtractGuide {
  ymin: number;
  xmin: number;
  ymax: number;
  xmax: number;
  fabricRgb: { r: number; g: number; b: number };
  fabricShadowRgb: { r: number; g: number; b: number };
  bgRgb: { r: number; g: number; b: number };
  isDarkGarment: boolean;
  detectedSummary?: string;
}

export async function rasterizeSvgToPngDataUrl(
  svgMarkup: string,
  width = 1024,
  height = 1024
): Promise<string> {
  const encoded = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svgMarkup)}`;
  const img = await loadImage(encoded);
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas context unavailable.');
  ctx.fillStyle = '#FFFFFF';
  ctx.fillRect(0, 0, width, height);
  ctx.drawImage(img, 0, 0, width, height);
  return canvas.toDataURL('image/png');
}

/**
 * Studio-grade RGBA DTF Print Isolator.
 * Preserves 100% of original ink colors (including bright white/silver metallic ink on black hoodies)
 * by matting ONLY the garment fabric & shadow colors to smooth anti-aliased alpha transparency,
 * applying edge color decontamination, and removing disconnected edge debris.
 */
export async function isolateGarmentPrintCanvas(
  dataUrl: string,
  mode?: ExtractionModeId | null,
  tolerance = 24,
  visionGuide?: VisionExtractGuide
): Promise<string> {
  const img = await loadImage(dataUrl);
  const maxDim = 1400;

  // Crop region of interest using Free Gemini Vision bounding box or mode heuristic
  let sx = 0;
  let sy = 0;
  let sw = img.width;
  let sh = img.height;

  if (visionGuide) {
    const padX = Math.round(img.width * 0.02);
    const padY = Math.round(img.height * 0.02);
    const x1 = Math.max(0, Math.round((visionGuide.xmin / 1000) * img.width) - padX);
    const y1 = Math.max(0, Math.round((visionGuide.ymin / 1000) * img.height) - padY);
    const x2 = Math.min(img.width, Math.round((visionGuide.xmax / 1000) * img.width) + padX);
    const y2 = Math.min(img.height, Math.round((visionGuide.ymax / 1000) * img.height) + padY);
    if (x2 - x1 > 24 && y2 - y1 > 24) {
      sx = x1;
      sy = y1;
      sw = x2 - x1;
      sh = y2 - y1;
    }
  } else if (mode === 'front') {
    sx = Math.round(img.width * 0.2);
    sy = Math.round(img.height * 0.14);
    sw = Math.round(img.width * 0.6);
    sh = Math.round(img.height * 0.72);
  } else if (mode === 'back') {
    sx = Math.round(img.width * 0.16);
    sy = Math.round(img.height * 0.12);
    sw = Math.round(img.width * 0.68);
    sh = Math.round(img.height * 0.76);
  } else if (!mode || mode === 'full') {
    sx = Math.round(img.width * 0.15);
    sy = Math.round(img.height * 0.1);
    sw = Math.round(img.width * 0.7);
    sh = Math.round(img.height * 0.8);
  } else {
    sx = Math.round(img.width * 0.18);
    sy = Math.round(img.height * 0.14);
    sw = Math.round(img.width * 0.64);
    sh = Math.round(img.height * 0.72);
  }

  const scale = Math.min(1, maxDim / Math.max(sw, sh));
  const w = Math.max(64, Math.round(sw * scale));
  const h = Math.max(64, Math.round(sh * scale));

  const workCanvas = document.createElement('canvas');
  workCanvas.width = w;
  workCanvas.height = h;
  const ctx = workCanvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) return dataUrl;

  ctx.drawImage(img, sx, sy, sw, sh, 0, 0, w, h);
  const imageData = ctx.getImageData(0, 0, w, h);
  const data = imageData.data;

  // Collect perimeter pixels to estimate the true median garment fabric color
  const borderPixels: Array<[number, number, number]> = [];
  const step = Math.max(2, Math.floor(Math.min(w, h) / 36));
  for (let x = 0; x < w; x += step) {
    const t = (Math.min(h - 1, Math.floor(h * 0.02)) * w + x) * 4;
    const b = (Math.max(0, Math.floor(h * 0.98)) * w + x) * 4;
    borderPixels.push([data[t], data[t + 1], data[t + 2]]);
    borderPixels.push([data[b], data[b + 1], data[b + 2]]);
  }
  for (let y = 0; y < h; y += step) {
    const l = (y * w + Math.min(w - 1, Math.floor(w * 0.02))) * 4;
    const r = (y * w + Math.max(0, Math.floor(w * 0.98))) * 4;
    borderPixels.push([data[l], data[l + 1], data[l + 2]]);
    borderPixels.push([data[r], data[r + 1], data[r + 2]]);
  }

  // Median RGB of border pixels (robust against any graphic/sleeve touching one edge)
  const sortedR = borderPixels.map((p) => p[0]).sort((a, b) => a - b);
  const sortedG = borderPixels.map((p) => p[1]).sort((a, b) => a - b);
  const sortedB = borderPixels.map((p) => p[2]).sort((a, b) => a - b);
  const mid = Math.floor(borderPixels.length / 2);
  const medR = sortedR[mid] ?? 20;
  const medG = sortedG[mid] ?? 20;
  const medB = sortedB[mid] ?? 20;

  // Build clean garment fabric prototypes (Vision Guide + border pixels consistent with median fabric)
  const fabricPrototypes: Array<[number, number, number]> = [];
  const primaryFabric: [number, number, number] = visionGuide
    ? [visionGuide.fabricRgb.r, visionGuide.fabricRgb.g, visionGuide.fabricRgb.b]
    : [medR, medG, medB];

  fabricPrototypes.push(primaryFabric);
  if (visionGuide) {
    fabricPrototypes.push([
      visionGuide.fabricShadowRgb.r,
      visionGuide.fabricShadowRgb.g,
      visionGuide.fabricShadowRgb.b,
    ]);
  }
  fabricPrototypes.push([medR, medG, medB]);

  // Add inlier border samples (within distance 55 of primary fabric) to handle fabric folds & lighting gradients
  for (let i = 0; i < borderPixels.length; i += 2) {
    const [pr, pg, pb] = borderPixels[i];
    const d = Math.sqrt(
      (pr - primaryFabric[0]) ** 2 + (pg - primaryFabric[1]) ** 2 + (pb - primaryFabric[2]) ** 2
    );
    if (d <= 55) {
      fabricPrototypes.push([pr, pg, pb]);
    }
  }

  const fabricChroma =
    Math.max(primaryFabric[0], primaryFabric[1], primaryFabric[2]) -
    Math.min(primaryFabric[0], primaryFabric[1], primaryFabric[2]);
  const isNeutralGarment = fabricChroma < 24;

  // Smooth continuous alpha ramp thresholds controlled cleanly by the tolerance slider
  const tol = Math.max(0, Math.min(80, tolerance));
  const lowThresh = 14 + tol * 0.65;
  const highThresh = lowThresh + 28 + tol * 0.35;

  const totalPixels = w * h;
  const alphaMask = new Uint8Array(totalPixels);

  for (let p = 0; p < totalPixels; p++) {
    const idx = p * 4;
    const r = data[idx];
    const g = data[idx + 1];
    const b = data[idx + 2];

    let minDist = Infinity;
    let nearestFabric = primaryFabric;
    for (let s = 0; s < fabricPrototypes.length; s++) {
      const proto = fabricPrototypes[s];
      const dr = r - proto[0];
      const dg = g - proto[1];
      const db = b - proto[2];
      const d = Math.sqrt(dr * dr + dg * dg + db * db);
      if (d < minDist) {
        minDist = d;
        nearestFabric = proto;
      }
    }

    // On neutral black/white/gray garments, saturated colored ink gets an extra separation boost
    const chroma = Math.max(r, g, b) - Math.min(r, g, b);
    const score = isNeutralGarment ? minDist + Math.max(0, chroma - 18) * 0.55 : minDist;

    let alpha = 0;
    if (score <= lowThresh) {
      alpha = 0;
    } else if (score >= highThresh) {
      alpha = 255;
    } else {
      const t = (score - lowThresh) / (highThresh - lowThresh);
      alpha = Math.round(255 * t * t * (3 - 2 * t));
    }

    alphaMask[p] = alpha;

    if (alpha === 0) {
      data[idx + 3] = 0;
    } else if (alpha < 255) {
      // Edge color decontamination: remove garment fabric color bleed from anti-aliased edges
      const a = Math.max(0.22, alpha / 255);
      const invA = 1 - a;
      data[idx] = Math.min(255, Math.max(0, Math.round((r - invA * nearestFabric[0]) / a)));
      data[idx + 1] = Math.min(255, Math.max(0, Math.round((g - invA * nearestFabric[1]) / a)));
      data[idx + 2] = Math.min(255, Math.max(0, Math.round((b - invA * nearestFabric[2]) / a)));
      data[idx + 3] = alpha;
    } else {
      // Keep original ink pixel color 100% faithful (zero highlight clipping or hole punching!)
      data[idx + 3] = 255;
    }
  }

  // Connected-component cleanup: remove tiny noise specks and small detached edge-touching sleeve scraps
  const labels = new Int32Array(totalPixels);
  const queue = new Int32Array(totalPixels);
  interface CompStats {
    area: number;
    touchesEdge: boolean;
    touchesCenter: boolean;
  }
  const compStats: CompStats[] = [{ area: 0, touchesEdge: false, touchesCenter: false }];
  let nextLabel = 1;
  let largestArea = 0;

  const cxMin = Math.floor(w * 0.22);
  const cxMax = Math.ceil(w * 0.78);
  const cyMin = Math.floor(h * 0.18);
  const cyMax = Math.ceil(h * 0.82);

  for (let p = 0; p < totalPixels; p++) {
    if (alphaMask[p] < 24 || labels[p] !== 0) continue;
    const label = nextLabel++;
    let qHead = 0;
    let qTail = 0;
    queue[qTail++] = p;
    labels[p] = label;

    let area = 0;
    let touchesEdge = false;
    let touchesCenter = false;

    while (qHead < qTail) {
      const curr = queue[qHead++];
      area++;
      const x = curr % w;
      const y = (curr - x) / w;
      if (x <= 2 || x >= w - 3 || y <= 2 || y >= h - 3) touchesEdge = true;
      if (x >= cxMin && x <= cxMax && y >= cyMin && y <= cyMax) touchesCenter = true;

      if (x > 0 && alphaMask[curr - 1] >= 24 && labels[curr - 1] === 0) {
        labels[curr - 1] = label;
        queue[qTail++] = curr - 1;
      }
      if (x < w - 1 && alphaMask[curr + 1] >= 24 && labels[curr + 1] === 0) {
        labels[curr + 1] = label;
        queue[qTail++] = curr + 1;
      }
      if (y > 0 && alphaMask[curr - w] >= 24 && labels[curr - w] === 0) {
        labels[curr - w] = label;
        queue[qTail++] = curr - w;
      }
      if (y < h - 1 && alphaMask[curr + w] >= 24 && labels[curr + w] === 0) {
        labels[curr + w] = label;
        queue[qTail++] = curr + w;
      }
    }

    compStats.push({ area, touchesEdge, touchesCenter });
    if (area > largestArea) largestArea = area;
  }

  let minX = w;
  let minY = h;
  let maxX = 0;
  let maxY = 0;
  let keptPixels = 0;

  for (let p = 0; p < totalPixels; p++) {
    const label = labels[p];
    if (label > 0) {
      const st = compStats[label];
      const isNoiseSpeck = st.area < 18;
      const isEdgeSleeveScrap =
        st.touchesEdge && !st.touchesCenter && st.area < Math.max(800, largestArea * 0.14);
      if (isNoiseSpeck || isEdgeSleeveScrap) {
        data[p * 4 + 3] = 0;
        continue;
      }
    }
    if (data[p * 4 + 3] >= 20) {
      const x = p % w;
      const y = (p - x) / w;
      keptPixels++;
      if (x < minX) minX = x;
      if (y < minY) minY = y;
      if (x > maxX) maxX = x;
      if (y > maxY) maxY = y;
    }
  }

  ctx.putImageData(imageData, 0, 0);

  // Center tight graphic bounding box onto a clean TRANSPARENT RGBA canvas (never baked onto white!)
  if (keptPixels > 64 && maxX > minX + 12 && maxY > minY + 12) {
    const bw = maxX - minX + 1;
    const bh = maxY - minY + 1;
    const pad = Math.max(24, Math.round(Math.max(bw, bh) * 0.06));
    const outW = bw + pad * 2;
    const outH = bh + pad * 2;
    const outCanvas = document.createElement('canvas');
    outCanvas.width = outW;
    outCanvas.height = outH;
    const outCtx = outCanvas.getContext('2d');
    if (outCtx) {
      outCtx.drawImage(workCanvas, minX, minY, bw, bh, pad, pad, bw, bh);
      return outCanvas.toDataURL('image/png');
    }
  }

  return workCanvas.toDataURL('image/png');
}

export async function applyColorKnockout(
  dataUrl: string,
  target: 'white' | 'black',
  tolerance: number,
  feather = 18
): Promise<string> {
  const img = await loadImage(dataUrl);
  const canvas = document.createElement('canvas');
  canvas.width = img.naturalWidth || img.width;
  canvas.height = img.naturalHeight || img.height;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) return dataUrl;

  ctx.drawImage(img, 0, 0);
  const imageData = ctx.getImageData(0, 0, canvas.width, canvas.height);
  const data = imageData.data;

  const targetVal = target === 'white' ? 255 : 0;
  const threshold = (Math.max(0, Math.min(100, tolerance)) / 100) * 185;
  const featherSpan = Math.max(8, (feather / 100) * 80);

  for (let i = 0; i < data.length; i += 4) {
    const r = data[i];
    const g = data[i + 1];
    const b = data[i + 2];
    const a = data[i + 3];
    if (a === 0) continue;

    const dist = Math.sqrt(
      (r - targetVal) * (r - targetVal) +
        (g - targetVal) * (g - targetVal) +
        (b - targetVal) * (b - targetVal)
    );

    if (dist <= threshold) {
      data[i + 3] = 0;
    } else if (dist < threshold + featherSpan) {
      const ratio = (dist - threshold) / featherSpan;
      data[i + 3] = Math.round(a * Math.pow(ratio, 1.3));
    }
  }

  ctx.putImageData(imageData, 0, 0);
  return canvas.toDataURL('image/png');
}

export async function upscaleCanvasImage(
  dataUrl: string,
  scale: 2 | 4,
  sharpenStrength = 0.65
): Promise<{ dataUrl: string; width: number; height: number }> {
  const img = await loadImage(dataUrl);
  let curCanvas = document.createElement('canvas');
  curCanvas.width = img.naturalWidth || img.width;
  curCanvas.height = img.naturalHeight || img.height;
  const initCtx = curCanvas.getContext('2d');
  if (!initCtx) return { dataUrl, width: curCanvas.width, height: curCanvas.height };
  initCtx.drawImage(img, 0, 0);

  // Cap maximum output dimension to protect browser memory (max 4800px)
  const maxSafeDim = 4800;
  const passes = scale === 4 ? 2 : 1;

  for (let p = 0; p < passes; p++) {
    const targetW = Math.min(maxSafeDim, curCanvas.width * 2);
    const targetH = Math.min(maxSafeDim, curCanvas.height * 2);
    const nextCanvas = document.createElement('canvas');
    nextCanvas.width = targetW;
    nextCanvas.height = targetH;
    const ctx = nextCanvas.getContext('2d', { willReadFrequently: true });
    if (!ctx) break;
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(curCanvas, 0, 0, targetW, targetH);

    if (sharpenStrength > 0.05) {
      const id = ctx.getImageData(0, 0, targetW, targetH);
      applyUnsharpMask(id, sharpenStrength * (p === passes - 1 ? 0.9 : 0.45));
      ctx.putImageData(id, 0, 0);
    }
    curCanvas = nextCanvas;
  }

  return {
    dataUrl: curCanvas.toDataURL('image/png'),
    width: curCanvas.width,
    height: curCanvas.height,
  };
}

function lanczosKernel(x: number, lobes = 3): number {
  const ax = Math.abs(x);
  if (ax < 1e-6) return 1;
  if (ax >= lobes) return 0;
  const px = Math.PI * ax;
  return (Math.sin(px) / px) * (Math.sin(px / lobes) / (px / lobes));
}

interface LanczosFilterTable {
  starts: Int32Array;
  counts: Int32Array;
  offsets: Int32Array;
  weights: Float32Array;
}

function buildLanczosFilterTable(srcSize: number, dstSize: number, lobes = 3): LanczosFilterTable {
  const scale = dstSize / srcSize;
  const support = scale < 1 ? lobes / scale : lobes;
  const maxTaps = Math.ceil(support * 2) + 2;

  const starts = new Int32Array(dstSize);
  const counts = new Int32Array(dstSize);
  const offsets = new Int32Array(dstSize);
  const weights = new Float32Array(dstSize * maxTaps);

  let writePos = 0;
  for (let dst = 0; dst < dstSize; dst++) {
    const center = (dst + 0.5) / scale - 0.5;
    const left = Math.max(0, Math.floor(center - support));
    const right = Math.min(srcSize - 1, Math.ceil(center + support));

    starts[dst] = left;
    offsets[dst] = writePos;

    let sum = 0;
    const startWrite = writePos;
    for (let src = left; src <= right; src++) {
      const dist = scale < 1 ? (src - center) * scale : src - center;
      const w = lanczosKernel(dist, lobes);
      weights[writePos++] = w;
      sum += w;
    }

    const count = writePos - startWrite;
    counts[dst] = count;

    if (Math.abs(sum) > 1e-6) {
      const invSum = 1 / sum;
      for (let i = startWrite; i < writePos; i++) {
        weights[i] *= invSum;
      }
    }
  }

  return { starts, counts, offsets, weights };
}

/**
 * Custom 3×3 HD Sharpening Convolution Kernel tailored for 300 DPI DTF print edges:
 *   [ -0.25, -0.85, -0.25 ]
 *   [ -0.85,  5.40, -0.85 ]   (exact weight sum = 1.00 -> preserves color & luminance)
 *   [ -0.25, -0.85, -0.25 ]
 * Applied strictly to interior opaque ink pixels (with adaptive overshoot clamping)
 * so anti-aliased transparent edges never develop halo ringing.
 */
function applyCustomHdSharpeningKernel(
  data: Uint8ClampedArray,
  width: number,
  height: number,
  blend = 0.72
): void {
  const src = new Uint8ClampedArray(data);
  const kCenter = 5.4;
  const kCard = -0.85;
  const kDiag = -0.25;
  const maxDelta = 46;

  for (let y = 1; y < height - 1; y++) {
    const rowPrev = (y - 1) * width;
    const rowCurr = y * width;
    const rowNext = (y + 1) * width;

    for (let x = 1; x < width - 1; x++) {
      const idx = (rowCurr + x) * 4;
      const aC = src[idx + 3];
      if (aC < 210) continue;

      const idxT = (rowPrev + x) * 4;
      const idxB = (rowNext + x) * 4;
      const idxL = (rowCurr + x - 1) * 4;
      const idxR = (rowCurr + x + 1) * 4;
      const idxTL = (rowPrev + x - 1) * 4;
      const idxTR = (rowPrev + x + 1) * 4;
      const idxBL = (rowNext + x - 1) * 4;
      const idxBR = (rowNext + x + 1) * 4;

      // Skip border-adjacent pixels bordering transparency to guarantee zero edge halos
      if (
        src[idxT + 3] < 200 ||
        src[idxB + 3] < 200 ||
        src[idxL + 3] < 200 ||
        src[idxR + 3] < 200 ||
        src[idxTL + 3] < 180 ||
        src[idxTR + 3] < 180 ||
        src[idxBL + 3] < 180 ||
        src[idxBR + 3] < 180
      ) {
        continue;
      }

      for (let c = 0; c < 3; c++) {
        const centerVal = src[idx + c];
        const convolved =
          centerVal * kCenter +
          (src[idxT + c] + src[idxB + c] + src[idxL + c] + src[idxR + c]) * kCard +
          (src[idxTL + c] + src[idxTR + c] + src[idxBL + c] + src[idxBR + c]) * kDiag;

        const delta = Math.max(-maxDelta, Math.min(maxDelta, (convolved - centerVal) * blend));
        const nextVal = Math.round(centerVal + delta);
        data[idx + c] = nextVal < 0 ? 0 : nextVal > 255 ? 255 : nextVal;
      }
    }
  }
}

export interface SuperResolutionResult {
  dataUrl: string;
  width: number;
  height: number;
  scaleFactor: number;
  printWidthIn: number;
  printHeightIn: number;
}

/**
 * Super-Resolution 300 DPI HD upscaler using a 2-pass separable Lanczos-3 interpolation
 * filter on premultiplied RGBA paired with a custom 3×3 edge-preserving sharpening kernel.
 */
export async function superResolveDtfPrint(
  dataUrl: string,
  options?: { targetLongestSide?: number; maxDimension?: number; sharpenBlend?: number }
): Promise<SuperResolutionResult> {
  const img = await loadImage(dataUrl);
  const srcW = img.naturalWidth || img.width;
  const srcH = img.naturalHeight || img.height;

  const targetLongestSide = options?.targetLongestSide ?? 3000;
  const maxDimension = options?.maxDimension ?? 3600;
  const sharpenBlend = options?.sharpenBlend ?? 0.72;

  const srcLongest = Math.max(srcW, srcH, 1);
  // Upscale cleanly to at least 3000px (10" @ 300 DPI) or 2x if already near target, capped at 3600px (12" @ 300 DPI)
  const desiredScale = Math.max(2, targetLongestSide / srcLongest);
  const clampedScale = Math.min(4, Math.min(desiredScale, maxDimension / srcLongest));
  const effectiveScale = Math.max(1, clampedScale);

  const dstW = Math.max(srcW, Math.round(srcW * effectiveScale));
  const dstH = Math.max(srcH, Math.round(srcH * effectiveScale));

  const srcCanvas = document.createElement('canvas');
  srcCanvas.width = srcW;
  srcCanvas.height = srcH;
  const srcCtx = srcCanvas.getContext('2d', { willReadFrequently: true });
  if (!srcCtx) {
    throw new Error('Unable to initialize canvas for Super-Resolution.');
  }
  srcCtx.drawImage(img, 0, 0, srcW, srcH);
  const srcPixels = srcCtx.getImageData(0, 0, srcW, srcH).data;

  // Convert source to premultiplied RGBA float buffer so Lanczos negative lobes never bleed RGB into transparency
  const premulSrc = new Float32Array(srcW * srcH * 4);
  for (let i = 0; i < srcPixels.length; i += 4) {
    const a = srcPixels[i + 3] / 255;
    premulSrc[i] = srcPixels[i] * a;
    premulSrc[i + 1] = srcPixels[i + 1] * a;
    premulSrc[i + 2] = srcPixels[i + 2] * a;
    premulSrc[i + 3] = a;
  }

  // Pass 1: Horizontal Lanczos-3 (srcW × srcH -> dstW × srcH)
  const xTable = buildLanczosFilterTable(srcW, dstW, 3);
  const horizBuf = new Float32Array(dstW * srcH * 4);

  for (let y = 0; y < srcH; y++) {
    const srcRowOffset = y * srcW * 4;
    const dstRowOffset = y * dstW * 4;
    for (let x = 0; x < dstW; x++) {
      const start = xTable.starts[x];
      const count = xTable.counts[x];
      const wOff = xTable.offsets[x];

      let r = 0;
      let g = 0;
      let b = 0;
      let a = 0;
      for (let k = 0; k < count; k++) {
        const w = xTable.weights[wOff + k];
        const sIdx = srcRowOffset + (start + k) * 4;
        r += premulSrc[sIdx] * w;
        g += premulSrc[sIdx + 1] * w;
        b += premulSrc[sIdx + 2] * w;
        a += premulSrc[sIdx + 3] * w;
      }

      const dIdx = dstRowOffset + x * 4;
      horizBuf[dIdx] = r;
      horizBuf[dIdx + 1] = g;
      horizBuf[dIdx + 2] = b;
      horizBuf[dIdx + 3] = a;
    }
  }

  // Pass 2: Vertical Lanczos-3 (dstW × srcH -> dstW × dstH) + Un-premultiply RGBA
  const yTable = buildLanczosFilterTable(srcH, dstH, 3);
  const dstCanvas = document.createElement('canvas');
  dstCanvas.width = dstW;
  dstCanvas.height = dstH;
  const dstCtx = dstCanvas.getContext('2d', { willReadFrequently: true });
  if (!dstCtx) {
    throw new Error('Unable to create destination canvas for Super-Resolution.');
  }
  const outImageData = dstCtx.createImageData(dstW, dstH);
  const outData = outImageData.data;

  for (let y = 0; y < dstH; y++) {
    const start = yTable.starts[y];
    const count = yTable.counts[y];
    const wOff = yTable.offsets[y];
    const dstRowOffset = y * dstW * 4;

    for (let x = 0; x < dstW; x++) {
      let r = 0;
      let g = 0;
      let b = 0;
      let a = 0;

      for (let k = 0; k < count; k++) {
        const w = yTable.weights[wOff + k];
        const sIdx = ((start + k) * dstW + x) * 4;
        r += horizBuf[sIdx] * w;
        g += horizBuf[sIdx + 1] * w;
        b += horizBuf[sIdx + 2] * w;
        a += horizBuf[sIdx + 3] * w;
      }

      const dIdx = dstRowOffset + x * 4;
      const clampedA = a < 0 ? 0 : a > 1 ? 1 : a;
      let alphaByte = Math.round(clampedA * 255);
      // Eliminate faint Lanczos ringing haze in transparent areas
      if (alphaByte < 4) alphaByte = 0;
      else if (alphaByte > 251) alphaByte = 255;

      if (alphaByte === 0 || clampedA < 1e-4) {
        outData[dIdx] = 0;
        outData[dIdx + 1] = 0;
        outData[dIdx + 2] = 0;
        outData[dIdx + 3] = 0;
      } else {
        const invA = 1 / clampedA;
        const rr = Math.round(r * invA);
        const gg = Math.round(g * invA);
        const bb = Math.round(b * invA);
        outData[dIdx] = rr < 0 ? 0 : rr > 255 ? 255 : rr;
        outData[dIdx + 1] = gg < 0 ? 0 : gg > 255 ? 255 : gg;
        outData[dIdx + 2] = bb < 0 ? 0 : bb > 255 ? 255 : bb;
        outData[dIdx + 3] = alphaByte;
      }
    }
  }

  // Pass 3: Custom 3×3 HD Sharpening Convolution Kernel (300 DPI crisp ink edges)
  applyCustomHdSharpeningKernel(outData, dstW, dstH, sharpenBlend);

  dstCtx.putImageData(outImageData, 0, 0);

  return {
    dataUrl: dstCanvas.toDataURL('image/png'),
    width: dstW,
    height: dstH,
    scaleFactor: Number((dstW / Math.max(1, srcW)).toFixed(2)),
    printWidthIn: Number((dstW / 300).toFixed(2)),
    printHeightIn: Number((dstH / 300).toFixed(2)),
  };
}

export async function synthesizeStudioCanvasArtwork(
  prompt: string,
  stylePreset: string,
  aspectRatio: AspectRatioOption,
  referenceDataUrl?: string
): Promise<{ dataUrl: string; width: number; height: number }> {
  const dimMap: Record<AspectRatioOption, [number, number]> = {
    '1:1': [1024, 1024],
    '3:4': [896, 1152],
    '4:3': [1152, 896],
    '16:9': [1344, 768],
    '9:16': [768, 1344],
  };
  const [width, height] = dimMap[aspectRatio] ?? [1024, 1024];
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) return { dataUrl: '', width, height };

  ctx.fillStyle = '#FFFFFF';
  ctx.fillRect(0, 0, width, height);

  const cx = width / 2;
  const cy = height / 2;
  const minDim = Math.min(width, height);

  // Deterministic seed from prompt + style
  let hash = 0;
  const seedStr = `${prompt}|${stylePreset}`;
  for (let i = 0; i < seedStr.length; i++) {
    hash = (hash * 31 + seedStr.charCodeAt(i)) >>> 0;
  }

  const palettes: Record<string, [string, string, string]> = {
    'DTF Vector Sticker': ['#1D4ED8', '#DC2626', '#0F172A'],
    'Vintage 90s Tee': ['#991B1B', '#1E3A8A', '#D97706'],
    '3D Pixar Toy': ['#2563EB', '#F97316', '#0F172A'],
    'Cyberpunk Neon': ['#0284C7', '#E11D48', '#0F172A'],
    'Anime Cel-Shaded': ['#DC2626', '#1D4ED8', '#111827'],
    'Embroidery Patch': ['#0F766E', '#B91C1C', '#1E293B'],
    '3D Puff Print': ['#4F46E5', '#EC4899', '#0F172A'],
    'Watercolor Ink': ['#0369A1', '#BE123C', '#1E293B'],
    'Minimalist Line Art': ['#0F172A', '#1D4ED8', '#475569'],
    'Streetwear Graffiti': ['#DC2626', '#1D4ED8', '#0F172A'],
    'Comic Pop Art': ['#E11D48', '#FACC15', '#0F172A'],
    'Engraved Woodcut': ['#0F172A', '#334155', '#991B1B'],
  };
  const [c1, c2, c3] = palettes[stylePreset] ?? ['#1D4ED8', '#DC2626', '#0F172A'];

  if (referenceDataUrl) {
    try {
      const refImg = await loadImage(referenceDataUrl);
      const pad = Math.round(minDim * 0.14);
      const maxW = width - pad * 2;
      const maxH = height - pad * 2;
      const rScale = Math.min(maxW / refImg.width, maxH / refImg.height);
      const rw = Math.round(refImg.width * rScale);
      const rh = Math.round(refImg.height * rScale);
      const rx = Math.round((width - rw) / 2);
      const ry = Math.round((height - rh) / 2);

      // Outer badge frame styled for DTF print
      ctx.save();
      ctx.strokeStyle = c1;
      ctx.lineWidth = Math.max(10, minDim * 0.016);
      ctx.strokeRect(rx - 18, ry - 18, rw + 36, rh + 36);
      ctx.strokeStyle = c2;
      ctx.lineWidth = Math.max(4, minDim * 0.006);
      ctx.strokeRect(rx - 30, ry - 30, rw + 60, rh + 60);
      ctx.drawImage(refImg, rx, ry, rw, rh);
      ctx.restore();
    } catch {
      // Continue with emblem synthesis if reference fails
    }
  } else {
    // Crisp graphic emblem composition
    const radius = minDim * 0.34;
    ctx.save();

    // Sunburst / outer ring
    ctx.beginPath();
    ctx.arc(cx, cy, radius * 1.12, 0, Math.PI * 2);
    ctx.fillStyle = c3;
    ctx.fill();

    ctx.beginPath();
    ctx.arc(cx, cy, radius * 1.04, 0, Math.PI * 2);
    ctx.fillStyle = '#FFFFFF';
    ctx.fill();

    ctx.beginPath();
    ctx.arc(cx, cy, radius * 0.96, 0, Math.PI * 2);
    ctx.fillStyle = c1;
    ctx.fill();

    // Dynamic geometric motif rays
    ctx.save();
    ctx.beginPath();
    ctx.arc(cx, cy, radius * 0.96, 0, Math.PI * 2);
    ctx.clip();

    const stripes = 6 + (hash % 5);
    ctx.fillStyle = c2;
    for (let i = 0; i < stripes; i++) {
      const angle = (i / stripes) * Math.PI * 2 + ((hash % 360) * Math.PI) / 180;
      ctx.beginPath();
      ctx.moveTo(cx, cy);
      ctx.arc(cx, cy, radius * 1.1, angle, angle + Math.PI / (stripes * 1.6));
      ctx.closePath();
      ctx.fill();
    }

    // Center diamond crest
    ctx.beginPath();
    ctx.moveTo(cx, cy - radius * 0.56);
    ctx.lineTo(cx + radius * 0.56, cy);
    ctx.lineTo(cx, cy + radius * 0.56);
    ctx.lineTo(cx - radius * 0.56, cy);
    ctx.closePath();
    ctx.fillStyle = '#FFFFFF';
    ctx.fill();
    ctx.lineWidth = Math.max(8, minDim * 0.014);
    ctx.strokeStyle = c3;
    ctx.stroke();

    // Inner emblem shape
    ctx.beginPath();
    ctx.arc(cx, cy, radius * 0.28, 0, Math.PI * 2);
    ctx.fillStyle = c2;
    ctx.fill();
    ctx.restore();

    // Crisp print-ready typography banner
    const words = prompt
      .replace(/[^a-zA-Z0-9\s]/g, '')
      .trim()
      .split(/\s+/)
      .filter(Boolean)
      .slice(0, 3)
      .join(' ')
      .toUpperCase() || 'INKEXTRACT';

    const bannerW = Math.min(width * 0.84, radius * 2.15);
    const bannerH = Math.round(minDim * 0.13);
    const bx = Math.round(cx - bannerW / 2);
    const by = Math.round(cy + radius * 0.54);

    ctx.fillStyle = c3;
    ctx.fillRect(bx, by, bannerW, bannerH);
    ctx.strokeStyle = '#FFFFFF';
    ctx.lineWidth = 4;
    ctx.strokeRect(bx + 6, by + 6, bannerW - 12, bannerH - 12);

    ctx.fillStyle = '#FFFFFF';
    ctx.font = `800 ${Math.round(bannerH * 0.48)}px "Plus Jakarta Sans", sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(words.slice(0, 18), cx, by + bannerH / 2 + 1);

    ctx.fillStyle = c3;
    ctx.font = `700 ${Math.round(minDim * 0.028)}px "JetBrains Mono", monospace`;
    ctx.fillText(stylePreset.toUpperCase(), cx, cy - radius * 1.24);
    ctx.restore();
  }

  return {
    dataUrl: canvas.toDataURL('image/png'),
    width,
    height,
  };
}

export interface GangSheetLayoutResult {
  cols: number;
  rows: number;
  placedCount: number;
  maxCapacity: number;
  artWidthIn: number;
  artHeightIn: number;
  utilizationPct: number;
  rects: Array<{ xIn: number; yIn: number; wIn: number; hIn: number }>;
}

export function computeGangSheetLayout(params: {
  sheetWidthIn: number;
  sheetHeightIn: number;
  artWidthPx: number;
  artHeightPx: number;
  targetArtWidthIn: number;
  marginIn: number;
  desiredCopies: number;
}): GangSheetLayoutResult {
  const { sheetWidthIn, sheetHeightIn, artWidthPx, artHeightPx, targetArtWidthIn, marginIn, desiredCopies } =
    params;
  const aspect = artHeightPx > 0 && artWidthPx > 0 ? artHeightPx / artWidthPx : 1;
  const artWidthIn = Math.max(1, Math.min(sheetWidthIn - marginIn * 2, targetArtWidthIn));
  const artHeightIn = artWidthIn * aspect;

  const usableW = Math.max(0.5, sheetWidthIn - marginIn * 2);
  const usableH = Math.max(0.5, sheetHeightIn - marginIn * 2);

  const cols = Math.max(1, Math.floor((usableW + marginIn) / (artWidthIn + marginIn)));
  const rows = Math.max(1, Math.floor((usableH + marginIn) / (artHeightIn + marginIn)));
  const maxCapacity = cols * rows;
  const placedCount = Math.min(Math.max(1, desiredCopies), maxCapacity);

  const rects: Array<{ xIn: number; yIn: number; wIn: number; hIn: number }> = [];
  for (let i = 0; i < placedCount; i++) {
    const col = i % cols;
    const row = Math.floor(i / cols);
    const xIn = marginIn + col * (artWidthIn + marginIn);
    const yIn = marginIn + row * (artHeightIn + marginIn);
    if (xIn + artWidthIn <= sheetWidthIn + 0.01 && yIn + artHeightIn <= sheetHeightIn + 0.01) {
      rects.push({ xIn, yIn, wIn: artWidthIn, hIn: artHeightIn });
    }
  }

  const usedArea = rects.length * artWidthIn * artHeightIn;
  const sheetArea = sheetWidthIn * sheetHeightIn;
  const utilizationPct = Math.min(100, Math.round((usedArea / sheetArea) * 100));

  return {
    cols,
    rows,
    placedCount: rects.length,
    maxCapacity,
    artWidthIn,
    artHeightIn,
    utilizationPct,
    rects,
  };
}

export async function renderGangSheetPng(params: {
  artworkDataUrl: string;
  sheetWidthIn: number;
  sheetHeightIn: number;
  layout: GangSheetLayoutResult;
  dpi?: number;
}): Promise<string> {
  const { artworkDataUrl, sheetWidthIn, sheetHeightIn, layout, dpi = 150 } = params;
  // Cap canvas pixels cleanly so 22x60 doesn't exceed browser GPU canvas limit (~16384px)
  const effectiveDpi = Math.min(dpi, Math.floor(8192 / Math.max(sheetWidthIn, sheetHeightIn)));
  const canvasW = Math.round(sheetWidthIn * effectiveDpi);
  const canvasH = Math.round(sheetHeightIn * effectiveDpi);

  const img = await loadImage(artworkDataUrl);
  const canvas = document.createElement('canvas');
  canvas.width = canvasW;
  canvas.height = canvasH;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Unable to create gang sheet canvas.');

  ctx.clearRect(0, 0, canvasW, canvasH);
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';

  for (const rect of layout.rects) {
    ctx.drawImage(
      img,
      Math.round(rect.xIn * effectiveDpi),
      Math.round(rect.yIn * effectiveDpi),
      Math.round(rect.wIn * effectiveDpi),
      Math.round(rect.hIn * effectiveDpi)
    );
  }

  return canvas.toDataURL('image/png');
}

export function downloadDataUrl(dataUrl: string, filename: string): void {
  const link = document.createElement('a');
  link.href = dataUrl;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
}
