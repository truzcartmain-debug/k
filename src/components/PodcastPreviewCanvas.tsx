import React, { useEffect, useRef, useState } from 'react';
import { Eye, Pause, Play, RotateCcw, Volume2, VolumeX } from 'lucide-react';
import type {
  PodcastShortProject,
  PodcastSpeaker,
  VideoProject,
} from '../types';
import {
  PODCAST_SUBTITLE_FONTS,
  clampNum,
  computeFullFramePlacement,
  computeSingleSpeakerPlacement,
  computeTwoSpeakerPlacements,
  evaluatePodcastKaraokeAtTime,
  findActiveBrollAtTime,
  findActiveShotAtTime,
} from '../lib/podcastStudio';
import {
  getPodcastImageSegmenter,
  renderCutoutSpeakerToCanvas,
} from '../lib/podcastCutout';
import { mediaUrl } from '../lib/api';

interface PodcastPreviewCanvasProps {
  project: VideoProject;
  short: PodcastShortProject;
  speakers: PodcastSpeaker[];
  waveformPeaks: number[];
  currentTime: number;
  isPlaying: boolean;
  onTimeUpdate: (t: number) => void;
  onPlayPause: (playing: boolean) => void;
  seekRequest: { time: number; seq: number } | null;
  onUpdateFx: (patch: Partial<PodcastShortProject['fx']>) => void;
  selectedSpeakerId?: string | null;
}

export const PodcastPreviewCanvas: React.FC<PodcastPreviewCanvasProps> = ({
  project,
  short,
  speakers,
  waveformPeaks,
  currentTime,
  isPlaying,
  onTimeUpdate,
  onPlayPause,
  seekRequest,
  onUpdateFx,
}) => {
  const [viewMode, setViewMode] = useState<'composited' | 'original'>('composited');
  const [segmenterReady, setSegmenterReady] = useState(false);
  const [segmenterError, setSegmenterError] = useState<string | null>(null);
  const [mediaReady, setMediaReady] = useState(false);

  const mediaRef = useRef<HTMLVideoElement | HTMLAudioElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const segmenterRef = useRef<Awaited<ReturnType<typeof getPodcastImageSegmenter>> | null>(null);
  const brollCacheRef = useRef<
    Map<string, { kind: 'image' | 'video'; el: HTMLImageElement | HTMLVideoElement }>
  >(new Map());
  const logoCacheRef = useRef<{ dataUrl: string; img: HTMLImageElement } | null>(null);

  // Keep latest props available to RAF render loop without tearing down canvas
  const stateRef = useRef({
    project,
    short,
    speakers,
    waveformPeaks,
    viewMode,
    isPlaying,
    currentTime,
  });
  stateRef.current = {
    project,
    short,
    speakers,
    waveformPeaks,
    viewMode,
    isPlaying,
    currentTime,
  };

  const hasVideo = project.hasVideo !== false;

  // Initialize MediaPipe segmenter when any speaker enables background removal
  useEffect(() => {
    const needsCutout = hasVideo && speakers.some((s) => s.cutout.backgroundRemoval);
    if (!needsCutout || segmenterRef.current) return;
    let cancelled = false;
    getPodcastImageSegmenter()
      .then((seg) => {
        if (!cancelled) {
          segmenterRef.current = seg;
          setSegmenterReady(true);
          setSegmenterError(null);
        }
      })
      .catch((err) => {
        if (!cancelled) {
          setSegmenterError(err instanceof Error ? err.message : 'Cutout model failed to initialize.');
        }
      });
    return () => {
      cancelled = true;
    };
  }, [hasVideo, speakers]);

  // Cache branding logo image cleanly
  useEffect(() => {
    const dUrl = short.watermark.logoDataUrl;
    if (!dUrl) {
      logoCacheRef.current = null;
      return;
    }
    if (logoCacheRef.current?.dataUrl === dUrl) return;
    const img = new Image();
    img.src = dUrl;
    logoCacheRef.current = { dataUrl: dUrl, img };
  }, [short.watermark.logoDataUrl]);

  // Preload active B-roll image/video elements cleanly
  useEffect(() => {
    const activeUrls = new Set<string>();
    for (const item of short.broll) {
      if (!item.enabled || !item.mediaUrl) continue;
      const fullUrl = mediaUrl(item.mediaUrl);
      activeUrls.add(fullUrl);
      if (brollCacheRef.current.has(fullUrl)) continue;
      const isImg =
        item.mediaKind === 'image' || /\.(png|jpg|jpeg|webp)$/i.test(item.mediaUrl.split('?')[0]);
      if (isImg) {
        const img = new Image();
        img.crossOrigin = 'anonymous';
        img.src = fullUrl;
        brollCacheRef.current.set(fullUrl, { kind: 'image', el: img });
      } else {
        const vid = document.createElement('video');
        vid.crossOrigin = 'anonymous';
        vid.muted = true;
        vid.loop = true;
        vid.playsInline = true;
        vid.preload = 'auto';
        vid.src = fullUrl;
        brollCacheRef.current.set(fullUrl, { kind: 'video', el: vid });
      }
    }
  }, [short.broll]);

  // Handle explicit seek requests
  useEffect(() => {
    if (!seekRequest || !mediaRef.current) return;
    const clamped = clampNum(seekRequest.time, 0, Math.max(0.1, project.duration));
    if (Math.abs(mediaRef.current.currentTime - clamped) > 0.03) {
      mediaRef.current.currentTime = clamped;
    }
    onTimeUpdate(clamped);
  }, [seekRequest, project.duration, onTimeUpdate]);

  // Sync play/pause & audio gain on media element
  useEffect(() => {
    const el = mediaRef.current;
    if (!el) return;
    el.muted = Boolean(short.fx.audioMuted);
    el.volume = clampNum(short.fx.audioGain ?? 1, 0, 1);
    if (isPlaying) {
      if (el.currentTime < short.startTime - 0.05 || el.currentTime >= short.endTime) {
        el.currentTime = short.startTime;
      }
      el.play().catch(() => onPlayPause(false));
    } else {
      el.pause();
    }
  }, [isPlaying, short.startTime, short.endTime, short.fx.audioMuted, short.fx.audioGain, onPlayPause]);

  // Main real-time 9:16 Podcast Compositor RAF Loop
  useEffect(() => {
    let rafId = 0;

    const drawCoverMedia = (
      ctx: CanvasRenderingContext2D,
      media: HTMLImageElement | HTMLVideoElement,
      outW: number,
      outH: number,
      zoomScale = 1.0
    ) => {
      const mw =
        media instanceof HTMLVideoElement ? media.videoWidth : media.naturalWidth;
      const mh =
        media instanceof HTMLVideoElement ? media.videoHeight : media.naturalHeight;
      if (!mw || !mh) return;
      const ar = mw / mh;
      const outAR = outW / outH;
      let sw = mw;
      let sh = mh;
      if (ar > outAR) {
        sw = mh * outAR;
      } else {
        sh = mw / outAR;
      }
      const zsw = sw / zoomScale;
      const zsh = sh / zoomScale;
      const sx = (mw - zsw) / 2;
      const sy = (mh - zsh) / 2;
      ctx.drawImage(media, sx, sy, zsw, zsh, 0, 0, outW, outH);
    };

    const drawPodcastFrame = () => {
      const canvas = canvasRef.current;
      const media = mediaRef.current;
      const {
        project: proj,
        short: curShort,
        speakers: curSpeakers,
        waveformPeaks: peaks,
        viewMode: mode,
        isPlaying: playing,
      } = stateRef.current;

      if (canvas) {
        const aspect = curShort.aspectRatio || '9:16';
        const targetW = aspect === '16:9' ? 640 : 540;
        const targetH = aspect === '16:9' ? 360 : aspect === '1:1' ? 540 : 960;
        if (canvas.width !== targetW || canvas.height !== targetH) {
          canvas.width = targetW;
          canvas.height = targetH;
        }
        const ctx = canvas.getContext('2d');
        if (ctx) {
          let t = stateRef.current.currentTime;
          if (media) {
            t = media.currentTime;
            if (playing) {
              if (t >= curShort.endTime) {
                media.currentTime = curShort.startTime;
                t = curShort.startTime;
              }
              onTimeUpdate(t);
            }
          }

          ctx.save();
          // Background Base
          ctx.fillStyle = curShort.fx.backgroundColor || '#000000';
          ctx.fillRect(0, 0, targetW, targetH);

          // Mode 1: Original Raw Footage Inspection
          if (mode === 'original') {
            if (proj.hasVideo !== false && media instanceof HTMLVideoElement && media.readyState >= 2) {
              const p = computeFullFramePlacement({
                srcW: media.videoWidth || proj.width,
                srcH: media.videoHeight || proj.height,
                outW: targetW,
                outH: targetH,
                fitMode: 'contain',
              });
              ctx.drawImage(
                media,
                p.srcRect.x,
                p.srcRect.y,
                p.srcRect.w,
                p.srcRect.h,
                p.dstRect.x,
                p.dstRect.y,
                p.dstRect.w,
                p.dstRect.h
              );
            } else {
              drawAudioStudioWave(ctx, targetW, targetH, peaks, t, proj.duration, 'ORIGINAL AUDIO SOURCE');
            }
            ctx.restore();
            rafId = requestAnimationFrame(drawPodcastFrame);
            return;
          }

          // Mode 2: Full Composited Podcast Short (Cutouts -> Shots -> B-Roll -> Karaoke Subtitles -> Watermark)
          if (curShort.fx.studioVignette > 0.02) {
            const grad = ctx.createRadialGradient(
              targetW * 0.5,
              targetH * 0.42,
              targetW * 0.22,
              targetW * 0.5,
              targetH * 0.5,
              targetH * 0.72
            );
            grad.addColorStop(0, 'rgba(255,255,255,0.03)');
            grad.addColorStop(1, `rgba(0,0,0,${clampNum(curShort.fx.studioVignette * 0.85, 0, 0.85)})`);
            ctx.fillStyle = grad;
            ctx.fillRect(0, 0, targetW, targetH);
          }

          const activeShot = findActiveShotAtTime(curShort.shots, t);
          const activeBroll = findActiveBrollAtTime(curShort.broll, t);
          const brollFullOpacity = Boolean(activeBroll && activeBroll.alpha >= 0.99);

          if (!brollFullOpacity) {
            if (proj.hasVideo !== false && media instanceof HTMLVideoElement && media.readyState >= 2) {
              const srcW = media.videoWidth || proj.width || 1280;
              const srcH = media.videoHeight || proj.height || 720;
              const spk1 =
                curSpeakers.find((s) => s.id === activeShot?.primarySpeakerId) || curSpeakers[0];
              const spk2 =
                curSpeakers.find((s) => s.id === activeShot?.secondarySpeakerId) ||
                curSpeakers.find((s) => s.id !== spk1?.id) ||
                curSpeakers[0];

              // Smooth shot entry progress for zoom-in / crossfade transitions
              let shotZoom = 1.0;
              let shotAlpha = 1.0;
              if (activeShot && activeShot.transition !== 'cut') {
                const td = Math.max(0.06, activeShot.transitionDuration || 0.16);
                const elap = clampNum((t - activeShot.start) / td, 0, 1);
                if (activeShot.transition === 'crossfade') shotAlpha = 0.25 + 0.75 * elap;
                if (activeShot.transition === 'zoom-in') shotZoom = 1.06 - 0.06 * elap;
              }

              if (activeShot?.shotType === 'full-frame') {
                const full = computeFullFramePlacement({
                  srcW,
                  srcH,
                  outW: targetW,
                  outH: targetH,
                  fitMode: 'contain',
                });
                ctx.save();
                ctx.globalAlpha = shotAlpha;
                ctx.drawImage(
                  media,
                  full.srcRect.x,
                  full.srcRect.y,
                  full.srcRect.w,
                  full.srcRect.h,
                  full.dstRect.x,
                  full.dstRect.y,
                  full.dstRect.w,
                  full.dstRect.h
                );
                ctx.restore();
              } else if (activeShot?.shotType === 'two-speaker' && spk1 && spk2) {
                const placements = computeTwoSpeakerPlacements({
                  srcW,
                  srcH,
                  outW: targetW,
                  outH: targetH,
                  speaker1: spk1,
                  speaker2: spk2,
                  layout: activeShot.twoPersonLayout || 'stacked',
                });
                for (const inst of placements) {
                  renderCutoutSpeakerToCanvas({
                    targetCtx: ctx,
                    videoEl: media,
                    segmenter: segmenterRef.current,
                    instruction: inst,
                    timestampMs: performance.now(),
                    compositeAlpha: shotAlpha,
                  });
                }
              } else if (spk1) {
                const inst = computeSingleSpeakerPlacement({
                  srcW,
                  srcH,
                  outW: targetW,
                  outH: targetH,
                  speaker: spk1,
                  zoomMultiplier: shotZoom,
                });
                renderCutoutSpeakerToCanvas({
                  targetCtx: ctx,
                  videoEl: media,
                  segmenter: segmenterRef.current,
                  instruction: inst,
                  timestampMs: performance.now(),
                  compositeAlpha: shotAlpha,
                });
              }
            } else {
              const activeTurn = curShort.dialogue.find((d) => t >= d.start && t <= d.end);
              const spk = curSpeakers.find((s) => s.id === activeTurn?.speakerId) || curSpeakers[0];
              drawAudioStudioWave(
                ctx,
                targetW,
                targetH,
                peaks,
                t,
                proj.duration,
                spk ? `${spk.label} (${spk.role || 'Speaker'})` : 'PODCAST AUDIO'
              );
            }
          }

          // B-Roll Insertion Layer
          if (activeBroll && activeBroll.item.mediaUrl) {
            const fullUrl = mediaUrl(activeBroll.item.mediaUrl);
            const cached = brollCacheRef.current.get(fullUrl);
            if (cached) {
              ctx.save();
              ctx.globalAlpha = activeBroll.alpha;
              if (cached.kind === 'image') {
                const img = cached.el as HTMLImageElement;
                if (img.complete && img.naturalWidth > 0) {
                  const prog = clampNum(
                    (t - activeBroll.item.start) /
                      Math.max(0.2, activeBroll.item.end - activeBroll.item.start),
                    0,
                    1
                  );
                  drawCoverMedia(ctx, img, targetW, targetH, 1.0 + prog * 0.08);
                }
              } else {
                const bv = cached.el as HTMLVideoElement;
                const targetRel = Math.max(0, t - activeBroll.item.start);
                const loopT = bv.duration > 0.2 ? targetRel % bv.duration : targetRel;
                if (Math.abs(bv.currentTime - loopT) > 0.35 && bv.readyState >= 2) {
                  bv.currentTime = loopT;
                }
                if (playing && bv.paused) bv.play().catch(() => undefined);
                if (!playing && !bv.paused) bv.pause();
                if (bv.readyState >= 2) {
                  drawCoverMedia(ctx, bv, targetW, targetH, 1.02);
                }
              }
              ctx.restore();
            }
          }

          // Karaoke Subtitles (Word-level active highlighting)
          const kFrame = evaluatePodcastKaraokeAtTime({
            dialogue: curShort.dialogue,
            timeSec: t,
            cfg: curShort.subtitles,
          });
          if (kFrame && kFrame.lines.length > 0) {
            drawKaraokeSubtitles(ctx, targetW, targetH, curShort.subtitles, kFrame);
          }

          // Branding / Podcast Watermark
          if (curShort.watermark.enabled) {
            drawPodcastWatermark(
              ctx,
              targetW,
              targetH,
              curShort.watermark,
              curShort.subtitles,
              logoCacheRef.current?.img || null
            );
          }

          ctx.restore();
        }
      }

      rafId = requestAnimationFrame(drawPodcastFrame);
    };

    rafId = requestAnimationFrame(drawPodcastFrame);
    return () => cancelAnimationFrame(rafId);
  }, [onTimeUpdate]);

  const srcUrl = mediaUrl(
    hasVideo ? `/api/videos/${project.id}/preview` : `/api/videos/${project.id}/source`
  );

  return (
    <div className="flex flex-col items-center gap-2.5">
      {/* Top Stage Header Bar */}
      <div className="w-full flex items-center justify-between gap-2 px-1">
        <div className="inline-flex rounded-lg border border-zinc-200 bg-zinc-100 p-0.5 text-[11px] font-semibold">
          <button
            type="button"
            onClick={() => setViewMode('composited')}
            className={`px-2.5 py-1 rounded-md transition-colors cursor-pointer ${
              viewMode === 'composited'
                ? 'bg-zinc-950 text-white'
                : 'text-zinc-600 hover:text-zinc-950'
            }`}
          >
            Podcast Short
          </button>
          <button
            type="button"
            onClick={() => setViewMode('original')}
            className={`px-2.5 py-1 rounded-md transition-colors cursor-pointer flex items-center gap-1 ${
              viewMode === 'original'
                ? 'bg-zinc-950 text-white'
                : 'text-zinc-600 hover:text-zinc-950'
            }`}
          >
            <Eye className="w-3 h-3" />
            Original Source
          </button>
        </div>

        <span className="text-[11px] font-mono text-zinc-500 tabular-nums">
          {short.aspectRatio} · {short.quality} · {short.fps}fps
        </span>
      </div>

      {/* 9:16 Vertical Stage Viewport */}
      <div
        className={`relative rounded-xl overflow-hidden border border-zinc-800 bg-black shadow-sm flex items-center justify-center ${
          short.aspectRatio === '16:9'
            ? 'w-full max-w-[440px] aspect-video'
            : short.aspectRatio === '1:1'
            ? 'w-[300px] sm:w-[320px] aspect-square'
            : 'w-[280px] sm:w-[305px] aspect-[9/16]'
        }`}
      >
        <canvas
          ref={canvasRef}
          onClick={() => onPlayPause(!isPlaying)}
          className="w-full h-full object-contain cursor-pointer"
        />

        {hasVideo ? (
          <video
            ref={(el) => {
              mediaRef.current = el;
            }}
            src={srcUrl}
            crossOrigin="anonymous"
            playsInline
            preload="auto"
            onLoadedData={() => {
              setMediaReady(true);
              if (mediaRef.current && mediaRef.current.currentTime < short.startTime) {
                mediaRef.current.currentTime = short.startTime;
              }
            }}
            onEnded={() => onPlayPause(false)}
            className="hidden"
          />
        ) : (
          <audio
            ref={(el) => {
              mediaRef.current = el;
            }}
            src={srcUrl}
            crossOrigin="anonymous"
            preload="auto"
            onLoadedData={() => setMediaReady(true)}
            onEnded={() => onPlayPause(false)}
            className="hidden"
          />
        )}

        {!mediaReady && (
          <div className="absolute inset-0 flex items-center justify-center bg-black/80 text-xs text-zinc-400">
            Loading podcast stream...
          </div>
        )}
      </div>

      {segmenterError && (
        <p className="text-[11px] text-amber-700 bg-amber-50 border border-amber-200 rounded-md px-2.5 py-1 w-full">
          Neural cutout fallback: {segmenterError}
        </p>
      )}
      {!segmenterError && speakers.some((s) => s.cutout.backgroundRemoval) && hasVideo && (
        <div className="w-full flex items-center justify-between text-[11px] text-zinc-500 px-1">
          <span>{segmenterReady ? 'Neural speaker cutout active' : 'Initializing cutout model...'}</span>
          <span className="tabular-nums font-mono">
            {currentTime.toFixed(1)}s / {short.endTime.toFixed(1)}s
          </span>
        </div>
      )}

      {/* Playback Transport Bar */}
      <div className="w-full flex items-center justify-between gap-2 rounded-lg border border-zinc-200 bg-white px-2.5 py-1.5">
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => onPlayPause(!isPlaying)}
            className="inline-flex items-center justify-center w-8 h-8 rounded-md bg-zinc-950 text-white hover:bg-zinc-800 cursor-pointer"
            title={isPlaying ? 'Pause' : 'Play Short'}
          >
            {isPlaying ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5 ml-0.5" />}
          </button>
          <button
            type="button"
            onClick={() => {
              if (mediaRef.current) mediaRef.current.currentTime = short.startTime;
              onTimeUpdate(short.startTime);
            }}
            className="inline-flex items-center justify-center w-8 h-8 rounded-md border border-zinc-200 text-zinc-700 hover:bg-zinc-100 cursor-pointer"
            title="Restart Short"
          >
            <RotateCcw className="w-3.5 h-3.5" />
          </button>
        </div>

        <div className="text-xs font-mono font-semibold text-zinc-800 tabular-nums">
          {formatClock(Math.max(0, currentTime - short.startTime))} /{' '}
          {formatClock(Math.max(0.1, short.endTime - short.startTime))}
        </div>

        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => onUpdateFx({ audioMuted: !short.fx.audioMuted })}
            className="inline-flex items-center justify-center w-7 h-7 rounded-md border border-zinc-200 text-zinc-700 hover:bg-zinc-100 cursor-pointer"
            title={short.fx.audioMuted ? 'Unmute Audio' : 'Mute Audio'}
          >
            {short.fx.audioMuted ? (
              <VolumeX className="w-3.5 h-3.5 text-red-600" />
            ) : (
              <Volume2 className="w-3.5 h-3.5" />
            )}
          </button>
          <input
            type="range"
            min={0}
            max={1.5}
            step={0.05}
            value={short.fx.audioMuted ? 0 : short.fx.audioGain}
            onChange={(e) =>
              onUpdateFx({ audioMuted: false, audioGain: Number(e.target.value) })
            }
            aria-label="Podcast audio level"
            className="w-16 accent-zinc-950 cursor-pointer"
          />
        </div>
      </div>
    </div>
  );
};

function formatClock(sec: number): string {
  const s = Math.max(0, sec);
  const mins = Math.floor(s / 60);
  const rem = Math.floor(s % 60);
  const tenths = Math.floor((s - Math.floor(s)) * 10);
  return `${String(mins).padStart(2, '0')}:${String(rem).padStart(2, '0')}.${tenths}`;
}

function drawAudioStudioWave(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  peaks: number[],
  t: number,
  duration: number,
  label: string
) {
  const cx = w / 2;
  const cy = h * 0.43;
  const barCount = 44;
  const spanW = w * 0.78;
  const startX = cx - spanW / 2;
  const stepX = spanW / barCount;
  const frac = duration > 0 ? clampNum(t / duration, 0, 1) : 0;
  const baseIdx = Math.floor(frac * Math.max(1, peaks.length - 1));

  ctx.save();
  ctx.fillStyle = '#FFFFFF';
  ctx.font = '600 13px "JetBrains Mono", monospace';
  ctx.textAlign = 'center';
  ctx.globalAlpha = 0.72;
  ctx.fillText(label.toUpperCase(), cx, cy - 92);

  for (let i = 0; i < barCount; i++) {
    const pIdx = clampNum(baseIdx - Math.floor(barCount / 2) + i, 0, Math.max(0, peaks.length - 1));
    const amp = peaks[pIdx] ?? 0.22;
    const barH = Math.max(6, amp * 120);
    const x = startX + i * stepX;
    ctx.globalAlpha = i === Math.floor(barCount / 2) ? 0.95 : 0.35 + amp * 0.45;
    ctx.fillStyle = i === Math.floor(barCount / 2) ? '#FACC15' : '#FFFFFF';
    ctx.fillRect(x, cy - barH / 2, Math.max(3, stepX * 0.56), barH);
  }
  ctx.restore();
}

function drawKaraokeSubtitles(
  ctx: CanvasRenderingContext2D,
  outW: number,
  outH: number,
  cfg: PodcastShortProject['subtitles'],
  frame: NonNullable<ReturnType<typeof evaluatePodcastKaraokeAtTime>>
) {
  const scaleFactor = outH / 1920;
  const fontSize = Math.max(15, cfg.fontSize * scaleFactor);
  const weight =
    cfg.fontWeight === 'extrabold'
      ? 800
      : cfg.fontWeight === 'bold'
      ? 700
      : cfg.fontWeight === 'semibold'
      ? 600
      : 500;
  const fontMeta =
    PODCAST_SUBTITLE_FONTS.find((f) => f.id === cfg.fontFamily) || PODCAST_SUBTITLE_FONTS[0];
  const baseFont = `${weight} ${fontSize.toFixed(1)}px ${fontMeta.cssStack}`;

  ctx.save();
  ctx.font = baseFont;
  ctx.textBaseline = 'middle';
  ctx.textAlign = 'left';

  const spaceW = fontSize * 0.28;
  const letterExtra = cfg.letterSpacing * fontSize * 0.5;
  const lineHeight = fontSize * clampNum(cfg.lineSpacing, 0.9, 1.5);
  const totalH = frame.lines.length * lineHeight;
  const centerY = outH * (clampNum(cfg.verticalPosPct, 12, 92) / 100);
  const safeMargin = cfg.safeMarginPx * (outW / 1080);
  const maxAllowedW = Math.max(120, outW * (clampNum(cfg.maxWidthPct, 55, 95) / 100));

  const ctxWithSpacing = ctx as CanvasRenderingContext2D & { letterSpacing?: string };
  if ('letterSpacing' in ctxWithSpacing) {
    ctxWithSpacing.letterSpacing = `${letterExtra.toFixed(1)}px`;
  }

  const measureWord = (text: string, scale: number) => {
    ctx.font = `${weight} ${(fontSize * scale).toFixed(1)}px ${fontMeta.cssStack}`;
    return ctx.measureText(text).width;
  };

  // Shrink slightly only if line would overflow maxWidthPct
  let fitScale = 1.0;
  frame.lines.forEach((ln) => {
    const w =
      ln.words.reduce((acc, wd, i) => acc + measureWord(wd.text, wd.scale) + (i > 0 ? spaceW : 0), 0);
    if (w > maxAllowedW) {
      fitScale = Math.min(fitScale, maxAllowedW / w);
    }
  });

  // Optional subtle box ONLY if user explicitly increases backgroundOpacity > 0.03
  if (cfg.backgroundOpacity > 0.03) {
    let maxW = 0;
    frame.lines.forEach((ln) => {
      const w =
        ln.words.reduce(
          (acc, wd, i) => acc + measureWord(wd.text, wd.scale) * fitScale + (i > 0 ? spaceW * fitScale : 0),
          0
        );
      if (w > maxW) maxW = w;
    });
    const padX = 16;
    const padY = 10;
    const bx =
      cfg.horizontalAlign === 'left'
        ? safeMargin - padX
        : cfg.horizontalAlign === 'right'
        ? outW - safeMargin - maxW - padX
        : outW / 2 - maxW / 2 - padX;
    ctx.save();
    ctx.globalAlpha = clampNum(cfg.backgroundOpacity, 0, 1);
    ctx.fillStyle = cfg.backgroundColor || '#000000';
    ctx.beginPath();
    ctx.roundRect(bx, centerY - totalH / 2 - padY, maxW + padX * 2, totalH + padY * 2, 8);
    ctx.fill();
    ctx.restore();
  }

  frame.lines.forEach((ln, lineIdx) => {
    const effSpaceW = spaceW * fitScale;
    const wordWidths = ln.words.map((wd) => measureWord(wd.text, wd.scale) * fitScale);
    const lineW =
      wordWidths.reduce((s, w) => s + w, 0) + Math.max(0, ln.words.length - 1) * effSpaceW;

    let cursorX =
      cfg.horizontalAlign === 'left'
        ? safeMargin
        : cfg.horizontalAlign === 'right'
        ? outW - safeMargin - lineW
        : outW / 2 - lineW / 2;
    const lineY = centerY - totalH / 2 + (lineIdx + 0.5) * lineHeight;

    ln.words.forEach((wd, wIdx) => {
      const scaledSize = fontSize * wd.scale * fitScale;
      ctx.font = `${weight} ${scaledSize.toFixed(1)}px ${fontMeta.cssStack}`;
      const drawW = wordWidths[wIdx];

      ctx.save();
      if (cfg.shadowEnabled) {
        ctx.shadowColor = cfg.shadowColor || '#000000';
        ctx.shadowBlur = cfg.shadowBlur * scaleFactor;
        ctx.shadowOffsetY = 3 * scaleFactor;
      }
      if (wd.isActive && cfg.glowEnabled) {
        ctx.shadowColor = cfg.glowColor || wd.highlightHex;
        ctx.shadowBlur = 16 * cfg.glowIntensity * scaleFactor;
      }

      if (cfg.strokeEnabled && cfg.strokeWidth > 0.1) {
        ctx.lineJoin = 'round';
        ctx.miterLimit = 2;
        ctx.lineWidth = cfg.strokeWidth * 2 * scaleFactor * fitScale;
        ctx.strokeStyle = cfg.strokeColor || '#000000';
        ctx.strokeText(wd.text, cursorX, lineY);
      }

      ctx.fillStyle = wd.highlightHex;
      ctx.fillText(wd.text, cursorX, lineY);
      ctx.restore();

      cursorX += drawW + effSpaceW;
    });
  });

  ctx.restore();
}

function drawPodcastWatermark(
  ctx: CanvasRenderingContext2D,
  outW: number,
  outH: number,
  wm: PodcastShortProject['watermark'],
  subCfg: PodcastShortProject['subtitles'],
  logoImg: HTMLImageElement | null
) {
  const scaleFactor = outH / 1920;
  const parts = [wm.podcastName?.trim(), wm.watermarkText?.trim(), wm.socialHandle?.trim()].filter(
    Boolean
  );
  const label = parts.join('  •  ');
  const hasLogo = Boolean(logoImg && logoImg.complete && logoImg.naturalWidth > 0);
  if (!label && !hasLogo) return;

  ctx.save();
  ctx.globalAlpha = clampNum(wm.opacity, 0.1, 1);
  const sz = clampNum(wm.size, 0.5, 2.0);
  const fontSize = Math.max(9, 22 * sz * scaleFactor);
  ctx.font = `700 ${fontSize.toFixed(1)}px "Plus Jakarta Sans", sans-serif`;
  ctx.textBaseline = 'middle';

  const subY = outH * (clampNum(subCfg.verticalPosPct, 12, 92) / 100);
  let y = outH * 0.905;
  let align: 'left' | 'center' | 'right' = 'center';
  let x = outW / 2;

  switch (wm.position) {
    case 'above-subtitles':
      y = Math.max(24, subY - 108 * scaleFactor);
      break;
    case 'below-subtitles':
      y = Math.min(outH - 22, subY + 108 * scaleFactor);
      break;
    case 'bottom-center':
      y = outH - 42 * scaleFactor;
      break;
    case 'top-left':
      x = 24;
      y = 32;
      align = 'left';
      break;
    case 'top-right':
      x = outW - 24;
      y = 32;
      align = 'right';
      break;
    case 'bottom-left':
      x = 24;
      y = outH - 32;
      align = 'left';
      break;
    case 'bottom-right':
      x = outW - 24;
      y = outH - 32;
      align = 'right';
      break;
  }

  const logoH = hasLogo ? 36 * sz * scaleFactor : 0;
  const logoW =
    hasLogo && logoImg ? logoH * (logoImg.naturalWidth / Math.max(1, logoImg.naturalHeight)) : 0;
  const textW = label ? ctx.measureText(label).width : 0;
  const gap = hasLogo && label ? 8 : 0;
  const totalW = logoW + gap + textW;

  const startX =
    align === 'left' ? x : align === 'right' ? x - totalW : x - totalW / 2;

  ctx.shadowColor = 'rgba(0,0,0,0.75)';
  ctx.shadowBlur = 6;

  if (hasLogo && logoImg) {
    ctx.drawImage(logoImg, startX, y - logoH / 2, logoW, logoH);
  }
  if (label) {
    ctx.fillStyle = wm.color || '#FFFFFF';
    ctx.textAlign = 'left';
    ctx.fillText(label, startX + logoW + gap, y);
  }

  ctx.restore();
}
