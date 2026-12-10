import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  CheckCircle2,
  Download,
  Film,
  Loader2,
  Mic,
  Plus,
  Sparkles,
  Upload,
} from 'lucide-react';
import type {
  AiExecutionMode,
  ExportQuality,
  ExportRecord,
  PodcastBrandingPreset,
  PodcastShortProject,
  PodcastSpeaker,
  PodcastWorkspaceSession,
  VideoProject,
} from '../types';
import { apiFetch, mediaUrl } from '../lib/api';
import {
  buildAutoCameraShots,
  createDefaultPodcastFx,
  createDefaultPodcastSubtitles,
  createDefaultPodcastWatermark,
  createDefaultSpeakers,
} from '../lib/podcastStudio';
import {
  buildDeterministicExportMatteArchive,
  detectPodcastSpeakersFromVideo,
} from '../lib/podcastCutout';
import { PodcastPreviewCanvas } from './PodcastPreviewCanvas';
import { PodcastTimeline } from './PodcastTimeline';
import {
  PodcastInspectorPanels,
  type PodcastInspectorTab,
} from './PodcastInspectorPanels';

interface PodcastStudioWorkspaceProps {
  projects: VideoProject[];
  activeProject: VideoProject | null;
  onSelectProject: (id: string) => void;
  onUploadPodcastMedia: (file: File) => Promise<VideoProject | null>;
  uploadProgress: { active: boolean; percent: number; fileName: string } | null;
  aiMode: AiExecutionMode;
  onExportComplete: (record: ExportRecord) => void;
}

export const PodcastStudioWorkspace: React.FC<PodcastStudioWorkspaceProps> = ({
  projects,
  activeProject,
  onSelectProject,
  onUploadPodcastMedia,
  uploadProgress,
  aiMode,
  onExportComplete,
}) => {
  const [session, setSession] = useState<PodcastWorkspaceSession | null>(null);
  const [loadingSession, setLoadingSession] = useState(false);
  const [analyzingStage, setAnalyzingStage] = useState<string | null>(null);
  const [detectingFaces, setDetectingFaces] = useState(false);
  const [errorBanner, setErrorBanner] = useState<string | null>(null);

  const [targetDuration, setTargetDuration] = useState<'30s' | '45s' | '60s' | 'auto'>('45s');
  const [maxShorts, setMaxShorts] = useState(3);
  const [focusTopic, setFocusTopic] = useState('');

  const [inspectorTab, setInspectorTab] = useState<PodcastInspectorTab>('speakers');
  const [selectedSpeakerId, setSelectedSpeakerId] = useState('spk_1');
  const [selectedShotId, setSelectedShotId] = useState<string | null>(null);
  const [selectedBrollId, setSelectedBrollId] = useState<string | null>(null);
  const [selectedTurnId, setSelectedTurnId] = useState<string | null>(null);

  const [currentTime, setCurrentTime] = useState(0);
  const [isPlaying, setIsPlaying] = useState(false);
  const [seekRequest, setSeekRequest] = useState<{ time: number; seq: number } | null>(null);

  const [brandingPresets, setBrandingPresets] = useState<PodcastBrandingPreset[]>([]);
  const [exportStatus, setExportStatus] = useState<{
    active: boolean;
    stage: string;
    progress: number;
    result?: ExportRecord;
  } | null>(null);

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const saveTimerRef = useRef<number | null>(null);

  const loadBrandingPresets = useCallback(async () => {
    try {
      const res = await apiFetch('/api/podcast/branding-presets');
      if (res.ok) {
        const data = await res.json();
        setBrandingPresets(data.presets || []);
      }
    } catch {
      // ignore
    }
  }, []);

  useEffect(() => {
    void loadBrandingPresets();
  }, [loadBrandingPresets]);

  // Load or bootstrap Podcast Studio session when activeProject changes
  useEffect(() => {
    if (!activeProject) {
      setSession(null);
      return;
    }
    let cancelled = false;
    setLoadingSession(true);
    setErrorBanner(null);
    setIsPlaying(false);
    setExportStatus(null);
    apiFetch(`/api/podcast/projects/${activeProject.id}/session`)
      .then(async (r) => {
        const data = await r.json();
        if (!r.ok) throw new Error(data.error || 'Could not load Podcast Studio session.');
        if (cancelled) return;
        const loaded = data.session as PodcastWorkspaceSession;
        setSession(loaded);
        const firstShort =
          loaded.shorts.find((s) => s.id === loaded.activeShortId) || loaded.shorts[0];
        if (firstShort) {
          setCurrentTime(firstShort.startTime);
          setSeekRequest({ time: firstShort.startTime, seq: Date.now() });
          setSelectedShotId(firstShort.shots[0]?.id || null);
          setSelectedBrollId(firstShort.broll[0]?.id || null);
          setSelectedTurnId(firstShort.dialogue[0]?.id || null);
        }
        if (loaded.speakers[0]) setSelectedSpeakerId(loaded.speakers[0].id);
      })
      .catch((err) => {
        if (!cancelled) {
          setErrorBanner(err instanceof Error ? err.message : 'Failed to load podcast session.');
        }
      })
      .finally(() => {
        if (!cancelled) setLoadingSession(false);
      });

    return () => {
      cancelled = true;
    };
  }, [activeProject]);

  // Auto-save session debounced cleanly
  const persistSession = useCallback((nextSession: PodcastWorkspaceSession) => {
    setSession(nextSession);
    if (saveTimerRef.current) window.clearTimeout(saveTimerRef.current);
    saveTimerRef.current = window.setTimeout(() => {
      apiFetch(`/api/podcast/projects/${nextSession.projectId}/session`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ session: nextSession }),
      }).catch(() => undefined);
    }, 550);
  }, []);

  const activeShort =
    session?.shorts.find((s) => s.id === session.activeShortId) || session?.shorts[0] || null;

  const updateActiveShort = useCallback(
    (patch: Partial<PodcastShortProject>) => {
      if (!session || !activeShort) return;
      const next: PodcastWorkspaceSession = {
        ...session,
        shorts: session.shorts.map((s) =>
          s.id === activeShort.id ? { ...s, ...patch } : s
        ),
      };
      persistSession(next);
    },
    [session, activeShort, persistSession]
  );

  const handleUpdateSpeakers = useCallback(
    (nextSpeakers: PodcastSpeaker[]) => {
      if (!session) return;
      persistSession({ ...session, speakers: nextSpeakers });
    },
    [session, persistSession]
  );

  const handleDetectFaces = async (): Promise<
    Array<{ regionX: number; regionY: number; regionZoom: number; avatarDataUrl?: string }>
  > => {
    if (!activeProject || activeProject.hasVideo === false || !session) return [];
    setDetectingFaces(true);
    setErrorBanner(null);
    try {
      const url = mediaUrl(`/api/videos/${activeProject.id}/preview`);
      const seeds = await detectPodcastSpeakersFromVideo(url, activeProject.duration);
      if (seeds.length === 0) {
        setErrorBanner(
          'No clear faces auto-detected in sampled frames. Adjust Speaker Anchor X/Y sliders manually.'
        );
        return [];
      }
      const base =
        session.speakers.length >= seeds.length
          ? session.speakers
          : createDefaultSpeakers(seeds.length);
      const updated = seeds.map((seed, idx) => ({
        ...(base[idx] || createDefaultSpeakers(seeds.length)[idx]),
        regionX: seed.regionX,
        regionY: seed.regionY,
        regionZoom: seed.regionZoom,
        avatarUrl: seed.avatarDataUrl || base[idx]?.avatarUrl,
      }));
      persistSession({ ...session, speakers: updated });
      if (updated[0]) setSelectedSpeakerId(updated[0].id);
      return seeds;
    } catch (err) {
      setErrorBanner(
        err instanceof Error ? err.message : 'Face detection failed on this video stream.'
      );
      return [];
    } finally {
      setDetectingFaces(false);
    }
  };

  const handleRunPodcastAiAnalysis = async () => {
    if (!activeProject || analyzingStage) return;
    setErrorBanner(null);
    setAnalyzingStage('Detecting visual speaker positions...');
    try {
      let detectedSpeakers: Array<{
        regionX: number;
        regionY: number;
        regionZoom: number;
        avatarDataUrl?: string;
      }> = [];
      if (activeProject.hasVideo !== false) {
        detectedSpeakers = await handleDetectFaces();
      }

      setAnalyzingStage('Starting AI speaker diarization & shorts generation...');
      const startRes = await apiFetch(`/api/podcast/projects/${activeProject.id}/analyze`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          aiMode,
          targetDuration,
          maxShorts,
          focusTopic,
          detectedSpeakers,
        }),
      });
      const startData = await startRes.json();
      if (!startRes.ok) {
        throw new Error(startData.error || 'Could not start Podcast AI analysis.');
      }

      const jobId = startData.jobId as string;
      let doneSession: PodcastWorkspaceSession | null = null;
      while (!doneSession) {
        await new Promise((r) => setTimeout(r, 1200));
        const stRes = await apiFetch(`/api/podcast/analyze/${jobId}/status`);
        const stData = await stRes.json();
        if (!stRes.ok) throw new Error(stData.error || 'Failed checking analysis status.');
        if (stData.stage) setAnalyzingStage(stData.stage);
        if (stData.status === 'error') {
          throw new Error(stData.error || 'AI podcast analysis failed.');
        }
        if (stData.status === 'done' && stData.session) {
          doneSession = stData.session;
        }
      }

      setSession(doneSession);
      const first = doneSession.shorts[0];
      if (first) {
        setCurrentTime(first.startTime);
        setSeekRequest({ time: first.startTime, seq: Date.now() });
        setSelectedShotId(first.shots[0]?.id || null);
        setSelectedBrollId(first.broll[0]?.id || null);
        setSelectedTurnId(first.dialogue[0]?.id || null);
      }
      if (doneSession.speakers[0]) setSelectedSpeakerId(doneSession.speakers[0].id);
    } catch (err) {
      setErrorBanner(err instanceof Error ? err.message : 'Podcast AI analysis failed.');
    } finally {
      setAnalyzingStage(null);
    }
  };

  const handleExportPodcastShort = async () => {
    if (!activeProject || !activeShort || !session || exportStatus?.active) return;
    setErrorBanner(null);
    setIsPlaying(false);

    try {
      let matteId: string | null = null;
      const needsNeuralMatte =
        activeProject.hasVideo !== false &&
        session.speakers.some((s) => s.cutout.backgroundRemoval);

      if (needsNeuralMatte) {
        setExportStatus({
          active: true,
          stage: 'Extracting neural speaker cutout mattes (0%)...',
          progress: 5,
        });
        const outW = activeShort.quality === '720p' ? 720 : 1080;
        const outH = activeShort.quality === '720p' ? 1280 : 1920;
        const archiveBlob = await buildDeterministicExportMatteArchive({
          videoUrl: mediaUrl(`/api/videos/${activeProject.id}/preview`),
          startTime: activeShort.startTime,
          endTime: activeShort.endTime,
          fps: activeShort.fps || 30,
          outW,
          outH,
          shots: activeShort.shots,
          speakers: session.speakers,
          broll: activeShort.broll,
          onProgress: (pct) =>
            setExportStatus({
              active: true,
              stage: `Extracting neural speaker cutout mattes (${pct}%)...`,
              progress: Math.round(pct * 0.45),
            }),
        });

        setExportStatus({
          active: true,
          stage: 'Uploading cutout mattes for FFmpeg render...',
          progress: 48,
        });
        const upRes = await apiFetch('/api/podcast/matte/upload', {
          method: 'POST',
          headers: { 'Content-Type': 'application/octet-stream' },
          body: archiveBlob,
        });
        const upData = await upRes.json();
        if (!upRes.ok || !upData.matteId) {
          throw new Error(upData.error || 'Failed to upload speaker cutout matte.');
        }
        matteId = upData.matteId;
      }

      setExportStatus({
        active: true,
        stage: 'Starting vertical 1080×1920 MP4 render...',
        progress: 52,
      });
      const startRes = await apiFetch(`/api/podcast/projects/${activeProject.id}/export`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          short: activeShort,
          speakers: session.speakers,
          matteId,
        }),
      });
      const startData = await startRes.json();
      if (!startRes.ok || !startData.jobId) {
        throw new Error(startData.error || 'Could not start Podcast export.');
      }

      let finishedRecord: ExportRecord | null = null;
      while (!finishedRecord) {
        await new Promise((r) => setTimeout(r, 1000));
        const stRes = await apiFetch(`/api/podcast/export/${startData.jobId}/status`);
        const stData = await stRes.json();
        if (!stRes.ok) throw new Error(stData.error || 'Export check failed.');
        setExportStatus({
          active: true,
          stage: stData.stage || 'Rendering Podcast Short...',
          progress: Math.max(52, Math.min(99, stData.progress || 65)),
        });
        if (stData.status === 'error') {
          throw new Error(stData.error || 'Podcast export failed.');
        }
        if (stData.status === 'done' && stData.exportRecord) {
          finishedRecord = stData.exportRecord;
        }
      }

      onExportComplete(finishedRecord);
      setExportStatus({
        active: false,
        stage: 'Podcast Short ready!',
        progress: 100,
        result: finishedRecord,
      });
    } catch (err) {
      setExportStatus(null);
      setErrorBanner(err instanceof Error ? err.message : 'Podcast Short export failed.');
    }
  };

  const handleSelectUploadFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const f = e.target.files?.[0];
    e.target.value = '';
    if (!f) return;
    setErrorBanner(null);
    await onUploadPodcastMedia(f);
  };

  return (
    <div className="max-w-[1440px] mx-auto px-4 md:px-6 py-4 space-y-4">
      {/* Hidden Multi-Format Podcast Importer (Video + Audio) */}
      <input
        ref={fileInputRef}
        type="file"
        accept="video/*,audio/*,.mp4,.mov,.webm,.mkv,.mp3,.wav,.m4a,.aac,.ogg,.flac"
        onChange={handleSelectUploadFile}
        className="hidden"
      />

      {/* Top Studio Header & Source Importer Bar */}
      <div className="rounded-xl border border-zinc-200 bg-white p-3.5 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3 min-w-0">
          <span className="w-9 h-9 rounded-lg bg-zinc-950 text-white flex items-center justify-center shrink-0">
            <Mic className="w-4 h-4" />
          </span>
          <div className="min-w-0">
            <h1 className="text-sm font-bold text-zinc-950 tracking-tight">
              Podcast Studio
            </h1>
            <p className="text-[11px] text-zinc-500 truncate">
              9:16 speaker cutouts, auto camera switching, B-roll cutaways &amp; karaoke word highlights
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {projects.length > 0 && (
            <select
              value={activeProject?.id || ''}
              onChange={(e) => onSelectProject(e.target.value)}
              className="px-2.5 py-1.5 rounded-lg border border-zinc-200 bg-zinc-50 text-xs font-semibold text-zinc-900 max-w-[240px]"
            >
              {projects.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.hasVideo === false ? '[Audio] ' : ''}
                  {p.originalName} ({Math.round(p.duration)}s)
                </option>
              ))}
            </select>
          )}

          <button
            type="button"
            disabled={Boolean(uploadProgress?.active)}
            onClick={() => fileInputRef.current?.click()}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-zinc-950 hover:bg-zinc-800 text-white text-xs font-semibold cursor-pointer disabled:opacity-60"
          >
            {uploadProgress?.active ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
            ) : (
              <Upload className="w-3.5 h-3.5" />
            )}
            {uploadProgress?.active
              ? `Uploading ${uploadProgress.percent}%`
              : 'Import Podcast Video / Audio'}
          </button>
        </div>
      </div>

      {errorBanner && (
        <div
          role="alert"
          className="rounded-xl border border-red-200 bg-red-50 px-4 py-2.5 flex items-center justify-between gap-2 text-xs text-red-800"
        >
          <span>{errorBanner}</span>
          <button
            type="button"
            onClick={() => setErrorBanner(null)}
            className="font-semibold hover:underline cursor-pointer shrink-0"
          >
            Dismiss
          </button>
        </div>
      )}

      {/* Empty State when no project exists yet */}
      {!activeProject && (
        <div className="rounded-xl border border-dashed border-zinc-300 bg-white py-16 px-6 text-center space-y-4">
          <div className="w-12 h-12 rounded-xl bg-zinc-100 text-zinc-900 mx-auto flex items-center justify-center">
            <Film className="w-6 h-6" />
          </div>
          <div className="max-w-md mx-auto space-y-1.5">
            <h2 className="text-base font-bold text-zinc-950">
              Import a Podcast Video or Audio Track
            </h2>
            <p className="text-xs text-zinc-500">
              Upload multi-speaker MP4, MOV, WebM video interviews or MP3, WAV, M4A audio recordings to detect speakers, remove backgrounds cleanly, and generate 9:16 Podcast Shorts.
            </p>
          </div>
          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            className="inline-flex items-center gap-2 px-4 py-2.5 rounded-lg bg-zinc-950 text-white text-xs font-semibold hover:bg-zinc-800 cursor-pointer"
          >
            <Upload className="w-4 h-4" />
            Upload Podcast Media
          </button>
        </div>
      )}

      {/* Main Functional Studio Workspace */}
      {activeProject && (
        <>
          {loadingSession || !session || !activeShort ? (
            <div className="rounded-xl border border-zinc-200 bg-white p-12 flex items-center justify-center gap-2.5 text-xs font-medium text-zinc-600">
              <Loader2 className="w-4 h-4 animate-spin" />
              Loading Podcast Studio waveform and session...
            </div>
          ) : (
            <div className="space-y-4">
              {/* AI Shorts Generator + Short Switcher Bar */}
              <div className="rounded-xl border border-zinc-200 bg-white p-3 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2.5">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-xs font-semibold text-zinc-950">
                      AI Podcast Shorts Generator
                    </span>
                    <select
                      value={targetDuration}
                      onChange={(e) =>
                        setTargetDuration(e.target.value as '30s' | '45s' | '60s' | 'auto')
                      }
                      className="px-2 py-1 rounded-md border border-zinc-200 text-xs bg-zinc-50 font-medium"
                    >
                      <option value="30s">~30s Shorts</option>
                      <option value="45s">~45s Shorts</option>
                      <option value="60s">~60s Shorts</option>
                      <option value="auto">Auto Highlight Length</option>
                    </select>
                    <select
                      value={maxShorts}
                      onChange={(e) => setMaxShorts(Number(e.target.value))}
                      className="px-2 py-1 rounded-md border border-zinc-200 text-xs bg-zinc-50 font-medium"
                    >
                      <option value={2}>2 Shorts</option>
                      <option value={3}>3 Shorts</option>
                      <option value={4}>4 Shorts</option>
                      <option value={5}>5 Shorts</option>
                    </select>
                    <input
                      type="text"
                      value={focusTopic}
                      onChange={(e) => setFocusTopic(e.target.value)}
                      placeholder="Optional topic focus..."
                      className="px-2.5 py-1 rounded-md border border-zinc-200 text-xs w-44"
                    />
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      disabled={Boolean(analyzingStage)}
                      onClick={handleRunPodcastAiAnalysis}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-zinc-950 hover:bg-zinc-800 text-white text-xs font-semibold cursor-pointer disabled:opacity-60"
                    >
                      {analyzingStage ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      ) : (
                        <Sparkles className="w-3.5 h-3.5" />
                      )}
                      {analyzingStage || 'AI Analyze & Generate Shorts'}
                    </button>

                    <button
                      type="button"
                      onClick={() => {
                        const st = Number(
                          Math.min(Math.max(0, activeProject.duration - 15), currentTime).toFixed(2)
                        );
                        const en = Number(Math.min(activeProject.duration, st + 35).toFixed(2));
                        const custom: PodcastShortProject = {
                          id: `pshort_c_${Date.now().toString(36)}`,
                          title: `Custom Short ${session.shorts.length + 1}`,
                          reason: 'Manual timeline selection',
                          viralityScore: 85,
                          startTime: st,
                          endTime: en,
                          aspectRatio: '9:16',
                          fps: 30,
                          quality: '1080p',
                          shots: buildAutoCameraShots({
                            clipStart: st,
                            clipEnd: en,
                            dialogue: session.fullDialogue,
                            speakers: session.speakers,
                            autoEdit: true,
                          }),
                          broll: [],
                          dialogue: session.fullDialogue.filter(
                            (d) => d.end > st && d.start < en
                          ),
                          subtitles: createDefaultPodcastSubtitles(),
                          watermark: activeShort?.watermark
                            ? { ...activeShort.watermark }
                            : createDefaultPodcastWatermark(),
                          fx: createDefaultPodcastFx(),
                        };
                        persistSession({
                          ...session,
                          shorts: [...session.shorts, custom],
                          activeShortId: custom.id,
                        });
                        setCurrentTime(custom.startTime);
                        setSeekRequest({ time: custom.startTime, seq: Date.now() });
                      }}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-zinc-200 bg-white hover:bg-zinc-100 text-xs font-semibold cursor-pointer"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      New Short
                    </button>
                  </div>
                </div>

                {/* Short Clips Strip */}
                <div className="flex items-center gap-2 overflow-x-auto pb-0.5">
                  {session.shorts.map((sh) => {
                    const isAct = sh.id === activeShort.id;
                    return (
                      <button
                        key={sh.id}
                        type="button"
                        onClick={() => {
                          setIsPlaying(false);
                          persistSession({ ...session, activeShortId: sh.id });
                          setCurrentTime(sh.startTime);
                          setSeekRequest({ time: sh.startTime, seq: Date.now() });
                          setSelectedShotId(sh.shots[0]?.id || null);
                          setSelectedBrollId(sh.broll[0]?.id || null);
                          setSelectedTurnId(sh.dialogue[0]?.id || null);
                        }}
                        className={`shrink-0 px-3 py-1.5 rounded-lg border text-left transition-colors cursor-pointer max-w-[240px] ${
                          isAct
                            ? 'border-zinc-950 bg-zinc-950 text-white'
                            : 'border-zinc-200 bg-zinc-50 hover:bg-zinc-100 text-zinc-900'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-xs font-semibold truncate">{sh.title}</span>
                          <span className="text-[10px] font-mono opacity-75 tabular-nums">
                            {Math.round(sh.endTime - sh.startTime)}s
                          </span>
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Center Stage: Left 9:16 Podcast Preview + Export | Right Multi-Tool Inspector */}
              <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
                <div className="lg:col-span-5 rounded-xl border border-zinc-200 bg-white p-3.5 space-y-3">
                  <PodcastPreviewCanvas
                    project={activeProject}
                    short={activeShort}
                    speakers={session.speakers}
                    waveformPeaks={session.waveformPeaks}
                    currentTime={currentTime}
                    isPlaying={isPlaying}
                    onTimeUpdate={setCurrentTime}
                    onPlayPause={setIsPlaying}
                    seekRequest={seekRequest}
                    onUpdateFx={(fxPatch) =>
                      updateActiveShort({ fx: { ...activeShort.fx, ...fxPatch } })
                    }
                    selectedSpeakerId={selectedSpeakerId}
                  />

                  {/* Short Range & Export Controls */}
                  <div className="pt-2 border-t border-zinc-200 space-y-2.5">
                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                      <label className="space-y-1 text-[10px] font-medium text-zinc-600">
                        <span>Start (s)</span>
                        <input
                          type="number"
                          step={0.5}
                          value={activeShort.startTime}
                          onChange={(e) => {
                            const v = Math.max(0, Math.min(activeShort.endTime - 2, Number(e.target.value) || 0));
                            updateActiveShort({ startTime: v });
                          }}
                          className="w-full px-2 py-1 rounded border border-zinc-200 text-xs font-mono text-zinc-950"
                        />
                      </label>
                      <label className="space-y-1 text-[10px] font-medium text-zinc-600">
                        <span>End (s)</span>
                        <input
                          type="number"
                          step={0.5}
                          value={activeShort.endTime}
                          onChange={(e) => {
                            const v = Math.min(
                              activeProject.duration,
                              Math.max(activeShort.startTime + 2, Number(e.target.value) || 0)
                            );
                            updateActiveShort({ endTime: v });
                          }}
                          className="w-full px-2 py-1 rounded border border-zinc-200 text-xs font-mono text-zinc-950"
                        />
                      </label>
                      <label className="space-y-1 text-[10px] font-medium text-zinc-600">
                        <span>Resolution</span>
                        <select
                          value={activeShort.quality}
                          onChange={(e) =>
                            updateActiveShort({ quality: e.target.value as ExportQuality })
                          }
                          className="w-full px-2 py-1 rounded border border-zinc-200 text-xs bg-white text-zinc-950"
                        >
                          <option value="1080p">1080×1920</option>
                          <option value="720p">720×1280</option>
                        </select>
                      </label>
                      <label className="space-y-1 text-[10px] font-medium text-zinc-600">
                        <span>Frame Rate</span>
                        <select
                          value={activeShort.fps}
                          onChange={(e) =>
                            updateActiveShort({ fps: Number(e.target.value) as 24 | 30 | 60 })
                          }
                          className="w-full px-2 py-1 rounded border border-zinc-200 text-xs bg-white text-zinc-950"
                        >
                          <option value={30}>30 FPS</option>
                          <option value={60}>60 FPS</option>
                          <option value={24}>24 FPS</option>
                        </select>
                      </label>
                    </div>

                    <button
                      type="button"
                      disabled={Boolean(exportStatus?.active)}
                      onClick={handleExportPodcastShort}
                      className="w-full inline-flex items-center justify-center gap-2 py-2.5 px-4 rounded-lg bg-zinc-950 hover:bg-zinc-800 text-white text-xs font-semibold cursor-pointer disabled:opacity-60"
                    >
                      {exportStatus?.active ? (
                        <Loader2 className="w-4 h-4 animate-spin" />
                      ) : (
                        <Download className="w-4 h-4" />
                      )}
                      {exportStatus?.active
                        ? exportStatus.stage
                        : `Export ${activeShort.quality} 9:16 Podcast Short MP4`}
                    </button>

                    {exportStatus?.active && (
                      <div className="w-full h-1.5 bg-zinc-100 rounded-full overflow-hidden">
                        <div
                          className="h-full bg-zinc-950 transition-all duration-300"
                          style={{ width: `${exportStatus.progress}%` }}
                        />
                      </div>
                    )}

                    {exportStatus?.result && (
                      <div className="rounded-lg border border-emerald-200 bg-emerald-50 p-2.5 flex items-center justify-between gap-2 text-xs">
                        <div className="flex items-center gap-1.5 text-emerald-900 font-semibold min-w-0">
                          <CheckCircle2 className="w-4 h-4 text-emerald-700 shrink-0" />
                          <span className="truncate">{exportStatus.result.filename}</span>
                        </div>
                        <a
                          href={mediaUrl(exportStatus.result.downloadUrl)}
                          download={exportStatus.result.filename}
                          className="px-2.5 py-1 rounded bg-emerald-700 text-white font-semibold hover:bg-emerald-800 shrink-0"
                        >
                          Download MP4
                        </a>
                      </div>
                    )}
                  </div>
                </div>

                {/* Right Multi-Tool Inspector */}
                <div className="lg:col-span-7">
                  <PodcastInspectorPanels
                    projectId={activeProject.id}
                    hasVideo={activeProject.hasVideo !== false}
                    aiMode={aiMode}
                    activeTab={inspectorTab}
                    onTabChange={setInspectorTab}
                    speakers={session.speakers}
                    selectedSpeakerId={selectedSpeakerId}
                    onSelectSpeaker={setSelectedSpeakerId}
                    onUpdateSpeakers={handleUpdateSpeakers}
                    onDetectFaces={handleDetectFaces}
                    detectingFaces={detectingFaces}
                    short={activeShort}
                    onUpdateShort={updateActiveShort}
                    selectedShotId={selectedShotId}
                    onSelectShot={setSelectedShotId}
                    selectedBrollId={selectedBrollId}
                    onSelectBroll={setSelectedBrollId}
                    selectedTurnId={selectedTurnId}
                    onSelectTurn={setSelectedTurnId}
                    brandingPresets={brandingPresets}
                    onRefreshBrandingPresets={loadBrandingPresets}
                    onNotifyError={setErrorBanner}
                  />
                </div>
              </div>

              {/* Bottom Dock: Editable 8-Track Podcast Multitrack Timeline */}
              <PodcastTimeline
                duration={activeProject.duration}
                short={activeShort}
                speakers={session.speakers}
                waveformPeaks={session.waveformPeaks}
                currentTime={currentTime}
                selectedShotId={selectedShotId}
                selectedBrollId={selectedBrollId}
                selectedTurnId={selectedTurnId}
                onSeek={(t) => {
                  setCurrentTime(t);
                  setSeekRequest({ time: t, seq: Date.now() });
                }}
                onSelectShot={(id) => {
                  setSelectedShotId(id);
                  setInspectorTab('camera');
                }}
                onSelectBroll={(id) => {
                  setSelectedBrollId(id);
                  setInspectorTab('broll');
                }}
                onSelectTurn={(id) => {
                  setSelectedTurnId(id);
                  setInspectorTab('subtitles');
                }}
                onUpdateShots={(shots) =>
                  updateActiveShort({
                    shots,
                    fx: { ...activeShort.fx, cameraAutoEdit: false },
                  })
                }
                onUpdateBroll={(broll) => updateActiveShort({ broll })}
                onUpdateDialogue={(dialogue) => updateActiveShort({ dialogue })}
                onUpdateFx={(fxPatch) =>
                  updateActiveShort({ fx: { ...activeShort.fx, ...fxPatch } })
                }
              />
            </div>
          )}
        </>
      )}
    </div>
  );
};
