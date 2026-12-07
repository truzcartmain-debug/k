import { apiUrl, getAuthHeaders } from './api';

const DOWNLOAD_CHUNK_BYTES = 4 * 1024 * 1024;
const DOWNLOAD_CONCURRENCY = 3;

function assertNotHtmlResponse(res: Response): void {
  const contentType = (res.headers.get('content-type') || '').toLowerCase();
  if (contentType.includes('text/html')) {
    throw new Error(
      'Received an HTML security page instead of the MP4 file. Please refresh the preview frame and try downloading again.'
    );
  }
}

async function readErrorMessage(res: Response): Promise<string> {
  let msg = `Download failed (HTTP ${res.status}).`;
  try {
    const data = (await res.json()) as { error?: string };
    if (data?.error) msg = data.error;
  } catch {
    // ignore non-JSON body
  }
  return msg;
}

export async function fetchBinaryInChunks(url: string, fallbackMime = 'video/mp4'): Promise<Blob> {
  const targetUrl = apiUrl(url);
  const firstRes = await fetch(targetUrl, {
    method: 'GET',
    credentials: 'include',
    cache: 'no-store',
    headers: {
      ...getAuthHeaders(),
      Range: `bytes=0-${DOWNLOAD_CHUNK_BYTES - 1}`,
    },
  });

  if (!firstRes.ok && firstRes.status !== 206) {
    throw new Error(await readErrorMessage(firstRes));
  }
  assertNotHtmlResponse(firstRes);

  const serverMime = (firstRes.headers.get('content-type') || '').split(';')[0].trim();
  const resolvedMime =
    serverMime && serverMime !== 'application/octet-stream' ? serverMime : fallbackMime;

  if (firstRes.status !== 206) {
    const blob = await firstRes.blob();
    if (blob.size === 0) {
      throw new Error('Downloaded file was empty.');
    }
    if (blob.type.toLowerCase().includes('text/html')) {
      throw new Error('Download returned HTML instead of MP4 video.');
    }
    return blob.type && blob.type !== 'application/octet-stream'
      ? blob
      : new Blob([blob], { type: resolvedMime });
  }

  const contentRange = firstRes.headers.get('content-range') || '';
  const match = contentRange.match(/^bytes\s+(\d+)-(\d+)\/(\d+|\*)$/i);
  const firstBuf = await firstRes.arrayBuffer();
  if (!match || match[3] === '*') {
    if (firstBuf.byteLength === 0) throw new Error('Downloaded file was empty.');
    return new Blob([firstBuf], { type: resolvedMime });
  }

  const firstEnd = parseInt(match[2], 10);
  const totalBytes = parseInt(match[3], 10);
  if (!Number.isFinite(totalBytes) || firstEnd + 1 >= totalBytes) {
    if (firstBuf.byteLength === 0) throw new Error('Downloaded file was empty.');
    return new Blob([firstBuf], { type: resolvedMime });
  }

  const ranges: Array<{ start: number; end: number; idx: number }> = [];
  let cursor = firstEnd + 1;
  let idx = 1;
  while (cursor < totalBytes) {
    const end = Math.min(totalBytes - 1, cursor + DOWNLOAD_CHUNK_BYTES - 1);
    ranges.push({ start: cursor, end, idx });
    cursor = end + 1;
    idx += 1;
  }

  const chunks: ArrayBuffer[] = new Array(ranges.length + 1);
  chunks[0] = firstBuf;

  let nextTask = 0;
  const worker = async () => {
    while (nextTask < ranges.length) {
      const task = ranges[nextTask++];
      const res = await fetch(targetUrl, {
        method: 'GET',
        credentials: 'include',
        cache: 'no-store',
        headers: {
          ...getAuthHeaders(),
          Range: `bytes=${task.start}-${task.end}`,
        },
      });
      if (!res.ok && res.status !== 206) {
        throw new Error(await readErrorMessage(res));
      }
      assertNotHtmlResponse(res);
      chunks[task.idx] = await res.arrayBuffer();
    }
  };

  await Promise.all(
    Array.from({ length: Math.min(DOWNLOAD_CONCURRENCY, ranges.length) }, () => worker())
  );

  const blob = new Blob(chunks, { type: resolvedMime });
  if (blob.size === 0) {
    throw new Error('Downloaded file was empty.');
  }
  return blob;
}

export async function downloadExportFile(url: string, filename: string): Promise<void> {
  // Prefer clean preview URL without ?download=1 when fetching byte ranges cleanly
  const cleanUrl = url.replace(/([?&])download=1(&?)/, (_m, sep, trailing) =>
    sep === '?' && trailing ? '?' : trailing ? sep : ''
  );
  const typedBlob = await fetchBinaryInChunks(cleanUrl, 'video/mp4');

  const blobUrl = URL.createObjectURL(typedBlob);
  try {
    const a = document.createElement('a');
    a.href = blobUrl;
    a.download = filename;
    a.style.display = 'none';
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
  } finally {
    window.setTimeout(() => URL.revokeObjectURL(blobUrl), 60000);
  }
}
