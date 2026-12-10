import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowUpDown,
  Bookmark,
  Check,
  ChevronDown,
  ChevronUp,
  Columns2,
  Copy,
  Crop,
  Download,
  FileText,
  Film,
  Image as ImageIcon,
  Mic,
  Play,
  Plus,
  RefreshCw,
  Scissors,
  Search,
  Sparkles,
  Trash2,
  Tv,
  Upload,
  Volume2,
  Wand2,
  Zap,
  Gamepad2,
} from 'lucide-react';
import {
  AiEditStyle,
  AiExecutionMode,
  AiModelOption,
  AiProviderStatus,
  AiRewriteOption,
  AiRewriteTone,
  AspectRatio,
  AuthUser,
  CaptionAnimation,
  CaptionBeat,
  CaptionMode,
  CaptionPosition,
  CaptionSize,
  CaptionStyle,
  ClipCandidate,
  ColorGrade,
  CropMode,
  EndingEffect,
  ExportQuality,
  ExportRecord,
  FlashColor,
  ImpactFlashMode,
  NeonOutlineConfig,
  NeonOutlineFontFamily,
  NeonOutlineFontWeight,
  OnScreenTextAiMode,
  OnScreenTextAnimation,
  OnScreenTextItem,
  OnScreenTextPosition,
  OnScreenTextStyle,
  SavedClipPreset,
  SfxCue,
  SfxId,
  SfxIntensity,
  SplitRegionConfig,
  SubtitleLanguage,
  VideoMode,
  VideoProject,
  WatermarkConfig,
  WatermarkPosition,
} from '../types';
import {
  DEFAULT_CINEMATIC_NEON_CONFIG,
  DEFAULT_NEON_OUTLINE_CONFIG,
  resolveNeonOutlineConfig,
  splitBeatIntoTwoLines,
} from '../lib/neonOutline';
import {
  downloadSrtFile,
  formatDurationLabel,
  formatTimecode,
  getScoreLabel,
  parseUploadedSubtitleFile,
  SubtitleUploadTimingMode,
} from '../utils/format';
import { ClipPlayer } from './ClipPlayer';
import { CinematicGlowControls } from './CinematicGlowControls';
import { GamingHookBannerControls } from './GamingHookBannerControls';
import {
  DEFAULT_GAMING_HOOK_BANNER,
  formatHookLinesFromText,
} from '../lib/gamingHookBanner';
import { AutoEditTimeline } from './AutoEditTimeline';
import { AreaCropModal } from './AreaCropModal';
import { getDefaultCinematicGlowConfig } from '../lib/cinematicGlow';
import { apiUrl } from '../lib/api';
import { downloadExportFile } from '../lib/download';
import { describePresetSettings } from '../lib/presets';
import { AI_EDIT_STYLES } from '../lib/autoEditTimeline';
import { SFX_BY_ID, SFX_CATALOG } from '../data/sfxLibrary';

interface StudioWorkspaceProps {
  project: VideoProject;
  allProjects?: VideoProject[];
  selectedClipId: string | null;
  onSelectClip: (clipId: string) => void;
  onUpdateClip: (clipId: string, patch: Partial<ClipCandidate>) => void;
  onApplyWatermarkToAll?: (watermark: WatermarkConfig | undefined) => void;
  authUser?: AuthUser | null;
  onOpenAuth?: () => void;
  savedPresets?: SavedClipPreset[];
  onSavePreset?: (
    name: string,
    clip: ClipCandidate,
    mode: VideoMode
  ) => Promise<SavedClipPreset | null>;
  onApplyPresetToClip?: (clipId: string, preset: SavedClipPreset) => void;
  onApplyPresetToAllClips?: (preset: SavedClipPreset) => void;
  onDeletePreset?: (presetId: string) => void;
  onCreateCustomClip: (startTime: number, endTime: number) => void;
  onDuplicateClip: (clip: ClipCandidate) => void;
  onDeleteClip: (clipId: string) => void;
  onSyncCaptions: (clip: ClipCandidate, language?: SubtitleLanguage) => Promise<void>;
  onAutoSubtitleAll?: (language?: SubtitleLanguage, forceAll?: boolean) => Promise<void>;
  onGenerateOnScreenText: (
    clip: ClipCandidate,
    mode: OnScreenTextAiMode,
    customPrompt: string
  ) => Promise<void>;
  onAutoSfx: (clip: ClipCandidate, intensity: SfxIntensity) => Promise<void>;
  onRegenerateAllAi: (
    clip: ClipCandidate,
    opts?: { language?: SubtitleLanguage; intensity?: SfxIntensity }
  ) => Promise<void>;
  onAiTrimClip: (
    clip: ClipCandidate
  ) => Promise<{ startTime: number; endTime: number; reason: string } | null>;
  onAiRewriteClip: (clip: ClipCandidate, tone: AiRewriteTone) => Promise<AiRewriteOption[]>;
  onAiEditClip: (
    clip: ClipCandidate,
    mode: 'polish' | 'custom',
    instruction?: string
  ) => Promise<string | null>;
  onAutoEditClip?: (
    clip: ClipCandidate,
    style: AiEditStyle
  ) => Promise<{ summary: string; decisionsCount: number } | null>;
  onExportClip: (
    clip: ClipCandidate,
    quality: ExportQuality,
    onStage?: (stage: string) => void
  ) => Promise<ExportRecord | null>;
  onReanalyzeProject: () => void;
  onSwitchVideoMode?: (mode: VideoMode) => void;
  exportsForProject: ExportRecord[];
  currentTime: number;
  onTimeUpdate: (t: number) => void;
  seekRequest: { time: number; seq: number } | null;
  onSeekTo: (time: number) => void;
  reanalyzing: boolean;
  aiModels?: AiModelOption[];
  aiModel?: string;
  onAiModelChange?: (modelId: string) => void;
  aiMode?: AiExecutionMode;
  onAiModeChange?: (mode: AiExecutionMode) => void;
  onProbeModels?: () => void;
  probingModels?: boolean;
  aiProviderStatus?: AiProviderStatus;
}

function resizeWatermarkImageToPng(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('Could not read image file.'));
    reader.onload = () => {
      const dataUrl = typeof reader.result === 'string' ? reader.result : '';
      if (!dataUrl) {
        reject(new Error('Empty image file.'));
        return;
      }
      const img = new Image();
      img.onerror = () => reject(new Error('Unsupported or corrupted image format.'));
      img.onload = () => {
        const maxDim = 640;
        const w = img.naturalWidth || 320;
        const h = img.naturalHeight || 320;
        const ratio = Math.min(1, maxDim / Math.max(w, h));
        const outW = Math.max(16, Math.round(w * ratio));
        const outH = Math.max(16, Math.round(h * ratio));
        const canvas = document.createElement('canvas');
        canvas.width = outW;
        canvas.height = outH;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          if (file.type === 'image/svg+xml' || dataUrl.startsWith('data:image/svg+xml')) {
            reject(new Error('Could not convert SVG logo to PNG in this browser.'));
          } else {
            resolve(dataUrl);
          }
          return;
        }
        ctx.clearRect(0, 0, outW, outH);
        ctx.drawImage(img, 0, 0, outW, outH);
        resolve(canvas.toDataURL('image/png'));
      };
      img.src = dataUrl;
    };
    reader.readAsDataURL(file);
  });
}

export function StudioWorkspace({
  project,
  allProjects = [],
  selectedClipId,
  onSelectClip,
  onUpdateClip,
  onApplyWatermarkToAll,
  authUser = null,
  onOpenAuth,
  savedPresets = [],
  onSavePreset,
  onApplyPresetToClip,
  onApplyPresetToAllClips,
  onDeletePreset,
  onCreateCustomClip,
  onDuplicateClip,
  onDeleteClip,
  onSyncCaptions,
  onAutoSubtitleAll,
  onGenerateOnScreenText,
  onAutoSfx,
  onRegenerateAllAi,
  onAiTrimClip,
  onAiRewriteClip,
  onAiEditClip,
  onAutoEditClip,
  onExportClip,
  onReanalyzeProject,
  onSwitchVideoMode,
  exportsForProject,
  currentTime,
  onTimeUpdate,
  seekRequest,
  onSeekTo,
  reanalyzing,
  aiModels = [],
  aiModel = 'auto',
  onAiModelChange,
  aiMode = 'normal',
  onAiModeChange,
  onProbeModels,
  probingModels = false,
  aiProviderStatus,
}: StudioWorkspaceProps) {
  const videoMode: VideoMode =
    project.videoMode === 'streamer'
      ? 'streamer'
      : project.videoMode === 'gaming-hook'
      ? 'gaming-hook'
      : 'standard';
  const [sortBy, setSortBy] = useState<'score' | 'time'>('score');
  const [searchQuery, setSearchQuery] = useState('');
  const [inspectorTab, setInspectorTab] = useState<
    'hook' | 'streamer' | 'sfx' | 'ai' | 'framing' | 'captions' | 'onscreen' | 'score'
  >(
    videoMode === 'streamer'
      ? 'streamer'
      : videoMode === 'gaming-hook'
      ? 'hook'
      : 'sfx'
  );
  useEffect(() => {
    setInspectorTab(
      videoMode === 'streamer'
        ? 'streamer'
        : videoMode === 'gaming-hook'
        ? 'hook'
        : 'sfx'
    );
  }, [project.id, videoMode]);
  const [cropModalTarget, setCropModalTarget] = useState<'top' | 'bottom' | null>(null);
  const [exportQuality, setExportQuality] = useState<ExportQuality>('720p');
  const [isExporting, setIsExporting] = useState(false);
  const [isDownloadingExport, setIsDownloadingExport] = useState(false);
  const [exportStage, setExportStage] = useState<string | null>(null);
  const [exportError, setExportError] = useState<string | null>(null);
  const [isSyncingCaptions, setIsSyncingCaptions] = useState(false);
  const [isAutoSubtitlingAll, setIsAutoSubtitlingAll] = useState(false);
  const [subtitleLang, setSubtitleLang] = useState<SubtitleLanguage>('auto');
  const [isGeneratingOnScreen, setIsGeneratingOnScreen] = useState(false);
  const [onScreenAiMode, setOnScreenAiMode] = useState<OnScreenTextAiMode>('hook');
  const [onScreenPrompt, setOnScreenPrompt] = useState('');
  const [sfxIntensity, setSfxIntensity] = useState<SfxIntensity>('balanced');
  const [sfxSearch, setSfxSearch] = useState('');
  const [isGeneratingSfx, setIsGeneratingSfx] = useState(false);
  const [isRegeneratingAll, setIsRegeneratingAll] = useState(false);
  const previewAudioRef = useRef<HTMLAudioElement | null>(null);
  const subtitleUploadInputRef = useRef<HTMLInputElement | null>(null);
  const watermarkFileInputRef = useRef<HTMLInputElement | null>(null);
  const [watermarkDragOver, setWatermarkDragOver] = useState(false);
  const [watermarkAppliedNote, setWatermarkAppliedNote] = useState(false);
  const [watermarkError, setWatermarkError] = useState<string | null>(null);
  const lastCaptionStyleRef = useRef<Record<string, CaptionStyle>>({});
  const [lastExported, setLastExported] = useState<{
    record: ExportRecord;
    signature: string;
  } | null>(null);
  const [subtitleUploadTiming, setSubtitleUploadTiming] = useState<SubtitleUploadTimingMode>('auto');
  const [subtitleUploadStatus, setSubtitleUploadStatus] = useState<string | null>(null);
  const [subtitleUploadError, setSubtitleUploadError] = useState<string | null>(null);
  const [isAiTrimming, setIsAiTrimming] = useState(false);
  const [aiTrimNote, setAiTrimNote] = useState<string | null>(null);
  const [isAiEditing, setIsAiEditing] = useState(false);
  const [aiEditNote, setAiEditNote] = useState<string | null>(null);
  const [aiEditPrompt, setAiEditPrompt] = useState('');
  const [aiRewriteTone, setAiRewriteTone] = useState<AiRewriteTone>('viral');
  const [isAiRewriting, setIsAiRewriting] = useState(false);
  const [aiRewriteOptions, setAiRewriteOptions] = useState<AiRewriteOption[]>([]);
  const [presetsOpen, setPresetsOpen] = useState(false);
  const [presetNameInput, setPresetNameInput] = useState('');
  const [isSavingPreset, setIsSavingPreset] = useState(false);
  const [presetFeedback, setPresetFeedback] = useState<string | null>(null);
  const [selectedAutoEditStyle, setSelectedAutoEditStyle] = useState<AiEditStyle>(
    videoMode === 'streamer' ? 'streamer-reaction' : 'viral-podcast'
  );
  const [isRunningAutoEdit, setIsRunningAutoEdit] = useState(false);
  const [autoEditStatusNote, setAutoEditStatusNote] = useState<string | null>(null);
  const [selectedDecisionId, setSelectedDecisionId] = useState<string | null>(null);

  const sortedClips = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const filtered = project.clips.filter(
      (c) =>
        !q ||
        c.title.toLowerCase().includes(q) ||
        c.hook.toLowerCase().includes(q) ||
        c.category.toLowerCase().includes(q)
    );
    return [...filtered].sort((a, b) =>
      sortBy === 'score' ? b.viralityScore - a.viralityScore : a.startTime - b.startTime
    );
  }, [project.clips, sortBy, searchQuery]);

  const activeClip =
    project.clips.find((c) => c.id === selectedClipId) || sortedClips[0] || project.clips[0] || null;

  const activeClipExportSignature = useMemo(() => {
    if (!activeClip) return '';
    return JSON.stringify({
      id: activeClip.id,
      q: exportQuality,
      s: activeClip.startTime,
      e: activeClip.endTime,
      ar: activeClip.aspectRatio,
      cm: activeClip.cropMode,
      fx: activeClip.focusX,
      ss: activeClip.splitSource,
      sp: activeClip.splitSecondaryProjectId,
      sr: activeClip.splitRatio,
      sd: activeClip.splitDivider,
      st: activeClip.splitTopCrop,
      sb: activeClip.splitBottomCrop,
      cg: activeClip.colorGrade,
      sh: activeClip.sharpness,
      cb: activeClip.ccBrightness,
      cc: activeClip.ccContrast,
      cs: activeClip.ccSaturation,
      bp: activeClip.beatPulse,
      is: activeClip.impactShake,
      if: activeClip.impactFlash,
      ifm: activeClip.impactFlashMode,
      ee: activeClip.endingEffect,
      emo: activeClip.endingEmoji,
      pt: activeClip.pinnedTag,
      wm: activeClip.watermark,
      cst: activeClip.captionStyle,
      can: activeClip.captionAnimation,
      cmd: activeClip.captionMode,
      cof: activeClip.captionOffset,
      cps: activeClip.captionPosition,
      csz: activeClip.captionSize,
      noc: activeClip.neonOutlineConfig,
      cgc: activeClip.cinematicGlowConfig,
      caps: activeClip.captions,
      ose: activeClip.onScreenTextEnabled,
      oss: activeClip.onScreenTextStyle,
      osa: activeClip.onScreenTextAnimation,
      osp: activeClip.onScreenTextPosition,
      osx: activeClip.onScreenTextX,
      osy: activeClip.onScreenTextY,
      ost: activeClip.onScreenTexts,
      ghb: activeClip.gamingHookBanner,
      sfe: activeClip.sfxEnabled,
      sfv: activeClip.sfxVolume,
      sfc: activeClip.sfxCues,
      aed: activeClip.aiEditDecisions,
    });
  }, [activeClip, exportQuality]);

  const latestExportForActive = useMemo(() => {
    if (!activeClip) return null;
    if (
      lastExported &&
      lastExported.record.clipId === activeClip.id &&
      lastExported.signature === activeClipExportSignature
    ) {
      return lastExported.record;
    }
    return null;
  }, [activeClip?.id, activeClipExportSignature, lastExported]);

  const resolveVisibleCaptionStyle = (clip: ClipCandidate): CaptionStyle =>
    clip.captionStyle !== 'none'
      ? clip.captionStyle
      : lastCaptionStyleRef.current[clip.id] ||
        (clip.cropMode === 'split' ? 'reaction-pop' : 'hormozi');

  const handleDownloadRecord = async (record: ExportRecord) => {
    if (isDownloadingExport) return;
    setIsDownloadingExport(true);
    setExportError(null);
    try {
      await downloadExportFile(record.previewUrl || record.downloadUrl, record.filename);
    } catch (err) {
      setExportError(err instanceof Error ? err.message : 'Failed to download MP4 file.');
    } finally {
      setIsDownloadingExport(false);
    }
  };

  const handleExport = async () => {
    if (!activeClip || isExporting) return;
    const exportedClipSnapshot = activeClip;
    const exportedSig = activeClipExportSignature;
    setIsExporting(true);
    setExportError(null);
    setExportStage('Preparing MP4 render...');
    try {
      const rec = await onExportClip(exportedClipSnapshot, exportQuality, (st) => setExportStage(st));
      if (rec) {
        setLastExported({ record: rec, signature: exportedSig });
        setExportStage('Downloading MP4...');
        await handleDownloadRecord(rec);
      }
    } catch (err) {
      setExportError(err instanceof Error ? err.message : 'Failed to export edited clip.');
    } finally {
      setIsExporting(false);
      setExportStage(null);
    }
  };

  const activeSubtitleLang: SubtitleLanguage = activeClip?.subtitleLanguage || subtitleLang;

  const handleSyncCaptions = async (langOverride?: SubtitleLanguage) => {
    if (!activeClip || isSyncingCaptions) return;
    const chosenLang = langOverride || activeSubtitleLang;
    setIsSyncingCaptions(true);
    setSubtitleUploadError(null);
    setSubtitleUploadStatus(null);
    try {
      await onSyncCaptions(activeClip, chosenLang);
    } finally {
      setIsSyncingCaptions(false);
    }
  };

  const handleSubtitleFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file || !activeClip) return;
    setSubtitleUploadError(null);
    setSubtitleUploadStatus(null);
    try {
      const content = await file.text();
      const { captions: parsed, detectedMode } = parseUploadedSubtitleFile(
        content,
        activeClip.startTime,
        activeClip.endTime,
        subtitleUploadTiming
      );
      if (parsed.length === 0) {
        setSubtitleUploadError('No readable subtitle lines matched this clip timeline.');
        return;
      }
      const nextStyle =
        activeClip.captionStyle === 'none'
          ? lastCaptionStyleRef.current[activeClip.id] || 'hormozi'
          : activeClip.captionStyle;
      onUpdateClip(activeClip.id, {
        captions: parsed,
        captionStyle: nextStyle,
        captionOffset: 0,
      });
      setSubtitleUploadStatus(
        `Loaded ${parsed.length} beats (${detectedMode === 'clip' ? 'clip 0s' : 'video timeline'} sync) from "${file.name}".`
      );
    } catch (err) {
      setSubtitleUploadError(
        err instanceof Error ? err.message : 'Could not parse uploaded subtitle file.'
      );
    }
  };

  const handleAutoSubtitleAllClips = async (forceAll = false) => {
    if (!onAutoSubtitleAll || isAutoSubtitlingAll) return;
    setIsAutoSubtitlingAll(true);
    try {
      await onAutoSubtitleAll(activeSubtitleLang, forceAll);
    } finally {
      setIsAutoSubtitlingAll(false);
    }
  };

  const handleGenerateOnScreen = async () => {
    if (!activeClip || isGeneratingOnScreen) return;
    setIsGeneratingOnScreen(true);
    try {
      await onGenerateOnScreenText(activeClip, onScreenAiMode, onScreenPrompt.trim());
    } finally {
      setIsGeneratingOnScreen(false);
    }
  };

  const handleAiSmartTrim = async () => {
    if (!activeClip || isAiTrimming) return;
    setIsAiTrimming(true);
    setAiTrimNote(null);
    try {
      const res = await onAiTrimClip(activeClip);
      if (res) setAiTrimNote(res.reason);
    } finally {
      setIsAiTrimming(false);
    }
  };

  const handleAiEditAction = async (mode: 'polish' | 'custom', customText?: string) => {
    if (!activeClip || isAiEditing) return;
    const promptVal = (customText ?? aiEditPrompt).trim();
    if (mode === 'custom' && !promptVal) return;
    setIsAiEditing(true);
    setAiEditNote(null);
    try {
      const summary = await onAiEditClip(activeClip, mode, promptVal);
      if (summary) {
        setAiEditNote(summary);
        if (mode === 'custom' && !customText) setAiEditPrompt('');
      }
    } finally {
      setIsAiEditing(false);
    }
  };

  const handleAiRewrite = async () => {
    if (!activeClip || isAiRewriting) return;
    setIsAiRewriting(true);
    try {
      const opts = await onAiRewriteClip(activeClip, aiRewriteTone);
      setAiRewriteOptions(opts);
    } finally {
      setIsAiRewriting(false);
    }
  };

  const previewSfx = (sfxId: SfxId) => {
    const asset = SFX_BY_ID[sfxId];
    if (!asset) return;
    if (previewAudioRef.current) {
      previewAudioRef.current.pause();
    }
    const audio = new Audio(asset.url);
    const masterVol = typeof activeClip?.sfxVolume === 'number' ? activeClip.sfxVolume : 1;
    audio.volume = Math.min(1, Math.max(0, 0.85 * masterVol));
    previewAudioRef.current = audio;
    audio.play().catch(() => undefined);
  };

  const handleAutoSfxWithFeedback = async () => {
    if (!activeClip || isGeneratingSfx) return;
    setIsGeneratingSfx(true);
    try {
      await onAutoSfx(activeClip, sfxIntensity);
    } finally {
      setIsGeneratingSfx(false);
    }
  };

  const toggleCaptionsEnabled = () => {
    if (!activeClip) return;
    if (activeClip.captionStyle !== 'none') {
      lastCaptionStyleRef.current[activeClip.id] = activeClip.captionStyle;
      onUpdateClip(activeClip.id, { captionStyle: 'none' });
    } else {
      const fallbackStyle: CaptionStyle =
        lastCaptionStyleRef.current[activeClip.id] ||
        (activeClip.cropMode === 'split' ? 'reaction-pop' : 'hormozi');
      onUpdateClip(activeClip.id, { captionStyle: fallbackStyle });
    }
  };

  const toggleAllAiLayers = () => {
    if (!activeClip) return;
    const isAnyOn =
      Boolean(activeClip.sfxEnabled) ||
      Boolean(activeClip.onScreenTextEnabled) ||
      activeClip.captionStyle !== 'none';
    if (isAnyOn) {
      if (activeClip.captionStyle !== 'none') {
        lastCaptionStyleRef.current[activeClip.id] = activeClip.captionStyle;
      }
      onUpdateClip(activeClip.id, {
        captionStyle: 'none',
        onScreenTextEnabled: false,
        sfxEnabled: false,
      });
    } else {
      const fallbackStyle: CaptionStyle =
        lastCaptionStyleRef.current[activeClip.id] ||
        (activeClip.cropMode === 'split' ? 'reaction-pop' : 'hormozi');
      onUpdateClip(activeClip.id, {
        captionStyle:
          activeClip.captionStyle === 'none' ? fallbackStyle : activeClip.captionStyle,
        onScreenTextEnabled: true,
        sfxEnabled: true,
      });
    }
  };

  const handleRegenerateAllAiWithFeedback = async () => {
    if (!activeClip || isRegeneratingAll) return;
    setIsRegeneratingAll(true);
    try {
      await onRegenerateAllAi(activeClip, {
        language: activeSubtitleLang,
        intensity: sfxIntensity,
      });
    } finally {
      setIsRegeneratingAll(false);
    }
  };

  useEffect(() => {
    if (activeClip?.aiEditStyle) {
      setSelectedAutoEditStyle(activeClip.aiEditStyle);
    }
    setSelectedDecisionId(null);
  }, [activeClip?.id, activeClip?.aiEditStyle]);

  const handleRunAutoEdit = async (styleOverride?: AiEditStyle) => {
    if (!activeClip || !onAutoEditClip || isRunningAutoEdit) return;
    const style = styleOverride || selectedAutoEditStyle;
    setSelectedAutoEditStyle(style);
    setIsRunningAutoEdit(true);
    setAutoEditStatusNote(null);
    try {
      const res = await onAutoEditClip(activeClip, style);
      if (res) {
        setAutoEditStatusNote(
          `${res.decisionsCount} editing decisions applied. ${res.summary}`
        );
      }
    } finally {
      setIsRunningAutoEdit(false);
    }
  };

  const addSfxAtPlayhead = (sfxId: SfxId, explicitFlash?: FlashColor) => {
    if (!activeClip) return;
    previewSfx(sfxId);
    const t = Number(
      Math.max(
        activeClip.startTime,
        Math.min(activeClip.endTime - 0.1, currentTime || activeClip.startTime + 0.5)
      ).toFixed(2)
    );
    const resolvedFlash: FlashColor | undefined =
      explicitFlash ?? SFX_BY_ID[sfxId]?.defaultFlash;
    const nextCue: SfxCue = {
      id: `sfx_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 5)}`,
      sfxId,
      time: t,
      volume: 0.95,
      ...(resolvedFlash && resolvedFlash !== 'none' ? { flashColor: resolvedFlash } : {}),
    };
    const nextList = [...(activeClip.sfxCues || []), nextCue].sort((a, b) => a.time - b.time);
    onUpdateClip(activeClip.id, { sfxEnabled: true, sfxCues: nextList });
  };

  const updateSfxCue = (cueId: string, patch: Partial<SfxCue>) => {
    if (!activeClip) return;
    const nextList = (activeClip.sfxCues || [])
      .map((c) => (c.id === cueId ? { ...c, ...patch } : c))
      .sort((a, b) => a.time - b.time);
    onUpdateClip(activeClip.id, { sfxCues: nextList });
  };

  const removeSfxCue = (cueId: string) => {
    if (!activeClip) return;
    const nextList = (activeClip.sfxCues || []).filter((c) => c.id !== cueId);
    onUpdateClip(activeClip.id, { sfxCues: nextList });
  };

  if (!activeClip) {
    return (
      <div className="max-w-[960px] mx-auto px-6 py-16 text-center space-y-5">
        <Film className="w-10 h-10 text-zinc-400 mx-auto" aria-hidden="true" />
        <div className="space-y-1.5">
          <h2 className="text-xl font-semibold text-zinc-950">No clips generated for this video yet</h2>
          <p className="text-sm text-zinc-500">
            Run AI viral detection on {project.originalName} or create a custom clip from the timeline.
          </p>
        </div>
        <div className="flex items-center justify-center gap-3">
          <button
            type="button"
            disabled={reanalyzing}
            onClick={onReanalyzeProject}
            className="inline-flex items-center gap-2 px-5 py-2.5 rounded-lg bg-zinc-950 hover:bg-zinc-800 text-white text-sm font-semibold cursor-pointer disabled:opacity-50"
          >
            <Sparkles className="w-4 h-4" aria-hidden="true" />
            <span>{reanalyzing ? 'Analyzing Video...' : 'Find Viral Clips'}</span>
          </button>
          <button
            type="button"
            onClick={() => onCreateCustomClip(0, Math.min(30, project.duration))}
            className="inline-flex items-center gap-2 px-4 py-2.5 rounded-lg border border-zinc-300 bg-white hover:bg-zinc-100 text-zinc-900 text-sm font-medium cursor-pointer"
          >
            <Plus className="w-4 h-4" aria-hidden="true" />
            <span>Create Custom Clip</span>
          </button>
        </div>
      </div>
    );
  }

  const scoreTone = getScoreLabel(activeClip.viralityScore);

  const aspectChoices: Array<{ id: AspectRatio; label: string }> = [
    { id: '9:16', label: '9:16' },
    { id: '1:1', label: '1:1' },
    { id: '16:9', label: '16:9' },
  ];

  const cropChoices: Array<{ id: CropMode; label: string }> = [
    { id: 'fill', label: 'Smart Fill' },
    { id: 'fit', label: 'Fit (Blur)' },
    { id: 'split', label: 'Reaction Split' },
  ];

  const captionStyleChoices: Array<{ id: CaptionStyle; label: string }> = [
    { id: 'ae-crimson-halo', label: 'AE Crimson Halo' },
    { id: 'ae-white-halo', label: 'AE Soft White' },
    { id: 'ae-ember-red', label: 'AE Crimson Neon' },
    { id: 'speed-viral', label: 'Speed Multi-Color' },
    { id: 'hormozi', label: 'Hormozi Bold' },
    { id: 'reaction-pop', label: 'Reaction Pop' },
    { id: 'clean', label: 'Clean Box' },
    { id: 'neon', label: 'Amber Pop' },
    { id: 'serif', label: 'Editorial' },
    { id: 'none', label: 'Off' },
  ];

  const otherLibraryProjects = allProjects.filter((p) => p.id !== project.id);
  const topCrop: SplitRegionConfig = activeClip.splitTopCrop || { x: 0.5, y: 0.25, zoom: 1 };
  const bottomCrop: SplitRegionConfig = activeClip.splitBottomCrop || { x: 0.5, y: 0.72, zoom: 1 };
  const splitRatio = typeof activeClip.splitRatio === 'number' ? activeClip.splitRatio : 0.42;

  const applyViralReactionPreset = () => {
    const patch: Partial<ClipCandidate> = {
      aspectRatio: '9:16',
      cropMode: 'split',
      splitSource: 'self',
      splitRatio: 0.44,
      splitDivider: false,
      splitTopCrop: { x: 0.5, y: 0.25, zoom: 1 },
      splitBottomCrop: { x: 0.5, y: 0.72, zoom: 1 },
      captionStyle: 'speed-viral',
      captionPosition: 'middle',
      captionAnimation: 'blur-slam',
      colorGrade: 'speed-crisp',
      sharpness: 65,
      ccBrightness: 2,
      ccContrast: 10,
      ccSaturation: 12,
      beatPulse: true,
      impactShake: true,
      impactFlash: true,
      endingEffect: 'busted',
      endingEmoji: '😂',
    };
    onUpdateClip(activeClip.id, patch);
    if (activeClip.captions.length === 0) {
      onSyncCaptions({ ...activeClip, ...patch }, activeSubtitleLang);
    }
    setAiEditNote(
      'Applied Speed Viral GTA Edit: Top/Bottom split, multi-color Blur Slam captions, Speed HDR + 65% Sharpness, Rage Flash, Shake & Busted ending.'
    );
  };

  const captionAnimationChoices: Array<{ id: CaptionAnimation; label: string }> = [
    { id: 'ae-ember-type', label: 'AE Crimson-White' },
    { id: 'ae-crimson-split', label: 'AE Split Crimson' },
    { id: 'ae-word-blur', label: 'AE Word Blur' },
    { id: 'ae-glow-drift', label: 'AE Soft Halo' },
    { id: 'fade-in', label: 'Fade In' },
    { id: 'pop', label: 'Pop' },
    { id: 'glow', label: 'Glow' },
    { id: 'slide-up', label: 'Slide Up' },
    { id: 'zoom-slam', label: 'Zoom Slam' },
    { id: 'typewriter', label: 'Typewriter' },
    { id: 'word-pop', label: 'Word Pop' },
    { id: 'blur-slam', label: 'Blur Slam' },
    { id: 'word-pill', label: 'Active Pill' },
    { id: 'bounce', label: 'Bounce' },
    { id: 'karaoke', label: 'Karaoke' },
    { id: 'focus-blur', label: 'Focus Blur' },
    { id: 'glow-sweep', label: 'Neon Glow' },
    { id: 'flip-in', label: 'Snap Rise' },
    { id: 'neon-outline', label: 'Neon Outline Kinetic Typography' },
    { id: 'cinematic-neon', label: 'Cinematic Neon Dual-Line' },
    { id: 'cinematic-glow', label: 'Cinematic Glow Text Animation' },
    { id: 'none', label: 'Static (Off)' },
  ];

  const selectCaptionAnimation = (animId: CaptionAnimation) => {
    if (animId === 'cinematic-glow') {
      const keepExisting =
        activeClip.captionAnimation === 'cinematic-glow' &&
        activeClip.cinematicGlowConfig?.presetId !== 'mix-all';
      onUpdateClip(activeClip.id, {
        captionAnimation: 'cinematic-glow',
        captionPosition: activeClip.captionAnimation === 'cinematic-glow' ? activeClip.captionPosition : 'middle',
        captionMode: 'phrase',
        cinematicGlowConfig: keepExisting
          ? activeClip.cinematicGlowConfig || getDefaultCinematicGlowConfig('emerald-cinematic')
          : getDefaultCinematicGlowConfig('emerald-cinematic'),
      });
    } else if (animId === 'cinematic-neon') {
      const keepExisting = activeClip.captionAnimation === 'cinematic-neon';
      onUpdateClip(activeClip.id, {
        captionAnimation: 'cinematic-neon',
        captionPosition: keepExisting ? activeClip.captionPosition : 'middle',
        captionMode: 'phrase',
        neonOutlineConfig: keepExisting
          ? resolveNeonOutlineConfig(activeClip.neonOutlineConfig, 'cinematic-neon')
          : { ...DEFAULT_CINEMATIC_NEON_CONFIG },
      });
    } else if (animId === 'neon-outline') {
      const comingFromCinematic = activeClip.captionAnimation === 'cinematic-neon';
      onUpdateClip(activeClip.id, {
        captionAnimation: 'neon-outline',
        captionPosition: 'middle',
        captionMode: 'phrase',
        neonOutlineConfig: comingFromCinematic
          ? { ...DEFAULT_NEON_OUTLINE_CONFIG }
          : {
              ...DEFAULT_NEON_OUTLINE_CONFIG,
              ...(activeClip.neonOutlineConfig || {}),
            },
      });
    } else {
      onUpdateClip(activeClip.id, { captionAnimation: animId });
    }
  };

  const selectCinematicGlowMixAll = () => {
    onUpdateClip(activeClip.id, {
      captionAnimation: 'cinematic-glow',
      captionPosition:
        activeClip.captionAnimation === 'cinematic-glow'
          ? activeClip.captionPosition
          : 'middle',
      captionMode: 'phrase',
      cinematicGlowConfig: getDefaultCinematicGlowConfig('mix-all'),
    });
  };

  const isCinematicGlowMixActive =
    activeClip.captionAnimation === 'cinematic-glow' &&
    activeClip.cinematicGlowConfig?.presetId === 'mix-all';

  const updateNeonOutline = (patch: Partial<NeonOutlineConfig>) => {
    const preset =
      activeClip.captionAnimation === 'cinematic-neon' ? 'cinematic-neon' : 'neon-outline';
    const merged = resolveNeonOutlineConfig(
      {
        ...(activeClip.neonOutlineConfig || {}),
        ...patch,
      },
      preset
    );
    onUpdateClip(activeClip.id, { neonOutlineConfig: merged });
  };

  const renderNeonOutlineControls = () => {
    const isDualNeon =
      activeClip.captionAnimation === 'neon-outline' ||
      activeClip.captionAnimation === 'cinematic-neon';
    if (activeClip.captionStyle === 'none' || !isDualNeon) {
      return null;
    }
    const isCinematic = activeClip.captionAnimation === 'cinematic-neon';
    const presetKey = isCinematic ? 'cinematic-neon' : 'neon-outline';
    const presetDefaults = isCinematic
      ? DEFAULT_CINEMATIC_NEON_CONFIG
      : DEFAULT_NEON_OUTLINE_CONFIG;
    const cfg = resolveNeonOutlineConfig(activeClip.neonOutlineConfig, presetKey);
    return (
      <div className="rounded-lg border border-zinc-200 bg-zinc-50 p-3 space-y-3">
        <div className="flex items-center justify-between gap-2">
          <span className="text-xs font-semibold text-zinc-950">
            {isCinematic ? 'Cinematic Neon Dual-Line Settings' : 'Neon Outline Kinetic Settings'}
          </span>
          <button
            type="button"
            onClick={() => updateNeonOutline(presetDefaults)}
            className="text-[11px] font-medium text-zinc-500 hover:text-zinc-950 cursor-pointer"
          >
            Reset Defaults
          </button>
        </div>

        {/* Core Toggles */}
        <div className="grid grid-cols-2 gap-1.5">
          {(
            [
              { key: 'solidFirstLine', label: 'Solid First Line' },
              { key: 'outlinedSecondLine', label: isCinematic ? 'Outlined Line 2' : 'Outlined Second Line' },
              { key: 'progressiveReveal', label: isCinematic ? 'Word-by-Word Reveal' : 'Progressive Reveal' },
              { key: 'neonGlow', label: 'Neon Glow' },
            ] as const
          ).map((tg) => {
            const on = cfg[tg.key];
            return (
              <button
                key={tg.key}
                type="button"
                aria-pressed={on}
                onClick={() => updateNeonOutline({ [tg.key]: !on })}
                className={`py-1.5 px-2 rounded border text-[11px] font-medium flex items-center justify-between gap-1.5 cursor-pointer transition-colors ${
                  on
                    ? 'bg-zinc-950 text-white border-zinc-950 font-semibold'
                    : 'bg-white text-zinc-600 border-zinc-200 hover:border-zinc-400'
                }`}
              >
                <span className="truncate">{tg.label}</span>
                <span className="font-mono text-[10px]">{on ? 'ON' : 'OFF'}</span>
              </button>
            );
          })}
          {isCinematic && (
            <button
              type="button"
              aria-pressed={cfg.cinematicBackdrop}
              onClick={() => updateNeonOutline({ cinematicBackdrop: !cfg.cinematicBackdrop })}
              className={`col-span-2 py-1.5 px-2 rounded border text-[11px] font-medium flex items-center justify-between gap-1.5 cursor-pointer transition-colors ${
                cfg.cinematicBackdrop
                  ? 'bg-zinc-950 text-white border-zinc-950 font-semibold'
                  : 'bg-white text-zinc-600 border-zinc-200 hover:border-zinc-400'
              }`}
            >
              <span className="truncate">Smoky Ember Backdrop &amp; Particles</span>
              <span className="font-mono text-[10px]">{cfg.cinematicBackdrop ? 'ON' : 'OFF'}</span>
            </button>
          )}
        </div>

        {/* Font Family & Weight */}
        <div className="grid grid-cols-2 gap-2">
          <label className="space-y-1">
            <span className="block text-[11px] font-medium text-zinc-600">Font Family</span>
            <select
              value={cfg.fontFamily}
              onChange={(e) =>
                updateNeonOutline({ fontFamily: e.target.value as NeonOutlineFontFamily })
              }
              className="w-full rounded border border-zinc-200 bg-white px-2 py-1 text-[11px] text-zinc-950 focus:outline-none focus:border-zinc-950"
            >
              <option value="Liberation Sans">Geometric Sans (Helvetica/Arial)</option>
              <option value="Noto Sans">Noto Sans</option>
              <option value="DejaVu Sans">DejaVu Wide Sans</option>
              <option value="Liberation Serif">Editorial Serif</option>
            </select>
          </label>
          <label className="space-y-1">
            <span className="block text-[11px] font-medium text-zinc-600">Font Weight</span>
            <select
              value={cfg.fontWeight}
              onChange={(e) =>
                updateNeonOutline({ fontWeight: e.target.value as NeonOutlineFontWeight })
              }
              className="w-full rounded border border-zinc-200 bg-white px-2 py-1 text-[11px] text-zinc-950 focus:outline-none focus:border-zinc-950"
            >
              <option value="medium">Medium (500)</option>
              <option value="bold">Bold (700)</option>
              <option value="extrabold">Extra Bold (800)</option>
            </select>
          </label>
        </div>

        {/* Caption Position */}
        <div className="space-y-1">
          <span className="block text-[11px] font-medium text-zinc-600">Caption Position</span>
          <div className="grid grid-cols-3 gap-1">
            {(['bottom', 'middle', 'top'] as CaptionPosition[]).map((pos) => (
              <button
                key={pos}
                type="button"
                onClick={() => onUpdateClip(activeClip.id, { captionPosition: pos })}
                className={`py-1 rounded text-[11px] capitalize cursor-pointer border ${
                  activeClip.captionPosition === pos
                    ? 'bg-zinc-950 text-white border-zinc-950 font-semibold'
                    : 'bg-white text-zinc-700 border-zinc-200 hover:border-zinc-400'
                }`}
              >
                {pos}
              </button>
            ))}
          </div>
        </div>

        {/* Line 1 Color & Line 2 Color */}
        <div className="grid grid-cols-2 gap-2">
          <label className="space-y-1">
            <span className="block text-[11px] font-medium text-zinc-600">
              {isCinematic ? 'Line 1 Color' : 'Text Color'}
            </span>
            <div className="flex items-center gap-1.5 rounded border border-zinc-200 bg-white px-2 py-1">
              <input
                type="color"
                value={cfg.textColor}
                onChange={(e) => updateNeonOutline({ textColor: e.target.value })}
                className="w-5 h-5 rounded border-0 bg-transparent p-0 cursor-pointer"
              />
              <span className="text-[11px] font-mono text-zinc-700">{cfg.textColor}</span>
            </div>
          </label>
          <label className="space-y-1">
            <span className="block text-[11px] font-medium text-zinc-600">
              {isCinematic ? 'Line 2 Color' : 'Outline Color'}
            </span>
            <div className="flex items-center gap-1.5 rounded border border-zinc-200 bg-white px-2 py-1">
              <input
                type="color"
                value={cfg.outlineColor}
                onChange={(e) => updateNeonOutline({ outlineColor: e.target.value })}
                className="w-5 h-5 rounded border-0 bg-transparent p-0 cursor-pointer"
              />
              <span className="text-[11px] font-mono text-zinc-700">{cfg.outlineColor}</span>
            </div>
          </label>
        </div>

        {/* Typography & Timing Sliders */}
        <div className="grid grid-cols-2 gap-x-3 gap-y-2 text-[11px]">
          <label className="space-y-0.5">
            <div className="flex justify-between text-zinc-600">
              <span>Font Size</span>
              <span className="font-mono tabular-nums">{cfg.fontSize.toFixed(2)}x</span>
            </div>
            <input
              type="range"
              min={0.65}
              max={1.6}
              step={0.05}
              value={cfg.fontSize}
              onChange={(e) => updateNeonOutline({ fontSize: Number(e.target.value) })}
              className="w-full accent-zinc-950"
            />
          </label>

          <label className="space-y-0.5">
            <div className="flex justify-between text-zinc-600">
              <span>Letter Spacing</span>
              <span className="font-mono tabular-nums">{cfg.letterSpacing.toFixed(2)}em</span>
            </div>
            <input
              type="range"
              min={-0.02}
              max={0.25}
              step={0.01}
              value={cfg.letterSpacing}
              onChange={(e) => updateNeonOutline({ letterSpacing: Number(e.target.value) })}
              className="w-full accent-zinc-950"
            />
          </label>

          <label className="space-y-0.5">
            <div className="flex justify-between text-zinc-600">
              <span>Outline Thickness</span>
              <span className="font-mono tabular-nums">{cfg.outlineThickness.toFixed(1)}px</span>
            </div>
            <input
              type="range"
              min={0.5}
              max={4.5}
              step={0.1}
              value={cfg.outlineThickness}
              onChange={(e) => updateNeonOutline({ outlineThickness: Number(e.target.value) })}
              className="w-full accent-zinc-950"
            />
          </label>

          <label className="space-y-0.5">
            <div className="flex justify-between text-zinc-600">
              <span>Line Spacing</span>
              <span className="font-mono tabular-nums">{Math.round(cfg.lineSpacing)}px</span>
            </div>
            <input
              type="range"
              min={-4}
              max={36}
              step={1}
              value={cfg.lineSpacing}
              onChange={(e) => updateNeonOutline({ lineSpacing: Number(e.target.value) })}
              className="w-full accent-zinc-950"
            />
          </label>

          <label className="space-y-0.5">
            <div className="flex justify-between text-zinc-600">
              <span>Glow Intensity</span>
              <span className="font-mono tabular-nums">{Math.round(cfg.glowIntensity * 100)}%</span>
            </div>
            <input
              type="range"
              min={0}
              max={2.0}
              step={0.05}
              value={cfg.glowIntensity}
              onChange={(e) => updateNeonOutline({ glowIntensity: Number(e.target.value) })}
              className="w-full accent-zinc-950"
            />
          </label>

          <label className="space-y-0.5">
            <div className="flex justify-between text-zinc-600">
              <span>Glow Radius</span>
              <span className="font-mono tabular-nums">{Math.round(cfg.glowRadius)}px</span>
            </div>
            <input
              type="range"
              min={0}
              max={32}
              step={1}
              value={cfg.glowRadius}
              onChange={(e) => updateNeonOutline({ glowRadius: Number(e.target.value) })}
              className="w-full accent-zinc-950"
            />
          </label>

          <label className="space-y-0.5">
            <div className="flex justify-between text-zinc-600">
              <span>{isCinematic ? 'Reveal Speed' : 'Anim Speed'}</span>
              <span className="font-mono tabular-nums">{cfg.animationSpeed.toFixed(2)}x</span>
            </div>
            <input
              type="range"
              min={0.5}
              max={2.0}
              step={0.05}
              value={cfg.animationSpeed}
              onChange={(e) => updateNeonOutline({ animationSpeed: Number(e.target.value) })}
              className="w-full accent-zinc-950"
            />
          </label>

          {isCinematic && cfg.cinematicBackdrop ? (
            <label className="space-y-0.5">
              <div className="flex justify-between text-zinc-600">
                <span>Smoky Backdrop</span>
                <span className="font-mono tabular-nums">{Math.round(cfg.backdropIntensity * 100)}%</span>
              </div>
              <input
                type="range"
                min={0.2}
                max={1.0}
                step={0.05}
                value={cfg.backdropIntensity}
                onChange={(e) => updateNeonOutline({ backdropIntensity: Number(e.target.value) })}
                className="w-full accent-zinc-950"
              />
            </label>
          ) : (
            <label className="space-y-0.5">
              <div className="flex justify-between text-zinc-600">
                <span>Anim Duration</span>
                <span className="font-mono tabular-nums">{cfg.animationDuration.toFixed(1)}s</span>
              </div>
              <input
                type="range"
                min={1.5}
                max={6.0}
                step={0.1}
                value={cfg.animationDuration}
                onChange={(e) => updateNeonOutline({ animationDuration: Number(e.target.value) })}
                className="w-full accent-zinc-950"
              />
            </label>
          )}
        </div>
      </div>
    );
  };

  const onScreenAnimationChoices: Array<{ id: OnScreenTextAnimation; label: string }> = [
    { id: 'none', label: 'Static (Off)' },
    { id: 'ae-ember-type', label: 'AE Crimson-White' },
    { id: 'ae-crimson-split', label: 'AE Split Crimson' },
    { id: 'ae-word-blur', label: 'AE Word Blur' },
    { id: 'ae-glow-drift', label: 'AE Soft Halo' },
    { id: 'fade-in', label: 'Fade In' },
    { id: 'slide-up', label: 'Slide Up' },
    { id: 'pop', label: 'Pop' },
    { id: 'zoom-slam', label: 'Zoom Slam' },
    { id: 'glow', label: 'Glow' },
    { id: 'typewriter', label: 'Typewriter' },
  ];

  return (
    <div className="min-h-[calc(100dvh-7rem)] lg:h-[calc(100vh-3.5rem)] flex flex-col lg:grid lg:grid-cols-[300px_1fr_360px] lg:overflow-hidden">
      {/* MOBILE CLIP SWITCHER BAR */}
      <div className="lg:hidden bg-white border-b border-zinc-200 px-3 py-2.5 space-y-2 shrink-0">
        <div className="flex items-center justify-between gap-2">
          <div className="min-w-0">
            <span className="text-xs font-semibold text-zinc-950">
              Clips ({project.clips.length})
            </span>
            <span className="text-[11px] text-zinc-500 ml-2 truncate">{project.originalName}</span>
          </div>
          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              disabled={reanalyzing}
              onClick={onReanalyzeProject}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 min-h-[34px] rounded-lg border border-zinc-200 bg-white text-zinc-700 text-[11px] font-medium cursor-pointer disabled:opacity-50 whitespace-nowrap"
            >
              <RefreshCw className={`w-3 h-3 ${reanalyzing ? 'animate-spin' : ''}`} aria-hidden="true" />
              <span>{reanalyzing ? 'Running...' : 'Re-detect'}</span>
            </button>
            <button
              type="button"
              onClick={() => {
                const start = Math.max(0, Math.min(currentTime, Math.max(0, project.duration - 15)));
                const end = Math.min(project.duration, start + Math.min(30, project.duration - start));
                onCreateCustomClip(Number(start.toFixed(2)), Number(end.toFixed(2)));
              }}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 min-h-[34px] rounded-lg bg-zinc-950 text-white text-[11px] font-semibold cursor-pointer whitespace-nowrap"
            >
              <Plus className="w-3 h-3" aria-hidden="true" />
              <span>New</span>
            </button>
          </div>
        </div>

        <div className="flex items-stretch gap-2 overflow-x-auto pb-1">
          {sortedClips.map((clip, index) => {
            const isActive = clip.id === activeClip.id;
            const tone = getScoreLabel(clip.viralityScore);
            return (
              <button
                key={clip.id}
                type="button"
                onClick={() => onSelectClip(clip.id)}
                className={`min-w-[170px] max-w-[200px] text-left rounded-lg border px-2.5 py-2 shrink-0 transition-colors cursor-pointer ${
                  isActive
                    ? 'border-zinc-950 bg-zinc-950 text-white'
                    : 'border-zinc-200 bg-white text-zinc-900'
                }`}
              >
                <div className="flex items-center justify-between gap-2 text-[10px] font-mono tabular-nums">
                  <span className={isActive ? 'text-zinc-300' : 'text-zinc-500'}>
                    #{String(index + 1).padStart(2, '0')} · {formatDurationLabel(clip.endTime - clip.startTime)}
                  </span>
                  <span className={`font-semibold ${isActive ? 'text-white' : tone.textClass}`}>
                    {clip.viralityScore}/100
                  </span>
                </div>
                <p className={`text-xs font-semibold truncate mt-0.5 ${isActive ? 'text-white' : 'text-zinc-950'}`}>
                  {clip.title}
                </p>
              </button>
            );
          })}
        </div>
      </div>

      {/* LEFT RAIL (Desktop): Viral Clips Queue */}
      <aside className="hidden lg:flex border-r border-zinc-200 bg-white flex-col min-h-0">
        <div className="p-4 border-b border-zinc-200 space-y-3 shrink-0">
          <div className="flex items-center justify-between gap-2">
            <div className="min-w-0">
              <p className="text-[11px] text-zinc-500 truncate">{project.originalName}</p>
              <h2 className="text-sm font-semibold text-zinc-950">
                Clips ({project.clips.length})
              </h2>
            </div>
            <button
              type="button"
              onClick={() => {
                const start = Math.max(0, Math.min(currentTime, Math.max(0, project.duration - 15)));
                const end = Math.min(project.duration, start + Math.min(30, project.duration - start));
                onCreateCustomClip(Number(start.toFixed(2)), Number(end.toFixed(2)));
              }}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-zinc-950 hover:bg-zinc-800 text-white text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" aria-hidden="true" />
              <span>New Clip</span>
            </button>
          </div>

          <div className="flex items-center gap-2">
            <div className="relative flex-1">
              <Search
                className="w-3.5 h-3.5 text-zinc-400 absolute left-2.5 top-1/2 -translate-y-1/2"
                aria-hidden="true"
              />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Filter clips..."
                className="w-full rounded-lg border border-zinc-200 bg-zinc-50 pl-8 pr-2.5 py-1.5 text-xs text-zinc-950 placeholder:text-zinc-400 focus:outline-none focus:border-zinc-950 focus:bg-white"
              />
            </div>
            <div className="flex items-center rounded-lg bg-zinc-100 p-0.5 border border-zinc-200 shrink-0">
              <button
                type="button"
                onClick={() => setSortBy('score')}
                className={`px-2 py-1 text-[11px] font-medium rounded-md transition-colors cursor-pointer ${
                  sortBy === 'score' ? 'bg-zinc-950 text-white' : 'text-zinc-600 hover:text-zinc-950'
                }`}
              >
                Score
              </button>
              <button
                type="button"
                onClick={() => setSortBy('time')}
                className={`px-2 py-1 text-[11px] font-medium rounded-md transition-colors cursor-pointer ${
                  sortBy === 'time' ? 'bg-zinc-950 text-white' : 'text-zinc-600 hover:text-zinc-950'
                }`}
              >
                Time
              </button>
            </div>
          </div>
        </div>

        <div className="flex-1 overflow-y-auto divide-y divide-zinc-200">
          {sortedClips.map((clip, index) => {
            const isActive = clip.id === activeClip.id;
            const tone = getScoreLabel(clip.viralityScore);
            const isClipExported = exportsForProject.some((e) => e.clipId === clip.id);
            return (
              <div
                key={clip.id}
                onClick={() => onSelectClip(clip.id)}
                role="button"
                tabIndex={0}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    onSelectClip(clip.id);
                  }
                }}
                className={`p-3.5 transition-colors cursor-pointer flex gap-3 border-l-2 ${
                  isActive
                    ? 'bg-zinc-100 border-l-zinc-950'
                    : 'border-l-transparent hover:bg-zinc-50'
                }`}
              >
                <div className="w-16 h-20 rounded-md overflow-hidden bg-black border border-zinc-200 shrink-0 relative">
                  <img
                    src={apiUrl(clip.thumbnailUrl || `/api/videos/${project.id}/thumbnail/0`)}
                    alt={clip.title}
                    referrerPolicy="no-referrer"
                    className="w-full h-full object-cover"
                    onError={(e) => {
                      (e.currentTarget as HTMLImageElement).style.display = 'none';
                    }}
                  />
                  <span className="absolute bottom-1 right-1 px-1 py-0.5 rounded bg-black/85 font-mono text-[10px] text-white tabular-nums">
                    {formatDurationLabel(clip.endTime - clip.startTime)}
                  </span>
                </div>

                <div className="min-w-0 flex-1 space-y-1">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[11px] font-mono text-zinc-500 tabular-nums">
                      #{String(index + 1).padStart(2, '0')} · {clip.category}
                    </span>
                    <span className={`text-xs font-mono font-semibold tabular-nums ${tone.textClass}`}>
                      {clip.viralityScore}/100
                    </span>
                  </div>

                  <p className="text-xs font-semibold text-zinc-950 line-clamp-2 leading-snug">
                    {clip.title}
                  </p>

                  <div className="flex items-center justify-between text-[11px] text-zinc-500 font-mono tabular-nums pt-0.5">
                    <span>
                      {formatTimecode(clip.startTime)} – {formatTimecode(clip.endTime)}
                    </span>
                    {isClipExported && (
                      <span className="inline-flex items-center gap-0.5 text-zinc-950 font-sans font-semibold">
                        <Check className="w-3 h-3" aria-hidden="true" />
                        Exported
                      </span>
                    )}
                  </div>
                </div>
              </div>
            );
          })}
        </div>

        <div className="p-3 border-t border-zinc-200 shrink-0 bg-zinc-50 space-y-2">
          {onAiModeChange && (
            <div className="space-y-1">
              <div className="flex items-center justify-between text-[10px] font-medium text-zinc-500">
                <span>AI Mode</span>
                {aiMode !== 'offline' && onProbeModels && (
                  <button
                    type="button"
                    disabled={probingModels}
                    onClick={onProbeModels}
                    className="inline-flex items-center gap-1 text-[10px] font-semibold text-zinc-700 hover:text-zinc-950 cursor-pointer disabled:opacity-50"
                  >
                    <RefreshCw
                      className={`w-2.5 h-2.5 ${probingModels ? 'animate-spin' : ''}`}
                      aria-hidden="true"
                    />
                    <span>{probingModels ? 'Checking...' : 'Check Limits'}</span>
                  </button>
                )}
              </div>
              <div className="grid grid-cols-4 gap-1">
                {(
                  [
                    { id: 'normal', label: 'Normal' },
                    { id: 'pro', label: 'Pro' },
                    { id: 'resilient', label: 'Hybrid' },
                    { id: 'offline', label: 'Offline' },
                  ] as Array<{ id: AiExecutionMode; label: string }>
                ).map((mOpt) => {
                  const active = aiMode === mOpt.id;
                  return (
                    <button
                      key={mOpt.id}
                      type="button"
                      onClick={() => onAiModeChange(mOpt.id)}
                      className={`py-1 px-1.5 rounded text-[11px] font-semibold transition-colors cursor-pointer border ${
                        active
                          ? 'bg-zinc-950 border-zinc-950 text-white'
                          : 'bg-white border-zinc-200 text-zinc-700 hover:border-zinc-400'
                      }`}
                    >
                      {mOpt.label}
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {aiMode === 'offline' ? (
            <p className="text-[10px] text-zinc-600 bg-white border border-zinc-200 rounded-md px-2 py-1.5 leading-snug">
              Offline editing active — zero AI models called.
            </p>
          ) : (
            onAiModelChange && (
              <div className="space-y-1">
                <div className="flex items-center gap-2">
                  <label
                    htmlFor="studio-ai-model"
                    className="text-[11px] font-medium text-zinc-500 whitespace-nowrap shrink-0"
                  >
                    AI Model
                  </label>
                  <select
                    id="studio-ai-model"
                    value={aiModel}
                    onChange={(e) => onAiModelChange(e.target.value)}
                    className="flex-1 min-w-0 rounded-md border border-zinc-200 bg-white px-2 py-1 text-[11px] font-medium text-zinc-800 focus:outline-none focus:border-zinc-950 cursor-pointer truncate"
                  >
                    <option value="auto">
                      {aiMode === 'pro'
                        ? 'Auto (Pro Best)'
                        : aiMode === 'resilient'
                          ? 'Auto (Hybrid Safe)'
                          : 'Auto (Normal Healthy)'}
                    </option>
                    {aiModels
                      .filter((m) => m.id !== 'auto')
                      .map((m) => {
                        const tag =
                          m.status === 'limit_hit'
                            ? ' [Limit]'
                            : m.status === 'overloaded'
                              ? ' [Busy]'
                              : m.status === 'available'
                                ? ' [OK]'
                                : '';
                        return (
                          <option key={m.id} value={m.id}>
                            {m.label}
                            {tag}
                          </option>
                        );
                      })}
                    {aiModel !== 'auto' && !aiModels.some((m) => m.id === aiModel) && (
                      <option value={aiModel}>{aiModel}</option>
                    )}
                  </select>
                </div>
                {aiModel === 'auto' && aiProviderStatus?.activeBestModel && (
                  <p className="text-[10px] font-mono text-zinc-500 truncate">
                    Active: {aiModels.find((m) => m.id === aiProviderStatus.activeBestModel)?.label || aiProviderStatus.activeBestModel}
                  </p>
                )}
              </div>
            )
          )}

          <button
            type="button"
            disabled={reanalyzing}
            onClick={onReanalyzeProject}
            className="w-full inline-flex items-center justify-center gap-2 px-3 py-2 rounded-lg border border-zinc-200 bg-white hover:bg-zinc-100 text-xs font-medium text-zinc-800 transition-colors cursor-pointer disabled:opacity-50"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${reanalyzing ? 'animate-spin' : ''}`} aria-hidden="true" />
            <span>
              {reanalyzing
                ? aiMode === 'offline'
                  ? 'Segmenting Locally...'
                  : 'Re-analyzing Video...'
                : aiMode === 'offline'
                  ? 'Create Offline Segments'
                  : 'Re-run AI Clip Detection'}
            </span>
          </button>
        </div>
      </aside>

      {/* CENTER STAGE: Player + Trim Timeline */}
      <main className="flex-1 min-w-0 bg-zinc-100/70 p-3.5 sm:p-5 lg:overflow-y-auto flex flex-col justify-between gap-3 sm:gap-4">
        <div className="flex items-center justify-between gap-2 sm:gap-4 border-b border-zinc-200 pb-2.5 sm:pb-3 shrink-0">
          <input
            type="text"
            aria-label="Clip title"
            value={activeClip.title}
            onChange={(e) => onUpdateClip(activeClip.id, { title: e.target.value })}
            className="flex-1 min-w-0 bg-transparent text-sm sm:text-base font-display font-semibold text-zinc-950 focus:outline-none focus:ring-1 focus:ring-zinc-950 rounded px-1.5 py-1"
          />
          <div className="flex items-center gap-1.5 sm:gap-2.5 text-xs text-zinc-600 shrink-0 tabular-nums">
            <span>{activeClip.aspectRatio}</span>
            <span aria-hidden="true">·</span>
            <span className="font-mono">{formatDurationLabel(activeClip.endTime - activeClip.startTime)}</span>
            <button
              type="button"
              title="Duplicate clip for A/B style test"
              aria-label="Duplicate clip"
              onClick={() => onDuplicateClip(activeClip)}
              className="p-2 sm:p-1.5 rounded text-zinc-500 hover:text-zinc-950 hover:bg-zinc-200/70 transition-colors cursor-pointer"
            >
              <Copy className="w-3.5 h-3.5" aria-hidden="true" />
            </button>
            {project.clips.length > 1 && (
              <button
                type="button"
                aria-label="Delete clip"
                onClick={() => onDeleteClip(activeClip.id)}
                className="p-2 sm:p-1.5 rounded text-zinc-400 hover:text-red-600 hover:bg-red-50 transition-colors cursor-pointer"
              >
                <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
              </button>
            )}
          </div>
        </div>

        <input
          ref={subtitleUploadInputRef}
          type="file"
          accept=".srt,.vtt,.ass,.txt"
          className="hidden"
          onChange={handleSubtitleFileUpload}
        />

        {activeClip.captions.length === 0 && activeClip.captionStyle !== 'none' && (
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-zinc-200 bg-white px-3 py-2 text-xs shrink-0">
            <span className="text-zinc-700 font-medium">
              No subtitles on this clip yet — generate with AI or upload an .srt/.vtt file.
            </span>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => subtitleUploadInputRef.current?.click()}
                className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-md border border-zinc-200 bg-white hover:bg-zinc-100 text-zinc-900 font-semibold cursor-pointer whitespace-nowrap"
              >
                <Upload className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Upload (.srt/.vtt)</span>
              </button>
              <button
                type="button"
                disabled={isSyncingCaptions}
                onClick={() => handleSyncCaptions()}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md bg-zinc-950 hover:bg-zinc-800 text-white font-semibold cursor-pointer disabled:opacity-50 whitespace-nowrap"
              >
                <Sparkles className="w-3.5 h-3.5" aria-hidden="true" />
                <span>{isSyncingCaptions ? 'Generating Subtitles...' : 'Generate AI Auto Subtitles'}</span>
              </button>
            </div>
          </div>
        )}

        <div className="flex-1 min-h-0">
          <ClipPlayer
            project={project}
            allProjects={allProjects}
            clip={activeClip}
            currentTime={currentTime}
            onTimeUpdate={onTimeUpdate}
            onUpdateClip={(patch) => onUpdateClip(activeClip.id, patch)}
            seekRequest={seekRequest}
            isRegeneratingAi={isRegeneratingAll || isRunningAutoEdit}
          />
        </div>

        {(activeClip.aiEditDecisions && activeClip.aiEditDecisions.length > 0) ||
        activeClip.aiVideoUnderstanding ? (
          <AutoEditTimeline
            clip={activeClip}
            currentTime={currentTime}
            onSeekTo={(time) => onSeekTo(time)}
            onUpdateClip={(patch) => onUpdateClip(activeClip.id, patch)}
            selectedDecisionId={selectedDecisionId}
            onSelectDecision={setSelectedDecisionId}
          />
        ) : (
          onAutoEditClip && (
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-zinc-200 bg-white px-3.5 py-2.5 shrink-0">
              <div className="flex items-center gap-2 min-w-0">
                <Sparkles className="w-3.5 h-3.5 text-zinc-900 shrink-0" aria-hidden="true" />
                <span className="text-xs font-semibold text-zinc-950 truncate">
                  AI Auto Edit Studio
                </span>
                <span className="text-[11px] text-zinc-500 hidden sm:inline">
                  Analyze scenes, faces, audio peaks &amp; build edit timeline
                </span>
              </div>
              <div className="flex flex-wrap items-center gap-1.5">
                {AI_EDIT_STYLES.map((st) => (
                  <button
                    key={st.id}
                    type="button"
                    disabled={isRunningAutoEdit}
                    onClick={() => handleRunAutoEdit(st.id)}
                    className="px-2.5 py-1 rounded-md border border-zinc-200 bg-white hover:bg-zinc-950 hover:text-white hover:border-zinc-950 text-[11px] font-medium text-zinc-800 transition-colors cursor-pointer disabled:opacity-50 whitespace-nowrap"
                  >
                    {isRunningAutoEdit && selectedAutoEditStyle === st.id
                      ? `Editing ${st.shortLabel}...`
                      : st.label}
                  </button>
                ))}
              </div>
            </div>
          )
        )}
      </main>

      {/* RIGHT INSPECTOR: AI Tools, Framing, Captions, Text, Score & Export */}
      <aside className="border-t lg:border-t-0 lg:border-l border-zinc-200 bg-white flex flex-col lg:min-h-0">
        {/* Segmented Mode Switcher + Inspector Tabs + AI Auto-Kit Quick Controls */}
        <div className="p-3 border-b border-zinc-200 shrink-0 space-y-2.5">
          {/* Project Mode Switcher (Voiceover / Reels vs Streamer / Reaction vs Gaming Hook) */}
          <div className="grid grid-cols-3 gap-1 p-1 rounded-lg bg-zinc-100 border border-zinc-200">
            <button
              type="button"
              onClick={() => onSwitchVideoMode?.('standard')}
              className={`py-1.5 px-1.5 rounded-md text-[10px] sm:text-[11px] font-semibold transition-colors whitespace-nowrap cursor-pointer flex items-center justify-center gap-1 ${
                videoMode === 'standard'
                  ? 'bg-zinc-950 text-white'
                  : 'text-zinc-600 hover:text-zinc-950'
              }`}
            >
              <Mic className="w-3 h-3 shrink-0" aria-hidden="true" />
              <span>Voiceover</span>
            </button>
            <button
              type="button"
              onClick={() => onSwitchVideoMode?.('streamer')}
              className={`py-1.5 px-1.5 rounded-md text-[10px] sm:text-[11px] font-semibold transition-colors whitespace-nowrap cursor-pointer flex items-center justify-center gap-1 ${
                videoMode === 'streamer'
                  ? 'bg-zinc-950 text-white'
                  : 'text-zinc-600 hover:text-zinc-950'
              }`}
            >
              <Tv className="w-3 h-3 shrink-0" aria-hidden="true" />
              <span>Streamer</span>
            </button>
            <button
              type="button"
              onClick={() => onSwitchVideoMode?.('gaming-hook')}
              className={`py-1.5 px-1.5 rounded-md text-[10px] sm:text-[11px] font-semibold transition-colors whitespace-nowrap cursor-pointer flex items-center justify-center gap-1 ${
                videoMode === 'gaming-hook'
                  ? 'bg-zinc-950 text-white'
                  : 'text-zinc-600 hover:text-zinc-950'
              }`}
            >
              <Gamepad2 className="w-3 h-3 shrink-0" aria-hidden="true" />
              <span>Gaming Hook</span>
            </button>
          </div>

          <div className="grid grid-cols-3 gap-1 p-1 rounded-lg bg-zinc-100 border border-zinc-200">
            {(videoMode === 'streamer'
              ? (['streamer', 'sfx', 'ai', 'framing', 'captions', 'onscreen'] as const)
              : videoMode === 'gaming-hook'
              ? (['hook', 'framing', 'captions', 'onscreen', 'sfx', 'ai'] as const)
              : (['sfx', 'ai', 'framing', 'captions', 'onscreen', 'score'] as const)
            ).map((tab) => {
              const active = inspectorTab === tab;
              const label =
                tab === 'hook'
                  ? 'Hook Bar'
                  : tab === 'streamer'
                  ? 'Streamer'
                  : tab === 'sfx'
                  ? 'Voice SFX'
                  : tab === 'ai'
                  ? 'AI Edit'
                  : tab === 'framing'
                  ? 'Style & CC'
                  : tab === 'captions'
                  ? 'Captions'
                  : tab === 'onscreen'
                  ? 'Text'
                  : 'Score';
              return (
                <button
                  key={tab}
                  type="button"
                  onClick={() => setInspectorTab(tab)}
                  className={`py-2 sm:py-1.5 px-1.5 min-h-[36px] sm:min-h-0 rounded-md text-[11px] sm:text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer flex items-center justify-center gap-1 ${
                    active ? 'bg-zinc-950 text-white font-semibold' : 'text-zinc-600 hover:text-zinc-950'
                  }`}
                >
                  {tab === 'hook' && <Gamepad2 className="w-3 h-3 shrink-0" aria-hidden="true" />}
                  {tab === 'streamer' && <Tv className="w-3 h-3 shrink-0" aria-hidden="true" />}
                  {tab === 'sfx' && <Volume2 className="w-3 h-3 shrink-0" aria-hidden="true" />}
                  <span>{label}</span>
                </button>
              );
            })}
          </div>

          {/* Master AI Auto-Kit ON/OFF + 1-Click Regenerate Bar */}
          {(() => {
            const subsOn = activeClip.captionStyle !== 'none';
            const hookOn = Boolean(activeClip.onScreenTextEnabled);
            const sfxOn = Boolean(activeClip.sfxEnabled);
            const anyAiOn = subsOn || hookOn || sfxOn;
            return (
              <div className="rounded-lg border border-zinc-200 bg-zinc-50 px-2.5 py-2 space-y-1.5">
                <div className="flex items-center justify-between gap-2">
                  <button
                    type="button"
                    onClick={toggleAllAiLayers}
                    className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-[11px] font-semibold transition-colors cursor-pointer whitespace-nowrap border ${
                      anyAiOn
                        ? 'bg-zinc-950 text-white border-zinc-950 hover:bg-zinc-800'
                        : 'bg-white border-zinc-300 text-zinc-600 hover:bg-zinc-100'
                    }`}
                  >
                    <Sparkles className="w-3 h-3 shrink-0" aria-hidden="true" />
                    <span>{anyAiOn ? 'All AI: ON' : 'All AI: OFF'}</span>
                  </button>

                  <button
                    type="button"
                    disabled={isRegeneratingAll}
                    onClick={handleRegenerateAllAiWithFeedback}
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md border border-zinc-300 bg-white hover:bg-zinc-100 text-zinc-900 text-[11px] font-semibold transition-colors cursor-pointer disabled:opacity-50 whitespace-nowrap"
                  >
                    <RefreshCw
                      className={`w-3 h-3 shrink-0 ${isRegeneratingAll ? 'animate-spin' : ''}`}
                      aria-hidden="true"
                    />
                    <span>{isRegeneratingAll ? 'Regenerating AI...' : 'Regenerate All AI'}</span>
                  </button>
                </div>

                <div className="grid grid-cols-3 gap-1">
                  <button
                    type="button"
                    onClick={toggleCaptionsEnabled}
                    className={`py-1 px-1.5 rounded text-[10px] font-semibold transition-colors cursor-pointer whitespace-nowrap border ${
                      subsOn
                        ? 'bg-zinc-950 border-zinc-950 text-white'
                        : 'bg-white border-zinc-200 text-zinc-400 hover:text-zinc-700'
                    }`}
                  >
                    Subtitles: {subsOn ? 'ON' : 'OFF'}
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      onUpdateClip(activeClip.id, { onScreenTextEnabled: !hookOn })
                    }
                    className={`py-1 px-1.5 rounded text-[10px] font-semibold transition-colors cursor-pointer whitespace-nowrap border ${
                      hookOn
                        ? 'bg-zinc-950 border-zinc-950 text-white'
                        : 'bg-white border-zinc-200 text-zinc-400 hover:text-zinc-700'
                    }`}
                  >
                    Hook: {hookOn ? 'ON' : 'OFF'}
                  </button>
                  <button
                    type="button"
                    onClick={() => onUpdateClip(activeClip.id, { sfxEnabled: !sfxOn })}
                    className={`py-1 px-1.5 rounded text-[10px] font-semibold transition-colors cursor-pointer whitespace-nowrap border ${
                      sfxOn
                        ? 'bg-zinc-950 border-zinc-950 text-white'
                        : 'bg-white border-zinc-200 text-zinc-400 hover:text-zinc-700'
                    }`}
                  >
                    SFX: {sfxOn ? 'ON' : 'OFF'}
                  </button>
                </div>
              </div>
            );
          })()}

          {/* Saved Setup Presets (Facecam, Text, Captions, Color, Watermark, SFX) */}
          <div className="rounded-lg border border-zinc-200 bg-zinc-50 overflow-hidden">
            <div className="flex items-center justify-between gap-2 px-2.5 py-1.5">
              <button
                type="button"
                onClick={() => setPresetsOpen((v) => !v)}
                className="flex items-center gap-1.5 text-[11px] font-semibold text-zinc-900 hover:text-zinc-950 cursor-pointer min-w-0"
              >
                <Bookmark className="w-3.5 h-3.5 text-zinc-700 shrink-0" aria-hidden="true" />
                <span className="truncate">
                  Saved Presets{savedPresets.length > 0 ? ` (${savedPresets.length})` : ''}
                </span>
                {presetsOpen ? (
                  <ChevronUp className="w-3.5 h-3.5 text-zinc-500 shrink-0" aria-hidden="true" />
                ) : (
                  <ChevronDown className="w-3.5 h-3.5 text-zinc-500 shrink-0" aria-hidden="true" />
                )}
              </button>

              <div className="flex items-center gap-1.5 shrink-0">
                {presetFeedback && (
                  <span className="text-[10px] font-semibold text-emerald-700">
                    {presetFeedback}
                  </span>
                )}
                <button
                  type="button"
                  onClick={() => {
                    if (!presetsOpen) setPresetsOpen(true);
                  }}
                  className="px-2 py-0.5 rounded border border-zinc-300 bg-white hover:bg-zinc-100 text-[10px] font-semibold text-zinc-900 cursor-pointer whitespace-nowrap"
                >
                  Save / Apply
                </button>
              </div>
            </div>

            {presetsOpen && (
              <div className="border-t border-zinc-200 bg-white p-2.5 space-y-2.5">
                <div className="space-y-1.5">
                  <div className="flex items-center gap-1.5">
                    <input
                      type="text"
                      value={presetNameInput}
                      onChange={(e) => setPresetNameInput(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' && !isSavingPreset && onSavePreset) {
                          e.preventDefault();
                          const fallbackName = `${
                            activeClip.cropMode === 'split' || videoMode === 'streamer'
                              ? 'Facecam Setup'
                              : 'Clip Setup'
                          } #${savedPresets.length + 1}`;
                          const finalName = presetNameInput.trim() || fallbackName;
                          setIsSavingPreset(true);
                          onSavePreset(finalName, activeClip, videoMode)
                            .then(() => {
                              setPresetNameInput('');
                              setPresetFeedback('Saved!');
                              window.setTimeout(() => setPresetFeedback(null), 2200);
                            })
                            .finally(() => setIsSavingPreset(false));
                        }
                      }}
                      placeholder={`Name (e.g. ${
                        activeClip.cropMode === 'split' ? 'My Facecam Setup' : 'My Reels Style'
                      })`}
                      className="flex-1 min-w-0 rounded border border-zinc-200 bg-zinc-50 px-2 py-1 text-[11px] text-zinc-950 placeholder:text-zinc-400 focus:outline-none focus:border-zinc-950 focus:bg-white"
                    />
                    <button
                      type="button"
                      disabled={isSavingPreset || !onSavePreset}
                      onClick={async () => {
                        if (!onSavePreset || isSavingPreset) return;
                        const fallbackName = `${
                          activeClip.cropMode === 'split' || videoMode === 'streamer'
                            ? 'Facecam Setup'
                            : 'Clip Setup'
                        } #${savedPresets.length + 1}`;
                        const finalName = presetNameInput.trim() || fallbackName;
                        setIsSavingPreset(true);
                        try {
                          await onSavePreset(finalName, activeClip, videoMode);
                          setPresetNameInput('');
                          setPresetFeedback('Saved!');
                          window.setTimeout(() => setPresetFeedback(null), 2200);
                        } finally {
                          setIsSavingPreset(false);
                        }
                      }}
                      className="px-2.5 py-1 rounded bg-zinc-950 hover:bg-zinc-800 text-white text-[10px] font-semibold cursor-pointer disabled:opacity-50 whitespace-nowrap shrink-0"
                    >
                      {isSavingPreset ? 'Saving...' : 'Save Current'}
                    </button>
                  </div>
                  <p className="text-[10px] text-zinc-500 leading-snug">
                    Saves facecam crop, text style &amp; position, captions, color/FX, watermark &amp; SFX settings for any clip or new video.
                  </p>
                  {authUser ? (
                    <p className="text-[10px] font-medium text-emerald-700">
                      Signed in as {authUser.name} · Synced to your account
                    </p>
                  ) : (
                    onOpenAuth && (
                      <button
                        type="button"
                        onClick={onOpenAuth}
                        className="text-[10px] font-semibold text-zinc-900 underline underline-offset-2 hover:text-zinc-700 cursor-pointer"
                      >
                        Sign in to save presets &amp; settings to your account
                      </button>
                    )
                  )}
                </div>

                {savedPresets.length === 0 ? (
                  <div className="rounded border border-dashed border-zinc-200 bg-zinc-50 px-2.5 py-2 text-[10px] text-zinc-500 text-center">
                    No presets saved yet. Adjust your facecam, text, and captions, then click Save Current.
                  </div>
                ) : (
                  <div className="max-h-44 overflow-y-auto divide-y divide-zinc-200 border border-zinc-200 rounded-md">
                    {savedPresets.map((preset) => (
                      <div key={preset.id} className="p-2 space-y-1.5 hover:bg-zinc-50">
                        <div className="flex items-start justify-between gap-2">
                          <div className="min-w-0">
                            <p className="text-[11px] font-semibold text-zinc-950 truncate">
                              {preset.name}
                            </p>
                            <p className="text-[10px] text-zinc-500 truncate">
                              {describePresetSettings(preset.settings)}
                            </p>
                          </div>
                          {onDeletePreset && (
                            <button
                              type="button"
                              aria-label={`Delete preset ${preset.name}`}
                              onClick={() => onDeletePreset(preset.id)}
                              className="p-1 rounded text-zinc-400 hover:text-red-600 hover:bg-red-50 cursor-pointer shrink-0"
                            >
                              <Trash2 className="w-3 h-3" aria-hidden="true" />
                            </button>
                          )}
                        </div>
                        <div className="grid grid-cols-2 gap-1.5">
                          <button
                            type="button"
                            onClick={() => {
                              onApplyPresetToClip?.(activeClip.id, preset);
                              setPresetFeedback('Applied to clip');
                              window.setTimeout(() => setPresetFeedback(null), 2000);
                            }}
                            className="py-1 px-2 rounded border border-zinc-300 bg-white hover:bg-zinc-100 text-[10px] font-semibold text-zinc-900 cursor-pointer whitespace-nowrap"
                          >
                            Apply to Clip
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              onApplyPresetToAllClips?.(preset);
                              setPresetFeedback('Applied to all');
                              window.setTimeout(() => setPresetFeedback(null), 2000);
                            }}
                            className="py-1 px-2 rounded bg-zinc-950 hover:bg-zinc-800 text-[10px] font-semibold text-white cursor-pointer whitespace-nowrap"
                          >
                            Apply to All ({project.clips.length})
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}
          </div>
        </div>

        {/* Inspector Body */}
        <div className="lg:flex-1 lg:overflow-y-auto p-4 space-y-5">
          {inspectorTab === 'hook' && (
            <div className="space-y-4">
              <div className="rounded-xl border border-zinc-200 bg-zinc-50 p-3 space-y-2.5">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <h3 className="text-xs font-bold text-zinc-950 flex items-center gap-1.5">
                      <Gamepad2 className="w-3.5 h-3.5 text-zinc-900" aria-hidden="true" />
                      <span>Gaming Hook Clean Mode</span>
                    </h3>
                    <p className="text-[11px] text-zinc-500 mt-0.5 leading-snug">
                      Static full-width white top banner with natural unedited footage (no zoom, shake, or flash).
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() =>
                    onUpdateClip(activeClip.id, {
                      cropMode: activeClip.cropMode === 'split' ? 'fill' : activeClip.cropMode,
                      colorGrade: 'none',
                      sharpness: 0,
                      ccBrightness: 0,
                      ccContrast: 0,
                      ccSaturation: 0,
                      beatPulse: false,
                      impactShake: false,
                      impactFlash: false,
                      endingEffect: 'none',
                      endingEmoji: '',
                      onScreenTextEnabled: false,
                      captionStyle: 'none',
                      captionAnimation: 'none',
                      sfxEnabled: false,
                      gamingHookBanner: {
                        ...DEFAULT_GAMING_HOOK_BANNER,
                        enabled: true,
                        text:
                          activeClip.gamingHookBanner?.text?.trim() ||
                          formatHookLinesFromText(
                            activeClip.hook || activeClip.title || DEFAULT_GAMING_HOOK_BANNER.text
                          ),
                      },
                    })
                  }
                  className="w-full py-2 px-3 rounded-lg bg-zinc-950 hover:bg-zinc-800 text-white text-xs font-semibold transition-colors cursor-pointer"
                >
                  Apply Clean Reference Setup (Zero Zoom / FX)
                </button>
              </div>

              <GamingHookBannerControls
                clip={activeClip}
                onUpdate={(patch) =>
                  onUpdateClip(activeClip.id, { gamingHookBanner: patch })
                }
              />

              {/* Quick Aspect Ratio & Framing Proportions */}
              <div className="space-y-2.5 pt-3 border-t border-zinc-200">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold text-zinc-900">
                    Output Format &amp; Framing
                  </span>
                  <span className="text-[10px] text-zinc-500">Proportional banner</span>
                </div>
                <div className="grid grid-cols-3 gap-1.5">
                  {aspectChoices.map((opt) => (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => onUpdateClip(activeClip.id, { aspectRatio: opt.id })}
                      className={`py-1.5 rounded-lg text-xs font-mono font-medium transition-colors cursor-pointer border ${
                        activeClip.aspectRatio === opt.id
                          ? 'bg-zinc-950 text-white border-zinc-950 font-semibold'
                          : 'bg-white text-zinc-700 border-zinc-200 hover:border-zinc-400'
                      }`}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
                <div className="grid grid-cols-2 gap-1.5">
                  {cropChoices
                    .filter((opt) => opt.id !== 'split')
                    .map((opt) => (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() => onUpdateClip(activeClip.id, { cropMode: opt.id })}
                        className={`py-1.5 px-2 rounded-lg text-xs font-medium transition-colors cursor-pointer border ${
                          activeClip.cropMode === opt.id
                            ? 'bg-zinc-950 text-white border-zinc-950 font-semibold'
                            : 'bg-white text-zinc-700 border-zinc-200 hover:border-zinc-400'
                        }`}
                      >
                        {opt.label}
                      </button>
                    ))}
                </div>
              </div>
            </div>
          )}

          {inspectorTab === 'streamer' && (
            <div className="space-y-5">
              {/* Facecam & Main Area Visual Crop Picker */}
              <div className="space-y-3">
                <div>
                  <h3 className="text-xs font-bold text-zinc-950 flex items-center gap-1.5">
                    <Crop className="w-3.5 h-3.5 text-zinc-900" aria-hidden="true" />
                    <span>Crop &amp; Select Facecam Area</span>
                  </h3>
                  <p className="text-[11px] text-zinc-500 mt-0.5 leading-snug">
                    Drag &amp; resize boxes directly on your video frame for webcam + gameplay.
                  </p>
                </div>

                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      if (activeClip.cropMode !== 'split') {
                        onUpdateClip(activeClip.id, {
                          aspectRatio: '9:16',
                          cropMode: 'split',
                          splitSource: activeClip.splitSource || 'self',
                          splitRatio: activeClip.splitRatio ?? 0.42,
                          splitDivider: activeClip.splitDivider ?? true,
                          splitTopCrop: topCrop,
                          splitBottomCrop: bottomCrop,
                        });
                      }
                      setCropModalTarget('top');
                    }}
                    className="inline-flex items-center justify-center gap-1.5 px-2.5 py-2.5 min-h-[40px] sm:min-h-0 rounded-lg bg-zinc-950 hover:bg-zinc-800 text-white text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap"
                  >
                    <Crop className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>Select Facecam</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      if (activeClip.cropMode !== 'split') {
                        onUpdateClip(activeClip.id, {
                          aspectRatio: '9:16',
                          cropMode: 'split',
                          splitSource: activeClip.splitSource || 'self',
                          splitRatio: activeClip.splitRatio ?? 0.42,
                          splitDivider: activeClip.splitDivider ?? true,
                          splitTopCrop: topCrop,
                          splitBottomCrop: bottomCrop,
                        });
                      }
                      setCropModalTarget('bottom');
                    }}
                    className="inline-flex items-center justify-center gap-1.5 px-2.5 py-2.5 min-h-[40px] sm:min-h-0 rounded-lg border border-zinc-300 bg-white hover:bg-zinc-100 text-zinc-900 text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap"
                  >
                    <Columns2 className="w-3.5 h-3.5 text-zinc-900" aria-hidden="true" />
                    <span>Select Main Area</span>
                  </button>
                </div>

                <div className="grid grid-cols-2 gap-2 text-[10px] font-mono text-zinc-600 tabular-nums bg-zinc-50 rounded-lg border border-zinc-200 px-2.5 py-1.5">
                  <div className="truncate">
                    <span className="font-sans font-semibold text-zinc-950">Cam:</span>{' '}
                    {Math.round(topCrop.x * 100)}%, {Math.round(topCrop.y * 100)}% ({topCrop.zoom.toFixed(1)}x)
                  </div>
                  <div className="truncate">
                    <span className="font-sans font-semibold text-zinc-950">Main:</span>{' '}
                    {Math.round(bottomCrop.x * 100)}%, {Math.round(bottomCrop.y * 100)}% ({bottomCrop.zoom.toFixed(1)}x)
                  </div>
                </div>

                {/* Quick Corner Cam Presets */}
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between">
                    <span className="text-[11px] font-medium text-zinc-700">
                      Quick Facecam Corner Snap
                    </span>
                    <button
                      type="button"
                      onClick={() =>
                        onUpdateClip(activeClip.id, {
                          cropMode: 'split',
                          splitTopCrop: bottomCrop,
                          splitBottomCrop: topCrop,
                        })
                      }
                      className="inline-flex items-center gap-1 text-[11px] font-medium text-zinc-700 hover:text-zinc-950 cursor-pointer"
                    >
                      <ArrowUpDown className="w-3 h-3" aria-hidden="true" />
                      <span>Swap</span>
                    </button>
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {[
                      { label: 'Top-Left Cam', cfg: { x: 0.16, y: 0.22, zoom: 2.6 } },
                      { label: 'Top-Right Cam', cfg: { x: 0.84, y: 0.22, zoom: 2.6 } },
                      { label: 'Bottom-Left Cam', cfg: { x: 0.16, y: 0.78, zoom: 2.6 } },
                      { label: 'Bottom-Right Cam', cfg: { x: 0.84, y: 0.78, zoom: 2.6 } },
                      { label: 'Top Half', cfg: { x: 0.5, y: 0.25, zoom: 1.0 } },
                    ].map((p) => (
                      <button
                        key={p.label}
                        type="button"
                        onClick={() =>
                          onUpdateClip(activeClip.id, {
                            aspectRatio: '9:16',
                            cropMode: 'split',
                            splitRatio: activeClip.splitRatio ?? 0.42,
                            splitTopCrop: p.cfg,
                          })
                        }
                        className="px-2 py-1 rounded bg-white border border-zinc-200 hover:bg-zinc-950 hover:text-white hover:border-zinc-950 text-[11px] text-zinc-700 font-medium cursor-pointer whitespace-nowrap transition-colors"
                      >
                        {p.label}
                      </button>
                    ))}
                  </div>
                </div>

                {/* Bottom Video Source + Split Ratio */}
                <div className="space-y-2.5 pt-3 border-t border-zinc-200">
                  <div className="grid grid-cols-2 gap-1.5">
                    {(
                      [
                        { id: 'self', label: 'Same Video (Dual)' },
                        { id: 'project', label: '2nd Video Stack' },
                      ] as Array<{ id: 'self' | 'project'; label: string }>
                    ).map((srcOpt) => {
                      const isSelected = (activeClip.splitSource || 'self') === srcOpt.id;
                      return (
                        <button
                          key={srcOpt.id}
                          type="button"
                          onClick={() =>
                            onUpdateClip(activeClip.id, {
                              cropMode: 'split',
                              splitSource: srcOpt.id,
                              splitSecondaryProjectId:
                                srcOpt.id === 'project'
                                  ? activeClip.splitSecondaryProjectId ||
                                    otherLibraryProjects[0]?.id
                                  : activeClip.splitSecondaryProjectId,
                            })
                          }
                          className={`py-1.5 px-2 rounded-md text-[11px] font-medium transition-colors whitespace-nowrap cursor-pointer border ${
                            isSelected
                              ? 'bg-zinc-950 text-white border-zinc-950 font-semibold'
                              : 'bg-white text-zinc-700 border-zinc-200 hover:border-zinc-400'
                          }`}
                        >
                          {srcOpt.label}
                        </button>
                      );
                    })}
                  </div>

                  {activeClip.splitSource === 'project' && (
                    <div>
                      {otherLibraryProjects.length > 0 ? (
                        <select
                          aria-label="Secondary library video for bottom pane"
                          value={
                            activeClip.splitSecondaryProjectId || otherLibraryProjects[0]?.id || ''
                          }
                          onChange={(e) =>
                            onUpdateClip(activeClip.id, {
                              splitSecondaryProjectId: e.target.value,
                            })
                          }
                          className="w-full rounded-lg border border-zinc-200 bg-white px-2.5 py-1.5 text-xs text-zinc-950 focus:outline-none focus:border-zinc-950"
                        >
                          {otherLibraryProjects.map((p) => (
                            <option key={p.id} value={p.id}>
                              {p.originalName} ({formatDurationLabel(p.duration)})
                            </option>
                          ))}
                        </select>
                      ) : (
                        <p className="text-[11px] text-zinc-700 bg-zinc-100 border border-zinc-200 rounded-lg px-2.5 py-1.5">
                          Upload a second video in your Library to stack two different videos.
                        </p>
                      )}
                    </div>
                  )}

                  <div className="space-y-1">
                    <div className="flex items-center justify-between text-[11px]">
                      <span className="font-medium text-zinc-700">Cam / Gameplay Ratio</span>
                      <span className="font-mono font-semibold text-zinc-950 tabular-nums">
                        {Math.round(splitRatio * 100)}% / {Math.round((1 - splitRatio) * 100)}%
                      </span>
                    </div>
                    <input
                      type="range"
                      aria-label="Streamer split ratio"
                      min={0.25}
                      max={0.75}
                      step={0.01}
                      value={splitRatio}
                      onChange={(e) =>
                        onUpdateClip(activeClip.id, {
                          cropMode: 'split',
                          splitRatio: Number(e.target.value),
                        })
                      }
                      className="w-full accent-zinc-950 cursor-pointer"
                    />
                  </div>
                </div>
              </div>

              {/* Reference-Matched Static Hook Banner (Gaming Mode) */}
              <GamingHookBannerControls
                clip={activeClip}
                onUpdate={(patch) =>
                  onUpdateClip(activeClip.id, { gamingHookBanner: patch })
                }
              />

              {/* 1-Click Streamer Edit Templates */}
              <div className="space-y-2 pt-4 border-t border-zinc-200">
                <label className="block text-xs font-semibold text-zinc-900">
                  Streamer Edit Templates
                </label>
                <div className="grid grid-cols-2 gap-2">
                  {[
                    {
                      id: 'gta-rage',
                      title: 'Speed Viral GTA',
                      desc: 'Multi-Color + Flash + Busted',
                      patch: {
                        aspectRatio: '9:16' as AspectRatio,
                        cropMode: 'split' as CropMode,
                        splitRatio: 0.44,
                        splitDivider: false,
                        captionStyle: 'speed-viral' as CaptionStyle,
                        captionPosition: 'middle' as CaptionPosition,
                        captionAnimation: 'blur-slam' as CaptionAnimation,
                        colorGrade: 'speed-crisp' as ColorGrade,
                        sharpness: 65,
                        ccBrightness: 2,
                        ccContrast: 10,
                        ccSaturation: 12,
                        beatPulse: true,
                        impactShake: true,
                        impactFlash: true,
                        endingEffect: 'busted' as EndingEffect,
                        endingEmoji: '😂',
                      },
                    },
                    {
                      id: 'clutch',
                      title: 'Clutch Highlight',
                      desc: 'HDR + Beat Zoom + Wasted',
                      patch: {
                        aspectRatio: '9:16' as AspectRatio,
                        cropMode: 'split' as CropMode,
                        splitRatio: 0.38,
                        splitDivider: true,
                        captionStyle: 'hormozi' as CaptionStyle,
                        captionPosition: 'middle' as CaptionPosition,
                        captionAnimation: 'word-pop' as CaptionAnimation,
                        colorGrade: 'viral-hdr' as ColorGrade,
                        beatPulse: true,
                        impactShake: true,
                        impactFlash: false,
                        endingEffect: 'wasted' as EndingEffect,
                        endingEmoji: '💀',
                      },
                    },
                    {
                      id: 'podcast-react',
                      title: 'Clean React',
                      desc: 'Cinema + Seam Captions',
                      patch: {
                        aspectRatio: '9:16' as AspectRatio,
                        cropMode: 'split' as CropMode,
                        splitRatio: 0.48,
                        splitDivider: true,
                        captionStyle: 'reaction-pop' as CaptionStyle,
                        captionPosition: 'middle' as CaptionPosition,
                        captionAnimation: 'word-pop' as CaptionAnimation,
                        colorGrade: 'cinematic' as ColorGrade,
                        beatPulse: false,
                        impactShake: false,
                        impactFlash: false,
                        endingEffect: 'none' as EndingEffect,
                        endingEmoji: '',
                      },
                    },
                    {
                      id: 'tbc-cliffhanger',
                      title: 'Cliffhanger Cut',
                      desc: 'Gritty + To Be Cont.',
                      patch: {
                        aspectRatio: '9:16' as AspectRatio,
                        cropMode: 'split' as CropMode,
                        splitRatio: 0.42,
                        splitDivider: true,
                        captionStyle: 'reaction-pop' as CaptionStyle,
                        captionPosition: 'middle' as CaptionPosition,
                        captionAnimation: 'zoom-slam' as CaptionAnimation,
                        colorGrade: 'high-contrast' as ColorGrade,
                        beatPulse: true,
                        impactShake: false,
                        impactFlash: false,
                        endingEffect: 'tbc' as EndingEffect,
                        endingEmoji: '🤯',
                      },
                    },
                  ].map((tpl) => (
                    <button
                      key={tpl.id}
                      type="button"
                      onClick={() => {
                        onUpdateClip(activeClip.id, tpl.patch);
                        if (activeClip.captions.length === 0) {
                          onSyncCaptions({ ...activeClip, ...tpl.patch }, activeSubtitleLang);
                        }
                      }}
                      className="text-left rounded-lg border border-zinc-200 bg-white hover:bg-zinc-950 hover:border-zinc-950 group/tpl p-2.5 transition-colors cursor-pointer space-y-0.5"
                    >
                      <p className="text-xs font-semibold text-zinc-950 group-hover/tpl:text-white leading-tight">
                        {tpl.title}
                      </p>
                      <p className="text-[10px] text-zinc-500 group-hover/tpl:text-zinc-300 leading-tight">
                        {tpl.desc}
                      </p>
                    </button>
                  ))}
                </div>
              </div>

              {/* Streamer Color, Impact FX, Captions & Ending */}
              <div className="space-y-3.5 pt-4 border-t border-zinc-200">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold text-zinc-900 flex items-center gap-1.5">
                    <Zap className="w-3.5 h-3.5 text-zinc-900" aria-hidden="true" />
                    <span>Streamer FX &amp; Ending</span>
                  </span>
                  <button
                    type="button"
                    onClick={() =>
                      onUpdateClip(activeClip.id, {
                        captionStyle: 'speed-viral',
                        captionPosition: 'middle',
                        captionAnimation: 'blur-slam',
                      })
                    }
                    className="text-[11px] font-medium text-zinc-700 hover:text-zinc-950 underline cursor-pointer"
                  >
                    Center Seam Captions
                  </button>
                </div>

                {/* Color Grade & CC Presets */}
                <div className="space-y-2">
                  <div className="flex items-center justify-between">
                    <span className="text-[11px] font-medium text-zinc-700">CC Preset</span>
                    <button
                      type="button"
                      onClick={() =>
                        onUpdateClip(activeClip.id, {
                          colorGrade: 'none',
                          sharpness: 0,
                          ccBrightness: 0,
                          ccContrast: 0,
                          ccSaturation: 0,
                        })
                      }
                      className="text-[10px] font-medium text-zinc-500 hover:text-zinc-950 cursor-pointer"
                    >
                      Reset CC
                    </button>
                  </div>
                  <div className="grid grid-cols-4 gap-1.5">
                    {(
                      [
                        { id: 'none', label: 'Original' },
                        { id: 'speed-crisp', label: 'Speed HDR' },
                        { id: 'viral-hdr', label: 'HDR Pop' },
                        { id: 'crisp-punch', label: 'Crisp' },
                        { id: 'cinematic', label: 'Cinema' },
                        { id: 'warm-glow', label: 'Warm' },
                        { id: 'cool-neon', label: 'Cool' },
                        { id: 'high-contrast', label: 'Gritty' },
                      ] as Array<{ id: ColorGrade; label: string }>
                    ).map((g) => (
                      <button
                        key={g.id}
                        type="button"
                        onClick={() => onUpdateClip(activeClip.id, { colorGrade: g.id })}
                        className={`py-1.5 px-1.5 rounded-lg text-[11px] font-medium transition-colors whitespace-nowrap cursor-pointer border ${
                          (activeClip.colorGrade || 'none') === g.id
                            ? 'bg-zinc-950 text-white border-zinc-950 font-semibold'
                            : 'bg-white text-zinc-700 border-zinc-200 hover:border-zinc-400'
                        }`}
                      >
                        {g.label}
                      </button>
                    ))}
                  </div>
                </div>

                {/* Sharpness & Fine CC Sliders */}
                <div className="space-y-2 rounded-lg border border-zinc-200 bg-zinc-50 p-2.5">
                  <div className="space-y-1">
                    <div className="flex items-center justify-between text-[11px]">
                      <span className="font-medium text-zinc-700">Sharpness</span>
                      <span className="font-mono tabular-nums text-zinc-950">
                        {Math.round(activeClip.sharpness ?? 0)}%
                      </span>
                    </div>
                    <input
                      type="range"
                      min={0}
                      max={100}
                      step={5}
                      value={activeClip.sharpness ?? 0}
                      onChange={(e) =>
                        onUpdateClip(activeClip.id, { sharpness: Number(e.target.value) })
                      }
                      aria-label="Sharpness"
                      className="w-full accent-zinc-950 cursor-pointer"
                    />
                  </div>
                  <div className="grid grid-cols-3 gap-2">
                    <div className="space-y-1">
                      <div className="flex items-center justify-between text-[10px]">
                        <span className="text-zinc-600">Bright</span>
                        <span className="font-mono tabular-nums text-zinc-900">
                          {(activeClip.ccBrightness ?? 0) > 0
                            ? `+${activeClip.ccBrightness}`
                            : activeClip.ccBrightness ?? 0}
                        </span>
                      </div>
                      <input
                        type="range"
                        min={-40}
                        max={40}
                        step={2}
                        value={activeClip.ccBrightness ?? 0}
                        onChange={(e) =>
                          onUpdateClip(activeClip.id, { ccBrightness: Number(e.target.value) })
                        }
                        aria-label="CC Brightness"
                        className="w-full accent-zinc-950 cursor-pointer"
                      />
                    </div>
                    <div className="space-y-1">
                      <div className="flex items-center justify-between text-[10px]">
                        <span className="text-zinc-600">Contrast</span>
                        <span className="font-mono tabular-nums text-zinc-900">
                          {(activeClip.ccContrast ?? 0) > 0
                            ? `+${activeClip.ccContrast}`
                            : activeClip.ccContrast ?? 0}
                        </span>
                      </div>
                      <input
                        type="range"
                        min={-40}
                        max={40}
                        step={2}
                        value={activeClip.ccContrast ?? 0}
                        onChange={(e) =>
                          onUpdateClip(activeClip.id, { ccContrast: Number(e.target.value) })
                        }
                        aria-label="CC Contrast"
                        className="w-full accent-zinc-950 cursor-pointer"
                      />
                    </div>
                    <div className="space-y-1">
                      <div className="flex items-center justify-between text-[10px]">
                        <span className="text-zinc-600">Color</span>
                        <span className="font-mono tabular-nums text-zinc-900">
                          {(activeClip.ccSaturation ?? 0) > 0
                            ? `+${activeClip.ccSaturation}`
                            : activeClip.ccSaturation ?? 0}
                        </span>
                      </div>
                      <input
                        type="range"
                        min={-60}
                        max={60}
                        step={2}
                        value={activeClip.ccSaturation ?? 0}
                        onChange={(e) =>
                          onUpdateClip(activeClip.id, { ccSaturation: Number(e.target.value) })
                        }
                        aria-label="CC Saturation"
                        className="w-full accent-zinc-950 cursor-pointer"
                      />
                    </div>
                  </div>
                </div>

                {/* Motion Impact Toggles */}
                <div className="grid grid-cols-3 gap-1.5">
                  <button
                    type="button"
                    onClick={() =>
                      onUpdateClip(activeClip.id, { beatPulse: !activeClip.beatPulse })
                    }
                    className={`py-2 px-2 rounded-lg text-[11px] font-medium transition-colors whitespace-nowrap cursor-pointer border ${
                      activeClip.beatPulse
                        ? 'bg-zinc-950 text-white border-zinc-950 font-semibold'
                        : 'bg-white text-zinc-700 border-zinc-200 hover:border-zinc-400'
                    }`}
                  >
                    Beat Zoom
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      onUpdateClip(activeClip.id, { impactShake: !activeClip.impactShake })
                    }
                    className={`py-2 px-2 rounded-lg text-[11px] font-medium transition-colors whitespace-nowrap cursor-pointer border ${
                      activeClip.impactShake
                        ? 'bg-zinc-950 text-white border-zinc-950 font-semibold'
                        : 'bg-white text-zinc-700 border-zinc-200 hover:border-zinc-400'
                    }`}
                  >
                    Impact Shake
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      onUpdateClip(activeClip.id, { impactFlash: !activeClip.impactFlash })
                    }
                    className={`py-2 px-2 rounded-lg text-[11px] font-medium transition-colors whitespace-nowrap cursor-pointer border ${
                      activeClip.impactFlash
                        ? 'bg-zinc-950 text-white border-zinc-950 font-semibold'
                        : 'bg-white text-zinc-700 border-zinc-200 hover:border-zinc-400'
                    }`}
                  >
                    Rage Flash
                  </button>
                </div>

                {activeClip.impactFlash && (
                  <div className="grid grid-cols-3 gap-1.5">
                    {(
                      [
                        { id: 'auto', label: 'Auto Gold/Red' },
                        { id: 'green', label: 'Green Flash' },
                        { id: 'red', label: 'Red Flash' },
                      ] as Array<{ id: ImpactFlashMode; label: string }>
                    ).map((fm) => (
                      <button
                        key={fm.id}
                        type="button"
                        onClick={() => onUpdateClip(activeClip.id, { impactFlashMode: fm.id })}
                        className={`py-1.5 px-1.5 rounded-lg text-[10px] font-semibold transition-colors cursor-pointer border whitespace-nowrap ${
                          (activeClip.impactFlashMode || 'auto') === fm.id
                            ? fm.id === 'green'
                              ? 'bg-emerald-600 text-white border-emerald-600'
                              : fm.id === 'red'
                              ? 'bg-red-600 text-white border-red-600'
                              : 'bg-zinc-950 text-white border-zinc-950'
                            : 'bg-white text-zinc-700 border-zinc-200 hover:border-zinc-400'
                        }`}
                      >
                        {fm.label}
                      </button>
                    ))}
                  </div>
                )}

                {/* Game / Streamer Tag */}
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between">
                    <label htmlFor="streamer-tag-input" className="text-xs font-medium text-zinc-700">
                      Game / Stream Tag
                    </label>
                    {activeClip.pinnedTag && (
                      <button
                        type="button"
                        onClick={() => onUpdateClip(activeClip.id, { pinnedTag: '' })}
                        className="text-[11px] text-zinc-500 hover:text-zinc-950 cursor-pointer"
                      >
                        Clear
                      </button>
                    )}
                  </div>
                  <input
                    id="streamer-tag-input"
                    type="text"
                    maxLength={40}
                    value={activeClip.pinnedTag || ''}
                    onChange={(e) => onUpdateClip(activeClip.id, { pinnedTag: e.target.value })}
                    placeholder="e.g. GTA 6, VALORANT, LIVE CLIP"
                    className="w-full rounded-lg border border-zinc-200 bg-zinc-50 px-2.5 py-1.5 text-xs text-zinc-950 placeholder:text-zinc-400 focus:outline-none focus:border-zinc-950 focus:bg-white"
                  />
                  <div className="flex flex-wrap gap-1.5">
                    {['GTA 6', 'VALORANT', 'CLUTCH', 'LIVE CLIP'].map((tag) => (
                      <button
                        key={tag}
                        type="button"
                        onClick={() => onUpdateClip(activeClip.id, { pinnedTag: tag })}
                        className="px-2 py-0.5 rounded bg-white border border-zinc-200 hover:bg-zinc-950 hover:text-white hover:border-zinc-950 text-[10px] font-medium text-zinc-700 cursor-pointer transition-colors"
                      >
                        {tag}
                      </button>
                    ))}
                  </div>
                </div>

                {/* Ending Stamp */}
                <div className="space-y-1.5">
                  <label className="block text-xs font-medium text-zinc-700">
                    Ending Freeze Stamp (Final 1.8s)
                  </label>
                  <div className="grid grid-cols-4 gap-1.5">
                    {(
                      [
                        { id: 'none', label: 'None' },
                        { id: 'busted', label: 'Busted' },
                        { id: 'wasted', label: 'Wasted' },
                        { id: 'tbc', label: 'To Be Cont.' },
                      ] as Array<{ id: EndingEffect; label: string }>
                    ).map((ef) => (
                      <button
                        key={ef.id}
                        type="button"
                        onClick={() => onUpdateClip(activeClip.id, { endingEffect: ef.id })}
                        className={`py-1.5 px-1.5 rounded-lg text-[11px] font-medium transition-colors whitespace-nowrap cursor-pointer border ${
                          (activeClip.endingEffect || 'none') === ef.id
                            ? 'bg-zinc-950 text-white border-zinc-950 font-semibold'
                            : 'bg-white text-zinc-700 border-zinc-200 hover:border-zinc-400'
                        }`}
                      >
                        {ef.label}
                      </button>
                    ))}
                  </div>

                  {activeClip.endingEffect && activeClip.endingEffect !== 'none' && (
                    <div className="flex items-center justify-between gap-2 pt-0.5">
                      <span className="text-[11px] text-zinc-500 shrink-0">Emoji</span>
                      <div className="flex items-center gap-1">
                        {['', '😂', '💀', '🔥', '🤯'].map((em) => (
                          <button
                            key={em || 'none'}
                            type="button"
                            onClick={() => onUpdateClip(activeClip.id, { endingEmoji: em })}
                            className={`px-2 py-1 rounded text-xs cursor-pointer border ${
                              (activeClip.endingEmoji || '') === em
                                ? 'bg-zinc-950 border-zinc-950 text-white font-semibold'
                                : 'bg-white border-zinc-200 text-zinc-600 hover:bg-zinc-100'
                            }`}
                          >
                            {em || 'None'}
                          </button>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              </div>
            </div>
          )}

          {inspectorTab === 'sfx' && (
            <div className="space-y-5">
              {/* Voiceover Audio AI Analyzer & Auto SFX */}
              <div className="space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <div>
                    <h3 className="text-xs font-bold text-zinc-950 flex items-center gap-1.5">
                      <Volume2 className="w-3.5 h-3.5 text-zinc-900" aria-hidden="true" />
                      <span>AI Voiceover SFX Analyzer</span>
                    </h3>
                    <p className="text-[11px] text-zinc-500 mt-0.5 leading-snug">
                      Listens to voiceover tone, punchlines &amp; pauses to place matching SFX.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() =>
                      onUpdateClip(activeClip.id, { sfxEnabled: !activeClip.sfxEnabled })
                    }
                    className={`px-2 py-0.5 rounded text-[11px] font-semibold cursor-pointer shrink-0 border ${
                      activeClip.sfxEnabled
                        ? 'bg-zinc-950 text-white border-zinc-950'
                        : 'bg-white border-zinc-300 text-zinc-600'
                    }`}
                  >
                    {activeClip.sfxEnabled ? 'SFX: ON' : 'SFX: OFF'}
                  </button>
                </div>

                <div className="grid grid-cols-3 gap-1">
                  {(
                    [
                      { id: 'subtle', label: 'Subtle' },
                      { id: 'balanced', label: 'Balanced' },
                      { id: 'hype', label: 'High Energy' },
                    ] as Array<{ id: SfxIntensity; label: string }>
                  ).map((mode) => (
                    <button
                      key={mode.id}
                      type="button"
                      onClick={() => setSfxIntensity(mode.id)}
                      className={`py-1.5 px-2 rounded text-[11px] font-medium cursor-pointer whitespace-nowrap border ${
                        sfxIntensity === mode.id
                          ? 'bg-zinc-950 text-white border-zinc-950 font-semibold'
                          : 'bg-white border-zinc-200 text-zinc-700 hover:border-zinc-400'
                      }`}
                    >
                      {mode.label}
                    </button>
                  ))}
                </div>

                {/* Single Master SFX Volume Slider */}
                <div className="rounded-lg border border-zinc-200 bg-zinc-50 px-3 py-2.5 space-y-1.5">
                  <div className="flex items-center justify-between text-[11px]">
                    <span className="font-semibold text-zinc-900 flex items-center gap-1.5">
                      <Volume2 className="w-3.5 h-3.5 text-zinc-900" aria-hidden="true" />
                      <span>SFX Master Volume</span>
                    </span>
                    <div className="flex items-center gap-2">
                      <span className="font-mono font-semibold text-zinc-950 tabular-nums">
                        {Math.round((activeClip.sfxVolume ?? 1) * 100)}%
                      </span>
                      {(activeClip.sfxVolume ?? 1) !== 1 && (
                        <button
                          type="button"
                          onClick={() => onUpdateClip(activeClip.id, { sfxVolume: 1 })}
                          className="text-[10px] text-zinc-500 hover:text-zinc-950 underline cursor-pointer"
                        >
                          Reset
                        </button>
                      )}
                    </div>
                  </div>
                  <input
                    type="range"
                    aria-label="Master SFX volume"
                    min={0}
                    max={1.5}
                    step={0.05}
                    value={activeClip.sfxVolume ?? 1}
                    onChange={(e) =>
                      onUpdateClip(activeClip.id, { sfxVolume: Number(e.target.value) })
                    }
                    className="w-full accent-zinc-950 cursor-pointer"
                  />
                </div>

                <button
                  type="button"
                  disabled={isGeneratingSfx}
                  onClick={handleAutoSfxWithFeedback}
                  className="w-full inline-flex items-center justify-center gap-1.5 px-3 py-2.5 min-h-[40px] sm:min-h-0 rounded-lg bg-zinc-950 hover:bg-zinc-800 text-white text-xs font-semibold transition-colors cursor-pointer disabled:opacity-50"
                >
                  <Sparkles className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>
                    {isGeneratingSfx
                      ? 'Analyzing Voiceover & Placing SFX...'
                      : (activeClip.sfxCues?.length || 0) > 0
                      ? 'Re-Analyze Voiceover & Place SFX'
                      : 'Analyze Voiceover & Auto-Place SFX'}
                  </span>
                </button>

                {/* Placed SFX Cues with Voiceover Trigger Reasons */}
                {(activeClip.sfxCues?.length || 0) > 0 && (
                  <div className="space-y-1.5 pt-3 border-t border-zinc-200">
                    <div className="flex items-center justify-between text-[11px]">
                      <span className="font-semibold text-zinc-800">
                        Voiceover SFX Cues ({activeClip.sfxCues?.length || 0})
                      </span>
                      <button
                        type="button"
                        onClick={() => onUpdateClip(activeClip.id, { sfxCues: [] })}
                        className="text-zinc-500 hover:text-red-600 cursor-pointer"
                      >
                        Clear All
                      </button>
                    </div>
                    <div className="space-y-1.5 max-h-60 overflow-y-auto pr-0.5">
                      {(activeClip.sfxCues || []).map((cue) => (
                        <div
                          key={cue.id}
                          className="rounded-lg border border-zinc-200 bg-white p-2 space-y-1.5"
                        >
                          <div className="flex items-center justify-between gap-1.5">
                            <select
                              aria-label="SFX sound"
                              value={cue.sfxId}
                              onChange={(e) => {
                                const nextId = e.target.value as SfxId;
                                previewSfx(nextId);
                                updateSfxCue(cue.id, { sfxId: nextId });
                              }}
                              className="flex-1 min-w-0 rounded border border-zinc-200 bg-zinc-50 px-1.5 py-1 text-[11px] font-semibold text-zinc-950 focus:outline-none focus:border-zinc-950"
                            >
                              {SFX_CATALOG.map((s) => (
                                <option key={s.id} value={s.id}>
                                  {s.label}
                                </option>
                              ))}
                            </select>
                            <button
                              type="button"
                              onClick={() => onSeekTo(cue.time)}
                              className="px-1.5 py-1 rounded bg-zinc-100 hover:bg-zinc-200 text-[10px] font-mono text-zinc-900 tabular-nums cursor-pointer shrink-0"
                            >
                              {formatTimecode(cue.time, true)}
                            </button>
                            <button
                              type="button"
                              aria-label="Remove SFX cue"
                              onClick={() => removeSfxCue(cue.id)}
                              className="p-1 text-zinc-400 hover:text-red-600 cursor-pointer shrink-0"
                            >
                              <Trash2 className="w-3 h-3" aria-hidden="true" />
                            </button>
                          </div>

                          {cue.reason && (
                            <p
                              className="text-[10px] text-zinc-600 truncate"
                              title={cue.reason}
                            >
                              Trigger: {cue.reason}
                            </p>
                          )}

                          <div className="flex items-center justify-between gap-2 text-[10px]">
                            <span className="text-zinc-500">Nudge timing</span>
                            <div className="flex items-center gap-1">
                              <button
                                type="button"
                                onClick={() =>
                                  updateSfxCue(cue.id, {
                                    time: Number(
                                      Math.max(activeClip.startTime, cue.time - 0.15).toFixed(2)
                                    ),
                                  })
                                }
                                className="px-1.5 py-0.5 rounded bg-white border border-zinc-200 hover:bg-zinc-100 font-mono text-zinc-700 cursor-pointer"
                              >
                                -0.15s
                              </button>
                              <button
                                type="button"
                                onClick={() =>
                                  updateSfxCue(cue.id, {
                                    time: Number(
                                      Math.min(activeClip.endTime - 0.1, cue.time + 0.15).toFixed(2)
                                    ),
                                  })
                                }
                                className="px-1.5 py-0.5 rounded bg-white border border-zinc-200 hover:bg-zinc-100 font-mono text-zinc-700 cursor-pointer"
                              >
                                +0.15s
                              </button>
                            </div>
                          </div>

                          <div className="flex items-center justify-between gap-2 text-[10px]">
                            <span className="text-zinc-500">Screen flash</span>
                            <div className="grid grid-cols-3 gap-1">
                              {(
                                [
                                  { id: 'none', label: 'None' },
                                  { id: 'green', label: 'Green' },
                                  { id: 'red', label: 'Red' },
                                ] as Array<{ id: FlashColor; label: string }>
                              ).map((fc) => {
                                const activeFc = cue.flashColor || 'none';
                                return (
                                  <button
                                    key={fc.id}
                                    type="button"
                                    onClick={() => updateSfxCue(cue.id, { flashColor: fc.id })}
                                    className={`px-2 py-0.5 rounded font-semibold border cursor-pointer transition-colors ${
                                      activeFc === fc.id
                                        ? fc.id === 'green'
                                          ? 'bg-emerald-600 text-white border-emerald-600'
                                          : fc.id === 'red'
                                          ? 'bg-red-600 text-white border-red-600'
                                          : 'bg-zinc-950 text-white border-zinc-950'
                                        : 'bg-white text-zinc-600 border-zinc-200 hover:border-zinc-400'
                                    }`}
                                  >
                                    {fc.label}
                                  </button>
                                );
                              })}
                            </div>
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                {/* Quick Flash + Sound Combos (Add at Playhead) */}
                <div className="space-y-1.5 pt-3 border-t border-zinc-200">
                  <div className="flex items-center justify-between text-[11px] text-zinc-600">
                    <span className="font-semibold text-zinc-800">Flash + Sound Combos</span>
                    <span className="text-[10px] text-zinc-500">Drops at playhead</span>
                  </div>
                  <div className="grid grid-cols-2 gap-1.5">
                    <button
                      type="button"
                      onClick={() => addSfxAtPlayhead('ding', 'green')}
                      className="flex items-center gap-1.5 px-2.5 py-2 rounded-lg border border-emerald-200 bg-emerald-50 hover:bg-emerald-100 text-emerald-950 text-[11px] font-semibold transition-colors cursor-pointer"
                    >
                      <span className="w-2 h-2 rounded-full bg-emerald-500 shrink-0" />
                      <span className="truncate">Green + Ding</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => addSfxAtPlayhead('boom', 'red')}
                      className="flex items-center gap-1.5 px-2.5 py-2 rounded-lg border border-red-200 bg-red-50 hover:bg-red-100 text-red-950 text-[11px] font-semibold transition-colors cursor-pointer"
                    >
                      <span className="w-2 h-2 rounded-full bg-red-500 shrink-0" />
                      <span className="truncate">Red + Boom</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => addSfxAtPlayhead('bone-crack', 'red')}
                      className="flex items-center gap-1.5 px-2.5 py-2 rounded-lg border border-red-200 bg-red-50 hover:bg-red-100 text-red-950 text-[11px] font-semibold transition-colors cursor-pointer"
                    >
                      <span className="w-2 h-2 rounded-full bg-red-500 shrink-0" />
                      <span className="truncate">Red + Crack</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => addSfxAtPlayhead('core', 'red')}
                      className="flex items-center gap-1.5 px-2.5 py-2 rounded-lg border border-red-200 bg-red-50 hover:bg-red-100 text-red-950 text-[11px] font-semibold transition-colors cursor-pointer"
                    >
                      <span className="w-2 h-2 rounded-full bg-red-500 shrink-0" />
                      <span className="truncate">Red + Core</span>
                    </button>
                  </div>
                </div>

                {/* Quick Drop & Audition Soundboard */}
                <div className="space-y-2 pt-3 border-t border-zinc-200">
                  <div className="flex items-center justify-between text-[11px] text-zinc-500">
                    <span>Soundboard (add at playhead)</span>
                    <span className="font-mono tabular-nums">{SFX_CATALOG.length} sounds</span>
                  </div>
                  <div className="relative">
                    <Search className="w-3 h-3 text-zinc-400 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" aria-hidden="true" />
                    <input
                      type="text"
                      value={sfxSearch}
                      onChange={(e) => setSfxSearch(e.target.value)}
                      placeholder="Filter sounds (e.g. undertaker, choir, explosion)..."
                      className="w-full rounded-lg border border-zinc-200 bg-white pl-7 pr-2.5 py-1 text-[11px] text-zinc-900 placeholder:text-zinc-400 focus:outline-none focus:border-zinc-950"
                    />
                  </div>
                  <div className="grid grid-cols-2 gap-1.5 max-h-56 overflow-y-auto pr-0.5">
                    {SFX_CATALOG.filter((sfx) => {
                      const q = sfxSearch.trim().toLowerCase();
                      return (
                        !q ||
                        sfx.label.toLowerCase().includes(q) ||
                        sfx.vibe.toLowerCase().includes(q) ||
                        sfx.id.toLowerCase().includes(q)
                      );
                    }).map((sfx) => (
                      <div
                        key={sfx.id}
                        className="flex items-center rounded-lg border border-zinc-200 bg-white overflow-hidden"
                      >
                        <button
                          type="button"
                          aria-label={`Preview ${sfx.label}`}
                          onClick={() => previewSfx(sfx.id)}
                          className="p-1.5 text-zinc-900 hover:bg-zinc-100 border-r border-zinc-200 cursor-pointer shrink-0"
                        >
                          <Play className="w-3 h-3" aria-hidden="true" />
                        </button>
                        <button
                          type="button"
                          onClick={() => addSfxAtPlayhead(sfx.id)}
                          title={`${sfx.label} — ${sfx.vibe}`}
                          className="flex-1 text-left px-2 py-1.5 text-[11px] font-medium text-zinc-800 hover:bg-zinc-100 truncate cursor-pointer"
                        >
                          + {sfx.label}
                        </button>
                      </div>
                    ))}
                  </div>
                </div>
              </div>

              {/* AI Auto Subtitles */}
              <div className="pt-4 border-t border-zinc-200 space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-semibold text-zinc-950 flex items-center gap-1.5">
                    <Sparkles className="w-3.5 h-3.5 text-zinc-900" aria-hidden="true" />
                    <span>AI Auto Subtitles</span>
                    <span className="text-[10px] font-mono text-zinc-500 tabular-nums">
                      ({activeClip.captions.length})
                    </span>
                  </span>
                  <button
                    type="button"
                    onClick={toggleCaptionsEnabled}
                    className={`px-2 py-0.5 rounded text-[11px] font-semibold cursor-pointer border ${
                      activeClip.captionStyle !== 'none'
                        ? 'bg-zinc-950 text-white border-zinc-950'
                        : 'bg-white border-zinc-300 text-zinc-600'
                    }`}
                  >
                    {activeClip.captionStyle !== 'none' ? 'Captions: ON' : 'Captions: OFF'}
                  </button>
                </div>

                <div className="flex flex-wrap gap-1">
                  {(
                    [
                      { id: 'auto', label: 'Auto' },
                      { id: 'en', label: 'English' },
                      { id: 'hinglish', label: 'Hinglish' },
                      { id: 'hi', label: 'Hindi' },
                      { id: 'es', label: 'Spanish' },
                    ] as Array<{ id: SubtitleLanguage; label: string }>
                  ).map((lang) => (
                    <button
                      key={lang.id}
                      type="button"
                      onClick={() => {
                        setSubtitleLang(lang.id);
                        onUpdateClip(activeClip.id, { subtitleLanguage: lang.id });
                      }}
                      className={`px-2 py-1 rounded text-[11px] font-medium cursor-pointer whitespace-nowrap border ${
                        activeSubtitleLang === lang.id
                          ? 'bg-zinc-950 text-white border-zinc-950 font-semibold'
                          : 'bg-white border-zinc-200 text-zinc-700 hover:border-zinc-400'
                      }`}
                    >
                      {lang.label}
                    </button>
                  ))}
                </div>

                <button
                  type="button"
                  disabled={isSyncingCaptions}
                  onClick={() => handleSyncCaptions()}
                  className="w-full inline-flex items-center justify-center gap-1.5 px-3 py-2 min-h-[38px] sm:min-h-0 rounded-lg border border-zinc-300 bg-white hover:bg-zinc-950 hover:text-white hover:border-zinc-950 text-zinc-900 text-xs font-semibold transition-colors cursor-pointer disabled:opacity-50"
                >
                  <Sparkles className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>
                    {isSyncingCaptions
                      ? 'Generating AI Subtitles...'
                      : activeClip.captions.length > 0
                      ? 'Regenerate AI Subtitles'
                      : 'Generate AI Subtitles'}
                  </span>
                </button>
              </div>
            </div>
          )}

          {inspectorTab === 'ai' && (
            <div className="space-y-5">
              {aiMode === 'offline' && (
                <div className="rounded-lg border border-zinc-200 bg-zinc-50 px-3 py-2.5 text-[11px] text-zinc-700 space-y-1.5">
                  <p className="leading-snug">
                    <span className="font-semibold text-zinc-950">Offline Mode Active:</span>{' '}
                    Auto-Edit styles, Smart Trim, Hook Rewriter, Captions, On-Screen Text, and
                    Auto SFX run locally without AI APIs. Custom prompt editing requires Normal or
                    Pro mode.
                  </p>
                  {onAiModeChange && (
                    <button
                      type="button"
                      onClick={() => onAiModeChange('normal')}
                      className="px-2 py-1 rounded border border-zinc-300 bg-white hover:bg-zinc-100 text-[10px] font-semibold text-zinc-900 cursor-pointer"
                    >
                      Switch to Normal Mode
                    </button>
                  )}
                </div>
              )}
              {/* AI Auto Edit Studio */}
              {onAutoEditClip && (
                <div className="rounded-xl border border-zinc-200 bg-zinc-50/70 p-3 space-y-3">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-1.5">
                      <Sparkles className="w-3.5 h-3.5 text-zinc-950" aria-hidden="true" />
                      <h3 className="text-xs font-semibold text-zinc-950">AI Auto Edit Studio</h3>
                    </div>
                    {activeClip.aiEditDecisions && activeClip.aiEditDecisions.length > 0 && (
                      <span className="text-[10px] font-mono text-zinc-600 tabular-nums">
                        {activeClip.aiEditDecisions.filter((d) => d.enabled !== false).length} decisions
                      </span>
                    )}
                  </div>

                  <div className="space-y-1.5">
                    {AI_EDIT_STYLES.map((styleMeta) => {
                      const active = selectedAutoEditStyle === styleMeta.id;
                      return (
                        <button
                          key={styleMeta.id}
                          type="button"
                          onClick={() => setSelectedAutoEditStyle(styleMeta.id)}
                          className={`w-full text-left rounded-lg border p-2.5 transition-colors cursor-pointer ${
                            active
                              ? 'bg-zinc-950 border-zinc-950 text-white'
                              : 'bg-white border-zinc-200 text-zinc-900 hover:border-zinc-400'
                          }`}
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-xs font-semibold">{styleMeta.label}</span>
                            {activeClip.aiEditStyle === styleMeta.id && (
                              <span
                                className={`text-[10px] font-mono ${
                                  active ? 'text-zinc-300' : 'text-zinc-500'
                                }`}
                              >
                                Applied
                              </span>
                            )}
                          </div>
                          <p
                            className={`text-[11px] mt-1 leading-snug ${
                              active ? 'text-zinc-300' : 'text-zinc-500'
                            }`}
                          >
                            {styleMeta.summary}
                          </p>
                        </button>
                      );
                    })}
                  </div>

                  <button
                    type="button"
                    disabled={isRunningAutoEdit}
                    onClick={() => handleRunAutoEdit()}
                    className="w-full inline-flex items-center justify-center gap-2 px-3 py-2.5 min-h-[40px] sm:min-h-0 rounded-lg bg-zinc-950 hover:bg-zinc-800 text-white text-xs font-semibold transition-colors cursor-pointer disabled:opacity-50 whitespace-nowrap"
                  >
                    <Wand2 className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>
                      {isRunningAutoEdit
                        ? 'Analyzing Video, Audio & Building Edit...'
                        : 'Run AI Auto-Edit'}
                    </span>
                  </button>

                  {autoEditStatusNote && (
                    <p className="text-[11px] text-zinc-800 bg-white border border-zinc-200 rounded-lg px-2.5 py-2 leading-snug">
                      {autoEditStatusNote}
                    </p>
                  )}

                  {activeClip.aiVideoUnderstanding && (
                    <div className="rounded-lg border border-zinc-200 bg-white p-2.5 space-y-1.5 text-[11px]">
                      <p className="font-medium text-zinc-900 leading-snug">
                        {activeClip.aiVideoUnderstanding.summary}
                      </p>
                      <div className="grid grid-cols-2 gap-1 font-mono text-[10px] text-zinc-600 tabular-nums pt-0.5">
                        <span>
                          Facecam: {activeClip.aiVideoUnderstanding.hasFacecam ? 'Yes' : 'No'}
                        </span>
                        <span>Scenes: {activeClip.aiVideoUnderstanding.scenes?.length || 0}</span>
                        <span>
                          Audio Peaks: {activeClip.aiVideoUnderstanding.audioPeaks?.length || 0}
                        </span>
                        <span>
                          Reactions: {activeClip.aiVideoUnderstanding.reactions?.length || 0}
                        </span>
                      </div>
                    </div>
                  )}
                </div>
              )}

              {videoMode === 'streamer' && (
                <div className="flex items-center justify-between rounded-lg border border-zinc-200 bg-zinc-50 px-3 py-2">
                  <div>
                    <p className="text-[11px] text-zinc-500">Virality Potential</p>
                    <p className={`text-xs font-semibold ${scoreTone.textClass}`}>{scoreTone.label}</p>
                  </div>
                  <span className="text-xl font-mono font-bold text-zinc-950 tabular-nums">
                    {activeClip.viralityScore}
                    <span className="text-xs text-zinc-400 font-normal">/100</span>
                  </span>
                </div>
              )}
              {/* Quick 1-Click AI Actions */}
              <div className="space-y-2.5">
                <label className="block text-xs font-medium text-zinc-700">
                  One-Click AI Enhancers
                </label>
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-1 gap-2">
                  <button
                    type="button"
                    disabled={isAiTrimming}
                    onClick={handleAiSmartTrim}
                    className="w-full inline-flex items-center justify-center gap-2 px-3 py-2.5 min-h-[42px] sm:min-h-0 rounded-lg border border-zinc-200 bg-white hover:bg-zinc-100 text-zinc-900 text-xs font-semibold transition-colors cursor-pointer disabled:opacity-50"
                  >
                    <Scissors className="w-3.5 h-3.5 text-zinc-900" aria-hidden="true" />
                    <span>{isAiTrimming ? 'Trimming Silence...' : 'AI Smart Trim Dead Air'}</span>
                  </button>

                  <button
                    type="button"
                    disabled={isAiEditing}
                    onClick={() => handleAiEditAction('polish')}
                    className="w-full inline-flex items-center justify-center gap-2 px-3 py-2.5 min-h-[42px] sm:min-h-0 rounded-lg bg-zinc-950 hover:bg-zinc-800 text-white text-xs font-semibold transition-colors cursor-pointer disabled:opacity-50"
                  >
                    <Wand2 className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>
                      {isAiEditing ? 'Polishing Clip...' : 'AI Auto-Style & Highlight Words'}
                    </span>
                  </button>

                  <button
                    type="button"
                    onClick={applyViralReactionPreset}
                    className="w-full inline-flex items-center justify-center gap-2 px-3 py-2.5 min-h-[42px] sm:min-h-0 rounded-lg border border-zinc-300 bg-zinc-100 hover:bg-zinc-200 text-zinc-950 text-xs font-semibold transition-colors cursor-pointer"
                  >
                    <Columns2 className="w-3.5 h-3.5 text-zinc-900" aria-hidden="true" />
                    <span>Viral Reaction Split (HDR + Pop + Busted)</span>
                  </button>

                  <button
                    type="button"
                    disabled={isSyncingCaptions}
                    onClick={() => handleSyncCaptions()}
                    className="w-full inline-flex items-center justify-center gap-2 px-3 py-2.5 min-h-[42px] sm:min-h-0 rounded-lg border border-zinc-200 bg-white hover:bg-zinc-100 text-zinc-900 text-xs font-semibold transition-colors cursor-pointer disabled:opacity-50"
                  >
                    <Sparkles className="w-3.5 h-3.5 text-zinc-900" aria-hidden="true" />
                    <span>
                      {isSyncingCaptions ? 'Aligning Subtitles...' : 'Generate / Re-Sync AI Auto Subtitles'}
                    </span>
                  </button>
                </div>

                {aiTrimNote && (
                  <p className="text-[11px] text-zinc-800 bg-zinc-100 border border-zinc-200 rounded-lg px-2.5 py-2">
                    {aiTrimNote}
                  </p>
                )}
                {aiEditNote && (
                  <p className="text-[11px] text-zinc-900 bg-zinc-100 border border-zinc-300 rounded-lg px-2.5 py-2">
                    {aiEditNote}
                  </p>
                )}
              </div>

              {/* Custom AI Clip Editor */}
              <div className="space-y-2.5 pt-4 border-t border-zinc-200">
                <label htmlFor="ai-edit-prompt" className="block text-xs font-medium text-zinc-700">
                  Ask AI to Edit This Clip
                </label>
                <textarea
                  id="ai-edit-prompt"
                  rows={2}
                  value={aiEditPrompt}
                  onChange={(e) => setAiEditPrompt(e.target.value)}
                  placeholder="e.g. Switch to single-word amber captions, center frame, and add a bold question hook"
                  className="w-full rounded-lg border border-zinc-200 bg-zinc-50 px-3 py-2 text-xs text-zinc-950 placeholder:text-zinc-400 focus:outline-none focus:border-zinc-950 focus:bg-white resize-none"
                />
                <div className="flex flex-wrap gap-1.5">
                  {[
                    'Reaction split with HDR pop & busted ending',
                    'Single-word Hormozi captions',
                    'Clean white box + hook banner',
                    'Square 1:1 with karaoke captions',
                  ].map((preset) => (
                    <button
                      key={preset}
                      type="button"
                      disabled={isAiEditing}
                      onClick={() => handleAiEditAction('custom', preset)}
                      className="px-2.5 py-1 rounded-md border border-zinc-200 bg-white hover:bg-zinc-100 text-[11px] text-zinc-700 cursor-pointer transition-colors"
                    >
                      {preset}
                    </button>
                  ))}
                </div>
                <button
                  type="button"
                  disabled={isAiEditing || !aiEditPrompt.trim()}
                  onClick={() => handleAiEditAction('custom')}
                  className="w-full inline-flex items-center justify-center gap-1.5 px-3 py-2 min-h-[40px] sm:min-h-0 rounded-lg bg-zinc-950 hover:bg-zinc-800 text-white text-xs font-semibold transition-colors cursor-pointer disabled:opacity-50"
                >
                  <Sparkles className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>{isAiEditing ? 'Applying AI Edits...' : 'Apply Custom AI Edit'}</span>
                </button>
              </div>

              {/* AI Hook & Title Rewriter */}
              <div className="space-y-2.5 pt-4 border-t border-zinc-200">
                <label className="block text-xs font-medium text-zinc-700">
                  AI Viral Title &amp; Hook Rewriter
                </label>
                <div className="grid grid-cols-4 gap-1">
                  {(
                    [
                      { id: 'viral', label: 'Viral' },
                      { id: 'curiosity', label: 'Curiosity' },
                      { id: 'bold', label: 'Bold' },
                      { id: 'educational', label: 'How-To' },
                    ] as Array<{ id: AiRewriteTone; label: string }>
                  ).map((t) => (
                    <button
                      key={t.id}
                      type="button"
                      onClick={() => setAiRewriteTone(t.id)}
                      className={`py-1.5 px-1 rounded text-[11px] font-medium cursor-pointer whitespace-nowrap border ${
                        aiRewriteTone === t.id
                          ? 'bg-zinc-950 text-white border-zinc-950 font-semibold'
                          : 'bg-white text-zinc-600 border-zinc-200 hover:text-zinc-950'
                      }`}
                    >
                      {t.label}
                    </button>
                  ))}
                </div>
                <button
                  type="button"
                  disabled={isAiRewriting}
                  onClick={handleAiRewrite}
                  className="w-full inline-flex items-center justify-center gap-1.5 px-3 py-2 min-h-[40px] sm:min-h-0 rounded-lg border border-zinc-300 bg-white hover:bg-zinc-100 text-zinc-900 text-xs font-semibold transition-colors cursor-pointer disabled:opacity-50"
                >
                  <Sparkles className="w-3.5 h-3.5 text-zinc-900" aria-hidden="true" />
                  <span>
                    {isAiRewriting ? 'Generating Rewrites...' : 'Generate 3 Hook Variations'}
                  </span>
                </button>

                {aiRewriteOptions.length > 0 && (
                  <div className="space-y-2">
                    {aiRewriteOptions.map((opt, idx) => (
                      <div
                        key={idx}
                        className="rounded-lg border border-zinc-200 bg-zinc-50 p-2.5 space-y-1.5"
                      >
                        <div className="flex items-center justify-between gap-2 text-[10px] font-mono text-zinc-600">
                          <span>{opt.angle}</span>
                          <span>Option {idx + 1}</span>
                        </div>
                        <p className="text-xs font-semibold text-zinc-950 leading-snug">
                          {opt.title}
                        </p>
                        <p className="text-[11px] text-zinc-600 leading-snug">{opt.hook}</p>
                        <div className="flex items-center gap-1.5 pt-1">
                          <button
                            type="button"
                            onClick={() =>
                              onUpdateClip(activeClip.id, { title: opt.title, hook: opt.hook })
                            }
                            className="flex-1 py-1.5 px-2 rounded bg-white border border-zinc-200 hover:bg-zinc-100 text-[11px] font-medium text-zinc-800 cursor-pointer"
                          >
                            Use Title
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              onUpdateClip(activeClip.id, {
                                title: opt.title,
                                hook: opt.hook,
                                onScreenTextEnabled: true,
                                onScreenTexts: [
                                  {
                                    id: `ost_rw_${Date.now().toString(36)}`,
                                    text: opt.onScreenBanner,
                                    start: activeClip.startTime,
                                    end: Number(
                                      Math.min(activeClip.endTime, activeClip.startTime + 4.5).toFixed(2)
                                    ),
                                  },
                                ],
                              })
                            }
                            className="flex-1 py-1.5 px-2 rounded bg-zinc-950 hover:bg-zinc-800 text-[11px] font-semibold text-white cursor-pointer"
                          >
                            + Hook Banner
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          )}
          {inspectorTab === 'framing' && (
            <>
              {/* Aspect Ratio */}
              <div className="space-y-2">
                <label className="block text-xs font-semibold text-zinc-800">Aspect Ratio</label>
                <div className="grid grid-cols-3 gap-2">
                  {aspectChoices.map((opt) => (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => onUpdateClip(activeClip.id, { aspectRatio: opt.id })}
                      className={`py-2 rounded-lg text-xs font-mono font-medium transition-colors cursor-pointer border ${
                        activeClip.aspectRatio === opt.id
                          ? 'bg-zinc-950 text-white border-zinc-950 font-semibold'
                          : 'bg-white text-zinc-700 border-zinc-200 hover:border-zinc-400'
                      }`}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
              </div>

              {/* Framing Mode */}
              <div className="space-y-2">
                <label className="block text-xs font-semibold text-zinc-800">Reframe Mode</label>
                <div
                  className={`grid gap-1.5 ${
                    videoMode === 'streamer' ? 'grid-cols-3' : 'grid-cols-2'
                  }`}
                >
                  {cropChoices
                    .filter((opt) => videoMode === 'streamer' || opt.id !== 'split')
                    .map((opt) => (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() => {
                          if (opt.id === 'split') {
                            onUpdateClip(activeClip.id, {
                              cropMode: 'split',
                              splitSource: activeClip.splitSource || 'self',
                              splitRatio: activeClip.splitRatio ?? 0.42,
                              splitDivider: activeClip.splitDivider ?? true,
                              splitTopCrop: activeClip.splitTopCrop || { x: 0.5, y: 0.25, zoom: 1 },
                              splitBottomCrop: activeClip.splitBottomCrop || { x: 0.5, y: 0.72, zoom: 1 },
                            });
                          } else {
                            onUpdateClip(activeClip.id, { cropMode: opt.id });
                          }
                        }}
                        className={`py-2 px-1.5 rounded-lg text-[11px] sm:text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer border ${
                          activeClip.cropMode === opt.id
                            ? 'bg-zinc-950 text-white border-zinc-950 font-semibold'
                            : 'bg-white text-zinc-700 border-zinc-200 hover:border-zinc-400'
                        }`}
                      >
                        {opt.label}
                      </button>
                    ))}
                </div>
              </div>

              {/* Horizontal Crop Focus (Fill mode) */}
              {activeClip.cropMode === 'fill' && (
                <div className="space-y-2">
                  <div className="flex items-center justify-between text-xs">
                    <label htmlFor="focus-x-slider" className="font-medium text-zinc-700">
                      Subject Horizontal Focus
                    </label>
                    <span className="font-mono text-zinc-950 font-semibold tabular-nums">
                      {Math.round(activeClip.focusX * 100)}%
                    </span>
                  </div>
                  <input
                    id="focus-x-slider"
                    type="range"
                    min={0}
                    max={1}
                    step={0.01}
                    value={activeClip.focusX}
                    onChange={(e) =>
                      onUpdateClip(activeClip.id, { focusX: Number(e.target.value) })
                    }
                    className="w-full accent-zinc-950 cursor-pointer"
                  />
                  <div className="grid grid-cols-3 gap-1.5 text-[11px]">
                    {[
                      { label: 'Left', val: 0.2 },
                      { label: 'Center', val: 0.5 },
                      { label: 'Right', val: 0.8 },
                    ].map((preset) => (
                      <button
                        key={preset.label}
                        type="button"
                        onClick={() => onUpdateClip(activeClip.id, { focusX: preset.val })}
                        className="py-1 rounded bg-white border border-zinc-200 hover:border-zinc-400 text-zinc-700 cursor-pointer"
                      >
                        {preset.label}
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {/* Split-Screen Framing Controls */}
              {activeClip.cropMode === 'split' && (
                <div className="pt-4 border-t border-zinc-200 space-y-3.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-semibold text-zinc-950">Split-Screen Framing</span>
                    <button
                      type="button"
                      onClick={() =>
                        onUpdateClip(activeClip.id, {
                          splitTopCrop: bottomCrop,
                          splitBottomCrop: topCrop,
                        })
                      }
                      className="inline-flex items-center gap-1 px-2 py-1 rounded-md bg-white border border-zinc-200 hover:border-zinc-400 text-[11px] font-medium text-zinc-900 cursor-pointer whitespace-nowrap"
                    >
                      <ArrowUpDown className="w-3 h-3" aria-hidden="true" />
                      <span>Swap Panes</span>
                    </button>
                  </div>

                  <button
                    type="button"
                    onClick={() => setCropModalTarget('top')}
                    className="w-full inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg bg-zinc-950 hover:bg-zinc-800 text-white text-xs font-semibold transition-colors cursor-pointer"
                  >
                    <Crop className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>Crop &amp; Select Facecam Area Visually</span>
                  </button>

                  {/* Split Source Toggle */}
                  <div className="space-y-1.5">
                    <label className="block text-[11px] font-medium text-zinc-600">
                      Bottom Video Source
                    </label>
                    <div className="grid grid-cols-2 gap-1.5">
                      {(
                        [
                          { id: 'self', label: 'Same Video (Dual Crop)' },
                          { id: 'project', label: '2nd Library Video' },
                        ] as Array<{ id: 'self' | 'project'; label: string }>
                      ).map((srcOpt) => {
                        const isSelected = (activeClip.splitSource || 'self') === srcOpt.id;
                        return (
                          <button
                            key={srcOpt.id}
                            type="button"
                            onClick={() =>
                              onUpdateClip(activeClip.id, {
                                splitSource: srcOpt.id,
                                splitSecondaryProjectId:
                                  srcOpt.id === 'project'
                                    ? activeClip.splitSecondaryProjectId ||
                                      otherLibraryProjects[0]?.id
                                    : activeClip.splitSecondaryProjectId,
                              })
                            }
                            className={`py-1.5 px-2 rounded-md text-[11px] font-medium transition-colors whitespace-nowrap cursor-pointer border ${
                              isSelected
                                ? 'bg-zinc-950 text-white border-zinc-950 font-semibold'
                                : 'bg-white text-zinc-700 border-zinc-200 hover:border-zinc-400'
                            }`}
                          >
                            {srcOpt.label}
                          </button>
                        );
                      })}
                    </div>

                    {activeClip.splitSource === 'project' && (
                      <div className="pt-1">
                        {otherLibraryProjects.length > 0 ? (
                          <select
                            aria-label="Secondary library video for bottom pane"
                            value={
                              activeClip.splitSecondaryProjectId || otherLibraryProjects[0]?.id || ''
                            }
                            onChange={(e) =>
                              onUpdateClip(activeClip.id, {
                                splitSecondaryProjectId: e.target.value,
                              })
                            }
                            className="w-full rounded-lg border border-zinc-200 bg-white px-2.5 py-1.5 text-xs text-zinc-950 focus:outline-none focus:border-zinc-950"
                          >
                            {otherLibraryProjects.map((p) => (
                              <option key={p.id} value={p.id}>
                                {p.originalName} ({formatDurationLabel(p.duration)})
                              </option>
                            ))}
                          </select>
                        ) : (
                          <p className="text-[11px] text-amber-800 bg-amber-50 border border-amber-200 rounded-lg px-2.5 py-1.5">
                            Upload a second video in your Library to stack two different videos.
                          </p>
                        )}
                      </div>
                    )}
                  </div>

                  {/* Top Cam Quick Presets */}
                  <div className="space-y-1.5">
                    <span className="block text-[11px] font-medium text-zinc-600">
                      Top Cam Preset
                    </span>
                    <div className="flex flex-wrap gap-1.5">
                      {[
                        { label: 'Top Half', cfg: { x: 0.5, y: 0.25, zoom: 1 } },
                        { label: 'Bottom-Left Cam', cfg: { x: 0.16, y: 0.78, zoom: 2.4 } },
                        { label: 'Top-Left Cam', cfg: { x: 0.16, y: 0.22, zoom: 2.4 } },
                        { label: 'Top-Right Cam', cfg: { x: 0.84, y: 0.22, zoom: 2.4 } },
                        { label: 'Bottom-Right Cam', cfg: { x: 0.84, y: 0.78, zoom: 2.4 } },
                      ].map((p) => (
                        <button
                          key={p.label}
                          type="button"
                          onClick={() => onUpdateClip(activeClip.id, { splitTopCrop: p.cfg })}
                          className="px-2 py-1 rounded bg-white border border-zinc-200 hover:border-zinc-400 text-[11px] text-zinc-700 font-medium cursor-pointer whitespace-nowrap"
                        >
                          {p.label}
                        </button>
                      ))}
                    </div>
                  </div>

                  {/* Split Ratio + Divider Toggle */}
                  <div className="space-y-1.5 pt-2 border-t border-zinc-200">
                    <div className="flex items-center justify-between text-[11px]">
                      <label htmlFor="split-ratio-slider" className="font-medium text-zinc-700">
                        Split Ratio (Top / Bottom)
                      </label>
                      <span className="font-mono font-semibold text-zinc-950 tabular-nums">
                        {Math.round(splitRatio * 100)}% / {Math.round((1 - splitRatio) * 100)}%
                      </span>
                    </div>
                    <input
                      id="split-ratio-slider"
                      type="range"
                      min={0.25}
                      max={0.75}
                      step={0.01}
                      value={splitRatio}
                      onChange={(e) =>
                        onUpdateClip(activeClip.id, { splitRatio: Number(e.target.value) })
                      }
                      className="w-full accent-zinc-950 cursor-pointer"
                    />
                    <div className="flex items-center justify-between pt-0.5">
                      <span className="text-[11px] font-medium text-zinc-700">
                        Sleek Divider Line
                      </span>
                      <button
                        type="button"
                        role="switch"
                        aria-checked={activeClip.splitDivider !== false}
                        onClick={() =>
                          onUpdateClip(activeClip.id, {
                            splitDivider: !(activeClip.splitDivider !== false),
                          })
                        }
                        className={`relative inline-flex h-5 w-9 shrink-0 cursor-pointer rounded-full border transition-colors ${
                          activeClip.splitDivider !== false
                            ? 'bg-zinc-950 border-zinc-950'
                            : 'bg-zinc-200 border-zinc-300'
                        }`}
                      >
                        <span
                          className={`inline-block h-4 w-4 transform rounded-full transition-transform mt-[1px] bg-white shadow-xs ${
                            activeClip.splitDivider !== false ? 'translate-x-4' : 'translate-x-0.5'
                          }`}
                        />
                      </button>
                    </div>
                  </div>

                  {/* Top Cam Fine Sliders */}
                  <div className="space-y-2 pt-2 border-t border-zinc-200">
                    <div className="flex items-center justify-between text-[11px] font-semibold text-zinc-900">
                      <span>Top Cam Crop</span>
                      <span className="font-mono text-zinc-600 tabular-nums">
                        X {Math.round(topCrop.x * 100)}% · Y {Math.round(topCrop.y * 100)}% ·{' '}
                        {topCrop.zoom.toFixed(1)}x
                      </span>
                    </div>
                    <div className="grid grid-cols-3 gap-2 text-[10px] text-zinc-600">
                      <label className="space-y-1">
                        <span>Pan X</span>
                        <input
                          type="range"
                          min={0}
                          max={1}
                          step={0.01}
                          value={topCrop.x}
                          onChange={(e) =>
                            onUpdateClip(activeClip.id, {
                              splitTopCrop: { ...topCrop, x: Number(e.target.value) },
                            })
                          }
                          className="w-full accent-zinc-950 cursor-pointer"
                        />
                      </label>
                      <label className="space-y-1">
                        <span>Pan Y</span>
                        <input
                          type="range"
                          min={0}
                          max={1}
                          step={0.01}
                          value={topCrop.y}
                          onChange={(e) =>
                            onUpdateClip(activeClip.id, {
                              splitTopCrop: { ...topCrop, y: Number(e.target.value) },
                            })
                          }
                          className="w-full accent-zinc-950 cursor-pointer"
                        />
                      </label>
                      <label className="space-y-1">
                        <span>Zoom</span>
                        <input
                          type="range"
                          min={1}
                          max={6}
                          step={0.05}
                          value={topCrop.zoom}
                          onChange={(e) =>
                            onUpdateClip(activeClip.id, {
                              splitTopCrop: { ...topCrop, zoom: Number(e.target.value) },
                            })
                          }
                          className="w-full accent-zinc-950 cursor-pointer"
                        />
                      </label>
                    </div>
                  </div>

                  {/* Bottom View Fine Sliders */}
                  <div className="space-y-2 pt-2 border-t border-zinc-200">
                    <div className="flex items-center justify-between text-[11px] font-semibold text-zinc-900">
                      <span>Bottom View Crop</span>
                      <span className="font-mono text-zinc-600 tabular-nums">
                        X {Math.round(bottomCrop.x * 100)}% · Y {Math.round(bottomCrop.y * 100)}% ·{' '}
                        {bottomCrop.zoom.toFixed(1)}x
                      </span>
                    </div>
                    <div className="grid grid-cols-3 gap-2 text-[10px] text-zinc-600">
                      <label className="space-y-1">
                        <span>Pan X</span>
                        <input
                          type="range"
                          min={0}
                          max={1}
                          step={0.01}
                          value={bottomCrop.x}
                          onChange={(e) =>
                            onUpdateClip(activeClip.id, {
                              splitBottomCrop: { ...bottomCrop, x: Number(e.target.value) },
                            })
                          }
                          className="w-full accent-zinc-950 cursor-pointer"
                        />
                      </label>
                      <label className="space-y-1">
                        <span>Pan Y</span>
                        <input
                          type="range"
                          min={0}
                          max={1}
                          step={0.01}
                          value={bottomCrop.y}
                          onChange={(e) =>
                            onUpdateClip(activeClip.id, {
                              splitBottomCrop: { ...bottomCrop, y: Number(e.target.value) },
                            })
                          }
                          className="w-full accent-zinc-950 cursor-pointer"
                        />
                      </label>
                      <label className="space-y-1">
                        <span>Zoom</span>
                        <input
                          type="range"
                          min={1}
                          max={6}
                          step={0.05}
                          value={bottomCrop.zoom}
                          onChange={(e) =>
                            onUpdateClip(activeClip.id, {
                              splitBottomCrop: { ...bottomCrop, zoom: Number(e.target.value) },
                            })
                          }
                          className="w-full accent-zinc-950 cursor-pointer"
                        />
                      </label>
                    </div>
                  </div>
                </div>
              )}

              {/* Caption Style Presets */}
              <div className="space-y-2 pt-4 border-t border-zinc-200">
                <label className="block text-xs font-semibold text-zinc-800">Kinetic Caption Style</label>
                <div className="grid grid-cols-2 gap-2">
                  {captionStyleChoices.map((st) => (
                    <button
                      key={st.id}
                      type="button"
                      onClick={() => onUpdateClip(activeClip.id, { captionStyle: st.id })}
                      className={`py-2 px-3 rounded-lg text-xs font-medium text-left transition-colors cursor-pointer border ${
                        activeClip.captionStyle === st.id
                          ? 'bg-zinc-950 text-white border-zinc-950 font-semibold'
                          : 'bg-white text-zinc-700 border-zinc-200 hover:border-zinc-400'
                      }`}
                    >
                      {st.label}
                    </button>
                  ))}
                </div>
              </div>

              {/* Caption Display Mode: Phrase vs Single Word */}
              {activeClip.captionStyle !== 'none' && (
                <div className="space-y-2">
                  <label className="block text-xs font-semibold text-zinc-800">
                    Subtitle Layout
                  </label>
                  <div className="grid grid-cols-2 gap-2">
                    {(
                      [
                        { id: 'phrase', label: 'Phrase (2–4 words)' },
                        { id: 'single-word', label: 'Single Word' },
                      ] as Array<{ id: CaptionMode; label: string }>
                    ).map((m) => {
                      const currentMode = activeClip.captionMode || 'phrase';
                      return (
                        <button
                          key={m.id}
                          type="button"
                          onClick={() => onUpdateClip(activeClip.id, { captionMode: m.id })}
                          className={`py-2 px-2.5 rounded-lg text-xs font-medium transition-colors cursor-pointer whitespace-nowrap border ${
                            currentMode === m.id
                              ? 'bg-zinc-950 text-white border-zinc-950 font-semibold'
                              : 'bg-white text-zinc-700 border-zinc-200 hover:border-zinc-400'
                          }`}
                        >
                          {m.label}
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}

              {/* Subtitle Animation */}
              {activeClip.captionStyle !== 'none' && (
                <div className="space-y-2">
                  <label className="block text-xs font-semibold text-zinc-800">
                    Subtitle Animation
                  </label>
                  <div className="grid grid-cols-2 sm:grid-cols-3 gap-1.5">
                    {captionAnimationChoices.map((anim) => {
                      const currentAnim = activeClip.captionAnimation || 'word-pop';
                      const isSel =
                        anim.id === 'cinematic-glow'
                          ? currentAnim === 'cinematic-glow' && !isCinematicGlowMixActive
                          : currentAnim === anim.id;
                      return (
                        <button
                          key={anim.id}
                          type="button"
                          onClick={() => selectCaptionAnimation(anim.id)}
                          className={`py-2 px-2 rounded-lg text-xs font-medium text-center transition-colors cursor-pointer whitespace-nowrap border ${
                            anim.id === 'neon-outline' ||
                            anim.id === 'cinematic-neon' ||
                            anim.id === 'cinematic-glow'
                              ? 'col-span-2 sm:col-span-3'
                              : ''
                          } ${
                            isSel
                              ? 'bg-zinc-950 text-white border-zinc-950 font-semibold'
                              : 'bg-white text-zinc-700 border-zinc-200 hover:border-zinc-400'
                          }`}
                        >
                          {anim.label}
                        </button>
                      );
                    })}
                    <button
                      type="button"
                      onClick={selectCinematicGlowMixAll}
                      className={`col-span-2 sm:col-span-3 py-2 px-2.5 rounded-lg text-xs text-center transition-colors cursor-pointer whitespace-nowrap border flex items-center justify-center gap-2 ${
                        isCinematicGlowMixActive
                          ? 'bg-zinc-950 text-white border-zinc-950 font-semibold'
                          : 'bg-white text-zinc-800 border-zinc-200 hover:border-zinc-400 font-medium'
                      }`}
                    >
                      <span className="inline-flex items-center -space-x-1 shrink-0">
                        <span className="w-2.5 h-2.5 rounded-full border border-black/20 bg-[#6EE7B7]" />
                        <span className="w-2.5 h-2.5 rounded-full border border-black/20 bg-[#22D3EE]" />
                        <span className="w-2.5 h-2.5 rounded-full border border-black/20 bg-[#A855F7]" />
                      </span>
                      <span>Cinematic Glow: Mix All 3 (Auto Varying Colors)</span>
                    </button>
                  </div>
                  {renderNeonOutlineControls()}
                  {activeClip.captionAnimation === 'cinematic-glow' && (
                    <CinematicGlowControls
                      clip={activeClip}
                      currentTime={currentTime}
                      onUpdateClip={(patch) => onUpdateClip(activeClip.id, patch)}
                    />
                  )}
                </div>
              )}

              {/* Caption Position & Size */}
              {activeClip.captionStyle !== 'none' && (
                <div className="grid grid-cols-2 gap-3">
                  <div className="space-y-1.5">
                    <label className="block text-xs font-semibold text-zinc-800">Position</label>
                    <div className="grid grid-cols-3 gap-1">
                      {(['bottom', 'middle', 'top'] as CaptionPosition[]).map((pos) => (
                        <button
                          key={pos}
                          type="button"
                          onClick={() => onUpdateClip(activeClip.id, { captionPosition: pos })}
                          className={`py-1.5 rounded text-[11px] capitalize cursor-pointer border ${
                            activeClip.captionPosition === pos
                              ? 'bg-zinc-950 text-white border-zinc-950 font-semibold'
                              : 'bg-white text-zinc-700 border-zinc-200 hover:border-zinc-400'
                          }`}
                        >
                          {pos}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div className="space-y-1.5">
                    <label className="block text-xs font-semibold text-zinc-800">Text Size</label>
                    <div className="grid grid-cols-3 gap-1">
                      {(['sm', 'md', 'lg'] as CaptionSize[]).map((sz) => (
                        <button
                          key={sz}
                          type="button"
                          onClick={() => onUpdateClip(activeClip.id, { captionSize: sz })}
                          className={`py-1.5 rounded text-[11px] uppercase cursor-pointer border ${
                            activeClip.captionSize === sz
                              ? 'bg-zinc-950 text-white border-zinc-950 font-semibold'
                              : 'bg-white text-zinc-700 border-zinc-200 hover:border-zinc-400'
                          }`}
                        >
                          {sz}
                        </button>
                      ))}
                    </div>
                  </div>
                </div>
              )}

              {/* Viral Color Grade, Motion FX, Pinned Tag & Ending Stamp */}
              <div className="space-y-4 pt-4 border-t border-zinc-200">
                <div className="flex items-center gap-1.5 text-xs font-semibold text-zinc-950">
                  <Zap className="w-3.5 h-3.5 text-zinc-950" aria-hidden="true" />
                  <span>Viral Color &amp; FX</span>
                </div>

                {/* Color Grade & CC */}
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between">
                    <label className="block text-xs font-medium text-zinc-700">
                      Color Correction (CC)
                    </label>
                    <button
                      type="button"
                      onClick={() =>
                        onUpdateClip(activeClip.id, {
                          colorGrade: 'none',
                          sharpness: 0,
                          ccBrightness: 0,
                          ccContrast: 0,
                          ccSaturation: 0,
                        })
                      }
                      className="text-[11px] font-medium text-zinc-500 hover:text-zinc-950 cursor-pointer"
                    >
                      Reset CC
                    </button>
                  </div>
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5">
                    {(
                      [
                        { id: 'none', label: 'Original' },
                        { id: 'speed-crisp', label: 'Speed HDR' },
                        { id: 'viral-hdr', label: 'HDR Pop' },
                        { id: 'crisp-punch', label: 'Crisp' },
                        { id: 'cinematic', label: 'Cinema' },
                        { id: 'warm-glow', label: 'Warm' },
                        { id: 'cool-neon', label: 'Cool' },
                        { id: 'high-contrast', label: 'Gritty' },
                      ] as Array<{ id: ColorGrade; label: string }>
                    ).map((g) => {
                      const activeGrade = activeClip.colorGrade || 'none';
                      return (
                        <button
                          key={g.id}
                          type="button"
                          onClick={() => onUpdateClip(activeClip.id, { colorGrade: g.id })}
                          className={`py-1.5 px-2 rounded-lg text-[11px] font-medium transition-colors whitespace-nowrap cursor-pointer border ${
                            activeGrade === g.id
                              ? 'bg-zinc-950 text-white border-zinc-950 font-semibold'
                              : 'bg-white text-zinc-700 border-zinc-200 hover:border-zinc-400'
                          }`}
                        >
                          {g.label}
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* Sharpness & CC Sliders */}
                <div className="space-y-2.5 pt-2 border-t border-zinc-200">
                  <div className="space-y-1">
                    <div className="flex items-center justify-between text-xs">
                      <span className="font-medium text-zinc-700">Sharpness</span>
                      <span className="font-mono tabular-nums text-zinc-950 font-semibold">
                        {Math.round(activeClip.sharpness ?? 0)}%
                      </span>
                    </div>
                    <input
                      type="range"
                      min={0}
                      max={100}
                      step={5}
                      value={activeClip.sharpness ?? 0}
                      onChange={(e) =>
                        onUpdateClip(activeClip.id, { sharpness: Number(e.target.value) })
                      }
                      aria-label="Sharpness"
                      className="w-full accent-zinc-950 cursor-pointer"
                    />
                  </div>
                  <div className="space-y-1">
                    <div className="flex items-center justify-between text-xs">
                      <span className="font-medium text-zinc-700">Brightness</span>
                      <span className="font-mono tabular-nums text-zinc-700">
                        {(activeClip.ccBrightness ?? 0) > 0
                          ? `+${activeClip.ccBrightness}`
                          : activeClip.ccBrightness ?? 0}
                      </span>
                    </div>
                    <input
                      type="range"
                      min={-40}
                      max={40}
                      step={2}
                      value={activeClip.ccBrightness ?? 0}
                      onChange={(e) =>
                        onUpdateClip(activeClip.id, { ccBrightness: Number(e.target.value) })
                      }
                      aria-label="Brightness"
                      className="w-full accent-zinc-950 cursor-pointer"
                    />
                  </div>
                  <div className="space-y-1">
                    <div className="flex items-center justify-between text-xs">
                      <span className="font-medium text-zinc-700">Contrast</span>
                      <span className="font-mono tabular-nums text-zinc-700">
                        {(activeClip.ccContrast ?? 0) > 0
                          ? `+${activeClip.ccContrast}`
                          : activeClip.ccContrast ?? 0}
                      </span>
                    </div>
                    <input
                      type="range"
                      min={-40}
                      max={40}
                      step={2}
                      value={activeClip.ccContrast ?? 0}
                      onChange={(e) =>
                        onUpdateClip(activeClip.id, { ccContrast: Number(e.target.value) })
                      }
                      aria-label="Contrast"
                      className="w-full accent-zinc-950 cursor-pointer"
                    />
                  </div>
                  <div className="space-y-1">
                    <div className="flex items-center justify-between text-xs">
                      <span className="font-medium text-zinc-700">Saturation</span>
                      <span className="font-mono tabular-nums text-zinc-700">
                        {(activeClip.ccSaturation ?? 0) > 0
                          ? `+${activeClip.ccSaturation}`
                          : activeClip.ccSaturation ?? 0}
                      </span>
                    </div>
                    <input
                      type="range"
                      min={-60}
                      max={60}
                      step={2}
                      value={activeClip.ccSaturation ?? 0}
                      onChange={(e) =>
                        onUpdateClip(activeClip.id, { ccSaturation: Number(e.target.value) })
                      }
                      aria-label="Saturation"
                      className="w-full accent-zinc-950 cursor-pointer"
                    />
                  </div>
                </div>

                {/* Motion Impact FX */}
                <div className="space-y-1.5">
                  <label className="block text-xs font-medium text-zinc-700">
                    Motion Beat Effects
                  </label>
                  <div className="grid grid-cols-3 gap-1.5">
                    <button
                      type="button"
                      onClick={() =>
                        onUpdateClip(activeClip.id, { beatPulse: !activeClip.beatPulse })
                      }
                      className={`py-2 px-2 rounded-lg text-[11px] font-medium transition-colors whitespace-nowrap cursor-pointer border ${
                        activeClip.beatPulse
                          ? 'bg-zinc-950 text-white border-zinc-950 font-semibold'
                          : 'bg-white text-zinc-700 border-zinc-200 hover:border-zinc-400'
                      }`}
                    >
                      Beat Zoom
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        onUpdateClip(activeClip.id, { impactShake: !activeClip.impactShake })
                      }
                      className={`py-2 px-2 rounded-lg text-[11px] font-medium transition-colors whitespace-nowrap cursor-pointer border ${
                        activeClip.impactShake
                          ? 'bg-zinc-950 text-white border-zinc-950 font-semibold'
                          : 'bg-white text-zinc-700 border-zinc-200 hover:border-zinc-400'
                      }`}
                    >
                      Impact Shake
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        onUpdateClip(activeClip.id, { impactFlash: !activeClip.impactFlash })
                      }
                      className={`py-2 px-2 rounded-lg text-[11px] font-medium transition-colors whitespace-nowrap cursor-pointer border ${
                        activeClip.impactFlash
                          ? 'bg-zinc-950 text-white border-zinc-950 font-semibold'
                          : 'bg-white text-zinc-700 border-zinc-200 hover:border-zinc-400'
                      }`}
                    >
                      Rage Flash
                    </button>
                  </div>

                  {activeClip.impactFlash && (
                    <div className="grid grid-cols-3 gap-1.5">
                      {(
                        [
                          { id: 'auto', label: 'Auto Gold/Red' },
                          { id: 'green', label: 'Green Flash' },
                          { id: 'red', label: 'Red Flash' },
                        ] as Array<{ id: ImpactFlashMode; label: string }>
                      ).map((fm) => (
                        <button
                          key={fm.id}
                          type="button"
                          onClick={() => onUpdateClip(activeClip.id, { impactFlashMode: fm.id })}
                          className={`py-1.5 px-1.5 rounded-lg text-[10px] font-semibold transition-colors cursor-pointer border whitespace-nowrap ${
                            (activeClip.impactFlashMode || 'auto') === fm.id
                              ? fm.id === 'green'
                                ? 'bg-emerald-600 text-white border-emerald-600'
                                : fm.id === 'red'
                                ? 'bg-red-600 text-white border-red-600'
                                : 'bg-zinc-950 text-white border-zinc-950'
                              : 'bg-white text-zinc-700 border-zinc-200 hover:border-zinc-400'
                          }`}
                        >
                          {fm.label}
                        </button>
                      ))}
                    </div>
                  )}
                </div>

                {/* Pinned Bottom Tag */}
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between">
                    <label htmlFor="pinned-tag-input" className="text-xs font-medium text-zinc-700">
                      Pinned Bottom Tag
                    </label>
                    {activeClip.pinnedTag && (
                      <button
                        type="button"
                        onClick={() => onUpdateClip(activeClip.id, { pinnedTag: '' })}
                        className="text-[11px] text-zinc-500 hover:text-zinc-950 cursor-pointer"
                      >
                        Clear
                      </button>
                    )}
                  </div>
                  <input
                    id="pinned-tag-input"
                    type="text"
                    maxLength={40}
                    value={activeClip.pinnedTag || ''}
                    onChange={(e) => onUpdateClip(activeClip.id, { pinnedTag: e.target.value })}
                    placeholder="e.g. GTA 6, Episode 12, Live Clip"
                    className="w-full rounded-lg border border-zinc-200 bg-white px-2.5 py-1.5 text-xs text-zinc-950 placeholder:text-zinc-400 focus:outline-none focus:border-zinc-950"
                  />
                </div>

                {/* Ending Stamp */}
                <div className="space-y-2">
                  <label className="block text-xs font-medium text-zinc-700">
                    Ending Freeze Stamp (Final 1.8s)
                  </label>
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5">
                    {(
                      [
                        { id: 'none', label: 'None' },
                        { id: 'busted', label: 'Busted' },
                        { id: 'wasted', label: 'Wasted' },
                        { id: 'tbc', label: 'To Be Cont.' },
                      ] as Array<{ id: EndingEffect; label: string }>
                    ).map((ef) => {
                      const activeEff = activeClip.endingEffect || 'none';
                      return (
                        <button
                          key={ef.id}
                          type="button"
                          onClick={() => onUpdateClip(activeClip.id, { endingEffect: ef.id })}
                          className={`py-1.5 px-2 rounded-lg text-[11px] font-medium transition-colors whitespace-nowrap cursor-pointer border ${
                            activeEff === ef.id
                              ? 'bg-zinc-950 text-white border-zinc-950 font-semibold'
                              : 'bg-white text-zinc-700 border-zinc-200 hover:border-zinc-400'
                          }`}
                        >
                          {ef.label}
                        </button>
                      );
                    })}
                  </div>

                  {(activeClip.endingEffect && activeClip.endingEffect !== 'none') && (
                    <div className="flex items-center justify-between gap-2 pt-0.5">
                      <span className="text-[11px] text-zinc-600 shrink-0">Stamp Emoji</span>
                      <div className="flex items-center gap-1">
                        {['', '😂', '💀', '🔥', '🤯'].map((em) => {
                          const selected = (activeClip.endingEmoji || '') === em;
                          return (
                            <button
                              key={em || 'none'}
                              type="button"
                              onClick={() => onUpdateClip(activeClip.id, { endingEmoji: em })}
                              className={`px-2 py-1 rounded text-xs cursor-pointer border ${
                                selected
                                  ? 'bg-zinc-950 border-zinc-950 text-white font-semibold'
                                  : 'bg-white border-zinc-200 text-zinc-700 hover:border-zinc-400'
                              }`}
                            >
                              {em || 'None'}
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  )}
                </div>
              </div>

              {/* Watermark / Brand Logo */}
              {(() => {
                const wm: WatermarkConfig = activeClip.watermark || {
                  enabled: false,
                  type: 'image',
                  text: '',
                  position: 'bottom-right',
                  opacity: 0.75,
                  scale: 1,
                };
                const updateWm = (patch: Partial<WatermarkConfig>) => {
                  onUpdateClip(activeClip.id, {
                    watermark: {
                      ...wm,
                      ...patch,
                    },
                  });
                };
                const handleWatermarkFile = async (file: File | undefined) => {
                  if (!file) return;
                  if (!file.type.startsWith('image/')) {
                    setWatermarkError('Please drop a PNG, JPG, WebP, or SVG image.');
                    return;
                  }
                  setWatermarkError(null);
                  try {
                    const pngDataUrl = await resizeWatermarkImageToPng(file);
                    updateWm({
                      enabled: true,
                      type: 'image',
                      imageDataUrl: pngDataUrl,
                    });
                  } catch (err) {
                    setWatermarkError(
                      err instanceof Error ? err.message : 'Could not load watermark image.'
                    );
                  }
                };
                return (
                  <div className="space-y-3 pt-4 border-t border-zinc-200">
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-1.5 text-xs font-semibold text-zinc-950">
                        <ImageIcon className="w-3.5 h-3.5 text-zinc-950" aria-hidden="true" />
                        <span>Watermark / Brand Logo</span>
                      </div>
                      <button
                        type="button"
                        onClick={() => updateWm({ enabled: !wm.enabled })}
                        className={`px-2.5 py-0.5 rounded text-[11px] font-semibold cursor-pointer border ${
                          wm.enabled
                            ? 'bg-zinc-950 text-white border-zinc-950'
                            : 'bg-white border-zinc-200 text-zinc-600'
                        }`}
                      >
                        {wm.enabled ? 'ON' : 'OFF'}
                      </button>
                    </div>

                    {/* Type Switcher */}
                    <div className="grid grid-cols-2 gap-1.5">
                      {(
                        [
                          { id: 'image', label: 'Logo Image' },
                          { id: 'text', label: 'Text Handle' },
                        ] as const
                      ).map((tOpt) => (
                        <button
                          key={tOpt.id}
                          type="button"
                          onClick={() => updateWm({ type: tOpt.id, enabled: true })}
                          className={`py-1.5 px-2 rounded-lg text-[11px] font-medium transition-colors cursor-pointer border ${
                            wm.type === tOpt.id
                              ? 'bg-zinc-950 text-white border-zinc-950 font-semibold'
                              : 'bg-white text-zinc-700 border-zinc-200 hover:border-zinc-400'
                          }`}
                        >
                          {tOpt.label}
                        </button>
                      ))}
                    </div>

                    {wm.type === 'image' ? (
                      <div className="space-y-2">
                        <input
                          ref={watermarkFileInputRef}
                          type="file"
                          accept="image/png,image/jpeg,image/webp,image/svg+xml"
                          className="hidden"
                          onChange={(e) => {
                            void handleWatermarkFile(e.target.files?.[0]);
                            e.target.value = '';
                          }}
                        />
                        <div
                          onDragOver={(e) => {
                            e.preventDefault();
                            setWatermarkDragOver(true);
                          }}
                          onDragLeave={() => setWatermarkDragOver(false)}
                          onDrop={(e) => {
                            e.preventDefault();
                            setWatermarkDragOver(false);
                            void handleWatermarkFile(e.dataTransfer.files?.[0]);
                          }}
                          onClick={() => watermarkFileInputRef.current?.click()}
                          role="button"
                          tabIndex={0}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter' || e.key === ' ') {
                              e.preventDefault();
                              watermarkFileInputRef.current?.click();
                            }
                          }}
                          className={`rounded-lg border border-dashed p-3 text-center cursor-pointer transition-colors ${
                            watermarkDragOver
                              ? 'border-zinc-950 bg-zinc-100'
                              : 'border-zinc-300 bg-zinc-50 hover:border-zinc-500'
                          }`}
                        >
                          {wm.imageDataUrl ? (
                            <div className="flex items-center justify-between gap-2">
                              <div className="flex items-center gap-2 min-w-0">
                                <div className="w-10 h-10 rounded bg-zinc-900/90 p-1 flex items-center justify-center shrink-0">
                                  <img
                                    src={wm.imageDataUrl}
                                    alt="Watermark preview"
                                    className="max-w-full max-h-full object-contain"
                                  />
                                </div>
                                <div className="text-left min-w-0">
                                  <p className="text-[11px] font-semibold text-zinc-900 truncate">
                                    Logo uploaded
                                  </p>
                                  <p className="text-[10px] text-zinc-500">
                                    Drop new image or click to replace
                                  </p>
                                </div>
                              </div>
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  updateWm({ imageDataUrl: undefined, enabled: false });
                                }}
                                className="px-2 py-1 rounded text-[10px] font-medium text-zinc-600 hover:text-red-600 hover:bg-white border border-zinc-200 cursor-pointer shrink-0"
                              >
                                Remove
                              </button>
                            </div>
                          ) : (
                            <div className="flex flex-col items-center gap-1 py-1">
                              <Upload className="w-4 h-4 text-zinc-500" aria-hidden="true" />
                              <p className="text-[11px] font-medium text-zinc-800">
                                Drop logo image here or click to upload
                              </p>
                              <p className="text-[10px] text-zinc-500">
                                Transparent PNG, JPG, WebP, or SVG
                              </p>
                            </div>
                          )}
                        </div>
                        {watermarkError && (
                          <p className="text-[11px] text-red-600">{watermarkError}</p>
                        )}
                      </div>
                    ) : (
                      <div className="space-y-1.5">
                        <input
                          type="text"
                          maxLength={40}
                          aria-label="Watermark text"
                          value={wm.text || ''}
                          onChange={(e) =>
                            updateWm({
                              text: e.target.value,
                              enabled: e.target.value.trim().length > 0 ? true : wm.enabled,
                            })
                          }
                          placeholder="e.g. @yourchannel or BrandName"
                          className="w-full rounded-lg border border-zinc-200 bg-white px-2.5 py-1.5 text-xs text-zinc-950 placeholder:text-zinc-400 focus:outline-none focus:border-zinc-950"
                        />
                      </div>
                    )}

                    {/* Position Presets */}
                    <div className="space-y-1.5">
                      <label className="block text-[11px] font-medium text-zinc-600">
                        Position
                      </label>
                      <div className="grid grid-cols-5 gap-1">
                        {(
                          [
                            { id: 'top-left', label: 'Top L' },
                            { id: 'top-right', label: 'Top R' },
                            { id: 'bottom-left', label: 'Bot L' },
                            { id: 'bottom-right', label: 'Bot R' },
                            { id: 'center', label: 'Center' },
                          ] as Array<{ id: WatermarkPosition; label: string }>
                        ).map((pos) => (
                          <button
                            key={pos.id}
                            type="button"
                            onClick={() => updateWm({ position: pos.id })}
                            className={`py-1.5 px-1 rounded text-[10px] font-medium transition-colors cursor-pointer border whitespace-nowrap ${
                              wm.position === pos.id
                                ? 'bg-zinc-950 text-white border-zinc-950 font-semibold'
                                : 'bg-white text-zinc-700 border-zinc-200 hover:border-zinc-400'
                            }`}
                          >
                            {pos.label}
                          </button>
                        ))}
                      </div>
                    </div>

                    {/* Size & Opacity Sliders */}
                    <div className="grid grid-cols-2 gap-3">
                      <div className="space-y-1">
                        <div className="flex items-center justify-between text-[11px]">
                          <span className="text-zinc-600">Size</span>
                          <span className="font-mono font-semibold text-zinc-950 tabular-nums">
                            {Math.round((wm.scale ?? 1) * 100)}%
                          </span>
                        </div>
                        <input
                          type="range"
                          aria-label="Watermark size"
                          min={0.5}
                          max={2}
                          step={0.05}
                          value={wm.scale ?? 1}
                          onChange={(e) => updateWm({ scale: Number(e.target.value) })}
                          className="w-full accent-zinc-950 cursor-pointer"
                        />
                      </div>
                      <div className="space-y-1">
                        <div className="flex items-center justify-between text-[11px]">
                          <span className="text-zinc-600">Opacity</span>
                          <span className="font-mono font-semibold text-zinc-950 tabular-nums">
                            {Math.round((wm.opacity ?? 0.75) * 100)}%
                          </span>
                        </div>
                        <input
                          type="range"
                          aria-label="Watermark opacity"
                          min={0.1}
                          max={1}
                          step={0.05}
                          value={wm.opacity ?? 0.75}
                          onChange={(e) => updateWm({ opacity: Number(e.target.value) })}
                          className="w-full accent-zinc-950 cursor-pointer"
                        />
                      </div>
                    </div>

                    {onApplyWatermarkToAll && project.clips.length > 1 && (
                      <button
                        type="button"
                        onClick={() => {
                          onApplyWatermarkToAll(wm);
                          setWatermarkAppliedNote(true);
                          window.setTimeout(() => setWatermarkAppliedNote(false), 1800);
                        }}
                        className="w-full py-1.5 px-2.5 rounded-lg bg-zinc-100 hover:bg-zinc-200 text-zinc-900 text-[11px] font-semibold transition-colors cursor-pointer border border-zinc-200"
                      >
                        {watermarkAppliedNote
                          ? 'Applied to all clips!'
                          : `Apply Watermark to All ${project.clips.length} Clips`}
                      </button>
                    )}
                  </div>
                );
              })()}
            </>
          )}

          {inspectorTab === 'captions' && (
            <div className="space-y-4">
              {/* AI Auto Subtitles Card */}
              <div className="space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-semibold text-zinc-950 flex items-center gap-1.5">
                    <Sparkles className="w-3.5 h-3.5 text-zinc-950" aria-hidden="true" />
                    <span>AI Auto Subtitles</span>
                  </span>
                  <div className="flex items-center gap-2">
                    <span className="text-[11px] text-zinc-500 tabular-nums">
                      {activeClip.captions.length} beats
                    </span>
                    <button
                      type="button"
                      onClick={toggleCaptionsEnabled}
                      className={`px-2.5 py-0.5 rounded text-[11px] font-semibold cursor-pointer border ${
                        activeClip.captionStyle !== 'none'
                          ? 'bg-zinc-950 text-white border-zinc-950'
                          : 'bg-white border-zinc-200 text-zinc-600'
                      }`}
                    >
                      {activeClip.captionStyle !== 'none' ? 'ON' : 'OFF'}
                    </button>
                  </div>
                </div>

                <div className="flex flex-wrap gap-1">
                  {(
                    [
                      { id: 'auto', label: 'Auto' },
                      { id: 'en', label: 'English' },
                      { id: 'hinglish', label: 'Hinglish' },
                      { id: 'hi', label: 'Hindi' },
                      { id: 'es', label: 'Spanish' },
                    ] as Array<{ id: SubtitleLanguage; label: string }>
                  ).map((lang) => (
                    <button
                      key={lang.id}
                      type="button"
                      onClick={() => {
                        setSubtitleLang(lang.id);
                        onUpdateClip(activeClip.id, { subtitleLanguage: lang.id });
                      }}
                      className={`px-2.5 py-1 rounded text-[11px] font-medium cursor-pointer whitespace-nowrap border ${
                        activeSubtitleLang === lang.id
                          ? 'bg-zinc-950 text-white border-zinc-950 font-semibold'
                          : 'bg-white border-zinc-200 text-zinc-700 hover:border-zinc-400'
                      }`}
                    >
                      {lang.label}
                    </button>
                  ))}
                </div>

                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    disabled={isSyncingCaptions}
                    onClick={() => handleSyncCaptions()}
                    className="flex-1 inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg bg-zinc-950 hover:bg-zinc-800 text-white text-xs font-semibold cursor-pointer disabled:opacity-50 whitespace-nowrap"
                  >
                    <Sparkles className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>
                      {isSyncingCaptions
                        ? 'Syncing Words...'
                        : activeClip.captions.length > 0
                        ? 'Regenerate Subtitles'
                        : 'Generate AI Subtitles'}
                    </span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      const clipDur = Math.max(0.5, activeClip.endTime - activeClip.startTime);
                      const start = Number(
                        Math.min(
                          Math.max(activeClip.startTime, currentTime),
                          Math.max(activeClip.startTime, activeClip.endTime - 0.6)
                        ).toFixed(2)
                      );
                      const end = Number(
                        Math.min(activeClip.endTime, start + Math.min(2.2, clipDur)).toFixed(2)
                      );
                      const newBeat: CaptionBeat = {
                        id: `cap_man_${Date.now().toString(36)}`,
                        start,
                        end,
                        text: 'New caption beat',
                      };
                      const next = [...activeClip.captions, newBeat].sort((a, b) => a.start - b.start);
                      onUpdateClip(activeClip.id, {
                        captions: next,
                        captionStyle: resolveVisibleCaptionStyle(activeClip),
                      });
                    }}
                    className="inline-flex items-center gap-1 px-2.5 py-2 rounded-lg bg-white border border-zinc-200 hover:border-zinc-400 text-xs font-medium text-zinc-900 cursor-pointer whitespace-nowrap"
                  >
                    <Plus className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>Add</span>
                  </button>
                </div>

                {onAutoSubtitleAll && project.clips.length > 1 && (
                  <button
                    type="button"
                    disabled={isAutoSubtitlingAll}
                    onClick={() => handleAutoSubtitleAllClips(true)}
                    className="w-full py-1.5 px-2.5 rounded-lg border border-zinc-200 bg-white hover:border-zinc-400 text-[11px] font-medium text-zinc-900 transition-colors cursor-pointer disabled:opacity-50"
                  >
                    {isAutoSubtitlingAll
                      ? 'Auto-Subtitling All Clips...'
                      : `AI Auto-Subtitle All ${project.clips.length} Clips`}
                  </button>
                )}
              </div>

              {/* Subtitle Style & Text Animations (right inside Subtitles tab) */}
              {activeClip.captionStyle !== 'none' && (
                <div className="pt-4 border-t border-zinc-200 space-y-3">
                  <div className="space-y-1.5">
                    <label className="block text-xs font-semibold text-zinc-800">
                      Subtitle Animation
                    </label>
                    <div className="grid grid-cols-2 sm:grid-cols-3 gap-1.5">
                      {captionAnimationChoices.map((anim) => {
                        const currentAnim = activeClip.captionAnimation || 'word-pop';
                        const isSel =
                          anim.id === 'cinematic-glow'
                            ? currentAnim === 'cinematic-glow' && !isCinematicGlowMixActive
                            : currentAnim === anim.id;
                        return (
                          <button
                            key={anim.id}
                            type="button"
                            onClick={() => selectCaptionAnimation(anim.id)}
                            className={`py-1.5 px-2 rounded-lg text-xs font-medium text-center transition-colors cursor-pointer whitespace-nowrap border ${
                              anim.id === 'neon-outline' ||
                              anim.id === 'cinematic-neon' ||
                              anim.id === 'cinematic-glow'
                                ? 'col-span-2 sm:col-span-3'
                                : ''
                            } ${
                              isSel
                                ? 'bg-zinc-950 text-white border-zinc-950 font-semibold'
                                : 'bg-white text-zinc-700 border-zinc-200 hover:border-zinc-400'
                            }`}
                          >
                            {anim.label}
                          </button>
                        );
                      })}
                      <button
                        type="button"
                        onClick={selectCinematicGlowMixAll}
                        className={`col-span-2 sm:col-span-3 py-1.5 px-2.5 rounded-lg text-xs text-center transition-colors cursor-pointer whitespace-nowrap border flex items-center justify-center gap-2 ${
                          isCinematicGlowMixActive
                            ? 'bg-zinc-950 text-white border-zinc-950 font-semibold'
                            : 'bg-white text-zinc-800 border-zinc-200 hover:border-zinc-400 font-medium'
                        }`}
                      >
                        <span className="inline-flex items-center -space-x-1 shrink-0">
                          <span className="w-2.5 h-2.5 rounded-full border border-black/20 bg-[#6EE7B7]" />
                          <span className="w-2.5 h-2.5 rounded-full border border-black/20 bg-[#22D3EE]" />
                          <span className="w-2.5 h-2.5 rounded-full border border-black/20 bg-[#A855F7]" />
                        </span>
                        <span>Cinematic Glow: Mix All 3 (Auto Varying Colors)</span>
                      </button>
                    </div>
                  </div>
                  {renderNeonOutlineControls()}
                  {activeClip.captionAnimation === 'cinematic-glow' && (
                    <CinematicGlowControls
                      clip={activeClip}
                      currentTime={currentTime}
                      onUpdateClip={(patch) => onUpdateClip(activeClip.id, patch)}
                    />
                  )}

                  <div className="grid grid-cols-2 gap-2">
                    {(
                      [
                        { id: 'phrase', label: 'Phrase (2–4 words)' },
                        { id: 'single-word', label: 'Single Word' },
                      ] as Array<{ id: CaptionMode; label: string }>
                    ).map((m) => {
                      const currentMode = activeClip.captionMode || 'phrase';
                      return (
                        <button
                          key={m.id}
                          type="button"
                          onClick={() => onUpdateClip(activeClip.id, { captionMode: m.id })}
                          className={`py-1.5 px-2 rounded-lg text-[11px] font-medium transition-colors cursor-pointer whitespace-nowrap border ${
                            currentMode === m.id
                              ? 'bg-zinc-950 text-white border-zinc-950 font-semibold'
                              : 'bg-white text-zinc-700 border-zinc-200 hover:border-zinc-400'
                          }`}
                        >
                          {m.label}
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}

              {/* Upload Subtitle File */}
              <div className="pt-4 border-t border-zinc-200 space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-semibold text-zinc-950 flex items-center gap-1.5">
                    <Upload className="w-3.5 h-3.5 text-zinc-950" aria-hidden="true" />
                    <span>Upload Subtitle File</span>
                  </span>
                  <span className="text-[10px] font-mono text-zinc-500">.srt .vtt .ass .txt</span>
                </div>

                <div className="grid grid-cols-3 gap-1">
                  {(
                    [
                      { id: 'auto', label: 'Auto Match' },
                      { id: 'clip', label: 'Clip (0s)' },
                      { id: 'video', label: 'Full Video' },
                    ] as Array<{ id: SubtitleUploadTimingMode; label: string }>
                  ).map((mode) => (
                    <button
                      key={mode.id}
                      type="button"
                      onClick={() => setSubtitleUploadTiming(mode.id)}
                      className={`py-1 px-1.5 rounded text-[11px] font-medium cursor-pointer whitespace-nowrap border ${
                        subtitleUploadTiming === mode.id
                          ? 'bg-zinc-950 text-white border-zinc-950 font-semibold'
                          : 'bg-white border-zinc-200 text-zinc-600 hover:border-zinc-400'
                      }`}
                    >
                      {mode.label}
                    </button>
                  ))}
                </div>

                <button
                  type="button"
                  onClick={() => subtitleUploadInputRef.current?.click()}
                  className="w-full inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg border border-zinc-300 bg-white hover:border-zinc-950 text-zinc-900 text-xs font-semibold transition-colors cursor-pointer"
                >
                  <Upload className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>Choose Subtitle File (.srt / .vtt / .ass / .txt)</span>
                </button>

                {subtitleUploadStatus && (
                  <p className="text-[11px] text-emerald-700 font-medium">{subtitleUploadStatus}</p>
                )}
                {subtitleUploadError && (
                  <p className="text-[11px] text-red-600 font-medium">{subtitleUploadError}</p>
                )}
              </div>

              {project.transcript.length > 0 && (
                <button
                  type="button"
                  onClick={() => {
                    const overlapping = project.transcript.filter(
                      (line) => line.end > activeClip.startTime && line.start < activeClip.endTime
                    );
                    const generated: CaptionBeat[] = [];
                    overlapping.forEach((line, lIdx) => {
                      const lStart = Math.max(activeClip.startTime, line.start);
                      const lEnd = Math.min(activeClip.endTime, line.end);
                      const words = line.text.trim().split(/\s+/).filter(Boolean);
                      if (words.length === 0 || lEnd - lStart < 0.2) return;

                      // Character-weighted per-word timings across the transcript line
                      const lineWeights = words.map(
                        (w) => Math.max(2, w.replace(/[^a-z0-9]/gi, '').length) + 1.5
                      );
                      const totalLineWeight = Math.max(
                        1,
                        lineWeights.reduce((acc, v) => acc + v, 0)
                      );
                      let cursor = lStart;
                      const wordSpans = words.map((w, wi) => {
                        const dur =
                          wi === words.length - 1
                            ? Math.max(0.05, lEnd - cursor)
                            : (lineWeights[wi] / totalLineWeight) * (lEnd - lStart);
                        const wEnd = Math.min(lEnd, Math.max(cursor + 0.05, cursor + dur));
                        const item = {
                          word: w,
                          start: Number(cursor.toFixed(3)),
                          end: Number(wEnd.toFixed(3)),
                        };
                        cursor = wEnd;
                        return item;
                      });

                      const chunkSize = 3;
                      for (let c = 0; c < wordSpans.length; c += chunkSize) {
                        const chunkWords = wordSpans.slice(c, c + chunkSize);
                        if (chunkWords.length === 0) continue;
                        generated.push({
                          id: `cap_tx_${Date.now()}_${lIdx}_${c}`,
                          start: chunkWords[0].start,
                          end: chunkWords[chunkWords.length - 1].end,
                          text: chunkWords.map((cw) => cw.word).join(' '),
                          words: chunkWords,
                        });
                      }
                    });
                    if (generated.length > 0) {
                      onUpdateClip(activeClip.id, {
                        captions: generated,
                        captionStyle: resolveVisibleCaptionStyle(activeClip),
                      });
                    }
                  }}
                  className="w-full py-1.5 px-3 rounded-lg border border-zinc-200 bg-white hover:border-zinc-400 text-xs font-medium text-zinc-900 transition-colors cursor-pointer"
                >
                  Fill Beats from Transcript (Instant)
                </button>
              )}

              {/* Audio Sync Offset */}
              <div className="pt-4 border-t border-zinc-200 space-y-2">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-semibold text-zinc-800">Audio Sync Offset</span>
                  <span className="font-mono text-zinc-950 font-semibold tabular-nums">
                    {(activeClip.captionOffset || 0) >= 0 ? '+' : ''}
                    {(activeClip.captionOffset || 0).toFixed(2)}s
                  </span>
                </div>
                <input
                  type="range"
                  aria-label="Audio sync offset in seconds"
                  min={-2}
                  max={2}
                  step={0.05}
                  value={activeClip.captionOffset || 0}
                  onChange={(e) =>
                    onUpdateClip(activeClip.id, { captionOffset: Number(e.target.value) })
                  }
                  className="w-full accent-zinc-950 cursor-pointer"
                />
                <div className="flex items-center justify-between gap-1.5 text-[11px]">
                  <button
                    type="button"
                    onClick={() =>
                      onUpdateClip(activeClip.id, {
                        captionOffset: Number(
                          Math.max(-2, (activeClip.captionOffset || 0) - 0.05).toFixed(2)
                        ),
                      })
                    }
                    className="px-2 py-1 rounded bg-white border border-zinc-200 hover:border-zinc-400 font-mono text-zinc-700 cursor-pointer whitespace-nowrap"
                  >
                    -0.05s Earlier
                  </button>
                  <button
                    type="button"
                    onClick={() => onUpdateClip(activeClip.id, { captionOffset: 0 })}
                    className="px-2 py-1 rounded bg-white border border-zinc-200 hover:border-zinc-400 text-zinc-500 hover:text-zinc-950 cursor-pointer whitespace-nowrap"
                  >
                    Reset
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      onUpdateClip(activeClip.id, {
                        captionOffset: Number(
                          Math.min(2, (activeClip.captionOffset || 0) + 0.05).toFixed(2)
                        ),
                      })
                    }
                    className="px-2 py-1 rounded bg-white border border-zinc-200 hover:border-zinc-400 font-mono text-zinc-700 cursor-pointer whitespace-nowrap"
                  >
                    +0.05s Later
                  </button>
                </div>
              </div>

              {activeClip.captions.length === 0 ? (
                <div className="rounded-lg border border-zinc-200 bg-zinc-50 p-4 text-center space-y-2">
                  <p className="text-xs text-zinc-500">No caption beats for this range yet.</p>
                  <div className="flex items-center justify-center gap-2">
                    <button
                      type="button"
                      disabled={isSyncingCaptions}
                      onClick={() => handleSyncCaptions()}
                      className="px-3 py-1.5 rounded-lg bg-zinc-950 hover:bg-zinc-800 text-white text-xs font-semibold cursor-pointer"
                    >
                      Generate AI Captions
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        const start = Number(activeClip.startTime.toFixed(2));
                        const end = Number(
                          Math.min(activeClip.endTime, start + 2.5).toFixed(2)
                        );
                        onUpdateClip(activeClip.id, {
                          captionStyle: resolveVisibleCaptionStyle(activeClip),
                          captions: [
                            {
                              id: `cap_man_${Date.now().toString(36)}`,
                              start,
                              end,
                              text: 'First caption beat',
                            },
                          ],
                        });
                      }}
                      className="px-3 py-1.5 rounded-lg border border-zinc-200 bg-white text-zinc-700 hover:border-zinc-400 text-xs font-medium cursor-pointer"
                    >
                      Add Manually
                    </button>
                  </div>
                </div>
              ) : (
                <div className="space-y-2 pt-2 border-t border-zinc-200">
                  {activeClip.captions.map((beat, idx) => {
                    const adjTime = currentTime - (activeClip.captionOffset || 0);
                    const isCurrent = adjTime >= beat.start && adjTime <= beat.end;
                    const relStart = Number(Math.max(0, beat.start - activeClip.startTime).toFixed(1));
                    const relEnd = Number(Math.max(0, beat.end - activeClip.startTime).toFixed(1));
                    const maxRel = Number(
                      Math.max(0.5, activeClip.endTime - activeClip.startTime).toFixed(1)
                    );
                    return (
                      <div
                        key={beat.id}
                        className={`rounded-lg border p-2.5 space-y-1.5 transition-colors ${
                          isCurrent
                            ? 'border-zinc-950 bg-zinc-100'
                            : 'border-zinc-200 bg-white'
                        }`}
                      >
                        <div className="flex items-center justify-between text-[11px] font-mono text-zinc-500 tabular-nums">
                          <button
                            type="button"
                            onClick={() => onSeekTo(beat.start)}
                            className="hover:text-zinc-950 cursor-pointer"
                          >
                            {formatTimecode(beat.start, true)} → {formatTimecode(beat.end, true)}
                          </button>
                          <div className="flex items-center gap-2">
                            <span className="text-[10px] font-sans text-zinc-500">
                              {beat.words && beat.words.length > 0 ? 'Word-locked' : 'Weighted'}
                            </span>
                            <span>#{idx + 1}</span>
                            <button
                              type="button"
                              aria-label={`Delete caption beat ${idx + 1}`}
                              onClick={() => {
                                const updated = activeClip.captions.filter((c) => c.id !== beat.id);
                                onUpdateClip(activeClip.id, { captions: updated });
                              }}
                              className="text-zinc-400 hover:text-red-600 transition-colors cursor-pointer"
                            >
                              <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                            </button>
                          </div>
                        </div>
                        <input
                          type="text"
                          value={beat.text}
                          aria-label={`Caption beat ${idx + 1}`}
                          onChange={(e) => {
                            const nextText = e.target.value;
                            const nextTokens = nextText.trim().split(/\s+/).filter(Boolean);
                            const updated = activeClip.captions.map((c) => {
                              if (c.id !== beat.id) return c;
                              if (c.words && c.words.length === nextTokens.length && nextTokens.length > 0) {
                                return {
                                  ...c,
                                  text: nextText,
                                  line1: undefined,
                                  line2: undefined,
                                  words: c.words.map((w, wi) => ({ ...w, word: nextTokens[wi] })),
                                };
                              }
                              return { ...c, text: nextText, line1: undefined, line2: undefined, words: undefined };
                            });
                            onUpdateClip(activeClip.id, { captions: updated });
                          }}
                          className="w-full bg-white border border-zinc-200 rounded px-2 py-1 text-xs text-zinc-950 focus:outline-none focus:border-zinc-950"
                        />
                        {(activeClip.captionAnimation === 'neon-outline' ||
                          activeClip.captionAnimation === 'cinematic-neon' ||
                          activeClip.captionAnimation === 'cinematic-glow') &&
                          (() => {
                          const split = splitBeatIntoTwoLines(beat);
                          const isCinematicLineEdit =
                            activeClip.captionAnimation === 'cinematic-neon' ||
                            activeClip.captionAnimation === 'cinematic-glow';
                          return (
                            <div className="grid grid-cols-2 gap-1.5 pt-0.5">
                              <input
                                type="text"
                                value={beat.line1 ?? split.line1}
                                placeholder={
                                  activeClip.captionAnimation === 'cinematic-glow'
                                    ? 'Line 1 (Primary)'
                                    : isCinematicLineEdit
                                    ? 'Line 1 (White)'
                                    : 'Line 1 (Solid)'
                                }
                                aria-label={`Caption beat ${idx + 1} line 1`}
                                onChange={(e) => {
                                  const nextL1 = e.target.value;
                                  const curL2 = beat.line2 ?? split.line2;
                                  const joined = [nextL1.trim(), curL2.trim()].filter(Boolean).join(' ');
                                  const updated = activeClip.captions.map((c) =>
                                    c.id === beat.id
                                      ? { ...c, line1: nextL1, line2: curL2, text: joined || c.text }
                                      : c
                                  );
                                  onUpdateClip(activeClip.id, { captions: updated });
                                }}
                                className="w-full bg-zinc-50 border border-zinc-200 rounded px-2 py-1 text-[11px] font-medium text-zinc-900 placeholder:text-zinc-400 focus:outline-none focus:border-zinc-950"
                              />
                              <input
                                type="text"
                                value={beat.line2 ?? split.line2}
                                placeholder={
                                  activeClip.captionAnimation === 'cinematic-glow'
                                    ? 'Line 2 (Glow Accent)'
                                    : isCinematicLineEdit
                                    ? 'Line 2 (Neon Green)'
                                    : 'Line 2 (Outline)'
                                }
                                aria-label={`Caption beat ${idx + 1} line 2`}
                                onChange={(e) => {
                                  const nextL2 = e.target.value;
                                  const curL1 = beat.line1 ?? split.line1;
                                  const joined = [curL1.trim(), nextL2.trim()].filter(Boolean).join(' ');
                                  const updated = activeClip.captions.map((c) =>
                                    c.id === beat.id
                                      ? { ...c, line1: curL1, line2: nextL2, text: joined || c.text }
                                      : c
                                  );
                                  onUpdateClip(activeClip.id, { captions: updated });
                                }}
                                className="w-full bg-zinc-50 border border-zinc-200 rounded px-2 py-1 text-[11px] font-medium text-zinc-900 placeholder:text-zinc-400 focus:outline-none focus:border-zinc-950"
                              />
                            </div>
                          );
                        })()}
                        <div className="grid grid-cols-2 gap-2 text-[11px]">
                          <label className="flex items-center justify-between gap-1.5 bg-zinc-50 border border-zinc-200 rounded px-2 py-0.5 text-zinc-500">
                            <span>In (s)</span>
                            <input
                              type="number"
                              step={0.1}
                              min={0}
                              max={Math.max(0, Number((relEnd - 0.1).toFixed(1)))}
                              value={relStart}
                              onChange={(e) => {
                                const v = Math.max(0, Math.min(relEnd - 0.1, Number(e.target.value) || 0));
                                const absStart = Number((activeClip.startTime + v).toFixed(2));
                                const updated = activeClip.captions.map((c) => {
                                  if (c.id !== beat.id) return c;
                                  const oldSpan = Math.max(0.05, c.end - c.start);
                                  const newSpan = Math.max(0.05, c.end - absStart);
                                  const nextWords = c.words?.map((w) => ({
                                    ...w,
                                    start: Number((absStart + ((w.start - c.start) / oldSpan) * newSpan).toFixed(3)),
                                    end: Number((absStart + ((w.end - c.start) / oldSpan) * newSpan).toFixed(3)),
                                  }));
                                  return { ...c, start: absStart, words: nextWords };
                                });
                                onUpdateClip(activeClip.id, { captions: updated });
                              }}
                              className="w-12 bg-transparent text-right font-mono text-zinc-950 tabular-nums focus:outline-none"
                            />
                          </label>
                          <label className="flex items-center justify-between gap-1.5 bg-zinc-50 border border-zinc-200 rounded px-2 py-0.5 text-zinc-500">
                            <span>Out (s)</span>
                            <input
                              type="number"
                              step={0.1}
                              min={Number((relStart + 0.1).toFixed(1))}
                              max={maxRel}
                              value={relEnd}
                              onChange={(e) => {
                                const v = Math.max(relStart + 0.1, Math.min(maxRel, Number(e.target.value) || 0));
                                const absEnd = Number((activeClip.startTime + v).toFixed(2));
                                const updated = activeClip.captions.map((c) => {
                                  if (c.id !== beat.id) return c;
                                  const oldSpan = Math.max(0.05, c.end - c.start);
                                  const newSpan = Math.max(0.05, absEnd - c.start);
                                  const nextWords = c.words?.map((w) => ({
                                    ...w,
                                    start: Number((c.start + ((w.start - c.start) / oldSpan) * newSpan).toFixed(3)),
                                    end: Number((c.start + ((w.end - c.start) / oldSpan) * newSpan).toFixed(3)),
                                  }));
                                  return { ...c, end: absEnd, words: nextWords };
                                });
                                onUpdateClip(activeClip.id, { captions: updated });
                              }}
                              className="w-12 bg-transparent text-right font-mono text-zinc-950 tabular-nums focus:outline-none"
                            />
                          </label>
                        </div>
                        <div className="flex items-center gap-2">
                          <span className="text-[11px] text-zinc-500 shrink-0">Highlight:</span>
                          <input
                            type="text"
                            value={beat.emphasisWord || ''}
                            placeholder="word"
                            onChange={(e) => {
                              const updated = activeClip.captions.map((c) =>
                                c.id === beat.id ? { ...c, emphasisWord: e.target.value } : c
                              );
                              onUpdateClip(activeClip.id, { captions: updated });
                            }}
                            className="flex-1 bg-transparent border-b border-zinc-200 text-[11px] text-zinc-950 font-medium focus:outline-none focus:border-zinc-950 py-0.5"
                          />
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          )}

          {inspectorTab === 'onscreen' && (
            <div className="space-y-4">
              {/* Toggle Switch */}
              <div className="flex items-center justify-between pb-3 border-b border-zinc-200">
                <div>
                  <p className="text-xs font-semibold text-zinc-950">Show On-Screen Text</p>
                  <p className="text-[11px] text-zinc-500">Hook headline & visual callouts</p>
                </div>
                <button
                  type="button"
                  role="switch"
                  aria-checked={Boolean(activeClip.onScreenTextEnabled)}
                  onClick={() =>
                    onUpdateClip(activeClip.id, {
                      onScreenTextEnabled: !activeClip.onScreenTextEnabled,
                    })
                  }
                  className={`relative inline-flex h-5 w-9 shrink-0 cursor-pointer rounded-full border transition-colors ${
                    activeClip.onScreenTextEnabled
                      ? 'bg-zinc-950 border-zinc-950'
                      : 'bg-zinc-200 border-zinc-300'
                  }`}
                >
                  <span
                    className={`inline-block h-4 w-4 transform rounded-full transition-transform mt-[1px] bg-white shadow-xs ${
                      activeClip.onScreenTextEnabled ? 'translate-x-4' : 'translate-x-0.5'
                    }`}
                  />
                </button>
              </div>

              {/* AI On-Screen Text Generator */}
              <div className="space-y-3">
                <div className="space-y-1.5">
                  <label className="block text-xs font-semibold text-zinc-800">
                    AI Text Mode
                  </label>
                  <div className="grid grid-cols-3 gap-1.5">
                    {(
                      [
                        { id: 'hook', label: 'Hook' },
                        { id: 'callouts', label: 'Callouts' },
                        { id: 'full', label: 'Full Title' },
                      ] as Array<{ id: OnScreenTextAiMode; label: string }>
                    ).map((m) => (
                      <button
                        key={m.id}
                        type="button"
                        onClick={() => setOnScreenAiMode(m.id)}
                        className={`py-1.5 px-2 rounded-md text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer border ${
                          onScreenAiMode === m.id
                            ? 'bg-zinc-950 text-white border-zinc-950 font-semibold'
                            : 'bg-white text-zinc-700 border-zinc-200 hover:border-zinc-400'
                        }`}
                      >
                        {m.label}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="space-y-1.5">
                  <label htmlFor="onscreen-ai-prompt" className="block text-xs font-medium text-zinc-700">
                    Topic / Angle (Optional)
                  </label>
                  <input
                    id="onscreen-ai-prompt"
                    type="text"
                    value={onScreenPrompt}
                    onChange={(e) => setOnScreenPrompt(e.target.value)}
                    placeholder="e.g. Highlight the #1 mistake"
                    className="w-full rounded-lg border border-zinc-200 bg-white px-2.5 py-1.5 text-xs text-zinc-950 placeholder:text-zinc-400 focus:outline-none focus:border-zinc-950"
                  />
                </div>

                <button
                  type="button"
                  disabled={isGeneratingOnScreen}
                  onClick={handleGenerateOnScreen}
                  className="w-full inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg bg-zinc-950 hover:bg-zinc-800 text-white text-xs font-semibold transition-colors cursor-pointer disabled:opacity-60 whitespace-nowrap"
                >
                  <Sparkles className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>
                    {isGeneratingOnScreen
                      ? 'Generating Text...'
                      : (activeClip.onScreenTexts?.length || 0) > 0
                      ? 'Regenerate On-Screen Text'
                      : 'Generate AI On-Screen Text'}
                  </span>
                </button>
              </div>

              {/* Style & Position Controls */}
              <div className="space-y-3 pt-4 border-t border-zinc-200">
                <div className="space-y-1.5">
                  <label className="block text-xs font-semibold text-zinc-800">Overlay Style</label>
                  <div className="grid grid-cols-2 gap-1.5">
                    {(
                      [
                        { id: 'ae-crimson-halo', label: 'AE Crimson Halo' },
                        { id: 'ae-white-halo', label: 'AE Soft White' },
                        { id: 'ae-ember-red', label: 'AE Crimson Neon' },
                        { id: 'white-box', label: 'White Label' },
                        { id: 'banner', label: 'Dark Banner' },
                        { id: 'bold-white', label: 'Bold White' },
                        { id: 'lime-box', label: 'Lime Box' },
                        { id: 'minimal', label: 'Minimal' },
                      ] as Array<{ id: OnScreenTextStyle; label: string }>
                    ).map((st) => {
                      const activeStyle = activeClip.onScreenTextStyle || 'white-box';
                      return (
                        <button
                          key={st.id}
                          type="button"
                          onClick={() =>
                            onUpdateClip(activeClip.id, { onScreenTextStyle: st.id })
                          }
                          className={`py-1.5 px-2.5 rounded-lg text-xs font-medium text-left transition-colors whitespace-nowrap cursor-pointer border ${
                            activeStyle === st.id
                              ? 'bg-zinc-950 text-white border-zinc-950 font-semibold'
                              : 'bg-white text-zinc-700 border-zinc-200 hover:border-zinc-400'
                          }`}
                        >
                          {st.label}
                        </button>
                      );
                    })}
                  </div>
                </div>

                <div className="space-y-1.5">
                  <div className="flex items-center justify-between gap-2">
                    <label className="block text-xs font-semibold text-zinc-800">
                      Overlay Animation
                    </label>
                    <span className="text-[10px] text-zinc-500">Default: Static</span>
                  </div>
                  <div className="grid grid-cols-3 gap-1.5">
                    {onScreenAnimationChoices.map((anim) => {
                      const activeAnim = activeClip.onScreenTextAnimation || 'none';
                      return (
                        <button
                          key={anim.id}
                          type="button"
                          onClick={() =>
                            onUpdateClip(activeClip.id, { onScreenTextAnimation: anim.id })
                          }
                          className={`py-1.5 px-2 rounded-lg text-xs font-medium text-center transition-colors whitespace-nowrap cursor-pointer border ${
                            activeAnim === anim.id
                              ? 'bg-zinc-950 text-white border-zinc-950 font-semibold'
                              : 'bg-white text-zinc-700 border-zinc-200 hover:border-zinc-400'
                          }`}
                        >
                          {anim.label}
                        </button>
                      );
                    })}
                  </div>
                </div>

                <div className="space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <label className="block text-xs font-semibold text-zinc-800">Position</label>
                    <span className="text-[10px] text-zinc-500">Drag on video or adjust sliders</span>
                  </div>
                  <div className="grid grid-cols-3 gap-1.5">
                    {(
                      [
                        { id: 'top', label: 'Top', y: 12 },
                        { id: 'upper-middle', label: 'Upper Mid', y: 25 },
                        { id: 'lower-middle', label: 'Lower Mid', y: 72 },
                      ] as Array<{ id: OnScreenTextPosition; label: string; y: number }>
                    ).map((pos) => {
                      const activePos = activeClip.onScreenTextPosition || 'top';
                      const hasCustomXY =
                        typeof activeClip.onScreenTextX === 'number' ||
                        typeof activeClip.onScreenTextY === 'number';
                      const isPresetMatched =
                        !hasCustomXY && activePos === pos.id;
                      return (
                        <button
                          key={pos.id}
                          type="button"
                          onClick={() =>
                            onUpdateClip(activeClip.id, {
                              onScreenTextPosition: pos.id,
                              onScreenTextX: 50,
                              onScreenTextY: pos.y,
                            })
                          }
                          className={`py-1.5 px-2 rounded-lg text-xs font-medium text-center transition-colors whitespace-nowrap cursor-pointer border ${
                            isPresetMatched || (activePos === pos.id && activeClip.onScreenTextY === pos.y && (activeClip.onScreenTextX ?? 50) === 50)
                              ? 'bg-zinc-950 text-white border-zinc-950 font-semibold'
                              : 'bg-white text-zinc-700 border-zinc-200 hover:border-zinc-400'
                          }`}
                        >
                          {pos.label}
                        </button>
                      );
                    })}
                  </div>

                  {/* Fine X / Y Position Sliders */}
                  {(() => {
                    const activePos = activeClip.onScreenTextPosition || 'top';
                    const defaultY =
                      activePos === 'upper-middle' ? 25 : activePos === 'lower-middle' ? 72 : 12;
                    const curX =
                      typeof activeClip.onScreenTextX === 'number' ? activeClip.onScreenTextX : 50;
                    const curY =
                      typeof activeClip.onScreenTextY === 'number'
                        ? activeClip.onScreenTextY
                        : defaultY;
                    return (
                      <div className="pt-2 space-y-2">
                        <div className="space-y-1">
                          <div className="flex items-center justify-between text-[11px]">
                            <span className="font-medium text-zinc-700">Vertical Position (Y)</span>
                            <span className="font-mono font-semibold text-zinc-950 tabular-nums">
                              {Math.round(curY)}%
                            </span>
                          </div>
                          <input
                            type="range"
                            aria-label="On-screen text vertical position"
                            min={5}
                            max={90}
                            step={1}
                            value={curY}
                            onChange={(e) =>
                              onUpdateClip(activeClip.id, {
                                onScreenTextY: Number(e.target.value),
                              })
                            }
                            className="w-full accent-zinc-950 cursor-pointer"
                          />
                        </div>

                        <div className="space-y-1">
                          <div className="flex items-center justify-between text-[11px]">
                            <span className="font-medium text-zinc-700">Horizontal Position (X)</span>
                            <div className="flex items-center gap-2">
                              <span className="font-mono font-semibold text-zinc-950 tabular-nums">
                                {Math.round(curX)}%
                              </span>
                              {curX !== 50 && (
                                <button
                                  type="button"
                                  onClick={() =>
                                    onUpdateClip(activeClip.id, { onScreenTextX: 50 })
                                  }
                                  className="text-[10px] text-zinc-500 hover:text-zinc-950 cursor-pointer"
                                >
                                  Center
                                </button>
                              )}
                            </div>
                          </div>
                          <input
                            type="range"
                            aria-label="On-screen text horizontal position"
                            min={10}
                            max={90}
                            step={1}
                            value={curX}
                            onChange={(e) =>
                              onUpdateClip(activeClip.id, {
                                onScreenTextX: Number(e.target.value),
                              })
                            }
                            className="w-full accent-zinc-950 cursor-pointer"
                          />
                        </div>
                      </div>
                    );
                  })()}
                </div>
              </div>

              {/* Manual Add & Editable Overlay List */}
              <div className="space-y-2.5 pt-4 border-t border-zinc-200">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-semibold text-zinc-800">
                    Text Overlays ({activeClip.onScreenTexts?.length || 0})
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      const clipDur = Math.max(1, activeClip.endTime - activeClip.startTime);
                      const start = Number(
                        Math.min(
                          Math.max(activeClip.startTime, currentTime),
                          Math.max(activeClip.startTime, activeClip.endTime - 1)
                        ).toFixed(2)
                      );
                      const end = Number(
                        Math.min(activeClip.endTime, start + Math.min(4, clipDur)).toFixed(2)
                      );
                      const newItem: OnScreenTextItem = {
                        id: `os_${Date.now().toString(36)}`,
                        text: 'Watch till the end',
                        start,
                        end,
                      };
                      onUpdateClip(activeClip.id, {
                        onScreenTextEnabled: true,
                        onScreenTexts: [...(activeClip.onScreenTexts || []), newItem],
                      });
                    }}
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md bg-white border border-zinc-200 hover:border-zinc-400 text-xs font-medium text-zinc-900 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    <Plus className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>Add Text Overlay</span>
                  </button>
                </div>

                {(!activeClip.onScreenTexts || activeClip.onScreenTexts.length === 0) ? (
                  <p className="text-xs text-zinc-500 rounded-lg border border-zinc-200 bg-zinc-50 p-3 text-center">
                    Generate an AI hook/callout above or add a manual overlay.
                  </p>
                ) : (
                  <div className="space-y-2">
                    {activeClip.onScreenTexts.map((item, idx) => {
                      const isCurrent = currentTime >= item.start && currentTime <= item.end;
                      const relStart = Number(Math.max(0, item.start - activeClip.startTime).toFixed(1));
                      const relEnd = Number(Math.max(0, item.end - activeClip.startTime).toFixed(1));
                      const maxRel = Number(
                        Math.max(0.5, activeClip.endTime - activeClip.startTime).toFixed(1)
                      );

                      return (
                        <div
                          key={item.id}
                          className={`rounded-lg border p-2.5 space-y-2 transition-colors ${
                            isCurrent
                              ? 'border-zinc-950 bg-zinc-100'
                              : 'border-zinc-200 bg-white'
                          }`}
                        >
                          <div className="flex items-center justify-between text-[11px] font-mono text-zinc-500 tabular-nums">
                            <button
                              type="button"
                              onClick={() => onSeekTo(item.start)}
                              className="hover:text-zinc-950 cursor-pointer"
                            >
                              {formatTimecode(item.start, true)} → {formatTimecode(item.end, true)}
                            </button>
                            <div className="flex items-center gap-2">
                              <span>#{idx + 1}</span>
                              <button
                                type="button"
                                aria-label={`Delete overlay ${idx + 1}`}
                                onClick={() => {
                                  const next = (activeClip.onScreenTexts || []).filter(
                                    (t) => t.id !== item.id
                                  );
                                  onUpdateClip(activeClip.id, { onScreenTexts: next });
                                }}
                                className="text-zinc-400 hover:text-red-600 transition-colors cursor-pointer"
                              >
                                <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                              </button>
                            </div>
                          </div>

                          <input
                            type="text"
                            value={item.text}
                            aria-label={`On-screen text ${idx + 1}`}
                            onChange={(e) => {
                              const next = (activeClip.onScreenTexts || []).map((t) =>
                                t.id === item.id ? { ...t, text: e.target.value } : t
                              );
                              onUpdateClip(activeClip.id, { onScreenTexts: next });
                            }}
                            className="w-full bg-white border border-zinc-200 rounded px-2 py-1 text-xs text-zinc-950 focus:outline-none focus:border-zinc-950"
                          />

                          <div className="grid grid-cols-2 gap-2 text-[11px]">
                            <label className="flex items-center justify-between gap-1.5 bg-zinc-50 border border-zinc-200 rounded px-2 py-1 text-zinc-500">
                              <span>In (s)</span>
                              <input
                                type="number"
                                step={0.1}
                                min={0}
                                max={Math.max(0, Number((relEnd - 0.2).toFixed(1)))}
                                value={relStart}
                                onChange={(e) => {
                                  const v = Math.max(0, Math.min(relEnd - 0.2, Number(e.target.value) || 0));
                                  const absStart = Number((activeClip.startTime + v).toFixed(2));
                                  const next = (activeClip.onScreenTexts || []).map((t) =>
                                    t.id === item.id ? { ...t, start: absStart } : t
                                  );
                                  onUpdateClip(activeClip.id, { onScreenTexts: next });
                                }}
                                className="w-12 bg-transparent text-right font-mono text-zinc-950 tabular-nums focus:outline-none"
                              />
                            </label>
                            <label className="flex items-center justify-between gap-1.5 bg-zinc-50 border border-zinc-200 rounded px-2 py-1 text-zinc-500">
                              <span>Out (s)</span>
                              <input
                                type="number"
                                step={0.1}
                                min={Number((relStart + 0.2).toFixed(1))}
                                max={maxRel}
                                value={relEnd}
                                onChange={(e) => {
                                  const v = Math.max(relStart + 0.2, Math.min(maxRel, Number(e.target.value) || 0));
                                  const absEnd = Number((activeClip.startTime + v).toFixed(2));
                                  const next = (activeClip.onScreenTexts || []).map((t) =>
                                    t.id === item.id ? { ...t, end: absEnd } : t
                                  );
                                  onUpdateClip(activeClip.id, { onScreenTexts: next });
                                }}
                                className="w-12 bg-transparent text-right font-mono text-zinc-950 tabular-nums focus:outline-none"
                              />
                            </label>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            </div>
          )}

          {inspectorTab === 'score' && (
            <div className="space-y-5">
              <div className="flex items-baseline justify-between border-b border-zinc-200 pb-4">
                <div>
                  <p className="text-xs text-zinc-500">Virality Potential</p>
                  <p className={`text-sm font-semibold mt-0.5 ${scoreTone.textClass}`}>
                    {scoreTone.label}
                  </p>
                </div>
                <div className="text-3xl font-mono font-bold text-zinc-950 tabular-nums">
                  {activeClip.viralityScore}
                  <span className="text-sm text-zinc-400 font-normal">/100</span>
                </div>
              </div>

              <div className="space-y-3">
                {(
                  [
                    { key: 'hook', label: 'Opening Hook', val: activeClip.scoreBreakdown.hook },
                    { key: 'flow', label: 'Story Flow', val: activeClip.scoreBreakdown.flow },
                    { key: 'value', label: 'Viewer Value', val: activeClip.scoreBreakdown.value },
                    { key: 'trend', label: 'Shareability', val: activeClip.scoreBreakdown.trend },
                  ] as const
                ).map((metric) => (
                  <div key={metric.key} className="space-y-1">
                    <div className="flex items-center justify-between text-xs">
                      <span className="text-zinc-700">{metric.label}</span>
                      <span className="font-mono text-zinc-950 tabular-nums">{metric.val}/100</span>
                    </div>
                    <div className="h-1.5 rounded-full bg-zinc-200 overflow-hidden">
                      <div
                        className="h-full bg-zinc-950 rounded-full"
                        style={{ width: `${metric.val}%` }}
                      />
                    </div>
                  </div>
                ))}
              </div>

              {activeClip.hook && (
                <div className="space-y-1.5 pt-3 border-t border-zinc-200">
                  <p className="text-xs font-semibold text-zinc-800">Opening Hook Line</p>
                  <p className="text-xs text-zinc-800 leading-relaxed bg-zinc-50 border border-zinc-200 rounded-lg p-3">
                    “{activeClip.hook}”
                  </p>
                </div>
              )}

              {activeClip.reason && (
                <div className="space-y-1.5">
                  <p className="text-xs font-semibold text-zinc-800">Why It Works</p>
                  <p className="text-xs text-zinc-600 leading-relaxed">{activeClip.reason}</p>
                </div>
              )}
            </div>
          )}
        </div>

        {/* Pinned Export Footer */}
        <div className="p-3.5 sm:p-4 border-t border-zinc-200 bg-zinc-50 space-y-3 shrink-0">
          <div className="flex items-center justify-between text-xs">
            <span className="text-zinc-600 font-medium">Render Quality</span>
            <div className="flex items-center gap-1 rounded-md bg-white p-0.5 border border-zinc-200">
              {(['720p', '1080p'] as ExportQuality[]).map((q) => (
                <button
                  key={q}
                  type="button"
                  onClick={() => setExportQuality(q)}
                  className={`px-2.5 py-1 sm:py-0.5 rounded font-mono text-[11px] cursor-pointer ${
                    exportQuality === q
                      ? 'bg-zinc-950 text-white font-semibold'
                      : 'text-zinc-600 hover:text-zinc-950'
                  }`}
                >
                  {q}
                </button>
              ))}
            </div>
          </div>

          {exportError && (
            <div
              role="alert"
              className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-[11px] text-red-800"
            >
              {exportError}
            </div>
          )}

          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={isExporting}
              onClick={handleExport}
              className="flex-1 inline-flex items-center justify-center gap-2 px-4 py-3 sm:py-2.5 min-h-[44px] sm:min-h-0 rounded-lg bg-zinc-950 hover:bg-zinc-800 text-white text-xs font-semibold transition-colors cursor-pointer disabled:opacity-60 whitespace-nowrap"
            >
              <Download className="w-4 h-4" aria-hidden="true" />
              <span>{isExporting ? exportStage || 'Rendering MP4...' : 'Export MP4 Clip'}</span>
            </button>

            <button
              type="button"
              title="Download SRT subtitle file"
              onClick={() => downloadSrtFile(activeClip)}
              className="inline-flex items-center justify-center gap-1.5 px-3.5 py-3 sm:py-2.5 min-h-[44px] sm:min-h-0 rounded-lg border border-zinc-200 bg-white hover:border-zinc-400 text-zinc-900 text-xs font-medium transition-colors cursor-pointer whitespace-nowrap"
            >
              <FileText className="w-3.5 h-3.5" aria-hidden="true" />
              <span>SRT</span>
            </button>
          </div>

          {latestExportForActive && !isExporting && (
            <button
              type="button"
              disabled={isDownloadingExport}
              onClick={() => handleDownloadRecord(latestExportForActive)}
              className="w-full flex items-center justify-between rounded-lg border border-zinc-950 bg-zinc-100 px-3 py-2.5 sm:py-2 text-xs text-zinc-950 hover:bg-zinc-200 transition-colors cursor-pointer disabled:opacity-60 text-left"
            >
              <span className="truncate font-medium">Ready: {latestExportForActive.filename}</span>
              <span className="font-semibold underline shrink-0 ml-2">
                {isDownloadingExport ? 'Saving...' : 'Download MP4'}
              </span>
            </button>
          )}
        </div>
      </aside>

      {cropModalTarget && (
        <AreaCropModal
          project={project}
          secondaryProject={
            activeClip.splitSource === 'project' && activeClip.splitSecondaryProjectId
              ? allProjects.find((p) => p.id === activeClip.splitSecondaryProjectId) || null
              : null
          }
          clip={activeClip}
          initialTarget={cropModalTarget}
          currentTime={currentTime}
          onApply={(patch) => onUpdateClip(activeClip.id, patch)}
          onClose={() => setCropModalTarget(null)}
        />
      )}
    </div>
  );
}
