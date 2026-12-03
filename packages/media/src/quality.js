const LOSSLESS_CODECS = new Set([
  'flac',
  'alac',
  'pcm_s16le',
  'pcm_s24le',
  'pcm_s32le',
  'pcm_f32le',
  'wav',
  'ape',
  'wavpack',
  'wv',
]);

export function classifyAudioProvenance({
  sourceCodec = 'unknown',
  sourceBitrateKbps = null,
  sourceContainer = null,
  targetFormat = 'mp3',
  targetBitrateKbps = '192',
} = {}) {
  const normSourceCodec = String(sourceCodec || 'unknown').toLowerCase().trim();
  const normTargetFormat = String(targetFormat || 'mp3').toLowerCase().trim();
  const isLosslessOrigin = LOSSLESS_CODECS.has(normSourceCodec);
  const targetIsLossless = normTargetFormat === 'flac' || normTargetFormat === 'wav';
  const isUpconversionFromLossy = !isLosslessOrigin && targetIsLossless;

  let note = null;
  if (isUpconversionFromLossy) {
    note =
      `Nguồn gốc là ${normSourceCodec.toUpperCase()}${sourceBitrateKbps ? ` (${sourceBitrateKbps} kbps)` : ''}. ` +
      `Xuất sang ${normTargetFormat.toUpperCase()} không thể khôi phục chi tiết âm thanh đã mất khi nén lossy.`;
  }

  return {
    isLosslessOrigin,
    isUpconversionFromLossy,
    note,
    source: {
      codec: normSourceCodec,
      bitrateKbps: sourceBitrateKbps ? Number(sourceBitrateKbps) : null,
      container: sourceContainer || null,
      isLosslessOrigin,
    },
    output: {
      format: normTargetFormat,
      bitrateKbps: targetIsLossless ? null : Number(targetBitrateKbps) || 192,
      losslessContainer: targetIsLossless,
    },
  };
}
