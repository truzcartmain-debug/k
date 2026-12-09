export type AspectRatio = '9:16' | '1:1' | '16:9';
export type CropMode = 'fill' | 'fit' | 'split';
export type CaptionStyle =
  | 'hormozi'
  | 'speed-viral'
  | 'reaction-pop'
  | 'ae-crimson-halo'
  | 'ae-white-halo'
  | 'ae-ember-red'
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
  | 'ae-ember-type'
  | 'ae-crimson-split'
  | 'ae-word-blur'
  | 'ae-glow-drift'
  | 'fade-in'
  | 'flip-in'
  | 'slide-up'
  | 'typewriter'
  | 'neon-outline'
  | 'cinematic-neon'
  | 'none';
export type CaptionMode = 'phrase' | 'single-word';
export type CaptionPosition = 'bottom' | 'middle' | 'top';
export type CaptionSize = 'sm' | 'md' | 'lg';
export type OnScreenTextStyle =
  | 'white-box'
  | 'ae-crimson-halo'
  | 'ae-white-halo'
  | 'ae-ember-red'
  | 'banner'
  | 'bold-white'
  | 'lime-box'
  | 'minimal';
export type OnScreenTextAnimation =
  | 'pop'
  | 'slide-up'
  | 'zoom-slam'
  | 'glow'
  | 'ae-ember-type'
  | 'ae-crimson-split'
  | 'ae-word-blur'
  | 'ae-glow-drift'
  | 'fade-in'
  | 'typewriter'
  | 'none';
export type OnScreenTextPosition = 'top' | 'upper-middle' | 'lower-middle';
export type OnScreenTextAiMode = 'hook' | 'callouts' | 'full';
export type TargetDuration = 'auto' | '7-17s' | 'short' | 'medium' | 'long';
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
  line1?: string;
  line2?: string;
  emphasisWord?: string;
  words?: CaptionWord[];
}

export type NeonOutlineFontFamily =
  | 'Liberation Sans'
  | 'Noto Sans'
  | 'DejaVu Sans'
  | 'Liberation Serif';

export type NeonOutlineFontWeight = 'medium' | 'bold' | 'extrabold';

export interface NeonOutlineConfig {
  fontFamily?: NeonOutlineFontFamily;
  fontSize?: number; // scale multiplier 0.65 to 1.6 (default 1.0)
  fontWeight?: NeonOutlineFontWeight; // default 'bold'
  letterSpacing?: number; // em (-0.02 to 0.25, default 0.08)
  textColor?: string; // hex default '#FFFFFF'
  outlineColor?: string; // hex default '#FFFFFF'
  outlineThickness?: number; // px at 1080p ref (0.5 to 4.5, default 1.8)
  glowIntensity?: number; // 0 to 2.0 (default 1.0)
  glowRadius?: number; // px at 1080p ref (0 to 32, default 14)
  lineSpacing?: number; // px at 1080p ref (-4 to 36, default 10)
  animationSpeed?: number; // 0.5 to 2.0 (default 1.0)
  animationDuration?: number; // seconds 1.5 to 6.0 (default 3.5)
  solidFirstLine?: boolean; // default true
  outlinedSecondLine?: boolean; // default true
  progressiveReveal?: boolean; // default true
  neonGlow?: boolean; // default true
  cinematicBackdrop?: boolean; // subtle dark smoky orange/red atmosphere + floating embers
  backdropIntensity?: number; // 0.2 to 1.0 (default 0.78)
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

export type AiEditStyle = 'streamer-reaction' | 'viral-podcast' | 'gaming-highlights';

export type AutoEditEventType =
  | 'scene'
  | 'zoom'
  | 'punch-in'
  | 'crop'
  | 'split-screen'
  | 'transition'
  | 'reaction'
  | 'caption-emphasis'
  | 'overlay'
  | 'unchanged';

export type AutoEditTransitionType =
  | 'flash-cut'
  | 'whip-zoom'
  | 'fade-black'
  | 'glitch'
  | 'cut';

export interface AiEditDecision {
  id: string;
  type: AutoEditEventType;
  startTime: number; // absolute timeline seconds
  endTime: number; // absolute timeline seconds
  label: string;
  reason: string;
  signal?: 'audio-peak' | 'scene-cut' | 'expression' | 'gameplay' | 'speech' | 'calm';
  enabled: boolean;
  zoomScale?: number; // 1.0 to 2.5
  targetX?: number; // 0.0 to 1.0
  targetY?: number; // 0.0 to 1.0
  targetPane?: 'stage' | 'top' | 'bottom';
  cropMode?: CropMode;
  splitRatio?: number;
  transitionType?: AutoEditTransitionType;
  captionScaleBoost?: number; // 1.0 to 1.35
  captionHighlightColor?: string;
  emphasisWord?: string;
  overlayText?: string;
  sfxId?: SfxId;
  flashColor?: 'auto' | 'green' | 'red';
  impactShake?: boolean;
}

export interface AiVideoUnderstanding {
  summary: string;
  hasFacecam: boolean;
  facecamRegion?: SplitRegionConfig;
  gameplayRegion?: SplitRegionConfig;
  speakerRegions?: Array<{ label: string; x: number; y: number }>;
  scenes: Array<{
    start: number;
    end: number;
    description: string;
    intensity: 'low' | 'medium' | 'high';
  }>;
  audioPeaks: Array<{ time: number; db: number; label: string }>;
  reactions: Array<{ time: number; emotion: string; intensity: number }>;
  gameplayEvents: Array<{ time: number; event: string }>;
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
  neonOutlineConfig?: NeonOutlineConfig;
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
  aiEditStyle?: AiEditStyle;
  aiEditDecisions?: AiEditDecision[];
  aiVideoUnderstanding?: AiVideoUnderstanding;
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

export interface AiModelOption {
  id: string;
  label: string;
  provider: 'auto' | 'gemini' | 'openai' | 'groq';
  description: string;
  supportsAudio: boolean;
}

export interface AiProviderStatus {
  hasGeminiKey: boolean;
  hasOpenAiKey?: boolean;
  hasGroqKey?: boolean;
}

export interface AnalysisSettings {
  videoMode?: VideoMode;
  autoEditStyle?: AiEditStyle;
  targetDuration: TargetDuration;
  minDuration: number; // seconds, 0 = auto/no minimum
  maxDuration?: number; // seconds, 0 = auto/no maximum
  minClips: number;
  maxClips: number;
  aspectRatio: AspectRatio;
  focusTopic: string;
  aiModel?: string;
  autoApplyAiEdits?: boolean;
  autoSfx?: boolean;
}

export interface VideoProject {
  id: string;
  videoMode?: VideoMode;
  autoEditStyle?: AiEditStyle;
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
  neonOutlineConfig?: NeonOutlineConfig;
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


