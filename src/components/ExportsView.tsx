import React, { useState } from 'react';
import { Download, Film, Sparkles, Trash2 } from 'lucide-react';
import { ClipCandidate, ExportQuality, ExportRecord, VideoProject } from '../types';
import { formatBytes, formatDurationLabel } from '../utils/format';
import { mediaUrl } from '../lib/api';
import { downloadExportFile } from '../lib/download';

interface ExportsViewProps {
  exportsList: ExportRecord[];
  activeProject: VideoProject | null;
  onBatchExportTop: (clips: ClipCandidate[], quality: ExportQuality) => Promise<void>;
  onDeleteExport: (exportId: string) => void;
}

export function ExportsView({
  exportsList,
  activeProject,
  onBatchExportTop,
  onDeleteExport,
}: ExportsViewProps) {
  const [batching, setBatching] = useState(false);
  const [downloadingId, setDownloadingId] = useState<string | null>(null);
  const [downloadError, setDownloadError] = useState<string | null>(null);

  const unexportedTop = activeProject
    ? activeProject.clips
        .filter((c) => !exportsList.some((e) => e.clipId === c.id))
        .slice(0, 3)
    : [];

  const handleBatch = async () => {
    if (unexportedTop.length === 0 || batching) return;
    setBatching(true);
    try {
      await onBatchExportTop(unexportedTop, '720p');
    } finally {
      setBatching(false);
    }
  };

  const handleDownload = async (exp: ExportRecord) => {
    if (downloadingId) return;
    setDownloadingId(exp.id);
    setDownloadError(null);
    try {
      await downloadExportFile(exp.previewUrl || exp.downloadUrl, exp.filename);
    } catch (err) {
      setDownloadError(err instanceof Error ? err.message : 'Failed to download MP4 file.');
    } finally {
      setDownloadingId(null);
    }
  };

  return (
    <div className="max-w-[1120px] mx-auto px-4 sm:px-6 py-6 sm:py-8 space-y-5 sm:space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-zinc-200 pb-4">
        <div className="space-y-1">
          <h1 className="text-lg sm:text-xl font-bold text-zinc-950">Rendered MP4 Exports</h1>
          <p className="text-xs text-zinc-500">
            Ready-to-upload H.264 MP4 clips with burned-in framing and kinetic captions
          </p>
        </div>

        {unexportedTop.length > 0 && (
          <button
            type="button"
            disabled={batching}
            onClick={handleBatch}
            className="inline-flex items-center justify-center gap-2 px-4 py-2.5 sm:py-2 min-h-[42px] sm:min-h-0 rounded-lg bg-zinc-950 hover:bg-zinc-800 text-white text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-50 w-full sm:w-auto"
          >
            <Sparkles className="w-3.5 h-3.5" aria-hidden="true" />
            <span>
              {batching
                ? `Rendering ${unexportedTop.length} Clips...`
                : `Batch Export Top ${unexportedTop.length} Clips`}
            </span>
          </button>
        )}
      </div>

      {downloadError && (
        <div
          role="alert"
          className="rounded-lg border border-red-200 bg-red-50 px-4 py-2.5 text-xs text-red-800 flex items-center justify-between"
        >
          <span>{downloadError}</span>
          <button
            type="button"
            onClick={() => setDownloadError(null)}
            className="font-semibold underline cursor-pointer ml-3"
          >
            Dismiss
          </button>
        </div>
      )}

      {exportsList.length === 0 ? (
        <div className="rounded-xl border border-zinc-200 bg-white p-8 sm:p-12 text-center space-y-2">
          <Film className="w-8 h-8 text-zinc-400 mx-auto" aria-hidden="true" />
          <p className="text-sm font-medium text-zinc-950">No clips exported yet</p>
          <p className="text-xs text-zinc-500">
            Open a clip in the Studio and click Export MP4 Clip to render a downloadable video.
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4 sm:gap-6">
          {exportsList.map((exp) => (
            <div
              key={exp.id}
              className="rounded-xl border border-zinc-200 bg-white overflow-hidden flex flex-col justify-between"
            >
              <div className="aspect-video bg-black border-b border-zinc-200">
                <video
                  src={mediaUrl(exp.previewUrl)}
                  controls
                  playsInline
                  preload="metadata"
                  className="w-full h-full object-contain"
                />
              </div>

              <div className="p-4 space-y-3">
                <div className="space-y-1">
                  <p className="text-sm font-semibold text-zinc-950 truncate">{exp.clipTitle}</p>
                  <div className="flex flex-wrap items-center gap-2 text-xs text-zinc-500 font-mono tabular-nums">
                    <span>{exp.aspectRatio}</span>
                    <span aria-hidden="true">·</span>
                    <span>{exp.quality}</span>
                    <span aria-hidden="true">·</span>
                    <span>{formatDurationLabel(exp.duration)}</span>
                    <span aria-hidden="true">·</span>
                    <span>{formatBytes(exp.sizeBytes)}</span>
                  </div>
                </div>

                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    disabled={downloadingId === exp.id}
                    onClick={() => handleDownload(exp)}
                    className="flex-1 inline-flex items-center justify-center gap-2 px-4 py-2.5 sm:py-2 min-h-[42px] sm:min-h-0 rounded-lg bg-zinc-950 hover:bg-zinc-800 text-white text-xs font-semibold transition-colors cursor-pointer disabled:opacity-60"
                  >
                    <Download className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>{downloadingId === exp.id ? 'Downloading...' : 'Download MP4'}</span>
                  </button>
                  <button
                    type="button"
                    aria-label={`Delete ${exp.clipTitle}`}
                    onClick={() => onDeleteExport(exp.id)}
                    className="min-h-[42px] min-w-[42px] sm:min-h-0 sm:min-w-0 p-2 rounded-lg border border-zinc-200 bg-white hover:bg-red-50 text-zinc-400 hover:text-red-600 transition-colors cursor-pointer flex items-center justify-center"
                  >
                    <Trash2 className="w-4 h-4" aria-hidden="true" />
                  </button>
                </div>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
