import React, { useMemo, useState } from 'react';
import { Scissors, Search } from 'lucide-react';
import { VideoProject } from '../types';
import { formatTimecode } from '../utils/format';

interface TranscriptViewProps {
  project: VideoProject;
  onJumpToTimestamp: (time: number) => void;
  onCreateClipFromMoment: (startTime: number, endTime: number, titleHint: string) => void;
}

export function TranscriptView({
  project,
  onJumpToTimestamp,
  onCreateClipFromMoment,
}: TranscriptViewProps) {
  const [query, setQuery] = useState('');

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return project.transcript;
    return project.transcript.filter((line) => line.text.toLowerCase().includes(q));
  }, [project.transcript, query]);

  return (
    <div className="max-w-[960px] mx-auto px-4 sm:px-6 py-6 sm:py-8 space-y-5 sm:space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 border-b border-zinc-200 pb-4">
        <div className="space-y-1">
          <h1 className="text-lg sm:text-xl font-bold text-zinc-950">Transcript Explorer</h1>
          <p className="text-xs text-zinc-500">
            {project.originalName}
            {project.summary ? ` · ${project.summary}` : ''}
          </p>
        </div>

        <div className="relative w-full sm:w-72">
          <Search
            className="w-3.5 h-3.5 text-zinc-400 absolute left-3 top-1/2 -translate-y-1/2"
            aria-hidden="true"
          />
          <input
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search spoken words..."
            className="w-full min-h-[42px] sm:min-h-0 rounded-lg border border-zinc-200 bg-white pl-9 pr-3 py-2 text-xs text-zinc-950 placeholder:text-zinc-400 focus:outline-none focus:border-zinc-950"
          />
        </div>
      </div>

      {filtered.length === 0 ? (
        <div className="rounded-xl border border-zinc-200 bg-white p-8 sm:p-10 text-center space-y-1.5">
          <p className="text-sm font-medium text-zinc-950">
            {project.transcript.length === 0
              ? 'No transcript available yet'
              : 'No matching transcript lines'}
          </p>
          <p className="text-xs text-zinc-500">
            {project.transcript.length === 0
              ? 'Run AI clip detection to transcribe this video.'
              : 'Try a different keyword or clear the search filter.'}
          </p>
        </div>
      ) : (
        <div className="divide-y divide-zinc-200 rounded-xl border border-zinc-200 bg-white overflow-hidden">
          {filtered.map((line) => {
            const clipStart = Math.max(0, Number((line.start - 2).toFixed(2)));
            const clipEnd = Math.min(project.duration, Number((clipStart + 28).toFixed(2)));
            const titleHint = line.text.split(/\s+/).slice(0, 6).join(' ');

            return (
              <div
                key={line.id}
                className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 sm:gap-4 px-4 sm:px-5 py-3.5 hover:bg-zinc-50 transition-colors"
              >
                <div className="flex items-start gap-3 sm:gap-4 min-w-0">
                  <button
                    type="button"
                    onClick={() => onJumpToTimestamp(line.start)}
                    className="font-mono text-xs text-zinc-950 font-semibold hover:underline tabular-nums shrink-0 mt-0.5 min-h-[28px] cursor-pointer"
                  >
                    {formatTimecode(line.start)}
                  </button>
                  <p className="text-sm text-zinc-800 leading-relaxed">{line.text}</p>
                </div>

                <button
                  type="button"
                  onClick={() => onCreateClipFromMoment(clipStart, clipEnd, titleHint)}
                  className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2 sm:py-1.5 min-h-[40px] sm:min-h-0 rounded-lg border border-zinc-300 bg-white hover:bg-zinc-950 hover:text-white hover:border-zinc-950 text-zinc-900 text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer w-full sm:w-auto"
                >
                  <Scissors className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>Clip Moment</span>
                </button>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
