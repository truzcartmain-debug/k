import React, { useMemo, useState } from 'react';
import {
  ChevronDown,
  ChevronUp,
  Columns2,
  Eye,
  EyeOff,
  Film,
  Maximize2,
  PauseCircle,
  Plus,
  Sparkles,
  Trash2,
  Type,
  Zap,
} from 'lucide-react';
import {
  AiEditDecision,
  AutoEditEventType,
  AutoEditTransitionType,
  ClipCandidate,
  CropMode,
} from '../types';
import { AI_EDIT_EVENT_LABELS, AI_EDIT_STYLES } from '../lib/autoEditTimeline';
import { formatTimecode } from '../utils/format';

interface AutoEditTimelineProps {
  clip: ClipCandidate;
  currentTime: number;
  onSeekTo: (time: number) => void;
  onUpdateClip: (patch: Partial<ClipCandidate>) => void;
  selectedDecisionId: string | null;
  onSelectDecision: (id: string | null) => void;
}

const EVENT_TYPE_OPTIONS: AutoEditEventType[] = [
  'punch-in',
  'zoom',
  'reaction',
  'split-screen',
  'crop',
  'transition',
  'caption-emphasis',
  'overlay',
  'scene',
  'unchanged',
];

const TRANSITION_OPTIONS: AutoEditTransitionType[] = [
  'flash-cut',
  'whip-zoom',
  'fade-black',
  'glitch',
  'cut',
];

function getDecisionToneClass(type: AutoEditEventType, enabled: boolean): string {
  if (!enabled) {
    return 'bg-zinc-100 text-zinc-400 border-zinc-200 line-through';
  }
  switch (type) {
    case 'punch-in':
    case 'zoom':
    case 'reaction':
      return 'bg-sky-50 text-sky-900 border-sky-300';
    case 'transition':
      return 'bg-rose-50 text-rose-900 border-rose-300';
    case 'caption-emphasis':
    case 'overlay':
      return 'bg-emerald-50 text-emerald-900 border-emerald-300';
    case 'split-screen':
    case 'crop':
      return 'bg-violet-50 text-violet-900 border-violet-300';
    case 'scene':
      return 'bg-amber-50 text-amber-900 border-amber-300';
    case 'unchanged':
    default:
      return 'bg-zinc-100 text-zinc-700 border-zinc-300';
  }
}

function getDecisionIcon(type: AutoEditEventType) {
  switch (type) {
    case 'punch-in':
    case 'zoom':
    case 'reaction':
      return Maximize2;
    case 'split-screen':
    case 'crop':
      return Columns2;
    case 'transition':
      return Zap;
    case 'caption-emphasis':
    case 'overlay':
      return Type;
    case 'scene':
      return Film;
    case 'unchanged':
    default:
      return PauseCircle;
  }
}

export function AutoEditTimeline({
  clip,
  currentTime,
  onSeekTo,
  onUpdateClip,
  selectedDecisionId,
  onSelectDecision,
}: AutoEditTimelineProps) {
  const [collapsed, setCollapsed] = useState(false);
  const [showSignals, setShowSignals] = useState(false);

  const decisions = useMemo(
    () =>
      Array.isArray(clip.aiEditDecisions)
        ? [...clip.aiEditDecisions].sort((a, b) => a.startTime - b.startTime)
        : [],
    [clip.aiEditDecisions]
  );

  const understanding = clip.aiVideoUnderstanding;
  const clipDur = Math.max(0.5, clip.endTime - clip.startTime);
  const playheadPct = Math.max(
    0,
    Math.min(100, ((currentTime - clip.startTime) / clipDur) * 100)
  );

  const activeStyleMeta = AI_EDIT_STYLES.find((s) => s.id === clip.aiEditStyle);
  const selectedDecision = decisions.find((d) => d.id === selectedDecisionId) || null;

  const updateDecision = (id: string, patch: Partial<AiEditDecision>) => {
    const nextDecisions = decisions.map((d) => (d.id === id ? { ...d, ...patch } : d));
    const updatedTarget = nextDecisions.find((d) => d.id === id);

    const clipPatch: Partial<ClipCandidate> = { aiEditDecisions: nextDecisions };

    if (updatedTarget && typeof patch.overlayText === 'string') {
      const ostId = `ost_ae_${id}`;
      const existingOst = Array.isArray(clip.onScreenTexts) ? clip.onScreenTexts : [];
      const hasOst = existingOst.some((o) => o.id === ostId);
      const trimmed = patch.overlayText.trim();
      if (trimmed) {
        clipPatch.onScreenTextEnabled = true;
        clipPatch.onScreenTexts = hasOst
          ? existingOst.map((o) =>
              o.id === ostId
                ? {
                    ...o,
                    text: trimmed,
                    start: updatedTarget.startTime,
                    end: updatedTarget.endTime,
                  }
                : o
            )
          : [
              ...existingOst,
              {
                id: ostId,
                text: trimmed,
                start: updatedTarget.startTime,
                end: updatedTarget.endTime,
              },
            ];
      } else if (hasOst) {
        clipPatch.onScreenTexts = existingOst.filter((o) => o.id !== ostId);
      }
    }

    if (
      updatedTarget &&
      (typeof patch.startTime === 'number' || typeof patch.endTime === 'number')
    ) {
      const ostId = `ost_ae_${id}`;
      if (Array.isArray(clip.onScreenTexts) && clip.onScreenTexts.some((o) => o.id === ostId)) {
        clipPatch.onScreenTexts = (clipPatch.onScreenTexts || clip.onScreenTexts).map((o) =>
          o.id === ostId
            ? { ...o, start: updatedTarget.startTime, end: updatedTarget.endTime }
            : o
        );
      }
      const sfxId = `sfx_ae_${id}`;
      if (Array.isArray(clip.sfxCues) && clip.sfxCues.some((c) => c.id === sfxId)) {
        clipPatch.sfxCues = clip.sfxCues.map((c) =>
          c.id === sfxId ? { ...c, time: updatedTarget.startTime } : c
        );
      }
    }

    onUpdateClip(clipPatch);
  };

  const deleteDecision = (id: string) => {
    const nextDecisions = decisions.filter((d) => d.id !== id);
    const clipPatch: Partial<ClipCandidate> = { aiEditDecisions: nextDecisions };
    if (Array.isArray(clip.onScreenTexts)) {
      clipPatch.onScreenTexts = clip.onScreenTexts.filter((o) => o.id !== `ost_ae_${id}`);
    }
    if (Array.isArray(clip.sfxCues)) {
      clipPatch.sfxCues = clip.sfxCues.filter((c) => c.id !== `sfx_ae_${id}`);
    }
    if (selectedDecisionId === id) {
      onSelectDecision(null);
    }
    onUpdateClip(clipPatch);
  };

  const addManualDecision = (type: 'punch-in' | 'unchanged') => {
    const start = Number(
      Math.max(clip.startTime, Math.min(clip.endTime - 0.8, currentTime)).toFixed(2)
    );
    const dur = type === 'punch-in' ? 1.4 : 2.0;
    const end = Number(Math.min(clip.endTime, start + dur).toFixed(2));
    const newItem: AiEditDecision =
      type === 'punch-in'
        ? {
            id: `ae_man_${Date.now().toString(36)}`,
            type: 'punch-in',
            startTime: start,
            endTime: end,
            label: 'Manual Punch-In',
            reason: 'Added at playhead',
            signal: 'speech',
            enabled: true,
            zoomScale: 1.24,
            targetX: 0.5,
            targetY: clip.cropMode === 'split' ? 0.25 : 0.45,
            targetPane: clip.cropMode === 'split' ? 'top' : 'stage',
          }
        : {
            id: `ae_man_${Date.now().toString(36)}`,
            type: 'unchanged',
            startTime: start,
            endTime: end,
            label: 'Hold Clean',
            reason: 'Keep footage clean here',
            signal: 'calm',
            enabled: true,
          };
    onUpdateClip({ aiEditDecisions: [...decisions, newItem] });
    onSelectDecision(newItem.id);
    onSeekTo(start);
  };

  if (decisions.length === 0 && !understanding) {
    return null;
  }

  const activeDecisionsCount = decisions.filter((d) => d.enabled !== false).length;

  return (
    <section className="rounded-xl border border-zinc-200 bg-white overflow-hidden shrink-0">
      {/* Header Bar */}
      <div className="px-3.5 py-2.5 border-b border-zinc-200 flex flex-wrap items-center justify-between gap-2 bg-zinc-50/70">
        <div className="flex items-center gap-2 min-w-0">
          <Sparkles className="w-3.5 h-3.5 text-zinc-900 shrink-0" aria-hidden="true" />
          <span className="text-xs font-semibold text-zinc-950 truncate">
            AI Editing Decision Timeline
          </span>
          {activeStyleMeta && (
            <span className="text-[11px] font-mono text-zinc-600 border border-zinc-200 bg-white px-1.5 py-0.5 rounded whitespace-nowrap">
              {activeStyleMeta.shortLabel}
            </span>
          )}
          <span className="text-[11px] font-mono text-zinc-500 tabular-nums whitespace-nowrap">
            {activeDecisionsCount}/{decisions.length} active
          </span>
        </div>

        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => addManualDecision('punch-in')}
            className="inline-flex items-center gap-1 px-2 py-1 rounded border border-zinc-200 bg-white hover:bg-zinc-100 text-[11px] font-medium text-zinc-800 cursor-pointer whitespace-nowrap"
          >
            <Plus className="w-3 h-3" aria-hidden="true" />
            <span>Punch-In</span>
          </button>
          <button
            type="button"
            onClick={() => addManualDecision('unchanged')}
            className="inline-flex items-center gap-1 px-2 py-1 rounded border border-zinc-200 bg-white hover:bg-zinc-100 text-[11px] font-medium text-zinc-800 cursor-pointer whitespace-nowrap"
          >
            <Plus className="w-3 h-3" aria-hidden="true" />
            <span>Clean Hold</span>
          </button>
          {understanding && (
            <button
              type="button"
              onClick={() => setShowSignals((v) => !v)}
              className="px-2 py-1 rounded border border-zinc-200 bg-white hover:bg-zinc-100 text-[11px] font-medium text-zinc-700 cursor-pointer whitespace-nowrap"
            >
              {showSignals ? 'Hide Signals' : 'Signals'}
            </button>
          )}
          <button
            type="button"
            onClick={() => setCollapsed((c) => !c)}
            aria-label={collapsed ? 'Expand timeline' : 'Collapse timeline'}
            className="p-1 rounded border border-zinc-200 bg-white hover:bg-zinc-100 text-zinc-700 cursor-pointer"
          >
            {collapsed ? <ChevronDown className="w-3.5 h-3.5" /> : <ChevronUp className="w-3.5 h-3.5" />}
          </button>
        </div>
      </div>

      {!collapsed && (
        <div className="p-3 space-y-3">
          {/* Measured Video & Audio Signal Summary (optional drawer) */}
          {showSignals && understanding && (
            <div className="rounded-lg border border-zinc-200 bg-zinc-50 p-2.5 text-[11px] text-zinc-700 space-y-1.5">
              <p className="font-medium text-zinc-900">{understanding.summary}</p>
              <div className="flex flex-wrap gap-x-4 gap-y-1 font-mono text-[10px] text-zinc-600 tabular-nums">
                <span>Facecam: {understanding.hasFacecam ? 'Detected' : 'None'}</span>
                <span>Scenes: {understanding.scenes?.length || 0}</span>
                <span>Audio Peaks: {understanding.audioPeaks?.length || 0}</span>
                <span>Reactions: {understanding.reactions?.length || 0}</span>
                <span>Gameplay Events: {understanding.gameplayEvents?.length || 0}</span>
              </div>
            </div>
          )}

          {/* Horizontal Playhead + Event Track */}
          <div
            onClick={(e) => {
              const rect = e.currentTarget.getBoundingClientRect();
              if (rect.width <= 0) return;
              const ratio = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
              onSeekTo(Number((clip.startTime + ratio * clipDur).toFixed(2)));
            }}
            className="relative h-12 rounded-lg border border-zinc-200 bg-zinc-50 overflow-hidden cursor-pointer select-none"
          >
            {decisions.map((d, idx) => {
              const leftPct = Math.max(0, ((d.startTime - clip.startTime) / clipDur) * 100);
              const widthPct = Math.max(
                2,
                Math.min(100 - leftPct, ((d.endTime - d.startTime) / clipDur) * 100)
              );
              const isSelected = d.id === selectedDecisionId;
              const rowTop = idx % 2 === 0 ? 'top-1.5' : 'bottom-1.5';
              return (
                <button
                  key={d.id}
                  type="button"
                  title={`${AI_EDIT_EVENT_LABELS[d.type]}: ${d.label} (${formatTimecode(d.startTime)}–${formatTimecode(d.endTime)})`}
                  onClick={(e) => {
                    e.stopPropagation();
                    onSelectDecision(isSelected ? null : d.id);
                    onSeekTo(d.startTime);
                  }}
                  style={{ left: `${leftPct}%`, width: `${widthPct}%` }}
                  className={`absolute ${rowTop} h-4 rounded border px-1 text-[9px] font-medium truncate text-left transition-all cursor-pointer ${getDecisionToneClass(
                    d.type,
                    d.enabled !== false
                  )} ${isSelected ? 'ring-2 ring-zinc-950 z-10' : ''}`}
                >
                  {d.label}
                </button>
              );
            })}

            {/* Playhead Needle */}
            <div
              style={{ left: `${playheadPct}%` }}
              className="absolute inset-y-0 w-0.5 bg-zinc-950 z-20 pointer-events-none"
            />
          </div>

          {/* Clickable Decision Strip */}
          <div className="flex items-center gap-1.5 overflow-x-auto pb-1">
            {decisions.map((d) => {
              const Icon = getDecisionIcon(d.type);
              const isSelected = d.id === selectedDecisionId;
              const enabled = d.enabled !== false;
              return (
                <button
                  key={d.id}
                  type="button"
                  onClick={() => {
                    onSelectDecision(isSelected ? null : d.id);
                    onSeekTo(d.startTime);
                  }}
                  className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border text-[11px] shrink-0 cursor-pointer transition-colors ${
                    isSelected
                      ? 'bg-zinc-950 text-white border-zinc-950'
                      : getDecisionToneClass(d.type, enabled)
                  }`}
                >
                  <Icon className="w-3 h-3 shrink-0" aria-hidden="true" />
                  <span className="font-mono text-[10px] tabular-nums opacity-75">
                    {formatTimecode(Math.max(0, d.startTime - clip.startTime), true)}
                  </span>
                  <span className="font-medium max-w-[130px] truncate">{d.label}</span>
                </button>
              );
            })}
          </div>

          {/* Selected Decision Inspector */}
          {selectedDecision && (
            <div className="rounded-lg border border-zinc-200 bg-zinc-50 p-3 space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="min-w-0">
                  <p className="text-xs font-semibold text-zinc-950 truncate">
                    {selectedDecision.label}
                  </p>
                  <p className="text-[11px] text-zinc-500 truncate">{selectedDecision.reason}</p>
                </div>
                <div className="flex items-center gap-1.5 shrink-0">
                  <button
                    type="button"
                    onClick={() =>
                      updateDecision(selectedDecision.id, {
                        enabled: selectedDecision.enabled === false,
                      })
                    }
                    className={`inline-flex items-center gap-1 px-2 py-1 rounded border text-[11px] font-medium cursor-pointer whitespace-nowrap ${
                      selectedDecision.enabled !== false
                        ? 'bg-zinc-950 text-white border-zinc-950'
                        : 'bg-white text-zinc-600 border-zinc-200'
                    }`}
                  >
                    {selectedDecision.enabled !== false ? (
                      <>
                        <Eye className="w-3 h-3" aria-hidden="true" />
                        <span>Enabled</span>
                      </>
                    ) : (
                      <>
                        <EyeOff className="w-3 h-3" aria-hidden="true" />
                        <span>Disabled</span>
                      </>
                    )}
                  </button>
                  <button
                    type="button"
                    onClick={() => deleteDecision(selectedDecision.id)}
                    aria-label="Remove decision"
                    className="p-1.5 rounded border border-zinc-200 bg-white hover:bg-red-50 hover:border-red-200 text-zinc-600 hover:text-red-700 cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                  </button>
                </div>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-xs">
                <label className="space-y-1">
                  <span className="block text-[10px] font-medium text-zinc-500">Event Type</span>
                  <select
                    value={selectedDecision.type}
                    onChange={(e) =>
                      updateDecision(selectedDecision.id, {
                        type: e.target.value as AutoEditEventType,
                      })
                    }
                    className="w-full rounded border border-zinc-200 bg-white px-2 py-1 text-[11px] text-zinc-900"
                  >
                    {EVENT_TYPE_OPTIONS.map((opt) => (
                      <option key={opt} value={opt}>
                        {AI_EDIT_EVENT_LABELS[opt]}
                      </option>
                    ))}
                  </select>
                </label>

                <label className="space-y-1">
                  <span className="block text-[10px] font-medium text-zinc-500">Start (s)</span>
                  <input
                    type="number"
                    step={0.1}
                    min={clip.startTime}
                    max={selectedDecision.endTime - 0.1}
                    value={selectedDecision.startTime}
                    onChange={(e) => {
                      const val = Math.max(
                        clip.startTime,
                        Math.min(selectedDecision.endTime - 0.1, Number(e.target.value) || clip.startTime)
                      );
                      updateDecision(selectedDecision.id, { startTime: Number(val.toFixed(2)) });
                    }}
                    className="w-full rounded border border-zinc-200 bg-white px-2 py-1 font-mono text-[11px] text-zinc-900 tabular-nums"
                  />
                </label>

                <label className="space-y-1">
                  <span className="block text-[10px] font-medium text-zinc-500">End (s)</span>
                  <input
                    type="number"
                    step={0.1}
                    min={selectedDecision.startTime + 0.1}
                    max={clip.endTime}
                    value={selectedDecision.endTime}
                    onChange={(e) => {
                      const val = Math.min(
                        clip.endTime,
                        Math.max(selectedDecision.startTime + 0.1, Number(e.target.value) || clip.endTime)
                      );
                      updateDecision(selectedDecision.id, { endTime: Number(val.toFixed(2)) });
                    }}
                    className="w-full rounded border border-zinc-200 bg-white px-2 py-1 font-mono text-[11px] text-zinc-900 tabular-nums"
                  />
                </label>

                {(selectedDecision.type === 'zoom' ||
                  selectedDecision.type === 'punch-in' ||
                  selectedDecision.type === 'reaction' ||
                  selectedDecision.type === 'crop') && (
                  <label className="space-y-1">
                    <span className="block text-[10px] font-medium text-zinc-500">
                      Zoom ({(selectedDecision.zoomScale ?? 1.2).toFixed(2)}x)
                    </span>
                    <input
                      type="range"
                      min={1}
                      max={2.2}
                      step={0.05}
                      value={selectedDecision.zoomScale ?? 1.2}
                      onChange={(e) =>
                        updateDecision(selectedDecision.id, {
                          zoomScale: Number(e.target.value),
                        })
                      }
                      className="w-full accent-zinc-950"
                    />
                  </label>
                )}

                {selectedDecision.type === 'transition' && (
                  <label className="space-y-1">
                    <span className="block text-[10px] font-medium text-zinc-500">Transition</span>
                    <select
                      value={selectedDecision.transitionType || 'flash-cut'}
                      onChange={(e) =>
                        updateDecision(selectedDecision.id, {
                          transitionType: e.target.value as AutoEditTransitionType,
                        })
                      }
                      className="w-full rounded border border-zinc-200 bg-white px-2 py-1 text-[11px] text-zinc-900"
                    >
                      {TRANSITION_OPTIONS.map((opt) => (
                        <option key={opt} value={opt}>
                          {opt}
                        </option>
                      ))}
                    </select>
                  </label>
                )}

                {selectedDecision.type === 'caption-emphasis' && (
                  <label className="space-y-1">
                    <span className="block text-[10px] font-medium text-zinc-500">
                      Caption Boost ({(selectedDecision.captionScaleBoost ?? 1.14).toFixed(2)}x)
                    </span>
                    <input
                      type="range"
                      min={1}
                      max={1.35}
                      step={0.02}
                      value={selectedDecision.captionScaleBoost ?? 1.14}
                      onChange={(e) =>
                        updateDecision(selectedDecision.id, {
                          captionScaleBoost: Number(e.target.value),
                        })
                      }
                      className="w-full accent-zinc-950"
                    />
                  </label>
                )}

                {(selectedDecision.type === 'split-screen' || selectedDecision.type === 'crop') && (
                  <label className="space-y-1">
                    <span className="block text-[10px] font-medium text-zinc-500">Framing Mode</span>
                    <select
                      value={selectedDecision.cropMode || clip.cropMode}
                      onChange={(e) =>
                        updateDecision(selectedDecision.id, {
                          cropMode: e.target.value as CropMode,
                        })
                      }
                      className="w-full rounded border border-zinc-200 bg-white px-2 py-1 text-[11px] text-zinc-900"
                    >
                      <option value="split">Split-Screen</option>
                      <option value="fill">Full Smart Fill</option>
                      <option value="fit">Fit (Blur)</option>
                    </select>
                  </label>
                )}

                {clip.cropMode === 'split' &&
                  (selectedDecision.type === 'zoom' ||
                    selectedDecision.type === 'punch-in' ||
                    selectedDecision.type === 'reaction' ||
                    selectedDecision.type === 'crop') && (
                    <label className="space-y-1">
                      <span className="block text-[10px] font-medium text-zinc-500">Target Pane</span>
                      <select
                        value={selectedDecision.targetPane || 'stage'}
                        onChange={(e) =>
                          updateDecision(selectedDecision.id, {
                            targetPane: e.target.value as 'stage' | 'top' | 'bottom',
                          })
                        }
                        className="w-full rounded border border-zinc-200 bg-white px-2 py-1 text-[11px] text-zinc-900"
                      >
                        <option value="stage">Full Stage</option>
                        <option value="top">Top (Facecam)</option>
                        <option value="bottom">Bottom (Gameplay)</option>
                      </select>
                    </label>
                  )}

                {selectedDecision.type === 'overlay' && (
                  <label className="col-span-2 space-y-1">
                    <span className="block text-[10px] font-medium text-zinc-500">Overlay Text</span>
                    <input
                      type="text"
                      value={selectedDecision.overlayText || ''}
                      onChange={(e) =>
                        updateDecision(selectedDecision.id, { overlayText: e.target.value })
                      }
                      className="w-full rounded border border-zinc-200 bg-white px-2 py-1 text-[11px] text-zinc-900"
                    />
                  </label>
                )}
              </div>
            </div>
          )}
        </div>
      )}
    </section>
  );
}
