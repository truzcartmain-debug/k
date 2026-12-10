import React, { useMemo, useState } from 'react';
import { RotateCcw, Sparkles } from 'lucide-react';
import {
  CaptionBeat,
  CaptionPosition,
  CinematicGlowConfig,
  CinematicGlowFontFamily,
  CinematicGlowFontWeight,
  CinematicGlowPresetId,
  CinematicGlowTimingCurve,
  ClipCandidate,
} from '../types';
import {
  buildCinematicGlowWordKey,
  CINEMATIC_GLOW_FONT_OPTIONS,
  CINEMATIC_GLOW_PRESET_META,
  getDefaultCinematicGlowConfig,
  resolveCinematicGlowBeatConfig,
  resolveCinematicGlowConfig,
  splitBeatIntoTwoLines,
} from '../lib/cinematicGlow';

type InspectorTab = 'font' | 'glow' | 'shadow' | 'stroke' | 'animation' | 'color';

interface CinematicGlowControlsProps {
  clip: ClipCandidate;
  currentTime: number;
  onUpdateClip: (patch: Partial<ClipCandidate>) => void;
}

export const CinematicGlowControls: React.FC<CinematicGlowControlsProps> = ({
  clip,
  currentTime,
  onUpdateClip,
}) => {
  const [activeTab, setActiveTab] = useState<InspectorTab>('font');
  const [selectedBeatId, setSelectedBeatId] = useState<string>('');
  const [pendingWordColor, setPendingWordColor] = useState<string>('#6EE7B7');

  const cfg = useMemo(
    () => resolveCinematicGlowConfig(clip.cinematicGlowConfig),
    [clip.cinematicGlowConfig]
  );

  const updateConfig = (patch: Partial<CinematicGlowConfig>) => {
    const merged = resolveCinematicGlowConfig({
      ...cfg,
      ...patch,
    });
    onUpdateClip({ cinematicGlowConfig: merged });
  };

  const applyPreset = (presetId: CinematicGlowPresetId) => {
    onUpdateClip({
      cinematicGlowConfig: getDefaultCinematicGlowConfig(presetId),
    });
  };

  const resetCurrentPreset = () => {
    onUpdateClip({
      cinematicGlowConfig: getDefaultCinematicGlowConfig(cfg.presetId),
    });
  };

  const adjTime = currentTime - (clip.captionOffset || 0);
  const activeBeatAtPlayhead: CaptionBeat | undefined = useMemo(() => {
    return (
      clip.captions.find((b) => adjTime >= b.start && adjTime <= b.end) ||
      clip.captions[0]
    );
  }, [clip.captions, adjTime]);

  const targetBeat: CaptionBeat | undefined = useMemo(() => {
    if (selectedBeatId) {
      const found = clip.captions.find((b) => b.id === selectedBeatId);
      if (found) return found;
    }
    return activeBeatAtPlayhead;
  }, [clip.captions, selectedBeatId, activeBeatAtPlayhead]);

  const targetSplit = useMemo(() => {
    if (!targetBeat) return { line1: '', line2: '' };
    return splitBeatIntoTwoLines(targetBeat);
  }, [targetBeat]);

  const tabs: Array<{ id: InspectorTab; label: string }> = [
    { id: 'font', label: 'Font' },
    { id: 'glow', label: 'Glow' },
    { id: 'shadow', label: 'Shadow' },
    { id: 'stroke', label: 'Stroke' },
    { id: 'animation', label: 'Motion' },
    { id: 'color', label: 'Color' },
  ];

  return (
    <div className="rounded-lg border border-zinc-200 bg-zinc-50 p-3 space-y-3">
      {/* Header + Reference Reset */}
      <div className="flex items-center justify-between gap-2">
        <span className="text-xs font-semibold text-zinc-950 flex items-center gap-1.5">
          <Sparkles className="w-3.5 h-3.5 text-zinc-950" aria-hidden="true" />
          <span>Cinematic Glow Settings</span>
        </span>
        <button
          type="button"
          onClick={resetCurrentPreset}
          className="inline-flex items-center gap-1 text-[11px] font-medium text-zinc-600 hover:text-zinc-950 cursor-pointer"
        >
          <RotateCcw className="w-3 h-3" aria-hidden="true" />
          <span>Reset to Reference Default</span>
        </button>
      </div>

      {/* 3 Built-In Reference Presets + Mix All 3 Styles */}
      <div className="space-y-1.5">
        <div className="flex items-center justify-between gap-2">
          <span className="block text-[11px] font-medium text-zinc-600">
            Reference Style Preset
          </span>
          <button
            type="button"
            aria-pressed={cfg.dynamicTextColors}
            onClick={() => updateConfig({ dynamicTextColors: !cfg.dynamicTextColors })}
            className={`px-2 py-0.5 rounded border text-[10px] font-semibold transition-colors cursor-pointer ${
              cfg.dynamicTextColors
                ? 'bg-zinc-950 text-white border-zinc-950'
                : 'bg-white text-zinc-700 border-zinc-200 hover:border-zinc-400'
            }`}
          >
            {cfg.dynamicTextColors ? 'Auto-Vary Colors: ON' : 'Auto-Vary Colors: OFF'}
          </button>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
          {CINEMATIC_GLOW_PRESET_META.map((preset) => {
            const isSelected = cfg.presetId === preset.id;
            const isMix = preset.id === 'mix-all';
            return (
              <button
                key={preset.id}
                type="button"
                aria-pressed={isSelected}
                onClick={() => applyPreset(preset.id)}
                className={`p-2 rounded-lg border text-left transition-colors cursor-pointer ${
                  isSelected
                    ? 'bg-zinc-950 text-white border-zinc-950'
                    : 'bg-white text-zinc-800 border-zinc-200 hover:border-zinc-400'
                }`}
              >
                <div className="flex items-center justify-between gap-1.5">
                  <span className="text-[11px] font-semibold truncate">{preset.label}</span>
                  {isMix ? (
                    <span className="inline-flex items-center -space-x-1 shrink-0">
                      <span
                        className="w-2.5 h-2.5 rounded-full border border-black/20"
                        style={{ backgroundColor: '#6EE7B7' }}
                      />
                      <span
                        className="w-2.5 h-2.5 rounded-full border border-black/20"
                        style={{ backgroundColor: '#22D3EE' }}
                      />
                      <span
                        className="w-2.5 h-2.5 rounded-full border border-black/20"
                        style={{ backgroundColor: '#A855F7' }}
                      />
                    </span>
                  ) : (
                    <span
                      className="w-2.5 h-2.5 rounded-full shrink-0 border border-black/15"
                      style={{ backgroundColor: preset.accentHex }}
                    />
                  )}
                </div>
                <span
                  className={`block text-[10px] mt-0.5 truncate ${
                    isSelected ? 'text-zinc-300' : 'text-zinc-500'
                  }`}
                >
                  {preset.subtitle}
                </span>
              </button>
            );
          })}
        </div>
      </div>

      {/* Caption Vertical Position */}
      <div className="space-y-1">
        <span className="block text-[11px] font-medium text-zinc-600">Caption Position</span>
        <div className="grid grid-cols-3 gap-1">
          {(['bottom', 'middle', 'top'] as CaptionPosition[]).map((pos) => (
            <button
              key={pos}
              type="button"
              onClick={() => onUpdateClip({ captionPosition: pos })}
              className={`py-1 rounded text-[11px] capitalize cursor-pointer border ${
                clip.captionPosition === pos
                  ? 'bg-zinc-950 text-white border-zinc-950 font-semibold'
                  : 'bg-white text-zinc-700 border-zinc-200 hover:border-zinc-400'
              }`}
            >
              {pos}
            </button>
          ))}
        </div>
      </div>

      {/* Category Sub-Tabs */}
      <div className="grid grid-cols-3 sm:grid-cols-6 gap-1 pt-1 border-t border-zinc-200">
        {tabs.map((tab) => {
          const active = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => setActiveTab(tab.id)}
              className={`py-1.5 px-1 rounded text-[11px] font-medium transition-colors cursor-pointer border ${
                active
                  ? 'bg-zinc-950 text-white border-zinc-950 font-semibold'
                  : 'bg-white text-zinc-600 border-zinc-200 hover:border-zinc-400'
              }`}
            >
              {tab.label}
            </button>
          );
        })}
      </div>

      {/* FONT CONTROLS */}
      {activeTab === 'font' && (
        <div className="space-y-2.5">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
            <label className="space-y-1">
              <span className="block text-[11px] font-medium text-zinc-600">Line 1 Font</span>
              <select
                value={cfg.line1FontFamily}
                onChange={(e) =>
                  updateConfig({
                    line1FontFamily: e.target.value as CinematicGlowFontFamily,
                  })
                }
                className="w-full rounded border border-zinc-200 bg-white px-2 py-1 text-[11px] text-zinc-950 focus:outline-none focus:border-zinc-950"
              >
                {CINEMATIC_GLOW_FONT_OPTIONS.map((f) => (
                  <option key={f.id} value={f.id}>
                    {f.label}
                  </option>
                ))}
              </select>
            </label>

            <label className="space-y-1">
              <span className="block text-[11px] font-medium text-zinc-600">Line 2 Font</span>
              <select
                value={cfg.line2FontFamily}
                onChange={(e) =>
                  updateConfig({
                    line2FontFamily: e.target.value as CinematicGlowFontFamily,
                  })
                }
                className="w-full rounded border border-zinc-200 bg-white px-2 py-1 text-[11px] text-zinc-950 focus:outline-none focus:border-zinc-950"
              >
                {CINEMATIC_GLOW_FONT_OPTIONS.map((f) => (
                  <option key={f.id} value={f.id}>
                    {f.label}
                  </option>
                ))}
              </select>
            </label>
          </div>

          <div className="grid grid-cols-2 gap-2 items-end">
            <label className="space-y-1">
              <span className="block text-[11px] font-medium text-zinc-600">Font Weight</span>
              <select
                value={cfg.fontWeight}
                onChange={(e) =>
                  updateConfig({ fontWeight: e.target.value as CinematicGlowFontWeight })
                }
                className="w-full rounded border border-zinc-200 bg-white px-2 py-1 text-[11px] text-zinc-950 focus:outline-none focus:border-zinc-950"
              >
                <option value="medium">Medium (500)</option>
                <option value="semibold">SemiBold (600)</option>
                <option value="bold">Bold (700)</option>
                <option value="extrabold">Extra Bold (800)</option>
              </select>
            </label>

            <button
              type="button"
              aria-pressed={cfg.uppercase}
              onClick={() => updateConfig({ uppercase: !cfg.uppercase })}
              className={`py-1.5 px-2 rounded border text-[11px] font-medium flex items-center justify-between gap-1 cursor-pointer ${
                cfg.uppercase
                  ? 'bg-zinc-950 text-white border-zinc-950 font-semibold'
                  : 'bg-white text-zinc-700 border-zinc-200 hover:border-zinc-400'
              }`}
            >
              <span>Text Case</span>
              <span className="font-mono text-[10px]">
                {cfg.uppercase ? 'UPPERCASE' : 'Natural'}
              </span>
            </button>
          </div>

          <div className="grid grid-cols-2 gap-x-3 gap-y-2 text-[11px]">
            <label className="space-y-0.5 col-span-2">
              <div className="flex justify-between text-zinc-600">
                <span>Global Font Size</span>
                <span className="font-mono tabular-nums">{cfg.fontSize.toFixed(2)}x</span>
              </div>
              <input
                type="range"
                min={0.65}
                max={1.65}
                step={0.05}
                value={cfg.fontSize}
                onChange={(e) => updateConfig({ fontSize: Number(e.target.value) })}
                className="w-full accent-zinc-950"
              />
            </label>

            <label className="space-y-0.5">
              <div className="flex justify-between text-zinc-600">
                <span>First Line Size</span>
                <span className="font-mono tabular-nums">{cfg.line1Size.toFixed(2)}x</span>
              </div>
              <input
                type="range"
                min={0.6}
                max={1.5}
                step={0.02}
                value={cfg.line1Size}
                onChange={(e) => updateConfig({ line1Size: Number(e.target.value) })}
                className="w-full accent-zinc-950"
              />
            </label>

            <label className="space-y-0.5">
              <div className="flex justify-between text-zinc-600">
                <span>Second Line Size</span>
                <span className="font-mono tabular-nums">{cfg.line2Size.toFixed(2)}x</span>
              </div>
              <input
                type="range"
                min={0.6}
                max={1.8}
                step={0.02}
                value={cfg.line2Size}
                onChange={(e) => updateConfig({ line2Size: Number(e.target.value) })}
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
                onChange={(e) => updateConfig({ letterSpacing: Number(e.target.value) })}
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
                min={-6}
                max={36}
                step={1}
                value={cfg.lineSpacing}
                onChange={(e) => updateConfig({ lineSpacing: Number(e.target.value) })}
                className="w-full accent-zinc-950"
              />
            </label>
          </div>
        </div>
      )}

      {/* GLOW CONTROLS */}
      {activeTab === 'glow' && (
        <div className="space-y-2.5">
          <div className="grid grid-cols-2 gap-1.5">
            <button
              type="button"
              aria-pressed={cfg.glowEnabled}
              onClick={() => updateConfig({ glowEnabled: !cfg.glowEnabled })}
              className={`py-1.5 px-2 rounded border text-[11px] font-medium flex items-center justify-between gap-1 cursor-pointer ${
                cfg.glowEnabled
                  ? 'bg-zinc-950 text-white border-zinc-950 font-semibold'
                  : 'bg-white text-zinc-600 border-zinc-200 hover:border-zinc-400'
              }`}
            >
              <span>Glow Effect</span>
              <span className="font-mono text-[10px]">{cfg.glowEnabled ? 'ON' : 'OFF'}</span>
            </button>

            <button
              type="button"
              aria-pressed={cfg.separateGlowPerLine}
              onClick={() =>
                updateConfig({ separateGlowPerLine: !cfg.separateGlowPerLine })
              }
              className={`py-1.5 px-2 rounded border text-[11px] font-medium flex items-center justify-between gap-1 cursor-pointer ${
                cfg.separateGlowPerLine
                  ? 'bg-zinc-950 text-white border-zinc-950 font-semibold'
                  : 'bg-white text-zinc-600 border-zinc-200 hover:border-zinc-400'
              }`}
            >
              <span className="truncate">Per-Line Glow</span>
              <span className="font-mono text-[10px]">
                {cfg.separateGlowPerLine ? 'ON' : 'SYNC'}
              </span>
            </button>
          </div>

          {cfg.separateGlowPerLine ? (
            <div className="grid grid-cols-2 gap-2">
              <label className="space-y-1">
                <span className="block text-[11px] font-medium text-zinc-600">
                  Line 1 Glow Color
                </span>
                <div className="flex items-center gap-1.5 rounded border border-zinc-200 bg-white px-2 py-1">
                  <input
                    type="color"
                    value={cfg.line1GlowColor}
                    onChange={(e) => updateConfig({ line1GlowColor: e.target.value })}
                    className="w-5 h-5 rounded border-0 bg-transparent p-0 cursor-pointer"
                  />
                  <span className="text-[11px] font-mono text-zinc-700">
                    {cfg.line1GlowColor}
                  </span>
                </div>
              </label>
              <label className="space-y-1">
                <span className="block text-[11px] font-medium text-zinc-600">
                  Line 2 Glow Color
                </span>
                <div className="flex items-center gap-1.5 rounded border border-zinc-200 bg-white px-2 py-1">
                  <input
                    type="color"
                    value={cfg.line2GlowColor}
                    onChange={(e) => updateConfig({ line2GlowColor: e.target.value })}
                    className="w-5 h-5 rounded border-0 bg-transparent p-0 cursor-pointer"
                  />
                  <span className="text-[11px] font-mono text-zinc-700">
                    {cfg.line2GlowColor}
                  </span>
                </div>
              </label>
            </div>
          ) : (
            <label className="space-y-1 block">
              <span className="block text-[11px] font-medium text-zinc-600">
                Unified Glow Color
              </span>
              <div className="flex items-center gap-1.5 rounded border border-zinc-200 bg-white px-2 py-1">
                <input
                  type="color"
                  value={cfg.glowColor}
                  onChange={(e) =>
                    updateConfig({
                      glowColor: e.target.value,
                      line1GlowColor: e.target.value,
                      line2GlowColor: e.target.value,
                    })
                  }
                  className="w-5 h-5 rounded border-0 bg-transparent p-0 cursor-pointer"
                />
                <span className="text-[11px] font-mono text-zinc-700">{cfg.glowColor}</span>
              </div>
            </label>
          )}

          <div className="grid grid-cols-2 gap-x-3 gap-y-2 text-[11px]">
            <label className="space-y-0.5">
              <div className="flex justify-between text-zinc-600">
                <span>Glow Intensity</span>
                <span className="font-mono tabular-nums">
                  {Math.round(cfg.glowIntensity * 100)}%
                </span>
              </div>
              <input
                type="range"
                min={0}
                max={2.2}
                step={0.05}
                value={cfg.glowIntensity}
                onChange={(e) => updateConfig({ glowIntensity: Number(e.target.value) })}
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
                max={36}
                step={1}
                value={cfg.glowRadius}
                onChange={(e) => updateConfig({ glowRadius: Number(e.target.value) })}
                className="w-full accent-zinc-950"
              />
            </label>

            <label className="space-y-0.5">
              <div className="flex justify-between text-zinc-600">
                <span>Glow Spread</span>
                <span className="font-mono tabular-nums">{cfg.glowSpread.toFixed(2)}x</span>
              </div>
              <input
                type="range"
                min={0.3}
                max={2.0}
                step={0.05}
                value={cfg.glowSpread}
                onChange={(e) => updateConfig({ glowSpread: Number(e.target.value) })}
                className="w-full accent-zinc-950"
              />
            </label>

            <label className="space-y-0.5">
              <div className="flex justify-between text-zinc-600">
                <span>Glow Opacity</span>
                <span className="font-mono tabular-nums">
                  {Math.round(cfg.glowOpacity * 100)}%
                </span>
              </div>
              <input
                type="range"
                min={0}
                max={1.0}
                step={0.02}
                value={cfg.glowOpacity}
                onChange={(e) => updateConfig({ glowOpacity: Number(e.target.value) })}
                className="w-full accent-zinc-950"
              />
            </label>

            <label className="space-y-0.5 col-span-2">
              <div className="flex justify-between text-zinc-600">
                <span>Glow Blur</span>
                <span className="font-mono tabular-nums">{Math.round(cfg.glowBlur)}px</span>
              </div>
              <input
                type="range"
                min={0}
                max={32}
                step={1}
                value={cfg.glowBlur}
                onChange={(e) => updateConfig({ glowBlur: Number(e.target.value) })}
                className="w-full accent-zinc-950"
              />
            </label>
          </div>
        </div>
      )}

      {/* SHADOW CONTROLS */}
      {activeTab === 'shadow' && (
        <div className="space-y-2.5">
          <div className="grid grid-cols-2 gap-2 items-center">
            <button
              type="button"
              aria-pressed={cfg.shadowEnabled}
              onClick={() => updateConfig({ shadowEnabled: !cfg.shadowEnabled })}
              className={`py-1.5 px-2 rounded border text-[11px] font-medium flex items-center justify-between gap-1 cursor-pointer ${
                cfg.shadowEnabled
                  ? 'bg-zinc-950 text-white border-zinc-950 font-semibold'
                  : 'bg-white text-zinc-600 border-zinc-200 hover:border-zinc-400'
              }`}
            >
              <span>Drop Shadow</span>
              <span className="font-mono text-[10px]">{cfg.shadowEnabled ? 'ON' : 'OFF'}</span>
            </button>

            <div className="flex items-center gap-1.5 rounded border border-zinc-200 bg-white px-2 py-1">
              <input
                type="color"
                aria-label="Shadow color"
                value={cfg.shadowColor}
                onChange={(e) => updateConfig({ shadowColor: e.target.value })}
                className="w-5 h-5 rounded border-0 bg-transparent p-0 cursor-pointer"
              />
              <span className="text-[11px] font-mono text-zinc-700">{cfg.shadowColor}</span>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-x-3 gap-y-2 text-[11px]">
            <label className="space-y-0.5">
              <div className="flex justify-between text-zinc-600">
                <span>Shadow Opacity</span>
                <span className="font-mono tabular-nums">
                  {Math.round(cfg.shadowOpacity * 100)}%
                </span>
              </div>
              <input
                type="range"
                min={0}
                max={1.0}
                step={0.02}
                value={cfg.shadowOpacity}
                onChange={(e) => updateConfig({ shadowOpacity: Number(e.target.value) })}
                className="w-full accent-zinc-950"
              />
            </label>

            <label className="space-y-0.5">
              <div className="flex justify-between text-zinc-600">
                <span>Shadow Blur</span>
                <span className="font-mono tabular-nums">{Math.round(cfg.shadowBlur)}px</span>
              </div>
              <input
                type="range"
                min={0}
                max={24}
                step={1}
                value={cfg.shadowBlur}
                onChange={(e) => updateConfig({ shadowBlur: Number(e.target.value) })}
                className="w-full accent-zinc-950"
              />
            </label>

            <label className="space-y-0.5">
              <div className="flex justify-between text-zinc-600">
                <span>Shadow X Offset</span>
                <span className="font-mono tabular-nums">{Math.round(cfg.shadowOffsetX)}px</span>
              </div>
              <input
                type="range"
                min={-16}
                max={16}
                step={1}
                value={cfg.shadowOffsetX}
                onChange={(e) => updateConfig({ shadowOffsetX: Number(e.target.value) })}
                className="w-full accent-zinc-950"
              />
            </label>

            <label className="space-y-0.5">
              <div className="flex justify-between text-zinc-600">
                <span>Shadow Y Offset</span>
                <span className="font-mono tabular-nums">{Math.round(cfg.shadowOffsetY)}px</span>
              </div>
              <input
                type="range"
                min={-16}
                max={16}
                step={1}
                value={cfg.shadowOffsetY}
                onChange={(e) => updateConfig({ shadowOffsetY: Number(e.target.value) })}
                className="w-full accent-zinc-950"
              />
            </label>
          </div>
        </div>
      )}

      {/* STROKE CONTROLS */}
      {activeTab === 'stroke' && (
        <div className="space-y-2.5">
          <div className="grid grid-cols-2 gap-2 items-center">
            <button
              type="button"
              aria-pressed={cfg.strokeEnabled}
              onClick={() => updateConfig({ strokeEnabled: !cfg.strokeEnabled })}
              className={`py-1.5 px-2 rounded border text-[11px] font-medium flex items-center justify-between gap-1 cursor-pointer ${
                cfg.strokeEnabled
                  ? 'bg-zinc-950 text-white border-zinc-950 font-semibold'
                  : 'bg-white text-zinc-600 border-zinc-200 hover:border-zinc-400'
              }`}
            >
              <span>Text Stroke</span>
              <span className="font-mono text-[10px]">{cfg.strokeEnabled ? 'ON' : 'OFF'}</span>
            </button>

            <div className="flex items-center gap-1.5 rounded border border-zinc-200 bg-white px-2 py-1">
              <input
                type="color"
                aria-label="Stroke color"
                value={cfg.strokeColor}
                onChange={(e) => updateConfig({ strokeColor: e.target.value })}
                className="w-5 h-5 rounded border-0 bg-transparent p-0 cursor-pointer"
              />
              <span className="text-[11px] font-mono text-zinc-700">{cfg.strokeColor}</span>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-x-3 gap-y-2 text-[11px]">
            <label className="space-y-0.5">
              <div className="flex justify-between text-zinc-600">
                <span>Stroke Thickness</span>
                <span className="font-mono tabular-nums">
                  {cfg.strokeThickness.toFixed(1)}px
                </span>
              </div>
              <input
                type="range"
                min={0}
                max={6}
                step={0.2}
                value={cfg.strokeThickness}
                onChange={(e) => updateConfig({ strokeThickness: Number(e.target.value) })}
                className="w-full accent-zinc-950"
              />
            </label>

            <label className="space-y-0.5">
              <div className="flex justify-between text-zinc-600">
                <span>Stroke Opacity</span>
                <span className="font-mono tabular-nums">
                  {Math.round(cfg.strokeOpacity * 100)}%
                </span>
              </div>
              <input
                type="range"
                min={0}
                max={1.0}
                step={0.02}
                value={cfg.strokeOpacity}
                onChange={(e) => updateConfig({ strokeOpacity: Number(e.target.value) })}
                className="w-full accent-zinc-950"
              />
            </label>
          </div>
        </div>
      )}

      {/* ANIMATION & LIGHTNING GRAPHIC CONTROLS */}
      {activeTab === 'animation' && (
        <div className="space-y-2.5">
          <div className="grid grid-cols-2 gap-x-3 gap-y-2 text-[11px]">
            <label className="space-y-0.5">
              <div className="flex justify-between text-zinc-600">
                <span>Word Reveal Speed</span>
                <span className="font-mono tabular-nums">
                  {cfg.wordRevealSpeed.toFixed(2)}x
                </span>
              </div>
              <input
                type="range"
                min={0.4}
                max={2.2}
                step={0.05}
                value={cfg.wordRevealSpeed}
                onChange={(e) => updateConfig({ wordRevealSpeed: Number(e.target.value) })}
                className="w-full accent-zinc-950"
              />
            </label>

            <label className="space-y-0.5">
              <div className="flex justify-between text-zinc-600">
                <span>Glow Transition Speed</span>
                <span className="font-mono tabular-nums">
                  {cfg.glowTransitionSpeed.toFixed(2)}x
                </span>
              </div>
              <input
                type="range"
                min={0.4}
                max={2.0}
                step={0.05}
                value={cfg.glowTransitionSpeed}
                onChange={(e) =>
                  updateConfig({ glowTransitionSpeed: Number(e.target.value) })
                }
                className="w-full accent-zinc-950"
              />
            </label>

            <label className="space-y-0.5">
              <div className="flex justify-between text-zinc-600">
                <span>Entrance Duration</span>
                <span className="font-mono tabular-nums">
                  {cfg.entranceDuration.toFixed(2)}s
                </span>
              </div>
              <input
                type="range"
                min={0.08}
                max={0.8}
                step={0.02}
                value={cfg.entranceDuration}
                onChange={(e) => updateConfig({ entranceDuration: Number(e.target.value) })}
                className="w-full accent-zinc-950"
              />
            </label>

            <label className="space-y-0.5">
              <div className="flex justify-between text-zinc-600">
                <span>Exit Duration</span>
                <span className="font-mono tabular-nums">{cfg.exitDuration.toFixed(2)}s</span>
              </div>
              <input
                type="range"
                min={0.1}
                max={0.9}
                step={0.02}
                value={cfg.exitDuration}
                onChange={(e) => updateConfig({ exitDuration: Number(e.target.value) })}
                className="w-full accent-zinc-950"
              />
            </label>

            <label className="space-y-0.5">
              <div className="flex justify-between text-zinc-600">
                <span>Hold Duration</span>
                <span className="font-mono tabular-nums">{cfg.holdDuration.toFixed(2)}s</span>
              </div>
              <input
                type="range"
                min={0.15}
                max={2.5}
                step={0.05}
                value={cfg.holdDuration}
                onChange={(e) => updateConfig({ holdDuration: Number(e.target.value) })}
                className="w-full accent-zinc-950"
              />
            </label>

            <label className="space-y-0.5">
              <span className="block text-zinc-600">Animation Timing</span>
              <select
                value={cfg.animationTiming}
                onChange={(e) =>
                  updateConfig({
                    animationTiming: e.target.value as CinematicGlowTimingCurve,
                  })
                }
                className="w-full rounded border border-zinc-200 bg-white px-2 py-1 text-[11px] text-zinc-950 focus:outline-none focus:border-zinc-950"
              >
                <option value="ease-out">Ease Out (Reference)</option>
                <option value="ease-in-out">Ease In-Out</option>
                <option value="linear">Linear</option>
              </select>
            </label>
          </div>

          {/* Optional Decorative Hammer / Lightning Graphic */}
          <div className="pt-2 border-t border-zinc-200 space-y-2">
            <button
              type="button"
              aria-pressed={cfg.lightningGraphicEnabled}
              onClick={() =>
                updateConfig({ lightningGraphicEnabled: !cfg.lightningGraphicEnabled })
              }
              className={`w-full py-1.5 px-2 rounded border text-[11px] font-medium flex items-center justify-between gap-1 cursor-pointer ${
                cfg.lightningGraphicEnabled
                  ? 'bg-zinc-950 text-white border-zinc-950 font-semibold'
                  : 'bg-white text-zinc-600 border-zinc-200 hover:border-zinc-400'
              }`}
            >
              <span>Lightning Hammer Graphic (Optional)</span>
              <span className="font-mono text-[10px]">
                {cfg.lightningGraphicEnabled ? 'ON' : 'OFF'}
              </span>
            </button>

            {cfg.lightningGraphicEnabled && (
              <div className="grid grid-cols-3 gap-2 text-[11px]">
                <label className="space-y-0.5">
                  <div className="flex justify-between text-zinc-600">
                    <span>Scale</span>
                    <span className="font-mono tabular-nums">
                      {cfg.lightningGraphicScale.toFixed(2)}x
                    </span>
                  </div>
                  <input
                    type="range"
                    min={0.5}
                    max={1.8}
                    step={0.05}
                    value={cfg.lightningGraphicScale}
                    onChange={(e) =>
                      updateConfig({ lightningGraphicScale: Number(e.target.value) })
                    }
                    className="w-full accent-zinc-950"
                  />
                </label>

                <label className="space-y-0.5">
                  <div className="flex justify-between text-zinc-600">
                    <span>X Shift</span>
                    <span className="font-mono tabular-nums">
                      {Math.round(cfg.lightningGraphicOffsetX)}
                    </span>
                  </div>
                  <input
                    type="range"
                    min={-80}
                    max={80}
                    step={2}
                    value={cfg.lightningGraphicOffsetX}
                    onChange={(e) =>
                      updateConfig({ lightningGraphicOffsetX: Number(e.target.value) })
                    }
                    className="w-full accent-zinc-950"
                  />
                </label>

                <label className="space-y-0.5">
                  <div className="flex justify-between text-zinc-600">
                    <span>Y Shift</span>
                    <span className="font-mono tabular-nums">
                      {Math.round(cfg.lightningGraphicOffsetY)}
                    </span>
                  </div>
                  <input
                    type="range"
                    min={-80}
                    max={80}
                    step={2}
                    value={cfg.lightningGraphicOffsetY}
                    onChange={(e) =>
                      updateConfig({ lightningGraphicOffsetY: Number(e.target.value) })
                    }
                    className="w-full accent-zinc-950"
                  />
                </label>
              </div>
            )}
          </div>
        </div>
      )}

      {/* COLOR & PER-WORD COLOR OVERRIDES */}
      {activeTab === 'color' && (
        <div className="space-y-2.5">
          <button
            type="button"
            aria-pressed={cfg.dynamicTextColors}
            onClick={() => updateConfig({ dynamicTextColors: !cfg.dynamicTextColors })}
            className={`w-full py-1.5 px-2.5 rounded border text-[11px] font-semibold flex items-center justify-between cursor-pointer ${
              cfg.dynamicTextColors
                ? 'bg-zinc-950 text-white border-zinc-950'
                : 'bg-white text-zinc-800 border-zinc-200 hover:border-zinc-400'
            }`}
          >
            <span>Vary Text &amp; Glow Color Every Beat</span>
            <span>{cfg.dynamicTextColors ? 'ON' : 'OFF'}</span>
          </button>
          <div className="grid grid-cols-2 gap-2">
            <label className="space-y-1">
              <span className="block text-[11px] font-medium text-zinc-600">
                Main Text Color
              </span>
              <div className="flex items-center gap-1.5 rounded border border-zinc-200 bg-white px-2 py-1">
                <input
                  type="color"
                  value={cfg.mainTextColor}
                  onChange={(e) =>
                    updateConfig({
                      mainTextColor: e.target.value,
                      line1Color: e.target.value,
                    })
                  }
                  className="w-5 h-5 rounded border-0 bg-transparent p-0 cursor-pointer"
                />
                <span className="text-[11px] font-mono text-zinc-700">
                  {cfg.mainTextColor}
                </span>
              </div>
            </label>

            <label className="space-y-1">
              <span className="block text-[11px] font-medium text-zinc-600">
                Secondary Text Color
              </span>
              <div className="flex items-center gap-1.5 rounded border border-zinc-200 bg-white px-2 py-1">
                <input
                  type="color"
                  value={cfg.secondaryTextColor}
                  onChange={(e) =>
                    updateConfig({
                      secondaryTextColor: e.target.value,
                      line2Color: e.target.value,
                    })
                  }
                  className="w-5 h-5 rounded border-0 bg-transparent p-0 cursor-pointer"
                />
                <span className="text-[11px] font-mono text-zinc-700">
                  {cfg.secondaryTextColor}
                </span>
              </div>
            </label>

            <label className="space-y-1">
              <span className="block text-[11px] font-medium text-zinc-600">
                Line 1 Override
              </span>
              <div className="flex items-center gap-1.5 rounded border border-zinc-200 bg-white px-2 py-1">
                <input
                  type="color"
                  value={cfg.line1Color}
                  onChange={(e) => updateConfig({ line1Color: e.target.value })}
                  className="w-5 h-5 rounded border-0 bg-transparent p-0 cursor-pointer"
                />
                <span className="text-[11px] font-mono text-zinc-700">
                  {cfg.line1Color}
                </span>
              </div>
            </label>

            <label className="space-y-1">
              <span className="block text-[11px] font-medium text-zinc-600">
                Line 2 Override
              </span>
              <div className="flex items-center gap-1.5 rounded border border-zinc-200 bg-white px-2 py-1">
                <input
                  type="color"
                  value={cfg.line2Color}
                  onChange={(e) => updateConfig({ line2Color: e.target.value })}
                  className="w-5 h-5 rounded border-0 bg-transparent p-0 cursor-pointer"
                />
                <span className="text-[11px] font-mono text-zinc-700">
                  {cfg.line2Color}
                </span>
              </div>
            </label>
          </div>

          {/* Individual Word Color Overrides */}
          {clip.captions.length > 0 && (
            <div className="pt-2 border-t border-zinc-200 space-y-2">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[11px] font-semibold text-zinc-800">
                  Individual Word Color
                </span>
                {Object.keys(cfg.wordColors).length > 0 && (
                  <button
                    type="button"
                    onClick={() => updateConfig({ wordColors: {} })}
                    className="text-[10px] font-medium text-zinc-500 hover:text-zinc-950 cursor-pointer"
                  >
                    Clear Word Overrides
                  </button>
                )}
              </div>

              <div className="flex items-center gap-2">
                <select
                  aria-label="Select caption beat for word color override"
                  value={targetBeat?.id || ''}
                  onChange={(e) => setSelectedBeatId(e.target.value)}
                  className="flex-1 min-w-0 rounded border border-zinc-200 bg-white px-2 py-1 text-[11px] text-zinc-900"
                >
                  {clip.captions.map((b, i) => (
                    <option key={b.id} value={b.id}>
                      #{i + 1}: {b.text.slice(0, 34)}
                    </option>
                  ))}
                </select>
                <label className="flex items-center gap-1 rounded border border-zinc-200 bg-white px-1.5 py-0.5 text-[10px] text-zinc-600 shrink-0">
                  <span>Paint:</span>
                  <input
                    type="color"
                    value={pendingWordColor}
                    onChange={(e) => setPendingWordColor(e.target.value)}
                    className="w-4 h-4 border-0 bg-transparent p-0 cursor-pointer"
                  />
                </label>
              </div>

              {targetBeat && (() => {
                const targetBeatIdx = Math.max(
                  0,
                  clip.captions.findIndex((b) => b.id === targetBeat.id)
                );
                const beatResolvedCfg = resolveCinematicGlowBeatConfig(cfg, targetBeatIdx);
                return (
                <div className="space-y-1.5 rounded border border-zinc-200 bg-white p-2">
                  {[
                    { lineNum: 1 as const, text: targetSplit.line1, baseHex: beatResolvedCfg.line1Color },
                    { lineNum: 2 as const, text: targetSplit.line2, baseHex: beatResolvedCfg.line2Color },
                  ]
                    .filter((ln) => ln.text.trim().length > 0)
                    .map((ln) => {
                      const words = ln.text.trim().split(/\s+/).filter(Boolean);
                      return (
                        <div key={ln.lineNum} className="flex flex-wrap items-center gap-1">
                          <span className="text-[10px] font-mono text-zinc-400 mr-1">
                            L{ln.lineNum}
                          </span>
                          {words.map((w, wIdx) => {
                            const wKey = buildCinematicGlowWordKey(
                              targetBeat.id,
                              ln.lineNum,
                              wIdx
                            );
                            const customHex = cfg.wordColors[wKey];
                            const effectiveHex = customHex || ln.baseHex;
                            return (
                              <button
                                key={wKey}
                                type="button"
                                title={
                                  customHex
                                    ? 'Click to apply paint color (Shift/Right-click to clear)'
                                    : 'Click to paint this word'
                                }
                                onClick={() => {
                                  const nextMap = { ...cfg.wordColors };
                                  if (customHex?.toUpperCase() === pendingWordColor.toUpperCase()) {
                                    delete nextMap[wKey];
                                  } else {
                                    nextMap[wKey] = pendingWordColor.toUpperCase();
                                  }
                                  updateConfig({ wordColors: nextMap });
                                }}
                                onContextMenu={(e) => {
                                  e.preventDefault();
                                  if (customHex) {
                                    const nextMap = { ...cfg.wordColors };
                                    delete nextMap[wKey];
                                    updateConfig({ wordColors: nextMap });
                                  }
                                }}
                                className={`px-1.5 py-0.5 rounded text-[11px] font-medium border cursor-pointer flex items-center gap-1 ${
                                  customHex
                                    ? 'border-zinc-950 bg-zinc-900 text-white'
                                    : 'border-zinc-200 bg-zinc-50 text-zinc-800 hover:border-zinc-400'
                                }`}
                              >
                                <span
                                  className="w-2 h-2 rounded-full border border-black/20 shrink-0"
                                  style={{ backgroundColor: effectiveHex }}
                                />
                                <span>{cfg.uppercase ? w.toUpperCase() : w}</span>
                              </button>
                            );
                          })}
                        </div>
                      );
                    })}
                </div>
                );
              })()}
            </div>
          )}
        </div>
      )}
    </div>
  );
};
