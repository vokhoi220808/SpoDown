import fs from 'node:fs/promises';
import path from 'node:path';
import { AppError } from '@spodown/shared';
import { probeAudioFile } from '../../../server/audioTools.js';

const EXPECTED_CODECS = Object.freeze({
  mp3: (codec) => codec.startsWith('mp3'),
  m4a: (codec) => codec.startsWith('aac') || codec.startsWith('alac') || codec.startsWith('mp4a'),
  flac: (codec) => codec.startsWith('flac'),
  wav: (codec) => codec.startsWith('pcm_'),
});

export function parseDurationToSeconds(durationStr) {
  if (!durationStr) return 0;
  const parts = String(durationStr).trim().split(':');
  if (parts.length !== 3) return 0;
  const hours = Number(parts[0]) || 0;
  const mins = Number(parts[1]) || 0;
  const secs = Number(parts[2]) || 0;
  return hours * 3600 + mins * 60 + secs;
}

/**
 * Verify that an output audio file exists, is non-empty, contains a valid audio stream matching the
 * target format, and has a plausible duration before marking the job item complete.
 */
export async function verifyProcessedAudioFile({
  filePath,
  expectedFormat = null,
  minSizeBytes = 128,
  minDurationSec = 0.2,
  expectedDurationMs = null,
}) {
  let stat;
  try {
    stat = await fs.stat(filePath);
  } catch {
    throw new AppError(`Không tìm thấy tệp âm thanh đầu ra: ${path.basename(filePath)}`, {
      statusCode: 500,
      code: 'AUDIO_OUTPUT_MISSING',
    });
  }

  if (!stat.isFile() || stat.size < minSizeBytes) {
    throw new AppError('Tệp âm thanh đầu ra rỗng hoặc không hợp lệ.', {
      statusCode: 500,
      code: 'AUDIO_OUTPUT_EMPTY',
    });
  }

  const probe = await probeAudioFile(filePath);
  if (!probe.codec) {
    throw new AppError('Không phát hiện luồng audio hợp lệ trong tệp đầu ra.', {
      statusCode: 500,
      code: 'AUDIO_STREAM_INVALID',
    });
  }

  const normCodec = String(probe.codec).toLowerCase();
  if (expectedFormat) {
    const fmt = String(expectedFormat).toLowerCase();
    const matcher = EXPECTED_CODECS[fmt];
    if (matcher && !matcher(normCodec)) {
      throw new AppError(
        `Codec đầu ra (${probe.codec}) không khớp định dạng yêu cầu (${fmt}).`,
        {
          statusCode: 500,
          code: 'AUDIO_CODEC_MISMATCH',
        }
      );
    }
  }

  const durationSec = parseDurationToSeconds(probe.duration);
  if (durationSec < minDurationSec) {
    throw new AppError('Thời lượng tệp âm thanh đầu ra quá ngắn hoặc bị lỗi.', {
      statusCode: 500,
      code: 'AUDIO_DURATION_INVALID',
    });
  }

  if (expectedDurationMs && expectedDurationMs > 15_000) {
    const expectedSec = expectedDurationMs / 1000;
    if (durationSec < expectedSec * 0.2) {
      throw new AppError(
        `Tệp âm thanh bị cắt ngắn bất thường (${durationSec.toFixed(1)}s vs ${expectedSec.toFixed(1)}s).`,
        {
          statusCode: 500,
          code: 'AUDIO_OUTPUT_TRUNCATED',
        }
      );
    }
  }

  return {
    verified: true,
    sizeBytes: stat.size,
    durationSec,
    probe,
  };
}
