import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowUpDown,
  Check,
  Maximize2,
  Pause,
  Play,
  RotateCcw,
  X,
} from 'lucide-react';
import { AspectRatio, ClipCandidate, SplitRegionConfig, VideoProject } from '../types';
import { formatTimecode } from '../utils/format';
import { mediaUrl } from '../lib/api';

interface AreaCropModalProps {
  project: VideoProject;
  secondaryProject: VideoProject | null;
  clip: ClipCandidate;
  initialTarget?: 'top' | 'bottom';
  currentTime: number;
  onApply: (patch: Partial<ClipCandidate>) => void;
  onClose: () => void;
}

interface CropRectMetrics {
  leftPct: number;
  topPct: number;
  widthPct: number;
  heightPct: number;
  cropW: number;
  cropH: number;
  cropX: number;
  cropY: number;
  baseW: number;
  baseH: number;
  safeW: number;
  safeH: number;
  paneAR: number;
}

function clamp(v: number, min: number, max: number) {
  return Math.max(min, Math.min(max, v));
}

function computeCropMetrics(
  srcW: number,
  srcH: number,
  paneAR: number,
  region: SplitRegionConfig
): CropRectMetrics {
  const safeW = Math.max(16, srcW || 1280);
  const safeH = Math.max(16, srcH || 720);
  const srcAR = safeW / safeH;
  const baseW = srcAR > paneAR ? safeH * paneAR : safeW;
  const baseH = srcAR > paneAR ? safeH : safeW / paneAR;
  const z = clamp(Number(region.zoom) || 1, 1, 6);
  const cropW = Math.min(safeW, Math.max(64, baseW / z));
  const cropH = Math.min(safeH, Math.max(64, baseH / z));
  const cx = clamp(Number(region.x ?? 0.5), 0, 1) * safeW;
  const cy = clamp(Number(region.y ?? 0.5), 0, 1) * safeH;
  const cropX = clamp(cx - cropW / 2, 0, Math.max(0, safeW - cropW));
  const cropY = clamp(cy - cropH / 2, 0, Math.max(0, safeH - cropH));
  return {
    leftPct: (cropX / safeW) * 100,
    topPct: (cropY / safeH) * 100,
    widthPct: (cropW / safeW) * 100,
    heightPct: (cropH / safeH) * 100,
    cropW,
    cropH,
    cropX,
    cropY,
    baseW,
    baseH,
    safeW,
    safeH,
    paneAR,
  };
}

function computePreviewCss(
  srcW: number,
  srcH: number,
  paneAR: number,
  region: SplitRegionConfig
): React.CSSProperties {
  const m = computeCropMetrics(srcW, srcH, paneAR, region);
  return {
    position: 'absolute',
    width: `${(m.safeW / m.cropW) * 100}%`,
    height: `${(m.safeH / m.cropH) * 100}%`,
    maxWidth: 'none',
    maxHeight: 'none',
    left: `${-(m.cropX / m.cropW) * 100}%`,
    top: `${-(m.cropY / m.cropH) * 100}%`,
    objectFit: 'fill',
  };
}

type DragHandleMode = 'move' | 'nw' | 'ne' | 'sw' | 'se';

export function AreaCropModal({
  project,
  secondaryProject,
  clip,
  initialTarget = 'top',
  currentTime,
  onApply,
  onClose,
}: AreaCropModalProps) {
  const [activeTarget, setActiveTarget] = useState<'top' | 'bottom'>(initialTarget);
  const [topCrop, setTopCrop] = useState<SplitRegionConfig>(
    clip.splitTopCrop || { x: 0.5, y: 0.25, zoom: 1 }
  );
  const [bottomCrop, setBottomCrop] = useState<SplitRegionConfig>(
    clip.splitBottomCrop || { x: 0.5, y: 0.72, zoom: 1 }
  );
  const [splitRatio, setSplitRatio] = useState<number>(
    clamp(clip.splitRatio ?? 0.42, 0.25, 0.75)
  );
  const [isPlaying, setIsPlaying] = useState(false);
  const [forceTranscodePreview, setForceTranscodePreview] = useState(false);
  const [previewTime, setPreviewTime] = useState(
    clamp(currentTime, clip.startTime, clip.endTime)
  );

  const canvasRef = useRef<HTMLDivElement | null>(null);
  const sourceVideoRef = useRef<HTMLVideoElement | null>(null);
  const topMiniRef = useRef<HTMLVideoElement | null>(null);
  const botMiniRef = useRef<HTMLVideoElement | null>(null);

  const dragStateRef = useRef<{
    target: 'top' | 'bottom';
    mode: DragHandleMode;
    startClientX: number;
    startClientY: number;
    rect: DOMRect;
    initMetrics: CropRectMetrics;
    anchorX: number;
    anchorY: number;
  } | null>(null);

  const stageAR = useMemo(() => {
    const ar: AspectRatio = clip.aspectRatio || '9:16';
    return ar === '9:16' ? 9 / 16 : ar === '1:1' ? 1 : 16 / 9;
  }, [clip.aspectRatio]);

  const useSeparateBottomVideo =
    clip.splitSource === 'project' && Boolean(secondaryProject);
  const activeVideoProject =
    activeTarget === 'bottom' && useSeparateBottomVideo && secondaryProject
      ? secondaryProject
      : project;

  const topPaneAR = stageAR / splitRatio;
  const botPaneAR = stageAR / Math.max(0.2, 1 - splitRatio);

  const topMetrics = useMemo(
    () => computeCropMetrics(project.width, project.height, topPaneAR, topCrop),
    [project.width, project.height, topPaneAR, topCrop]
  );

  const botSrcW = useSeparateBottomVideo && secondaryProject ? secondaryProject.width : project.width;
  const botSrcH = useSeparateBottomVideo && secondaryProject ? secondaryProject.height : project.height;

  const bottomMetrics = useMemo(
    () => computeCropMetrics(botSrcW, botSrcH, botPaneAR, bottomCrop),
    [botSrcW, botSrcH, botPaneAR, bottomCrop]
  );

  const getCropVideoUrl = (proj: VideoProject) =>
    mediaUrl(
      forceTranscodePreview
        ? `/api/videos/${encodeURIComponent(proj.id)}/preview?forceTranscode=1`
        : `/api/videos/${encodeURIComponent(proj.id)}/preview`
    );

  // Sync preview frame across source & mini split preview videos when scrubbing/switching source
  useEffect(() => {
    const syncVid = (v: HTMLVideoElement | null, targetTime: number) => {
      if (!v || v.readyState < 1) return;
      if (Math.abs(v.currentTime - targetTime) > 0.08) {
        v.currentTime = targetTime;
      }
    };
    const secDur = secondaryProject?.duration || 10;
    const secTime = useSeparateBottomVideo
      ? Math.max(0, previewTime - clip.startTime) % Math.max(0.5, secDur)
      : previewTime;

    const srcTarget = activeTarget === 'bottom' && useSeparateBottomVideo ? secTime : previewTime;
    syncVid(sourceVideoRef.current, srcTarget);
    syncVid(topMiniRef.current, previewTime);
    syncVid(botMiniRef.current, secTime);
  }, [previewTime, activeTarget, useSeparateBottomVideo, clip.startTime, secondaryProject?.duration]);

  const togglePlay = () => {
    const src = sourceVideoRef.current;
    if (!src) return;
    if (src.paused) {
      src.play().catch(() => undefined);
      topMiniRef.current?.play().catch(() => undefined);
      botMiniRef.current?.play().catch(() => undefined);
      setIsPlaying(true);
    } else {
      src.pause();
      topMiniRef.current?.pause();
      botMiniRef.current?.pause();
      setIsPlaying(false);
    }
  };

  // Drag / Resize Pointer Tracking
  useEffect(() => {
    const handleMove = (e: PointerEvent) => {
      const ds = dragStateRef.current;
      if (!ds) return;
      e.preventDefault();
      const { target, mode, startClientX, startClientY, rect, initMetrics, anchorX, anchorY } = ds;
      const { safeW, safeH, baseW, cropW, cropH, cropX, cropY, paneAR } = initMetrics;

      const updateTarget = (next: SplitRegionConfig) => {
        if (target === 'top') setTopCrop(next);
        else setBottomCrop(next);
      };

      if (mode === 'move') {
        const dxSrc = ((e.clientX - startClientX) / Math.max(1, rect.width)) * safeW;
        const dySrc = ((e.clientY - startClientY) / Math.max(1, rect.height)) * safeH;
        const nextXpx = clamp(cropX + dxSrc, 0, Math.max(0, safeW - cropW));
        const nextYpx = clamp(cropY + dySrc, 0, Math.max(0, safeH - cropH));
        const currentZoom = target === 'top' ? topCrop.zoom : bottomCrop.zoom;
        updateTarget({
          x: Number(((nextXpx + cropW / 2) / safeW).toFixed(4)),
          y: Number(((nextYpx + cropH / 2) / safeH).toFixed(4)),
          zoom: Number(clamp(currentZoom, 1, 6).toFixed(2)),
        });
        return;
      }

      // Corner resize keeping exact paneAR locked and anchoring opposite corner
      const ptrX = clamp(((e.clientX - rect.left) / Math.max(1, rect.width)) * safeW, 0, safeW);
      const ptrY = clamp(((e.clientY - rect.top) / Math.max(1, rect.height)) * safeH, 0, safeH);
      const rawW = Math.abs(ptrX - anchorX);
      const rawH = Math.abs(ptrY - anchorY);
      const desiredW = Math.max(rawW, rawH * paneAR);
      const maxAllowW = Math.min(
        mode.includes('e') ? safeW - anchorX : anchorX,
        (mode.includes('s') ? safeH - anchorY : anchorY) * paneAR
      );
      const clampedW = Math.max(64, Math.min(Math.max(64, maxAllowW), desiredW));
      const nextZoom = clamp(baseW / clampedW, 1, 6);
      const nextW = Math.min(safeW, Math.max(64, baseW / nextZoom));
      const nextH = Math.min(safeH, Math.max(64, initMetrics.baseH / nextZoom));

      const nextCropX = mode.includes('e')
        ? clamp(anchorX, 0, Math.max(0, safeW - nextW))
        : clamp(anchorX - nextW, 0, Math.max(0, safeW - nextW));
      const nextCropY = mode.includes('s')
        ? clamp(anchorY, 0, Math.max(0, safeH - nextH))
        : clamp(anchorY - nextH, 0, Math.max(0, safeH - nextH));

      updateTarget({
        x: Number(((nextCropX + nextW / 2) / safeW).toFixed(4)),
        y: Number(((nextCropY + nextH / 2) / safeH).toFixed(4)),
        zoom: Number(nextZoom.toFixed(2)),
      });
    };

    const handleUp = () => {
      dragStateRef.current = null;
    };

    window.addEventListener('pointermove', handleMove);
    window.addEventListener('pointerup', handleUp);
    window.addEventListener('pointercancel', handleUp);
    return () => {
      window.removeEventListener('pointermove', handleMove);
      window.removeEventListener('pointerup', handleUp);
      window.removeEventListener('pointercancel', handleUp);
    };
  }, [topCrop.zoom, bottomCrop.zoom]);

  const startDrag = (
    e: React.PointerEvent,
    target: 'top' | 'bottom',
    mode: DragHandleMode
  ) => {
    e.stopPropagation();
    e.preventDefault();
    const el = canvasRef.current;
    if (!el) return;
    setActiveTarget(target);
    const metrics = target === 'top' ? topMetrics : bottomMetrics;
    const rect = el.getBoundingClientRect();

    let anchorX = metrics.cropX;
    let anchorY = metrics.cropY;
    if (mode === 'nw') {
      anchorX = metrics.cropX + metrics.cropW;
      anchorY = metrics.cropY + metrics.cropH;
    } else if (mode === 'ne') {
      anchorX = metrics.cropX;
      anchorY = metrics.cropY + metrics.cropH;
    } else if (mode === 'sw') {
      anchorX = metrics.cropX + metrics.cropW;
      anchorY = metrics.cropY;
    } else if (mode === 'se') {
      anchorX = metrics.cropX;
      anchorY = metrics.cropY;
    }

    dragStateRef.current = {
      target,
      mode,
      startClientX: e.clientX,
      startClientY: e.clientY,
      rect,
      initMetrics: metrics,
      anchorX,
      anchorY,
    };
  };

  const handleApply = () => {
    onApply({
      cropMode: 'split',
      splitRatio,
      splitTopCrop: topCrop,
      splitBottomCrop: bottomCrop,
    });
    onClose();
  };

  const renderSelectionBox = (
    target: 'top' | 'bottom',
    metrics: CropRectMetrics,
    label: string,
    accent: 'sky' | 'emerald'
  ) => {
    const isActive = activeTarget === target;
    const borderCls =
      accent === 'sky'
        ? isActive
          ? 'border-white bg-white/15 shadow-[0_0_0_9999px_rgba(0,0,0,0.48)]'
          : 'border-white/75 bg-white/10'
        : isActive
        ? 'border-zinc-300 border-dashed bg-white/15 shadow-[0_0_0_9999px_rgba(0,0,0,0.48)]'
        : 'border-zinc-400/80 border-dashed bg-white/10';

    const badgeCls =
      accent === 'sky'
        ? 'bg-white text-zinc-950'
        : 'bg-zinc-950 text-white border border-white/40';

    const handleCls =
      accent === 'sky'
        ? 'bg-white border-2 border-zinc-950'
        : 'bg-zinc-950 border-2 border-white';

    return (
      <div
        onPointerDown={(e) => startDrag(e, target, 'move')}
        style={{
          left: `${metrics.leftPct}%`,
          top: `${metrics.topPct}%`,
          width: `${metrics.widthPct}%`,
          height: `${metrics.heightPct}%`,
          zIndex: isActive ? 25 : 15,
        }}
        className={`absolute border-2 rounded-sm cursor-move touch-none transition-colors ${borderCls}`}
      >
        <div
          className={`absolute -top-5 left-0 px-1.5 py-0.5 rounded-t text-[10px] font-semibold tracking-tight whitespace-nowrap pointer-events-none ${badgeCls}`}
        >
          {label} ({(target === 'top' ? topCrop.zoom : bottomCrop.zoom).toFixed(1)}x)
        </div>

        {/* Rule of thirds subtle crosshairs when active */}
        {isActive && (
          <div className="absolute inset-0 pointer-events-none grid grid-cols-3 grid-rows-3 opacity-35">
            {Array.from({ length: 9 }).map((_, idx) => (
              <div key={idx} className="border-[0.5px] border-white/60" />
            ))}
          </div>
        )}

        {/* Corner Resize Handles */}
        {(
          [
            { mode: 'nw', pos: '-top-2 -left-2 cursor-nwse-resize' },
            { mode: 'ne', pos: '-top-2 -right-2 cursor-nesw-resize' },
            { mode: 'sw', pos: '-bottom-2 -left-2 cursor-nesw-resize' },
            { mode: 'se', pos: '-bottom-2 -right-2 cursor-nwse-resize' },
          ] as Array<{ mode: DragHandleMode; pos: string }>
        ).map((h) => (
          <button
            key={h.mode}
            type="button"
            aria-label={`Resize ${label} ${h.mode} corner`}
            onPointerDown={(e) => startDrag(e, target, h.mode)}
            className={`absolute w-4 h-4 rounded-full shadow-md touch-none ${h.pos} ${handleCls}`}
          />
        ))}
      </div>
    );
  };

  const activeRegion = activeTarget === 'top' ? topCrop : bottomCrop;
  const setActiveRegion = (patch: Partial<SplitRegionConfig>) => {
    if (activeTarget === 'top') {
      setTopCrop((prev) => ({ ...prev, ...patch }));
    } else {
      setBottomCrop((prev) => ({ ...prev, ...patch }));
    }
  };

  const quickRegionPresets: Array<{ label: string; cfg: SplitRegionConfig }> = [
    { label: 'Top-Left Cam', cfg: { x: 0.16, y: 0.22, zoom: 2.6 } },
    { label: 'Top-Right Cam', cfg: { x: 0.84, y: 0.22, zoom: 2.6 } },
    { label: 'Bottom-Left Cam', cfg: { x: 0.16, y: 0.78, zoom: 2.6 } },
    { label: 'Bottom-Right Cam', cfg: { x: 0.84, y: 0.78, zoom: 2.6 } },
    { label: 'Top Half', cfg: { x: 0.5, y: 0.25, zoom: 1.0 } },
    { label: 'Center Action', cfg: { x: 0.5, y: 0.55, zoom: 1.0 } },
  ];

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Visual Facecam and Area Crop Picker"
      className="fixed inset-0 z-50 bg-black/70 backdrop-blur-xs flex items-center justify-center p-3 sm:p-5 overflow-y-auto"
    >
      <div className="w-full max-w-5xl rounded-2xl border border-zinc-200 bg-white shadow-2xl overflow-hidden flex flex-col max-h-[94dvh]">
        {/* Header */}
        <div className="px-4 sm:px-6 py-3.5 border-b border-zinc-200 bg-zinc-50 flex items-center justify-between gap-3 shrink-0">
          <div>
            <h2 className="text-sm sm:text-base font-display font-bold text-zinc-950">
              Select &amp; Crop Facecam and Gameplay Areas
            </h2>
            <p className="text-xs text-zinc-500">
              Drag either box to move, or pull any corner handle to zoom &amp; frame your facecam.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close crop picker"
            className="p-2 rounded-lg text-zinc-500 hover:text-zinc-950 hover:bg-zinc-200/70 transition-colors cursor-pointer"
          >
            <X className="w-4 h-4" aria-hidden="true" />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-4 sm:p-5 grid grid-cols-1 lg:grid-cols-[1fr_240px] gap-5">
          {/* Left: Interactive Source Frame Picker */}
          <div className="space-y-3 min-w-0">
            {/* Target Switcher + Swap */}
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="inline-flex items-center gap-1 p-1 rounded-lg bg-zinc-100 border border-zinc-200">
                <button
                  type="button"
                  onClick={() => setActiveTarget('top')}
                  className={`px-3 py-1.5 rounded-md text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                    activeTarget === 'top'
                      ? 'bg-zinc-950 text-white'
                      : 'text-zinc-600 hover:text-zinc-950'
                  }`}
                >
                  Top: Facecam Box
                </button>
                <button
                  type="button"
                  onClick={() => setActiveTarget('bottom')}
                  className={`px-3 py-1.5 rounded-md text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                    activeTarget === 'bottom'
                      ? 'bg-zinc-950 text-white'
                      : 'text-zinc-600 hover:text-zinc-950'
                  }`}
                >
                  Bottom: Main View Box
                </button>
              </div>

              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => {
                    const prevTop = topCrop;
                    setTopCrop(bottomCrop);
                    setBottomCrop(prevTop);
                  }}
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-zinc-200 bg-white hover:bg-zinc-100 text-xs font-medium text-zinc-700 cursor-pointer whitespace-nowrap"
                >
                  <ArrowUpDown className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>Swap Areas</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setTopCrop({ x: 0.5, y: 0.25, zoom: 1 });
                    setBottomCrop({ x: 0.5, y: 0.72, zoom: 1 });
                    setSplitRatio(0.42);
                  }}
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-zinc-200 bg-white hover:bg-zinc-100 text-xs font-medium text-zinc-600 cursor-pointer whitespace-nowrap"
                >
                  <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>Reset</span>
                </button>
              </div>
            </div>

            {/* Source Video Interactive Canvas */}
            <div className="w-full rounded-xl bg-black border border-zinc-300 overflow-hidden flex items-center justify-center p-2 sm:p-3">
              <div
                ref={canvasRef}
                style={{
                  aspectRatio: `${Math.max(16, activeVideoProject.width)} / ${Math.max(
                    16,
                    activeVideoProject.height
                  )}`,
                }}
                className="relative w-full max-h-[48dvh] overflow-hidden bg-black select-none touch-none rounded"
              >
                <video
                  ref={sourceVideoRef}
                  src={getCropVideoUrl(activeVideoProject)}
                  muted
                  playsInline
                  preload="auto"
                  onLoadedMetadata={() => {
                    if (sourceVideoRef.current && Math.abs(sourceVideoRef.current.currentTime - previewTime) > 0.08) {
                      sourceVideoRef.current.currentTime = previewTime;
                    }
                  }}
                  onError={() => {
                    if (!forceTranscodePreview) setForceTranscodePreview(true);
                  }}
                  onTimeUpdate={() => {
                    if (sourceVideoRef.current && !sourceVideoRef.current.paused) {
                      setPreviewTime(sourceVideoRef.current.currentTime);
                    }
                  }}
                  className="w-full h-full object-fill pointer-events-none"
                />

                {/* Overlay selection boxes */}
                {(!useSeparateBottomVideo || activeTarget === 'top') &&
                  renderSelectionBox('top', topMetrics, 'Facecam (Top)', 'sky')}

                {(!useSeparateBottomVideo || activeTarget === 'bottom') &&
                  renderSelectionBox('bottom', bottomMetrics, 'Main View (Bottom)', 'emerald')}
              </div>
            </div>

            {/* Frame Scrubber so user can find a clear facecam moment */}
            <div className="flex items-center gap-2.5 rounded-lg border border-zinc-200 bg-zinc-50 px-3 py-2">
              <button
                type="button"
                onClick={togglePlay}
                aria-label={isPlaying ? 'Pause source preview' : 'Play source preview'}
                className="w-8 h-8 rounded-md bg-zinc-950 hover:bg-zinc-800 text-white flex items-center justify-center shrink-0 cursor-pointer"
              >
                {isPlaying ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5 ml-0.5" />}
              </button>
              <input
                type="range"
                aria-label="Scrub frame to inspect facecam position"
                min={clip.startTime}
                max={Math.max(clip.startTime + 0.5, clip.endTime)}
                step={0.05}
                value={previewTime}
                onChange={(e) => {
                  if (isPlaying) togglePlay();
                  setPreviewTime(Number(e.target.value));
                }}
                className="flex-1 accent-zinc-950 cursor-pointer"
              />
              <span className="text-[11px] font-mono text-zinc-700 tabular-nums shrink-0">
                {formatTimecode(previewTime, true)}
              </span>
            </div>

            {/* Quick Snap Presets + Zoom Slider for Active Box */}
            <div className="rounded-xl border border-zinc-200 bg-zinc-50 p-3 space-y-2.5">
              <div className="flex items-center justify-between text-xs">
                <span className="font-semibold text-zinc-900">
                  Quick Snap ({activeTarget === 'top' ? 'Top Facecam' : 'Bottom Main View'})
                </span>
                <span className="font-mono text-zinc-950 tabular-nums">
                  X {Math.round(activeRegion.x * 100)}% · Y {Math.round(activeRegion.y * 100)}% ·{' '}
                  {activeRegion.zoom.toFixed(2)}x
                </span>
              </div>

              <div className="flex flex-wrap gap-1.5">
                {quickRegionPresets.map((p) => (
                  <button
                    key={p.label}
                    type="button"
                    onClick={() => setActiveRegion(p.cfg)}
                    className="px-2.5 py-1 rounded-md bg-white border border-zinc-200 hover:bg-zinc-950 hover:text-white hover:border-zinc-950 text-[11px] font-medium text-zinc-700 cursor-pointer whitespace-nowrap transition-colors"
                  >
                    {p.label}
                  </button>
                ))}
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
                <label className="space-y-1 text-[11px] text-zinc-700">
                  <div className="flex justify-between">
                    <span className="font-medium">
                      <Maximize2 className="w-3 h-3 inline mr-1 text-zinc-900" aria-hidden="true" />
                      Active Box Zoom
                    </span>
                    <span className="font-mono tabular-nums">{activeRegion.zoom.toFixed(2)}x</span>
                  </div>
                  <input
                    type="range"
                    min={1}
                    max={6}
                    step={0.05}
                    value={activeRegion.zoom}
                    onChange={(e) => setActiveRegion({ zoom: Number(e.target.value) })}
                    className="w-full accent-zinc-950 cursor-pointer"
                  />
                </label>

                <label className="space-y-1 text-[11px] text-zinc-700">
                  <div className="flex justify-between">
                    <span className="font-medium">Top / Bottom Split Height</span>
                    <span className="font-mono tabular-nums">
                      {Math.round(splitRatio * 100)}% / {Math.round((1 - splitRatio) * 100)}%
                    </span>
                  </div>
                  <input
                    type="range"
                    min={0.25}
                    max={0.75}
                    step={0.01}
                    value={splitRatio}
                    onChange={(e) => setSplitRatio(Number(e.target.value))}
                    className="w-full accent-zinc-950 cursor-pointer"
                  />
                </label>
              </div>
            </div>
          </div>

          {/* Right: Live Split-Screen Result Preview */}
          <div className="flex flex-col items-center justify-between gap-3 rounded-xl border border-zinc-200 bg-zinc-50 p-3">
            <div className="w-full flex items-center justify-between text-xs">
              <span className="font-semibold text-zinc-900">Live Split Result</span>
              <span className="font-mono text-zinc-500">{clip.aspectRatio || '9:16'}</span>
            </div>

            <div
              style={{ aspectRatio: String(stageAR) }}
              className="relative w-full max-w-[205px] rounded-xl overflow-hidden bg-black border-2 border-zinc-950 shadow-md flex flex-col"
            >
              {/* Top Facecam Pane */}
              <div
                className="relative w-full overflow-hidden bg-black"
                style={{ height: `${Math.round(splitRatio * 100)}%` }}
              >
                <video
                  ref={topMiniRef}
                  src={getCropVideoUrl(project)}
                  muted
                  playsInline
                  preload="auto"
                  style={computePreviewCss(project.width, project.height, topPaneAR, topCrop)}
                />
                <span className="absolute top-1.5 left-1.5 px-1.5 py-0.5 rounded bg-white text-[9px] font-semibold text-zinc-950 pointer-events-none">
                  FACECAM
                </span>
              </div>

              {/* Bottom Main View Pane */}
              <div
                className="relative w-full overflow-hidden bg-black"
                style={{ height: `${100 - Math.round(splitRatio * 100)}%` }}
              >
                <video
                  ref={botMiniRef}
                  src={getCropVideoUrl(
                    useSeparateBottomVideo && secondaryProject ? secondaryProject : project
                  )}
                  muted
                  playsInline
                  preload="auto"
                  style={computePreviewCss(botSrcW, botSrcH, botPaneAR, bottomCrop)}
                />
                <span className="absolute bottom-1.5 left-1.5 px-1.5 py-0.5 rounded bg-zinc-950/90 border border-white/30 text-[9px] font-semibold text-white pointer-events-none">
                  MAIN VIEW
                </span>
              </div>

              {clip.splitDivider !== false && (
                <div
                  aria-hidden="true"
                  style={{ top: `${Math.round(splitRatio * 100)}%` }}
                  className="absolute inset-x-0 h-[3px] -translate-y-1/2 bg-black pointer-events-none z-10"
                />
              )}
            </div>

            <p className="text-[11px] text-zinc-500 text-center leading-snug">
              Exported MP4 matches these exact pixel bounds.
            </p>
          </div>
        </div>

        {/* Footer */}
        <div className="px-4 sm:px-6 py-3 border-t border-zinc-200 bg-zinc-50 flex items-center justify-end gap-2.5 shrink-0">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 rounded-lg border border-zinc-200 bg-white hover:bg-zinc-100 text-xs font-medium text-zinc-700 cursor-pointer"
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={handleApply}
            className="inline-flex items-center gap-1.5 px-5 py-2 rounded-lg bg-zinc-950 hover:bg-zinc-800 text-white text-xs font-semibold cursor-pointer"
          >
            <Check className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Apply Selected Areas</span>
          </button>
        </div>
      </div>
    </div>
  );
}
