import type {
  CaptionWord,
  PodcastBrollItem,
  PodcastDialogueTurn,
  PodcastFxTrackConfig,
  PodcastShotSegment,
  PodcastSpeaker,
  PodcastSpeakerCutoutConfig,
  PodcastSubtitleConfig,
  PodcastWatermarkConfig,
} from '../types.ts';

export const PODCAST_HIGHLIGHT_PRESETS: Array<{
  id: 'yellow' | 'green' | 'cyan';
  label: string;
  hex: string;
}> = [
  { id: 'yellow', label: 'Yellow', hex: '#FACC15' },
  { id: 'green', label: 'Green', hex: '#22C55E' },
  { id: 'cyan', label: 'Cyan', hex: '#22D3EE' },
];

export const PODCAST_SUBTITLE_FONTS: Array<{
  id: PodcastSubtitleConfig['fontFamily'];
  label: string;
  cssStack: string;
}> = [
  { id: 'Noto Sans', label: 'Noto Sans (Bold Clean)', cssStack: '"Noto Sans", sans-serif' },
  { id: 'Poppins', label: 'Poppins (Modern Geometric)', cssStack: '"Poppins", sans-serif' },
  { id: 'Bebas Neue', label: 'Bebas Neue (Tall Condensed)', cssStack: '"Bebas Neue", sans-serif' },
  { id: 'Barlow Condensed', label: 'Barlow Condensed', cssStack: '"Barlow Condensed", sans-serif' },
  { id: 'Liberation Sans', label: 'Liberation Sans', cssStack: '"Liberation Sans", sans-serif' },
  { id: 'Liberation Serif', label: 'Liberation Serif', cssStack: '"Liberation Serif", serif' },
];

export const PODCAST_SPEAKER_COLORS = [
  '#FACC15',
  '#22D3EE',
  '#22C55E',
  '#FB7185',
  '#A855F7',
];

export function createDefaultSpeakerCutout(
  overrides: Partial<PodcastSpeakerCutoutConfig> = {}
): PodcastSpeakerCutoutConfig {
  return {
    backgroundRemoval: true,
    backgroundColor: '#000000',
    backgroundBlur: 0,
    subjectScale: 1.0,
    subjectOffsetX: 0,
    subjectOffsetY: 0.04,
    cropLeft: 0,
    cropRight: 0,
    cropTop: 0,
    cropBottom: 0,
    edgeRefinement: 0.58,
    edgeFeather: 2.4,
    shadowEnabled: true,
    shadowOpacity: 0.65,
    shadowBlur: 18,
    outlineEnabled: false,
    outlineColor: '#FFFFFF',
    outlineWidth: 2,
    quality: 'balanced',
    ...overrides,
  };
}

export function createDefaultSpeakers(count = 2): PodcastSpeaker[] {
  if (count <= 1) {
    return [
      {
        id: 'spk_1',
        label: 'Speaker 1',
        role: 'Host',
        accentColor: PODCAST_SPEAKER_COLORS[0],
        regionX: 0.5,
        regionY: 0.36,
        regionZoom: 1.35,
        cutout: createDefaultSpeakerCutout(),
      },
    ];
  }
  return [
    {
      id: 'spk_1',
      label: 'Speaker 1',
      role: 'Host',
      accentColor: PODCAST_SPEAKER_COLORS[0],
      regionX: 0.28,
      regionY: 0.36,
      regionZoom: 1.55,
      cutout: createDefaultSpeakerCutout(),
    },
    {
      id: 'spk_2',
      label: 'Speaker 2',
      role: 'Guest',
      accentColor: PODCAST_SPEAKER_COLORS[1],
      regionX: 0.72,
      regionY: 0.36,
      regionZoom: 1.55,
      cutout: createDefaultSpeakerCutout(),
    },
  ];
}

export function createDefaultPodcastSubtitles(
  overrides: Partial<PodcastSubtitleConfig> = {}
): PodcastSubtitleConfig {
  return {
    enabled: true,
    fontFamily: 'Noto Sans',
    fontSize: 56,
    fontWeight: 'extrabold',
    bold: true,
    letterSpacing: 0.03,
    lineSpacing: 1.12,
    uppercase: true,
    mainTextColor: '#FFFFFF',
    activeWordColor: '#FACC15',
    secondaryHighlightColor: '#22C55E',
    dynamicWordColors: false,
    karaokeEnabled: true,
    highlightSpeed: 1.0,
    timingOffsetSec: 0,
    highlightAnimation: 'karaoke-color',
    verticalPosPct: 79,
    horizontalAlign: 'center',
    maxWidthPct: 86,
    safeMarginPx: 64,
    maxLines: 2,
    shadowEnabled: true,
    shadowColor: '#000000',
    shadowOpacity: 0.85,
    shadowBlur: 10,
    strokeEnabled: true,
    strokeColor: '#000000',
    strokeWidth: 4.5,
    glowEnabled: false,
    glowColor: '#FACC15',
    glowIntensity: 0.55,
    backgroundOpacity: 0,
    backgroundColor: '#000000',
    ...overrides,
  };
}

export function createDefaultPodcastWatermark(
  overrides: Partial<PodcastWatermarkConfig> = {}
): PodcastWatermarkConfig {
  return {
    enabled: true,
    podcastName: 'THE PODCAST',
    watermarkText: '',
    socialHandle: '@podcastclips',
    logoDataUrl: undefined,
    color: '#FFFFFF',
    size: 1.0,
    opacity: 0.68,
    position: 'below-subtitles',
    ...overrides,
  };
}

export function createDefaultPodcastFx(
  overrides: Partial<PodcastFxTrackConfig> = {}
): PodcastFxTrackConfig {
  return {
    backgroundColor: '#000000',
    studioVignette: 0.35,
    cameraAutoEdit: true,
    audioGain: 1.0,
    audioMuted: false,
    ...overrides,
  };
}

export function clampNum(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, Number.isFinite(v) ? v : min));
}

export interface PodcastRect {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface PodcastDrawInstruction {
  speakerId: string;
  srcRect: PodcastRect;
  dstRect: PodcastRect;
  cutout: PodcastSpeakerCutoutConfig;
}

function makeEven(n: number): number {
  const r = Math.round(n);
  return r % 2 === 0 ? r : r + 1;
}

/**
 * Computes exact source crop and destination rectangle in output space (e.g. 1080x1920)
 * for a single speaker close-up shot with face/upper-body centering and user crop/scale offsets.
 */
export function computeSingleSpeakerPlacement(params: {
  srcW: number;
  srcH: number;
  outW: number;
  outH: number;
  speaker: PodcastSpeaker;
  zoomMultiplier?: number;
}): PodcastDrawInstruction {
  const { srcW, srcH, outW, outH, speaker, zoomMultiplier = 1 } = params;
  const safeSrcW = Math.max(32, srcW);
  const safeSrcH = Math.max(32, srcH);
  const cutout = speaker.cutout;

  // Target portrait pane aspect inside 9:16
  const scale = clampNum(cutout.subjectScale, 0.55, 2.0) * zoomMultiplier;
  const targetW = clampNum(outW * 0.96 * scale, outW * 0.45, outW * 1.45);
  const targetH = clampNum(outH * 0.78 * scale, outH * 0.38, outH * 1.08);
  const dstAR = targetW / targetH;

  // Compute source crop preserving upper-body framing around (regionX, regionY)
  const zoom = clampNum(speaker.regionZoom, 1.0, 3.2);
  let cropH = safeSrcH / zoom;
  let cropW = cropH * dstAR;
  if (cropW > safeSrcW) {
    cropW = safeSrcW;
    cropH = cropW / dstAR;
  }
  if (cropH > safeSrcH) {
    cropH = safeSrcH;
    cropW = cropH * dstAR;
  }

  // Apply explicit crop trims
  const trimL = clampNum(cutout.cropLeft, 0, 0.35);
  const trimR = clampNum(cutout.cropRight, 0, 0.35);
  const trimT = clampNum(cutout.cropTop, 0, 0.35);
  const trimB = clampNum(cutout.cropBottom, 0, 0.35);

  const usableWFrac = Math.max(0.25, 1 - trimL - trimR);
  const usableHFrac = Math.max(0.25, 1 - trimT - trimB);

  const cx = clampNum(speaker.regionX, 0.08, 0.92) * safeSrcW;
  // Slightly bias vertical crop down from face center so shoulders & upper body stay framed
  const cy = clampNum(speaker.regionY + 0.1, 0.12, 0.88) * safeSrcH;

  const baseSx = clampNum(cx - cropW / 2, 0, Math.max(0, safeSrcW - cropW));
  const baseSy = clampNum(cy - cropH / 2, 0, Math.max(0, safeSrcH - cropH));

  const sx = baseSx + cropW * trimL;
  const sy = baseSy + cropH * trimT;
  const sw = Math.max(16, cropW * usableWFrac);
  const sh = Math.max(16, cropH * usableHFrac);

  const dstW = makeEven(targetW * usableWFrac);
  const dstH = makeEven(targetH * usableHFrac);
  const centerX = outW * 0.5 + cutout.subjectOffsetX * outW;
  const centerY = outH * 0.45 + cutout.subjectOffsetY * outH;
  const dx = Math.round(centerX - dstW / 2);
  const dy = Math.round(centerY - dstH / 2);

  return {
    speakerId: speaker.id,
    srcRect: { x: sx, y: sy, w: sw, h: sh },
    dstRect: { x: dx, y: dy, w: dstW, h: dstH },
    cutout,
  };
}

/**
 * Computes two non-overlapping speaker placements (stacked vertical or side-by-side)
 * preserving natural proportions over the cinematic black background.
 */
export function computeTwoSpeakerPlacements(params: {
  srcW: number;
  srcH: number;
  outW: number;
  outH: number;
  speaker1: PodcastSpeaker;
  speaker2: PodcastSpeaker;
  layout?: 'stacked' | 'side-by-side';
}): PodcastDrawInstruction[] {
  const { srcW, srcH, outW, outH, speaker1, speaker2, layout = 'stacked' } = params;
  const safeSrcW = Math.max(32, srcW);
  const safeSrcH = Math.max(32, srcH);

  const slots: Array<{
    speaker: PodcastSpeaker;
    box: PodcastRect;
  }> =
    layout === 'side-by-side'
      ? [
          {
            speaker: speaker1,
            box: {
              x: Math.round(outW * 0.03),
              y: Math.round(outH * 0.14),
              w: makeEven(outW * 0.455),
              h: makeEven(outH * 0.58),
            },
          },
          {
            speaker: speaker2,
            box: {
              x: Math.round(outW * 0.515),
              y: Math.round(outH * 0.14),
              w: makeEven(outW * 0.455),
              h: makeEven(outH * 0.58),
            },
          },
        ]
      : [
          {
            speaker: speaker1,
            box: {
              x: Math.round(outW * 0.06),
              y: Math.round(outH * 0.05),
              w: makeEven(outW * 0.88),
              h: makeEven(outH * 0.355),
            },
          },
          {
            speaker: speaker2,
            box: {
              x: Math.round(outW * 0.06),
              y: Math.round(outH * 0.42),
              w: makeEven(outW * 0.88),
              h: makeEven(outH * 0.355),
            },
          },
        ];

  return slots.map(({ speaker, box }) => {
    const cutout = speaker.cutout;
    const scale = clampNum(cutout.subjectScale, 0.7, 1.45);
    const slotAR = box.w / box.h;
    const zoom = clampNum(speaker.regionZoom, 1.15, 2.8);
    let cropH = safeSrcH / zoom;
    let cropW = cropH * slotAR;
    if (cropW > safeSrcW) {
      cropW = safeSrcW;
      cropH = cropW / slotAR;
    }

    const trimL = clampNum(cutout.cropLeft, 0, 0.3);
    const trimR = clampNum(cutout.cropRight, 0, 0.3);
    const trimT = clampNum(cutout.cropTop, 0, 0.3);
    const trimB = clampNum(cutout.cropBottom, 0, 0.3);
    const uw = Math.max(0.3, 1 - trimL - trimR);
    const uh = Math.max(0.3, 1 - trimT - trimB);

    const cx = clampNum(speaker.regionX, 0.08, 0.92) * safeSrcW;
    const cy = clampNum(speaker.regionY + 0.08, 0.12, 0.88) * safeSrcH;
    const bx = clampNum(cx - cropW / 2, 0, Math.max(0, safeSrcW - cropW));
    const by = clampNum(cy - cropH / 2, 0, Math.max(0, safeSrcH - cropH));

    const dw = makeEven(box.w * scale * uw);
    const dh = makeEven(box.h * scale * uh);
    const dx = Math.round(box.x + (box.w - dw) / 2 + cutout.subjectOffsetX * box.w * 0.5);
    const dy = Math.round(box.y + (box.h - dh) / 2 + cutout.subjectOffsetY * box.h * 0.5);

    return {
      speakerId: speaker.id,
      srcRect: {
        x: bx + cropW * trimL,
        y: by + cropH * trimT,
        w: Math.max(16, cropW * uw),
        h: Math.max(16, cropH * uh),
      },
      dstRect: { x: dx, y: dy, w: dw, h: dh },
      cutout,
    };
  });
}

export function computeFullFramePlacement(params: {
  srcW: number;
  srcH: number;
  outW: number;
  outH: number;
  fitMode?: 'contain' | 'cover';
}): { srcRect: PodcastRect; dstRect: PodcastRect } {
  const { srcW, srcH, outW, outH, fitMode = 'contain' } = params;
  const safeSrcW = Math.max(32, srcW);
  const safeSrcH = Math.max(32, srcH);
  const srcAR = safeSrcW / safeSrcH;
  const outAR = outW / outH;

  if (fitMode === 'cover') {
    const sw = srcAR > outAR ? safeSrcH * outAR : safeSrcW;
    const sh = srcAR > outAR ? safeSrcH : safeSrcW / outAR;
    return {
      srcRect: {
        x: (safeSrcW - sw) / 2,
        y: (safeSrcH - sh) / 2,
        w: sw,
        h: sh,
      },
      dstRect: { x: 0, y: 0, w: outW, h: outH },
    };
  }

  const dw = srcAR > outAR ? outW : makeEven(outH * srcAR);
  const dh = srcAR > outAR ? makeEven(outW / srcAR) : outH;
  return {
    srcRect: { x: 0, y: 0, w: safeSrcW, h: safeSrcH },
    dstRect: {
      x: Math.round((outW - dw) / 2),
      y: Math.round((outH - dh) / 2),
      w: dw,
      h: dh,
    },
  };
}

/**
 * Generates clean non-overlapping camera shot segments across [clipStart, clipEnd]
 * following speaker dialogue turns, adding periodic two-speaker reaction beats when >=2 speakers exist.
 */
export function buildAutoCameraShots(params: {
  clipStart: number;
  clipEnd: number;
  dialogue: PodcastDialogueTurn[];
  speakers: PodcastSpeaker[];
  autoEdit?: boolean;
}): PodcastShotSegment[] {
  const { clipStart, clipEnd, dialogue, speakers, autoEdit = true } = params;
  const s1 = speakers[0]?.id || 'spk_1';
  const s2 = speakers[1]?.id;

  const inRange = dialogue
    .filter((d) => d.end > clipStart + 0.05 && d.start < clipEnd - 0.05)
    .map((d) => ({
      ...d,
      start: Math.max(clipStart, d.start),
      end: Math.min(clipEnd, d.end),
    }))
    .sort((a, b) => a.start - b.start);

  if (!autoEdit || inRange.length === 0) {
    return [
      {
        id: `shot_1_${Math.round(clipStart * 10)}`,
        start: Number(clipStart.toFixed(2)),
        end: Number(clipEnd.toFixed(2)),
        shotType: s2 && !autoEdit ? 'two-speaker' : 'single-closeup',
        primarySpeakerId: s1,
        secondarySpeakerId: s2,
        transition: 'cut',
        transitionDuration: 0.16,
        twoPersonLayout: 'stacked',
      },
    ];
  }

  // Merge adjacent turns by the same speaker if gap <= 0.45s so cuts aren't frantic
  const merged: Array<{ speakerId: string; start: number; end: number }> = [];
  for (const turn of inRange) {
    const prev = merged[merged.length - 1];
    if (prev && prev.speakerId === turn.speakerId && turn.start - prev.end <= 0.45) {
      prev.end = Math.max(prev.end, turn.end);
    } else {
      merged.push({ speakerId: turn.speakerId, start: turn.start, end: turn.end });
    }
  }

  // Ensure continuous timeline coverage [clipStart, clipEnd] with zero black gaps
  if (merged.length > 0) {
    merged[0].start = clipStart;
    for (let i = 0; i < merged.length - 1; i++) {
      const mid = (merged[i].end + merged[i + 1].start) / 2;
      merged[i].end = mid;
      merged[i + 1].start = mid;
    }
    merged[merged.length - 1].end = clipEnd;
  }

  const shots: PodcastShotSegment[] = [];
  merged.forEach((m, idx) => {
    const dur = m.end - m.start;
    const otherSpeaker = speakers.find((sp) => sp.id !== m.speakerId)?.id;
    // Insert a natural two-speaker split reaction beat at the tail of long (>7.5s) monologues
    if (s2 && otherSpeaker && dur >= 7.5) {
      const splitPoint = Number((m.end - 2.6).toFixed(2));
      shots.push({
        id: `shot_${idx}_a`,
        start: Number(m.start.toFixed(2)),
        end: splitPoint,
        shotType: 'single-closeup',
        primarySpeakerId: m.speakerId,
        secondarySpeakerId: otherSpeaker,
        transition: idx === 0 ? 'cut' : 'crossfade',
        transitionDuration: 0.14,
        twoPersonLayout: 'stacked',
      });
      shots.push({
        id: `shot_${idx}_b`,
        start: splitPoint,
        end: Number(m.end.toFixed(2)),
        shotType: 'two-speaker',
        primarySpeakerId: m.speakerId,
        secondarySpeakerId: otherSpeaker,
        transition: 'crossfade',
        transitionDuration: 0.18,
        twoPersonLayout: 'stacked',
      });
    } else {
      shots.push({
        id: `shot_${idx}`,
        start: Number(m.start.toFixed(2)),
        end: Number(m.end.toFixed(2)),
        shotType: 'single-closeup',
        primarySpeakerId: m.speakerId,
        secondarySpeakerId: otherSpeaker,
        transition: idx === 0 ? 'cut' : 'crossfade',
        transitionDuration: 0.12,
        twoPersonLayout: 'stacked',
      });
    }
  });

  return shots;
}

export interface PodcastKaraokeWordState {
  text: string;
  start: number;
  end: number;
  isActive: boolean;
  isSpoken: boolean;
  highlightHex: string;
  scale: number;
}

export interface PodcastKaraokeLineState {
  words: PodcastKaraokeWordState[];
}

export interface PodcastKaraokeFrame {
  turnId: string;
  speakerId: string;
  lines: PodcastKaraokeLineState[];
}

export function resolveTurnWordTimings(turn: PodcastDialogueTurn): CaptionWord[] {
  if (Array.isArray(turn.words) && turn.words.length > 0) {
    return turn.words;
  }
  const tokens = turn.text.trim().split(/\s+/).filter(Boolean);
  if (tokens.length === 0) return [];
  const weights = tokens.map((w) => Math.max(2, w.replace(/[^a-z0-9]/gi, '').length) + 1.5);
  const totalW = weights.reduce((a, b) => a + b, 0);
  const span = Math.max(0.2, turn.end - turn.start);
  let cursor = turn.start;
  return tokens.map((word, idx) => {
    const dur = (weights[idx] / totalW) * span;
    const s = cursor;
    const e = idx === tokens.length - 1 ? turn.end : Math.min(turn.end, s + dur);
    cursor = e;
    return { word, start: Number(s.toFixed(3)), end: Number(e.toFixed(3)) };
  });
}

/**
 * Splits a dialogue turn into compact 1-2 line karaoke chunks (max ~4-6 words per visual beat)
 * and computes exact real-time word-by-word highlight state at `timeSec`.
 */
export function evaluatePodcastKaraokeAtTime(params: {
  dialogue: PodcastDialogueTurn[];
  timeSec: number;
  cfg: PodcastSubtitleConfig;
}): PodcastKaraokeFrame | null {
  const { dialogue, timeSec, cfg } = params;
  if (!cfg.enabled || dialogue.length === 0) return null;

  const evalTime = timeSec - cfg.timingOffsetSec;
  const activeTurn = dialogue.find((t) => evalTime >= t.start - 0.04 && evalTime <= t.end + 0.08);
  if (!activeTurn) return null;

  const allWords = resolveTurnWordTimings(activeTurn);
  if (allWords.length === 0) return null;

  // Group turn words into short scannable phrases (4-6 words or max ~28 chars) so subtitles stay 1-2 compact lines
  const phrases: CaptionWord[][] = [];
  let bucket: CaptionWord[] = [];
  let charCount = 0;
  for (const w of allWords) {
    const projectedChars = charCount + (bucket.length > 0 ? 1 : 0) + w.word.length;
    if (bucket.length > 0 && (bucket.length >= (cfg.maxLines === 1 ? 3 : 6) || projectedChars > (cfg.maxLines === 1 ? 18 : 34))) {
      phrases.push(bucket);
      bucket = [w];
      charCount = w.word.length;
    } else {
      bucket.push(w);
      charCount = projectedChars;
    }
  }
  if (bucket.length > 0) phrases.push(bucket);

  // Pick the phrase active at evalTime
  let activePhraseIdx = 0;
  let activePhrase = phrases[0];
  for (let i = 0; i < phrases.length; i++) {
    const p = phrases[i];
    const pStart = p[0].start;
    const nextStart = phrases[i + 1]?.[0]?.start ?? p[p.length - 1].end + 0.12;
    if (evalTime >= pStart - 0.04 && evalTime < nextStart) {
      activePhrase = p;
      activePhraseIdx = i;
      break;
    }
    if (evalTime >= pStart) {
      activePhrase = p;
      activePhraseIdx = i;
    }
  }

  // Split activePhrase into 1 or 2 balanced lines
  const linesWords: CaptionWord[][] =
    cfg.maxLines === 2 && activePhrase.length >= 4
      ? (() => {
          const mid = Math.ceil(activePhrase.length / 2);
          return [activePhrase.slice(0, mid), activePhrase.slice(mid)];
        })()
      : [activePhrase];

  const speed = clampNum(cfg.highlightSpeed, 0.5, 2.0);
  const emphasisLower = activeTurn.emphasisWord?.trim().toLowerCase();

  // Pick one active word cleanly matching exact audio timestamp
  let activeWordFlatIdx = -1;
  for (let i = 0; i < activePhrase.length; i++) {
    const w = activePhrase[i];
    const dur = Math.max(0.05, w.end - w.start);
    const effEnd = w.start + dur / speed;
    if (evalTime >= w.start - 0.025 && evalTime <= effEnd + 0.04) {
      activeWordFlatIdx = i;
      break;
    }
  }
  if (activeWordFlatIdx === -1 && activePhrase.length > 0) {
    for (let i = activePhrase.length - 1; i >= 0; i--) {
      if (evalTime >= activePhrase[i].start) {
        activeWordFlatIdx = i;
        break;
      }
    }
    if (activeWordFlatIdx === -1) activeWordFlatIdx = 0;
  }

  const turnIdx = Math.max(0, dialogue.findIndex((d) => d.id === activeTurn.id));
  const dynamicCyclePalette = ['#FACC15', '#22C55E', '#22D3EE', '#A855F7', '#FB7185'];
  const effActiveColor = cfg.dynamicWordColors
    ? dynamicCyclePalette[(turnIdx + activePhraseIdx) % dynamicCyclePalette.length]
    : cfg.activeWordColor;
  const effSecondaryColor = cfg.dynamicWordColors
    ? dynamicCyclePalette[(turnIdx + activePhraseIdx + 1) % dynamicCyclePalette.length]
    : cfg.secondaryHighlightColor;

  let runningIdx = 0;
  const lines: PodcastKaraokeLineState[] = linesWords.map((lineArr) => ({
    words: lineArr.map((w) => {
      const idx = runningIdx++;
      const display = cfg.uppercase ? w.word.toUpperCase() : w.word;
      const isAct = cfg.karaokeEnabled && idx === activeWordFlatIdx;
      const isSpoken = cfg.karaokeEnabled && evalTime >= w.start;
      const cleanToken = w.word.replace(/[^a-z0-9']/gi, '').toLowerCase();
      const isEmphasis = Boolean(emphasisLower && cleanToken === emphasisLower);
      const highlightHex = isAct
        ? effActiveColor
        : isEmphasis && cfg.karaokeEnabled && isSpoken
        ? effSecondaryColor
        : cfg.mainTextColor;
      const scale =
        isAct && cfg.highlightAnimation === 'karaoke-pop'
          ? 1.07
          : isAct && cfg.highlightAnimation === 'karaoke-glow'
          ? 1.03
          : 1.0;

      return {
        text: display,
        start: w.start,
        end: w.end,
        isActive: isAct,
        isSpoken,
        highlightHex,
        scale,
      };
    }),
  }));

  return {
    turnId: activeTurn.id,
    speakerId: activeTurn.speakerId,
    lines,
  };
}

export function findActiveBrollAtTime(
  broll: PodcastBrollItem[],
  timeSec: number
): { item: PodcastBrollItem; alpha: number } | null {
  for (const item of broll) {
    if (!item.enabled || !item.mediaUrl) continue;
    if (timeSec >= item.start && timeSec <= item.end) {
      const td = clampNum(item.transitionDuration ?? 0.25, 0.02, Math.max(0.05, (item.end - item.start) / 2.5));
      const inAlpha = clampNum((timeSec - item.start) / td, 0, 1);
      const outAlpha = clampNum((item.end - timeSec) / td, 0, 1);
      return { item, alpha: Math.min(inAlpha, outAlpha) };
    }
  }
  return null;
}

export function findActiveShotAtTime(
  shots: PodcastShotSegment[],
  timeSec: number
): PodcastShotSegment | null {
  if (shots.length === 0) return null;
  const exact = shots.find((s) => timeSec >= s.start && timeSec <= s.end);
  if (exact) return exact;
  if (timeSec < shots[0].start) return shots[0];
  return shots[shots.length - 1];
}
