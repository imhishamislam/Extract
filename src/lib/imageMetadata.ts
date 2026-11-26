import { measureDataUrl, stripDataUrlPrefix } from './canvasEngine';

export interface ImageFileInfo {
  fileName: string;
  formatLabel: string;
  mimeType: string;
  fileSizeBytes: number;
  formattedSize: string;
  width: number;
  height: number;
  printWidthIn: number;
  printHeightIn: number;
  printWidthCm: number;
  printHeightCm: number;
  colorProfile: string;
  colorGuidance: string;
  hasAlphaChannel: boolean;
  readiness: 'optimal' | 'moderate' | 'upscale';
  readinessLabel: string;
}

export function formatByteSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

function base64ToBytes(base64: string, maxBytes = 262144): Uint8Array {
  const safeBase64 = base64.replace(/\s/g, '');
  // Decode only up to maxBytes for fast header/ICC inspection
  const maxChars = Math.min(safeBase64.length, Math.ceil((maxBytes * 4) / 3));
  const alignedChars = maxChars - (maxChars % 4);
  const slice = safeBase64.slice(0, alignedChars);
  try {
    const bin = atob(slice);
    const out = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) {
      out[i] = bin.charCodeAt(i);
    }
    return out;
  } catch {
    return new Uint8Array(0);
  }
}

function estimateExactBase64Bytes(base64: string): number {
  const len = base64.length;
  const padding = base64.endsWith('==') ? 2 : base64.endsWith('=') ? 1 : 0;
  return Math.max(0, Math.floor((len * 3) / 4) - padding);
}

function decodeAscii(bytes: Uint8Array, start: number, length: number): string {
  let out = '';
  const end = Math.min(bytes.length, start + length);
  for (let i = start; i < end; i++) {
    const code = bytes[i];
    if (code === 0) break;
    if (code >= 32 && code <= 126) {
      out += String.fromCharCode(code);
    }
  }
  return out.trim();
}

function detectProfileFromRawAscii(bytes: Uint8Array): string | null {
  // Scan header bytes for known ICC profile descriptors
  const limit = Math.min(bytes.length, 65536);
  let text = '';
  for (let i = 0; i < limit; i++) {
    const c = bytes[i];
    text += c >= 32 && c <= 126 ? String.fromCharCode(c) : ' ';
  }
  if (/Display\s*P3|Apple\s*P3/i.test(text)) return 'Display P3 (Wide Gamut)';
  if (/Adobe\s*RGB/i.test(text)) return 'Adobe RGB (1998)';
  if (/ProPhoto/i.test(text)) return 'ProPhoto RGB';
  if (/CMYK|SWOP|FOGRA|USWebCoated/i.test(text)) return 'CMYK Embedded Profile';
  if (/sRGB|IEC61966/i.test(text)) return 'sRGB IEC61966-2.1';
  return null;
}

function inspectBinaryHeaders(
  bytes: Uint8Array,
  mimeType: string
): { colorProfile: string; hasAlphaChannel: boolean; formatLabel: string } {
  const isPng =
    bytes.length >= 26 &&
    bytes[0] === 0x89 &&
    bytes[1] === 0x50 &&
    bytes[2] === 0x4e &&
    bytes[3] === 0x47;

  if (isPng) {
    // IHDR color type is at byte 25
    const colorType = bytes[25];
    const hasAlphaChannel = colorType === 4 || colorType === 6;
    let colorProfile = 'Untagged RGB (Assumed sRGB)';

    // Walk PNG chunks after 8-byte signature
    let offset = 8;
    while (offset + 12 <= bytes.length) {
      const chunkLen =
        ((bytes[offset] << 24) |
          (bytes[offset + 1] << 16) |
          (bytes[offset + 2] << 8) |
          bytes[offset + 3]) >>>
        0;
      const chunkType = decodeAscii(bytes, offset + 4, 4);
      if (chunkType === 'iCCP') {
        const iccName = decodeAscii(bytes, offset + 8, Math.min(80, chunkLen));
        if (iccName) {
          colorProfile = iccName;
          break;
        }
      } else if (chunkType === 'sRGB') {
        colorProfile = 'sRGB IEC61966-2.1';
      } else if (chunkType === 'IDAT' || chunkType === 'IEND') {
        break;
      }
      offset += 12 + chunkLen;
    }

    if (colorProfile === 'Untagged RGB (Assumed sRGB)') {
      const asciiMatch = detectProfileFromRawAscii(bytes);
      if (asciiMatch) colorProfile = asciiMatch;
    }

    return { colorProfile, hasAlphaChannel, formatLabel: 'PNG' };
  }

  const isJpeg = bytes.length >= 4 && bytes[0] === 0xff && bytes[1] === 0xd8;
  if (isJpeg) {
    let colorProfile = 'sRGB (JFIF Standard)';
    let isCmyk = false;
    let offset = 2;
    while (offset + 4 <= bytes.length) {
      if (bytes[offset] !== 0xff) break;
      const marker = bytes[offset + 1];
      if (marker === 0xda || marker === 0xd9) break; // SOS or EOI
      const segLen = (bytes[offset + 2] << 8) | bytes[offset + 3];
      if (segLen < 2) break;

      // SOF0 / SOF2 component count (4 = CMYK)
      if ((marker === 0xc0 || marker === 0xc2) && offset + 9 < bytes.length) {
        const components = bytes[offset + 9];
        if (components === 4) {
          isCmyk = true;
        }
      }
      // APP2 ICC_PROFILE
      if (marker === 0xe2 && offset + 16 < bytes.length) {
        const sig = decodeAscii(bytes, offset + 4, 11);
        if (sig === 'ICC_PROFILE') {
          const found = detectProfileFromRawAscii(bytes.subarray(offset, offset + segLen + 2));
          if (found) colorProfile = found;
        }
      }
      offset += 2 + segLen;
    }
    if (isCmyk && !/CMYK/i.test(colorProfile)) {
      colorProfile = 'CMYK (4-Channel JPEG)';
    }
    return { colorProfile, hasAlphaChannel: false, formatLabel: 'JPEG' };
  }

  const isWebp =
    bytes.length >= 21 &&
    decodeAscii(bytes, 0, 4) === 'RIFF' &&
    decodeAscii(bytes, 8, 4) === 'WEBP';
  if (isWebp) {
    const chunkTag = decodeAscii(bytes, 12, 4);
    const flags = chunkTag === 'VP8X' ? bytes[20] : 0;
    const hasAlphaChannel = (flags & 0x10) !== 0;
    const asciiMatch = detectProfileFromRawAscii(bytes);
    return {
      colorProfile: asciiMatch || 'sRGB (WebP RGB)',
      hasAlphaChannel,
      formatLabel: 'WebP',
    };
  }

  const fallbackLabel = mimeType.split('/')[1]?.toUpperCase() || 'IMAGE';
  return {
    colorProfile: 'Untagged RGB (Assumed sRGB)',
    hasAlphaChannel: mimeType === 'image/png',
    formatLabel: fallbackLabel,
  };
}

export async function inspectImageDataUrl(
  dataUrl: string,
  fileName: string,
  exactByteSize?: number
): Promise<ImageFileInfo> {
  const [{ width, height }, { base64, mimeType }] = await Promise.all([
    measureDataUrl(dataUrl),
    Promise.resolve(stripDataUrlPrefix(dataUrl)),
  ]);

  const fileSizeBytes =
    typeof exactByteSize === 'number' && exactByteSize > 0
      ? exactByteSize
      : estimateExactBase64Bytes(base64);

  const headerBytes = base64ToBytes(base64);
  const { colorProfile, hasAlphaChannel, formatLabel } = inspectBinaryHeaders(
    headerBytes,
    mimeType
  );

  const printWidthIn = width / 300;
  const printHeightIn = height / 300;
  const printWidthCm = printWidthIn * 2.54;
  const printHeightCm = printHeightIn * 2.54;

  let colorGuidance = 'Standard RGB profile compatible with DTF RIP software.';
  if (/CMYK/i.test(colorProfile)) {
    colorGuidance = 'CMYK source detected — verify vibrant blues/reds after RGB conversion.';
  } else if (/P3|Adobe|ProPhoto/i.test(colorProfile)) {
    colorGuidance = 'Wide-gamut profile — out-of-gamut colors will clip slightly in DTF CMYK+W ink.';
  }

  const maxSide = Math.max(width, height);
  let readiness: ImageFileInfo['readiness'] = 'upscale';
  let readinessLabel = 'Upscale Recommended for Full-Chest 300 DPI';
  if (maxSide >= 2400) {
    readiness = 'optimal';
    readinessLabel = 'Press-Ready at 300 DPI (Full Front / Back)';
  } else if (maxSide >= 1200) {
    readiness = 'moderate';
    readinessLabel = 'Ready for Left-Chest / Medium Print (2× Upscale for Oversized)';
  }

  return {
    fileName: fileName || 'imported-image.png',
    formatLabel,
    mimeType,
    fileSizeBytes,
    formattedSize: formatByteSize(fileSizeBytes),
    width,
    height,
    printWidthIn,
    printHeightIn,
    printWidthCm,
    printHeightCm,
    colorProfile,
    colorGuidance,
    hasAlphaChannel,
    readiness,
    readinessLabel,
  };
}
