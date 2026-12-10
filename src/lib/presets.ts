import { ClipCandidate, ClipPresetSettings, SavedClipPreset, VideoMode } from '../types';

const PRESETS_STORAGE_KEY = 'klipcut_saved_presets_v1';
const UPLOAD_PRESET_STORAGE_KEY = 'klipcut_upload_preset_id_v1';

export function extractPresetSettingsFromClip(
  clip: ClipCandidate,
  videoMode: VideoMode
): ClipPresetSettings {
  return {
    videoMode: clip.cropMode === 'split' ? 'streamer' : videoMode,
    aspectRatio: clip.aspectRatio,
    cropMode: clip.cropMode,
    focusX: typeof clip.focusX === 'number' ? clip.focusX : 0.5,
    splitSource: clip.splitSource === 'project' ? 'self' : clip.splitSource || 'self',
    splitRatio: clip.splitRatio,
    splitDivider: clip.splitDivider,
    splitTopCrop: clip.splitTopCrop ? { ...clip.splitTopCrop } : undefined,
    splitBottomCrop: clip.splitBottomCrop ? { ...clip.splitBottomCrop } : undefined,
    colorGrade: clip.colorGrade,
    sharpness: clip.sharpness,
    ccBrightness: clip.ccBrightness,
    ccContrast: clip.ccContrast,
    ccSaturation: clip.ccSaturation,
    beatPulse: clip.beatPulse,
    impactShake: clip.impactShake,
    impactFlash: clip.impactFlash,
    impactFlashMode: clip.impactFlashMode,
    endingEffect: clip.endingEffect,
    endingEmoji: clip.endingEmoji,
    pinnedTag: clip.pinnedTag,
    watermark: clip.watermark ? { ...clip.watermark } : undefined,
    captionStyle: clip.captionStyle,
    captionAnimation: clip.captionAnimation,
    neonOutlineConfig: clip.neonOutlineConfig ? { ...clip.neonOutlineConfig } : undefined,
    cinematicGlowConfig: clip.cinematicGlowConfig
      ? {
          ...clip.cinematicGlowConfig,
          wordColors: clip.cinematicGlowConfig.wordColors
            ? { ...clip.cinematicGlowConfig.wordColors }
            : undefined,
        }
      : undefined,
    captionMode: clip.captionMode,
    captionOffset: clip.captionOffset,
    captionPosition: clip.captionPosition,
    captionSize: clip.captionSize,
    subtitleLanguage: clip.subtitleLanguage,
    onScreenTextEnabled: clip.onScreenTextEnabled,
    onScreenTextStyle: clip.onScreenTextStyle,
    onScreenTextAnimation: clip.onScreenTextAnimation,
    onScreenTextPosition: clip.onScreenTextPosition,
    onScreenTextX: clip.onScreenTextX,
    onScreenTextY: clip.onScreenTextY,
    gamingHookBanner: clip.gamingHookBanner ? { ...clip.gamingHookBanner } : undefined,
    sfxEnabled: clip.sfxEnabled,
    sfxVolume: clip.sfxVolume,
  };
}

export function applyPresetSettingsToClip(
  clip: ClipCandidate,
  settings: ClipPresetSettings
): ClipCandidate {
  const splitSource = settings.splitSource === 'project' ? 'self' : settings.splitSource;
  return {
    ...clip,
    aspectRatio: settings.aspectRatio,
    cropMode: settings.cropMode,
    focusX: typeof settings.focusX === 'number' ? settings.focusX : clip.focusX,
    splitSource: splitSource ?? clip.splitSource,
    splitSecondaryProjectId:
      settings.cropMode === 'split' && splitSource === 'self'
        ? undefined
        : clip.splitSecondaryProjectId,
    splitRatio: settings.splitRatio,
    splitDivider: settings.splitDivider,
    splitTopCrop: settings.splitTopCrop ? { ...settings.splitTopCrop } : undefined,
    splitBottomCrop: settings.splitBottomCrop ? { ...settings.splitBottomCrop } : undefined,
    colorGrade: settings.colorGrade,
    sharpness: settings.sharpness,
    ccBrightness: settings.ccBrightness,
    ccContrast: settings.ccContrast,
    ccSaturation: settings.ccSaturation,
    beatPulse: settings.beatPulse,
    impactShake: settings.impactShake,
    impactFlash: settings.impactFlash,
    impactFlashMode: settings.impactFlashMode,
    endingEffect: settings.endingEffect,
    endingEmoji: settings.endingEmoji,
    pinnedTag: settings.pinnedTag,
    watermark: settings.watermark ? { ...settings.watermark } : undefined,
    captionStyle: settings.captionStyle,
    captionAnimation: settings.captionAnimation,
    neonOutlineConfig: settings.neonOutlineConfig ? { ...settings.neonOutlineConfig } : undefined,
    cinematicGlowConfig: settings.cinematicGlowConfig
      ? {
          ...settings.cinematicGlowConfig,
          wordColors: settings.cinematicGlowConfig.wordColors
            ? { ...settings.cinematicGlowConfig.wordColors }
            : undefined,
        }
      : undefined,
    captionMode: settings.captionMode,
    captionOffset: settings.captionOffset,
    captionPosition: settings.captionPosition,
    captionSize: settings.captionSize,
    subtitleLanguage: settings.subtitleLanguage,
    onScreenTextEnabled: settings.onScreenTextEnabled,
    onScreenTextStyle: settings.onScreenTextStyle,
    onScreenTextAnimation: settings.onScreenTextAnimation,
    onScreenTextPosition: settings.onScreenTextPosition,
    onScreenTextX: settings.onScreenTextX,
    onScreenTextY: settings.onScreenTextY,
    gamingHookBanner: settings.gamingHookBanner ? { ...settings.gamingHookBanner } : undefined,
    sfxEnabled: settings.sfxEnabled,
    sfxVolume: settings.sfxVolume,
  };
}

export function describePresetSettings(settings: ClipPresetSettings): string {
  const parts: string[] = [];
  if (settings.cropMode === 'split') {
    parts.push('Facecam Split');
  } else {
    parts.push(`${settings.aspectRatio} ${settings.cropMode === 'fit' ? 'Fit' : 'Fill'}`);
  }
  if (settings.captionStyle && settings.captionStyle !== 'none') {
    parts.push(`CC: ${settings.captionStyle}`);
  } else {
    parts.push('CC: Off');
  }
  if (settings.onScreenTextEnabled) {
    parts.push(`Text: ${settings.onScreenTextStyle || 'white-box'}`);
  }
  if (settings.colorGrade && settings.colorGrade !== 'none') {
    parts.push(settings.colorGrade);
  }
  if (settings.watermark?.enabled) {
    parts.push('Watermark');
  }
  if (settings.pinnedTag) {
    parts.push('Tag');
  }
  return parts.join(' · ');
}

function presetsStorageKey(userId?: string | null): string {
  return userId ? `${PRESETS_STORAGE_KEY}_${userId}` : `${PRESETS_STORAGE_KEY}_guest`;
}

function uploadPresetStorageKey(userId?: string | null): string {
  return userId ? `${UPLOAD_PRESET_STORAGE_KEY}_${userId}` : `${UPLOAD_PRESET_STORAGE_KEY}_guest`;
}

export function loadLocalPresets(userId?: string | null): SavedClipPreset[] {
  try {
    const key = presetsStorageKey(userId);
    let raw = window.localStorage.getItem(key);
    if (!raw && !userId) {
      raw = window.localStorage.getItem(PRESETS_STORAGE_KEY);
    }
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (item): item is SavedClipPreset =>
        Boolean(item) &&
        typeof item.id === 'string' &&
        typeof item.name === 'string' &&
        Boolean(item.settings) &&
        typeof item.settings === 'object'
    );
  } catch {
    return [];
  }
}

export function saveLocalPresets(presets: SavedClipPreset[], userId?: string | null): void {
  try {
    window.localStorage.setItem(presetsStorageKey(userId), JSON.stringify(presets.slice(0, 50)));
  } catch {
    // Ignore storage quota errors cleanly
  }
}

export function loadSelectedUploadPresetId(userId?: string | null): string {
  try {
    return (
      window.localStorage.getItem(uploadPresetStorageKey(userId)) ||
      (!userId ? window.localStorage.getItem(UPLOAD_PRESET_STORAGE_KEY) || '' : '')
    );
  } catch {
    return '';
  }
}

export function saveSelectedUploadPresetId(presetId: string, userId?: string | null): void {
  try {
    const key = uploadPresetStorageKey(userId);
    if (presetId) {
      window.localStorage.setItem(key, presetId);
    } else {
      window.localStorage.removeItem(key);
    }
  } catch {
    // Ignore storage errors
  }
}

export function mergePresetLists(
  serverPresets: SavedClipPreset[],
  localPresets: SavedClipPreset[]
): SavedClipPreset[] {
  const byId = new Map<string, SavedClipPreset>();
  for (const p of serverPresets) {
    byId.set(p.id, p);
  }
  for (const p of localPresets) {
    if (!byId.has(p.id)) {
      byId.set(p.id, p);
    }
  }
  return Array.from(byId.values())
    .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime())
    .slice(0, 50);
}
