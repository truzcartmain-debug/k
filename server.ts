import "dotenv/config";
import express from "express";
import fs from "fs";
import path from "path";
import crypto from "crypto";
import { execFile } from "child_process";
import { promisify } from "util";
import multer from "multer";
import { GoogleGenAI, Type, ThinkingLevel } from "@google/genai";

import { createGunzip } from "zlib";
import { pipeline } from "stream/promises";
import { Readable } from "stream";
import { AsyncLocalStorage } from "async_hooks";
import {
  runTaskWithFallback,
  runTtsWithFallback,
  getPublicModelCatalog,
  getProviderKeys,
  MODEL_REGISTRY,
  type AiTaskType,
  type TaskCompatibilityRequirements,
} from "./server/aiRouter.ts";
import {
  computeNeonOutlineMetrics,
  getNeonOutlineTimeline,
  hexToAssBgr,
  resolveNeonOutlineConfig,
  splitBeatIntoTwoLines,
} from "./src/lib/neonOutline.ts";
import type { NeonOutlineConfig } from "./src/types.ts";

const execFileAsync = promisify(execFile);

let FFMPEG_BIN = "ffmpeg";
const FFPROBE_BIN = "ffprobe";
const RUNTIME_BIN_DIR = "/tmp/klipcut/bin";
const RUNTIME_FONTS_DIR = "/tmp/klipcut/fonts";
const RUNTIME_FONTS_CONF = "/tmp/klipcut/fonts.conf";
let RESOLVED_FONTS_DIR: string | null = null;
let RESOLVED_FONTCONFIG_FILE: string | null = null;
let RESOLVED_FONTCONFIG_PATH: string | null = null;

function collectFontFilesRecursive(dirPath: string, depth = 0): string[] {
  if (depth > 4 || !fs.existsSync(dirPath)) return [];
  const results: string[] = [];
  try {
    const entries = fs.readdirSync(dirPath, { withFileTypes: true });
    for (const entry of entries) {
      const fullPath = path.join(dirPath, entry.name);
      if (entry.isDirectory()) {
        results.push(...collectFontFilesRecursive(fullPath, depth + 1));
      } else if (/\.(ttf|otf|ttc)$/i.test(entry.name)) {
        results.push(fullPath);
      }
    }
  } catch {
    // ignore unreadable directories
  }
  return results;
}

function ensureFfmpegFonts(): void {
  try {
    fs.mkdirSync(RUNTIME_FONTS_DIR, { recursive: true });
    const moduleDir =
      typeof import.meta.dirname === "string" ? import.meta.dirname : process.cwd();
    const candidateRoots = [
      path.resolve(process.cwd(), "public/fonts"),
      path.resolve(process.cwd(), "dist/fonts"),
      path.resolve(process.cwd(), "fonts"),
      path.resolve(moduleDir, "public/fonts"),
      path.resolve(moduleDir, "dist/fonts"),
      path.resolve(moduleDir, "fonts"),
      "/usr/share/fonts",
      "/usr/local/share/fonts",
      "/system/fonts",
    ];
    const searchRoots = Array.from(new Set(candidateRoots));
    const seenNames = new Set<string>();
    let linkedCount = 0;

    for (const root of searchRoots) {
      const files = collectFontFilesRecursive(root);
      for (const srcPath of files) {
        const base = path.basename(srcPath);
        if (seenNames.has(base)) continue;
        seenNames.add(base);
        const destPath = path.join(RUNTIME_FONTS_DIR, base);
        if (!fs.existsSync(destPath)) {
          try {
            fs.copyFileSync(srcPath, destPath);
          } catch {
            try {
              fs.symlinkSync(srcPath, destPath);
            } catch {
              continue;
            }
          }
        }
        linkedCount++;
      }
    }

    if (linkedCount > 0) {
      RESOLVED_FONTS_DIR = RUNTIME_FONTS_DIR;
    }

    const dirLines = [
      `  <dir>${RUNTIME_FONTS_DIR}</dir>`,
      ...(fs.existsSync("/usr/share/fonts") ? ['  <dir>/usr/share/fonts</dir>'] : []),
      ...(fs.existsSync("/usr/local/share/fonts") ? ['  <dir>/usr/local/share/fonts</dir>'] : []),
      ...(fs.existsSync("/etc/fonts/conf.d")
        ? ['  <include ignore_missing="yes">/etc/fonts/conf.d</include>']
        : []),
    ];
    const confXml = [
      '<?xml version="1.0"?>',
      "<fontconfig>",
      ...dirLines,
      '  <cachedir>/tmp/klipcut/fontcache</cachedir>',
      "</fontconfig>",
      "",
    ].join("\n");
    fs.mkdirSync("/tmp/klipcut/fontcache", { recursive: true });
    fs.writeFileSync(RUNTIME_FONTS_CONF, confXml, "utf-8");
    RESOLVED_FONTCONFIG_FILE = RUNTIME_FONTS_CONF;
    RESOLVED_FONTCONFIG_PATH = "/tmp/klipcut";
  } catch (err) {
    console.warn("Font discovery warning:", err instanceof Error ? err.message : err);
  }
}

async function runFfmpeg(args: string[]) {
  const env: NodeJS.ProcessEnv = { ...process.env };
  if (RESOLVED_FONTCONFIG_FILE) {
    env.FONTCONFIG_FILE = RESOLVED_FONTCONFIG_FILE;
  }
  if (RESOLVED_FONTCONFIG_PATH) {
    env.FONTCONFIG_PATH = RESOLVED_FONTCONFIG_PATH;
  }
  return execFileAsync(FFMPEG_BIN, args, { env });
}

async function canRunBinary(bin: string, args: string[] = ["-version"]): Promise<boolean> {
  try {
    await execFileAsync(bin, args, { timeout: 5000 });
    return true;
  } catch {
    return false;
  }
}

async function ensureFfmpegBinary(): Promise<void> {
  ensureFfmpegFonts();
  if (await canRunBinary("ffmpeg")) {
    FFMPEG_BIN = "ffmpeg";
    return;
  }
  const cachedPath = path.join(RUNTIME_BIN_DIR, "ffmpeg");
  if (fs.existsSync(cachedPath)) {
    try {
      fs.chmodSync(cachedPath, 0o755);
    } catch {
      // ignore
    }
    if (await canRunBinary(cachedPath)) {
      FFMPEG_BIN = cachedPath;
      return;
    }
  }
  const platform = process.platform;
  const arch = process.arch;
  const url = `https://github.com/eugeneware/ffmpeg-static/releases/download/b6.1.1/ffmpeg-${platform}-${arch}.gz`;
  try {
    fs.mkdirSync(RUNTIME_BIN_DIR, { recursive: true });
    const res = await fetch(url);
    if (!res.ok || !res.body) {
      throw new Error(`HTTP ${res.status}`);
    }
    const tmpPath = `${cachedPath}.tmp_${crypto.randomBytes(4).toString("hex")}`;
    await pipeline(
      Readable.fromWeb(res.body as unknown as import("stream/web").ReadableStream),
      createGunzip(),
      fs.createWriteStream(tmpPath)
    );
    fs.chmodSync(tmpPath, 0o755);
    fs.renameSync(tmpPath, cachedPath);
    FFMPEG_BIN = cachedPath;
  } catch (err) {
    console.warn("Could not download static ffmpeg fallback:", err instanceof Error ? err.message : err);
  }
}

const PORT = Number(process.env.PORT) || 3000;
const WORK_ROOT = "/tmp/klipcut";
const UPLOAD_DIR = path.join(WORK_ROOT, "uploads");
const WORK_DIR = path.join(WORK_ROOT, "work");
const EXPORT_DIR = path.join(WORK_ROOT, "exports");
const PROJECTS_DB_PATH = path.join(WORK_ROOT, "projects.json");
const EXPORTS_DB_PATH = path.join(WORK_ROOT, "exports.json");
const PRESETS_DB_PATH = path.join(WORK_ROOT, "presets.json");
const USERS_DB_PATH = path.join(WORK_ROOT, "users.json");
const USER_DATA_DB_PATH = path.join(WORK_ROOT, "user_data.json");
const AI_SETTINGS_DB_PATH = path.join(WORK_ROOT, "ai_settings.json");
const SESSION_COOKIE_NAME = "klipcut_session";
const SESSION_TTL_MS = 7 * 24 * 60 * 60 * 1000;
const SESSION_SECRET = process.env.SESSION_SECRET || crypto.randomBytes(32).toString("hex");

for (const dir of [WORK_ROOT, UPLOAD_DIR, WORK_DIR, EXPORT_DIR]) {
  fs.mkdirSync(dir, { recursive: true });
}

interface CaptionWord {
  word: string;
  start: number;
  end: number;
}

interface CaptionBeat {
  id: string;
  start: number;
  end: number;
  text: string;
  line1?: string;
  line2?: string;
  emphasisWord?: string;
  words?: CaptionWord[];
}

interface ScoreBreakdown {
  hook: number;
  flow: number;
  value: number;
  trend: number;
}

interface OnScreenTextItem {
  id: string;
  text: string;
  start: number;
  end: number;
}

interface SplitRegionConfig {
  x: number;
  y: number;
  zoom: number;
}

interface WatermarkConfig {
  enabled: boolean;
  type: "text" | "image";
  text?: string;
  imageDataUrl?: string;
  position: "top-left" | "top-right" | "bottom-left" | "bottom-right" | "center";
  opacity: number;
  scale: number;
}

interface ClipCandidate {
  id: string;
  title: string;
  hook: string;
  viralityScore: number;
  scoreBreakdown: ScoreBreakdown;
  category: string;
  startTime: number;
  endTime: number;
  reason: string;
  focusX: number;
  aspectRatio: "9:16" | "1:1" | "16:9";
  cropMode: "fill" | "fit" | "split";
  splitSource?: "self" | "project";
  splitSecondaryProjectId?: string;
  splitRatio?: number;
  splitDivider?: boolean;
  splitTopCrop?: SplitRegionConfig;
  splitBottomCrop?: SplitRegionConfig;
  colorGrade?: "none" | "speed-crisp" | "viral-hdr" | "crisp-punch" | "cinematic" | "warm-glow" | "cool-neon" | "high-contrast";
  sharpness?: number;
  ccBrightness?: number;
  ccContrast?: number;
  ccSaturation?: number;
  beatPulse?: boolean;
  impactShake?: boolean;
  impactFlash?: boolean;
  impactFlashMode?: "auto" | "green" | "red";
  endingEffect?: "none" | "busted" | "wasted" | "tbc";
  endingEmoji?: string;
  pinnedTag?: string;
  watermark?: WatermarkConfig;
  captionStyle:
    | "hormozi"
    | "speed-viral"
    | "reaction-pop"
    | "clean"
    | "neon"
    | "serif"
    | "ae-crimson-halo"
    | "ae-white-halo"
    | "ae-ember-red"
    | "ae-glow"
    | "ae-amber"
    | "ae-cyan"
    | "ae-violet"
    | "ae-emerald"
    | "ae-crimson"
    | "none";
  captionAnimation?:
    | "word-pop"
    | "pop"
    | "word-pill"
    | "zoom-slam"
    | "blur-slam"
    | "bounce"
    | "karaoke"
    | "focus-blur"
    | "glow-sweep"
    | "glow"
    | "flip-in"
    | "slide-up"
    | "typewriter"
    | "ae-ember-type"
    | "ae-crimson-split"
    | "ae-word-blur"
    | "ae-glow-drift"
    | "ae-glow-fade"
    | "ae-grow"
    | "ae-bloom-grow"
    | "fade-in"
    | "ae-tracking"
    | "ae-char-wave"
    | "ae-skew-wipe"
    | "ae-glitch"
    | "ae-swirl-in"
    | "ae-wipe-reveal"
    | "ae-word-snap"
    | "ae-cinematic-fade"
    | "ae-drip-glow"
    | "neon-outline"
    | "none";
  captionMode?: "phrase" | "single-word";
  captionOffset?: number;
  captionPosition: "bottom" | "middle" | "top";
  captionSize: "sm" | "md" | "lg";
  neonOutlineConfig?: NeonOutlineConfig;
  subtitleLanguage?: "auto" | "en" | "hinglish" | "hi" | "es";
  onScreenTextEnabled?: boolean;
  onScreenTextStyle?:
    | "white-box"
    | "banner"
    | "bold-white"
    | "lime-box"
    | "minimal"
    | "ae-crimson-halo"
    | "ae-white-halo"
    | "ae-ember-red"
    | "ae-glow"
    | "ae-amber"
    | "ae-cyan"
    | "ae-violet"
    | "ae-emerald"
    | "ae-crimson";
  onScreenTextAnimation?:
    | "pop"
    | "slide-up"
    | "zoom-slam"
    | "glow"
    | "typewriter"
    | "ae-ember-type"
    | "ae-crimson-split"
    | "ae-word-blur"
    | "ae-glow-drift"
    | "ae-glow-fade"
    | "ae-grow"
    | "ae-bloom-grow"
    | "fade-in"
    | "ae-tracking"
    | "ae-char-wave"
    | "ae-skew-wipe"
    | "ae-glitch"
    | "ae-swirl-in"
    | "ae-wipe-reveal"
    | "ae-word-snap"
    | "ae-cinematic-fade"
    | "ae-drip-glow"
    | "none";
  onScreenTextPosition?: "top" | "upper-middle" | "lower-middle";
  onScreenTextX?: number;
  onScreenTextY?: number;
  onScreenTexts?: OnScreenTextItem[];
  sfxEnabled?: boolean;
  sfxVolume?: number;
  sfxCues?: SfxCue[];
  captions: CaptionBeat[];
  thumbnailUrl?: string;
  isCustom?: boolean;
}

type SfxId =
  | "shocked"
  | "bruh"
  | "faaah"
  | "metal-gear-alert"
  | "rizz"
  | "camera-flash"
  | "lego-die"
  | "spongebob-fail"
  | "bone-crack"
  | "dry-fart"
  | "anime-ahh"
  | "ding"
  | "boom"
  | "core";

type SfxIntensity = "subtle" | "balanced" | "hype";

interface SfxCue {
  id: string;
  sfxId: SfxId;
  time: number;
  volume?: number;
  reason?: string;
  flashColor?: "none" | "green" | "red";
}

const SFX_CATALOG_SERVER: Array<{
  id: SfxId;
  label: string;
  file: string;
  vibe: string;
}> = [
  { id: "ding", label: "Ding (Green Flash)", file: "public/assets/aistudio/ding-sound-effect.mp3", vibe: "Correct answer, win, clean W, green flash trigger" },
  { id: "boom", label: "Boom (Red Flash)", file: "public/assets/aistudio/boom-sound-effect.mp3", vibe: "Heavy sub-bass drop, L moment, red flash impact" },
  { id: "bone-crack", label: "Crack (Red Flash)", file: "public/assets/aistudio/bone-crack__1__9b3ba8bb.mp3", vibe: "Hard hit, oof impact, bone crack red flash" },
  { id: "core", label: "Core (Red Flash)", file: "public/assets/aistudio/core-sound-effect.mp3", vibe: "Deep core impact hit, dark glitch drop, red flash" },
  { id: "shocked", label: "Shocked Boom", file: "public/assets/aistudio/shocked-sound-effect_65dee4c5.mp3", vibe: "Plot twist, dramatic claim, sudden shock" },
  { id: "metal-gear-alert", label: "Alert (!)", file: "public/assets/aistudio/metal-gear-alert-sound-effect_XKoHReZ_a9b37689.mp3", vibe: "Wait-what moment, spotted danger, surprise reveal" },
  { id: "bruh", label: "Bruh", file: "public/assets/aistudio/bruh-sound-effect_WstdzdM_6a04c344.mp3", vibe: "Deadpan fail, silly mistake, awkward reaction" },
  { id: "faaah", label: "Faaah Scream", file: "public/assets/aistudio/faaah__1__c8b03ff0.mp3", vibe: "Rage scream, panic, chaotic fail" },
  { id: "rizz", label: "Rizz", file: "public/assets/aistudio/rizz-sound-effect__1__dbbde7a7.mp3", vibe: "Smooth comeback, confident flex, clutch play" },
  { id: "camera-flash", label: "Camera Flash", file: "public/assets/aistudio/camera-flash-sound-effect_58f18e86.mp3", vibe: "Freeze-frame, caught in 4K, busted snapshot" },
  { id: "lego-die", label: "Lego Break", file: "public/assets/aistudio/lego-die_52863c02.mp3", vibe: "Knocked out, instant defeat, comedic crash" },
  { id: "spongebob-fail", label: "Fail Trombone", file: "public/assets/aistudio/spongebob-fail__1__7a21ade9.mp3", vibe: "Wasted / sad womp-womp, anticlimactic loss" },
  { id: "dry-fart", label: "Dry Fart", file: "public/assets/aistudio/dry-fart__1__11c2bbd0.mp3", vibe: "Comedic punchline, awkward silence breaker" },
  { id: "anime-ahh", label: "Anime Ahh", file: "public/assets/aistudio/anime-ahh_059c7e7e.mp3", vibe: "Exaggerated meme reaction, goofy surprise" },
];

const SFX_PATH_BY_ID = new Map<string, string>(
  SFX_CATALOG_SERVER.map((s) => [s.id, path.resolve(process.cwd(), s.file)])
);

interface TranscriptLine {
  id: string;
  start: number;
  end: number;
  text: string;
}

interface ProjectInternal {
  id: string;
  userId?: string;
  videoMode?: "standard" | "streamer";
  originalName: string;
  filePath: string;
  mimeType: string;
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
  analysisSettings?: {
    videoMode?: "standard" | "streamer";
    targetDuration: "auto" | "7-17s" | "short" | "medium" | "long";
    minDuration?: number;
    maxDuration?: number;
    minClips?: number;
    maxClips: number;
    aspectRatio: "9:16" | "1:1" | "16:9";
    focusTopic: string;
    aiModel?: string;
    autoApplyAiEdits?: boolean;
    autoSfx?: boolean;
  };
  clips: ClipCandidate[];
  transcript: TranscriptLine[];
}

interface ExportRecord {
  id: string;
  userId?: string;
  projectId: string;
  projectTitle: string;
  clipId: string;
  clipTitle: string;
  filename: string;
  downloadUrl: string;
  previewUrl: string;
  aspectRatio: "9:16" | "1:1" | "16:9";
  cropMode: "fill" | "fit" | "split";
  captionStyle:
    | "hormozi"
    | "speed-viral"
    | "reaction-pop"
    | "clean"
    | "neon"
    | "serif"
    | "ae-crimson-halo"
    | "ae-white-halo"
    | "ae-ember-red"
    | "ae-glow"
    | "ae-amber"
    | "ae-cyan"
    | "ae-violet"
    | "ae-emerald"
    | "ae-crimson"
    | "none";
  quality: "720p" | "1080p";
  duration: number;
  sizeBytes: number;
  createdAt: string;
}

interface SavedClipPreset {
  id: string;
  name: string;
  createdAt: string;
  settings: Partial<ClipCandidate> & { videoMode?: "standard" | "streamer" };
}

interface UserRecord {
  id: string;
  name: string;
  email: string;
  passwordHash: string;
  createdAt: string;
}

interface UserSavedDataRecord {
  presets: SavedClipPreset[];
  settings?: ProjectInternal["analysisSettings"];
  autoAnalyze?: boolean;
  selectedUploadPresetId?: string;
  updatedAt: string;
}

const projects = new Map<string, ProjectInternal>();
const exportsList: ExportRecord[] = [];
const savedPresets: SavedClipPreset[] = [];
const usersById = new Map<string, UserRecord>();
const usersByEmail = new Map<string, UserRecord>();
const userDataMap = new Map<string, UserSavedDataRecord>();

function loadState() {
  try {
    if (fs.existsSync(PROJECTS_DB_PATH)) {
      const raw = JSON.parse(fs.readFileSync(PROJECTS_DB_PATH, "utf-8")) as ProjectInternal[];
      for (const p of raw) {
        if (p.filePath && fs.existsSync(p.filePath)) {
          projects.set(p.id, p);
        }
      }
    }
  } catch (err) {
    console.warn("Could not restore projects index:", err);
  }
  try {
    if (fs.existsSync(EXPORTS_DB_PATH)) {
      const raw = JSON.parse(fs.readFileSync(EXPORTS_DB_PATH, "utf-8")) as ExportRecord[];
      for (const exp of raw) {
        if (fs.existsSync(path.join(EXPORT_DIR, exp.filename))) {
          exportsList.push(exp);
        }
      }
    }
  } catch (err) {
    console.warn("Could not restore exports index:", err);
  }
  try {
    if (fs.existsSync(PRESETS_DB_PATH)) {
      const raw = JSON.parse(fs.readFileSync(PRESETS_DB_PATH, "utf-8")) as SavedClipPreset[];
      if (Array.isArray(raw)) {
        for (const preset of raw) {
          if (preset && typeof preset.id === "string" && typeof preset.name === "string" && preset.settings) {
            savedPresets.push(preset);
          }
        }
      }
    }
  } catch (err) {
    console.warn("Could not restore presets index:", err);
  }
  try {
    if (fs.existsSync(USERS_DB_PATH)) {
      const raw = JSON.parse(fs.readFileSync(USERS_DB_PATH, "utf-8")) as UserRecord[];
      if (Array.isArray(raw)) {
        for (const u of raw) {
          if (u && typeof u.id === "string" && typeof u.email === "string" && typeof u.passwordHash === "string") {
            const normEmail = u.email.trim().toLowerCase();
            const cleanUser: UserRecord = { ...u, email: normEmail };
            usersById.set(cleanUser.id, cleanUser);
            usersByEmail.set(normEmail, cleanUser);
          }
        }
      }
    }
  } catch (err) {
    console.warn("Could not restore users index:", err);
  }
  try {
    if (fs.existsSync(USER_DATA_DB_PATH)) {
      const raw = JSON.parse(fs.readFileSync(USER_DATA_DB_PATH, "utf-8")) as Record<string, UserSavedDataRecord>;
      if (raw && typeof raw === "object") {
        for (const [uid, data] of Object.entries(raw)) {
          if (data && typeof data === "object") {
            userDataMap.set(uid, {
              presets: Array.isArray(data.presets) ? data.presets.slice(0, 50) : [],
              settings: data.settings,
              autoAnalyze: typeof data.autoAnalyze === "boolean" ? data.autoAnalyze : undefined,
              selectedUploadPresetId:
                typeof data.selectedUploadPresetId === "string"
                  ? data.selectedUploadPresetId.slice(0, 64)
                  : undefined,
              updatedAt: typeof data.updatedAt === "string" ? data.updatedAt : new Date().toISOString(),
            });
          }
        }
      }
    }
  } catch (err) {
    console.warn("Could not restore user data index:", err);
  }
}

function saveProjects() {
  try {
    fs.writeFileSync(PROJECTS_DB_PATH, JSON.stringify(Array.from(projects.values()), null, 2));
  } catch (err) {
    console.warn("Failed saving projects index:", err);
  }
}

function saveExports() {
  try {
    fs.writeFileSync(EXPORTS_DB_PATH, JSON.stringify(exportsList, null, 2));
  } catch (err) {
    console.warn("Failed saving exports index:", err);
  }
}

function savePresets() {
  try {
    fs.writeFileSync(PRESETS_DB_PATH, JSON.stringify(savedPresets.slice(0, 50), null, 2));
  } catch (err) {
    console.warn("Failed saving presets index:", err);
  }
}

function saveUsers() {
  try {
    fs.writeFileSync(USERS_DB_PATH, JSON.stringify(Array.from(usersById.values()), null, 2));
  } catch (err) {
    console.warn("Failed saving users index:", err);
  }
}

function saveUserData() {
  try {
    const obj: Record<string, UserSavedDataRecord> = {};
    for (const [uid, data] of userDataMap.entries()) {
      obj[uid] = data;
    }
    fs.writeFileSync(USER_DATA_DB_PATH, JSON.stringify(obj, null, 2));
  } catch (err) {
    console.warn("Failed saving user data index:", err);
  }
}

loadState();

function toPublicProject(p: ProjectInternal) {
  const { filePath: _fp, mimeType: _mt, userId: _uid, ...rest } = p;
  return rest;
}

function toPublicExport(exp: ExportRecord) {
  const { userId: _uid, ...rest } = exp;
  return rest;
}

function toPublicUser(u: UserRecord) {
  return {
    id: u.id,
    name: u.name,
    email: u.email,
    createdAt: u.createdAt,
  };
}

function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString("hex");
  const derived = crypto.scryptSync(password, salt, 64).toString("hex");
  return `${salt}:${derived}`;
}

function verifyPassword(password: string, storedHash: string): boolean {
  const parts = storedHash.split(":");
  if (parts.length !== 2) return false;
  const [salt, expectedHex] = parts;
  if (!salt || !expectedHex) return false;
  try {
    const derived = crypto.scryptSync(password, salt, 64);
    const expected = Buffer.from(expectedHex, "hex");
    if (derived.length !== expected.length) return false;
    return crypto.timingSafeEqual(derived, expected);
  } catch {
    return false;
  }
}

function signSessionToken(userId: string): string {
  const payload = Buffer.from(
    JSON.stringify({ uid: userId, exp: Date.now() + SESSION_TTL_MS }),
    "utf-8"
  ).toString("base64url");
  const sig = crypto.createHmac("sha256", SESSION_SECRET).update(payload).digest("base64url");
  return `${payload}.${sig}`;
}

function verifySessionToken(token: string): string | null {
  if (!token || typeof token !== "string") return null;
  const dotIdx = token.indexOf(".");
  if (dotIdx <= 0) return null;
  const payload = token.slice(0, dotIdx);
  const sig = token.slice(dotIdx + 1);
  if (!payload || !sig) return null;
  try {
    const expectedSig = crypto
      .createHmac("sha256", SESSION_SECRET)
      .update(payload)
      .digest("base64url");
    const sigBuf = Buffer.from(sig, "utf-8");
    const expectedBuf = Buffer.from(expectedSig, "utf-8");
    if (sigBuf.length !== expectedBuf.length || !crypto.timingSafeEqual(sigBuf, expectedBuf)) {
      return null;
    }
    const parsed = JSON.parse(Buffer.from(payload, "base64url").toString("utf-8")) as {
      uid?: string;
      exp?: number;
    };
    if (!parsed.uid || typeof parsed.exp !== "number" || Date.now() > parsed.exp) {
      return null;
    }
    return parsed.uid;
  } catch {
    return null;
  }
}

function parseCookies(cookieHeader: string | undefined): Record<string, string> {
  const result: Record<string, string> = {};
  if (!cookieHeader) return result;
  for (const part of cookieHeader.split(";")) {
    const eqIdx = part.indexOf("=");
    if (eqIdx <= 0) continue;
    const key = part.slice(0, eqIdx).trim();
    const val = part.slice(eqIdx + 1).trim();
    if (key) {
      try {
        result[key] = decodeURIComponent(val);
      } catch {
        result[key] = val;
      }
    }
  }
  return result;
}

function signMediaToken(userId: string): string {
  const payload = Buffer.from(
    JSON.stringify({ uid: userId, scope: "media", exp: Date.now() + SESSION_TTL_MS }),
    "utf-8"
  ).toString("base64url");
  const sig = crypto.createHmac("sha256", SESSION_SECRET).update(payload).digest("base64url");
  return `${payload}.${sig}`;
}

function verifyMediaToken(token: string): string | null {
  if (!token || typeof token !== "string") return null;
  const dotIdx = token.indexOf(".");
  if (dotIdx <= 0) return null;
  const payload = token.slice(0, dotIdx);
  const sig = token.slice(dotIdx + 1);
  if (!payload || !sig) return null;
  try {
    const expectedSig = crypto
      .createHmac("sha256", SESSION_SECRET)
      .update(payload)
      .digest("base64url");
    const sigBuf = Buffer.from(sig, "utf-8");
    const expectedBuf = Buffer.from(expectedSig, "utf-8");
    if (sigBuf.length !== expectedBuf.length || !crypto.timingSafeEqual(sigBuf, expectedBuf)) {
      return null;
    }
    const parsed = JSON.parse(Buffer.from(payload, "base64url").toString("utf-8")) as {
      uid?: string;
      scope?: string;
      exp?: number;
    };
    if (
      !parsed.uid ||
      parsed.scope !== "media" ||
      typeof parsed.exp !== "number" ||
      Date.now() > parsed.exp
    ) {
      return null;
    }
    return parsed.uid;
  } catch {
    return null;
  }
}

function resolveRequestAuth(req: express.Request): {
  user: UserRecord | null;
  viaCookieOnly: boolean;
} {
  const authHeader = typeof req.headers.authorization === "string" ? req.headers.authorization : "";
  if (authHeader.startsWith("Bearer ")) {
    const bearerToken = authHeader.slice(7).trim();
    const uid = verifySessionToken(bearerToken);
    const user = uid ? usersById.get(uid) || null : null;
    if (user) {
      return { user, viaCookieOnly: false };
    }
  }
  const cookies = parseCookies(req.headers.cookie);
  const cookieToken = cookies[SESSION_COOKIE_NAME];
  if (cookieToken) {
    const uid = verifySessionToken(cookieToken);
    const user = uid ? usersById.get(uid) || null : null;
    if (user) {
      return { user, viaCookieOnly: true };
    }
  }
  const isMediaRead =
    (req.method === "GET" || req.method === "HEAD") &&
    (req.originalUrl.startsWith("/api/videos/") || req.originalUrl.startsWith("/api/exports/"));
  if (isMediaRead && typeof req.query?.mt === "string") {
    const uid = verifyMediaToken(req.query.mt);
    const user = uid ? usersById.get(uid) || null : null;
    if (user) {
      return { user, viaCookieOnly: false };
    }
  }
  return { user: null, viaCookieOnly: false };
}

function setSessionCookie(req: express.Request, res: express.Response, token: string): void {
  const isHttps = req.secure || req.headers["x-forwarded-proto"] === "https";
  const maxAgeSec = Math.floor(SESSION_TTL_MS / 1000);
  const parts = [
    `${SESSION_COOKIE_NAME}=${encodeURIComponent(token)}`,
    "Path=/",
    "HttpOnly",
    `Max-Age=${maxAgeSec}`,
  ];
  if (isHttps) {
    parts.push("Secure", "SameSite=None", "Partitioned");
  } else {
    parts.push("SameSite=Lax");
  }
  res.setHeader("Set-Cookie", parts.join("; "));
}

function clearSessionCookie(req: express.Request, res: express.Response): void {
  const isHttps = req.secure || req.headers["x-forwarded-proto"] === "https";
  const parts = [
    `${SESSION_COOKIE_NAME}=`,
    "Path=/",
    "HttpOnly",
    "Max-Age=0",
  ];
  if (isHttps) {
    parts.push("Secure", "SameSite=None", "Partitioned");
  } else {
    parts.push("SameSite=Lax");
  }
  res.setHeader("Set-Cookie", parts.join("; "));
}

function getOrCreateUserData(userId: string): UserSavedDataRecord {
  const existing = userDataMap.get(userId);
  if (existing) return existing;
  const fresh: UserSavedDataRecord = {
    presets: [],
    updatedAt: new Date().toISOString(),
  };
  userDataMap.set(userId, fresh);
  return fresh;
}

function sanitizePreset(raw: unknown): SavedClipPreset | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const obj = raw as Record<string, unknown>;
  const name = typeof obj.name === "string" ? obj.name.trim().slice(0, 60) : "";
  if (!name) return null;
  if (!obj.settings || typeof obj.settings !== "object" || Array.isArray(obj.settings)) return null;
  const id =
    typeof obj.id === "string" && /^[a-zA-Z0-9_-]{4,64}$/.test(obj.id)
      ? obj.id
      : `preset_${Date.now().toString(36)}_${crypto.randomBytes(3).toString("hex")}`;
  const createdAt =
    typeof obj.createdAt === "string" && !Number.isNaN(Date.parse(obj.createdAt))
      ? obj.createdAt
      : new Date().toISOString();
  return {
    id,
    name,
    createdAt,
    settings: obj.settings as SavedClipPreset["settings"],
  };
}

function sanitizeAnalysisSettings(raw: unknown): ProjectInternal["analysisSettings"] | undefined {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return undefined;
  const s = raw as Record<string, unknown>;
  const targetDuration =
    s.targetDuration === "7-17s" ||
    s.targetDuration === "short" ||
    s.targetDuration === "medium" ||
    s.targetDuration === "long"
      ? s.targetDuration
      : "auto";
  const aspectRatio =
    s.aspectRatio === "1:1" || s.aspectRatio === "16:9" ? s.aspectRatio : "9:16";
  const minDuration =
    typeof s.minDuration === "number" ? Math.max(0, Math.min(120, s.minDuration)) : 0;
  const rawMaxDuration =
    typeof s.maxDuration === "number" ? Math.max(0, Math.min(180, s.maxDuration)) : 0;
  return {
    videoMode: s.videoMode === "streamer" ? "streamer" : "standard",
    targetDuration,
    minDuration,
    maxDuration: rawMaxDuration > 0 && rawMaxDuration < minDuration ? minDuration : rawMaxDuration,
    minClips: typeof s.minClips === "number" ? Math.max(1, Math.min(10, s.minClips)) : 2,
    maxClips: typeof s.maxClips === "number" ? Math.max(1, Math.min(10, s.maxClips)) : 5,
    aspectRatio,
    focusTopic: typeof s.focusTopic === "string" ? s.focusTopic.slice(0, 200) : "",
    aiModel: typeof s.aiModel === "string" ? sanitizeAiModel(s.aiModel) : undefined,
    autoApplyAiEdits: typeof s.autoApplyAiEdits === "boolean" ? s.autoApplyAiEdits : true,
    autoSfx: typeof s.autoSfx === "boolean" ? s.autoSfx : true,
  };
}

function isValidEmail(email: string): boolean {
  return email.length <= 120 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);
}

const authRateLimits = new Map<string, { count: number; resetAt: number }>();
function checkAuthRateLimit(ip: string): boolean {
  const now = Date.now();
  const entry = authRateLimits.get(ip);
  if (!entry || now > entry.resetAt) {
    authRateLimits.set(ip, { count: 1, resetAt: now + 15 * 60 * 1000 });
    return true;
  }
  if (entry.count >= 25) return false;
  entry.count += 1;
  return true;
}

interface AiModelOption {
  id: string;
  label: string;
  provider: "auto" | "gemini" | "openai" | "groq";
  description: string;
  supportsAudio: boolean;
}

function sanitizeAiModel(raw: unknown): string {
  if (typeof raw !== "string") return "auto";
  const val = raw.trim().slice(0, 120);
  if (!val || val === "auto") return "auto";
  if (val === "gemini-3.1-flash-lite") return "gemini-3.8-flash";
  if (MODEL_REGISTRY[val]) return val;
  return "auto";
}

function loadActiveAiModel(): string {
  try {
    if (fs.existsSync(AI_SETTINGS_DB_PATH)) {
      const parsed = JSON.parse(fs.readFileSync(AI_SETTINGS_DB_PATH, "utf-8")) as { selectedModel?: string };
      if (parsed?.selectedModel) return sanitizeAiModel(parsed.selectedModel);
    }
  } catch {
    // ignore corrupt config
  }
  return sanitizeAiModel(process.env.SELECTED_AI_MODEL || "auto");
}

let activeAiModel: string = loadActiveAiModel();

function saveActiveAiModel(modelId: string): void {
  activeAiModel = sanitizeAiModel(modelId);
  try {
    fs.writeFileSync(AI_SETTINGS_DB_PATH, JSON.stringify({ selectedModel: activeAiModel }, null, 2));
  } catch {
    // ignore write error
  }
}

const aiModelContext = new AsyncLocalStorage<string>();

function getModelRouting(overrideModel?: string): {
  id: string;
  provider: "auto" | "gemini" | "openai" | "groq";
} {
  const id = sanitizeAiModel(overrideModel || aiModelContext.getStore() || activeAiModel);
  const spec = MODEL_REGISTRY[id];
  if (spec) {
    return { id, provider: spec.provider };
  }
  return { id: "auto", provider: "auto" };
}

function getGeminiApiKey(): string | null {
  return getProviderKeys().gemini;
}

function getAiClientOrNull(): GoogleGenAI | null {
  const geminiKey = getGeminiApiKey();
  if (!geminiKey) return null;
  return new GoogleGenAI({
    apiKey: geminiKey,
    httpOptions: {
      timeout: 120000,
      headers: {
        "User-Agent": "aistudio-build",
      },
    },
  });
}

function isRetryableGeminiError(err: unknown): boolean {
  const msg = err instanceof Error ? err.message : String(err);
  const lower = msg.toLowerCase();
  return (
    msg.includes("429") ||
    msg.includes("RESOURCE_EXHAUSTED") ||
    lower.includes("quota") ||
    lower.includes("rate limit") ||
    msg.includes("500") ||
    msg.includes("INTERNAL") ||
    msg.includes("502") ||
    msg.includes("BAD_GATEWAY") ||
    msg.includes("503") ||
    msg.includes("UNAVAILABLE") ||
    msg.includes("504") ||
    msg.includes("DEADLINE_EXCEEDED") ||
    lower.includes("deadline") ||
    lower.includes("high demand") ||
    lower.includes("timeout") ||
    lower.includes("timed out") ||
    msg.includes("ETIMEDOUT") ||
    msg.includes("ECONNRESET") ||
    lower.includes("fetch failed")
  );
}

function formatGeminiError(err: unknown, fallback: string): string {
  const raw = err instanceof Error ? err.message : String(err || fallback);
  let msg = raw;
  try {
    const parsed = JSON.parse(raw) as { error?: { code?: number; message?: string; status?: string } };
    if (parsed?.error?.message) {
      msg = parsed.error.message;
    }
  } catch {
    // raw text
  }
  const lower = `${raw} ${msg}`.toLowerCase();
  const keys = getProviderKeys();
  if (!keys.hasGeminiKey && !keys.hasOpenAiKey && !keys.hasGroqKey) {
    return "No AI provider API key is configured. Set GEMINI_API_KEY, OPENAI_API_KEY, or GROQ_API_KEY in server secrets.";
  }
  if (
    raw.includes("429") ||
    raw.includes("RESOURCE_EXHAUSTED") ||
    lower.includes("quota") ||
    lower.includes("rate limit")
  ) {
    return "All compatible AI models reached their rate limit or quota. Please wait a moment and try again, or edit manually in Studio.";
  }
  if (
    raw.includes("503") ||
    raw.includes("UNAVAILABLE") ||
    lower.includes("high demand") ||
    lower.includes("overloaded")
  ) {
    return "All compatible AI providers are experiencing a temporary spike in demand. Please wait a few seconds and try again.";
  }
  if (
    raw.includes("504") ||
    raw.includes("DEADLINE_EXCEEDED") ||
    lower.includes("deadline") ||
    lower.includes("timed out")
  ) {
    return "AI analysis timed out on the server while processing the media. Please try again.";
  }
  return msg || fallback;
}

function isQuotaError(err: unknown): boolean {
  const msg = err instanceof Error ? err.message : String(err);
  return (
    msg.includes("429") ||
    msg.includes("RESOURCE_EXHAUSTED") ||
    msg.toLowerCase().includes("quota")
  );
}

async function generateWithFallback(
  _ai: GoogleGenAI | null,
  opts: {
    task?: AiTaskType;
    contents: unknown;
    config?: Record<string, unknown>;
    primaryModel?: string;
    fallbackModel?: string;
    requireAudio?: boolean;
    requirements?: TaskCompatibilityRequirements;
    asrHint?: string;
    asrLanguage?: string;
  }
) {
  const routing = getModelRouting();
  const preferred =
    routing.id !== "auto"
      ? routing.id
      : opts.primaryModel && MODEL_REGISTRY[opts.primaryModel]
      ? opts.primaryModel
      : "auto";
  const inferredTask: AiTaskType =
    opts.task || (opts.requireAudio ? "audio_transcription" : "text_generation");
  const reqs: TaskCompatibilityRequirements = {
    ...opts.requirements,
    ...(opts.requireAudio && inferredTask !== "audio_transcription"
      ? { requiresAudioInput: true }
      : {}),
  };

  return runTaskWithFallback({
    task: inferredTask,
    contents: opts.contents,
    config: opts.config,
    preferredModel: preferred,
    requirements: reqs,
    asrHint: opts.asrHint,
    asrLanguage: opts.asrLanguage,
  });
}

function clamp(n: number, min: number, max: number) {
  return Math.max(min, Math.min(max, n));
}

function even(n: number) {
  const rounded = Math.round(n);
  return rounded % 2 === 0 ? rounded : rounded + 1;
}

async function probeWithFfmpegStderr(filePath: string) {
  let stderr = "";
  try {
    const res = await execFileAsync(FFMPEG_BIN, ["-hide_banner", "-i", filePath]);
    stderr = res.stderr || "";
  } catch (err) {
    stderr = (err as { stderr?: string })?.stderr || "";
  }
  const inputMatch = stderr.match(/Input #0,\s*([^\n]+?),\s*from\s/i);
  const formatName = (inputMatch?.[1] || "").toLowerCase();
  const durMatch = stderr.match(/Duration:\s*(\d+):(\d+):(\d+(?:\.\d+)?)/);
  const duration = durMatch
    ? Number(durMatch[1]) * 3600 + Number(durMatch[2]) * 60 + Number(durMatch[3])
    : 0;
  const videoLineMatch = stderr.match(/Stream #\d+:\d+[^\n]*Video:\s*([^\n]+)/i);
  const videoLine = videoLineMatch?.[1] || "";
  const codecMatch = videoLine.match(/^([a-z0-9_]+)/i);
  const codecName = (codecMatch?.[1] || "").toLowerCase();
  const resMatch = videoLine.match(/\b(\d{2,5})x(\d{2,5})\b/);
  const width = resMatch ? Number(resMatch[1]) : 0;
  const height = resMatch ? Number(resMatch[2]) : 0;
  const fpsMatch = videoLine.match(/(\d+(?:\.\d+)?)\s*fps\b/i) || videoLine.match(/(\d+(?:\.\d+)?)\s*tbr\b/i);
  const fps = fpsMatch && Number(fpsMatch[1]) > 0 ? Math.round(Number(fpsMatch[1]) * 100) / 100 : 30;
  const pixMatch = videoLine.match(/\b(yuv[a-z0-9_]+|rgb[a-z0-9_]*|bgr[a-z0-9_]*)\b/i);
  const pixFmt = (pixMatch?.[1] || "yuv420p").toLowerCase();
  const hasAudio = /Stream #\d+:\d+[^\n]*Audio:/i.test(stderr);
  return { formatName, duration, width, height, fps, hasAudio, codecName, pixFmt, hasVideo: Boolean(videoLineMatch) };
}

async function probeVideo(filePath: string) {
  try {
    const { stdout } = await execFileAsync(FFPROBE_BIN, [
      "-v",
      "quiet",
      "-print_format",
      "json",
      "-show_format",
      "-show_streams",
      filePath,
    ]);
    const info = JSON.parse(stdout) as {
      format?: { duration?: string; size?: string };
      streams?: Array<{
        codec_type?: string;
        width?: number;
        height?: number;
        r_frame_rate?: string;
        duration?: string;
      }>;
    };
    const videoStream = info.streams?.find((s) => s.codec_type === "video");
    const audioStream = info.streams?.find((s) => s.codec_type === "audio");
    if (!videoStream || !videoStream.width || !videoStream.height) {
      throw new Error("Uploaded file does not contain a readable video stream.");
    }

    let fps = 30;
    if (videoStream.r_frame_rate && videoStream.r_frame_rate.includes("/")) {
      const [num, den] = videoStream.r_frame_rate.split("/").map(Number);
      if (num > 0 && den > 0) {
        fps = Math.round((num / den) * 100) / 100;
      }
    }

    const duration = Number(info.format?.duration || videoStream.duration || 0);
    if (!Number.isFinite(duration) || duration <= 0) {
      throw new Error("Could not determine video duration.");
    }

    return {
      duration,
      width: videoStream.width,
      height: videoStream.height,
      fps,
      hasAudio: Boolean(audioStream),
    };
  } catch (err) {
    const code = (err as { code?: string })?.code;
    if (code !== "ENOENT") {
      throw err;
    }
    const parsed = await probeWithFfmpegStderr(filePath);
    if (!parsed.hasVideo || !parsed.width || !parsed.height) {
      throw new Error("Uploaded file does not contain a readable video stream.");
    }
    if (!Number.isFinite(parsed.duration) || parsed.duration <= 0) {
      throw new Error("Could not determine video duration.");
    }
    return {
      duration: parsed.duration,
      width: parsed.width,
      height: parsed.height,
      fps: parsed.fps,
      hasAudio: parsed.hasAudio,
    };
  }
}

const MAX_STREAM_CHUNK_BYTES = 4 * 1024 * 1024;
const fastStartChecked = new Set<string>();
const fastStartInProgress = new Map<string, Promise<void>>();
const previewTranscodeInProgress = new Map<string, Promise<string>>();
const browserPlayableCache = new Map<string, boolean>();

function inferVideoMimeType(filePath: string, declared?: string): string {
  const clean = (declared || "").trim().toLowerCase();
  if (clean.startsWith("video/") && clean !== "video/quicktime") {
    return clean;
  }
  const ext = path.extname(filePath).toLowerCase();
  if (ext === ".webm") return "video/webm";
  if (ext === ".mov") return "video/quicktime";
  if (ext === ".mkv") return "video/x-matroska";
  return "video/mp4";
}

function isMp4MoovAfterMdat(filePath: string): boolean {
  let fd: number | null = null;
  try {
    fd = fs.openSync(filePath, "r");
    const stat = fs.fstatSync(fd);
    const buf = Buffer.alloc(16);
    let pos = 0;
    let mdatPos = -1;
    let moovPos = -1;
    for (let i = 0; i < 64 && pos + 8 <= stat.size; i++) {
      const readBytes = fs.readSync(fd, buf, 0, 16, pos);
      if (readBytes < 8) break;
      const size32 = buf.readUInt32BE(0);
      const boxType = buf.toString("ascii", 4, 8);
      let boxSize = size32;
      if (size32 === 1 && readBytes >= 16) {
        boxSize = Number(buf.readBigUInt64BE(8));
      } else if (size32 === 0) {
        boxSize = stat.size - pos;
      }
      if (boxType === "mdat" && mdatPos === -1) mdatPos = pos;
      if (boxType === "moov" && moovPos === -1) moovPos = pos;
      if (moovPos !== -1 && mdatPos !== -1) break;
      if (!Number.isFinite(boxSize) || boxSize < 8) break;
      pos += boxSize;
    }
    return mdatPos !== -1 && (moovPos === -1 || mdatPos < moovPos);
  } catch {
    return false;
  } finally {
    if (fd !== null) {
      try {
        fs.closeSync(fd);
      } catch {
        // ignore
      }
    }
  }
}

async function ensureFastStartMp4(filePath: string): Promise<void> {
  if (fastStartChecked.has(filePath)) return;
  if (!/\.(mp4|m4v|mov)$/i.test(filePath) || !fs.existsSync(filePath)) {
    fastStartChecked.add(filePath);
    return;
  }
  const existing = fastStartInProgress.get(filePath);
  if (existing) {
    await existing;
    return;
  }
  const job = (async () => {
    try {
      if (!isMp4MoovAfterMdat(filePath)) {
        fastStartChecked.add(filePath);
        return;
      }
      const ext = path.extname(filePath) || ".mp4";
      const tmpPath = `${filePath}.faststart_${crypto.randomBytes(4).toString("hex")}${ext}`;
      try {
        await execFileAsync(
          FFMPEG_BIN,
          ["-y", "-i", filePath, "-c", "copy", "-movflags", "+faststart", tmpPath],
          { timeout: 60000 }
        );
        if (fs.existsSync(tmpPath) && fs.statSync(tmpPath).size > 1024) {
          fs.renameSync(tmpPath, filePath);
        }
      } catch (err) {
        console.warn("faststart remux skipped:", err instanceof Error ? err.message : err);
        try {
          if (fs.existsSync(tmpPath)) fs.unlinkSync(tmpPath);
        } catch {
          // ignore
        }
      } finally {
        fastStartChecked.add(filePath);
      }
    } finally {
      fastStartInProgress.delete(filePath);
    }
  })();
  fastStartInProgress.set(filePath, job);
  await job;
}

async function isBrowserPlayableVideo(filePath: string): Promise<boolean> {
  if (browserPlayableCache.has(filePath)) {
    return browserPlayableCache.get(filePath)!;
  }
  try {
    let fmt = "";
    let codec = "";
    let pix = "yuv420p";
    let audioCodec: string | null = null;
    try {
      const { stdout } = await execFileAsync(FFPROBE_BIN, [
        "-v",
        "quiet",
        "-print_format",
        "json",
        "-show_format",
        "-show_streams",
        filePath,
      ]);
      const info = JSON.parse(stdout) as {
        format?: { format_name?: string };
        streams?: Array<{ codec_type?: string; codec_name?: string; pix_fmt?: string }>;
      };
      const vStream = info.streams?.find((s) => s.codec_type === "video");
      const aStream = info.streams?.find((s) => s.codec_type === "audio");
      if (!vStream) return false;
      fmt = (info.format?.format_name || "").toLowerCase();
      codec = (vStream.codec_name || "").toLowerCase();
      pix = (vStream.pix_fmt || "yuv420p").toLowerCase();
      audioCodec = aStream?.codec_name ? aStream.codec_name.toLowerCase() : null;
    } catch (err) {
      if ((err as { code?: string })?.code !== "ENOENT") throw err;
      const parsed = await probeWithFfmpegStderr(filePath);
      if (!parsed.hasVideo) return false;
      fmt = parsed.formatName;
      codec = parsed.codecName;
      pix = parsed.pixFmt;
    }
    const containerOk = fmt.includes("mp4") || fmt.includes("webm") || fmt.includes("mov");
    const codecOk = codec === "h264" || codec === "vp8" || codec === "vp9" || codec === "av1";
    const pixOk =
      pix === "yuv420p" || pix === "yuvj420p" || (codec !== "h264" && !pix.includes("10"));
    const audioOk =
      !audioCodec ||
      audioCodec === "aac" ||
      audioCodec === "mp3" ||
      audioCodec === "opus" ||
      audioCodec === "vorbis" ||
      audioCodec === "flac" ||
      audioCodec === "mp4a";
    const result = containerOk && codecOk && pixOk && audioOk;
    browserPlayableCache.set(filePath, result);
    return result;
  } catch {
    return true;
  }
}

async function ensurePreviewMp4(projectId: string, sourcePath: string): Promise<string> {
  const projDir = path.join(WORK_DIR, projectId);
  fs.mkdirSync(projDir, { recursive: true });
  const previewPath = path.join(projDir, "preview_h264.mp4");
  if (fs.existsSync(previewPath) && fs.statSync(previewPath).size > 1024) {
    return previewPath;
  }
  const existing = previewTranscodeInProgress.get(projectId);
  if (existing) return existing;

  const job = (async () => {
    const tmpPath = path.join(projDir, `preview_h264_${crypto.randomBytes(3).toString("hex")}.mp4`);
    try {
      await execFileAsync(
        FFMPEG_BIN,
        [
          "-y",
          "-i",
          sourcePath,
          "-vf",
          "scale='min(1280,iw)':-2:flags=bilinear,format=yuv420p",
          "-c:v",
          "libx264",
          "-profile:v",
          "main",
          "-preset",
          "ultrafast",
          "-crf",
          "23",
          "-c:a",
          "aac",
          "-ac",
          "2",
          "-ar",
          "44100",
          "-b:a",
          "128k",
          "-movflags",
          "+faststart",
          "-threads",
          "0",
          tmpPath,
        ],
        { timeout: 180000 }
      );
      fs.renameSync(tmpPath, previewPath);
      return previewPath;
    } catch (err) {
      try {
        if (fs.existsSync(tmpPath)) fs.unlinkSync(tmpPath);
      } catch {
        // ignore
      }
      throw err;
    } finally {
      previewTranscodeInProgress.delete(projectId);
    }
  })();

  previewTranscodeInProgress.set(projectId, job);
  return job;
}

function streamFileWithRange(
  req: express.Request,
  res: express.Response,
  filePath: string,
  contentType: string,
  options?: {
    downloadName?: string;
    maxChunkBytes?: number;
    cacheControl?: string;
  }
) {
  const stat = fs.statSync(filePath);
  const fileSize = stat.size;
  const maxChunk = options?.maxChunkBytes ?? MAX_STREAM_CHUNK_BYTES;
  const commonHeaders: Record<string, string | number> = {
    "Accept-Ranges": "bytes",
    "Content-Type": contentType,
    "X-Content-Type-Options": "nosniff",
    "Cache-Control": options?.cacheControl ?? "private, max-age=300",
  };
  if (options?.downloadName) {
    commonHeaders["Content-Disposition"] = `attachment; filename="${options.downloadName.replace(/"/g, "")}"`;
  }

  if (req.method === "HEAD") {
    res.writeHead(200, {
      ...commonHeaders,
      "Content-Length": fileSize,
    });
    res.end();
    return;
  }

  const range = req.headers.range;
  if (range) {
    const parts = range.replace(/^bytes=/i, "").split("-");
    let start = parts[0] ? parseInt(parts[0], 10) : 0;
    let end = parts[1] ? parseInt(parts[1], 10) : fileSize - 1;
    if (!parts[0] && parts[1]) {
      const suffix = parseInt(parts[1], 10);
      start = Math.max(0, fileSize - (Number.isFinite(suffix) ? suffix : 0));
      end = fileSize - 1;
    }
    if (!Number.isFinite(start) || start < 0) start = 0;
    if (!Number.isFinite(end) || end >= fileSize) end = fileSize - 1;
    if (start >= fileSize || start > end) {
      res.status(416).set("Content-Range", `bytes */${fileSize}`).end();
      return;
    }
    // Cap each 206 slice to maxChunk (4 MiB) so large files never trigger proxy 32 MiB response limits
    end = Math.min(end, fileSize - 1, start + maxChunk - 1);
    const chunkSize = end - start + 1;
    const stream = fs.createReadStream(filePath, { start, end });
    res.writeHead(206, {
      ...commonHeaders,
      "Content-Range": `bytes ${start}-${end}/${fileSize}`,
      "Content-Length": chunkSize,
    });
    stream.on("error", () => {
      if (!res.headersSent) res.status(500).end();
      else res.end();
    });
    res.on("close", () => stream.destroy());
    stream.pipe(res);
    return;
  }

  res.writeHead(200, {
    ...commonHeaders,
    "Content-Length": fileSize,
  });
  const stream = fs.createReadStream(filePath);
  stream.on("error", () => {
    if (!res.headersSent) res.status(500).end();
    else res.end();
  });
  res.on("close", () => stream.destroy());
  stream.pipe(res);
}

async function generateFilmstrip(filePath: string, projectDir: string, duration: number, count = 8) {
  fs.mkdirSync(projectDir, { recursive: true });
  const concurrency = 4;
  for (let start = 0; start < count; start += concurrency) {
    const batch: Promise<void>[] = [];
    for (let i = start; i < Math.min(count, start + concurrency); i++) {
      const t = Math.min(Math.max(0.2, ((i + 0.5) / count) * duration), Math.max(0.2, duration - 0.2));
      const outThumb = path.join(projectDir, `thumb_${i}.jpg`);
      batch.push(
        execFileAsync(FFMPEG_BIN, [
          "-y",
          "-ss",
          t.toFixed(2),
          "-skip_frame",
          "nokey",
          "-an",
          "-i",
          filePath,
          "-frames:v",
          "1",
          "-vf",
          "scale=320:-2",
          "-q:v",
          "5",
          outThumb,
        ]).then(() => undefined)
      );
    }
    await Promise.all(batch);
  }
}

async function generateClipThumbnail(filePath: string, outPath: string, timestamp: number) {
  await execFileAsync(FFMPEG_BIN, [
    "-y",
    "-ss",
    Math.max(0, timestamp).toFixed(2),
    "-i",
    filePath,
    "-frames:v",
    "1",
    "-vf",
    "scale=480:-2",
    "-q:v",
    "3",
    outPath,
  ]);
}

function formatAssTime(sec: number) {
  const s = Math.max(0, sec);
  const hours = Math.floor(s / 3600);
  const mins = Math.floor((s % 3600) / 60);
  const secs = Math.floor(s % 60);
  const cs = Math.floor((s - Math.floor(s)) * 100);
  return `${hours}:${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}.${String(cs).padStart(2, "0")}`;
}

function escapeAssText(text: string) {
  return text.replace(/\\/g, "\\\\").replace(/\{/g, "\\{").replace(/\}/g, "\\}");
}

function buildAssContent(opts: {
  outW: number;
  outH: number;
  style:
    | "hormozi"
    | "speed-viral"
    | "reaction-pop"
    | "clean"
    | "neon"
    | "serif"
    | "ae-crimson-halo"
    | "ae-white-halo"
    | "ae-ember-red"
    | "ae-glow"
    | "ae-amber"
    | "ae-cyan"
    | "ae-violet"
    | "ae-emerald"
    | "ae-crimson"
    | "none";
  animation:
    | "word-pop"
    | "pop"
    | "word-pill"
    | "zoom-slam"
    | "blur-slam"
    | "bounce"
    | "karaoke"
    | "focus-blur"
    | "glow-sweep"
    | "glow"
    | "flip-in"
    | "slide-up"
    | "typewriter"
    | "ae-ember-type"
    | "ae-crimson-split"
    | "ae-word-blur"
    | "ae-glow-drift"
    | "ae-glow-fade"
    | "ae-grow"
    | "ae-bloom-grow"
    | "fade-in"
    | "ae-tracking"
    | "ae-char-wave"
    | "ae-skew-wipe"
    | "ae-glitch"
    | "ae-swirl-in"
    | "ae-wipe-reveal"
    | "ae-word-snap"
    | "ae-cinematic-fade"
    | "ae-drip-glow"
    | "neon-outline"
    | "none";
  mode: "phrase" | "single-word";
  offset: number;
  position: "bottom" | "middle" | "top";
  size: "sm" | "md" | "lg";
  neonOutlineConfig?: NeonOutlineConfig;
  clipStart: number;
  clipEnd: number;
  captions: CaptionBeat[];
  onScreenTextEnabled?: boolean;
  onScreenTextStyle?:
    | "white-box"
    | "banner"
    | "bold-white"
    | "lime-box"
    | "minimal"
    | "ae-crimson-halo"
    | "ae-white-halo"
    | "ae-ember-red"
    | "ae-glow"
    | "ae-amber"
    | "ae-cyan"
    | "ae-violet"
    | "ae-emerald"
    | "ae-crimson";
  onScreenTextAnimation?:
    | "pop"
    | "slide-up"
    | "zoom-slam"
    | "glow"
    | "typewriter"
    | "ae-ember-type"
    | "ae-crimson-split"
    | "ae-word-blur"
    | "ae-glow-drift"
    | "ae-glow-fade"
    | "ae-grow"
    | "ae-bloom-grow"
    | "fade-in"
    | "ae-tracking"
    | "ae-char-wave"
    | "ae-skew-wipe"
    | "ae-glitch"
    | "ae-swirl-in"
    | "ae-wipe-reveal"
    | "ae-word-snap"
    | "ae-cinematic-fade"
    | "ae-drip-glow"
    | "none";
  onScreenTextPosition?: "top" | "upper-middle" | "lower-middle";
  onScreenTextX?: number;
  onScreenTextY?: number;
  onScreenTexts?: OnScreenTextItem[];
  splitRatio?: number;
  endingEffect?: "none" | "busted" | "wasted" | "tbc";
  endingEmoji?: string;
  pinnedTag?: string;
  watermark?: WatermarkConfig;
}) {
  const normalizeServerAeStyle = (s?: string): string => {
    switch (s) {
      case "ae-glow":
      case "ae-cyan":
        return "ae-white-halo";
      case "ae-amber":
      case "ae-violet":
      case "ae-emerald":
      case "ae-crimson":
        return "ae-crimson-halo";
      default:
        return s || "hormozi";
    }
  };
  const normalizeServerAeAnim = (a?: string): string => {
    switch (a) {
      case "ae-char-wave":
        return "ae-ember-type";
      case "ae-glitch":
      case "ae-swirl-in":
        return "ae-crimson-split";
      case "ae-word-snap":
      case "ae-wipe-reveal":
      case "ae-skew-wipe":
      case "ae-cinematic-fade":
        return "ae-word-blur";
      case "ae-glow-fade":
      case "ae-grow":
      case "ae-bloom-grow":
      case "ae-tracking":
      case "ae-drip-glow":
        return "ae-glow-drift";
      default:
        return a || "word-pop";
    }
  };
  const getServerCrimsonSplitIdx = (words: string[], emphasisLower?: string): number => {
    if (words.length <= 1) return words.length;
    if (emphasisLower) {
      const idx = words.findIndex((w) => {
        const clean = w.replace(/[^a-z0-9']/gi, "").toLowerCase();
        return clean === emphasisLower || w.toLowerCase().includes(emphasisLower);
      });
      if (idx > 0) return idx;
    }
    return Math.max(1, Math.ceil(words.length * 0.55));
  };

  const {
    outW,
    outH,
    style: rawStyle,
    animation: rawAnimation,
    mode,
    offset,
    position,
    size,
    neonOutlineConfig,
    clipStart,
    clipEnd,
    captions,
    onScreenTextEnabled = false,
    onScreenTextStyle: rawOsStyle = "white-box",
    onScreenTextAnimation: rawOsAnim = "none",
    onScreenTextPosition = "top",
    onScreenTextX,
    onScreenTextY,
    onScreenTexts = [],
    splitRatio,
    endingEffect = "none",
    endingEmoji = "",
    pinnedTag = "",
    watermark,
  } = opts;
  const style = normalizeServerAeStyle(rawStyle);
  const animation = normalizeServerAeAnim(rawAnimation);
  const onScreenTextStyle = normalizeServerAeStyle(rawOsStyle);
  const onScreenTextAnimation = normalizeServerAeAnim(rawOsAnim);

  const alignment = position === "top" ? 8 : position === "middle" ? 5 : 2;
  const marginV =
    position === "middle"
      ? 20
      : Math.round(outH * 0.12);

  // Match ClipPlayer.tsx stage proportions across 9:16 (290x515), 1:1 (360x360), and 16:9 (600x337.5)
  const scaleFactor =
    outH > outW ? outH / 1280 : outW === outH ? outH / 1040 : outH / 980;
  const baseFont = size === "sm" ? 42 : size === "lg" ? 64 : 52;
  const fontSize = Math.round(baseFont * scaleFactor);

  let fontName = "Noto Sans";
  let bold = -1;
  let primaryColor = "&H00FFFFFF";
  let highlightAss = "&H0035E6A3"; // Electric lime #A3E635 in BGR
  let outlineColor = "&H00000000";
  let backColor = "&H80000000";
  let borderStyle = 1;
  let outline = 4;
  let shadow = 2;

  const AE_ASS_PALETTE: Record<
    string,
    { core: string; accent: string; glowPrimary: string; glowOutline: string }
  > = {
    "ae-white-halo": {
      core: "&H00FFFFFF",
      accent: "&H00FFFFFF",
      glowPrimary: "&H78FFFFFF",
      glowOutline: "&H58FFFFFF",
    },
    "ae-crimson-halo": {
      core: "&H00FFFFFF",
      accent: "&H003B3BFF", // #FF3B3B in BGR
      glowPrimary: "&H78FFFFFF",
      glowOutline: "&H58FFFFFF",
    },
    "ae-ember-red": {
      core: "&H003B3BFF",
      accent: "&H003B3BFF",
      glowPrimary: "&H783B3BFF",
      glowOutline: "&H583B3BFF",
    },
  };
  const capAePalette = AE_ASS_PALETTE[style];
  const osAePalette = AE_ASS_PALETTE[onScreenTextStyle];

  if (style === "hormozi" || style === "reaction-pop" || style === "speed-viral") {
    fontName = "Noto Sans";
    bold = -1;
    primaryColor = "&H00FFFFFF";
    highlightAss = style === "reaction-pop" || style === "speed-viral" ? "&H0044FF22" : "&H0035E6A3";
    outlineColor = "&H00090D11";
    backColor = "&HA8000000";
    borderStyle = 1;
    outline = Math.max(4, Math.round((style === "speed-viral" ? 7 : style === "reaction-pop" ? 6.5 : 5.5) * scaleFactor));
    shadow = Math.max(2, Math.round((style === "speed-viral" ? 4.5 : style === "reaction-pop" ? 4 : 3) * scaleFactor));
  } else if (style === "clean") {
    fontName = "Liberation Sans";
    bold = -1;
    primaryColor = "&H00110D09"; // Dark ink
    highlightAss = "&H00167A2E"; // Deep green accent on white box
    outlineColor = "&H00FFFFFF";
    backColor = "&HEBF8FAFC"; // White opaque box
    borderStyle = 3;
    outline = Math.max(6, Math.round(10 * scaleFactor));
    shadow = 0;
  } else if (style === "neon") {
    fontName = "Noto Sans";
    bold = -1;
    primaryColor = "&H00FFFFFF";
    highlightAss = "&H0024BFFB"; // Amber gold #FBBF24 in BGR
    outlineColor = "&H001E100B";
    backColor = "&H90000000";
    borderStyle = 1;
    outline = Math.max(3, Math.round(4 * scaleFactor));
    shadow = Math.max(2, Math.round(3 * scaleFactor));
  } else if (style === "serif") {
    fontName = "Liberation Serif";
    bold = 0;
    primaryColor = "&H00F8FAFC";
    highlightAss = "&H0035E6A3";
    outlineColor = "&H00090D11";
    backColor = "&HA0090D11";
    borderStyle = 3;
    outline = Math.max(5, Math.round(8 * scaleFactor));
    shadow = 0;
  } else if (capAePalette) {
    fontName = "Noto Sans";
    bold = -1;
    primaryColor = capAePalette.core;
    highlightAss = capAePalette.accent;
    outlineColor = "&H00000000";
    backColor = "&H66000000";
    borderStyle = 1;
    outline = 0;
    shadow = Math.max(1, Math.round(1.6 * scaleFactor));
  }

  // OnScreen Text Style parameters
  const osFontSize = Math.round(46 * scaleFactor);
  const osAlign = onScreenTextPosition === "lower-middle" ? 2 : 8;
  const osMarginV =
    onScreenTextPosition === "top"
      ? Math.round(outH * (outH > outW ? 0.11 : 0.08))
      : onScreenTextPosition === "upper-middle"
      ? Math.round(outH * (outH > outW ? 0.24 : 0.19))
      : Math.round(outH * (outH > outW ? 0.28 : 0.22));

  let osPrimary = "&H00FFFFFF";
  let osOutlineCol = "&H00090D11";
  let osBackCol = "&HCC090D11";
  let osBorderStyle = 3;
  let osOutline = Math.max(6, Math.round(11 * scaleFactor));
  let osShadow = 0;

  if (onScreenTextStyle === "white-box") {
    osPrimary = "&H00000000";
    osOutlineCol = "&H00FFFFFF";
    osBackCol = "&H00FFFFFF";
    osBorderStyle = 3;
    osOutline = Math.max(6, Math.round(11 * scaleFactor));
    osShadow = 0;
  } else if (onScreenTextStyle === "bold-white") {
    osPrimary = "&H00FFFFFF";
    osOutlineCol = "&H00090D11";
    osBackCol = "&H80000000";
    osBorderStyle = 1;
    osOutline = Math.max(3, Math.round(5 * scaleFactor));
    osShadow = Math.max(2, Math.round(3 * scaleFactor));
  } else if (onScreenTextStyle === "lime-box") {
    osPrimary = "&H00090D11";
    osOutlineCol = "&H0035E6A3";
    osBackCol = "&HF535E6A3";
    osBorderStyle = 3;
    osOutline = Math.max(6, Math.round(11 * scaleFactor));
    osShadow = 0;
  } else if (onScreenTextStyle === "minimal") {
    osPrimary = "&H00F8FAFC";
    osOutlineCol = "&H402A170F";
    osBackCol = "&H990F172A";
    osBorderStyle = 3;
    osOutline = Math.max(5, Math.round(8 * scaleFactor));
    osShadow = 0;
  } else if (onScreenTextStyle === "banner") {
    osPrimary = "&H00FFFFFF";
    osOutlineCol = "&H26110D09";
    osBackCol = "&HCC090D11";
    osBorderStyle = 3;
    osOutline = Math.max(6, Math.round(11 * scaleFactor));
    osShadow = 0;
  } else if (osAePalette) {
    osPrimary = osAePalette.core;
    osOutlineCol = "&H00000000";
    osBackCol = "&H66000000";
    osBorderStyle = 1;
    osOutline = 0;
    osShadow = Math.max(1, Math.round(1.6 * scaleFactor));
  }

  const stampFontSize = Math.round(92 * scaleFactor);
  const tagFontSize = Math.round(38 * scaleFactor);
  const wmScale = clamp(Number(watermark?.scale ?? 1), 0.5, 2.0);
  const wmOpacity = clamp(Number(watermark?.opacity ?? 0.75), 0.1, 1.0);
  const wmAlphaHex = Math.round((1 - wmOpacity) * 255)
    .toString(16)
    .padStart(2, "0")
    .toUpperCase();
  const wmFontSize = Math.round(34 * scaleFactor * wmScale);
  const wmMargin = Math.round(Math.min(outW, outH) * 0.045);
  const wmAlign =
    watermark?.position === "top-left"
      ? 7
      : watermark?.position === "top-right"
      ? 9
      : watermark?.position === "bottom-left"
      ? 1
      : watermark?.position === "center"
      ? 5
      : 3;
  const stampOutline = Math.max(4, Math.round(6 * scaleFactor));
  const aeGlowBord = Math.max(5, Math.round(8 * scaleFactor));
  const capGlowPrimary = capAePalette?.glowPrimary ?? "&H99FFFFFF";
  const capGlowOutline = capAePalette?.glowOutline ?? "&H72FFFFFF";
  const osGlowPrimary = osAePalette?.glowPrimary ?? "&H99FFFFFF";
  const osGlowOutline = osAePalette?.glowOutline ?? "&H72FFFFFF";

  // For karaoke sweep, PrimaryColour is the swept (active) color and SecondaryColour is the unswept color
  const stylePrimary = animation === "karaoke" && mode === "phrase" ? highlightAss : primaryColor;
  const styleSecondary = animation === "karaoke" && mode === "phrase" ? primaryColor : "&H000000FF";

  const header = `[Script Info]
ScriptType: v4.00+
PlayResX: ${outW}
PlayResY: ${outH}
WrapStyle: 0
ScaledBorderAndShadow: yes
YCbCr Matrix: TV.709

[V4+ Styles]
Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding
Style: Default,${fontName},${fontSize},${stylePrimary},${styleSecondary},${outlineColor},${backColor},${bold},0,0,0,100,100,0,0,${borderStyle},${outline},${shadow},${alignment},64,64,${marginV},1
Style: DefaultGlow,${fontName},${fontSize},${capGlowPrimary},&H000000FF,${capGlowOutline},&H00000000,-1,0,0,0,100,100,0,0,1,${aeGlowBord},0,${alignment},64,64,${marginV},1
Style: OnScreen,Noto Sans,${osFontSize},${osPrimary},&H000000FF,${osOutlineCol},${osBackCol},-1,0,0,0,100,100,0,0,${osBorderStyle},${osOutline},${osShadow},${osAlign},64,64,${osMarginV},1
Style: OnScreenGlow,Noto Sans,${osFontSize},${osGlowPrimary},&H000000FF,${osGlowOutline},&H00000000,-1,0,0,0,100,100,0,0,1,${aeGlowBord},0,${osAlign},64,64,${osMarginV},1
Style: ViralStamp,Liberation Serif,${stampFontSize},&H00C87AF4,&H000000FF,&H00120B08,&H90000000,-1,0,0,0,100,100,2,0,1,${stampOutline},${Math.max(3, Math.round(4 * scaleFactor))},5,32,32,20,1
Style: PinnedTag,Noto Sans,${tagFontSize},&H00C87AF4,&H000000FF,&H00090D11,&H80000000,-1,0,0,0,100,100,1,0,1,${Math.max(3, Math.round(4 * scaleFactor))},2,2,32,32,${Math.round(outH * 0.055)},1
Style: Watermark,Noto Sans,${wmFontSize},&H${wmAlphaHex}FFFFFF,&H000000FF,&H${wmAlphaHex}090D11,&H00000000,-1,0,0,0,100,100,0.5,0,1,${Math.max(2, Math.round(2.5 * scaleFactor))},${Math.max(1, Math.round(2 * scaleFactor))},${wmAlign},${wmMargin},${wmMargin},${wmMargin},1
Style: NeonBase,Liberation Sans,${fontSize},&H00FFFFFF,&H000000FF,&H00FFFFFF,&H00000000,-1,0,0,0,100,100,0,0,1,0,0,5,32,32,20,1

[Events]
Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text
`;

  const centerX = Math.round(outW / 2);
  const customSplitY =
    position === "middle" && typeof splitRatio === "number"
      ? Math.round(outH * clamp(splitRatio, 0.25, 0.75))
      : null;
  const targetY =
    position === "top"
      ? marginV
      : position === "middle"
      ? customSplitY ?? Math.round(outH / 2)
      : outH - marginV;

  const osTargetY =
    osAlign === 2 ? outH - osMarginV : osMarginV;

  interface ResolvedWordTiming {
    text: string;
    start: number;
    end: number;
  }

  function toGlowLayerText(text: string): string {
    return text
      .replace(/\\blur[0-9.]+/g, "\\blur11")
      .replace(/\\1a&H00&/g, "\\1a&H48&")
      .replace(/\\3a&H00&/g, "\\3a&H38&")
      .replace(/\\1c&H3B3BFF&/g, "\\1c&H3B3BFF&\\3c&H3B3BFF&")
      .replace(/\\c&H3B3BFF&/g, "\\c&H3B3BFF&\\3c&H3B3BFF&");
  }

  function resolveBeatWordTimings(
    beat: CaptionBeat,
    words: string[],
    offsetVal: number,
    clipStartVal: number,
    clipEndVal: number
  ): ResolvedWordTiming[] {
    const clipDur = Math.max(0.05, clipEndVal - clipStartVal);
    const relStart = clamp(beat.start + offsetVal - clipStartVal, 0, clipDur);
    const relEnd = clamp(beat.end + offsetVal - clipStartVal, relStart + 0.04, clipDur);

    if (Array.isArray(beat.words) && beat.words.length === words.length && words.length > 0) {
      const firstRawStart = Number(beat.words[0]?.start);
      const lastRawEnd = Number(beat.words[beat.words.length - 1]?.end);
      const hasSaneRange =
        Number.isFinite(firstRawStart) &&
        Number.isFinite(lastRawEnd) &&
        lastRawEnd > beat.start - 0.5 &&
        firstRawStart < beat.end + 0.5;
      if (hasSaneRange) {
        const out: ResolvedWordTiming[] = [];
        let cursor = relStart;
        for (let i = 0; i < words.length; i++) {
          const rawW = beat.words[i];
          const wStart = clamp(Number(rawW.start) + offsetVal - clipStartVal, cursor, clipDur);
          const wEnd = clamp(Number(rawW.end) + offsetVal - clipStartVal, wStart + 0.04, clipDur);
          out.push({ text: words[i], start: wStart, end: wEnd });
          cursor = wEnd;
        }
        const totalSpan = (out[out.length - 1]?.end ?? 0) - (out[0]?.start ?? 0);
        if (totalSpan >= Math.min(0.12, (relEnd - relStart) * 0.5)) {
          return out;
        }
      }
    }

    const beatDurSec = Math.max(0.08, relEnd - relStart);
    const weights = words.map((w) => Math.max(2, w.replace(/[^a-z0-9]/gi, "").length) + 1.5);
    const totalWeight = Math.max(1, weights.reduce((a, b) => a + b, 0));
    const out: ResolvedWordTiming[] = [];
    let cursor = relStart;
    for (let i = 0; i < words.length; i++) {
      const wDur = i === words.length - 1 ? Math.max(0.04, relEnd - cursor) : (weights[i] / totalWeight) * beatDurSec;
      const wEnd = Math.min(relEnd, cursor + Math.max(0.04, wDur));
      out.push({ text: words[i], start: cursor, end: Math.max(cursor + 0.04, wEnd) });
      cursor = Math.max(cursor + 0.04, wEnd);
    }
    return out;
  }

  const lines: string[] = [];

  const defaultOsYFrac =
    onScreenTextPosition === "upper-middle"
      ? 0.25
      : onScreenTextPosition === "lower-middle"
      ? 0.72
      : 0.12;
  const osPosX = Math.round(
    outW * (clamp(typeof onScreenTextX === "number" ? onScreenTextX : 50, 8, 92) / 100)
  );
  const osPosY = Math.round(
    outH *
      (clamp(typeof onScreenTextY === "number" ? onScreenTextY : defaultOsYFrac * 100, 5, 90) /
        100)
  );
  const osPosTag = `{\\an5\\pos(${osPosX},${osPosY})}`;

  if (onScreenTextEnabled && Array.isArray(onScreenTexts)) {
    for (const item of onScreenTexts) {
      if (!item.text || !item.text.trim()) continue;
      if (item.end <= clipStart || item.start >= clipEnd) continue;
      const relStart = Math.max(0, item.start - clipStart);
      const relEnd = Math.min(clipEnd - clipStart, item.end - clipStart);
      const osSpan = relEnd - relStart;
      if (osSpan < 0.1) continue;
      const cleanText = item.text.trim();

      let osFormatted = escapeAssText(cleanText);
      const osIsBox = osBorderStyle === 3;
      const emitOsGlow =
        Boolean(osAePalette) ||
        (!osIsBox &&
          (onScreenTextAnimation === "ae-ember-type" ||
            onScreenTextAnimation === "ae-crimson-split" ||
            onScreenTextAnimation === "ae-word-blur" ||
            onScreenTextAnimation === "ae-glow-drift"));
      const osBaseHex = `${osPrimary.replace(/^&H00/, "&H")}&`;
      const osFinalHex =
        onScreenTextStyle === "ae-ember-red"
          ? "&H3B3BFF&"
          : osIsBox
          ? osBaseHex
          : "&HFFFFFF&";
      const osCrimsonHex =
        onScreenTextStyle === "white-box" || onScreenTextStyle === "lime-box"
          ? "&H1C1CE6&"
          : "&H3B3BFF&";
      const osOutlineTag = osAePalette || osIsBox ? "" : `\\3c${osOutlineCol}&`;

      if (onScreenTextAnimation === "pop") {
        osFormatted = `${osPosTag}{\\fscx76\\fscy76\\fad(60,60)\\t(0,95,\\fscx108\\fscy108)\\t(95,175,\\fscx100\\fscy100)}${osFormatted}`;
      } else if (onScreenTextAnimation === "slide-up") {
        const osOffset = Math.round(24 * scaleFactor);
        osFormatted = `{\\an5\\fad(110,80)\\move(${osPosX},${osPosY + osOffset},${osPosX},${osPosY},0,150)}${osFormatted}`;
      } else if (onScreenTextAnimation === "zoom-slam") {
        osFormatted = `${osPosTag}{\\fscx142\\fscy142\\blur4\\alpha&HAA&\\t(0,95,\\fscx95\\fscy95\\blur0\\alpha&H00&)\\t(95,165,\\fscx100\\fscy100)}${osFormatted}`;
      } else if (onScreenTextAnimation === "glow") {
        osFormatted = osIsBox
          ? `${osPosTag}{\\fad(90,70)\\fscx96\\fscy96\\t(0,180,\\fscx100\\fscy100)}${osFormatted}`
          : `${osPosTag}{\\fad(90,70)\\blur3\\t(0,220,\\blur0\\3c${highlightAss}&)}${osFormatted}`;
      } else if (onScreenTextAnimation === "fade-in") {
        osFormatted = `${osPosTag}{\\fad(320,160)}${osFormatted}`;
      } else if (onScreenTextAnimation === "ae-ember-type") {
        const osWords = cleanText.split(/\s+/).filter(Boolean);
        const splitIdx =
          onScreenTextStyle === "ae-crimson-halo" ? getServerCrimsonSplitIdx(osWords) : osWords.length;
        let charIdx = 0;
        osFormatted =
          osPosTag +
          osWords
            .map((w, wi) => {
              const wTargetCol =
                onScreenTextStyle === "ae-ember-red" || wi >= splitIdx ? osCrimsonHex : osFinalHex;
              return Array.from(w)
                .map((ch) => {
                  const cStart = Math.min(charIdx++, 40) * 22;
                  const cEnd = cStart + 180;
                  if (osIsBox) {
                    return `{\\1a&HFF&\\1c${osCrimsonHex}\\t(${cStart},${cEnd},\\1a&H00&\\1c${wTargetCol})}${escapeAssText(ch)}`;
                  }
                  const start3c = osAePalette ? "\\3c&H3B3BFF&" : osOutlineTag;
                  const end3c = osAePalette ? `\\3c${wTargetCol}` : osOutlineTag;
                  return `{\\1a&HFF&\\3a&HFF&\\1c&H3B3BFF&${start3c}\\blur5.5\\t(${cStart},${cEnd},\\1a&H00&\\3a&H00&\\1c${wTargetCol}${end3c}\\blur0.2)}${escapeAssText(ch)}`;
                })
                .join("");
            })
            .join(" ");
      } else if (onScreenTextAnimation === "ae-crimson-split") {
        const osWords = cleanText.split(/\s+/).filter(Boolean);
        const splitIdx = getServerCrimsonSplitIdx(osWords);
        const revealTotalMs = Math.min(820, Math.round(osSpan * 360));
        osFormatted =
          osPosTag +
          osWords
            .map((w, wi) => {
              const stepMs = Math.round((wi / Math.max(1, osWords.length)) * revealTotalMs);
              const isCrimson = onScreenTextStyle === "ae-ember-red" || wi >= splitIdx;
              const targetCol = isCrimson ? osCrimsonHex : osFinalHex;
              if (osIsBox) {
                return `{\\1c${targetCol}\\1a&HFF&\\t(${stepMs},${stepMs + 165},\\1a&H00&)}${escapeAssText(w)}`;
              }
              const borderCol = osAePalette ? `\\3c${targetCol}` : osOutlineTag;
              return `{\\1c${targetCol}${borderCol}\\1a&HFF&\\3a&HFF&\\blur6\\t(${stepMs},${stepMs + 165},\\1a&H00&\\3a&H00&\\blur0.2)}${escapeAssText(w)}`;
            })
            .join(" ");
      } else if (onScreenTextAnimation === "ae-word-blur") {
        const osWords = cleanText.split(/\s+/).filter(Boolean);
        const splitIdx =
          onScreenTextStyle === "ae-crimson-halo" ? getServerCrimsonSplitIdx(osWords) : osWords.length;
        const revealTotalMs = Math.min(850, Math.round(osSpan * 380));
        osFormatted =
          osPosTag +
          osWords
            .map((w, wi) => {
              const stepMs = Math.round((wi / Math.max(1, osWords.length)) * revealTotalMs);
              const isCrimson = onScreenTextStyle === "ae-ember-red" || wi >= splitIdx;
              const targetCol = isCrimson ? osCrimsonHex : osFinalHex;
              if (osIsBox) {
                return `{\\1c${targetCol}\\1a&HFF&\\t(${stepMs},${stepMs + 150},\\1a&H00&)}${escapeAssText(w)}`;
              }
              const borderCol = osAePalette ? `\\3c${targetCol}` : osOutlineTag;
              return `{\\1c${targetCol}${borderCol}\\1a&HFF&\\3a&HFF&\\blur6\\t(${stepMs},${stepMs + 150},\\1a&H00&\\3a&H00&\\blur0.2)}${escapeAssText(w)}`;
            })
            .join(" ");
      } else if (onScreenTextAnimation === "ae-glow-drift") {
        osFormatted = osIsBox
          ? `${osPosTag}{\\fad(280,140)\\fscx97\\fscy97\\t(0,360,0.4,\\fscx100\\fscy100)}${osFormatted}`
          : `${osPosTag}{\\fad(280,140)\\fscx97\\fscy97\\blur5.5\\t(0,360,0.4,\\fscx100\\fscy100\\blur0.2)}${osFormatted}`;
      } else if (onScreenTextAnimation === "typewriter") {
        const osWords = cleanText.split(/\s+/).filter(Boolean);
        const revealTotalMs = Math.min(1600, Math.round(osSpan * 450));
        osFormatted =
          osPosTag +
          osWords
            .map((w, wi) => {
              const stepMs = Math.round((wi / Math.max(1, osWords.length)) * revealTotalMs);
              return `{\\1a&HFF&\\3a&HFF&\\4a&HFF&\\t(${stepMs},${stepMs + 40},\\1a&H00&\\3a&H00&\\4a&H00&)}${escapeAssText(w)}`;
            })
            .join(" ");
      } else {
        if (onScreenTextStyle === "ae-crimson-halo") {
          const osWords = cleanText.split(/\s+/).filter(Boolean);
          const splitIdx = getServerCrimsonSplitIdx(osWords);
          osFormatted =
            osPosTag +
            osWords
              .map((w, wi) =>
                wi >= splitIdx
                  ? `{\\1c&H3B3BFF&\\3c&H3B3BFF&}${escapeAssText(w)}`
                  : `{\\1c&HFFFFFF&\\3c&HFFFFFF&}${escapeAssText(w)}`
              )
              .join(" ");
        } else {
          osFormatted = `${osPosTag}${osFormatted}`;
        }
      }

      if (emitOsGlow) {
        lines.push(
          `Dialogue: 1,${formatAssTime(relStart)},${formatAssTime(relEnd)},OnScreenGlow,,0,0,0,,{\\blur11}${toGlowLayerText(osFormatted)}`
        );
      }
      lines.push(
        `Dialogue: 2,${formatAssTime(relStart)},${formatAssTime(relEnd)},OnScreen,,0,0,0,,${osFormatted}`
      );
    }
  }

  const totalClipDur = Math.max(0.5, clipEnd - clipStart);

  if (pinnedTag && pinnedTag.trim()) {
    lines.push(
      `Dialogue: 2,${formatAssTime(0)},${formatAssTime(totalClipDur)},PinnedTag,,0,0,0,,{\\fad(180,150)}${escapeAssText(pinnedTag.trim().toUpperCase())}`
    );
  }

  if (watermark?.enabled && watermark.type === "text" && watermark.text?.trim()) {
    lines.push(
      `Dialogue: 4,${formatAssTime(0)},${formatAssTime(totalClipDur)},Watermark,,0,0,0,,${escapeAssText(watermark.text.trim())}`
    );
  }

  if (endingEffect && endingEffect !== "none" && totalClipDur >= 2.2) {
    const fxStart = Math.max(0.2, totalClipDur - 1.8);
    const stampText =
      endingEffect === "busted"
        ? "busted"
        : endingEffect === "wasted"
        ? "wasted"
        : "TO BE CONTINUED";
    const stampCol =
      endingEffect === "busted"
        ? "&H00EAECEF&"
        : endingEffect === "wasted"
        ? "&H004A4AEF&"
        : "&H0024BFFB&";
    const stampY = Math.round(outH * 0.66);
    const emojiY = Math.round(outH * 0.52);
    lines.push(
      `Dialogue: 3,${formatAssTime(fxStart)},${formatAssTime(totalClipDur)},ViralStamp,,0,0,0,,{\\pos(${centerX},${stampY})\\c${stampCol}\\fscx175\\fscy175\\blur5\\alpha&H99&\\t(0,160,\\fscx100\\fscy100\\blur0\\alpha&H00&)}${escapeAssText(stampText)}`
    );
    if (endingEmoji && endingEmoji.trim()) {
      lines.push(
        `Dialogue: 3,${formatAssTime(fxStart)},${formatAssTime(totalClipDur)},ViralStamp,,0,0,0,,{\\fnNoto Color Emoji\\fs${Math.round(92 * scaleFactor)}\\bord0\\shad0\\pos(${centerX},${emojiY})\\fscx70\\fscy70\\t(0,140,\\fscx110\\fscy110)\\t(140,220,\\fscx100\\fscy100)}${escapeAssText(endingEmoji.trim())}`
      );
    }
  }

  const getSpeedViralAssStyle = (
    word: string,
    wordIdx: number,
    beatIdxVal: number,
    totalWords: number,
    emphasisLower: string | undefined,
    beatRaw: string
  ): { color: string; italic: boolean } => {
    const trimmed = word.trim();
    const rawLower = trimmed.toLowerCase();
    const clean = rawLower.replace(/[^a-z0-9*']/gi, "");
    const isCalloutBeat = beatRaw.trim().startsWith("*") || beatRaw.trim().startsWith("[");
    if (isCalloutBeat || trimmed.startsWith("*") || trimmed.endsWith("*") || trimmed.startsWith("[")) {
      return { color: "&H00FFE500", italic: true }; // Electric Cyan #00E5FF
    }
    if (
      /\*/.test(trimmed) ||
      /^(fuck|fucking|shit|bitch|ass|hell|damn|stop|die|dead|dying|wasted|busted|kill|killed|crash|cops|police|fire|rage|crazy|wtf|no+|bruh)$/i.test(
        clean
      )
    ) {
      return { color: "&H002A2AFF", italic: false }; // Crimson Red #FF2A2A
    }
    const isConnector = /^(i|im|i'm|a|an|the|this|that|you|your|you're|my|me|we|us|to|in|on|at|of|for|and|or|but|so|is|are|was|be|it|it's|bro|see|now|here|get|got)$/i.test(
      clean
    );
    const isExclaim = /!{2,}|\?!/.test(trimmed);
    const isEmphWord = Boolean(emphasisLower && (clean === emphasisLower || rawLower.includes(emphasisLower)));
    const isPunchWord =
      isEmphWord ||
      isExclaim ||
      /^(car|vehicle|going|sorry|money|win|clutch|god|nah|need|give|lie|slow|fast|gone|wait|look|run|watch|real|huge|insane)$/i.test(
        clean
      );
    if (isPunchWord) {
      if (isExclaim && !/^(no|oh|god|nah)/i.test(clean)) {
        return { color: "&H0044FF22", italic: false }; // Neon Green #22FF44
      }
      return {
        color: (beatIdxVal + wordIdx) % 2 === 0 ? "&H0044FF22" : "&H0000E6FF", // Green / Gold Yellow #FFE600
        italic: false,
      };
    }
    if (!isConnector && totalWords >= 2 && wordIdx === totalWords - 1) {
      return {
        color: beatIdxVal % 2 === 0 ? "&H0000E6FF" : "&H0044FF22",
        italic: false,
      };
    }
    return { color: "&H00FFFFFF", italic: false };
  };

  if (style !== "none" || animation === "neon-outline") {
    let lastSingleWordEnd = 0;
    const reactionPalette = ["&H005EE522", "&H004444EF", "&H0015CCFA", "&H00F8BD38"];
    let beatPaletteIdx = 0;
    for (const beat of captions) {
      const adjStart = beat.start + offset;
      const adjEnd = beat.end + offset;
      if (adjEnd <= clipStart || adjStart >= clipEnd) continue;
      const relStart = Math.max(0, adjStart - clipStart);
      const relEnd = Math.min(clipEnd - clipStart, adjEnd - clipStart);
      const beatDurSec = relEnd - relStart;
      if (beatDurSec < 0.06) continue;

      if (animation === "neon-outline") {
        const neonCfg = resolveNeonOutlineConfig(neonOutlineConfig);
        const { line1, line2 } = splitBeatIntoTwoLines(beat);
        if (!line1 && !line2) continue;

        const metrics = computeNeonOutlineMetrics({
          width: outW,
          height: outH,
          cfg: neonCfg,
          captionSize: size,
          line1,
          line2,
        });

        const rawBeatDur = Math.max(0.2, adjEnd - adjStart);
        const tl = getNeonOutlineTimeline(rawBeatDur, neonCfg);
        const clipOffsetIntoBeat = Math.max(0, clipStart - adjStart);
        const dialogueStart = Math.max(0, relStart);
        const dialogueEnd = Math.min(
          Math.max(0.05, clipEnd - clipStart),
          relStart + Math.max(0.05, tl.eEnd - clipOffsetIntoBeat)
        );
        if (dialogueEnd - dialogueStart < 0.04) continue;

        const groupCenterY =
          position === "top"
            ? Math.round(outH * 0.12 + metrics.totalHeight / 2)
            : position === "bottom"
            ? Math.round(outH - outH * 0.12 - metrics.totalHeight / 2)
            : customSplitY ?? Math.round(outH / 2);

        const topY = groupCenterY - metrics.totalHeight / 2;
        const y1 = Math.round(topY + metrics.l1BlockHeight / 2);
        const y2 = Math.round(
          topY +
            metrics.l1BlockHeight +
            (metrics.l1BlockHeight > 0 && metrics.l2BlockHeight > 0 ? metrics.lineSpacingPx : 0) +
            metrics.l2BlockHeight / 2
        );

        const toAssColorTag = (hex: string) => `${hexToAssBgr(hex, 0).replace(/^&H00/, "&H")}&`;
        const alphaByteHex = (op01: number) =>
          Math.max(0, Math.min(255, Math.round((1 - op01) * 255)))
            .toString(16)
            .padStart(2, "0")
            .toUpperCase();

        const boldTag = neonCfg.fontWeight === "medium" ? 0 : 1;
        const c1Ass = toAssColorTag(neonCfg.textColor);
        const c2Ass = toAssColorTag(neonCfg.outlineColor);

        const emitNeonAssLine = (params: {
          subLines: string[];
          yPos: number;
          fontPx: number;
          letterPx: number;
          isSolid: boolean;
          colorAss: string;
          phaseStartSec: number;
          phaseEndSec: number;
        }) => {
          const { subLines, yPos, fontPx, letterPx, isSolid, colorAss, phaseStartSec, phaseEndSec } =
            params;
          if (subLines.length === 0) return;

          const allChars = Array.from(subLines.join(""));
          const nChars = Math.max(1, allChars.length);
          const phaseSpan = Math.max(0.05, phaseEndSec - phaseStartSec);

          const buildCharTimedText = (isGlowLayer: boolean): string => {
            let charIdx = 0;
            const glowPrimaryOp = clamp(0.32 * neonCfg.glowIntensity, 0.05, 0.72);
            const glowBorderOp = clamp(
              (isSolid ? 0.38 : 0.48) * neonCfg.glowIntensity,
              0.06,
              0.85
            );
            const glow1aHex = alphaByteHex(glowPrimaryOp);
            const glow3aHex = alphaByteHex(glowBorderOp);

            return subLines
              .map((sub) =>
                Array.from(sub)
                  .map((ch) => {
                    const idx = charIdx++;
                    const startFrac = neonCfg.progressiveReveal ? (idx / nChars) * 0.68 : 0;
                    const endFrac = neonCfg.progressiveReveal ? startFrac + 0.34 : 1.0;

                    const cStartMs = Math.max(
                      0,
                      Math.round((phaseStartSec + startFrac * phaseSpan - clipOffsetIntoBeat) * 1000)
                    );
                    const cEndMs = Math.max(
                      cStartMs + 25,
                      Math.round((phaseStartSec + endFrac * phaseSpan - clipOffsetIntoBeat) * 1000)
                    );
                    const exitStartMs = Math.max(
                      cEndMs + 10,
                      Math.round((tl.eStart - clipOffsetIntoBeat) * 1000)
                    );
                    const exitEndMs = Math.max(
                      exitStartMs + 40,
                      Math.round((tl.eEnd - clipOffsetIntoBeat) * 1000)
                    );

                    const escapedCh = escapeAssText(ch);
                    if (isGlowLayer) {
                      if (isSolid) {
                        return `{\\1a&HFF&\\3a&HFF&\\t(${cStartMs},${cEndMs},\\1a&H${glow1aHex}&\\3a&H${glow3aHex}&)\\t(${exitStartMs},${exitEndMs},\\1a&HFF&\\3a&HFF&)}${escapedCh}`;
                      }
                      // Hollow glow: keep interior strictly transparent (\1a&HFF&)
                      return `{\\1a&HFF&\\3a&HFF&\\t(${cStartMs},${cEndMs},\\3a&H${glow3aHex}&)\\t(${exitStartMs},${exitEndMs},\\3a&HFF&)}${escapedCh}`;
                    }

                    if (isSolid) {
                      return `{\\1a&HFF&\\t(${cStartMs},${cEndMs},\\1a&H00&)\\t(${exitStartMs},${exitEndMs},\\1a&HFF&)}${escapedCh}`;
                    }
                    // Hollow core stroke: interior strictly transparent (\1a&HFF&)
                    return `{\\1a&HFF&\\3a&HFF&\\t(${cStartMs},${cEndMs},\\3a&H00&)\\t(${exitStartMs},${exitEndMs},\\3a&HFF&)}${escapedCh}`;
                  })
                  .join("")
              )
              .join("\\N");
          };

          const baseTags = `\\an5\\q2\\pos(${centerX},${yPos})\\fn${neonCfg.fontFamily}\\b${boldTag}\\fs${fontPx.toFixed(1)}\\fsp${letterPx.toFixed(2)}\\1c${colorAss}\\3c${colorAss}\\shad0`;
          const hasGlow =
            neonCfg.neonGlow && neonCfg.glowIntensity > 0.01 && metrics.glowRadiusPx > 0.1;

          if (hasGlow) {
            const glowBord = isSolid
              ? Math.max(2.0, metrics.glowRadiusPx * 0.42)
              : Math.max(metrics.strokePx + 1.4, metrics.strokePx + metrics.glowRadiusPx * 0.28);
            const glowBlur = Math.max(2.0, Math.min(24.0, metrics.glowRadiusPx * 0.85));
            lines.push(
              `Dialogue: 0,${formatAssTime(dialogueStart)},${formatAssTime(dialogueEnd)},NeonBase,,0,0,0,,{${baseTags}\\bord${glowBord.toFixed(2)}\\blur${glowBlur.toFixed(1)}}${buildCharTimedText(true)}`
            );
          }

          const mainBord = isSolid ? 0 : metrics.strokePx;
          lines.push(
            `Dialogue: ${hasGlow ? 1 : 0},${formatAssTime(dialogueStart)},${formatAssTime(dialogueEnd)},NeonBase,,0,0,0,,{${baseTags}\\bord${mainBord.toFixed(2)}}${buildCharTimedText(false)}`
          );
        };

        if (metrics.l1Lines.length > 0) {
          emitNeonAssLine({
            subLines: metrics.l1Lines,
            yPos: y1,
            fontPx: metrics.l1FontPx,
            letterPx: metrics.l1LetterSpacingPx,
            isSolid: neonCfg.solidFirstLine,
            colorAss: c1Ass,
            phaseStartSec: tl.bStart,
            phaseEndSec: tl.bEnd,
          });
        }

        if (metrics.l2Lines.length > 0) {
          emitNeonAssLine({
            subLines: metrics.l2Lines,
            yPos: y2,
            fontPx: metrics.l2FontPx,
            letterPx: metrics.l2LetterSpacingPx,
            isSolid: !neonCfg.outlinedSecondLine,
            colorAss: c2Ass,
            phaseStartSec: tl.cStart,
            phaseEndSec: tl.cEnd,
          });
        }

        continue;
      }

      const curBeatIdx = beatPaletteIdx++;
      const beatHighlightAss =
        style === "reaction-pop"
          ? reactionPalette[curBeatIdx % reactionPalette.length]
          : highlightAss;

      const rawText = (
        style === "hormozi" ||
        style === "speed-viral" ||
        style === "reaction-pop" ||
        style === "neon"
          ? beat.text.toUpperCase()
          : beat.text
      ).trim();
      const words = rawText.split(/\s+/).filter(Boolean);
      if (words.length === 0) continue;

      const wordTimings = resolveBeatWordTimings(beat, words, offset, clipStart, clipEnd);
      const effectiveRelStart = wordTimings[0]?.start ?? relStart;
      const effectiveRelEnd = wordTimings[wordTimings.length - 1]?.end ?? relEnd;

      const emphasisLower = beat.emphasisWord?.trim().toLowerCase();
      const isSpeedStyle = style === "speed-viral";

      const capIsBox = borderStyle === 3;
      const capBaseHex = `${primaryColor.replace(/^&H00/, "&H")}&`;
      const capCrimsonHex = style === "clean" ? "&H1C1CE6&" : "&H3B3BFF&";
      const capOutlineTag = capAePalette || capIsBox ? "" : `\\3c${outlineColor}&`;

      if (mode === "single-word") {
        for (let i = 0; i < wordTimings.length; i++) {
          const wt = wordTimings[i];
          const wStart = Math.max(lastSingleWordEnd, wt.start);
          const nextStart = i < wordTimings.length - 1 ? wordTimings[i + 1].start : wt.end;
          const microBridge = nextStart - wt.end > 0 && nextStart - wt.end < 0.09 ? nextStart : wt.end;
          const wEnd = Math.max(wStart + 0.04, microBridge);
          if (wEnd - wStart < 0.04) {
            continue;
          }
          const cleanW = wt.text.replace(/[^a-z0-9']/gi, "").toLowerCase();
          const isEmph = Boolean(
            emphasisLower && (cleanW === emphasisLower || wt.text.toLowerCase().includes(emphasisLower))
          );
          const speedMeta = isSpeedStyle
            ? getSpeedViralAssStyle(wt.text, i, curBeatIdx, wordTimings.length, emphasisLower, rawText)
            : null;
          const wordTargetColor = speedMeta ? speedMeta.color : isEmph ? beatHighlightAss : primaryColor;
          const italicTag = speedMeta?.italic ? "\\i1" : "";
          let formattedWord = escapeAssText(wt.text);
          if (speedMeta || isEmph) {
            formattedWord = `{${italicTag}\\c${wordTargetColor}&}${formattedWord}{\\c${primaryColor}&\\i0}`;
          }
          if (animation === "word-pop" || animation === "pop" || animation === "bounce" || animation === "word-pill") {
            const pillCol = animation === "word-pill" ? wordTargetColor : "";
            const extraColor = pillCol ? `\\c${pillCol}&` : speedMeta ? `\\c${wordTargetColor}&` : "";
            formattedWord = `{${italicTag}${extraColor}\\fscx80\\fscy80\\t(0,55,\\fscx112\\fscy112)\\t(55,125,\\fscx100\\fscy100)}${escapeAssText(wt.text)}`;
          } else if (animation === "zoom-slam") {
            formattedWord = `{${italicTag}${speedMeta ? `\\c${wordTargetColor}&` : ""}\\fscx142\\fscy142\\blur3\\alpha&H88&\\t(0,75,\\fscx96\\fscy96\\blur0\\alpha&H00&)\\t(75,130,\\fscx100\\fscy100)}${escapeAssText(wt.text)}`;
          } else if (animation === "blur-slam") {
            formattedWord = `{${italicTag}${speedMeta ? `\\c${wordTargetColor}&` : ""}\\fscx138\\fscy138\\blur8\\alpha&H88&\\t(0,85,\\fscx96\\fscy96\\blur0\\alpha&H00&)\\t(85,150,\\fscx100\\fscy100)}${escapeAssText(wt.text)}`;
          } else if (animation === "focus-blur") {
            formattedWord = `{${italicTag}\\blur6\\alpha&H88&\\t(0,85,\\blur0\\alpha&H00&\\c${wordTargetColor}&)}${escapeAssText(wt.text)}`;
          } else if (animation === "glow-sweep" || animation === "glow") {
            formattedWord = capIsBox
              ? `{${italicTag}\\c${wordTargetColor}&\\fscx100\\fscy100\\t(0,90,\\fscx106\\fscy106)\\t(90,150,\\fscx100\\fscy100)}${escapeAssText(wt.text)}`
              : `{${italicTag}\\c${wordTargetColor}&\\3c${wordTargetColor}&\\blur3\\t(0,90,\\blur1\\fscx106\\fscy106)\\t(90,150,\\fscx100\\fscy100\\3c${outlineColor}&\\blur0)}${escapeAssText(wt.text)}`;
          } else if (animation === "flip-in") {
            formattedWord = `{${italicTag}${speedMeta ? `\\c${wordTargetColor}&` : ""}\\fscy45\\alpha&HAA&\\t(0,75,\\fscy108\\alpha&H00&)\\t(75,135,\\fscy100)}${escapeAssText(wt.text)}`;
          } else if (animation === "slide-up") {
            const yOffset = Math.round(20 * scaleFactor);
            formattedWord = `{${italicTag}${speedMeta ? `\\c${wordTargetColor}&` : ""}\\an${alignment}\\fad(40,20)\\move(${centerX},${targetY + yOffset},${centerX},${targetY},0,95)}${escapeAssText(wt.text)}`;
          } else if (animation === "karaoke") {
            formattedWord = `{${italicTag}\\c${wordTargetColor}&}${escapeAssText(wt.text)}`;
          } else if (animation === "typewriter") {
            formattedWord = `{${italicTag}${speedMeta ? `\\c${wordTargetColor}&` : ""}\\fad(35,0)}${escapeAssText(wt.text)}`;
          } else if (animation === "fade-in") {
            formattedWord = `{${italicTag}${speedMeta ? `\\c${wordTargetColor}&` : ""}\\fad(180,90)}${escapeAssText(wt.text)}`;
          } else if (animation === "ae-ember-type") {
            const chars = Array.from(wt.text);
            const targetCol =
              speedMeta?.color
                ? `${speedMeta.color.replace(/^&H00/, "&H")}&`
                : style === "ae-ember-red" || isEmph
                ? capCrimsonHex
                : capBaseHex;
            formattedWord = chars
              .map((ch, ci) => {
                const cStart = Math.min(ci, 24) * 22;
                if (capIsBox) {
                  return `{${italicTag}\\1a&HFF&\\1c${capCrimsonHex}\\t(${cStart},${cStart + 150},\\1a&H00&\\1c${targetCol})}${escapeAssText(ch)}`;
                }
                const start3c = capAePalette ? "\\3c&H3B3BFF&" : capOutlineTag;
                const end3c = capAePalette ? `\\3c${targetCol}` : capOutlineTag;
                return `{${italicTag}\\1a&HFF&\\3a&HFF&\\1c&H3B3BFF&${start3c}\\blur5\\t(${cStart},${cStart + 150},\\1a&H00&\\3a&H00&\\1c${targetCol}${end3c}\\blur0.2)}${escapeAssText(ch)}`;
              })
              .join("");
          } else if (animation === "ae-crimson-split") {
            const targetCol =
              speedMeta?.color
                ? `${speedMeta.color.replace(/^&H00/, "&H")}&`
                : style === "ae-ember-red" || isEmph || i % 2 === 1
                ? capCrimsonHex
                : capBaseHex;
            if (capIsBox) {
              formattedWord = `{${italicTag}\\1c${targetCol}\\1a&HFF&\\t(0,145,\\1a&H00&)}${escapeAssText(wt.text)}`;
            } else {
              const borderCol = capAePalette ? `\\3c${targetCol}` : capOutlineTag;
              formattedWord = `{${italicTag}\\1a&HFF&\\3a&HFF&\\1c${targetCol}${borderCol}\\blur6\\t(0,145,\\1a&H00&\\3a&H00&\\blur0.2)}${escapeAssText(wt.text)}`;
            }
          } else if (animation === "ae-word-blur") {
            const targetCol =
              speedMeta?.color
                ? `${speedMeta.color.replace(/^&H00/, "&H")}&`
                : style === "ae-ember-red" || isEmph
                ? capCrimsonHex
                : capBaseHex;
            if (capIsBox) {
              formattedWord = `{${italicTag}\\1c${targetCol}\\1a&HFF&\\t(0,135,\\1a&H00&)}${escapeAssText(wt.text)}`;
            } else {
              const borderCol = capAePalette ? `\\3c${targetCol}` : capOutlineTag;
              formattedWord = `{${italicTag}\\1a&HFF&\\3a&HFF&\\1c${targetCol}${borderCol}\\blur6\\t(0,135,\\1a&H00&\\3a&H00&\\blur0.2)}${escapeAssText(wt.text)}`;
            }
          } else if (animation === "ae-glow-drift") {
            formattedWord = capIsBox
              ? `{${italicTag}${speedMeta ? `\\c${wordTargetColor}&` : ""}\\fad(160,80)\\fscx97\\fscy97\\t(0,220,0.4,\\fscx100\\fscy100)}${escapeAssText(wt.text)}`
              : `{${italicTag}${speedMeta ? `\\c${wordTargetColor}&` : ""}\\fad(160,80)\\fscx97\\fscy97\\blur5\\t(0,220,0.4,\\fscx100\\fscy100\\blur0.2)}${escapeAssText(wt.text)}`;
          }
          const singleWordSplitPrefix =
            customSplitY !== null && animation !== "slide-up"
              ? `{\\pos(${centerX},${targetY})}`
              : "";
          const emitWordGlow =
            Boolean(capAePalette) ||
            (!capIsBox &&
              (animation === "ae-ember-type" ||
                animation === "ae-crimson-split" ||
                animation === "ae-word-blur" ||
                animation === "ae-glow-drift"));
          if (emitWordGlow) {
            lines.push(
              `Dialogue: 0,${formatAssTime(wStart)},${formatAssTime(wEnd)},DefaultGlow,,0,0,0,,{\\blur11}${singleWordSplitPrefix}${toGlowLayerText(formattedWord)}`
            );
          }
          lines.push(
            `Dialogue: ${emitWordGlow ? 1 : 0},${formatAssTime(wStart)},${formatAssTime(wEnd)},Default,,0,0,0,,${singleWordSplitPrefix}${formattedWord}`
          );
          lastSingleWordEnd = wEnd;
        }
        continue;
      }

      let formatted = "";

      if (animation === "word-pop") {
        formatted = wordTimings
          .map((wt, wi) => {
            const cleanW = wt.text.replace(/[^a-z0-9']/gi, "").toLowerCase();
            const isEmph = Boolean(
              emphasisLower && (cleanW === emphasisLower || wt.text.toLowerCase().includes(emphasisLower))
            );
            const speedMeta = isSpeedStyle
              ? getSpeedViralAssStyle(wt.text, wi, curBeatIdx, wordTimings.length, emphasisLower, rawText)
              : null;
            const restColor = speedMeta ? speedMeta.color : isEmph ? beatHighlightAss : primaryColor;
            const hitColor = speedMeta ? speedMeta.color : beatHighlightAss;
            const italicTag = speedMeta?.italic ? "\\i1" : "\\i0";
            const wStartMs = Math.max(0, Math.round((wt.start - effectiveRelStart) * 1000));
            const wDurMs = Math.max(60, Math.round((wt.end - wt.start) * 1000));
            const wSnapMs = wStartMs + Math.min(48, Math.max(20, Math.floor(wDurMs * 0.35)));
            const wEndMs = wStartMs + wDurMs;
            const basePrefix = speedMeta || isEmph ? `\\c${restColor}&` : "";
            return `{${italicTag}${basePrefix}\\t(${wStartMs},${wSnapMs},\\fscx115\\fscy115\\c${hitColor}&)\\t(${wSnapMs},${wEndMs},\\fscx100\\fscy100\\c${restColor}&)}${escapeAssText(wt.text)}`;
          })
          .join(" ");
      } else if (animation === "word-pill") {
        const punchBord = Math.max(outline + 3, Math.round((outline + 4) * 1.15));
        formatted = wordTimings
          .map((wt, wi) => {
            const cleanW = wt.text.replace(/[^a-z0-9']/gi, "").toLowerCase();
            const isEmph = Boolean(
              emphasisLower && (cleanW === emphasisLower || wt.text.toLowerCase().includes(emphasisLower))
            );
            const speedMeta = isSpeedStyle
              ? getSpeedViralAssStyle(wt.text, wi, curBeatIdx, wordTimings.length, emphasisLower, rawText)
              : null;
            const restColor = speedMeta ? speedMeta.color : isEmph ? beatHighlightAss : primaryColor;
            const hitColor = speedMeta ? speedMeta.color : beatHighlightAss;
            const italicTag = speedMeta?.italic ? "\\i1" : "\\i0";
            const wStartMs = Math.max(0, Math.round((wt.start - effectiveRelStart) * 1000));
            const wDurMs = Math.max(60, Math.round((wt.end - wt.start) * 1000));
            const wSnapMs = wStartMs + Math.min(48, Math.max(20, Math.floor(wDurMs * 0.35)));
            const wEndMs = wStartMs + wDurMs;
            const basePrefix = speedMeta || isEmph ? `\\c${restColor}&` : "";
            return `{${italicTag}${basePrefix}\\t(${wStartMs},${wSnapMs},\\fscx114\\fscy114\\bord${punchBord}\\c${hitColor}&\\3c${outlineColor}&)\\t(${wSnapMs},${wEndMs},\\fscx100\\fscy100\\bord${outline}\\c${restColor}&)}${escapeAssText(wt.text)}`;
          })
          .join(" ");
      } else if (animation === "focus-blur") {
        formatted = wordTimings
          .map((wt, wi) => {
            const cleanW = wt.text.replace(/[^a-z0-9']/gi, "").toLowerCase();
            const isEmph = Boolean(
              emphasisLower && (cleanW === emphasisLower || wt.text.toLowerCase().includes(emphasisLower))
            );
            const speedMeta = isSpeedStyle
              ? getSpeedViralAssStyle(wt.text, wi, curBeatIdx, wordTimings.length, emphasisLower, rawText)
              : null;
            const restColor = speedMeta ? speedMeta.color : isEmph ? beatHighlightAss : primaryColor;
            const hitColor = speedMeta ? speedMeta.color : beatHighlightAss;
            const italicTag = speedMeta?.italic ? "\\i1" : "\\i0";
            const wStartMs = Math.max(0, Math.round((wt.start - effectiveRelStart) * 1000));
            const wDurMs = Math.max(50, Math.round((wt.end - wt.start) * 1000));
            const wRevealMs = wStartMs + Math.min(75, Math.max(25, Math.floor(wDurMs * 0.45)));
            const wEndMs = wStartMs + wDurMs;
            return `{${italicTag}\\blur7\\alpha&H80&\\t(${wStartMs},${wRevealMs},\\blur0\\alpha&H00&\\fscx107\\fscy107\\c${hitColor}&)\\t(${wRevealMs},${wEndMs},\\fscx100\\fscy100\\c${restColor}&)}${escapeAssText(wt.text)}`;
          })
          .join(" ");
      } else if (animation === "glow-sweep") {
        formatted = wordTimings
          .map((wt, wi) => {
            const speedMeta = isSpeedStyle
              ? getSpeedViralAssStyle(wt.text, wi, curBeatIdx, wordTimings.length, emphasisLower, rawText)
              : null;
            const restColor = speedMeta ? speedMeta.color : beatHighlightAss;
            const italicTag = speedMeta?.italic ? "\\i1" : "\\i0";
            const wStartMs = Math.max(0, Math.round((wt.start - effectiveRelStart) * 1000));
            const wDurMs = Math.max(60, Math.round((wt.end - wt.start) * 1000));
            const wSnapMs = wStartMs + Math.min(55, Math.max(20, Math.floor(wDurMs * 0.4)));
            const wEndMs = wStartMs + wDurMs;
            if (capIsBox) {
              return `{${italicTag}\\t(${wStartMs},${wSnapMs},\\fscx108\\fscy108\\c${restColor}&)\\t(${wSnapMs},${wEndMs},\\fscx100\\fscy100\\c${restColor}&)}${escapeAssText(wt.text)}`;
            }
            return `{${italicTag}\\t(${wStartMs},${wSnapMs},\\fscx108\\fscy108\\c${restColor}&\\3c${restColor}&\\blur3)\\t(${wSnapMs},${wEndMs},\\fscx100\\fscy100\\c${restColor}&\\3c${outlineColor}&\\blur0)}${escapeAssText(wt.text)}`;
          })
          .join(" ");
      } else if (animation === "flip-in") {
        formatted = wordTimings
          .map((wt, wi) => {
            const cleanW = wt.text.replace(/[^a-z0-9']/gi, "").toLowerCase();
            const isEmph = Boolean(
              emphasisLower && (cleanW === emphasisLower || wt.text.toLowerCase().includes(emphasisLower))
            );
            const speedMeta = isSpeedStyle
              ? getSpeedViralAssStyle(wt.text, wi, curBeatIdx, wordTimings.length, emphasisLower, rawText)
              : null;
            const restColor = speedMeta ? speedMeta.color : isEmph ? beatHighlightAss : primaryColor;
            const hitColor = speedMeta ? speedMeta.color : beatHighlightAss;
            const italicTag = speedMeta?.italic ? "\\i1" : "\\i0";
            const wStartMs = Math.max(0, Math.round((wt.start - effectiveRelStart) * 1000));
            const wDurMs = Math.max(55, Math.round((wt.end - wt.start) * 1000));
            const wSnapMs = wStartMs + Math.min(60, Math.max(25, Math.floor(wDurMs * 0.42)));
            const wEndMs = wStartMs + wDurMs;
            return `{${italicTag}\\fscy35\\1a&HFF&\\3a&HFF&\\4a&HFF&\\t(${wStartMs},${wSnapMs},\\fscy108\\1a&H00&\\3a&H00&\\4a&H00&\\c${hitColor}&)\\t(${wSnapMs},${wEndMs},\\fscy100\\c${restColor}&)}${escapeAssText(wt.text)}`;
          })
          .join(" ");
      } else if (animation === "karaoke") {
        let cursorCs = 0;
        formatted = wordTimings
          .map((wt, idx) => {
            const wStartCs = Math.max(cursorCs, Math.round((wt.start - effectiveRelStart) * 100));
            const gapCs = wStartCs - cursorCs;
            const wDurCs = Math.max(4, Math.round((wt.end - wt.start) * 100));
            cursorCs = wStartCs + wDurCs;
            const speedMeta = isSpeedStyle
              ? getSpeedViralAssStyle(wt.text, idx, curBeatIdx, wordTimings.length, emphasisLower, rawText)
              : null;
            const prefix = idx > 0 ? (gapCs >= 2 ? `{\\k${gapCs}} ` : " ") : (gapCs >= 2 ? `{\\k${gapCs}}` : "");
            const colorTag = speedMeta ? `\\c${speedMeta.color}&${speedMeta.italic ? "\\i1" : "\\i0"}` : "";
            return `${prefix}{${colorTag}\\kf${wDurCs}}${escapeAssText(wt.text)}`;
          })
          .join("");
      } else if (animation === "typewriter") {
        formatted = wordTimings
          .map((wt, wi) => {
            const cleanW = wt.text.replace(/[^a-z0-9']/gi, "").toLowerCase();
            const isEmph = Boolean(
              emphasisLower && (cleanW === emphasisLower || wt.text.toLowerCase().includes(emphasisLower))
            );
            const speedMeta = isSpeedStyle
              ? getSpeedViralAssStyle(wt.text, wi, curBeatIdx, wordTimings.length, emphasisLower, rawText)
              : null;
            const wStartMs = Math.max(0, Math.round((wt.start - effectiveRelStart) * 1000));
            const wDurMs = Math.max(30, Math.round((wt.end - wt.start) * 1000));
            const wRevealMs = wStartMs + Math.min(35, Math.max(15, Math.floor(wDurMs * 0.45)));
            const colorTag = speedMeta
              ? `${speedMeta.italic ? "\\i1" : "\\i0"}\\c${speedMeta.color}&`
              : isEmph
              ? `\\c${beatHighlightAss}&`
              : "";
            return `{${colorTag}\\1a&HFF&\\3a&HFF&\\4a&HFF&\\t(${wStartMs},${wRevealMs},\\1a&H00&\\3a&H00&\\4a&H00&)}${escapeAssText(wt.text)}`;
          })
          .join(" ");
      } else if (animation === "ae-ember-type") {
        let charIdx = 0;
        const splitIdx =
          style === "ae-crimson-halo"
            ? getServerCrimsonSplitIdx(wordTimings.map((w) => w.text), emphasisLower)
            : wordTimings.length;
        formatted = wordTimings
          .map((wt, wi) => {
            const cleanW = wt.text.replace(/[^a-z0-9']/gi, "").toLowerCase();
            const isEmph = Boolean(
              emphasisLower && (cleanW === emphasisLower || wt.text.toLowerCase().includes(emphasisLower))
            );
            const speedMeta = isSpeedStyle
              ? getSpeedViralAssStyle(wt.text, wi, curBeatIdx, wordTimings.length, emphasisLower, rawText)
              : null;
            const isCrimsonClause = style === "ae-crimson-halo" && wi >= splitIdx;
            const targetCol = speedMeta
              ? `${speedMeta.color.replace(/^&H00/, "&H")}&`
              : style === "ae-ember-red" || isCrimsonClause || isEmph
              ? capCrimsonHex
              : capBaseHex;
            const italicTag = speedMeta?.italic ? "\\i1" : "\\i0";
            const chars = Array.from(wt.text);
            return chars
              .map((ch) => {
                const cStart = Math.min(charIdx++, 42) * 22;
                const cEnd = cStart + 170;
                if (capIsBox) {
                  return `{${italicTag}\\1a&HFF&\\1c${capCrimsonHex}\\t(${cStart},${cEnd},\\1a&H00&\\1c${targetCol})}${escapeAssText(ch)}`;
                }
                const start3c = capAePalette ? "\\3c&H3B3BFF&" : capOutlineTag;
                const end3c = capAePalette ? `\\3c${targetCol}` : capOutlineTag;
                return `{${italicTag}\\1a&HFF&\\3a&HFF&\\1c&H3B3BFF&${start3c}\\blur5.5\\t(${cStart},${cEnd},\\1a&H00&\\3a&H00&\\1c${targetCol}${end3c}\\blur0.2)}${escapeAssText(ch)}`;
              })
              .join("");
          })
          .join(" ");
      } else if (animation === "ae-crimson-split") {
        const splitIdx = getServerCrimsonSplitIdx(wordTimings.map((w) => w.text), emphasisLower);
        formatted = wordTimings
          .map((wt, wi) => {
            const cleanW = wt.text.replace(/[^a-z0-9']/gi, "").toLowerCase();
            const isEmph = Boolean(
              emphasisLower && (cleanW === emphasisLower || wt.text.toLowerCase().includes(emphasisLower))
            );
            const speedMeta = isSpeedStyle
              ? getSpeedViralAssStyle(wt.text, wi, curBeatIdx, wordTimings.length, emphasisLower, rawText)
              : null;
            const isCrimson = style === "ae-ember-red" || wi >= splitIdx || isEmph;
            const targetCol = speedMeta
              ? `${speedMeta.color.replace(/^&H00/, "&H")}&`
              : isCrimson
              ? capCrimsonHex
              : capBaseHex;
            const italicTag = speedMeta?.italic ? "\\i1" : "\\i0";
            const wStartMs = Math.max(0, Math.round((wt.start - effectiveRelStart) * 1000));
            const wRevealMs = wStartMs + 165;
            if (capIsBox) {
              return `{${italicTag}\\1c${targetCol}\\1a&HFF&\\t(${wStartMs},${wRevealMs},\\1a&H00&)}${escapeAssText(wt.text)}`;
            }
            const borderCol = capAePalette ? `\\3c${targetCol}` : capOutlineTag;
            return `{${italicTag}\\1c${targetCol}${borderCol}\\1a&HFF&\\3a&HFF&\\blur6\\t(${wStartMs},${wRevealMs},\\1a&H00&\\3a&H00&\\blur0.2)}${escapeAssText(wt.text)}`;
          })
          .join(" ");
      } else if (animation === "ae-word-blur") {
        const splitIdx =
          style === "ae-crimson-halo"
            ? getServerCrimsonSplitIdx(wordTimings.map((w) => w.text), emphasisLower)
            : wordTimings.length;
        formatted = wordTimings
          .map((wt, wi) => {
            const cleanW = wt.text.replace(/[^a-z0-9']/gi, "").toLowerCase();
            const isEmph = Boolean(
              emphasisLower && (cleanW === emphasisLower || wt.text.toLowerCase().includes(emphasisLower))
            );
            const speedMeta = isSpeedStyle
              ? getSpeedViralAssStyle(wt.text, wi, curBeatIdx, wordTimings.length, emphasisLower, rawText)
              : null;
            const isCrimson = style === "ae-ember-red" || wi >= splitIdx || isEmph;
            const targetCol = speedMeta
              ? `${speedMeta.color.replace(/^&H00/, "&H")}&`
              : isCrimson
              ? capCrimsonHex
              : capBaseHex;
            const italicTag = speedMeta?.italic ? "\\i1" : "\\i0";
            const wStartMs = Math.max(0, Math.round((wt.start - effectiveRelStart) * 1000));
            const wRevealMs = wStartMs + 150;
            if (capIsBox) {
              return `{${italicTag}\\1c${targetCol}\\1a&HFF&\\t(${wStartMs},${wRevealMs},\\1a&H00&)}${escapeAssText(wt.text)}`;
            }
            const borderCol = capAePalette ? `\\3c${targetCol}` : capOutlineTag;
            return `{${italicTag}\\1c${targetCol}${borderCol}\\1a&HFF&\\3a&HFF&\\blur6\\t(${wStartMs},${wRevealMs},\\1a&H00&\\3a&H00&\\blur0.2)}${escapeAssText(wt.text)}`;
          })
          .join(" ");
      } else {
        if (isSpeedStyle) {
          formatted = wordTimings
            .map((wt, wi) => {
              const speedMeta = getSpeedViralAssStyle(
                wt.text,
                wi,
                curBeatIdx,
                wordTimings.length,
                emphasisLower,
                rawText
              );
              const italicTag = speedMeta.italic ? "\\i1" : "\\i0";
              return `{${italicTag}\\c${speedMeta.color}&}${escapeAssText(wt.text)}`;
            })
            .join(" ");
        } else if (style === "ae-crimson-halo") {
          const splitIdx = getServerCrimsonSplitIdx(wordTimings.map((w) => w.text), emphasisLower);
          formatted = wordTimings
            .map((wt, wi) => {
              const cleanW = wt.text.replace(/[^a-z0-9']/gi, "").toLowerCase();
              const isEmph = Boolean(
                emphasisLower && (cleanW === emphasisLower || wt.text.toLowerCase().includes(emphasisLower))
              );
              const col = wi >= splitIdx || isEmph ? "&H3B3BFF&" : "&HFFFFFF&";
              return `{\\1c${col}\\3c${col}}${escapeAssText(wt.text)}`;
            })
            .join(" ");
        } else {
          if (emphasisLower) {
            formatted = wordTimings
              .map((wt) => {
                const cleanW = wt.text.replace(/[^a-z0-9']/gi, "").toLowerCase();
                const isEmph = cleanW === emphasisLower || wt.text.toLowerCase().includes(emphasisLower);
                const escapedW = escapeAssText(wt.text);
                return isEmph ? `{\\c${beatHighlightAss}&}${escapedW}{\\c${primaryColor}&}` : escapedW;
              })
              .join(" ");
          } else {
            formatted = escapeAssText(rawText);
          }
        }
        if (animation === "pop") {
          formatted = `{\\fscx76\\fscy76\\fad(60,60)\\t(0,95,\\fscx108\\fscy108)\\t(95,175,\\fscx100\\fscy100)}${formatted}`;
        } else if (animation === "glow") {
          formatted = capIsBox
            ? `{\\fad(90,70)\\fscx96\\fscy96\\t(0,180,\\fscx100\\fscy100)}${formatted}`
            : `{\\fad(90,70)\\blur3\\t(0,220,\\blur0\\3c${highlightAss}&)}${formatted}`;
        } else if (animation === "zoom-slam") {
          formatted = `{\\fscx142\\fscy142\\blur4\\alpha&H99&\\t(0,95,\\fscx95\\fscy95\\blur0\\alpha&H00&)\\t(95,165,\\fscx100\\fscy100)}${formatted}`;
        } else if (animation === "blur-slam") {
          formatted = `{\\fscx138\\fscy138\\blur8\\alpha&H88&\\t(0,95,\\fscx96\\fscy96\\blur0\\alpha&H00&)\\t(95,165,\\fscx100\\fscy100)}${formatted}`;
        } else if (animation === "bounce") {
          formatted = `{\\fscx74\\fscy74\\t(0,110,\\fscx109\\fscy109)\\t(110,200,\\fscx100\\fscy100)}${formatted}`;
        } else if (animation === "slide-up") {
          const yOffset = Math.round(24 * scaleFactor);
          formatted = `{\\an${alignment}\\fad(80,40)\\move(${centerX},${targetY + yOffset},${centerX},${targetY},0,150)}${formatted}`;
        } else if (animation === "fade-in") {
          formatted = `{\\fad(260,120)}${formatted}`;
        } else if (animation === "ae-glow-drift") {
          formatted = capIsBox
            ? `{\\fad(260,120)\\fscx97\\fscy97\\t(0,320,0.4,\\fscx100\\fscy100)}${formatted}`
            : `{\\fad(260,120)\\fscx97\\fscy97\\blur5.5\\t(0,320,0.4,\\fscx100\\fscy100\\blur0.2)}${formatted}`;
        }
      }

      const splitPosPrefix =
        customSplitY !== null && animation !== "slide-up"
          ? `{\\pos(${centerX},${targetY})}`
          : "";
      const finalFormatted = formatted;
      const emitPhraseGlow =
        Boolean(capAePalette) ||
        (!capIsBox &&
          (animation === "ae-ember-type" ||
            animation === "ae-crimson-split" ||
            animation === "ae-word-blur" ||
            animation === "ae-glow-drift"));

      if (emitPhraseGlow) {
        lines.push(
          `Dialogue: 0,${formatAssTime(effectiveRelStart)},${formatAssTime(effectiveRelEnd)},DefaultGlow,,0,0,0,,{\\blur11}${splitPosPrefix}${toGlowLayerText(finalFormatted)}`
        );
      }
      lines.push(
        `Dialogue: ${emitPhraseGlow ? 1 : 0},${formatAssTime(effectiveRelStart)},${formatAssTime(effectiveRelEnd)},Default,,0,0,0,,${splitPosPrefix}${finalFormatted}`
      );
    }
  }

  return header + lines.join("\n") + "\n";
}

function getOutputDimensions(aspectRatio: "9:16" | "1:1" | "16:9", quality: "720p" | "1080p") {
  const hd = quality === "1080p";
  if (aspectRatio === "9:16") {
    return hd ? { outW: 1080, outH: 1920 } : { outW: 720, outH: 1280 };
  }
  if (aspectRatio === "1:1") {
    return hd ? { outW: 1080, outH: 1080 } : { outW: 720, outH: 720 };
  }
  return hd ? { outW: 1920, outH: 1080 } : { outW: 1280, outH: 720 };
}

function computeFillCropFilter(
  srcW: number,
  srcH: number,
  outW: number,
  outH: number,
  focusX: number,
  scaleFlags = "bicubic"
) {
  const srcRatio = srcW / srcH;
  const outRatio = outW / outH;
  if (srcRatio > outRatio) {
    const scaledW = Math.max(outW, even((srcW * outH) / srcH));
    const maxCropX = Math.max(0, scaledW - outW);
    const cropX = Math.round(maxCropX * clamp(focusX, 0, 1));
    return `scale=${scaledW}:${outH}:flags=${scaleFlags}:in_color_matrix=auto:out_color_matrix=bt709,crop=${outW}:${outH}:${cropX}:0,setsar=1`;
  } else {
    const scaledH = Math.max(outH, even((srcH * outW) / srcW));
    const maxCropY = Math.max(0, scaledH - outH);
    const cropY = Math.round(maxCropY * 0.35);
    return `scale=${outW}:${scaledH}:flags=${scaleFlags}:in_color_matrix=auto:out_color_matrix=bt709,crop=${outW}:${outH}:0:${cropY},setsar=1`;
  }
}

function computeFitOverlayFilter(srcW: number, srcH: number, outW: number, outH: number) {
  const bgW = Math.max(64, even(outW / 4));
  const bgH = Math.max(64, even(outH / 4));
  const bgFilter = `${computeFillCropFilter(srcW, srcH, bgW, bgH, 0.5, "fast_bilinear")},boxblur=6:2,scale=${outW}:${outH}:flags=fast_bilinear:out_color_matrix=bt709`;
  const srcRatio = srcW / srcH;
  const outRatio = outW / outH;
  let fgScale: string;
  if (srcRatio > outRatio) {
    const fgH = Math.min(outH, even(outW / srcRatio));
    fgScale = `scale=${outW}:${fgH}:flags=bicubic:in_color_matrix=auto:out_color_matrix=bt709,setsar=1`;
  } else {
    const fgW = Math.min(outW, even(outH * srcRatio));
    fgScale = `scale=${fgW}:${outH}:flags=bicubic:in_color_matrix=auto:out_color_matrix=bt709,setsar=1`;
  }
  return { bgFilter, fgScale };
}

function computeRegionCropFilter(
  srcW: number,
  srcH: number,
  paneW: number,
  paneH: number,
  region: SplitRegionConfig = { x: 0.5, y: 0.5, zoom: 1 }
) {
  const srcRatio = srcW / Math.max(1, srcH);
  const paneRatio = paneW / Math.max(1, paneH);
  const baseW = srcRatio > paneRatio ? srcH * paneRatio : srcW;
  const baseH = srcRatio > paneRatio ? srcH : srcW / paneRatio;
  const z = clamp(Number(region.zoom) || 1, 1, 6);
  const cropW = Math.min(srcW, Math.max(64, even(baseW / z)));
  const cropH = Math.min(srcH, Math.max(64, even(baseH / z)));
  const cx = clamp(Number(region.x ?? 0.5), 0, 1) * srcW;
  const cy = clamp(Number(region.y ?? 0.5), 0, 1) * srcH;
  const cropX = Math.round(clamp(cx - cropW / 2, 0, Math.max(0, srcW - cropW)));
  const cropY = Math.round(clamp(cy - cropH / 2, 0, Math.max(0, srcH - cropH)));
  return `crop=${cropW}:${cropH}:${cropX}:${cropY},scale=${paneW}:${paneH}:flags=bicubic:in_color_matrix=auto:out_color_matrix=bt709,setsar=1`;
}

function computePulseTimestamps(captions: CaptionBeat[], clipStart: number, clipEnd: number): number[] {
  const clipDur = Math.max(0.5, clipEnd - clipStart);
  const times: number[] = [];
  for (const b of captions) {
    if (!b.emphasisWord) continue;
    const rel = b.start - clipStart;
    if (rel >= 0.3 && rel <= clipDur - 0.5) {
      if (times.length === 0 || rel - times[times.length - 1] >= 2.2) {
        times.push(Number(rel.toFixed(2)));
      }
    }
    if (times.length >= 6) break;
  }
  if (times.length === 0 && clipDur >= 2.5) {
    for (let t = 1.2; t < clipDur - 0.6 && times.length < 5; t += 4.2) {
      times.push(Number(t.toFixed(2)));
    }
  }
  return times;
}

type Mat3 = [
  [number, number, number],
  [number, number, number],
  [number, number, number],
];

function mulMat3(a: Mat3, b: Mat3): Mat3 {
  const out: Mat3 = [
    [0, 0, 0],
    [0, 0, 0],
    [0, 0, 0],
  ];
  for (let i = 0; i < 3; i++) {
    for (let j = 0; j < 3; j++) {
      out[i][j] = a[i][0] * b[0][j] + a[i][1] * b[1][j] + a[i][2] * b[2][j];
    }
  }
  return out;
}

function cssSaturateMat(s: number): Mat3 {
  return [
    [0.2126 + 0.7874 * s, 0.7152 - 0.7152 * s, 0.0722 - 0.0722 * s],
    [0.2126 - 0.2126 * s, 0.7152 + 0.2848 * s, 0.0722 - 0.0722 * s],
    [0.2126 - 0.2126 * s, 0.7152 - 0.7152 * s, 0.0722 + 0.9278 * s],
  ];
}

function cssSepiaMat(p: number): Mat3 {
  return [
    [1 - 0.607 * p, 0.769 * p, 0.189 * p],
    [0.349 * p, 1 - 0.314 * p, 0.168 * p],
    [0.272 * p, 0.534 * p, 1 - 0.869 * p],
  ];
}

function cssHueRotateMat(deg: number): Mat3 {
  const rad = (deg * Math.PI) / 180;
  const cos = Math.cos(rad);
  const sin = Math.sin(rad);
  return [
    [0.213 + cos * 0.787 - sin * 0.213, 0.715 - cos * 0.715 - sin * 0.715, 0.072 - cos * 0.072 + sin * 0.928],
    [0.213 - cos * 0.213 + sin * 0.143, 0.715 + cos * 0.285 + sin * 0.140, 0.072 - cos * 0.072 - sin * 0.283],
    [0.213 - cos * 0.213 - sin * 0.787, 0.715 - cos * 0.715 + sin * 0.715, 0.072 + cos * 0.928 + sin * 0.072],
  ];
}

function buildCssRgbStageFilters(
  opts: {
    contrast: number;
    brightness: number;
    saturate: number;
    sepia: number;
    hueRotateDeg: number;
    enableExpr?: string;
  }
): string[] {
  const { contrast, brightness, saturate, sepia, hueRotateDeg, enableExpr } = opts;
  const parts: string[] = [];
  const enableSuffix = enableExpr ? `:enable='${enableExpr}'` : "";

  if (Math.abs(contrast - 1) > 0.001 || Math.abs(brightness - 1) > 0.001) {
    // Exact CSS contrast(C) followed by multiplicative brightness(B) in 8-bit RGB
    const slope = (contrast * brightness).toFixed(5);
    const offset = (255 * brightness * 0.5 * (1 - contrast)).toFixed(3);
    const expr = `'clip(val*${slope}+(${offset}),0,255)'`;
    parts.push(`lutrgb=r=${expr}:g=${expr}:b=${expr}${enableSuffix}`);
  }

  let mat: Mat3 = [
    [1, 0, 0],
    [0, 1, 0],
    [0, 0, 1],
  ];
  let hasMatrix = false;
  if (Math.abs(saturate - 1) > 0.001) {
    mat = mulMat3(cssSaturateMat(saturate), mat);
    hasMatrix = true;
  }
  if (Math.abs(sepia) > 0.001) {
    mat = mulMat3(cssSepiaMat(sepia), mat);
    hasMatrix = true;
  }
  if (Math.abs(hueRotateDeg) > 0.01) {
    mat = mulMat3(cssHueRotateMat(hueRotateDeg), mat);
    hasMatrix = true;
  }

  if (hasMatrix) {
    const c = (v: number) => clamp(v, -2, 2).toFixed(4);
    parts.push(
      `colorchannelmixer=rr=${c(mat[0][0])}:rg=${c(mat[0][1])}:rb=${c(mat[0][2])}:gr=${c(mat[1][0])}:gg=${c(mat[1][1])}:gb=${c(mat[1][2])}:br=${c(mat[2][0])}:bg=${c(mat[2][1])}:bb=${c(mat[2][2])}${enableSuffix}`
    );
  }
  return parts;
}

function buildViralFxFilters(opts: {
  outW: number;
  outH: number;
  fps: number;
  clipDur: number;
  colorGrade: "none" | "speed-crisp" | "viral-hdr" | "crisp-punch" | "cinematic" | "warm-glow" | "cool-neon" | "high-contrast";
  sharpness?: number;
  ccBrightness?: number;
  ccContrast?: number;
  ccSaturation?: number;
  beatPulse: boolean;
  impactShake: boolean;
  impactFlash?: boolean;
  impactFlashMode?: "auto" | "green" | "red";
  sfxFlashEvents?: Array<{ time: number; color: "green" | "red" }>;
  endingEffect: "none" | "busted" | "wasted" | "tbc";
  pulseTimes: number[];
}): string[] {
  const filters: string[] = [];
  const {
    outW,
    outH,
    fps,
    clipDur,
    colorGrade,
    sharpness = 0,
    ccBrightness = 0,
    ccContrast = 0,
    ccSaturation = 0,
    beatPulse,
    impactShake,
    impactFlash = false,
    impactFlashMode = "auto",
    sfxFlashEvents = [],
    endingEffect,
    pulseTimes,
  } = opts;

  const hasEndingFx = endingEffect !== "none" && clipDur >= 2.2;
  const fxStartStr = (clipDur - 1.8).toFixed(2);
  const normalEnableExpr = hasEndingFx ? `lt(t\\,${fxStartStr})` : undefined;

  // Motion transforms run first on clean source geometry at native FPS (up to 60fps)
  if ((beatPulse || impactShake) && pulseTimes.length > 0) {
    const safeFps = Math.round(clamp(fps || 30, 24, 60));
    const amp = Math.max(4, Math.round(outW * 0.009));

    if (!beatPulse && impactShake) {
      const shakeActiveCrop = `(${pulseTimes
        .map((pt) => `between(t,${pt},${(pt + 0.24).toFixed(2)})`)
        .join("+")})`;
      const padW = even(Math.round(outW * 1.04));
      const padH = even(Math.round(outH * 1.04));
      filters.push(
        `scale=${padW}:${padH}:flags=bicubic:in_color_matrix=auto:out_color_matrix=bt709,crop=w=${outW}:h=${outH}:x='(iw-${outW})/2+${amp}*min(1\\,${shakeActiveCrop})*sin(t*62)':y='(ih-${outH})/2+${amp}*min(1\\,${shakeActiveCrop})*cos(t*54)',setsar=1`
      );
    } else {
      // Match ClipPlayer.tsx: peak around pt + 0.10, half-width 0.14
      const zTerms = beatPulse
        ? pulseTimes
            .map((pt) => `0.08*max(0\\,1-abs(it-${(pt + 0.1).toFixed(2)})/0.14)`)
            .join("+")
        : "";
      const zExpr = zTerms ? `min(1.16,1+${zTerms})` : "1.04";
      const shakeActive = impactShake
        ? `(${pulseTimes.map((pt) => `between(it,${pt},${(pt + 0.24).toFixed(2)})`).join("+")})`
        : "0";
      const xExpr = impactShake
        ? `iw/2-(iw/zoom/2)+${amp}*min(1\\,${shakeActive})*sin(it*62)`
        : "iw/2-(iw/zoom/2)";
      const yExpr = impactShake
        ? `ih/2-(ih/zoom/2)+${amp}*min(1\\,${shakeActive})*cos(it*54)`
        : "ih/2-(ih/zoom/2)";

      filters.push(
        `fps=${safeFps},zoompan=z='${zExpr}':d=1:x='${xExpr}':y='${yExpr}':s=${outW}x${outH}:fps=${safeFps},setpts=PTS-STARTPTS`
      );
    }
  }

  // Compute exact CSS-matching color grade + slider adjustments matching ClipPlayer.tsx
  let presetC = 1;
  let presetS = 1;
  let presetB = 1;
  let presetSepia = 0;
  let presetHue = 0;
  if (colorGrade === "speed-crisp") {
    presetC = 1.2;
    presetS = 1.32;
    presetB = 1.02;
  } else if (colorGrade === "viral-hdr") {
    presetC = 1.1;
    presetS = 1.35;
    presetB = 1.02;
  } else if (colorGrade === "crisp-punch") {
    presetC = 1.18;
    presetS = 1.24;
    presetB = 1.01;
  } else if (colorGrade === "cinematic") {
    presetC = 1.14;
    presetS = 0.88;
    presetB = 0.98;
  } else if (colorGrade === "warm-glow") {
    presetC = 1.08;
    presetS = 1.22;
    presetB = 1.02;
    presetSepia = 0.14;
  } else if (colorGrade === "cool-neon") {
    presetC = 1.15;
    presetS = 1.28;
    presetHue = -8;
  } else if (colorGrade === "high-contrast") {
    presetC = 1.28;
    presetS = 0.58;
    presetB = 0.98;
  }

  const safeBright = clamp(Number(ccBrightness) || 0, -40, 40);
  const safeContrast = clamp(Number(ccContrast) || 0, -40, 40);
  const safeSat = clamp(Number(ccSaturation) || 0, -60, 60);
  const ccB = 1 + safeBright / 100;
  const ccC = 1 + safeContrast / 100;
  const ccS = Math.max(0, 1 + safeSat / 100);

  const safeSharp = clamp(Number(sharpness) || 0, 0, 100);
  const sharpC = safeSharp > 0 ? 1 + (safeSharp / 100) * 0.12 : 1;
  const sharpS = safeSharp > 0 ? 1 + (safeSharp / 100) * 0.08 : 1;

  const hasNormalRgbColor =
    colorGrade !== "none" ||
    safeBright !== 0 ||
    safeContrast !== 0 ||
    safeSat !== 0 ||
    safeSharp > 0;

  if (hasNormalRgbColor || hasEndingFx) {
    // Convert once to RGB using exact BT.709 limited-range source matrix so CSS filter math matches browser pixel-for-pixel
    filters.push("scale=in_color_matrix=auto:in_range=auto:flags=bicubic,format=rgb24");

    if (hasNormalRgbColor) {
      // Compose preset -> CC sliders -> sharpness clarity in CSS multiplicative order
      const combinedContrast = presetC * ccC * sharpC;
      const combinedBrightness = presetB * ccB;
      const combinedSaturate = presetS * ccS * sharpS;
      filters.push(
        ...buildCssRgbStageFilters({
          contrast: combinedContrast,
          brightness: combinedBrightness,
          saturate: combinedSaturate,
          sepia: presetSepia,
          hueRotateDeg: presetHue,
          enableExpr: normalEnableExpr,
        })
      );
    }

    if (hasEndingFx) {
      // Ending FX replaces normal grading with ClipPlayer's `saturate(0.18) contrast(1.22) brightness(0.82)`
      filters.push(
        ...buildCssRgbStageFilters({
          contrast: 1.22,
          brightness: 0.82,
          saturate: 0.18,
          sepia: 0,
          hueRotateDeg: 0,
          enableExpr: `gte(t\\,${fxStartStr})`,
        })
      );
    }

    filters.push("scale=out_color_matrix=bt709:out_range=tv:flags=bicubic,format=yuv420p");
  }

  // Apply gentle unsharp ONLY when user enables Sharpness slider (never artificially over-sharpen speed-crisp)
  if (safeSharp > 0) {
    const sliderUnsharpLuma = Math.min(0.85, (safeSharp / 100) * 0.75);
    const sharpEnable = normalEnableExpr ? `:enable='${normalEnableExpr}'` : "";
    filters.push(`unsharp=3:3:${sliderUnsharpLuma.toFixed(2)}:3:3:0.0${sharpEnable}`);
  }

  // Impact & SFX Flashes: time-decaying highlight boost (gamma < 1 keeps black=0!) + soft radial vignette/tint (no flat opaque veil)
  const allFlashEvents: Array<{ start: number; end: number; color: "green" | "red" | "gold" }> = [];
  const flashCenters: number[] = [];

  if (impactFlash && pulseTimes.length > 0) {
    pulseTimes.forEach((pt, idx) => {
      if (hasEndingFx && pt >= clipDur - 1.8) return;
      flashCenters.push(pt + 0.04);
      const col =
        impactFlashMode === "green"
          ? "green"
          : impactFlashMode === "red" || idx % 2 !== 0
          ? "red"
          : "gold";
      allFlashEvents.push({ start: pt, end: pt + 0.24, color: col });
    });
  }

  for (const ev of sfxFlashEvents) {
    const start = Math.max(0, ev.time - 0.02);
    const end = Math.min(hasEndingFx ? Math.max(0, clipDur - 1.8) : clipDur, ev.time + 0.26);
    if (end <= start) continue;
    flashCenters.push(ev.time + 0.03);
    allFlashEvents.push({ start, end, color: ev.color });
  }

  if (flashCenters.length > 0) {
    const flashTerms = flashCenters
      .slice(0, 16)
      .map((ct) => `max(0\\,1-abs(t-${ct.toFixed(2)})/0.14)`)
      .join("+");
    const flashEnv = `min(1\\,${flashTerms})`;
    // Pure black stays pure black via gamma < 1 while midtones/highlights pop like CSS brightness(1.18) saturate(1.24)
    filters.push(
      `eq=gamma='1-0.18*${flashEnv}':saturation='1+0.24*${flashEnv}':eval=frame`
    );
    // Two-step decay matching CSS mix-blend-screen radial glow fade (strong burst first 0.09s, soft tail 0.15s)
    for (const ev of allFlashEvents.slice(0, 16)) {
      const mid = Math.min(ev.end, ev.start + 0.09);
      const peakHex =
        ev.color === "green"
          ? "0x4ADE80@0.20"
          : ev.color === "red"
          ? "0xF87171@0.22"
          : "0xFFD447@0.18";
      const tailHex =
        ev.color === "green"
          ? "0x22C55E@0.09"
          : ev.color === "red"
          ? "0xEF4444@0.10"
          : "0xF97316@0.08";
      filters.push(
        `drawbox=x=0:y=0:w=${outW}:h=${outH}:color=${peakHex}:t=fill:enable='between(t,${ev.start.toFixed(2)},${mid.toFixed(2)})'`
      );
      if (ev.end > mid + 0.02) {
        filters.push(
          `drawbox=x=0:y=0:w=${outW}:h=${outH}:color=${tailHex}:t=fill:enable='between(t,${mid.toFixed(2)},${ev.end.toFixed(2)})'`
        );
      }
    }
  }

  if (hasEndingFx) {
    const tintHex = endingEffect === "wasted" ? "0x2A0808@0.32" : "0x0A2A33@0.38";
    filters.push(`drawbox=x=0:y=0:w=${outW}:h=${outH}:color=${tintHex}:t=fill:enable='gte(t,${fxStartStr})'`);
  }

  return filters;
}

async function analyzeWithGemini(
  project: ProjectInternal,
  settings: {
    videoMode?: "standard" | "streamer";
    targetDuration: "auto" | "7-17s" | "short" | "medium" | "long";
    minDuration: number;
    maxDuration?: number;
    minClips: number;
    maxClips: number;
    aspectRatio: "9:16" | "1:1" | "16:9";
    focusTopic: string;
    aiModel?: string;
    autoApplyAiEdits?: boolean;
    autoSfx?: boolean;
  },
  onStage?: (stage: string) => void
) {
  const effectiveModel = sanitizeAiModel(settings.aiModel || aiModelContext.getStore() || activeAiModel);
  return aiModelContext.run(effectiveModel, async () => {
    return await analyzeWithGeminiInner(project, settings, onStage);
  });
}

async function analyzeWithGeminiInner(
  project: ProjectInternal,
  settings: {
    videoMode?: "standard" | "streamer";
    targetDuration: "auto" | "7-17s" | "short" | "medium" | "long";
    minDuration: number;
    maxDuration?: number;
    minClips: number;
    maxClips: number;
    aspectRatio: "9:16" | "1:1" | "16:9";
    focusTopic: string;
    aiModel?: string;
    autoApplyAiEdits?: boolean;
    autoSfx?: boolean;
  },
  onStage?: (stage: string) => void
) {
  const ai = getAiClientOrNull();
  const projWorkDir = path.join(WORK_DIR, project.id);
  fs.mkdirSync(projWorkDir, { recursive: true });

  const parts: Array<
    | { text: string }
    | { inlineData: { mimeType: string; data: string } }
    | { fileData: { mimeType: string; fileUri: string } }
  > = [];

  let uploadedFileName: string | null = null;
  let verbatimFullTranscript = "";
  let fullAudioPart:
    | { inlineData: { mimeType: string; data: string } }
    | { fileData: { mimeType: string; fileUri: string } }
    | null = null;
  const frameParts: Array<{ inlineData: { mimeType: string; data: string } }> = [];

  try {
    // 1 & 2. Run audio extraction + ASR and parallel keyframe sampling concurrently
    onStage?.(
      project.hasAudio
        ? "Extracting audio, running ASR & sampling visual keyframes..."
        : "Sampling visual keyframes..."
    );

    const frameCount = Math.min(6, Math.max(4, Math.floor(project.duration / 8)));
    const frameTimestamps: number[] = Array.from({ length: frameCount }, (_, i) => {
      const ts = Math.min(
        Math.max(0.2, ((i + 0.5) / frameCount) * project.duration),
        Math.max(0.2, project.duration - 0.2)
      );
      return Number(ts.toFixed(1));
    });

    const extractFramesPromise = (async () => {
      const extracted = new Array<{ inlineData: { mimeType: string; data: string } } | null>(
        frameTimestamps.length
      ).fill(null);
      const batchSize = 3;
      for (let start = 0; start < frameTimestamps.length; start += batchSize) {
        const batchIndices = frameTimestamps
          .slice(start, start + batchSize)
          .map((_, offset) => start + offset);
        await Promise.all(
          batchIndices.map(async (i) => {
            const ts = frameTimestamps[i];
            const framePath = path.join(projWorkDir, `analysis_frame_${i}.jpg`);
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
                "7",
                framePath,
              ]);
              if (fs.existsSync(framePath)) {
                extracted[i] = {
                  inlineData: {
                    mimeType: "image/jpeg",
                    data: fs.readFileSync(framePath).toString("base64"),
                  },
                };
              }
            } catch {
              // Skip individual frame failure
            }
          })
        );
      }
      for (const item of extracted) {
        if (item) frameParts.push(item);
      }
    })();

    const extractAudioPromise = (async () => {
      if (!project.hasAudio) return;
      const audioPath = path.join(projWorkDir, "analysis_audio.mp3");
      await execFileAsync(FFMPEG_BIN, [
        "-y",
        "-i",
        project.filePath,
        "-vn",
        "-ac",
        "1",
        "-ar",
        "16000",
        "-b:a",
        "32k",
        audioPath,
      ]);
      const audioStat = fs.statSync(audioPath);

      if (audioStat.size > 0 && audioStat.size <= 12 * 1024 * 1024) {
        fullAudioPart = {
          inlineData: {
            mimeType: "audio/mp3",
            data: fs.readFileSync(audioPath).toString("base64"),
          },
        };
      } else if (audioStat.size > 12 * 1024 * 1024 && ai) {
        const uploaded = await ai.files.upload({
          file: audioPath,
          config: { mimeType: "audio/mp3" },
        });
        if (uploaded.uri) {
          uploadedFileName = uploaded.name || null;
          fullAudioPart = {
            fileData: {
              mimeType: uploaded.mimeType || "audio/mp3",
              fileUri: uploaded.uri,
            },
          };
        }
      }

      if (fullAudioPart) {
        try {
          const asrResp = await runTaskWithFallback({
            task: "audio_transcription",
            asrHint: settings.focusTopic || undefined,
            requirements: {
              requiresAudioTranscription: true,
              hasFileDataUri: "fileData" in fullAudioPart,
            },
            contents: {
              parts: [
                fullAudioPart,
                {
                  text: `Transcribe this full audio track verbatim with accurate punctuation, proper capitalization, numbers, and names. Output plain text ONLY (no timestamps, no commentary). If there is no speech, reply with NO_SPEECH.${settings.focusTopic ? ` Topic context: "${settings.focusTopic}".` : ""}`,
                },
              ],
            },
          });
          const cleanedTx = (asrResp.text ?? "").trim();
          if (cleanedTx && cleanedTx !== "NO_SPEECH" && cleanedTx !== "[NO_SPEECH]") {
            verbatimFullTranscript = cleanedTx;
          }
        } catch {
          // Proceed with full audio in main analysis call when supported
        }
      }
    })();

    await Promise.all([extractFramesPromise, extractAudioPromise]);

    if (fullAudioPart) {
      parts.push(fullAudioPart);
    }
    for (const fp of frameParts) {
      parts.push(fp);
    }

    const requestedMinDuration =
      settings.minDuration > 0
        ? settings.minDuration
        : settings.targetDuration === "7-17s"
        ? 7
        : 0;
    const requestedMaxDuration =
      (settings.maxDuration ?? 0) > 0
        ? (settings.maxDuration as number)
        : settings.targetDuration === "7-17s"
        ? 17
        : 0;
    const effectiveMinDuration =
      requestedMinDuration > 0
        ? Math.min(requestedMinDuration, Math.max(2, Math.floor(project.duration)))
        : 0;
    const effectiveMaxDuration =
      requestedMaxDuration > 0
        ? Math.max(effectiveMinDuration || 2, requestedMaxDuration)
        : 0;
    const effectiveMinClips = Math.min(
      Math.max(1, settings.minClips || 1),
      settings.maxClips
    );

    const durationRule =
      effectiveMinDuration > 0 && effectiveMaxDuration > 0
        ? `Each clip MUST be between ${effectiveMinDuration} and ${effectiveMaxDuration} seconds long (strictly >= ${effectiveMinDuration}s and <= ${effectiveMaxDuration}s).`
        : effectiveMaxDuration > 0
        ? `Each clip MUST be at most ${effectiveMaxDuration} seconds long (ideally ${Math.min(
            effectiveMaxDuration,
            Math.max(5, Math.round(effectiveMaxDuration * 0.55))
          )} to ${effectiveMaxDuration} seconds).`
        : effectiveMinDuration > 0
        ? settings.targetDuration === "short"
          ? `Each clip must be between ${effectiveMinDuration} and ${Math.max(effectiveMinDuration, 28)} seconds long.`
          : settings.targetDuration === "medium"
          ? `Each clip must be between ${Math.max(effectiveMinDuration, 28)} and ${Math.max(effectiveMinDuration, 58)} seconds long.`
          : settings.targetDuration === "long"
          ? `Each clip must be between ${Math.max(effectiveMinDuration, 55)} and ${Math.max(effectiveMinDuration, 90)} seconds long.`
          : `Each clip MUST be at least ${effectiveMinDuration} seconds long (typically ${effectiveMinDuration} to ${Math.max(effectiveMinDuration + 20, 55)} seconds), matching a complete self-contained thought.`
        : settings.targetDuration === "short"
        ? "Each clip must be between 10 and 28 seconds long."
        : settings.targetDuration === "medium"
        ? "Each clip must be between 28 and 58 seconds long."
        : settings.targetDuration === "long"
        ? "Each clip must be between 55 and 90 seconds long."
        : "Each clip should naturally match a complete self-contained thought (typically 15 to 55 seconds, or shorter if the source video itself is short).";

    const shortVideoNote =
      project.duration < 30
        ? `Note: the uploaded video is ${project.duration.toFixed(1)}s long, so extract between ${Math.min(
            effectiveMinClips,
            Math.max(1, Math.floor(project.duration / Math.max(4, effectiveMinDuration || 4)))
          )} and ${Math.min(
            settings.maxClips,
            Math.max(1, Math.floor(project.duration / Math.max(4, effectiveMinDuration || 4)))
          )} tight clips within [0, ${project.duration.toFixed(1)}] that are at least ${Math.max(
            4,
            effectiveMinDuration || 4
          )} seconds long${
            effectiveMaxDuration > 0 ? ` and at most ${effectiveMaxDuration} seconds long` : ""
          }.`
        : "";

    const activeVideoMode = settings.videoMode || project.videoMode || "standard";
    const willAutoAlignClips = settings.autoApplyAiEdits !== false && project.hasAudio;
    const promptText = `You are an elite viral short-form video editor (like Opus Clip).
Creator Format Mode: ${
      activeVideoMode === "streamer"
        ? "Streamer / Reaction Clip (prioritize hype gaming/facecam reactions, rage/clutch swings, funny banter, and dual-cam highlights)"
        : "Voiceover / Reels Clip (prioritize strong spoken voiceover hooks, storytelling payoffs, sharp reveals, and clean standalone lessons)"
    }.
Analyze the provided video (${project.duration.toFixed(2)} seconds total, resolution ${project.width}x${project.height}, sampled visual frames at timestamps: [${frameTimestamps.join(", ")}]s).
${project.hasAudio ? "Use the full audio track for exact speech timing, hooks, punchlines, and verbatim captions." : "This video has no audio track; use the visual keyframes to identify engaging scenes and create descriptive visual captions."}
${verbatimFullTranscript ? `Verbatim ASR Reference Transcript:\n"""\n${verbatimFullTranscript.slice(0, 12000)}\n"""\nUse this exact spoken wording as ground truth when aligning transcript timestamps and clip captions.` : ""}
${settings.focusTopic ? `Prioritize moments related to: "${settings.focusTopic}".` : ""}

Instructions:
1. Identify between ${effectiveMinClips} and ${settings.maxClips} of the highest-retention, standalone clip moments (return at least ${effectiveMinClips} distinct clips whenever the video duration allows). ${durationRule} ${shortVideoNote}
2. All startTime and endTime values MUST be strictly within 0 and ${project.duration.toFixed(2)} seconds, with endTime > startTime.
3. For each clip:
   - Score its virality (0 to 100) and breakdown (hook, flow, value, trend from 0 to 100).
   - Provide focusX (0.0 = far left, 0.5 = center, 1.0 = far right) indicating where the main speaker/subject appears in the frame so vertical 9:16 cropping keeps them centered.
   - ${willAutoAlignClips ? "Provide 4 to 8 key kinetic caption beats covering [startTime, endTime] with exact timestamps and an emphasisWord." : "Generate kinetic caption beats covering [startTime, endTime]: short 2 to 5 word phrases with exact timestamps within [startTime, endTime], and pick 1 punchy emphasisWord from each phrase when natural."}
4. Also provide a chronological transcript covering the video (${verbatimFullTranscript ? "summarize into at most 20 concise timestamped segments" : "spoken content verbatim or concise visual scene log if silent"}).`;

    parts.push({ text: promptText });
    onStage?.("Detecting viral hooks, scores & kinetic captions with AI...");

    const analysisSchema = {
      type: Type.OBJECT,
      properties: {
        summary: { type: Type.STRING },
        clips: {
          type: Type.ARRAY,
          items: {
            type: Type.OBJECT,
            properties: {
              title: { type: Type.STRING },
              hook: { type: Type.STRING },
              viralityScore: { type: Type.INTEGER },
              scoreBreakdown: {
                type: Type.OBJECT,
                properties: {
                  hook: { type: Type.INTEGER },
                  flow: { type: Type.INTEGER },
                  value: { type: Type.INTEGER },
                  trend: { type: Type.INTEGER },
                },
                required: ["hook", "flow", "value", "trend"],
              },
              category: { type: Type.STRING },
              startTime: { type: Type.NUMBER },
              endTime: { type: Type.NUMBER },
              reason: { type: Type.STRING },
              focusX: { type: Type.NUMBER },
              captions: {
                type: Type.ARRAY,
                items: {
                  type: Type.OBJECT,
                  properties: {
                    start: { type: Type.NUMBER },
                    end: { type: Type.NUMBER },
                    text: { type: Type.STRING },
                    emphasisWord: { type: Type.STRING },
                  },
                  required: ["start", "end", "text"],
                },
              },
            },
            required: [
              "title",
              "hook",
              "viralityScore",
              "scoreBreakdown",
              "category",
              "startTime",
              "endTime",
              "reason",
              "focusX",
              "captions",
            ],
          },
        },
        transcript: {
          type: Type.ARRAY,
          items: {
            type: Type.OBJECT,
            properties: {
              start: { type: Type.NUMBER },
              end: { type: Type.NUMBER },
              text: { type: Type.STRING },
            },
            required: ["start", "end", "text"],
          },
        },
      },
      required: ["summary", "clips", "transcript"],
    };

    let response;
    try {
      const canUseVisionTranscriptOnly = Boolean(verbatimFullTranscript && frameParts.length > 0);
      const preferVisionOnlyInitially =
        canUseVisionTranscriptOnly && !getProviderKeys().hasGeminiKey;
      const primaryParts = preferVisionOnlyInitially
        ? [...frameParts, { text: promptText }]
        : parts;

      response = await generateWithFallback(ai, {
        task: "video_analysis",
        requirements: {
          requiresVision: frameParts.length > 0,
          requiresJson: true,
          requiresAudioInput: !preferVisionOnlyInitially && Boolean(fullAudioPart),
          hasFileDataUri: !preferVisionOnlyInitially && Boolean(fullAudioPart && "fileData" in fullAudioPart),
        },
        contents: { parts: primaryParts },
        config: {
          thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
          responseMimeType: "application/json",
          responseSchema: analysisSchema,
        },
      });
    } catch (primaryErr) {
      if (verbatimFullTranscript || fullAudioPart || frameParts.length > 0) {
        onStage?.("Switching to next best compatible AI model for video analysis...");
        const leanParts: Array<
          | { text: string }
          | { inlineData: { mimeType: string; data: string } }
          | { fileData: { mimeType: string; fileUri: string } }
        > = [];
        const hasAudioWithoutTranscript = Boolean(!verbatimFullTranscript && fullAudioPart);
        if (hasAudioWithoutTranscript && fullAudioPart) {
          leanParts.push(fullAudioPart);
        }
        leanParts.push(...frameParts, { text: promptText });
        response = await generateWithFallback(ai, {
          task: "video_analysis",
          requirements: {
            requiresVision: frameParts.length > 0,
            requiresJson: true,
            requiresAudioInput: hasAudioWithoutTranscript,
            hasFileDataUri: hasAudioWithoutTranscript && Boolean(fullAudioPart && "fileData" in fullAudioPart),
          },
          contents: { parts: leanParts },
          config: {
            responseMimeType: "application/json",
            responseSchema: analysisSchema,
          },
        });
      } else {
        throw primaryErr;
      }
    }

    const parsed = JSON.parse((response.text ?? "{}").trim()) as {
      summary?: string;
      clips?: Array<{
        title: string;
        hook: string;
        viralityScore: number;
        scoreBreakdown: ScoreBreakdown;
        category: string;
        startTime: number;
        endTime: number;
        reason: string;
        focusX: number;
        captions: Array<{ start: number; end: number; text: string; emphasisWord?: string }>;
      }>;
      transcript?: Array<{ start: number; end: number; text: string }>;
    };

    const normalizedClips: ClipCandidate[] = [];
    const rawClips = (parsed.clips ?? []).slice(0, settings.maxClips);
    const minClipSeconds =
      effectiveMinDuration > 0
        ? Math.min(effectiveMinDuration, project.duration)
        : Math.min(2, project.duration);
    const maxClipSeconds =
      effectiveMaxDuration > 0
        ? Math.max(minClipSeconds, Math.min(effectiveMaxDuration, project.duration))
        : 0;
    onStage?.("Generating clip thumbnails...");

    for (let i = 0; i < rawClips.length; i++) {
      const c = rawClips[i];
      let startTime = clamp(
        Number(c.startTime) || 0,
        0,
        Math.max(0, project.duration - minClipSeconds)
      );
      let endTime = clamp(
        Number(c.endTime) || project.duration,
        Math.min(project.duration, startTime + minClipSeconds),
        project.duration
      );
      if (endTime - startTime < minClipSeconds) {
        startTime = Math.max(0, endTime - minClipSeconds);
      }
      if (maxClipSeconds > 0 && endTime - startTime > maxClipSeconds) {
        endTime = Math.min(project.duration, startTime + maxClipSeconds);
      }
      const clipId = `clip_${crypto.randomBytes(4).toString("hex")}`;
      const thumbName = `${clipId}.jpg`;
      const thumbPath = path.join(projWorkDir, thumbName);

      try {
        await generateClipThumbnail(
          project.filePath,
          thumbPath,
          Math.min(endTime - 0.2, startTime + Math.min(1.5, (endTime - startTime) * 0.25))
        );
      } catch {
        // Fallback silently to project thumbnail
      }

      const captions: CaptionBeat[] = (c.captions ?? [])
        .map((b, idx) => {
          const bStart = clamp(Number(b.start) || startTime, startTime, endTime);
          const bEnd = clamp(Number(b.end) || bStart + 1.5, bStart + 0.2, endTime);
          return {
            id: `${clipId}_cap_${idx}`,
            start: Number(bStart.toFixed(2)),
            end: Number(bEnd.toFixed(2)),
            text: String(b.text || "").trim(),
            emphasisWord: b.emphasisWord ? String(b.emphasisWord).trim() : undefined,
          };
        })
        .filter((b) => b.text.length > 0);

      const autoApplyAiEdits = settings.autoApplyAiEdits !== false;
      const autoSfx = settings.autoSfx !== false;
      const clipStartNum = Number(startTime.toFixed(2));
      const clipEndNum = Number(endTime.toFixed(2));
      const clipHookStr = String(c.hook || "").trim();
      const clipTitleStr = String(c.title || `Clip ${i + 1}`).trim();
      const fallbackBannerText = (clipHookStr || clipTitleStr || "WATCH THIS")
        .split(/\s+/)
        .filter(Boolean)
        .slice(0, 7)
        .join(" ")
        .toUpperCase();

      normalizedClips.push({
        id: clipId,
        title: clipTitleStr,
        hook: clipHookStr,
        viralityScore: Math.round(clamp(Number(c.viralityScore) || 82, 1, 99)),
        scoreBreakdown: {
          hook: Math.round(clamp(Number(c.scoreBreakdown?.hook) || 85, 1, 99)),
          flow: Math.round(clamp(Number(c.scoreBreakdown?.flow) || 82, 1, 99)),
          value: Math.round(clamp(Number(c.scoreBreakdown?.value) || 84, 1, 99)),
          trend: Math.round(clamp(Number(c.scoreBreakdown?.trend) || 80, 1, 99)),
        },
        category: String(c.category || "Highlight").trim(),
        startTime: clipStartNum,
        endTime: clipEndNum,
        reason: String(c.reason || "").trim(),
        focusX: clamp(Number(c.focusX ?? 0.5), 0, 1),
        aspectRatio: settings.aspectRatio,
        cropMode: (settings.videoMode || project.videoMode) === "streamer" ? "split" : "fill",
        splitRatio: 0.44,
        splitDivider: (settings.videoMode || project.videoMode) !== "streamer",
        colorGrade: autoApplyAiEdits
          ? (settings.videoMode || project.videoMode) === "streamer"
            ? "speed-crisp"
            : "viral-hdr"
          : "none",
        sharpness: autoApplyAiEdits
          ? (settings.videoMode || project.videoMode) === "streamer"
            ? 65
            : 35
          : 0,
        ccBrightness: (settings.videoMode || project.videoMode) === "streamer" && autoApplyAiEdits ? 2 : 0,
        ccContrast: (settings.videoMode || project.videoMode) === "streamer" && autoApplyAiEdits ? 10 : 0,
        ccSaturation: (settings.videoMode || project.videoMode) === "streamer" && autoApplyAiEdits ? 12 : 0,
        beatPulse: autoApplyAiEdits,
        impactShake: autoApplyAiEdits && (settings.videoMode || project.videoMode) === "streamer",
        impactFlash: autoApplyAiEdits && (settings.videoMode || project.videoMode) === "streamer",
        endingEffect: (settings.videoMode || project.videoMode) === "streamer" ? "busted" : "none",
        endingEmoji: (settings.videoMode || project.videoMode) === "streamer" ? "😂" : "",
        captionStyle: autoApplyAiEdits
          ? (settings.videoMode || project.videoMode) === "streamer"
            ? "speed-viral"
            : "hormozi"
          : "none",
        captionAnimation: (settings.videoMode || project.videoMode) === "streamer" ? "blur-slam" : "word-pop",
        captionMode: "phrase",
        captionOffset: 0,
        captionPosition: (settings.videoMode || project.videoMode) === "streamer" ? "middle" : "bottom",
        captionSize: "md",
        onScreenTextEnabled: autoApplyAiEdits,
        onScreenTextStyle: "white-box",
        onScreenTextAnimation: "none",
        onScreenTextPosition: "top",
        onScreenTextX: 50,
        onScreenTextY: 12,
        onScreenTexts: autoApplyAiEdits
          ? [
              {
                id: `ost_init_${clipId}`,
                text: fallbackBannerText,
                start: clipStartNum,
                end: Number(Math.min(clipEndNum, clipStartNum + 4.5).toFixed(2)),
              },
            ]
          : [],
        sfxEnabled: autoApplyAiEdits && autoSfx,
        sfxCues: [],
        captions,
        thumbnailUrl: fs.existsSync(thumbPath)
          ? `/api/videos/${project.id}/clip-thumb/${clipId}`
          : `/api/videos/${project.id}/thumbnail/0`,
      });
    }

    // Top up to effectiveMinClips if Gemini returned fewer clips than requested minimum
    if (
      normalizedClips.length < effectiveMinClips &&
      project.duration >= Math.max(2, minClipSeconds)
    ) {
      const defaultLen =
        effectiveMinDuration > 0 && effectiveMaxDuration > 0
          ? Math.round((effectiveMinDuration + effectiveMaxDuration) / 2)
          : effectiveMinDuration > 0
          ? effectiveMinDuration
          : effectiveMaxDuration > 0
          ? effectiveMaxDuration
          : settings.targetDuration === "short"
          ? 18
          : settings.targetDuration === "long"
          ? 60
          : 25;
      const targetLen = clamp(
        defaultLen,
        minClipSeconds,
        maxClipSeconds > 0 ? maxClipSeconds : project.duration
      );
      const needed = effectiveMinClips - normalizedClips.length;
      const step = Math.max(
        1,
        (project.duration - targetLen) / Math.max(1, effectiveMinClips - 1)
      );
      for (let idx = 0; idx < needed * 3 && normalizedClips.length < effectiveMinClips; idx++) {
        const candidateStart = Number(
          clamp((idx % Math.max(1, effectiveMinClips)) * step, 0, Math.max(0, project.duration - targetLen)).toFixed(2)
        );
        const candidateEnd = Number(Math.min(project.duration, candidateStart + targetLen).toFixed(2));
        const overlapsHeavily = normalizedClips.some(
          (existing) =>
            Math.abs(existing.startTime - candidateStart) < Math.min(4, targetLen * 0.4) &&
            Math.abs(existing.endTime - candidateEnd) < Math.min(4, targetLen * 0.4)
        );
        if (overlapsHeavily && idx < needed * 2) continue;

        const clipId = `clip_${crypto.randomBytes(4).toString("hex")}`;
        const thumbPath = path.join(projWorkDir, `${clipId}.jpg`);
        try {
          await generateClipThumbnail(
            project.filePath,
            thumbPath,
            Math.min(candidateEnd - 0.2, candidateStart + Math.min(1.5, (candidateEnd - candidateStart) * 0.25))
          );
        } catch {
          // Ignore thumbnail error
        }

        const autoApplyAiEdits = settings.autoApplyAiEdits !== false;
        const autoSfx = settings.autoSfx !== false;
        const fbTitle = `Highlight Segment ${normalizedClips.length + 1}`;

        normalizedClips.push({
          id: clipId,
          title: fbTitle,
          hook: "Additional highlight window",
          viralityScore: Math.max(68, 82 - normalizedClips.length * 3),
          scoreBreakdown: { hook: 76, flow: 78, value: 77, trend: 75 },
          category: "Highlight",
          startTime: candidateStart,
          endTime: candidateEnd,
          reason: "Added to satisfy the minimum clip count setting across uncovered video moments.",
          focusX: 0.5,
          aspectRatio: settings.aspectRatio,
          cropMode: (settings.videoMode || project.videoMode) === "streamer" ? "split" : "fill",
          splitRatio: 0.44,
          splitDivider: (settings.videoMode || project.videoMode) !== "streamer",
          colorGrade: autoApplyAiEdits
            ? (settings.videoMode || project.videoMode) === "streamer"
              ? "speed-crisp"
              : "viral-hdr"
            : "none",
          sharpness: autoApplyAiEdits
            ? (settings.videoMode || project.videoMode) === "streamer"
              ? 65
              : 35
            : 0,
          ccBrightness: (settings.videoMode || project.videoMode) === "streamer" && autoApplyAiEdits ? 2 : 0,
          ccContrast: (settings.videoMode || project.videoMode) === "streamer" && autoApplyAiEdits ? 10 : 0,
          ccSaturation: (settings.videoMode || project.videoMode) === "streamer" && autoApplyAiEdits ? 12 : 0,
          beatPulse: autoApplyAiEdits,
          impactShake: autoApplyAiEdits && (settings.videoMode || project.videoMode) === "streamer",
          impactFlash: autoApplyAiEdits && (settings.videoMode || project.videoMode) === "streamer",
          endingEffect: (settings.videoMode || project.videoMode) === "streamer" ? "busted" : "none",
          endingEmoji: (settings.videoMode || project.videoMode) === "streamer" ? "😂" : "",
          captionStyle: autoApplyAiEdits
            ? (settings.videoMode || project.videoMode) === "streamer"
              ? "speed-viral"
              : "hormozi"
            : "none",
          captionAnimation: (settings.videoMode || project.videoMode) === "streamer" ? "blur-slam" : "word-pop",
          captionMode: "phrase",
          captionOffset: 0,
          captionPosition: (settings.videoMode || project.videoMode) === "streamer" ? "middle" : "bottom",
          captionSize: "md",
          onScreenTextEnabled: autoApplyAiEdits,
          onScreenTextStyle: "white-box",
          onScreenTextAnimation: "none",
          onScreenTextPosition: "top",
          onScreenTextX: 50,
          onScreenTextY: 12,
          onScreenTexts: autoApplyAiEdits
            ? [
                {
                  id: `ost_init_${clipId}`,
                  text: "WATCH TILL THE END",
                  start: candidateStart,
                  end: Number(Math.min(candidateEnd, candidateStart + 4.5).toFixed(2)),
                },
              ]
            : [],
          sfxEnabled: autoApplyAiEdits && autoSfx,
          sfxCues: [],
          captions: [],
          thumbnailUrl: fs.existsSync(thumbPath)
            ? `/api/videos/${project.id}/clip-thumb/${clipId}`
            : `/api/videos/${project.id}/thumbnail/0`,
        });
      }
    }

    normalizedClips.sort((a, b) => b.viralityScore - a.viralityScore);

    // Refine each clip's subtitles, AI hook overlay & Auto-SFX cues sequentially to respect rate/quota limits
    const autoApplyAiEdits = settings.autoApplyAiEdits !== false;
    const autoSfx = settings.autoSfx !== false;
    if (normalizedClips.length > 0 && autoApplyAiEdits) {
      onStage?.(
        autoSfx
          ? "Auto-adding AI subtitles, hook text & Auto-SFX..."
          : "Precision-syncing AI subtitles & hook text..."
      );
      let quotaStopped = false;
      for (const clip of normalizedClips) {
        if (quotaStopped) break;

        if (project.hasAudio) {
          const hint = [clip.title, settings.focusTopic].filter(Boolean).join(" · ");
          for (let capAttempt = 0; capAttempt < 2; capAttempt++) {
            try {
              if (capAttempt > 0) await new Promise((r) => setTimeout(r, 650));
              const aligned = await generateClipCaptionsWithGemini(
                project,
                clip.startTime,
                clip.endTime,
                hint
              );
              if (aligned.length > 0) {
                clip.captions = aligned;
              }
              break;
            } catch (err) {
              if (isQuotaError(err)) {
                quotaStopped = true;
                break;
              }
              if (capAttempt === 1) {
                // Keep initial captions if slice alignment fails after retry
              }
            }
          }
        }

        if (!quotaStopped) {
          try {
            const generatedHook = await generateOnScreenTextForClip(project, {
              startTime: clip.startTime,
              endTime: clip.endTime,
              mode: "hook",
              customPrompt: "",
              title: clip.title,
              hook: clip.hook,
              captions: clip.captions,
            });
            if (generatedHook.length > 0) {
              clip.onScreenTextEnabled = true;
              clip.onScreenTexts = generatedHook;
            }
          } catch (err) {
            if (isQuotaError(err)) {
              quotaStopped = true;
              break;
            }
            // Keep initial fallback hook text
          }
        }

        if (!quotaStopped && autoSfx) {
          try {
            const cues = await generateAutoSfxForClip(project, {
              startTime: clip.startTime,
              endTime: clip.endTime,
              title: clip.title,
              hook: clip.hook,
              endingEffect: clip.endingEffect || "none",
              beatPulse: Boolean(clip.beatPulse),
              impactShake: Boolean(clip.impactShake),
              intensity: "balanced",
              videoMode: settings.videoMode || project.videoMode || "standard",
              captions: clip.captions,
            });
            clip.sfxEnabled = true;
            clip.sfxCues = cues;
          } catch (err) {
            if (isQuotaError(err)) {
              quotaStopped = true;
              break;
            }
            // Keep clip valid even if individual SFX generation fails
          }
        }
      }
    }

    const transcript: TranscriptLine[] = (parsed.transcript ?? [])
      .map((line, idx) => ({
        id: `tr_${idx}`,
        start: Number(clamp(Number(line.start) || 0, 0, project.duration).toFixed(2)),
        end: Number(clamp(Number(line.end) || 0, 0, project.duration).toFixed(2)),
        text: String(line.text || "").trim(),
      }))
      .filter((l) => l.text.length > 0);

    return {
      summary: String(parsed.summary || "").trim(),
      clips: normalizedClips,
      transcript,
    };
  } finally {
    if (uploadedFileName && ai) {
      try {
        await ai.files.delete({ name: uploadedFileName });
      } catch {
        // Ignore cleanup errors
      }
    }
  }
}

interface AcousticEnvelope {
  speechWindows: Array<{ start: number; end: number }>;
  vocalOnsets: number[];
  noiseFloorDb: number;
  threshDb: number;
  rmsDbs: number[];
  hasClearPauses: boolean;
}

function findWavDataChunk(buf: Buffer): { dataOffset: number; dataSize: number; sampleRate: number } | null {
  if (buf.length < 44 || buf.toString("ascii", 0, 4) !== "RIFF" || buf.toString("ascii", 8, 12) !== "WAVE") {
    return null;
  }
  let pos = 12;
  let sampleRate = 16000;
  while (pos + 8 <= buf.length) {
    const chunkId = buf.toString("ascii", pos, pos + 4);
    const chunkSize = buf.readUInt32LE(pos + 4);
    if (chunkId === "fmt " && pos + 8 + 16 <= buf.length) {
      sampleRate = buf.readUInt32LE(pos + 12) || 16000;
    } else if (chunkId === "data") {
      return {
        dataOffset: pos + 8,
        dataSize: Math.min(chunkSize, buf.length - (pos + 8)),
        sampleRate,
      };
    }
    pos += 8 + chunkSize + (chunkSize % 2);
  }
  return null;
}

function buildWavFromPcm(pcmSlice: Buffer, sampleRate = 16000): Buffer {
  const header = Buffer.alloc(44);
  header.write("RIFF", 0);
  header.writeUInt32LE(36 + pcmSlice.length, 4);
  header.write("WAVE", 8);
  header.write("fmt ", 12);
  header.writeUInt32LE(16, 16); // PCM
  header.writeUInt16LE(1, 20); // linear PCM
  header.writeUInt16LE(1, 22); // mono
  header.writeUInt32LE(sampleRate, 24);
  header.writeUInt32LE(sampleRate * 2, 28); // byte rate
  header.writeUInt16LE(2, 32); // block align
  header.writeUInt16LE(16, 34); // bits per sample
  header.write("data", 36);
  header.writeUInt32LE(pcmSlice.length, 40);
  return Buffer.concat([header, pcmSlice]);
}

async function detectSpeechIntervals(
  audioPath: string,
  totalDur: number
): Promise<Array<{ start: number; end: number }>> {
  const env = await analyzeWavSpeechEnvelope(audioPath, totalDur);
  return env.speechWindows;
}

async function analyzeWavSpeechEnvelope(
  audioPath: string,
  totalDur: number
): Promise<AcousticEnvelope> {
  // Fast, exact 10ms RMS + transient vocal onset detection directly from 16kHz mono PCM WAV
  try {
    if (fs.existsSync(audioPath) && audioPath.endsWith(".wav")) {
      const buf = fs.readFileSync(audioPath);
      const chunkInfo = findWavDataChunk(buf);
      if (chunkInfo && chunkInfo.dataSize >= 3200) {
        const frameMs = 10;
        const samplesPerFrame = Math.max(80, Math.round((chunkInfo.sampleRate * frameMs) / 1000));
        const totalSamples = Math.floor(chunkInfo.dataSize / 2);
        const frameCount = Math.floor(totalSamples / samplesPerFrame);
        if (frameCount > 5) {
          const rmsDbs: number[] = new Array(frameCount);
          for (let f = 0; f < frameCount; f++) {
            const baseByte = chunkInfo.dataOffset + f * samplesPerFrame * 2;
            let sumSq = 0;
            for (let s = 0; s < samplesPerFrame; s++) {
              const sample = buf.readInt16LE(baseByte + s * 2) / 32768;
              sumSq += sample * sample;
            }
            const rms = Math.sqrt(sumSq / samplesPerFrame);
            rmsDbs[f] = rms > 1e-6 ? 20 * Math.log10(rms) : -96;
          }

          // Adaptive calibration using p15 noise floor and p78 speech body (resistant to loud isolated spikes & constant BGM)
          const activeDbs = rmsDbs.filter((v) => v > -90).sort((a, b) => a - b);
          const noiseFloorDb =
            activeDbs.length > 10 ? activeDbs[Math.floor(activeDbs.length * 0.15)] : -45;
          const bodyDb =
            activeDbs.length > 10 ? activeDbs[Math.floor(activeDbs.length * 0.78)] : -20;
          const p88Db =
            activeDbs.length > 10 ? activeDbs[Math.floor(activeDbs.length * 0.88)] : -16;
          const dynamicRange = Math.max(0, p88Db - noiseFloorDb);
          const threshDb =
            dynamicRange < 8
              ? clamp(noiseFloorDb + 3.5, -52, -20)
              : clamp(Math.max(noiseFloorDb + 6.5, bodyDb - 18), -50, -21);

          // Hangover smoothing + consonant micro-dip bridging (<= 40ms)
          const rawActive = rmsDbs.map((db) => db >= threshDb);
          const smoothed = [...rawActive];
          let silenceRun = 0;
          for (let f = 0; f < frameCount; f++) {
            if (!smoothed[f]) {
              silenceRun++;
            } else {
              if (silenceRun > 0 && silenceRun <= 4 && f - silenceRun > 0) {
                for (let k = f - silenceRun; k < f; k++) smoothed[k] = true;
              }
              silenceRun = 0;
            }
          }

          const speechWindows: Array<{ start: number; end: number }> = [];
          let inSpeech = false;
          let winStartFrame = 0;
          for (let f = 0; f < frameCount; f++) {
            if (smoothed[f] && !inSpeech) {
              inSpeech = true;
              winStartFrame = f;
            } else if (!smoothed[f] && inSpeech) {
              inSpeech = false;
              const startSec = Number(((winStartFrame * frameMs) / 1000).toFixed(3));
              const endSec = Number(Math.min(totalDur, (f * frameMs) / 1000).toFixed(3));
              if (endSec - startSec >= 0.04) {
                speechWindows.push({ start: startSec, end: endSec });
              }
            }
          }
          if (inSpeech) {
            const startSec = Number(((winStartFrame * frameMs) / 1000).toFixed(3));
            const endSec = Number(totalDur.toFixed(3));
            if (endSec - startSec >= 0.04) {
              speechWindows.push({ start: startSec, end: endSec });
            }
          }

          // Sharp vocal onset spikes (sharp +5.5dB rise over preceding 30ms crossing into active speech)
          const vocalOnsets: number[] = [];
          for (let f = 3; f < frameCount - 1; f++) {
            const prevMean = (rmsDbs[f - 3] + rmsDbs[f - 2] + rmsDbs[f - 1]) / 3;
            const curLevel = Math.max(rmsDbs[f], rmsDbs[f + 1]);
            if (curLevel >= threshDb + 1.5 && curLevel - prevMean >= 5.5) {
              const tSec = Number(((f * frameMs) / 1000).toFixed(3));
              if (vocalOnsets.length === 0 || tSec - vocalOnsets[vocalOnsets.length - 1] >= 0.08) {
                vocalOnsets.push(tSec);
              }
            }
          }

          const activeSpeechDur = speechWindows.reduce((acc, w) => acc + (w.end - w.start), 0);
          const speechCoverage = activeSpeechDur / Math.max(0.2, totalDur);
          const hasClearPauses =
            dynamicRange >= 8.5 &&
            speechCoverage >= 0.06 &&
            speechCoverage <= 0.91 &&
            speechWindows.length >= 1;

          if (speechWindows.length > 0) {
            return { speechWindows, vocalOnsets, noiseFloorDb, threshDb, rmsDbs, hasClearPauses };
          }
        }
      }
    }
  } catch {
    // Fall through to FFmpeg silencedetect fallback
  }

  try {
    const { stderr } = await execFileAsync(FFMPEG_BIN, [
      "-i",
      audioPath,
      "-af",
      "silencedetect=noise=-34dB:d=0.05",
      "-f",
      "null",
      "-",
    ]);
    const silences: Array<{ start: number; end: number }> = [];
    let curStart: number | null = null;
    for (const line of stderr.split("\n")) {
      const startMatch = line.match(/silence_start:\s*([0-9.]+)/);
      if (startMatch) curStart = Number(startMatch[1]);
      const endMatch = line.match(/silence_end:\s*([0-9.]+)/);
      if (endMatch) {
        silences.push({ start: curStart ?? 0, end: Number(endMatch[1]) });
        curStart = null;
      }
    }
    if (curStart !== null) {
      silences.push({ start: curStart, end: totalDur });
    }
    const speechWindows: Array<{ start: number; end: number }> = [];
    let cursor = 0;
    for (const s of silences) {
      if (s.start - cursor >= 0.05) {
        speechWindows.push({
          start: Number(cursor.toFixed(3)),
          end: Number(Math.min(totalDur, s.start).toFixed(3)),
        });
      }
      cursor = Math.max(cursor, s.end);
    }
    if (totalDur - cursor >= 0.05) {
      speechWindows.push({
        start: Number(cursor.toFixed(3)),
        end: Number(totalDur.toFixed(3)),
      });
    }
    const windows = speechWindows.length > 0 ? speechWindows : [{ start: 0, end: Number(totalDur.toFixed(3)) }];
    const cov = windows.reduce((a, w) => a + (w.end - w.start), 0) / Math.max(0.2, totalDur);
    return {
      speechWindows: windows,
      vocalOnsets: windows.map((w) => w.start),
      noiseFloorDb: -45,
      threshDb: -34,
      rmsDbs: [],
      hasClearPauses: cov >= 0.06 && cov <= 0.91,
    };
  } catch {
    return {
      speechWindows: [{ start: 0, end: Number(totalDur.toFixed(3)) }],
      vocalOnsets: [0],
      noiseFloorDb: -45,
      threshDb: -34,
      rmsDbs: [],
      hasClearPauses: false,
    };
  }
}

function snapTimestampToSpeechWindow(
  t: number,
  edge: "start" | "end",
  speechWindows: Array<{ start: number; end: number }>,
  vocalOnsets: number[] = [],
  maxSnapDist = 0.14
): number {
  if (speechWindows.length === 0) return t;
  const inside = speechWindows.find((w) => t >= w.start - 0.01 && t <= w.end + 0.01);
  if (inside) {
    // If start edge sits slightly near a real vocal onset burst within +-65ms, snap crisply to that onset
    if (edge === "start" && vocalOnsets.length > 0) {
      let bestOnset = t;
      let bestDist = 0.065;
      for (const onset of vocalOnsets) {
        const d = Math.abs(onset - t);
        if (d < bestDist && onset >= inside.start - 0.01 && onset <= inside.end) {
          bestDist = d;
          bestOnset = onset;
        }
      }
      return bestOnset;
    }
    return t;
  }

  // t sits inside a silence gap: pull cleanly onto nearest speech boundary within maxSnapDist
  let bestDist = maxSnapDist;
  let snapped = t;
  for (const w of speechWindows) {
    if (edge === "start") {
      const dForward = w.start - t;
      if (dForward > 0 && dForward <= bestDist) {
        bestDist = dForward;
        snapped = w.start;
      }
    } else {
      const dBack = t - w.end;
      if (dBack > 0 && dBack <= bestDist) {
        bestDist = dBack;
        snapped = w.end;
      }
    }
  }
  return snapped;
}

function hasLongSilenceBetween(
  tA: number,
  tB: number,
  speechWindows: Array<{ start: number; end: number }>,
  minGapSec = 0.25
): boolean {
  if (tB - tA < minGapSec) return false;
  // Check if any gap between adjacent speechWindows covers >= minGapSec inside [tA, tB]
  for (let i = 0; i < speechWindows.length - 1; i++) {
    const gapStart = speechWindows[i].end;
    const gapEnd = speechWindows[i + 1].start;
    if (gapEnd <= tA || gapStart >= tB) continue;
    const overlap = Math.min(tB, gapEnd) - Math.max(tA, gapStart);
    if (overlap >= minGapSec) return true;
  }
  return false;
}

function detectAndRemoveTimestampOffset(
  rawBeats: Array<{
    start?: number;
    end?: number;
    text?: string;
    emphasisWord?: string;
    words?: Array<{ word?: string; start?: number; end?: number }>;
  }>,
  offsetCandidate: number,
  dur: number
) {
  const sampleTimes: number[] = [];
  for (const b of rawBeats) {
    if (Array.isArray(b.words)) {
      for (const w of b.words) {
        if (Number.isFinite(Number(w.start))) sampleTimes.push(Number(w.start));
        if (Number.isFinite(Number(w.end))) sampleTimes.push(Number(w.end));
      }
    }
    if (Number.isFinite(Number(b.start))) sampleTimes.push(Number(b.start));
    if (Number.isFinite(Number(b.end))) sampleTimes.push(Number(b.end));
  }
  if (sampleTimes.length === 0) return rawBeats;

  const maxTime = Math.max(...sampleTimes);
  const minTime = Math.min(...sampleTimes);
  // Check if AI accidentally emitted milliseconds instead of seconds
  const scaleFactor = maxTime > Math.max(45, dur * 12) ? 0.001 : 1;
  // Check if AI emitted video-absolute timestamps instead of segment-relative [0..dur]
  const scaledMin = minTime * scaleFactor;
  const scaledMax = maxTime * scaleFactor;
  const subOffset =
    offsetCandidate > 1.2 &&
    scaledMin >= offsetCandidate - 0.5 &&
    scaledMax <= offsetCandidate + dur + 1.0 &&
    scaledMax > dur + 0.5
      ? offsetCandidate
      : 0;

  if (scaleFactor === 1 && subOffset === 0) return rawBeats;

  return rawBeats.map((b) => ({
    ...b,
    start: Number.isFinite(Number(b.start)) ? Number(b.start) * scaleFactor - subOffset : b.start,
    end: Number.isFinite(Number(b.end)) ? Number(b.end) * scaleFactor - subOffset : b.end,
    words: Array.isArray(b.words)
      ? b.words.map((w) => ({
          ...w,
          start: Number.isFinite(Number(w.start)) ? Number(w.start) * scaleFactor - subOffset : w.start,
          end: Number.isFinite(Number(w.end)) ? Number(w.end) * scaleFactor - subOffset : w.end,
        }))
      : b.words,
  }));
}

function optimizeWordsToAcousticEnvelope(
  words: Array<{
    word: string;
    relStart: number;
    relEnd: number;
    beatGroup: number;
    emphasisLower?: string;
  }>,
  envelope: AcousticEnvelope | undefined,
  dur: number
) {
  if (!envelope || !envelope.hasClearPauses || envelope.rmsDbs.length < 25 || words.length === 0) {
    return words;
  }
  const { rmsDbs, threshDb, vocalOnsets } = envelope;
  const frameCount = rmsDbs.length;

  // Normalized per-10ms frame speech activity score [-0.6 .. +1.0]
  const frameScores = rmsDbs.map((db) => clamp((db - (threshDb - 3)) / 10, -0.6, 1.0));

  const scoreShift = (delta: number): number => {
    let scoreSum = 0;
    let totalFrames = 0;
    let onsetHits = 0;
    for (const w of words) {
      const s = clamp(w.relStart + delta, 0, dur);
      const e = clamp(w.relEnd + delta, 0, dur);
      if (e - s < 0.03) {
        scoreSum -= 0.4;
        totalFrames += 1;
        continue;
      }
      const fStart = clamp(Math.floor(s * 100), 0, frameCount - 1);
      const fEnd = clamp(Math.ceil(e * 100), fStart + 1, frameCount);
      for (let f = fStart; f < fEnd; f++) {
        scoreSum += frameScores[f];
        totalFrames++;
      }
      if (vocalOnsets.some((on) => Math.abs(on - s) <= 0.05)) {
        onsetHits++;
      }
    }
    if (totalFrames === 0) return -1;
    return scoreSum / totalFrames + 0.08 * (onsetHits / words.length) - 0.035 * Math.abs(delta);
  };

  const zeroScore = scoreShift(0);
  let bestDelta = 0;
  let bestScore = zeroScore;
  for (let d = -0.9; d <= 0.901; d += 0.02) {
    const sc = scoreShift(d);
    if (sc > bestScore) {
      bestScore = sc;
      bestDelta = d;
    }
  }

  if (Math.abs(bestDelta) >= 0.06 && bestScore > zeroScore + 0.05) {
    return words.map((w) => {
      const ns = clamp(w.relStart + bestDelta, 0, Math.max(0, dur - 0.05));
      const ne = clamp(w.relEnd + bestDelta, ns + 0.05, dur);
      return {
        ...w,
        relStart: Number(ns.toFixed(3)),
        relEnd: Number(ne.toFixed(3)),
      };
    });
  }
  return words;
}

function normalizeAlignedBeats(
  rawBeatsInput: Array<{
    start?: number;
    end?: number;
    text?: string;
    emphasisWord?: string;
    words?: Array<{ word?: string; start?: number; end?: number }>;
  }>,
  speechWindows: Array<{ start: number; end: number }>,
  vocalOnsets: number[],
  clipStartTime: number,
  dur: number,
  envelope?: AcousticEnvelope
): CaptionBeat[] {
  const rawBeats = detectAndRemoveTimestampOffset(rawBeatsInput, clipStartTime, dur);
  const canSnapSilence = envelope ? envelope.hasClearPauses : speechWindows.length > 1;

  const rawWordsFlat: Array<{
    word: string;
    relStart: number;
    relEnd: number;
    beatGroup: number;
    emphasisLower?: string;
  }> = [];
  let parseCursor = 0;

  for (let bIdx = 0; bIdx < rawBeats.length; bIdx++) {
    const b = rawBeats[bIdx];
    const textStr = String(b.text || "").trim();
    const rawTextTokens = textStr.split(/\s+/).filter(Boolean);
    const rawWords = Array.isArray(b.words)
      ? b.words
          .map((w) => ({
            word: String(w.word || "").trim(),
            start: Number(w.start),
            end: Number(w.end),
          }))
          .filter((w) => w.word.length > 0 && Number.isFinite(w.start) && Number.isFinite(w.end))
      : [];

    if (rawWords.length === 0 && rawTextTokens.length === 0) continue;

    let wordEntries: Array<{ word: string; start: number; end: number }>;
    if (rawWords.length > 0) {
      if (rawWords.length === rawTextTokens.length && rawTextTokens.length > 0) {
        wordEntries = rawWords.map((rw, idx) => ({
          word: rawTextTokens[idx],
          start: rw.start,
          end: rw.end,
        }));
      } else {
        wordEntries = rawWords;
      }
    } else {
      const bRelStart = clamp(Number(b.start) || parseCursor, 0, Math.max(0, dur - 0.1));
      const bRelEnd = clamp(Number(b.end) || bRelStart + 1.0, bRelStart + 0.1, dur);
      const span = bRelEnd - bRelStart;
      const weights = rawTextTokens.map((w) => Math.max(2, w.replace(/[^a-z0-9]/gi, "").length) + 1.5);
      const totalWeight = Math.max(1, weights.reduce((s, v) => s + v, 0));
      let c = bRelStart;
      wordEntries = rawTextTokens.map((token, idx) => {
        const wDur = idx === rawTextTokens.length - 1 ? bRelEnd - c : (weights[idx] / totalWeight) * span;
        const wEnd = Math.min(dur, Math.max(c + 0.05, c + wDur));
        const item = { word: token, start: c, end: wEnd };
        c = wEnd;
        return item;
      });
    }

    const emphLower = b.emphasisWord ? String(b.emphasisWord).trim().toLowerCase() : undefined;
    for (const entry of wordEntries) {
      const s = clamp(entry.start, 0, Math.max(0, dur - 0.05));
      const e = clamp(entry.end, s + 0.05, dur);
      rawWordsFlat.push({
        word: entry.word,
        relStart: s,
        relEnd: e,
        beatGroup: bIdx,
        emphasisLower: emphLower,
      });
      parseCursor = Math.max(parseCursor, e);
    }
  }

  if (rawWordsFlat.length === 0) return [];

  // Optimize systematic offset against 10ms speech RMS energy when clear pauses exist
  const shiftedWords = optimizeWordsToAcousticEnvelope(rawWordsFlat, envelope, dur);

  const flatWords: typeof rawWordsFlat = [];
  let globalRelCursor = 0;

  for (let i = 0; i < shiftedWords.length; i++) {
    const entry = shiftedWords[i];
    let rawStart = clamp(entry.relStart, 0, Math.max(0, dur - 0.05));
    let rawEnd = clamp(entry.relEnd, rawStart + 0.05, dur);

    if (canSnapSilence) {
      rawStart = clamp(
        snapTimestampToSpeechWindow(rawStart, "start", speechWindows, vocalOnsets, 0.42),
        0,
        Math.max(0, dur - 0.05)
      );
      rawEnd = clamp(
        snapTimestampToSpeechWindow(rawEnd, "end", speechWindows, vocalOnsets, 0.28),
        rawStart + 0.05,
        dur
      );

      // Trim trailing word end if it stretches across a clear >= 0.28s silence gap
      if (hasLongSilenceBetween(rawStart, rawEnd, speechWindows, 0.28)) {
        const hostWin = speechWindows.find((w) => rawStart >= w.start - 0.05 && rawStart <= w.end + 0.05);
        if (hostWin && hostWin.end >= rawStart + 0.06) {
          rawEnd = Math.min(rawEnd, hostWin.end);
        }
      }
    }

    // Prevent a single overly-long previous word from dragging all subsequent words late
    if (rawStart < globalRelCursor && flatWords.length > 0) {
      const prevWord = flatWords[flatWords.length - 1];
      if (rawStart > prevWord.relStart + 0.05) {
        const splitPoint = clamp((prevWord.relEnd + rawStart) / 2, prevWord.relStart + 0.05, rawStart + 0.04);
        if (splitPoint < prevWord.relEnd) {
          prevWord.relEnd = Number(splitPoint.toFixed(3));
          globalRelCursor = prevWord.relEnd;
        }
      }
    }

    const relStart = Number(Math.max(globalRelCursor, rawStart).toFixed(3));
    const relEnd = Number(Math.min(dur, Math.max(relStart + 0.05, rawEnd)).toFixed(3));
    if (relEnd - relStart < 0.04) continue;

    flatWords.push({
      word: entry.word,
      relStart,
      relEnd,
      beatGroup: entry.beatGroup,
      emphasisLower: entry.emphasisLower,
    });
    globalRelCursor = relEnd;
  }

  if (flatWords.length === 0) return [];

  // Re-group words into beats, automatically splitting whenever beatGroup changes OR an acoustic pause >= 0.24s separates words
  const groups: Array<typeof flatWords> = [];
  let currentGroup: typeof flatWords = [flatWords[0]];
  for (let i = 1; i < flatWords.length; i++) {
    const prev = flatWords[i - 1];
    const curr = flatWords[i];
    const acousticPause =
      curr.relStart - prev.relEnd >= 0.26 ||
      (canSnapSilence && hasLongSilenceBetween(prev.relEnd, curr.relStart, speechWindows, 0.24));
    const beatCharLen =
      currentGroup.map((w) => w.word).join(" ").length + 1 + curr.word.length;

    if (
      curr.beatGroup !== prev.beatGroup ||
      acousticPause ||
      (currentGroup.length >= 4 && beatCharLen > 24)
    ) {
      groups.push(currentGroup);
      currentGroup = [curr];
    } else {
      currentGroup.push(curr);
    }
  }
  if (currentGroup.length > 0) groups.push(currentGroup);

  const baseId = Date.now();
  return groups.map((grp, idx) => {
    const words: CaptionWord[] = grp.map((g) => ({
      word: g.word,
      start: Number((clipStartTime + g.relStart).toFixed(3)),
      end: Number((clipStartTime + g.relEnd).toFixed(3)),
    }));
    const rawEmph = grp.find((g) => g.emphasisLower)?.emphasisLower;
    const matchedEmph = rawEmph
      ? grp.find((g) => {
          const cw = g.word.replace(/[^a-z0-9']/gi, "").toLowerCase();
          return cw === rawEmph || g.word.toLowerCase().includes(rawEmph);
        })?.word
      : undefined;

    return {
      id: `cap_${baseId}_${idx}`,
      start: words[0].start,
      end: words[words.length - 1].end,
      text: grp.map((g) => g.word).join(" "),
      emphasisWord: matchedEmph ? matchedEmph.replace(/[.,!?;:]+$/, "") : undefined,
      words,
    };
  });
}

type SubtitleLanguage = "auto" | "en" | "hinglish" | "hi" | "es";

function getSubtitleLanguageInstruction(language: SubtitleLanguage = "auto"): string {
  switch (language) {
    case "hinglish":
      return "Output all Hindi/Hinglish and English spoken words in clean Roman/Latin Hinglish script (e.g. 'BHAI YE KYA HUA', 'NO WAY BRO', 'DEKHO IDHAR') — never Devanagari.";
    case "en":
      return "Output clean English subtitles. Preserve spoken English verbatim, and naturally translate any non-English phrases into punchy English.";
    case "hi":
      return "Output clean Hindi subtitles in natural Devanagari script (preserving English gaming/slang terms cleanly when spoken).";
    case "es":
      return "Output clean Spanish subtitles matching the spoken dialogue accurately.";
    default:
      return "Preserve the exact spoken language(s) verbatim without translating.";
  }
}

async function alignSingleAudioSegmentWithGemini(opts: {
  ai: GoogleGenAI | null;
  audioPart: { inlineData: { mimeType: string; data: string } };
  segDur: number;
  segOffset?: number;
  clipStartTime?: number;
  speechWindows: Array<{ start: number; end: number }>;
  vocalOnsets: number[];
  contextHint?: string;
  language?: SubtitleLanguage;
}): Promise<
  Array<{
    start: number;
    end: number;
    text: string;
    emphasisWord?: string;
    words?: Array<{ word: string; start: number; end: number }>;
  }>
> {
  const {
    ai,
    audioPart,
    segDur,
    segOffset = 0,
    clipStartTime = 0,
    speechWindows,
    vocalOnsets,
    contextHint,
    language = "auto",
  } = opts;
  const langRule = getSubtitleLanguageInstruction(language);

  // Pass 1: Dedicated verbatim speech transcription via task-specific audio_transcription router
  let verbatimTranscript = "";
  try {
    const asrRes = await runTaskWithFallback({
      task: "audio_transcription",
      asrHint: contextHint || undefined,
      asrLanguage: language,
      requirements: {
        requiresAudioTranscription: true,
      },
      contents: {
        parts: [
          audioPart,
          {
            text: `Listen carefully to this ${segDur.toFixed(2)}s audio clip and transcribe EVERY spoken word verbatim in exact chronological order. Output plain text ONLY (no timestamps, no commentary). Never invent words, paraphrase, or skip words. If there is NO spoken dialogue (only silence, noise, or instrumental music), reply with exactly: NO_SPEECH. ${langRule}${contextHint ? ` Topic context: "${contextHint}".` : ""}`,
          },
        ],
      },
    });
    verbatimTranscript = (asrRes.text ?? "").trim();
  } catch {
    // Proceed to direct audio alignment pass below
  }

  if (verbatimTranscript.toUpperCase() === "NO_SPEECH" || verbatimTranscript === "[NO_SPEECH]") {
    return [];
  }

  const windowsSummary = speechWindows
    .map((w, i) => {
      const next = speechWindows[i + 1];
      const gap = next ? next.start - w.end : 0;
      return `[${w.start.toFixed(2)}s-${w.end.toFixed(2)}s]${gap >= 0.12 ? ` (pause ${gap.toFixed(2)}s)` : ""}`;
    })
    .join(" ");

  const onsetSample = vocalOnsets.slice(0, 90).map((t) => `${t.toFixed(2)}s`).join(", ");

  const firstSpeechStart = speechWindows[0]?.start ?? 0;

  const parts: Array<{ text: string } | { inlineData: { mimeType: string; data: string } }> = [
    audioPart,
    {
      text: `Perform word-level speech alignment and kinetic caption segmentation for this ${segDur.toFixed(2)}s speech recording.
Measured waveform acoustic bursts (relative to 0.00s): ${windowsSummary}.
${onsetSample ? `Measured sharpest vocal energy onsets: [${onsetSample}].` : ""}
${verbatimTranscript ? `Verbatim ASR Transcript (GROUND TRUTH wording — align EVERY word in exact order): "${verbatimTranscript}"` : ""}
${contextHint ? `Context hint: "${contextHint}"` : ""}
Language & Script Rule: ${langRule}

Strict Accuracy Rules:
1. ${verbatimTranscript ? "Use the exact spoken words from Verbatim ASR Transcript in chronological order without replacing, summarizing, skipping, or hallucinating extra words." : "Reproduce the spoken words verbatim in chronological order without skipping words, paraphrasing, or hallucinating unspoken text."} Preserve high-energy shout punctuation like "!!!" when the speaker screams/exclaims loudly.
2. Break speech into natural, scannable 2 to 4 word beats (max ~24 characters per beat). Break cleanly after punctuation and ALWAYS start a new beat after any pause >= 0.22s.
3. For EVERY word in each beat, output exact { word, start, end } in seconds RELATIVE TO 0.00s (strictly within [${firstSpeechStart.toFixed(2)}, ${segDur.toFixed(2)}]). NEVER invent spoken words during initial silence before ${firstSpeechStart.toFixed(2)}s.
4. Lock each phrase and word start tightly to its true vocal onset and acoustic burst boundary from Measured waveform acoustic bursts above — NEVER drift progressively early or late or space words uniformly.
5. Keep words chronological (word[i+1].start >= word[i].end), with beat start = first word start and beat end = last word end.
6. Pick 1 high-impact emphasisWord from each beat when natural.`,
    },
  ];

  const captionSchema = {
    type: Type.ARRAY,
    items: {
      type: Type.OBJECT,
      properties: {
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
      required: ["start", "end", "text", "words"],
    },
  };

  let response;
  try {
    response = await generateWithFallback(ai, {
      task: "caption_generation",
      requirements: { requiresAudioInput: true, requiresJson: true },
      contents: { parts },
      config: {
        thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
        responseMimeType: "application/json",
        responseSchema: captionSchema,
      },
    });
  } catch (err) {
    if (verbatimTranscript && speechWindows.length > 0) {
      // Distribute verified verbatim ASR words proportionally across real detected 10ms speech bursts
      const words = verbatimTranscript.split(/\s+/).filter(Boolean);
      const totalSpeechDur = Math.max(
        0.2,
        speechWindows.reduce((acc, w) => acc + Math.max(0.05, w.end - w.start), 0)
      );
      const weights = words.map((w) => Math.max(2, w.replace(/[^a-z0-9]/gi, "").length) + 1.5);
      const totalWeight = Math.max(1, weights.reduce((a, b) => a + b, 0));

      const mappedWords: Array<{ word: string; start: number; end: number }> = [];
      let speechPos = 0;
      const mapSpeechOffsetToTime = (offset: number): number => {
        let acc = 0;
        for (const w of speechWindows) {
          const wDur = Math.max(0.05, w.end - w.start);
          if (offset <= acc + wDur) {
            return Number((w.start + (offset - acc)).toFixed(3));
          }
          acc += wDur;
        }
        return speechWindows[speechWindows.length - 1].end;
      };

      for (let i = 0; i < words.length; i++) {
        const wSpan = (weights[i] / totalWeight) * totalSpeechDur;
        const tStart = snapTimestampToSpeechWindow(
          mapSpeechOffsetToTime(speechPos),
          "start",
          speechWindows,
          vocalOnsets,
          0.08
        );
        speechPos = Math.min(totalSpeechDur, speechPos + wSpan);
        const tEnd = Math.max(tStart + 0.05, mapSpeechOffsetToTime(speechPos));
        mappedWords.push({ word: words[i], start: tStart, end: tEnd });
      }

      const fallbackBeats: Array<{
        start: number;
        end: number;
        text: string;
        words: Array<{ word: string; start: number; end: number }>;
      }> = [];
      for (let i = 0; i < mappedWords.length; i += 3) {
        const chunk = mappedWords.slice(i, i + 3);
        fallbackBeats.push({
          start: chunk[0].start,
          end: chunk[chunk.length - 1].end,
          text: chunk.map((c) => c.word).join(" "),
          words: chunk,
        });
      }
      return fallbackBeats;
    }
    throw err;
  }

  const rawParsed = JSON.parse((response.text ?? "[]").trim()) as Array<{
    start: number;
    end: number;
    text: string;
    emphasisWord?: string;
    words?: Array<{ word: string; start: number; end: number }>;
  }>;

  // Recover cleanly if AI emitted clip-absolute or video-absolute timestamps instead of segment-relative [0..segDur]
  const afterClipShift = detectAndRemoveTimestampOffset(rawParsed, clipStartTime + segOffset, segDur);
  return detectAndRemoveTimestampOffset(afterClipShift, segOffset, segDur) as typeof rawParsed;
}

function buildSilenceAlignedChunks(
  speechWindows: Array<{ start: number; end: number }>,
  totalDur: number,
  targetChunkSec = 12
): Array<{ start: number; end: number }> {
  const maxChunk = targetChunkSec + 4;
  if (totalDur <= maxChunk) return [{ start: 0, end: totalDur }];
  const chunks: Array<{ start: number; end: number }> = [];
  let cursor = 0;

  while (cursor < totalDur - 0.8) {
    const remaining = totalDur - cursor;
    if (remaining <= maxChunk) {
      chunks.push({ start: cursor, end: totalDur });
      break;
    }

    const idealEnd = cursor + targetChunkSec;
    let bestSplit = idealEnd;
    let bestDist = Infinity;

    for (let i = 0; i < speechWindows.length - 1; i++) {
      const gapStart = speechWindows[i].end;
      const gapEnd = speechWindows[i + 1].start;
      const gapMid = (gapStart + gapEnd) / 2;
      if (gapMid >= cursor + Math.max(5, targetChunkSec * 0.5) && gapMid <= cursor + maxChunk) {
        const score = Math.abs(gapMid - idealEnd) - Math.min(0.5, (gapEnd - gapStart) * 0.6) * 5;
        if (score < bestDist) {
          bestDist = score;
          bestSplit = gapMid;
        }
      }
    }

    bestSplit = Number(
      clamp(bestSplit, cursor + Math.max(5, targetChunkSec * 0.45), Math.min(totalDur - 2.5, cursor + maxChunk)).toFixed(3)
    );
    chunks.push({ start: cursor, end: bestSplit });
    cursor = bestSplit;
  }

  return chunks;
}

async function generateClipCaptionsWithGemini(
  project: ProjectInternal,
  startTime: number,
  endTime: number,
  contextHint?: string,
  language: SubtitleLanguage = "auto"
): Promise<CaptionBeat[]> {
  const ai = getAiClientOrNull();
  const projWorkDir = path.join(WORK_DIR, project.id);
  fs.mkdirSync(projWorkDir, { recursive: true });
  const dur = Math.max(1, endTime - startTime);
  const useWav = dur <= 240;
  const uid = `${Date.now()}_${crypto.randomBytes(3).toString("hex")}`;
  const clipAudioPath = path.join(projWorkDir, `slice_${uid}.${useWav ? "wav" : "mp3"}`);
  const cleanAudioPath = path.join(projWorkDir, `slice_clean_${uid}.wav`);

  try {
    if (!project.hasAudio) {
      const thumbPath = path.join(projWorkDir, `slice_frame_${uid}.jpg`);
      await generateClipThumbnail(project.filePath, thumbPath, startTime + dur * 0.5);
      if (!fs.existsSync(thumbPath)) return [];
      const langRule = getSubtitleLanguageInstruction(language);
      const visualResp = await generateWithFallback(ai, {
        task: "caption_generation",
        requirements: { requiresVision: true, requiresAudioInput: false, requiresJson: true },
        contents: {
          parts: [
            { inlineData: { mimeType: "image/jpeg", data: fs.readFileSync(thumbPath).toString("base64") } },
            {
              text: `This ${dur.toFixed(1)}s video clip has no audio track. Create concise punchy visual caption beats across [0, ${dur.toFixed(1)}]. ${langRule}`,
            },
          ],
        },
        config: {
          thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
          responseMimeType: "application/json",
          responseSchema: {
            type: Type.ARRAY,
            items: {
              type: Type.OBJECT,
              properties: {
                start: { type: Type.NUMBER },
                end: { type: Type.NUMBER },
                text: { type: Type.STRING },
                emphasisWord: { type: Type.STRING },
              },
              required: ["start", "end", "text"],
            },
          },
        },
      });
      try {
        if (fs.existsSync(thumbPath)) fs.unlinkSync(thumbPath);
      } catch {
        // ignore
      }
      const parsed = JSON.parse((visualResp.text ?? "[]").trim());
      return Array.isArray(parsed)
        ? normalizeAlignedBeats(parsed, [{ start: 0, end: dur }], [], startTime, dur)
        : [];
    }

    // 1. Extract sample-accurate 16kHz mono audio matching renderClipExport's exact two-stage seek & PTS alignment
    const fastSeek = Math.max(0, startTime - 2);
    const fineSeek = startTime - fastSeek;
    const audioExtractArgs: string[] = [
      "-y",
      "-ss",
      fastSeek.toFixed(3),
      "-i",
      project.filePath,
      "-vn",
      "-af",
      `atrim=start=${fineSeek.toFixed(3)}:duration=${dur.toFixed(3)},asetpts=PTS-STARTPTS`,
      "-ac",
      "1",
      "-ar",
      "16000",
      ...(useWav ? ["-c:a", "pcm_s16le"] : ["-c:a", "libmp3lame", "-b:a", "48k"]),
      clipAudioPath,
    ];
    await execFileAsync(FFMPEG_BIN, audioExtractArgs);

    if (!fs.existsSync(clipAudioPath) || fs.statSync(clipAudioPath).size === 0) {
      return [];
    }

    // 2. Analyze true acoustic envelope on raw WAV (10ms RMS + noise-calibrated speech bursts + vocal onsets)
    const envelope = await analyzeWavSpeechEnvelope(clipAudioPath, dur);

    // 3. Produce a speech-enhanced copy (high-pass + dynamic normalization, zero latency shift) for clearer ASR listening
    let asrWavPath = clipAudioPath;
    if (useWav) {
      try {
        await execFileAsync(FFMPEG_BIN, [
          "-y",
          "-i",
          clipAudioPath,
          "-af",
          "highpass=f=85,dynaudnorm=f=120:g=13",
          "-c:a",
          "pcm_s16le",
          cleanAudioPath,
        ]);
        if (fs.existsSync(cleanAudioPath) && fs.statSync(cleanAudioPath).size > 44) {
          asrWavPath = cleanAudioPath;
        }
      } catch {
        asrWavPath = clipAudioPath;
      }
    }

    // 4. Segment into silence-aligned ~12s chunks so word timestamps stay rock-solid end-to-end
    const rawAsrBuf = fs.readFileSync(asrWavPath);
    const wavChunkInfo = useWav ? findWavDataChunk(rawAsrBuf) : null;
    const chunks = useWav && wavChunkInfo ? buildSilenceAlignedChunks(envelope.speechWindows, dur, 12) : [{ start: 0, end: dur }];

    const allAlignedBeats: Array<{
      start: number;
      end: number;
      text: string;
      emphasisWord?: string;
      words?: Array<{ word: string; start: number; end: number }>;
    }> = [];

    if (chunks.length > 1 && wavChunkInfo) {
      const bytesPerSec = wavChunkInfo.sampleRate * 2;
      const chunkResults = new Array<typeof allAlignedBeats>(chunks.length);
      const concurrency = 2;
      for (let i = 0; i < chunks.length; i += concurrency) {
        const batch = chunks.slice(i, i + concurrency);
        await Promise.all(
          batch.map(async (seg, bOffset) => {
            const idx = i + bOffset;
            const segDur = Math.max(0.5, seg.end - seg.start);
            const startByte = Math.floor(seg.start * bytesPerSec) & ~1;
            const endByte = Math.min(wavChunkInfo.dataSize, Math.ceil(seg.end * bytesPerSec) & ~1);
            const pcmSlice = rawAsrBuf.subarray(wavChunkInfo.dataOffset + startByte, wavChunkInfo.dataOffset + endByte);
            const segWav = buildWavFromPcm(pcmSlice, wavChunkInfo.sampleRate);

            const segWindows = envelope.speechWindows
              .filter((w) => w.end > seg.start && w.start < seg.end)
              .map((w) => ({
                start: Number(Math.max(0, w.start - seg.start).toFixed(3)),
                end: Number(Math.min(segDur, w.end - seg.start).toFixed(3)),
              }));
            const segOnsets = envelope.vocalOnsets
              .filter((t) => t >= seg.start && t <= seg.end)
              .map((t) => Number((t - seg.start).toFixed(3)));

            const segBeats = await alignSingleAudioSegmentWithGemini({
              ai,
              audioPart: { inlineData: { mimeType: "audio/wav", data: segWav.toString("base64") } },
              segDur,
              segOffset: seg.start,
              clipStartTime: startTime,
              speechWindows: segWindows.length > 0 ? segWindows : [{ start: 0, end: segDur }],
              vocalOnsets: segOnsets,
              contextHint,
              language,
            });

            chunkResults[idx] = segBeats.map((sb) => ({
              ...sb,
              start: Number(sb.start || 0) + seg.start,
              end: Number(sb.end || 0) + seg.start,
              words: Array.isArray(sb.words)
                ? sb.words.map((w) => ({
                    ...w,
                    start: Number(w.start || 0) + seg.start,
                    end: Number(w.end || 0) + seg.start,
                  }))
                : undefined,
            }));
          })
        );
      }
      for (const cr of chunkResults) {
        if (cr) allAlignedBeats.push(...cr);
      }
    } else {
      const segBeats = await alignSingleAudioSegmentWithGemini({
        ai,
        audioPart: {
          inlineData: {
            mimeType: useWav ? "audio/wav" : "audio/mp3",
            data: rawAsrBuf.toString("base64"),
          },
        },
        segDur: dur,
        segOffset: 0,
        clipStartTime: startTime,
        speechWindows: envelope.speechWindows,
        vocalOnsets: envelope.vocalOnsets,
        contextHint,
        language,
      });
      allAlignedBeats.push(...segBeats);
    }

    return normalizeAlignedBeats(
      allAlignedBeats,
      envelope.speechWindows,
      envelope.vocalOnsets,
      startTime,
      dur,
      envelope
    );
  } finally {
    for (const p of [clipAudioPath, cleanAudioPath]) {
      try {
        if (fs.existsSync(p)) fs.unlinkSync(p);
      } catch {
        // ignore
      }
    }
  }
}

async function generateOnScreenTextForClip(
  project: ProjectInternal,
  params: {
    startTime: number;
    endTime: number;
    mode: "hook" | "callouts" | "full";
    customPrompt?: string;
    title?: string;
    hook?: string;
    captions?: CaptionBeat[];
  }
): Promise<OnScreenTextItem[]> {
  const startTime = clamp(Number(params.startTime) || 0, 0, project.duration);
  const endTime = clamp(
    Number(params.endTime) || project.duration,
    startTime + 1,
    project.duration
  );
  const dur = Math.max(1, endTime - startTime);
  const mode = params.mode || "hook";
  const customPrompt = String(params.customPrompt || "").trim();
  const title = String(params.title || "").trim();
  const hook = String(params.hook || "").trim();
  const captions = Array.isArray(params.captions) ? params.captions : [];

  const transcriptSnippet = captions
    .map((c) => `[${Math.max(0, c.start - startTime).toFixed(1)}s] ${c.text}`)
    .join(" ");

  const ai = getAiClientOrNull();
  const modeInstruction =
    mode === "hook"
      ? `Create 1 high-retention opening hook overlay (3 to 7 words max) shown during the first 4.5 seconds (start: 0.0, end: ${Math.min(
          dur,
          4.5
        ).toFixed(1)}).`
      : mode === "full"
      ? `Create 1 punchy persistent headline (3 to 7 words max) displayed across the entire clip (start: 0.0, end: ${dur.toFixed(
          1
        )}).`
      : `Create 2 to 3 timed on-screen callout overlays (3 to 6 words each) summarizing key shifts/takeaways across [0.0, ${dur.toFixed(
          1
        )}].`;

  const promptBody = `You are a short-form viral video editor writing bold on-screen text overlays (NOT spoken subtitles — visual hook headlines and callouts placed near the top of a short).
Clip Title: "${title}"
Clip Hook: "${hook}"
Clip Duration: ${dur.toFixed(2)}s
Spoken Captions: ${transcriptSnippet || "No spoken captions; base on clip title and hook."}
${customPrompt ? `Creator Direction: "${customPrompt}"` : ""}

Task: ${modeInstruction}
Rules:
- Keep every overlay crisp, scannable, and 3 to 7 words max.
- Return start and end timestamps RELATIVE TO 0.0 seconds (within 0.0 to ${dur.toFixed(2)}).`;

  const responseSchema = {
    type: Type.ARRAY,
    items: {
      type: Type.OBJECT,
      properties: {
        text: { type: Type.STRING },
        start: { type: Type.NUMBER },
        end: { type: Type.NUMBER },
      },
      required: ["text", "start", "end"],
    },
  };

  const response = await generateWithFallback(ai, {
    task: "text_generation",
    contents: promptBody,
    config: {
      thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
      responseMimeType: "application/json",
      responseSchema,
    },
  });

  const items = JSON.parse((response.text ?? "[]").trim()) as Array<{
    text: string;
    start: number;
    end: number;
  }>;

  return items
    .map((item, idx) => {
      const relS = clamp(Number(item.start) || 0, 0, dur - 0.5);
      const relE = clamp(Number(item.end) || dur, relS + 0.5, dur);
      return {
        id: `ost_${Date.now()}_${idx}`,
        text: String(item.text || "").trim(),
        start: Number((startTime + relS).toFixed(2)),
        end: Number((startTime + relE).toFixed(2)),
      };
    })
    .filter((i) => i.text.length > 0);
}

async function generateAutoSfxForClip(
  project: ProjectInternal,
  params: {
    startTime: number;
    endTime: number;
    title?: string;
    hook?: string;
    endingEffect?: string;
    beatPulse?: boolean;
    impactShake?: boolean;
    intensity?: SfxIntensity;
    videoMode?: "standard" | "streamer";
    captions?: CaptionBeat[];
  }
): Promise<SfxCue[]> {
  const startTime = clamp(Number(params.startTime) || 0, 0, Math.max(0, project.duration - 1));
  const endTime = clamp(
    Number(params.endTime) || project.duration,
    startTime + 1,
    project.duration
  );
  const dur = Number((endTime - startTime).toFixed(2));
  const title = String(params.title || "Clip");
  const hook = String(params.hook || "");
  const endingEffect = String(params.endingEffect || "none");
  const beatPulse = Boolean(params.beatPulse);
  const impactShake = Boolean(params.impactShake);
  const videoMode = params.videoMode || project.videoMode || "standard";
  const intensity: SfxIntensity =
    params.intensity === "subtle" || params.intensity === "hype"
      ? params.intensity
      : "balanced";
  const captions = Array.isArray(params.captions) ? params.captions : [];

  const maxCues =
    intensity === "subtle"
      ? Math.max(1, Math.min(3, Math.round(dur / 9)))
      : intensity === "hype"
      ? Math.max(3, Math.min(8, Math.round(dur / 3.2)))
      : Math.max(2, Math.min(6, Math.round(dur / 4.8)));

  const projWorkDir = path.join(WORK_DIR, project.id);
  fs.mkdirSync(projWorkDir, { recursive: true });
  const uid = `${Date.now()}_${crypto.randomBytes(3).toString("hex")}`;
  const sliceAudioPath = path.join(projWorkDir, `sfx_probe_${uid}.wav`);
  const cleanVoicePath = path.join(projWorkDir, `sfx_voice_${uid}.wav`);

  try {
    let audioPart: { inlineData: { mimeType: string; data: string } } | null = null;
    let peakTimesSummary = "";
    let pauseGapsSummary = "";
    let speechWindowsSummary = "";

    if (project.hasAudio && dur <= 120) {
      const sfxAudioArgs: string[] =
        startTime <= 480
          ? [
              "-y",
              "-i",
              project.filePath,
              "-ss",
              startTime.toFixed(3),
              "-t",
              dur.toFixed(3),
              "-vn",
              "-ac",
              "1",
              "-ar",
              "16000",
              "-c:a",
              "pcm_s16le",
              sliceAudioPath,
            ]
          : [
              "-y",
              "-ss",
              startTime.toFixed(3),
              "-accurate_seek",
              "-i",
              project.filePath,
              "-t",
              dur.toFixed(3),
              "-vn",
              "-ac",
              "1",
              "-ar",
              "16000",
              "-c:a",
              "pcm_s16le",
              sliceAudioPath,
            ];
      await execFileAsync(FFMPEG_BIN, sfxAudioArgs).catch(() => undefined);

      if (fs.existsSync(sliceAudioPath) && fs.statSync(sliceAudioPath).size > 44) {
        const env = await analyzeWavSpeechEnvelope(sliceAudioPath, dur);
        peakTimesSummary = env.vocalOnsets
          .slice(0, 35)
          .map((t) => `${t.toFixed(2)}s`)
          .join(", ");

        speechWindowsSummary = env.speechWindows
          .slice(0, 24)
          .map((w) => `${w.start.toFixed(2)}s-${w.end.toFixed(2)}s`)
          .join(", ");

        const pauseGaps: string[] = [];
        for (let i = 1; i < env.speechWindows.length; i++) {
          const prevEnd = env.speechWindows[i - 1].end;
          const curStart = env.speechWindows[i].start;
          const gap = curStart - prevEnd;
          if (gap >= 0.2) {
            pauseGaps.push(`${prevEnd.toFixed(2)}s-${curStart.toFixed(2)}s (${gap.toFixed(2)}s pause)`);
          }
        }
        pauseGapsSummary = pauseGaps.slice(0, 16).join(", ");

        // Speech-enhanced clarity pass so Gemini hears voiceover tone, emotion, sarcasm & words cleanly
        let audioFileForAi = sliceAudioPath;
        try {
          await execFileAsync(FFMPEG_BIN, [
            "-y",
            "-i",
            sliceAudioPath,
            "-af",
            "highpass=f=85,dynaudnorm=f=120:g=13",
            "-c:a",
            "pcm_s16le",
            cleanVoicePath,
          ]);
          if (fs.existsSync(cleanVoicePath) && fs.statSync(cleanVoicePath).size > 44) {
            audioFileForAi = cleanVoicePath;
          }
        } catch {
          audioFileForAi = sliceAudioPath;
        }

        const audioBytes = fs.readFileSync(audioFileForAi);
        if (audioBytes.length <= 6 * 1024 * 1024) {
          audioPart = {
            inlineData: { mimeType: "audio/wav", data: audioBytes.toString("base64") },
          };
        }
      }
    }

    let captionTimeline = captions
      .slice(0, 40)
      .map((c) => {
        const relS = Math.max(0, Number(c.start || 0) - startTime);
        const relE = Math.max(relS + 0.1, Number(c.end || 0) - startTime);
        const wordHints = Array.isArray(c.words) && c.words.length > 0
          ? ` | words: ${c.words
              .slice(0, 8)
              .map((w) => `${Math.max(0, Number(w.start || 0) - startTime).toFixed(2)}s:"${w.word}"`)
              .join(" ")}`
          : "";
        return `[${relS.toFixed(2)}s-${relE.toFixed(2)}s] "${c.text}"${
          c.emphasisWord ? ` (emphasis: ${c.emphasisWord})` : ""
        }${wordHints}`;
      })
      .join("\n");

    if (!captionTimeline && Array.isArray(project.transcript) && project.transcript.length > 0) {
      captionTimeline = project.transcript
        .filter((t) => t.end > startTime && t.start < endTime)
        .slice(0, 20)
        .map((t) => {
          const relS = Math.max(0, t.start - startTime);
          const relE = Math.min(dur, Math.max(relS + 0.2, t.end - startTime));
          return `[${relS.toFixed(2)}s-${relE.toFixed(2)}s] "${t.text}"`;
        })
        .join("\n");
    }

    const catalogList = SFX_CATALOG_SERVER.map(
      (s) => `- "${s.id}": ${s.label} — ${s.vibe}`
    ).join("\n");

    const promptText = `You are a master short-form audio designer & viral editor (${
      videoMode === "streamer"
        ? "Streamer / Gaming Reaction style"
        : "Voiceover Storytelling / Reels style"
    }) analyzing the ACTUAL voiceover audio track of a ${dur.toFixed(2)}s clip to place perfectly timed sound effects (SFX).

Clip Title: "${title}"
Hook: "${hook}"
Intensity: ${intensity} (place between 1 and ${maxCues} SFX cues total; keep >= 1.3s spacing so effects never muddy dialogue).
Active Visual FX: endingEffect=${endingEffect}, beatPulse=${beatPulse}, impactShake=${impactShake}.
${speechWindowsSummary ? `Voiceover Speech Bursts: [${speechWindowsSummary}]` : ""}
${pauseGapsSummary ? `Voiceover Breath / Punchline Pauses (prime spots to drop reactive SFX!): [${pauseGapsSummary}]` : ""}
${peakTimesSummary ? `Vocal Emphasis / Transient Onsets: [${peakTimesSummary}]` : ""}
Voiceover Transcript & Word Timing (relative 0.00s to ${dur.toFixed(2)}s):
${
  captionTimeline ||
  "(Listen directly to the attached voiceover WAV audio to catch every spoken punchline, tone shift, gasp, mistake, flex, and reaction.)"
}

Available SFX Library (use ONLY these exact sfxId strings):
${catalogList}

Voiceover-Synced Placement Rules:
1. Listen carefully to the attached voiceover audio: analyze the speaker's vocal tone, sarcasm, surprise, bold claims, numbers/stats, complaints, confident flexes, sudden laughs, and punchlines.
2. Snap each SFX timestamp cleanly to either:
   - the EXACT word/vocal onset where a bold claim, shock reveal, mistake, or flex lands, OR
   - right inside a post-punchline breath/pause gap so the SFX lands cleanly without drowning out spoken words.
3. Choose the SFX whose emotional meaning matches what the voiceover actually says/feels (e.g., shocking stat/reveal -> "shocked" or "metal-gear-alert"; deadpan disappointment/mistake -> "bruh" or "spongebob-fail"; confident flex/smart rule -> "rizz"; caught-out moment/freeze -> "camera-flash"; rage/panic -> "faaah"; goofy reaction -> "anime-ahh" or "dry-fart"; crash/hard impact -> "bone-crack" or "lego-die").
4. Output time in seconds RELATIVE TO 0.00s (strictly within [0.05, ${Math.max(
      0.2,
      dur - 0.15
    ).toFixed(2)}]).
5. ${
      endingEffect !== "none" && dur >= 2.2
        ? `Because endingEffect="${endingEffect}" freezes the final 1.8s (around ${(
            dur - 1.8
          ).toFixed(2)}s), place a fitting freeze/ending SFX right at ${(
            dur - 1.8
          ).toFixed(2)}s.`
        : "Keep volume balanced (0.58-0.78 when overlapping spoken words, 0.85-1.02 during pauses/reveals) so the voiceover stays crisp and intelligible."
    }
6. Provide a short, specific "reason" (3-8 words) quoting or describing the voiceover moment that triggered this SFX.`;

    const ai = getAiClientOrNull();
    const sfxSchema = {
      type: Type.ARRAY,
      items: {
        type: Type.OBJECT,
        properties: {
          sfxId: { type: Type.STRING },
          time: { type: Type.NUMBER },
          volume: { type: Type.NUMBER },
          reason: { type: Type.STRING },
        },
        required: ["sfxId", "time", "volume", "reason"],
      },
    };
    const parts: Array<{ text: string } | { inlineData: { mimeType: string; data: string } }> = [];
    if (audioPart) parts.push(audioPart);
    parts.push({ text: promptText });

    let response;
    try {
      response = await generateWithFallback(ai, {
        task: "editing_decisions",
        requirements: {
          requiresAudioInput: Boolean(audioPart),
          requiresJson: true,
        },
        contents: { parts },
        config: {
          thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
          responseMimeType: "application/json",
          responseSchema: sfxSchema,
        },
      });
    } catch (audioErr) {
      if (audioPart && (captionTimeline || speechWindowsSummary || pauseGapsSummary)) {
        response = await generateWithFallback(ai, {
          task: "editing_decisions",
          requirements: {
            requiresAudioInput: false,
            requiresJson: true,
          },
          contents: promptText,
          config: {
            thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
            responseMimeType: "application/json",
            responseSchema: sfxSchema,
          },
        });
      } else {
        throw audioErr;
      }
    }

    const validIds = new Set<string>(SFX_CATALOG_SERVER.map((s) => s.id));
    const rawList = JSON.parse((response.text ?? "[]").trim()) as Array<{
      sfxId?: string;
      time?: number;
      volume?: number;
      reason?: string;
    }>;

    const minGap = intensity === "hype" ? 1.1 : 1.4;
    const sortedRaw = (Array.isArray(rawList) ? rawList : [])
      .filter((item) => item && typeof item.sfxId === "string" && validIds.has(item.sfxId))
      .map((item) => ({
        sfxId: item.sfxId as SfxId,
        relTime: clamp(Number(item.time) || 0, 0.05, Math.max(0.15, dur - 0.15)),
        volume: clamp(Number(item.volume) || 0.82, 0.3, 1.25),
        reason: String(item.reason || "").trim().slice(0, 80),
      }))
      .sort((a, b) => a.relTime - b.relTime);

    const sfxCues: SfxCue[] = [];
    for (const item of sortedRaw) {
      if (sfxCues.length >= maxCues) break;
      const absTime = Number((startTime + item.relTime).toFixed(2));
      if (sfxCues.some((prev) => Math.abs(prev.time - absTime) < minGap)) continue;
      sfxCues.push({
        id: `sfx_${Date.now().toString(36)}_${sfxCues.length}`,
        sfxId: item.sfxId,
        time: absTime,
        volume: Number(item.volume.toFixed(2)),
        reason: item.reason || undefined,
      });
    }
    return sfxCues;
  } finally {
    for (const p of [sliceAudioPath, cleanVoicePath]) {
      try {
        if (fs.existsSync(p)) fs.unlinkSync(p);
      } catch {
        // ignore
      }
    }
  }
}

const storage = multer.diskStorage({
  destination: (_req, _file, cb) => cb(null, UPLOAD_DIR),
  filename: (_req, file, cb) => {
    const ext = path.extname(file.originalname || ".mp4") || ".mp4";
    cb(null, `${Date.now()}_${crypto.randomBytes(5).toString("hex")}${ext}`);
  },
});

const upload = multer({
  storage,
  limits: {
    fileSize: 1024 * 1024 * 1024, // 1GB
  },
  fileFilter: (_req, file, cb) => {
    const allowedExt = /\.(mp4|mov|webm|mkv|m4v|avi)$/i;
    if (file.mimetype.startsWith("video/") || allowedExt.test(file.originalname)) {
      cb(null, true);
    } else {
      cb(new Error("Please upload a valid video file (MP4, MOV, WebM, MKV)."));
    }
  },
});

async function startServer() {
  await ensureFfmpegBinary();
  const app = express();

  app.set("trust proxy", true);

  app.use("/api", (req, res, next) => {
    const reqOrigin = typeof req.headers.origin === "string" ? req.headers.origin : "";
    const hostHeader = String(req.headers["x-forwarded-host"] || req.headers.host || "").trim();
    let originAllowed = false;
    if (reqOrigin) {
      try {
        const parsedOrigin = new URL(reqOrigin);
        if (hostHeader && parsedOrigin.host === hostHeader) {
          originAllowed = true;
        } else if (process.env.VITE_API_URL) {
          const cfgOrigin = new URL(process.env.VITE_API_URL).origin;
          if (parsedOrigin.origin === cfgOrigin) originAllowed = true;
        }
      } catch {
        originAllowed = false;
      }
    }

    if (originAllowed && reqOrigin) {
      res.setHeader("Access-Control-Allow-Origin", reqOrigin);
      res.setHeader("Access-Control-Allow-Credentials", "true");
      res.setHeader("Vary", "Origin");
    }
    res.setHeader("Access-Control-Allow-Methods", "GET, HEAD, POST, PUT, PATCH, DELETE, OPTIONS");
    res.setHeader(
      "Access-Control-Allow-Headers",
      "Content-Type, Authorization, Range, X-Requested-With"
    );
    res.setHeader(
      "Access-Control-Expose-Headers",
      "Content-Range, Content-Length, Accept-Ranges, Content-Disposition"
    );
    if (req.method === "OPTIONS") {
      res.sendStatus(204);
      return;
    }

    // CSRF guard on cookie-authenticated mutations
    const isMutation =
      req.method === "POST" ||
      req.method === "PUT" ||
      req.method === "PATCH" ||
      req.method === "DELETE";
    if (isMutation) {
      const authInfo = resolveRequestAuth(req);
      if (authInfo.user && authInfo.viaCookieOnly) {
        const hasXrw = req.headers["x-requested-with"] === "XMLHttpRequest";
        if (!originAllowed && !hasXrw) {
          res.status(403).json({ error: "Cross-site mutation blocked." });
          return;
        }
      }
    }

    next();
  });

  app.use(express.json({ limit: "15mb" }));

  app.use((req, _res, next) => {
    const reqModel =
      typeof req.body?.aiModel === "string"
        ? req.body.aiModel
        : typeof req.headers["x-ai-model"] === "string"
        ? req.headers["x-ai-model"]
        : undefined;
    if (reqModel) {
      aiModelContext.run(sanitizeAiModel(reqModel), () => next());
    } else {
      next();
    }
  });

  app.get("/api/health", (_req, res) => {
    res.json({ ok: true });
  });

  app.get("/api/ai/models", (_req, res) => {
    const catalog = getPublicModelCatalog();
    res.json({
      selectedModel: activeAiModel,
      hasGeminiKey: catalog.providers.hasGeminiKey,
      hasOpenAiKey: catalog.providers.hasOpenAiKey,
      hasGroqKey: catalog.providers.hasGroqKey,
      models: catalog.selectableModels,
      taskRouting: catalog.taskRouting,
    });
  });

  app.put("/api/ai/model", (req, res) => {
    const nextModel = sanitizeAiModel(req.body?.model ?? req.body?.aiModel);
    saveActiveAiModel(nextModel);
    const catalog = getPublicModelCatalog();
    res.json({
      ok: true,
      selectedModel: activeAiModel,
      hasGeminiKey: catalog.providers.hasGeminiKey,
      hasOpenAiKey: catalog.providers.hasOpenAiKey,
      hasGroqKey: catalog.providers.hasGroqKey,
    });
  });

  // Auth routes
  app.get("/api/auth/me", (req, res) => {
    const { user } = resolveRequestAuth(req);
    res.json({
      user: user ? toPublicUser(user) : null,
      mediaToken: user ? signMediaToken(user.id) : null,
    });
  });

  app.post("/api/auth/register", (req, res) => {
    const ip = String(req.ip || req.socket.remoteAddress || "unknown");
    if (!checkAuthRateLimit(ip)) {
      res.status(429).json({ error: "Too many authentication attempts. Please wait a few minutes." });
      return;
    }
    const name = typeof req.body?.name === "string" ? req.body.name.trim().slice(0, 60) : "";
    const emailRaw = typeof req.body?.email === "string" ? req.body.email.trim().toLowerCase() : "";
    const password = typeof req.body?.password === "string" ? req.body.password : "";

    if (name.length < 2) {
      res.status(400).json({ error: "Please enter your name (at least 2 characters)." });
      return;
    }
    if (!isValidEmail(emailRaw)) {
      res.status(400).json({ error: "Please enter a valid email address." });
      return;
    }
    if (password.length < 8 || password.length > 128) {
      res.status(400).json({ error: "Password must be between 8 and 128 characters." });
      return;
    }
    if (usersByEmail.has(emailRaw)) {
      res.status(409).json({ error: "An account with this email already exists. Please sign in." });
      return;
    }

    const user: UserRecord = {
      id: `usr_${crypto.randomBytes(6).toString("hex")}`,
      name,
      email: emailRaw,
      passwordHash: hashPassword(password),
      createdAt: new Date().toISOString(),
    };
    usersById.set(user.id, user);
    usersByEmail.set(user.email, user);
    saveUsers();

    const userData = getOrCreateUserData(user.id);
    if (Array.isArray(req.body?.initialPresets)) {
      const sanitized = (req.body.initialPresets as unknown[])
        .map(sanitizePreset)
        .filter((p): p is SavedClipPreset => Boolean(p))
        .slice(0, 50);
      if (sanitized.length > 0) {
        userData.presets = sanitized;
      }
    }
    const initSettings = sanitizeAnalysisSettings(req.body?.initialSettings);
    if (initSettings) userData.settings = initSettings;
    if (typeof req.body?.initialAutoAnalyze === "boolean") {
      userData.autoAnalyze = req.body.initialAutoAnalyze;
    }
    if (typeof req.body?.initialSelectedUploadPresetId === "string") {
      userData.selectedUploadPresetId = req.body.initialSelectedUploadPresetId.slice(0, 64);
    }
    userData.updatedAt = new Date().toISOString();
    saveUserData();

    const token = signSessionToken(user.id);
    setSessionCookie(req, res, token);
    res.json({
      user: toPublicUser(user),
      token,
      mediaToken: signMediaToken(user.id),
      data: userData,
    });
  });

  app.post("/api/auth/login", (req, res) => {
    const ip = String(req.ip || req.socket.remoteAddress || "unknown");
    if (!checkAuthRateLimit(ip)) {
      res.status(429).json({ error: "Too many authentication attempts. Please wait a few minutes." });
      return;
    }
    const emailRaw = typeof req.body?.email === "string" ? req.body.email.trim().toLowerCase() : "";
    const password = typeof req.body?.password === "string" ? req.body.password : "";

    if (!isValidEmail(emailRaw) || !password) {
      res.status(400).json({ error: "Email and password are required." });
      return;
    }
    const user = usersByEmail.get(emailRaw);
    if (!user || !verifyPassword(password, user.passwordHash)) {
      res.status(401).json({ error: "Invalid email or password." });
      return;
    }

    const token = signSessionToken(user.id);
    setSessionCookie(req, res, token);
    const data = getOrCreateUserData(user.id);
    res.json({
      user: toPublicUser(user),
      token,
      mediaToken: signMediaToken(user.id),
      data,
    });
  });

  app.post("/api/auth/logout", (req, res) => {
    clearSessionCookie(req, res);
    res.json({ ok: true });
  });

  // Authenticated user saved data (presets, studio defaults, preferences)
  app.get("/api/user/data", (req, res) => {
    const { user } = resolveRequestAuth(req);
    if (!user) {
      res.status(401).json({ error: "Sign in required." });
      return;
    }
    const data = getOrCreateUserData(user.id);
    res.json({ user: toPublicUser(user), data });
  });

  app.put("/api/user/data", (req, res) => {
    const { user } = resolveRequestAuth(req);
    if (!user) {
      res.status(401).json({ error: "Sign in required." });
      return;
    }
    const data = getOrCreateUserData(user.id);
    if (Array.isArray(req.body?.presets)) {
      data.presets = (req.body.presets as unknown[])
        .map(sanitizePreset)
        .filter((p): p is SavedClipPreset => Boolean(p))
        .slice(0, 50);
    }
    if (req.body?.settings !== undefined) {
      const cleanSettings = sanitizeAnalysisSettings(req.body.settings);
      if (cleanSettings) data.settings = cleanSettings;
    }
    if (typeof req.body?.autoAnalyze === "boolean") {
      data.autoAnalyze = req.body.autoAnalyze;
    }
    if (typeof req.body?.selectedUploadPresetId === "string") {
      data.selectedUploadPresetId = req.body.selectedUploadPresetId.slice(0, 64);
    }
    data.updatedAt = new Date().toISOString();
    saveUserData();
    res.json({ ok: true, data });
  });

  app.get("/api/videos", (req, res) => {
    const { user } = resolveRequestAuth(req);
    const list = Array.from(projects.values())
      .filter((p) => !p.userId || (user && p.userId === user.id))
      .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime())
      .map(toPublicProject);
    res.json({ projects: list });
  });

  app.get("/api/exports", (req, res) => {
    const { user } = resolveRequestAuth(req);
    const filtered = exportsList
      .filter((e) => !e.userId || (user && e.userId === user.id))
      .map(toPublicExport);
    res.json({ exports: filtered });
  });

  app.get("/api/presets", (req, res) => {
    const { user } = resolveRequestAuth(req);
    if (user) {
      res.json({ presets: getOrCreateUserData(user.id).presets });
      return;
    }
    res.json({ presets: savedPresets });
  });

  app.post("/api/presets", (req, res) => {
    const preset = sanitizePreset(req.body);
    if (!preset) {
      res.status(400).json({ error: "Preset name and settings are required." });
      return;
    }

    const { user } = resolveRequestAuth(req);
    if (user) {
      const data = getOrCreateUserData(user.id);
      const existingIdx = data.presets.findIndex((p) => p.id === preset.id);
      if (existingIdx !== -1) data.presets.splice(existingIdx, 1);
      data.presets.unshift(preset);
      if (data.presets.length > 50) data.presets.length = 50;
      data.updatedAt = new Date().toISOString();
      saveUserData();
      res.json({ preset, presets: data.presets });
      return;
    }

    const existingIdx = savedPresets.findIndex((p) => p.id === preset.id);
    if (existingIdx !== -1) {
      savedPresets.splice(existingIdx, 1);
    }
    savedPresets.unshift(preset);
    if (savedPresets.length > 50) {
      savedPresets.length = 50;
    }
    savePresets();
    res.json({ preset, presets: savedPresets });
  });

  app.delete("/api/presets/:id", (req, res) => {
    const { user } = resolveRequestAuth(req);
    if (user) {
      const data = getOrCreateUserData(user.id);
      const idx = data.presets.findIndex((p) => p.id === req.params.id);
      if (idx !== -1) {
        data.presets.splice(idx, 1);
        data.updatedAt = new Date().toISOString();
        saveUserData();
      }
      res.json({ ok: true, presets: data.presets });
      return;
    }

    const idx = savedPresets.findIndex((p) => p.id === req.params.id);
    if (idx !== -1) {
      savedPresets.splice(idx, 1);
      savePresets();
    }
    res.json({ ok: true, presets: savedPresets });
  });

  interface PendingUpload {
    id: string;
    originalName: string;
    mimeType: string;
    sizeBytes: number;
    chunkSize: number;
    filePath: string;
    receivedChunks: Set<number>;
    fh?: fs.promises.FileHandle | null;
    metaWriteTimer?: NodeJS.Timeout | null;
  }

  interface AnalysisJob {
    status: "running" | "done" | "error";
    stage: string;
    error?: string;
  }

  const pendingUploads = new Map<string, PendingUpload>();
  const analysisJobs = new Map<string, AnalysisJob>();
  const filmstripPromises = new Map<string, Promise<void>>();

  function getUploadMetaPath(uploadId: string) {
    const safeId = uploadId.replace(/[^a-zA-Z0-9_-]/g, "");
    return path.join(UPLOAD_DIR, `${safeId}.meta.json`);
  }

  function serializePendingUpload(pending: PendingUpload) {
    return JSON.stringify({
      id: pending.id,
      originalName: pending.originalName,
      mimeType: pending.mimeType,
      sizeBytes: pending.sizeBytes,
      chunkSize: pending.chunkSize,
      filePath: pending.filePath,
      receivedChunks: Array.from(pending.receivedChunks),
    });
  }

  function savePendingUpload(pending: PendingUpload) {
    try {
      fs.writeFileSync(getUploadMetaPath(pending.id), serializePendingUpload(pending));
    } catch {
      // ignore disk meta write errors
    }
  }

  function schedulePendingUploadMetaSave(pending: PendingUpload) {
    if (pending.metaWriteTimer) return;
    pending.metaWriteTimer = setTimeout(() => {
      pending.metaWriteTimer = null;
      if (!pendingUploads.has(pending.id)) return;
      fs.promises.writeFile(getUploadMetaPath(pending.id), serializePendingUpload(pending)).catch(() => undefined);
    }, 1200);
  }

  function getPendingUpload(uploadId: string): PendingUpload | undefined {
    const mem = pendingUploads.get(uploadId);
    if (mem) return mem;
    try {
      const metaPath = getUploadMetaPath(uploadId);
      if (!fs.existsSync(metaPath)) return undefined;
      const parsed = JSON.parse(fs.readFileSync(metaPath, "utf8")) as {
        id: string;
        originalName: string;
        mimeType: string;
        sizeBytes: number;
        chunkSize?: number;
        filePath: string;
        receivedChunks?: number[];
      };
      if (!parsed.filePath || !fs.existsSync(parsed.filePath)) return undefined;
      const restored: PendingUpload = {
        id: parsed.id,
        originalName: parsed.originalName,
        mimeType: parsed.mimeType,
        sizeBytes: parsed.sizeBytes,
        chunkSize: parsed.chunkSize || 3 * 1024 * 1024,
        filePath: parsed.filePath,
        receivedChunks: new Set(Array.isArray(parsed.receivedChunks) ? parsed.receivedChunks : []),
      };
      pendingUploads.set(uploadId, restored);
      return restored;
    } catch {
      return undefined;
    }
  }

  async function ensurePendingFileHandle(pending: PendingUpload): Promise<fs.promises.FileHandle> {
    if (pending.fh) return pending.fh;
    pending.fh = await fs.promises.open(pending.filePath, "r+");
    return pending.fh;
  }

  async function removePendingUploadMeta(uploadId: string) {
    const existing = pendingUploads.get(uploadId);
    if (existing?.metaWriteTimer) {
      clearTimeout(existing.metaWriteTimer);
      existing.metaWriteTimer = null;
    }
    if (existing?.fh) {
      const handle = existing.fh;
      existing.fh = null;
      await handle.close().catch(() => undefined);
    }
    pendingUploads.delete(uploadId);
    try {
      const metaPath = getUploadMetaPath(uploadId);
      if (fs.existsSync(metaPath)) fs.unlinkSync(metaPath);
    } catch {
      // ignore
    }
  }

  app.post("/api/videos/upload/init", async (req, res) => {
    const originalName = String(req.body?.filename || "uploaded-video.mp4");
    const mimeType = String(req.body?.mimeType || "video/mp4");
    const sizeBytes = Number(req.body?.sizeBytes) || 0;
    const requestedChunkSize = Number(req.body?.chunkSize) || 3 * 1024 * 1024;
    const chunkSize = clamp(Math.round(requestedChunkSize), 256 * 1024, 8 * 1024 * 1024);

    const allowedExt = /\.(mp4|mov|webm|mkv|m4v|avi)$/i;
    if (!mimeType.startsWith("video/") && !allowedExt.test(originalName)) {
      res.status(400).json({ error: "Please upload a valid video file (MP4, MOV, WebM, MKV)." });
      return;
    }

    const uploadId = `upl_${crypto.randomBytes(6).toString("hex")}`;
    const ext = path.extname(originalName) || ".mp4";
    const filePath = path.join(UPLOAD_DIR, `${Date.now()}_${uploadId}${ext}`);

    try {
      const fh = await fs.promises.open(filePath, "w+");
      if (sizeBytes > 0 && sizeBytes <= 2 * 1024 * 1024 * 1024) {
        await fh.truncate(sizeBytes);
      }

      const pending: PendingUpload = {
        id: uploadId,
        originalName,
        mimeType,
        sizeBytes,
        chunkSize,
        filePath,
        receivedChunks: new Set(),
        fh,
      };
      pendingUploads.set(uploadId, pending);
      savePendingUpload(pending);

      res.json({ uploadId, chunkSize });
    } catch (err) {
      console.error("Upload init error:", err);
      res.status(500).json({ error: "Failed to initialize upload file." });
    }
  });

  app.post(
    "/api/videos/upload/chunk",
    express.raw({ type: "*/*", limit: "16mb" }),
    async (req, res) => {
      try {
        const uploadId = String(req.query.uploadId || "");
        const chunkIndex = Number(req.query.index);
        const pending = getPendingUpload(uploadId);

        if (!pending) {
          res.status(404).json({ error: "Upload session not found or expired." });
          return;
        }
        if (!Buffer.isBuffer(req.body) || req.body.length === 0) {
          res.status(400).json({ error: "Empty chunk received." });
          return;
        }
        if (!Number.isInteger(chunkIndex) || chunkIndex < 0) {
          res.status(400).json({ error: "Invalid chunk index." });
          return;
        }

        const rawOffset = req.query.offset !== undefined ? Number(req.query.offset) : chunkIndex * pending.chunkSize;
        if (
          !Number.isInteger(rawOffset) ||
          rawOffset < 0 ||
          (pending.sizeBytes > 0 && rawOffset + req.body.length > pending.sizeBytes + 4096)
        ) {
          res.status(400).json({ error: "Invalid chunk byte offset." });
          return;
        }

        if (!pending.receivedChunks.has(chunkIndex)) {
          const fh = await ensurePendingFileHandle(pending);
          await fh.write(req.body, 0, req.body.length, rawOffset);
          pending.receivedChunks.add(chunkIndex);
          schedulePendingUploadMetaSave(pending);
        }

        res.json({ ok: true, index: chunkIndex });
      } catch (err) {
        console.error("Chunk upload error:", err);
        res.status(500).json({ error: err instanceof Error ? err.message : "Chunk write failed." });
      }
    }
  );

  app.post("/api/videos/upload/complete", async (req, res) => {
    const uploadId = String(req.body?.uploadId || "");
    const pending = getPendingUpload(uploadId);
    if (!pending) {
      res.status(404).json({ error: "Upload session not found." });
      return;
    }
    await removePendingUploadMeta(uploadId);

    try {
      const id = `vid_${crypto.randomBytes(5).toString("hex")}`;
      await ensureFastStartMp4(pending.filePath);
      const meta = await probeVideo(pending.filePath);
      const stat = fs.statSync(pending.filePath);
      const projWorkDir = path.join(WORK_DIR, id);
      const thumbCount = 8;

      const bgFilmstrip = generateFilmstrip(pending.filePath, projWorkDir, meta.duration, thumbCount)
        .catch(() => undefined)
        .finally(() => {
          filmstripPromises.delete(id);
        });
      filmstripPromises.set(id, bgFilmstrip);

      const videoMode: "standard" | "streamer" =
        req.body?.videoMode === "streamer" ? "streamer" : "standard";

      const { user: uploadUser } = resolveRequestAuth(req);
      const inferredMime = inferVideoMimeType(pending.filePath, pending.mimeType);
      const project: ProjectInternal = {
        id,
        userId: uploadUser?.id,
        videoMode,
        originalName: pending.originalName,
        filePath: pending.filePath,
        mimeType: inferredMime,
        sizeBytes: stat.size,
        duration: Number(meta.duration.toFixed(2)),
        width: meta.width,
        height: meta.height,
        fps: meta.fps,
        hasAudio: meta.hasAudio,
        createdAt: new Date().toISOString(),
        sourceUrl: `/api/videos/${id}/source`,
        thumbnailCount: thumbCount,
        clips: [],
        transcript: [],
      };

      projects.set(id, project);
      saveProjects();
      isBrowserPlayableVideo(pending.filePath)
        .then((ok) => {
          if (!ok) return ensurePreviewMp4(id, pending.filePath);
        })
        .catch(() => undefined);
      res.json({ project: toPublicProject(project) });
    } catch (err) {
      try {
        if (fs.existsSync(pending.filePath)) fs.unlinkSync(pending.filePath);
      } catch {
        // ignore
      }
      console.error("Upload finalize error:", err);
      const message = err instanceof Error ? err.message : "Failed to process uploaded video.";
      res.status(500).json({ error: message });
    }
  });

  app.post("/api/videos/upload", upload.single("video"), async (req, res) => {
    try {
      if (!req.file) {
        res.status(400).json({ error: "No video file received." });
        return;
      }

      const id = `vid_${crypto.randomBytes(5).toString("hex")}`;
      await ensureFastStartMp4(req.file.path);
      const meta = await probeVideo(req.file.path);
      const stat = fs.statSync(req.file.path);
      const projWorkDir = path.join(WORK_DIR, id);
      const thumbCount = 8;
      await generateFilmstrip(req.file.path, projWorkDir, meta.duration, thumbCount);
      const videoMode: "standard" | "streamer" =
        req.body?.videoMode === "streamer" ? "streamer" : "standard";
      const { user: uploadUser } = resolveRequestAuth(req);
      const inferredMime = inferVideoMimeType(req.file.path, req.file.mimetype);

      const project: ProjectInternal = {
        id,
        userId: uploadUser?.id,
        videoMode,
        originalName: req.file.originalname || "uploaded-video.mp4",
        filePath: req.file.path,
        mimeType: inferredMime,
        sizeBytes: stat.size,
        duration: Number(meta.duration.toFixed(2)),
        width: meta.width,
        height: meta.height,
        fps: meta.fps,
        hasAudio: meta.hasAudio,
        createdAt: new Date().toISOString(),
        sourceUrl: `/api/videos/${id}/source`,
        thumbnailCount: thumbCount,
        clips: [],
        transcript: [],
      };

      projects.set(id, project);
      saveProjects();
      isBrowserPlayableVideo(req.file.path)
        .then((ok) => {
          if (!ok) return ensurePreviewMp4(id, req.file!.path);
        })
        .catch(() => undefined);
      res.json({ project: toPublicProject(project) });
    } catch (err) {
      console.error("Upload error:", err);
      const message = err instanceof Error ? err.message : "Failed to process uploaded video.";
      res.status(500).json({ error: message });
    }
  });

  // Generates a real spoken-word sample video with Gemini TTS + FFmpeg (or FFmpeg offline fallback) so users can test immediately
  app.post("/api/videos/sample", async (req, res) => {
    const videoMode: "standard" | "streamer" =
      req.body?.videoMode === "streamer" ? "streamer" : "standard";
    try {
      const id = `vid_${crypto.randomBytes(5).toString("hex")}`;
      const projWorkDir = path.join(WORK_DIR, id);
      fs.mkdirSync(projWorkDir, { recursive: true });

      const sampleScript =
        "Most creators lose ninety percent of viewers in the first three seconds because they start with a slow intro instead of the payoff. Here is the exact rule we use on every short: open with the boldest claim or biggest mistake, cut every breath over half a second, and frame the speaker right in the center. Next, stop chasing fancy transitions. Clear contrast captions and tight pacing outperform flashy effects every single time.";

      const wavPath = path.join(projWorkDir, "sample_voice.wav");
      let usedTts = false;

      try {
        const ttsResult = await runTtsWithFallback(sampleScript);
        fs.writeFileSync(wavPath, ttsResult.audioBuffer);
        usedTts = true;
      } catch (ttsErr) {
        console.warn("AI TTS unavailable for sample video, falling back to FFmpeg audio:", ttsErr instanceof Error ? ttsErr.message : ttsErr);
      }

      if (!usedTts) {
        // Offline / zero-quota fallback audio using FFmpeg flite speech or soft harmonic pulse
        await execFileAsync(FFMPEG_BIN, [
          "-y",
          "-f",
          "lavfi",
          "-i",
          `flite=text='${sampleScript.replace(/'/g, "")}':voice=slt`,
          "-ar",
          "24000",
          "-ac",
          "1",
          wavPath,
        ]).catch(async () => {
          await execFileAsync(FFMPEG_BIN, [
            "-y",
            "-f",
            "lavfi",
            "-i",
            "aevalsrc=0.18*sin(2*PI*220*t)*(0.5+0.5*sin(2*PI*1.5*t))+0.1*sin(2*PI*330*t):d=22:s=24000",
            wavPath,
          ]);
        });
      }

      const sampleMp4 = path.join(UPLOAD_DIR, `${id}_sample.mp4`);
      const sampleFontCandidates = [
        RESOLVED_FONTS_DIR ? path.join(RESOLVED_FONTS_DIR, "NotoSans-Bold.ttf") : "",
        path.resolve(process.cwd(), "public/fonts/NotoSans-Bold.ttf"),
        "/usr/share/fonts/truetype/noto/NotoSans-Bold.ttf",
      ].filter((p) => Boolean(p) && fs.existsSync(p));
      const sampleFontEscaped = sampleFontCandidates[0]
        ? sampleFontCandidates[0].replace(/\\/g, "/").replace(/:/g, "\\:").replace(/'/g, "\\'")
        : null;
      const sampleDrawText = sampleFontEscaped
        ? `,drawtext=fontfile='${sampleFontEscaped}':text='CREATOR STUDIO SESSION':fontcolor=white:fontsize=34:x=(w-text_w)/2:y=78`
        : "";
      await runFfmpeg([
        "-y",
        "-i",
        wavPath,
        "-filter_complex",
        `[0:a]showwaves=s=1280x720:mode=cline:rate=30:colors=0xA3E635|0x38BDF8[wave];color=c=0x0F131A:s=1280x720:r=30[bg];[bg][wave]overlay=0:0:shortest=1,drawbox=x=540:y=140:w=200:h=200:color=0x1E293B@0.85:t=fill,drawbox=x=540:y=140:w=200:h=200:color=0xA3E635@0.9:t=3${sampleDrawText}[v]`,
        "-map",
        "[v]",
        "-map",
        "0:a",
        "-c:v",
        "libx264",
        "-preset",
        "veryfast",
        "-pix_fmt",
        "yuv420p",
        "-c:a",
        "aac",
        "-b:a",
        "128k",
        "-shortest",
        sampleMp4,
      ]).catch(async () => {
        await execFileAsync(FFMPEG_BIN, [
          "-y",
          "-i",
          wavPath,
          "-filter_complex",
          "[0:a]showwaves=s=1280x720:mode=cline:rate=30:colors=0xA3E635|0x38BDF8[wave];color=c=0x0F131A:s=1280x720:r=30[bg];[bg][wave]overlay=0:0:shortest=1[v]",
          "-map",
          "[v]",
          "-map",
          "0:a",
          "-c:v",
          "libx264",
          "-preset",
          "veryfast",
          "-pix_fmt",
          "yuv420p",
          "-c:a",
          "aac",
          "-b:a",
          "128k",
          "-shortest",
          sampleMp4,
        ]);
      });

      const meta = await probeVideo(sampleMp4);
      const stat = fs.statSync(sampleMp4);
      const thumbCount = 8;
      await generateFilmstrip(sampleMp4, projWorkDir, meta.duration, thumbCount);

      const dur = Number(meta.duration.toFixed(2));
      const clip1End = Math.min(dur, Math.max(4, Number((dur * 0.52).toFixed(2))));
      const starterClipId = `clip_demo_${crypto.randomBytes(3).toString("hex")}`;

      const project: ProjectInternal = {
        id,
        videoMode,
        originalName: "Creator_Retention_Playbook_Sample.mp4",
        filePath: sampleMp4,
        mimeType: "video/mp4",
        sizeBytes: stat.size,
        duration: dur,
        width: meta.width,
        height: meta.height,
        fps: meta.fps,
        hasAudio: meta.hasAudio,
        createdAt: new Date().toISOString(),
        sourceUrl: `/api/videos/${id}/source`,
        thumbnailCount: thumbCount,
        summary: "Short-form retention hooks & pacing rules demo.",
        clips: usedTts
          ? []
          : [
              {
                id: starterClipId,
                title: "First 3 Seconds Retention Rule",
                hook: "Most creators lose 90% of viewers in 3 seconds",
                viralityScore: 91,
                scoreBreakdown: { hook: 94, flow: 89, value: 92, trend: 88 },
                category: "Hook",
                startTime: 0,
                endTime: clip1End,
                reason: "Opens with a direct retention claim followed by actionable pacing steps.",
                focusX: 0.5,
                aspectRatio: "9:16",
                cropMode: videoMode === "streamer" ? "split" : "fill",
                splitRatio: 0.44,
                splitDivider: videoMode !== "streamer",
                colorGrade: videoMode === "streamer" ? "speed-crisp" : "viral-hdr",
                sharpness: videoMode === "streamer" ? 65 : 35,
                ccBrightness: videoMode === "streamer" ? 2 : 0,
                ccContrast: videoMode === "streamer" ? 10 : 0,
                ccSaturation: videoMode === "streamer" ? 12 : 0,
                beatPulse: true,
                impactShake: videoMode === "streamer",
                impactFlash: videoMode === "streamer",
                endingEffect: videoMode === "streamer" ? "busted" : "none",
                endingEmoji: videoMode === "streamer" ? "😂" : "",
                captionStyle: videoMode === "streamer" ? "speed-viral" : "hormozi",
                captionAnimation: videoMode === "streamer" ? "blur-slam" : "word-pop",
                captionMode: "phrase",
                captionOffset: 0,
                captionPosition: videoMode === "streamer" ? "middle" : "bottom",
                captionSize: "md",
                onScreenTextEnabled: true,
                onScreenTextStyle: "white-box",
                onScreenTextAnimation: "none",
                onScreenTextPosition: "top",
                onScreenTextX: 50,
                onScreenTextY: 12,
                onScreenTexts: [
                  {
                    id: `ost_demo_${Date.now()}`,
                    text: "STOP LOSING VIEWERS IN 3s",
                    start: 0,
                    end: Math.min(clip1End, 4),
                  },
                ],
                sfxEnabled: true,
                sfxCues: [
                  {
                    id: `sfx_demo_1_${Date.now()}`,
                    sfxId: "metal-gear-alert",
                    time: 0.15,
                    volume: 0.85,
                    reason: "Opening hook attention sting",
                  },
                  {
                    id: `sfx_demo_2_${Date.now()}`,
                    sfxId: "shocked",
                    time: Number(Math.min(clip1End - 0.35, 2.9).toFixed(2)),
                    volume: 0.9,
                    reason: "Payoff reveal accent",
                  },
                ],
                captions: [
                  {
                    id: "cap_demo_1",
                    start: 0.2,
                    end: Math.min(clip1End, 3.2),
                    text: "MOST CREATORS LOSE 90%",
                    emphasisWord: "90%",
                  },
                  {
                    id: "cap_demo_2",
                    start: Math.min(clip1End - 0.5, 3.3),
                    end: Math.min(clip1End, 6.8),
                    text: "OPEN WITH THE PAYOFF",
                    emphasisWord: "PAYOFF",
                  },
                ],
              },
            ],
        transcript: usedTts
          ? []
          : [
              {
                id: "tx_demo_1",
                start: 0,
                end: clip1End,
                text: "Most creators lose ninety percent of viewers in the first three seconds because they start with a slow intro instead of the payoff.",
              },
              {
                id: "tx_demo_2",
                start: clip1End,
                end: dur,
                text: "Clear contrast captions and tight pacing outperform flashy effects every single time.",
              },
            ],
      };

      const { user: sampleUser } = resolveRequestAuth(req);
      if (sampleUser) {
        project.userId = sampleUser.id;
      }
      projects.set(id, project);
      saveProjects();
      res.json({ project: toPublicProject(project), fallbackUsed: !usedTts });
    } catch (err) {
      console.error("Sample creation error:", err);
      const message = formatGeminiError(err, "Failed to generate sample video.");
      res.status(500).json({ error: message });
    }
  });

  // Ownership check middleware for all project-scoped video routes
  app.use("/api/videos/:id", (req, res, next) => {
    if (req.params.id === "upload" || req.params.id === "sample") {
      next();
      return;
    }
    const project = projects.get(req.params.id);
    if (project && project.userId) {
      const { user } = resolveRequestAuth(req);
      if (!user || user.id !== project.userId) {
        res.status(403).json({ error: "Please sign in to access this project." });
        return;
      }
    }
    next();
  });

  const handleVideoSource = async (req: express.Request, res: express.Response) => {
    const project = projects.get(req.params.id);
    if (!project || !fs.existsSync(project.filePath)) {
      res.status(404).json({ error: "Video not found." });
      return;
    }
    try {
      if (req.query.raw !== "1" && !(await isBrowserPlayableVideo(project.filePath))) {
        const previewPath = await ensurePreviewMp4(project.id, project.filePath);
        streamFileWithRange(req, res, previewPath, "video/mp4", {
          cacheControl: "private, max-age=300",
        });
        return;
      }
      await ensureFastStartMp4(project.filePath);
      const contentType = inferVideoMimeType(project.filePath, project.mimeType);
      streamFileWithRange(req, res, project.filePath, contentType, {
        cacheControl: "private, max-age=300",
      });
    } catch (err) {
      console.error("Source stream fallback error:", err);
      const contentType = inferVideoMimeType(project.filePath, project.mimeType);
      if (!res.headersSent) {
        streamFileWithRange(req, res, project.filePath, contentType, {
          cacheControl: "private, max-age=300",
        });
      }
    }
  };
  app.head("/api/videos/:id/source", handleVideoSource);
  app.get("/api/videos/:id/source", handleVideoSource);

  const handleVideoPreview = async (req: express.Request, res: express.Response) => {
    const project = projects.get(req.params.id);
    if (!project || !fs.existsSync(project.filePath)) {
      res.status(404).json({ error: "Video not found." });
      return;
    }
    try {
      const forceTranscode = req.query.forceTranscode === "1";
      if (!forceTranscode && (await isBrowserPlayableVideo(project.filePath))) {
        await ensureFastStartMp4(project.filePath);
        const contentType = inferVideoMimeType(project.filePath, project.mimeType);
        streamFileWithRange(req, res, project.filePath, contentType, {
          cacheControl: "private, max-age=300",
        });
        return;
      }
      const previewPath = await ensurePreviewMp4(project.id, project.filePath);
      streamFileWithRange(req, res, previewPath, "video/mp4", {
        cacheControl: "private, max-age=300",
      });
    } catch (err) {
      console.error("Preview stream error:", err);
      const message = err instanceof Error ? err.message : "Failed to prepare video preview.";
      if (!res.headersSent) res.status(500).json({ error: message });
      else res.end();
    }
  };
  app.head("/api/videos/:id/preview", handleVideoPreview);
  app.get("/api/videos/:id/preview", handleVideoPreview);

  app.get("/api/videos/:id/thumbnail/:idx", async (req, res) => {
    const idx = clamp(parseInt(req.params.idx, 10) || 0, 0, 7);
    const thumbPath = path.join(WORK_DIR, req.params.id, `thumb_${idx}.jpg`);
    if (!fs.existsSync(thumbPath)) {
      const pendingStrip = filmstripPromises.get(req.params.id);
      if (pendingStrip) {
        await pendingStrip;
      }
    }
    if (!fs.existsSync(thumbPath)) {
      res.status(404).send("Thumbnail not found");
      return;
    }
    res.sendFile(thumbPath);
  });

  app.get("/api/videos/:id/clip-thumb/:clipId", async (req, res) => {
    const thumbPath = path.join(WORK_DIR, req.params.id, `${req.params.clipId}.jpg`);
    if (!fs.existsSync(thumbPath)) {
      const pendingStrip = filmstripPromises.get(req.params.id);
      if (pendingStrip) {
        await pendingStrip;
      }
      const fallback = path.join(WORK_DIR, req.params.id, "thumb_0.jpg");
      if (fs.existsSync(fallback)) {
        res.sendFile(fallback);
        return;
      }
      res.status(404).send("Thumbnail not found");
      return;
    }
    res.sendFile(thumbPath);
  });

  app.post("/api/videos/:id/analyze", (req, res) => {
    const project = projects.get(req.params.id);
    if (!project) {
      res.status(404).json({ error: "Project not found." });
      return;
    }

    const videoMode: "standard" | "streamer" =
      req.body?.videoMode === "streamer"
        ? "streamer"
        : req.body?.videoMode === "standard"
        ? "standard"
        : project.videoMode || "standard";
    project.videoMode = videoMode;

    const targetDuration = (
      req.body?.targetDuration === "7-17s" ||
      req.body?.targetDuration === "short" ||
      req.body?.targetDuration === "medium" ||
      req.body?.targetDuration === "long"
        ? req.body.targetDuration
        : "auto"
    ) as "auto" | "7-17s" | "short" | "medium" | "long";
    const minDuration = clamp(Number(req.body?.minDuration) || 0, 0, 120);
    const rawMaxDuration = clamp(Number(req.body?.maxDuration) || 0, 0, 180);
    const maxDuration =
      rawMaxDuration > 0 && rawMaxDuration < minDuration ? minDuration : rawMaxDuration;
    const maxClips = clamp(Number(req.body?.maxClips) || 5, 1, 10);
    const minClips = clamp(Number(req.body?.minClips) || 1, 1, maxClips);
    const aspectRatio = (req.body?.aspectRatio || "9:16") as "9:16" | "1:1" | "16:9";
    const focusTopic = String(req.body?.focusTopic || "").trim();
    const aiModel =
      typeof req.body?.aiModel === "string" ? sanitizeAiModel(req.body.aiModel) : activeAiModel;
    const autoApplyAiEdits = req.body?.autoApplyAiEdits !== false;
    const autoSfx = req.body?.autoSfx !== false;

    const settings = {
      videoMode,
      targetDuration,
      minDuration,
      maxDuration,
      minClips,
      maxClips,
      aspectRatio,
      focusTopic,
      aiModel,
      autoApplyAiEdits,
      autoSfx,
    };
    const job: AnalysisJob = {
      status: "running",
      stage: "Preparing video analysis...",
    };
    analysisJobs.set(project.id, job);

    res.status(202).json({ status: job.status, stage: job.stage });

    analyzeWithGemini(project, settings, (stage) => {
      const current = analysisJobs.get(project.id);
      if (current && current.status === "running") {
        current.stage = stage;
      }
    })
      .then((result) => {
        project.summary = result.summary;
        project.clips = result.clips;
        project.transcript = result.transcript;
        project.analyzedAt = new Date().toISOString();
        project.analysisSettings = settings;
        saveProjects();
        analysisJobs.set(project.id, { status: "done", stage: "Analysis complete" });
      })
      .catch((err) => {
        console.error("Analysis error:", err);
        const message = formatGeminiError(err, "AI video analysis failed.");
        analysisJobs.set(project.id, { status: "error", stage: "Failed", error: message });
      });
  });

  app.get("/api/videos/:id/analyze/status", (req, res) => {
    const project = projects.get(req.params.id);
    if (!project) {
      res.status(404).json({ error: "Project not found." });
      return;
    }
    const job = analysisJobs.get(project.id);
    if (!job) {
      res.json({
        status: project.analyzedAt ? "done" : "idle",
        stage: project.analyzedAt ? "Analysis complete" : "",
        project: project.analyzedAt ? toPublicProject(project) : undefined,
      });
      return;
    }
    res.json({
      status: job.status,
      stage: job.stage,
      error: job.error,
      project: job.status === "done" ? toPublicProject(project) : undefined,
    });
  });

  app.post("/api/videos/:id/clips/:clipId/captions", async (req, res) => {
    const project = projects.get(req.params.id);
    if (!project) {
      res.status(404).json({ error: "Project not found." });
      return;
    }

    try {
      const startTime = clamp(Number(req.body?.startTime) || 0, 0, project.duration);
      const endTime = clamp(Number(req.body?.endTime) || project.duration, startTime + 1, project.duration);
      const existing = project.clips.find((c) => c.id === req.params.clipId);
      const rawLang = String(req.body?.language || existing?.subtitleLanguage || "auto");
      const language: SubtitleLanguage = (["auto", "en", "hinglish", "hi", "es"].includes(rawLang)
        ? rawLang
        : "auto") as SubtitleLanguage;
      const contextHint = [
        String(req.body?.title || existing?.title || "").trim(),
        String(req.body?.contextHint || project.analysisSettings?.focusTopic || "").trim(),
      ]
        .filter(Boolean)
        .join(" · ");

      const captions = await generateClipCaptionsWithGemini(
        project,
        startTime,
        endTime,
        contextHint,
        language
      );

      if (existing) {
        existing.startTime = startTime;
        existing.endTime = endTime;
        existing.subtitleLanguage = language;
        existing.captions = captions;
        if (existing.captionStyle === "none") {
          existing.captionStyle = "hormozi";
        }
        saveProjects();
      }

      res.json({ captions, language });
    } catch (err) {
      console.error("Caption sync error:", err);
      const message = formatGeminiError(err, "Failed to sync AI captions.");
      res.status(500).json({ error: message });
    }
  });

  app.post("/api/videos/:id/auto-subtitles", async (req, res) => {
    const project = projects.get(req.params.id);
    if (!project) {
      res.status(404).json({ error: "Project not found." });
      return;
    }

    try {
      const rawLang = String(req.body?.language || "auto");
      const language: SubtitleLanguage = (["auto", "en", "hinglish", "hi", "es"].includes(rawLang)
        ? rawLang
        : "auto") as SubtitleLanguage;
      const forceAll = Boolean(req.body?.forceAll);

      const targets = project.clips.filter(
        (c) => forceAll || c.captions.length === 0 || !c.captions.some((b) => b.words && b.words.length > 0)
      );

      let updatedCount = 0;
      const concurrency = 2;
      for (let i = 0; i < targets.length; i += concurrency) {
        const batch = targets.slice(i, i + concurrency);
        await Promise.all(
          batch.map(async (clip) => {
            const hint = [clip.title, project.analysisSettings?.focusTopic || ""].filter(Boolean).join(" · ");
            const aligned = await generateClipCaptionsWithGemini(
              project,
              clip.startTime,
              clip.endTime,
              hint,
              language
            );
            if (aligned.length > 0) {
              clip.captions = aligned;
              clip.subtitleLanguage = language;
              if (clip.captionStyle === "none") {
                clip.captionStyle = clip.cropMode === "split" ? "reaction-pop" : "hormozi";
              }
              updatedCount++;
            }
          })
        );
      }

      saveProjects();
      res.json({ project: toPublicProject(project), updatedCount });
    } catch (err) {
      console.error("Batch auto-subtitles error:", err);
      const message = formatGeminiError(err, "Failed to generate AI auto-subtitles.");
      res.status(500).json({ error: message });
    }
  });

  app.post("/api/videos/:id/clips/:clipId/onscreen-text", async (req, res) => {
    const project = projects.get(req.params.id);
    if (!project) {
      res.status(404).json({ error: "Project not found." });
      return;
    }

    try {
      const startTime = clamp(Number(req.body?.startTime) || 0, 0, project.duration);
      const endTime = clamp(
        Number(req.body?.endTime) || project.duration,
        startTime + 1,
        project.duration
      );
      const mode = (req.body?.mode || "hook") as "hook" | "callouts" | "full";
      const customPrompt = String(req.body?.customPrompt || "").trim();
      const title = String(req.body?.title || "").trim();
      const hook = String(req.body?.hook || "").trim();
      const captions = Array.isArray(req.body?.captions) ? (req.body.captions as CaptionBeat[]) : [];

      const onScreenTexts = await generateOnScreenTextForClip(project, {
        startTime,
        endTime,
        mode,
        customPrompt,
        title,
        hook,
        captions,
      });

      const existing = project.clips.find((c) => c.id === req.params.clipId);
      if (existing) {
        existing.onScreenTextEnabled = true;
        existing.onScreenTexts = onScreenTexts;
        if (!existing.onScreenTextStyle) existing.onScreenTextStyle = "white-box";
        if (!existing.onScreenTextPosition) existing.onScreenTextPosition = "top";
        saveProjects();
      }

      res.json({ onScreenTexts });
    } catch (err) {
      console.error("On-screen text generation error:", err);
      res.status(500).json({
        error: formatGeminiError(err, "Failed to generate AI on-screen text."),
      });
    }
  });

  app.post("/api/videos/:id/clips/:clipId/auto-sfx", async (req, res) => {
    const project = projects.get(req.params.id);
    if (!project || !fs.existsSync(project.filePath)) {
      res.status(404).json({ error: "Project not found." });
      return;
    }

    const startTime = clamp(Number(req.body?.startTime) || 0, 0, Math.max(0, project.duration - 1));
    const endTime = clamp(Number(req.body?.endTime) || project.duration, startTime + 1, project.duration);
    const title = String(req.body?.title || "Clip");
    const hook = String(req.body?.hook || "");
    const endingEffect = String(req.body?.endingEffect || "none");
    const beatPulse = Boolean(req.body?.beatPulse);
    const impactShake = Boolean(req.body?.impactShake);
    const rawIntensity = String(req.body?.intensity || "balanced");
    const intensity: SfxIntensity =
      rawIntensity === "subtle" || rawIntensity === "hype" ? rawIntensity : "balanced";
    const captions = Array.isArray(req.body?.captions) ? (req.body.captions as CaptionBeat[]) : [];

    try {
      const sfxCues = await generateAutoSfxForClip(project, {
        startTime,
        endTime,
        title,
        hook,
        endingEffect,
        beatPulse,
        impactShake,
        intensity,
        videoMode: project.videoMode || "standard",
        captions,
      });

      const existing = project.clips.find((c) => c.id === req.params.clipId);
      if (existing) {
        existing.sfxEnabled = true;
        existing.sfxCues = sfxCues;
        saveProjects();
      }

      res.json({ sfxCues, sfxEnabled: true });
    } catch (err) {
      console.error("Auto-SFX generation error:", err);
      res.status(500).json({
        error: formatGeminiError(err, "Failed to generate AI Auto SFX."),
      });
    }
  });

  app.patch("/api/videos/:id/mode", (req, res) => {
    const project = projects.get(req.params.id);
    if (!project) {
      res.status(404).json({ error: "Project not found." });
      return;
    }
    const videoMode: "standard" | "streamer" =
      req.body?.videoMode === "streamer" ? "streamer" : "standard";
    project.videoMode = videoMode;
    if (project.analysisSettings) {
      project.analysisSettings.videoMode = videoMode;
    }
    saveProjects();
    res.json({ project: toPublicProject(project) });
  });

  app.post("/api/videos/:id/clips/:clipId/regenerate-all-ai", async (req, res) => {
    const project = projects.get(req.params.id);
    if (!project || !fs.existsSync(project.filePath)) {
      res.status(404).json({ error: "Project not found." });
      return;
    }

    const existing = project.clips.find((c) => c.id === req.params.clipId);
    const startTime = clamp(
      Number(req.body?.startTime ?? existing?.startTime ?? 0),
      0,
      Math.max(0, project.duration - 1)
    );
    const endTime = clamp(
      Number(req.body?.endTime ?? existing?.endTime ?? project.duration),
      startTime + 1,
      project.duration
    );
    const title = String(req.body?.title ?? existing?.title ?? "Clip").trim();
    const hook = String(req.body?.hook ?? existing?.hook ?? "").trim();
    const rawLang = String(req.body?.language || existing?.subtitleLanguage || "auto");
    const language: SubtitleLanguage = (["auto", "en", "hinglish", "hi", "es"].includes(rawLang)
      ? rawLang
      : "auto") as SubtitleLanguage;
    const rawIntensity = String(req.body?.intensity || "balanced");
    const intensity: SfxIntensity =
      rawIntensity === "subtle" || rawIntensity === "hype" ? rawIntensity : "balanced";
    const endingEffect = String(req.body?.endingEffect ?? existing?.endingEffect ?? "none");
    const beatPulse = Boolean(req.body?.beatPulse ?? existing?.beatPulse ?? true);
    const impactShake = Boolean(req.body?.impactShake ?? existing?.impactShake ?? false);

    try {
      const hint = [title, project.analysisSettings?.focusTopic || ""].filter(Boolean).join(" · ");
      const captions = project.hasAudio
        ? await generateClipCaptionsWithGemini(project, startTime, endTime, hint, language)
        : existing?.captions || [];

      const [onScreenTexts, sfxCues] = await Promise.all([
        generateOnScreenTextForClip(project, {
          startTime,
          endTime,
          mode: "hook",
          customPrompt: "",
          title,
          hook,
          captions,
        }),
        generateAutoSfxForClip(project, {
          startTime,
          endTime,
          title,
          hook,
          endingEffect,
          beatPulse,
          impactShake,
          intensity,
          videoMode: project.videoMode || "standard",
          captions,
        }),
      ]);

      const resolvedCaptionStyle =
        !existing || existing.captionStyle === "none"
          ? existing?.cropMode === "split"
            ? "reaction-pop"
            : "hormozi"
          : existing.captionStyle;

      if (existing) {
        existing.startTime = Number(startTime.toFixed(2));
        existing.endTime = Number(endTime.toFixed(2));
        existing.subtitleLanguage = language;
        existing.captions = captions;
        existing.captionStyle = resolvedCaptionStyle;
        existing.onScreenTextEnabled = true;
        existing.onScreenTextStyle = existing.onScreenTextStyle || "white-box";
        existing.onScreenTextAnimation = existing.onScreenTextAnimation || "none";
        existing.onScreenTextPosition = existing.onScreenTextPosition || "top";
        existing.onScreenTexts = onScreenTexts;
        existing.sfxEnabled = true;
        existing.sfxCues = sfxCues;
        saveProjects();
      }

      res.json({
        captions,
        subtitleLanguage: language,
        captionStyle: resolvedCaptionStyle,
        onScreenTextEnabled: true,
        onScreenTexts,
        sfxEnabled: true,
        sfxCues,
      });
    } catch (err) {
      console.error("Regenerate all AI error:", err);
      res.status(500).json({
        error: formatGeminiError(err, "Failed to regenerate all AI edits."),
      });
    }
  });

  app.post("/api/videos/:id/clips/:clipId/ai-trim", async (req, res) => {
    const project = projects.get(req.params.id);
    if (!project) {
      res.status(404).json({ error: "Project not found." });
      return;
    }

    const projWorkDir = path.join(WORK_DIR, project.id);
    fs.mkdirSync(projWorkDir, { recursive: true });
    let tempAudioPath: string | null = null;

    try {
      const currentStart = clamp(Number(req.body?.startTime) || 0, 0, project.duration);
      const currentEnd = clamp(
        Number(req.body?.endTime) || project.duration,
        Math.min(project.duration, currentStart + 2),
        project.duration
      );
      const winStart = Math.max(0, currentStart - 2.5);
      const winEnd = Math.min(project.duration, currentEnd + 2.5);
      const winDur = Math.max(2, winEnd - winStart);

      let speechIntervalsText = "";
      if (project.hasAudio) {
        tempAudioPath = path.join(projWorkDir, `trim_audio_${Date.now()}.wav`);
        const fastSeek = Math.max(0, winStart - 2);
        const fineSeek = winStart - fastSeek;
        await execFileAsync(FFMPEG_BIN, [
          "-y",
          "-ss",
          fastSeek.toFixed(3),
          "-i",
          project.filePath,
          "-ss",
          fineSeek.toFixed(3),
          "-t",
          winDur.toFixed(3),
          "-vn",
          "-ac",
          "1",
          "-ar",
          "16000",
          "-c:a",
          "pcm_s16le",
          tempAudioPath,
        ]);
        const intervals = await detectSpeechIntervals(tempAudioPath, winDur);
        speechIntervalsText = intervals
          .map((iv) => `[${(winStart + iv.start).toFixed(2)}s - ${(winStart + iv.end).toFixed(2)}s]`)
          .join(", ");
      }

      const captions = Array.isArray(req.body?.captions) ? (req.body.captions as CaptionBeat[]) : [];
      const nearbyTranscript = project.transcript
        .filter((t) => t.end >= winStart && t.start <= winEnd)
        .map((t) => `[${t.start.toFixed(2)}s-${t.end.toFixed(2)}s] ${t.text}`)
        .join(" | ");
      const captionLines = captions
        .map((c) => `[${c.start.toFixed(2)}s-${c.end.toFixed(2)}s] ${c.text}`)
        .join(" | ");

      const ai = getAiClientOrNull();
      const prompt = `You are a viral short-form video pacing editor.
Current clip window: ${currentStart.toFixed(2)}s to ${currentEnd.toFixed(2)}s (total video duration: ${project.duration.toFixed(2)}s).
Allowed trim search window: ${winStart.toFixed(2)}s to ${winEnd.toFixed(2)}s.
Detected active speech bursts (absolute timestamps): ${speechIntervalsText || "No audio speech intervals detected"}.
Clip Captions: ${captionLines || "None"}
Surrounding Transcript: ${nearbyTranscript || "None"}

Task:
Tighten the startTime and endTime so the clip opens immediately on the strongest spoken phrase (trimming leading silence, breath, or filler) and ends cleanly right after a complete thought/punchline (trimming trailing dead air).
Rules:
- Keep startTime >= ${winStart.toFixed(2)} and endTime <= ${winEnd.toFixed(2)}.
- Keep duration (endTime - startTime) at least 4.0 seconds (or full video duration if shorter).
- Provide a short 1-sentence reason explaining what was tightened.`;

      const schema = {
        type: Type.OBJECT,
        properties: {
          startTime: { type: Type.NUMBER },
          endTime: { type: Type.NUMBER },
          reason: { type: Type.STRING },
        },
        required: ["startTime", "endTime", "reason"],
      };

      const response = await generateWithFallback(ai, {
        task: "editing_decisions",
        contents: prompt,
        config: {
          thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
          responseMimeType: "application/json",
          responseSchema: schema,
        },
      });

      const parsed = JSON.parse((response.text ?? "{}").trim()) as {
        startTime?: number;
        endTime?: number;
        reason?: string;
      };
      const minLen = Math.min(4, project.duration);
      const nextStart = Number(
        clamp(Number(parsed.startTime) ?? currentStart, winStart, Math.max(winStart, winEnd - minLen)).toFixed(2)
      );
      const nextEnd = Number(
        clamp(Number(parsed.endTime) ?? currentEnd, Math.min(winEnd, nextStart + minLen), winEnd).toFixed(2)
      );
      const reason = String(parsed.reason || "Tightened silence around clip boundaries.").trim();

      const existing = project.clips.find((c) => c.id === req.params.clipId);
      if (existing) {
        existing.startTime = nextStart;
        existing.endTime = nextEnd;
        saveProjects();
      }

      res.json({ startTime: nextStart, endTime: nextEnd, reason });
    } catch (err) {
      console.error("AI smart trim error:", err);
      res.status(500).json({ error: formatGeminiError(err, "Failed to smart-trim clip.") });
    } finally {
      if (tempAudioPath && fs.existsSync(tempAudioPath)) {
        try {
          fs.unlinkSync(tempAudioPath);
        } catch {
          // ignore
        }
      }
    }
  });

  app.post("/api/videos/:id/clips/:clipId/ai-rewrite", async (req, res) => {
    const project = projects.get(req.params.id);
    if (!project) {
      res.status(404).json({ error: "Project not found." });
      return;
    }

    try {
      const title = String(req.body?.title || "").trim();
      const hook = String(req.body?.hook || "").trim();
      const tone = String(req.body?.tone || "viral").trim();
      const captions = Array.isArray(req.body?.captions) ? (req.body.captions as CaptionBeat[]) : [];
      const speech = captions.map((c) => c.text).join(" ").trim();

      const toneGuide =
        tone === "curiosity"
          ? "Curiosity-gap framing that makes viewers stay to hear the answer"
          : tone === "bold"
          ? "Bold, pattern-interrupt contrarian framing with strong tension"
          : tone === "educational"
          ? "Clear actionable takeaway framing ('How to...', '3 mistakes...')"
          : "High-retention viral Shorts/Reels hook energy";

      const ai = getAiClientOrNull();
      const prompt = `You are a viral short-form copywriter for YouTube Shorts, Reels, and TikTok.
Current Title: "${title}"
Current Hook: "${hook}"
Spoken Clip Content: "${speech || title}"
Requested Tone: ${toneGuide}

Generate 3 distinct, scroll-stopping variations. For each option provide:
- title: Punchy clip title (5 to 10 words)
- hook: Opening hook summary (1 crisp sentence)
- angle: Short 2-3 word style label (e.g., "Curiosity Gap", "Pain Point", "Contrarian Take")
- onScreenBanner: Ultra-punchy 3 to 6 word top banner text for the video`;

      const schema = {
        type: Type.ARRAY,
        items: {
          type: Type.OBJECT,
          properties: {
            title: { type: Type.STRING },
            hook: { type: Type.STRING },
            angle: { type: Type.STRING },
            onScreenBanner: { type: Type.STRING },
          },
          required: ["title", "hook", "angle", "onScreenBanner"],
        },
      };

      const response = await generateWithFallback(ai, {
        task: "text_generation",
        contents: prompt,
        config: {
          thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
          responseMimeType: "application/json",
          responseSchema: schema,
        },
      });

      const options = JSON.parse((response.text ?? "[]").trim()) as Array<{
        title: string;
        hook: string;
        angle: string;
        onScreenBanner: string;
      }>;
      res.json({ options: options.slice(0, 3) });
    } catch (err) {
      console.error("AI rewrite error:", err);
      res.status(500).json({ error: formatGeminiError(err, "Failed to generate AI hook rewrites.") });
    }
  });

  app.post("/api/videos/:id/clips/:clipId/ai-edit", async (req, res) => {
    const project = projects.get(req.params.id);
    if (!project) {
      res.status(404).json({ error: "Project not found." });
      return;
    }

    try {
      const mode = req.body?.mode === "custom" ? "custom" : "polish";
      const instruction = String(req.body?.instruction || "").trim();
      const clipPayload = (req.body?.clip || {}) as Partial<ClipCandidate>;
      const startTime = clamp(Number(clipPayload.startTime) || 0, 0, project.duration);
      const endTime = clamp(
        Number(clipPayload.endTime) || project.duration,
        Math.min(project.duration, startTime + 2),
        project.duration
      );
      const captions = Array.isArray(clipPayload.captions)
        ? (clipPayload.captions as CaptionBeat[])
        : [];
      const beatsList = captions
        .map((b, idx) => `#${idx}: [${b.start.toFixed(2)}s-${b.end.toFixed(2)}s] "${b.text}"`)
        .join("\n");

      const ai = getAiClientOrNull();
      const prompt = `You are an AI short-form video editor updating clip settings in KlipCut Studio.
Video total duration: ${project.duration.toFixed(2)}s
Current Clip State:
- title: "${clipPayload.title || ""}"
- hook: "${clipPayload.hook || ""}"
- startTime: ${startTime.toFixed(2)}s, endTime: ${endTime.toFixed(2)}s
- aspectRatio: "${clipPayload.aspectRatio || "9:16"}", cropMode: "${clipPayload.cropMode || "fill"}"
- captionStyle: "${clipPayload.captionStyle || "hormozi"}", captionMode: "${clipPayload.captionMode || "phrase"}", captionAnimation: "${clipPayload.captionAnimation || "word-pop"}", captionPosition: "${clipPayload.captionPosition || "bottom"}", captionSize: "${clipPayload.captionSize || "md"}"
- colorGrade: "${clipPayload.colorGrade || "none"}", beatPulse: ${Boolean(clipPayload.beatPulse)}, impactShake: ${Boolean(clipPayload.impactShake)}, impactFlash: ${Boolean(clipPayload.impactFlash)}, endingEffect: "${clipPayload.endingEffect || "none"}"
- onScreenTextEnabled: ${Boolean(clipPayload.onScreenTextEnabled)}
Caption Beats:
${beatsList || "(No caption beats)"}

Task:
${
  mode === "custom" && instruction
    ? `Apply the creator's exact instruction: "${instruction}". If the user asks for a reaction split, streamer/gaming edit, Speed/GTA style, busted ending, or dramatic punchy edit, configure cropMode='split', captionStyle='speed-viral', captionPosition='middle', captionAnimation='blur-slam', colorGrade='speed-crisp', sharpness=65, beatPulse=true, impactShake=true, impactFlash=true, and endingEffect ('busted' or 'wasted' if appropriate).`
    : "Auto-polish this clip for maximum short-form retention: choose the best captionStyle ('hormozi' | 'speed-viral' | 'reaction-pop' | 'clean' | 'neon' | 'serif' | 'ae-crimson-halo' | 'ae-white-halo' | 'ae-ember-red'), captionMode ('phrase' | 'single-word'), captionAnimation ('word-pop' | 'word-pill' | 'zoom-slam' | 'blur-slam' | 'bounce' | 'karaoke' | 'focus-blur' | 'glow-sweep' | 'flip-in' | 'slide-up' | 'typewriter' | 'ae-ember-type' | 'ae-crimson-split' | 'ae-word-blur' | 'ae-glow-drift' | 'fade-in'), keep onScreenTextAnimation as 'none' (static) unless explicitly requested otherwise, optional colorGrade ('none' | 'speed-crisp' | 'viral-hdr' | 'cinematic' | 'high-contrast'), pick 1 punchy emphasisWord for each caption beat from the words in that beat, and optionally create a crisp 3-6 word opening hook banner."
}

Rules:
- Keep startTime >= 0 and endTime <= ${project.duration.toFixed(2)}, with endTime - startTime >= 2.0 (only change startTime/endTime if requested or clearly needed).
- Only use exact allowed enum values:
  - aspectRatio: '9:16' | '1:1' | '16:9'
  - cropMode: 'fill' | 'fit' | 'split'
  - captionStyle: 'hormozi' | 'speed-viral' | 'reaction-pop' | 'clean' | 'neon' | 'serif' | 'ae-crimson-halo' | 'ae-white-halo' | 'ae-ember-red' | 'none'
  - captionMode: 'phrase' | 'single-word'
  - captionAnimation: 'word-pop' | 'pop' | 'word-pill' | 'zoom-slam' | 'blur-slam' | 'bounce' | 'karaoke' | 'focus-blur' | 'glow-sweep' | 'glow' | 'flip-in' | 'slide-up' | 'typewriter' | 'ae-ember-type' | 'ae-crimson-split' | 'ae-word-blur' | 'ae-glow-drift' | 'fade-in' | 'none'
  - captionPosition: 'bottom' | 'middle' | 'top'
  - captionSize: 'sm' | 'md' | 'lg'
  - colorGrade: 'none' | 'speed-crisp' | 'viral-hdr' | 'crisp-punch' | 'cinematic' | 'warm-glow' | 'cool-neon' | 'high-contrast'
  - endingEffect: 'none' | 'busted' | 'wasted' | 'tbc'
  - onScreenTextStyle: 'white-box' | 'banner' | 'bold-white' | 'lime-box' | 'minimal' | 'ae-crimson-halo' | 'ae-white-halo' | 'ae-ember-red'
  - onScreenTextAnimation: 'pop' | 'slide-up' | 'zoom-slam' | 'glow' | 'typewriter' | 'ae-ember-type' | 'ae-crimson-split' | 'ae-word-blur' | 'ae-glow-drift' | 'fade-in' | 'none'
  - onScreenTextPosition: 'top' | 'upper-middle' | 'lower-middle'
- Return emphasisWords array aligned to beat index (0-based) for any beat where you highlight a power word.
- Return a concise 1-sentence summary describing the edits applied.`;

      const schema = {
        type: Type.OBJECT,
        properties: {
          summary: { type: Type.STRING },
          title: { type: Type.STRING },
          hook: { type: Type.STRING },
          startTime: { type: Type.NUMBER },
          endTime: { type: Type.NUMBER },
          aspectRatio: { type: Type.STRING },
          cropMode: { type: Type.STRING },
          captionStyle: { type: Type.STRING },
          captionMode: { type: Type.STRING },
          captionAnimation: { type: Type.STRING },
          captionPosition: { type: Type.STRING },
          captionSize: { type: Type.STRING },
          colorGrade: { type: Type.STRING },
          sharpness: { type: Type.NUMBER },
          beatPulse: { type: Type.BOOLEAN },
          impactShake: { type: Type.BOOLEAN },
          impactFlash: { type: Type.BOOLEAN },
          endingEffect: { type: Type.STRING },
          endingEmoji: { type: Type.STRING },
          pinnedTag: { type: Type.STRING },
          onScreenTextEnabled: { type: Type.BOOLEAN },
          onScreenTextStyle: { type: Type.STRING },
          onScreenTextAnimation: { type: Type.STRING },
          onScreenTextPosition: { type: Type.STRING },
          hookBannerText: { type: Type.STRING },
          emphasisWords: {
            type: Type.ARRAY,
            items: {
              type: Type.OBJECT,
              properties: {
                beatIndex: { type: Type.INTEGER },
                word: { type: Type.STRING },
              },
              required: ["beatIndex", "word"],
            },
          },
        },
        required: ["summary", "captionStyle", "captionMode", "captionAnimation"],
      };

      const response = await generateWithFallback(ai, {
        task: "editing_decisions",
        contents: prompt,
        config: {
          thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
          responseMimeType: "application/json",
          responseSchema: schema,
        },
      });

      const raw = JSON.parse((response.text ?? "{}").trim()) as Record<string, unknown>;
      const validStyles = [
        "hormozi",
        "speed-viral",
        "reaction-pop",
        "clean",
        "neon",
        "serif",
        "ae-crimson-halo",
        "ae-white-halo",
        "ae-ember-red",
        "none",
      ] as const;
      const validModes = ["phrase", "single-word"] as const;
      const validAnims = [
        "word-pop",
        "pop",
        "word-pill",
        "zoom-slam",
        "blur-slam",
        "bounce",
        "karaoke",
        "focus-blur",
        "glow-sweep",
        "glow",
        "flip-in",
        "slide-up",
        "typewriter",
        "ae-ember-type",
        "ae-crimson-split",
        "ae-word-blur",
        "ae-glow-drift",
        "fade-in",
        "neon-outline",
        "none",
      ] as const;
      const validPos = ["bottom", "middle", "top"] as const;
      const validSizes = ["sm", "md", "lg"] as const;
      const validRatios = ["9:16", "1:1", "16:9"] as const;
      const validCrops = ["fill", "fit", "split"] as const;
      const validGrades = ["none", "speed-crisp", "viral-hdr", "crisp-punch", "cinematic", "warm-glow", "cool-neon", "high-contrast"] as const;
      const validEndings = ["none", "busted", "wasted", "tbc"] as const;
      const validOsStyles = [
        "white-box",
        "banner",
        "bold-white",
        "lime-box",
        "minimal",
        "ae-crimson-halo",
        "ae-white-halo",
        "ae-ember-red",
      ] as const;
      const validOsAnims = [
        "pop",
        "slide-up",
        "zoom-slam",
        "glow",
        "typewriter",
        "ae-ember-type",
        "ae-crimson-split",
        "ae-word-blur",
        "ae-glow-drift",
        "fade-in",
        "none",
      ] as const;
      const validOsPos = ["top", "upper-middle", "lower-middle"] as const;

      const patch: Partial<ClipCandidate> = {};
      if (typeof raw.title === "string" && raw.title.trim()) patch.title = raw.title.trim();
      if (typeof raw.hook === "string" && raw.hook.trim()) patch.hook = raw.hook.trim();

      if (typeof raw.startTime === "number" && typeof raw.endTime === "number") {
        const ns = clamp(raw.startTime, 0, Math.max(0, project.duration - 2));
        const ne = clamp(raw.endTime, Math.min(project.duration, ns + 2), project.duration);
        patch.startTime = Number(ns.toFixed(2));
        patch.endTime = Number(ne.toFixed(2));
      }
      if (validRatios.includes(raw.aspectRatio as (typeof validRatios)[number])) {
        patch.aspectRatio = raw.aspectRatio as ClipCandidate["aspectRatio"];
      }
      if (validCrops.includes(raw.cropMode as (typeof validCrops)[number])) {
        patch.cropMode = raw.cropMode as ClipCandidate["cropMode"];
      }
      if (validStyles.includes(raw.captionStyle as (typeof validStyles)[number])) {
        patch.captionStyle = raw.captionStyle as ClipCandidate["captionStyle"];
      }
      if (validModes.includes(raw.captionMode as (typeof validModes)[number])) {
        patch.captionMode = raw.captionMode as ClipCandidate["captionMode"];
      }
      if (validAnims.includes(raw.captionAnimation as (typeof validAnims)[number])) {
        patch.captionAnimation = raw.captionAnimation as ClipCandidate["captionAnimation"];
      }
      if (validPos.includes(raw.captionPosition as (typeof validPos)[number])) {
        patch.captionPosition = raw.captionPosition as ClipCandidate["captionPosition"];
      }
      if (validSizes.includes(raw.captionSize as (typeof validSizes)[number])) {
        patch.captionSize = raw.captionSize as ClipCandidate["captionSize"];
      }
      if (validGrades.includes(raw.colorGrade as (typeof validGrades)[number])) {
        patch.colorGrade = raw.colorGrade as ClipCandidate["colorGrade"];
      }
      if (typeof raw.sharpness === "number") patch.sharpness = clamp(raw.sharpness, 0, 100);
      if (typeof raw.beatPulse === "boolean") patch.beatPulse = raw.beatPulse;
      if (typeof raw.impactShake === "boolean") patch.impactShake = raw.impactShake;
      if (typeof raw.impactFlash === "boolean") patch.impactFlash = raw.impactFlash;
      if (validEndings.includes(raw.endingEffect as (typeof validEndings)[number])) {
        patch.endingEffect = raw.endingEffect as ClipCandidate["endingEffect"];
      }
      if (typeof raw.endingEmoji === "string") patch.endingEmoji = raw.endingEmoji.trim().slice(0, 8);
      if (typeof raw.pinnedTag === "string") patch.pinnedTag = raw.pinnedTag.trim().slice(0, 24);
      if (typeof raw.onScreenTextEnabled === "boolean") {
        patch.onScreenTextEnabled = raw.onScreenTextEnabled;
      }
      if (validOsStyles.includes(raw.onScreenTextStyle as (typeof validOsStyles)[number])) {
        patch.onScreenTextStyle = raw.onScreenTextStyle as ClipCandidate["onScreenTextStyle"];
      }
      if (validOsAnims.includes(raw.onScreenTextAnimation as (typeof validOsAnims)[number])) {
        patch.onScreenTextAnimation = raw.onScreenTextAnimation as ClipCandidate["onScreenTextAnimation"];
      }
      if (validOsPos.includes(raw.onScreenTextPosition as (typeof validOsPos)[number])) {
        patch.onScreenTextPosition = raw.onScreenTextPosition as ClipCandidate["onScreenTextPosition"];
      }
      if (typeof raw.hookBannerText === "string" && raw.hookBannerText.trim()) {
        const effStart = patch.startTime ?? startTime;
        const effEnd = patch.endTime ?? endTime;
        patch.onScreenTextEnabled = true;
        patch.onScreenTexts = [
          {
            id: `ost_ai_${Date.now().toString(36)}`,
            text: raw.hookBannerText.trim(),
            start: effStart,
            end: Number(Math.min(effEnd, effStart + 4.5).toFixed(2)),
          },
        ];
      }
      if (Array.isArray(raw.emphasisWords) && captions.length > 0) {
        const emphMap = new Map<number, string>();
        for (const item of raw.emphasisWords as Array<{ beatIndex?: number; word?: string }>) {
          if (typeof item?.beatIndex === "number" && typeof item?.word === "string" && item.word.trim()) {
            emphMap.set(item.beatIndex, item.word.trim());
          }
        }
        if (emphMap.size > 0) {
          patch.captions = captions.map((b, idx) =>
            emphMap.has(idx) ? { ...b, emphasisWord: emphMap.get(idx) } : b
          );
        }
      }

      const existing = project.clips.find((c) => c.id === req.params.clipId);
      if (existing) {
        Object.assign(existing, patch);
        saveProjects();
      }

      res.json({
        summary: String(raw.summary || "Applied AI clip polish.").trim(),
        patch,
      });
    } catch (err) {
      console.error("AI edit error:", err);
      res.status(500).json({ error: formatGeminiError(err, "Failed to apply AI clip edits.") });
    }
  });

  interface ExportJobState {
    status: "running" | "done" | "error";
    stage: string;
    export?: ExportRecord;
    error?: string;
    updatedAt: number;
  }
  const exportJobs = new Map<string, ExportJobState>();

  async function renderClipExport(
    project: ProjectInternal,
    payload: Record<string, unknown>,
    onStage?: (stage: string) => void
  ): Promise<ExportRecord> {
    const {
      clipId,
      title = "Clip",
      startTime,
      endTime,
      aspectRatio = "9:16",
      cropMode = "fill",
      focusX = 0.5,
      splitSource = "self",
      splitSecondaryProjectId = "",
      splitRatio = 0.42,
      splitDivider = true,
      splitTopCrop = { x: 0.5, y: 0.25, zoom: 1 },
      splitBottomCrop = { x: 0.5, y: 0.72, zoom: 1 },
      colorGrade = "none",
      sharpness = 0,
      ccBrightness = 0,
      ccContrast = 0,
      ccSaturation = 0,
      beatPulse = false,
      impactShake = false,
      impactFlash = false,
      impactFlashMode = "auto",
      endingEffect = "none",
      endingEmoji = "",
      pinnedTag = "",
      watermark,
      captionStyle = "hormozi",
      captionAnimation = "word-pop",
      captionMode = "phrase",
      captionOffset = 0,
      captionPosition = "bottom",
      captionSize = "md",
      neonOutlineConfig,
      onScreenTextEnabled = false,
      onScreenTextStyle = "white-box",
      onScreenTextAnimation = "none",
      onScreenTextPosition = "top",
      onScreenTextX,
      onScreenTextY,
      onScreenTexts = [],
      sfxEnabled = false,
      sfxVolume = 1,
      sfxCues = [],
      quality = "720p",
      captions = [],
    } = payload as {
      clipId: string;
      title?: string;
      startTime: number;
      endTime: number;
      aspectRatio?: "9:16" | "1:1" | "16:9";
      cropMode?: "fill" | "fit" | "split";
      focusX?: number;
      splitSource?: "self" | "project";
      splitSecondaryProjectId?: string;
      splitRatio?: number;
      splitDivider?: boolean;
      splitTopCrop?: SplitRegionConfig;
      splitBottomCrop?: SplitRegionConfig;
      colorGrade?: "none" | "speed-crisp" | "viral-hdr" | "crisp-punch" | "cinematic" | "warm-glow" | "cool-neon" | "high-contrast";
      sharpness?: number;
      ccBrightness?: number;
      ccContrast?: number;
      ccSaturation?: number;
      beatPulse?: boolean;
      impactShake?: boolean;
      impactFlash?: boolean;
      impactFlashMode?: "auto" | "green" | "red";
      endingEffect?: "none" | "busted" | "wasted" | "tbc";
      endingEmoji?: string;
      pinnedTag?: string;
      watermark?: WatermarkConfig;
      captionStyle?:
        | "hormozi"
        | "speed-viral"
        | "reaction-pop"
        | "clean"
        | "neon"
        | "serif"
        | "ae-crimson-halo"
        | "ae-white-halo"
        | "ae-ember-red"
        | "ae-glow"
        | "ae-amber"
        | "ae-cyan"
        | "ae-violet"
        | "ae-emerald"
        | "ae-crimson"
        | "none";
      captionAnimation?:
        | "word-pop"
        | "pop"
        | "word-pill"
        | "zoom-slam"
        | "blur-slam"
        | "bounce"
        | "karaoke"
        | "focus-blur"
        | "glow-sweep"
        | "glow"
        | "flip-in"
        | "slide-up"
        | "typewriter"
        | "ae-ember-type"
        | "ae-crimson-split"
        | "ae-word-blur"
        | "ae-glow-drift"
        | "ae-glow-fade"
        | "ae-grow"
        | "ae-bloom-grow"
        | "fade-in"
        | "ae-tracking"
        | "ae-char-wave"
        | "ae-skew-wipe"
        | "ae-glitch"
        | "ae-swirl-in"
        | "ae-wipe-reveal"
        | "ae-word-snap"
        | "ae-cinematic-fade"
        | "ae-drip-glow"
        | "neon-outline"
        | "none";
      captionMode?: "phrase" | "single-word";
      captionOffset?: number;
      captionPosition?: "bottom" | "middle" | "top";
      captionSize?: "sm" | "md" | "lg";
      neonOutlineConfig?: NeonOutlineConfig;
      onScreenTextEnabled?: boolean;
      onScreenTextStyle?:
        | "white-box"
        | "banner"
        | "bold-white"
        | "lime-box"
        | "minimal"
        | "ae-crimson-halo"
        | "ae-white-halo"
        | "ae-ember-red"
        | "ae-glow"
        | "ae-amber"
        | "ae-cyan"
        | "ae-violet"
        | "ae-emerald"
        | "ae-crimson";
      onScreenTextAnimation?:
        | "pop"
        | "slide-up"
        | "zoom-slam"
        | "glow"
        | "typewriter"
        | "ae-ember-type"
        | "ae-crimson-split"
        | "ae-word-blur"
        | "ae-glow-drift"
        | "ae-glow-fade"
        | "ae-grow"
        | "ae-bloom-grow"
        | "fade-in"
        | "ae-tracking"
        | "ae-char-wave"
        | "ae-skew-wipe"
        | "ae-glitch"
        | "ae-swirl-in"
        | "ae-wipe-reveal"
        | "ae-word-snap"
        | "ae-cinematic-fade"
        | "ae-drip-glow"
        | "none";
      onScreenTextPosition?: "top" | "upper-middle" | "lower-middle";
      onScreenTextX?: number;
      onScreenTextY?: number;
      onScreenTexts?: OnScreenTextItem[];
      sfxEnabled?: boolean;
      sfxVolume?: number;
      sfxCues?: SfxCue[];
      quality?: "720p" | "1080p";
      captions?: CaptionBeat[];
    };

    const safeStart = clamp(Number(startTime) || 0, 0, Math.max(0, project.duration - 0.5));
    const safeEnd = clamp(Number(endTime) || project.duration, safeStart + 0.5, project.duration);
    const clipDur = Number((safeEnd - safeStart).toFixed(2));
    const safeSplitRatio = clamp(Number(splitRatio) || 0.42, 0.25, 0.75);

    const { outW, outH } = getOutputDimensions(aspectRatio, quality);
    const exportId = `exp_${crypto.randomBytes(4).toString("hex")}`;
    const slug =
      String(title)
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, "-")
        .replace(/^-|-$/g, "")
        .slice(0, 32) || "clip";
    const filename = `${slug}-${aspectRatio.replace(":", "x")}-${exportId}.mp4`;
    const outPath = path.join(EXPORT_DIR, filename);

    const safeWatermark: WatermarkConfig | undefined =
      watermark && typeof watermark === "object" && watermark.enabled
        ? {
            enabled: true,
            type: watermark.type === "image" ? "image" : "text",
            text: typeof watermark.text === "string" ? watermark.text.trim().slice(0, 40) : "",
            imageDataUrl:
              typeof watermark.imageDataUrl === "string" ? watermark.imageDataUrl : undefined,
            position: (["top-left", "top-right", "bottom-left", "bottom-right", "center"] as const).includes(
              watermark.position
            )
              ? watermark.position
              : "bottom-right",
            opacity: clamp(Number(watermark.opacity ?? 0.75), 0.1, 1.0),
            scale: clamp(Number(watermark.scale ?? 1.0), 0.5, 2.0),
          }
        : undefined;

    const hasCaptions =
      (captionStyle !== "none" || captionAnimation === "neon-outline") &&
      Array.isArray(captions) &&
      captions.length > 0;
    const hasOnScreen =
      Boolean(onScreenTextEnabled) &&
      Array.isArray(onScreenTexts) &&
      onScreenTexts.some((t) => Boolean(t?.text?.trim()));
    const hasEndingStamp = endingEffect && endingEffect !== "none" && clipDur >= 2.2;
    const hasPinnedTag = Boolean(pinnedTag && pinnedTag.trim());
    const hasTextWatermark = Boolean(
      safeWatermark?.enabled && safeWatermark.type === "text" && safeWatermark.text
    );

    const masterSfxVolume = clamp(Number(sfxVolume ?? 1), 0, 1.5);
    const activeSfxCues =
      sfxEnabled && masterSfxVolume > 0.01 && Array.isArray(sfxCues)
        ? sfxCues
            .map((cue) => {
              const sfxPath = SFX_PATH_BY_ID.get(String(cue?.sfxId || ""));
              if (!sfxPath || !fs.existsSync(sfxPath)) return null;
              const relSec = Number(cue.time) - safeStart;
              if (!Number.isFinite(relSec) || relSec < -0.15 || relSec > clipDur - 0.05) return null;
              return {
                sfxPath,
                delayMs: Math.max(0, Math.round(relSec * 1000)),
                volume: clamp(Number(cue.volume ?? 0.9) * masterSfxVolume, 0, 2.0),
              };
            })
            .filter((x): x is { sfxPath: string; delayMs: number; volume: number } => Boolean(x))
            .slice(0, 12)
        : [];

    onStage?.("Building captions, graphics & timeline filters...");
    let assPath: string | null = null;
    let wmPath: string | null = null;
    try {
      if (hasCaptions || hasOnScreen || hasEndingStamp || hasPinnedTag || hasTextWatermark) {
        const assContent = buildAssContent({
          outW,
          outH,
          style: captionStyle,
          animation: captionAnimation,
          mode: captionMode,
          offset: Number(captionOffset) || 0,
          position: captionPosition,
          size: captionSize,
          neonOutlineConfig,
          clipStart: safeStart,
          clipEnd: safeEnd,
          captions,
          onScreenTextEnabled: Boolean(onScreenTextEnabled),
          onScreenTextStyle,
          onScreenTextAnimation,
          onScreenTextPosition,
          onScreenTextX: typeof onScreenTextX === "number" ? onScreenTextX : undefined,
          onScreenTextY: typeof onScreenTextY === "number" ? onScreenTextY : undefined,
          onScreenTexts,
          splitRatio: cropMode === "split" ? safeSplitRatio : undefined,
          endingEffect,
          endingEmoji,
          pinnedTag,
          watermark: safeWatermark,
        });
        assPath = path.join(EXPORT_DIR, `${exportId}.ass`);
        fs.writeFileSync(assPath, assContent, "utf-8");
      }

      if (safeWatermark?.enabled && safeWatermark.type === "image" && safeWatermark.imageDataUrl) {
        const m = safeWatermark.imageDataUrl.match(
          /^data:image\/(png|jpeg|jpg|webp)(?:;[^;,]+)*;base64,([A-Za-z0-9+/=\s]+)$/i
        );
        if (m) {
          const imgBuf = Buffer.from(m[2].replace(/\s+/g, ""), "base64");
          if (imgBuf.length > 0 && imgBuf.length <= 3 * 1024 * 1024) {
            const ext = m[1].toLowerCase() === "jpeg" ? "jpg" : m[1].toLowerCase();
            wmPath = path.join(EXPORT_DIR, `wm_${exportId}.${ext}`);
            fs.writeFileSync(wmPath, imgBuf);
          }
        }
      }

      if (!RESOLVED_FONTS_DIR) {
        ensureFfmpegFonts();
      }
      const escapedAss = assPath
        ? assPath.replace(/\\/g, "/").replace(/:/g, "\\:").replace(/'/g, "\\'")
        : null;
      const escapedFontsDir = RESOLVED_FONTS_DIR
        ? RESOLVED_FONTS_DIR.replace(/\\/g, "/").replace(/:/g, "\\:").replace(/'/g, "\\'")
        : null;

      // Two-stage sample-accurate seek + PTS reset ensures audio, video, and ASS subtitles align to 0.000s
      const fastSeek = Math.max(0, safeStart - 2);
      const fineSeek = safeStart - fastSeek;

      const secondaryProj =
        cropMode === "split" && splitSource === "project" && splitSecondaryProjectId
          ? projects.get(splitSecondaryProjectId)
          : undefined;
      const hasSecondaryInput = Boolean(secondaryProj && fs.existsSync(secondaryProj.filePath));

      const args: string[] = [
        "-y",
        "-ss",
        fastSeek.toFixed(3),
        "-i",
        project.filePath,
      ];

      if (hasSecondaryInput && secondaryProj) {
        args.push("-stream_loop", "-1", "-t", (clipDur + 1).toFixed(3), "-i", secondaryProj.filePath);
      }

      const baseInputCount = hasSecondaryInput && secondaryProj ? 2 : 1;
      const wmInputIdx = wmPath ? baseInputCount : -1;
      if (wmPath) {
        args.push("-i", wmPath);
      }
      const sfxInputStart = baseInputCount + (wmPath ? 1 : 0);
      for (const sfx of activeSfxCues) {
        args.push("-i", sfx.sfxPath);
      }

      const sfxFlashEvents: Array<{ time: number; color: "green" | "red" }> =
        sfxEnabled && Array.isArray(sfxCues)
          ? sfxCues
              .map((cue) => {
                if (cue?.flashColor !== "green" && cue?.flashColor !== "red") return null;
                const relSec = Number(cue.time) - safeStart;
                if (!Number.isFinite(relSec) || relSec < -0.1 || relSec > clipDur - 0.02) return null;
                return { time: Math.max(0, relSec), color: cue.flashColor };
              })
              .filter((x): x is { time: number; color: "green" | "red" } => Boolean(x))
              .slice(0, 12)
          : [];

      const pulseTimes = computePulseTimestamps(captions, safeStart, safeEnd);
      const fxFilters = buildViralFxFilters({
        outW,
        outH,
        fps: project.fps || 30,
        clipDur,
        colorGrade,
        sharpness,
        ccBrightness,
        ccContrast,
        ccSaturation,
        beatPulse: Boolean(beatPulse),
        impactShake: Boolean(impactShake),
        impactFlash: Boolean(impactFlash),
        impactFlashMode: impactFlashMode === "green" || impactFlashMode === "red" ? impactFlashMode : "auto",
        sfxFlashEvents,
        endingEffect,
        pulseTimes,
      });
      const fxChain = fxFilters.length > 0 ? `,${fxFilters.join(",")}` : "";
      const subSuffix = escapedAss
        ? `,ass='${escapedAss}'${escapedFontsDir ? `:fontsdir='${escapedFontsDir}'` : ""}`
        : "";

      const applyWatermarkAndSubs = (baseChainWithOutLabel: string, baseLabel: string): string => {
        if (!wmPath || wmInputIdx < 0 || !safeWatermark) {
          return `${baseChainWithOutLabel}`;
        }
        const wmW = even(clamp(Math.round(outW * 0.18 * safeWatermark.scale), 32, Math.round(outW * 0.72)));
        const margin = Math.round(Math.min(outW, outH) * 0.045);
        const pos = safeWatermark.position;
        const overlayCoords =
          pos === "top-left"
            ? `${margin}:${margin}`
            : pos === "top-right"
            ? `W-w-${margin}:${margin}`
            : pos === "bottom-left"
            ? `${margin}:H-h-${margin}`
            : pos === "center"
            ? `(W-w)/2:(H-h)/2`
            : `W-w-${margin}:H-h-${margin}`;
        const alphaFilter =
          safeWatermark.opacity < 0.99
            ? `,format=rgba,colorchannelmixer=aa=${safeWatermark.opacity.toFixed(2)}`
            : ",format=rgba";
        return `${baseChainWithOutLabel};[${wmInputIdx}:v]scale=${wmW}:-1${alphaFilter}[wm];[${baseLabel}][wm]overlay=${overlayCoords},format=yuv420p${subSuffix}[vout]`;
      };

      const targetExportFps = Math.round(clamp(project.fps || 30, 24, 60));
      const needsEarlyFpsCap = (project.fps || 30) > 62;
      const trim0 = needsEarlyFpsCap
        ? `trim=start=${fineSeek.toFixed(3)}:duration=${clipDur.toFixed(3)},fps=${targetExportFps},setpts=PTS-STARTPTS`
        : `trim=start=${fineSeek.toFixed(3)}:duration=${clipDur.toFixed(3)},setpts=PTS-STARTPTS`;
      const atrim0 = `atrim=start=${fineSeek.toFixed(3)}:duration=${clipDur.toFixed(3)},asetpts=PTS-STARTPTS`;

      let videoFilterGraph = "";
      let useSimpleVf = false;
      let simpleVfStr = "";

      if (cropMode === "split") {
        const topH = even(clamp(outH * safeSplitRatio, 120, outH - 120));
        const botH = outH - topH;
        const topCropFilter = computeRegionCropFilter(
          project.width,
          project.height,
          outW,
          topH,
          splitTopCrop
        );
        const dividerFilter =
          splitDivider !== false
            ? `,drawbox=x=0:y=${Math.max(0, topH - 3)}:w=${outW}:h=6:color=0x090D11@0.92:t=fill`
            : "";

        if (hasSecondaryInput && secondaryProj) {
          const splitFps = targetExportFps;
          const botCropFilter = computeRegionCropFilter(
            secondaryProj.width,
            secondaryProj.height,
            outW,
            botH,
            splitBottomCrop
          );
          if (wmPath) {
            videoFilterGraph = applyWatermarkAndSubs(
              `[0:v]${trim0},fps=${splitFps},${topCropFilter}[top];[1:v]trim=duration=${clipDur.toFixed(3)},setpts=PTS-STARTPTS,fps=${splitFps},${botCropFilter}[bot];[top][bot]vstack=inputs=2${dividerFilter}${fxChain}[vbase]`,
              "vbase"
            );
          } else {
            videoFilterGraph = `[0:v]${trim0},fps=${splitFps},${topCropFilter}[top];[1:v]trim=duration=${clipDur.toFixed(3)},setpts=PTS-STARTPTS,fps=${splitFps},${botCropFilter}[bot];[top][bot]vstack=inputs=2${dividerFilter}${fxChain}${subSuffix}[vout]`;
          }
        } else {
          const botCropFilter = computeRegionCropFilter(
            project.width,
            project.height,
            outW,
            botH,
            splitBottomCrop
          );
          if (wmPath) {
            videoFilterGraph = applyWatermarkAndSubs(
              `[0:v]${trim0},split=2[top_src][bot_src];[top_src]${topCropFilter}[top];[bot_src]${botCropFilter}[bot];[top][bot]vstack=inputs=2${dividerFilter}${fxChain}[vbase]`,
              "vbase"
            );
          } else {
            videoFilterGraph = `[0:v]${trim0},split=2[top_src][bot_src];[top_src]${topCropFilter}[top];[bot_src]${botCropFilter}[bot];[top][bot]vstack=inputs=2${dividerFilter}${fxChain}${subSuffix}[vout]`;
          }
        }
      } else if (cropMode === "fit") {
        const { bgFilter, fgScale } = computeFitOverlayFilter(
          project.width,
          project.height,
          outW,
          outH
        );
        if (wmPath) {
          videoFilterGraph = applyWatermarkAndSubs(
            `[0:v]${trim0},split=2[bg_src][fg_src];[bg_src]${bgFilter}[bg];[fg_src]${fgScale}[fg];[bg][fg]overlay=(W-w)/2:(H-h)/2,format=yuv420p${fxChain}[vbase]`,
            "vbase"
          );
        } else {
          videoFilterGraph = `[0:v]${trim0},split=2[bg_src][fg_src];[bg_src]${bgFilter}[bg];[fg_src]${fgScale}[fg];[bg][fg]overlay=(W-w)/2:(H-h)/2,format=yuv420p${fxChain}${subSuffix}[vout]`;
        }
      } else {
        const cropFilter = computeFillCropFilter(
          project.width,
          project.height,
          outW,
          outH,
          focusX
        );
        if (wmPath) {
          videoFilterGraph = applyWatermarkAndSubs(
            `[0:v]${trim0},${cropFilter}${fxChain}[vbase]`,
            "vbase"
          );
        } else {
          simpleVfStr = `${trim0},${cropFilter}${fxChain}${subSuffix}`;
          if (activeSfxCues.length > 0) {
            videoFilterGraph = `[0:v]${simpleVfStr}[vout]`;
          } else {
            useSimpleVf = true;
          }
        }
      }

      if (activeSfxCues.length > 0) {
        const filterParts: string[] = [videoFilterGraph];
        if (project.hasAudio) {
          filterParts.push(
            `[0:a]${atrim0},aformat=sample_fmts=fltp:sample_rates=44100:channel_layouts=stereo[basea]`
          );
        } else {
          filterParts.push(
            `anullsrc=channel_layout=stereo:sample_rate=44100,atrim=duration=${clipDur.toFixed(3)}[basea]`
          );
        }

        const sfxLabels: string[] = [];
        activeSfxCues.forEach((sfx, idx) => {
          const inputIdx = sfxInputStart + idx;
          const label = `[sfx${idx}]`;
          sfxLabels.push(label);
          filterParts.push(
            `[${inputIdx}:a]aformat=sample_fmts=fltp:sample_rates=44100:channel_layouts=stereo,volume=${sfx.volume.toFixed(2)},adelay=${sfx.delayMs}|${sfx.delayMs}[sfx${idx}]`
          );
        });

        filterParts.push(
          `[basea]${sfxLabels.join("")}amix=inputs=${1 + activeSfxCues.length}:duration=first:dropout_transition=0:normalize=0[aout]`
        );

        args.push(
          "-filter_complex",
          filterParts.join(";"),
          "-map",
          "[vout]",
          "-map",
          "[aout]",
          "-t",
          clipDur.toFixed(3)
        );
      } else if (useSimpleVf) {
        args.push("-vf", simpleVfStr);
        if (project.hasAudio) {
          args.push("-af", atrim0);
        }
        args.push("-t", clipDur.toFixed(3));
      } else {
        if (project.hasAudio) {
          args.push(
            "-filter_complex",
            `${videoFilterGraph};[0:a]${atrim0}[aout]`,
            "-map",
            "[vout]",
            "-map",
            "[aout]",
            "-t",
            clipDur.toFixed(3)
          );
        } else {
          args.push("-filter_complex", videoFilterGraph, "-map", "[vout]", "-t", clipDur.toFixed(3));
        }
      }

      args.push(
        "-threads",
        "0",
        "-filter_threads",
        "0",
        "-filter_complex_threads",
        "0",
        "-c:v",
        "libx264",
        "-preset",
        "veryfast",
        "-profile:v",
        "high",
        "-level",
        "4.1",
        "-crf",
        "19",
        "-pix_fmt",
        "yuv420p",
        "-color_range",
        "tv",
        "-colorspace",
        "bt709",
        "-color_primaries",
        "bt709",
        "-color_trc",
        "bt709",
        "-c:a",
        "aac",
        "-b:a",
        "128k",
        "-movflags",
        "+faststart",
        outPath
      );

      onStage?.(
        activeSfxCues.length > 0
          ? "Rendering MP4 with effects, captions & Auto-SFX..."
          : "Rendering MP4 with framing, FX & captions..."
      );

      await runFfmpeg(args);

      const stat = fs.statSync(outPath);
      const record: ExportRecord = {
        id: exportId,
        userId: project.userId,
        projectId: project.id,
        projectTitle: project.originalName,
        clipId: clipId || "custom",
        clipTitle: String(title),
        filename,
        downloadUrl: `/api/exports/${filename}?download=1`,
        previewUrl: `/api/exports/${filename}`,
        aspectRatio,
        cropMode,
        captionStyle,
        quality,
        duration: clipDur,
        sizeBytes: stat.size,
        createdAt: new Date().toISOString(),
      };

      exportsList.unshift(record);
      saveExports();
      return toPublicExport(record) as ExportRecord;
    } finally {
      if (assPath && fs.existsSync(assPath)) {
        try {
          fs.unlinkSync(assPath);
        } catch {
          // ignore
        }
      }
      if (wmPath && fs.existsSync(wmPath)) {
        try {
          fs.unlinkSync(wmPath);
        } catch {
          // ignore
        }
      }
    }
  }

  app.post("/api/videos/:id/export", async (req, res) => {
    const project = projects.get(req.params.id);
    if (!project || !fs.existsSync(project.filePath)) {
      res.status(404).json({ error: "Source video not found." });
      return;
    }

    if (req.query.async === "1") {
      const jobId = `job_${crypto.randomBytes(6).toString("hex")}`;
      exportJobs.set(jobId, {
        status: "running",
        stage: "Preparing FFmpeg render...",
        updatedAt: Date.now(),
      });
      res.status(202).json({
        jobId,
        status: "running",
        stage: "Preparing FFmpeg render...",
      });

      renderClipExport(project, req.body || {}, (stage) => {
        const cur = exportJobs.get(jobId);
        if (cur) {
          cur.stage = stage;
          cur.updatedAt = Date.now();
        }
      })
        .then((record) => {
          exportJobs.set(jobId, {
            status: "done",
            stage: "Render complete!",
            export: record,
            updatedAt: Date.now(),
          });
        })
        .catch((err) => {
          console.error("Async export error:", err);
          const message = err instanceof Error ? err.message : "Failed to render MP4 clip.";
          exportJobs.set(jobId, {
            status: "error",
            stage: "Export failed",
            error: message,
            updatedAt: Date.now(),
          });
        });
      return;
    }

    try {
      const record = await renderClipExport(project, req.body || {});
      res.json({ export: record });
    } catch (err) {
      console.error("Export error:", err);
      const message = err instanceof Error ? err.message : "Failed to render MP4 clip.";
      res.status(500).json({ error: message });
    }
  });

  app.get("/api/videos/:id/export/:jobId/status", (req, res) => {
    const job = exportJobs.get(req.params.jobId);
    if (!job) {
      res.status(404).json({ error: "Export job not found or expired." });
      return;
    }
    res.json(job);
  });

  const handleExportDownload = (req: express.Request, res: express.Response) => {
    const safeName = path.basename(req.params.filename);
    const matchingExport = exportsList.find((e) => e.filename === safeName);
    if (matchingExport?.userId) {
      const { user } = resolveRequestAuth(req);
      if (!user || user.id !== matchingExport.userId) {
        res.status(403).json({ error: "Please sign in to access this export." });
        return;
      }
    }
    const filePath = path.join(EXPORT_DIR, safeName);
    if (!fs.existsSync(filePath)) {
      res.status(404).json({ error: "Exported file not found." });
      return;
    }
    streamFileWithRange(req, res, filePath, "video/mp4", {
      downloadName: req.query.download === "1" ? safeName : undefined,
      cacheControl: "no-store",
    });
  };
  app.head("/api/exports/:filename", handleExportDownload);
  app.get("/api/exports/:filename", handleExportDownload);

  app.delete("/api/exports/:id", (req, res) => {
    const idx = exportsList.findIndex((e) => e.id === req.params.id);
    if (idx === -1) {
      res.status(404).json({ error: "Export not found." });
      return;
    }
    const target = exportsList[idx];
    if (target.userId) {
      const { user } = resolveRequestAuth(req);
      if (!user || user.id !== target.userId) {
        res.status(403).json({ error: "Please sign in to delete this export." });
        return;
      }
    }
    const [removed] = exportsList.splice(idx, 1);
    try {
      const filePath = path.join(EXPORT_DIR, path.basename(removed.filename));
      if (fs.existsSync(filePath)) fs.unlinkSync(filePath);
    } catch {
      // ignore fs cleanup
    }
    saveExports();
    res.json({ ok: true });
  });

  app.delete("/api/videos/:id", (req, res) => {
    const project = projects.get(req.params.id);
    if (!project) {
      res.status(404).json({ error: "Project not found." });
      return;
    }
    try {
      if (fs.existsSync(project.filePath)) fs.unlinkSync(project.filePath);
      const projWorkDir = path.join(WORK_DIR, project.id);
      if (fs.existsSync(projWorkDir)) fs.rmSync(projWorkDir, { recursive: true, force: true });
    } catch {
      // ignore fs cleanup issues
    }
    projects.delete(project.id);
    saveProjects();
    res.json({ ok: true });
  });

  // Persist clip edits (trim, style, caption edits)
  app.put("/api/videos/:id/clips", (req, res) => {
    const project = projects.get(req.params.id);
    if (!project) {
      res.status(404).json({ error: "Project not found." });
      return;
    }
    if (Array.isArray(req.body?.clips)) {
      project.clips = req.body.clips;
      saveProjects();
    }
    res.json({ project: toPublicProject(project) });
  });

  // Always return JSON for /api errors (never Express default HTML error pages)
  app.use(
    "/api",
    (
      err: unknown,
      _req: express.Request,
      res: express.Response,
      _next: express.NextFunction
    ) => {
      console.error("API error:", err);
      const status =
        typeof (err as { status?: number })?.status === "number"
          ? (err as { status: number }).status
          : 500;
      const message = err instanceof Error ? err.message : "Unexpected server error.";
      res.status(status).json({ error: message });
    }
  );

  if (process.env.NODE_ENV !== "production") {
    const { createServer: createViteServer } = await import("vite");
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: "spa",
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(process.cwd(), "dist");
    app.use(express.static(distPath));
    app.get("*", (_req, res) => {
      res.sendFile(path.join(distPath, "index.html"));
    });
  }

  app.listen(PORT, "0.0.0.0", () => {
    console.log(`KlipCut Studio server running on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error("Failed to start server:", err);
  process.exit(1);
});
