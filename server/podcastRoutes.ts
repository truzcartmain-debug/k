import express from "express";
import fs from "fs";
import path from "path";
import crypto from "crypto";
import { spawn } from "child_process";
import multer from "multer";
import { Readable } from "stream";
import { GoogleGenAI, Type } from "@google/genai";
import {
  buildAutoCameraShots,
  clampNum,
  computeFullFramePlacement,
  computeSingleSpeakerPlacement,
  computeTwoSpeakerPlacements,
  createDefaultPodcastFx,
  createDefaultPodcastSubtitles,
  createDefaultPodcastWatermark,
  createDefaultSpeakerCutout,
  createDefaultSpeakers,
  evaluatePodcastKaraokeAtTime,
  resolveTurnWordTimings,
} from "../src/lib/podcastStudio.ts";
import type {
  AspectRatio,
  CaptionWord,
  ExportQuality,
  PodcastBrandingPreset,
  PodcastBrollItem,
  PodcastDialogueTurn,
  PodcastFxTrackConfig,
  PodcastShortProject,
  PodcastShotSegment,
  PodcastSpeaker,
  PodcastSubtitleConfig,
  PodcastWatermarkConfig,
  PodcastWorkspaceSession,
} from "../src/types.ts";
import type { AiExecutionMode, runTaskWithFallback as RunTaskFn } from "./aiRouter.ts";

export interface PodcastRoutesDeps {
  WORK_ROOT: string;
  WORK_DIR: string;
  EXPORT_DIR: string;
  FFMPEG_BIN: string;
  FFPROBE_BIN: string;
  getFontsDir: () => string | null;
  ensureFfmpegFonts: () => void;
  projects: Map<string, any>;
  exportsList: any[];
  saveProjects: () => void;
  saveExports: () => void;
  resolveRequestAuth: (req: express.Request) => { user?: { id: string } | null };
  streamFileWithRange: (
    req: express.Request,
    res: express.Response,
    filePath: string,
    contentType: string,
    options?: {
      downloadName?: string;
      maxChunkBytes?: number;
      cacheControl?: string;
    }
  ) => void;
  getOutputDimensions: (
    aspectRatio: AspectRatio,
    quality: ExportQuality
  ) => { outW: number; outH: number };
  analyzeWavSpeechEnvelope: (
    audioPath: string,
    totalDur: number
  ) => Promise<{ speechWindows: Array<{ start: number; end: number }>; vocalOnsets: number[] }>;
  runTaskWithFallback: typeof RunTaskFn;
  getActiveAiMode: (overrideMode?: AiExecutionMode) => AiExecutionMode;
  getAiClientOrNull: () => GoogleGenAI | null;
  sanitizeAiMode: (raw: unknown) => AiExecutionMode;
  clamp: (n: number, min: number, max: number) => number;
  execFileAsync: (
    cmd: string,
    args: string[],
    opts?: Record<string, unknown>
  ) => Promise<{ stdout: string; stderr: string }>;
}

interface PodcastJobState {
  status: "running" | "done" | "error";
  stage: string;
  progress: number;
  error?: string;
  session?: PodcastWorkspaceSession;
  exportRecord?: any;
  updatedAt: number;
}

function safeId(raw: string): string {
  return String(raw || "").replace(/[^a-zA-Z0-9_-]/g, "");
}

function hexToAssColor(hex: string, alpha01 = 1): string {
  const cleaned = String(hex || "#FFFFFF").replace("#", "").trim();
  const full =
    cleaned.length === 3
      ? cleaned
          .split("")
          .map((c) => c + c)
          .join("")
      : cleaned.padEnd(6, "F").slice(0, 6);
  const r = full.slice(0, 2).toUpperCase();
  const g = full.slice(2, 4).toUpperCase();
  const b = full.slice(4, 6).toUpperCase();
  const aByte = Math.round((1 - clampNum(alpha01, 0, 1)) * 255)
    .toString(16)
    .padStart(2, "0")
    .toUpperCase();
  return `&H${aByte}${b}${g}${r}`;
}

function formatAssTime(sec: number): string {
  const s = Math.max(0, sec);
  const hours = Math.floor(s / 3600);
  const mins = Math.floor((s % 3600) / 60);
  const secs = Math.floor(s % 60);
  const cs = Math.floor((s - Math.floor(s)) * 100);
  return `${hours}:${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}.${String(cs).padStart(2, "0")}`;
}

function escapeAssText(text: string): string {
  return String(text || "").replace(/\\/g, "\\\\").replace(/\{/g, "\\{").replace(/\}/g, "\\}");
}

function isSafeRemoteHttpsUrl(rawUrl: string): boolean {
  try {
    const u = new URL(rawUrl);
    if (u.protocol !== "https:") return false;
    const h = u.hostname.toLowerCase();
    if (
      h === "localhost" ||
      h === "127.0.0.1" ||
      h === "::1" ||
      h.endsWith(".local") ||
      /^10\./.test(h) ||
      /^192\.168\./.test(h) ||
      /^169\.254\./.test(h) ||
      /^172\.(1[6-9]|2\d|3[01])\./.test(h)
    ) {
      return false;
    }
    return true;
  } catch {
    return false;
  }
}

function getImageDimensions(filePath: string): { width: number; height: number } | null {
  try {
    const fd = fs.openSync(filePath, "r");
    const buf = Buffer.alloc(65536);
    const bytesRead = fs.readSync(fd, buf, 0, buf.length, 0);
    fs.closeSync(fd);
    if (bytesRead < 24) return null;

    // PNG signature + IHDR
    if (buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47) {
      const w = buf.readUInt32BE(16);
      const h = buf.readUInt32BE(20);
      return w > 0 && h > 0 ? { width: w, height: h } : null;
    }

    // JPEG SOF0/SOF2
    if (buf[0] === 0xff && buf[1] === 0xd8) {
      let pos = 2;
      while (pos + 9 < bytesRead) {
        if (buf[pos] !== 0xff) {
          pos++;
          continue;
        }
        const marker = buf[pos + 1];
        if (marker === 0xd8 || marker === 0xd9 || marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) {
          pos += 2;
          continue;
        }
        const segLen = buf.readUInt16BE(pos + 2);
        if (
          marker === 0xc0 ||
          marker === 0xc1 ||
          marker === 0xc2 ||
          marker === 0xc3
        ) {
          const h = buf.readUInt16BE(pos + 5);
          const w = buf.readUInt16BE(pos + 7);
          return w > 0 && h > 0 ? { width: w, height: h } : null;
        }
        if (segLen < 2) break;
        pos += 2 + segLen;
      }
    }

    // WebP RIFF/VP8X/VP8/VP8L
    if (buf.toString("ascii", 0, 4) === "RIFF" && buf.toString("ascii", 8, 12) === "WEBP") {
      const chunk = buf.toString("ascii", 12, 16);
      if (chunk === "VP8X" && bytesRead >= 30) {
        const w = 1 + (buf[24] | (buf[25] << 8) | (buf[26] << 16));
        const h = 1 + (buf[27] | (buf[28] << 8) | (buf[29] << 16));
        return w > 0 && h > 0 ? { width: w, height: h } : null;
      }
      if (chunk === "VP8 " && bytesRead >= 30) {
        const w = buf.readUInt16LE(26) & 0x3fff;
        const h = buf.readUInt16LE(28) & 0x3fff;
        return w > 0 && h > 0 ? { width: w, height: h } : null;
      }
      if (chunk === "VP8L" && bytesRead >= 25) {
        const bits = buf.readUInt32LE(21);
        const w = (bits & 0x3fff) + 1;
        const h = ((bits >> 14) & 0x3fff) + 1;
        return w > 0 && h > 0 ? { width: w, height: h } : null;
      }
    }
    return null;
  } catch {
    return null;
  }
}

function computePodcastWatermarkLayout(params: {
  outW: number;
  outH: number;
  watermark: PodcastWatermarkConfig;
  subtitles: PodcastSubtitleConfig;
  logoPath?: string | null;
}) {
  const { outW, outH, watermark, subtitles, logoPath } = params;
  const scaleFactor = outH / 1920;
  const sz = clampNum(watermark.size ?? 1.0, 0.5, 2.0);
  const labelParts = [
    watermark.podcastName?.trim(),
    watermark.watermarkText?.trim(),
    watermark.socialHandle?.trim(),
  ].filter(Boolean);
  const label = labelParts.join("  •  ");
  const logoDims = logoPath ? getImageDimensions(logoPath) : null;
  const hasLogo = Boolean(logoPath && fs.existsSync(logoPath));

  const wmFontPx = Math.max(Math.round(18 * scaleFactor), Math.round(22 * sz * scaleFactor));
  const subY = Math.round(clampNum(subtitles.verticalPosPct, 12, 92) * (outH / 100));

  let x = Math.round(outW / 2);
  let y = Math.round(outH * 0.905);
  let align: "left" | "center" | "right" = "center";

  switch (watermark.position) {
    case "above-subtitles":
      y = Math.round(Math.max(48 * scaleFactor, subY - 108 * scaleFactor));
      break;
    case "below-subtitles":
      y = Math.round(Math.min(outH - 44 * scaleFactor, subY + 108 * scaleFactor));
      break;
    case "bottom-center":
      y = Math.round(outH - 42 * scaleFactor);
      break;
    case "top-left":
      x = Math.round(48 * (outW / 1080));
      y = Math.round(64 * scaleFactor);
      align = "left";
      break;
    case "top-right":
      x = Math.round(outW - 48 * (outW / 1080));
      y = Math.round(64 * scaleFactor);
      align = "right";
      break;
    case "bottom-left":
      x = Math.round(48 * (outW / 1080));
      y = Math.round(outH - 64 * scaleFactor);
      align = "left";
      break;
    case "bottom-right":
      x = Math.round(outW - 48 * (outW / 1080));
      y = Math.round(outH - 64 * scaleFactor);
      align = "right";
      break;
  }

  const logoH = hasLogo ? Math.max(14, Math.round(36 * sz * scaleFactor)) : 0;
  const logoAspect = logoDims ? logoDims.width / Math.max(1, logoDims.height) : 1.0;
  const logoW = hasLogo ? Math.max(14, Math.round(logoH * logoAspect)) : 0;
  const gap = hasLogo && label ? Math.round(16 * scaleFactor) : 0;
  const textW = label ? Math.round(label.length * wmFontPx * 0.56) : 0;
  const totalW = logoW + gap + textW;
  const startX =
    align === "left" ? x : align === "right" ? x - totalW : Math.round(x - totalW / 2);

  return {
    label,
    hasLogo,
    wmFontPx,
    align,
    x,
    y,
    startX,
    logoW: logoW & ~1 || logoW,
    logoH: logoH & ~1 || logoH,
    gap,
    textX: Math.round(startX + logoW + gap),
  };
}

function mapAssFontFamily(family: PodcastSubtitleConfig["fontFamily"]): {
  assFont: string;
  scaleX: number;
} {
  switch (family) {
    case "Liberation Serif":
      return { assFont: "Liberation Serif", scaleX: 100 };
    case "Liberation Sans":
      return { assFont: "Liberation Sans", scaleX: 100 };
    case "Bebas Neue":
      return { assFont: "Bebas Neue", scaleX: 100 };
    case "Barlow Condensed":
      return { assFont: "Barlow Condensed", scaleX: 100 };
    case "Poppins":
      return { assFont: "Poppins", scaleX: 100 };
    case "Noto Sans":
    default:
      return { assFont: "Noto Sans", scaleX: 100 };
  }
}

function buildPodcastAssContent(params: {
  outW: number;
  outH: number;
  clipStart: number;
  clipEnd: number;
  dialogue: PodcastDialogueTurn[];
  subtitles: PodcastSubtitleConfig;
  watermark: PodcastWatermarkConfig;
  logoPath?: string | null;
}): string {
  const { outW, outH, clipStart, clipEnd, dialogue, subtitles, watermark, logoPath } = params;
  const { assFont, scaleX } = mapAssFontFamily(subtitles.fontFamily);
  const scaleFactor = outH / 1920;
  const baseFontPx = Math.max(24, Math.round(subtitles.fontSize * scaleFactor));
  const outlinePx = subtitles.strokeEnabled
    ? Number((subtitles.strokeWidth * scaleFactor).toFixed(1))
    : 0;
  const shadowPx = subtitles.shadowEnabled
    ? Number((Math.max(1.5, subtitles.shadowBlur * 0.25) * scaleFactor).toFixed(1))
    : 0;
  const boldFlag = subtitles.bold || subtitles.fontWeight !== "medium" ? -1 : 0;
  const alignCode =
    subtitles.horizontalAlign === "left"
      ? 4
      : subtitles.horizontalAlign === "right"
      ? 6
      : 5;
  const posX =
    subtitles.horizontalAlign === "left"
      ? Math.round(subtitles.safeMarginPx * (outW / 1080))
      : subtitles.horizontalAlign === "right"
      ? Math.round(outW - subtitles.safeMarginPx * (outW / 1080))
      : Math.round(outW / 2);
  const posY = Math.round(clampNum(subtitles.verticalPosPct, 12, 92) * (outH / 100));
  const fspPx = Number((subtitles.letterSpacing * baseFontPx * 0.45).toFixed(1));

  const mainAss = hexToAssColor(subtitles.mainTextColor, 1);
  const outlineAss = hexToAssColor(subtitles.strokeColor, subtitles.strokeEnabled ? 1 : 0);
  const bgBoxAlpha = clampNum(subtitles.backgroundOpacity, 0, 1);
  const backAss =
    bgBoxAlpha > 0.03
      ? hexToAssColor(subtitles.backgroundColor, bgBoxAlpha)
      : hexToAssColor(subtitles.shadowColor, subtitles.shadowOpacity * 0.85);
  const borderStyle = bgBoxAlpha > 0.03 ? 3 : 1;

  const wmLayout = computePodcastWatermarkLayout({
    outW,
    outH,
    watermark,
    subtitles,
    logoPath,
  });
  const wmOp = clampNum(watermark.opacity, 0.1, 1);
  const wmPrimary = hexToAssColor(watermark.color || "#FFFFFF", wmOp);
  const wmOutline = hexToAssColor("#000000", clampNum(wmOp * 0.75, 0.1, 0.8));
  const wmBord = Math.max(1, Number((1.4 * scaleFactor).toFixed(1)));
  const wmShad = Math.max(1, Number((2.0 * scaleFactor).toFixed(1)));

  const lines: string[] = [
    "[Script Info]",
    "ScriptType: v4.00+",
    `PlayResX: ${outW}`,
    `PlayResY: ${outH}`,
    "WrapStyle: 2",
    "ScaledBorderAndShadow: yes",
    "",
    "[V4+ Styles]",
    "Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding",
    `Style: PodcastSub,${assFont},${baseFontPx},${mainAss},${mainAss},${outlineAss},${backAss},${boldFlag},0,0,0,${scaleX},100,${fspPx},0,${borderStyle},${outlinePx},${shadowPx},${alignCode},40,40,40,1`,
    `Style: PodcastBrand,Noto Sans,${wmLayout.wmFontPx},${wmPrimary},${wmPrimary},${wmOutline},&H00000000,-1,0,0,0,100,100,0,0,1,${wmBord},${wmShad},5,24,24,24,1`,
    "",
    "[Events]",
    "Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text",
  ];

  // Build exact word-by-word time slices synchronized to evaluatePodcastKaraokeAtTime
  if (subtitles.enabled && dialogue.length > 0) {
    const step = 1 / 30;
    const clipDur = Math.max(0.2, clipEnd - clipStart);
    const relevantDialogue = dialogue
      .filter((t) => t.end > clipStart - 0.5 && t.start < clipEnd + 0.5)
      .map((t) => ({
        ...t,
        words: resolveTurnWordTimings(t),
      }));

    // Collect change boundaries from exact word timestamps inside relevantDialogue
    const boundariesSet = new Set<number>([0, clipDur]);
    for (const turn of relevantDialogue) {
      const turnStart = clampNum(turn.start + subtitles.timingOffsetSec - clipStart, 0, clipDur);
      const turnEnd = clampNum(turn.end + subtitles.timingOffsetSec - clipStart, 0, clipDur);
      boundariesSet.add(Number(turnStart.toFixed(3)));
      boundariesSet.add(Number(turnEnd.toFixed(3)));
      for (const w of turn.words) {
        const ws = clampNum(w.start + subtitles.timingOffsetSec - clipStart, 0, clipDur);
        const we = clampNum(w.end + subtitles.timingOffsetSec - clipStart, 0, clipDur);
        boundariesSet.add(Number(ws.toFixed(3)));
        boundariesSet.add(Number(we.toFixed(3)));
      }
    }
    const sortedBounds = Array.from(boundariesSet).sort((a, b) => a - b);
    const maxAllowedW = Math.max(120, outW * (clampNum(subtitles.maxWidthPct, 55, 95) / 100));
    const widthFactor =
      subtitles.fontFamily === "Bebas Neue" || subtitles.fontFamily === "Barlow Condensed"
        ? 0.46
        : 0.6;

    for (let i = 0; i < sortedBounds.length - 1; i++) {
      const relS = sortedBounds[i];
      const relE = sortedBounds[i + 1];
      if (relE - relS < step * 0.45) continue;
      const midAbs = clipStart + (relS + relE) / 2;
      const frame = evaluatePodcastKaraokeAtTime({
        dialogue: relevantDialogue,
        timeSec: midAbs,
        cfg: subtitles,
      });
      if (!frame || frame.lines.length === 0) continue;

      let fitScale = 1.0;
      for (const ln of frame.lines) {
        const estW = ln.words.reduce((acc, wd, wi) => {
          const charW = baseFontPx * wd.scale * widthFactor + fspPx;
          return acc + wd.text.length * charW + (wi > 0 ? baseFontPx * 0.28 : 0);
        }, 0);
        if (estW > maxAllowedW) {
          fitScale = Math.min(fitScale, maxAllowedW / estW);
        }
      }

      const lineStrings = frame.lines.map((ln) =>
        ln.words
          .map((w) => {
            const col = hexToAssColor(w.highlightHex, 1);
            const popScaleX = Math.max(40, Math.round(scaleX * w.scale * fitScale));
            const popScaleY = Math.max(40, Math.round(100 * w.scale * fitScale));
            const glowTag =
              w.isActive && subtitles.glowEnabled
                ? `\\3c${hexToAssColor(subtitles.glowColor || w.highlightHex, 1)}\\bord${Math.max(1.5, outlinePx).toFixed(1)}\\blur${(4 * subtitles.glowIntensity).toFixed(1)}`
                : "";
            return `{\\1c${col}\\fscx${popScaleX}\\fscy${popScaleY}${glowTag}}${escapeAssText(w.text)}`;
          })
          .join(" ")
      );

      const textBody = `{\\pos(${posX},${posY})}${lineStrings.join("\\N")}`;
      lines.push(
        `Dialogue: 2,${formatAssTime(relS)},${formatAssTime(relE)},PodcastSub,,0,0,0,,${textBody}`
      );
    }
  }

  // Render Podcast Branding Watermark Text aligned alongside optional logo
  if (watermark.enabled && wmLayout.label) {
    const labelText = escapeAssText(wmLayout.label);
    const wx = wmLayout.hasLogo ? wmLayout.textX : wmLayout.x;
    const assAlign = wmLayout.hasLogo
      ? 4
      : wmLayout.align === "left"
      ? 4
      : wmLayout.align === "right"
      ? 6
      : 5;
    lines.push(
      `Dialogue: 3,0:00:00.00,${formatAssTime(clipEnd - clipStart)},PodcastBrand,,0,0,0,,{\\an${assAlign}\\pos(${wx},${wmLayout.y})}${labelText}`
    );
  }

  return lines.join("\n") + "\n";
}

function readUInt32FrameLengthsAndBuildStream(mattePath: string, minTotalFrames: number): Readable {
  const buf = fs.readFileSync(mattePath);
  const frames: Buffer[] = [];
  let offset = 0;
  while (offset + 4 <= buf.length) {
    const len = buf.readUInt32BE(offset);
    offset += 4;
    if (len <= 0 || offset + len > buf.length) break;
    frames.push(buf.subarray(offset, offset + len));
    offset += len;
  }
  if (frames.length === 0) {
    throw new Error("Matte archive contained no valid frames.");
  }
  while (frames.length < minTotalFrames + 4) {
    frames.push(frames[frames.length - 1]);
  }
  let idx = 0;
  return new Readable({
    read() {
      if (idx >= frames.length) {
        this.push(null);
        return;
      }
      // Push in batches to keep pipe full without blocking event loop
      let ok = true;
      while (ok && idx < frames.length) {
        ok = this.push(frames[idx++]);
      }
    },
  });
}

export function registerPodcastRoutes(app: express.Express, deps: PodcastRoutesDeps) {
  const {
    WORK_ROOT,
    WORK_DIR,
    EXPORT_DIR,
    FFMPEG_BIN,
    getFontsDir,
    ensureFfmpegFonts,
    projects,
    exportsList,
    saveProjects,
    saveExports,
    resolveRequestAuth,
    streamFileWithRange,
    getOutputDimensions,
    analyzeWavSpeechEnvelope,
    runTaskWithFallback,
    getActiveAiMode,
    getAiClientOrNull,
    sanitizeAiMode,
    clamp,
    execFileAsync,
  } = deps;

  const PODCAST_BRANDING_PATH = path.join(WORK_ROOT, "podcast_branding_presets.json");
  const brandingPresets: PodcastBrandingPreset[] = [];
  try {
    if (fs.existsSync(PODCAST_BRANDING_PATH)) {
      const raw = JSON.parse(fs.readFileSync(PODCAST_BRANDING_PATH, "utf-8"));
      if (Array.isArray(raw)) {
        for (const p of raw) {
          if (p && typeof p.id === "string" && p.watermark) brandingPresets.push(p);
        }
      }
    }
  } catch {
    // ignore corrupt branding presets file
  }
  const saveBrandingPresets = () => {
    try {
      fs.writeFileSync(PODCAST_BRANDING_PATH, JSON.stringify(brandingPresets.slice(0, 40), null, 2));
    } catch {
      // ignore
    }
  };

  const podcastAnalyzeJobs = new Map<string, PodcastJobState>();
  const podcastExportJobs = new Map<string, PodcastJobState>();

  const sessionPathFor = (projectId: string) =>
    path.join(WORK_DIR, safeId(projectId), "podcast_session.json");
  const waveformPathFor = (projectId: string) =>
    path.join(WORK_DIR, safeId(projectId), "podcast_waveform.json");
  const brollDirFor = (projectId: string) =>
    path.join(WORK_DIR, safeId(projectId), "broll");

  async function extractWaveformPeaks(project: any): Promise<number[]> {
    const cachePath = waveformPathFor(project.id);
    if (fs.existsSync(cachePath)) {
      try {
        const cached = JSON.parse(fs.readFileSync(cachePath, "utf-8"));
        if (Array.isArray(cached?.peaks) && cached.peaks.length > 0) {
          return cached.peaks;
        }
      } catch {
        // recompute
      }
    }
    const targetBuckets = 320;
    if (!project.hasAudio) {
      return new Array(targetBuckets).fill(0.15);
    }
    const projDir = path.join(WORK_DIR, safeId(project.id));
    fs.mkdirSync(projDir, { recursive: true });
    const rawPcmPath = path.join(projDir, "waveform_4k.s16");
    try {
      await execFileAsync(
        FFMPEG_BIN,
        [
          "-y",
          "-i",
          project.filePath,
          "-vn",
          "-ac",
          "1",
          "-ar",
          "4000",
          "-f",
          "s16le",
          rawPcmPath,
        ],
        { timeout: 60000 }
      );
      const buf = fs.readFileSync(rawPcmPath);
      const totalSamples = Math.floor(buf.length / 2);
      const step = Math.max(1, Math.floor(totalSamples / targetBuckets));
      const rawPeaks: number[] = [];
      let maxVal = 0.001;
      for (let i = 0; i < targetBuckets; i++) {
        const s0 = i * step;
        const s1 = Math.min(totalSamples, (i + 1) * step);
        let peak = 0;
        for (let s = s0; s < s1; s += Math.max(1, Math.floor((s1 - s0) / 32))) {
          const v = Math.abs(buf.readInt16LE(s * 2) / 32768);
          if (v > peak) peak = v;
        }
        if (peak > maxVal) maxVal = peak;
        rawPeaks.push(peak);
      }
      const peaks = rawPeaks.map((p) => Number(clampNum(p / maxVal, 0.03, 1).toFixed(3)));
      fs.writeFileSync(cachePath, JSON.stringify({ peaks }));
      return peaks;
    } catch {
      return new Array(targetBuckets).fill(0.25);
    } finally {
      try {
        if (fs.existsSync(rawPcmPath)) fs.unlinkSync(rawPcmPath);
      } catch {
        // ignore
      }
    }
  }

  function createBootstrapSession(project: any, peaks: number[]): PodcastWorkspaceSession {
    const dur = Math.max(2, Number(project.duration || 30));
    const speakers = createDefaultSpeakers(project.hasVideo === false ? 2 : 2);
    const existingTranscript: Array<{ start: number; end: number; text: string }> = Array.isArray(
      project.transcript
    )
      ? project.transcript
      : [];

    const dialogue: PodcastDialogueTurn[] = existingTranscript.map((line, idx) => {
      const speaker = speakers[idx % speakers.length];
      const baseTurn: PodcastDialogueTurn = {
        id: `turn_${idx + 1}`,
        speakerId: speaker.id,
        start: Number(line.start),
        end: Number(line.end),
        text: String(line.text || "").trim(),
        words: [],
      };
      return {
        ...baseTurn,
        words: resolveTurnWordTimings(baseTurn),
      };
    });

    const shortEnd = Number(Math.min(dur, 45).toFixed(2));
    const initialShort: PodcastShortProject = {
      id: `pshort_${crypto.randomBytes(3).toString("hex")}`,
      title: project.originalName
        ? `${project.originalName.replace(/\.[^.]+$/, "")} — Podcast Short`
        : "Podcast Short 1",
      reason:
        dialogue.length > 0
          ? "Ready from imported transcript — click AI Generate Podcast Shorts for multi-speaker analysis."
          : "Starter timeline ready — run AI Podcast Analysis to detect speakers, karaoke words & B-roll.",
      viralityScore: 84,
      startTime: 0,
      endTime: shortEnd,
      aspectRatio: "9:16",
      fps: 30,
      quality: "1080p",
      shots: buildAutoCameraShots({
        clipStart: 0,
        clipEnd: shortEnd,
        dialogue,
        speakers,
        autoEdit: true,
      }),
      broll: [],
      dialogue: dialogue.filter((d) => d.end > 0 && d.start < shortEnd),
      subtitles: createDefaultPodcastSubtitles(),
      watermark: createDefaultPodcastWatermark(),
      fx: createDefaultPodcastFx(),
    };

    return {
      projectId: project.id,
      speakers,
      fullDialogue: dialogue,
      shorts: [initialShort],
      activeShortId: initialShort.id,
      waveformPeaks: peaks,
    };
  }

  // 1. Real Waveform Extraction
  app.get("/api/podcast/projects/:id/waveform", async (req, res) => {
    const project = projects.get(req.params.id);
    if (!project || !fs.existsSync(project.filePath)) {
      res.status(404).json({ error: "Project not found." });
      return;
    }
    const peaks = await extractWaveformPeaks(project);
    res.json({ peaks });
  });

  // 2. Get / Save Podcast Studio Workspace Session
  app.get("/api/podcast/projects/:id/session", async (req, res) => {
    const project = projects.get(req.params.id);
    if (!project || !fs.existsSync(project.filePath)) {
      res.status(404).json({ error: "Project not found." });
      return;
    }
    const sPath = sessionPathFor(project.id);
    if (fs.existsSync(sPath)) {
      try {
        const saved = JSON.parse(fs.readFileSync(sPath, "utf-8")) as PodcastWorkspaceSession;
        if (!Array.isArray(saved.waveformPeaks) || saved.waveformPeaks.length === 0) {
          saved.waveformPeaks = await extractWaveformPeaks(project);
        }
        res.json({ session: saved });
        return;
      } catch {
        // fall through to bootstrap
      }
    }
    const peaks = await extractWaveformPeaks(project);
    const bootstrapped = createBootstrapSession(project, peaks);
    fs.mkdirSync(path.dirname(sPath), { recursive: true });
    fs.writeFileSync(sPath, JSON.stringify(bootstrapped, null, 2));
    res.json({ session: bootstrapped });
  });

  app.put("/api/podcast/projects/:id/session", (req, res) => {
    const project = projects.get(req.params.id);
    if (!project) {
      res.status(404).json({ error: "Project not found." });
      return;
    }
    const session = req.body?.session as PodcastWorkspaceSession | undefined;
    if (!session || session.projectId !== project.id) {
      res.status(400).json({ error: "Invalid podcast session payload." });
      return;
    }
    const sPath = sessionPathFor(project.id);
    fs.mkdirSync(path.dirname(sPath), { recursive: true });
    fs.writeFileSync(sPath, JSON.stringify(session, null, 2));
    res.json({ ok: true, session });
  });

  // 3. AI Podcast Analysis (Diarization + Word-Level Timestamps + Conversational Shorts + B-Roll Ideas)
  app.post("/api/podcast/projects/:id/analyze", (req, res) => {
    const project = projects.get(req.params.id);
    if (!project || !fs.existsSync(project.filePath)) {
      res.status(404).json({ error: "Project not found." });
      return;
    }

    const bodyMode = req.body?.aiMode ? sanitizeAiMode(req.body.aiMode) : undefined;
    const effectiveMode = getActiveAiMode(bodyMode);
    if (effectiveMode === "offline") {
      res.status(400).json({
        error:
          "Offline Mode (No AI) is active. Switch to Normal, Pro, or Smart Hybrid mode to run AI Speaker Detection, Word-Level Karaoke Sync, and Podcast Shorts Generation.",
      });
      return;
    }

    const ai = getAiClientOrNull();
    if (!ai) {
      res.status(400).json({
        error:
          "Gemini API key is required for audio diarization & word-level timestamp alignment. Configure GEMINI_API_KEY or switch to an active AI provider.",
      });
      return;
    }

    const targetDuration = (["30s", "45s", "60s", "auto"] as const).includes(req.body?.targetDuration)
      ? (req.body.targetDuration as "30s" | "45s" | "60s" | "auto")
      : "45s";
    const maxShorts = clamp(Number(req.body?.maxShorts) || 3, 1, 6);
    const focusTopic = String(req.body?.focusTopic || "").trim().slice(0, 140);
    const detectedSpeakers = Array.isArray(req.body?.detectedSpeakers)
      ? (req.body.detectedSpeakers as Array<{
          regionX: number;
          regionY: number;
          regionZoom: number;
          avatarDataUrl?: string;
        }>)
      : [];

    const jobId = `pan_${crypto.randomBytes(5).toString("hex")}`;
    podcastAnalyzeJobs.set(jobId, {
      status: "running",
      stage: "Extracting podcast audio & speech envelope...",
      progress: 10,
      updatedAt: Date.now(),
    });

    const updateJob = (patch: Partial<PodcastJobState>) => {
      const cur = podcastAnalyzeJobs.get(jobId);
      if (!cur) return;
      podcastAnalyzeJobs.set(jobId, { ...cur, ...patch, updatedAt: Date.now() });
    };

    void (async () => {
      const projDir = path.join(WORK_DIR, safeId(project.id));
      fs.mkdirSync(projDir, { recursive: true });
      const mp3Path = path.join(projDir, `pod_ana_${jobId}.mp3`);
      const wavPath = path.join(projDir, `pod_ana_${jobId}.wav`);
      const frameFiles: string[] = [];
      let uploadedFileName: string | null = null;

      try {
        // Extract compressed 16kHz MP3 for AI transcription & 16kHz WAV for acoustic speech envelope
        await Promise.all([
          execFileAsync(
            FFMPEG_BIN,
            ["-y", "-i", project.filePath, "-vn", "-ac", "1", "-ar", "16000", "-b:a", "48k", mp3Path],
            { timeout: 120000 }
          ),
          execFileAsync(
            FFMPEG_BIN,
            ["-y", "-i", project.filePath, "-vn", "-ac", "1", "-ar", "16000", wavPath],
            { timeout: 120000 }
          ),
        ]);

        updateJob({ stage: "Analyzing acoustic pauses & visual speakers...", progress: 25 });
        const envelope = await analyzeWavSpeechEnvelope(wavPath, project.duration);

        const parts: Array<any> = [];
        const mp3Stat = fs.statSync(mp3Path);
        if (mp3Stat.size <= 12 * 1024 * 1024) {
          parts.push({
            inlineData: {
              mimeType: "audio/mp3",
              data: fs.readFileSync(mp3Path).toString("base64"),
            },
          });
        } else {
          updateJob({ stage: "Uploading long podcast audio for AI diarization...", progress: 35 });
          const uploaded = await ai.files.upload({
            file: mp3Path,
            config: { mimeType: "audio/mp3" },
          });
          if (uploaded.uri) {
            uploadedFileName = uploaded.name || null;
            parts.push({
              fileData: {
                mimeType: uploaded.mimeType || "audio/mp3",
                fileUri: uploaded.uri,
              },
            });
          }
        }

        // Sample 5 visual frames when source has video so AI sees speaker seating (left/right/center)
        if (project.hasVideo !== false && project.width > 0) {
          for (let i = 0; i < 5; i++) {
            const ts = clamp(((i + 0.5) / 5) * project.duration, 0.2, Math.max(0.2, project.duration - 0.2));
            const fp = path.join(projDir, `pod_frame_${jobId}_${i}.jpg`);
            try {
              await execFileAsync(FFMPEG_BIN, [
                "-y",
                "-ss",
                ts.toFixed(2),
                "-i",
                project.filePath,
                "-frames:v",
                "1",
                "-vf",
                "scale=384:-2",
                "-q:v",
                "6",
                fp,
              ]);
              if (fs.existsSync(fp)) {
                frameFiles.push(fp);
                parts.push({
                  inlineData: {
                    mimeType: "image/jpeg",
                    data: fs.readFileSync(fp).toString("base64"),
                  },
                });
              }
            } catch {
              // ignore single frame seek failure
            }
          }
        }

        const durHint =
          targetDuration === "auto"
            ? "Choose natural 25-60s self-contained story/debate arcs."
            : targetDuration === "30s"
            ? "Each short should be ~25-35 seconds long, ending strictly at a complete sentence."
            : targetDuration === "45s"
            ? "Each short should be ~38-50 seconds long, ending strictly at a complete sentence."
            : "Each short should be ~52-65 seconds long, ending strictly at a complete sentence.";

        const promptText = [
          `Analyze this podcast recording (total duration: ${project.duration.toFixed(2)}s).`,
          detectedSpeakers.length > 0
            ? `Visual face detector found ${detectedSpeakers.length} speaker anchor(s) from left to right at X positions: ${detectedSpeakers
                .map((s, idx) => `spk_${idx + 1} (x=${s.regionX})`)
                .join(", ")}. Match speakers cleanly to spk_1, spk_2, etc.`
            : "Identify up to 3 distinct speakers (spk_1, spk_2, spk_3) based on voice timbre and turn-taking.",
          `Acoustic active speech bursts hint (seconds): ${envelope.speechWindows
            .slice(0, 45)
            .map((w) => `${w.start.toFixed(1)}-${w.end.toFixed(1)}`)
            .join(", ")}.`,
          focusTopic ? `Prioritize moments related to: "${focusTopic}".` : "",
          "Tasks:",
          "1) List distinct speakers (Speaker 1, Speaker 2, etc.) with role ('Host', 'Guest', 'Co-Host') and visualSide ('left' | 'center' | 'right').",
          "2) Provide verbatim diarized dialogue turns across the podcast with accurate speakerId, start, end, emphasisWord (single key word in that sentence), and word-level timestamps words: [{word, start, end}]. Keep turns short (1 sentence or breath group, 3-12 words each) so subtitles appear as punchy 1-2 line phrases.",
          `3) Pick ${maxShorts} highest-retention podcast shorts (${durHint}) without mid-sentence cuts.`,
          "4) For each short, suggest 2-3 visual B-roll insertion moments (topic, concise stock search query, reason, start, end inside that short).",
        ]
          .filter(Boolean)
          .join("\n");

        parts.push({ text: promptText });

        updateJob({
          stage: "Running AI Speaker Diarization, Word Sync & Shorts Selection...",
          progress: 55,
        });

        const schema = {
          type: Type.OBJECT,
          properties: {
            speakers: {
              type: Type.ARRAY,
              items: {
                type: Type.OBJECT,
                properties: {
                  id: { type: Type.STRING },
                  label: { type: Type.STRING },
                  role: { type: Type.STRING },
                  visualSide: { type: Type.STRING },
                },
                required: ["id", "label"],
              },
            },
            dialogue: {
              type: Type.ARRAY,
              items: {
                type: Type.OBJECT,
                properties: {
                  speakerId: { type: Type.STRING },
                  start: { type: Type.NUMBER },
                  end: { type: Type.NUMBER },
                  text: { type: Type.STRING },
                  emphasisWord: { type: Type.STRING },
                  words: {
                    type: Type.ARRAY,
                    items: {
                      type: Type.OBJECT,
                      properties: {
                        word: { type: Type.STRING },
                        start: { type: Type.NUMBER },
                        end: { type: Type.NUMBER },
                      },
                      required: ["word", "start", "end"],
                    },
                  },
                },
                required: ["speakerId", "start", "end", "text"],
              },
            },
            shorts: {
              type: Type.ARRAY,
              items: {
                type: Type.OBJECT,
                properties: {
                  title: { type: Type.STRING },
                  reason: { type: Type.STRING },
                  viralityScore: { type: Type.NUMBER },
                  startTime: { type: Type.NUMBER },
                  endTime: { type: Type.NUMBER },
                  brollMoments: {
                    type: Type.ARRAY,
                    items: {
                      type: Type.OBJECT,
                      properties: {
                        start: { type: Type.NUMBER },
                        end: { type: Type.NUMBER },
                        topic: { type: Type.STRING },
                        query: { type: Type.STRING },
                        reason: { type: Type.STRING },
                      },
                      required: ["start", "end", "topic", "query"],
                    },
                  },
                },
                required: ["title", "startTime", "endTime"],
              },
            },
          },
          required: ["speakers", "dialogue", "shorts"],
        };

        const aiResp = await runTaskWithFallback({
          task: "video_analysis",
          mode: effectiveMode,
          requirements: {
            requiresJson: true,
            requiresAudioInput: true,
            requiresVision: frameFiles.length > 0,
            hasFileDataUri: parts.some((p) => "fileData" in p),
          },
          config: {
            responseMimeType: "application/json",
            responseSchema: schema,
          },
          contents: { parts },
        });

        const parsed = JSON.parse(aiResp.text) as {
          speakers?: Array<{ id: string; label: string; role?: string; visualSide?: string }>;
          dialogue?: Array<{
            speakerId: string;
            start: number;
            end: number;
            text: string;
            emphasisWord?: string;
            words?: CaptionWord[];
          }>;
          shorts?: Array<{
            title: string;
            reason?: string;
            viralityScore?: number;
            startTime: number;
            endTime: number;
            brollMoments?: Array<{
              start: number;
              end: number;
              topic: string;
              query: string;
              reason?: string;
            }>;
          }>;
        };

        updateJob({ stage: "Building speaker cutouts, camera cuts & timelines...", progress: 82 });

        // Reconcile detected speakers + AI speaker identities
        const rawSpeakers = Array.isArray(parsed.speakers) && parsed.speakers.length > 0
          ? parsed.speakers.slice(0, 3)
          : [{ id: "spk_1", label: "Speaker 1", role: "Host", visualSide: "center" }];

        const colors = ["#FACC15", "#22D3EE", "#22C55E"];
        const speakers: PodcastSpeaker[] = rawSpeakers.map((sp, idx) => {
          const det = detectedSpeakers[idx];
          const defaultX =
            sp.visualSide === "left"
              ? 0.28
              : sp.visualSide === "right"
              ? 0.72
              : rawSpeakers.length === 1
              ? 0.5
              : idx === 0
              ? 0.28
              : 0.72;
          return {
            id: sp.id || `spk_${idx + 1}`,
            label: String(sp.label || `Speaker ${idx + 1}`).trim(),
            role: String(sp.role || (idx === 0 ? "Host" : "Guest")).trim(),
            accentColor: colors[idx % colors.length],
            avatarUrl: det?.avatarDataUrl,
            regionX: det ? det.regionX : defaultX,
            regionY: det ? det.regionY : 0.36,
            regionZoom: det ? det.regionZoom : rawSpeakers.length > 1 ? 1.55 : 1.35,
            cutout: createDefaultSpeakerCutout(),
          };
        });

        const validSpkIds = new Set(speakers.map((s) => s.id));
        const dur = Math.max(1, project.duration);
        const fullDialogue: PodcastDialogueTurn[] = (parsed.dialogue || [])
          .filter((d) => typeof d?.text === "string" && d.text.trim())
          .map((d, idx) => {
            const s = clampNum(Number(d.start) || 0, 0, Math.max(0, dur - 0.1));
            const e = clampNum(Number(d.end) || s + 1.5, s + 0.15, dur);
            const cleanWords = Array.isArray(d.words)
              ? d.words
                  .filter((w) => w && typeof w.word === "string" && w.word.trim())
                  .map((w) => {
                    const ws = clampNum(Number(w.start) || s, s, e);
                    const we = clampNum(Number(w.end) || ws + 0.18, ws + 0.04, e);
                    return { word: w.word.trim(), start: Number(ws.toFixed(3)), end: Number(we.toFixed(3)) };
                  })
              : [];
            const baseTurn: PodcastDialogueTurn = {
              id: `turn_${idx + 1}`,
              speakerId: validSpkIds.has(d.speakerId) ? d.speakerId : speakers[0].id,
              start: Number(s.toFixed(3)),
              end: Number(e.toFixed(3)),
              text: d.text.trim(),
              emphasisWord: d.emphasisWord?.trim() || undefined,
              words: cleanWords,
            };
            return {
              ...baseTurn,
              words: resolveTurnWordTimings(baseTurn),
            };
          })
          .sort((a, b) => a.start - b.start);

        const rawShorts = Array.isArray(parsed.shorts) && parsed.shorts.length > 0
          ? parsed.shorts.slice(0, maxShorts)
          : [
              {
                title: "Highlighted Podcast Moment",
                reason: "Main conversational highlight",
                viralityScore: 86,
                startTime: 0,
                endTime: Math.min(dur, 45),
                brollMoments: [],
              },
            ];

        // Preserve existing watermark if user had already customized one
        let existingWatermark: PodcastWatermarkConfig | undefined;
        try {
          if (fs.existsSync(sessionPathFor(project.id))) {
            const prevSess = JSON.parse(fs.readFileSync(sessionPathFor(project.id), "utf-8")) as PodcastWorkspaceSession;
            existingWatermark = prevSess?.shorts?.[0]?.watermark;
          }
        } catch {
          // ignore
        }

        const shorts: PodcastShortProject[] = rawShorts.map((sh, sIdx) => {
          const st = clampNum(Number(sh.startTime) || 0, 0, Math.max(0, dur - 4));
          const en = clampNum(Number(sh.endTime) || Math.min(dur, st + 45), Math.min(dur, st + 4), dur);
          const localDialogue = fullDialogue
            .filter((d) => d.end > st + 0.05 && d.start < en - 0.05)
            .map((d) => ({ ...d }));

          const broll: PodcastBrollItem[] = (sh.brollMoments || [])
            .map((br, bIdx) => {
              const bs = clampNum(Number(br.start) || st + 2, st + 0.3, Math.max(st + 0.4, en - 1.2));
              const be = clampNum(Number(br.end) || bs + 3.2, bs + 1.0, en - 0.2);
              return {
                id: `broll_${sIdx}_${bIdx}`,
                start: Number(bs.toFixed(2)),
                end: Number(be.toFixed(2)),
                topic: String(br.topic || "Visual Cutaway").trim(),
                query: String(br.query || br.topic || "podcast discussion").trim(),
                reason: String(br.reason || "Contextual visual reinforcement").trim(),
                sourceType: "suggested" as const,
                transitionDuration: 0.24,
                enabled: false,
              };
            })
            .slice(0, 4);

          return {
            id: `pshort_${crypto.randomBytes(3).toString("hex")}`,
            title: String(sh.title || `Podcast Short ${sIdx + 1}`).trim(),
            reason: String(sh.reason || "Engaging multi-speaker segment").trim(),
            viralityScore: clamp(Math.round(Number(sh.viralityScore) || 88), 55, 99),
            startTime: Number(st.toFixed(2)),
            endTime: Number(en.toFixed(2)),
            aspectRatio: "9:16",
            fps: 30,
            quality: "1080p",
            shots: buildAutoCameraShots({
              clipStart: st,
              clipEnd: en,
              dialogue: localDialogue,
              speakers,
              autoEdit: true,
            }),
            broll,
            dialogue: localDialogue,
            subtitles: createDefaultPodcastSubtitles(),
            watermark: existingWatermark ? { ...existingWatermark } : createDefaultPodcastWatermark(),
            fx: createDefaultPodcastFx(),
          };
        });

        const peaks = await extractWaveformPeaks(project);
        const session: PodcastWorkspaceSession = {
          projectId: project.id,
          speakers,
          fullDialogue,
          shorts,
          activeShortId: shorts[0]?.id || null,
          waveformPeaks: peaks,
          analyzedAt: new Date().toISOString(),
        };

        fs.writeFileSync(sessionPathFor(project.id), JSON.stringify(session, null, 2));
        if (!Array.isArray(project.transcript) || project.transcript.length === 0) {
          project.transcript = fullDialogue.map((d) => ({
            start: d.start,
            end: d.end,
            text: `${speakers.find((s) => s.id === d.speakerId)?.label || "Speaker"}: ${d.text}`,
          }));
          saveProjects();
        }

        updateJob({ status: "done", stage: "Podcast analysis complete", progress: 100, session });
      } catch (err) {
        const msg = err instanceof Error ? err.message : "Podcast AI analysis failed.";
        updateJob({ status: "error", stage: "Analysis failed", error: msg });
      } finally {
        if (uploadedFileName && ai) {
          ai.files.delete({ name: uploadedFileName }).catch(() => undefined);
        }
        for (const f of [mp3Path, wavPath, ...frameFiles]) {
          try {
            if (fs.existsSync(f)) fs.unlinkSync(f);
          } catch {
            // ignore
          }
        }
      }
    })();

    res.json({ jobId, stage: "Extracting podcast audio & speech envelope..." });
  });

  app.get("/api/podcast/analyze/:jobId/status", (req, res) => {
    const job = podcastAnalyzeJobs.get(req.params.jobId);
    if (!job) {
      res.status(404).json({ error: "Analysis job not found." });
      return;
    }
    res.json(job);
  });

  // 4. B-Roll Upload (Video or Image)
  const brollUpload = multer({
    storage: multer.diskStorage({
      destination: (req, _file, cb) => {
        const dir = brollDirFor(req.params.id);
        fs.mkdirSync(dir, { recursive: true });
        cb(null, dir);
      },
      filename: (_req, file, cb) => {
        const ext = (path.extname(file.originalname || "") || ".mp4").toLowerCase();
        cb(null, `broll_${Date.now()}_${crypto.randomBytes(4).toString("hex")}${ext}`);
      },
    }),
    limits: { fileSize: 150 * 1024 * 1024 },
    fileFilter: (_req, file, cb) => {
      if (/\.(mp4|mov|webm|mkv|m4v|png|jpg|jpeg|webp)$/i.test(file.originalname)) {
        cb(null, true);
      } else {
        cb(new Error("Upload a valid video (MP4/MOV/WebM) or image (PNG/JPG/WEBP) B-roll file."));
      }
    },
  });

  app.post("/api/podcast/projects/:id/broll/upload", brollUpload.single("file"), (req, res) => {
    const project = projects.get(req.params.id);
    if (!project) {
      res.status(404).json({ error: "Project not found." });
      return;
    }
    if (!req.file) {
      res.status(400).json({ error: "No B-roll file uploaded." });
      return;
    }
    const filename = path.basename(req.file.filename);
    const isImg = /\.(png|jpg|jpeg|webp)$/i.test(filename);
    res.json({
      filename,
      mediaKind: isImg ? "image" : "video",
      mediaUrl: `/api/podcast/broll/${safeId(project.id)}/${encodeURIComponent(filename)}`,
    });
  });

  // 5. Stream / Serve Local B-Roll Asset cleanly with Range Support
  app.get("/api/podcast/broll/:projectId/:filename", (req, res) => {
    const projId = safeId(req.params.projectId);
    const fname = path.basename(String(req.params.filename || "")).replace(/[^a-zA-Z0-9._-]/g, "");
    if (!projId || !fname) {
      res.status(400).json({ error: "Invalid B-roll reference." });
      return;
    }
    const filePath = path.join(brollDirFor(projId), fname);
    if (!fs.existsSync(filePath)) {
      res.status(404).json({ error: "B-roll asset not found." });
      return;
    }
    const ext = path.extname(fname).toLowerCase();
    const mime =
      ext === ".png"
        ? "image/png"
        : ext === ".jpg" || ext === ".jpeg"
        ? "image/jpeg"
        : ext === ".webp"
        ? "image/webp"
        : ext === ".webm"
        ? "video/webm"
        : "video/mp4";
    streamFileWithRange(req, res, filePath, mime, { cacheControl: "private, max-age=600" });
  });

  // 6. Stock Footage & Photo Search (Real APIs: Pexels / Pixabay if keys set + Free Wikimedia Commons API)
  app.get("/api/podcast/broll/search", async (req, res) => {
    const q = String(req.query.q || "").trim();
    if (!q) {
      res.status(400).json({ error: "Search query is required." });
      return;
    }
    const pexelsKey = process.env.PEXELS_API_KEY?.trim();
    const pixabayKey = process.env.PIXABAY_API_KEY?.trim();

    const results: Array<{
      id: string;
      title: string;
      mediaKind: "video" | "image";
      thumbUrl: string;
      downloadUrl: string;
      provider: string;
      attribution: string;
    }> = [];

    try {
      if (pexelsKey) {
        const resp = await fetch(
          `https://api.pexels.com/videos/search?query=${encodeURIComponent(q)}&per_page=8&orientation=portrait`,
          { headers: { Authorization: pexelsKey } }
        );
        if (resp.ok) {
          const data = (await resp.json()) as {
            videos?: Array<{
              id: number;
              url: string;
              image: string;
              user?: { name?: string };
              video_files?: Array<{ link: string; width: number; file_type: string }>;
            }>;
          };
          for (const v of data.videos || []) {
            const best =
              v.video_files?.find((f) => f.file_type === "video/mp4" && f.width >= 720) ||
              v.video_files?.[0];
            if (best?.link) {
              results.push({
                id: `pexels_${v.id}`,
                title: `Pexels Video #${v.id}`,
                mediaKind: "video",
                thumbUrl: v.image,
                downloadUrl: best.link,
                provider: "Pexels",
                attribution: `Pexels (${v.user?.name || "Contributor"})`,
              });
            }
          }
        }
      }

      if (pixabayKey && results.length < 6) {
        const resp = await fetch(
          `https://pixabay.com/api/videos/?key=${encodeURIComponent(pixabayKey)}&q=${encodeURIComponent(q)}&per_page=8`
        );
        if (resp.ok) {
          const data = (await resp.json()) as {
            hits?: Array<{
              id: number;
              tags: string;
              user?: string;
              videos?: { medium?: { url: string; thumbnail?: string }; small?: { url: string } };
            }>;
          };
          for (const h of data.hits || []) {
            const link = h.videos?.medium?.url || h.videos?.small?.url;
            if (link) {
              results.push({
                id: `pixabay_${h.id}`,
                title: h.tags || `Pixabay #${h.id}`,
                mediaKind: "video",
                thumbUrl: h.videos?.medium?.thumbnail || "",
                downloadUrl: link,
                provider: "Pixabay",
                attribution: `Pixabay (${h.user || "Contributor"})`,
              });
            }
          }
        }
      }

      // Free public Wikimedia Commons media search (always works without paid stock keys)
      if (results.length < 8) {
        const wikiResp = await fetch(
          `https://commons.wikimedia.org/w/api.php?action=query&generator=search&gsrnamespace=6&gsrsearch=${encodeURIComponent(
            q
          )}&gsrlimit=10&prop=imageinfo&iiprop=url|mime|thumbmime&iiurlwidth=640&format=json&origin=*`,
          { headers: { "User-Agent": "KlipCutStudio/1.0" } }
        );
        if (wikiResp.ok) {
          const wikiData = (await wikiResp.json()) as {
            query?: {
              pages?: Record<
                string,
                {
                  pageid: number;
                  title: string;
                  imageinfo?: Array<{
                    url?: string;
                    thumburl?: string;
                    mime?: string;
                  }>;
                }
              >;
            };
          };
          for (const page of Object.values(wikiData.query?.pages || {})) {
            const info = page.imageinfo?.[0];
            if (!info?.url || !info?.mime) continue;
            if (/^image\/(jpeg|png|webp)$/i.test(info.mime)) {
              results.push({
                id: `wiki_${page.pageid}`,
                title: page.title.replace(/^File:/, "").replace(/\.[^.]+$/, ""),
                mediaKind: "image",
                thumbUrl: info.thumburl || info.url,
                downloadUrl: info.thumburl || info.url,
                provider: "Wikimedia Commons",
                attribution: "Wikimedia Commons (CC / Public Domain)",
              });
            }
          }
        }
      }

      res.json({
        results,
        providers: {
          pexels: Boolean(pexelsKey),
          pixabay: Boolean(pixabayKey),
          wikimedia: true,
        },
        notice:
          !pexelsKey && !pixabayKey
            ? "Showing free Wikimedia Commons stock photos. Add PEXELS_API_KEY or PIXABAY_API_KEY to .env for full HD stock video libraries, or upload your own B-roll / generate with Gemini."
            : undefined,
      });
    } catch (err) {
      res.status(502).json({
        error: err instanceof Error ? err.message : "Stock media search failed.",
      });
    }
  });

  // 7. Download selected stock result locally so Canvas preview & FFmpeg work reliably
  app.post("/api/podcast/projects/:id/broll/fetch-stock", async (req, res) => {
    const project = projects.get(req.params.id);
    if (!project) {
      res.status(404).json({ error: "Project not found." });
      return;
    }
    const url = String(req.body?.downloadUrl || "").trim();
    const mediaKind = req.body?.mediaKind === "video" ? "video" : "image";
    if (!isSafeRemoteHttpsUrl(url)) {
      res.status(400).json({ error: "Invalid stock media URL." });
      return;
    }

    try {
      const resp = await fetch(url, { headers: { "User-Agent": "KlipCutStudio/1.0" } });
      if (!resp.ok) {
        throw new Error(`Stock server returned HTTP ${resp.status}.`);
      }
      const arr = await resp.arrayBuffer();
      if (arr.byteLength === 0 || arr.byteLength > 120 * 1024 * 1024) {
        throw new Error("Stock media size exceeds limits or is empty.");
      }
      const ext =
        mediaKind === "video"
          ? ".mp4"
          : url.toLowerCase().includes(".png")
          ? ".png"
          : ".jpg";
      const fname = `stock_${Date.now()}_${crypto.randomBytes(4).toString("hex")}${ext}`;
      const dir = brollDirFor(project.id);
      fs.mkdirSync(dir, { recursive: true });
      fs.writeFileSync(path.join(dir, fname), Buffer.from(arr));

      res.json({
        filename: fname,
        mediaKind,
        mediaUrl: `/api/podcast/broll/${safeId(project.id)}/${encodeURIComponent(fname)}`,
      });
    } catch (err) {
      res.status(502).json({
        error: err instanceof Error ? err.message : "Failed to fetch stock media.",
      });
    }
  });

  // 8. AI B-Roll Image Generation via Gemini (@google/genai)
  app.post("/api/podcast/projects/:id/broll/generate-image", async (req, res) => {
    const project = projects.get(req.params.id);
    if (!project) {
      res.status(404).json({ error: "Project not found." });
      return;
    }
    const bodyMode = req.body?.aiMode ? sanitizeAiMode(req.body.aiMode) : undefined;
    if (getActiveAiMode(bodyMode) === "offline") {
      res.status(400).json({ error: "Offline Mode is active. Switch AI mode to generate AI B-roll visuals." });
      return;
    }
    const ai = getAiClientOrNull();
    if (!ai) {
      res.status(400).json({
        error: "GEMINI_API_KEY is required for AI B-Roll image generation.",
      });
      return;
    }
    const prompt = String(req.body?.prompt || "").trim();
    if (!prompt) {
      res.status(400).json({ error: "Enter a visual prompt for AI B-roll generation." });
      return;
    }

    try {
      const response = await ai.models.generateContent({
        model: "gemini-3.1-flash-lite-image",
        contents: `Create a high-contrast editorial cinematic B-roll photograph or visual scene representing: ${prompt}. Clean composition suitable for a 9:16 social media podcast video cutaway, no text overlays.`,
        config: {
          imageConfig: {
            aspectRatio: "9:16",
          },
        },
      });
      let b64: string | null = null;
      let mime = "image/png";
      for (const candidate of response.candidates || []) {
        for (const part of candidate.content?.parts || []) {
          if (part.inlineData?.data) {
            b64 = part.inlineData.data;
            mime = part.inlineData.mimeType || "image/png";
            break;
          }
        }
        if (b64) break;
      }
      if (!b64) {
        throw new Error("Gemini returned no generated image bytes.");
      }
      const ext = mime.includes("jpeg") || mime.includes("jpg") ? ".jpg" : ".png";
      const fname = `ai_broll_${Date.now()}_${crypto.randomBytes(4).toString("hex")}${ext}`;
      const dir = brollDirFor(project.id);
      fs.mkdirSync(dir, { recursive: true });
      fs.writeFileSync(path.join(dir, fname), Buffer.from(b64, "base64"));

      res.json({
        filename: fname,
        mediaKind: "image",
        mediaUrl: `/api/podcast/broll/${safeId(project.id)}/${encodeURIComponent(fname)}`,
      });
    } catch (err) {
      res.status(502).json({
        error:
          err instanceof Error
            ? err.message
            : "AI image generation failed (check Gemini billing/quota or upload custom B-roll).",
      });
    }
  });

  // 9. Branding Presets CRUD
  app.get("/api/podcast/branding-presets", (_req, res) => {
    res.json({ presets: brandingPresets });
  });

  app.post("/api/podcast/branding-presets", (req, res) => {
    const name = String(req.body?.name || "").trim().slice(0, 60);
    const watermark = req.body?.watermark as PodcastWatermarkConfig | undefined;
    if (!name || !watermark) {
      res.status(400).json({ error: "Preset name and watermark configuration required." });
      return;
    }
    const preset: PodcastBrandingPreset = {
      id: `pbrand_${crypto.randomBytes(4).toString("hex")}`,
      name,
      createdAt: new Date().toISOString(),
      watermark,
    };
    brandingPresets.unshift(preset);
    saveBrandingPresets();
    res.json({ preset, presets: brandingPresets });
  });

  app.delete("/api/podcast/branding-presets/:presetId", (req, res) => {
    const idx = brandingPresets.findIndex((p) => p.id === req.params.presetId);
    if (idx !== -1) {
      brandingPresets.splice(idx, 1);
      saveBrandingPresets();
    }
    res.json({ ok: true, presets: brandingPresets });
  });

  // 10. Upload Deterministic Matte Binary Stream
  app.post(
    "/api/podcast/matte/upload",
    express.raw({ type: "application/octet-stream", limit: "250mb" }),
    (req, res) => {
      if (!Buffer.isBuffer(req.body) || req.body.length < 16) {
        res.status(400).json({ error: "Invalid cutout matte payload." });
        return;
      }
      const matteId = `mat_${crypto.randomBytes(5).toString("hex")}`;
      const mattePath = path.join(WORK_DIR, `${matteId}.bin`);
      fs.writeFileSync(mattePath, req.body);
      res.json({ matteId });
    }
  );

  // 11. Export Final Podcast Short MP4 (1080x1920 30fps default, cutouts + shots + B-roll + word karaoke + watermark)
  app.post("/api/podcast/projects/:id/export", (req, res) => {
    const project = projects.get(req.params.id);
    if (!project || !fs.existsSync(project.filePath)) {
      res.status(404).json({ error: "Project not found." });
      return;
    }

    const short = req.body?.short as PodcastShortProject | undefined;
    const speakers = (req.body?.speakers as PodcastSpeaker[] | undefined) || createDefaultSpeakers(2);
    const matteId = req.body?.matteId ? safeId(String(req.body.matteId)) : null;
    if (!short) {
      res.status(400).json({ error: "Missing podcast short timeline configuration." });
      return;
    }

    const jobId = `pexp_${crypto.randomBytes(5).toString("hex")}`;
    podcastExportJobs.set(jobId, {
      status: "running",
      stage: "Preparing FFmpeg podcast render graph...",
      progress: 8,
      updatedAt: Date.now(),
    });
    const updateJob = (patch: Partial<PodcastJobState>) => {
      const cur = podcastExportJobs.get(jobId);
      if (!cur) return;
      podcastExportJobs.set(jobId, { ...cur, ...patch, updatedAt: Date.now() });
    };

    const { user: exportUser } = resolveRequestAuth(req);

    void (async () => {
      const safeStart = clamp(Number(short.startTime) || 0, 0, Math.max(0, project.duration - 0.5));
      const safeEnd = clamp(
        Number(short.endTime) || project.duration,
        safeStart + 0.5,
        project.duration
      );
      const clipDur = Number((safeEnd - safeStart).toFixed(2));
      const fps = ([24, 30, 60] as const).includes(short.fps) ? short.fps : 30;
      const aspectRatio: AspectRatio = (["9:16", "1:1", "16:9"] as const).includes(short.aspectRatio)
        ? short.aspectRatio
        : "9:16";
      const quality: ExportQuality = short.quality === "720p" ? "720p" : "1080p";
      const { outW, outH } = getOutputDimensions(aspectRatio, quality);

      const exportId = `exp_${crypto.randomBytes(4).toString("hex")}`;
      const slug =
        String(short.title || "podcast-short")
          .toLowerCase()
          .replace(/[^a-z0-9]+/g, "-")
          .replace(/^-|-$/g, "")
          .slice(0, 28) || "podcast-short";
      const filename = `${slug}-${aspectRatio.replace(":", "x")}-${exportId}.mp4`;
      const outPath = path.join(EXPORT_DIR, filename);

      const mattePath = matteId ? path.join(WORK_DIR, `${matteId}.bin`) : null;
      const hasMatte = Boolean(mattePath && fs.existsSync(mattePath) && project.hasVideo !== false);
      let assPath: string | null = null;
      let logoPath: string | null = null;

      try {
        if (!getFontsDir()) ensureFfmpegFonts();
        const fontsDir = getFontsDir();

        // Optional logo PNG
        if (short.watermark?.enabled && short.watermark.logoDataUrl) {
          const m = short.watermark.logoDataUrl.match(
            /^data:image\/(png|jpeg|jpg|webp)(?:;[^;,]+)*;base64,([A-Za-z0-9+/=\s]+)$/i
          );
          if (m) {
            const buf = Buffer.from(m[2].replace(/\s+/g, ""), "base64");
            if (buf.length > 0 && buf.length <= 4 * 1024 * 1024) {
              const ext = m[1].toLowerCase() === "jpeg" ? "jpg" : m[1].toLowerCase();
              logoPath = path.join(EXPORT_DIR, `pod_logo_${exportId}.${ext}`);
              fs.writeFileSync(logoPath, buf);
            }
          }
        }

        // Write ASS karaoke + text branding (aware of logo dimensions for lockup spacing)
        const assText = buildPodcastAssContent({
          outW,
          outH,
          clipStart: safeStart,
          clipEnd: safeEnd,
          dialogue: short.dialogue || [],
          subtitles: short.subtitles || createDefaultPodcastSubtitles(),
          watermark: short.watermark || createDefaultPodcastWatermark(),
          logoPath,
        });
        assPath = path.join(EXPORT_DIR, `pod_${exportId}.ass`);
        fs.writeFileSync(assPath, assText, "utf-8");

        const fx: PodcastFxTrackConfig = short.fx || createDefaultPodcastFx();
        const bgHex = /^#[0-9a-f]{6}$/i.test(fx.backgroundColor || "")
          ? fx.backgroundColor
          : "#000000";

        // Resolve local B-roll assets inside [safeStart, safeEnd]
        const resolvedBroll = (short.broll || [])
          .filter((b) => b.enabled && b.mediaUrl)
          .map((b) => {
            const relS = clamp(b.start - safeStart, 0, clipDur);
            const relE = clamp(b.end - safeStart, 0, clipDur);
            if (relE - relS < 0.08) return null;
            const cleanName = path.basename(String(b.mediaUrl).split("?")[0]);
            const localFile = path.join(brollDirFor(project.id), cleanName);
            if (!fs.existsSync(localFile)) return null;
            const isImg =
              b.mediaKind === "image" || /\.(png|jpg|jpeg|webp)$/i.test(cleanName);
            return {
              item: b,
              localFile,
              isImg,
              relS,
              relE,
              dur: Number((relE - relS).toFixed(3)),
            };
          })
          .filter((x): x is NonNullable<typeof x> => Boolean(x));

        const fastSeek = Math.max(0, safeStart - 2);
        const fineSeek = safeStart - fastSeek;
        const args: string[] = [
          "-y",
          "-ss",
          fastSeek.toFixed(3),
          "-i",
          project.filePath,
        ];

        let nextInputIdx = 1;
        let matteInputIdx = -1;
        if (hasMatte && mattePath) {
          args.push(
            "-framerate",
            String(fps),
            "-f",
            "image2pipe",
            "-vcodec",
            "mjpeg",
            "-i",
            "pipe:0"
          );
          matteInputIdx = nextInputIdx++;
        }

        const brollInputs = resolvedBroll.map((br) => {
          const idx = nextInputIdx++;
          if (br.isImg) {
            args.push("-loop", "1", "-t", br.dur.toFixed(3), "-i", br.localFile);
          } else {
            args.push("-stream_loop", "-1", "-t", br.dur.toFixed(3), "-i", br.localFile);
          }
          return { ...br, inputIdx: idx };
        });

        let logoInputIdx = -1;
        if (logoPath) {
          args.push("-loop", "1", "-t", clipDur.toFixed(3), "-i", logoPath);
          logoInputIdx = nextInputIdx++;
        }

        const filterParts: string[] = [];
        // Base background stage
        filterParts.push(
          `color=c=${bgHex}:s=${outW}x${outH}:r=${fps}:d=${clipDur.toFixed(3)},format=yuv420p[bg_raw]`
        );
        if (fx.studioVignette > 0.05) {
          const ang = (Math.PI / 5) * (0.6 + fx.studioVignette * 0.5);
          filterParts.push(`[bg_raw]vignette=angle=${ang.toFixed(3)}[bg_stage]`);
        } else {
          filterParts.push(`[bg_raw]copy[bg_stage]`);
        }

        let currentStageLabel = "bg_stage";

        if (project.hasVideo !== false && project.width > 0 && project.height > 0) {
          const srcW = project.width;
          const srcH = project.height;

          // Normalize & coalesce shot segments into relative [0, clipDur] windows
          const rawShots = (short.shots && short.shots.length > 0
            ? short.shots
            : [
                {
                  id: "shot_def",
                  start: safeStart,
                  end: safeEnd,
                  shotType: "single-closeup" as const,
                  primarySpeakerId: speakers[0]?.id || "spk_1",
                  transition: "cut" as const,
                  transitionDuration: 0.12,
                },
              ]
          )
            .map((s) => ({
              ...s,
              relS: clamp(s.start - safeStart, 0, clipDur),
              relE: clamp(s.end - safeStart, 0, clipDur),
            }))
            .filter((s) => s.relE - s.relS > 0.04)
            .sort((a, b) => a.relS - b.relS);

          const coalesced: typeof rawShots = [];
          for (const s of rawShots) {
            const prev = coalesced[coalesced.length - 1];
            if (
              prev &&
              prev.shotType === s.shotType &&
              prev.primarySpeakerId === s.primarySpeakerId &&
              prev.secondarySpeakerId === s.secondarySpeakerId &&
              Math.abs(prev.relE - s.relS) < 0.08
            ) {
              prev.relE = Math.max(prev.relE, s.relE);
            } else {
              coalesced.push({ ...s });
            }
          }
          if (coalesced.length > 0) {
            coalesced[0].relS = 0;
            coalesced[coalesced.length - 1].relE = clipDur;
          }

          // Collect all crop placements needed across coalesced shots
          interface ShotOverlayOp {
            relS: number;
            relE: number;
            transition: PodcastShotSegment["transition"];
            transitionDuration: number;
            sx: number;
            sy: number;
            sw: number;
            sh: number;
            dx: number;
            dy: number;
            dw: number;
            dh: number;
          }
          const ops: ShotOverlayOp[] = [];
          for (const sh of coalesced) {
            const spk1 =
              speakers.find((sp) => sp.id === sh.primarySpeakerId) || speakers[0];
            const spk2 =
              speakers.find((sp) => sp.id === sh.secondarySpeakerId) ||
              speakers.find((sp) => sp.id !== spk1?.id) ||
              speakers[0];
            const trType = sh.transition || "cut";
            const trDur = clamp(Number(sh.transitionDuration ?? 0.16), 0.04, 0.6);

            if (sh.shotType === "full-frame") {
              const p = computeFullFramePlacement({ srcW, srcH, outW, outH, fitMode: "contain" });
              ops.push({
                relS: sh.relS,
                relE: sh.relE,
                transition: trType,
                transitionDuration: trDur,
                sx: p.srcRect.x,
                sy: p.srcRect.y,
                sw: p.srcRect.w,
                sh: p.srcRect.h,
                dx: p.dstRect.x,
                dy: p.dstRect.y,
                dw: p.dstRect.w,
                dh: p.dstRect.h,
              });
            } else if (sh.shotType === "two-speaker" && spk1 && spk2) {
              const list = computeTwoSpeakerPlacements({
                srcW,
                srcH,
                outW,
                outH,
                speaker1: spk1,
                speaker2: spk2,
                layout: sh.twoPersonLayout || "stacked",
              });
              for (const p of list) {
                ops.push({
                  relS: sh.relS,
                  relE: sh.relE,
                  transition: trType,
                  transitionDuration: trDur,
                  sx: p.srcRect.x,
                  sy: p.srcRect.y,
                  sw: p.srcRect.w,
                  sh: p.srcRect.h,
                  dx: p.dstRect.x,
                  dy: p.dstRect.y,
                  dw: p.dstRect.w,
                  dh: p.dstRect.h,
                });
              }
            } else if (spk1) {
              const p = computeSingleSpeakerPlacement({
                srcW,
                srcH,
                outW,
                outH,
                speaker: spk1,
              });
              ops.push({
                relS: sh.relS,
                relE: sh.relE,
                transition: trType,
                transitionDuration: trDur,
                sx: p.srcRect.x,
                sy: p.srcRect.y,
                sw: p.srcRect.w,
                sh: p.srcRect.h,
                dx: p.dstRect.x,
                dy: p.dstRect.y,
                dw: p.dstRect.w,
                dh: p.dstRect.h,
              });
            }
          }

          filterParts.push(
            `[0:v]trim=start=${fineSeek.toFixed(3)}:duration=${clipDur.toFixed(
              3
            )},setpts=PTS-STARTPTS,fps=${fps},setsar=1[v_trimmed]`
          );

          if (ops.length > 0) {
            filterParts.push(
              `color=c=${bgHex}:s=${outW}x${outH}:r=${fps}:d=${clipDur.toFixed(3)},format=yuv420p[rgb_0]`
            );
            const splitLabels = ops.map((_, idx) => `[vs_${idx}]`).join("");
            if (ops.length === 1) {
              filterParts.push(`[v_trimmed]copy[vs_0]`);
            } else {
              filterParts.push(`[v_trimmed]split=${ops.length}${splitLabels}`);
            }

            let rgbPrev = "rgb_0";
            ops.forEach((op, idx) => {
              const cw = Math.max(16, Math.round(op.sw));
              const ch = Math.max(16, Math.round(op.sh));
              const cx = clamp(Math.round(op.sx), 0, Math.max(0, srcW - cw));
              const cy = clamp(Math.round(op.sy), 0, Math.max(0, srcH - ch));
              const dw = Math.max(16, Math.round(op.dw) & ~1);
              const dh = Math.max(16, Math.round(op.dh) & ~1);
              const fadeInDur = Math.min(op.transitionDuration, Math.max(0.05, (op.relE - op.relS) * 0.45));
              const fadeSuffix =
                op.relS > 0.02 && op.transition === "crossfade"
                  ? `,format=yuva420p,fade=t=in:st=${op.relS.toFixed(3)}:d=${fadeInDur.toFixed(3)}:alpha=1`
                  : "";
              filterParts.push(
                `[vs_${idx}]crop=${cw}:${ch}:${cx}:${cy},scale=${dw}:${dh}:flags=bicubic${fadeSuffix}[op_${idx}]`
              );
              const rgbNext = idx === ops.length - 1 ? "rgb_canvas" : `rgb_${idx + 1}`;
              filterParts.push(
                `[${rgbPrev}][op_${idx}]overlay=${Math.round(op.dx)}:${Math.round(
                  op.dy
                )}:shortest=1:enable='between(t,${op.relS.toFixed(3)},${op.relE.toFixed(
                  3
                )})'[${rgbNext}]`
              );
              rgbPrev = rgbNext;
            });

            if (hasMatte && matteInputIdx !== -1) {
              filterParts.push(
                `[${matteInputIdx}:v]trim=duration=${clipDur.toFixed(
                  3
                )},scale=${outW}:${outH}:flags=bilinear,format=gray,setpts=PTS-STARTPTS[matte_g]`
              );
              filterParts.push(`[rgb_canvas]format=yuva420p[rgb_y]`);
              filterParts.push(`[rgb_y][matte_g]alphamerge[spk_rgba]`);
              const shadowSpeakers = speakers.filter(
                (sp) => sp.cutout.backgroundRemoval && sp.cutout.shadowEnabled && sp.cutout.shadowOpacity > 0.05
              );
              const shadowOpacity =
                shadowSpeakers.length > 0
                  ? clamp(
                      shadowSpeakers.reduce((acc, s) => acc + s.cutout.shadowOpacity, 0) / shadowSpeakers.length,
                      0.05,
                      1
                    )
                  : 0;
              if (shadowOpacity > 0.05) {
                filterParts.push(`[spk_rgba]split[spk_fg][spk_s]`);
                filterParts.push(
                  `[spk_s]alphaextract,gblur=sigma=9,lut=y='val*${shadowOpacity.toFixed(2)}'[sh_a]`
                );
                filterParts.push(
                  `color=c=#000000:s=${outW}x${outH}:r=${fps}:d=${clipDur.toFixed(
                    3
                  )},format=yuv420p[sh_col]`
                );
                filterParts.push(`[sh_col][sh_a]alphamerge[spk_shadow]`);
                filterParts.push(
                  `[${currentStageLabel}][spk_shadow]overlay=0:8:shortest=1[stage_sh]`
                );
                filterParts.push(`[stage_sh][spk_fg]overlay=0:0:shortest=1[stage_spk]`);
              } else {
                filterParts.push(
                  `[${currentStageLabel}][spk_rgba]overlay=0:0:shortest=1[stage_spk]`
                );
              }
              currentStageLabel = "stage_spk";
            } else {
              filterParts.push(
                `[${currentStageLabel}][rgb_canvas]overlay=0:0:shortest=1[stage_spk]`
              );
              currentStageLabel = "stage_spk";
            }
          }
        } else if (project.hasAudio) {
          // Audio-only podcast: subtle crisp studio audio wave above subtitle zone
          filterParts.push(
            `[0:a]atrim=start=${fineSeek.toFixed(3)}:duration=${clipDur.toFixed(
              3
            )},asetpts=PTS-STARTPTS,showwaves=s=${outW}x240:mode=cline:rate=${fps}:colors=white@0.28[aud_wave]`
          );
          filterParts.push(
            `[${currentStageLabel}][aud_wave]overlay=0:${Math.round(outH * 0.44)}:shortest=1[stage_wave]`
          );
          currentStageLabel = "stage_wave";
        }

        // Composite B-Roll insertions sequentially with smooth fades
        brollInputs.forEach((br, idx) => {
          const td = clamp(br.item.transitionDuration ?? 0.24, 0.04, Math.max(0.05, br.dur / 2.5));
          const lbl = `broll_${idx}`;
          if (br.isImg) {
            filterParts.push(
              `[${br.inputIdx}:v]scale=${outW}:${outH}:force_original_aspect_ratio=increase,crop=${outW}:${outH},setsar=1,fps=${fps},setpts=PTS-STARTPTS+${br.relS.toFixed(
                3
              )}/TB,format=yuva420p,fade=t=in:st=${br.relS.toFixed(3)}:d=${td.toFixed(
                3
              )}:alpha=1,fade=t=out:st=${Math.max(br.relS, br.relE - td).toFixed(
                3
              )}:d=${td.toFixed(3)}:alpha=1[${lbl}]`
            );
          } else {
            filterParts.push(
              `[${br.inputIdx}:v]scale=${outW}:${outH}:force_original_aspect_ratio=increase,crop=${outW}:${outH},setsar=1,fps=${fps},setpts=PTS-STARTPTS+${br.relS.toFixed(
                3
              )}/TB,format=yuva420p,fade=t=in:st=${br.relS.toFixed(3)}:d=${td.toFixed(
                3
              )}:alpha=1,fade=t=out:st=${Math.max(br.relS, br.relE - td).toFixed(
                3
              )}:d=${td.toFixed(3)}:alpha=1[${lbl}]`
            );
          }
          const nextLbl = `stage_br_${idx}`;
          filterParts.push(
            `[${currentStageLabel}][${lbl}]overlay=0:0:eof_action=pass:enable='between(t,${br.relS.toFixed(
              3
            )},${br.relE.toFixed(3)})'[${nextLbl}]`
          );
          currentStageLabel = nextLbl;
        });

        // Watermark Image Logo Overlay (exact same horizontal lockup coordinates as preview)
        if (logoInputIdx !== -1 && short.watermark?.enabled) {
          const wmLayout = computePodcastWatermarkLayout({
            outW,
            outH,
            watermark: short.watermark,
            subtitles: short.subtitles || createDefaultPodcastSubtitles(),
            logoPath,
          });
          const wmOp = clampNum(short.watermark.opacity ?? 0.75, 0.1, 1.0);
          filterParts.push(
            `[${logoInputIdx}:v]scale=${wmLayout.logoW}:${wmLayout.logoH},format=rgba,colorchannelmixer=aa=${wmOp.toFixed(
              2
            )}[wm_logo]`
          );
          const lx = clamp(Math.round(wmLayout.startX), 0, Math.max(0, outW - wmLayout.logoW));
          const ly = clamp(
            Math.round(wmLayout.y - wmLayout.logoH / 2),
            0,
            Math.max(0, outH - wmLayout.logoH)
          );
          filterParts.push(
            `[${currentStageLabel}][wm_logo]overlay=${lx}:${ly}:shortest=1[stage_wm]`
          );
          currentStageLabel = "stage_wm";
        }

        // Burn Karaoke ASS Subtitles + Branding Text
        const escapedAss = assPath.replace(/\\/g, "/").replace(/:/g, "\\:").replace(/'/g, "\\'");
        const escapedFonts = fontsDir
          ? fontsDir.replace(/\\/g, "/").replace(/:/g, "\\:").replace(/'/g, "\\'")
          : "";
        const assFilter = escapedFonts
          ? `ass='${escapedAss}':fontsdir='${escapedFonts}'`
          : `ass='${escapedAss}'`;
        filterParts.push(`[${currentStageLabel}]${assFilter},format=yuv420p[v_final]`);

        // Continuous Audio Track
        const hasAudio = Boolean(project.hasAudio) && !fx.audioMuted;
        if (hasAudio) {
          const gain = clampNum(fx.audioGain ?? 1.0, 0.1, 2.5);
          filterParts.push(
            `[0:a]atrim=start=${fineSeek.toFixed(3)}:duration=${clipDur.toFixed(
              3
            )},asetpts=PTS-STARTPTS,volume=${gain.toFixed(2)}[a_final]`
          );
        } else {
          filterParts.push(
            `anullsrc=r=44100:cl=stereo:d=${clipDur.toFixed(3)}[a_final]`
          );
        }

        args.push(
          "-filter_complex",
          filterParts.join(";"),
          "-map",
          "[v_final]",
          "-map",
          "[a_final]",
          "-t",
          clipDur.toFixed(3),
          "-c:v",
          "libx264",
          "-preset",
          "veryfast",
          "-crf",
          "18",
          "-pix_fmt",
          "yuv420p",
          "-c:a",
          "aac",
          "-b:a",
          "192k",
          "-movflags",
          "+faststart",
          "-threads",
          "0",
          outPath
        );

        updateJob({ stage: "Rendering vertical 9:16 Podcast Short MP4...", progress: 35 });

        await new Promise<void>((resolve, reject) => {
          const child = spawn(FFMPEG_BIN, args, { stdio: ["pipe", "ignore", "pipe"] });
          let stderrTail = "";
          child.stderr.on("data", (chunk: Buffer) => {
            const text = chunk.toString();
            stderrTail = (stderrTail + text).slice(-4000);
            const m = text.match(/time=(\d+):(\d+):(\d+(?:\.\d+)?)/);
            if (m) {
              const curSec = Number(m[1]) * 3600 + Number(m[2]) * 60 + Number(m[3]);
              const pct = clamp(Math.round(35 + (curSec / Math.max(0.5, clipDur)) * 62), 35, 97);
              updateJob({ progress: pct, stage: `Encoding Podcast Short (${pct}%)...` });
            }
          });
          child.on("error", reject);
          child.on("close", (code) => {
            if (code === 0) resolve();
            else reject(new Error(`FFmpeg export failed (${code}): ${stderrTail.slice(-600)}`));
          });

          if (hasMatte && mattePath) {
            try {
              const expectedFrames = Math.max(1, Math.round(clipDur * fps));
              const matteStream = readUInt32FrameLengthsAndBuildStream(mattePath, expectedFrames);
              matteStream.on("error", () => {
                child.stdin.end();
              });
              child.stdin.on("error", () => undefined);
              matteStream.pipe(child.stdin);
            } catch (pipeErr) {
              child.stdin.end();
              reject(pipeErr);
            }
          } else {
            child.stdin.end();
          }
        });

        const stat = fs.statSync(outPath);
        const exportRecord = {
          id: exportId,
          userId: exportUser?.id,
          projectId: project.id,
          projectTitle: project.originalName,
          clipId: short.id,
          clipTitle: short.title || "Podcast Short",
          filename,
          downloadUrl: `/api/exports/${filename}?download=1`,
          previewUrl: `/api/exports/${filename}`,
          aspectRatio,
          cropMode: "fill" as const,
          captionStyle: "clean" as const,
          quality,
          duration: clipDur,
          sizeBytes: stat.size,
          createdAt: new Date().toISOString(),
        };
        exportsList.unshift(exportRecord);
        saveExports();

        updateJob({
          status: "done",
          stage: "Export complete",
          progress: 100,
          exportRecord,
        });
      } catch (err) {
        const msg = err instanceof Error ? err.message : "Podcast export failed.";
        try {
          if (fs.existsSync(outPath)) fs.unlinkSync(outPath);
        } catch {
          // ignore
        }
        updateJob({ status: "error", stage: "Export failed", error: msg });
      } finally {
        for (const f of [assPath, logoPath, mattePath]) {
          try {
            if (f && fs.existsSync(f)) fs.unlinkSync(f);
          } catch {
            // ignore
          }
        }
      }
    })();

    res.json({ jobId, stage: "Preparing FFmpeg podcast render graph..." });
  });

  app.get("/api/podcast/export/:jobId/status", (req, res) => {
    const job = podcastExportJobs.get(req.params.jobId);
    if (!job) {
      res.status(404).json({ error: "Export job not found." });
      return;
    }
    res.json(job);
  });
}
