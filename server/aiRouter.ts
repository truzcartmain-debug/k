import { GoogleGenAI, Type } from "@google/genai";

export type AiProvider = "gemini" | "openai" | "groq";

export type AiTaskType =
  | "video_analysis"
  | "audio_transcription"
  | "caption_generation"
  | "editing_decisions"
  | "text_generation"
  | "tts";

export interface InlinePart {
  inlineData: {
    mimeType: string;
    data: string;
  };
}

export interface FileDataPart {
  fileData: {
    mimeType: string;
    fileUri: string;
  };
}

export interface TextPart {
  text: string;
}

export type UnifiedPart = InlinePart | FileDataPart | TextPart;

export interface ModelSpec {
  id: string;
  label: string;
  provider: AiProvider;
  description: string;
  tasks: AiTaskType[];
  supportsText: boolean;
  supportsJson: boolean;
  supportsVision: boolean;
  maxImages?: number;
  supportsAudioInput: boolean;
  supportsAudioTranscription: boolean;
  supportsTts: boolean;
  supportsThinkingLevel?: boolean;
  requiresV1Beta?: boolean;
  /** Optional relative speed/quality metadata for diagnostics */
  tier: "flagship" | "fast" | "specialized";
}

export const MODEL_REGISTRY: Record<string, ModelSpec> = {
  "gemini-4-hydrogen": {
    id: "gemini-4-hydrogen",
    label: "Gemini 4 Flash",
    provider: "gemini",
    description: "Multimodal video frames, native audio listening & structured JSON",
    tasks: ["video_analysis", "caption_generation", "editing_decisions", "text_generation", "audio_transcription"],
    supportsText: true,
    supportsJson: true,
    supportsVision: true,
    supportsAudioInput: true,
    supportsAudioTranscription: true,
    supportsTts: false,
    supportsThinkingLevel: true,
    tier: "flagship",
  },
  "gemini-3.8-flash": {
    id: "gemini-3.8-flash",
    label: "Gemini 3.8 Flash",
    provider: "gemini",
    description: "Fast multimodal Gemini 3.8 Flash with native audio & vision",
    tasks: ["video_analysis", "caption_generation", "editing_decisions", "text_generation", "audio_transcription"],
    supportsText: true,
    supportsJson: true,
    supportsVision: true,
    supportsAudioInput: true,
    supportsAudioTranscription: true,
    supportsTts: false,
    supportsThinkingLevel: true,
    tier: "fast",
  },
  "gemini-3.1-flash-lite": {
    id: "gemini-3.1-flash-lite",
    label: "Gemini 3.1 Flash Lite",
    provider: "gemini",
    description: "Low-latency Gemini 3.1 Flash Lite with multimodal vision, audio & JSON support",
    tasks: ["video_analysis", "caption_generation", "editing_decisions", "text_generation", "audio_transcription"],
    supportsText: true,
    supportsJson: true,
    supportsVision: true,
    supportsAudioInput: true,
    supportsAudioTranscription: true,
    supportsTts: false,
    supportsThinkingLevel: true,
    tier: "fast",
  },
  "gemini-3.5-transcribe": {
    id: "gemini-3.5-transcribe",
    label: "Gemini 3.5 Transcribe",
    provider: "gemini",
    description: "Dedicated verbatim speech transcription model",
    tasks: ["audio_transcription"],
    supportsText: false,
    supportsJson: false,
    supportsVision: false,
    supportsAudioInput: false,
    supportsAudioTranscription: true,
    supportsTts: false,
    requiresV1Beta: true,
    tier: "specialized",
  },
  "gemini-3.8-flash-lite-tts": {
    id: "gemini-3.8-flash-lite-tts",
    label: "Gemini 3.8 Flash Lite TTS",
    provider: "gemini",
    description: "Natural voiceover text-to-speech synthesis",
    tasks: ["tts"],
    supportsText: false,
    supportsJson: false,
    supportsVision: false,
    supportsAudioInput: false,
    supportsAudioTranscription: false,
    supportsTts: true,
    tier: "specialized",
  },
  "gpt-4o": {
    id: "gpt-4o",
    label: "OpenAI GPT-4o",
    provider: "openai",
    description: "High-accuracy multimodal vision & complex editing reasoning",
    tasks: ["video_analysis", "caption_generation", "editing_decisions", "text_generation"],
    supportsText: true,
    supportsJson: true,
    supportsVision: true,
    supportsAudioInput: false,
    supportsAudioTranscription: false,
    supportsTts: false,
    tier: "flagship",
  },
  "gpt-4o-mini": {
    id: "gpt-4o-mini",
    label: "OpenAI GPT-4o Mini",
    provider: "openai",
    description: "Fast structured JSON, visual captions & copywriting",
    tasks: ["video_analysis", "caption_generation", "editing_decisions", "text_generation"],
    supportsText: true,
    supportsJson: true,
    supportsVision: true,
    supportsAudioInput: false,
    supportsAudioTranscription: false,
    supportsTts: false,
    tier: "fast",
  },
  "gpt-4o-mini-transcribe": {
    id: "gpt-4o-mini-transcribe",
    label: "OpenAI GPT-4o Mini Transcribe",
    provider: "openai",
    description: "High-accuracy multilingual speech-to-text",
    tasks: ["audio_transcription"],
    supportsText: false,
    supportsJson: false,
    supportsVision: false,
    supportsAudioInput: false,
    supportsAudioTranscription: true,
    supportsTts: false,
    tier: "specialized",
  },
  "whisper-1": {
    id: "whisper-1",
    label: "OpenAI Whisper-1",
    provider: "openai",
    description: "Proven OpenAI speech transcription fallback",
    tasks: ["audio_transcription"],
    supportsText: false,
    supportsJson: false,
    supportsVision: false,
    supportsAudioInput: false,
    supportsAudioTranscription: true,
    supportsTts: false,
    tier: "specialized",
  },
  "gpt-4o-mini-tts": {
    id: "gpt-4o-mini-tts",
    label: "OpenAI GPT-4o Mini TTS",
    provider: "openai",
    description: "High-clarity OpenAI text-to-speech",
    tasks: ["tts"],
    supportsText: false,
    supportsJson: false,
    supportsVision: false,
    supportsAudioInput: false,
    supportsAudioTranscription: false,
    supportsTts: true,
    tier: "specialized",
  },
  "tts-1": {
    id: "tts-1",
    label: "OpenAI TTS-1",
    provider: "openai",
    description: "Fast OpenAI speech synthesis fallback",
    tasks: ["tts"],
    supportsText: false,
    supportsJson: false,
    supportsVision: false,
    supportsAudioInput: false,
    supportsAudioTranscription: false,
    supportsTts: true,
    tier: "specialized",
  },
  "whisper-large-v3-turbo": {
    id: "whisper-large-v3-turbo",
    label: "Groq Whisper Large V3 Turbo",
    provider: "groq",
    description: "Ultra-fast high-accuracy speech transcription on Groq LPU",
    tasks: ["audio_transcription"],
    supportsText: false,
    supportsJson: false,
    supportsVision: false,
    supportsAudioInput: false,
    supportsAudioTranscription: true,
    supportsTts: false,
    tier: "specialized",
  },
  "whisper-large-v3": {
    id: "whisper-large-v3",
    label: "Groq Whisper Large V3",
    provider: "groq",
    description: "Maximum-accuracy multilingual Whisper transcription on Groq",
    tasks: ["audio_transcription"],
    supportsText: false,
    supportsJson: false,
    supportsVision: false,
    supportsAudioInput: false,
    supportsAudioTranscription: true,
    supportsTts: false,
    tier: "specialized",
  },
  "llama-3.3-70b-versatile": {
    id: "llama-3.3-70b-versatile",
    label: "Groq Llama 3.3 70B",
    provider: "groq",
    description: "Fast high-reasoning Groq production LLM for analysis, captions & editing decisions",
    tasks: ["video_analysis", "caption_generation", "editing_decisions", "text_generation"],
    supportsText: true,
    supportsJson: true,
    supportsVision: false,
    supportsAudioInput: false,
    supportsAudioTranscription: false,
    supportsTts: false,
    tier: "flagship",
  },
  "openai/gpt-oss-120b": {
    id: "openai/gpt-oss-120b",
    label: "Groq GPT-OSS 120B",
    provider: "groq",
    description: "Groq flagship 120B reasoning model for structured editing & script analysis",
    tasks: ["video_analysis", "caption_generation", "editing_decisions", "text_generation"],
    supportsText: true,
    supportsJson: true,
    supportsVision: false,
    supportsAudioInput: false,
    supportsAudioTranscription: false,
    supportsTts: false,
    tier: "flagship",
  },
  "llama-3.1-8b-instant": {
    id: "llama-3.1-8b-instant",
    label: "Groq Llama 3.1 8B Instant",
    provider: "groq",
    description: "Sub-second text & hook fallback on Groq LPU",
    tasks: ["text_generation"],
    supportsText: true,
    supportsJson: true,
    supportsVision: false,
    supportsAudioInput: false,
    supportsAudioTranscription: false,
    supportsTts: false,
    tier: "fast",
  },
};

/**
 * Per-task ordered priority lists (Best -> Fallback).
 * Always picks the #1 healthy compatible model with a configured provider key.
 * Automatically returns to #1 as soon as its cooldown expires.
 */
export const TASK_MODEL_PRIORITIES: Record<AiTaskType, string[]> = {
  audio_transcription: [
    "gemini-3.5-transcribe",
    "whisper-large-v3-turbo",
    "gemini-4-hydrogen",
    "gemini-3.8-flash",
    "gemini-3.1-flash-lite",
    "gpt-4o-mini-transcribe",
    "whisper-large-v3",
    "whisper-1",
  ],
  video_analysis: [
    "gemini-4-hydrogen",
    "gemini-3.8-flash",
    "gemini-3.1-flash-lite",
    "gpt-4o",
    "gpt-4o-mini",
    "openai/gpt-oss-120b",
    "llama-3.3-70b-versatile",
  ],
  caption_generation: [
    "gemini-4-hydrogen",
    "gemini-3.8-flash",
    "gemini-3.1-flash-lite",
    "gpt-4o-mini",
    "gpt-4o",
    "llama-3.3-70b-versatile",
    "openai/gpt-oss-120b",
  ],
  editing_decisions: [
    "gemini-4-hydrogen",
    "gemini-3.8-flash",
    "gemini-3.1-flash-lite",
    "gpt-4o",
    "llama-3.3-70b-versatile",
    "openai/gpt-oss-120b",
    "gpt-4o-mini",
  ],
  text_generation: [
    "gemini-4-hydrogen",
    "gemini-3.8-flash",
    "gemini-3.1-flash-lite",
    "gpt-4o-mini",
    "llama-3.3-70b-versatile",
    "openai/gpt-oss-120b",
    "gpt-4o",
    "llama-3.1-8b-instant",
  ],
  tts: [
    "gemini-3.8-flash-lite-tts",
    "gpt-4o-mini-tts",
    "tts-1",
  ],
};

interface ModelHealthState {
  consecutiveFailures: number;
  cooldownUntil: number;
  hardDisabledUntil: number;
  lastError?: string;
  lastStatus?: number;
  lastFailureAt?: number;
  lastSuccessAt?: number;
}

const modelHealth = new Map<string, ModelHealthState>();
const providerHardDisableUntil = new Map<AiProvider, number>();

function getHealth(modelId: string): ModelHealthState {
  let state = modelHealth.get(modelId);
  if (!state) {
    state = { consecutiveFailures: 0, cooldownUntil: 0, hardDisabledUntil: 0 };
    modelHealth.set(modelId, state);
  }
  return state;
}

export function getProviderKeys() {
  const geminiRaw = process.env.GEMINI_API_KEY?.trim() || "";
  const openaiRaw = process.env.OPENAI_API_KEY?.trim() || "";
  const groqRaw = process.env.GROQ_API_KEY?.trim() || "";

  const geminiKey = geminiRaw && geminiRaw !== "MY_GEMINI_API_KEY" ? geminiRaw : null;
  const openaiKey = openaiRaw && !openaiRaw.startsWith("YOUR_") ? openaiRaw : null;
  const groqKey = groqRaw && !groqRaw.startsWith("YOUR_") ? groqRaw : null;

  return {
    gemini: geminiKey,
    openai: openaiKey,
    groq: groqKey,
    hasGeminiKey: Boolean(geminiKey),
    hasOpenAiKey: Boolean(openaiKey),
    hasGroqKey: Boolean(groqKey),
  };
}

export function isProviderConfigured(provider: AiProvider): boolean {
  const keys = getProviderKeys();
  return Boolean(keys[provider]);
}

function classifyError(err: unknown): {
  status?: number;
  kind: "auth" | "billing" | "rate_limit" | "not_found" | "transient" | "bad_request";
  retryAfterMs?: number;
  message: string;
} {
  const msg = err instanceof Error ? err.message : String(err || "Unknown AI error");
  const lower = msg.toLowerCase();
  const statusMatch = msg.match(/\b(400|401|402|403|404|429|500|502|503|504)\b/);
  const explicitStatus = (err as { status?: number })?.status;
  const status = typeof explicitStatus === "number" ? explicitStatus : statusMatch ? Number(statusMatch[1]) : undefined;

  const retryMatch = msg.match(/retry[- ]after[:\s]+(\d+)/i);
  const retryAfterMs = retryMatch ? Math.min(120_000, Math.max(15_000, Number(retryMatch[1]) * 1000)) : undefined;

  if (
    status === 401 ||
    status === 403 ||
    lower.includes("invalid_api_key") ||
    lower.includes("api_key_invalid") ||
    lower.includes("permission_denied") ||
    lower.includes("incorrect api key")
  ) {
    return { status: status || 401, kind: "auth", message: msg };
  }
  if (
    status === 402 ||
    lower.includes("insufficient_quota") ||
    lower.includes("exceeded your current quota") ||
    lower.includes("billing")
  ) {
    return { status: status || 402, kind: "billing", message: msg };
  }
  if (
    status === 429 ||
    msg.includes("RESOURCE_EXHAUSTED") ||
    lower.includes("rate limit") ||
    lower.includes("rate_limit") ||
    lower.includes("too many requests") ||
    lower.includes("quota")
  ) {
    return { status: 429, kind: "rate_limit", retryAfterMs, message: msg };
  }
  if (status === 404 || msg.includes("NOT_FOUND") || lower.includes("model_not_found") || lower.includes("does not exist")) {
    return { status: 404, kind: "not_found", message: msg };
  }
  if (
    status === 500 ||
    status === 502 ||
    status === 503 ||
    status === 504 ||
    msg.includes("UNAVAILABLE") ||
    msg.includes("DEADLINE_EXCEEDED") ||
    lower.includes("high demand") ||
    lower.includes("overloaded") ||
    lower.includes("timeout") ||
    lower.includes("timed out") ||
    msg.includes("ETIMEDOUT") ||
    msg.includes("ECONNRESET") ||
    lower.includes("fetch failed")
  ) {
    return { status: status || 503, kind: "transient", message: msg };
  }
  if (status === 400 || lower.includes("invalid_request") || lower.includes("bad request")) {
    return { status: 400, kind: "bad_request", message: msg };
  }
  return { status, kind: "transient", message: msg };
}

function recordModelSuccess(modelId: string, now = Date.now()): void {
  const s = getHealth(modelId);
  s.consecutiveFailures = 0;
  s.cooldownUntil = 0;
  s.hardDisabledUntil = 0;
  s.lastError = undefined;
  s.lastStatus = 200;
  s.lastSuccessAt = now;
  const spec = MODEL_REGISTRY[modelId];
  if (spec) {
    providerHardDisableUntil.delete(spec.provider);
  }
}

function recordModelFailure(modelId: string, err: unknown, now = Date.now()): void {
  const info = classifyError(err);
  const s = getHealth(modelId);
  s.consecutiveFailures += 1;
  s.lastError = info.message.slice(0, 240);
  s.lastStatus = info.status;
  s.lastFailureAt = now;

  const spec = MODEL_REGISTRY[modelId];

  if (info.kind === "auth") {
    s.cooldownUntil = now + 30 * 60_000;
    s.hardDisabledUntil = now + 30 * 60_000;
    if (spec) providerHardDisableUntil.set(spec.provider, now + 30 * 60_000);
  } else if (info.kind === "not_found") {
    s.cooldownUntil = now + 60 * 60_000;
    s.hardDisabledUntil = now + 60 * 60_000;
  } else if (info.kind === "billing") {
    s.cooldownUntil = now + 30 * 60_000;
    s.hardDisabledUntil = now + 30 * 60_000;
    if (spec) providerHardDisableUntil.set(spec.provider, now + 30 * 60_000);
  } else if (info.kind === "rate_limit") {
    s.cooldownUntil = now + (info.retryAfterMs ?? 30_000);
  } else if (info.kind === "transient") {
    const backoff = Math.min(60_000, 5_000 * Math.pow(2, Math.min(4, s.consecutiveFailures - 1)));
    s.cooldownUntil = now + backoff;
  } else {
    // bad_request: avoid looping on same model immediately for this payload type
    s.cooldownUntil = now + 5_000;
  }
}

export interface TaskCompatibilityRequirements {
  requiresAudioTranscription?: boolean;
  requiresAudioInput?: boolean;
  requiresVision?: boolean;
  requiresJson?: boolean;
  requiresTts?: boolean;
  hasFileDataUri?: boolean;
}

export function isModelCompatibleWithTask(
  model: ModelSpec,
  task: AiTaskType,
  reqs: TaskCompatibilityRequirements = {}
): boolean {
  if (!model.tasks.includes(task)) return false;
  if (reqs.requiresAudioTranscription && !model.supportsAudioTranscription) return false;
  if (reqs.requiresAudioInput && !model.supportsAudioInput) return false;
  if (reqs.requiresVision && !model.supportsVision) return false;
  if (reqs.requiresJson && !model.supportsJson) return false;
  if (reqs.requiresTts && !model.supportsTts) return false;
  if (reqs.hasFileDataUri && model.provider !== "gemini") return false;
  return true;
}

export function selectCandidateModels(opts: {
  task: AiTaskType;
  preferredModel?: string;
  requirements?: TaskCompatibilityRequirements;
  now?: number;
  providerCheck?: (provider: AiProvider) => boolean;
}): {
  primaryEligible: ModelSpec[];
  cooledFallback: ModelSpec[];
  allCompatible: ModelSpec[];
} {
  const {
    task,
    preferredModel,
    requirements = {},
    now = Date.now(),
    providerCheck = isProviderConfigured,
  } = opts;

  const priorityIds = [...(TASK_MODEL_PRIORITIES[task] || [])];
  if (preferredModel && preferredModel !== "auto" && MODEL_REGISTRY[preferredModel]) {
    const idx = priorityIds.indexOf(preferredModel);
    if (idx > 0) {
      priorityIds.splice(idx, 1);
      priorityIds.unshift(preferredModel);
    } else if (idx === -1) {
      priorityIds.unshift(preferredModel);
    }
  }

  const allCompatible: ModelSpec[] = [];
  const primaryEligible: ModelSpec[] = [];
  const cooledFallback: ModelSpec[] = [];

  for (const id of priorityIds) {
    const spec = MODEL_REGISTRY[id];
    if (!spec) continue;
    if (!providerCheck(spec.provider)) continue;
    if (!isModelCompatibleWithTask(spec, task, requirements)) continue;
    allCompatible.push(spec);

    const providerDisabledUntil = providerHardDisableUntil.get(spec.provider) || 0;
    const h = getHealth(id);
    const effectiveHardDisable = Math.max(h.hardDisabledUntil, providerDisabledUntil);

    if (now < effectiveHardDisable) {
      continue;
    }

    if (now >= h.cooldownUntil) {
      primaryEligible.push(spec);
    } else {
      cooledFallback.push(spec);
    }
  }

  cooledFallback.sort((a, b) => getHealth(a.id).cooldownUntil - getHealth(b.id).cooldownUntil);
  return { primaryEligible, cooledFallback, allCompatible };
}

// ---------- Gemini / OpenAI / Groq Execution Adapters ----------

function getGeminiClient(apiVersion?: "v1beta"): GoogleGenAI {
  const { gemini } = getProviderKeys();
  if (!gemini) {
    throw new Error("GEMINI_API_KEY is not configured.");
  }
  return new GoogleGenAI({
    apiKey: gemini,
    ...(apiVersion ? { apiVersion } : {}),
    httpOptions: {
      timeout: 120_000,
      headers: {
        "User-Agent": "aistudio-build",
      },
    },
  });
}

function normalizeSchemaType(t: unknown): string {
  if (!t) return "string";
  const str = String(t).toLowerCase();
  if (str === "object" || str === "array" || str === "string" || str === "number" || str === "integer" || str === "boolean") {
    return str;
  }
  if (t === Type.OBJECT) return "object";
  if (t === Type.ARRAY) return "array";
  if (t === Type.INTEGER) return "integer";
  if (t === Type.NUMBER) return "number";
  if (t === Type.BOOLEAN) return "boolean";
  return "string";
}

export function geminiSchemaToJsonSchema(schema: Record<string, unknown> | undefined): Record<string, unknown> | undefined {
  if (!schema || typeof schema !== "object") return undefined;
  const typeStr = normalizeSchemaType(schema.type);
  const out: Record<string, unknown> = { type: typeStr };
  if (typeof schema.description === "string") out.description = schema.description;
  if (Array.isArray(schema.enum)) out.enum = schema.enum;
  if (typeStr === "object" && schema.properties && typeof schema.properties === "object") {
    const propsOut: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(schema.properties as Record<string, unknown>)) {
      propsOut[k] = geminiSchemaToJsonSchema(v as Record<string, unknown>) || { type: "string" };
    }
    out.properties = propsOut;
    if (Array.isArray(schema.required)) {
      out.required = schema.required;
    }
    out.additionalProperties = false;
  }
  if (typeStr === "array" && schema.items && typeof schema.items === "object") {
    out.items = geminiSchemaToJsonSchema(schema.items as Record<string, unknown>) || { type: "string" };
  }
  return out;
}

export function extractCleanJsonText(rawText: string, expectArray = false): string {
  let cleaned = (rawText || "").trim();
  const fenceMatch = cleaned.match(/```(?:json)?\s*([\s\S]*?)```/i);
  if (fenceMatch && fenceMatch[1]) {
    cleaned = fenceMatch[1].trim();
  }
  if (!cleaned) return expectArray ? "[]" : "{}";
  try {
    const parsed = JSON.parse(cleaned) as unknown;
    if (expectArray && parsed && !Array.isArray(parsed) && typeof parsed === "object") {
      const obj = parsed as Record<string, unknown>;
      for (const candidateKey of ["items", "data", "results", "options", "captions", "cues", "overlays"]) {
        if (Array.isArray(obj[candidateKey])) {
          return JSON.stringify(obj[candidateKey]);
        }
      }
      const firstArr = Object.values(obj).find((v) => Array.isArray(v));
      if (Array.isArray(firstArr)) {
        return JSON.stringify(firstArr);
      }
    }
    return JSON.stringify(parsed);
  } catch {
    return cleaned;
  }
}

function normalizePartsInput(contents: unknown): UnifiedPart[] {
  if (typeof contents === "string") {
    return [{ text: contents }];
  }
  if (Array.isArray(contents)) {
    const flat: UnifiedPart[] = [];
    for (const item of contents) {
      if (item && typeof item === "object" && "parts" in item && Array.isArray((item as { parts: unknown[] }).parts)) {
        flat.push(...((item as { parts: UnifiedPart[] }).parts));
      } else if (typeof item === "string") {
        flat.push({ text: item });
      } else if (item && typeof item === "object") {
        flat.push(item as UnifiedPart);
      }
    }
    return flat;
  }
  if (contents && typeof contents === "object" && "parts" in contents && Array.isArray((contents as { parts: unknown[] }).parts)) {
    return (contents as { parts: UnifiedPart[] }).parts;
  }
  return [{ text: String(contents || "") }];
}

function inspectPartsModalities(parts: UnifiedPart[]): {
  imageParts: InlinePart[];
  audioInlineParts: InlinePart[];
  audioFileParts: FileDataPart[];
  textParts: TextPart[];
} {
  const imageParts: InlinePart[] = [];
  const audioInlineParts: InlinePart[] = [];
  const audioFileParts: FileDataPart[] = [];
  const textParts: TextPart[] = [];

  for (const p of parts) {
    if ("text" in p && typeof p.text === "string") {
      textParts.push(p);
    } else if ("inlineData" in p && p.inlineData) {
      if (p.inlineData.mimeType.startsWith("image/")) {
        imageParts.push(p);
      } else if (p.inlineData.mimeType.startsWith("audio/")) {
        audioInlineParts.push(p);
      }
    } else if ("fileData" in p && p.fileData) {
      if (p.fileData.mimeType.startsWith("audio/")) {
        audioFileParts.push(p);
      }
    }
  }

  return { imageParts, audioInlineParts, audioFileParts, textParts };
}

function downsampleImages<T>(images: T[], maxCount: number): T[] {
  if (images.length <= maxCount) return images;
  if (maxCount <= 1) return [images[Math.floor(images.length / 2)]];
  const out: T[] = [];
  for (let i = 0; i < maxCount; i++) {
    const idx = Math.round((i / (maxCount - 1)) * (images.length - 1));
    out.push(images[idx]);
  }
  return out;
}

async function callOpenAiCompatibleChat(
  spec: ModelSpec,
  parts: UnifiedPart[],
  config?: Record<string, unknown>
): Promise<{ text: string }> {
  const keys = getProviderKeys();
  const apiKey = spec.provider === "openai" ? keys.openai : keys.groq;
  if (!apiKey) {
    throw new Error(`${spec.provider.toUpperCase()} API key is not configured.`);
  }
  const url =
    spec.provider === "openai"
      ? "https://api.openai.com/v1/chat/completions"
      : "https://api.groq.com/openai/v1/chat/completions";

  const { imageParts, textParts } = inspectPartsModalities(parts);
  const maxImgs = spec.maxImages ?? 16;
  const selectedImages = spec.supportsVision ? downsampleImages(imageParts, maxImgs) : [];

  const contentItems: Array<
    | { type: "text"; text: string }
    | { type: "image_url"; image_url: { url: string } }
  > = [];

  for (const img of selectedImages) {
    contentItems.push({
      type: "image_url",
      image_url: {
        url: `data:${img.inlineData.mimeType};base64,${img.inlineData.data}`,
      },
    });
  }
  const combinedText = textParts.map((t) => t.text).join("\n\n");
  if (combinedText) {
    contentItems.push({ type: "text", text: combinedText });
  }

  const wantsJson = config?.responseMimeType === "application/json" || Boolean(config?.responseSchema);
  const rawSchema = config?.responseSchema as Record<string, unknown> | undefined;
  const expectArray = normalizeSchemaType(rawSchema?.type) === "array";
  const jsonSchema = geminiSchemaToJsonSchema(rawSchema);

  const messages: Array<{ role: string; content: unknown }> = [];
  if (wantsJson && jsonSchema) {
    const schemaNote = expectArray
      ? `Respond ONLY with a valid JSON object matching {"items": <array>} where each element matches this JSON Schema:\n${JSON.stringify(jsonSchema.items || jsonSchema)}`
      : `Respond ONLY with a valid JSON object matching this JSON Schema:\n${JSON.stringify(jsonSchema)}`;
    messages.push({ role: "system", content: schemaNote });
  } else if (wantsJson) {
    messages.push({ role: "system", content: "Respond ONLY with valid JSON." });
  }

  messages.push({
    role: "user",
    content: selectedImages.length > 0 ? contentItems : combinedText,
  });

  const body: Record<string, unknown> = {
    model: spec.id,
    messages,
    temperature: 0.2,
  };
  if (wantsJson) {
    body.response_format = { type: "json_object" };
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 90_000);
  try {
    const res = await fetch(url, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${apiKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify(body),
      signal: controller.signal,
    });
    const rawBody = await res.text();
    if (!res.ok) {
      const err = new Error(`${spec.provider.toUpperCase()} HTTP ${res.status}: ${rawBody.slice(0, 400)}`) as Error & { status?: number };
      err.status = res.status;
      throw err;
    }
    const parsed = JSON.parse(rawBody) as {
      choices?: Array<{ message?: { content?: string } }>;
    };
    const rawContent = parsed.choices?.[0]?.message?.content ?? "";
    const text = wantsJson ? extractCleanJsonText(rawContent, expectArray) : rawContent.trim();
    if (!text) {
      throw new Error(`${spec.provider.toUpperCase()} returned empty completion.`);
    }
    return { text };
  } finally {
    clearTimeout(timer);
  }
}

async function callMultipartWhisper(
  spec: ModelSpec,
  audioPart: InlinePart,
  promptHint?: string,
  language?: string
): Promise<{ text: string }> {
  const keys = getProviderKeys();
  const apiKey = spec.provider === "openai" ? keys.openai : keys.groq;
  if (!apiKey) {
    throw new Error(`${spec.provider.toUpperCase()} API key is not configured.`);
  }
  const url =
    spec.provider === "openai"
      ? "https://api.openai.com/v1/audio/transcriptions"
      : "https://api.groq.com/openai/v1/audio/transcriptions";

  const buf = Buffer.from(audioPart.inlineData.data, "base64");
  if (buf.length > 24 * 1024 * 1024) {
    throw new Error(`${spec.id} audio buffer exceeds 24 MiB Whisper upload limit.`);
  }

  const ext = audioPart.inlineData.mimeType.includes("mp3") || audioPart.inlineData.mimeType.includes("mpeg")
    ? "mp3"
    : "wav";
  const form = new FormData();
  form.append("file", new Blob([buf], { type: audioPart.inlineData.mimeType }), `audio.${ext}`);
  form.append("model", spec.id);
  form.append("response_format", "json");
  if (promptHint && promptHint.trim()) {
    form.append("prompt", promptHint.trim().slice(0, 220));
  }
  if (language && (language === "en" || language === "hi" || language === "es")) {
    form.append("language", language);
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 90_000);
  try {
    const res = await fetch(url, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${apiKey}`,
      },
      body: form,
      signal: controller.signal,
    });
    const rawBody = await res.text();
    if (!res.ok) {
      const err = new Error(`${spec.provider.toUpperCase()} ASR HTTP ${res.status}: ${rawBody.slice(0, 400)}`) as Error & { status?: number };
      err.status = res.status;
      throw err;
    }
    const parsed = JSON.parse(rawBody) as { text?: string };
    return { text: (parsed.text ?? "").trim() };
  } finally {
    clearTimeout(timer);
  }
}

async function callOpenAiTts(spec: ModelSpec, text: string): Promise<{ audioBuffer: Buffer }> {
  const { openai } = getProviderKeys();
  if (!openai) {
    throw new Error("OPENAI_API_KEY is not configured.");
  }
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 60_000);
  try {
    const res = await fetch("https://api.openai.com/v1/audio/speech", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${openai}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        model: spec.id,
        voice: "alloy",
        input: text,
        response_format: "wav",
      }),
      signal: controller.signal,
    });
    if (!res.ok) {
      const rawErr = await res.text().catch(() => "");
      const err = new Error(`OpenAI TTS HTTP ${res.status}: ${rawErr.slice(0, 300)}`) as Error & { status?: number };
      err.status = res.status;
      throw err;
    }
    const ab = await res.arrayBuffer();
    return { audioBuffer: Buffer.from(ab) };
  } finally {
    clearTimeout(timer);
  }
}

export interface RunTaskOptions {
  task: AiTaskType;
  contents: unknown;
  config?: Record<string, unknown>;
  preferredModel?: string;
  requirements?: TaskCompatibilityRequirements;
  /** Optional hint & ISO-639-1 language for transcription fallback */
  asrHint?: string;
  asrLanguage?: string;
  /** Optional override executor for testing */
  customExecutor?: (spec: ModelSpec, contents: unknown, config?: Record<string, unknown>) => Promise<{ text?: string }>;
}

export interface TaskRunResult {
  text: string;
  modelUsed: string;
  providerUsed: AiProvider;
  attempts: Array<{ model: string; provider: AiProvider; ok: boolean; error?: string }>;
}

export async function runTaskWithFallback(opts: RunTaskOptions): Promise<TaskRunResult> {
  const parts = normalizePartsInput(opts.contents);
  const { imageParts, audioInlineParts, audioFileParts, textParts } = inspectPartsModalities(parts);

  const preferredSpec =
    opts.preferredModel && opts.preferredModel !== "auto"
      ? MODEL_REGISTRY[opts.preferredModel]
      : undefined;
  const userChoseTextOnlyModel = Boolean(preferredSpec && !preferredSpec.supportsVision);

  const inferredReqs: TaskCompatibilityRequirements = {
    requiresVision:
      opts.requirements?.requiresVision ??
      (imageParts.length > 0 && !userChoseTextOnlyModel),
    requiresAudioInput:
      opts.requirements?.requiresAudioInput ??
      (audioInlineParts.length > 0 && opts.task !== "audio_transcription"),
    requiresAudioTranscription:
      opts.requirements?.requiresAudioTranscription ?? opts.task === "audio_transcription",
    requiresJson:
      opts.requirements?.requiresJson ??
      (opts.config?.responseMimeType === "application/json" || Boolean(opts.config?.responseSchema)),
    requiresTts: opts.requirements?.requiresTts ?? opts.task === "tts",
    hasFileDataUri: opts.requirements?.hasFileDataUri ?? audioFileParts.length > 0,
  };

  const attempts: TaskRunResult["attempts"] = [];
  let lastErr: unknown = null;

  const executeQueue = async (
    queue: ModelSpec[],
    activeParts: UnifiedPart[],
    activeContents: unknown
  ): Promise<TaskRunResult | null> => {
    const executeSingleSpec = async (spec: ModelSpec): Promise<string> => {
      let text = "";
      if (opts.customExecutor) {
        const customRes = await opts.customExecutor(spec, activeContents, opts.config);
        text = (customRes.text ?? "").trim();
      } else if (spec.provider === "gemini") {
        const cfg = { ...(opts.config || {}) };
        if (!spec.supportsThinkingLevel || opts.task === "audio_transcription") {
          delete cfg.thinkingConfig;
        }
        const invokeGemini = async (apiVersion?: "v1beta") => {
          const client = getGeminiClient(apiVersion);
          const resp = await client.models.generateContent({
            model: spec.id,
            contents: activeContents as never,
            config: Object.keys(cfg).length > 0 ? (cfg as never) : undefined,
          });
          return (resp.text ?? "").trim();
        };
        try {
          text = await invokeGemini(spec.requiresV1Beta ? "v1beta" : undefined);
        } catch (gemErr) {
          const info = classifyError(gemErr);
          if (info.kind === "not_found" && !spec.requiresV1Beta) {
            text = await invokeGemini("v1beta");
          } else {
            throw gemErr;
          }
        }
      } else if (opts.task === "audio_transcription" && audioInlineParts.length > 0) {
        const res = await callMultipartWhisper(spec, audioInlineParts[0], opts.asrHint, opts.asrLanguage);
        text = res.text;
      } else {
        const res = await callOpenAiCompatibleChat(spec, activeParts, opts.config);
        text = res.text;
      }
      if (inferredReqs.requiresJson && text) {
        const expectArr =
          normalizeSchemaType((opts.config?.responseSchema as Record<string, unknown> | undefined)?.type) === "array";
        text = extractCleanJsonText(text, expectArr);
      }
      return text;
    };

    let currentPassQueue = queue;
    const maxPasses = opts.customExecutor ? 1 : 3;

    for (let pass = 0; pass < maxPasses && currentPassQueue.length > 0; pass++) {
      if (pass > 0) {
        const delayMs = 1200 * Math.pow(2, pass - 1) + Math.floor(Math.random() * 400);
        await new Promise((r) => setTimeout(r, delayMs));
      }
      const nextRetryable: ModelSpec[] = [];
      for (let i = 0; i < currentPassQueue.length; i++) {
        const spec = currentPassQueue[i];
        const providerDisabled = providerHardDisableUntil.get(spec.provider) || 0;
        if (Date.now() < providerDisabled) {
          continue;
        }
        try {
          const text = await executeSingleSpec(spec);
          recordModelSuccess(spec.id);
          attempts.push({ model: spec.id, provider: spec.provider, ok: true });
          if (attempts.length > 1) {
            console.log(
              `[AI Router] task=${opts.task} succeeded on fallback/retry model=${spec.id} (${spec.provider}) after ${attempts.length - 1} failure(s).`
            );
          }
          return { text, modelUsed: spec.id, providerUsed: spec.provider, attempts };
        } catch (err) {
          lastErr = err;
          const info = classifyError(err);
          recordModelFailure(spec.id, err);
          attempts.push({
            model: spec.id,
            provider: spec.provider,
            ok: false,
            error: info.message.slice(0, 160),
          });
          if (info.kind === "transient" || info.kind === "rate_limit") {
            nextRetryable.push(spec);
          }
          const hasMoreInPass = i + 1 < currentPassQueue.length;
          const willRetry = !hasMoreInPass && pass + 1 < maxPasses && nextRetryable.length > 0;
          console.warn(
            `[AI Router] task=${opts.task} model=${spec.id} (${spec.provider}) failed [${info.kind}]: ${info.message.slice(0, 140)}${
              hasMoreInPass
                ? ` -> trying next compatible model (${currentPassQueue[i + 1].id})`
                : willRetry
                ? ` -> retrying ${nextRetryable.length} transient model(s) after backoff`
                : " -> checking remaining fallbacks"
            }`
          );
        }
      }
      currentPassQueue = nextRetryable;
    }

    return null;
  };

  const { primaryEligible, cooledFallback, allCompatible } = selectCandidateModels({
    task: opts.task,
    preferredModel: opts.preferredModel,
    requirements: inferredReqs,
  });

  const queue = primaryEligible.length > 0 ? [...primaryEligible, ...cooledFallback] : cooledFallback;
  if (queue.length > 0) {
    const primaryParts = userChoseTextOnlyModel && textParts.length > 0 ? textParts : parts;
    const primaryContents =
      userChoseTextOnlyModel && textParts.length > 0 ? textParts : opts.contents;
    const res = await executeQueue(queue, primaryParts, primaryContents);
    if (res) return res;
  }

  // Graceful degradation: if vision-capable models were unavailable or all failed,
  // retry with text-only compatible models (e.g. Groq Llama 3.3 70B / GPT-OSS 120B) when prompt text exists
  const canFallbackToTextOnly =
    inferredReqs.requiresVision &&
    opts.requirements?.requiresVision !== true &&
    textParts.length > 0 &&
    !inferredReqs.requiresAudioTranscription &&
    !inferredReqs.requiresTts;

  if (canFallbackToTextOnly) {
    const triedIds = new Set(queue.map((m) => m.id));
    const textSelection = selectCandidateModels({
      task: opts.task,
      preferredModel: opts.preferredModel,
      requirements: {
        ...inferredReqs,
        requiresVision: false,
        hasFileDataUri: false,
      },
    });
    const textQueue = [...textSelection.primaryEligible, ...textSelection.cooledFallback].filter(
      (m) => !triedIds.has(m.id)
    );
    if (textQueue.length > 0) {
      console.warn(
        `[AI Router] task=${opts.task} falling back to text-context models (${textQueue.map((m) => m.id).join(", ")}) after vision models unavailable/failed.`
      );
      const res = await executeQueue(textQueue, textParts, textParts);
      if (res) return res;
    }
  }

  if (queue.length === 0 && allCompatible.length === 0 && !lastErr) {
    throw new Error(
      `No compatible AI model is configured for task "${opts.task}" with current provider keys.`
    );
  }

  throw lastErr instanceof Error
    ? lastErr
    : new Error(String(lastErr || `All compatible models failed for ${opts.task}.`));
}

export async function runTtsWithFallback(script: string): Promise<{
  audioBuffer: Buffer;
  modelUsed: string;
  providerUsed: AiProvider;
}> {
  const { primaryEligible, cooledFallback } = selectCandidateModels({
    task: "tts",
    requirements: { requiresTts: true },
  });
  const queue = primaryEligible.length > 0 ? [...primaryEligible, ...cooledFallback] : cooledFallback;
  if (queue.length === 0) {
    throw new Error("No TTS model configured.");
  }

  let lastErr: unknown = null;
  for (let i = 0; i < queue.length; i++) {
    const spec = queue[i];
    try {
      if (spec.provider === "gemini") {
        const ttsClient = getGeminiClient("v1beta");
        const ttsResponse = await ttsClient.models.generateContent({
          model: spec.id,
          contents: [{ role: "user", parts: [{ text: script }] }],
          config: {
            responseModalities: ["AUDIO"],
            speechConfig: {
              voiceConfig: {
                prebuiltVoiceConfig: { voiceName: "Kore" },
              },
            },
          },
        });
        const base64Audio = ttsResponse.candidates?.[0]?.content?.parts?.[0]?.inlineData?.data;
        if (!base64Audio) {
          throw new Error("Gemini TTS returned no audio payload.");
        }
        recordModelSuccess(spec.id);
        return {
          audioBuffer: Buffer.from(base64Audio, "base64"),
          modelUsed: spec.id,
          providerUsed: "gemini",
        };
      }
      const res = await callOpenAiTts(spec, script);
      recordModelSuccess(spec.id);
      return {
        audioBuffer: res.audioBuffer,
        modelUsed: spec.id,
        providerUsed: spec.provider,
      };
    } catch (err) {
      lastErr = err;
      recordModelFailure(spec.id, err);
      console.warn(
        `[AI Router] task=tts model=${spec.id} (${spec.provider}) failed: ${
          err instanceof Error ? err.message.slice(0, 120) : String(err)
        }`
      );
    }
  }

  throw lastErr instanceof Error ? lastErr : new Error("All TTS models failed.");
}

export function getPublicModelCatalog() {
  const keys = getProviderKeys();
  const availableModels = Object.values(MODEL_REGISTRY).filter((m) => Boolean(keys[m.provider]));
  return {
    providers: {
      hasGeminiKey: keys.hasGeminiKey,
      hasOpenAiKey: keys.hasOpenAiKey,
      hasGroqKey: keys.hasGroqKey,
    },
    taskRouting: Object.fromEntries(
      (Object.keys(TASK_MODEL_PRIORITIES) as AiTaskType[]).map((task) => {
        const { primaryEligible, allCompatible } = selectCandidateModels({ task });
        return [
          task,
          {
            activeBest: primaryEligible[0]?.id || allCompatible[0]?.id || null,
            priorityOrder: allCompatible.map((m) => m.id),
          },
        ];
      })
    ),
    selectableModels: [
      {
        id: "auto",
        label: "Auto (Best Per-Task AI)",
        provider: "auto" as const,
        description: "Automatically routes each task to the best compatible model with automatic fallback",
        supportsAudio: true,
      },
      ...availableModels
        .filter((m) => m.tasks.includes("video_analysis"))
        .map((m) => ({
          id: m.id,
          label: m.label,
          provider: m.provider,
          description: m.description,
          supportsAudio: m.supportsAudioInput || m.supportsAudioTranscription,
        })),
    ],
  };
}

export function getRouterHealthSnapshot(now = Date.now()) {
  const out: Record<string, { healthy: boolean; cooldownRemainingMs: number; consecutiveFailures: number; lastError?: string }> = {};
  for (const id of Object.keys(MODEL_REGISTRY)) {
    const h = getHealth(id);
    out[id] = {
      healthy: now >= h.cooldownUntil,
      cooldownRemainingMs: Math.max(0, h.cooldownUntil - now),
      consecutiveFailures: h.consecutiveFailures,
      lastError: h.lastError,
    };
  }
  return out;
}

export function _setModelCooldownForTests(modelId: string, cooldownUntil: number, consecutiveFailures = 1): void {
  const s = getHealth(modelId);
  s.cooldownUntil = cooldownUntil;
  s.consecutiveFailures = consecutiveFailures;
}

export function _resetRouterHealthForTests(): void {
  modelHealth.clear();
  providerHardDisableUntil.clear();
}
