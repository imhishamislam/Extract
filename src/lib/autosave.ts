export const EXTRACTOR_AUTOSAVE_KEY = 'inkextract_autosave_extractor_v1';
export const STUDIO_AUTOSAVE_KEY = 'inkextract_autosave_studio_v1';
export const AUTOSAVE_INTERVAL_MS = 30_000;

export interface ExtractorAutosaveDraft {
  savedAt: number;
  sourceDataUrl: string;
  sourceName: string;
  sourceFileSize?: number;
  isBuiltInSample: boolean;
  mode: 'full' | 'front' | 'back' | 'custom' | null;
  customInstructions: string;
  backgroundMode: 'transparent' | 'white';
  knockoutTolerance: number;
  inkSharpness: boolean;
  systemPrompt: string;
}

export interface StudioAutosaveDraft {
  savedAt: number;
  mode: 'text-to-image' | 'image-to-image';
  prompt: string;
  stylePresetId: string;
  aspectRatio: '1:1' | '3:4' | '4:3' | '16:9' | '9:16';
  referenceDataUrl: string;
  referenceName: string;
  referenceFileSize?: number;
}

export function saveAutosaveDraft<T extends { savedAt: number }>(
  key: string,
  draft: T,
  fallbackWithoutHeavyImage?: T
): { ok: boolean; savedAt: number; trimmedImage?: boolean } {
  try {
    localStorage.setItem(key, JSON.stringify(draft));
    return { ok: true, savedAt: draft.savedAt };
  } catch {
    if (fallbackWithoutHeavyImage) {
      try {
        localStorage.setItem(key, JSON.stringify(fallbackWithoutHeavyImage));
        return { ok: true, savedAt: fallbackWithoutHeavyImage.savedAt, trimmedImage: true };
      } catch {
        return { ok: false, savedAt: draft.savedAt };
      }
    }
    return { ok: false, savedAt: draft.savedAt };
  }
}

export function loadAutosaveDraft<T extends { savedAt: number }>(key: string): T | null {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as T;
    if (!parsed || typeof parsed.savedAt !== 'number') return null;
    return parsed;
  } catch {
    return null;
  }
}

export function clearAutosaveDraft(key: string): void {
  try {
    localStorage.removeItem(key);
  } catch {
    // Ignore storage errors
  }
}

export function formatAutosaveTime(timestamp: number): string {
  try {
    return new Date(timestamp).toLocaleTimeString([], {
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
    });
  } catch {
    return 'just now';
  }
}
