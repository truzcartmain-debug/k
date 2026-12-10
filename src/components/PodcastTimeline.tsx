import React, { useMemo, useRef, useState } from 'react';
import {
  Camera,
  Film,
  Layers,
  Plus,
  Scissors,
  Sparkles,
  Subtitles,
  Trash2,
  UserCheck,
  Volume2,
  VolumeX,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import type {
  PodcastBrollItem,
  PodcastDialogueTurn,
  PodcastShortProject,
  PodcastShotSegment,
  PodcastSpeaker,
} from '../types';
import { clampNum } from '../lib/podcastStudio';

interface PodcastTimelineProps {
  duration: number;
  short: PodcastShortProject;
  speakers: PodcastSpeaker[];
  waveformPeaks: number[];
  currentTime: number;
  selectedShotId: string | null;
  selectedBrollId: string | null;
  selectedTurnId: string | null;
  onSeek: (t: number) => void;
  onSelectShot: (id: string) => void;
  onSelectBroll: (id: string) => void;
  onSelectTurn: (id: string) => void;
  onUpdateShots: (shots: PodcastShotSegment[]) => void;
  onUpdateBroll: (broll: PodcastBrollItem[]) => void;
  onUpdateDialogue: (turns: PodcastDialogueTurn[]) => void;
  onUpdateFx: (patch: Partial<PodcastShortProject['fx']>) => void;
}

export const PodcastTimeline: React.FC<PodcastTimelineProps> = ({
  duration,
  short,
  speakers,
  waveformPeaks,
  currentTime,
  selectedShotId,
  selectedBrollId,
  selectedTurnId,
  onSeek,
  onSelectShot,
  onSelectBroll,
  onSelectTurn,
  onUpdateShots,
  onUpdateBroll,
  onUpdateDialogue,
  onUpdateFx,
}) => {
  const [zoom, setZoom] = useState(1);
  const trackAreaRef = useRef<HTMLDivElement | null>(null);

  // Show exact short window [short.startTime, short.endTime] padded slightly for full context
  const viewStart = short.startTime;
  const viewEnd = Math.max(short.startTime + 1, short.endTime);
  const viewSpan = Math.max(1, viewEnd - viewStart);

  const timeToPct = (t: number) =>
    clampNum(((t - viewStart) / viewSpan) * 100, 0, 100);

  const clientXToTime = (clientX: number) => {
    const el = trackAreaRef.current;
    if (!el) return currentTime;
    const rect = el.getBoundingClientRect();
    const frac = clampNum((clientX - rect.left) / Math.max(1, rect.width), 0, 1);
    return Number((viewStart + frac * viewSpan).toFixed(2));
  };

  const speakerMap = useMemo(() => {
    const m = new Map<string, PodcastSpeaker>();
    speakers.forEach((s) => m.set(s.id, s));
    return m;
  }, [speakers]);

  // Extract peaks covering [viewStart, viewEnd]
  const visiblePeaks = useMemo(() => {
    if (waveformPeaks.length === 0) return new Array(80).fill(0.2);
    const sIdx = Math.floor((viewStart / Math.max(0.5, duration)) * waveformPeaks.length);
    const eIdx = Math.ceil((viewEnd / Math.max(0.5, duration)) * waveformPeaks.length);
    const slice = waveformPeaks.slice(
      clampNum(sIdx, 0, waveformPeaks.length - 1),
      clampNum(eIdx, sIdx + 1, waveformPeaks.length)
    );
    return slice.length > 0 ? slice : waveformPeaks;
  }, [waveformPeaks, viewStart, viewEnd, duration]);

  // Drag move or trim handlers for Shots & B-Roll
  const startDragBroll = (
    e: React.MouseEvent,
    item: PodcastBrollItem,
    mode: 'move' | 'resize-right' | 'resize-left'
  ) => {
    e.stopPropagation();
    onSelectBroll(item.id);
    const anchorX = e.clientX;
    const origS = item.start;
    const origE = item.end;
    const itemDur = origE - origS;

    const onMove = (mv: MouseEvent) => {
      const el = trackAreaRef.current;
      if (!el) return;
      const dxSec = ((mv.clientX - anchorX) / Math.max(1, el.clientWidth)) * viewSpan;
      onUpdateBroll(
        short.broll.map((b) => {
          if (b.id !== item.id) return b;
          if (mode === 'move') {
            const ns = clampNum(origS + dxSec, viewStart, Math.max(viewStart, viewEnd - itemDur));
            return {
              ...b,
              start: Number(ns.toFixed(2)),
              end: Number((ns + itemDur).toFixed(2)),
            };
          }
          if (mode === 'resize-left') {
            const ns = clampNum(origS + dxSec, viewStart, origE - 0.5);
            return { ...b, start: Number(ns.toFixed(2)) };
          }
          const ne = clampNum(origE + dxSec, origS + 0.5, viewEnd);
          return { ...b, end: Number(ne.toFixed(2)) };
        })
      );
    };

    const onUp = () => {
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
    };
    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
  };

  const handleSplitAtPlayhead = () => {
    const t = clampNum(currentTime, viewStart + 0.3, viewEnd - 0.3);
    const targetShot = short.shots.find((s) => t > s.start + 0.25 && t < s.end - 0.25);
    if (!targetShot) return;
    const nextSpeaker =
      speakers.find((sp) => sp.id !== targetShot.primarySpeakerId)?.id ||
      targetShot.primarySpeakerId;

    const splitA: PodcastShotSegment = {
      ...targetShot,
      end: Number(t.toFixed(2)),
    };
    const splitB: PodcastShotSegment = {
      ...targetShot,
      id: `shot_sp_${Date.now().toString(36)}`,
      start: Number(t.toFixed(2)),
      primarySpeakerId: nextSpeaker,
      secondarySpeakerId: targetShot.primarySpeakerId,
    };
    const updated = short.shots
      .flatMap((s) => (s.id === targetShot.id ? [splitA, splitB] : [s]))
      .sort((a, b) => a.start - b.start);
    onUpdateShots(updated);
    onSelectShot(splitB.id);
  };

  const handleAddBrollAtPlayhead = () => {
    const st = clampNum(currentTime, viewStart, Math.max(viewStart, viewEnd - 2.5));
    const en = clampNum(st + 3.0, st + 0.8, viewEnd);
    const newBr: PodcastBrollItem = {
      id: `broll_u_${Date.now().toString(36)}`,
      start: Number(st.toFixed(2)),
      end: Number(en.toFixed(2)),
      topic: 'Custom B-Roll',
      query: 'podcast topic scene',
      reason: 'Inserted on timeline at playhead',
      sourceType: 'suggested',
      transitionDuration: 0.24,
      enabled: false,
    };
    onUpdateBroll([...short.broll, newBr]);
    onSelectBroll(newBr.id);
  };

  const handleSplitTurnAtPlayhead = () => {
    const t = clampNum(currentTime, viewStart + 0.3, viewEnd - 0.3);
    const turn = short.dialogue.find((d) => t > d.start + 0.25 && t < d.end - 0.25);
    if (!turn) return;
    const words = turn.text.trim().split(/\s+/);
    if (words.length < 2) return;
    const frac = clampNum((t - turn.start) / Math.max(0.2, turn.end - turn.start), 0.15, 0.85);
    const splitWordIdx = clampNum(Math.round(words.length * frac), 1, words.length - 1);
    const t1: PodcastDialogueTurn = {
      ...turn,
      end: Number(t.toFixed(2)),
      text: words.slice(0, splitWordIdx).join(' '),
      words: turn.words.filter((w) => w.end <= t + 0.05),
    };
    const t2: PodcastDialogueTurn = {
      ...turn,
      id: `turn_sp_${Date.now().toString(36)}`,
      start: Number(t.toFixed(2)),
      text: words.slice(splitWordIdx).join(' '),
      words: turn.words.filter((w) => w.start >= t - 0.05),
    };
    onUpdateDialogue(short.dialogue.flatMap((d) => (d.id === turn.id ? [t1, t2] : [d])));
    onSelectTurn(t2.id);
  };

  const rulerTicks = useMemo(() => {
    const count = 8;
    const arr: number[] = [];
    for (let i = 0; i <= count; i++) {
      arr.push(Number((viewStart + (i / count) * viewSpan).toFixed(1)));
    }
    return arr;
  }, [viewStart, viewSpan]);

  const playheadPct = timeToPct(currentTime);

  return (
    <div className="rounded-xl border border-zinc-200 bg-white overflow-hidden">
      {/* Timeline Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 border-b border-zinc-200 bg-zinc-50">
        <div className="flex items-center gap-2">
          <span className="text-xs font-semibold text-zinc-900">
            Multitrack Podcast Timeline
          </span>
          <span className="text-[11px] font-mono text-zinc-500 tabular-nums">
            {viewStart.toFixed(1)}s – {viewEnd.toFixed(1)}s ({viewSpan.toFixed(1)}s)
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            onClick={handleSplitAtPlayhead}
            className="inline-flex items-center gap-1 px-2 py-1 rounded-md border border-zinc-200 bg-white hover:bg-zinc-100 text-[11px] font-semibold text-zinc-800 cursor-pointer"
          >
            <Scissors className="w-3 h-3" />
            Split Camera Shot
          </button>
          <button
            type="button"
            onClick={handleSplitTurnAtPlayhead}
            className="inline-flex items-center gap-1 px-2 py-1 rounded-md border border-zinc-200 bg-white hover:bg-zinc-100 text-[11px] font-semibold text-zinc-800 cursor-pointer"
          >
            <Subtitles className="w-3 h-3" />
            Split Subtitle
          </button>
          <button
            type="button"
            onClick={handleAddBrollAtPlayhead}
            className="inline-flex items-center gap-1 px-2 py-1 rounded-md border border-zinc-200 bg-white hover:bg-zinc-100 text-[11px] font-semibold text-zinc-800 cursor-pointer"
          >
            <Plus className="w-3 h-3" />
            Add B-Roll Slot
          </button>

          <div className="h-4 w-px bg-zinc-200 mx-0.5" />

          <button
            type="button"
            onClick={() => setZoom((z) => Math.max(1, Number((z - 0.5).toFixed(1))))}
            className="p-1 rounded border border-zinc-200 bg-white hover:bg-zinc-100 text-zinc-700 cursor-pointer"
            title="Zoom Out"
          >
            <ZoomOut className="w-3.5 h-3.5" />
          </button>
          <span className="text-[11px] font-mono text-zinc-600 w-7 text-center tabular-nums">
            {zoom}x
          </span>
          <button
            type="button"
            onClick={() => setZoom((z) => Math.min(3.5, Number((z + 0.5).toFixed(1))))}
            className="p-1 rounded border border-zinc-200 bg-white hover:bg-zinc-100 text-zinc-700 cursor-pointer"
            title="Zoom In"
          >
            <ZoomIn className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      {/* Synchronized 8-Track Scrollable Grid */}
      <div className="flex overflow-x-auto">
        {/* Track Labels Column */}
        <div className="w-40 shrink-0 border-r border-zinc-200 bg-zinc-50/70 divide-y divide-zinc-200 text-[11px] font-medium text-zinc-700">
          <div className="h-6 px-2.5 flex items-center text-[10px] font-semibold uppercase tracking-wider text-zinc-400">
            Timecode
          </div>
          <div className="h-7 px-2.5 flex items-center gap-1.5">
            <Film className="w-3 h-3 text-zinc-500 shrink-0" />
            <span className="truncate">Original Video</span>
          </div>
          <div className="h-10 px-2.5 flex items-center justify-between gap-1">
            <div className="flex items-center gap-1.5 min-w-0">
              <button
                type="button"
                onClick={() => onUpdateFx({ audioMuted: !short.fx.audioMuted })}
                className="text-zinc-600 hover:text-zinc-950 cursor-pointer shrink-0"
                title={short.fx.audioMuted ? 'Unmute Original Audio' : 'Mute Original Audio'}
              >
                {short.fx.audioMuted ? (
                  <VolumeX className="w-3 h-3 text-red-600" />
                ) : (
                  <Volume2 className="w-3 h-3" />
                )}
              </button>
              <span className="truncate">Original Audio</span>
            </div>
            <span className="text-[10px] font-mono text-zinc-500 tabular-nums">
              {short.fx.audioMuted ? '0%' : `${Math.round(short.fx.audioGain * 100)}%`}
            </span>
          </div>
          <div className="h-8 px-2.5 flex items-center gap-1.5">
            <Camera className="w-3 h-3 text-zinc-500 shrink-0" />
            <span className="truncate">Camera &amp; Cutouts</span>
          </div>
          <div className="h-8 px-2.5 flex items-center gap-1.5">
            <UserCheck className="w-3 h-3 text-zinc-500 shrink-0" />
            <span className="truncate">Speaker Turns</span>
          </div>
          <div className="h-8 px-2.5 flex items-center gap-1.5">
            <Layers className="w-3 h-3 text-zinc-500 shrink-0" />
            <span className="truncate">B-Roll Overlay</span>
          </div>
          <div className="h-8 px-2.5 flex items-center gap-1.5">
            <Subtitles className="w-3 h-3 text-zinc-500 shrink-0" />
            <span className="truncate">Subtitles &amp; Karaoke</span>
          </div>
          <div className="h-7 px-2.5 flex items-center gap-1.5">
            <Sparkles className="w-3 h-3 text-zinc-500 shrink-0" />
            <span className="truncate">Word Timing &amp; FX</span>
          </div>
        </div>

        {/* Synchronized Track Lanes */}
        <div
          className="flex-1 min-w-[540px] relative select-none"
          style={{ minWidth: `${Math.round(100 * zoom)}%` }}
        >
          <div
            ref={trackAreaRef}
            onClick={(e) => onSeek(clientXToTime(e.clientX))}
            className="divide-y divide-zinc-200 relative cursor-pointer"
          >
            {/* 0. Time Ruler */}
            <div className="h-6 bg-zinc-50 relative">
              {rulerTicks.map((tk, i) => (
                <span
                  key={i}
                  style={{ left: `${timeToPct(tk)}%` }}
                  className="absolute top-1 -translate-x-1/2 text-[10px] font-mono text-zinc-500 tabular-nums pointer-events-none"
                >
                  {(tk - viewStart).toFixed(1)}s
                </span>
              ))}
            </div>

            {/* 1. Original Video Track */}
            <div className="h-7 bg-white relative px-1 flex items-center">
              <div className="w-full h-5 rounded border border-zinc-200 bg-zinc-100 px-2 flex items-center justify-between text-[10px] font-medium text-zinc-700">
                <span className="truncate">Continuous Source Segment</span>
                <span className="font-mono text-zinc-500 tabular-nums">
                  {viewStart.toFixed(1)}s → {viewEnd.toFixed(1)}s
                </span>
              </div>
            </div>

            {/* 2. Original Audio Waveform Track */}
            <div className="h-10 bg-zinc-50/40 relative px-0.5 flex items-center overflow-hidden">
              <div className="w-full h-8 flex items-center gap-px">
                {visiblePeaks.map((p, idx) => (
                  <div
                    key={idx}
                    className={`flex-1 rounded-xs ${
                      short.fx.audioMuted ? 'bg-zinc-300' : 'bg-zinc-700'
                    }`}
                    style={{ height: `${Math.round(clampNum(p * 100, 10, 96))}%` }}
                  />
                ))}
              </div>
            </div>

            {/* 3. Camera Shots & Speaker Cutouts Track */}
            <div className="h-8 bg-white relative">
              {short.shots.map((shot) => {
                const l = timeToPct(shot.start);
                const r = timeToPct(shot.end);
                const w = Math.max(1.5, r - l);
                const spk = speakerMap.get(shot.primarySpeakerId);
                const active = selectedShotId === shot.id;
                const badge =
                  shot.shotType === 'two-speaker'
                    ? '2-CAM'
                    : shot.shotType === 'full-frame'
                    ? 'FULL'
                    : spk?.label || '1-CAM';
                return (
                  <button
                    key={shot.id}
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      onSelectShot(shot.id);
                      onSeek(shot.start + 0.05);
                    }}
                    style={{ left: `${l}%`, width: `${w}%` }}
                    className={`absolute top-1 bottom-1 rounded border text-[10px] font-semibold px-1.5 truncate text-left transition-colors cursor-pointer ${
                      active
                        ? 'border-zinc-950 bg-zinc-950 text-white z-10'
                        : 'border-zinc-300 bg-zinc-100 text-zinc-800 hover:border-zinc-500'
                    }`}
                    title={`${badge} (${shot.start.toFixed(1)}s–${shot.end.toFixed(1)}s)`}
                  >
                    {badge}
                  </button>
                );
              })}
            </div>

            {/* 4. Speaker Cutout Attribution Track */}
            <div className="h-8 bg-white relative">
              {short.dialogue.map((turn) => {
                const l = timeToPct(turn.start);
                const r = timeToPct(turn.end);
                const w = Math.max(1, r - l);
                const spk = speakerMap.get(turn.speakerId);
                return (
                  <div
                    key={`spk_${turn.id}`}
                    style={{
                      left: `${l}%`,
                      width: `${w}%`,
                      borderLeftColor: spk?.accentColor || '#FACC15',
                    }}
                    className="absolute top-1.5 bottom-1.5 rounded-r bg-zinc-100 border border-zinc-200 border-l-4 px-1 flex items-center text-[10px] font-medium text-zinc-700 truncate pointer-events-none"
                  >
                    {spk?.label || turn.speakerId}
                  </div>
                );
              })}
            </div>

            {/* 5. B-Roll Overlay Track (Draggable & Resizable) */}
            <div className="h-8 bg-white relative">
              {short.broll.map((br) => {
                const l = timeToPct(br.start);
                const r = timeToPct(br.end);
                const w = Math.max(2.5, r - l);
                const active = selectedBrollId === br.id;
                return (
                  <div
                    key={br.id}
                    onMouseDown={(e) => startDragBroll(e, br, 'move')}
                    onClick={(e) => {
                      e.stopPropagation();
                      onSelectBroll(br.id);
                      onSeek(br.start + 0.05);
                    }}
                    style={{ left: `${l}%`, width: `${w}%` }}
                    className={`group absolute top-1 bottom-1 rounded border text-[10px] font-semibold px-1.5 flex items-center justify-between gap-1 cursor-grab active:cursor-grabbing ${
                      active
                        ? 'border-amber-600 bg-amber-100 text-amber-950 z-10'
                        : br.enabled && br.mediaUrl
                        ? 'border-emerald-300 bg-emerald-50 text-emerald-900'
                        : 'border-dashed border-zinc-300 bg-zinc-50 text-zinc-600'
                    }`}
                  >
                    <span className="truncate">{br.topic || 'B-Roll'}</span>
                    <div className="flex items-center gap-0.5 shrink-0">
                      <button
                        type="button"
                        onMouseDown={(e) => e.stopPropagation()}
                        onClick={(e) => {
                          e.stopPropagation();
                          onUpdateBroll(short.broll.filter((x) => x.id !== br.id));
                        }}
                        className="opacity-0 group-hover:opacity-100 p-0.5 hover:text-red-700 cursor-pointer"
                        title="Delete B-Roll"
                      >
                        <Trash2 className="w-2.5 h-2.5" />
                      </button>
                      <span
                        onMouseDown={(e) => startDragBroll(e, br, 'resize-right')}
                        className="w-1.5 h-4 rounded-xs bg-zinc-400/70 hover:bg-zinc-900 cursor-ew-resize"
                        title="Drag to resize B-Roll duration"
                      />
                    </div>
                  </div>
                );
              })}
            </div>

            {/* 6. Subtitles & Karaoke Turns Track */}
            <div className="h-8 bg-white relative">
              {short.dialogue.map((turn) => {
                const l = timeToPct(turn.start);
                const r = timeToPct(turn.end);
                const w = Math.max(1.2, r - l);
                const active = selectedTurnId === turn.id;
                return (
                  <button
                    key={turn.id}
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      onSelectTurn(turn.id);
                      onSeek(turn.start + 0.02);
                    }}
                    style={{ left: `${l}%`, width: `${w}%` }}
                    className={`absolute top-1 bottom-1 rounded border text-[10px] px-1.5 truncate text-left cursor-pointer ${
                      active
                        ? 'border-zinc-950 bg-yellow-200 text-zinc-950 font-semibold z-10'
                        : 'border-zinc-300 bg-zinc-50 text-zinc-700 hover:border-zinc-500'
                    }`}
                    title={turn.text}
                  >
                    {turn.text}
                  </button>
                );
              })}
            </div>

            {/* 7. Word Highlighting Ticks + Branding & Background FX */}
            <div className="h-7 bg-zinc-50 relative">
              {short.dialogue.flatMap((turn) =>
                turn.words.map((wd, wIdx) => {
                  const l = timeToPct(wd.start);
                  const isEmphasis =
                    turn.emphasisWord &&
                    wd.word.toLowerCase().replace(/[^a-z0-9]/g, '') ===
                      turn.emphasisWord.toLowerCase().replace(/[^a-z0-9]/g, '');
                  return (
                    <span
                      key={`${turn.id}_${wIdx}`}
                      style={{ left: `${l}%` }}
                      className={`absolute top-1.5 bottom-1.5 w-0.5 rounded-full pointer-events-none ${
                        isEmphasis ? 'bg-amber-500' : 'bg-zinc-400/70'
                      }`}
                    />
                  );
                })
              )}
              {short.watermark.enabled && (
                <div className="absolute inset-x-1 bottom-0.5 h-1 rounded-full bg-zinc-900/20 pointer-events-none" />
              )}
            </div>

            {/* Vertical Red Playhead Scrubber */}
            <div
              style={{ left: `${playheadPct}%` }}
              className="absolute top-0 bottom-0 w-0.5 bg-red-600 pointer-events-none z-20"
            >
              <div className="w-2.5 h-2.5 rounded-full bg-red-600 -translate-x-[4px] -translate-y-0.5" />
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
