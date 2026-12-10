/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useCallback, useEffect, useRef, useState } from 'react';
import { TopBar, WorkspaceTab } from './components/TopBar';
import { UploadWorkspace } from './components/UploadWorkspace';
import { StudioWorkspace } from './components/StudioWorkspace';
import { PodcastStudioWorkspace } from './components/PodcastStudioWorkspace';
import { TranscriptView } from './components/TranscriptView';
import { ExportsView } from './components/ExportsView';
import { AuthModal } from './components/AuthModal';
import {
  AiEditStyle,
  AiExecutionMode,
  AiModelOption,
  AiProviderStatus,
  AiRewriteOption,
  AiRewriteTone,
  AnalysisSettings,
  AuthUser,
  ClipCandidate,
  ExportQuality,
  ExportRecord,
  OnScreenTextAiMode,
  SavedClipPreset,
  SfxIntensity,
  SubtitleLanguage,
  UserSavedData,
  VideoMode,
  VideoProject,
  WatermarkConfig,
} from './types';
import {
  apiFetch,
  apiUrl,
  getAuthHeaders,
  setAuthToken,
  setMediaToken,
  setSelectedAiModeHeader,
  setSelectedAiModelHeader,
} from './lib/api';
import {
  applyPresetSettingsToClip,
  extractPresetSettingsFromClip,
  loadLocalPresets,
  loadSelectedUploadPresetId,
  mergePresetLists,
  saveLocalPresets,
  saveSelectedUploadPresetId,
} from './lib/presets';
import { DEFAULT_GAMING_HOOK_BANNER } from './lib/gamingHookBanner';

async function safeParseJson<T = Record<string, unknown>>(res: Response): Promise<T> {
  const text = await res.text();
  try {
    return JSON.parse(text) as T;
  } catch {
    if (!res.ok) {
      if (res.status === 404 || res.status === 405) {
        throw new Error(
          `Backend API returned HTTP ${res.status}. If you deployed the frontend to Vercel, connect a persistent Node backend via VITE_API_URL or vercel.json /api rewrites.`
        );
      }
      throw new Error(`Request failed with HTTP ${res.status}. Please try again.`);
    }
    throw new Error('Server returned an unexpected non-JSON response.');
  }
}

function sendChunkOnce(
  uploadId: string,
  index: number,
  offset: number,
  chunk: Blob,
  onProgress: (loadedBytesInChunk: number) => void
): Promise<void> {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open(
      'POST',
      apiUrl(
        `/api/videos/upload/chunk?uploadId=${encodeURIComponent(uploadId)}&index=${index}&offset=${offset}`
      ),
      true
    );
    xhr.withCredentials = true;
    xhr.setRequestHeader('Content-Type', 'application/octet-stream');
    const authHdrs = getAuthHeaders();
    for (const [k, v] of Object.entries(authHdrs)) {
      xhr.setRequestHeader(k, v);
    }

    xhr.upload.onprogress = (evt) => {
      if (evt.lengthComputable) {
        onProgress(Math.min(chunk.size, evt.loaded));
      }
    };

    xhr.onload = () => {
      if (xhr.status >= 200 && xhr.status < 300) {
        resolve();
        return;
      }
      let serverMsg = '';
      try {
        const parsed = JSON.parse(xhr.responseText);
        serverMsg = parsed.error || '';
      } catch {
        // non-JSON response
      }
      const err = new Error(serverMsg || `Chunk ${index + 1} failed (HTTP ${xhr.status}).`) as Error & {
        status?: number;
      };
      err.status = xhr.status;
      reject(err);
    };

    xhr.onerror = () => {
      const err = new Error('Network error while uploading video chunk.') as Error & {
        status?: number;
      };
      err.status = 0;
      reject(err);
    };
    xhr.send(chunk);
  });
}

async function uploadChunkWithXhr(
  uploadId: string,
  index: number,
  offset: number,
  chunk: Blob,
  onProgress: (loadedBytesInChunk: number) => void
): Promise<void> {
  const maxAttempts = 3;
  let lastErr: unknown;
  for (let attempt = 0; attempt < maxAttempts; attempt++) {
    if (attempt > 0) {
      await new Promise((r) => setTimeout(r, attempt * 500));
    }
    try {
      await sendChunkOnce(uploadId, index, offset, chunk, onProgress);
      return;
    } catch (err) {
      lastErr = err;
      const status = (err as { status?: number })?.status ?? 0;
      const retryable = status === 0 || status === 429 || status >= 500;
      if (!retryable || attempt === maxAttempts - 1) {
        throw err;
      }
    }
  }
  throw lastErr;
}

export default function App() {
  const [activeTab, setActiveTab] = useState<WorkspaceTab>('library');
  const [projects, setProjects] = useState<VideoProject[]>([]);
  const [exportsList, setExportsList] = useState<ExportRecord[]>([]);
  const [activeProjectId, setActiveProjectId] = useState<string | null>(null);
  const [selectedClipId, setSelectedClipId] = useState<string | null>(null);

  const [settings, setSettings] = useState<AnalysisSettings>(() => {
    let savedModel = 'auto';
    let savedMode: AiExecutionMode = 'normal';
    try {
      const rawSaved = localStorage.getItem('klipcut_ai_model') || 'auto';
      savedModel = rawSaved.startsWith('openrouter:')
        ? 'auto'
        : rawSaved === 'gemini-3.1-flash-lite' || rawSaved === 'gemini-3.8-flash'
          ? 'gemini-3.5-flash-lite'
          : rawSaved;
      const rawMode = localStorage.getItem('klipcut_ai_mode');
      if (rawMode === 'pro' || rawMode === 'offline' || rawMode === 'resilient' || rawMode === 'normal') {
        savedMode = rawMode;
      }
    } catch {
      savedModel = 'auto';
      savedMode = 'normal';
    }
    setSelectedAiModelHeader(savedModel);
    setSelectedAiModeHeader(savedMode);
    return {
      videoMode: 'standard',
      targetDuration: 'auto',
      minDuration: 0,
      maxDuration: 0,
      minClips: 2,
      maxClips: 5,
      aspectRatio: '9:16',
      focusTopic: '',
      aiMode: savedMode,
      aiModel: savedModel,
      autoApplyAiEdits: true,
      autoSfx: true,
    };
  });
  const [aiModels, setAiModels] = useState<AiModelOption[]>([
    {
      id: 'auto',
      label: 'Auto (Best Non-Limited AI)',
      provider: 'auto',
      description: 'Auto-detects models whose limit is not hit and selects the best available one',
      supportsAudio: true,
    },
    {
      id: 'gemini-4-hydrogen',
      label: 'Gemini 4 Flash',
      provider: 'gemini',
      description: 'Fast multimodal video, audio & caption alignment via Gemini API',
      supportsAudio: true,
      tier: 'flagship',
    },
    {
      id: 'gemini-3.5-flash-lite',
      label: 'Gemini 3.5 Flash Lite',
      provider: 'gemini',
      description: 'Fast high-quota Gemini Flash Lite with multimodal vision, audio & JSON',
      supportsAudio: true,
      tier: 'fast',
    },
  ]);
  const [aiProviderStatus, setAiProviderStatus] = useState<AiProviderStatus>({
    hasGeminiKey: false,
    activeBestModel: null,
  });
  const [probingModels, setProbingModels] = useState(false);
  const [autoAnalyze, setAutoAnalyze] = useState(true);

  const [uploadProgress, setUploadProgress] = useState<{
    active: boolean;
    percent: number;
    loadedBytes: number;
    totalBytes: number;
    fileName: string;
    speedBps?: number;
  } | null>(null);
  const [analyzingStage, setAnalyzingStage] = useState<string | null>(null);
  const [sampleLoading, setSampleLoading] = useState(false);
  const [reanalyzing, setReanalyzing] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const [currentTime, setCurrentTime] = useState(0);
  const [seekRequest, setSeekRequest] = useState<{ time: number; seq: number } | null>(null);
  const [authUser, setAuthUser] = useState<AuthUser | null>(null);
  const [authModalOpen, setAuthModalOpen] = useState(false);
  const [savedPresets, setSavedPresets] = useState<SavedClipPreset[]>(() => loadLocalPresets());
  const [selectedUploadPresetId, setSelectedUploadPresetId] = useState<string>(() =>
    loadSelectedUploadPresetId()
  );

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const saveTimerRef = useRef<number | null>(null);
  const userDataSyncTimerRef = useRef<number | null>(null);
  const skipNextUserDataSyncRef = useRef(false);

  const activeProject = projects.find((p) => p.id === activeProjectId) || null;

  const queueUserDataSync = useCallback(
    (patch: {
      presets?: SavedClipPreset[];
      settings?: AnalysisSettings;
      autoAnalyze?: boolean;
      selectedUploadPresetId?: string;
    }) => {
      if (!authUser) return;
      if (userDataSyncTimerRef.current) {
        window.clearTimeout(userDataSyncTimerRef.current);
      }
      userDataSyncTimerRef.current = window.setTimeout(() => {
        apiFetch('/api/user/data', {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(patch),
        }).catch(() => undefined);
      }, 500);
    },
    [authUser]
  );

  const handleSettingsChange = useCallback(
    (next: AnalysisSettings) => {
      setSettings(next);
      if (authUser) {
        queueUserDataSync({ settings: next });
      }
    },
    [authUser, queueUserDataSync]
  );

  const refreshAiModelsCatalog = useCallback(async (modeOverride?: AiExecutionMode) => {
    try {
      const targetMode = modeOverride || settings.aiMode || 'normal';
      const res = await apiFetch(`/api/ai/models?mode=${encodeURIComponent(targetMode)}`);
      const data = await safeParseJson<{
        selectedMode?: AiExecutionMode;
        selectedModel?: string;
        activeBestModel?: string | null;
        hasGeminiKey?: boolean;
        hasOpenAiKey?: boolean;
        hasGroqKey?: boolean;
        models?: AiModelOption[];
      }>(res);
      if (Array.isArray(data.models) && data.models.length > 0) {
        setAiModels(data.models);
      }
      setAiProviderStatus((prev) => ({
        ...prev,
        hasGeminiKey: Boolean(data.hasGeminiKey),
        hasOpenAiKey: Boolean(data.hasOpenAiKey),
        hasGroqKey: Boolean(data.hasGroqKey),
        activeBestModel: data.activeBestModel ?? null,
      }));
    } catch {
      // ignore catalog refresh failure
    }
  }, [settings.aiMode]);

  const handleProbeModels = useCallback(
    async (force = true) => {
      if (probingModels) return;
      setProbingModels(true);
      try {
        const res = await apiFetch('/api/ai/probe', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ mode: settings.aiMode || 'normal', force }),
        });
        const data = await safeParseJson<{
          probedAt?: string;
          activeBestModel?: string | null;
          models?: AiModelOption[];
        }>(res);
        if (Array.isArray(data.models) && data.models.length > 0) {
          setAiModels(data.models);
        }
        setAiProviderStatus((prev) => ({
          ...prev,
          activeBestModel: data.activeBestModel ?? prev.activeBestModel ?? null,
          probedAt: data.probedAt || new Date().toISOString(),
        }));
      } catch {
        // ignore probe error
      } finally {
        setProbingModels(false);
      }
    },
    [probingModels, settings.aiMode]
  );

  const handleAiModeChange = useCallback(
    (nextMode: AiExecutionMode) => {
      const cleaned: AiExecutionMode =
        nextMode === 'pro' || nextMode === 'offline' || nextMode === 'resilient'
          ? nextMode
          : 'normal';
      setSelectedAiModeHeader(cleaned);
      try {
        localStorage.setItem('klipcut_ai_mode', cleaned);
      } catch {
        // ignore storage errors
      }
      setSettings((prev) => {
        const updated = { ...prev, aiMode: cleaned };
        if (authUser) {
          queueUserDataSync({ settings: updated });
        }
        return updated;
      });
      setErrorMessage(null);
      apiFetch('/api/ai/mode', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ mode: cleaned }),
      })
        .then((r) =>
          safeParseJson<{
            activeBestModel?: string | null;
            hasGeminiKey?: boolean;
            hasOpenAiKey?: boolean;
            hasGroqKey?: boolean;
            models?: AiModelOption[];
          }>(r)
        )
        .then((data) => {
          if (Array.isArray(data.models) && data.models.length > 0) {
            setAiModels(data.models);
          }
          setAiProviderStatus((prev) => ({
            ...prev,
            hasGeminiKey: Boolean(data.hasGeminiKey ?? prev.hasGeminiKey),
            hasOpenAiKey: Boolean(data.hasOpenAiKey ?? prev.hasOpenAiKey),
            hasGroqKey: Boolean(data.hasGroqKey ?? prev.hasGroqKey),
            activeBestModel: data.activeBestModel ?? null,
          }));
        })
        .catch(() => undefined);
    },
    [authUser, queueUserDataSync]
  );

  const handleAiModelChange = useCallback(
    (nextModel: string) => {
      const cleaned = (nextModel || 'auto').trim() || 'auto';
      setSelectedAiModelHeader(cleaned);
      try {
        localStorage.setItem('klipcut_ai_model', cleaned);
      } catch {
        // ignore storage errors
      }
      setSettings((prev) => {
        const updated = { ...prev, aiModel: cleaned };
        if (authUser) {
          queueUserDataSync({ settings: updated });
        }
        return updated;
      });
      apiFetch('/api/ai/model', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ model: cleaned, mode: settings.aiMode || 'normal' }),
      })
        .then(() => refreshAiModelsCatalog(settings.aiMode || 'normal'))
        .catch(() => undefined);
    },
    [authUser, queueUserDataSync, refreshAiModelsCatalog, settings.aiMode]
  );

  const handleAutoAnalyzeChange = useCallback(
    (next: boolean) => {
      setAutoAnalyze(next);
      if (authUser) {
        queueUserDataSync({ autoAnalyze: next });
      }
    },
    [authUser, queueUserDataSync]
  );

  const handleSelectUploadPresetId = useCallback(
    (presetId: string) => {
      setSelectedUploadPresetId(presetId);
      saveSelectedUploadPresetId(presetId, authUser?.id);
      if (authUser) {
        queueUserDataSync({ selectedUploadPresetId: presetId });
      }
    },
    [authUser, queueUserDataSync]
  );

  const refreshWorkspaceVideosAndExports = useCallback(async () => {
    try {
      const [vidRes, expRes] = await Promise.all([
        apiFetch('/api/videos').then((r) => safeParseJson<{ projects?: VideoProject[] }>(r)),
        apiFetch('/api/exports').then((r) => safeParseJson<{ exports?: ExportRecord[] }>(r)),
      ]);
      if (Array.isArray(vidRes.projects)) {
        setProjects(vidRes.projects);
        setActiveProjectId((prevId) => {
          if (prevId && vidRes.projects!.some((p) => p.id === prevId)) return prevId;
          const first = vidRes.projects![0] || null;
          setSelectedClipId(first?.clips?.[0]?.id || null);
          return first ? first.id : null;
        });
      }
      if (Array.isArray(expRes.exports)) {
        setExportsList(expRes.exports);
      }
    } catch {
      // Ignore refresh errors
    }
  }, []);

  useEffect(() => {
    const localGuestAtBoot = loadLocalPresets(null);
    Promise.all([
      apiFetch('/api/auth/me')
        .then((r) => safeParseJson<{ user?: AuthUser | null; mediaToken?: string | null }>(r))
        .catch(() => ({ user: null, mediaToken: null })),
      apiFetch('/api/videos').then((r) => safeParseJson<{ projects?: VideoProject[] }>(r)),
      apiFetch('/api/exports').then((r) => safeParseJson<{ exports?: ExportRecord[] }>(r)),
      apiFetch('/api/presets')
        .then((r) => safeParseJson<{ presets?: SavedClipPreset[] }>(r))
        .catch(() => ({ presets: [] as SavedClipPreset[] })),
      apiFetch('/api/ai/models')
        .then((r) =>
          safeParseJson<{
            selectedModel?: string;
            hasGeminiKey?: boolean;
            hasOpenAiKey?: boolean;
            hasGroqKey?: boolean;
            models?: AiModelOption[];
          }>(r)
        )
        .catch(() => null),
    ])
      .then(async ([authRes, vidRes, expRes, presetRes, modelRes]) => {
        if (modelRes) {
          const modelData = modelRes as {
            selectedMode?: AiExecutionMode;
            selectedModel?: string;
            activeBestModel?: string | null;
            hasGeminiKey?: boolean;
            hasOpenAiKey?: boolean;
            hasGroqKey?: boolean;
            models?: AiModelOption[];
          };
          if (Array.isArray(modelData.models) && modelData.models.length > 0) {
            setAiModels(modelData.models);
          }
          setAiProviderStatus({
            hasGeminiKey: Boolean(modelData.hasGeminiKey),
            hasOpenAiKey: Boolean(modelData.hasOpenAiKey),
            hasGroqKey: Boolean(modelData.hasGroqKey),
            activeBestModel: modelData.activeBestModel ?? null,
          });
          if (modelData.selectedModel) {
            let localPref: string | null = null;
            let localModePref: AiExecutionMode | null = null;
            try {
              const rawPref = localStorage.getItem('klipcut_ai_model');
              localPref = rawPref && !rawPref.startsWith('openrouter:') ? rawPref : null;
              const rawMode = localStorage.getItem('klipcut_ai_mode');
              if (rawMode === 'pro' || rawMode === 'offline' || rawMode === 'resilient' || rawMode === 'normal') {
                localModePref = rawMode;
              }
            } catch {
              localPref = null;
              localModePref = null;
            }
            const resolved = localPref || modelData.selectedModel;
            const resolvedMode = localModePref || modelData.selectedMode || 'normal';
            setSelectedAiModelHeader(resolved);
            setSelectedAiModeHeader(resolvedMode);
            setSettings((prev) => ({ ...prev, aiModel: resolved, aiMode: resolvedMode }));
          }
        }
        if (authRes && 'mediaToken' in authRes) {
          setMediaToken(authRes.mediaToken || null);
        }
        if (Array.isArray(vidRes.projects)) {
          setProjects(vidRes.projects);
          if (vidRes.projects.length > 0) {
            setActiveProjectId(vidRes.projects[0].id);
            if (vidRes.projects[0].clips?.length > 0) {
              setSelectedClipId(vidRes.projects[0].clips[0].id);
            }
          }
        }
        if (Array.isArray(expRes.exports)) {
          setExportsList(expRes.exports);
        }

        const signedInUser = authRes?.user || null;
        if (signedInUser) {
          setAuthUser(signedInUser);
          skipNextUserDataSyncRef.current = true;
          try {
            const userDataRes = await apiFetch('/api/user/data').then((r) =>
              safeParseJson<{ data?: UserSavedData }>(r)
            );
            const serverUserPresets = Array.isArray(userDataRes.data?.presets)
              ? userDataRes.data!.presets
              : [];
            const localUserPresets = loadLocalPresets(signedInUser.id);
            const mergedUser = mergePresetLists(serverUserPresets, localUserPresets);
            setSavedPresets(mergedUser);
            saveLocalPresets(mergedUser, signedInUser.id);
            if (userDataRes.data?.settings) {
              const rawUserModel = userDataRes.data.settings.aiModel;
              const userModel =
                rawUserModel && !rawUserModel.startsWith('openrouter:') ? rawUserModel : 'auto';
              const userMode: AiExecutionMode =
                userDataRes.data.settings.aiMode === 'pro' ||
                userDataRes.data.settings.aiMode === 'offline' ||
                userDataRes.data.settings.aiMode === 'resilient'
                  ? userDataRes.data.settings.aiMode
                  : 'normal';
              setSelectedAiModelHeader(userModel);
              setSelectedAiModeHeader(userMode);
              setSettings({
                ...userDataRes.data.settings,
                aiMode: userMode,
                aiModel: userModel,
                maxDuration: userDataRes.data.settings.maxDuration ?? 0,
              });
            }
            if (typeof userDataRes.data?.autoAnalyze === 'boolean') {
              setAutoAnalyze(userDataRes.data.autoAnalyze);
            }
            if (typeof userDataRes.data?.selectedUploadPresetId === 'string') {
              setSelectedUploadPresetId(userDataRes.data.selectedUploadPresetId);
              saveSelectedUploadPresetId(userDataRes.data.selectedUploadPresetId, signedInUser.id);
            } else {
              setSelectedUploadPresetId(loadSelectedUploadPresetId(signedInUser.id));
            }
          } catch {
            const localUserPresets = loadLocalPresets(signedInUser.id);
            setSavedPresets(localUserPresets);
          } finally {
            skipNextUserDataSyncRef.current = false;
          }
          return;
        }

        const serverPresets = Array.isArray(presetRes.presets) ? presetRes.presets : [];
        const merged = mergePresetLists(serverPresets, localGuestAtBoot);
        setSavedPresets(merged);
        saveLocalPresets(merged, null);

        // Re-sync any browser-cached guest presets if server storage was reset
        const serverIds = new Set(serverPresets.map((p) => p.id));
        for (const localPreset of localGuestAtBoot) {
          if (!serverIds.has(localPreset.id)) {
            apiFetch('/api/presets', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify(localPreset),
            }).catch(() => undefined);
          }
        }
      })
      .catch(() => {
        // Ignore initial fetch errors cleanly
      });
  }, []);

  const handleAuthSuccess = useCallback(
    async (user: AuthUser, token: string, data: UserSavedData, mediaToken?: string) => {
      setAuthToken(token);
      setMediaToken(mediaToken || null);
      setAuthUser(user);

      // Merge any current guest presets into the signed-in account cleanly
      const serverPresets = Array.isArray(data.presets) ? data.presets : [];
      const localUserPresets = loadLocalPresets(user.id);
      const merged = mergePresetLists(serverPresets, [...savedPresets, ...localUserPresets]);
      setSavedPresets(merged);
      saveLocalPresets(merged, user.id);

      const nextSettings = data.settings || settings;
      const nextAutoAnalyze =
        typeof data.autoAnalyze === 'boolean' ? data.autoAnalyze : autoAnalyze;
      const nextUploadPresetId =
        typeof data.selectedUploadPresetId === 'string'
          ? data.selectedUploadPresetId
          : selectedUploadPresetId;

      if (data.settings) {
        setSettings({
          ...data.settings,
          maxDuration: data.settings.maxDuration ?? 0,
        });
      }
      if (typeof data.autoAnalyze === 'boolean') setAutoAnalyze(data.autoAnalyze);
      setSelectedUploadPresetId(nextUploadPresetId);
      saveSelectedUploadPresetId(nextUploadPresetId, user.id);

      if (merged.length > serverPresets.length || !data.settings) {
        apiFetch('/api/user/data', {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            presets: merged,
            settings: nextSettings,
            autoAnalyze: nextAutoAnalyze,
            selectedUploadPresetId: nextUploadPresetId,
          }),
        }).catch(() => undefined);
      }

      await refreshWorkspaceVideosAndExports();
    },
    [savedPresets, settings, autoAnalyze, selectedUploadPresetId, refreshWorkspaceVideosAndExports]
  );

  const handleSignOut = useCallback(async () => {
    try {
      await apiFetch('/api/auth/logout', { method: 'POST' });
    } catch {
      // Ignore logout network issues
    }
    setAuthToken(null);
    setMediaToken(null);
    setAuthUser(null);
    const guestPresets = loadLocalPresets(null);
    setSavedPresets(guestPresets);
    setSelectedUploadPresetId(loadSelectedUploadPresetId(null));
    await refreshWorkspaceVideosAndExports();
  }, [refreshWorkspaceVideosAndExports]);

  const runAnalysis = useCallback(
    async (projectId: string, customSettings?: AnalysisSettings) => {
      const cfg = customSettings || settings;
      setAnalyzingStage('Starting AI viral clip analysis...');
      setErrorMessage(null);
      try {
        const startRes = await apiFetch(`/api/videos/${projectId}/analyze`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(cfg),
        });
        const startData = await safeParseJson<{ error?: string; stage?: string }>(startRes);
        if (!startRes.ok) {
          throw new Error(startData.error || 'Video analysis failed to start.');
        }
        if (startData.stage) setAnalyzingStage(startData.stage);

        // Poll status until complete (avoids reverse-proxy 504 timeouts on long videos)
        let updatedProject: VideoProject | null = null;
        while (!updatedProject) {
          await new Promise((r) => setTimeout(r, 1200));
          const statusRes = await apiFetch(`/api/videos/${projectId}/analyze/status`);
          const statusData = await safeParseJson<{
            status: 'running' | 'done' | 'error' | 'idle';
            stage?: string;
            error?: string;
            project?: VideoProject;
          }>(statusRes);

          if (!statusRes.ok) {
            throw new Error(statusData.error || 'Failed to check analysis status.');
          }
          if (statusData.stage) {
            setAnalyzingStage(statusData.stage);
          }
          if (statusData.status === 'error') {
            throw new Error(statusData.error || 'AI video analysis failed.');
          }
          if (statusData.status === 'done' && statusData.project) {
            updatedProject = statusData.project;
          }
        }

        const activePreset = savedPresets.find((p) => p.id === selectedUploadPresetId);
        if (activePreset && updatedProject.clips.length > 0) {
          const styledClips = updatedProject.clips.map((c) =>
            applyPresetSettingsToClip(c, activePreset.settings)
          );
          const nextMode: VideoMode =
            activePreset.settings.cropMode === 'split'
              ? 'streamer'
              : activePreset.settings.videoMode || updatedProject.videoMode || 'standard';
          updatedProject = {
            ...updatedProject,
            videoMode: nextMode,
            clips: styledClips,
          };
          apiFetch(`/api/videos/${updatedProject.id}/clips`, {
            method: 'PUT',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ clips: styledClips }),
          }).catch(() => undefined);
          apiFetch(`/api/videos/${updatedProject.id}/mode`, {
            method: 'PATCH',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ videoMode: nextMode }),
          }).catch(() => undefined);
        }

        setProjects((prev) =>
          prev.map((p) => (p.id === updatedProject!.id ? updatedProject! : p))
        );
        setActiveProjectId(updatedProject.id);
        if (updatedProject.clips.length > 0) {
          setSelectedClipId(updatedProject.clips[0].id);
          setCurrentTime(updatedProject.clips[0].startTime);
        }
        setActiveTab('studio');
        refreshAiModelsCatalog(cfg.aiMode || 'normal');
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Failed to analyze video.';
        setErrorMessage(msg);
        refreshAiModelsCatalog(cfg.aiMode || 'normal');
      } finally {
        setAnalyzingStage(null);
      }
    },
    [settings, savedPresets, selectedUploadPresetId, refreshAiModelsCatalog]
  );

  const handleUploadFile = async (
    file: File,
    opts?: { allowAudio?: boolean; stayInPodcastStudio?: boolean }
  ): Promise<VideoProject | null> => {
    setErrorMessage(null);
    setUploadProgress({
      active: true,
      percent: 0,
      loadedBytes: 0,
      totalBytes: file.size,
      fileName: file.name,
      speedBps: 0,
    });

    try {
      const CHUNK_SIZE = 3 * 1024 * 1024; // 3 MB chunks keep request count low while staying under 4.5MB proxy caps
      const initRes = await apiFetch('/api/videos/upload/init', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          filename: file.name,
          mimeType: file.type || (opts?.allowAudio ? 'audio/mpeg' : 'video/mp4'),
          sizeBytes: file.size,
          chunkSize: CHUNK_SIZE,
          allowAudio: Boolean(opts?.allowAudio),
        }),
      });
      const initData = await safeParseJson<{ uploadId?: string; chunkSize?: number; error?: string }>(
        initRes
      );
      if (!initRes.ok || !initData.uploadId) {
        throw new Error(initData.error || 'Could not initialize upload.');
      }

      const uploadId = initData.uploadId;
      const effectiveChunkSize = initData.chunkSize || CHUNK_SIZE;
      const totalChunks = Math.max(1, Math.ceil(file.size / effectiveChunkSize));
      const chunkLoaded = new Float64Array(totalChunks);
      const startedAt = performance.now();
      let lastUiEmit = 0;

      const emitProgress = (force = false) => {
        const now = performance.now();
        if (!force && now - lastUiEmit < 90) return;
        lastUiEmit = now;
        let totalLoaded = 0;
        for (let k = 0; k < totalChunks; k++) {
          totalLoaded += chunkLoaded[k];
        }
        totalLoaded = Math.min(file.size, Math.round(totalLoaded));
        const elapsedSec = (now - startedAt) / 1000;
        const speedBps = elapsedSec > 0.25 ? totalLoaded / elapsedSec : 0;
        const percent = Math.min(99, Math.round((totalLoaded / Math.max(1, file.size)) * 100));
        setUploadProgress({
          active: true,
          percent,
          loadedBytes: totalLoaded,
          totalBytes: file.size,
          fileName: file.name,
          speedBps,
        });
      };

      const concurrency = Math.min(4, totalChunks);
      let nextIndex = 0;

      const worker = async () => {
        while (true) {
          const i = nextIndex++;
          if (i >= totalChunks) break;
          const start = i * effectiveChunkSize;
          const end = Math.min(file.size, start + effectiveChunkSize);
          const chunk = file.slice(start, end);

          await uploadChunkWithXhr(uploadId, i, start, chunk, (loadedInChunk) => {
            chunkLoaded[i] = Math.max(chunkLoaded[i], Math.min(chunk.size, loadedInChunk));
            emitProgress(false);
          });

          chunkLoaded[i] = chunk.size;
          emitProgress(true);
        }
      };

      await Promise.all(Array.from({ length: concurrency }, () => worker()));

      setUploadProgress({
        active: true,
        percent: 100,
        loadedBytes: file.size,
        totalBytes: file.size,
        fileName: file.name,
        speedBps: 0,
      });

      const completeRes = await apiFetch('/api/videos/upload/complete', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          uploadId,
          videoMode: settings.videoMode || 'standard',
        }),
      });
      const completeData = await safeParseJson<{ project?: VideoProject; error?: string }>(
        completeRes
      );
      if (!completeRes.ok || !completeData.project) {
        throw new Error(completeData.error || 'Failed to finalize uploaded video.');
      }

      const project = completeData.project;
      setUploadProgress(null);
      setProjects((prev) => [project, ...prev]);
      setActiveProjectId(project.id);
      if (opts?.stayInPodcastStudio) {
        setActiveTab('podcast');
        return project;
      }
      if (autoAnalyze) {
        await runAnalysis(project.id);
      } else {
        setSelectedClipId(null);
        setCurrentTime(0);
        setActiveTab('studio');
      }
      return project;
    } catch (err) {
      setUploadProgress(null);
      setErrorMessage(err instanceof Error ? err.message : 'Upload failed.');
      return null;
    }
  };

  const handleLoadSample = async () => {
    setErrorMessage(null);
    setSampleLoading(true);
    try {
      const res = await apiFetch('/api/videos/sample', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ videoMode: settings.videoMode || 'standard' }),
      });
      const data = await safeParseJson<{
        project?: VideoProject;
        fallbackUsed?: boolean;
        error?: string;
      }>(res);
      if (!res.ok || !data.project) {
        throw new Error(data.error || 'Could not generate sample video.');
      }
      let project = data.project;
      const activePreset = savedPresets.find((p) => p.id === selectedUploadPresetId);
      if (activePreset && project.clips.length > 0) {
        const styledClips = project.clips.map((c) =>
          applyPresetSettingsToClip(c, activePreset.settings)
        );
        const nextMode: VideoMode =
          activePreset.settings.cropMode === 'split'
            ? 'streamer'
            : activePreset.settings.videoMode || project.videoMode || 'standard';
        project = {
          ...project,
          videoMode: nextMode,
          clips: styledClips,
        };
        apiFetch(`/api/videos/${project.id}/clips`, {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ clips: styledClips }),
        }).catch(() => undefined);
        apiFetch(`/api/videos/${project.id}/mode`, {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ videoMode: nextMode }),
        }).catch(() => undefined);
      }
      setProjects((prev) => [project, ...prev]);
      setActiveProjectId(project.id);
      setSampleLoading(false);
      if (project.clips.length > 0) {
        setSelectedClipId(project.clips[0].id);
        setCurrentTime(project.clips[0].startTime);
        setActiveTab('studio');
      } else {
        await runAnalysis(project.id);
      }
    } catch (err) {
      setSampleLoading(false);
      setErrorMessage(err instanceof Error ? err.message : 'Could not create sample video.');
    }
  };

  const handleSelectProject = (project: VideoProject) => {
    setActiveProjectId(project.id);
    const firstClip = project.clips[0] || null;
    setSelectedClipId(firstClip ? firstClip.id : null);
    setCurrentTime(firstClip ? firstClip.startTime : 0);
    setActiveTab('studio');
  };

  const handleDeleteProject = async (projectId: string) => {
    try {
      await apiFetch(`/api/videos/${projectId}`, { method: 'DELETE' });
      setProjects((prev) => {
        const next = prev.filter((p) => p.id !== projectId);
        if (activeProjectId === projectId) {
          const fallback = next[0] || null;
          setActiveProjectId(fallback ? fallback.id : null);
          setSelectedClipId(fallback?.clips[0]?.id || null);
        }
        return next;
      });
    } catch {
      setErrorMessage('Could not delete project.');
    }
  };

  const persistClipsDebounced = (projectId: string, clips: ClipCandidate[]) => {
    if (saveTimerRef.current) window.clearTimeout(saveTimerRef.current);
    saveTimerRef.current = window.setTimeout(() => {
      apiFetch(`/api/videos/${projectId}/clips`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ clips }),
      }).catch(() => undefined);
    }, 400);
  };

  const handleUpdateClip = (clipId: string, patch: Partial<ClipCandidate>) => {
    if (!activeProject) return;
    const updatedClips = activeProject.clips.map((c) =>
      c.id === clipId ? { ...c, ...patch } : c
    );
    setProjects((prev) =>
      prev.map((p) => (p.id === activeProject.id ? { ...p, clips: updatedClips } : p))
    );
    persistClipsDebounced(activeProject.id, updatedClips);
  };

  const handleApplyWatermarkToAll = (watermark: WatermarkConfig | undefined) => {
    if (!activeProject) return;
    const updatedClips = activeProject.clips.map((c) => ({
      ...c,
      watermark: watermark ? { ...watermark } : undefined,
    }));
    setProjects((prev) =>
      prev.map((p) => (p.id === activeProject.id ? { ...p, clips: updatedClips } : p))
    );
    persistClipsDebounced(activeProject.id, updatedClips);
  };

  const handleSavePreset = async (
    name: string,
    clip: ClipCandidate,
    mode: VideoMode
  ): Promise<SavedClipPreset | null> => {
    const cleanName = name.trim().slice(0, 60);
    if (!cleanName) return null;
    const presetSettings = extractPresetSettingsFromClip(clip, mode);
    const optimistic: SavedClipPreset = {
      id: `preset_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
      name: cleanName,
      createdAt: new Date().toISOString(),
      settings: presetSettings,
    };
    setSavedPresets((prev) => {
      const next = [optimistic, ...prev].slice(0, 50);
      saveLocalPresets(next);
      return next;
    });
    try {
      const res = await apiFetch('/api/presets', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(optimistic),
      });
      const data = await safeParseJson<{ preset?: SavedClipPreset; presets?: SavedClipPreset[] }>(res);
      if (res.ok && Array.isArray(data.presets)) {
        setSavedPresets(data.presets);
        saveLocalPresets(data.presets, authUser?.id);
        return data.preset || optimistic;
      }
    } catch {
      // Keep local preset even if server save fails offline
    }
    return optimistic;
  };

  const handleApplyPresetToClip = (clipId: string, preset: SavedClipPreset) => {
    if (!activeProject) return;
    const updatedClips = activeProject.clips.map((c) =>
      c.id === clipId ? applyPresetSettingsToClip(c, preset.settings) : c
    );
    const targetMode: VideoMode =
      preset.settings.cropMode === 'split'
        ? 'streamer'
        : preset.settings.videoMode || activeProject.videoMode || 'standard';
    setProjects((prev) =>
      prev.map((p) =>
        p.id === activeProject.id ? { ...p, videoMode: targetMode, clips: updatedClips } : p
      )
    );
    persistClipsDebounced(activeProject.id, updatedClips);
    if (targetMode !== (activeProject.videoMode || 'standard')) {
      apiFetch(`/api/videos/${activeProject.id}/mode`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ videoMode: targetMode }),
      }).catch(() => undefined);
    }
  };

  const handleApplyPresetToAllClips = (preset: SavedClipPreset) => {
    if (!activeProject) return;
    const updatedClips = activeProject.clips.map((c) =>
      applyPresetSettingsToClip(c, preset.settings)
    );
    const targetMode: VideoMode =
      preset.settings.cropMode === 'split'
        ? 'streamer'
        : preset.settings.videoMode || activeProject.videoMode || 'standard';
    setProjects((prev) =>
      prev.map((p) =>
        p.id === activeProject.id ? { ...p, videoMode: targetMode, clips: updatedClips } : p
      )
    );
    persistClipsDebounced(activeProject.id, updatedClips);
    if (targetMode !== (activeProject.videoMode || 'standard')) {
      apiFetch(`/api/videos/${activeProject.id}/mode`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ videoMode: targetMode }),
      }).catch(() => undefined);
    }
  };

  const handleDeletePreset = async (presetId: string) => {
    setSavedPresets((prev) => {
      const next = prev.filter((p) => p.id !== presetId);
      saveLocalPresets(next, authUser?.id);
      return next;
    });
    if (selectedUploadPresetId === presetId) {
      handleSelectUploadPresetId('');
    }
    try {
      await apiFetch(`/api/presets/${encodeURIComponent(presetId)}`, {
        method: 'DELETE',
      });
    } catch {
      // Ignore offline delete errors
    }
  };

  const handleSwitchVideoMode = async (mode: VideoMode) => {
    if (!activeProject) return;
    setProjects((prev) =>
      prev.map((p) => (p.id === activeProject.id ? { ...p, videoMode: mode } : p))
    );
    try {
      await apiFetch(`/api/videos/${activeProject.id}/mode`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ videoMode: mode }),
      });
    } catch {
      // ignore offline sync error
    }
  };

  const handleCreateCustomClip = (startTime: number, endTime: number, titleHint?: string) => {
    if (!activeProject) return;
    const safeStart = Math.max(0, Math.min(startTime, Math.max(0, activeProject.duration - 2)));
    const safeEnd = Math.min(activeProject.duration, Math.max(safeStart + 2, endTime));
    const isGamingHookMode = activeProject.videoMode === 'gaming-hook';
    const autoApplyAi = !isGamingHookMode && settings.autoApplyAiEdits !== false;
    const autoSfxOn = autoApplyAi && settings.autoSfx !== false;
    const selectedPreset = savedPresets.find((p) => p.id === selectedUploadPresetId);
    const baseClip: ClipCandidate = {
      id: `clip_custom_${Date.now().toString(36)}`,
      title: titleHint ? titleHint : `Custom Clip (${Math.round(safeEnd - safeStart)}s)`,
      hook: 'Custom user selection',
      viralityScore: 80,
      scoreBreakdown: { hook: 80, flow: 80, value: 80, trend: 80 },
      category: 'Custom',
      startTime: Number(safeStart.toFixed(2)),
      endTime: Number(safeEnd.toFixed(2)),
      reason: 'Manually selected clip boundaries from timeline.',
      focusX: 0.5,
      aspectRatio: settings.aspectRatio,
      cropMode: 'fill',
      colorGrade: autoApplyAi ? 'viral-hdr' : 'none',
      sharpness: autoApplyAi ? 35 : 0,
      ccBrightness: 0,
      ccContrast: 0,
      ccSaturation: 0,
      beatPulse: autoApplyAi,
      impactShake: false,
      impactFlash: false,
      endingEffect: 'none',
      captionStyle: autoApplyAi ? 'hormozi' : 'none',
      captionAnimation: isGamingHookMode ? 'none' : 'word-pop',
      captionMode: 'phrase',
      captionOffset: 0,
      captionPosition: 'bottom',
      captionSize: 'md',
      onScreenTextEnabled: autoApplyAi,
      onScreenTextStyle: 'white-box',
      onScreenTextAnimation: 'none',
      onScreenTextPosition: 'top',
      onScreenTextX: 50,
      onScreenTextY: 12,
      onScreenTexts: [],
      gamingHookBanner: isGamingHookMode
        ? { ...DEFAULT_GAMING_HOOK_BANNER, enabled: true }
        : undefined,
      sfxEnabled: autoSfxOn,
      sfxCues: [],
      captions: [],
      isCustom: true,
    };
    const newClip: ClipCandidate = selectedPreset
      ? applyPresetSettingsToClip(baseClip, selectedPreset.settings)
      : baseClip;

    const updatedClips = [newClip, ...activeProject.clips];
    setProjects((prev) =>
      prev.map((p) => (p.id === activeProject.id ? { ...p, clips: updatedClips } : p))
    );
    setSelectedClipId(newClip.id);
    setCurrentTime(newClip.startTime);
    setSeekRequest({ time: newClip.startTime, seq: Date.now() });
    setActiveTab('studio');
    persistClipsDebounced(activeProject.id, updatedClips);

    if (autoSfxOn) {
      handleRegenerateAllAi(newClip);
    } else if (autoApplyAi) {
      handleSyncCaptions(newClip);
      handleGenerateOnScreenText(newClip, 'hook', '');
    } else if (!isGamingHookMode) {
      handleSyncCaptions(newClip);
    }
  };

  const handleDeleteClip = (clipId: string) => {
    if (!activeProject) return;
    const updatedClips = activeProject.clips.filter((c) => c.id !== clipId);
    setProjects((prev) =>
      prev.map((p) => (p.id === activeProject.id ? { ...p, clips: updatedClips } : p))
    );
    if (selectedClipId === clipId) {
      setSelectedClipId(updatedClips[0]?.id || null);
    }
    persistClipsDebounced(activeProject.id, updatedClips);
  };

  const handleDuplicateClip = (clip: ClipCandidate) => {
    if (!activeProject) return;
    const copy: ClipCandidate = {
      ...clip,
      id: `clip_copy_${Date.now().toString(36)}`,
      title: `${clip.title} (Copy)`,
      splitTopCrop: clip.splitTopCrop ? { ...clip.splitTopCrop } : undefined,
      splitBottomCrop: clip.splitBottomCrop ? { ...clip.splitBottomCrop } : undefined,
      captions: clip.captions.map((b, idx) => ({
        ...b,
        id: `cap_cp_${Date.now().toString(36)}_${idx}`,
      })),
      onScreenTexts: (clip.onScreenTexts || []).map((t, idx) => ({
        ...t,
        id: `ost_cp_${Date.now().toString(36)}_${idx}`,
      })),
      isCustom: true,
    };
    const updatedClips = [copy, ...activeProject.clips];
    setProjects((prev) =>
      prev.map((p) => (p.id === activeProject.id ? { ...p, clips: updatedClips } : p))
    );
    setSelectedClipId(copy.id);
    setCurrentTime(copy.startTime);
    setSeekRequest({ time: copy.startTime, seq: Date.now() });
    persistClipsDebounced(activeProject.id, updatedClips);
  };

  const handleSyncCaptions = async (clip: ClipCandidate, language?: SubtitleLanguage) => {
    if (!activeProject) return;
    setErrorMessage(null);
    const chosenLang = language || clip.subtitleLanguage || 'auto';
    try {
      const res = await apiFetch(
        `/api/videos/${activeProject.id}/clips/${clip.id}/captions`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            startTime: clip.startTime,
            endTime: clip.endTime,
            title: clip.title,
            language: chosenLang,
            contextHint: activeProject.analysisSettings?.focusTopic || '',
          }),
        }
      );
      const data = await safeParseJson<{
        captions?: ClipCandidate['captions'];
        language?: SubtitleLanguage;
        error?: string;
      }>(res);
      if (!res.ok) throw new Error(data.error || 'Caption sync failed.');
      handleUpdateClip(clip.id, {
        captions: data.captions || [],
        subtitleLanguage: data.language || chosenLang,
        captionStyle:
          clip.captionStyle === 'none'
            ? clip.cropMode === 'split'
              ? 'reaction-pop'
              : 'hormozi'
            : clip.captionStyle,
      });
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : 'Caption sync failed.');
    }
  };

  const handleAutoSubtitleAll = async (language: SubtitleLanguage = 'auto', forceAll = false) => {
    if (!activeProject) return;
    setErrorMessage(null);
    try {
      const res = await apiFetch(`/api/videos/${activeProject.id}/auto-subtitles`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ language, forceAll }),
      });
      const data = await safeParseJson<{
        project?: VideoProject;
        updatedCount?: number;
        error?: string;
      }>(res);
      if (!res.ok || !data.project) {
        throw new Error(data.error || 'Auto-subtitling failed.');
      }
      setProjects((prev) =>
        prev.map((p) => (p.id === data.project!.id ? data.project! : p))
      );
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : 'Auto-subtitling failed.');
    }
  };

  const handleGenerateOnScreenText = async (
    clip: ClipCandidate,
    mode: OnScreenTextAiMode,
    customPrompt: string
  ) => {
    if (!activeProject) return;
    setErrorMessage(null);
    try {
      const res = await apiFetch(
        `/api/videos/${activeProject.id}/clips/${clip.id}/onscreen-text`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            startTime: clip.startTime,
            endTime: clip.endTime,
            title: clip.title,
            hook: clip.hook,
            mode,
            customPrompt,
            captions: clip.captions,
          }),
        }
      );
      const data = await safeParseJson<{
        onScreenTexts?: ClipCandidate['onScreenTexts'];
        error?: string;
      }>(res);
      if (!res.ok) throw new Error(data.error || 'Failed to generate on-screen text.');
      handleUpdateClip(clip.id, {
        onScreenTextEnabled: true,
        onScreenTextStyle: clip.onScreenTextStyle || 'white-box',
        onScreenTextAnimation: clip.onScreenTextAnimation || 'none',
        onScreenTextPosition: clip.onScreenTextPosition || 'top',
        onScreenTexts: data.onScreenTexts || [],
      });
    } catch (err) {
      setErrorMessage(
        err instanceof Error ? err.message : 'Failed to generate on-screen text.'
      );
    }
  };

  const handleAutoSfx = async (clip: ClipCandidate, intensity: SfxIntensity = 'balanced') => {
    if (!activeProject) return;
    setErrorMessage(null);
    try {
      const res = await apiFetch(
        `/api/videos/${activeProject.id}/clips/${clip.id}/auto-sfx`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            startTime: clip.startTime,
            endTime: clip.endTime,
            title: clip.title,
            hook: clip.hook,
            endingEffect: clip.endingEffect || 'none',
            beatPulse: Boolean(clip.beatPulse),
            impactShake: Boolean(clip.impactShake),
            intensity,
            captions: clip.captions,
          }),
        }
      );
      const data = await safeParseJson<{
        sfxCues?: ClipCandidate['sfxCues'];
        sfxEnabled?: boolean;
        error?: string;
      }>(res);
      if (!res.ok) throw new Error(data.error || 'Failed to generate AI Auto SFX.');
      handleUpdateClip(clip.id, {
        sfxEnabled: true,
        sfxCues: data.sfxCues || [],
      });
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : 'Failed to generate AI Auto SFX.');
    }
  };

  const handleRegenerateAllAi = async (
    clip: ClipCandidate,
    opts?: { language?: SubtitleLanguage; intensity?: SfxIntensity }
  ) => {
    if (!activeProject) return;
    setErrorMessage(null);
    const chosenLang = opts?.language || clip.subtitleLanguage || 'auto';
    const chosenIntensity = opts?.intensity || 'balanced';
    try {
      const res = await apiFetch(
        `/api/videos/${activeProject.id}/clips/${clip.id}/regenerate-all-ai`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            startTime: clip.startTime,
            endTime: clip.endTime,
            title: clip.title,
            hook: clip.hook,
            language: chosenLang,
            intensity: chosenIntensity,
            endingEffect: clip.endingEffect || 'none',
            beatPulse: Boolean(clip.beatPulse),
            impactShake: Boolean(clip.impactShake),
          }),
        }
      );
      const data = await safeParseJson<{
        captions?: ClipCandidate['captions'];
        subtitleLanguage?: SubtitleLanguage;
        captionStyle?: ClipCandidate['captionStyle'];
        onScreenTextEnabled?: boolean;
        onScreenTexts?: ClipCandidate['onScreenTexts'];
        sfxEnabled?: boolean;
        sfxCues?: ClipCandidate['sfxCues'];
        error?: string;
      }>(res);
      if (!res.ok) throw new Error(data.error || 'Failed to regenerate AI edits.');
      handleUpdateClip(clip.id, {
        captions: data.captions || [],
        subtitleLanguage: data.subtitleLanguage || chosenLang,
        captionStyle:
          data.captionStyle ||
          (clip.captionStyle === 'none'
            ? clip.cropMode === 'split'
              ? 'reaction-pop'
              : 'hormozi'
            : clip.captionStyle),
        onScreenTextEnabled: data.onScreenTextEnabled ?? true,
        onScreenTextStyle: clip.onScreenTextStyle || 'white-box',
        onScreenTextAnimation: clip.onScreenTextAnimation || 'none',
        onScreenTextPosition: clip.onScreenTextPosition || 'top',
        onScreenTexts: data.onScreenTexts || [],
        sfxEnabled: data.sfxEnabled ?? true,
        sfxCues: data.sfxCues || [],
      });
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : 'Failed to regenerate AI edits.');
    }
  };

  const handleAiTrimClip = async (
    clip: ClipCandidate
  ): Promise<{ startTime: number; endTime: number; reason: string } | null> => {
    if (!activeProject) return null;
    setErrorMessage(null);
    try {
      const res = await apiFetch(
        `/api/videos/${activeProject.id}/clips/${clip.id}/ai-trim`,
        {
          method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          startTime: clip.startTime,
          endTime: clip.endTime,
          captions: clip.captions,
        }),
      });
      const data = await safeParseJson<{
        startTime?: number;
        endTime?: number;
        reason?: string;
        error?: string;
      }>(res);
      if (!res.ok || typeof data.startTime !== 'number' || typeof data.endTime !== 'number') {
        throw new Error(data.error || 'AI Smart Trim failed.');
      }
      handleUpdateClip(clip.id, {
        startTime: data.startTime,
        endTime: data.endTime,
      });
      setSeekRequest({ time: data.startTime, seq: Date.now() });
      return {
        startTime: data.startTime,
        endTime: data.endTime,
        reason: data.reason || 'Trimmed silence around clip edges.',
      };
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : 'AI Smart Trim failed.');
      return null;
    }
  };

  const handleAiRewriteClip = async (
    clip: ClipCandidate,
    tone: AiRewriteTone
  ): Promise<AiRewriteOption[]> => {
    if (!activeProject) return [];
    setErrorMessage(null);
    try {
      const res = await apiFetch(
        `/api/videos/${activeProject.id}/clips/${clip.id}/ai-rewrite`,
        {
          method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          title: clip.title,
          hook: clip.hook,
          tone,
          captions: clip.captions,
        }),
      });
      const data = await safeParseJson<{ options?: AiRewriteOption[]; error?: string }>(res);
      if (!res.ok) throw new Error(data.error || 'AI rewrite failed.');
      return Array.isArray(data.options) ? data.options : [];
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : 'AI rewrite failed.');
      return [];
    }
  };

  const handleAiEditClip = async (
    clip: ClipCandidate,
    mode: 'polish' | 'custom',
    instruction?: string
  ): Promise<string | null> => {
    if (!activeProject) return null;
    setErrorMessage(null);
    try {
      const res = await apiFetch(
        `/api/videos/${activeProject.id}/clips/${clip.id}/ai-edit`,
        {
          method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ mode, instruction, clip }),
      });
      const data = await safeParseJson<{
        summary?: string;
        patch?: Partial<ClipCandidate>;
        error?: string;
      }>(res);
      if (!res.ok) throw new Error(data.error || 'AI clip edit failed.');
      if (data.patch && Object.keys(data.patch).length > 0) {
        handleUpdateClip(clip.id, data.patch);
        if (typeof data.patch.startTime === 'number') {
          setSeekRequest({ time: data.patch.startTime, seq: Date.now() });
        }
      }
      return data.summary || 'Applied AI edits to clip.';
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : 'AI clip edit failed.');
      return null;
    }
  };

  const handleAutoEditClip = async (
    clip: ClipCandidate,
    style: AiEditStyle
  ): Promise<{ summary: string; decisionsCount: number } | null> => {
    if (!activeProject) return null;
    setErrorMessage(null);
    try {
      const res = await apiFetch(
        `/api/videos/${activeProject.id}/clips/${clip.id}/auto-edit`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ style, clip }),
        }
      );
      const data = await safeParseJson<{
        patch?: Partial<ClipCandidate>;
        summary?: string;
        decisionsCount?: number;
        error?: string;
      }>(res);
      if (!res.ok) throw new Error(data.error || 'AI Auto-Edit failed.');
      if (data.patch && Object.keys(data.patch).length > 0) {
        handleUpdateClip(clip.id, data.patch);
      }
      setSeekRequest({ time: clip.startTime, seq: Date.now() });
      return {
        summary: data.summary || 'Generated AI Auto-Edit timeline.',
        decisionsCount: Number(data.decisionsCount || data.patch?.aiEditDecisions?.length || 0),
      };
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : 'AI Auto-Edit failed.');
      return null;
    }
  };

  const handleExportClip = async (
    clip: ClipCandidate,
    quality: ExportQuality,
    onStage?: (stage: string) => void
  ): Promise<ExportRecord | null> => {
    if (!activeProject) return null;
    setErrorMessage(null);
    onStage?.('Starting MP4 render...');
    try {
      const res = await apiFetch(`/api/videos/${activeProject.id}/export?async=1`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          clipId: clip.id,
          title: clip.title,
          startTime: clip.startTime,
          endTime: clip.endTime,
          aspectRatio: clip.aspectRatio,
          cropMode: clip.cropMode,
          focusX: clip.focusX,
          splitSource: clip.splitSource,
          splitSecondaryProjectId: clip.splitSecondaryProjectId,
          splitRatio: clip.splitRatio,
          splitDivider: clip.splitDivider,
          splitTopCrop: clip.splitTopCrop,
          splitBottomCrop: clip.splitBottomCrop,
          colorGrade: clip.colorGrade || 'none',
          sharpness: clip.sharpness ?? 0,
          ccBrightness: clip.ccBrightness ?? 0,
          ccContrast: clip.ccContrast ?? 0,
          ccSaturation: clip.ccSaturation ?? 0,
          beatPulse: Boolean(clip.beatPulse),
          impactShake: Boolean(clip.impactShake),
          impactFlash: Boolean(clip.impactFlash),
          impactFlashMode: clip.impactFlashMode || 'auto',
          endingEffect: clip.endingEffect || 'none',
          endingEmoji: clip.endingEmoji || '',
          pinnedTag: clip.pinnedTag || '',
          watermark: clip.watermark,
          captionStyle: clip.captionStyle,
          captionAnimation: clip.captionAnimation || 'word-pop',
          neonOutlineConfig: clip.neonOutlineConfig,
          cinematicGlowConfig: clip.cinematicGlowConfig,
          captionMode: clip.captionMode || 'phrase',
          captionOffset: clip.captionOffset || 0,
          captionPosition: clip.captionPosition,
          captionSize: clip.captionSize,
          onScreenTextEnabled: Boolean(clip.onScreenTextEnabled),
          onScreenTextStyle: clip.onScreenTextStyle || 'white-box',
          onScreenTextAnimation: clip.onScreenTextAnimation || 'none',
          onScreenTextPosition: clip.onScreenTextPosition || 'top',
          onScreenTextX: typeof clip.onScreenTextX === 'number' ? clip.onScreenTextX : undefined,
          onScreenTextY: typeof clip.onScreenTextY === 'number' ? clip.onScreenTextY : undefined,
          onScreenTexts: clip.onScreenTexts || [],
          gamingHookBanner: clip.gamingHookBanner,
          sfxEnabled: Boolean(clip.sfxEnabled),
          sfxVolume: typeof clip.sfxVolume === 'number' ? clip.sfxVolume : 1,
          sfxCues: clip.sfxCues || [],
          aiEditDecisions: clip.aiEditDecisions || [],
          quality,
          captions: clip.captions,
        }),
      });
      const startData = await safeParseJson<{
        jobId?: string;
        stage?: string;
        export?: ExportRecord;
        error?: string;
      }>(res);
      if (!res.ok) throw new Error(startData.error || 'Export failed.');

      let record: ExportRecord | null = startData.export || null;
      if (!record && startData.jobId) {
        if (startData.stage) onStage?.(startData.stage);
        while (!record) {
          await new Promise((r) => setTimeout(r, 1000));
          const stRes = await apiFetch(
            `/api/videos/${activeProject.id}/export/${startData.jobId}/status`
          );
          const stData = await safeParseJson<{
            status: 'running' | 'done' | 'error';
            stage?: string;
            export?: ExportRecord;
            error?: string;
          }>(stRes);
          if (!stRes.ok) {
            throw new Error(stData.error || 'Failed to check export status.');
          }
          if (stData.stage) onStage?.(stData.stage);
          if (stData.status === 'error') {
            throw new Error(stData.error || 'Failed to render MP4 clip.');
          }
          if (stData.status === 'done' && stData.export) {
            record = stData.export;
          }
        }
      }

      if (!record) throw new Error('Export did not return a video file.');
      setExportsList((prev) => [record!, ...prev]);
      return record;
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : 'Export failed.');
      throw err;
    }
  };

  const handleBatchExportTop = async (clips: ClipCandidate[], quality: ExportQuality) => {
    for (const clip of clips) {
      await handleExportClip(clip, quality).catch(() => null);
    }
  };

  const handleDeleteExport = async (exportId: string) => {
    try {
      await apiFetch(`/api/exports/${exportId}`, { method: 'DELETE' });
      setExportsList((prev) => prev.filter((e) => e.id !== exportId));
    } catch {
      setErrorMessage('Could not delete export.');
    }
  };

  const handleReanalyze = async () => {
    if (!activeProject || reanalyzing) return;
    setReanalyzing(true);
    try {
      await runAnalysis(activeProject.id);
    } finally {
      setReanalyzing(false);
    }
  };

  return (
    <div className="min-h-screen bg-zinc-50 text-zinc-950 flex flex-col">
      <TopBar
        activeTab={activeTab}
        onTabChange={setActiveTab}
        hasActiveProject={Boolean(activeProject)}
        exportCount={exportsList.length}
        clipCount={activeProject?.clips.length ?? 0}
        onUploadClick={() => {
          setActiveTab('library');
          window.setTimeout(() => fileInputRef.current?.click(), 50);
        }}
        user={authUser}
        onOpenAuth={() => setAuthModalOpen(true)}
        onSignOut={handleSignOut}
      />

      {errorMessage && activeTab !== 'library' && (
        <div
          role="alert"
          className="bg-red-50 border-b border-red-200 px-6 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs text-red-800"
        >
          <span>{errorMessage}</span>
          <div className="flex items-center gap-2 shrink-0">
            {(settings.aiMode || 'normal') !== 'resilient' && (
              <button
                type="button"
                onClick={() => handleAiModeChange('resilient')}
                className="px-2.5 py-1 rounded-md bg-zinc-950 text-white font-semibold hover:bg-zinc-800 cursor-pointer"
              >
                Use Smart Hybrid Mode
              </button>
            )}
            {(settings.aiMode || 'normal') !== 'offline' && (
              <button
                type="button"
                onClick={() => handleAiModeChange('offline')}
                className="px-2.5 py-1 rounded-md border border-red-300 bg-white text-red-800 font-semibold hover:bg-red-100 cursor-pointer"
              >
                Offline Mode (No AI)
              </button>
            )}
            <button
              type="button"
              onClick={() => setErrorMessage(null)}
              className="text-red-700 hover:text-red-900 font-medium cursor-pointer"
            >
              Dismiss
            </button>
          </div>
        </div>
      )}

      <div className="flex-1 min-h-0 pb-16 md:pb-0">
        {activeTab === 'library' && (
          <UploadWorkspace
            projects={projects}
            activeProjectId={activeProjectId}
            settings={settings}
            onSettingsChange={handleSettingsChange}
            autoAnalyze={autoAnalyze}
            onAutoAnalyzeChange={handleAutoAnalyzeChange}
            savedPresets={savedPresets}
            selectedPresetId={selectedUploadPresetId}
            onSelectPresetId={handleSelectUploadPresetId}
            authUser={authUser}
            onOpenAuth={() => setAuthModalOpen(true)}
            onUploadFile={handleUploadFile}
            onLoadSample={handleLoadSample}
            onSelectProject={handleSelectProject}
            onDeleteProject={handleDeleteProject}
            uploadProgress={uploadProgress}
            analyzingStage={analyzingStage}
            sampleLoading={sampleLoading}
            errorMessage={errorMessage}
            onDismissError={() => setErrorMessage(null)}
            fileInputRef={fileInputRef}
            aiModels={aiModels}
            aiModel={settings.aiModel || 'auto'}
            onAiModelChange={handleAiModelChange}
            aiMode={settings.aiMode || 'normal'}
            onAiModeChange={handleAiModeChange}
            onProbeModels={() => handleProbeModels(true)}
            probingModels={probingModels}
            aiProviderStatus={aiProviderStatus}
          />
        )}

        {activeTab === 'studio' && activeProject && (
          <StudioWorkspace
            project={activeProject}
            allProjects={projects}
            selectedClipId={selectedClipId}
            onSelectClip={(id) => {
              setSelectedClipId(id);
              const target = activeProject.clips.find((c) => c.id === id);
              if (target) {
                setCurrentTime(target.startTime);
                setSeekRequest({ time: target.startTime, seq: Date.now() });
              }
            }}
            onUpdateClip={handleUpdateClip}
            onApplyWatermarkToAll={handleApplyWatermarkToAll}
            authUser={authUser}
            onOpenAuth={() => setAuthModalOpen(true)}
            savedPresets={savedPresets}
            onSavePreset={handleSavePreset}
            onApplyPresetToClip={handleApplyPresetToClip}
            onApplyPresetToAllClips={handleApplyPresetToAllClips}
            onDeletePreset={handleDeletePreset}
            onCreateCustomClip={(s, e) => handleCreateCustomClip(s, e)}
            onDuplicateClip={handleDuplicateClip}
            onDeleteClip={handleDeleteClip}
            onSyncCaptions={handleSyncCaptions}
            onAutoSubtitleAll={handleAutoSubtitleAll}
            onGenerateOnScreenText={handleGenerateOnScreenText}
            onAutoSfx={handleAutoSfx}
            onRegenerateAllAi={handleRegenerateAllAi}
            onAiTrimClip={handleAiTrimClip}
            onAiRewriteClip={handleAiRewriteClip}
            onAiEditClip={handleAiEditClip}
            onAutoEditClip={handleAutoEditClip}
            onExportClip={handleExportClip}
            onReanalyzeProject={handleReanalyze}
            onSwitchVideoMode={handleSwitchVideoMode}
            exportsForProject={exportsList.filter((e) => e.projectId === activeProject.id)}
            currentTime={currentTime}
            onTimeUpdate={setCurrentTime}
            seekRequest={seekRequest}
            onSeekTo={(time) => setSeekRequest({ time, seq: Date.now() })}
            reanalyzing={reanalyzing}
            aiModels={aiModels}
            aiModel={settings.aiModel || 'auto'}
            onAiModelChange={handleAiModelChange}
            aiMode={settings.aiMode || 'normal'}
            onAiModeChange={handleAiModeChange}
            onProbeModels={() => handleProbeModels(true)}
            probingModels={probingModels}
            aiProviderStatus={aiProviderStatus}
          />
        )}

        {activeTab === 'podcast' && (
          <PodcastStudioWorkspace
            projects={projects}
            activeProject={activeProject || projects[0] || null}
            onSelectProject={(id) => {
              setActiveProjectId(id);
              const found = projects.find((p) => p.id === id);
              if (found?.clips?.[0]) setSelectedClipId(found.clips[0].id);
            }}
            onUploadPodcastMedia={(file) =>
              handleUploadFile(file, { allowAudio: true, stayInPodcastStudio: true })
            }
            uploadProgress={uploadProgress}
            aiMode={settings.aiMode || 'normal'}
            onExportComplete={(rec) => setExportsList((prev) => [rec, ...prev])}
          />
        )}

        {activeTab === 'transcript' && activeProject && (
          <TranscriptView
            project={activeProject}
            onJumpToTimestamp={(time) => {
              setActiveTab('studio');
              setSeekRequest({ time, seq: Date.now() });
            }}
            onCreateClipFromMoment={(start, end, titleHint) =>
              handleCreateCustomClip(start, end, titleHint)
            }
          />
        )}

        {activeTab === 'exports' && (
          <ExportsView
            exportsList={exportsList}
            activeProject={activeProject}
            onBatchExportTop={handleBatchExportTop}
            onDeleteExport={handleDeleteExport}
          />
        )}
      </div>

      <AuthModal
        isOpen={authModalOpen}
        onClose={() => setAuthModalOpen(false)}
        initialPresets={savedPresets}
        initialSettings={settings}
        initialAutoAnalyze={autoAnalyze}
        initialSelectedUploadPresetId={selectedUploadPresetId}
        onAuthSuccess={handleAuthSuccess}
      />
    </div>
  );
}
