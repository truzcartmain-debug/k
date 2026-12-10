import React, { useRef, useState } from 'react';
import {
  Film,
  FolderOpen,
  Play,
  Sparkles,
  Trash2,
  Upload,
  AlertCircle,
  Clock,
  SlidersHorizontal,
  Mic,
  Tv,
  RefreshCw,
  Crown,
  Cpu,
  HardDrive,
  ShieldCheck,
  Gamepad2,
} from 'lucide-react';
import {
  AiExecutionMode,
  AiModelOption,
  AiProviderStatus,
  AnalysisSettings,
  AspectRatio,
  AuthUser,
  SavedClipPreset,
  TargetDuration,
  VideoMode,
  VideoProject,
} from '../types';
import { formatBytes, formatDurationLabel } from '../utils/format';
import { apiUrl } from '../lib/api';
import { describePresetSettings } from '../lib/presets';
import { AI_EDIT_STYLES } from '../lib/autoEditTimeline';

interface UploadWorkspaceProps {
  projects: VideoProject[];
  activeProjectId: string | null;
  settings: AnalysisSettings;
  onSettingsChange: (next: AnalysisSettings) => void;
  autoAnalyze: boolean;
  onAutoAnalyzeChange: (next: boolean) => void;
  savedPresets?: SavedClipPreset[];
  selectedPresetId?: string;
  onSelectPresetId?: (presetId: string) => void;
  authUser?: AuthUser | null;
  onOpenAuth?: () => void;
  onUploadFile: (file: File) => void;
  onLoadSample: () => void;
  onSelectProject: (project: VideoProject) => void;
  onDeleteProject: (projectId: string) => void;
  uploadProgress: { active: boolean; percent: number; loadedBytes: number; totalBytes: number; fileName: string; speedBps?: number } | null;
  analyzingStage: string | null;
  sampleLoading: boolean;
  errorMessage: string | null;
  onDismissError: () => void;
  fileInputRef: React.RefObject<HTMLInputElement | null>;
  aiModels?: AiModelOption[];
  aiModel?: string;
  onAiModelChange?: (modelId: string) => void;
  aiMode?: AiExecutionMode;
  onAiModeChange?: (mode: AiExecutionMode) => void;
  onProbeModels?: () => void;
  probingModels?: boolean;
  aiProviderStatus?: AiProviderStatus;
}

export function UploadWorkspace({
  projects,
  activeProjectId,
  settings,
  onSettingsChange,
  autoAnalyze,
  onAutoAnalyzeChange,
  savedPresets = [],
  selectedPresetId = '',
  onSelectPresetId,
  authUser = null,
  onOpenAuth,
  onUploadFile,
  onLoadSample,
  onSelectProject,
  onDeleteProject,
  uploadProgress,
  analyzingStage,
  sampleLoading,
  errorMessage,
  onDismissError,
  fileInputRef,
  aiModels = [],
  aiModel = 'auto',
  onAiModelChange,
  aiMode = 'normal',
  onAiModeChange,
  onProbeModels,
  probingModels = false,
  aiProviderStatus,
}: UploadWorkspaceProps) {
  const [isDragging, setIsDragging] = useState(false);
  const dragDepth = useRef(0);

  const isBusy = Boolean(uploadProgress?.active || analyzingStage || sampleLoading);

  const handleDragEnter = (e: React.DragEvent) => {
    e.preventDefault();
    dragDepth.current += 1;
    setIsDragging(true);
  };

  const handleDragLeave = (e: React.DragEvent) => {
    e.preventDefault();
    dragDepth.current -= 1;
    if (dragDepth.current <= 0) {
      dragDepth.current = 0;
      setIsDragging(false);
    }
  };

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault();
    dragDepth.current = 0;
    setIsDragging(false);
    if (isBusy) return;
    const file = e.dataTransfer.files?.[0];
    if (file) {
      onUploadFile(file);
    }
  };

  const durationOptions: Array<{ id: TargetDuration; label: string }> = [
    { id: 'auto', label: 'Auto (15–55s)' },
    { id: '7-17s', label: '7s – 17s (Shorts)' },
    { id: 'short', label: 'Short (<30s)' },
    { id: 'medium', label: 'Medium (30–60s)' },
    { id: 'long', label: 'Long (60–90s)' },
  ];

  const aspectOptions: Array<{ id: AspectRatio; label: string }> = [
    { id: '9:16', label: '9:16 Vertical' },
    { id: '1:1', label: '1:1 Square' },
    { id: '16:9', label: '16:9 Landscape' },
  ];

  return (
    <div className="max-w-[1240px] mx-auto px-4 sm:px-6 py-6 sm:py-9 space-y-8 sm:space-y-10">
      {/* Error Alert */}
      {errorMessage && (
        <div
          role="alert"
          className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800"
        >
          <div className="flex items-start gap-3">
            <AlertCircle className="w-4 h-4 text-red-600 shrink-0 mt-0.5" aria-hidden="true" />
            <span>{errorMessage}</span>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            {onAiModeChange && aiMode !== 'resilient' && (
              <button
                type="button"
                onClick={() => {
                  onAiModeChange('resilient');
                  onDismissError();
                }}
                className="px-2.5 py-1 rounded-md bg-zinc-950 hover:bg-zinc-800 text-xs font-semibold text-white whitespace-nowrap cursor-pointer"
              >
                Use Smart Hybrid Mode
              </button>
            )}
            {onAiModeChange && aiMode !== 'offline' && (
              <button
                type="button"
                onClick={() => {
                  onAiModeChange('offline');
                  onDismissError();
                }}
                className="px-2.5 py-1 rounded-md border border-red-300 bg-white hover:bg-red-100 text-xs font-semibold text-red-800 whitespace-nowrap cursor-pointer"
              >
                Offline Mode (No AI)
              </button>
            )}
            <button
              type="button"
              onClick={onDismissError}
              className="text-xs font-medium text-red-700 hover:text-red-950 whitespace-nowrap shrink-0 cursor-pointer"
            >
              Dismiss
            </button>
          </div>
        </div>
      )}

      {/* Hero Split: Dropzone + Clean Clipping Preferences */}
      <section className="grid grid-cols-1 lg:grid-cols-12 gap-6 sm:gap-8 items-stretch">
        <div className="lg:col-span-7 flex flex-col justify-between space-y-5 sm:space-y-6">
          <div className="space-y-2.5 sm:space-y-3">
            <h1 className="text-2xl sm:text-4xl font-bold tracking-tight text-zinc-950 leading-[1.12] [text-wrap:balance] max-w-xl">
              Turn long videos into ready-to-post viral clips.
            </h1>
            <p className="text-sm sm:text-base text-zinc-600 max-w-xl leading-relaxed">
              Upload an MP4, MOV, or WebM from your device. KlipCut finds high-retention hooks,
              reframes subjects, generates synced captions, and exports crisp MP4 reels.
            </p>
          </div>

          {/* Workflow Mode Selector */}
          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold text-zinc-900">1. Choose Workflow</span>
              <span className="text-[11px] text-zinc-500">Tailors Studio tools</span>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
              {(
                [
                  {
                    id: 'standard',
                    title: 'Voiceover / Reels',
                    desc: 'Auto SFX, synced captions, hook banner & CC grade',
                    icon: Mic,
                  },
                  {
                    id: 'streamer',
                    title: 'Streamer / Reaction',
                    desc: 'Facecam split-screen, templates, ending stamps & SFX',
                    icon: Tv,
                  },
                  {
                    id: 'gaming-hook',
                    title: 'Gaming Hook',
                    desc: 'Static top white hook bar, normal footage, zero zoom or FX',
                    icon: Gamepad2,
                  },
                ] as Array<{ id: VideoMode; title: string; desc: string; icon: typeof Mic }>
              ).map((modeOpt) => {
                const active = (settings.videoMode || 'standard') === modeOpt.id;
                const Icon = modeOpt.icon;
                return (
                  <button
                    key={modeOpt.id}
                    type="button"
                    onClick={() =>
                      onSettingsChange({
                        ...settings,
                        videoMode: modeOpt.id,
                        autoEditStyle:
                          modeOpt.id === 'gaming-hook' ? undefined : settings.autoEditStyle,
                      })
                    }
                    className={`text-left rounded-xl border p-3.5 transition-all cursor-pointer flex items-start gap-3 ${
                      active
                        ? 'bg-zinc-950 border-zinc-950 text-white'
                        : 'bg-white border-zinc-200 text-zinc-900 hover:border-zinc-400'
                    }`}
                  >
                    <div
                      className={`w-8 h-8 rounded-lg flex items-center justify-center shrink-0 ${
                        active
                          ? 'bg-white text-zinc-950'
                          : 'bg-zinc-100 text-zinc-700 border border-zinc-200'
                      }`}
                    >
                      <Icon className="w-4 h-4" aria-hidden="true" />
                    </div>
                    <div className="min-w-0">
                      <p
                        className={`text-xs font-semibold leading-tight ${
                          active ? 'text-white' : 'text-zinc-950'
                        }`}
                      >
                        {modeOpt.title}
                      </p>
                      <p
                        className={`text-[11px] mt-1 leading-snug ${
                          active ? 'text-zinc-300' : 'text-zinc-500'
                        }`}
                      >
                        {modeOpt.desc}
                      </p>
                    </div>
                  </button>
                );
              })}
            </div>

            {/* Optional AI Auto-Edit Style Preset */}
            <div className="pt-1 space-y-1.5">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold text-zinc-900">
                  2. AI Auto-Edit Style
                </span>
                <span className="text-[11px] text-zinc-500">
                  {settings.autoEditStyle
                    ? 'Builds full edit timeline'
                    : (settings.videoMode || 'standard') === 'gaming-hook'
                    ? 'Keep unselected for zero zoom'
                    : 'Optional'}
                </span>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                {AI_EDIT_STYLES.map((styleOpt) => {
                  const active = settings.autoEditStyle === styleOpt.id;
                  return (
                    <button
                      key={styleOpt.id}
                      type="button"
                      onClick={() =>
                        onSettingsChange({
                          ...settings,
                          autoEditStyle: active ? undefined : styleOpt.id,
                          videoMode: active
                            ? settings.videoMode
                            : styleOpt.recommendedVideoMode,
                        })
                      }
                      className={`text-left rounded-xl border p-2.5 transition-colors cursor-pointer ${
                        active
                          ? 'bg-zinc-950 border-zinc-950 text-white'
                          : 'bg-white border-zinc-200 text-zinc-900 hover:border-zinc-400'
                      }`}
                    >
                      <p
                        className={`text-xs font-semibold leading-tight ${
                          active ? 'text-white' : 'text-zinc-950'
                        }`}
                      >
                        {styleOpt.label}
                      </p>
                      <p
                        className={`text-[10px] mt-1 leading-snug ${
                          active ? 'text-zinc-300' : 'text-zinc-500'
                        }`}
                      >
                        {styleOpt.highlights.slice(0, 3).join(' · ')}
                      </p>
                    </button>
                  );
                })}
              </div>
            </div>
          </div>

          {/* Drag & Drop Upload Box */}
          <div
            onDragEnter={handleDragEnter}
            onDragOver={(e) => e.preventDefault()}
            onDragLeave={handleDragLeave}
            onDrop={handleDrop}
            className={`relative rounded-xl border-2 border-dashed p-6 sm:p-8 transition-colors flex flex-col items-center justify-center text-center min-h-[210px] sm:min-h-[235px] ${
              isDragging
                ? 'border-zinc-950 bg-zinc-100'
                : 'border-zinc-300 bg-white hover:border-zinc-950'
            }`}
          >
            <input
              ref={fileInputRef}
              type="file"
              accept="video/*,.mp4,.mov,.webm,.mkv,.m4v"
              className="hidden"
              onChange={(e) => {
                const file = e.target.files?.[0];
                if (file) {
                  onUploadFile(file);
                  e.target.value = '';
                }
              }}
            />

            {uploadProgress?.active ? (
              <div className="w-full max-w-md space-y-4">
                <div className="flex items-center justify-between text-sm">
                  <span className="font-medium text-zinc-950 truncate max-w-[260px]">
                    Uploading {uploadProgress.fileName}
                  </span>
                  <span className="font-mono text-xs text-zinc-950 font-semibold tabular-nums">
                    {uploadProgress.percent}%
                  </span>
                </div>
                <div className="h-2 w-full rounded-full bg-zinc-200 overflow-hidden">
                  <div
                    className="h-full bg-zinc-950 transition-all duration-150"
                    style={{ width: `${uploadProgress.percent}%` }}
                  />
                </div>
                <p className="text-xs font-mono text-zinc-500 tabular-nums">
                  {formatBytes(uploadProgress.loadedBytes)} / {formatBytes(uploadProgress.totalBytes)}
                  {uploadProgress.speedBps && uploadProgress.speedBps > 0
                    ? ` · ${(uploadProgress.speedBps / (1024 * 1024)).toFixed(1)} MB/s`
                    : ''}
                </p>
              </div>
            ) : analyzingStage ? (
              <div className="w-full max-w-md space-y-4">
                <div className="w-10 h-10 mx-auto rounded-lg bg-zinc-950 text-white flex items-center justify-center">
                  <Sparkles className="w-5 h-5 animate-pulse" aria-hidden="true" />
                </div>
                <div className="space-y-1">
                  <p className="text-sm font-semibold text-zinc-950">{analyzingStage}</p>
                  <p className="text-xs text-zinc-500">
                    Analyzing speech cadence, hooks, framing, and beat-by-beat captions
                  </p>
                </div>
                <div className="h-1.5 w-full rounded-full bg-zinc-200 overflow-hidden">
                  <div className="h-full w-2/3 bg-zinc-950 rounded-full animate-pulse" />
                </div>
              </div>
            ) : (
              <>
                <div className="w-12 h-12 rounded-xl bg-zinc-100 border border-zinc-200 flex items-center justify-center mb-4 text-zinc-950">
                  <Upload className="w-5 h-5" aria-hidden="true" />
                </div>
                <p className="text-base font-semibold text-zinc-950">
                  Drag and drop your video here
                </p>
                <p className="text-xs text-zinc-500 mt-1 mb-5">
                  MP4, MOV, WebM, MKV · Mode:{' '}
                  <span className="font-semibold text-zinc-900">
                    {(settings.videoMode || 'standard') === 'streamer'
                      ? 'Streamer / Reaction'
                      : (settings.videoMode || 'standard') === 'gaming-hook'
                      ? 'Gaming Hook'
                      : 'Voiceover / Reels'}
                  </span>
                </p>
                <div className="flex flex-col sm:flex-row flex-wrap items-stretch sm:items-center justify-center gap-2.5 sm:gap-3 w-full sm:w-auto">
                  <button
                    type="button"
                    disabled={isBusy}
                    onClick={() => fileInputRef.current?.click()}
                    className="inline-flex items-center justify-center gap-2 px-5 py-3 sm:py-2.5 min-h-[44px] sm:min-h-0 rounded-lg bg-zinc-950 hover:bg-zinc-800 text-white text-sm font-semibold transition-colors cursor-pointer disabled:opacity-50 whitespace-nowrap shrink-0"
                  >
                    <FolderOpen className="w-4 h-4" aria-hidden="true" />
                    <span>Choose File from Device</span>
                  </button>
                  <button
                    type="button"
                    disabled={isBusy}
                    onClick={onLoadSample}
                    className="inline-flex items-center justify-center gap-2 px-4 py-3 sm:py-2.5 min-h-[44px] sm:min-h-0 rounded-lg border border-zinc-300 bg-white hover:bg-zinc-100 text-zinc-900 text-sm font-medium transition-colors cursor-pointer disabled:opacity-50 whitespace-nowrap shrink-0"
                  >
                    <Play className="w-3.5 h-3.5 text-zinc-900" aria-hidden="true" />
                    <span>{sampleLoading ? 'Creating Sample...' : 'Try Sample Video'}</span>
                  </button>
                </div>
              </>
            )}
          </div>
        </div>

        {/* Right Column: Clean Hairline Clipping Preferences */}
        <div className="lg:col-span-5 rounded-xl border border-zinc-200 bg-white p-5 sm:p-6 flex flex-col justify-between space-y-5">
          <div className="space-y-4">
            <div className="flex items-center justify-between border-b border-zinc-200 pb-3.5">
              <div className="flex items-center gap-2">
                <SlidersHorizontal className="w-4 h-4 text-zinc-900" aria-hidden="true" />
                <h2 className="text-sm font-semibold text-zinc-950">Clipping Preferences</h2>
              </div>
              <span className="text-xs text-zinc-500">Applied on upload</span>
            </div>

            {/* Target Clip Length */}
            <div className="space-y-2">
              <label className="block text-xs font-medium text-zinc-700">
                Target Clip Length
              </label>
              <div className="grid grid-cols-2 gap-1.5">
                {durationOptions.map((opt) => {
                  const active = settings.targetDuration === opt.id;
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => {
                        if (opt.id === '7-17s') {
                          onSettingsChange({
                            ...settings,
                            targetDuration: '7-17s',
                            minDuration: 7,
                            maxDuration: 17,
                          });
                        } else if (
                          settings.targetDuration === '7-17s' &&
                          settings.minDuration === 7 &&
                          settings.maxDuration === 17
                        ) {
                          onSettingsChange({
                            ...settings,
                            targetDuration: opt.id,
                            minDuration: 0,
                            maxDuration: 0,
                          });
                        } else {
                          onSettingsChange({ ...settings, targetDuration: opt.id });
                        }
                      }}
                      className={`px-3 py-2 rounded-lg text-xs font-medium text-left transition-colors cursor-pointer whitespace-nowrap border ${
                        active
                          ? 'bg-zinc-950 text-white border-zinc-950 font-semibold'
                          : 'bg-white text-zinc-700 border-zinc-200 hover:border-zinc-400 hover:text-zinc-950'
                      }`}
                    >
                      {opt.label}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Minimum Clip Length */}
            <div className="space-y-2">
              <div className="flex items-center justify-between text-xs">
                <label className="font-medium text-zinc-700">Minimum Clip Length</label>
                <span className="font-mono text-zinc-950 font-semibold tabular-nums">
                  {settings.minDuration === 0 ? 'Auto' : `${settings.minDuration}s min`}
                </span>
              </div>
              <div className="grid grid-cols-4 sm:grid-cols-7 gap-1.5">
                {[
                  { value: 0, label: 'Auto' },
                  { value: 5, label: '5s' },
                  { value: 7, label: '7s' },
                  { value: 10, label: '10s' },
                  { value: 15, label: '15s' },
                  { value: 20, label: '20s' },
                  { value: 30, label: '30s' },
                ].map((opt) => {
                  const active = settings.minDuration === opt.value;
                  return (
                    <button
                      key={opt.value}
                      type="button"
                      onClick={() => {
                        const curMax = settings.maxDuration || 0;
                        const nextMax = curMax > 0 && opt.value > curMax ? opt.value : curMax;
                        onSettingsChange({
                          ...settings,
                          minDuration: opt.value,
                          maxDuration: nextMax,
                        });
                      }}
                      className={`px-2 py-2 sm:py-1.5 min-h-[38px] sm:min-h-0 rounded-lg text-xs font-mono text-center transition-colors cursor-pointer whitespace-nowrap tabular-nums border ${
                        active
                          ? 'bg-zinc-950 text-white border-zinc-950 font-semibold'
                          : 'bg-white text-zinc-700 border-zinc-200 hover:border-zinc-400'
                      }`}
                    >
                      {opt.label}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Maximum Clip Length */}
            <div className="space-y-2">
              <div className="flex items-center justify-between text-xs">
                <label className="font-medium text-zinc-700">Maximum Clip Length</label>
                <span className="font-mono text-zinc-950 font-semibold tabular-nums">
                  {(settings.maxDuration || 0) === 0 ? 'Auto' : `${settings.maxDuration}s max`}
                </span>
              </div>
              <div className="grid grid-cols-4 sm:grid-cols-7 gap-1.5">
                {[
                  { value: 0, label: 'Auto' },
                  { value: 17, label: '17s' },
                  { value: 25, label: '25s' },
                  { value: 30, label: '30s' },
                  { value: 45, label: '45s' },
                  { value: 60, label: '60s' },
                  { value: 90, label: '90s' },
                ].map((opt) => {
                  const active = (settings.maxDuration || 0) === opt.value;
                  return (
                    <button
                      key={opt.value}
                      type="button"
                      onClick={() => {
                        const nextMin =
                          opt.value > 0 && settings.minDuration > opt.value
                            ? opt.value
                            : settings.minDuration;
                        onSettingsChange({
                          ...settings,
                          minDuration: nextMin,
                          maxDuration: opt.value,
                        });
                      }}
                      className={`px-2 py-2 sm:py-1.5 min-h-[38px] sm:min-h-0 rounded-lg text-xs font-mono text-center transition-colors cursor-pointer whitespace-nowrap tabular-nums border ${
                        active
                          ? 'bg-zinc-950 text-white border-zinc-950 font-semibold'
                          : 'bg-white text-zinc-700 border-zinc-200 hover:border-zinc-400'
                      }`}
                    >
                      {opt.label}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Default Aspect Ratio */}
            <div className="space-y-2">
              <label className="block text-xs font-medium text-zinc-700">
                Default Aspect Ratio
              </label>
              <div className="grid grid-cols-3 gap-1.5">
                {aspectOptions.map((opt) => {
                  const active = settings.aspectRatio === opt.id;
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => onSettingsChange({ ...settings, aspectRatio: opt.id })}
                      className={`px-2 sm:px-3 py-2 min-h-[40px] sm:min-h-0 rounded-lg text-[11px] sm:text-xs font-medium text-center transition-colors cursor-pointer whitespace-nowrap truncate border ${
                        active
                          ? 'bg-zinc-950 text-white border-zinc-950 font-semibold'
                          : 'bg-white text-zinc-700 border-zinc-200 hover:border-zinc-400'
                      }`}
                    >
                      {opt.label}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Min / Max Viral Clips */}
            <div className="grid grid-cols-2 gap-4 pt-1">
              <div className="space-y-1.5">
                <div className="flex items-center justify-between text-xs">
                  <label htmlFor="min-clips-range" className="font-medium text-zinc-700">
                    Min Clips
                  </label>
                  <span className="font-mono text-zinc-950 font-semibold tabular-nums">
                    {settings.minClips}
                  </span>
                </div>
                <input
                  id="min-clips-range"
                  type="range"
                  min={1}
                  max={8}
                  step={1}
                  value={settings.minClips}
                  onChange={(e) => {
                    const nextMin = Number(e.target.value);
                    onSettingsChange({
                      ...settings,
                      minClips: nextMin,
                      maxClips: Math.max(settings.maxClips, nextMin),
                    });
                  }}
                  className="w-full accent-zinc-950 cursor-pointer"
                />
              </div>

              <div className="space-y-1.5">
                <div className="flex items-center justify-between text-xs">
                  <label htmlFor="max-clips-range" className="font-medium text-zinc-700">
                    Max Clips
                  </label>
                  <span className="font-mono text-zinc-950 font-semibold tabular-nums">
                    {settings.maxClips}
                  </span>
                </div>
                <input
                  id="max-clips-range"
                  type="range"
                  min={1}
                  max={10}
                  step={1}
                  value={settings.maxClips}
                  onChange={(e) => {
                    const nextMax = Number(e.target.value);
                    onSettingsChange({
                      ...settings,
                      maxClips: nextMax,
                      minClips: Math.min(settings.minClips, nextMax),
                    });
                  }}
                  className="w-full accent-zinc-950 cursor-pointer"
                />
              </div>
            </div>

            {/* Topic Focus */}
            <div className="space-y-1.5">
              <label htmlFor="focus-topic" className="block text-xs font-medium text-zinc-700">
                Focus Keywords (optional)
              </label>
              <input
                id="focus-topic"
                type="text"
                value={settings.focusTopic}
                onChange={(e) => onSettingsChange({ ...settings, focusTopic: e.target.value })}
                placeholder="e.g. pricing mistakes, product demo, funny stories"
                className="w-full rounded-lg border border-zinc-200 bg-zinc-50 px-3 py-2 text-xs text-zinc-950 placeholder:text-zinc-400 focus:outline-none focus:border-zinc-950 focus:bg-white"
              />
            </div>

            {/* AI Execution Mode & Model Selection */}
            {(onAiModeChange || onAiModelChange) && (
              <div className="space-y-2.5 pt-1">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-medium text-zinc-700">AI &amp; Editing Mode</span>
                  {aiMode === 'offline' ? (
                    <span className="text-[11px] font-mono text-zinc-600">
                      Offline · Zero AI Calls
                    </span>
                  ) : (
                    aiProviderStatus && (
                      <span className="text-[11px] font-mono text-zinc-500">
                        {aiProviderStatus.hasGeminiKey ||
                        aiProviderStatus.hasOpenAiKey ||
                        aiProviderStatus.hasGroqKey
                          ? `${[
                              aiProviderStatus.hasGeminiKey ? 'Gemini' : null,
                              aiProviderStatus.hasOpenAiKey ? 'OpenAI' : null,
                              aiProviderStatus.hasGroqKey ? 'Groq' : null,
                            ]
                              .filter(Boolean)
                              .join(' + ')} Ready`
                          : 'No Key Configured'}
                      </span>
                    )
                  )}
                </div>

                {onAiModeChange && (
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5">
                    {(
                      [
                        {
                          id: 'normal',
                          title: 'Normal',
                          desc: 'Auto healthy non-limited model',
                          icon: Cpu,
                        },
                        {
                          id: 'pro',
                          title: 'Pro Mode',
                          desc: 'Flagship models & deep frames',
                          icon: Crown,
                        },
                        {
                          id: 'resilient',
                          title: 'Smart Hybrid',
                          desc: 'AI + auto local spike fallback',
                          icon: ShieldCheck,
                        },
                        {
                          id: 'offline',
                          title: 'Offline',
                          desc: 'Local edit without AI models',
                          icon: HardDrive,
                        },
                      ] as Array<{
                        id: AiExecutionMode;
                        title: string;
                        desc: string;
                        icon: typeof Cpu;
                      }>
                    ).map((opt) => {
                      const active = aiMode === opt.id;
                      const ModeIcon = opt.icon;
                      return (
                        <button
                          key={opt.id}
                          type="button"
                          onClick={() => onAiModeChange(opt.id)}
                          className={`text-left rounded-lg border p-2 transition-colors cursor-pointer ${
                            active
                              ? 'bg-zinc-950 border-zinc-950 text-white'
                              : 'bg-zinc-50/70 border-zinc-200 text-zinc-900 hover:border-zinc-400 hover:bg-white'
                          }`}
                        >
                          <div className="flex items-center gap-1.5">
                            <ModeIcon
                              className={`w-3.5 h-3.5 shrink-0 ${
                                active ? 'text-white' : 'text-zinc-700'
                              }`}
                              aria-hidden="true"
                            />
                            <span className="text-[11px] font-semibold leading-none">
                              {opt.title}
                            </span>
                          </div>
                          <p
                            className={`text-[10px] mt-1 leading-tight ${
                              active ? 'text-zinc-300' : 'text-zinc-500'
                            }`}
                          >
                            {opt.desc}
                          </p>
                        </button>
                      );
                    })}
                  </div>
                )}

                {aiMode === 'offline' ? (
                  <div className="rounded-lg border border-zinc-200 bg-zinc-50 px-3 py-2.5 text-[11px] text-zinc-700 leading-relaxed">
                    <span className="font-semibold text-zinc-950">Offline Editing Active:</span>{' '}
                    No AI API models will be called. Videos are segmented locally via FFmpeg
                    speech intervals, and you can trim, reframe, add captions/hook text/SFX, and
                    export MP4s completely offline.
                  </div>
                ) : (
                  <div className="space-y-2">
                    {aiMode === 'resilient' && (
                      <div className="rounded-lg border border-zinc-200 bg-zinc-50 px-2.5 py-2 text-[11px] text-zinc-700 leading-snug">
                        <span className="font-semibold text-zinc-950">Smart Hybrid Active:</span>{' '}
                        Tries healthy AI across Gemini/OpenAI/Groq first and automatically falls
                        back to local speech processing if AI providers hit a demand spike.
                      </div>
                    )}
                    <div className="flex items-center justify-between gap-2 rounded-lg border border-zinc-200 bg-zinc-50 px-2.5 py-1.5">
                      <div className="min-w-0 text-[11px]">
                        <span className="text-zinc-500">
                          {aiMode === 'pro'
                            ? 'Pro target: '
                            : aiMode === 'resilient'
                              ? 'Hybrid target: '
                              : 'Best non-limited: '}
                        </span>
                        <span className="font-mono font-semibold text-zinc-950 truncate">
                          {aiModel !== 'auto'
                            ? aiModels.find((m) => m.id === aiModel)?.label || aiModel
                            : aiProviderStatus?.activeBestModel
                              ? aiModels.find((m) => m.id === aiProviderStatus.activeBestModel)
                                  ?.label || aiProviderStatus.activeBestModel
                              : 'Auto-selecting healthy model'}
                        </span>
                      </div>
                      {onProbeModels && (
                        <button
                          type="button"
                          disabled={probingModels}
                          onClick={onProbeModels}
                          className="inline-flex items-center gap-1 px-2 py-1 rounded border border-zinc-200 bg-white hover:bg-zinc-100 text-[10px] font-semibold text-zinc-800 whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-50"
                        >
                          <RefreshCw
                            className={`w-3 h-3 ${probingModels ? 'animate-spin' : ''}`}
                            aria-hidden="true"
                          />
                          <span>{probingModels ? 'Checking...' : 'Check Limits'}</span>
                        </button>
                      )}
                    </div>

                    {aiModels.filter((m) => m.id !== 'auto').length > 0 && (
                      <div className="flex flex-wrap gap-1">
                        {aiModels
                          .filter((m) => m.id !== 'auto')
                          .slice(0, 6)
                          .map((m) => {
                            const status = m.status || 'untested';
                            const statusBadgeClass =
                              status === 'available'
                                ? 'border-emerald-200 bg-emerald-50 text-emerald-800'
                                : status === 'limit_hit'
                                  ? 'border-red-200 bg-red-50 text-red-700'
                                  : status === 'overloaded'
                                    ? 'border-amber-200 bg-amber-50 text-amber-800'
                                    : 'border-zinc-200 bg-white text-zinc-600';
                            const statusText =
                              status === 'available'
                                ? 'OK'
                                : status === 'limit_hit'
                                  ? `Limit${m.cooldownRemainingSec ? ` ${m.cooldownRemainingSec}s` : ''}`
                                  : status === 'overloaded'
                                    ? `Busy${m.cooldownRemainingSec ? ` ${m.cooldownRemainingSec}s` : ''}`
                                    : 'Ready';
                            return (
                              <span
                                key={m.id}
                                title={m.description}
                                className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded border text-[10px] font-mono ${statusBadgeClass}`}
                              >
                                <span className="truncate max-w-[110px]">{m.label}</span>
                                <span className="font-semibold">· {statusText}</span>
                              </span>
                            );
                          })}
                      </div>
                    )}

                    {onAiModelChange && (
                      <select
                        id="ai-model-select"
                        aria-label="AI Model"
                        value={aiModels.some((m) => m.id === aiModel) ? aiModel : 'auto'}
                        onChange={(e) => onAiModelChange(e.target.value)}
                        className="w-full rounded-lg border border-zinc-200 bg-zinc-50 px-3 py-2 text-xs text-zinc-950 focus:outline-none focus:border-zinc-950 focus:bg-white cursor-pointer"
                      >
                        <option value="auto">
                          {aiMode === 'pro'
                            ? 'Auto (Pro — Best Flagship Models First)'
                            : aiMode === 'resilient'
                              ? 'Auto (Smart Hybrid — Cross-Provider + Spike Shield)'
                              : 'Auto (Normal — Best Available Non-Limited Model)'}
                        </option>
                        {(['gemini', 'openai', 'groq'] as const).map((providerKey) => {
                          const providerModels = aiModels.filter((m) => m.provider === providerKey);
                          if (providerModels.length === 0) return null;
                          const groupLabel =
                            providerKey === 'gemini'
                              ? 'Gemini API'
                              : providerKey === 'openai'
                                ? 'OpenAI'
                                : 'Groq';
                          return (
                            <optgroup key={providerKey} label={groupLabel}>
                              {providerModels.map((m) => {
                                const suffix =
                                  m.status === 'limit_hit'
                                    ? ' [Limit Hit]'
                                    : m.status === 'overloaded'
                                      ? ' [Busy]'
                                      : m.status === 'available'
                                        ? ' [Available]'
                                        : '';
                                return (
                                  <option key={m.id} value={m.id}>
                                    {m.label}
                                    {suffix}
                                  </option>
                                );
                              })}
                            </optgroup>
                          );
                        })}
                      </select>
                    )}
                  </div>
                )}
              </div>
            )}

            {savedPresets.length > 0 && onSelectPresetId && (
              <div>
                <label
                  htmlFor="upload-saved-preset"
                  className="block text-xs font-medium text-zinc-600 mb-1.5"
                >
                  Apply Saved Studio Preset (Facecam, Text, Captions &amp; FX)
                </label>
                <select
                  id="upload-saved-preset"
                  value={selectedPresetId}
                  onChange={(e) => onSelectPresetId(e.target.value)}
                  className="w-full rounded-lg border border-zinc-200 bg-zinc-50 px-3 py-2 text-xs text-zinc-950 focus:outline-none focus:border-zinc-950 focus:bg-white cursor-pointer"
                >
                  <option value="">Default — No preset override</option>
                  {savedPresets.map((preset) => (
                    <option key={preset.id} value={preset.id}>
                      {preset.name} ({describePresetSettings(preset.settings)})
                    </option>
                  ))}
                </select>
                {selectedPresetId && (
                  <p className="text-[11px] text-zinc-500 mt-1">
                    New clips created from this video will automatically use this preset.
                  </p>
                )}
              </div>
            )}

            {/* Clean Hairline Toggles */}
            <div className="divide-y divide-zinc-200 border border-zinc-200 rounded-lg bg-zinc-50/50">
              <label className="flex items-center justify-between gap-3 px-3 py-2.5 cursor-pointer">
                <div>
                  <span className="block text-xs font-medium text-zinc-900">
                    {aiMode === 'offline'
                      ? 'Auto-segment clips locally (Offline)'
                      : 'Auto-detect viral clips with AI'}
                  </span>
                  <span className="block text-[11px] text-zinc-500">
                    {aiMode === 'offline'
                      ? 'Splits video using local audio speech peaks without AI calls'
                      : 'Turn off for instant upload & manual clipping'}
                  </span>
                </div>
                <input
                  type="checkbox"
                  checked={autoAnalyze}
                  onChange={(e) => onAutoAnalyzeChange(e.target.checked)}
                  className="h-4 w-4 accent-zinc-950 rounded cursor-pointer"
                />
              </label>

              <label className="flex items-center justify-between gap-3 px-3 py-2.5 cursor-pointer">
                <div>
                  <span className="block text-xs font-medium text-zinc-900">
                    Auto-add Subtitles, Hook Text &amp; Color
                  </span>
                  <span className="block text-[11px] text-zinc-500">
                    Clips arrive styled and toggleable in Studio
                  </span>
                </div>
                <input
                  type="checkbox"
                  checked={settings.autoApplyAiEdits !== false}
                  onChange={(e) =>
                    onSettingsChange({ ...settings, autoApplyAiEdits: e.target.checked })
                  }
                  className="h-4 w-4 accent-zinc-950 rounded cursor-pointer"
                />
              </label>

              <label
                className={`flex items-center justify-between gap-3 px-3 py-2.5 ${
                  settings.autoApplyAiEdits === false
                    ? 'opacity-50 cursor-not-allowed'
                    : 'cursor-pointer'
                }`}
              >
                <div>
                  <span className="block text-xs font-medium text-zinc-900">
                    Auto-place AI SFX on clips
                  </span>
                  <span className="block text-[11px] text-zinc-500">
                    Adds impact &amp; meme SFX at key punchlines
                  </span>
                </div>
                <input
                  type="checkbox"
                  disabled={settings.autoApplyAiEdits === false}
                  checked={settings.autoApplyAiEdits !== false && settings.autoSfx !== false}
                  onChange={(e) =>
                    onSettingsChange({ ...settings, autoSfx: e.target.checked })
                  }
                  className="h-4 w-4 accent-zinc-950 rounded cursor-pointer disabled:cursor-not-allowed"
                />
              </label>
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-zinc-500 border-t border-zinc-200 pt-3">
            <span>
              Fine-tune trim points, framing, captions, and on-screen text for any clip in Studio.
            </span>
            {authUser ? (
              <span className="font-medium text-emerald-700">
                Signed in as {authUser.name} · Settings saved
              </span>
            ) : (
              onOpenAuth && (
                <button
                  type="button"
                  onClick={onOpenAuth}
                  className="font-semibold text-zinc-900 underline underline-offset-2 hover:text-zinc-700 cursor-pointer"
                >
                  Sign in to save your presets &amp; defaults
                </button>
              )
            )}
          </div>
        </div>
      </section>

      {/* Uploaded Video Library */}
      <section className="space-y-4">
        <div className="flex items-center justify-between border-b border-zinc-200 pb-3">
          <h2 className="text-base font-semibold text-zinc-950">Your Uploaded Videos</h2>
          <span className="text-xs font-mono text-zinc-500 tabular-nums">
            {projects.length} {projects.length === 1 ? 'video' : 'videos'}
          </span>
        </div>

        {projects.length === 0 ? (
          <div className="rounded-xl border border-zinc-200 bg-white px-6 py-10 text-center space-y-2">
            <Film className="w-7 h-7 text-zinc-400 mx-auto" aria-hidden="true" />
            <p className="text-sm font-medium text-zinc-900">No videos uploaded yet</p>
            <p className="text-xs text-zinc-500">
              Choose a video from your device above or try the sample video to start clipping.
            </p>
          </div>
        ) : (
          <div className="divide-y divide-zinc-200 rounded-xl border border-zinc-200 bg-white overflow-hidden">
            {projects.map((proj) => {
              const isSelected = proj.id === activeProjectId;
              return (
                <div
                  key={proj.id}
                  className={`flex flex-col sm:flex-row sm:items-center justify-between gap-4 px-5 py-4 transition-colors hover:bg-zinc-50 ${
                    isSelected ? 'bg-zinc-100/70' : ''
                  }`}
                >
                  <div className="flex items-center gap-4 min-w-0">
                    <div className="w-28 h-16 rounded-lg overflow-hidden bg-black border border-zinc-200 shrink-0">
                      <img
                        src={apiUrl(`/api/videos/${proj.id}/thumbnail/1`)}
                        alt={`Thumbnail for ${proj.originalName}`}
                        referrerPolicy="no-referrer"
                        className="w-full h-full object-cover"
                        onError={(e) => {
                          (e.currentTarget as HTMLImageElement).style.display = 'none';
                        }}
                      />
                    </div>
                    <div className="min-w-0 space-y-1">
                      <p className="text-sm font-semibold text-zinc-950 truncate">
                        {proj.originalName}
                      </p>
                      <div className="flex flex-wrap items-center gap-2 text-xs text-zinc-500 tabular-nums">
                        <span className="inline-flex items-center gap-1 font-mono">
                          <Clock className="w-3 h-3 text-zinc-400" aria-hidden="true" />
                          {formatDurationLabel(proj.duration)}
                        </span>
                        <span aria-hidden="true">·</span>
                        <span className="font-mono">
                          {proj.width}×{proj.height}
                        </span>
                        <span aria-hidden="true">·</span>
                        <span className="font-mono">{formatBytes(proj.sizeBytes)}</span>
                        <span aria-hidden="true">·</span>
                        <span className="text-zinc-700 font-medium">
                          {proj.videoMode === 'streamer'
                            ? 'Streamer'
                            : proj.videoMode === 'gaming-hook'
                            ? 'Gaming Hook'
                            : 'Voiceover'}
                        </span>
                        <span aria-hidden="true">·</span>
                        <span className="text-zinc-950 font-semibold">
                          {proj.clips.length} {proj.clips.length === 1 ? 'clip' : 'clips'}
                        </span>
                      </div>
                    </div>
                  </div>

                  <div className="flex items-center gap-2 shrink-0 w-full sm:w-auto">
                    <button
                      type="button"
                      onClick={() => onSelectProject(proj)}
                      className="flex-1 sm:flex-initial px-4 py-2.5 sm:py-2 min-h-[42px] sm:min-h-0 rounded-lg bg-zinc-950 hover:bg-zinc-800 text-white text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap shrink-0"
                    >
                      Open in Studio
                    </button>
                    <button
                      type="button"
                      aria-label={`Delete ${proj.originalName}`}
                      onClick={() => onDeleteProject(proj.id)}
                      className="min-h-[42px] min-w-[42px] sm:min-h-0 sm:min-w-0 p-2 rounded-lg text-zinc-400 hover:text-red-600 hover:bg-red-50 transition-colors cursor-pointer flex items-center justify-center"
                    >
                      <Trash2 className="w-4 h-4" aria-hidden="true" />
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
}
