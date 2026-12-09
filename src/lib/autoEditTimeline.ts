import type {
  AiEditDecision,
  AiEditStyle,
  AutoEditEventType,
  ClipCandidate,
  CropMode,
  SplitRegionConfig,
} from '../types.ts';

export interface AiEditStyleMeta {
  id: AiEditStyle;
  label: string;
  shortLabel: string;
  summary: string;
  highlights: string[];
  recommendedVideoMode: 'standard' | 'streamer';
  recommendedAspect: '9:16' | '1:1' | '16:9';
}

export const AI_EDIT_STYLES: AiEditStyleMeta[] = [
  {
    id: 'streamer-reaction',
    label: 'Streamer Reaction',
    shortLabel: 'Streamer',
    summary:
      'Facecam + gameplay split-screen, reaction punch-ins, Speed multi-color captions, and gaming event callouts.',
    highlights: ['Facecam Split', 'Reaction Zooms', 'Event Overlays', 'Speed Captions'],
    recommendedVideoMode: 'streamer',
    recommendedAspect: '9:16',
  },
  {
    id: 'viral-podcast',
    label: 'Viral Podcast',
    shortLabel: 'Podcast',
    summary:
      'Speaker-tracked framing, camera punch-ins on bold claims, key phrase emphasis, and dynamic Hormozi captions.',
    highlights: ['Speaker Focus', 'Camera Punch-Ins', 'Phrase Emphasis', 'Reaction Cuts'],
    recommendedVideoMode: 'standard',
    recommendedAspect: '9:16',
  },
  {
    id: 'gaming-highlights',
    label: 'Gaming Highlights',
    shortLabel: 'Gaming',
    summary:
      'Gameplay-first action framing, clutch zooms, whip transitions, dramatic overlays, and synced hype SFX.',
    highlights: ['Gameplay Focus', 'Action Zooms', 'Whip Transitions', 'Dramatic Callouts'],
    recommendedVideoMode: 'streamer',
    recommendedAspect: '9:16',
  },
];

export const AI_EDIT_EVENT_LABELS: Record<AutoEditEventType, string> = {
  scene: 'Scene Change',
  zoom: 'Smooth Zoom',
  'punch-in': 'Punch-In',
  crop: 'Crop Shift',
  'split-screen': 'Split-Screen',
  transition: 'Transition',
  reaction: 'Reaction Peak',
  'caption-emphasis': 'Caption Emphasis',
  overlay: 'Special Overlay',
  unchanged: 'Hold Clean',
};

export interface EvaluatedAutoEditFrame {
  stageZoom: number;
  stageFocusX: number;
  stageFocusY: number;
  activeCropMode: CropMode;
  activeSplitRatio: number;
  topCrop: SplitRegionConfig;
  bottomCrop: SplitRegionConfig;
  transitionFadeOpacity: number; // 0..1 black fade
  transitionFlashColor: 'gold' | 'green' | 'red' | null;
  transitionFlashAlpha: number; // 0..1
  transitionGlitchX: number; // px offset preview / relative shift
  transitionBlurPx: number;
  shakeActive: boolean;
  captionScaleBoost: number;
  captionHighlightColor?: string;
  unchangedHold: boolean;
  activeDecisions: AiEditDecision[];
}

function clampVal(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

function easeOutCubic(t: number): number {
  const x = clampVal(t, 0, 1);
  return 1 - Math.pow(1 - x, 3);
}

function envelopeWeight(rel: number, dur: number, attackSec: number, releaseSec: number): number {
  if (rel < 0 || rel > dur || dur <= 0) return 0;
  const a = Math.min(attackSec, dur * 0.45);
  const r = Math.min(releaseSec, dur * 0.45);
  if (a > 0 && rel < a) return easeOutCubic(rel / a);
  if (r > 0 && rel > dur - r) return easeOutCubic((dur - rel) / r);
  return 1;
}

export function evaluateAutoEditFrame(
  clip: ClipCandidate,
  absTime: number
): EvaluatedAutoEditFrame {
  const baseTop: SplitRegionConfig = clip.splitTopCrop || { x: 0.5, y: 0.25, zoom: 1 };
  const baseBottom: SplitRegionConfig = clip.splitBottomCrop || { x: 0.5, y: 0.72, zoom: 1 };
  const baseSplitRatio = clampVal(Number(clip.splitRatio ?? 0.44), 0.25, 0.75);
  const baseCropMode: CropMode = clip.cropMode || 'fill';
  const baseFocusX = clampVal(Number(clip.focusX ?? 0.5), 0, 1);

  const decisions = Array.isArray(clip.aiEditDecisions)
    ? clip.aiEditDecisions.filter(
        (d) =>
          d &&
          d.enabled !== false &&
          Number.isFinite(d.startTime) &&
          Number.isFinite(d.endTime) &&
          absTime >= d.startTime &&
          absTime <= d.endTime
      )
    : [];

  let stageZoom = 1;
  let stageFocusX = baseFocusX;
  let stageFocusY = 0.5;
  let activeCropMode: CropMode = baseCropMode;
  let activeSplitRatio = baseSplitRatio;
  let topCrop: SplitRegionConfig = { ...baseTop };
  let bottomCrop: SplitRegionConfig = { ...baseBottom };
  let transitionFadeOpacity = 0;
  let transitionFlashColor: 'gold' | 'green' | 'red' | null = null;
  let transitionFlashAlpha = 0;
  let transitionGlitchX = 0;
  let transitionBlurPx = 0;
  let shakeActive = false;
  let captionScaleBoost = 1;
  let captionHighlightColor: string | undefined;
  let unchangedHold = false;

  for (const d of decisions) {
    const dur = Math.max(0.08, d.endTime - d.startTime);
    const rel = absTime - d.startTime;

    if (d.type === 'unchanged') {
      unchangedHold = true;
      continue;
    }

    if (d.type === 'split-screen') {
      activeCropMode = d.cropMode || 'split';
      if (typeof d.splitRatio === 'number') {
        activeSplitRatio = clampVal(d.splitRatio, 0.25, 0.75);
      }
      if (typeof d.targetX === 'number' || typeof d.targetY === 'number' || typeof d.zoomScale === 'number') {
        const tgt = d.targetPane === 'bottom' ? bottomCrop : topCrop;
        tgt.x = typeof d.targetX === 'number' ? clampVal(d.targetX, 0, 1) : tgt.x;
        tgt.y = typeof d.targetY === 'number' ? clampVal(d.targetY, 0, 1) : tgt.y;
        if (typeof d.zoomScale === 'number') {
          tgt.zoom = clampVal(d.zoomScale, 1, 5);
        }
      }
    }

    if (d.type === 'crop') {
      if (d.cropMode) activeCropMode = d.cropMode;
      if (d.targetPane === 'top') {
        if (typeof d.targetX === 'number') topCrop.x = clampVal(d.targetX, 0, 1);
        if (typeof d.targetY === 'number') topCrop.y = clampVal(d.targetY, 0, 1);
        if (typeof d.zoomScale === 'number') topCrop.zoom = clampVal(d.zoomScale, 1, 5);
      } else if (d.targetPane === 'bottom') {
        if (typeof d.targetX === 'number') bottomCrop.x = clampVal(d.targetX, 0, 1);
        if (typeof d.targetY === 'number') bottomCrop.y = clampVal(d.targetY, 0, 1);
        if (typeof d.zoomScale === 'number') bottomCrop.zoom = clampVal(d.zoomScale, 1, 5);
      } else {
        if (typeof d.targetX === 'number') stageFocusX = clampVal(d.targetX, 0, 1);
        if (typeof d.targetY === 'number') stageFocusY = clampVal(d.targetY, 0, 1);
        if (typeof d.zoomScale === 'number') stageZoom = Math.max(stageZoom, clampVal(d.zoomScale, 1, 2.5));
      }
    }

    if (d.type === 'zoom' || d.type === 'punch-in' || d.type === 'reaction') {
      const targetZ = clampVal(
        Number(d.zoomScale ?? (d.type === 'punch-in' ? 1.28 : d.type === 'reaction' ? 1.22 : 1.18)),
        1,
        2.4
      );
      const w =
        d.type === 'punch-in'
          ? envelopeWeight(rel, dur, 0.08, 0.14)
          : envelopeWeight(rel, dur, 0.28, 0.28);
      const effectiveZ = 1 + (targetZ - 1) * w;

      if (d.cropMode) {
        activeCropMode = d.cropMode;
      }

      if (activeCropMode === 'split' && (d.targetPane === 'top' || d.targetPane === 'bottom')) {
        const pane = d.targetPane === 'top' ? topCrop : bottomCrop;
        pane.zoom = clampVal(pane.zoom * effectiveZ, 1, 5.5);
        if (typeof d.targetX === 'number') pane.x = clampVal(d.targetX, 0, 1);
        if (typeof d.targetY === 'number') pane.y = clampVal(d.targetY, 0, 1);
      } else {
        if (effectiveZ > stageZoom) {
          stageZoom = effectiveZ;
          if (typeof d.targetX === 'number') stageFocusX = clampVal(d.targetX, 0, 1);
          if (typeof d.targetY === 'number') stageFocusY = clampVal(d.targetY, 0, 1);
        }
      }

      if (d.impactShake && w > 0.35 && rel <= 0.36) {
        shakeActive = true;
      }
      if (d.flashColor && rel <= 0.24) {
        transitionFlashColor = d.flashColor === 'auto' ? 'gold' : d.flashColor;
        transitionFlashAlpha = Math.max(transitionFlashAlpha, (1 - rel / 0.24) * 0.72);
      }
    }

    if (d.type === 'transition') {
      const tType = d.transitionType || 'flash-cut';
      const progress = clampVal(rel / Math.max(0.12, Math.min(dur, 0.32)), 0, 1);
      if (tType === 'fade-black') {
        transitionFadeOpacity = Math.max(transitionFadeOpacity, Math.sin(progress * Math.PI) * 0.92);
      } else if (tType === 'flash-cut') {
        const decay = Math.max(0, 1 - progress);
        transitionFlashColor = d.flashColor === 'green' ? 'green' : d.flashColor === 'red' ? 'red' : 'gold';
        transitionFlashAlpha = Math.max(transitionFlashAlpha, decay * 0.85);
        transitionBlurPx = Math.max(transitionBlurPx, decay * 1.4);
      } else if (tType === 'whip-zoom') {
        const whip = Math.sin(progress * Math.PI);
        stageZoom = Math.max(stageZoom, 1 + whip * 0.24);
        transitionBlurPx = Math.max(transitionBlurPx, whip * 1.8);
      } else if (tType === 'glitch') {
        const jitter = Math.sin(rel * 95) * (1 - progress);
        transitionGlitchX = jitter * 7;
        transitionFlashColor = 'red';
        transitionFlashAlpha = Math.max(transitionFlashAlpha, (1 - progress) * 0.45);
        shakeActive = true;
      }
    }

    if (d.type === 'caption-emphasis') {
      const boost = clampVal(Number(d.captionScaleBoost ?? 1.14), 1.0, 1.35);
      captionScaleBoost = Math.max(captionScaleBoost, boost);
      if (d.captionHighlightColor) {
        captionHighlightColor = d.captionHighlightColor;
      }
    }

    if (d.type === 'scene' && d.transitionType && d.transitionType !== 'cut') {
      const progress = clampVal(rel / 0.22, 0, 1);
      if (progress < 1) {
        if (d.transitionType === 'whip-zoom') {
          stageZoom = Math.max(stageZoom, 1 + Math.sin(progress * Math.PI) * 0.16);
        } else if (d.transitionType === 'flash-cut') {
          transitionFlashColor = 'gold';
          transitionFlashAlpha = Math.max(transitionFlashAlpha, (1 - progress) * 0.55);
        }
      }
    }
  }

  if (unchangedHold) {
    // Explicit "keep footage unchanged" decision suppresses random motion/zoom
    stageZoom = 1;
    shakeActive = false;
  }

  return {
    stageZoom: Number(stageZoom.toFixed(4)),
    stageFocusX,
    stageFocusY,
    activeCropMode,
    activeSplitRatio,
    topCrop,
    bottomCrop,
    transitionFadeOpacity,
    transitionFlashColor,
    transitionFlashAlpha,
    transitionGlitchX,
    transitionBlurPx,
    shakeActive,
    captionScaleBoost,
    captionHighlightColor,
    unchangedHold,
    activeDecisions: decisions,
  };
}
