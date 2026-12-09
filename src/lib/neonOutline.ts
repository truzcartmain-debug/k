import { CaptionSize, NeonOutlineConfig, NeonOutlineFontFamily } from '../types';

export const DEFAULT_NEON_OUTLINE_CONFIG: Required<NeonOutlineConfig> = {
  fontFamily: 'Liberation Sans',
  fontSize: 1.0,
  fontWeight: 'bold',
  letterSpacing: 0.08,
  textColor: '#FFFFFF',
  outlineColor: '#FFFFFF',
  outlineThickness: 1.8,
  glowIntensity: 1.0,
  glowRadius: 14,
  lineSpacing: 10,
  animationSpeed: 1.0,
  animationDuration: 3.5,
  solidFirstLine: true,
  outlinedSecondLine: true,
  progressiveReveal: true,
  neonGlow: true,
};

const VALID_FONTS: NeonOutlineFontFamily[] = [
  'Liberation Sans',
  'Noto Sans',
  'DejaVu Sans',
  'Liberation Serif',
];

function clampNum(v: unknown, min: number, max: number, fallback: number): number {
  const n = typeof v === 'number' ? v : Number(v);
  return Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : fallback;
}

function sanitizeHexColor(v: unknown, fallback: string): string {
  if (typeof v !== 'string') return fallback;
  const trimmed = v.trim();
  if (/^#[0-9a-fA-F]{6}$/.test(trimmed)) return trimmed.toUpperCase();
  if (/^#[0-9a-fA-F]{3}$/.test(trimmed)) {
    const r = trimmed[1];
    const g = trimmed[2];
    const b = trimmed[3];
    return `#${r}${r}${g}${g}${b}${b}`.toUpperCase();
  }
  return fallback;
}

export function resolveNeonOutlineConfig(cfg?: Partial<NeonOutlineConfig> | null): Required<NeonOutlineConfig> {
  const c = cfg || {};
  const fontFamily = VALID_FONTS.includes(c.fontFamily as NeonOutlineFontFamily)
    ? (c.fontFamily as NeonOutlineFontFamily)
    : DEFAULT_NEON_OUTLINE_CONFIG.fontFamily;
  const fontWeight =
    c.fontWeight === 'medium' || c.fontWeight === 'bold' || c.fontWeight === 'extrabold'
      ? c.fontWeight
      : DEFAULT_NEON_OUTLINE_CONFIG.fontWeight;

  return {
    fontFamily,
    fontSize: clampNum(c.fontSize, 0.65, 1.6, DEFAULT_NEON_OUTLINE_CONFIG.fontSize),
    fontWeight,
    letterSpacing: clampNum(c.letterSpacing, -0.02, 0.25, DEFAULT_NEON_OUTLINE_CONFIG.letterSpacing),
    textColor: sanitizeHexColor(c.textColor, DEFAULT_NEON_OUTLINE_CONFIG.textColor),
    outlineColor: sanitizeHexColor(c.outlineColor, DEFAULT_NEON_OUTLINE_CONFIG.outlineColor),
    outlineThickness: clampNum(c.outlineThickness, 0.5, 4.5, DEFAULT_NEON_OUTLINE_CONFIG.outlineThickness),
    glowIntensity: clampNum(c.glowIntensity, 0, 2.0, DEFAULT_NEON_OUTLINE_CONFIG.glowIntensity),
    glowRadius: clampNum(c.glowRadius, 0, 32, DEFAULT_NEON_OUTLINE_CONFIG.glowRadius),
    lineSpacing: clampNum(c.lineSpacing, -4, 36, DEFAULT_NEON_OUTLINE_CONFIG.lineSpacing),
    animationSpeed: clampNum(c.animationSpeed, 0.5, 2.0, DEFAULT_NEON_OUTLINE_CONFIG.animationSpeed),
    animationDuration: clampNum(c.animationDuration, 1.5, 6.0, DEFAULT_NEON_OUTLINE_CONFIG.animationDuration),
    solidFirstLine: c.solidFirstLine !== false,
    outlinedSecondLine: c.outlinedSecondLine !== false,
    progressiveReveal: c.progressiveReveal !== false,
    neonGlow: c.neonGlow !== false,
  };
}

export function hexToRgb(hex: string): { r: number; g: number; b: number } {
  const clean = sanitizeHexColor(hex, '#FFFFFF').slice(1);
  return {
    r: parseInt(clean.slice(0, 2), 16),
    g: parseInt(clean.slice(2, 4), 16),
    b: parseInt(clean.slice(4, 6), 16),
  };
}

export function hexToAssBgr(hex: string, alphaByte = 0): string {
  const clean = sanitizeHexColor(hex, '#FFFFFF').slice(1);
  const rr = clean.slice(0, 2).toUpperCase();
  const gg = clean.slice(2, 4).toUpperCase();
  const bb = clean.slice(4, 6).toUpperCase();
  const aa = Math.max(0, Math.min(255, Math.round(alphaByte)))
    .toString(16)
    .padStart(2, '0')
    .toUpperCase();
  return `&H${aa}${bb}${gg}${rr}`;
}

/**
 * Splits dynamic caption text into two balanced uppercase lines at word boundaries,
 * respecting manual line1/line2 overrides and punctuation breaks without breaking words.
 */
export function splitBeatIntoTwoLines(beat: {
  text: string;
  line1?: string;
  line2?: string;
}): { line1: string; line2: string } {
  const hasExplicit = beat.line1 !== undefined || beat.line2 !== undefined;
  if (hasExplicit) {
    return {
      line1: String(beat.line1 ?? '').replace(/\s+/g, ' ').trim().toUpperCase(),
      line2: String(beat.line2 ?? '').replace(/\s+/g, ' ').trim().toUpperCase(),
    };
  }

  const raw = String(beat.text || '').trim();
  if (!raw) return { line1: '', line2: '' };

  if (raw.includes('\n')) {
    const parts = raw
      .split(/\n+/)
      .map((p) => p.replace(/\s+/g, ' ').trim().toUpperCase())
      .filter(Boolean);
    if (parts.length >= 2) {
      return {
        line1: parts[0],
        line2: parts.slice(1).join(' '),
      };
    }
    return { line1: '', line2: parts[0] || '' };
  }

  const words = raw.replace(/\s+/g, ' ').trim().toUpperCase().split(' ').filter(Boolean);
  if (words.length === 0) return { line1: '', line2: '' };
  if (words.length === 1) {
    return { line1: '', line2: words[0] };
  }
  if (words.length === 2) {
    return { line1: words[0], line2: words[1] };
  }

  // Since line2 is ~1.5x larger than line1, visual equilibrium places slightly more chars on line1
  // (~58% chars on line1, ~42% punchy phrase on line2) with a natural bonus for punctuation breaks.
  let bestIdx = Math.ceil(words.length * 0.55);
  let bestScore = Infinity;

  for (let i = 1; i < words.length; i++) {
    const l1 = words.slice(0, i).join(' ');
    const l2 = words.slice(i).join(' ');
    const visualDiff = Math.abs(l1.length * 0.78 - l2.length * 1.18);
    const prevWord = words[i - 1];
    const hasPunctuationBreak = /[,;:—–.!?]$/.test(prevWord);
    const nextWord = words[i];
    const isShortConnectorLeft = /^(THE|A|AN|TO|IN|ON|AT|OF|FOR|AND|OR|BUT|MY|YOUR|OUR)$/i.test(prevWord);
    const score =
      visualDiff -
      (hasPunctuationBreak ? 4.5 : 0) +
      (isShortConnectorLeft ? 3.2 : 0) +
      (nextWord.length <= 2 && i < words.length - 1 ? 1.5 : 0);

    if (score < bestScore) {
      bestScore = score;
      bestIdx = i;
    }
  }

  return {
    line1: words.slice(0, bestIdx).join(' '),
    line2: words.slice(bestIdx).join(' '),
  };
}

export function wrapNeonLine(text: string, maxCharsPerLine: number): string[] {
  const clean = text.replace(/\s+/g, ' ').trim();
  if (!clean) return [];
  if (clean.length <= maxCharsPerLine) return [clean];

  const words = clean.split(' ').filter(Boolean);
  const lines: string[] = [];
  let current = '';

  for (const w of words) {
    if (!current) {
      current = w;
    } else if (current.length + 1 + w.length <= maxCharsPerLine) {
      current += ` ${w}`;
    } else {
      lines.push(current);
      current = w;
    }
  }
  if (current) lines.push(current);

  if (lines.length > 2) {
    // Merge cleanly into balanced 2 lines if slight overflow caused 3 lines
    const half = Math.ceil(words.length / 2);
    return [words.slice(0, half).join(' '), words.slice(half).join(' ')];
  }
  return lines;
}

export interface NeonOutlineMetrics {
  scaleFactor: number;
  resScale: number;
  safeMaxW: number;
  l1FontPx: number;
  l2FontPx: number;
  l1LetterSpacingPx: number;
  l2LetterSpacingPx: number;
  l1Lines: string[];
  l2Lines: string[];
  strokePx: number;
  previewStrokePx: number;
  glowRadiusPx: number;
  lineSpacingPx: number;
  l1BlockHeight: number;
  l2BlockHeight: number;
  totalHeight: number;
}

export function computeNeonOutlineMetrics(params: {
  width: number;
  height: number;
  cfg: Required<NeonOutlineConfig>;
  captionSize: CaptionSize;
  line1: string;
  line2: string;
}): NeonOutlineMetrics {
  const { width, height, cfg, captionSize, line1, line2 } = params;
  const safeW = Math.max(160, width);
  const safeH = Math.max(160, height);

  // Match stage scale factors across 9:16, 1:1, and 16:9 identically
  const scaleFactor =
    safeH > safeW ? safeH / 1280 : safeW === safeH ? safeH / 1040 : safeH / 980;
  const resScale = Math.min(safeW, safeH) / 1080;
  const sizeMult = captionSize === 'sm' ? 0.84 : captionSize === 'lg' ? 1.22 : 1.0;

  const weightBonus = cfg.fontWeight === 'extrabold' ? 1.04 : 1.0;
  const baseL1 = 33 * scaleFactor * sizeMult * cfg.fontSize * weightBonus;
  const baseL2 = 50 * scaleFactor * sizeMult * cfg.fontSize * weightBonus;

  const safeMaxW = safeW * 0.84;

  const fitLine = (text: string, targetFontPx: number): { fontPx: number; lines: string[]; letterPx: number } => {
    if (!text) return { fontPx: targetFontPx, lines: [], letterPx: targetFontPx * cfg.letterSpacing };
    const charAdvFactor = cfg.fontFamily === 'DejaVu Sans' ? 0.67 : 0.61;
    const estWidthAt = (len: number, fPx: number) =>
      len * (fPx * charAdvFactor + Math.max(0, fPx * cfg.letterSpacing));

    const singleEst = estWidthAt(text.length, targetFontPx);
    if (singleEst <= safeMaxW) {
      return {
        fontPx: targetFontPx,
        lines: [text],
        letterPx: targetFontPx * cfg.letterSpacing,
      };
    }

    const fitRatio = safeMaxW / Math.max(1, singleEst);
    if (fitRatio >= 0.72) {
      const adj = targetFontPx * fitRatio;
      return {
        fontPx: adj,
        lines: [text],
        letterPx: adj * cfg.letterSpacing,
      };
    }

    // Wrap cleanly at word boundaries without shrinking text too tiny
    const wrappedFont = targetFontPx * 0.86;
    const maxChars = Math.max(
      8,
      Math.floor(safeMaxW / Math.max(4, wrappedFont * charAdvFactor + wrappedFont * cfg.letterSpacing))
    );
    const wrappedLines = wrapNeonLine(text, maxChars);
    const longest = Math.max(...wrappedLines.map((l) => l.length), 1);
    const longestWidth = estWidthAt(longest, wrappedFont);
    const finalFont = longestWidth > safeMaxW ? wrappedFont * (safeMaxW / longestWidth) : wrappedFont;
    return {
      fontPx: finalFont,
      lines: wrappedLines,
      letterPx: finalFont * cfg.letterSpacing,
    };
  };

  const l1Fit = fitLine(line1, baseL1);
  const l2Fit = fitLine(line2, baseL2);

  // Keep Line 2 strictly larger than Line 1 whenever both exist
  let l1FontPx = l1Fit.fontPx;
  let l2FontPx = l2Fit.fontPx;
  if (l1Fit.lines.length > 0 && l2Fit.lines.length > 0 && l2FontPx < l1FontPx * 1.18) {
    l1FontPx = Math.min(l1FontPx, l2FontPx / 1.28);
  }

  const strokePx = Math.max(0.45, cfg.outlineThickness * resScale);
  // CSS -webkit-text-stroke draws centered on path, so slightly bump minimum for crisp subpixel rendering on 1x displays
  const previewStrokePx = Math.max(0.75, strokePx);
  const glowRadiusPx = cfg.glowRadius * resScale;
  const lineSpacingPx = cfg.lineSpacing * resScale;

  const l1BlockHeight = l1Fit.lines.length > 0 ? l1Fit.lines.length * l1FontPx * 1.12 : 0;
  const l2BlockHeight = l2Fit.lines.length > 0 ? l2Fit.lines.length * l2FontPx * 1.12 : 0;
  const activeGap = l1BlockHeight > 0 && l2BlockHeight > 0 ? lineSpacingPx : 0;
  const totalHeight = l1BlockHeight + activeGap + l2BlockHeight;

  return {
    scaleFactor,
    resScale,
    safeMaxW,
    l1FontPx,
    l2FontPx,
    l1LetterSpacingPx: l1FontPx * cfg.letterSpacing,
    l2LetterSpacingPx: l2FontPx * cfg.letterSpacing,
    l1Lines: l1Fit.lines,
    l2Lines: l2Fit.lines,
    strokePx,
    previewStrokePx,
    glowRadiusPx,
    lineSpacingPx,
    l1BlockHeight,
    l2BlockHeight,
    totalHeight,
  };
}

export interface NeonOutlineTimeline {
  total: number;
  aEnd: number; // Phase A end (intro delay, invisible)
  bStart: number;
  bEnd: number; // Phase B end (L1 reveal)
  cStart: number;
  cEnd: number; // Phase C end (L2 reveal)
  dStart: number;
  dEnd: number; // Phase D end (hold)
  eStart: number;
  eEnd: number; // Phase E end (exit fade)
}

export function getNeonOutlineTimeline(
  beatDuration: number,
  cfg: Required<NeonOutlineConfig>
): NeonOutlineTimeline {
  const targetCycle = cfg.animationDuration / cfg.animationSpeed;
  const safeBeatDur = Math.max(0.6, beatDuration);
  const total = safeBeatDur < targetCycle ? safeBeatDur : targetCycle;

  // Exact reference proportions: 0-0.7 | 0.7-1.3 | 1.3-1.8 | 1.8-2.8 | 2.8-3.5 (over 3.5s)
  const aEnd = total * (0.7 / 3.5);
  const bEnd = total * (1.3 / 3.5);
  const cEnd = total * (1.8 / 3.5);
  const dEnd = total * (2.8 / 3.5);

  return {
    total,
    aEnd,
    bStart: aEnd,
    bEnd,
    cStart: bEnd,
    cEnd,
    dStart: cEnd,
    dEnd,
    eStart: dEnd,
    eEnd: total,
  };
}

function easeOutCubic(t: number): number {
  const x = Math.min(1, Math.max(0, t));
  return 1 - Math.pow(1 - x, 3);
}

function easeInOutQuad(t: number): number {
  const x = Math.min(1, Math.max(0, t));
  return x < 0.5 ? 2 * x * x : 1 - Math.pow(-2 * x + 2, 2) / 2;
}

export interface NeonOutlineFrameState {
  visible: boolean;
  phase: 'delay' | 'line1' | 'line2' | 'hold' | 'exit' | 'done';
  timeline: NeonOutlineTimeline;
  exitAlpha: number;
  l1LineAlpha: number;
  l1GlowFactor: number;
  l1CharAlphas: number[];
  l2LineAlpha: number;
  l2GlowFactor: number;
  l2CharAlphas: number[];
}

export function evaluateNeonOutlineFrame(params: {
  relTime: number; // seconds since beat.start
  beatDuration: number;
  cfg: Required<NeonOutlineConfig>;
  line1CharCount: number;
  line2CharCount: number;
}): NeonOutlineFrameState {
  const { relTime, beatDuration, cfg, line1CharCount, line2CharCount } = params;
  const tl = getNeonOutlineTimeline(beatDuration, cfg);

  if (relTime < tl.aEnd) {
    return {
      visible: false,
      phase: 'delay',
      timeline: tl,
      exitAlpha: 0,
      l1LineAlpha: 0,
      l1GlowFactor: 0,
      l1CharAlphas: new Array(line1CharCount).fill(0),
      l2LineAlpha: 0,
      l2GlowFactor: 0,
      l2CharAlphas: new Array(line2CharCount).fill(0),
    };
  }

  if (relTime >= tl.eEnd) {
    return {
      visible: false,
      phase: 'done',
      timeline: tl,
      exitAlpha: 0,
      l1LineAlpha: 0,
      l1GlowFactor: 0,
      l1CharAlphas: new Array(line1CharCount).fill(0),
      l2LineAlpha: 0,
      l2GlowFactor: 0,
      l2CharAlphas: new Array(line2CharCount).fill(0),
    };
  }

  const exitProgress =
    relTime >= tl.eStart
      ? easeInOutQuad((relTime - tl.eStart) / Math.max(0.05, tl.eEnd - tl.eStart))
      : 0;
  const exitAlpha = Math.max(0, 1 - exitProgress);

  // Phase B: Line 1 L->R progressive reveal + subtle brightness/glow ramp
  const bSpan = Math.max(0.05, tl.bEnd - tl.bStart);
  const bProgress = Math.min(1, Math.max(0, (relTime - tl.bStart) / bSpan));
  const l1BaseAlpha = cfg.progressiveReveal ? 1 : easeOutCubic(bProgress);
  const l1GlowRamp = cfg.neonGlow ? easeOutCubic(bProgress) : 0;

  const l1CharAlphas: number[] = [];
  const n1 = Math.max(1, line1CharCount);
  for (let i = 0; i < line1CharCount; i++) {
    if (!cfg.progressiveReveal) {
      l1CharAlphas.push(easeOutCubic(bProgress) * exitAlpha);
    } else {
      const startFrac = (i / n1) * 0.68;
      const charWindow = 0.34;
      const localP = (bProgress - startFrac) / charWindow;
      l1CharAlphas.push(easeOutCubic(localP) * exitAlpha);
    }
  }

  // Phase C: Line 2 L->R progressive outline reveal + subtle white glow
  const cSpan = Math.max(0.05, tl.cEnd - tl.cStart);
  const cProgress =
    relTime < tl.cStart ? 0 : Math.min(1, Math.max(0, (relTime - tl.cStart) / cSpan));
  const l2BaseAlpha =
    relTime < tl.cStart ? 0 : cfg.progressiveReveal ? 1 : easeOutCubic(cProgress);
  const l2GlowRamp =
    relTime < tl.cStart || !cfg.neonGlow ? 0 : easeOutCubic(cProgress);

  const l2CharAlphas: number[] = [];
  const n2 = Math.max(1, line2CharCount);
  for (let i = 0; i < line2CharCount; i++) {
    if (relTime < tl.cStart) {
      l2CharAlphas.push(0);
    } else if (!cfg.progressiveReveal) {
      l2CharAlphas.push(easeOutCubic(cProgress) * exitAlpha);
    } else {
      const startFrac = (i / n2) * 0.68;
      const charWindow = 0.34;
      const localP = (cProgress - startFrac) / charWindow;
      l2CharAlphas.push(easeOutCubic(localP) * exitAlpha);
    }
  }

  const phase: NeonOutlineFrameState['phase'] =
    relTime < tl.bEnd
      ? 'line1'
      : relTime < tl.cEnd
      ? 'line2'
      : relTime < tl.dEnd
      ? 'hold'
      : 'exit';

  return {
    visible: true,
    phase,
    timeline: tl,
    exitAlpha,
    l1LineAlpha: l1BaseAlpha * exitAlpha,
    l1GlowFactor: l1GlowRamp * exitAlpha * cfg.glowIntensity,
    l1CharAlphas,
    l2LineAlpha: l2BaseAlpha * exitAlpha,
    l2GlowFactor: l2GlowRamp * exitAlpha * cfg.glowIntensity,
    l2CharAlphas,
  };
}
