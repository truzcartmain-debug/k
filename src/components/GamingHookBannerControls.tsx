import React from 'react';
import {
  AlignCenter,
  AlignLeft,
  AlignRight,
  RotateCcw,
  Sparkles,
} from 'lucide-react';
import type {
  ClipCandidate,
  GamingHookBannerAlign,
  GamingHookBannerConfig,
  GamingHookBannerFont,
  GamingHookBannerWeight,
} from '../types';
import {
  DEFAULT_GAMING_HOOK_BANNER,
  formatHookLinesFromText,
  getGamingHookBannerWindow,
  resolveGamingHookBannerConfig,
} from '../lib/gamingHookBanner';

interface GamingHookBannerControlsProps {
  clip: ClipCandidate;
  onUpdate: (patch: GamingHookBannerConfig) => void;
}

const FONT_OPTIONS: Array<{ id: GamingHookBannerFont; label: string }> = [
  { id: 'Barlow Condensed', label: 'Barlow Condensed (Ref)' },
  { id: 'Bebas Neue', label: 'Bebas Neue' },
  { id: 'Poppins', label: 'Poppins' },
  { id: 'Noto Sans', label: 'Noto Sans' },
  { id: 'Liberation Sans', label: 'Liberation Sans' },
];

const WEIGHT_OPTIONS: Array<{ id: GamingHookBannerWeight; label: string }> = [
  { id: 'semibold', label: 'SemiBold' },
  { id: 'bold', label: 'Bold' },
  { id: 'extrabold', label: 'ExtraBold' },
];

const ALIGN_OPTIONS: Array<{
  id: GamingHookBannerAlign;
  label: string;
  Icon: React.ComponentType<{ className?: string }>;
}> = [
  { id: 'left', label: 'Left', Icon: AlignLeft },
  { id: 'center', label: 'Center', Icon: AlignCenter },
  { id: 'right', label: 'Right', Icon: AlignRight },
];

export const GamingHookBannerControls: React.FC<GamingHookBannerControlsProps> = ({
  clip,
  onUpdate,
}) => {
  const cfg = resolveGamingHookBannerConfig(clip.gamingHookBanner);
  const clipDur = Math.max(0.5, Number((clip.endTime - clip.startTime).toFixed(2)));
  const windowRange = getGamingHookBannerWindow(cfg, clipDur);
  const displayDuration = Number((windowRange.end - windowRange.start).toFixed(1));
  const isFullClipDuration = cfg.duration <= 0;

  const patchCfg = (partial: Partial<GamingHookBannerConfig>) => {
    onUpdate({
      ...cfg,
      ...partial,
    });
  };

  const toggleEnabled = () => {
    if (!cfg.enabled && !clip.gamingHookBanner) {
      onUpdate({
        ...DEFAULT_GAMING_HOOK_BANNER,
        enabled: true,
      });
      return;
    }
    patchCfg({ enabled: !cfg.enabled });
  };

  return (
    <div className="space-y-3 pt-4 border-t border-zinc-200">
      <div className="flex items-center justify-between gap-2">
        <div>
          <span className="text-xs font-semibold text-zinc-950 block">
            Top Static Hook Banner
          </span>
          <span className="text-[10px] text-zinc-500 block leading-tight">
            Fixed header bar (100% width, zero animation)
          </span>
        </div>
        <button
          type="button"
          role="switch"
          aria-checked={cfg.enabled}
          aria-label="Toggle Top Static Hook Banner"
          onClick={toggleEnabled}
          className={`relative inline-flex h-5 w-9 shrink-0 rounded-full transition-colors cursor-pointer ${
            cfg.enabled ? 'bg-zinc-950' : 'bg-zinc-300'
          }`}
        >
          <span
            className={`inline-block h-4 w-4 transform rounded-full transition-transform mt-[2px] bg-white shadow-xs ${
              cfg.enabled ? 'translate-x-4' : 'translate-x-0.5'
            }`}
          />
        </button>
      </div>

      {cfg.enabled && (
        <div className="space-y-3 rounded-lg border border-zinc-200 bg-zinc-50 p-2.5">
          {/* Hook Text */}
          <div className="space-y-1.5">
            <div className="flex items-center justify-between gap-2">
              <label
                htmlFor="gaming-hook-banner-text"
                className="text-[11px] font-medium text-zinc-700"
              >
                Hook Text (2 lines supported)
              </label>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() =>
                    patchCfg({
                      text: formatHookLinesFromText(clip.hook || clip.title || ''),
                    })
                  }
                  className="inline-flex items-center gap-1 text-[10px] font-medium text-zinc-700 hover:text-zinc-950 cursor-pointer"
                  title="Fill from clip hook"
                >
                  <Sparkles className="w-2.5 h-2.5" aria-hidden="true" />
                  <span>Use Clip Hook</span>
                </button>
                <button
                  type="button"
                  onClick={() => patchCfg({ uppercase: !cfg.uppercase })}
                  className={`px-1.5 py-0.5 rounded text-[10px] font-semibold border cursor-pointer ${
                    cfg.uppercase
                      ? 'bg-zinc-950 text-white border-zinc-950'
                      : 'bg-white text-zinc-600 border-zinc-200'
                  }`}
                >
                  AA
                </button>
              </div>
            </div>
            <textarea
              id="gaming-hook-banner-text"
              rows={2}
              maxLength={160}
              value={cfg.text}
              onChange={(e) => patchCfg({ text: e.target.value })}
              placeholder={"POV: WHEN YOU CAN'T CONTROL\nYOUR RAGE"}
              className="w-full rounded-lg border border-zinc-200 bg-white px-2.5 py-1.5 text-xs font-semibold text-zinc-950 placeholder:text-zinc-400 focus:outline-none focus:border-zinc-950 resize-none"
            />
          </div>

          {/* Font & Weight */}
          <div className="grid grid-cols-2 gap-2">
            <div className="space-y-1">
              <label
                htmlFor="gaming-hook-banner-font"
                className="block text-[10px] font-medium text-zinc-600"
              >
                Font Family
              </label>
              <select
                id="gaming-hook-banner-font"
                value={cfg.fontFamily}
                onChange={(e) =>
                  patchCfg({ fontFamily: e.target.value as GamingHookBannerFont })
                }
                className="w-full rounded-lg border border-zinc-200 bg-white px-2 py-1.5 text-[11px] font-medium text-zinc-900 focus:outline-none focus:border-zinc-950"
              >
                {FONT_OPTIONS.map((f) => (
                  <option key={f.id} value={f.id}>
                    {f.label}
                  </option>
                ))}
              </select>
            </div>
            <div className="space-y-1">
              <span className="block text-[10px] font-medium text-zinc-600">
                Weight
              </span>
              <div className="grid grid-cols-3 gap-1">
                {WEIGHT_OPTIONS.map((w) => (
                  <button
                    key={w.id}
                    type="button"
                    onClick={() => patchCfg({ fontWeight: w.id })}
                    className={`py-1.5 px-1 rounded-md text-[10px] font-semibold border cursor-pointer transition-colors ${
                      cfg.fontWeight === w.id
                        ? 'bg-zinc-950 text-white border-zinc-950'
                        : 'bg-white text-zinc-700 border-zinc-200 hover:border-zinc-400'
                    }`}
                  >
                    {w.label === 'ExtraBold' ? 'ExBold' : w.label === 'SemiBold' ? 'Semi' : 'Bold'}
                  </button>
                ))}
              </div>
            </div>
          </div>

          {/* Text Alignment & Colors */}
          <div className="grid grid-cols-3 gap-2">
            <div className="space-y-1">
              <span className="block text-[10px] font-medium text-zinc-600">
                Align
              </span>
              <div className="grid grid-cols-3 gap-1">
                {ALIGN_OPTIONS.map(({ id, label, Icon }) => (
                  <button
                    key={id}
                    type="button"
                    aria-label={`Align ${label}`}
                    onClick={() => patchCfg({ textAlign: id })}
                    className={`p-1.5 rounded-md border flex items-center justify-center cursor-pointer transition-colors ${
                      cfg.textAlign === id
                        ? 'bg-zinc-950 text-white border-zinc-950'
                        : 'bg-white text-zinc-700 border-zinc-200 hover:border-zinc-400'
                    }`}
                  >
                    <Icon className="w-3 h-3" aria-hidden="true" />
                  </button>
                ))}
              </div>
            </div>

            <div className="space-y-1">
              <label
                htmlFor="gaming-hook-text-color"
                className="block text-[10px] font-medium text-zinc-600"
              >
                Text Color
              </label>
              <div className="flex items-center gap-1 rounded-md border border-zinc-200 bg-white px-1.5 py-1">
                <input
                  id="gaming-hook-text-color"
                  type="color"
                  value={cfg.textColor}
                  onChange={(e) => patchCfg({ textColor: e.target.value })}
                  className="w-5 h-5 rounded border-0 p-0 cursor-pointer bg-transparent shrink-0"
                />
                <span className="text-[10px] font-mono text-zinc-700 truncate">
                  {cfg.textColor}
                </span>
              </div>
            </div>

            <div className="space-y-1">
              <label
                htmlFor="gaming-hook-bg-color"
                className="block text-[10px] font-medium text-zinc-600"
              >
                Banner Bg
              </label>
              <div className="flex items-center gap-1 rounded-md border border-zinc-200 bg-white px-1.5 py-1">
                <input
                  id="gaming-hook-bg-color"
                  type="color"
                  value={cfg.backgroundColor}
                  onChange={(e) => patchCfg({ backgroundColor: e.target.value })}
                  className="w-5 h-5 rounded border-0 p-0 cursor-pointer bg-transparent shrink-0"
                />
                <span className="text-[10px] font-mono text-zinc-700 truncate">
                  {cfg.backgroundColor}
                </span>
              </div>
            </div>
          </div>

          {/* Typography Sliders */}
          <div className="grid grid-cols-3 gap-2">
            <div className="space-y-1">
              <div className="flex items-center justify-between text-[10px]">
                <span className="text-zinc-600">Size</span>
                <span className="font-mono tabular-nums text-zinc-900">
                  {Math.round(cfg.fontSize)}
                </span>
              </div>
              <input
                type="range"
                aria-label="Banner font size"
                min={18}
                max={64}
                step={1}
                value={cfg.fontSize}
                onChange={(e) => patchCfg({ fontSize: Number(e.target.value) })}
                className="w-full accent-zinc-950 cursor-pointer"
              />
            </div>

            <div className="space-y-1">
              <div className="flex items-center justify-between text-[10px]">
                <span className="text-zinc-600">Spacing</span>
                <span className="font-mono tabular-nums text-zinc-900">
                  {cfg.letterSpacing.toFixed(2)}
                </span>
              </div>
              <input
                type="range"
                aria-label="Banner letter spacing"
                min={-0.02}
                max={0.25}
                step={0.01}
                value={cfg.letterSpacing}
                onChange={(e) => patchCfg({ letterSpacing: Number(e.target.value) })}
                className="w-full accent-zinc-950 cursor-pointer"
              />
            </div>

            <div className="space-y-1">
              <div className="flex items-center justify-between text-[10px]">
                <span className="text-zinc-600">Line Gap</span>
                <span className="font-mono tabular-nums text-zinc-900">
                  {cfg.lineSpacing.toFixed(2)}
                </span>
              </div>
              <input
                type="range"
                aria-label="Banner line spacing"
                min={0.9}
                max={1.6}
                step={0.02}
                value={cfg.lineSpacing}
                onChange={(e) => patchCfg({ lineSpacing: Number(e.target.value) })}
                className="w-full accent-zinc-950 cursor-pointer"
              />
            </div>
          </div>

          {/* Dimensions & X/Y Position */}
          <div className="space-y-2 pt-2 border-t border-zinc-200">
            <div className="flex items-center justify-between">
              <span className="text-[10px] font-semibold text-zinc-700">
                Banner Size &amp; Position
              </span>
              <button
                type="button"
                onClick={() =>
                  patchCfg({
                    heightPct: DEFAULT_GAMING_HOOK_BANNER.heightPct,
                    xPct: 0,
                    yPct: 0,
                  })
                }
                className="inline-flex items-center gap-1 text-[10px] font-medium text-zinc-600 hover:text-zinc-950 cursor-pointer"
              >
                <RotateCcw className="w-2.5 h-2.5" aria-hidden="true" />
                <span>Reset X=0, Y=0</span>
              </button>
            </div>

            <div className="grid grid-cols-3 gap-2">
              <div className="space-y-1">
                <div className="flex items-center justify-between text-[10px]">
                  <span className="text-zinc-600">Height</span>
                  <span className="font-mono tabular-nums text-zinc-900">
                    {cfg.heightPct.toFixed(1)}%
                  </span>
                </div>
                <input
                  type="range"
                  aria-label="Banner height percentage"
                  min={6}
                  max={28}
                  step={0.5}
                  value={cfg.heightPct}
                  onChange={(e) => patchCfg({ heightPct: Number(e.target.value) })}
                  className="w-full accent-zinc-950 cursor-pointer"
                />
              </div>

              <div className="space-y-1">
                <div className="flex items-center justify-between text-[10px]">
                  <span className="text-zinc-600">Pos X</span>
                  <span className="font-mono tabular-nums text-zinc-900">
                    {cfg.xPct.toFixed(0)}%
                  </span>
                </div>
                <input
                  type="range"
                  aria-label="Banner X position"
                  min={-30}
                  max={30}
                  step={0.5}
                  value={cfg.xPct}
                  onChange={(e) => patchCfg({ xPct: Number(e.target.value) })}
                  className="w-full accent-zinc-950 cursor-pointer"
                />
              </div>

              <div className="space-y-1">
                <div className="flex items-center justify-between text-[10px]">
                  <span className="text-zinc-600">Pos Y</span>
                  <span className="font-mono tabular-nums text-zinc-900">
                    {cfg.yPct.toFixed(0)}%
                  </span>
                </div>
                <input
                  type="range"
                  aria-label="Banner Y position"
                  min={0}
                  max={85}
                  step={0.5}
                  value={cfg.yPct}
                  onChange={(e) => patchCfg({ yPct: Number(e.target.value) })}
                  className="w-full accent-zinc-950 cursor-pointer"
                />
              </div>
            </div>
          </div>

          {/* Timing: Start & Duration */}
          <div className="space-y-1.5 pt-2 border-t border-zinc-200">
            <div className="flex items-center justify-between">
              <span className="text-[10px] font-semibold text-zinc-700">
                Timing (Static — No Animation)
              </span>
              <button
                type="button"
                onClick={() => patchCfg({ startTime: 0, duration: 0 })}
                className={`text-[10px] font-medium cursor-pointer ${
                  cfg.startTime === 0 && isFullClipDuration
                    ? 'text-zinc-950 font-semibold underline'
                    : 'text-zinc-600 hover:text-zinc-950'
                }`}
              >
                Full Clip ({clipDur.toFixed(1)}s)
              </button>
            </div>
            <div className="grid grid-cols-2 gap-2 text-[11px]">
              <label className="flex items-center justify-between gap-1.5 bg-white border border-zinc-200 rounded px-2 py-1 text-zinc-600">
                <span>Start (s)</span>
                <input
                  type="number"
                  step={0.1}
                  min={0}
                  max={Math.max(0, Number((clipDur - 0.2).toFixed(1)))}
                  value={Number(windowRange.start.toFixed(1))}
                  onChange={(e) =>
                    patchCfg({
                      startTime: Math.max(0, Number(e.target.value) || 0),
                    })
                  }
                  className="w-14 bg-transparent text-right font-mono text-zinc-950 tabular-nums focus:outline-none"
                />
              </label>
              <label className="flex items-center justify-between gap-1.5 bg-white border border-zinc-200 rounded px-2 py-1 text-zinc-600">
                <span>Dur (s)</span>
                <input
                  type="number"
                  step={0.1}
                  min={0.2}
                  max={Number(Math.max(0.2, clipDur - windowRange.start).toFixed(1))}
                  value={displayDuration}
                  onChange={(e) => {
                    const val = Math.max(0.2, Number(e.target.value) || 0.2);
                    patchCfg({
                      duration: val >= clipDur - windowRange.start - 0.05 ? 0 : val,
                    });
                  }}
                  className="w-14 bg-transparent text-right font-mono text-zinc-950 tabular-nums focus:outline-none"
                />
              </label>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
