import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import yazl from 'yazl';
import { ValidationError } from '@spodown/shared';

export function normalizeArchiveEntryPath(rawPath) {
  const cleaned = String(rawPath || '')
    .replace(/\\/g, '/')
    .replace(/^\/+/, '')
    .split('/')
    .filter((seg) => seg && seg !== '.' && seg !== '..')
    .join('/');

  if (!cleaned) {
    throw new ValidationError('Tên tệp trong file ZIP không hợp lệ.');
  }
  return cleaned;
}

/**
 * Stream-create a ZIP archive on disk using yazl.
 * entries: Array<{ archivePath: string, filePath?: string, buffer?: Buffer }>
 */
export async function buildZipArchiveFile({ entries = [], outputPath }) {
  if (!outputPath) {
    throw new ValidationError('Thiếu outputPath cho ZIP export.');
  }
  await fsp.mkdir(path.dirname(outputPath), { recursive: true });

  const zipfile = new yazl.ZipFile();
  const seenPaths = new Set();
  let added = 0;

  for (const entry of entries) {
    let entryPath = normalizeArchiveEntryPath(entry.archivePath || path.basename(entry.filePath || 'track.mp3'));
    if (seenPaths.has(entryPath)) {
      const ext = path.extname(entryPath);
      const base = entryPath.slice(0, entryPath.length - ext.length);
      entryPath = `${base} (${added + 1})${ext}`;
    }
    seenPaths.add(entryPath);

    if (entry.filePath) {
      zipfile.addFile(entry.filePath, entryPath);
      added += 1;
    } else if (entry.buffer) {
      const buf = Buffer.isBuffer(entry.buffer) ? entry.buffer : Buffer.from(entry.buffer);
      zipfile.addBuffer(buf, entryPath);
      added += 1;
    }
  }

  await new Promise((resolve, reject) => {
    const outStream = fs.createWriteStream(outputPath);
    outStream.on('close', resolve);
    outStream.on('error', reject);
    zipfile.outputStream.on('error', reject);
    zipfile.outputStream.pipe(outStream);
    zipfile.end();
  });

  const stat = await fsp.stat(outputPath);
  return {
    outputPath,
    sizeBytes: stat.size,
    entryCount: added,
  };
}
