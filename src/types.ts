export type AspectRatio = '9:16' | '1:1' | '16:9';
export type CropMode = 'fill' | 'fit' | 'split';
export type CaptionStyle =
  | 'hormozi'
  | 'speed-viral'
  | 'reaction-pop'
  | 'ae-glow'
  | 'ae-amber'
  | 'ae-cyan'
  | 'ae-violet'
  | 'ae-emerald'
  | 'ae-crimson'
  | 'clean'
  | 'neon'
  | 'serif'
  | 'none';
export type CaptionAnimation =
  | 'word-pop'
  | 'pop'
  | 'word-pill'
  | 'zoom-slam'
  | 'blur-slam'
  | 'bounce'
  | 'karaoke'
  | 'focus-blur'
  | 'glow-sweep'
  | 'glow'
  | 'ae-glow-fade'
  | 'ae-grow'
  | 'ae-bloom-grow'
  | 'fade-in'
  | 'ae-tracking'
  | 'ae-char-wave'
  | 'ae-skew-wipe'
  | 'ae-glitch'
  | 'ae-swirl-in'
  | 'ae-wipe-reveal'
  | 'ae-word-snap'
  | 'ae-cinematic-fade'
  | 'ae-drip-glow'
  | 'flip-in'
  | 'slide-up'
  | 'typewriter'
  | 'none';
export type CaptionMode = 'phrase' | 'single-word';
export type CaptionPosition = 'bottom' | 'middle' | 'top';
export type CaptionSize = 'sm' | 'md' | 'lg';
export type OnScreenTextStyle =
  | 'white-box'
  | 'ae-glow'
  | 'ae-amber'
  | 'ae-cyan'
  | 'ae-violet'
  | 'ae-emerald'
  | 'ae-crimson'
  | 'banner'
  | 'bold-white'
  | 'lime-box'
  | 'minimal';
export type OnScreenTextAnimation =
  | 'pop'
  | 'slide-up'
  | 'zoom-slam'
  | 'glow'
  | 'ae-glow-fade'
  | 'ae-grow'
  | 'ae-bloom-grow'
  | 'fade-in'
  | 'ae-tracking'
  | 'ae-char-wave'
  | 'ae-skew-wipe'
  | 'ae-glitch'
  | 'ae-swirl-in'
  | 'ae-wipe-reveal'
  | 'ae-word-snap'
  | 'ae-cinematic-fade'
  | 'ae-drip-glow'
  | 'typewriter'
  | 'none';
export type OnScreenTextPosition = 'top' | 'upper-middle' | 'lower-middle';
export type OnScreenTextAiMode = 'hook' | 'callouts' | 'full';
export type TargetDuration = 'auto' | 'short' | 'medium' | 'long';
export type ExportQuality = '720p' | '1080p';
export type AiRewriteTone = 'viral' | 'curiosity' | 'bold' | 'educational';
export type ColorGrade =
  | 'none'
  | 'speed-crisp'
  | 'viral-hdr'
  | 'crisp-punch'
  | 'cinematic'
  | 'warm-glow'
  | 'cool-neon'
  | 'high-contrast';
export type EndingEffect = 'none' | 'busted' | 'wasted' | 'tbc';
export type SubtitleLanguage = 'auto' | 'en' | 'hinglish' | 'hi' | 'es';
export type SfxIntensity = 'subtle' | 'balanced' | 'hype';
export type SfxId =
  | 'shocked'
  | 'bruh'
  | 'faaah'
  | 'metal-gear-alert'
  | 'rizz'
  | 'camera-flash'
  | 'lego-die'
  | 'spongebob-fail'
  | 'bone-crack'
  | 'dry-fart'
  | 'anime-ahh'
  | 'ding'
  | 'boom'
  | 'core';

export type FlashColor = 'none' | 'green' | 'red';
export type ImpactFlashMode = 'auto' | 'green' | 'red';

export interface SfxCue {
  id: string;
  sfxId: SfxId;
  time: number; // absolute video timeline timestamp in seconds
  volume?: number; // 0.2 to 1.4
  reason?: string;
  flashColor?: FlashColor;
}

export interface SplitRegionConfig {
  x: number; // 0.0 to 1.0
  y: number; // 0.0 to 1.0
  zoom: number; // 1.0 to 4.0
}

export interface AiRewriteOption {
  title: string;
  hook: string;
  angle: string;
  onScreenBanner: string;
}

export interface OnScreenTextItem {
  id: string;
  text: string;
  start: number;
  end: number;
}

export interface CaptionWord {
  word: string;
  start: number;
  end: number;
}

export interface CaptionBeat {
  id: string;
  start: number;
  end: number;
  text: string;
  emphasisWord?: string;
  words?: CaptionWord[];
}

export interface ScoreBreakdown {
  hook: number;
  flow: number;
  value: number;
  trend: number;
}

export type WatermarkPosition =
  | 'top-left'
  | 'top-right'
  | 'bottom-left'
  | 'bottom-right'
  | 'center';

export interface WatermarkConfig {
  enabled: boolean;
  type: 'text' | 'image';
  text?: string;
  imageDataUrl?: string;
  position: WatermarkPosition;
  opacity: number; // 0.1 to 1.0
  scale: number; // 0.5 to 2.0
}

export interface ClipCandidate {
  id: string;
  title: string;
  hook: string;
  viralityScore: number;
  scoreBreakdown: ScoreBreakdown;
  category: string;
  startTime: number;
  endTime: number;
  reason: string;
  focusX: number; // 0.0 to 1.0
  aspectRatio: AspectRatio;
  cropMode: CropMode;
  splitSource?: 'self' | 'project';
  splitSecondaryProjectId?: string;
  splitRatio?: number; // 0.25 to 0.75 (default 0.42 top / 0.58 bottom)
  splitDivider?: boolean;
  splitTopCrop?: SplitRegionConfig;
  splitBottomCrop?: SplitRegionConfig;
  colorGrade?: ColorGrade;
  sharpness?: number; // 0 to 100
  ccBrightness?: number; // -40 to 40
  ccContrast?: number; // -40 to 40
  ccSaturation?: number; // -60 to 60
  beatPulse?: boolean;
  impactShake?: boolean;
  impactFlash?: boolean;
  impactFlashMode?: ImpactFlashMode;
  endingEffect?: EndingEffect;
  endingEmoji?: string;
  pinnedTag?: string;
  watermark?: WatermarkConfig;
  captionStyle: CaptionStyle;
  captionAnimation?: CaptionAnimation;
  captionMode?: CaptionMode;
  captionOffset?: number;
  captionPosition: CaptionPosition;
  captionSize: CaptionSize;
  subtitleLanguage?: SubtitleLanguage;
  onScreenTextEnabled?: boolean;
  onScreenTextStyle?: OnScreenTextStyle;
  onScreenTextAnimation?: OnScreenTextAnimation;
  onScreenTextPosition?: OnScreenTextPosition;
  onScreenTextX?: number; // 8 to 92 horizontal %, default 50
  onScreenTextY?: number; // 5 to 90 vertical %, default mapped from preset
  onScreenTexts?: OnScreenTextItem[];
  sfxEnabled?: boolean;
  sfxVolume?: number; // Master SFX multiplier (0.0 to 1.5, default 1.0)
  sfxCues?: SfxCue[];
  captions: CaptionBeat[];
  thumbnailUrl?: string;
  isCustom?: boolean;
}

export interface TranscriptLine {
  id: string;
  start: number;
  end: number;
  text: string;
}

export type VideoMode = 'standard' | 'streamer';

export interface AnalysisSettings {
  videoMode?: VideoMode;
  targetDuration: TargetDuration;
  minDuration: number; // seconds, 0 = auto/no minimum
  minClips: number;
  maxClips: number;
  aspectRatio: AspectRatio;
  focusTopic: string;
  autoApplyAiEdits?: boolean;
  autoSfx?: boolean;
}

export interface VideoProject {
  id: string;
  videoMode?: VideoMode;
  originalName: string;
  sizeBytes: number;
  duration: number;
  width: number;
  height: number;
  fps: number;
  hasAudio: boolean;
  createdAt: string;
  sourceUrl: string;
  thumbnailCount: number;
  summary?: string;
  analyzedAt?: string;
  analysisSettings?: AnalysisSettings;
  clips: ClipCandidate[];
  transcript: TranscriptLine[];
}

export interface ExportRecord {
  id: string;
  projectId: string;
  projectTitle: string;
  clipId: string;
  clipTitle: string;
  filename: string;
  downloadUrl: string;
  previewUrl: string;
  aspectRatio: AspectRatio;
  cropMode: CropMode;
  captionStyle: CaptionStyle;
  quality: ExportQuality;
  duration: number;
  sizeBytes: number;
  createdAt: string;
}

export interface ClipPresetSettings {
  videoMode?: VideoMode;
  aspectRatio: AspectRatio;
  cropMode: CropMode;
  focusX: number;
  splitSource?: 'self' | 'project';
  splitRatio?: number;
  splitDivider?: boolean;
  splitTopCrop?: SplitRegionConfig;
  splitBottomCrop?: SplitRegionConfig;
  colorGrade?: ColorGrade;
  sharpness?: number;
  ccBrightness?: number;
  ccContrast?: number;
  ccSaturation?: number;
  beatPulse?: boolean;
  impactShake?: boolean;
  impactFlash?: boolean;
  impactFlashMode?: ImpactFlashMode;
  endingEffect?: EndingEffect;
  endingEmoji?: string;
  pinnedTag?: string;
  watermark?: WatermarkConfig;
  captionStyle: CaptionStyle;
  captionAnimation?: CaptionAnimation;
  captionMode?: CaptionMode;
  captionOffset?: number;
  captionPosition: CaptionPosition;
  captionSize: CaptionSize;
  subtitleLanguage?: SubtitleLanguage;
  onScreenTextEnabled?: boolean;
  onScreenTextStyle?: OnScreenTextStyle;
  onScreenTextAnimation?: OnScreenTextAnimation;
  onScreenTextPosition?: OnScreenTextPosition;
  onScreenTextX?: number;
  onScreenTextY?: number;
  sfxEnabled?: boolean;
  sfxVolume?: number;
}

export interface SavedClipPreset {
  id: string;
  name: string;
  createdAt: string;
  settings: ClipPresetSettings;
}

export interface AuthUser {
  id: string;
  name: string;
  email: string;
  createdAt: string;
}

export interface UserSavedData {
  presets: SavedClipPreset[];
  settings?: AnalysisSettings;
  autoAnalyze?: boolean;
  selectedUploadPresetId?: string;
  updatedAt?: string;
}


