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
  | 'cinematic-glow'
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

export type GamingHookBannerFont =
  | 'Barlow Condensed'
  | 'Bebas Neue'
  | 'Poppins'
  | 'Noto Sans'
  | 'Liberation Sans';
export type GamingHookBannerWeight = 'semibold' | 'bold' | 'extrabold';
export type GamingHookBannerAlign = 'left' | 'center' | 'right';

export interface GamingHookBannerConfig {
  enabled?: boolean;
  text?: string;
  fontFamily?: GamingHookBannerFont;
  fontWeight?: GamingHookBannerWeight;
  fontSize?: number; // normalized scale 18 to 64 (default 35 => 3.5% of frame height)
  letterSpacing?: number; // em (-0.02 to 0.25, default 0.08)
  lineSpacing?: number; // line-height multiplier (0.90 to 1.60, default 1.12)
  textAlign?: GamingHookBannerAlign;
  textColor?: string; // hex default '#000000'
  backgroundColor?: string; // hex default '#FFFFFF'
  heightPct?: number; // % of frame height (6 to 28, default 11.5)
  xPct?: number; // % of frame width (-30 to 30, default 0)
  yPct?: number; // % of frame height (0 to 85, default 0)
  startTime?: number; // clip-relative seconds (default 0)
  duration?: number; // seconds (<= 0 or undefined = full clip)
  uppercase?: boolean; // default true
}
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
  | 'core'
  | 'shocked'
  | 'heavenly-choir'
  | 'oh-my-gah'
  | 'ack-scream'
  | 'sicko-mode'
  | 'suspense-riser'
  | 'awkward-moment'
  | 'huh-cat'
  | 'cat-laugh'
  | 'spiderman-meme'
  | 'romance-swell'
  | 'explosion'
  | 'apple-pay'
  | 'ding-bright'
  | 'gunshot'
  | 'undertaker-bell'
  | 'anime-wow'
  | 'duck-squeak'
  | 'wrong-buzzer'
  | 'get-out'
  | 'screaming-chicken'
  | 'dexter-suspense'
  | 'among-us-reveal';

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

export type CinematicGlowPresetId =
  | 'emerald-cinematic'
  | 'electric-thunder'
  | 'purple-monster'
  | 'mix-all';

export type CinematicGlowFontFamily =
  | 'Poppins'
  | 'Bebas Neue'
  | 'Barlow Condensed'
  | 'Metal Mania'
  | 'Pirata One'
  | 'New Rocker'
  | 'Cinzel Decorative'
  | 'Liberation Sans'
  | 'Noto Sans';

export type CinematicGlowFontWeight = 'medium' | 'semibold' | 'bold' | 'extrabold';

export type CinematicGlowTimingCurve = 'linear' | 'ease-out' | 'ease-in-out';

export interface CinematicGlowConfig {
  presetId?: CinematicGlowPresetId;
  // Font
  line1FontFamily?: CinematicGlowFontFamily;
  line2FontFamily?: CinematicGlowFontFamily;
  fontWeight?: CinematicGlowFontWeight;
  fontSize?: number; // global scale multiplier 0.65 to 1.65 (default ~1.0)
  line1Size?: number; // line 1 multiplier 0.6 to 1.5
  line2Size?: number; // line 2 multiplier 0.6 to 1.8
  letterSpacing?: number; // em (-0.02 to 0.25)
  lineSpacing?: number; // px at 1080p ref (-6 to 36)
  uppercase?: boolean; // default true
  // Glow
  glowEnabled?: boolean;
  separateGlowPerLine?: boolean;
  glowColor?: string;
  line1GlowColor?: string;
  line2GlowColor?: string;
  glowIntensity?: number; // 0 to 2.2
  glowRadius?: number; // px at 1080p ref (0 to 36)
  glowSpread?: number; // 0.3 to 2.0
  glowOpacity?: number; // 0 to 1.0
  glowBlur?: number; // px at 1080p ref (0 to 32)
  // Shadow
  shadowEnabled?: boolean;
  shadowColor?: string;
  shadowOpacity?: number; // 0 to 1.0
  shadowBlur?: number; // px at 1080p ref (0 to 24)
  shadowOffsetX?: number; // px at 1080p ref (-16 to 16)
  shadowOffsetY?: number; // px at 1080p ref (-16 to 16)
  // Stroke
  strokeEnabled?: boolean;
  strokeColor?: string;
  strokeThickness?: number; // px at 1080p ref (0 to 6)
  strokeOpacity?: number; // 0 to 1.0
  // Animation
  wordRevealSpeed?: number; // 0.4 to 2.2
  entranceDuration?: number; // seconds per word entrance (0.08 to 0.8)
  exitDuration?: number; // seconds fade-out (0.1 to 0.9)
  glowTransitionSpeed?: number; // 0.4 to 2.0
  animationTiming?: CinematicGlowTimingCurve;
  holdDuration?: number; // seconds target hold (0.15 to 2.5)
  lightningGraphicEnabled?: boolean; // optional Stormbreaker/lightning graphic
  lightningGraphicScale?: number; // 0.5 to 1.8
  lightningGraphicOffsetX?: number; // px at 1080p ref (-80 to 80)
  lightningGraphicOffsetY?: number; // px at 1080p ref (-80 to 80)
  // Color
  mainTextColor?: string;
  secondaryTextColor?: string;
  line1Color?: string;
  line2Color?: string;
  wordColors?: Record<string, string>; // key `${beatId}:${lineNum}:${wordIdx}` -> #RRGGBB
  dynamicTextColors?: boolean; // when true (default in 'mix-all'), rotates text & glow colors per beat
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
  cinematicGlowConfig?: CinematicGlowConfig;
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
  gamingHookBanner?: GamingHookBannerConfig;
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

export type VideoMode = 'standard' | 'streamer' | 'gaming-hook';

export type AiExecutionMode = 'normal' | 'pro' | 'offline' | 'resilient';

export type AiModelLiveStatus =
  | 'available'
  | 'untested'
  | 'limit_hit'
  | 'overloaded'
  | 'unavailable';

export interface AiModelOption {
  id: string;
  label: string;
  provider: 'auto' | 'gemini' | 'openai' | 'groq';
  description: string;
  supportsAudio: boolean;
  tier?: 'flagship' | 'fast' | 'specialized';
  status?: AiModelLiveStatus;
  cooldownRemainingSec?: number;
  limitHit?: boolean;
}

export interface AiProviderStatus {
  hasGeminiKey: boolean;
  hasOpenAiKey?: boolean;
  hasGroqKey?: boolean;
  activeBestModel?: string | null;
  probedAt?: string;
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
  aiMode?: AiExecutionMode;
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
  hasVideo?: boolean;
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
  cinematicGlowConfig?: CinematicGlowConfig;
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
  gamingHookBanner?: GamingHookBannerConfig;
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

// ---------- Podcast Studio Types ----------

export type PodcastCameraShotType =
  | 'single-closeup'
  | 'two-speaker'
  | 'alternating'
  | 'full-frame';

export type PodcastTransitionType = 'cut' | 'crossfade' | 'zoom-in';

export type PodcastCutoutQuality = 'fast' | 'balanced' | 'ultra';

export interface PodcastSpeakerCutoutConfig {
  backgroundRemoval: boolean;
  backgroundColor: string; // default '#000000'
  backgroundBlur: number; // 0 to 24 px when bg removal is off or translucent
  subjectScale: number; // 0.65 to 1.85
  subjectOffsetX: number; // -0.35 to 0.35 normalized width
  subjectOffsetY: number; // -0.35 to 0.35 normalized height
  cropLeft: number; // 0 to 0.35
  cropRight: number; // 0 to 0.35
  cropTop: number; // 0 to 0.35
  cropBottom: number; // 0 to 0.35
  edgeRefinement: number; // 0 to 1.0 (threshold tightening + soft feather)
  edgeFeather: number; // 0 to 12 px
  shadowEnabled: boolean;
  shadowOpacity: number; // 0 to 1
  shadowBlur: number; // 0 to 36 px
  outlineEnabled: boolean;
  outlineColor: string; // hex
  outlineWidth: number; // 0 to 8 px
  quality: PodcastCutoutQuality;
}

export interface PodcastSpeaker {
  id: string; // 'spk_1', 'spk_2', 'spk_3'
  label: string; // e.g. 'Speaker 1' or custom name
  role?: string; // e.g. 'Host', 'Guest'
  accentColor: string;
  avatarUrl?: string;
  // Normalized anchor center in source video [0..1]
  regionX: number;
  regionY: number;
  regionZoom: number; // 1.0 to 3.2 close-up framing zoom
  cutout: PodcastSpeakerCutoutConfig;
}

export interface PodcastDialogueTurn {
  id: string;
  speakerId: string;
  start: number;
  end: number;
  text: string;
  emphasisWord?: string;
  words: CaptionWord[];
  confidence?: number;
}

export interface PodcastShotSegment {
  id: string;
  start: number;
  end: number;
  shotType: PodcastCameraShotType;
  primarySpeakerId: string;
  secondarySpeakerId?: string;
  transition: PodcastTransitionType;
  transitionDuration: number; // seconds 0 to 0.6
  twoPersonLayout?: 'stacked' | 'side-by-side';
}

export type PodcastBrollSourceType = 'suggested' | 'uploaded' | 'stock' | 'ai-image';

export interface PodcastBrollItem {
  id: string;
  start: number;
  end: number;
  topic: string;
  query: string;
  reason: string;
  sourceType: PodcastBrollSourceType;
  mediaUrl?: string; // local server URL or uploaded B-roll path
  mediaKind?: 'video' | 'image';
  previewThumbUrl?: string;
  stockProvider?: string;
  attribution?: string;
  transitionDuration: number; // 0.15 to 0.6s
  enabled: boolean;
}

export type PodcastHighlightAnimation =
  | 'karaoke-color'
  | 'karaoke-pop'
  | 'karaoke-glow'
  | 'word-fill';

export type PodcastSubtitleFontFamily =
  | 'Noto Sans'
  | 'Poppins'
  | 'Bebas Neue'
  | 'Barlow Condensed'
  | 'Liberation Sans'
  | 'Liberation Serif';

export interface PodcastSubtitleConfig {
  enabled: boolean;
  fontFamily: PodcastSubtitleFontFamily;
  fontSize: number; // 34 to 84 (at 1080p ref, default 54)
  fontWeight: 'medium' | 'semibold' | 'bold' | 'extrabold';
  bold: boolean;
  letterSpacing: number; // -0.02 to 0.18 em
  lineSpacing: number; // 0.9 to 1.45 line height multiplier
  uppercase: boolean;
  mainTextColor: string; // default '#FFFFFF'
  activeWordColor: string; // default '#FACC15' (yellow)
  secondaryHighlightColor: string; // default '#22C55E' (green)
  dynamicWordColors?: boolean; // rotate active highlight color per phrase/turn
  karaokeEnabled: boolean;
  highlightSpeed: number; // 0.6 to 1.5
  timingOffsetSec: number; // -0.5 to 0.5
  highlightAnimation: PodcastHighlightAnimation;
  verticalPosPct: number; // 12 to 90 (default 78)
  horizontalAlign: 'left' | 'center' | 'right';
  maxWidthPct: number; // 55 to 94 (default 84)
  safeMarginPx: number; // 24 to 120 (at 1080p ref, default 64)
  maxLines: 1 | 2;
  shadowEnabled: boolean;
  shadowColor: string;
  shadowOpacity: number;
  shadowBlur: number;
  strokeEnabled: boolean;
  strokeColor: string;
  strokeWidth: number;
  glowEnabled: boolean;
  glowColor: string;
  glowIntensity: number;
  backgroundOpacity: number; // default 0 (no unnecessary box)
  backgroundColor: string;
}

export type PodcastWatermarkPlacement =
  | 'above-subtitles'
  | 'below-subtitles'
  | 'bottom-center'
  | 'top-left'
  | 'top-right'
  | 'bottom-left'
  | 'bottom-right';

export interface PodcastWatermarkConfig {
  enabled: boolean;
  podcastName: string;
  watermarkText: string;
  socialHandle: string;
  logoDataUrl?: string;
  color: string;
  size: number; // 0.6 to 1.8
  opacity: number; // 0.1 to 1.0
  position: PodcastWatermarkPlacement;
}

export interface PodcastBrandingPreset {
  id: string;
  name: string;
  createdAt: string;
  watermark: PodcastWatermarkConfig;
}

export interface PodcastFxTrackConfig {
  backgroundColor: string; // '#000000' default
  studioVignette: number; // 0 to 1
  cameraAutoEdit: boolean;
  audioGain: number; // 0.2 to 2.0 (default 1.0)
  audioMuted: boolean;
}

export interface PodcastShortProject {
  id: string;
  title: string;
  reason: string;
  viralityScore: number;
  startTime: number;
  endTime: number;
  aspectRatio: AspectRatio;
  fps: 24 | 30 | 60;
  quality: ExportQuality;
  shots: PodcastShotSegment[];
  broll: PodcastBrollItem[];
  dialogue: PodcastDialogueTurn[];
  subtitles: PodcastSubtitleConfig;
  watermark: PodcastWatermarkConfig;
  fx: PodcastFxTrackConfig;
}

export interface PodcastWorkspaceSession {
  projectId: string;
  speakers: PodcastSpeaker[];
  fullDialogue: PodcastDialogueTurn[];
  shorts: PodcastShortProject[];
  activeShortId: string | null;
  waveformPeaks: number[]; // normalized [0..1] amplitude envelope
  analyzedAt?: string;
  notes?: string;
}



