import 'dotenv/config';
import express from 'express';
import path from 'path';
import { fileURLToPath } from 'url';
import { GoogleGenAI, ThinkingLevel, Type } from '@google/genai';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT) || 3000;
const ALLOWED_MIME_TYPES = new Set(['image/png', 'image/jpeg', 'image/webp']);
const ALLOWED_ASPECT_RATIOS = new Set(['1:1', '3:4', '4:3', '16:9', '9:16']);

const ASPECT_DIMENSIONS: Record<string, { width: number; height: number }> = {
  '1:1': { width: 1024, height: 1024 },
  '3:4': { width: 896, height: 1152 },
  '4:3': { width: 1152, height: 896 },
  '16:9': { width: 1344, height: 768 },
  '9:16': { width: 768, height: 1344 },
};

const FREE_GEMINI_MODEL = 'gemini-3.1-flash-lite';
const FREE_GEMINI_MODELS = ['gemini-3.1-flash-lite', 'gemini-4-hydrogen'] as const;

function getGeminiClient(): GoogleGenAI | null {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey || apiKey === 'MY_GEMINI_API_KEY') {
    return null;
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

function extractImagePart(response: unknown): { dataUrl: string } | null {
  const r = response as {
    candidates?: Array<{
      content?: {
        parts?: Array<{
          inlineData?: { data?: string; mimeType?: string };
        }>;
      };
    }>;
  };
  const parts = r.candidates?.[0]?.content?.parts ?? [];
  for (const part of parts) {
    if (part.inlineData?.data) {
      const mime = part.inlineData.mimeType ?? 'image/png';
      return { dataUrl: `data:${mime};base64,${part.inlineData.data}` };
    }
  }
  return null;
}

function sanitizeSvgMarkup(raw: string): string | null {
  const match = raw.match(/<svg[\s\S]*?<\/svg>/i);
  if (!match) return null;
  let svg = match[0];
  svg = svg.replace(/<script[\s\S]*?<\/script>/gi, '');
  svg = svg.replace(/<foreignObject[\s\S]*?<\/foreignObject>/gi, '');
  svg = svg.replace(/\son[a-z]+\s*=\s*(['"])[\s\S]*?\1/gi, '');
  svg = svg.replace(/(?:xlink:)?href\s*=\s*(['"])\s*(?:javascript:|https?:|\/\/)[\s\S]*?\1/gi, '');
  if (!svg.includes('xmlns=')) {
    svg = svg.replace('<svg', '<svg xmlns="http://www.w3.org/2000/svg"');
  }
  return svg;
}

function clampByte(n: unknown, fallback = 255): number {
  const v = Number(n);
  if (!Number.isFinite(v)) return fallback;
  return Math.max(0, Math.min(255, Math.round(v)));
}

function clampCoord(n: unknown, fallback: number): number {
  const v = Number(n);
  if (!Number.isFinite(v)) return fallback;
  return Math.max(0, Math.min(1000, Math.round(v)));
}

async function runFreeGeminiVisionGuide(
  ai: GoogleGenAI,
  imageBase64: string,
  safeMime: string,
  modeInstruction: string
): Promise<{
  modelUsed: string;
  ymin: number;
  xmin: number;
  ymax: number;
  xmax: number;
  fabricRgb: { r: number; g: number; b: number };
  fabricShadowRgb: { r: number; g: number; b: number };
  bgRgb: { r: number; g: number; b: number };
  isDarkGarment: boolean;
  detectedSummary: string;
} | null> {
  for (const modelName of FREE_GEMINI_MODELS) {
    try {
      const response = await ai.models.generateContent({
        model: modelName,
        contents: {
          parts: [
            {
              inlineData: {
                data: imageBase64,
                mimeType: safeMime,
              },
            },
            {
              text: [
                'You are a DTF apparel prepress vision analyzer.',
                modeInstruction,
                'Locate the exact bounding box of ONLY the printed graphic artwork on the garment (excluding neck tags, brand labels, sleeves without prints, hangers, and background) using normalized coordinates 0 to 1000.',
                'Also estimate the RGB color (0-255) of: (1) fabricR/G/B — the main flat garment fabric surrounding the print, (2) shadowR/G/B — the darker crease/shadow fabric color on the garment, and (3) bgR/G/B — the outer photo backdrop.',
              ].join(' '),
            },
          ],
        },
        config: {
          thinkingConfig: {
            thinkingLevel: modelName === 'gemini-3.1-flash-lite' ? ThinkingLevel.MINIMAL : ThinkingLevel.LOW,
          },
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              ymin: { type: Type.INTEGER, description: 'Top edge of printed artwork (0-1000)' },
              xmin: { type: Type.INTEGER, description: 'Left edge of printed artwork (0-1000)' },
              ymax: { type: Type.INTEGER, description: 'Bottom edge of printed artwork (0-1000)' },
              xmax: { type: Type.INTEGER, description: 'Right edge of printed artwork (0-1000)' },
              fabricR: { type: Type.INTEGER },
              fabricG: { type: Type.INTEGER },
              fabricB: { type: Type.INTEGER },
              shadowR: { type: Type.INTEGER },
              shadowG: { type: Type.INTEGER },
              shadowB: { type: Type.INTEGER },
              bgR: { type: Type.INTEGER },
              bgG: { type: Type.INTEGER },
              bgB: { type: Type.INTEGER },
              isDarkGarment: { type: Type.BOOLEAN },
              detectedSummary: { type: Type.STRING },
            },
            required: [
              'ymin',
              'xmin',
              'ymax',
              'xmax',
              'fabricR',
              'fabricG',
              'fabricB',
              'shadowR',
              'shadowG',
              'shadowB',
              'bgR',
              'bgG',
              'bgB',
              'isDarkGarment',
              'detectedSummary',
            ],
          },
        },
      });

      const parsed = JSON.parse((response.text ?? '{}').trim()) as Record<string, unknown>;
      const ymin = clampCoord(parsed.ymin, 120);
      const xmin = clampCoord(parsed.xmin, 150);
      const ymax = Math.max(ymin + 80, clampCoord(parsed.ymax, 850));
      const xmax = Math.max(xmin + 80, clampCoord(parsed.xmax, 850));

      return {
        modelUsed: modelName,
        ymin,
        xmin,
        ymax: Math.min(1000, ymax),
        xmax: Math.min(1000, xmax),
        fabricRgb: {
          r: clampByte(parsed.fabricR, 240),
          g: clampByte(parsed.fabricG, 240),
          b: clampByte(parsed.fabricB, 240),
        },
        fabricShadowRgb: {
          r: clampByte(parsed.shadowR, 210),
          g: clampByte(parsed.shadowG, 210),
          b: clampByte(parsed.shadowB, 210),
        },
        bgRgb: {
          r: clampByte(parsed.bgR, 250),
          g: clampByte(parsed.bgG, 250),
          b: clampByte(parsed.bgB, 250),
        },
        isDarkGarment: Boolean(parsed.isDarkGarment),
        detectedSummary: String(parsed.detectedSummary ?? 'Printed garment artwork')
          .trim()
          .replace(/\.+$/, '')
          .slice(0, 140),
      };
    } catch (err) {
      console.error(`Free Gemini Vision (${modelName}) error:`, err instanceof Error ? err.message : err);
    }
  }
  return null;
}

async function fetchPublicImageFallback(
  prompt: string,
  aspectRatio: string
): Promise<{ dataUrl: string; width: number; height: number } | null> {
  const dims = ASPECT_DIMENSIONS[aspectRatio] ?? ASPECT_DIMENSIONS['1:1'];
  const seed = Math.floor(Math.random() * 1000000);
  const encoded = encodeURIComponent(prompt.slice(0, 450));
  const url = `https://image.pollinations.ai/prompt/${encoded}?width=${dims.width}&height=${dims.height}&seed=${seed}&nologo=true&enhance=false`;

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 14000);

  try {
    const res = await fetch(url, {
      signal: controller.signal,
      headers: { Accept: 'image/*' },
    });
    if (!res.ok) return null;
    const contentType = res.headers.get('content-type') || 'image/jpeg';
    if (!contentType.startsWith('image/')) return null;
    const arrayBuffer = await res.arrayBuffer();
    if (arrayBuffer.byteLength < 1024) return null;
    const base64 = Buffer.from(arrayBuffer).toString('base64');
    return {
      dataUrl: `data:${contentType.split(';')[0]};base64,${base64}`,
      width: dims.width,
      height: dims.height,
    };
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

async function generateFreeGeminiSvgArtwork(
  ai: GoogleGenAI,
  prompt: string,
  stylePreset: string,
  styleDirective: string,
  width: number,
  height: number,
  referenceBase64?: string,
  referenceMimeType?: string
): Promise<string | null> {
  for (const modelName of FREE_GEMINI_MODELS) {
    try {
      const parts: Array<{ text: string } | { inlineData: { data: string; mimeType: string } }> = [];
      if (referenceBase64 && referenceBase64.length > 32) {
        parts.push({
          inlineData: {
            data: referenceBase64,
            mimeType: ALLOWED_MIME_TYPES.has(referenceMimeType ?? '') ? (referenceMimeType as string) : 'image/png',
          },
        });
      }
      parts.push({
        text: [
          `Design a rich, commercial Direct-to-Film (DTF) apparel graphic as standalone inline SVG markup with viewBox="0 0 ${width} ${height}".`,
          `Subject: ${prompt}.`,
          `Style preset: ${stylePreset} (${styleDirective}).`,
          'Requirements:',
          '- Start with a solid pure white background <rect width="100%" height="100%" fill="#FFFFFF"/>.',
          '- Create bold, layered vector artwork centered with clean margins: crisp outer sticker/ink contour, rich gradients (<defs>), high-contrast shapes, dynamic illustration paths, and clean bold typography if the prompt mentions text.',
          '- Output ONLY the raw <svg ...>...</svg> markup with no markdown fences or explanation.',
        ].join('\n'),
      });

      const response = await ai.models.generateContent({
        model: modelName,
        contents: { parts },
        config: {
          thinkingConfig: {
            thinkingLevel: modelName === 'gemini-3.1-flash-lite' ? ThinkingLevel.MINIMAL : ThinkingLevel.LOW,
          },
        },
      });
      const svg = sanitizeSvgMarkup(response.text ?? '');
      if (svg) return svg;
    } catch (err) {
      console.error(`Free Gemini SVG (${modelName}) error:`, err instanceof Error ? err.message : err);
    }
  }
  return null;
}

async function startServer() {
  const app = express();
  app.use(express.json({ limit: '25mb' }));

  app.get('/api/health', (_req, res) => {
    res.json({
      ok: true,
      geminiConfigured: Boolean(getGeminiClient()),
      freeVisionModel: FREE_GEMINI_MODEL,
    });
  });

  app.post('/api/gemini/extract', async (req, res) => {
    const {
      imageBase64,
      mimeType = 'image/png',
      mode = 'auto',
      customInstructions = '',
      systemPrompt = '',
      backgroundMode = 'transparent',
    } = req.body ?? {};

    if (typeof imageBase64 !== 'string' || imageBase64.length < 32) {
      res.status(400).json({ ok: false, error: 'Missing or invalid garment image data.' });
      return;
    }

    const safeMime = ALLOWED_MIME_TYPES.has(mimeType) ? mimeType : 'image/png';
    const ai = getGeminiClient();

    if (!ai) {
      res.json({
        ok: false,
        fallback: true,
        reason: 'Using built-in client-side DTF print isolator.',
      });
      return;
    }

    const modeInstructions: Record<string, string> = {
      auto: 'Automatically detect and separate the primary printed graphic artwork from the garment into one clean flattened 2D layout, completely removing the garment fabric and background.',
      full: 'Separate ALL visible printed graphic designs across the garment (including both the center torso graphic and any matching sleeve prints) into one clean flattened 2D layout, completely removing the garment fabric and background.',
      front: 'Locate and separate strictly the front / chest printed graphic design only; completely exclude sleeve prints, neck labels, and background markings.',
      back: 'Locate and separate strictly the back, sleeve, or leg printed artwork design only; exclude unrelated garment seams and labels.',
      custom: `Focus strictly on this custom garment area: ${String(customInstructions).slice(0, 300) || 'primary printed artwork'}.`,
    };

    const modeInstruction = modeInstructions[mode] ?? modeInstructions.auto;
    const bgLine =
      backgroundMode === 'transparent'
        ? 'Place the restored HD artwork cleanly on a SOLID PURE WHITE (#FFFFFF) background with crisp outer contours (do NOT draw any checkerboard pattern into the image) so it converts cleanly to transparent PNG.'
        : 'Place the restored HD artwork cleanly on a solid pure white (#FFFFFF) background with crisp outer contours.';

    const composedPrompt = [
      String(systemPrompt).slice(0, 2000),
      modeInstruction,
      bgLine,
    ]
      .filter(Boolean)
      .join('\n\n');

    // Step 1: Native Gemini Image-to-Image HD extraction (Google Flow–style generative redraw, active automatically with a billing-enabled API key)
    try {
      const response = await ai.models.generateContent({
        model: 'gemini-3.1-flash-lite-image',
        contents: {
          parts: [
            {
              inlineData: {
                data: imageBase64,
                mimeType: safeMime,
              },
            },
            {
              text: composedPrompt,
            },
          ],
        },
      });

      const extracted = extractImagePart(response);
      if (extracted) {
        res.json({
          ok: true,
          source: 'gemini',
          imageDataUrl: extracted.dataUrl,
        });
        return;
      }
    } catch {
      // Billing-enabled key not attached -> smoothly fall through to Free Gemini Vision
    }

    // Step 2: Free-tier Gemini Vision (gemini-3.1-flash-lite) guided print detection & RGBA fabric isolation
    const visionModePrompt = [
      mode === 'full' || mode === 'auto'
        ? 'Locate the tight bounding box covering ALL printed graphics on the garment (including torso and sleeve prints if present, excluding blank outer background and neck tags).'
        : modeInstruction,
      systemPrompt ? `Prepress instruction: ${String(systemPrompt).slice(0, 600)}` : '',
    ]
      .filter(Boolean)
      .join(' ');

    const visionGuide = await runFreeGeminiVisionGuide(ai, imageBase64, safeMime, visionModePrompt);
    if (visionGuide) {
      res.json({
        ok: true,
        source: 'gemini-vision',
        visionGuide,
        notice: `Extracted with Free Gemini Vision (${visionGuide.modelUsed}): ${visionGuide.detectedSummary}. (For Google Flow–style HD AI redrawing, attach a billing-enabled Gemini API key in Settings > Secrets.)`,
      });
      return;
    }

    // Step 3: Built-in client-side HTML5 Canvas isolator fallback
    res.json({
      ok: false,
      fallback: true,
      reason: 'Activated built-in client-side HTML5 Canvas DTF print isolator.',
    });
  });

  app.post('/api/gemini/studio-generate', async (req, res) => {
    const {
      mode = 'text-to-image',
      prompt = '',
      stylePreset = 'DTF Vector Sticker',
      styleDirective = '',
      aspectRatio = '1:1',
      referenceBase64 = '',
      referenceMimeType = 'image/png',
    } = req.body ?? {};

    const cleanPrompt = String(prompt).trim().slice(0, 1000);
    if (!cleanPrompt) {
      res.status(400).json({ ok: false, error: 'Prompt is required.' });
      return;
    }

    const safeAspect = ALLOWED_ASPECT_RATIOS.has(aspectRatio) ? aspectRatio : '1:1';
    const dims = ASPECT_DIMENSIONS[safeAspect];
    const fullPrompt = `${cleanPrompt}. Style: ${String(stylePreset).slice(0, 80)} — ${String(styleDirective).slice(0, 400)}. Commercial DTF apparel print graphic centered cleanly on a solid pure white #FFFFFF background, sharp opaque ink edges, no t-shirt mockup, no watermarks.`;

    const ai = getGeminiClient();

    // Step 1: Native Gemini Image generation (active automatically with a billing-enabled API key)
    if (ai) {
      try {
        const parts: Array<{ text: string } | { inlineData: { data: string; mimeType: string } }> = [];
        if (mode === 'image-to-image' && typeof referenceBase64 === 'string' && referenceBase64.length > 32) {
          const safeRefMime = ALLOWED_MIME_TYPES.has(referenceMimeType) ? referenceMimeType : 'image/png';
          parts.push({
            inlineData: {
              data: referenceBase64,
              mimeType: safeRefMime,
            },
          });
        }
        parts.push({ text: fullPrompt });

        const response = await ai.models.generateContent({
          model: 'gemini-3.1-flash-lite-image',
          contents: { parts },
          config: {
            imageConfig: {
              aspectRatio: safeAspect as '1:1' | '3:4' | '4:3' | '16:9' | '9:16',
            },
          },
        });

        const generated = extractImagePart(response);
        if (generated) {
          res.json({
            ok: true,
            source: 'gemini',
            imageDataUrl: generated.dataUrl,
            width: dims.width,
            height: dims.height,
          });
          return;
        }
      } catch {
        // Fall through smoothly to Free Gemini pipeline
      }
    }

    // Primary: Free Gemini (gemini-3.1-flash-lite) prompt/reference refinement + free raster renderer
    let refinedPrompt = fullPrompt;
    if (ai) {
      try {
        const refParts: Array<{ text: string } | { inlineData: { data: string; mimeType: string } }> = [];
        if (mode === 'image-to-image' && typeof referenceBase64 === 'string' && referenceBase64.length > 32) {
          const safeRefMime = ALLOWED_MIME_TYPES.has(referenceMimeType) ? referenceMimeType : 'image/png';
          refParts.push({
            inlineData: {
              data: referenceBase64,
              mimeType: safeRefMime,
            },
          });
        }
        refParts.push({
          text: `Rewrite this into a single concise, vivid 40-word image generation prompt for a commercial DTF apparel graphic isolated on a pure white #FFFFFF background (no t-shirt mockup, no watermarks). Style: ${stylePreset}. Request: ${cleanPrompt}`,
        });
        const refineResp = await ai.models.generateContent({
          model: FREE_GEMINI_MODEL,
          contents: { parts: refParts },
          config: {
            thinkingConfig: { thinkingLevel: ThinkingLevel.MINIMAL },
          },
        });
        const text = (refineResp.text ?? '').trim();
        if (text.length > 10) {
          refinedPrompt = `${text}, isolated on pure white background, no t-shirt mockup`;
        }
      } catch {
        // Keep base fullPrompt
      }
    }

    const publicFallback = await fetchPublicImageFallback(refinedPrompt, safeAspect);
    if (publicFallback) {
      res.json({
        ok: true,
        source: 'public-api',
        imageDataUrl: publicFallback.dataUrl,
        width: publicFallback.width,
        height: publicFallback.height,
        notice: ai
          ? `Generated with Free Gemini (${FREE_GEMINI_MODEL}) + free raster image engine.`
          : 'Generated via free public image renderer.',
      });
      return;
    }

    // Secondary: Free Gemini (gemini-3.1-flash-lite) press-ready vector SVG DTF renderer
    if (ai) {
      const svgMarkup = await generateFreeGeminiSvgArtwork(
        ai,
        cleanPrompt,
        String(stylePreset).slice(0, 80),
        String(styleDirective).slice(0, 400),
        dims.width,
        dims.height,
        mode === 'image-to-image' ? referenceBase64 : undefined,
        referenceMimeType
      );
      if (svgMarkup) {
        res.json({
          ok: true,
          source: 'gemini',
          svgMarkup,
          width: dims.width,
          height: dims.height,
          notice: `Generated as a press-ready vector DTF graphic using Free Gemini (${FREE_GEMINI_MODEL}).`,
        });
        return;
      }
    }

    // Tertiary: Built-in browser canvas synthesizer
    res.json({
      ok: false,
      fallback: true,
      reason: 'Using built-in client-side DTF graphic studio renderer.',
    });
  });

  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(__dirname, 'dist');
    app.use(express.static(distPath));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`InkExtract server running at http://0.0.0.0:${PORT}`);
  });
}

startServer();
