import type {
  CaptionSize,
  CaptionWord,
  CinematicGlowConfig,
  CinematicGlowFontFamily,
  CinematicGlowFontWeight,
  CinematicGlowPresetId,
  CinematicGlowTimingCurve,
} from '../types.ts';
import { hexToRgb, splitBeatIntoTwoLines } from './neonOutline.ts';

export interface ResolvedCinematicGlowConfig {
  presetId: CinematicGlowPresetId;
  // Font
  line1FontFamily: CinematicGlowFontFamily;
  line2FontFamily: CinematicGlowFontFamily;
  fontWeight: CinematicGlowFontWeight;
  fontSize: number;
  line1Size: number;
  line2Size: number;
  letterSpacing: number;
  lineSpacing: number;
  uppercase: boolean;
  // Glow
  glowEnabled: boolean;
  separateGlowPerLine: boolean;
  glowColor: string;
  line1GlowColor: string;
  line2GlowColor: string;
  glowIntensity: number;
  glowRadius: number;
  glowSpread: number;
  glowOpacity: number;
  glowBlur: number;
  // Shadow
  shadowEnabled: boolean;
  shadowColor: string;
  shadowOpacity: number;
  shadowBlur: number;
  shadowOffsetX: number;
  shadowOffsetY: number;
  // Stroke
  strokeEnabled: boolean;
  strokeColor: string;
  strokeThickness: number;
  strokeOpacity: number;
  // Animation
  wordRevealSpeed: number;
  entranceDuration: number;
  exitDuration: number;
  glowTransitionSpeed: number;
  animationTiming: CinematicGlowTimingCurve;
  holdDuration: number;
  lightningGraphicEnabled: boolean;
  lightningGraphicScale: number;
  lightningGraphicOffsetX: number;
  lightningGraphicOffsetY: number;
  // Color
  mainTextColor: string;
  secondaryTextColor: string;
  line1Color: string;
  line2Color: string;
  wordColors: Record<string, string>;
  dynamicTextColors: boolean;
}

const VALID_FONTS = new Set<CinematicGlowFontFamily>([
  'Poppins',
  'Bebas Neue',
  'Barlow Condensed',
  'Metal Mania',
  'Pirata One',
  'New Rocker',
  'Cinzel Decorative',
  'Liberation Sans',
  'Noto Sans',
]);

export const CINEMATIC_GLOW_MIX_CYCLE: ReadonlyArray<
  Exclude<CinematicGlowPresetId, 'mix-all'>
> = ['emerald-cinematic', 'electric-thunder', 'purple-monster'];

export const CINEMATIC_GLOW_DYNAMIC_PALETTES: ReadonlyArray<{
  line1Color: string;
  line2Color: string;
  line1GlowColor: string;
  line2GlowColor: string;
}> = [
  { line1Color: '#FFFFFF', line2Color: '#6EE7B7', line1GlowColor: '#FFFFFF', line2GlowColor: '#34D399' },
  { line1Color: '#E0F2FE', line2Color: '#22D3EE', line1GlowColor: '#BAE6FD', line2GlowColor: '#0EA5E9' },
  { line1Color: '#FDF4FF', line2Color: '#C084FC', line1GlowColor: '#F5D0FE', line2GlowColor: '#9333EA' },
  { line1Color: '#FEF08A', line2Color: '#4ADE80', line1GlowColor: '#FDE047', line2GlowColor: '#22C55E' },
  { line1Color: '#BAE6FD', line2Color: '#FACC15', line1GlowColor: '#38BDF8', line2GlowColor: '#EAB308' },
  { line1Color: '#FFE4E6', line2Color: '#F472B6', line1GlowColor: '#FDA4AF', line2GlowColor: '#EC4899' },
  { line1Color: '#DCFCE7', line2Color: '#38BDF8', line1GlowColor: '#86EFAC', line2GlowColor: '#0284C7' },
  { line1Color: '#FDE68A', line2Color: '#FB7185', line1GlowColor: '#F59E0B', line2GlowColor: '#F43F5E' },
];

const VALID_PRESETS = new Set<CinematicGlowPresetId>([
  'emerald-cinematic',
  'electric-thunder',
  'purple-monster',
  'mix-all',
]);

const REFERENCE_PRESETS: Record<CinematicGlowPresetId, ResolvedCinematicGlowConfig> = {
  'emerald-cinematic': {
    presetId: 'emerald-cinematic',
    line1FontFamily: 'Poppins',
    line2FontFamily: 'Poppins',
    fontWeight: 'bold',
    fontSize: 0.96,
    line1Size: 1.0,
    line2Size: 0.98,
    letterSpacing: 0.08,
    lineSpacing: 6,
    uppercase: true,
    glowEnabled: true,
    separateGlowPerLine: true,
    glowColor: '#34D399',
    line1GlowColor: '#FFFFFF',
    line2GlowColor: '#4ADE80',
    glowIntensity: 1.15,
    glowRadius: 15,
    glowSpread: 1.15,
    glowOpacity: 0.88,
    glowBlur: 14,
    shadowEnabled: false,
    shadowColor: '#000000',
    shadowOpacity: 0.65,
    shadowBlur: 8,
    shadowOffsetX: 0,
    shadowOffsetY: 3,
    strokeEnabled: false,
    strokeColor: '#000000',
    strokeThickness: 1.2,
    strokeOpacity: 0.9,
    wordRevealSpeed: 1.0,
    entranceDuration: 0.24,
    exitDuration: 0.28,
    glowTransitionSpeed: 1.0,
    animationTiming: 'ease-out',
    holdDuration: 0.85,
    lightningGraphicEnabled: false,
    lightningGraphicScale: 1.0,
    lightningGraphicOffsetX: 0,
    lightningGraphicOffsetY: 0,
    mainTextColor: '#FFFFFF',
    secondaryTextColor: '#6EE7B7',
    line1Color: '#FFFFFF',
    line2Color: '#6EE7B7',
    wordColors: {},
    dynamicTextColors: false,
  },
  'electric-thunder': {
    presetId: 'electric-thunder',
    line1FontFamily: 'Bebas Neue',
    line2FontFamily: 'Metal Mania',
    fontWeight: 'bold',
    fontSize: 1.0,
    line1Size: 0.94,
    line2Size: 1.44,
    letterSpacing: 0.05,
    lineSpacing: -2,
    uppercase: true,
    glowEnabled: true,
    separateGlowPerLine: true,
    glowColor: '#0EA5E9',
    line1GlowColor: '#FFFFFF',
    line2GlowColor: '#0EA5E9',
    glowIntensity: 1.25,
    glowRadius: 19,
    glowSpread: 1.15,
    glowOpacity: 0.88,
    glowBlur: 18,
    shadowEnabled: false,
    shadowColor: '#000000',
    shadowOpacity: 0.65,
    shadowBlur: 8,
    shadowOffsetX: 0,
    shadowOffsetY: 3,
    strokeEnabled: false,
    strokeColor: '#000000',
    strokeThickness: 1.2,
    strokeOpacity: 0.9,
    wordRevealSpeed: 1.05,
    entranceDuration: 0.22,
    exitDuration: 0.28,
    glowTransitionSpeed: 1.05,
    animationTiming: 'ease-out',
    holdDuration: 0.9,
    lightningGraphicEnabled: true,
    lightningGraphicScale: 1.0,
    lightningGraphicOffsetX: 0,
    lightningGraphicOffsetY: 0,
    mainTextColor: '#FFFFFF',
    secondaryTextColor: '#22D3EE',
    line1Color: '#FFFFFF',
    line2Color: '#22D3EE',
    wordColors: {},
    dynamicTextColors: false,
  },
  'purple-monster': {
    presetId: 'purple-monster',
    line1FontFamily: 'Poppins',
    line2FontFamily: 'Metal Mania',
    fontWeight: 'bold',
    fontSize: 0.98,
    line1Size: 0.84,
    line2Size: 1.48,
    letterSpacing: 0.07,
    lineSpacing: 1,
    uppercase: true,
    glowEnabled: true,
    separateGlowPerLine: true,
    glowColor: '#9333EA',
    line1GlowColor: '#FFFFFF',
    line2GlowColor: '#7E22CE',
    glowIntensity: 1.25,
    glowRadius: 20,
    glowSpread: 1.18,
    glowOpacity: 0.88,
    glowBlur: 18,
    shadowEnabled: false,
    shadowColor: '#000000',
    shadowOpacity: 0.65,
    shadowBlur: 8,
    shadowOffsetX: 0,
    shadowOffsetY: 3,
    strokeEnabled: false,
    strokeColor: '#000000',
    strokeThickness: 1.2,
    strokeOpacity: 0.9,
    wordRevealSpeed: 1.0,
    entranceDuration: 0.24,
    exitDuration: 0.28,
    glowTransitionSpeed: 1.0,
    animationTiming: 'ease-out',
    holdDuration: 0.9,
    lightningGraphicEnabled: false,
    lightningGraphicScale: 1.0,
    lightningGraphicOffsetX: 0,
    lightningGraphicOffsetY: 0,
    mainTextColor: '#FFFFFF',
    secondaryTextColor: '#A855F7',
    line1Color: '#FFFFFF',
    line2Color: '#A855F7',
    wordColors: {},
    dynamicTextColors: false,
  },
  'mix-all': {
    presetId: 'mix-all',
    line1FontFamily: 'Poppins',
    line2FontFamily: 'Poppins',
    fontWeight: 'bold',
    fontSize: 0.98,
    line1Size: 1.0,
    line2Size: 1.15,
    letterSpacing: 0.07,
    lineSpacing: 4,
    uppercase: true,
    glowEnabled: true,
    separateGlowPerLine: true,
    glowColor: '#34D399',
    line1GlowColor: '#FFFFFF',
    line2GlowColor: '#4ADE80',
    glowIntensity: 1.22,
    glowRadius: 18,
    glowSpread: 1.16,
    glowOpacity: 0.88,
    glowBlur: 16,
    shadowEnabled: false,
    shadowColor: '#000000',
    shadowOpacity: 0.65,
    shadowBlur: 8,
    shadowOffsetX: 0,
    shadowOffsetY: 3,
    strokeEnabled: false,
    strokeColor: '#000000',
    strokeThickness: 1.2,
    strokeOpacity: 0.9,
    wordRevealSpeed: 1.02,
    entranceDuration: 0.23,
    exitDuration: 0.28,
    glowTransitionSpeed: 1.0,
    animationTiming: 'ease-out',
    holdDuration: 0.88,
    lightningGraphicEnabled: true,
    lightningGraphicScale: 1.0,
    lightningGraphicOffsetX: 0,
    lightningGraphicOffsetY: 0,
    mainTextColor: '#FFFFFF',
    secondaryTextColor: '#6EE7B7',
    line1Color: '#FFFFFF',
    line2Color: '#6EE7B7',
    wordColors: {},
    dynamicTextColors: true,
  },
};

export const CINEMATIC_GLOW_PRESET_META: Array<{
  id: CinematicGlowPresetId;
  label: string;
  subtitle: string;
  sampleLine1: string;
  sampleLine2: string;
  accentHex: string;
}> = [
  {
    id: 'emerald-cinematic',
    label: 'Emerald Cinematic',
    subtitle: 'White + Emerald Glow',
    sampleLine1: 'WHAT AM I DOING',
    sampleLine2: 'I AM NOT AN AVENGER',
    accentHex: '#6EE7B7',
  },
  {
    id: 'electric-thunder',
    label: 'Electric Thunder',
    subtitle: 'Blue Fantasy + Hammer',
    sampleLine1: 'GOD OF',
    sampleLine2: 'THUNDER',
    accentHex: '#22D3EE',
  },
  {
    id: 'purple-monster',
    label: 'Purple Monster',
    subtitle: 'Violet Gothic Bloom',
    sampleLine1: 'I AM NOT',
    sampleLine2: 'A MONSTER',
    accentHex: '#A855F7',
  },
  {
    id: 'mix-all',
    label: 'Mix All 3 Styles',
    subtitle: 'Cycles 3 Looks + Fresh Colors',
    sampleLine1: 'GOD OF',
    sampleLine2: 'THUNDER',
    accentHex: '#22D3EE',
  },
];

export const CINEMATIC_GLOW_FONT_OPTIONS: Array<{
  id: CinematicGlowFontFamily;
  label: string;
}> = [
  { id: 'Poppins', label: 'Poppins Geometric Sans' },
  { id: 'Bebas Neue', label: 'Bebas Neue Condensed' },
  { id: 'Barlow Condensed', label: 'Barlow Condensed' },
  { id: 'Metal Mania', label: 'Metal Mania (Jagged Fantasy)' },
  { id: 'Pirata One', label: 'Pirata One (Gothic Fantasy)' },
  { id: 'New Rocker', label: 'New Rocker (Razor Display)' },
  { id: 'Cinzel Decorative', label: 'Cinzel Decorative Serif' },
  { id: 'Liberation Sans', label: 'Liberation Sans' },
  { id: 'Noto Sans', label: 'Noto Sans' },
];

export function getDefaultCinematicGlowConfig(
  presetId: CinematicGlowPresetId = 'emerald-cinematic'
): ResolvedCinematicGlowConfig {
  const safeId = VALID_PRESETS.has(presetId) ? presetId : 'emerald-cinematic';
  const base = REFERENCE_PRESETS[safeId];
  return {
    ...base,
    wordColors: { ...base.wordColors },
  };
}

function clampVal(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

function sanitizeHexColor(raw: unknown, fallback: string): string {
  if (typeof raw === 'string' && /^#[0-9a-fA-F]{6}$/.test(raw.trim())) {
    return raw.trim().toUpperCase();
  }
  return fallback;
}

export function resolveCinematicGlowConfig(
  raw?: CinematicGlowConfig | null,
  fallbackPreset: CinematicGlowPresetId = 'emerald-cinematic'
): ResolvedCinematicGlowConfig {
  const presetId: CinematicGlowPresetId =
    raw?.presetId && VALID_PRESETS.has(raw.presetId) ? raw.presetId : fallbackPreset;
  const d = getDefaultCinematicGlowConfig(presetId);

  const rawWordColors: Record<string, string> = {};
  if (raw?.wordColors && typeof raw.wordColors === 'object') {
    for (const [k, v] of Object.entries(raw.wordColors)) {
      if (typeof k === 'string' && k.length > 0 && k.length < 80 && /^#[0-9a-fA-F]{6}$/.test(String(v))) {
        rawWordColors[k] = String(v).toUpperCase();
      }
    }
  }

  const mainTextColor = sanitizeHexColor(raw?.mainTextColor, d.mainTextColor);
  const secondaryTextColor = sanitizeHexColor(raw?.secondaryTextColor, d.secondaryTextColor);

  return {
    presetId,
    line1FontFamily:
      raw?.line1FontFamily && VALID_FONTS.has(raw.line1FontFamily)
        ? raw.line1FontFamily
        : d.line1FontFamily,
    line2FontFamily:
      raw?.line2FontFamily && VALID_FONTS.has(raw.line2FontFamily)
        ? raw.line2FontFamily
        : d.line2FontFamily,
    fontWeight:
      raw?.fontWeight === 'medium' ||
      raw?.fontWeight === 'semibold' ||
      raw?.fontWeight === 'bold' ||
      raw?.fontWeight === 'extrabold'
        ? raw.fontWeight
        : d.fontWeight,
    fontSize: clampVal(Number(raw?.fontSize ?? d.fontSize) || d.fontSize, 0.65, 1.65),
    line1Size: clampVal(Number(raw?.line1Size ?? d.line1Size) || d.line1Size, 0.6, 1.5),
    line2Size: clampVal(Number(raw?.line2Size ?? d.line2Size) || d.line2Size, 0.6, 1.8),
    letterSpacing: clampVal(
      typeof raw?.letterSpacing === 'number' ? raw.letterSpacing : d.letterSpacing,
      -0.02,
      0.25
    ),
    lineSpacing: clampVal(
      typeof raw?.lineSpacing === 'number' ? raw.lineSpacing : d.lineSpacing,
      -6,
      36
    ),
    uppercase: typeof raw?.uppercase === 'boolean' ? raw.uppercase : d.uppercase,

    glowEnabled: typeof raw?.glowEnabled === 'boolean' ? raw.glowEnabled : d.glowEnabled,
    separateGlowPerLine:
      typeof raw?.separateGlowPerLine === 'boolean'
        ? raw.separateGlowPerLine
        : d.separateGlowPerLine,
    glowColor: sanitizeHexColor(raw?.glowColor, d.glowColor),
    line1GlowColor: sanitizeHexColor(raw?.line1GlowColor, d.line1GlowColor),
    line2GlowColor: sanitizeHexColor(raw?.line2GlowColor, d.line2GlowColor),
    glowIntensity: clampVal(
      typeof raw?.glowIntensity === 'number' ? raw.glowIntensity : d.glowIntensity,
      0,
      2.2
    ),
    glowRadius: clampVal(
      typeof raw?.glowRadius === 'number' ? raw.glowRadius : d.glowRadius,
      0,
      36
    ),
    glowSpread: clampVal(
      typeof raw?.glowSpread === 'number' ? raw.glowSpread : d.glowSpread,
      0.3,
      2.0
    ),
    glowOpacity: clampVal(
      typeof raw?.glowOpacity === 'number' ? raw.glowOpacity : d.glowOpacity,
      0,
      1.0
    ),
    glowBlur: clampVal(typeof raw?.glowBlur === 'number' ? raw.glowBlur : d.glowBlur, 0, 32),

    shadowEnabled: typeof raw?.shadowEnabled === 'boolean' ? raw.shadowEnabled : d.shadowEnabled,
    shadowColor: sanitizeHexColor(raw?.shadowColor, d.shadowColor),
    shadowOpacity: clampVal(
      typeof raw?.shadowOpacity === 'number' ? raw.shadowOpacity : d.shadowOpacity,
      0,
      1.0
    ),
    shadowBlur: clampVal(
      typeof raw?.shadowBlur === 'number' ? raw.shadowBlur : d.shadowBlur,
      0,
      24
    ),
    shadowOffsetX: clampVal(
      typeof raw?.shadowOffsetX === 'number' ? raw.shadowOffsetX : d.shadowOffsetX,
      -16,
      16
    ),
    shadowOffsetY: clampVal(
      typeof raw?.shadowOffsetY === 'number' ? raw.shadowOffsetY : d.shadowOffsetY,
      -16,
      16
    ),

    strokeEnabled: typeof raw?.strokeEnabled === 'boolean' ? raw.strokeEnabled : d.strokeEnabled,
    strokeColor: sanitizeHexColor(raw?.strokeColor, d.strokeColor),
    strokeThickness: clampVal(
      typeof raw?.strokeThickness === 'number' ? raw.strokeThickness : d.strokeThickness,
      0,
      6
    ),
    strokeOpacity: clampVal(
      typeof raw?.strokeOpacity === 'number' ? raw.strokeOpacity : d.strokeOpacity,
      0,
      1.0
    ),

    wordRevealSpeed: clampVal(
      typeof raw?.wordRevealSpeed === 'number' ? raw.wordRevealSpeed : d.wordRevealSpeed,
      0.4,
      2.2
    ),
    entranceDuration: clampVal(
      typeof raw?.entranceDuration === 'number' ? raw.entranceDuration : d.entranceDuration,
      0.08,
      0.8
    ),
    exitDuration: clampVal(
      typeof raw?.exitDuration === 'number' ? raw.exitDuration : d.exitDuration,
      0.1,
      0.9
    ),
    glowTransitionSpeed: clampVal(
      typeof raw?.glowTransitionSpeed === 'number'
        ? raw.glowTransitionSpeed
        : d.glowTransitionSpeed,
      0.4,
      2.0
    ),
    animationTiming:
      raw?.animationTiming === 'linear' ||
      raw?.animationTiming === 'ease-in-out' ||
      raw?.animationTiming === 'ease-out'
        ? raw.animationTiming
        : d.animationTiming,
    holdDuration: clampVal(
      typeof raw?.holdDuration === 'number' ? raw.holdDuration : d.holdDuration,
      0.15,
      2.5
    ),
    lightningGraphicEnabled:
      typeof raw?.lightningGraphicEnabled === 'boolean'
        ? raw.lightningGraphicEnabled
        : d.lightningGraphicEnabled,
    lightningGraphicScale: clampVal(
      typeof raw?.lightningGraphicScale === 'number'
        ? raw.lightningGraphicScale
        : d.lightningGraphicScale,
      0.5,
      1.8
    ),
    lightningGraphicOffsetX: clampVal(
      typeof raw?.lightningGraphicOffsetX === 'number'
        ? raw.lightningGraphicOffsetX
        : d.lightningGraphicOffsetX,
      -80,
      80
    ),
    lightningGraphicOffsetY: clampVal(
      typeof raw?.lightningGraphicOffsetY === 'number'
        ? raw.lightningGraphicOffsetY
        : d.lightningGraphicOffsetY,
      -80,
      80
    ),

    mainTextColor,
    secondaryTextColor,
    line1Color: sanitizeHexColor(raw?.line1Color, mainTextColor),
    line2Color: sanitizeHexColor(raw?.line2Color, secondaryTextColor),
    wordColors: rawWordColors,
    dynamicTextColors:
      typeof raw?.dynamicTextColors === 'boolean' ? raw.dynamicTextColors : d.dynamicTextColors,
  };
}

/**
 * Resolves the exact per-beat Cinematic Glow config for both live preview and FFmpeg export.
 * When `presetId === 'mix-all'`, cycles forward cleanly across Emerald Cinematic -> Electric Thunder -> Purple Monster.
 * When `dynamicTextColors` is enabled (always default true for 'mix-all', optional on any preset),
 * rotates both Line 1 & Line 2 text and glow colors across caption beats so colors vary continuously.
 */
export function resolveCinematicGlowBeatConfig(
  raw: CinematicGlowConfig | ResolvedCinematicGlowConfig | undefined | null,
  beatIndex: number
): ResolvedCinematicGlowConfig {
  const baseCfg = resolveCinematicGlowConfig(raw);
  const safeIdx = Math.max(0, Math.floor(Number.isFinite(beatIndex) ? beatIndex : 0));

  let effective: ResolvedCinematicGlowConfig = baseCfg;

  if (baseCfg.presetId === 'mix-all') {
    const cycleId = CINEMATIC_GLOW_MIX_CYCLE[safeIdx % CINEMATIC_GLOW_MIX_CYCLE.length];
    const presetCfg = getDefaultCinematicGlowConfig(cycleId);
    const mixDefault = getDefaultCinematicGlowConfig('mix-all');
    // Respect global user size/glow/shadow/stroke/motion tweaks while cycling each beat's signature fonts, spacing, & thunder effect
    const sizeRatio = baseCfg.fontSize / Math.max(0.1, mixDefault.fontSize);
    effective = {
      ...presetCfg,
      presetId: 'mix-all',
      fontWeight: baseCfg.fontWeight,
      fontSize: clampVal(presetCfg.fontSize * sizeRatio, 0.65, 1.65),
      uppercase: baseCfg.uppercase,
      glowEnabled: baseCfg.glowEnabled,
      separateGlowPerLine: true,
      glowIntensity: baseCfg.glowIntensity,
      glowSpread: baseCfg.glowSpread,
      glowOpacity: baseCfg.glowOpacity,
      shadowEnabled: baseCfg.shadowEnabled,
      shadowColor: baseCfg.shadowColor,
      shadowOpacity: baseCfg.shadowOpacity,
      shadowBlur: baseCfg.shadowBlur,
      shadowOffsetX: baseCfg.shadowOffsetX,
      shadowOffsetY: baseCfg.shadowOffsetY,
      strokeEnabled: baseCfg.strokeEnabled,
      strokeColor: baseCfg.strokeColor,
      strokeThickness: baseCfg.strokeThickness,
      strokeOpacity: baseCfg.strokeOpacity,
      wordRevealSpeed: baseCfg.wordRevealSpeed,
      entranceDuration: baseCfg.entranceDuration,
      exitDuration: baseCfg.exitDuration,
      glowTransitionSpeed: baseCfg.glowTransitionSpeed,
      animationTiming: baseCfg.animationTiming,
      holdDuration: baseCfg.holdDuration,
      lightningGraphicEnabled:
        baseCfg.lightningGraphicEnabled && presetCfg.lightningGraphicEnabled,
      lightningGraphicScale: baseCfg.lightningGraphicScale,
      lightningGraphicOffsetX: baseCfg.lightningGraphicOffsetX,
      lightningGraphicOffsetY: baseCfg.lightningGraphicOffsetY,
      wordColors: baseCfg.wordColors,
      dynamicTextColors: baseCfg.dynamicTextColors,
    };
  }

  if (effective.dynamicTextColors) {
    const pal =
      CINEMATIC_GLOW_DYNAMIC_PALETTES[safeIdx % CINEMATIC_GLOW_DYNAMIC_PALETTES.length];
    effective = {
      ...effective,
      separateGlowPerLine: true,
      mainTextColor: pal.line1Color,
      secondaryTextColor: pal.line2Color,
      line1Color: pal.line1Color,
      line2Color: pal.line2Color,
      glowColor: pal.line2GlowColor,
      line1GlowColor: pal.line1GlowColor,
      line2GlowColor: pal.line2GlowColor,
    };
  }

  return effective;
}

export function buildCinematicGlowInRangeIndexMap(params: {
  captions: Array<{ id: string; start: number; end: number }>;
  clipStart: number;
  clipEnd: number;
  captionOffset?: number;
}): Map<string, number> {
  const { captions, clipStart, clipEnd, captionOffset = 0 } = params;
  const out = new Map<string, number>();
  let idx = 0;
  for (const beat of captions) {
    const adjStart = beat.start + captionOffset;
    const adjEnd = beat.end + captionOffset;
    if (adjEnd <= clipStart || adjStart >= clipEnd) continue;
    const relStart = Math.max(0, adjStart - clipStart);
    const relEnd = Math.min(clipEnd - clipStart, adjEnd - clipStart);
    if (relEnd - relStart < 0.06) continue;
    out.set(beat.id, idx++);
  }
  return out;
}

function getFontAdvanceRatio(font: CinematicGlowFontFamily): number {
  switch (font) {
    case 'Bebas Neue':
      return 0.43;
    case 'Barlow Condensed':
      return 0.47;
    case 'Pirata One':
      return 0.51;
    case 'Metal Mania':
      return 0.62;
    case 'New Rocker':
      return 0.61;
    case 'Cinzel Decorative':
      return 0.68;
    case 'Poppins':
      return 0.61;
    default:
      return 0.58;
  }
}

function estimateTextWidth(
  text: string,
  fontPx: number,
  letterSpacingPx: number,
  font: CinematicGlowFontFamily
): number {
  if (!text) return 0;
  const adv = fontPx * getFontAdvanceRatio(font);
  return text.length * adv + Math.max(0, text.length - 1) * letterSpacingPx;
}

function wrapTextToWidth(
  text: string,
  maxWidth: number,
  fontPx: number,
  letterSpacingPx: number,
  font: CinematicGlowFontFamily
): string[] {
  const words = text.trim().split(/\s+/).filter(Boolean);
  if (words.length === 0) return [];
  const lines: string[] = [];
  let current = words[0];
  for (let i = 1; i < words.length; i++) {
    const candidate = `${current} ${words[i]}`;
    if (estimateTextWidth(candidate, fontPx, letterSpacingPx, font) <= maxWidth) {
      current = candidate;
    } else {
      lines.push(current);
      current = words[i];
    }
  }
  lines.push(current);
  return lines;
}

export interface CinematicGlowLayoutMetrics {
  safeMaxW: number;
  refScale: number;
  l1FontPx: number;
  l2FontPx: number;
  l1LetterSpacingPx: number;
  l2LetterSpacingPx: number;
  lineSpacingPx: number;
  strokePx: number;
  glowRadiusPx: number;
  glowBlurPx: number;
  shadowBlurPx: number;
  shadowOffsetXPx: number;
  shadowOffsetYPx: number;
  l1Lines: string[];
  l2Lines: string[];
  l1BlockHeight: number;
  l2BlockHeight: number;
  totalHeight: number;
  maxLineWidthPx: number;
  hammerSizePx: number;
  hammerCenterOffsetX: number;
  hammerCenterOffsetY: number;
}

export function computeCinematicGlowMetrics(params: {
  width: number;
  height: number;
  cfg: ResolvedCinematicGlowConfig;
  captionSize: CaptionSize;
  line1: string;
  line2: string;
}): CinematicGlowLayoutMetrics {
  const { width, height, cfg, captionSize } = params;
  const line1 = cfg.uppercase ? params.line1.toUpperCase() : params.line1;
  const line2 = cfg.uppercase ? params.line2.toUpperCase() : params.line2;

  const minDim = Math.max(200, Math.min(width, height));
  const sizeBoost = captionSize === 'sm' ? 0.84 : captionSize === 'lg' ? 1.18 : 1.0;
  const isLandscape = width > height * 1.15;
  const orientationBoost = isLandscape ? 1.16 : 1.0;
  const safeMaxW = width * 0.86;
  const refScale = (minDim / 1080) * orientationBoost;

  const basePx = minDim * 0.058 * cfg.fontSize * sizeBoost * orientationBoost;
  let l1FontPx = basePx * cfg.line1Size;
  let l2FontPx = basePx * cfg.line2Size;

  const l1MaxW = estimateTextWidth(line1, l1FontPx, cfg.letterSpacing * l1FontPx, cfg.line1FontFamily);
  const l2MaxW = estimateTextWidth(line2, l2FontPx, cfg.letterSpacing * l2FontPx, cfg.line2FontFamily);
  if (l1MaxW > safeMaxW && l1MaxW > 0) {
    const shrink = Math.max(0.7, (safeMaxW / l1MaxW) * 1.04);
    l1FontPx *= shrink;
  }
  if (l2MaxW > safeMaxW && l2MaxW > 0) {
    const shrink = Math.max(0.68, (safeMaxW / l2MaxW) * 1.04);
    l2FontPx *= shrink;
  }

  l1FontPx = clampVal(l1FontPx, 10, minDim * 0.17);
  l2FontPx = clampVal(l2FontPx, 10, minDim * 0.19);

  const l1LetterSpacingPx = cfg.letterSpacing * l1FontPx;
  const l2LetterSpacingPx = cfg.letterSpacing * l2FontPx;

  const l1Lines = wrapTextToWidth(line1, safeMaxW, l1FontPx, l1LetterSpacingPx, cfg.line1FontFamily);
  const l2Lines = wrapTextToWidth(line2, safeMaxW, l2FontPx, l2LetterSpacingPx, cfg.line2FontFamily);

  const l1LineH = l1FontPx * 1.08;
  const l2LineH = l2FontPx * 1.08;
  const lineSpacingPx = cfg.lineSpacing * refScale;

  const l1BlockHeight = l1Lines.length * l1LineH;
  const l2BlockHeight = l2Lines.length * l2LineH;
  const totalHeight =
    l1BlockHeight +
    (l1Lines.length > 0 && l2Lines.length > 0 ? lineSpacingPx : 0) +
    l2BlockHeight;

  const estL1W = Math.max(
    0,
    ...l1Lines.map((s) => estimateTextWidth(s, l1FontPx, l1LetterSpacingPx, cfg.line1FontFamily))
  );
  const estL2W = Math.max(
    0,
    ...l2Lines.map((s) => estimateTextWidth(s, l2FontPx, l2LetterSpacingPx, cfg.line2FontFamily))
  );
  const maxLineWidthPx = Math.max(estL1W, estL2W);

  // Position Stormbreaker hammer/lightning right above-right of Line 1 / Line 2 gap matching f_08.png
  const hammerSizePx = Math.max(24, l2FontPx * 1.92 * cfg.lightningGraphicScale);
  const anchorRightEdge = Math.max(estL1W * 0.5 + hammerSizePx * 0.16, estL2W * 0.28);
  const hammerCenterOffsetX = anchorRightEdge + cfg.lightningGraphicOffsetX * refScale;
  const hammerCenterOffsetY =
    -totalHeight * 0.22 - l1BlockHeight * 0.08 + cfg.lightningGraphicOffsetY * refScale;

  return {
    safeMaxW,
    refScale,
    l1FontPx,
    l2FontPx,
    l1LetterSpacingPx,
    l2LetterSpacingPx,
    lineSpacingPx,
    strokePx: cfg.strokeThickness * refScale,
    glowRadiusPx: cfg.glowRadius * refScale,
    glowBlurPx: cfg.glowBlur * refScale,
    shadowBlurPx: cfg.shadowBlur * refScale,
    shadowOffsetXPx: cfg.shadowOffsetX * refScale,
    shadowOffsetYPx: cfg.shadowOffsetY * refScale,
    l1Lines,
    l2Lines,
    l1BlockHeight,
    l2BlockHeight,
    totalHeight,
    maxLineWidthPx,
    hammerSizePx,
    hammerCenterOffsetX,
    hammerCenterOffsetY,
  };
}

export interface CinematicGlowWordWindow {
  text: string;
  startSec: number;
  endSec: number;
  glowEndSec: number;
}

export interface CinematicGlowTimeline {
  l1Windows: CinematicGlowWordWindow[];
  l2Windows: CinematicGlowWordWindow[];
  hammerStartSec: number;
  hammerEndSec: number;
  exitStart: number;
  exitEnd: number;
}

export function applyTimingCurve(t: number, curve: CinematicGlowTimingCurve): number {
  const x = clampVal(t, 0, 1);
  if (curve === 'linear') return x;
  if (curve === 'ease-in-out') {
    return x < 0.5 ? 2 * x * x : 1 - Math.pow(-2 * x + 2, 2) / 2;
  }
  // ease-out (smooth cubic deceleration)
  return 1 - Math.pow(1 - x, 2.4);
}

export function getCinematicGlowTimeline(params: {
  beatStart: number;
  beatEnd: number;
  words?: CaptionWord[];
  l1Lines: string[];
  l2Lines: string[];
  cfg: ResolvedCinematicGlowConfig;
}): CinematicGlowTimeline {
  const { beatStart, beatEnd, l1Lines, l2Lines, cfg } = params;
  const rawDur = Math.max(0.28, beatEnd - beatStart);
  const exitDur = Math.min(rawDur * 0.34, clampVal(cfg.exitDuration, 0.08, 0.9));
  const exitStart = Math.max(0.14, rawDur - exitDur);
  const exitEnd = rawDur;

  const l1Tokens = l1Lines.join(' ').trim().split(/\s+/).filter(Boolean);
  const l2Tokens = l2Lines.join(' ').trim().split(/\s+/).filter(Boolean);
  const totalWords = l1Tokens.length + l2Tokens.length;

  const minHold = Math.min(exitStart * 0.45, Math.max(0.12, cfg.holdDuration * 0.55));
  const maxRevealSpan = Math.max(0.12, exitStart - minHold);
  const speed = clampVal(cfg.wordRevealSpeed, 0.4, 2.2);
  const perWordFade = Math.min(maxRevealSpan * 0.72, cfg.entranceDuration / Math.sqrt(speed));
  const glowFade = clampVal(perWordFade / clampVal(cfg.glowTransitionSpeed, 0.4, 2.0), 0.05, 0.85);

  const l1Windows: CinematicGlowWordWindow[] = [];
  const l2Windows: CinematicGlowWordWindow[] = [];

  if (totalWords === 0) {
    return {
      l1Windows,
      l2Windows,
      hammerStartSec: 0.05,
      hammerEndSec: 0.25,
      exitStart,
      exitEnd,
    };
  }

  // Spread starts cleanly across reveal window with Line 1 -> Line 2 sequential flow
  const hasBothLines = l1Tokens.length > 0 && l2Tokens.length > 0;
  const lineGap = hasBothLines ? Math.min(0.11 / speed, maxRevealSpan * 0.1) : 0;
  const availForStarts = Math.max(0.06, maxRevealSpan - perWordFade * 0.82 - lineGap);
  const stepPerWord =
    totalWords > 1
      ? Math.min(0.22 / speed, availForStarts / Math.max(1, totalWords - 1))
      : 0;

  let cursor = 0.02;
  for (let i = 0; i < l1Tokens.length; i++) {
    const startSec = Math.min(exitStart - 0.1, cursor);
    const endSec = Math.min(exitStart - 0.02, startSec + perWordFade);
    const glowEndSec = Math.min(exitStart - 0.01, startSec + glowFade);
    l1Windows.push({ text: l1Tokens[i], startSec, endSec, glowEndSec });
    cursor += stepPerWord;
  }

  if (hasBothLines) {
    cursor += lineGap;
  }

  for (let i = 0; i < l2Tokens.length; i++) {
    const startSec = Math.min(exitStart - 0.08, cursor);
    const endSec = Math.min(exitStart - 0.02, startSec + perWordFade);
    const glowEndSec = Math.min(exitStart - 0.01, startSec + glowFade);
    l2Windows.push({ text: l2Tokens[i], startSec, endSec, glowEndSec });
    cursor += stepPerWord;
  }

  const hammerStartSec =
    l2Windows[0]?.startSec ??
    (l1Windows.length > 0 ? l1Windows[l1Windows.length - 1].startSec : 0.05);
  const hammerEndSec = Math.min(exitStart - 0.02, hammerStartSec + perWordFade * 1.1);

  return {
    l1Windows,
    l2Windows,
    hammerStartSec,
    hammerEndSec,
    exitStart,
    exitEnd,
  };
}

export interface CinematicGlowWordRenderState {
  alpha: number;
  glowFactor: number;
}

export interface CinematicGlowFrameState {
  visible: boolean;
  l1Words: CinematicGlowWordRenderState[];
  l2Words: CinematicGlowWordRenderState[];
  hammerAlpha: number;
  exitMul: number;
}

export function evaluateCinematicGlowFrame(params: {
  relTime: number;
  beatStart: number;
  beatEnd: number;
  words?: CaptionWord[];
  l1Lines: string[];
  l2Lines: string[];
  cfg: ResolvedCinematicGlowConfig;
}): CinematicGlowFrameState {
  const { relTime, beatStart, beatEnd, words, l1Lines, l2Lines, cfg } = params;
  const tl = getCinematicGlowTimeline({
    beatStart,
    beatEnd,
    words,
    l1Lines,
    l2Lines,
    cfg,
  });

  if (relTime < 0 || relTime > tl.exitEnd) {
    return {
      visible: false,
      l1Words: tl.l1Windows.map(() => ({ alpha: 0, glowFactor: 0 })),
      l2Words: tl.l2Windows.map(() => ({ alpha: 0, glowFactor: 0 })),
      hammerAlpha: 0,
      exitMul: 0,
    };
  }

  const exitSpan = Math.max(0.05, tl.exitEnd - tl.exitStart);
  const exitMul =
    relTime <= tl.exitStart
      ? 1
      : 1 - applyTimingCurve((relTime - tl.exitStart) / exitSpan, cfg.animationTiming);

  const evalWord = (w: CinematicGlowWordWindow): CinematicGlowWordRenderState => {
    if (relTime < w.startSec) return { alpha: 0, glowFactor: 0 };
    const span = Math.max(0.03, w.endSec - w.startSec);
    const gSpan = Math.max(0.03, w.glowEndSec - w.startSec);
    const enterAlpha = applyTimingCurve((relTime - w.startSec) / span, cfg.animationTiming);
    const enterGlow = applyTimingCurve((relTime - w.startSec) / gSpan, cfg.animationTiming);
    return {
      alpha: enterAlpha * exitMul,
      glowFactor: enterGlow * cfg.glowIntensity * exitMul,
    };
  };

  const hammerSpan = Math.max(0.04, tl.hammerEndSec - tl.hammerStartSec);
  const hammerEnter =
    relTime < tl.hammerStartSec
      ? 0
      : applyTimingCurve((relTime - tl.hammerStartSec) / hammerSpan, cfg.animationTiming);

  return {
    visible: exitMul > 0.005,
    l1Words: tl.l1Windows.map(evalWord),
    l2Words: tl.l2Windows.map(evalWord),
    hammerAlpha: hammerEnter * exitMul,
    exitMul,
  };
}

export function buildCinematicGlowWordKey(
  beatId: string,
  lineNum: 1 | 2,
  wordIdx: number
): string {
  return `${beatId}:${lineNum}:${wordIdx}`;
}

export function resolveCinematicGlowCssFontWeight(weight: CinematicGlowFontWeight): number {
  switch (weight) {
    case 'medium':
      return 500;
    case 'semibold':
      return 600;
    case 'extrabold':
      return 800;
    default:
      return 700;
  }
}

export function resolveCinematicGlowCssFontStack(font: CinematicGlowFontFamily): string {
  return `'${font}', 'Poppins', 'Liberation Sans', 'Noto Sans', Arial, sans-serif`;
}

export function buildCinematicGlowCssTextShadow(params: {
  cfg: ResolvedCinematicGlowConfig;
  metrics: CinematicGlowLayoutMetrics;
  glowHex: string;
  glowFactor: number;
}): string {
  const { cfg, metrics, glowHex, glowFactor } = params;
  const parts: string[] = [];

  if (cfg.glowEnabled && glowFactor > 0.01 && metrics.glowRadiusPx > 0.1) {
    const rgb = hexToRgb(glowHex);
    const baseOp = cfg.glowOpacity * Math.min(1.5, glowFactor);
    const spread = cfg.glowSpread;
    const blur = Math.max(1.0, metrics.glowBlurPx);
    const rCore = Math.max(1.5, (metrics.glowRadiusPx * 0.35 + blur * 0.2) * (0.7 + spread * 0.3));
    const rMid = Math.max(3.5, (metrics.glowRadiusPx * 0.85 + blur * 0.45) * spread);
    const rWide = Math.max(7.0, (metrics.glowRadiusPx * 1.45 + blur * 0.85) * spread);
    const aCore = clampVal(baseOp * 0.92, 0, 0.98);
    const aMid = clampVal(baseOp * 0.62, 0, 0.85);
    const aWide = clampVal(baseOp * 0.34, 0, 0.62);

    parts.push(`0 0 ${rCore.toFixed(1)}px rgba(${rgb.r},${rgb.g},${rgb.b},${aCore.toFixed(3)})`);
    parts.push(`0 0 ${rMid.toFixed(1)}px rgba(${rgb.r},${rgb.g},${rgb.b},${aMid.toFixed(3)})`);
    parts.push(`0 0 ${rWide.toFixed(1)}px rgba(${rgb.r},${rgb.g},${rgb.b},${aWide.toFixed(3)})`);
  }

  if (cfg.shadowEnabled && cfg.shadowOpacity > 0.01) {
    const sRgb = hexToRgb(cfg.shadowColor);
    parts.push(
      `${metrics.shadowOffsetXPx.toFixed(1)}px ${metrics.shadowOffsetYPx.toFixed(1)}px ${Math.max(0, metrics.shadowBlurPx).toFixed(1)}px rgba(${sRgb.r},${sRgb.g},${sRgb.b},${cfg.shadowOpacity.toFixed(3)})`
    );
  }

  return parts.length > 0 ? parts.join(', ') : 'none';
}

export function formatCssRgba(hex: string, opacity: number): string {
  const rgb = hexToRgb(hex);
  return `rgba(${rgb.r},${rgb.g},${rgb.b},${clampVal(opacity, 0, 1).toFixed(3)})`;
}

export { splitBeatIntoTwoLines };
