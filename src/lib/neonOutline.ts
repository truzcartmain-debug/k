import type { CaptionSize, CaptionWord, NeonOutlineConfig, NeonOutlineFontFamily } from '../types.ts';

export type DualLinePreset = 'neon-outline' | 'cinematic-neon';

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
  cinematicBackdrop: false,
  backdropIntensity: 0.78,
};

export const DEFAULT_CINEMATIC_NEON_CONFIG: Required<NeonOutlineConfig> = {
  fontFamily: 'Liberation Sans',
  fontSize: 1.04,
  fontWeight: 'extrabold',
  letterSpacing: 0.08,
  textColor: '#FFFFFF',
  outlineColor: '#39FF14',
  outlineThickness: 1.4,
  glowIntensity: 1.25,
  glowRadius: 16,
  lineSpacing: 8,
  animationSpeed: 1.0,
  animationDuration: 3.5,
  solidFirstLine: true,
  outlinedSecondLine: false,
  progressiveReveal: true,
  neonGlow: true,
  cinematicBackdrop: true,
  backdropIntensity: 0.78,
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

export function resolveNeonOutlineConfig(
  cfg?: Partial<NeonOutlineConfig> | null,
  preset: DualLinePreset = 'neon-outline'
): Required<NeonOutlineConfig> {
  const defaults = preset === 'cinematic-neon' ? DEFAULT_CINEMATIC_NEON_CONFIG : DEFAULT_NEON_OUTLINE_CONFIG;
  const c = cfg || {};
  const fontFamily = VALID_FONTS.includes(c.fontFamily as NeonOutlineFontFamily)
    ? (c.fontFamily as NeonOutlineFontFamily)
    : defaults.fontFamily;
  const fontWeight =
    c.fontWeight === 'medium' || c.fontWeight === 'bold' || c.fontWeight === 'extrabold'
      ? c.fontWeight
      : defaults.fontWeight;

  return {
    fontFamily,
    fontSize: clampNum(c.fontSize, 0.65, 1.6, defaults.fontSize),
    fontWeight,
    letterSpacing: clampNum(c.letterSpacing, -0.02, 0.25, defaults.letterSpacing),
    textColor: sanitizeHexColor(c.textColor, defaults.textColor),
    outlineColor: sanitizeHexColor(c.outlineColor, defaults.outlineColor),
    outlineThickness: clampNum(c.outlineThickness, 0.5, 4.5, defaults.outlineThickness),
    glowIntensity: clampNum(c.glowIntensity, 0, 2.0, defaults.glowIntensity),
    glowRadius: clampNum(c.glowRadius, 0, 32, defaults.glowRadius),
    lineSpacing: clampNum(c.lineSpacing, -4, 36, defaults.lineSpacing),
    animationSpeed: clampNum(c.animationSpeed, 0.5, 2.0, defaults.animationSpeed),
    animationDuration: clampNum(c.animationDuration, 1.5, 6.0, defaults.animationDuration),
    solidFirstLine: typeof c.solidFirstLine === 'boolean' ? c.solidFirstLine : defaults.solidFirstLine,
    outlinedSecondLine:
      typeof c.outlinedSecondLine === 'boolean' ? c.outlinedSecondLine : defaults.outlinedSecondLine,
    progressiveReveal:
      typeof c.progressiveReveal === 'boolean' ? c.progressiveReveal : defaults.progressiveReveal,
    neonGlow: typeof c.neonGlow === 'boolean' ? c.neonGlow : defaults.neonGlow,
    cinematicBackdrop:
      typeof c.cinematicBackdrop === 'boolean' ? c.cinematicBackdrop : defaults.cinematicBackdrop,
    backdropIntensity: clampNum(c.backdropIntensity, 0.2, 1.0, defaults.backdropIntensity),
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
  preset?: DualLinePreset;
}): NeonOutlineMetrics {
  const { width, height, cfg, captionSize, line1, line2, preset = 'neon-outline' } = params;
  const safeW = Math.max(160, width);
  const safeH = Math.max(160, height);

  // Match stage scale factors across 9:16, 1:1, and 16:9 identically
  const scaleFactor =
    safeH > safeW ? safeH / 1280 : safeW === safeH ? safeH / 1040 : safeH / 980;
  const resScale = Math.min(safeW, safeH) / 1080;
  const sizeMult = captionSize === 'sm' ? 0.84 : captionSize === 'lg' ? 1.22 : 1.0;

  const weightBonus = cfg.fontWeight === 'extrabold' ? 1.04 : 1.0;
  const isCinematic = preset === 'cinematic-neon';
  const baseL1 = (isCinematic ? 40 : 33) * scaleFactor * sizeMult * cfg.fontSize * weightBonus;
  const baseL2 = (isCinematic ? 45 : 50) * scaleFactor * sizeMult * cfg.fontSize * weightBonus;

  const safeMaxW = safeW * (isCinematic ? 0.86 : 0.84);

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

  let l1FontPx = l1Fit.fontPx;
  let l2FontPx = l2Fit.fontPx;
  if (l1Fit.lines.length > 0 && l2Fit.lines.length > 0) {
    if (isCinematic) {
      // Keep both lines cohesive & bold, with Line 2 matching or slightly leading Line 1
      if (l2FontPx < l1FontPx * 0.98) {
        l1FontPx = Math.min(l1FontPx, l2FontPx * 1.02);
      }
    } else if (l2FontPx < l1FontPx * 1.18) {
      // Keep Line 2 strictly larger than Line 1 for Neon Outline Kinetic preset
      l1FontPx = Math.min(l1FontPx, l2FontPx / 1.28);
    }
  }

  const strokePx = Math.max(0.45, cfg.outlineThickness * resScale);
  const previewStrokePx = Math.max(0.75, strokePx);
  const glowRadiusPx = cfg.glowRadius * resScale;
  const lineSpacingPx = cfg.lineSpacing * resScale;

  const lineHMult = isCinematic ? 1.08 : 1.12;
  const l1BlockHeight = l1Fit.lines.length > 0 ? l1Fit.lines.length * l1FontPx * lineHMult : 0;
  const l2BlockHeight = l2Fit.lines.length > 0 ? l2Fit.lines.length * l2FontPx * lineHMult : 0;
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

export interface CinematicWordWindow {
  word: string;
  subLineIdx: number;
  wordIdxInSubLine: number;
  startSec: number; // relative to beat.start
  endSec: number; // relative to beat.start (fade-in complete)
}

export interface CinematicWordRenderState extends CinematicWordWindow {
  alpha: number; // 0..1
  glowFactor: number; // 0..1.35 * glowIntensity
}

export interface CinematicNeonTimeline {
  beatDuration: number;
  exitStart: number;
  exitEnd: number;
  l1Windows: CinematicWordWindow[];
  l2Windows: CinematicWordWindow[];
}

export interface CinematicNeonFrameState {
  visible: boolean;
  timeline: CinematicNeonTimeline;
  exitAlpha: number;
  l1Words: CinematicWordRenderState[];
  l2Words: CinematicWordRenderState[];
}

function splitWrappedSublinesToWords(
  subLines: string[]
): Array<{ word: string; subLineIdx: number; wordIdxInSubLine: number }> {
  const out: Array<{ word: string; subLineIdx: number; wordIdxInSubLine: number }> = [];
  subLines.forEach((sub, sIdx) => {
    const tokens = sub.trim().split(/\s+/).filter(Boolean);
    tokens.forEach((w, wIdx) => {
      out.push({ word: w, subLineIdx: sIdx, wordIdxInSubLine: wIdx });
    });
  });
  return out;
}

/**
 * Computes word-by-word reveal timestamps for Cinematic Neon Dual-Line,
 * synchronized to speech word timestamps (beat.words) when available.
 */
export function getCinematicNeonWordTimeline(params: {
  beatStart: number;
  beatEnd: number;
  words?: CaptionWord[];
  l1Lines: string[];
  l2Lines: string[];
  cfg: Required<NeonOutlineConfig>;
}): CinematicNeonTimeline {
  const { beatStart, beatEnd, words, l1Lines, l2Lines, cfg } = params;
  const beatDuration = Math.max(0.28, beatEnd - beatStart);
  const speed = Math.max(0.5, Math.min(2.0, cfg.animationSpeed));

  const exitDur = Math.min(0.34, Math.max(0.14, beatDuration * 0.14));
  const exitEnd = beatDuration;
  const exitStart = Math.max(beatDuration * 0.42, exitEnd - exitDur);
  const maxFade = Math.max(0.08, Math.min(0.36, exitStart * 0.35));
  const wordFadeDur = clampNum(0.22 / speed, 0.08, maxFade, 0.18);
  const revealBudgetEnd = Math.max(0.12, exitStart - Math.min(0.18, beatDuration * 0.1));
  const maxWordStart = Math.max(0.05, revealBudgetEnd - wordFadeDur * 0.65);

  const l1Tokens = splitWrappedSublinesToWords(l1Lines);
  const l2Tokens = splitWrappedSublinesToWords(l2Lines);
  const totalWords = l1Tokens.length + l2Tokens.length;

  const l1Windows: CinematicWordWindow[] = [];
  const l2Windows: CinematicWordWindow[] = [];

  if (totalWords === 0) {
    return { beatDuration, exitStart, exitEnd, l1Windows, l2Windows };
  }

  if (!cfg.progressiveReveal) {
    const l1Start = 0.02;
    const l2Start = l1Tokens.length > 0 ? Math.min(maxWordStart, Math.max(0.14, 0.22 / speed)) : 0.02;
    for (const tok of l1Tokens) {
      l1Windows.push({ ...tok, startSec: l1Start, endSec: l1Start + wordFadeDur });
    }
    for (const tok of l2Tokens) {
      l2Windows.push({ ...tok, startSec: l2Start, endSec: l2Start + wordFadeDur });
    }
    return { beatDuration, exitStart, exitEnd, l1Windows, l2Windows };
  }

  const validSpeechWords = Array.isArray(words)
    ? words.filter((w) => w && Number.isFinite(w.start) && Number.isFinite(w.end))
    : [];

  const starts: number[] = [];

  if (validSpeechWords.length >= 2) {
    // Synchronize directly with speech word timestamps while clamping cleanly inside the beat hold window
    for (let i = 0; i < totalWords; i++) {
      const mappedIdx =
        totalWords === validSpeechWords.length
          ? i
          : Math.min(
              validSpeechWords.length - 1,
              Math.floor((i / Math.max(1, totalWords)) * validSpeechWords.length)
            );
      const rawRel = validSpeechWords[mappedIdx].start - beatStart;
      starts.push(clampNum(rawRel, 0.01, maxWordStart, 0.02));
    }

    // Ensure monotonic progression and gentle overlap so words reveal legibly
    for (let i = 1; i < starts.length; i++) {
      const minStep = Math.min(0.045, maxWordStart / Math.max(2, totalWords * 1.4));
      if (starts[i] < starts[i - 1] + minStep) {
        starts[i] = Math.min(maxWordStart, starts[i - 1] + minStep);
      }
    }

    // Ensure Line 2 starts right after Line 1 has begun/progressed cleanly
    if (l1Tokens.length > 0 && l2Tokens.length > 0) {
      const l2Idx = l1Tokens.length;
      const minL2Start = Math.min(
        maxWordStart * 0.85,
        Math.max(starts[l1Tokens.length - 1] * 0.85, starts[0] + 0.14 / speed)
      );
      if (starts[l2Idx] < minL2Start) {
        starts[l2Idx] = minL2Start;
        for (let j = l2Idx + 1; j < starts.length; j++) {
          const minStep = Math.min(0.045, maxWordStart / Math.max(2, totalWords * 1.4));
          starts[j] = Math.min(maxWordStart, Math.max(starts[j], starts[j - 1] + minStep));
        }
      }
    }
  } else {
    // Proportional speech cadence fallback when word timestamps are not present
    const targetDurationScale = clampNum(
      (cfg.animationDuration / 3.5) / speed,
      0.45,
      1.6,
      1.0
    );
    const activeRevealWindow = Math.min(maxWordStart, Math.max(0.28, beatDuration * 0.56 * targetDurationScale));
    const l1Weight = l1Tokens.length;
    const l2Weight = l2Tokens.length;
    const l1Share =
      l1Weight === 0
        ? 0
        : l2Weight === 0
        ? 1
        : clampNum(l1Weight / (l1Weight + l2Weight * 1.05), 0.34, 0.62, 0.5);

    const l1End = l1Weight > 0 ? Math.max(0.1, activeRevealWindow * l1Share) : 0.02;
    const l2Start = l1Weight > 0 ? Math.max(0.12, l1End * 0.78) : 0.02;
    const l2End = Math.max(l2Start + 0.08, activeRevealWindow);

    for (let i = 0; i < l1Tokens.length; i++) {
      const frac = l1Tokens.length <= 1 ? 0 : i / Math.max(1, l1Tokens.length);
      starts.push(0.02 + frac * Math.max(0.04, l1End - 0.02));
    }
    for (let j = 0; j < l2Tokens.length; j++) {
      const frac = l2Tokens.length <= 1 ? 0 : j / Math.max(1, l2Tokens.length);
      starts.push(l2Start + frac * Math.max(0.04, l2End - l2Start));
    }
  }

  l1Tokens.forEach((tok, idx) => {
    const s = starts[idx] ?? 0.02;
    const e = Math.min(exitStart - 0.02, s + wordFadeDur);
    l1Windows.push({
      ...tok,
      startSec: s,
      endSec: Math.max(s + 0.06, e),
    });
  });

  l2Tokens.forEach((tok, idx) => {
    const s = starts[l1Tokens.length + idx] ?? 0.16;
    const e = Math.min(exitStart - 0.02, s + wordFadeDur);
    l2Windows.push({
      ...tok,
      startSec: s,
      endSec: Math.max(s + 0.06, e),
    });
  });

  return { beatDuration, exitStart, exitEnd, l1Windows, l2Windows };
}

export function evaluateCinematicNeonFrame(params: {
  relTime: number;
  beatStart: number;
  beatEnd: number;
  words?: CaptionWord[];
  l1Lines: string[];
  l2Lines: string[];
  cfg: Required<NeonOutlineConfig>;
}): CinematicNeonFrameState {
  const { relTime, beatStart, beatEnd, words, l1Lines, l2Lines, cfg } = params;
  const timeline = getCinematicNeonWordTimeline({
    beatStart,
    beatEnd,
    words,
    l1Lines,
    l2Lines,
    cfg,
  });

  if (relTime < 0 || relTime >= timeline.exitEnd) {
    return {
      visible: false,
      timeline,
      exitAlpha: 0,
      l1Words: timeline.l1Windows.map((w) => ({ ...w, alpha: 0, glowFactor: 0 })),
      l2Words: timeline.l2Windows.map((w) => ({ ...w, alpha: 0, glowFactor: 0 })),
    };
  }

  const exitAlpha =
    relTime >= timeline.exitStart
      ? Math.max(
          0,
          1 -
            easeInOutQuad(
              (relTime - timeline.exitStart) /
                Math.max(0.04, timeline.exitEnd - timeline.exitStart)
            )
        )
      : 1;

  const evalWord = (w: CinematicWordWindow): CinematicWordRenderState => {
    if (relTime < w.startSec) {
      return { ...w, alpha: 0, glowFactor: 0 };
    }
    const span = Math.max(0.04, w.endSec - w.startSec);
    const rawP = Math.min(1, Math.max(0, (relTime - w.startSec) / span));
    const alpha = easeOutCubic(rawP) * exitAlpha;
    // Subtle glow activation pulse as each word fades in, settling to crisp steady neon halo
    const activationBoost =
      rawP < 1 ? 0.55 + 0.72 * Math.sin(rawP * Math.PI * 0.78) : 1.0;
    const glowFactor = (cfg.neonGlow ? activationBoost * cfg.glowIntensity : 0) * alpha;
    return { ...w, alpha, glowFactor };
  };

  return {
    visible: exitAlpha > 0.01,
    timeline,
    exitAlpha,
    l1Words: timeline.l1Windows.map(evalWord),
    l2Words: timeline.l2Windows.map(evalWord),
  };
}
