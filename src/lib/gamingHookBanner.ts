import type {
  GamingHookBannerAlign,
  GamingHookBannerConfig,
  GamingHookBannerFont,
  GamingHookBannerWeight,
} from '../types.ts';

export interface ResolvedGamingHookBannerConfig {
  enabled: boolean;
  text: string;
  fontFamily: GamingHookBannerFont;
  fontWeight: GamingHookBannerWeight;
  fontSize: number;
  letterSpacing: number;
  lineSpacing: number;
  textAlign: GamingHookBannerAlign;
  textColor: string;
  backgroundColor: string;
  heightPct: number;
  xPct: number;
  yPct: number;
  startTime: number;
  duration: number; // 0 means full remaining clip
  uppercase: boolean;
}

export const DEFAULT_GAMING_HOOK_BANNER: ResolvedGamingHookBannerConfig = {
  enabled: false,
  text: "POV: WHEN YOU CAN'T CONTROL\nYOUR RAGE",
  fontFamily: 'Barlow Condensed',
  fontWeight: 'extrabold',
  fontSize: 32,
  letterSpacing: 0.08,
  lineSpacing: 1.12,
  textAlign: 'center',
  textColor: '#000000',
  backgroundColor: '#FFFFFF',
  heightPct: 11.5,
  xPct: 0,
  yPct: 0,
  startTime: 0,
  duration: 0,
  uppercase: true,
};

const clampVal = (n: number, min: number, max: number) =>
  Math.max(min, Math.min(max, n));

const normalizeHex = (raw: string | undefined, fallback: string): string => {
  const s = String(raw || '').trim();
  if (/^#[0-9a-fA-F]{6}$/.test(s)) return s.toUpperCase();
  if (/^#[0-9a-fA-F]{3}$/.test(s)) {
    return `#${s[1]}${s[1]}${s[2]}${s[2]}${s[3]}${s[3]}`.toUpperCase();
  }
  return fallback;
};

const VALID_FONTS: GamingHookBannerFont[] = [
  'Barlow Condensed',
  'Bebas Neue',
  'Poppins',
  'Noto Sans',
  'Liberation Sans',
];

export function resolveGamingHookBannerConfig(
  cfg?: GamingHookBannerConfig | null
): ResolvedGamingHookBannerConfig {
  const c = cfg || {};
  const fontFamily = VALID_FONTS.includes(c.fontFamily as GamingHookBannerFont)
    ? (c.fontFamily as GamingHookBannerFont)
    : DEFAULT_GAMING_HOOK_BANNER.fontFamily;
  const fontWeight: GamingHookBannerWeight =
    c.fontWeight === 'semibold' || c.fontWeight === 'bold' || c.fontWeight === 'extrabold'
      ? c.fontWeight
      : DEFAULT_GAMING_HOOK_BANNER.fontWeight;
  const textAlign: GamingHookBannerAlign =
    c.textAlign === 'left' || c.textAlign === 'right' || c.textAlign === 'center'
      ? c.textAlign
      : DEFAULT_GAMING_HOOK_BANNER.textAlign;

  return {
    enabled: Boolean(c.enabled),
    text:
      typeof c.text === 'string'
        ? c.text.slice(0, 160)
        : DEFAULT_GAMING_HOOK_BANNER.text,
    fontFamily,
    fontWeight,
    fontSize: clampVal(
      Number(c.fontSize ?? DEFAULT_GAMING_HOOK_BANNER.fontSize),
      18,
      64
    ),
    letterSpacing: clampVal(
      Number(c.letterSpacing ?? DEFAULT_GAMING_HOOK_BANNER.letterSpacing),
      -0.02,
      0.25
    ),
    lineSpacing: clampVal(
      Number(c.lineSpacing ?? DEFAULT_GAMING_HOOK_BANNER.lineSpacing),
      0.9,
      1.6
    ),
    textAlign,
    textColor: normalizeHex(c.textColor, DEFAULT_GAMING_HOOK_BANNER.textColor),
    backgroundColor: normalizeHex(
      c.backgroundColor,
      DEFAULT_GAMING_HOOK_BANNER.backgroundColor
    ),
    heightPct: clampVal(
      Number(c.heightPct ?? DEFAULT_GAMING_HOOK_BANNER.heightPct),
      6,
      28
    ),
    xPct: clampVal(Number(c.xPct ?? DEFAULT_GAMING_HOOK_BANNER.xPct), -30, 30),
    yPct: clampVal(Number(c.yPct ?? DEFAULT_GAMING_HOOK_BANNER.yPct), 0, 85),
    startTime: Math.max(0, Number(c.startTime ?? DEFAULT_GAMING_HOOK_BANNER.startTime) || 0),
    duration: Math.max(0, Number(c.duration ?? DEFAULT_GAMING_HOOK_BANNER.duration) || 0),
    uppercase:
      typeof c.uppercase === 'boolean'
        ? c.uppercase
        : DEFAULT_GAMING_HOOK_BANNER.uppercase,
  };
}

export function getGamingHookBannerWindow(
  cfg: ResolvedGamingHookBannerConfig,
  clipDurationSec: number
): { start: number; end: number } {
  const safeClipDur = Math.max(0.2, clipDurationSec);
  const start = clampVal(cfg.startTime, 0, Math.max(0, safeClipDur - 0.1));
  const end =
    cfg.duration > 0
      ? clampVal(start + cfg.duration, start + 0.1, safeClipDur)
      : safeClipDur;
  return { start, end };
}

function getBannerFontAdvanceFactor(font: GamingHookBannerFont): number {
  switch (font) {
    case 'Bebas Neue':
      return 0.45;
    case 'Barlow Condensed':
      return 0.46;
    case 'Poppins':
      return 0.62;
    case 'Noto Sans':
      return 0.59;
    case 'Liberation Sans':
      return 0.58;
  }
}

function wrapSingleLineForWidth(
  line: string,
  fontPx: number,
  letterSpacingPx: number,
  advanceFactor: number,
  maxWidthPx: number
): string[] {
  const words = line.trim().split(/\s+/).filter(Boolean);
  if (words.length === 0) return [];
  const estWidth = (str: string) =>
    str.length * fontPx * advanceFactor + Math.max(0, str.length - 1) * letterSpacingPx;

  const out: string[] = [];
  let current = '';
  for (const w of words) {
    const candidate = current ? `${current} ${w}` : w;
    if (current && estWidth(candidate) > maxWidthPx) {
      out.push(current);
      current = w;
    } else {
      current = candidate;
    }
  }
  if (current) out.push(current);
  return out;
}

export interface GamingHookBannerMetrics {
  bannerX: number;
  bannerY: number;
  bannerW: number;
  bannerH: number;
  padX: number;
  fontPx: number;
  letterSpacingPx: number;
  lineStepPx: number;
  anchorX: number;
  lines: string[];
  lineCentersY: number[];
}

export function computeGamingHookBannerMetrics(params: {
  width: number;
  height: number;
  cfg: ResolvedGamingHookBannerConfig;
}): GamingHookBannerMetrics {
  const { width, height, cfg } = params;
  const safeW = Math.max(120, width);
  const safeH = Math.max(120, height);

  const bannerW = safeW;
  const bannerH = (safeH * cfg.heightPct) / 100;
  const bannerX = (safeW * cfg.xPct) / 100;
  const bannerY = (safeH * cfg.yPct) / 100;
  const padX = safeW * 0.035;
  const maxTextW = Math.max(40, bannerW - padX * 2);

  const fontPx = Math.max(8, (safeH * cfg.fontSize) / 1000);
  const letterSpacingPx = fontPx * cfg.letterSpacing;
  const lineStepPx = fontPx * cfg.lineSpacing;
  const advanceFactor = getBannerFontAdvanceFactor(cfg.fontFamily);

  const rawText = cfg.uppercase ? cfg.text.toUpperCase() : cfg.text;
  const explicitLines = rawText.split(/\r?\n/);
  const lines: string[] = [];
  for (const rawLine of explicitLines) {
    const wrapped = wrapSingleLineForWidth(
      rawLine,
      fontPx,
      letterSpacingPx,
      advanceFactor,
      maxTextW
    );
    lines.push(...wrapped);
  }

  const bannerCenterY = bannerY + bannerH / 2;
  const lineCentersY = lines.map(
    (_, idx) => bannerCenterY + (idx - (lines.length - 1) / 2) * lineStepPx
  );

  const anchorX =
    cfg.textAlign === 'left'
      ? bannerX + padX
      : cfg.textAlign === 'right'
      ? bannerX + bannerW - padX
      : bannerX + bannerW / 2;

  return {
    bannerX,
    bannerY,
    bannerW,
    bannerH,
    padX,
    fontPx,
    letterSpacingPx,
    lineStepPx,
    anchorX,
    lines,
    lineCentersY,
  };
}

export function formatHookLinesFromText(rawHook: string): string {
  const cleaned = String(rawHook || '').trim().replace(/\s+/g, ' ');
  if (!cleaned) return DEFAULT_GAMING_HOOK_BANNER.text;
  const words = cleaned.split(' ');
  if (words.length <= 3) return cleaned.toUpperCase();
  const splitIdx = Math.ceil(words.length * 0.6);
  return `${words.slice(0, splitIdx).join(' ')}\n${words.slice(splitIdx).join(' ')}`.toUpperCase();
}
