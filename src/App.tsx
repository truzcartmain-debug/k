/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useCallback, useEffect, useRef, useState } from 'react';
import { TopBar, WorkspaceTab } from './components/TopBar';
import { UploadWorkspace } from './components/UploadWorkspace';
import { StudioWorkspace } from './components/StudioWorkspace';
import { TranscriptView } from './components/TranscriptView';
import { ExportsView } from './components/ExportsView';
import {
  AiRewriteOption,
  AiRewriteTone,
  AnalysisSettings,
  ClipCandidate,
  ExportQuality,
  ExportRecord,
  OnScreenTextAiMode,
  SfxIntensity,
  SubtitleLanguage,
  VideoMode,
  VideoProject,
} from './types';
import { apiUrl } from './lib/api';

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
    xhr.setRequestHeader('Content-Type', 'application/octet-stream');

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

  const [settings, setSettings] = useState<AnalysisSettings>({
    videoMode: 'standard',
    targetDuration: 'auto',
    minDuration: 0,
    minClips: 2,
    maxClips: 5,
    aspectRatio: '9:16',
    focusTopic: '',
    autoApplyAiEdits: true,
    autoSfx: true,
  });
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

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const saveTimerRef = useRef<number | null>(null);

  const activeProject = projects.find((p) => p.id === activeProjectId) || null;

  useEffect(() => {
    Promise.all([
      fetch(apiUrl('/api/videos')).then((r) => safeParseJson<{ projects?: VideoProject[] }>(r)),
      fetch(apiUrl('/api/exports')).then((r) => safeParseJson<{ exports?: ExportRecord[] }>(r)),
    ])
      .then(([vidRes, expRes]) => {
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
      })
      .catch(() => {
        // Ignore initial fetch errors cleanly
      });
  }, []);

  const runAnalysis = useCallback(
    async (projectId: string, customSettings?: AnalysisSettings) => {
      const cfg = customSettings || settings;
      setAnalyzingStage('Starting AI viral clip analysis...');
      setErrorMessage(null);
      try {
        const startRes = await fetch(apiUrl(`/api/videos/${projectId}/analyze`), {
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
          const statusRes = await fetch(apiUrl(`/api/videos/${projectId}/analyze/status`));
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

        setProjects((prev) =>
          prev.map((p) => (p.id === updatedProject!.id ? updatedProject! : p))
        );
        setActiveProjectId(updatedProject.id);
        if (updatedProject.clips.length > 0) {
          setSelectedClipId(updatedProject.clips[0].id);
          setCurrentTime(updatedProject.clips[0].startTime);
        }
        setActiveTab('studio');
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Failed to analyze video.';
        setErrorMessage(msg);
      } finally {
        setAnalyzingStage(null);
      }
    },
    [settings]
  );

  const handleUploadFile = async (file: File) => {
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
      const initRes = await fetch(apiUrl('/api/videos/upload/init'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          filename: file.name,
          mimeType: file.type || 'video/mp4',
          sizeBytes: file.size,
          chunkSize: CHUNK_SIZE,
        }),
      });
      const initData = await safeParseJson<{ uploadId?: string; chunkSize?: number; error?: string }>(
        initRes
      );
      if (!initRes.ok || !initData.uploadId) {
        throw new Error(initData.error || 'Could not initialize video upload.');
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

      const completeRes = await fetch(apiUrl('/api/videos/upload/complete'), {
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
      if (autoAnalyze) {
        await runAnalysis(project.id);
      } else {
        setSelectedClipId(null);
        setCurrentTime(0);
        setActiveTab('studio');
      }
    } catch (err) {
      setUploadProgress(null);
      setErrorMessage(err instanceof Error ? err.message : 'Upload failed.');
    }
  };

  const handleLoadSample = async () => {
    setErrorMessage(null);
    setSampleLoading(true);
    try {
      const res = await fetch(apiUrl('/api/videos/sample'), {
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
      const project = data.project;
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
      await fetch(apiUrl(`/api/videos/${projectId}`), { method: 'DELETE' });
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
      fetch(apiUrl(`/api/videos/${projectId}/clips`), {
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

  const handleSwitchVideoMode = async (mode: VideoMode) => {
    if (!activeProject) return;
    setProjects((prev) =>
      prev.map((p) => (p.id === activeProject.id ? { ...p, videoMode: mode } : p))
    );
    try {
      await fetch(apiUrl(`/api/videos/${activeProject.id}/mode`), {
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
    const autoApplyAi = settings.autoApplyAiEdits !== false;
    const autoSfxOn = autoApplyAi && settings.autoSfx !== false;
    const newClip: ClipCandidate = {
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
      endingEffect: 'none',
      captionStyle: autoApplyAi ? 'hormozi' : 'none',
      captionAnimation: 'word-pop',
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
      sfxEnabled: autoSfxOn,
      sfxCues: [],
      captions: [],
      isCustom: true,
    };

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
    } else {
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
      const res = await fetch(
        apiUrl(`/api/videos/${activeProject.id}/clips/${clip.id}/captions`),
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
      const res = await fetch(apiUrl(`/api/videos/${activeProject.id}/auto-subtitles`), {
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
      const res = await fetch(
        apiUrl(`/api/videos/${activeProject.id}/clips/${clip.id}/onscreen-text`),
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
      const res = await fetch(
        apiUrl(`/api/videos/${activeProject.id}/clips/${clip.id}/auto-sfx`),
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
      const res = await fetch(
        apiUrl(`/api/videos/${activeProject.id}/clips/${clip.id}/regenerate-all-ai`),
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
      const res = await fetch(
        apiUrl(`/api/videos/${activeProject.id}/clips/${clip.id}/ai-trim`),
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
      const res = await fetch(
        apiUrl(`/api/videos/${activeProject.id}/clips/${clip.id}/ai-rewrite`),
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
      const res = await fetch(
        apiUrl(`/api/videos/${activeProject.id}/clips/${clip.id}/ai-edit`),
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

  const handleExportClip = async (
    clip: ClipCandidate,
    quality: ExportQuality,
    onStage?: (stage: string) => void
  ): Promise<ExportRecord | null> => {
    if (!activeProject) return null;
    setErrorMessage(null);
    onStage?.('Starting MP4 render...');
    try {
      const res = await fetch(apiUrl(`/api/videos/${activeProject.id}/export?async=1`), {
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
          endingEffect: clip.endingEffect || 'none',
          endingEmoji: clip.endingEmoji || '',
          pinnedTag: clip.pinnedTag || '',
          captionStyle: clip.captionStyle,
          captionAnimation: clip.captionAnimation || 'word-pop',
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
          sfxEnabled: Boolean(clip.sfxEnabled),
          sfxVolume: typeof clip.sfxVolume === 'number' ? clip.sfxVolume : 1,
          sfxCues: clip.sfxCues || [],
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
          const stRes = await fetch(
            apiUrl(`/api/videos/${activeProject.id}/export/${startData.jobId}/status`)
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
      await fetch(apiUrl(`/api/exports/${exportId}`), { method: 'DELETE' });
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
      />

      {errorMessage && activeTab !== 'library' && (
        <div
          role="alert"
          className="bg-red-50 border-b border-red-200 px-6 py-2.5 flex items-center justify-between text-xs text-red-800"
        >
          <span>{errorMessage}</span>
          <button
            type="button"
            onClick={() => setErrorMessage(null)}
            className="text-red-700 hover:text-red-900 font-medium cursor-pointer"
          >
            Dismiss
          </button>
        </div>
      )}

      <div className="flex-1 min-h-0 pb-16 md:pb-0">
        {activeTab === 'library' && (
          <UploadWorkspace
            projects={projects}
            activeProjectId={activeProjectId}
            settings={settings}
            onSettingsChange={setSettings}
            autoAnalyze={autoAnalyze}
            onAutoAnalyzeChange={setAutoAnalyze}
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
            onExportClip={handleExportClip}
            onReanalyzeProject={handleReanalyze}
            onSwitchVideoMode={handleSwitchVideoMode}
            exportsForProject={exportsList.filter((e) => e.projectId === activeProject.id)}
            currentTime={currentTime}
            onTimeUpdate={setCurrentTime}
            seekRequest={seekRequest}
            onSeekTo={(time) => setSeekRequest({ time, seq: Date.now() })}
            reanalyzing={reanalyzing}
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
    </div>
  );
}
