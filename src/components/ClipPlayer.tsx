import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Frame,
  Pause,
  Play,
  Repeat,
  RotateCcw,
  RotateCw,
  Sparkles,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { CaptionBeat, ClipCandidate, SplitRegionConfig, VideoProject } from '../types';
import { formatTimecode } from '../utils/format';
import { apiUrl, mediaUrl } from '../lib/api';
import { fetchBinaryInChunks } from '../lib/download';
import { SFX_BY_ID } from '../data/sfxLibrary';
import {
  computeNeonOutlineMetrics,
  evaluateCinematicNeonFrame,
  evaluateNeonOutlineFrame,
  hexToRgb,
  resolveNeonOutlineConfig,
  splitBeatIntoTwoLines,
} from '../lib/neonOutline';
import {
  buildCinematicGlowCssTextShadow,
  buildCinematicGlowInRangeIndexMap,
  buildCinematicGlowWordKey,
  computeCinematicGlowMetrics,
  evaluateCinematicGlowFrame,
  formatCssRgba,
  resolveCinematicGlowBeatConfig,
  resolveCinematicGlowCssFontStack,
  resolveCinematicGlowCssFontWeight,
} from '../lib/cinematicGlow';
import { AI_EDIT_EVENT_LABELS, evaluateAutoEditFrame } from '../lib/autoEditTimeline';
import {
  computeGamingHookBannerMetrics,
  getGamingHookBannerWindow,
  resolveGamingHookBannerConfig,
} from '../lib/gamingHookBanner';

interface ClipPlayerProps {
  project: VideoProject;
  allProjects?: VideoProject[];
  clip: ClipCandidate;
  currentTime: number;
  onTimeUpdate: (time: number) => void;
  onUpdateClip: (patch: Partial<ClipCandidate>) => void;
  seekRequest?: { time: number; seq: number } | null;
  isRegeneratingAi?: boolean;
}

function computeSplitVideoStyle(
  srcW: number,
  srcH: number,
  paneAR: number,
  region: SplitRegionConfig = { x: 0.5, y: 0.5, zoom: 1 }
): React.CSSProperties {
  const safeW = Math.max(16, srcW || 1280);
  const safeH = Math.max(16, srcH || 720);
  const srcAR = safeW / safeH;
  const baseW = srcAR > paneAR ? safeH * paneAR : safeW;
  const baseH = srcAR > paneAR ? safeH : safeW / paneAR;
  const z = Math.max(1, Math.min(6, Number(region.zoom) || 1));
  const cropW = Math.min(safeW, Math.max(32, baseW / z));
  const cropH = Math.min(safeH, Math.max(32, baseH / z));
  const cx = Math.max(0, Math.min(1, Number(region.x ?? 0.5))) * safeW;
  const cy = Math.max(0, Math.min(1, Number(region.y ?? 0.5))) * safeH;
  const cropX = Math.max(0, Math.min(safeW - cropW, cx - cropW / 2));
  const cropY = Math.max(0, Math.min(safeH - cropH, cy - cropH / 2));
  return {
    position: 'absolute',
    width: `${(safeW / cropW) * 100}%`,
    height: `${(safeH / cropH) * 100}%`,
    maxWidth: 'none',
    maxHeight: 'none',
    left: `${-(cropX / cropW) * 100}%`,
    top: `${-(cropY / cropH) * 100}%`,
    objectFit: 'fill',
  };
}

function normalizeAeStyle(style?: string): string {
  switch (style) {
    case 'ae-glow':
    case 'ae-cyan':
      return 'ae-white-halo';
    case 'ae-amber':
    case 'ae-violet':
    case 'ae-emerald':
    case 'ae-crimson':
      return 'ae-crimson-halo';
    default:
      return style || 'hormozi';
  }
}

function normalizeAeAnim(anim?: string): string {
  switch (anim) {
    case 'ae-char-wave':
      return 'ae-ember-type';
    case 'ae-glitch':
    case 'ae-swirl-in':
      return 'ae-crimson-split';
    case 'ae-word-snap':
    case 'ae-wipe-reveal':
    case 'ae-skew-wipe':
    case 'ae-cinematic-fade':
      return 'ae-word-blur';
    case 'ae-glow-fade':
    case 'ae-grow':
    case 'ae-bloom-grow':
    case 'ae-tracking':
    case 'ae-drip-glow':
      return 'ae-glow-drift';
    default:
      return anim || 'word-pop';
  }
}

function getAeGlowClass(style?: string): string {
  const norm = normalizeAeStyle(style);
  switch (norm) {
    case 'ae-crimson-halo':
      return 'ae-crimson-halo-text';
    case 'ae-white-halo':
      return 'ae-white-halo-text';
    case 'ae-ember-red':
      return 'ae-ember-red-text';
    default:
      return '';
  }
}

function isAeGlowPreset(style?: string): boolean {
  const norm = normalizeAeStyle(style);
  return norm === 'ae-crimson-halo' || norm === 'ae-white-halo' || norm === 'ae-ember-red';
}

function getCrimsonSplitStartIdx(words: string[], emphasisLower?: string): number {
  if (words.length <= 1) return words.length;
  if (emphasisLower) {
    const matchIdx = words.findIndex((w) => {
      const clean = w.replace(/[^a-z0-9']/gi, '').toLowerCase();
      return clean === emphasisLower || w.toLowerCase().includes(emphasisLower);
    });
    if (matchIdx > 0) return matchIdx;
  }
  return Math.max(1, Math.ceil(words.length * 0.55));
}

function renderStaggeredAeChars(
  text: string,
  animClass: string,
  stepMs = 22,
  startCharIndex = 0
): React.ReactNode {
  const words = text.split(/(\s+)/);
  let charCursor = startCharIndex;
  return words.map((part, pIdx) => {
    if (/^\s+$/.test(part)) {
      return <React.Fragment key={`sp_${pIdx}`}>{part}</React.Fragment>;
    }
    const chars = Array.from(part);
    return (
      <span key={`wd_${pIdx}`} className="inline-block whitespace-nowrap">
        {chars.map((ch, cIdx) => {
          const idx = charCursor++;
          return (
            <span
              key={`ch_${pIdx}_${cIdx}`}
              className={`inline-block ${animClass}`}
              style={{ animationDelay: `${Math.min(idx, 40) * stepMs}ms` }}
            >
              {ch}
            </span>
          );
        })}
      </span>
    );
  });
}

export function ClipPlayer({
  project,
  allProjects = [],
  clip,
  currentTime,
  onTimeUpdate,
  onUpdateClip,
  seekRequest,
  isRegeneratingAi = false,
}: ClipPlayerProps) {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const bgVideoRef = useRef<HTMLVideoElement | null>(null);
  const bottomVideoRef = useRef<HTMLVideoElement | null>(null);
  const timelineRef = useRef<HTMLDivElement | null>(null);
  const stageBoxRef = useRef<HTMLDivElement | null>(null);

  const [isPlaying, setIsPlaying] = useState(false);
  const [isMuted, setIsMuted] = useState(false);
  const [loopClip, setLoopClip] = useState(true);
  const [playbackRate, setPlaybackRate] = useState<1 | 1.25 | 1.5 | 2>(1);
  const [showSafeZone, setShowSafeZone] = useState(false);
  const [draggingHandle, setDraggingHandle] = useState<'start' | 'end' | 'playhead' | null>(null);
  const [osDragPos, setOsDragPos] = useState<{ x: number; y: number } | null>(null);
  const osDidDragRef = useRef(false);
  const [liveTime, setLiveTime] = useState(currentTime);
  const [stageSize, setStageSize] = useState<{ width: number; height: number }>(() =>
    clip.aspectRatio === '9:16'
      ? { width: 290, height: 515 }
      : clip.aspectRatio === '1:1'
      ? { width: 360, height: 360 }
      : { width: 600, height: 337.5 }
  );
  const [videoReady, setVideoReady] = useState(false);
  const [videoError, setVideoError] = useState<string | null>(null);
  const [videoRetryNonce, setVideoRetryNonce] = useState(0);
  const [previewFallbackUrl, setPreviewFallbackUrl] = useState<string | null>(null);
  const [blobFallbackUrl, setBlobFallbackUrl] = useState<string | null>(null);
  const recoveryStageRef = useRef<'direct' | 'blob' | 'transcode' | 'transcode_blob' | 'exhausted'>('direct');
  const recoveringRef = useRef(false);
  const prevIsSplitRef = useRef(clip.cropMode === 'split');
  const lastParentSyncRef = useRef(0);
  const triggeredSfxRef = useRef<Set<string>>(new Set());

  useEffect(() => {
    const el = stageBoxRef.current;
    if (!el) return;
    const syncSize = () => {
      const rect = el.getBoundingClientRect();
      if (rect.width > 20 && rect.height > 20) {
        setStageSize((prev) =>
          Math.abs(prev.width - rect.width) > 1 || Math.abs(prev.height - rect.height) > 1
            ? { width: rect.width, height: rect.height }
            : prev
        );
      }
    };
    syncSize();
    if (typeof ResizeObserver === 'undefined') return;
    const obs = new ResizeObserver(syncSize);
    obs.observe(el);
    return () => obs.disconnect();
  }, [clip.aspectRatio]);

  const clipDuration = Math.max(0.5, clip.endTime - clip.startTime);
  const directVideoSrc = useMemo(() => {
    const base = mediaUrl(project.sourceUrl || `/api/videos/${encodeURIComponent(project.id)}/preview`);
    return videoRetryNonce > 0 ? `${base}${base.includes('?') ? '&' : '?'}v=${videoRetryNonce}` : base;
  }, [project.id, project.sourceUrl, videoRetryNonce]);
  const videoSrc = blobFallbackUrl || previewFallbackUrl || directVideoSrc;

  useEffect(() => {
    setVideoReady(false);
    setVideoError(null);
    recoveryStageRef.current = 'direct';
    recoveringRef.current = false;
    setPreviewFallbackUrl(null);
    setBlobFallbackUrl((prev) => {
      if (prev) URL.revokeObjectURL(prev);
      return null;
    });
  }, [project.id, project.sourceUrl]);

  useEffect(() => {
    const isSplit = clip.cropMode === 'split';
    const switchedSplit = prevIsSplitRef.current !== isSplit;
    prevIsSplitRef.current = isSplit;
    setVideoError(null);
    if (switchedSplit) {
      setVideoReady(false);
    }
    const checkRaf = window.requestAnimationFrame(() => {
      if (videoRef.current && videoRef.current.readyState >= 2) {
        setVideoReady(true);
      }
    });
    return () => window.cancelAnimationFrame(checkRaf);
  }, [clip.cropMode, videoSrc, clip.id]);

  useEffect(() => {
    return () => {
      if (blobFallbackUrl) URL.revokeObjectURL(blobFallbackUrl);
    };
  }, [blobFallbackUrl]);

  const handleVideoElementError = async (e?: React.SyntheticEvent<HTMLVideoElement>) => {
    if (recoveringRef.current) return;
    const mediaCode = e?.currentTarget?.error?.code;
    const codeLabel =
      mediaCode === 1
        ? 'aborted'
        : mediaCode === 2
        ? 'network'
        : mediaCode === 3
        ? 'decode'
        : mediaCode === 4
        ? 'unsupported format'
        : 'stream timeout';

    const transcodePath = `/api/videos/${encodeURIComponent(project.id)}/preview?forceTranscode=1`;
    const transcodeSrc = mediaUrl(transcodePath);

    if (recoveryStageRef.current === 'direct') {
      recoveringRef.current = true;
      try {
        // Try authenticated chunked blob fetch first unless decoder explicitly failed on raw stream
        if (mediaCode !== 3) {
          recoveryStageRef.current = 'blob';
          try {
            const videoBlob = await fetchBinaryInChunks(
              project.sourceUrl || `/api/videos/${encodeURIComponent(project.id)}/preview`,
              'video/mp4'
            );
            const nextUrl = URL.createObjectURL(videoBlob);
            setBlobFallbackUrl(nextUrl);
            setVideoError(null);
            return;
          } catch {
            // Fall through to H.264 server preview transcode
          }
        }
        recoveryStageRef.current = 'transcode';
        setPreviewFallbackUrl(transcodeSrc);
        setVideoError(null);
        return;
      } finally {
        recoveringRef.current = false;
      }
    }

    if (recoveryStageRef.current === 'blob') {
      recoveringRef.current = true;
      try {
        recoveryStageRef.current = 'transcode';
        setBlobFallbackUrl((prev) => {
          if (prev) URL.revokeObjectURL(prev);
          return null;
        });
        setPreviewFallbackUrl(transcodeSrc);
        setVideoError(null);
        return;
      } finally {
        recoveringRef.current = false;
      }
    }

    if (recoveryStageRef.current === 'transcode') {
      recoveringRef.current = true;
      recoveryStageRef.current = 'transcode_blob';
      try {
        const videoBlob = await fetchBinaryInChunks(transcodePath, 'video/mp4');
        const nextUrl = URL.createObjectURL(videoBlob);
        setBlobFallbackUrl(nextUrl);
        setVideoError(null);
        return;
      } catch (err) {
        recoveryStageRef.current = 'exhausted';
        const errMsg = err instanceof Error ? err.message : codeLabel;
        setVideoError(`Video preview failed to load (${errMsg}).`);
        return;
      } finally {
        recoveringRef.current = false;
      }
    }

    recoveryStageRef.current = 'exhausted';
    setVideoError(`Video preview failed to load (${codeLabel}).`);
  };

  // Watchdog: if <video> stalls silently (e.g., unsupported codec or blocked 3P cookie without firing onError), escalate recovery
  useEffect(() => {
    if (videoReady || videoError) return;
    const timer = window.setTimeout(() => {
      const vid = videoRef.current;
      if (vid && vid.readyState >= 2) {
        setVideoReady(true);
        return;
      }
      if (recoveryStageRef.current !== 'exhausted') {
        void handleVideoElementError();
      }
    }, 4500);
    return () => window.clearTimeout(timer);
  }, [videoReady, videoError, videoSrc]);

  const secondaryProject = useMemo(() => {
    if (clip.cropMode !== 'split' || clip.splitSource !== 'project' || !clip.splitSecondaryProjectId) {
      return null;
    }
    return allProjects.find((p) => p.id === clip.splitSecondaryProjectId) || null;
  }, [clip.cropMode, clip.splitSource, clip.splitSecondaryProjectId, allProjects]);

  const computeBottomTargetTime = (primaryT: number) => {
    if (!secondaryProject) return primaryT;
    const rel = Math.max(0, primaryT - clip.startTime);
    const secDur = Math.max(0.5, secondaryProject.duration || 10);
    return rel % secDur;
  };

  // Sync local liveTime if parent currentTime jumps while paused
  useEffect(() => {
    if (!isPlaying && Math.abs(liveTime - currentTime) > 0.02) {
      setLiveTime(currentTime);
    }
  }, [currentTime, isPlaying]);

  // Sync playhead when switching clips
  useEffect(() => {
    const vid = videoRef.current;
    if (!vid) return;
    if (vid.readyState >= 1) {
      setVideoReady(true);
    }
    const targetStart = clip.startTime <= 0.01 && project.duration > 0.2 ? 0.02 : clip.startTime;
    if (vid.currentTime < clip.startTime || vid.currentTime > clip.endTime || (clip.startTime === 0 && vid.currentTime === 0)) {
      vid.currentTime = targetStart;
      if (bgVideoRef.current) bgVideoRef.current.currentTime = targetStart;
      if (bottomVideoRef.current) bottomVideoRef.current.currentTime = computeBottomTargetTime(targetStart);
      setLiveTime(clip.startTime);
      onTimeUpdate(clip.startTime);
    } else {
      setLiveTime(vid.currentTime);
      if (bottomVideoRef.current) bottomVideoRef.current.currentTime = computeBottomTargetTime(vid.currentTime);
    }
    triggeredSfxRef.current.clear();
  }, [clip.id]);

  // Handle external seek requests (e.g., clicking a caption line or transcript row)
  useEffect(() => {
    if (!seekRequest) return;
    const vid = videoRef.current;
    if (!vid) return;
    const target = Math.max(0, Math.min(project.duration, seekRequest.time));
    vid.currentTime = target;
    if (bgVideoRef.current) bgVideoRef.current.currentTime = target;
    if (bottomVideoRef.current) bottomVideoRef.current.currentTime = computeBottomTargetTime(target);
    triggeredSfxRef.current.clear();
    setLiveTime(target);
    onTimeUpdate(target);
  }, [seekRequest?.seq]);

  // Smooth RAF loop locked directly to HTMLVideoElement audio clock (60fps)
  useEffect(() => {
    let rafId = 0;
    const tick = (now: number) => {
      const vid = videoRef.current;
      if (vid && !vid.paused) {
        const t = vid.currentTime;
        if (t >= clip.endTime) {
          if (loopClip) {
            vid.currentTime = clip.startTime;
            if (bgVideoRef.current) bgVideoRef.current.currentTime = clip.startTime;
            if (bottomVideoRef.current) bottomVideoRef.current.currentTime = computeBottomTargetTime(clip.startTime);
            triggeredSfxRef.current.clear();
            setLiveTime(clip.startTime);
            onTimeUpdate(clip.startTime);
            lastParentSyncRef.current = now;
          } else {
            vid.pause();
            if (bgVideoRef.current) bgVideoRef.current.pause();
            if (bottomVideoRef.current) bottomVideoRef.current.pause();
            triggeredSfxRef.current.clear();
            setIsPlaying(false);
            setLiveTime(clip.endTime);
            onTimeUpdate(clip.endTime);
            lastParentSyncRef.current = now;
          }
        } else {
          if (!isMuted && clip.sfxEnabled && Array.isArray(clip.sfxCues) && clip.sfxCues.length > 0) {
            for (const cue of clip.sfxCues) {
              if (triggeredSfxRef.current.has(cue.id)) continue;
              if (t >= cue.time - 0.03 && t <= cue.time + 0.25) {
                triggeredSfxRef.current.add(cue.id);
                const asset = SFX_BY_ID[cue.sfxId];
                if (asset) {
                  const audio = new Audio(asset.url);
                  const masterSfxVol = Math.max(0, Math.min(1.5, Number(clip.sfxVolume ?? 1)));
                  audio.volume = Math.max(0, Math.min(1, (cue.volume ?? 0.9) * masterSfxVol));
                  audio.play().catch(() => undefined);
                }
              }
            }
          }
          setLiveTime(t);
          if (now - lastParentSyncRef.current >= 90) {
            onTimeUpdate(t);
            lastParentSyncRef.current = now;
          }
        }
        if (bgVideoRef.current && Math.abs(bgVideoRef.current.currentTime - vid.currentTime) > 0.12) {
          bgVideoRef.current.currentTime = vid.currentTime;
        }
        if (bottomVideoRef.current) {
          const targetBottom = computeBottomTargetTime(vid.currentTime);
          if (Math.abs(bottomVideoRef.current.currentTime - targetBottom) > 0.14) {
            bottomVideoRef.current.currentTime = targetBottom;
          }
        }
        rafId = requestAnimationFrame(tick);
      }
    };
    if (isPlaying) {
      rafId = requestAnimationFrame(tick);
    }
    return () => cancelAnimationFrame(rafId);
  }, [isPlaying, isMuted, clip.startTime, clip.endTime, clip.sfxEnabled, clip.sfxVolume, clip.sfxCues, loopClip, secondaryProject?.id]);

  const togglePlay = async () => {
    const vid = videoRef.current;
    if (!vid) return;
    if (vid.paused) {
      if (vid.currentTime < clip.startTime || vid.currentTime >= clip.endTime - 0.05) {
        vid.currentTime = clip.startTime;
        setLiveTime(clip.startTime);
      }
      triggeredSfxRef.current.clear();
      if (bgVideoRef.current) {
        bgVideoRef.current.currentTime = vid.currentTime;
        bgVideoRef.current.play().catch(() => undefined);
      }
      if (bottomVideoRef.current) {
        bottomVideoRef.current.currentTime = computeBottomTargetTime(vid.currentTime);
        bottomVideoRef.current.play().catch(() => undefined);
      }
      await vid.play().catch(() => undefined);
      setIsPlaying(true);
    } else {
      vid.pause();
      if (bgVideoRef.current) bgVideoRef.current.pause();
      if (bottomVideoRef.current) bottomVideoRef.current.pause();
      triggeredSfxRef.current.clear();
      setIsPlaying(false);
      setLiveTime(vid.currentTime);
      onTimeUpdate(vid.currentTime);
    }
  };

  // Sync playback rate on main, blurred background, and split bottom video
  useEffect(() => {
    if (videoRef.current) videoRef.current.playbackRate = playbackRate;
    if (bgVideoRef.current) bgVideoRef.current.playbackRate = playbackRate;
    if (bottomVideoRef.current) bottomVideoRef.current.playbackRate = playbackRate;
  }, [playbackRate, clip.id, clip.cropMode, secondaryProject?.id]);

  // Pause active playback while Regenerate All AI runs
  useEffect(() => {
    if (!isRegeneratingAi) return;
    if (videoRef.current && !videoRef.current.paused) videoRef.current.pause();
    if (bgVideoRef.current && !bgVideoRef.current.paused) bgVideoRef.current.pause();
    if (bottomVideoRef.current && !bottomVideoRef.current.paused) bottomVideoRef.current.pause();
    triggeredSfxRef.current.clear();
    setIsPlaying(false);
  }, [isRegeneratingAi]);

  // Editor keyboard shortcuts (Space, Left/Right, I/O, M)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable)
      ) {
        return;
      }

      if (e.code === 'Space') {
        e.preventDefault();
        togglePlay();
      } else if (e.key === 'ArrowLeft') {
        e.preventDefault();
        const delta = e.shiftKey ? 5 : 1;
        seekTo(Math.max(clip.startTime, liveTime - delta));
      } else if (e.key === 'ArrowRight') {
        e.preventDefault();
        const delta = e.shiftKey ? 5 : 1;
        seekTo(Math.min(clip.endTime, liveTime + delta));
      } else if (e.key === 'm' || e.key === 'M') {
        setIsMuted((prev) => !prev);
      } else if ((e.key === 'i' || e.key === 'I') && liveTime < clip.endTime - 1.5) {
        onUpdateClip({ startTime: Number(liveTime.toFixed(2)) });
      } else if ((e.key === 'o' || e.key === 'O') && liveTime > clip.startTime + 1.5) {
        onUpdateClip({ endTime: Number(liveTime.toFixed(2)) });
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [liveTime, clip.startTime, clip.endTime, isPlaying]);

  const seekTo = (t: number) => {
    const vid = videoRef.current;
    const clamped = Math.max(0, Math.min(project.duration, t));
    if (vid) {
      vid.currentTime = clamped;
    }
    if (bgVideoRef.current) {
      bgVideoRef.current.currentTime = clamped;
    }
    if (bottomVideoRef.current) {
      bottomVideoRef.current.currentTime = computeBottomTargetTime(clamped);
    }
    triggeredSfxRef.current.clear();
    setLiveTime(clamped);
    onTimeUpdate(clamped);
  };

  const autoEditFrame = useMemo(() => evaluateAutoEditFrame(clip, liveTime), [clip, liveTime]);

  const captionOffset = clip.captionOffset || 0;
  const captionTime = liveTime - captionOffset;

  const cinematicGlowBeatIndexMap = useMemo(() => {
    if (clip.captionAnimation !== 'cinematic-glow') return new Map<string, number>();
    return buildCinematicGlowInRangeIndexMap({
      captions: clip.captions,
      clipStart: clip.startTime,
      clipEnd: clip.endTime,
      captionOffset,
    });
  }, [clip.captionAnimation, clip.captions, clip.startTime, clip.endTime, captionOffset]);

  const activeCaption: CaptionBeat | undefined = useMemo(() => {
    if (
      clip.captionStyle === 'none' &&
      clip.captionAnimation !== 'neon-outline' &&
      clip.captionAnimation !== 'cinematic-neon' &&
      clip.captionAnimation !== 'cinematic-glow'
    ) {
      return undefined;
    }
    return clip.captions.find((b, idx) => {
      const next = clip.captions[idx + 1];
      const touchesNext = Boolean(next && Math.abs(next.start - b.end) < 0.02);
      return captionTime >= b.start && (touchesNext ? captionTime < b.end : captionTime <= b.end);
    });
  }, [clip.captions, clip.captionStyle, clip.captionAnimation, captionTime]);

  // Pointer dragging on timeline
  useEffect(() => {
    if (!draggingHandle) return;
    const handleMove = (e: PointerEvent) => {
      const el = timelineRef.current;
      if (!el) return;
      const rect = el.getBoundingClientRect();
      const ratio = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
      const t = Number((ratio * project.duration).toFixed(2));
      if (draggingHandle === 'start') {
        const nextStart = Math.min(t, clip.endTime - 2);
        onUpdateClip({ startTime: Math.max(0, nextStart) });
        seekTo(Math.max(0, nextStart));
      } else if (draggingHandle === 'end') {
        const nextEnd = Math.max(t, clip.startTime + 2);
        onUpdateClip({ endTime: Math.min(project.duration, nextEnd) });
      } else {
        seekTo(t);
      }
    };
    const handleUp = () => setDraggingHandle(null);
    window.addEventListener('pointermove', handleMove);
    window.addEventListener('pointerup', handleUp);
    return () => {
      window.removeEventListener('pointermove', handleMove);
      window.removeEventListener('pointerup', handleUp);
    };
  }, [draggingHandle, clip.startTime, clip.endTime, project.duration]);

  // Aspect ratio frame classes
  const stageBoxClass =
    clip.aspectRatio === '9:16'
      ? 'w-[220px] sm:w-[290px] aspect-[9/16]'
      : clip.aspectRatio === '1:1'
      ? 'w-[260px] sm:w-[360px] aspect-square'
      : 'w-full max-w-[600px] aspect-video';

  const effectiveCropMode = autoEditFrame.activeCropMode;
  const splitRatio = Math.max(0.25, Math.min(0.75, autoEditFrame.activeSplitRatio));
  const stageAR = clip.aspectRatio === '9:16' ? 9 / 16 : clip.aspectRatio === '1:1' ? 1 : 16 / 9;

  const captionPosStyle: React.CSSProperties | undefined =
    effectiveCropMode === 'split' && clip.captionPosition === 'middle'
      ? { top: `${Math.round(splitRatio * 100)}%`, transform: 'translateY(-50%)' }
      : undefined;

  const captionPosClass =
    clip.captionPosition === 'top'
      ? 'top-[12%]'
      : clip.captionPosition === 'middle'
      ? effectiveCropMode === 'split'
        ? ''
        : 'top-1/2 -translate-y-1/2'
      : 'bottom-[12%]';

  const captionSizeClass =
    clip.captionSize === 'sm'
      ? 'text-sm sm:text-base'
      : clip.captionSize === 'lg'
      ? 'text-xl sm:text-2xl'
      : 'text-base sm:text-lg';

  const renderStyledCaption = (beat: CaptionBeat) => {
    const resolvedStyle = normalizeAeStyle(clip.captionStyle);
    const anim = normalizeAeAnim(clip.captionAnimation || 'word-pop');

    if (anim === 'neon-outline') {
      const neonCfg = resolveNeonOutlineConfig(clip.neonOutlineConfig);
      const { line1, line2 } = splitBeatIntoTwoLines(beat);
      if (!line1 && !line2) return null;

      const metrics = computeNeonOutlineMetrics({
        width: stageSize.width,
        height: stageSize.height,
        cfg: neonCfg,
        captionSize: clip.captionSize,
        line1,
        line2,
      });

      const l1Joined = metrics.l1Lines.join('');
      const l2Joined = metrics.l2Lines.join('');
      const frame = evaluateNeonOutlineFrame({
        relTime: Math.max(0, captionTime - beat.start),
        beatDuration: Math.max(0.2, beat.end - beat.start),
        cfg: neonCfg,
        line1CharCount: Array.from(l1Joined).length,
        line2CharCount: Array.from(l2Joined).length,
      });

      if (!frame.visible) return null;

      const fontWeightCss =
        neonCfg.fontWeight === 'medium' ? 500 : neonCfg.fontWeight === 'extrabold' ? 800 : 700;
      const fontStack = `'${neonCfg.fontFamily}', 'Liberation Sans', 'Noto Sans', Arial, sans-serif`;

      const rgb1 = hexToRgb(neonCfg.textColor);
      const rgb2 = hexToRgb(neonCfg.outlineColor);

      const buildGlowFilter = (
        rgb: { r: number; g: number; b: number },
        factor: number,
        isOutlineLayer: boolean,
        brightBoost = 0
      ): string | undefined => {
        const parts: string[] = [];
        if (brightBoost > 0.01) {
          parts.push(`brightness(${(1 + brightBoost).toFixed(3)})`);
        }
        if (neonCfg.neonGlow && factor > 0.01 && metrics.glowRadiusPx > 0.1) {
          const rNear = Math.max(1.2, metrics.glowRadiusPx * (isOutlineLayer ? 0.42 : 0.45));
          const rFar = Math.max(2.5, metrics.glowRadiusPx * (isOutlineLayer ? 1.15 : 1.25));
          const aNear = Math.min(0.95, (isOutlineLayer ? 0.72 : 0.82) * Math.min(1.6, factor));
          const aFar = Math.min(0.75, (isOutlineLayer ? 0.42 : 0.48) * Math.min(1.6, factor));
          parts.push(
            `drop-shadow(0 0 ${rNear.toFixed(1)}px rgba(${rgb.r},${rgb.g},${rgb.b},${aNear.toFixed(3)}))`
          );
          parts.push(
            `drop-shadow(0 0 ${rFar.toFixed(1)}px rgba(${rgb.r},${rgb.g},${rgb.b},${aFar.toFixed(3)}))`
          );
        }
        return parts.length > 0 ? parts.join(' ') : undefined;
      };

      const renderNeonLines = (
        subLines: string[],
        fontPx: number,
        letterSpacingPx: number,
        charAlphas: number[],
        isSolid: boolean,
        fillHex: string,
        strokeHex: string,
        glowFilter: string | undefined,
        keyPrefix: string
      ) => {
        if (subLines.length === 0) return null;
        let charIdx = 0;
        return (
          <div
            style={{
              fontFamily: fontStack,
              fontWeight: fontWeightCss,
              fontSize: `${fontPx.toFixed(2)}px`,
              lineHeight: 1.1,
              letterSpacing: `${letterSpacingPx.toFixed(2)}px`,
              paddingLeft: `${(letterSpacingPx / 2).toFixed(2)}px`,
              filter: glowFilter,
              color: isSolid ? fillHex : 'transparent',
              WebkitTextFillColor: isSolid ? fillHex : 'transparent',
              WebkitTextStroke: isSolid ? '0px transparent' : `${metrics.previewStrokePx.toFixed(2)}px ${strokeHex}`,
            }}
            className="text-center uppercase select-none"
          >
            {subLines.map((subLine, sIdx) => {
              const tokens = subLine.split(/( )/);
              return (
                <div key={`${keyPrefix}_sub_${sIdx}`} className="whitespace-nowrap">
                  {tokens.map((tok, tIdx) => {
                    if (tok === ' ') {
                      const a = charAlphas[charIdx] ?? 1;
                      charIdx += 1;
                      return (
                        <span key={`${keyPrefix}_sp_${sIdx}_${tIdx}`} style={{ opacity: a.toFixed(3) }}>
                          {' '}
                        </span>
                      );
                    }
                    const chars = Array.from(tok);
                    return (
                      <span key={`${keyPrefix}_wd_${sIdx}_${tIdx}`} className="inline-block whitespace-nowrap">
                        {chars.map((ch, cIdx) => {
                          const a = charAlphas[charIdx] ?? 1;
                          charIdx += 1;
                          return (
                            <span
                              key={`${keyPrefix}_ch_${sIdx}_${tIdx}_${cIdx}`}
                              style={{ opacity: a.toFixed(3) }}
                            >
                              {ch}
                            </span>
                          );
                        })}
                      </span>
                    );
                  })}
                </div>
              );
            })}
          </div>
        );
      };

      const l1Filter = buildGlowFilter(
        rgb1,
        frame.l1GlowFactor,
        !neonCfg.solidFirstLine,
        frame.phase === 'line1' ? 0.14 * frame.l1GlowFactor : 0
      );
      const l2Filter = buildGlowFilter(rgb2, frame.l2GlowFactor, neonCfg.outlinedSecondLine);

      return (
        <div
          style={{
            maxWidth: `${Math.round(metrics.safeMaxW)}px`,
            gap: `${metrics.lineSpacingPx.toFixed(1)}px`,
          }}
          className="flex flex-col items-center justify-center pointer-events-none"
        >
          {renderNeonLines(
            metrics.l1Lines,
            metrics.l1FontPx,
            metrics.l1LetterSpacingPx,
            frame.l1CharAlphas,
            neonCfg.solidFirstLine,
            neonCfg.textColor,
            neonCfg.textColor,
            l1Filter,
            `${beat.id}_l1`
          )}
          {renderNeonLines(
            metrics.l2Lines,
            metrics.l2FontPx,
            metrics.l2LetterSpacingPx,
            frame.l2CharAlphas,
            !neonCfg.outlinedSecondLine,
            neonCfg.outlineColor,
            neonCfg.outlineColor,
            l2Filter,
            `${beat.id}_l2`
          )}
        </div>
      );
    }

    if (anim === 'cinematic-neon') {
      const neonCfg = resolveNeonOutlineConfig(clip.neonOutlineConfig, 'cinematic-neon');
      const { line1, line2 } = splitBeatIntoTwoLines(beat);
      if (!line1 && !line2) return null;

      const metrics = computeNeonOutlineMetrics({
        width: stageSize.width,
        height: stageSize.height,
        cfg: neonCfg,
        captionSize: clip.captionSize,
        line1,
        line2,
        preset: 'cinematic-neon',
      });

      const frame = evaluateCinematicNeonFrame({
        relTime: Math.max(0, captionTime - beat.start),
        beatStart: beat.start,
        beatEnd: beat.end,
        words: beat.words,
        l1Lines: metrics.l1Lines,
        l2Lines: metrics.l2Lines,
        cfg: neonCfg,
      });

      if (!frame.visible) return null;

      const fontWeightCss =
        neonCfg.fontWeight === 'medium' ? 500 : neonCfg.fontWeight === 'extrabold' ? 800 : 700;
      const fontStack = `'${neonCfg.fontFamily}', 'Liberation Sans', 'Noto Sans', Arial, sans-serif`;

      const rgb1 = hexToRgb(neonCfg.textColor);
      const rgb2 = hexToRgb(neonCfg.outlineColor);

      const renderCinematicLineGroup = (
        subLines: string[],
        wordStates: typeof frame.l1Words,
        fontPx: number,
        letterSpacingPx: number,
        isSolid: boolean,
        colorHex: string,
        rgb: { r: number; g: number; b: number },
        keyPrefix: string
      ) => {
        if (subLines.length === 0) return null;
        let wordCursor = 0;
        const rNear = Math.max(1.8, metrics.glowRadiusPx * 0.44);
        const rMid = Math.max(3.5, metrics.glowRadiusPx * 0.95);
        const rFar = Math.max(6.0, metrics.glowRadiusPx * 1.55);

        return (
          <div
            style={{
              fontFamily: fontStack,
              fontWeight: fontWeightCss,
              fontSize: `${fontPx.toFixed(2)}px`,
              lineHeight: 1.08,
              letterSpacing: `${letterSpacingPx.toFixed(2)}px`,
              paddingLeft: `${(letterSpacingPx / 2).toFixed(2)}px`,
            }}
            className="text-center uppercase select-none"
          >
            {subLines.map((subLine, sIdx) => {
              const tokens = subLine.trim().split(/\s+/).filter(Boolean);
              return (
                <div key={`${keyPrefix}_sub_${sIdx}`} className="whitespace-nowrap">
                  {tokens.map((tok, tIdx) => {
                    const st = wordStates[wordCursor++];
                    const op = st ? st.alpha : 1;
                    const gf = st ? st.glowFactor : 0;
                    const aNear = Math.min(0.95, 0.78 * Math.min(1.6, gf));
                    const aMid = Math.min(0.75, 0.46 * Math.min(1.6, gf));
                    const aFar = Math.min(0.55, 0.28 * Math.min(1.6, gf));
                    const textShadow =
                      neonCfg.neonGlow && gf > 0.01 && metrics.glowRadiusPx > 0.1
                        ? `0 0 ${rNear.toFixed(1)}px rgba(${rgb.r},${rgb.g},${rgb.b},${aNear.toFixed(3)}), 0 0 ${rMid.toFixed(1)}px rgba(${rgb.r},${rgb.g},${rgb.b},${aMid.toFixed(3)}), 0 0 ${rFar.toFixed(1)}px rgba(${rgb.r},${rgb.g},${rgb.b},${aFar.toFixed(3)}), 0 2px 10px rgba(0,0,0,0.65)`
                        : '0 2px 8px rgba(0,0,0,0.65)';
                    return (
                      <React.Fragment key={`${keyPrefix}_w_${sIdx}_${tIdx}`}>
                        <span
                          style={{
                            opacity: op.toFixed(3),
                            color: isSolid ? colorHex : 'transparent',
                            WebkitTextFillColor: isSolid ? colorHex : 'transparent',
                            WebkitTextStroke: isSolid
                              ? '0px transparent'
                              : `${metrics.previewStrokePx.toFixed(2)}px ${colorHex}`,
                            textShadow,
                            willChange: 'opacity',
                          }}
                          className="inline-block"
                        >
                          {tok}
                        </span>
                        {tIdx < tokens.length - 1 ? ' ' : ''}
                      </React.Fragment>
                    );
                  })}
                </div>
              );
            })}
          </div>
        );
      };

      return (
        <div
          style={{
            maxWidth: `${Math.round(metrics.safeMaxW)}px`,
            gap: `${metrics.lineSpacingPx.toFixed(1)}px`,
          }}
          className="flex flex-col items-center justify-center pointer-events-none"
        >
          {renderCinematicLineGroup(
            metrics.l1Lines,
            frame.l1Words,
            metrics.l1FontPx,
            metrics.l1LetterSpacingPx,
            neonCfg.solidFirstLine,
            neonCfg.textColor,
            rgb1,
            `${beat.id}_cn1`
          )}
          {renderCinematicLineGroup(
            metrics.l2Lines,
            frame.l2Words,
            metrics.l2FontPx,
            metrics.l2LetterSpacingPx,
            !neonCfg.outlinedSecondLine,
            neonCfg.outlineColor,
            rgb2,
            `${beat.id}_cn2`
          )}
        </div>
      );
    }

    if (anim === 'cinematic-glow') {
      const fallbackIdx = clip.captions.findIndex((b) => b.id === beat.id);
      const cgBeatOrder = cinematicGlowBeatIndexMap.get(beat.id) ?? Math.max(0, fallbackIdx);
      const cgCfg = resolveCinematicGlowBeatConfig(clip.cinematicGlowConfig, cgBeatOrder);
      const { line1, line2 } = splitBeatIntoTwoLines(beat);
      if (!line1 && !line2) return null;

      const metrics = computeCinematicGlowMetrics({
        width: stageSize.width,
        height: stageSize.height,
        cfg: cgCfg,
        captionSize: clip.captionSize,
        line1,
        line2,
      });

      const frame = evaluateCinematicGlowFrame({
        relTime: Math.max(0, captionTime - beat.start),
        beatStart: beat.start,
        beatEnd: beat.end,
        words: beat.words,
        l1Lines: metrics.l1Lines,
        l2Lines: metrics.l2Lines,
        cfg: cgCfg,
      });

      if (!frame.visible) return null;

      const fontWeightCss = resolveCinematicGlowCssFontWeight(cgCfg.fontWeight);
      const l1FontStack = resolveCinematicGlowCssFontStack(cgCfg.line1FontFamily);
      const l2FontStack = resolveCinematicGlowCssFontStack(cgCfg.line2FontFamily);
      const l1GlowHex = cgCfg.separateGlowPerLine ? cgCfg.line1GlowColor : cgCfg.glowColor;
      const l2GlowHex = cgCfg.separateGlowPerLine ? cgCfg.line2GlowColor : cgCfg.glowColor;
      const strokeCss =
        cgCfg.strokeEnabled && cgCfg.strokeThickness > 0 && cgCfg.strokeOpacity > 0.01
          ? `${metrics.strokePx.toFixed(2)}px ${formatCssRgba(cgCfg.strokeColor, cgCfg.strokeOpacity)}`
          : '0px transparent';

      const renderCinematicGlowLineGroup = (
        lineNum: 1 | 2,
        subLines: string[],
        wordStates: typeof frame.l1Words,
        fontPx: number,
        letterSpacingPx: number,
        fontStack: string,
        lineHex: string,
        glowHex: string,
        keyPrefix: string
      ) => {
        if (subLines.length === 0) return null;
        let wordCursor = 0;

        return (
          <div
            style={{
              fontFamily: fontStack,
              fontWeight: fontWeightCss,
              fontSize: `${fontPx.toFixed(2)}px`,
              lineHeight: 1.08,
              letterSpacing: `${letterSpacingPx.toFixed(2)}px`,
              paddingLeft: `${(letterSpacingPx / 2).toFixed(2)}px`,
              zIndex: 2,
            }}
            className={`relative text-center select-none ${cgCfg.uppercase ? 'uppercase' : ''}`}
          >
            {subLines.map((subLine, sIdx) => {
              const tokens = subLine.trim().split(/\s+/).filter(Boolean);
              return (
                <div key={`${keyPrefix}_sub_${sIdx}`} className="whitespace-nowrap">
                  {tokens.map((tok, tIdx) => {
                    const globalWordIdx = wordCursor;
                    const st = wordStates[wordCursor++];
                    const op = st ? st.alpha : 1;
                    const gf = st ? st.glowFactor : 0;
                    const wordKey = buildCinematicGlowWordKey(beat.id, lineNum, globalWordIdx);
                    const wordHex = cgCfg.wordColors[wordKey] || lineHex;
                    const textShadow = buildCinematicGlowCssTextShadow({
                      cfg: cgCfg,
                      metrics,
                      glowHex,
                      glowFactor: gf,
                    });
                    return (
                      <React.Fragment key={`${keyPrefix}_w_${sIdx}_${tIdx}`}>
                        <span
                          style={{
                            opacity: op.toFixed(3),
                            color: wordHex,
                            WebkitTextFillColor: wordHex,
                            WebkitTextStroke: strokeCss,
                            paintOrder: 'stroke fill',
                            textShadow,
                            willChange: 'opacity',
                          }}
                          className="inline-block"
                        >
                          {tok}
                        </span>
                        {tIdx < tokens.length - 1 ? ' ' : ''}
                      </React.Fragment>
                    );
                  })}
                </div>
              );
            })}
          </div>
        );
      };

      const hammerDropShadow =
        cgCfg.glowEnabled && cgCfg.glowIntensity > 0.05 && metrics.glowRadiusPx > 0.5
          ? `drop-shadow(0 0 ${Math.max(2, metrics.glowRadiusPx * 0.55).toFixed(1)}px rgba(255,255,255,${Math.min(0.9, 0.72 * cgCfg.glowOpacity).toFixed(2)}))`
          : undefined;

      return (
        <div
          style={{
            maxWidth: `${Math.round(metrics.safeMaxW)}px`,
            gap: `${metrics.lineSpacingPx.toFixed(1)}px`,
          }}
          className="relative inline-flex flex-col items-center justify-center pointer-events-none"
        >
          {cgCfg.lightningGraphicEnabled && frame.hammerAlpha > 0.005 && (
            <img
              src="/assets/cinematic-glow-hammer.png"
              alt=""
              aria-hidden="true"
              style={{
                position: 'absolute',
                left: `calc(50% + ${metrics.hammerCenterOffsetX.toFixed(1)}px)`,
                top: `calc(50% + ${metrics.hammerCenterOffsetY.toFixed(1)}px)`,
                width: `${metrics.hammerSizePx.toFixed(1)}px`,
                height: `${metrics.hammerSizePx.toFixed(1)}px`,
                transform: 'translate(-50%, -50%)',
                opacity: frame.hammerAlpha.toFixed(3),
                filter: hammerDropShadow,
                zIndex: 1,
                pointerEvents: 'none',
              }}
            />
          )}
          {renderCinematicGlowLineGroup(
            1,
            metrics.l1Lines,
            frame.l1Words,
            metrics.l1FontPx,
            metrics.l1LetterSpacingPx,
            l1FontStack,
            cgCfg.line1Color,
            l1GlowHex,
            `${beat.id}_cg1`
          )}
          {renderCinematicGlowLineGroup(
            2,
            metrics.l2Lines,
            frame.l2Words,
            metrics.l2FontPx,
            metrics.l2LetterSpacingPx,
            l2FontStack,
            cgCfg.line2Color,
            l2GlowHex,
            `${beat.id}_cg2`
          )}
        </div>
      );
    }

    const isSpeedViral = resolvedStyle === 'speed-viral';
    const isAeGlowStyle = isAeGlowPreset(resolvedStyle);
    const aeGlowClass = getAeGlowClass(resolvedStyle);
    // Reference video preserves natural sentence/mixed case for AE glow typography
    const raw =
      resolvedStyle === 'hormozi' ||
      isSpeedViral ||
      resolvedStyle === 'reaction-pop' ||
      resolvedStyle === 'neon'
        ? beat.text.toUpperCase()
        : beat.text;
    const words = raw.split(/\s+/).filter(Boolean);
    if (words.length === 0) return null;

    const emphasis = beat.emphasisWord?.trim().toLowerCase();
    const mode = clip.captionMode || 'phrase';

    const getSpeedWordColorClass = (word: string, wordIdx: number, beatIdxVal: number): string => {
      const trimmed = word.trim();
      const rawLower = trimmed.toLowerCase();
      const clean = rawLower.replace(/[^a-z0-9*']/gi, '');
      const isCalloutBeat = raw.trim().startsWith('*') || raw.trim().startsWith('[');
      if (isCalloutBeat || trimmed.startsWith('*') || trimmed.endsWith('*') || trimmed.startsWith('[')) {
        return 'text-[#00E5FF] italic';
      }
      if (
        /\*/.test(trimmed) ||
        /^(fuck|fucking|shit|bitch|ass|hell|damn|stop|die|dead|dying|wasted|busted|kill|killed|crash|cops|police|fire|rage|crazy|wtf|no+|oh\s*sh|bruh)$/i.test(
          clean
        )
      ) {
        return 'text-[#FF2A2A]';
      }
      const isConnector = /^(i|im|i'm|a|an|the|this|that|you|your|you're|my|me|we|us|to|in|on|at|of|for|and|or|but|so|is|are|was|be|it|it's|bro|see|now|here|get|got)$/i.test(
        clean
      );
      const isExclaim = /!{2,}|\?!/.test(trimmed);
      const isEmphWord = Boolean(emphasis && (clean === emphasis || rawLower.includes(emphasis)));
      const isPunchWord =
        isEmphWord ||
        isExclaim ||
        /^(car|vehicle|going|sorry|money|win|clutch|god|nah|need|give|lie|slow|fast|gone|wait|look|run|watch|real|huge|insane)$/i.test(
          clean
        );
      if (isPunchWord) {
        if (isExclaim && !/^(no|oh|god|nah)/i.test(clean)) {
          return 'text-[#22FF44]';
        }
        return (beatIdxVal + wordIdx) % 2 === 0 ? 'text-[#22FF44]' : 'text-[#FFE600]';
      }
      if (!isConnector && words.length >= 2 && wordIdx === words.length - 1) {
        return beatIdxVal % 2 === 0 ? 'text-[#FFE600]' : 'text-[#22FF44]';
      }
      return 'text-white';
    };

    // Resolve exact per-word voice timestamps (falling back to char-weighted spans if manual/legacy)
    const wordTimings = (() => {
      if (beat.words && beat.words.length === words.length) {
        const firstRaw = Number(beat.words[0]?.start);
        const lastRaw = Number(beat.words[beat.words.length - 1]?.end);
        const hasSaneRange =
          Number.isFinite(firstRaw) &&
          Number.isFinite(lastRaw) &&
          lastRaw > beat.start - 0.5 &&
          firstRaw < beat.end + 0.5;
        if (hasSaneRange) {
          let cursor = beat.start;
          const mapped = words.map((text, idx) => {
            const rw = beat.words![idx];
            const start = Math.max(cursor, Math.min(beat.end - 0.04, rw.start));
            const end = Math.max(start + 0.04, Math.min(beat.end, rw.end));
            cursor = end;
            return { text, start, end };
          });
          if ((mapped[mapped.length - 1]?.end ?? 0) - (mapped[0]?.start ?? 0) >= Math.min(0.12, (beat.end - beat.start) * 0.5)) {
            return mapped;
          }
        }
      }
      const beatDuration = Math.max(0.08, beat.end - beat.start);
      const weights = words.map((w) => Math.max(2, w.replace(/[^a-z0-9]/gi, '').length) + 1.5);
      const totalWeight = Math.max(1, weights.reduce((a, b) => a + b, 0));
      let cursor = beat.start;
      return words.map((text, i) => {
        const wDur = i === words.length - 1 ? Math.max(0.04, beat.end - cursor) : (weights[i] / totalWeight) * beatDuration;
        const end = Math.min(beat.end, cursor + Math.max(0.04, wDur));
        const item = { text, start: cursor, end: Math.max(cursor + 0.04, end) };
        cursor = item.end;
        return item;
      });
    })();

    let activeWordIdx = -1;
    if (mode === 'single-word') {
      for (let i = 0; i < wordTimings.length; i++) {
        const wt = wordTimings[i];
        const nextStart = i < wordTimings.length - 1 ? wordTimings[i + 1].start : wt.end;
        const microBridge = nextStart - wt.end > 0 && nextStart - wt.end < 0.09 ? nextStart : wt.end;
        if (captionTime >= wt.start && captionTime <= microBridge) {
          activeWordIdx = i;
          break;
        }
      }
    } else {
      for (let i = 0; i < wordTimings.length; i++) {
        if (captionTime >= wordTimings[i].start) {
          activeWordIdx = i;
        }
      }
    }

    const reactionHighlights = ['text-green-400', 'text-red-400', 'text-yellow-300', 'text-sky-400'];
    const beatIdx = Math.max(0, clip.captions.findIndex((c) => c.id === beat.id));
    const reactionHighlight = reactionHighlights[beatIdx % reactionHighlights.length];

    const highlightClass =
      resolvedStyle === 'reaction-pop' || isSpeedViral
        ? reactionHighlight
        : resolvedStyle === 'ae-crimson-halo' || resolvedStyle === 'ae-ember-red'
        ? 'ae-crimson-accent'
        : resolvedStyle === 'ae-white-halo'
        ? 'ae-white-halo-text'
        : resolvedStyle === 'hormozi'
        ? 'text-lime-400'
        : resolvedStyle === 'neon'
        ? 'text-amber-300'
        : resolvedStyle === 'clean'
        ? 'text-emerald-700'
        : 'text-lime-300';

    const pillActiveClass =
      resolvedStyle === 'reaction-pop' || isSpeedViral
        ? 'bg-green-500 text-slate-950 px-1.5 py-0.5 rounded-md [text-shadow:none]'
        : resolvedStyle === 'ae-crimson-halo' || resolvedStyle === 'ae-ember-red'
        ? 'bg-red-500 text-white px-1.5 py-0.5 rounded-md shadow-[0_0_18px_rgba(239,68,68,0.85)] [text-shadow:none]'
        : isAeGlowStyle
        ? 'bg-white text-slate-950 px-1.5 py-0.5 rounded-md shadow-[0_0_16px_rgba(255,255,255,0.8)] [text-shadow:none]'
        : resolvedStyle === 'neon'
        ? 'bg-amber-400 text-slate-950 px-1.5 py-0.5 rounded-md [text-shadow:none]'
        : resolvedStyle === 'clean'
        ? 'bg-emerald-600 text-white px-1.5 py-0.5 rounded-md [text-shadow:none]'
        : 'bg-lime-400 text-slate-950 px-1.5 py-0.5 rounded-md [text-shadow:none]';

    const glowShadowClass =
      resolvedStyle === 'neon'
        ? 'drop-shadow-[0_0_10px_rgba(251,191,36,0.9)]'
        : resolvedStyle === 'ae-crimson-halo' || resolvedStyle === 'ae-ember-red'
        ? 'drop-shadow-[0_0_16px_rgba(255,59,59,0.95)]'
        : isAeGlowStyle
        ? 'drop-shadow-[0_0_14px_rgba(255,255,255,0.92)]'
        : resolvedStyle === 'clean'
        ? 'drop-shadow-[0_0_8px_rgba(16,185,129,0.5)]'
        : 'drop-shadow-[0_0_10px_rgba(163,230,53,0.9)]';

    const containerStyle =
      resolvedStyle === 'clean'
        ? 'bg-white/95 text-slate-950 px-3.5 py-1.5 rounded-lg shadow-lg font-bold tracking-tight'
        : resolvedStyle === 'serif'
        ? 'bg-black/80 text-slate-50 px-3 py-1 rounded font-serif tracking-normal'
        : isAeGlowStyle
        ? `${aeGlowClass} font-sans font-semibold tracking-tight px-2.5 py-1`
        : isSpeedViral
        ? 'text-white font-display font-extrabold tracking-[-0.02em] [text-shadow:0_3px_0_#090D11,0_-2px_0_#090D11,3px_0_0_#090D11,-3px_0_0_#090D11,2px_2px_0_#090D11,-2px_-2px_0_#090D11,0_6px_14px_rgba(0,0,0,0.95)]'
        : 'text-white font-display font-bold tracking-tight [text-shadow:0_2px_0_#090D11,0_-1px_0_#090D11,2px_0_0_#090D11,-2px_0_0_#090D11,0_4px_12px_rgba(0,0,0,0.95)]';

    const fallbackAeGlow = isAeGlowStyle || resolvedStyle === 'clean' ? '' : 'ae-white-halo-text';

    if (mode === 'single-word') {
      if (activeWordIdx < 0) return null;
      const currentWord = wordTimings[activeWordIdx]?.text || words[0];
      const cleanW = currentWord.replace(/[^a-z0-9']/gi, '').toLowerCase();
      const isEmph = Boolean(
        emphasis && (cleanW === emphasis || currentWord.toLowerCase().includes(emphasis))
      );
      const wordEntrance =
        anim === 'slide-up'
          ? 'animate-klip-slide-up'
          : anim === 'zoom-slam'
          ? 'animate-klip-zoom-slam'
          : anim === 'blur-slam'
          ? 'animate-klip-blur-slam'
          : anim === 'focus-blur'
          ? 'animate-klip-focus-blur'
          : anim === 'flip-in'
          ? 'animate-klip-flip-in'
          : anim === 'word-pill'
          ? 'animate-klip-pill'
          : anim === 'glow-sweep' || anim === 'glow'
          ? 'animate-klip-glow-pulse'
          : anim === 'ae-word-blur'
          ? 'animate-klip-ae-word-blur'
          : anim === 'ae-crimson-split'
          ? 'animate-klip-ae-crimson-split'
          : anim === 'ae-glow-drift'
          ? `animate-klip-ae-glow-drift ${fallbackAeGlow}`
          : anim === 'fade-in'
          ? 'animate-klip-fade-in'
          : anim === 'bounce'
          ? 'animate-klip-bounce'
          : anim === 'word-pop' || anim === 'pop'
          ? 'animate-klip-word-pop'
          : '';

      const speedSingleColor = isSpeedViral
        ? getSpeedWordColorClass(currentWord, activeWordIdx, beatIdx)
        : undefined;

      const isCrimsonSplitWord =
        anim === 'ae-crimson-split' &&
        (isEmph || (words.length > 1 && activeWordIdx >= getCrimsonSplitStartIdx(words, emphasis)));

      const wordInnerClass =
        anim === 'word-pill'
          ? `inline-block ${pillActiveClass}`
          : anim === 'glow-sweep' || anim === 'glow'
          ? `${speedSingleColor || highlightClass} ${glowShadowClass}`
          : isSpeedViral
          ? speedSingleColor
          : isCrimsonSplitWord || isEmph || anim === 'karaoke' || anim === 'zoom-slam' || anim === 'blur-slam'
          ? anim === 'ae-crimson-split'
            ? 'ae-crimson-accent'
            : highlightClass
          : undefined;

      const wordContent =
        anim === 'ae-ember-type'
          ? renderStaggeredAeChars(
              currentWord,
              resolvedStyle === 'ae-ember-red' || isEmph
                ? 'animate-klip-ae-ember-red-type'
                : 'animate-klip-ae-ember-type',
              22
            )
          : currentWord;

      const overrideHex = autoEditFrame.captionHighlightColor;
      const highlightInlineStyle =
        overrideHex && (isEmph || activeWordIdx >= 0) ? { color: overrideHex } : undefined;

      return (
        <div
          key={`${beat.id}_w${activeWordIdx}_${anim}`}
          className={`inline-block max-w-[88%] text-center leading-tight ${captionSizeClass} ${containerStyle} ${wordEntrance}`}
        >
          <span className={wordInnerClass} style={highlightInlineStyle}>
            {wordContent}
          </span>
        </div>
      );
    }

    const entranceClass =
      anim === 'pop'
        ? 'animate-klip-word-pop'
        : anim === 'glow'
        ? 'animate-klip-glow-pulse'
        : anim === 'bounce'
        ? 'animate-klip-bounce'
        : anim === 'zoom-slam'
        ? 'animate-klip-zoom-slam'
        : anim === 'blur-slam'
        ? 'animate-klip-blur-slam'
        : anim === 'slide-up'
        ? 'animate-klip-slide-up'
        : anim === 'ae-glow-drift'
        ? `animate-klip-ae-glow-drift ${fallbackAeGlow}`
        : anim === 'fade-in'
        ? 'animate-klip-fade-in'
        : '';

    const crimsonSplitStart = getCrimsonSplitStartIdx(words, emphasis);
    let charEmberCursor = 0;

    return (
      <div
        key={`${beat.id}_${anim}`}
        className={`inline-block max-w-[88%] text-center leading-snug ${captionSizeClass} ${containerStyle} ${entranceClass}`}
      >
        {words.map((word, i) => {
          const cleanWord = word.replace(/[^a-z0-9']/gi, '').toLowerCase();
          const isEmph = Boolean(
            emphasis && (cleanWord === emphasis || word.toLowerCase().includes(emphasis))
          );
          const isCrimsonClause =
            anim === 'ae-crimson-split'
              ? i >= crimsonSplitStart || isEmph
              : resolvedStyle === 'ae-crimson-halo'
              ? isEmph || (words.length >= 4 && i >= crimsonSplitStart && !emphasis)
              : false;

          const speedColor = isSpeedViral ? getSpeedWordColorClass(word, i, beatIdx) : '';
          const baseWordTone = isSpeedViral
            ? speedColor
            : isCrimsonClause
            ? 'ae-crimson-accent'
            : isEmph
            ? highlightClass
            : '';

          const wt = wordTimings[i];
          const isSpeakingNow =
            i === activeWordIdx && Boolean(wt && captionTime <= wt.end + 0.06);

          let wordClass = baseWordTone;
          let renderedWord: React.ReactNode = word;

          if (anim === 'ae-ember-type') {
            // Frame 00:00-00:01: Staggered L->R character blur + crimson glow -> crisp white (or red on emphasis)
            const charAnimCls =
              resolvedStyle === 'ae-ember-red' || isCrimsonClause || isEmph
                ? 'animate-klip-ae-ember-red-type'
                : 'animate-klip-ae-ember-type';
            renderedWord = renderStaggeredAeChars(word, charAnimCls, 22, charEmberCursor);
            charEmberCursor += Array.from(word).length;
            wordClass = `inline-block ${baseWordTone}`;
          } else if (anim === 'ae-word-blur') {
            // Frame 00:02-00:05: Words appear synced to voice unblurring from Gaussian blur
            const revealed = i <= activeWordIdx;
            wordClass = revealed
              ? `inline-block animate-klip-ae-word-blur ${
                  isEmph ? highlightClass : baseWordTone
                }`
              : `inline-block opacity-0`;
          } else if (anim === 'ae-crimson-split') {
            // Frame 00:06-00:07: Crisp lead clause + crimson-red second clause with soft blur reveal
            const revealed = i <= activeWordIdx;
            const lightBoxCap = resolvedStyle === 'clean';
            wordClass = revealed
              ? `inline-block ${
                  isCrimsonClause
                    ? lightBoxCap
                      ? 'animate-klip-ae-crimson-split text-red-600 font-bold'
                      : 'animate-klip-ae-crimson-split ae-crimson-accent'
                    : lightBoxCap
                    ? 'animate-klip-ae-word-blur text-slate-950'
                    : 'animate-klip-ae-word-blur ae-white-halo-text'
                }`
              : `inline-block opacity-0`;
          } else if (anim === 'ae-glow-drift') {
            wordClass =
              i <= activeWordIdx
                ? `inline-block transition-all duration-200 opacity-100 ${baseWordTone}`
                : `inline-block opacity-45 transition-opacity duration-200 ${baseWordTone}`;
          } else if (anim === 'word-pop') {
            wordClass = isSpeakingNow
              ? `inline-block origin-center px-[1px] scale-[1.14] ${isSpeedViral ? speedColor : highlightClass} transition-transform duration-75`
              : `inline-block origin-center px-[1px] scale-100 ${baseWordTone} transition-transform duration-75`;
          } else if (anim === 'word-pill') {
            wordClass = isSpeakingNow
              ? `inline-block origin-center animate-klip-pill ${pillActiveClass}`
              : `inline-block origin-center px-[2px] ${baseWordTone}`;
          } else if (anim === 'zoom-slam' || anim === 'blur-slam') {
            wordClass = `inline-block origin-center ${
              isSpeakingNow
                ? `scale-[1.1] ${isSpeedViral ? speedColor : highlightClass}`
                : baseWordTone
            } transition-transform duration-75`;
          } else if (anim === 'bounce') {
            wordClass = isSpeakingNow
              ? `inline-block origin-center scale-[1.09] ${isSpeedViral ? speedColor : highlightClass} transition-transform duration-75`
              : baseWordTone;
          } else if (anim === 'karaoke') {
            wordClass =
              i <= activeWordIdx
                ? `inline-block ${isSpeedViral ? speedColor : highlightClass} ${i === activeWordIdx ? 'scale-[1.05]' : ''} transition-all duration-75`
                : 'opacity-75';
          } else if (anim === 'focus-blur') {
            wordClass =
              i <= activeWordIdx
                ? `inline-block blur-0 opacity-100 ${
                    i === activeWordIdx
                      ? `animate-klip-focus-blur ${isSpeedViral ? speedColor : highlightClass}`
                      : baseWordTone
                  }`
                : 'inline-block blur-[3px] opacity-40';
          } else if (anim === 'glow-sweep') {
            wordClass =
              i <= activeWordIdx
                ? `inline-block ${isSpeedViral ? speedColor : highlightClass} ${glowShadowClass} ${
                    i === activeWordIdx ? 'animate-klip-glow-pulse' : ''
                  }`
                : `opacity-80 ${baseWordTone}`;
          } else if (anim === 'fade-in') {
            wordClass =
              i <= activeWordIdx
                ? `inline-block opacity-100 transition-opacity duration-200 ${baseWordTone}`
                : `inline-block opacity-40 transition-opacity duration-200 ${baseWordTone}`;
          } else if (anim === 'flip-in') {
            wordClass =
              i <= activeWordIdx
                ? `inline-block animate-klip-flip-in ${
                    i === activeWordIdx || isEmph ? (isSpeedViral ? speedColor : highlightClass) : speedColor
                  }`
                : 'inline-block opacity-15';
          } else if (anim === 'slide-up') {
            wordClass =
              i <= activeWordIdx
                ? `inline-block ${isEmph || i === activeWordIdx ? (isSpeedViral ? speedColor : highlightClass) : speedColor}`
                : 'opacity-80';
          } else if (anim === 'pop') {
            wordClass = isSpeakingNow
              ? `inline-block ${isSpeedViral ? speedColor : isEmph ? highlightClass : ''}`
              : baseWordTone;
          } else if (anim === 'glow') {
            wordClass = `inline-block ${isSpeedViral ? speedColor : baseWordTone} ${glowShadowClass}`;
          } else if (anim === 'typewriter') {
            const visible = i <= activeWordIdx;
            wordClass = `${visible ? 'opacity-100' : 'opacity-0'} ${
              visible && (isEmph || i === activeWordIdx || isSpeedViral)
                ? isSpeedViral
                  ? speedColor
                  : highlightClass
                : ''
            } ${visible && i === activeWordIdx ? 'inline-block animate-klip-word-pop' : ''}`;
          }

          const overrideHex = autoEditFrame.captionHighlightColor;
          const wordInlineStyle =
            overrideHex && (isEmph || isSpeakingNow) ? { color: overrideHex } : undefined;

          return (
            <React.Fragment key={i}>
              <span className={wordClass || undefined} style={wordInlineStyle}>
                {renderedWord}
              </span>
              {i < words.length - 1 ? ' ' : ''}
            </React.Fragment>
          );
        })}
      </div>
    );
  };

  const startPct = (clip.startTime / Math.max(0.1, project.duration)) * 100;
  const endPct = (clip.endTime / Math.max(0.1, project.duration)) * 100;
  const playheadPct = (liveTime / Math.max(0.1, project.duration)) * 100;
  const relCurrent = Math.max(0, liveTime - clip.startTime);

  const pulseTimes = useMemo(() => {
    const times: number[] = [];
    for (const b of clip.captions) {
      if (!b.emphasisWord) continue;
      const rel = b.start - clip.startTime;
      if (rel >= 0.3 && rel <= clipDuration - 0.5) {
        if (times.length === 0 || rel - times[times.length - 1] >= 2.2) {
          times.push(rel);
        }
      }
      if (times.length >= 6) break;
    }
    if (times.length === 0 && clipDuration >= 2.5) {
      for (let t = 1.2; t < clipDuration - 0.6 && times.length < 5; t += 4.2) {
        times.push(t);
      }
    }
    return times;
  }, [clip.captions, clip.startTime, clipDuration]);

  const activePulseIdx = useMemo(() => {
    if (!clip.beatPulse && !clip.impactShake && !clip.impactFlash) return -1;
    return pulseTimes.findIndex((pt) => relCurrent >= pt && relCurrent <= pt + 0.24);
  }, [clip.beatPulse, clip.impactShake, clip.impactFlash, pulseTimes, relCurrent]);

  const activeCueFlash = useMemo(() => {
    if (clip.sfxEnabled === false || !Array.isArray(clip.sfxCues)) return null;
    return (
      clip.sfxCues.find(
        (c) =>
          (c.flashColor === 'green' || c.flashColor === 'red') &&
          liveTime >= c.time - 0.02 &&
          liveTime <= c.time + 0.28
      ) || null
    );
  }, [clip.sfxEnabled, clip.sfxCues, liveTime]);

  const isEndingFxActive =
    Boolean(clip.endingEffect && clip.endingEffect !== 'none') &&
    clipDuration >= 2.2 &&
    relCurrent >= clipDuration - 1.8;

  const sharpVal = Math.max(0, Math.min(100, Number(clip.sharpness ?? 0)));

  const ccB = 1 + (Number(clip.ccBrightness ?? 0) / 100);
  const ccC = 1 + (Number(clip.ccContrast ?? 0) / 100);
  const ccS = Math.max(0, 1 + (Number(clip.ccSaturation ?? 0) / 100));
  const hasCcSliders =
    Boolean(clip.ccBrightness) || Boolean(clip.ccContrast) || Boolean(clip.ccSaturation);

  const presetFilterCss =
    clip.colorGrade === 'speed-crisp'
      ? 'contrast(1.2) saturate(1.32) brightness(1.02)'
      : clip.colorGrade === 'viral-hdr'
      ? 'contrast(1.1) saturate(1.35) brightness(1.02)'
      : clip.colorGrade === 'crisp-punch'
      ? 'contrast(1.18) saturate(1.24) brightness(1.01)'
      : clip.colorGrade === 'cinematic'
      ? 'contrast(1.14) saturate(0.88) brightness(0.98)'
      : clip.colorGrade === 'warm-glow'
      ? 'contrast(1.08) saturate(1.22) brightness(1.02) sepia(0.14)'
      : clip.colorGrade === 'cool-neon'
      ? 'contrast(1.15) saturate(1.28) hue-rotate(-8deg)'
      : clip.colorGrade === 'high-contrast'
      ? 'contrast(1.28) saturate(0.58) brightness(0.98)'
      : '';

  const ccAdjustCss = hasCcSliders
    ? `brightness(${ccB.toFixed(2)}) contrast(${ccC.toFixed(2)}) saturate(${ccS.toFixed(2)})`
    : '';
  // Use GPU-native contrast/clarity preview instead of SVG url() filter which blacks out hardware <video> in iframes; true FFmpeg unsharp runs on MP4 export.
  const sharpFilterCss =
    sharpVal > 0
      ? `contrast(${(1 + (sharpVal / 100) * 0.12).toFixed(2)}) saturate(${(1 + (sharpVal / 100) * 0.08).toFixed(2)})`
      : '';
  const hasFlashNow =
    !autoEditFrame.unchangedHold &&
    (Boolean(activeCueFlash) || Boolean(clip.impactFlash && activePulseIdx >= 0));
  const impactFlashCss = hasFlashNow ? 'blur(1.2px) brightness(1.18) saturate(1.24)' : '';
  const transitionBlurCss =
    autoEditFrame.transitionBlurPx > 0.05
      ? `blur(${autoEditFrame.transitionBlurPx.toFixed(1)}px)`
      : '';
  const combinedNormalFilter =
    [presetFilterCss, ccAdjustCss, sharpFilterCss, impactFlashCss, transitionBlurCss]
      .filter(Boolean)
      .join(' ') || 'none';

  const stageVideoFilter = isEndingFxActive
    ? 'saturate(0.18) contrast(1.22) brightness(0.82)'
    : combinedNormalFilter;

  const pulseScale =
    !autoEditFrame.unchangedHold && clip.beatPulse && activePulseIdx >= 0
      ? 1 + 0.08 * Math.max(0, 1 - Math.abs(relCurrent - (pulseTimes[activePulseIdx] + 0.1)) / 0.14)
      : 1;

  const combinedStageScale = autoEditFrame.unchangedHold
    ? 1
    : Number((pulseScale * autoEditFrame.stageZoom).toFixed(4));
  const stageTransformParts: string[] = [];
  if (Math.abs(autoEditFrame.transitionGlitchX) > 0.2) {
    stageTransformParts.push(`translateX(${autoEditFrame.transitionGlitchX.toFixed(1)}px)`);
  }
  if (combinedStageScale > 1.002) {
    stageTransformParts.push(`scale(${combinedStageScale})`);
  }
  const stageTransformOrigin = `${Math.round(autoEditFrame.stageFocusX * 100)}% ${Math.round(autoEditFrame.stageFocusY * 100)}%`;
  const stageShakeActive =
    !autoEditFrame.unchangedHold &&
    (Boolean(clip.impactShake && activePulseIdx >= 0) || autoEditFrame.shakeActive);

  const handlePrimaryLoadedMetadata = () => {
    const vid = videoRef.current;
    if (!vid) return;
    const initSeek = clip.startTime <= 0.01 && project.duration > 0.2 ? 0.02 : clip.startTime;
    if (Math.abs(vid.currentTime - initSeek) > 0.05) {
      vid.currentTime = initSeek;
    }
    if (bgVideoRef.current && Math.abs(bgVideoRef.current.currentTime - initSeek) > 0.08) {
      bgVideoRef.current.currentTime = initSeek;
    }
    if (bottomVideoRef.current) {
      const bt = computeBottomTargetTime(initSeek);
      if (Math.abs(bottomVideoRef.current.currentTime - bt) > 0.08) {
        bottomVideoRef.current.currentTime = bt;
      }
    }
    setLiveTime(clip.startTime);
    setVideoError(null);
    if (vid.readyState >= 2) {
      setVideoReady(true);
    }
  };

  return (
    <div className="relative flex flex-col items-center justify-between h-full space-y-4 sm:space-y-5">
      {isRegeneratingAi && (
        <div
          role="status"
          aria-live="polite"
          className="absolute inset-0 z-50 rounded-xl bg-black/85 backdrop-blur-md border border-white/20 flex flex-col items-center justify-center gap-4 px-6 text-center shadow-2xl"
        >
          <div className="relative flex items-center justify-center w-16 h-16">
            <span className="absolute inset-0 rounded-full border-4 border-white/20 border-t-white animate-spin" />
            <Sparkles className="w-6 h-6 text-white" aria-hidden="true" />
          </div>
          <div className="space-y-1.5 max-w-sm">
            <p className="text-base sm:text-lg font-display font-bold text-white">
              Regenerating All AI Effects...
            </p>
            <p className="text-xs text-zinc-300 leading-relaxed">
              Listening to audio, syncing word-by-word subtitles, writing white-label hook banner, and placing Auto SFX.
            </p>
          </div>
        </div>
      )}

      {/* Aspect-Ratio Preview Stage */}
      <div className="w-full flex-1 flex items-center justify-center min-h-[260px] sm:min-h-[340px]">
        <div
          ref={stageBoxRef}
          onClick={togglePlay}
          className={`relative ${stageBoxClass} rounded-xl overflow-hidden bg-black border border-zinc-300 shadow-md cursor-pointer select-none group`}
        >
          {/* Video Layer (Fill, Fit, or Top/Bottom Reaction Split) */}
          <div
            style={{
              filter: stageVideoFilter,
              transform: stageTransformParts.length > 0 ? stageTransformParts.join(' ') : undefined,
              transformOrigin: stageTransformOrigin,
            }}
            className={`absolute inset-0 transition-[filter] duration-150 ${
              stageShakeActive ? 'animate-klip-impact-shake' : ''
            }`}
          >
            {clip.cropMode === 'split' || effectiveCropMode === 'split' ? (
              <div className="relative w-full h-full flex flex-col">
                {/* Top Pane (Facecam / Primary Speaker) */}
                <div
                  className="relative w-full overflow-hidden bg-black transition-[height] duration-150"
                  style={{
                    height:
                      effectiveCropMode !== 'split'
                        ? '100%'
                        : `${Math.round(splitRatio * 100)}%`,
                  }}
                >
                  <video
                    ref={videoRef}
                    src={videoSrc}
                    muted={isMuted}
                    playsInline
                    preload="auto"
                    onLoadedMetadata={handlePrimaryLoadedMetadata}
                    onLoadedData={() => {
                      setVideoReady(true);
                      setVideoError(null);
                    }}
                    onCanPlay={() => {
                      setVideoReady(true);
                      setVideoError(null);
                    }}
                    onCanPlayThrough={() => {
                      setVideoReady(true);
                      setVideoError(null);
                    }}
                    onPlay={() => setIsPlaying(true)}
                    onPause={() => setIsPlaying(false)}
                    onPlaying={() => {
                      setIsPlaying(true);
                      setVideoReady(true);
                      setVideoError(null);
                    }}
                    onSeeked={() => {
                      if (videoRef.current && videoRef.current.readyState >= 2) {
                        setVideoReady(true);
                      }
                    }}
                    onError={handleVideoElementError}
                    onTimeUpdate={() => {
                      if (videoRef.current && videoRef.current.paused) {
                        setLiveTime(videoRef.current.currentTime);
                        onTimeUpdate(videoRef.current.currentTime);
                      }
                    }}
                    onEnded={() => setIsPlaying(false)}
                    style={
                      effectiveCropMode === 'split'
                        ? computeSplitVideoStyle(
                            project.width,
                            project.height,
                            stageAR / splitRatio,
                            autoEditFrame.topCrop
                          )
                        : {
                            width: '100%',
                            height: '100%',
                            objectFit: effectiveCropMode === 'fit' ? 'contain' : 'cover',
                            objectPosition: `${Math.round(autoEditFrame.stageFocusX * 100)}% ${Math.round(autoEditFrame.stageFocusY * 100)}%`,
                          }
                    }
                  />
                </div>

                {/* Bottom Pane (Gameplay / Main Action or 2nd Video) */}
                <div
                  className="relative w-full overflow-hidden bg-black transition-[height] duration-150"
                  style={{
                    height:
                      effectiveCropMode !== 'split'
                        ? '0%'
                        : `${100 - Math.round(splitRatio * 100)}%`,
                  }}
                >
                  <video
                    ref={bottomVideoRef}
                    src={secondaryProject ? mediaUrl(secondaryProject.sourceUrl) : videoSrc}
                    muted
                    playsInline
                    preload="auto"
                    aria-hidden="true"
                    onLoadedMetadata={() => {
                      if (bottomVideoRef.current) {
                        bottomVideoRef.current.currentTime = computeBottomTargetTime(clip.startTime);
                      }
                    }}
                    style={computeSplitVideoStyle(
                      secondaryProject ? secondaryProject.width : project.width,
                      secondaryProject ? secondaryProject.height : project.height,
                      stageAR / Math.max(0.2, 1 - splitRatio),
                      autoEditFrame.bottomCrop
                    )}
                  />
                </div>

                {/* Divider Line */}
                {effectiveCropMode === 'split' && clip.splitDivider !== false && (
                  <div
                    aria-hidden="true"
                    style={{ top: `${Math.round(splitRatio * 100)}%` }}
                    className="absolute inset-x-0 h-[3px] -translate-y-1/2 bg-[#090D11]/95 pointer-events-none z-10"
                  />
                )}
              </div>
            ) : (
              <>
                {effectiveCropMode === 'fit' && (
                  <video
                    ref={bgVideoRef}
                    src={videoSrc}
                    muted
                    playsInline
                    preload="metadata"
                    aria-hidden="true"
                    onLoadedMetadata={() => {
                      if (bgVideoRef.current) {
                        bgVideoRef.current.currentTime =
                          clip.startTime <= 0.01 && project.duration > 0.2 ? 0.02 : clip.startTime;
                      }
                    }}
                    className="absolute inset-0 w-full h-full object-cover scale-110 blur-2xl opacity-70 pointer-events-none"
                  />
                )}

                <video
                  ref={videoRef}
                  src={videoSrc}
                  muted={isMuted}
                  playsInline
                  preload="auto"
                  onLoadedMetadata={handlePrimaryLoadedMetadata}
                  onLoadedData={() => {
                    setVideoReady(true);
                    setVideoError(null);
                  }}
                  onCanPlay={() => {
                    setVideoReady(true);
                    setVideoError(null);
                  }}
                  onCanPlayThrough={() => {
                    setVideoReady(true);
                    setVideoError(null);
                  }}
                  onPlay={() => setIsPlaying(true)}
                  onPause={() => setIsPlaying(false)}
                  onPlaying={() => {
                    setIsPlaying(true);
                    setVideoReady(true);
                    setVideoError(null);
                  }}
                  onSeeked={() => {
                    if (videoRef.current && videoRef.current.readyState >= 2) {
                      setVideoReady(true);
                    }
                  }}
                  onError={handleVideoElementError}
                  onTimeUpdate={() => {
                    if (videoRef.current && videoRef.current.paused) {
                      setLiveTime(videoRef.current.currentTime);
                      onTimeUpdate(videoRef.current.currentTime);
                    }
                  }}
                  onEnded={() => setIsPlaying(false)}
                  style={
                    effectiveCropMode === 'fill'
                      ? {
                          objectPosition: `${Math.round(autoEditFrame.stageFocusX * 100)}% ${Math.round(autoEditFrame.stageFocusY * 100)}%`,
                        }
                      : undefined
                  }
                  className={`relative z-10 w-full h-full ${
                    effectiveCropMode === 'fill' ? 'object-cover' : 'object-contain'
                  }`}
                />
              </>
            )}
          </div>

          {!videoReady && !videoError && (
            <div className="absolute inset-0 z-12 flex flex-col items-center justify-center gap-2 bg-black/65 pointer-events-none">
              <span className="w-7 h-7 rounded-full border-2 border-white/25 border-t-white animate-spin" />
              <span className="text-[11px] font-medium text-zinc-200">Loading video preview...</span>
            </div>
          )}

          {videoError && (
            <div
              onClick={(e) => e.stopPropagation()}
              className="absolute inset-0 z-40 flex flex-col items-center justify-center gap-2.5 bg-black/90 px-4 text-center"
            >
              <p className="text-xs font-semibold text-red-200">{videoError}</p>
              <button
                type="button"
                onClick={() => {
                  setVideoError(null);
                  setVideoReady(false);
                  recoveryStageRef.current = 'direct';
                  recoveringRef.current = false;
                  setPreviewFallbackUrl(null);
                  setBlobFallbackUrl((prev) => {
                    if (prev) URL.revokeObjectURL(prev);
                    return null;
                  });
                  setVideoRetryNonce((n) => n + 1);
                }}
                className="px-3 py-1.5 rounded-lg bg-white hover:bg-zinc-200 text-zinc-950 text-xs font-semibold cursor-pointer"
              >
                Reload Preview
              </button>
            </div>
          )}

          {/* Cue-Synced Green / Red Flash Overlay (Ding = Green, Boom/Crack/Core = Red) */}
          {!autoEditFrame.unchangedHold && activeCueFlash && !isEndingFxActive && (
            <div
              key={`cue_flash_${activeCueFlash.id}_${activeCueFlash.flashColor}`}
              aria-hidden="true"
              style={{
                background:
                  activeCueFlash.flashColor === 'green'
                    ? 'radial-gradient(circle at 50% 45%, rgba(74,222,128,0.62) 0%, rgba(34,197,94,0.36) 58%, rgba(22,163,74,0.20) 100%)'
                    : 'radial-gradient(circle at 50% 45%, rgba(248,113,113,0.64) 0%, rgba(239,68,68,0.38) 58%, rgba(185,28,28,0.22) 100%)',
              }}
              className="absolute inset-0 z-15 pointer-events-none mix-blend-screen animate-klip-rage-flash"
            />
          )}

          {/* AI Auto-Edit Transition Flash Overlay */}
          {!autoEditFrame.unchangedHold &&
            !activeCueFlash &&
            autoEditFrame.transitionFlashColor &&
            autoEditFrame.transitionFlashAlpha > 0.02 &&
            !isEndingFxActive && (
              <div
                aria-hidden="true"
                style={{
                  opacity: autoEditFrame.transitionFlashAlpha,
                  background:
                    autoEditFrame.transitionFlashColor === 'green'
                      ? 'radial-gradient(circle at 50% 45%, rgba(74,222,128,0.68) 0%, rgba(34,197,94,0.35) 60%, transparent 100%)'
                      : autoEditFrame.transitionFlashColor === 'red'
                      ? 'radial-gradient(circle at 50% 45%, rgba(248,113,113,0.72) 0%, rgba(239,68,68,0.38) 60%, transparent 100%)'
                      : 'radial-gradient(circle at 50% 45%, rgba(255,224,115,0.66) 0%, rgba(249,115,22,0.32) 60%, transparent 100%)',
                }}
                className="absolute inset-0 z-15 pointer-events-none mix-blend-screen"
              />
            )}

          {/* AI Auto-Edit Black Transition Fade Overlay */}
          {autoEditFrame.transitionFadeOpacity > 0.02 && (
            <div
              aria-hidden="true"
              style={{ opacity: autoEditFrame.transitionFadeOpacity }}
              className="absolute inset-0 z-16 bg-black pointer-events-none"
            />
          )}

          {/* Rage / Impact Flash Overlay (Auto Gold+Crimson, Green, or Red Pulse on Beats) */}
          {!autoEditFrame.unchangedHold &&
            !activeCueFlash &&
            !autoEditFrame.transitionFlashColor &&
            clip.impactFlash &&
            activePulseIdx >= 0 &&
            !isEndingFxActive && (
            <div
              key={`flash_${activePulseIdx}_${clip.impactFlashMode || 'auto'}`}
              aria-hidden="true"
              style={{
                background:
                  clip.impactFlashMode === 'green'
                    ? 'radial-gradient(circle at 50% 42%, rgba(74,222,128,0.56) 0%, rgba(34,197,94,0.32) 55%, rgba(22,163,74,0.16) 90%)'
                    : clip.impactFlashMode === 'red' || activePulseIdx % 2 !== 0
                    ? 'radial-gradient(circle at 50% 42%, rgba(248,113,113,0.58) 0%, rgba(239,68,68,0.34) 55%, rgba(185,28,28,0.18) 90%)'
                    : 'radial-gradient(circle at 50% 42%, rgba(255,212,71,0.44) 0%, rgba(249,115,22,0.22) 55%, transparent 86%)',
              }}
              className="absolute inset-0 z-15 pointer-events-none mix-blend-screen animate-klip-rage-flash"
            />
          )}

          {/* Ending tint wash + vignette + center flare (when busted/wasted/tbc active in final 1.8s) */}
          {isEndingFxActive && (
            <div
              aria-hidden="true"
              style={
                clip.endingEffect === 'wasted'
                  ? {
                      background:
                        'radial-gradient(circle at 50% 50%, rgba(239,68,68,0.16) 0%, rgba(42,8,8,0.52) 85%)',
                    }
                  : {
                      background:
                        'radial-gradient(circle at 50% 44%, rgba(251,191,36,0.22) 0%, rgba(10,42,51,0.45) 42%, rgba(4,16,24,0.68) 95%)',
                    }
              }
              className="absolute inset-0 z-15 pointer-events-none"
            />
          )}

          {/* Cinematic Neon Dual-Line Smoky Orange/Red Atmosphere + Floating Ember Particles */}
          {clip.captionAnimation === 'cinematic-neon' &&
            (clip.captionStyle !== 'none' || clip.captions.length > 0) &&
            (() => {
              const cnCfg = resolveNeonOutlineConfig(clip.neonOutlineConfig, 'cinematic-neon');
              if (!cnCfg.cinematicBackdrop) return null;
              const bInt = Math.max(0.2, Math.min(1.0, cnCfg.backdropIntensity));
              const embers = [
                { left: '12%', bottom: '14%', size: 3, delay: '0s', dur: '4.1s', color: '#fb923c' },
                { left: '22%', bottom: '28%', size: 2.5, delay: '1.1s', dur: '3.6s', color: '#f97316' },
                { left: '34%', bottom: '18%', size: 3.5, delay: '0.5s', dur: '4.8s', color: '#ef4444' },
                { left: '46%', bottom: '24%', size: 2, delay: '1.9s', dur: '3.9s', color: '#fdba74' },
                { left: '58%', bottom: '12%', size: 3, delay: '0.8s', dur: '4.4s', color: '#f97316' },
                { left: '68%', bottom: '32%', size: 2.5, delay: '2.2s', dur: '3.7s', color: '#fb923c' },
                { left: '79%', bottom: '20%', size: 3.5, delay: '0.3s', dur: '4.6s', color: '#dc2626' },
                { left: '88%', bottom: '16%', size: 2, delay: '1.5s', dur: '4.0s', color: '#fed7aa' },
                { left: '18%', bottom: '58%', size: 2.5, delay: '2.5s', dur: '4.3s', color: '#f97316' },
                { left: '42%', bottom: '62%', size: 3, delay: '1.3s', dur: '4.7s', color: '#ef4444' },
                { left: '72%', bottom: '54%', size: 2.5, delay: '0.7s', dur: '3.8s', color: '#fb923c' },
                { left: '84%', bottom: '64%', size: 3, delay: '2.0s', dur: '4.5s', color: '#fdba74' },
              ];
              return (
                <div
                  aria-hidden="true"
                  className="absolute inset-0 z-17 pointer-events-none overflow-hidden"
                >
                  {/* Dark cinematic vignette + warm orange/crimson smoky backdrop */}
                  <div
                    style={{
                      opacity: bInt,
                      background:
                        'radial-gradient(ellipse at 50% 50%, rgba(16,6,4,0.38) 0%, rgba(12,4,3,0.68) 58%, rgba(4,2,2,0.88) 100%)',
                    }}
                    className="absolute inset-0"
                  />
                  <div
                    style={{
                      opacity: bInt * 0.85,
                      background:
                        'radial-gradient(circle at 24% 68%, rgba(234,88,12,0.28) 0%, rgba(185,28,28,0.16) 38%, transparent 72%), radial-gradient(circle at 76% 34%, rgba(220,38,38,0.24) 0%, rgba(249,115,22,0.14) 36%, transparent 70%)',
                    }}
                    className="absolute -inset-4 animate-klip-smoke-drift"
                  />
                  {/* Floating ember particles */}
                  {embers.map((em, idx) => (
                    <span
                      key={idx}
                      style={{
                        left: em.left,
                        bottom: em.bottom,
                        width: `${em.size}px`,
                        height: `${em.size}px`,
                        backgroundColor: em.color,
                        boxShadow: `0 0 ${em.size * 3}px ${em.color}`,
                        animationDelay: em.delay,
                        animationDuration: em.dur,
                      }}
                      className="absolute rounded-full animate-klip-ember-float opacity-0"
                    />
                  ))}
                </div>
              );
            })()}

          {/* Top Static Hook Banner (Gaming Mode) */}
          {(() => {
            const ghb = resolveGamingHookBannerConfig(clip.gamingHookBanner);
            if (!ghb.enabled || !ghb.text.trim()) return null;
            const clipDur = Math.max(0.2, clip.endTime - clip.startTime);
            const relTime = Math.max(0, liveTime - clip.startTime);
            const { start, end } = getGamingHookBannerWindow(ghb, clipDur);
            if (relTime < start || relTime > end) return null;

            const metrics = computeGamingHookBannerMetrics({
              width: stageSize.width,
              height: stageSize.height,
              cfg: ghb,
            });
            if (metrics.lines.length === 0) return null;

            const fontWeightNum =
              ghb.fontWeight === 'extrabold' ? 800 : ghb.fontWeight === 'bold' ? 700 : 600;
            const justifyClass =
              ghb.textAlign === 'left'
                ? 'items-start text-left'
                : ghb.textAlign === 'right'
                ? 'items-end text-right'
                : 'items-center text-center';

            return (
              <div
                aria-hidden="true"
                style={{
                  left: `${metrics.bannerX}px`,
                  top: `${metrics.bannerY}px`,
                  width: `${metrics.bannerW}px`,
                  height: `${metrics.bannerH}px`,
                  backgroundColor: ghb.backgroundColor,
                  paddingLeft: `${metrics.padX}px`,
                  paddingRight: `${metrics.padX}px`,
                }}
                className={`absolute z-30 pointer-events-none select-none flex flex-col justify-center overflow-hidden ${justifyClass}`}
              >
                {metrics.lines.map((line, li) => (
                  <span
                    key={li}
                    style={{
                      fontFamily: `"${ghb.fontFamily}", sans-serif`,
                      fontWeight: fontWeightNum,
                      fontSize: `${metrics.fontPx}px`,
                      lineHeight: ghb.lineSpacing,
                      letterSpacing: `${ghb.letterSpacing}em`,
                      marginRight:
                        ghb.textAlign === 'center' && metrics.letterSpacingPx > 0
                          ? `-${metrics.letterSpacingPx}px`
                          : undefined,
                      color: ghb.textColor,
                      fontSynthesis: 'none',
                    }}
                    className="block whitespace-nowrap"
                  >
                    {line}
                  </span>
                ))}
              </div>
            );
          })()}

          {/* Pinned Tag (e.g. GTA 6 / Topic Label) */}
          {clip.pinnedTag && clip.pinnedTag.trim() && (
            <div className="absolute inset-x-0 bottom-[5%] z-20 flex justify-center pointer-events-none px-3">
              <span className="font-display font-bold text-sm sm:text-base tracking-wide text-fuchsia-400 uppercase [text-shadow:0_2px_0_#090D11,0_-1px_0_#090D11,2px_0_0_#090D11,-2px_0_0_#090D11,0_4px_10px_rgba(0,0,0,0.9)]">
                {clip.pinnedTag.trim()}
              </span>
            </div>
          )}

          {/* Watermark / Brand Logo Overlay */}
          {clip.watermark?.enabled &&
            ((clip.watermark.type === 'image' && clip.watermark.imageDataUrl) ||
              (clip.watermark.type === 'text' && clip.watermark.text?.trim())) && (() => {
              const wm = clip.watermark!;
              const posClass =
                wm.position === 'top-left'
                  ? 'top-[4.5%] left-[4.5%]'
                  : wm.position === 'top-right'
                  ? 'top-[4.5%] right-[4.5%]'
                  : wm.position === 'bottom-left'
                  ? 'bottom-[4.5%] left-[4.5%]'
                  : wm.position === 'center'
                  ? 'top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2'
                  : 'bottom-[4.5%] right-[4.5%]';
              const wmOpacity = Math.max(0.1, Math.min(1, wm.opacity ?? 0.75));
              const wmScale = Math.max(0.5, Math.min(2, wm.scale ?? 1));
              return (
                <div
                  aria-hidden="true"
                  style={{
                    opacity: wmOpacity,
                    ...(wm.type === 'image'
                      ? { width: `${Math.min(72, Math.max(8, 18 * wmScale))}%` }
                      : {}),
                  }}
                  className={`absolute z-20 pointer-events-none select-none ${posClass}`}
                >
                  {wm.type === 'image' && wm.imageDataUrl ? (
                    <img
                      src={wm.imageDataUrl}
                      alt=""
                      className="w-full h-auto object-contain drop-shadow-[0_2px_6px_rgba(0,0,0,0.45)]"
                    />
                  ) : (
                    <span
                      style={{ fontSize: `${Math.round(13 * wmScale)}px` }}
                      className="font-display font-bold tracking-tight text-white whitespace-nowrap [text-shadow:0_1px_4px_rgba(0,0,0,0.9),0_0_2px_rgba(0,0,0,0.95)]"
                    >
                      {wm.text?.trim()}
                    </span>
                  )}
                </div>
              );
            })()}

          {/* Viral Ending Stamp + Emoji */}
          {isEndingFxActive && clip.endingEffect && clip.endingEffect !== 'none' && (
            <div className="absolute inset-0 z-25 flex flex-col items-center justify-center gap-2 pointer-events-none px-4 pt-12">
              {clip.endingEmoji && clip.endingEmoji.trim() && (
                <span className="text-4xl sm:text-5xl animate-klip-bounce drop-shadow-lg">
                  {clip.endingEmoji.trim()}
                </span>
              )}
              <span
                className={`font-serif font-bold tracking-tight animate-klip-ending-stamp drop-shadow-[0_4px_12px_rgba(0,0,0,0.95)] ${
                  clip.endingEffect === 'wasted'
                    ? 'text-3xl sm:text-4xl text-red-400 lowercase [text-shadow:0_3px_0_#090D11,0_-2px_0_#090D11,3px_0_0_#090D11,-3px_0_0_#090D11]'
                    : clip.endingEffect === 'tbc'
                    ? 'text-lg sm:text-xl text-amber-300 uppercase tracking-widest bg-black/75 px-3 py-1 rounded'
                    : 'text-3xl sm:text-4xl text-slate-100 lowercase [text-shadow:0_3px_0_#090D11,0_-2px_0_#090D11,3px_0_0_#090D11,-3px_0_0_#090D11]'
                }`}
              >
                {clip.endingEffect === 'wasted'
                  ? 'wasted'
                  : clip.endingEffect === 'tbc'
                  ? 'TO BE CONTINUED'
                  : 'busted'}
              </span>
            </div>
          )}

          {/* AI On-Screen Text Overlay */}
          {(() => {
            if (!clip.onScreenTextEnabled || !clip.onScreenTexts?.length) return null;
            const activeItems = clip.onScreenTexts.filter(
              (item) => item.text.trim() && liveTime >= item.start && liveTime <= item.end
            );
            if (activeItems.length === 0) return null;

            const osPos = clip.onScreenTextPosition || 'top';
            const defaultOsY =
              osPos === 'upper-middle' ? 25 : osPos === 'lower-middle' ? 72 : 12;
            const osX =
              osDragPos?.x ??
              (typeof clip.onScreenTextX === 'number'
                ? Math.max(8, Math.min(92, clip.onScreenTextX))
                : 50);
            const osY =
              osDragPos?.y ??
              (typeof clip.onScreenTextY === 'number'
                ? Math.max(5, Math.min(90, clip.onScreenTextY))
                : defaultOsY);

            const osStyle = normalizeAeStyle(clip.onScreenTextStyle || 'white-box');
            const isOsAeStyle = isAeGlowPreset(osStyle);
            const osAeGlowClass = getAeGlowClass(osStyle);
            const osFallbackGlow = isOsAeStyle || osStyle === 'white-box' || osStyle === 'lime-box' ? '' : 'ae-white-halo-text';
            const osBoxClass =
              osStyle === 'white-box'
                ? 'bg-white text-black px-3.5 py-1.5 rounded-lg shadow-xl border border-slate-200/80 font-display font-bold tracking-tight'
                : isOsAeStyle
                ? `${osAeGlowClass} font-sans font-semibold tracking-tight px-2.5 py-1`
                : osStyle === 'bold-white'
                ? 'text-white font-display font-bold tracking-tight [text-shadow:0_2px_10px_rgba(0,0,0,0.95),0_0_4px_rgba(0,0,0,1)]'
                : osStyle === 'lime-box'
                ? 'bg-lime-400 text-[#090D08] px-3 py-1.5 rounded-lg shadow-xl font-display font-bold tracking-tight'
                : osStyle === 'minimal'
                ? 'bg-slate-900/75 text-slate-50 px-3 py-1 rounded-md border border-white/15 font-medium tracking-normal backdrop-blur-sm'
                : 'bg-[#090D11]/85 text-white px-3.5 py-1.5 rounded-lg border border-white/15 shadow-xl font-display font-bold tracking-tight';

            const osAnim = normalizeAeAnim(clip.onScreenTextAnimation || 'none');
            const osAnimClass =
              osAnim === 'pop'
                ? 'animate-klip-word-pop'
                : osAnim === 'zoom-slam'
                ? 'animate-klip-zoom-slam'
                : osAnim === 'glow'
                ? 'animate-klip-glow-pulse'
                : osAnim === 'ae-glow-drift'
                ? `animate-klip-ae-glow-drift ${osFallbackGlow}`
                : osAnim === 'fade-in'
                ? 'animate-klip-fade-in'
                : osAnim === 'slide-up'
                ? 'animate-klip-slide-up'
                : '';

            const handleOsPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
              e.stopPropagation();
              const stageEl = stageBoxRef.current;
              if (!stageEl) return;
              const startClientX = e.clientX;
              const startClientY = e.clientY;
              osDidDragRef.current = false;
              let latestX = osX;
              let latestY = osY;

              const onMove = (ev: PointerEvent) => {
                const dist = Math.hypot(ev.clientX - startClientX, ev.clientY - startClientY);
                if (dist > 3) osDidDragRef.current = true;
                const rect = stageEl.getBoundingClientRect();
                if (rect.width <= 0 || rect.height <= 0) return;
                latestX = Math.round(
                  Math.max(10, Math.min(90, ((ev.clientX - rect.left) / rect.width) * 100))
                );
                latestY = Math.round(
                  Math.max(5, Math.min(90, ((ev.clientY - rect.top) / rect.height) * 100))
                );
                setOsDragPos({ x: latestX, y: latestY });
              };

              const onUp = () => {
                window.removeEventListener('pointermove', onMove);
                window.removeEventListener('pointerup', onUp);
                setOsDragPos(null);
                if (osDidDragRef.current) {
                  onUpdateClip({
                    onScreenTextX: latestX,
                    onScreenTextY: latestY,
                  });
                }
              };

              window.addEventListener('pointermove', onMove);
              window.addEventListener('pointerup', onUp);
            };

            return (
              <div
                style={{
                  left: `${osX}%`,
                  top: `${osY}%`,
                  transform: 'translate(-50%, -50%)',
                  width: '90%',
                }}
                onPointerDown={handleOsPointerDown}
                onClick={(e) => {
                  e.stopPropagation();
                  if (!osDidDragRef.current) {
                    togglePlay();
                  }
                }}
                title="Drag to adjust on-screen text position"
                className={`absolute z-22 flex flex-col items-center gap-1.5 touch-none cursor-grab active:cursor-grabbing ${
                  osDragPos ? 'ring-1 ring-white/80 rounded-lg py-0.5' : ''
                }`}
              >
                {activeItems.map((item) => {
                  let displayText: React.ReactNode = item.text;
                  if (osAnim === 'typewriter') {
                    const tokens = item.text.trim().split(/\s+/).filter(Boolean);
                    const revealWindow = Math.min(1.5, Math.max(0.35, (item.end - item.start) * 0.45));
                    const progress = Math.min(1, Math.max(0, (liveTime - item.start) / revealWindow));
                    const visibleCount = Math.max(1, Math.ceil(progress * tokens.length));
                    displayText = tokens.map((w, wi) => (
                      <React.Fragment key={wi}>
                        <span className={wi < visibleCount ? 'opacity-100' : 'opacity-0'}>{w}</span>
                        {wi < tokens.length - 1 ? ' ' : ''}
                      </React.Fragment>
                    ));
                  } else if (osAnim === 'ae-word-blur') {
                    const tokens = item.text.trim().split(/\s+/).filter(Boolean);
                    const revealWindow = Math.min(1.4, Math.max(0.35, (item.end - item.start) * 0.55));
                    const progress = Math.min(1, Math.max(0, (liveTime - item.start) / revealWindow));
                    const visibleCount = Math.max(1, Math.ceil(progress * tokens.length));
                    displayText = tokens.map((w, wi) => (
                      <React.Fragment key={wi}>
                        <span
                          className={
                            wi < visibleCount
                              ? 'inline-block animate-klip-ae-word-blur'
                              : 'inline-block opacity-0'
                          }
                        >
                          {w}
                        </span>
                        {wi < tokens.length - 1 ? ' ' : ''}
                      </React.Fragment>
                    ));
                  } else if (osAnim === 'ae-crimson-split') {
                    const tokens = item.text.trim().split(/\s+/).filter(Boolean);
                    const splitAt = Math.max(1, Math.ceil(tokens.length * 0.55));
                    const revealWindow = Math.min(1.4, Math.max(0.35, (item.end - item.start) * 0.55));
                    const progress = Math.min(1, Math.max(0, (liveTime - item.start) / revealWindow));
                    const visibleCount = Math.max(1, Math.ceil(progress * tokens.length));
                    const lightOsBox = osStyle === 'white-box' || osStyle === 'lime-box';
                    displayText = tokens.map((w, wi) => (
                      <React.Fragment key={wi}>
                        <span
                          className={
                            wi < visibleCount
                              ? wi >= splitAt
                                ? lightOsBox
                                  ? 'inline-block animate-klip-ae-crimson-split text-red-600'
                                  : 'inline-block animate-klip-ae-crimson-split ae-crimson-accent'
                                : lightOsBox
                                ? 'inline-block animate-klip-ae-word-blur'
                                : 'inline-block animate-klip-ae-word-blur ae-white-halo-text'
                              : 'inline-block opacity-0'
                          }
                        >
                          {w}
                        </span>
                        {wi < tokens.length - 1 ? ' ' : ''}
                      </React.Fragment>
                    ));
                  } else if (osAnim === 'ae-ember-type') {
                    displayText = renderStaggeredAeChars(
                      item.text,
                      osStyle === 'ae-ember-red'
                        ? 'animate-klip-ae-ember-red-type'
                        : 'animate-klip-ae-ember-type',
                      22
                    );
                  } else if (osStyle === 'ae-crimson-halo') {
                    const tokens = item.text.trim().split(/\s+/).filter(Boolean);
                    const splitAt = Math.max(1, Math.ceil(tokens.length * 0.55));
                    displayText = tokens.map((w, wi) => (
                      <React.Fragment key={wi}>
                        <span className={wi >= splitAt ? 'ae-crimson-accent' : undefined}>{w}</span>
                        {wi < tokens.length - 1 ? ' ' : ''}
                      </React.Fragment>
                    ));
                  }

                  return (
                    <div
                      key={`${item.id}_${osAnim}`}
                      className={`inline-block max-w-full text-center text-sm sm:text-base leading-snug ${osAnimClass} ${osBoxClass}`}
                    >
                      {displayText}
                    </div>
                  );
                })}
              </div>
            );
          })()}

          {/* Kinetic Caption Overlay */}
          {activeCaption && (
            <div
              style={{
                ...(captionPosStyle || {}),
                ...(autoEditFrame.captionScaleBoost > 1.01
                  ? {
                      transform: `${captionPosStyle?.transform ? `${captionPosStyle.transform} ` : ''}scale(${autoEditFrame.captionScaleBoost.toFixed(2)})`,
                    }
                  : {}),
              }}
              className={`absolute inset-x-0 z-20 px-3 flex justify-center pointer-events-none transition-transform duration-100 ${captionPosClass}`}
            >
              {renderStyledCaption(activeCaption)}
            </div>
          )}

          {/* TikTok / Reels / Shorts Safe Zone Guides (preview only) */}
          {showSafeZone && (
            <div className="absolute inset-0 z-25 pointer-events-none">
              <div className="absolute inset-x-3 top-[10%] bottom-[22%] border border-dashed border-lime-400/50 rounded-md" />
              <div className="absolute right-2.5 bottom-[24%] w-7 h-28 border border-dashed border-sky-400/50 rounded" />
              <span className="absolute top-2 left-3 text-[10px] font-mono text-lime-300/80 bg-black/60 px-1.5 py-0.5 rounded">
                Safe Zone
              </span>
            </div>
          )}

          {/* Subtle Play Icon Indicator on Pause */}
          {!isPlaying && (
            <div className="absolute inset-0 z-30 flex items-center justify-center bg-black/20 opacity-0 group-hover:opacity-100 transition-opacity">
              <span className="w-12 h-12 rounded-full bg-black/75 border border-white/20 flex items-center justify-center text-white">
                <Play className="w-5 h-5 ml-0.5" aria-hidden="true" />
              </span>
            </div>
          )}
        </div>
      </div>

      {/* Transport + Precision Trim Scrubber */}
      <div className="w-full space-y-3 rounded-xl border border-zinc-200 bg-white p-3 sm:p-4">
        {/* Transport Row */}
        <div className="flex flex-col sm:flex-row sm:flex-wrap sm:items-center justify-between gap-2.5 sm:gap-3">
          <div className="flex flex-wrap items-center gap-1.5 sm:gap-2">
            <button
              type="button"
              onClick={togglePlay}
              aria-label={isPlaying ? 'Pause clip' : 'Play clip'}
              className="w-10 h-10 sm:w-9 sm:h-9 rounded-lg bg-zinc-950 hover:bg-zinc-800 text-white flex items-center justify-center transition-colors cursor-pointer shrink-0"
            >
              {isPlaying ? <Pause className="w-4 h-4" /> : <Play className="w-4 h-4 ml-0.5" />}
            </button>
            <button
              type="button"
              onClick={() => seekTo(Math.max(clip.startTime, liveTime - 5))}
              title="Back 5 seconds"
              className="px-2.5 py-2 min-h-[40px] sm:min-h-0 rounded-lg bg-white border border-zinc-200 hover:bg-zinc-100 text-zinc-800 text-xs font-mono flex items-center gap-1 transition-colors cursor-pointer"
            >
              <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
              <span>5s</span>
            </button>
            <button
              type="button"
              onClick={() => seekTo(Math.min(clip.endTime, liveTime + 5))}
              title="Forward 5 seconds"
              className="px-2.5 py-2 min-h-[40px] sm:min-h-0 rounded-lg bg-white border border-zinc-200 hover:bg-zinc-100 text-zinc-800 text-xs font-mono flex items-center gap-1 transition-colors cursor-pointer"
            >
              <span>5s</span>
              <RotateCw className="w-3.5 h-3.5" aria-hidden="true" />
            </button>
            <button
              type="button"
              aria-label={isMuted ? 'Unmute audio' : 'Mute audio'}
              onClick={() => setIsMuted(!isMuted)}
              className="p-2 min-h-[40px] min-w-[40px] sm:min-h-0 sm:min-w-0 rounded-lg bg-white border border-zinc-200 hover:bg-zinc-100 text-zinc-800 transition-colors cursor-pointer flex items-center justify-center"
            >
              {isMuted ? <VolumeX className="w-4 h-4" /> : <Volume2 className="w-4 h-4" />}
            </button>
            <button
              type="button"
              onClick={() => setLoopClip(!loopClip)}
              aria-pressed={loopClip}
              className={`px-2.5 py-2 min-h-[40px] sm:min-h-0 rounded-lg text-xs font-medium inline-flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap border ${
                loopClip
                  ? 'bg-zinc-950 text-white border-zinc-950 font-semibold'
                  : 'bg-white text-zinc-600 border-zinc-200 hover:text-zinc-950 hover:bg-zinc-100'
              }`}
            >
              <Repeat className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Loop</span>
            </button>
            <button
              type="button"
              onClick={() => {
                const speeds: Array<1 | 1.25 | 1.5 | 2> = [1, 1.25, 1.5, 2];
                const next = speeds[(speeds.indexOf(playbackRate) + 1) % speeds.length];
                setPlaybackRate(next);
              }}
              title="Cycle playback speed"
              className="px-2.5 py-2 min-h-[40px] sm:min-h-0 rounded-lg bg-white border border-zinc-200 hover:bg-zinc-100 text-zinc-900 text-xs font-mono tabular-nums transition-colors cursor-pointer whitespace-nowrap"
            >
              {playbackRate}x
            </button>
            <button
              type="button"
              onClick={() => setShowSafeZone(!showSafeZone)}
              aria-pressed={showSafeZone}
              title="Toggle Shorts/Reels safe zone guide"
              className={`px-2.5 py-2 min-h-[40px] sm:min-h-0 rounded-lg text-xs font-medium inline-flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap border ${
                showSafeZone
                  ? 'bg-zinc-950 text-white border-zinc-950 font-semibold'
                  : 'bg-white text-zinc-600 border-zinc-200 hover:text-zinc-950 hover:bg-zinc-100'
              }`}
            >
              <Frame className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Safe Zone</span>
            </button>
          </div>

          <div className="text-xs font-mono tabular-nums text-zinc-600">
            <span className="text-zinc-950 font-semibold">{formatTimecode(relCurrent, true)}</span>
            <span className="text-zinc-400 mx-1.5">/</span>
            <span>{formatTimecode(clipDuration, true)}</span>
            <span className="text-zinc-500 ml-2.5">
              ({formatTimecode(clip.startTime)} – {formatTimecode(clip.endTime)})
            </span>
          </div>
        </div>

        {/* Filmstrip Range Scrubber */}
        <div
          ref={timelineRef}
          onPointerDown={(e) => {
            const rect = e.currentTarget.getBoundingClientRect();
            const ratio = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
            seekTo(ratio * project.duration);
            setDraggingHandle('playhead');
          }}
          className="relative h-14 sm:h-12 rounded-lg overflow-hidden border border-zinc-300 bg-black select-none touch-none cursor-pointer"
        >
          {/* 8 Filmstrip frames */}
          <div className="grid grid-cols-8 h-full w-full opacity-75 pointer-events-none">
            {Array.from({ length: project.thumbnailCount || 8 }).map((_, idx) => (
              <img
                key={idx}
                src={mediaUrl(`/api/videos/${project.id}/thumbnail/${idx}`)}
                alt=""
                referrerPolicy="no-referrer"
                className="w-full h-full object-cover"
                onError={(e) => {
                  (e.currentTarget as HTMLImageElement).style.opacity = '0';
                }}
              />
            ))}
          </div>

          {/* Dimmed Outside Left & Right */}
          <div
            className="absolute inset-y-0 left-0 bg-black/70 pointer-events-none"
            style={{ width: `${startPct}%` }}
          />
          <div
            className="absolute inset-y-0 right-0 bg-black/70 pointer-events-none"
            style={{ width: `${Math.max(0, 100 - endPct)}%` }}
          />

          {/* Active Clip Window */}
          <div
            className="absolute inset-y-0 border-y-2 border-white bg-white/15 pointer-events-none"
            style={{ left: `${startPct}%`, width: `${Math.max(0.5, endPct - startPct)}%` }}
          />

          {/* Left Trim Handle */}
          <div
            role="slider"
            aria-label="Clip start handle"
            aria-valuemin={0}
            aria-valuemax={clip.endTime}
            aria-valuenow={clip.startTime}
            onPointerDown={(e) => {
              e.stopPropagation();
              setDraggingHandle('start');
            }}
            style={{ left: `calc(${startPct}% - 8px)` }}
            className="absolute inset-y-0 w-4 sm:w-2.5 bg-white hover:bg-zinc-200 cursor-ew-resize z-20 flex items-center justify-center rounded-l-sm touch-none shadow-sm"
          >
            <span className="w-0.5 h-5 sm:h-4 bg-zinc-950 rounded-full" />
          </div>

          {/* Right Trim Handle */}
          <div
            role="slider"
            aria-label="Clip end handle"
            aria-valuemin={clip.startTime}
            aria-valuemax={project.duration}
            aria-valuenow={clip.endTime}
            onPointerDown={(e) => {
              e.stopPropagation();
              setDraggingHandle('end');
            }}
            style={{ left: `calc(${endPct}% - 8px)` }}
            className="absolute inset-y-0 w-4 sm:w-2.5 bg-white hover:bg-zinc-200 cursor-ew-resize z-20 flex items-center justify-center rounded-r-sm touch-none shadow-sm"
          >
            <span className="w-0.5 h-5 sm:h-4 bg-zinc-950 rounded-full" />
          </div>

          {/* AI Editing Decision Spans on Scrubber */}
          {Array.isArray(clip.aiEditDecisions) &&
            clip.aiEditDecisions
              .filter((d) => d.enabled !== false)
              .map((d) => {
                const durDenom = Math.max(0.1, project.duration);
                const leftPct = (d.startTime / durDenom) * 100;
                const widthPct = Math.max(0.45, ((d.endTime - d.startTime) / durDenom) * 100);
                const barColor =
                  d.type === 'unchanged'
                    ? 'bg-zinc-400/75'
                    : d.type === 'punch-in' || d.type === 'zoom' || d.type === 'reaction'
                    ? 'bg-sky-400'
                    : d.type === 'transition'
                    ? 'bg-rose-400'
                    : d.type === 'caption-emphasis' || d.type === 'overlay'
                    ? 'bg-emerald-400'
                    : 'bg-violet-400';
                return (
                  <div
                    key={d.id}
                    title={`${AI_EDIT_EVENT_LABELS[d.type]}: ${d.label}`}
                    style={{ left: `${leftPct}%`, width: `${widthPct}%` }}
                    className={`absolute top-0 h-1.5 ${barColor} z-20 pointer-events-none`}
                  />
                );
              })}

          {/* SFX Cue Pins */}
          {clip.sfxEnabled &&
            Array.isArray(clip.sfxCues) &&
            clip.sfxCues.map((cue) => {
              const pct = (cue.time / Math.max(0.1, project.duration)) * 100;
              return (
                <div
                  key={cue.id}
                  title={SFX_BY_ID[cue.sfxId]?.label || cue.sfxId}
                  style={{ left: `${pct}%` }}
                  className="absolute bottom-0 top-1/2 w-[3px] -translate-x-1/2 bg-amber-400 shadow-[0_0_6px_rgba(251,191,36,0.9)] z-20 pointer-events-none"
                />
              );
            })}

          {/* Playhead Needle */}
          <div
            style={{ left: `${playheadPct}%` }}
            className="absolute inset-y-0 w-0.5 bg-white shadow-[0_0_8px_rgba(255,255,255,0.95)] z-30 pointer-events-none"
          />
        </div>

        {/* Fine Nudge Trim Controls */}
        <div className="flex flex-col sm:flex-row sm:flex-wrap sm:items-center justify-between gap-2 text-xs">
          <div className="flex items-center gap-1.5">
            <span className="text-zinc-500 w-10 sm:w-auto shrink-0">Start:</span>
            <button
              type="button"
              onClick={() => {
                const next = Math.max(0, Number((clip.startTime - 0.5).toFixed(2)));
                onUpdateClip({ startTime: next });
                seekTo(next);
              }}
              className="px-2.5 py-1.5 sm:py-1 min-h-[36px] sm:min-h-0 rounded bg-white border border-zinc-200 hover:bg-zinc-100 font-mono text-zinc-800 cursor-pointer"
            >
              -0.5s
            </button>
            <button
              type="button"
              onClick={() => {
                const next = Math.min(clip.endTime - 1.5, Number((clip.startTime + 0.5).toFixed(2)));
                onUpdateClip({ startTime: next });
                seekTo(next);
              }}
              className="px-2.5 py-1.5 sm:py-1 min-h-[36px] sm:min-h-0 rounded bg-white border border-zinc-200 hover:bg-zinc-100 font-mono text-zinc-800 cursor-pointer"
            >
              +0.5s
            </button>
            <button
              type="button"
              onClick={() => {
                if (liveTime < clip.endTime - 1.5) {
                  onUpdateClip({ startTime: Number(liveTime.toFixed(2)) });
                }
              }}
              className="flex-1 sm:flex-initial px-3 py-1.5 sm:py-1 min-h-[36px] sm:min-h-0 rounded bg-zinc-950 hover:bg-zinc-800 text-white font-medium cursor-pointer whitespace-nowrap"
            >
              Set In
            </button>
          </div>

          <div className="flex items-center gap-1.5">
            <span className="text-zinc-500 w-10 sm:w-auto shrink-0">End:</span>
            <button
              type="button"
              onClick={() => {
                const next = Math.max(clip.startTime + 1.5, Number((clip.endTime - 0.5).toFixed(2)));
                onUpdateClip({ endTime: next });
              }}
              className="px-2.5 py-1.5 sm:py-1 min-h-[36px] sm:min-h-0 rounded bg-white border border-zinc-200 hover:bg-zinc-100 font-mono text-zinc-800 cursor-pointer"
            >
              -0.5s
            </button>
            <button
              type="button"
              onClick={() => {
                const next = Math.min(project.duration, Number((clip.endTime + 0.5).toFixed(2)));
                onUpdateClip({ endTime: next });
              }}
              className="px-2.5 py-1.5 sm:py-1 min-h-[36px] sm:min-h-0 rounded bg-white border border-zinc-200 hover:bg-zinc-100 font-mono text-zinc-800 cursor-pointer"
            >
              +0.5s
            </button>
            <button
              type="button"
              onClick={() => {
                if (liveTime > clip.startTime + 1.5) {
                  onUpdateClip({ endTime: Number(liveTime.toFixed(2)) });
                }
              }}
              className="flex-1 sm:flex-initial px-3 py-1.5 sm:py-1 min-h-[36px] sm:min-h-0 rounded bg-zinc-950 hover:bg-zinc-800 text-white font-medium cursor-pointer whitespace-nowrap"
            >
              Set Out
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
