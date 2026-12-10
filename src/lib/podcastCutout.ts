import { FaceDetector, FilesetResolver, ImageSegmenter } from '@mediapipe/tasks-vision';
import type {
  PodcastShotSegment,
  PodcastSpeaker,
  PodcastSpeakerCutoutConfig,
} from '../types';
import {
  clampNum,
  computeSingleSpeakerPlacement,
  computeTwoSpeakerPlacements,
  findActiveBrollAtTime,
  findActiveShotAtTime,
  type PodcastDrawInstruction,
} from './podcastStudio';
import type { PodcastBrollItem } from '../types';

let filesetPromise: Promise<Awaited<ReturnType<typeof FilesetResolver.forVisionTasks>>> | null = null;
let segmenterPromise: Promise<ImageSegmenter> | null = null;
let faceDetectorPromise: Promise<FaceDetector> | null = null;

async function getVisionFileset() {
  if (!filesetPromise) {
    filesetPromise = FilesetResolver.forVisionTasks('/mediapipe/wasm');
  }
  return filesetPromise;
}

export async function getPodcastImageSegmenter(): Promise<ImageSegmenter> {
  if (!segmenterPromise) {
    segmenterPromise = (async () => {
      const fileset = await getVisionFileset();
      try {
        return await ImageSegmenter.createFromOptions(fileset, {
          baseOptions: {
            modelAssetPath: '/mediapipe/models/selfie_segmenter_landscape.tflite',
            delegate: 'GPU',
          },
          runningMode: 'VIDEO',
          outputCategoryMask: false,
          outputConfidenceMasks: true,
        });
      } catch {
        return await ImageSegmenter.createFromOptions(fileset, {
          baseOptions: {
            modelAssetPath: '/mediapipe/models/selfie_segmenter_landscape.tflite',
            delegate: 'CPU',
          },
          runningMode: 'VIDEO',
          outputCategoryMask: false,
          outputConfidenceMasks: true,
        });
      }
    })().catch((err) => {
      segmenterPromise = null;
      throw err;
    });
  }
  return segmenterPromise;
}

export async function getPodcastFaceDetector(): Promise<FaceDetector> {
  if (!faceDetectorPromise) {
    faceDetectorPromise = (async () => {
      const fileset = await getVisionFileset();
      try {
        return await FaceDetector.createFromOptions(fileset, {
          baseOptions: {
            modelAssetPath: '/mediapipe/models/blaze_face_short_range.tflite',
            delegate: 'GPU',
          },
          runningMode: 'VIDEO',
          minDetectionConfidence: 0.42,
        });
      } catch {
        return await FaceDetector.createFromOptions(fileset, {
          baseOptions: {
            modelAssetPath: '/mediapipe/models/blaze_face_short_range.tflite',
            delegate: 'CPU',
          },
          runningMode: 'VIDEO',
          minDetectionConfidence: 0.42,
        });
      }
    })().catch((err) => {
      faceDetectorPromise = null;
      throw err;
    });
  }
  return faceDetectorPromise;
}

// Reusable offscreen scratch buffers so 30fps preview incurs zero GC churn
const scratch = {
  segWorkCanvas: null as HTMLCanvasElement | null,
  segMaskCanvas: null as HTMLCanvasElement | null,
  segMaskImage: null as ImageData | null,
  fgCanvas: null as HTMLCanvasElement | null,
  outlineCanvas: null as HTMLCanvasElement | null,
  matteOutCanvas: null as HTMLCanvasElement | null,
  lastTimestampMs: 0,
};

function nextMonotonicMs(candidateMs: number): number {
  const safe = Math.max(1, Math.round(candidateMs));
  const out = safe <= scratch.lastTimestampMs ? scratch.lastTimestampMs + 1 : safe;
  scratch.lastTimestampMs = out;
  return out;
}

function getOrCreateCanvas(
  key: 'segWorkCanvas' | 'segMaskCanvas' | 'fgCanvas' | 'outlineCanvas' | 'matteOutCanvas',
  w: number,
  h: number
): HTMLCanvasElement {
  let c = scratch[key];
  if (!c) {
    c = document.createElement('canvas');
    scratch[key] = c;
  }
  if (c.width !== w || c.height !== h) {
    c.width = w;
    c.height = h;
  }
  return c;
}

function getWorkWidthForQuality(q: PodcastSpeakerCutoutConfig['quality']): number {
  if (q === 'ultra') return 384;
  if (q === 'fast') return 192;
  return 272;
}

/**
 * Runs genuine MediaPipe Selfie Segmentation on a cropped speaker frame and returns
 * a feathered soft-edge mask canvas + applies subject cutout, outline, and shadow onto `targetCtx`.
 */
export function renderCutoutSpeakerToCanvas(params: {
  targetCtx: CanvasRenderingContext2D;
  videoEl: HTMLVideoElement;
  segmenter: ImageSegmenter | null;
  instruction: PodcastDrawInstruction;
  timestampMs: number;
  maskOnlyCtx?: CanvasRenderingContext2D;
  compositeAlpha?: number;
}): boolean {
  const {
    targetCtx,
    videoEl,
    segmenter,
    instruction,
    timestampMs,
    maskOnlyCtx,
    compositeAlpha = 1,
  } = params;
  const { srcRect, dstRect, cutout } = instruction;
  if (videoEl.readyState < 2 || srcRect.w < 4 || srcRect.h < 4 || dstRect.w < 4 || dstRect.h < 4) {
    return false;
  }

  // When background removal is disabled, draw framed speaker (with optional background blur / shadow)
  if (!cutout.backgroundRemoval || !segmenter) {
    targetCtx.save();
    targetCtx.globalAlpha = compositeAlpha;
    if (cutout.shadowEnabled) {
      targetCtx.shadowColor = `rgba(0,0,0,${clampNum(cutout.shadowOpacity, 0, 1)})`;
      targetCtx.shadowBlur = cutout.shadowBlur;
    }
    if (cutout.backgroundBlur > 0.2) {
      targetCtx.filter = `blur(${cutout.backgroundBlur.toFixed(1)}px)`;
    }
    targetCtx.drawImage(
      videoEl,
      srcRect.x,
      srcRect.y,
      srcRect.w,
      srcRect.h,
      dstRect.x,
      dstRect.y,
      dstRect.w,
      dstRect.h
    );
    targetCtx.restore();
    if (maskOnlyCtx) {
      maskOnlyCtx.save();
      maskOnlyCtx.fillStyle = `rgba(255,255,255,${compositeAlpha})`;
      maskOnlyCtx.fillRect(dstRect.x, dstRect.y, dstRect.w, dstRect.h);
      maskOnlyCtx.restore();
    }
    return true;
  }

  const workW = getWorkWidthForQuality(cutout.quality);
  const workH = Math.max(64, Math.round((workW * srcRect.h) / srcRect.w));
  const workCanvas = getOrCreateCanvas('segWorkCanvas', workW, workH);
  const workCtx = workCanvas.getContext('2d', { willReadFrequently: true });
  if (!workCtx) return false;

  workCtx.clearRect(0, 0, workW, workH);
  workCtx.drawImage(videoEl, srcRect.x, srcRect.y, srcRect.w, srcRect.h, 0, 0, workW, workH);

  let segResult: ReturnType<ImageSegmenter['segmentForVideo']> | null = null;
  try {
    segResult = segmenter.segmentForVideo(workCanvas, nextMonotonicMs(timestampMs));
    const confMask = segResult?.confidenceMasks?.[0];
    if (!confMask) {
      return false;
    }
    const rawFloats = confMask.getAsFloat32Array();
    const mw = confMask.width;
    const mh = confMask.height;

    const maskCanvas = getOrCreateCanvas('segMaskCanvas', mw, mh);
    const maskCtx = maskCanvas.getContext('2d');
    if (!maskCtx) return false;
    if (!scratch.segMaskImage || scratch.segMaskImage.width !== mw || scratch.segMaskImage.height !== mh) {
      scratch.segMaskImage = new ImageData(mw, mh);
    }
    const imgData = scratch.segMaskImage;
    const data = imgData.data;

    // Edge refinement controls soft-ramp threshold window cleanly without harsh staircase aliasing
    const refine = clampNum(cutout.edgeRefinement, 0, 1);
    const lowThresh = 0.16 + refine * 0.34; // 0.16 .. 0.50
    const highThresh = Math.min(0.96, lowThresh + (0.36 - refine * 0.22));
    const invSpan = 1 / Math.max(0.06, highThresh - lowThresh);

    const len = mw * mh;
    for (let i = 0; i < len; i++) {
      const p = rawFloats[i];
      let a: number;
      if (p <= lowThresh) {
        a = 0;
      } else if (p >= highThresh) {
        a = 255;
      } else {
        const t = (p - lowThresh) * invSpan;
        // smoothstep
        const s = t * t * (3 - 2 * t);
        a = Math.round(s * 255);
      }
      const o = i * 4;
      data[o] = 255;
      data[o + 1] = 255;
      data[o + 2] = 255;
      data[o + 3] = a;
    }
    maskCtx.putImageData(imgData, 0, 0);

    const fgW = Math.max(16, Math.round(dstRect.w));
    const fgH = Math.max(16, Math.round(dstRect.h));
    const fgCanvas = getOrCreateCanvas('fgCanvas', fgW, fgH);
    const fgCtx = fgCanvas.getContext('2d');
    if (!fgCtx) return false;

    // Build feathered alpha mask into fgCanvas
    fgCtx.clearRect(0, 0, fgW, fgH);
    fgCtx.save();
    if (cutout.edgeFeather > 0.15) {
      fgCtx.filter = `blur(${(cutout.edgeFeather * (fgW / 640)).toFixed(2)}px)`;
    }
    fgCtx.drawImage(maskCanvas, 0, 0, mw, mh, 0, 0, fgW, fgH);
    fgCtx.restore();

    if (maskOnlyCtx) {
      maskOnlyCtx.save();
      maskOnlyCtx.globalAlpha = compositeAlpha;
      maskOnlyCtx.drawImage(fgCanvas, 0, 0, fgW, fgH, dstRect.x, dstRect.y, dstRect.w, dstRect.h);
      maskOnlyCtx.restore();
    }

    // Optional subject outline drawn behind cutout silhouette
    if (cutout.outlineEnabled && cutout.outlineWidth > 0.2) {
      const outCanvas = getOrCreateCanvas('outlineCanvas', fgW, fgH);
      const outCtx = outCanvas.getContext('2d');
      if (outCtx) {
        outCtx.clearRect(0, 0, fgW, fgH);
        outCtx.drawImage(fgCanvas, 0, 0);
        outCtx.globalCompositeOperation = 'source-in';
        outCtx.fillStyle = cutout.outlineColor || '#FFFFFF';
        outCtx.fillRect(0, 0, fgW, fgH);
        outCtx.globalCompositeOperation = 'source-over';

        const r = clampNum(cutout.outlineWidth * (fgW / 640), 1, 14);
        targetCtx.save();
        targetCtx.globalAlpha = compositeAlpha * 0.92;
        const angles = 8;
        for (let k = 0; k < angles; k++) {
          const ang = (k / angles) * Math.PI * 2;
          targetCtx.drawImage(
            outCanvas,
            dstRect.x + Math.cos(ang) * r,
            dstRect.y + Math.sin(ang) * r,
            dstRect.w,
            dstRect.h
          );
        }
        targetCtx.restore();
      }
    }

    // Clip RGB subject to smooth feathered matte
    fgCtx.save();
    fgCtx.globalCompositeOperation = 'source-in';
    fgCtx.drawImage(videoEl, srcRect.x, srcRect.y, srcRect.w, srcRect.h, 0, 0, fgW, fgH);
    fgCtx.restore();

    // Draw cutout onto target stage with optional drop shadow
    targetCtx.save();
    targetCtx.globalAlpha = compositeAlpha;
    if (cutout.shadowEnabled && cutout.shadowOpacity > 0.02) {
      targetCtx.shadowColor = `rgba(0,0,0,${clampNum(cutout.shadowOpacity, 0, 1)})`;
      targetCtx.shadowBlur = cutout.shadowBlur * (fgW / 640);
      targetCtx.shadowOffsetY = 6 * (fgW / 640);
    }
    targetCtx.drawImage(fgCanvas, 0, 0, fgW, fgH, dstRect.x, dstRect.y, dstRect.w, dstRect.h);
    targetCtx.restore();

    return true;
  } finally {
    segResult?.close();
  }
}

export interface DetectedSpeakerSeed {
  regionX: number;
  regionY: number;
  regionZoom: number;
  avatarDataUrl?: string;
}

/**
 * Uses genuine MediaPipe BlazeFace FaceDetector across sampled video timestamps
 * to find unique speaker positions (1, 2, or 3 speakers) and capture clean portrait avatars.
 */
export async function detectPodcastSpeakersFromVideo(
  videoUrl: string,
  durationSec: number
): Promise<DetectedSpeakerSeed[]> {
  const detector = await getPodcastFaceDetector();
  const video = document.createElement('video');
  video.crossOrigin = 'anonymous';
  video.muted = true;
  video.playsInline = true;
  video.preload = 'auto';
  video.src = videoUrl;

  await new Promise<void>((resolve, reject) => {
    const onErr = () => reject(new Error('Failed to load video for face detection.'));
    video.addEventListener('loadeddata', () => resolve(), { once: true });
    video.addEventListener('error', onErr, { once: true });
  });

  const vw = Math.max(64, video.videoWidth || 1280);
  const vh = Math.max(64, video.videoHeight || 720);
  const sampleCount = 7;
  const safeDur = Math.max(1, durationSec || video.duration || 10);
  const rawDetections: Array<{ cx: number; cy: number; bw: number; bh: number; time: number }> = [];

  for (let i = 0; i < sampleCount; i++) {
    const t = clampNum(((i + 0.5) / sampleCount) * safeDur, 0.2, Math.max(0.2, safeDur - 0.2));
    video.currentTime = t;
    await new Promise<void>((res) => {
      video.addEventListener('seeked', () => res(), { once: true });
    });
    const res = detector.detectForVideo(video, nextMonotonicMs((i + 1) * 300));
    for (const det of res.detections) {
      const box = det.boundingBox;
      if (!box || box.width < 12 || box.height < 12) continue;
      rawDetections.push({
        cx: clampNum((box.originX + box.width / 2) / vw, 0.06, 0.94),
        cy: clampNum((box.originY + box.height / 2) / vh, 0.08, 0.88),
        bw: box.width / vw,
        bh: box.height / vh,
        time: t,
      });
    }
  }

  if (rawDetections.length === 0) {
    video.src = '';
    return [];
  }

  // Cluster horizontally (gap >= 0.16 normalized width separates distinct seats)
  const sorted = [...rawDetections].sort((a, b) => a.cx - b.cx);
  const clusters: Array<typeof rawDetections> = [];
  for (const d of sorted) {
    const last = clusters[clusters.length - 1];
    const lastMeanX = last ? last.reduce((s, x) => s + x.cx, 0) / last.length : -999;
    if (last && Math.abs(d.cx - lastMeanX) < 0.16) {
      last.push(d);
    } else {
      clusters.push([d]);
    }
  }

  // Sort significant clusters left-to-right (up to 3 speakers)
  const significant = clusters
    .filter((c) => c.length >= 1)
    .sort((a, b) => b.length - a.length)
    .slice(0, 3)
    .sort((a, b) => a[0].cx - b[0].cx);

  const thumbCanvas = document.createElement('canvas');
  thumbCanvas.width = 160;
  thumbCanvas.height = 160;
  const thumbCtx = thumbCanvas.getContext('2d');

  const seeds: DetectedSpeakerSeed[] = [];
  for (const cluster of significant) {
    const meanX = cluster.reduce((s, d) => s + d.cx, 0) / cluster.length;
    const meanY = cluster.reduce((s, d) => s + d.cy, 0) / cluster.length;
    const meanBh = cluster.reduce((s, d) => s + d.bh, 0) / cluster.length;
    const rep = cluster[Math.floor(cluster.length / 2)];
    const idealZoom = clampNum(0.38 / Math.max(0.14, meanBh), 1.15, 2.4);

    let avatarDataUrl: string | undefined;
    if (thumbCtx) {
      video.currentTime = rep.time;
      await new Promise<void>((res) => {
        video.addEventListener('seeked', () => res(), { once: true });
      });
      const cropSize = Math.min(vw, vh) * Math.max(0.28, rep.bh * 2.1);
      const sx = clampNum(rep.cx * vw - cropSize / 2, 0, Math.max(0, vw - cropSize));
      const sy = clampNum(rep.cy * vh - cropSize * 0.45, 0, Math.max(0, vh - cropSize));
      thumbCtx.clearRect(0, 0, 160, 160);
      thumbCtx.drawImage(video, sx, sy, cropSize, cropSize, 0, 0, 160, 160);
      avatarDataUrl = thumbCanvas.toDataURL('image/jpeg', 0.84);
    }

    seeds.push({
      regionX: Number(meanX.toFixed(3)),
      regionY: Number(meanY.toFixed(3)),
      regionZoom: Number(idealZoom.toFixed(2)),
      avatarDataUrl,
    });
  }

  video.src = '';
  return seeds;
}

/**
 * Generates a deterministic frame-by-frame grayscale alpha matte JPEG stream
 * packed with 4-byte big-endian length prefixes so FFmpeg merges full-res 1080x1920 RGB
 * speaker shots with smooth neural cutouts at exact frame timestamps.
 */
export async function buildDeterministicExportMatteArchive(params: {
  videoUrl: string;
  startTime: number;
  endTime: number;
  fps: number;
  outW: number;
  outH: number;
  shots: PodcastShotSegment[];
  speakers: PodcastSpeaker[];
  broll: PodcastBrollItem[];
  onProgress?: (pct: number) => void;
}): Promise<Blob> {
  const {
    videoUrl,
    startTime,
    endTime,
    fps,
    outW,
    outH,
    shots,
    speakers,
    broll,
    onProgress,
  } = params;

  const segmenter = await getPodcastImageSegmenter();
  const video = document.createElement('video');
  video.crossOrigin = 'anonymous';
  video.muted = true;
  video.playsInline = true;
  video.preload = 'auto';
  video.src = videoUrl;

  await new Promise<void>((resolve, reject) => {
    video.addEventListener('loadeddata', () => resolve(), { once: true });
    video.addEventListener('error', () => reject(new Error('Failed to load video for cutout extraction.')), {
      once: true,
    });
  });

  const srcW = Math.max(32, video.videoWidth || 1280);
  const srcH = Math.max(32, video.videoHeight || 720);
  // Matte at 360x640 (9:16) or scaled proportionally keeps binary stream compact & fast while smooth
  const matteW = Math.max(180, Math.round(outW / 3));
  const matteH = Math.max(180, Math.round(outH / 3));
  const matteCanvas = getOrCreateCanvas('matteOutCanvas', matteW, matteH);
  const matteCtx = matteCanvas.getContext('2d');
  const dummyCanvas = document.createElement('canvas');
  dummyCanvas.width = matteW;
  dummyCanvas.height = matteH;
  const dummyCtx = dummyCanvas.getContext('2d');
  if (!matteCtx || !dummyCtx) {
    throw new Error('Could not initialize cutout matte canvas.');
  }

  const dur = Math.max(0.5, endTime - startTime);
  const totalFrames = Math.max(1, Math.round(dur * fps));
  const chunks: Uint8Array[] = [];

  for (let frameIdx = 0; frameIdx < totalFrames; frameIdx++) {
    const absTime = Math.min(endTime - 0.01, startTime + frameIdx / fps);
    const activeBroll = findActiveBrollAtTime(broll, absTime);
    const activeShot = findActiveShotAtTime(shots, absTime);

    matteCtx.fillStyle = '#000000';
    matteCtx.fillRect(0, 0, matteW, matteH);

    // If completely covered by opaque B-roll, output solid white frame in <0.2ms without running ML
    if (activeBroll && activeBroll.alpha >= 0.99) {
      matteCtx.fillStyle = '#FFFFFF';
      matteCtx.fillRect(0, 0, matteW, matteH);
    } else if (activeShot?.shotType === 'full-frame') {
      matteCtx.fillStyle = '#FFFFFF';
      matteCtx.fillRect(0, 0, matteW, matteH);
    } else {
      video.currentTime = absTime;
      await new Promise<void>((res) => {
        video.addEventListener('seeked', () => res(), { once: true });
      });

      const spk1 =
        speakers.find((s) => s.id === activeShot?.primarySpeakerId) || speakers[0];
      const spk2 =
        speakers.find((s) => s.id === activeShot?.secondarySpeakerId) ||
        speakers.find((s) => s.id !== spk1?.id) ||
        speakers[0];

      if (activeShot?.shotType === 'two-speaker' && spk1 && spk2) {
        const instructions = computeTwoSpeakerPlacements({
          srcW,
          srcH,
          outW: matteW,
          outH: matteH,
          speaker1: spk1,
          speaker2: spk2,
          layout: activeShot.twoPersonLayout || 'stacked',
        });
        for (const inst of instructions) {
          renderCutoutSpeakerToCanvas({
            targetCtx: dummyCtx,
            maskOnlyCtx: matteCtx,
            videoEl: video,
            segmenter,
            instruction: inst,
            timestampMs: (frameIdx + 1) * (1000 / fps),
          });
        }
      } else if (spk1) {
        const inst = computeSingleSpeakerPlacement({
          srcW,
          srcH,
          outW: matteW,
          outH: matteH,
          speaker: spk1,
        });
        renderCutoutSpeakerToCanvas({
          targetCtx: dummyCtx,
          maskOnlyCtx: matteCtx,
          videoEl: video,
          segmenter,
          instruction: inst,
          timestampMs: (frameIdx + 1) * (1000 / fps),
        });
      }
    }

    const blob = await new Promise<Blob>((res, rej) => {
      matteCanvas.toBlob(
        (b) => (b ? res(b) : rej(new Error('Failed to encode matte frame.'))),
        'image/jpeg',
        0.84
      );
    });
    const frameBytes = new Uint8Array(await blob.arrayBuffer());
    const header = new Uint8Array(4);
    new DataView(header.buffer).setUint32(0, frameBytes.byteLength, false);
    chunks.push(header, frameBytes);

    if (frameIdx % 12 === 0 || frameIdx === totalFrames - 1) {
      onProgress?.(Math.round(((frameIdx + 1) / totalFrames) * 100));
    }
  }

  video.src = '';
  return new Blob(chunks as unknown as BlobPart[], { type: 'application/octet-stream' });
}
