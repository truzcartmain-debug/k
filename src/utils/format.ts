import { CaptionBeat, ClipCandidate } from '../types';

export function formatTimecode(seconds: number, showTenths = false): string {
  const safe = Math.max(0, Number.isFinite(seconds) ? seconds : 0);
  const mins = Math.floor(safe / 60);
  const secs = Math.floor(safe % 60);
  const tenths = Math.floor((safe - Math.floor(safe)) * 10);
  const base = `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
  return showTenths ? `${base}.${tenths}` : base;
}

export function formatDurationLabel(seconds: number): string {
  const safe = Math.max(0, Math.round(seconds));
  if (safe < 60) return `${safe}s`;
  const mins = Math.floor(safe / 60);
  const secs = safe % 60;
  return secs > 0 ? `${mins}m ${secs}s` : `${mins}m`;
}

export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
  const units = ['B', 'KB', 'MB', 'GB'];
  const idx = Math.min(units.length - 1, Math.floor(Math.log(bytes) / Math.log(1024)));
  const val = bytes / Math.pow(1024, idx);
  return `${val >= 10 ? val.toFixed(0) : val.toFixed(1)} ${units[idx]}`;
}

export function getScoreLabel(score: number): { label: string; textClass: string; barClass: string } {
  if (score >= 88) {
    return { label: 'High Viral', textClass: 'text-zinc-950', barClass: 'bg-zinc-950' };
  }
  if (score >= 75) {
    return { label: 'Strong', textClass: 'text-zinc-700', barClass: 'bg-zinc-700' };
  }
  return { label: 'Solid', textClass: 'text-zinc-500', barClass: 'bg-zinc-400' };
}

function formatSrtTime(sec: number): string {
  const s = Math.max(0, sec);
  const hours = Math.floor(s / 3600);
  const mins = Math.floor((s % 3600) / 60);
  const secs = Math.floor(s % 60);
  const ms = Math.floor((s - Math.floor(s)) * 1000);
  return `${String(hours).padStart(2, '0')}:${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')},${String(ms).padStart(3, '0')}`;
}

export function buildSrtString(captions: CaptionBeat[], clipStart: number, clipEnd: number): string {
  const valid = captions.filter((c) => c.end > clipStart && c.start < clipEnd && c.text.trim().length > 0);
  return valid
    .map((beat, idx) => {
      const start = Math.max(0, beat.start - clipStart);
      const end = Math.min(clipEnd - clipStart, beat.end - clipStart);
      return `${idx + 1}\n${formatSrtTime(start)} --> ${formatSrtTime(Math.max(start + 0.1, end))}\n${beat.text.trim()}\n`;
    })
    .join('\n');
}

export function downloadSrtFile(clip: ClipCandidate) {
  const srt = buildSrtString(clip.captions, clip.startTime, clip.endTime);
  const blob = new Blob([srt || '1\n00:00:00,000 --> 00:00:02,000\nNo captions\n'], {
    type: 'text/plain;charset=utf-8',
  });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  const slug =
    clip.title
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '')
      .slice(0, 32) || 'clip';
  a.href = url;
  a.download = `${slug}.srt`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

function parseSubtitleTimestamp(raw: string): number | null {
  const cleaned = raw.trim().replace(',', '.');
  const parts = cleaned.split(':');
  if (parts.length === 3) {
    const h = Number(parts[0]);
    const m = Number(parts[1]);
    const s = Number(parts[2]);
    if (Number.isFinite(h) && Number.isFinite(m) && Number.isFinite(s)) {
      return h * 3600 + m * 60 + s;
    }
  } else if (parts.length === 2) {
    const m = Number(parts[0]);
    const s = Number(parts[1]);
    if (Number.isFinite(m) && Number.isFinite(s)) {
      return m * 60 + s;
    }
  } else if (parts.length === 1) {
    const s = Number(parts[0]);
    if (Number.isFinite(s)) return s;
  }
  return null;
}

function buildWeightedWordTimings(text: string, start: number, end: number) {
  const words = text.trim().split(/\s+/).filter(Boolean);
  if (words.length === 0) return [];
  const dur = Math.max(0.08, end - start);
  const weights = words.map((w) => Math.max(2, w.replace(/[^a-z0-9]/gi, '').length) + 1.5);
  const totalWeight = Math.max(1, weights.reduce((a, b) => a + b, 0));
  let cursor = start;
  return words.map((word, i) => {
    const span = i === words.length - 1 ? Math.max(0.04, end - cursor) : (weights[i] / totalWeight) * dur;
    const wEnd = Math.min(end, Math.max(cursor + 0.04, cursor + span));
    const item = {
      word,
      start: Number(cursor.toFixed(3)),
      end: Number(wEnd.toFixed(3)),
    };
    cursor = wEnd;
    return item;
  });
}

export type SubtitleUploadTimingMode = 'auto' | 'clip' | 'video';

export function parseUploadedSubtitleFile(
  content: string,
  clipStart: number,
  clipEnd: number,
  timingMode: SubtitleUploadTimingMode = 'auto'
): { captions: CaptionBeat[]; detectedMode: 'clip' | 'video' } {
  const normalized = content.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n').trim();
  if (!normalized) {
    throw new Error('Subtitle file is empty.');
  }

  const rawCues: Array<{ start: number; end: number; text: string }> = [];

  // 1. Check ASS/SSA Dialogue lines
  const assLines = normalized.split('\n').filter((l) => /^Dialogue:/i.test(l.trim()));
  if (assLines.length > 0) {
    for (const line of assLines) {
      const body = line.replace(/^Dialogue:\s*/i, '');
      const cols = body.split(',');
      if (cols.length < 10) continue;
      const st = parseSubtitleTimestamp(cols[1]);
      const en = parseSubtitleTimestamp(cols[2]);
      const txt = cols
        .slice(9)
        .join(',')
        .replace(/\{[^}]*\}/g, '')
        .replace(/\\N|\\n/g, ' ')
        .replace(/\s+/g, ' ')
        .trim();
      if (st !== null && en !== null && en > st && txt) {
        rawCues.push({ start: st, end: en, text: txt });
      }
    }
  } else {
    // 2. SRT / VTT block parsing
    const blocks = normalized
      .replace(/^WEBVTT[^\n]*\n*/i, '')
      .split(/\n{2,}/);

    const arrowRe =
      /((?:\d{1,2}:)?\d{1,2}:\d{2}[.,]\d{1,3}|\d{1,2}:\d{2})\s*-->\s*((?:\d{1,2}:)?\d{1,2}:\d{2}[.,]\d{1,3}|\d{1,2}:\d{2})/;

    for (const block of blocks) {
      const lines = block
        .split('\n')
        .map((l) => l.trim())
        .filter(Boolean);
      if (lines.length === 0) continue;
      const tsIdx = lines.findIndex((l) => arrowRe.test(l));
      if (tsIdx !== -1) {
        const m = lines[tsIdx].match(arrowRe);
        if (!m) continue;
        const st = parseSubtitleTimestamp(m[1]);
        const en = parseSubtitleTimestamp(m[2]);
        const txt = lines
          .slice(tsIdx + 1)
          .join(' ')
          .replace(/<[^>]+>/g, '')
          .replace(/\s+/g, ' ')
          .trim();
        if (st !== null && en !== null && en > st && txt) {
          rawCues.push({ start: st, end: en, text: txt });
        }
      }
    }

    // 3. Inline timestamped text lines like "[00:12.5] Hello world" or "00:12 - 00:15 Hello world"
    if (rawCues.length === 0) {
      const clipDur = Math.max(1, clipEnd - clipStart);
      const lines = normalized
        .split('\n')
        .map((l) => l.trim())
        .filter(Boolean);

      const stamped: Array<{ start: number; end?: number; text: string }> = [];
      for (const line of lines) {
        const rangeMatch = line.match(
          /^\[?((?:\d{1,2}:)?\d{1,2}:\d{2}(?:[.,]\d{1,3})?)\]?\s*[-–>to]+\s*\[?((?:\d{1,2}:)?\d{1,2}:\d{2}(?:[.,]\d{1,3})?)\]?[:\s-]+(.+)$/i
        );
        if (rangeMatch) {
          const st = parseSubtitleTimestamp(rangeMatch[1]);
          const en = parseSubtitleTimestamp(rangeMatch[2]);
          if (st !== null && en !== null && en > st && rangeMatch[3].trim()) {
            stamped.push({ start: st, end: en, text: rangeMatch[3].trim() });
            continue;
          }
        }
        const singleMatch = line.match(/^\[?((?:\d{1,2}:)?\d{1,2}:\d{2}(?:[.,]\d{1,3})?)\]?[:\s-]+(.+)$/);
        if (singleMatch) {
          const st = parseSubtitleTimestamp(singleMatch[1]);
          if (st !== null && singleMatch[2].trim()) {
            stamped.push({ start: st, text: singleMatch[2].trim() });
          }
        }
      }

      if (stamped.length > 0) {
        for (let i = 0; i < stamped.length; i++) {
          const cur = stamped[i];
          const next = stamped[i + 1];
          const en = cur.end ?? (next ? Math.max(cur.start + 0.3, next.start) : cur.start + 2.4);
          rawCues.push({ start: cur.start, end: en, text: cur.text });
        }
      } else if (lines.length > 0) {
        // Plain text lines distributed cleanly across clip
        const step = clipDur / lines.length;
        lines.forEach((line, i) => {
          const st = Number((i * step).toFixed(2));
          const en = Number(((i + 1) * step).toFixed(2));
          rawCues.push({ start: st, end: en, text: line });
        });
      }
    }
  }

  if (rawCues.length === 0) {
    throw new Error('Could not find valid subtitles in this file. Supported: .srt, .vtt, .ass, or .txt');
  }

  const clipDur = Math.max(0.5, clipEnd - clipStart);
  const maxCueEnd = Math.max(...rawCues.map((c) => c.end));
  const overlapsClip = rawCues.some((c) => c.end > clipStart + 0.1 && c.start < clipEnd - 0.1);

  let resolvedMode: 'clip' | 'video';
  if (timingMode === 'clip' || timingMode === 'video') {
    resolvedMode = timingMode;
  } else {
    resolvedMode =
      clipStart > 1.5 && maxCueEnd <= clipDur + 1.5
        ? 'clip'
        : overlapsClip
        ? 'video'
        : maxCueEnd <= clipDur + 1.5
        ? 'clip'
        : 'video';
  }

  const baseId = Date.now();
  const mapped: CaptionBeat[] = [];
  for (let i = 0; i < rawCues.length; i++) {
    const cue = rawCues[i];
    const absStart = resolvedMode === 'clip' ? clipStart + cue.start : cue.start;
    const absEnd = resolvedMode === 'clip' ? clipStart + cue.end : cue.end;
    if (absEnd <= clipStart || absStart >= clipEnd) continue;
    const clampedStart = Number(Math.max(clipStart, absStart).toFixed(3));
    const clampedEnd = Number(Math.min(clipEnd, Math.max(clampedStart + 0.1, absEnd)).toFixed(3));
    if (clampedEnd - clampedStart < 0.08) continue;

    // Split long SRT lines into crisp 2-5 word kinetic chunks if > 6 words
    const words = cue.text.split(/\s+/).filter(Boolean);
    if (words.length > 6) {
      const wordSpans = buildWeightedWordTimings(cue.text, clampedStart, clampedEnd);
      for (let k = 0; k < wordSpans.length; k += 4) {
        const grp = wordSpans.slice(k, k + 4);
        mapped.push({
          id: `cap_upl_${baseId}_${i}_${k}`,
          start: grp[0].start,
          end: grp[grp.length - 1].end,
          text: grp.map((g) => g.word).join(' '),
          words: grp,
        });
      }
    } else {
      mapped.push({
        id: `cap_upl_${baseId}_${i}`,
        start: clampedStart,
        end: clampedEnd,
        text: cue.text,
        words: buildWeightedWordTimings(cue.text, clampedStart, clampedEnd),
      });
    }
  }

  if (mapped.length === 0) {
    throw new Error(
      resolvedMode === 'video'
        ? 'Uploaded subtitles had no cues within this clip time range. Try "Clip-Relative (0s)" mode.'
        : 'Uploaded subtitles produced no valid cues in this clip.'
    );
  }

  return { captions: mapped, detectedMode: resolvedMode };
}
