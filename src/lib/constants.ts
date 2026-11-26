export const ASSETS = {
  sampleGarment: './src/assets/images/sample_garment_hoodie_1795710870454.jpg',
  sampleExtracted: './src/assets/images/sample_dtf_extracted_1795710869438.jpg',
  heroStudio: './src/assets/images/hero_print_studio_1795710871075.jpg',
  studioShowcase: './src/assets/images/studio_showcase_art_1795710871377.jpg',
} as const;

export const DEFAULT_EXTRACTION_SYSTEM_PROMPT = `You are a precision Direct-to-Film (DTF) prepress artwork restoration and extraction specialist.
Just separate the printed design from the uploaded garment photograph and restore it into crisp HD print-ready artwork.
Mandatory rules:
1. Completely remove the garment, cotton/fleece fabric texture, weave grain, folds, creases, wrinkles, lighting shadows, mannequin/model, and surrounding studio background.
2. Completely remove all brand tags, woven neck labels, hang tags, garment seams, collar ribbing, logos outside the print area, and watermarks.
3. Convert the entire extracted design into sharp HD quality: remove blurriness, JPEG compression noise, and pixelated or broken outlines, refining every stroke and edge to look crisp, clean, and polished.
4. Flatten perspective distortion into a straight-on 2D orthographic production layout while preserving exact typography, shading, distress texture, and original ink colors.
5. Output the isolated artwork cleanly centered on a SOLID PURE WHITE (#FFFFFF) background with crisp outer contours (NEVER draw a fake gray-and-white checkerboard pattern into the image) so it converts cleanly to true transparent PNG.`;

export type ExtractionModeId = 'full' | 'front' | 'back' | 'custom';

export interface ExtractionModeOption {
  id: ExtractionModeId;
  label: string;
  shortDesc: string;
}

export const EXTRACTION_MODES: ExtractionModeOption[] = [
  {
    id: 'full',
    label: 'Full Print Layout',
    shortDesc: 'Extract the complete visible graphic layout across the garment.',
  },
  {
    id: 'front',
    label: 'Front / Chest Design Only',
    shortDesc: 'Isolate center-chest or pocket prints and discard peripheral details.',
  },
  {
    id: 'back',
    label: 'Back / Sleeve / Leg Design Only',
    shortDesc: 'Target oversized back prints, sleeve hits, or pant-leg graphics.',
  },
  {
    id: 'custom',
    label: 'Custom Area Focus',
    shortDesc: 'Specify exact coordinates, text, or graphic elements to extract.',
  },
];

export type AspectRatioOption = '1:1' | '3:4' | '4:3' | '16:9' | '9:16';

export const ASPECT_RATIOS: Array<{ id: AspectRatioOption; label: string; ratioHint: string }> = [
  { id: '1:1', label: '1:1', ratioHint: 'Square Chest' },
  { id: '3:4', label: '3:4', ratioHint: 'Vertical Tee' },
  { id: '4:3', label: '4:3', ratioHint: 'Wide Crest' },
  { id: '16:9', label: '16:9', ratioHint: 'Banner Hit' },
  { id: '9:16', label: '9:16', ratioHint: 'Sleeve / Tall' },
];

export interface StylePreset {
  id: string;
  name: string;
  tagline: string;
  directive: string;
  accentHex: string;
}

export const STUDIO_STYLE_PRESETS: StylePreset[] = [
  {
    id: 'dtf-vector-sticker',
    name: 'DTF Vector Sticker',
    tagline: 'Die-cut bold contour, flat opaque ink fills',
    directive:
      'Crisp die-cut DTF vector sticker art, thick clean contour outline, vibrant flat spot colors, print-ready sharp edges',
    accentHex: '#1D4ED8',
  },
  {
    id: 'vintage-90s-tee',
    name: 'Vintage 90s Tee',
    tagline: 'Bootleg halftone distress, retro athletic ink',
    directive:
      'Authentic 1990s vintage streetwear graphic tee illustration, subtle halftone dot shading, bold distressed athletic serif typography',
    accentHex: '#DC2626',
  },
  {
    id: '3d-pixar-toy',
    name: '3D Pixar Toy',
    tagline: 'Sculpted vinyl character, crisp studio rim light',
    directive:
      'Stylized collectible 3D animated character toy sculpture, smooth matte vinyl shading, clean silhouette, vibrant commercial color palette',
    accentHex: '#2563EB',
  },
  {
    id: 'cyberpunk-neon',
    name: 'Cyberpunk Neon',
    tagline: 'High-contrast electric glow, mecha chrome lines',
    directive:
      'Futuristic cyberpunk streetwear emblem, sharp technical linework, electric cobalt and crimson highlights, crisp isolated silhouette',
    accentHex: '#0284C7',
  },
  {
    id: 'anime-cel-shaded',
    name: 'Anime Cel-Shaded',
    tagline: 'Sharp ink lineart, crisp two-tone cel shadows',
    directive:
      'Japanese anime key visual cel-shaded illustration, crisp black ink outlines, bold dynamic composition, clean color blocks',
    accentHex: '#E11D48',
  },
  {
    id: 'embroidery-patch',
    name: 'Embroidery Patch',
    tagline: 'Merrowed satin stitch border, woven thread detail',
    directive:
      'High-detail woven embroidered twill patch badge, realistic satin merrowed border stitching, dimensional thread texture, isolated badge',
    accentHex: '#0F766E',
  },
  {
    id: '3d-puff-print',
    name: '3D Puff Print',
    tagline: 'Raised plastisol ink relief, bold rounded edges',
    directive:
      'Raised 3D puff screen-print graphic typography and icon, tactile matte plastisol elevation with crisp shadow bevels',
    accentHex: '#4F46E5',
  },
  {
    id: 'watercolor-ink',
    name: 'Watercolor Ink',
    tagline: 'Expressive pigment washes, fine technical ink',
    directive:
      'Editorial watercolor pigment wash layered with sharp archival ink linework, vivid translucent color bleeds, clean white edges',
    accentHex: '#0369A1',
  },
  {
    id: 'minimalist-line-art',
    name: 'Minimalist Line Art',
    tagline: 'Single-weight monoline precision, clean geometry',
    directive:
      'Minimalist monoline vector illustration, balanced negative space, crisp uniform stroke weight, modern architectural clarity',
    accentHex: '#0F172A',
  },
  {
    id: 'streetwear-graffiti',
    name: 'Streetwear Graffiti',
    tagline: 'Wildstyle hand-lettering, bold aerosol drips',
    directive:
      'Urban streetwear graffiti piece, dynamic wildstyle lettering, bold high-contrast outlines, sharp paint splatter accents',
    accentHex: '#B91C1C',
  },
  {
    id: 'comic-pop-art',
    name: 'Comic Pop Art',
    tagline: 'Ben-Day halftone dots, heavy inked panels',
    directive:
      'Classic pop-art comic illustration, bold black brush inking, Ben-Day halftone dot patterns, punchy primary CMYK ink colors',
    accentHex: '#CA8A04',
  },
  {
    id: 'engraved-woodcut',
    name: 'Engraved Woodcut',
    tagline: 'Heritage linocut hatching, fine etching lines',
    directive:
      'Detailed vintage woodcut engraving and linocut printmaking illustration, intricate cross-hatching, bold archival ink contrast',
    accentHex: '#334155',
  },
];

export interface ApparelSwatch {
  id: string;
  name: string;
  hex: string;
  shadeHex: string;
  isDark: boolean;
}

export const APPAREL_SWATCHES: ApparelSwatch[] = [
  { id: 'black', name: 'Black', hex: '#14171D', shadeHex: '#090B0E', isDark: true },
  { id: 'white', name: 'White', hex: '#F8FAFC', shadeHex: '#CBD5E1', isDark: false },
  { id: 'navy', name: 'Navy', hex: '#172554', shadeHex: '#0C1433', isDark: true },
  { id: 'crimson', name: 'Crimson', hex: '#991B1B', shadeHex: '#631010', isDark: true },
  { id: 'forest', name: 'Forest Green', hex: '#14532D', shadeHex: '#0B311A', isDark: true },
  { id: 'heather', name: 'Heather Gray', hex: '#94A3B8', shadeHex: '#64748B', isDark: false },
];

export interface GangSheetPreset {
  id: string;
  label: string;
  widthIn: number;
  heightIn: number;
  description: string;
}

export const GANG_SHEET_SIZES: GangSheetPreset[] = [
  { id: '13x19', label: '13" × 19"', widthIn: 13, heightIn: 19, description: 'A3+ Desktop DTF Sheet' },
  { id: '22x24', label: '22" × 24"', widthIn: 22, heightIn: 24, description: 'Short Roll Production' },
  { id: '22x60', label: '22" × 60"', widthIn: 22, heightIn: 60, description: '5-Foot Commercial Roll' },
];
