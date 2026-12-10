import React, { useState } from 'react';
import {
  Camera,
  Check,
  ImagePlus,
  Layers,
  Loader2,
  Plus,
  RefreshCw,
  Search,
  Sparkles,
  Subtitles,
  Tag,
  Trash2,
  Upload,
  UserCheck,
  Wand2,
} from 'lucide-react';
import type {
  AiExecutionMode,
  PodcastBrandingPreset,
  PodcastBrollItem,
  PodcastCameraShotType,
  PodcastDialogueTurn,
  PodcastShortProject,
  PodcastShotSegment,
  PodcastSpeaker,
  PodcastSpeakerCutoutConfig,
  PodcastWatermarkConfig,
} from '../types';
import {
  PODCAST_HIGHLIGHT_PRESETS,
  PODCAST_SPEAKER_COLORS,
  PODCAST_SUBTITLE_FONTS,
  buildAutoCameraShots,
  createDefaultSpeakerCutout,
  resolveTurnWordTimings,
} from '../lib/podcastStudio';
import { apiFetch } from '../lib/api';

export type PodcastInspectorTab =
  | 'speakers'
  | 'camera'
  | 'broll'
  | 'subtitles'
  | 'branding';

interface PodcastInspectorPanelsProps {
  projectId: string;
  hasVideo: boolean;
  aiMode: AiExecutionMode;
  activeTab: PodcastInspectorTab;
  onTabChange: (t: PodcastInspectorTab) => void;
  speakers: PodcastSpeaker[];
  selectedSpeakerId: string;
  onSelectSpeaker: (id: string) => void;
  onUpdateSpeakers: (next: PodcastSpeaker[]) => void;
  onDetectFaces: () => void;
  detectingFaces: boolean;
  short: PodcastShortProject;
  onUpdateShort: (patch: Partial<PodcastShortProject>) => void;
  selectedShotId: string | null;
  onSelectShot: (id: string) => void;
  selectedBrollId: string | null;
  onSelectBroll: (id: string) => void;
  selectedTurnId: string | null;
  onSelectTurn: (id: string) => void;
  brandingPresets: PodcastBrandingPreset[];
  onRefreshBrandingPresets: () => void;
  onNotifyError: (msg: string) => void;
}

export const PodcastInspectorPanels: React.FC<PodcastInspectorPanelsProps> = ({
  projectId,
  hasVideo,
  aiMode,
  activeTab,
  onTabChange,
  speakers,
  selectedSpeakerId,
  onSelectSpeaker,
  onUpdateSpeakers,
  onDetectFaces,
  detectingFaces,
  short,
  onUpdateShort,
  selectedShotId,
  onSelectShot,
  selectedBrollId,
  onSelectBroll,
  selectedTurnId,
  onSelectTurn,
  brandingPresets,
  onRefreshBrandingPresets,
  onNotifyError,
}) => {
  const [stockQuery, setStockQuery] = useState('');
  const [stockSearching, setStockSearching] = useState(false);
  const [stockNotice, setStockNotice] = useState<string | null>(null);
  const [stockResults, setStockResults] = useState<
    Array<{
      id: string;
      title: string;
      mediaKind: 'video' | 'image';
      thumbUrl: string;
      downloadUrl: string;
      provider: string;
      attribution: string;
    }>
  >([]);
  const [aiImagePrompt, setAiImagePrompt] = useState('');
  const [generatingAiBroll, setGeneratingAiBroll] = useState(false);
  const [uploadingBroll, setUploadingBroll] = useState(false);
  const [brandPresetName, setBrandPresetName] = useState('');
  const [editingWordsTurnId, setEditingWordsTurnId] = useState<string | null>(null);

  const selectedSpeaker =
    speakers.find((s) => s.id === selectedSpeakerId) || speakers[0];
  const selectedShot =
    short.shots.find((s) => s.id === selectedShotId) || short.shots[0] || null;
  const selectedBroll =
    short.broll.find((b) => b.id === selectedBrollId) || short.broll[0] || null;
  const selectedTurn =
    short.dialogue.find((d) => d.id === selectedTurnId) || short.dialogue[0] || null;

  const updateSelectedSpeaker = (patch: Partial<PodcastSpeaker>) => {
    if (!selectedSpeaker) return;
    onUpdateSpeakers(
      speakers.map((s) => (s.id === selectedSpeaker.id ? { ...s, ...patch } : s))
    );
  };

  const updateCutout = (patch: Partial<PodcastSpeakerCutoutConfig>) => {
    if (!selectedSpeaker) return;
    updateSelectedSpeaker({ cutout: { ...selectedSpeaker.cutout, ...patch } });
  };

  const updateSub = (patch: Partial<PodcastShortProject['subtitles']>) => {
    onUpdateShort({ subtitles: { ...short.subtitles, ...patch } });
  };

  const updateWm = (patch: Partial<PodcastWatermarkConfig>) => {
    onUpdateShort({ watermark: { ...short.watermark, ...patch } });
  };

  const updateSelectedShot = (patch: Partial<PodcastShotSegment>) => {
    if (!selectedShot) return;
    onUpdateShort({
      shots: short.shots.map((s) => (s.id === selectedShot.id ? { ...s, ...patch } : s)),
    });
  };

  const updateSelectedBroll = (patch: Partial<PodcastBrollItem>) => {
    if (!selectedBroll) return;
    onUpdateShort({
      broll: short.broll.map((b) => (b.id === selectedBroll.id ? { ...b, ...patch } : b)),
    });
  };

  const handleStockSearch = async (queryOverride?: string) => {
    const q = (queryOverride ?? (stockQuery || selectedBroll?.query || 'podcast studio')).trim();
    if (!q) return;
    setStockQuery(q);
    setStockSearching(true);
    setStockNotice(null);
    try {
      const res = await apiFetch(`/api/podcast/broll/search?q=${encodeURIComponent(q)}`);
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Stock search failed.');
      setStockResults(data.results || []);
      if (data.notice) setStockNotice(data.notice);
    } catch (err) {
      onNotifyError(err instanceof Error ? err.message : 'Stock search failed.');
    } finally {
      setStockSearching(false);
    }
  };

  const handleAttachStockItem = async (item: (typeof stockResults)[number]) => {
    if (!selectedBroll) return;
    setUploadingBroll(true);
    try {
      const res = await apiFetch(`/api/podcast/projects/${projectId}/broll/fetch-stock`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          downloadUrl: item.downloadUrl,
          mediaKind: item.mediaKind,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to attach stock media.');
      updateSelectedBroll({
        sourceType: 'stock',
        mediaUrl: data.mediaUrl,
        mediaKind: data.mediaKind,
        previewThumbUrl: item.thumbUrl,
        stockProvider: item.provider,
        attribution: item.attribution,
        enabled: true,
      });
    } catch (err) {
      onNotifyError(err instanceof Error ? err.message : 'Failed to attach stock media.');
    } finally {
      setUploadingBroll(false);
    }
  };

  const handleUploadBrollFile = async (file: File) => {
    if (!selectedBroll) return;
    setUploadingBroll(true);
    try {
      const fd = new FormData();
      fd.append('file', file);
      const res = await apiFetch(`/api/podcast/projects/${projectId}/broll/upload`, {
        method: 'POST',
        body: fd,
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to upload B-roll file.');
      updateSelectedBroll({
        sourceType: 'uploaded',
        mediaUrl: data.mediaUrl,
        mediaKind: data.mediaKind,
        topic: file.name.replace(/\.[^.]+$/, '').slice(0, 32),
        enabled: true,
      });
    } catch (err) {
      onNotifyError(err instanceof Error ? err.message : 'Failed to upload B-roll.');
    } finally {
      setUploadingBroll(false);
    }
  };

  const handleGenerateAiBroll = async () => {
    if (!selectedBroll) return;
    const prompt = (aiImagePrompt || selectedBroll.query || selectedBroll.topic).trim();
    if (!prompt) return;
    setGeneratingAiBroll(true);
    try {
      const res = await apiFetch(`/api/podcast/projects/${projectId}/broll/generate-image`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ prompt, aiMode }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'AI visual generation failed.');
      updateSelectedBroll({
        sourceType: 'ai-image',
        mediaUrl: data.mediaUrl,
        mediaKind: 'image',
        previewThumbUrl: data.mediaUrl,
        attribution: 'Generated AI B-Roll',
        enabled: true,
      });
    } catch (err) {
      onNotifyError(err instanceof Error ? err.message : 'AI visual generation failed.');
    } finally {
      setGeneratingAiBroll(false);
    }
  };

  const handleSaveBrandingPreset = async () => {
    const name = brandPresetName.trim();
    if (!name) return;
    try {
      const res = await apiFetch('/api/podcast/branding-presets', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name, watermark: short.watermark }),
      });
      if (res.ok) {
        setBrandPresetName('');
        onRefreshBrandingPresets();
      }
    } catch {
      onNotifyError('Failed to save branding preset.');
    }
  };

  const tabs: Array<{ id: PodcastInspectorTab; label: string; icon: typeof UserCheck }> = [
    { id: 'speakers', label: 'Speakers & Cutout', icon: UserCheck },
    { id: 'camera', label: 'Camera', icon: Camera },
    { id: 'broll', label: 'B-Roll', icon: Layers },
    { id: 'subtitles', label: 'Subtitles', icon: Subtitles },
    { id: 'branding', label: 'Branding', icon: Tag },
  ];

  return (
    <div className="rounded-xl border border-zinc-200 bg-white flex flex-col overflow-hidden h-full">
      {/* Inspector Tab Bar */}
      <div className="grid grid-cols-5 border-b border-zinc-200 bg-zinc-50">
        {tabs.map((t) => {
          const Icon = t.icon;
          const active = activeTab === t.id;
          return (
            <button
              key={t.id}
              type="button"
              onClick={() => onTabChange(t.id)}
              className={`py-2.5 px-1.5 flex flex-col sm:flex-row items-center justify-center gap-1.5 text-[11px] font-semibold border-b-2 transition-colors cursor-pointer ${
                active
                  ? 'border-zinc-950 text-zinc-950 bg-white'
                  : 'border-transparent text-zinc-500 hover:text-zinc-900'
              }`}
            >
              <Icon className="w-3.5 h-3.5 shrink-0" />
              <span className="truncate">{t.label}</span>
            </button>
          );
        })}
      </div>

      {/* Panel Body */}
      <div className="p-4 space-y-4 overflow-y-auto max-h-[620px]">
        {/* ================= SPEAKERS & CUTOUT ================= */}
        {activeTab === 'speakers' && (
          <div className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="text-xs font-semibold text-zinc-950">
                  Detected Podcast Speakers ({speakers.length})
                </h3>
                <p className="text-[11px] text-zinc-500">
                  Configure speaker identities, upper-body crop, and neural black-background cutouts.
                </p>
              </div>
              <div className="flex items-center gap-1.5">
                {hasVideo && (
                  <button
                    type="button"
                    disabled={detectingFaces}
                    onClick={onDetectFaces}
                    className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-zinc-200 bg-white hover:bg-zinc-100 text-[11px] font-semibold text-zinc-900 cursor-pointer disabled:opacity-60"
                  >
                    {detectingFaces ? (
                      <Loader2 className="w-3 h-3 animate-spin" />
                    ) : (
                      <Sparkles className="w-3 h-3" />
                    )}
                    Auto-Detect Faces
                  </button>
                )}
                {speakers.length < 3 && (
                  <button
                    type="button"
                    onClick={() => {
                      const nextIdx = speakers.length + 1;
                      const newSpk: PodcastSpeaker = {
                        id: `spk_${nextIdx}`,
                        label: `Speaker ${nextIdx}`,
                        role: 'Guest',
                        accentColor:
                          PODCAST_SPEAKER_COLORS[(nextIdx - 1) % PODCAST_SPEAKER_COLORS.length],
                        regionX: nextIdx === 3 ? 0.5 : 0.72,
                        regionY: 0.36,
                        regionZoom: 1.5,
                        cutout: createDefaultSpeakerCutout(),
                      };
                      onUpdateSpeakers([...speakers, newSpk]);
                      onSelectSpeaker(newSpk.id);
                    }}
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-zinc-950 text-white text-[11px] font-semibold hover:bg-zinc-800 cursor-pointer"
                  >
                    <Plus className="w-3 h-3" />
                    Add Speaker
                  </button>
                )}
              </div>
            </div>

            {/* Speaker Roster Selector */}
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
              {speakers.map((sp) => {
                const isSel = sp.id === selectedSpeaker?.id;
                return (
                  <button
                    key={sp.id}
                    type="button"
                    onClick={() => onSelectSpeaker(sp.id)}
                    className={`flex items-center gap-2.5 p-2 rounded-lg border text-left transition-colors cursor-pointer ${
                      isSel
                        ? 'border-zinc-950 bg-zinc-50 ring-1 ring-zinc-950'
                        : 'border-zinc-200 bg-white hover:bg-zinc-50'
                    }`}
                  >
                    {sp.avatarUrl ? (
                      <img
                        src={sp.avatarUrl}
                        alt={sp.label}
                        className="w-9 h-9 rounded-md object-cover border border-zinc-200 shrink-0"
                      />
                    ) : (
                      <span
                        className="w-9 h-9 rounded-md flex items-center justify-center text-xs font-bold text-zinc-950 shrink-0"
                        style={{ backgroundColor: sp.accentColor }}
                      >
                        {sp.label.slice(0, 2).toUpperCase()}
                      </span>
                    )}
                    <div className="min-w-0">
                      <p className="text-xs font-semibold text-zinc-950 truncate">{sp.label}</p>
                      <p className="text-[10px] text-zinc-500 truncate">{sp.role || 'Speaker'}</p>
                    </div>
                  </button>
                );
              })}
            </div>

            {selectedSpeaker && (
              <div className="space-y-4 pt-2 border-t border-zinc-200">
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
                  <label className="space-y-1 text-[11px] font-medium text-zinc-700">
                    <span>Speaker Name</span>
                    <input
                      type="text"
                      value={selectedSpeaker.label}
                      onChange={(e) => updateSelectedSpeaker({ label: e.target.value })}
                      className="w-full px-2.5 py-1.5 rounded-md border border-zinc-200 text-xs text-zinc-950"
                    />
                  </label>
                  <label className="space-y-1 text-[11px] font-medium text-zinc-700">
                    <span>Role</span>
                    <input
                      type="text"
                      value={selectedSpeaker.role || ''}
                      onChange={(e) => updateSelectedSpeaker({ role: e.target.value })}
                      placeholder="Host / Guest"
                      className="w-full px-2.5 py-1.5 rounded-md border border-zinc-200 text-xs text-zinc-950"
                    />
                  </label>
                  <label className="space-y-1 text-[11px] font-medium text-zinc-700">
                    <span>Identity Color</span>
                    <input
                      type="color"
                      value={selectedSpeaker.accentColor}
                      onChange={(e) => updateSelectedSpeaker({ accentColor: e.target.value })}
                      className="w-full h-8 p-0.5 rounded-md border border-zinc-200 cursor-pointer"
                    />
                  </label>
                </div>

                {/* Face & Close-up Source Framing */}
                <div className="rounded-lg border border-zinc-200 p-3 space-y-2.5 bg-zinc-50/50">
                  <div className="flex items-center justify-between">
                    <span className="text-[11px] font-semibold text-zinc-900">
                      Close-Up Framing Anchor
                    </span>
                    {speakers.length > 1 && (
                      <button
                        type="button"
                        onClick={() => {
                          const remaining = speakers.filter((s) => s.id !== selectedSpeaker.id);
                          onUpdateSpeakers(remaining);
                          if (remaining[0]) onSelectSpeaker(remaining[0].id);
                        }}
                        className="text-[11px] text-red-600 hover:text-red-800 font-medium cursor-pointer"
                      >
                        Remove Speaker
                      </button>
                    )}
                  </div>
                  <div className="grid grid-cols-3 gap-3">
                    <RangeControl
                      label="Anchor X"
                      value={selectedSpeaker.regionX}
                      min={0.08}
                      max={0.92}
                      step={0.01}
                      format={(v) => `${Math.round(v * 100)}%`}
                      onChange={(v) => updateSelectedSpeaker({ regionX: v })}
                    />
                    <RangeControl
                      label="Anchor Y"
                      value={selectedSpeaker.regionY}
                      min={0.12}
                      max={0.85}
                      step={0.01}
                      format={(v) => `${Math.round(v * 100)}%`}
                      onChange={(v) => updateSelectedSpeaker({ regionY: v })}
                    />
                    <RangeControl
                      label="Close-up Zoom"
                      value={selectedSpeaker.regionZoom}
                      min={1.0}
                      max={3.0}
                      step={0.05}
                      format={(v) => `${v.toFixed(2)}x`}
                      onChange={(v) => updateSelectedSpeaker({ regionZoom: v })}
                    />
                  </div>
                </div>

                {/* Neural Background Removal & Cutout Studio Controls */}
                <div className="rounded-lg border border-zinc-200 p-3 space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <p className="text-xs font-semibold text-zinc-950">
                        Cinematic Background Removal Cutout
                      </p>
                      <p className="text-[11px] text-zinc-500">
                        Isolates speaker over pure black with crisp hair/shoulder edges.
                      </p>
                    </div>
                    <label className="inline-flex items-center gap-2 text-xs font-semibold text-zinc-900 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={selectedSpeaker.cutout.backgroundRemoval}
                        onChange={(e) =>
                          updateCutout({ backgroundRemoval: e.target.checked })
                        }
                        className="accent-zinc-950 w-4 h-4 cursor-pointer"
                      />
                      Active
                    </label>
                  </div>

                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                    <label className="space-y-1 text-[11px] font-medium text-zinc-700">
                      <span>Stage Color</span>
                      <div className="flex items-center gap-1.5">
                        <input
                          type="color"
                          value={short.fx.backgroundColor}
                          onChange={(e) => {
                            onUpdateShort({
                              fx: { ...short.fx, backgroundColor: e.target.value },
                            });
                            updateCutout({ backgroundColor: e.target.value });
                          }}
                          className="w-8 h-7 p-0.5 rounded border border-zinc-200 cursor-pointer"
                        />
                        <button
                          type="button"
                          onClick={() => {
                            onUpdateShort({ fx: { ...short.fx, backgroundColor: '#000000' } });
                            updateCutout({ backgroundColor: '#000000' });
                          }}
                          className="px-2 py-1 rounded border border-zinc-200 text-[10px] font-semibold hover:bg-zinc-100 cursor-pointer"
                        >
                          Black
                        </button>
                      </div>
                    </label>

                    <label className="space-y-1 text-[11px] font-medium text-zinc-700">
                      <span>Cutout Quality</span>
                      <select
                        value={selectedSpeaker.cutout.quality}
                        onChange={(e) =>
                          updateCutout({
                            quality: e.target.value as PodcastSpeakerCutoutConfig['quality'],
                          })
                        }
                        className="w-full px-2 py-1.5 rounded-md border border-zinc-200 text-xs bg-white"
                      >
                        <option value="fast">Fast</option>
                        <option value="balanced">Balanced</option>
                        <option value="ultra">Ultra Fine</option>
                      </select>
                    </label>

                    <RangeControl
                      label="Subject Scale"
                      value={selectedSpeaker.cutout.subjectScale}
                      min={0.65}
                      max={1.75}
                      step={0.02}
                      format={(v) => `${Math.round(v * 100)}%`}
                      onChange={(v) => updateCutout({ subjectScale: v })}
                    />

                    <RangeControl
                      label="Studio Vignette"
                      value={short.fx.studioVignette}
                      min={0}
                      max={1}
                      step={0.05}
                      format={(v) => `${Math.round(v * 100)}%`}
                      onChange={(v) =>
                        onUpdateShort({ fx: { ...short.fx, studioVignette: v } })
                      }
                    />
                  </div>

                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 pt-1">
                    <RangeControl
                      label="Pos X"
                      value={selectedSpeaker.cutout.subjectOffsetX}
                      min={-0.3}
                      max={0.3}
                      step={0.01}
                      format={(v) => `${Math.round(v * 100)}%`}
                      onChange={(v) => updateCutout({ subjectOffsetX: v })}
                    />
                    <RangeControl
                      label="Pos Y"
                      value={selectedSpeaker.cutout.subjectOffsetY}
                      min={-0.3}
                      max={0.3}
                      step={0.01}
                      format={(v) => `${Math.round(v * 100)}%`}
                      onChange={(v) => updateCutout({ subjectOffsetY: v })}
                    />
                    <RangeControl
                      label="Edge Tighten"
                      value={selectedSpeaker.cutout.edgeRefinement}
                      min={0}
                      max={1}
                      step={0.02}
                      format={(v) => `${Math.round(v * 100)}%`}
                      onChange={(v) => updateCutout({ edgeRefinement: v })}
                    />
                    <RangeControl
                      label="Edge Feather"
                      value={selectedSpeaker.cutout.edgeFeather}
                      min={0}
                      max={10}
                      step={0.2}
                      format={(v) => `${v.toFixed(1)}px`}
                      onChange={(v) => updateCutout({ edgeFeather: v })}
                    />
                  </div>

                  {/* Manual Crop Trim Borders */}
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 pt-1">
                    <RangeControl
                      label="Crop Left"
                      value={selectedSpeaker.cutout.cropLeft}
                      min={0}
                      max={0.3}
                      step={0.01}
                      format={(v) => `${Math.round(v * 100)}%`}
                      onChange={(v) => updateCutout({ cropLeft: v })}
                    />
                    <RangeControl
                      label="Crop Right"
                      value={selectedSpeaker.cutout.cropRight}
                      min={0}
                      max={0.3}
                      step={0.01}
                      format={(v) => `${Math.round(v * 100)}%`}
                      onChange={(v) => updateCutout({ cropRight: v })}
                    />
                    <RangeControl
                      label="Crop Top"
                      value={selectedSpeaker.cutout.cropTop}
                      min={0}
                      max={0.3}
                      step={0.01}
                      format={(v) => `${Math.round(v * 100)}%`}
                      onChange={(v) => updateCutout({ cropTop: v })}
                    />
                    <RangeControl
                      label="Crop Bottom"
                      value={selectedSpeaker.cutout.cropBottom}
                      min={0}
                      max={0.3}
                      step={0.01}
                      format={(v) => `${Math.round(v * 100)}%`}
                      onChange={(v) => updateCutout({ cropBottom: v })}
                    />
                  </div>

                  {/* Shadow & Silhouette Outline */}
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-2 border-t border-zinc-100">
                    <div className="space-y-2">
                      <label className="inline-flex items-center gap-2 text-[11px] font-semibold text-zinc-800 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={selectedSpeaker.cutout.shadowEnabled}
                          onChange={(e) =>
                            updateCutout({ shadowEnabled: e.target.checked })
                          }
                          className="accent-zinc-950 cursor-pointer"
                        />
                        Subject Drop Shadow
                      </label>
                      {selectedSpeaker.cutout.shadowEnabled && (
                        <div className="grid grid-cols-2 gap-2">
                          <RangeControl
                            label="Opacity"
                            value={selectedSpeaker.cutout.shadowOpacity}
                            min={0.1}
                            max={1}
                            step={0.05}
                            format={(v) => `${Math.round(v * 100)}%`}
                            onChange={(v) => updateCutout({ shadowOpacity: v })}
                          />
                          <RangeControl
                            label="Blur"
                            value={selectedSpeaker.cutout.shadowBlur}
                            min={2}
                            max={36}
                            step={1}
                            format={(v) => `${v}px`}
                            onChange={(v) => updateCutout({ shadowBlur: v })}
                          />
                        </div>
                      )}
                    </div>

                    <div className="space-y-2">
                      <label className="inline-flex items-center gap-2 text-[11px] font-semibold text-zinc-800 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={selectedSpeaker.cutout.outlineEnabled}
                          onChange={(e) =>
                            updateCutout({ outlineEnabled: e.target.checked })
                          }
                          className="accent-zinc-950 cursor-pointer"
                        />
                        Subject Silhouette Outline
                      </label>
                      {selectedSpeaker.cutout.outlineEnabled && (
                        <div className="flex items-center gap-2">
                          <input
                            type="color"
                            value={selectedSpeaker.cutout.outlineColor}
                            onChange={(e) =>
                              updateCutout({ outlineColor: e.target.value })
                            }
                            className="w-8 h-7 p-0.5 rounded border border-zinc-200 cursor-pointer"
                          />
                          <div className="flex-1">
                            <RangeControl
                              label="Width"
                              value={selectedSpeaker.cutout.outlineWidth}
                              min={1}
                              max={8}
                              step={0.5}
                              format={(v) => `${v}px`}
                              onChange={(v) => updateCutout({ outlineWidth: v })}
                            />
                          </div>
                        </div>
                      )}
                    </div>
                  </div>
                </div>
              </div>
            )}
          </div>
        )}

        {/* ================= CAMERA EDITING ================= */}
        {activeTab === 'camera' && (
          <div className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="text-xs font-semibold text-zinc-950">
                  Podcast Camera Direction
                </h3>
                <p className="text-[11px] text-zinc-500">
                  Switch automatically on speaker turns or pick single, alternating, or two-person frames.
                </p>
              </div>
              <button
                type="button"
                onClick={() => {
                  const rebuilt = buildAutoCameraShots({
                    clipStart: short.startTime,
                    clipEnd: short.endTime,
                    dialogue: short.dialogue,
                    speakers,
                    autoEdit: true,
                  });
                  onUpdateShort({
                    shots: rebuilt,
                    fx: { ...short.fx, cameraAutoEdit: true },
                  });
                  if (rebuilt[0]) onSelectShot(rebuilt[0].id);
                }}
                className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-zinc-950 text-white text-[11px] font-semibold hover:bg-zinc-800 cursor-pointer"
              >
                <RefreshCw className="w-3 h-3" />
                Auto-Edit Camera Cuts
              </button>
            </div>

            {/* Quick Whole-Short Mode Presets */}
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
              {(
                [
                  { id: 'single-closeup', label: 'Single Close-Up' },
                  { id: 'two-speaker', label: 'Two-Speaker Split' },
                  { id: 'alternating', label: 'Alternating Turns' },
                  { id: 'full-frame', label: 'Full Frame' },
                ] as Array<{ id: PodcastCameraShotType; label: string }>
              ).map((preset) => (
                <button
                  key={preset.id}
                  type="button"
                  onClick={() => {
                    if (preset.id === 'alternating') {
                      const rebuilt = buildAutoCameraShots({
                        clipStart: short.startTime,
                        clipEnd: short.endTime,
                        dialogue: short.dialogue,
                        speakers,
                        autoEdit: true,
                      });
                      onUpdateShort({ shots: rebuilt, fx: { ...short.fx, cameraAutoEdit: true } });
                      if (rebuilt[0]) onSelectShot(rebuilt[0].id);
                      return;
                    }
                    const single: PodcastShotSegment = {
                      id: `shot_all_${Date.now().toString(36)}`,
                      start: short.startTime,
                      end: short.endTime,
                      shotType: preset.id,
                      primarySpeakerId: selectedSpeaker?.id || speakers[0]?.id || 'spk_1',
                      secondarySpeakerId:
                        speakers.find((s) => s.id !== selectedSpeaker?.id)?.id || speakers[1]?.id,
                      transition: 'cut',
                      transitionDuration: 0.16,
                      twoPersonLayout: 'stacked',
                    };
                    onUpdateShort({ shots: [single], fx: { ...short.fx, cameraAutoEdit: false } });
                    onSelectShot(single.id);
                  }}
                  className="px-2.5 py-2 rounded-lg border border-zinc-200 bg-zinc-50 hover:bg-zinc-100 text-[11px] font-semibold text-zinc-900 text-center cursor-pointer"
                >
                  {preset.label}
                </button>
              ))}
            </div>

            {/* Selected Shot Inspector */}
            {selectedShot && (
              <div className="rounded-lg border border-zinc-200 p-3 space-y-3 bg-zinc-50/40">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold text-zinc-950">
                    Selected Shot ({selectedShot.start.toFixed(1)}s – {selectedShot.end.toFixed(1)}s)
                  </span>
                  {short.shots.length > 1 && (
                    <button
                      type="button"
                      onClick={() => {
                        const rem = short.shots.filter((s) => s.id !== selectedShot.id);
                        onUpdateShort({ shots: rem });
                        if (rem[0]) onSelectShot(rem[0].id);
                      }}
                      className="inline-flex items-center gap-1 text-[11px] text-red-600 hover:text-red-800 cursor-pointer"
                    >
                      <Trash2 className="w-3 h-3" />
                      Delete Shot
                    </button>
                  )}
                </div>

                <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
                  <label className="space-y-1 text-[11px] font-medium text-zinc-700">
                    <span>Shot Framing</span>
                    <select
                      value={selectedShot.shotType}
                      onChange={(e) =>
                        updateSelectedShot({
                          shotType: e.target.value as PodcastCameraShotType,
                        })
                      }
                      className="w-full px-2 py-1.5 rounded-md border border-zinc-200 text-xs bg-white"
                    >
                      <option value="single-closeup">Single Speaker Close-Up</option>
                      <option value="two-speaker">Two-Speaker Frame</option>
                      <option value="full-frame">Full Source Frame</option>
                    </select>
                  </label>

                  <label className="space-y-1 text-[11px] font-medium text-zinc-700">
                    <span>Primary Speaker</span>
                    <select
                      value={selectedShot.primarySpeakerId}
                      onChange={(e) =>
                        updateSelectedShot({ primarySpeakerId: e.target.value })
                      }
                      className="w-full px-2 py-1.5 rounded-md border border-zinc-200 text-xs bg-white"
                    >
                      {speakers.map((s) => (
                        <option key={s.id} value={s.id}>
                          {s.label}
                        </option>
                      ))}
                    </select>
                  </label>

                  {selectedShot.shotType === 'two-speaker' && (
                    <>
                      <label className="space-y-1 text-[11px] font-medium text-zinc-700">
                        <span>Second Speaker</span>
                        <select
                          value={selectedShot.secondarySpeakerId || speakers[1]?.id || ''}
                          onChange={(e) =>
                            updateSelectedShot({ secondarySpeakerId: e.target.value })
                          }
                          className="w-full px-2 py-1.5 rounded-md border border-zinc-200 text-xs bg-white"
                        >
                          {speakers.map((s) => (
                            <option key={s.id} value={s.id}>
                              {s.label}
                            </option>
                          ))}
                        </select>
                      </label>
                      <label className="space-y-1 text-[11px] font-medium text-zinc-700">
                        <span>2-Person Layout</span>
                        <select
                          value={selectedShot.twoPersonLayout || 'stacked'}
                          onChange={(e) =>
                            updateSelectedShot({
                              twoPersonLayout: e.target.value as 'stacked' | 'side-by-side',
                            })
                          }
                          className="w-full px-2 py-1.5 rounded-md border border-zinc-200 text-xs bg-white"
                        >
                          <option value="stacked">Stacked Vertical</option>
                          <option value="side-by-side">Side-by-Side</option>
                        </select>
                      </label>
                    </>
                  )}

                  <label className="space-y-1 text-[11px] font-medium text-zinc-700">
                    <span>Shot Transition</span>
                    <select
                      value={selectedShot.transition === 'zoom-in' ? 'cut' : selectedShot.transition}
                      onChange={(e) =>
                        updateSelectedShot({
                          transition: e.target.value as PodcastShotSegment['transition'],
                        })
                      }
                      className="w-full px-2 py-1.5 rounded-md border border-zinc-200 text-xs bg-white"
                    >
                      <option value="cut">Clean Hard Cut</option>
                      <option value="crossfade">Smooth Crossfade</option>
                    </select>
                  </label>

                  <RangeControl
                    label="Transition Speed"
                    value={selectedShot.transitionDuration}
                    min={0.05}
                    max={0.45}
                    step={0.02}
                    format={(v) => `${v.toFixed(2)}s`}
                    onChange={(v) => updateSelectedShot({ transitionDuration: v })}
                  />
                </div>
              </div>
            )}
          </div>
        )}

        {/* ================= B-ROLL INSERTION ================= */}
        {activeTab === 'broll' && (
          <div className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="text-xs font-semibold text-zinc-950">
                  B-Roll Cutaways ({short.broll.length})
                </h3>
                <p className="text-[11px] text-zinc-500">
                  Attach uploaded clips, real stock footage/photos, or AI visuals. Audio stays continuous.
                </p>
              </div>
              <button
                type="button"
                onClick={() => {
                  const st = Number((short.startTime + 2).toFixed(2));
                  const en = Number(Math.min(short.endTime, st + 3.2).toFixed(2));
                  const nb: PodcastBrollItem = {
                    id: `broll_man_${Date.now().toString(36)}`,
                    start: st,
                    end: en,
                    topic: 'Topic Cutaway',
                    query: 'modern microphone studio',
                    reason: 'Manual B-roll slot',
                    sourceType: 'suggested',
                    transitionDuration: 0.24,
                    enabled: false,
                  };
                  onUpdateShort({ broll: [...short.broll, nb] });
                  onSelectBroll(nb.id);
                }}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-zinc-950 text-white text-[11px] font-semibold hover:bg-zinc-800 cursor-pointer"
              >
                <Plus className="w-3 h-3" />
                New B-Roll Moment
              </button>
            </div>

            {short.broll.length === 0 ? (
              <div className="rounded-lg border border-dashed border-zinc-300 p-4 text-center text-xs text-zinc-500">
                No B-roll cues yet. Click <strong>New B-Roll Moment</strong> or run{' '}
                <strong>AI Analyze Podcast</strong> for automatic topic suggestions.
              </div>
            ) : (
              <div className="space-y-2">
                {short.broll.map((br) => {
                  const isSel = br.id === selectedBroll?.id;
                  return (
                    <div
                      key={br.id}
                      onClick={() => onSelectBroll(br.id)}
                      className={`p-2.5 rounded-lg border flex items-center justify-between gap-2 cursor-pointer transition-colors ${
                        isSel
                          ? 'border-zinc-950 bg-zinc-50'
                          : 'border-zinc-200 bg-white hover:bg-zinc-50'
                      }`}
                    >
                      <div className="min-w-0">
                        <div className="flex items-center gap-2">
                          <input
                            type="checkbox"
                            checked={br.enabled}
                            onChange={(e) => {
                              e.stopPropagation();
                              onUpdateShort({
                                broll: short.broll.map((x) =>
                                  x.id === br.id ? { ...x, enabled: e.target.checked } : x
                                ),
                              });
                            }}
                            className="accent-zinc-950 cursor-pointer"
                          />
                          <span className="text-xs font-semibold text-zinc-950 truncate">
                            {br.topic}
                          </span>
                          <span className="text-[10px] font-mono text-zinc-500 tabular-nums">
                            {br.start.toFixed(1)}s–{br.end.toFixed(1)}s
                          </span>
                        </div>
                        <p className="text-[11px] text-zinc-500 truncate pl-6">
                          {br.mediaUrl ? `Attached (${br.sourceType})` : `Suggested query: "${br.query}"`}
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          onUpdateShort({
                            broll: short.broll.filter((x) => x.id !== br.id),
                          });
                        }}
                        className="p-1 text-zinc-400 hover:text-red-600 cursor-pointer"
                        title="Delete B-Roll slot"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  );
                })}
              </div>
            )}

            {selectedBroll && (
              <div className="rounded-lg border border-zinc-200 p-3 space-y-3 bg-zinc-50/40">
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                  <label className="space-y-1 text-[11px] font-medium text-zinc-700 col-span-2">
                    <span>Topic / Label</span>
                    <input
                      type="text"
                      value={selectedBroll.topic}
                      onChange={(e) => updateSelectedBroll({ topic: e.target.value })}
                      className="w-full px-2 py-1 rounded border border-zinc-200 text-xs bg-white"
                    />
                  </label>
                  <label className="space-y-1 text-[11px] font-medium text-zinc-700">
                    <span>Start (s)</span>
                    <input
                      type="number"
                      step={0.1}
                      value={selectedBroll.start}
                      onChange={(e) =>
                        updateSelectedBroll({
                          start: Math.max(short.startTime, Number(e.target.value) || 0),
                        })
                      }
                      className="w-full px-2 py-1 rounded border border-zinc-200 text-xs bg-white font-mono"
                    />
                  </label>
                  <label className="space-y-1 text-[11px] font-medium text-zinc-700">
                    <span>End (s)</span>
                    <input
                      type="number"
                      step={0.1}
                      value={selectedBroll.end}
                      onChange={(e) =>
                        updateSelectedBroll({
                          end: Math.min(short.endTime, Math.max(selectedBroll.start + 0.5, Number(e.target.value) || 0)),
                        })
                      }
                      className="w-full px-2 py-1 rounded border border-zinc-200 text-xs bg-white font-mono"
                    />
                  </label>
                </div>

                {/* Upload Custom B-Roll + Transition */}
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <label className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-zinc-200 bg-white hover:bg-zinc-100 text-xs font-semibold text-zinc-900 cursor-pointer">
                    {uploadingBroll ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <Upload className="w-3.5 h-3.5" />
                    )}
                    Upload B-Roll Video / Image
                    <input
                      type="file"
                      accept="video/*,image/*"
                      className="hidden"
                      onChange={(e) => {
                        const f = e.target.files?.[0];
                        if (f) handleUploadBrollFile(f);
                        e.target.value = '';
                      }}
                    />
                  </label>

                  <div className="w-36">
                    <RangeControl
                      label="Crossfade"
                      value={selectedBroll.transitionDuration}
                      min={0.08}
                      max={0.6}
                      step={0.02}
                      format={(v) => `${v.toFixed(2)}s`}
                      onChange={(v) => updateSelectedBroll({ transitionDuration: v })}
                    />
                  </div>
                </div>

                {/* Stock Media Search */}
                <div className="space-y-2 pt-2 border-t border-zinc-200">
                  <div className="flex gap-1.5">
                    <input
                      type="text"
                      value={stockQuery || selectedBroll.query}
                      onChange={(e) => setStockQuery(e.target.value)}
                      placeholder="Search stock videos/photos..."
                      className="flex-1 px-2.5 py-1.5 rounded-md border border-zinc-200 text-xs bg-white"
                    />
                    <button
                      type="button"
                      disabled={stockSearching}
                      onClick={() => handleStockSearch()}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md bg-zinc-950 text-white text-xs font-semibold hover:bg-zinc-800 cursor-pointer disabled:opacity-60"
                    >
                      {stockSearching ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      ) : (
                        <Search className="w-3.5 h-3.5" />
                      )}
                      Search Stock
                    </button>
                  </div>
                  {stockNotice && (
                    <p className="text-[11px] text-zinc-500">{stockNotice}</p>
                  )}
                  {stockResults.length > 0 && (
                    <div className="grid grid-cols-3 gap-2 max-h-44 overflow-y-auto pt-1">
                      {stockResults.map((sr) => (
                        <button
                          key={sr.id}
                          type="button"
                          onClick={() => handleAttachStockItem(sr)}
                          className="group relative rounded-md overflow-hidden border border-zinc-200 aspect-video bg-zinc-900 cursor-pointer text-left"
                        >
                          {sr.thumbUrl && (
                            <img
                              src={sr.thumbUrl}
                              alt={sr.title}
                              className="w-full h-full object-cover group-hover:scale-105 transition-transform"
                            />
                          )}
                          <span className="absolute inset-x-0 bottom-0 bg-black/70 text-white text-[10px] px-1.5 py-0.5 truncate">
                            {sr.provider} · {sr.mediaKind}
                          </span>
                        </button>
                      ))}
                    </div>
                  )}
                </div>

                {/* AI Image B-Roll Generation */}
                <div className="space-y-1.5 pt-2 border-t border-zinc-200">
                  <div className="flex gap-1.5">
                    <input
                      type="text"
                      value={aiImagePrompt || selectedBroll.query}
                      onChange={(e) => setAiImagePrompt(e.target.value)}
                      placeholder="Prompt Gemini AI cutaway visual..."
                      className="flex-1 px-2.5 py-1.5 rounded-md border border-zinc-200 text-xs bg-white"
                    />
                    <button
                      type="button"
                      disabled={generatingAiBroll}
                      onClick={handleGenerateAiBroll}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md border border-zinc-950 bg-white hover:bg-zinc-100 text-zinc-950 text-xs font-semibold cursor-pointer disabled:opacity-60"
                    >
                      {generatingAiBroll ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      ) : (
                        <Wand2 className="w-3.5 h-3.5" />
                      )}
                      AI Visual
                    </button>
                  </div>
                </div>
              </div>
            )}
          </div>
        )}

        {/* ================= SUBTITLES & WORD-LEVEL KARAOKE ================= */}
        {activeTab === 'subtitles' && (
          <div className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="text-xs font-semibold text-zinc-950">
                  Podcast Subtitles &amp; Karaoke Word Highlighting
                </h3>
                <p className="text-[11px] text-zinc-500">
                  Bold uppercase white captions with active-word highlight and exact word sync.
                </p>
              </div>
              <label className="inline-flex items-center gap-2 text-xs font-semibold text-zinc-950 cursor-pointer">
                <input
                  type="checkbox"
                  checked={short.subtitles.enabled}
                  onChange={(e) => updateSub({ enabled: e.target.checked })}
                  className="accent-zinc-950 w-4 h-4 cursor-pointer"
                />
                Enabled
              </label>
            </div>

            {/* Active Word Highlight Color Presets + Custom Pickers */}
            <div className="rounded-lg border border-zinc-200 p-3 space-y-2.5 bg-zinc-50/50">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-[11px] font-semibold text-zinc-900">
                  Active Word Highlight Color
                </span>
                <div className="flex flex-wrap items-center gap-1.5">
                  {PODCAST_HIGHLIGHT_PRESETS.map((p) => {
                    const active =
                      !short.subtitles.dynamicWordColors &&
                      short.subtitles.activeWordColor.toUpperCase() === p.hex.toUpperCase();
                    return (
                      <button
                        key={p.id}
                        type="button"
                        onClick={() => updateSub({ activeWordColor: p.hex, dynamicWordColors: false })}
                        className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md border text-[11px] font-semibold cursor-pointer ${
                          active
                            ? 'border-zinc-950 bg-zinc-950 text-white'
                            : 'border-zinc-200 bg-white text-zinc-800 hover:bg-zinc-100'
                        }`}
                      >
                        <span
                          className="w-2.5 h-2.5 rounded-full border border-black/20"
                          style={{ backgroundColor: p.hex }}
                        />
                        {p.label}
                      </button>
                    );
                  })}
                  <button
                    type="button"
                    onClick={() =>
                      updateSub({ dynamicWordColors: !short.subtitles.dynamicWordColors })
                    }
                    className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md border text-[11px] font-semibold cursor-pointer ${
                      short.subtitles.dynamicWordColors
                        ? 'border-zinc-950 bg-zinc-950 text-white'
                        : 'border-zinc-200 bg-white text-zinc-800 hover:bg-zinc-100'
                    }`}
                  >
                    <span
                      className="w-2.5 h-2.5 rounded-full border border-black/20"
                      style={{
                        background:
                          'linear-gradient(135deg, #FACC15 0%, #22C55E 50%, #A855F7 100%)',
                      }}
                    />
                    Mix Cycle
                  </button>
                </div>
              </div>

              <div className="grid grid-cols-3 gap-2.5">
                <label className="space-y-1 text-[11px] font-medium text-zinc-700">
                  <span>Main Text</span>
                  <input
                    type="color"
                    value={short.subtitles.mainTextColor}
                    onChange={(e) => updateSub({ mainTextColor: e.target.value })}
                    className="w-full h-7 p-0.5 rounded border border-zinc-200 cursor-pointer"
                  />
                </label>
                <label className="space-y-1 text-[11px] font-medium text-zinc-700">
                  <span>Active Word</span>
                  <input
                    type="color"
                    value={short.subtitles.activeWordColor}
                    onChange={(e) => updateSub({ activeWordColor: e.target.value })}
                    className="w-full h-7 p-0.5 rounded border border-zinc-200 cursor-pointer"
                  />
                </label>
                <label className="space-y-1 text-[11px] font-medium text-zinc-700">
                  <span>Emphasis Accent</span>
                  <input
                    type="color"
                    value={short.subtitles.secondaryHighlightColor}
                    onChange={(e) => updateSub({ secondaryHighlightColor: e.target.value })}
                    className="w-full h-7 p-0.5 rounded border border-zinc-200 cursor-pointer"
                  />
                </label>
              </div>
            </div>

            {/* Font, Size, Karaoke Animation, Alignment */}
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
              <label className="space-y-1 text-[11px] font-medium text-zinc-700">
                <span>Font Style</span>
                <select
                  value={short.subtitles.fontFamily}
                  onChange={(e) =>
                    updateSub({
                      fontFamily: e.target.value as PodcastShortProject['subtitles']['fontFamily'],
                    })
                  }
                  className="w-full px-2 py-1.5 rounded-md border border-zinc-200 text-xs bg-white"
                >
                  {PODCAST_SUBTITLE_FONTS.map((f) => (
                    <option key={f.id} value={f.id}>
                      {f.label}
                    </option>
                  ))}
                </select>
              </label>

              <label className="space-y-1 text-[11px] font-medium text-zinc-700">
                <span>Karaoke Effect</span>
                <select
                  value={short.subtitles.highlightAnimation}
                  onChange={(e) =>
                    updateSub({
                      highlightAnimation: e.target
                        .value as PodcastShortProject['subtitles']['highlightAnimation'],
                    })
                  }
                  className="w-full px-2 py-1.5 rounded-md border border-zinc-200 text-xs bg-white"
                >
                  <option value="karaoke-color">Color Sweep</option>
                  <option value="karaoke-pop">Pop Scale + Color</option>
                  <option value="karaoke-glow">Active Word Glow</option>
                  <option value="word-fill">Instant Word Fill</option>
                </select>
              </label>

              <label className="space-y-1 text-[11px] font-medium text-zinc-700">
                <span>Max Lines</span>
                <select
                  value={short.subtitles.maxLines}
                  onChange={(e) =>
                    updateSub({ maxLines: Number(e.target.value) === 1 ? 1 : 2 })
                  }
                  className="w-full px-2 py-1.5 rounded-md border border-zinc-200 text-xs bg-white"
                >
                  <option value={2}>2 Compact Lines</option>
                  <option value={1}>1 Punchy Line</option>
                </select>
              </label>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
              <RangeControl
                label="Font Size"
                value={short.subtitles.fontSize}
                min={34}
                max={82}
                step={1}
                format={(v) => `${v}px`}
                onChange={(v) => updateSub({ fontSize: v })}
              />
              <RangeControl
                label="Vertical Pos"
                value={short.subtitles.verticalPosPct}
                min={20}
                max={89}
                step={1}
                format={(v) => `${v}%`}
                onChange={(v) => updateSub({ verticalPosPct: v })}
              />
              <RangeControl
                label="Timing Offset"
                value={short.subtitles.timingOffsetSec}
                min={-0.5}
                max={0.5}
                step={0.02}
                format={(v) => `${v >= 0 ? '+' : ''}${v.toFixed(2)}s`}
                onChange={(v) => updateSub({ timingOffsetSec: v })}
              />
              <RangeControl
                label="Highlight Speed"
                value={short.subtitles.highlightSpeed}
                min={0.6}
                max={1.6}
                step={0.05}
                format={(v) => `${v.toFixed(2)}x`}
                onChange={(v) => updateSub({ highlightSpeed: v })}
              />
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
              <RangeControl
                label="Stroke Width"
                value={short.subtitles.strokeWidth}
                min={0}
                max={9}
                step={0.5}
                format={(v) => `${v}px`}
                onChange={(v) => updateSub({ strokeEnabled: v > 0.1, strokeWidth: v })}
              />
              <RangeControl
                label="Shadow Blur"
                value={short.subtitles.shadowBlur}
                min={0}
                max={24}
                step={1}
                format={(v) => `${v}px`}
                onChange={(v) => updateSub({ shadowEnabled: v > 0, shadowBlur: v })}
              />
              <RangeControl
                label="BG Box Opacity"
                value={short.subtitles.backgroundOpacity}
                min={0}
                max={0.9}
                step={0.05}
                format={(v) => `${Math.round(v * 100)}%`}
                onChange={(v) => updateSub({ backgroundOpacity: v })}
              />
              <div className="flex flex-col justify-end gap-1">
                <label className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-zinc-800 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={short.subtitles.uppercase}
                    onChange={(e) => updateSub({ uppercase: e.target.checked })}
                    className="accent-zinc-950 cursor-pointer"
                  />
                  ALL CAPS
                </label>
                <label className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-zinc-800 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={short.subtitles.glowEnabled}
                    onChange={(e) => updateSub({ glowEnabled: e.target.checked })}
                    className="accent-zinc-950 cursor-pointer"
                  />
                  Active Glow
                </label>
              </div>
            </div>

            {/* Dialogue Turn & Word-Level Transcript Editor */}
            <div className="pt-2 border-t border-zinc-200 space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold text-zinc-950">
                  Dialogue &amp; Word Sync Editor ({short.dialogue.length})
                </span>
                <button
                  type="button"
                  onClick={() => {
                    const last = short.dialogue[short.dialogue.length - 1];
                    const st = last ? Math.min(short.endTime - 1, last.end + 0.1) : short.startTime;
                    const en = Math.min(short.endTime, st + 2.4);
                    const turn: PodcastDialogueTurn = {
                      id: `turn_m_${Date.now().toString(36)}`,
                      speakerId: speakers[0]?.id || 'spk_1',
                      start: Number(st.toFixed(2)),
                      end: Number(en.toFixed(2)),
                      text: 'Add spoken dialogue line here',
                      words: [],
                    };
                    turn.words = resolveTurnWordTimings(turn);
                    onUpdateShort({ dialogue: [...short.dialogue, turn] });
                    onSelectTurn(turn.id);
                  }}
                  className="inline-flex items-center gap-1 px-2 py-1 rounded border border-zinc-200 bg-white hover:bg-zinc-100 text-[11px] font-semibold cursor-pointer"
                >
                  <Plus className="w-3 h-3" />
                  Add Line
                </button>
              </div>

              <div className="space-y-2 max-h-60 overflow-y-auto pr-1">
                {short.dialogue.map((turn) => {
                  const isSel = turn.id === selectedTurn?.id;
                  const wordsExpanded = editingWordsTurnId === turn.id;
                  return (
                    <div
                      key={turn.id}
                      onClick={() => onSelectTurn(turn.id)}
                      className={`rounded-lg border p-2 space-y-1.5 ${
                        isSel ? 'border-zinc-950 bg-zinc-50' : 'border-zinc-200 bg-white'
                      }`}
                    >
                      <div className="flex flex-wrap items-center gap-1.5">
                        <select
                          value={turn.speakerId}
                          onChange={(e) => {
                            onUpdateShort({
                              dialogue: short.dialogue.map((d) =>
                                d.id === turn.id ? { ...d, speakerId: e.target.value } : d
                              ),
                            });
                          }}
                          className="px-1.5 py-0.5 rounded border border-zinc-200 text-[11px] font-semibold bg-white"
                        >
                          {speakers.map((s) => (
                            <option key={s.id} value={s.id}>
                              {s.label}
                            </option>
                          ))}
                        </select>
                        <input
                          type="number"
                          step={0.05}
                          value={turn.start}
                          onChange={(e) => {
                            const ns = Number(e.target.value) || 0;
                            onUpdateShort({
                              dialogue: short.dialogue.map((d) =>
                                d.id === turn.id
                                  ? {
                                      ...d,
                                      start: ns,
                                      words: resolveTurnWordTimings({ ...d, start: ns, words: [] }),
                                    }
                                  : d
                              ),
                            });
                          }}
                          className="w-16 px-1.5 py-0.5 rounded border border-zinc-200 text-[11px] font-mono bg-white"
                        />
                        <span className="text-[10px] text-zinc-400">→</span>
                        <input
                          type="number"
                          step={0.05}
                          value={turn.end}
                          onChange={(e) => {
                            const ne = Number(e.target.value) || turn.start + 0.5;
                            onUpdateShort({
                              dialogue: short.dialogue.map((d) =>
                                d.id === turn.id
                                  ? {
                                      ...d,
                                      end: ne,
                                      words: resolveTurnWordTimings({ ...d, end: ne, words: [] }),
                                    }
                                  : d
                              ),
                            });
                          }}
                          className="w-16 px-1.5 py-0.5 rounded border border-zinc-200 text-[11px] font-mono bg-white"
                        />
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            setEditingWordsTurnId(wordsExpanded ? null : turn.id);
                          }}
                          className="ml-auto text-[10px] font-semibold text-zinc-600 hover:text-zinc-950 underline cursor-pointer"
                        >
                          {wordsExpanded ? 'Hide Words' : `Words (${turn.words.length})`}
                        </button>
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            onUpdateShort({
                              dialogue: short.dialogue.filter((d) => d.id !== turn.id),
                            });
                          }}
                          className="text-zinc-400 hover:text-red-600 cursor-pointer"
                        >
                          <Trash2 className="w-3 h-3" />
                        </button>
                      </div>

                      <div className="flex gap-1.5">
                        <input
                          type="text"
                          value={turn.text}
                          onChange={(e) => {
                            const nextText = e.target.value;
                            onUpdateShort({
                              dialogue: short.dialogue.map((d) =>
                                d.id === turn.id
                                  ? {
                                      ...d,
                                      text: nextText,
                                      words: resolveTurnWordTimings({ ...d, text: nextText, words: [] }),
                                    }
                                  : d
                              ),
                            });
                          }}
                          className="flex-1 px-2 py-1 rounded border border-zinc-200 text-xs bg-white"
                        />
                        <input
                          type="text"
                          value={turn.emphasisWord || ''}
                          placeholder="Emphasis"
                          onChange={(e) => {
                            const val = e.target.value;
                            onUpdateShort({
                              dialogue: short.dialogue.map((d) =>
                                d.id === turn.id ? { ...d, emphasisWord: val || undefined } : d
                              ),
                            });
                          }}
                          className="w-24 px-2 py-1 rounded border border-zinc-200 text-[11px] bg-white"
                          title="Secondary highlight emphasis word"
                        />
                      </div>

                      {wordsExpanded && (
                        <div className="flex flex-wrap gap-1.5 pt-1">
                          {turn.words.map((wd, wIdx) => (
                            <div
                              key={wIdx}
                              className="flex items-center gap-1 rounded border border-zinc-200 bg-white px-1.5 py-0.5 text-[10px]"
                            >
                              <input
                                type="text"
                                value={wd.word}
                                onChange={(e) => {
                                  const nextWords = turn.words.map((xw, xi) =>
                                    xi === wIdx ? { ...xw, word: e.target.value } : xw
                                  );
                                  onUpdateShort({
                                    dialogue: short.dialogue.map((d) =>
                                      d.id === turn.id
                                        ? {
                                            ...d,
                                            words: nextWords,
                                            text: nextWords.map((w) => w.word).join(' '),
                                          }
                                        : d
                                    ),
                                  });
                                }}
                                className="w-16 font-semibold focus:outline-none"
                              />
                              <input
                                type="number"
                                step={0.02}
                                value={wd.start}
                                onChange={(e) => {
                                  const nextWords = turn.words.map((xw, xi) =>
                                    xi === wIdx ? { ...xw, start: Number(e.target.value) || 0 } : xw
                                  );
                                  onUpdateShort({
                                    dialogue: short.dialogue.map((d) =>
                                      d.id === turn.id ? { ...d, words: nextWords } : d
                                    ),
                                  });
                                }}
                                className="w-12 font-mono text-zinc-500 focus:outline-none"
                              />
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          </div>
        )}

        {/* ================= PODCAST BRANDING & WATERMARK ================= */}
        {activeTab === 'branding' && (
          <div className="space-y-4">
            <div className="flex items-center justify-between">
              <div>
                <h3 className="text-xs font-semibold text-zinc-950">
                  Podcast Watermark &amp; Branding
                </h3>
                <p className="text-[11px] text-zinc-500">
                  Overlayed non-destructively at export; never baked into original source footage.
                </p>
              </div>
              <label className="inline-flex items-center gap-2 text-xs font-semibold text-zinc-950 cursor-pointer">
                <input
                  type="checkbox"
                  checked={short.watermark.enabled}
                  onChange={(e) => updateWm({ enabled: e.target.checked })}
                  className="accent-zinc-950 w-4 h-4 cursor-pointer"
                />
                Show Watermark
              </label>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
              <label className="space-y-1 text-[11px] font-medium text-zinc-700">
                <span>Podcast Name</span>
                <input
                  type="text"
                  value={short.watermark.podcastName}
                  onChange={(e) => updateWm({ podcastName: e.target.value })}
                  placeholder="THE PODCAST"
                  className="w-full px-2.5 py-1.5 rounded-md border border-zinc-200 text-xs"
                />
              </label>
              <label className="space-y-1 text-[11px] font-medium text-zinc-700">
                <span>Watermark Tagline</span>
                <input
                  type="text"
                  value={short.watermark.watermarkText}
                  onChange={(e) => updateWm({ watermarkText: e.target.value })}
                  placeholder="Optional text"
                  className="w-full px-2.5 py-1.5 rounded-md border border-zinc-200 text-xs"
                />
              </label>
              <label className="space-y-1 text-[11px] font-medium text-zinc-700">
                <span>Social Handle</span>
                <input
                  type="text"
                  value={short.watermark.socialHandle}
                  onChange={(e) => updateWm({ socialHandle: e.target.value })}
                  placeholder="@podcastclips"
                  className="w-full px-2.5 py-1.5 rounded-md border border-zinc-200 text-xs"
                />
              </label>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
              <label className="space-y-1 text-[11px] font-medium text-zinc-700">
                <span>Placement</span>
                <select
                  value={short.watermark.position}
                  onChange={(e) =>
                    updateWm({
                      position: e.target.value as PodcastWatermarkConfig['position'],
                    })
                  }
                  className="w-full px-2 py-1.5 rounded-md border border-zinc-200 text-xs bg-white"
                >
                  <option value="below-subtitles">Lower-Center (Reference)</option>
                  <option value="above-subtitles">Above Subtitles</option>
                  <option value="bottom-center">Bottom Edge Center</option>
                  <option value="top-left">Top Left</option>
                  <option value="top-right">Top Right</option>
                  <option value="bottom-left">Bottom Left</option>
                  <option value="bottom-right">Bottom Right</option>
                </select>
              </label>

              <label className="space-y-1 text-[11px] font-medium text-zinc-700">
                <span>Text Color</span>
                <input
                  type="color"
                  value={short.watermark.color}
                  onChange={(e) => updateWm({ color: e.target.value })}
                  className="w-full h-8 p-0.5 rounded border border-zinc-200 cursor-pointer"
                />
              </label>

              <RangeControl
                label="Scale"
                value={short.watermark.size}
                min={0.6}
                max={1.8}
                step={0.05}
                format={(v) => `${Math.round(v * 100)}%`}
                onChange={(v) => updateWm({ size: v })}
              />

              <RangeControl
                label="Opacity"
                value={short.watermark.opacity}
                min={0.15}
                max={1.0}
                step={0.05}
                format={(v) => `${Math.round(v * 100)}%`}
                onChange={(v) => updateWm({ opacity: v })}
              />
            </div>

            {/* Logo Upload */}
            <div className="flex flex-wrap items-center gap-3 pt-1">
              <label className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-zinc-200 bg-white hover:bg-zinc-100 text-xs font-semibold text-zinc-900 cursor-pointer">
                <ImagePlus className="w-3.5 h-3.5" />
                {short.watermark.logoDataUrl ? 'Replace Logo PNG' : 'Upload Logo PNG'}
                <input
                  type="file"
                  accept="image/png,image/jpeg,image/webp"
                  className="hidden"
                  onChange={(e) => {
                    const f = e.target.files?.[0];
                    if (!f) return;
                    const reader = new FileReader();
                    reader.onload = () => {
                      if (typeof reader.result === 'string') {
                        updateWm({ logoDataUrl: reader.result });
                      }
                    };
                    reader.readAsDataURL(f);
                    e.target.value = '';
                  }}
                />
              </label>
              {short.watermark.logoDataUrl && (
                <>
                  <img
                    src={short.watermark.logoDataUrl}
                    alt="Podcast Logo"
                    className="h-8 rounded border border-zinc-200 bg-zinc-950 p-1 object-contain"
                  />
                  <button
                    type="button"
                    onClick={() => updateWm({ logoDataUrl: undefined })}
                    className="text-xs text-red-600 hover:text-red-800 font-medium cursor-pointer"
                  >
                    Remove Logo
                  </button>
                </>
              )}
            </div>

            {/* Save & Apply Branding Presets */}
            <div className="pt-3 border-t border-zinc-200 space-y-2.5">
              <p className="text-xs font-semibold text-zinc-950">Branding Presets</p>
              <div className="flex gap-2">
                <input
                  type="text"
                  value={brandPresetName}
                  onChange={(e) => setBrandPresetName(e.target.value)}
                  placeholder="Preset name (e.g. Main Show Watermark)"
                  className="flex-1 px-2.5 py-1.5 rounded-md border border-zinc-200 text-xs"
                />
                <button
                  type="button"
                  onClick={handleSaveBrandingPreset}
                  className="inline-flex items-center gap-1 px-3 py-1.5 rounded-md bg-zinc-950 text-white text-xs font-semibold hover:bg-zinc-800 cursor-pointer"
                >
                  <Check className="w-3.5 h-3.5" />
                  Save Preset
                </button>
              </div>
              {brandingPresets.length > 0 && (
                <div className="flex flex-wrap gap-2">
                  {brandingPresets.map((bp) => (
                    <div
                      key={bp.id}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-200 bg-zinc-50 px-2.5 py-1 text-xs"
                    >
                      <button
                        type="button"
                        onClick={() => onUpdateShort({ watermark: { ...bp.watermark } })}
                        className="font-semibold text-zinc-900 hover:underline cursor-pointer"
                      >
                        {bp.name}
                      </button>
                      <button
                        type="button"
                        onClick={async () => {
                          await apiFetch(`/api/podcast/branding-presets/${bp.id}`, {
                            method: 'DELETE',
                          });
                          onRefreshBrandingPresets();
                        }}
                        className="text-zinc-400 hover:text-red-600 cursor-pointer"
                      >
                        <Trash2 className="w-3 h-3" />
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
};

function RangeControl(props: {
  label: string;
  value: number;
  min: number;
  max: number;
  step: number;
  format: (v: number) => string;
  onChange: (v: number) => void;
}) {
  const { label, value, min, max, step, format, onChange } = props;
  return (
    <label className="space-y-1 block">
      <div className="flex items-center justify-between text-[11px] font-medium text-zinc-700">
        <span>{label}</span>
        <span className="font-mono text-zinc-500 tabular-nums">{format(value)}</span>
      </div>
      <input
        type="range"
        min={min}
        max={max}
        step={step}
        value={value}
        onChange={(e) => onChange(Number(e.target.value))}
        className="w-full accent-zinc-950 cursor-pointer"
      />
    </label>
  );
}
