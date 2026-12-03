const VARIANT_MODIFIERS = [
  'live',
  'remix',
  'cover',
  'karaoke',
  'instrumental',
  'acoustic',
  'sped up',
  'slowed',
  'reverb',
  '8d',
  'nightcore',
  'acapella',
];

function normalizeText(value) {
  return String(value || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

const NOISE_TOKENS = new Set(['official', 'audio', 'video', 'lyric', 'lyrics', 'hd', '4k', 'mv', 'topic']);

function tokenCoverage(expected, candidateText) {
  const expTokens = normalizeText(expected).split(' ').filter(Boolean);
  const candSet = new Set(
    normalizeText(candidateText)
      .split(' ')
      .filter((t) => t && !NOISE_TOKENS.has(t))
  );
  if (expTokens.length === 0 || candSet.size === 0) return 0;
  let overlap = 0;
  for (const t of expTokens) {
    if (candSet.has(t)) overlap += 1;
  }
  const coverage = overlap / expTokens.length;
  const normExp = normalizeText(expected);
  const normCand = normalizeText(candidateText);
  const substringBonus = normExp && normCand.includes(normExp) ? 0.1 : 0;
  return Math.min(1, coverage * 0.9 + substringBonus);
}

function extractModifiers(title) {
  const norm = normalizeText(title);
  const found = new Set();
  for (const mod of VARIANT_MODIFIERS) {
    if (norm.includes(mod)) found.add(mod);
  }
  return found;
}

/**
 * Score how well an external audio candidate matches the requested Spotify/track metadata.
 */
export function scoreAudioMatch(expectedTrack, candidate) {
  const reasons = [];
  const expTitle = expectedTrack?.title || '';
  const candTitle = candidate?.title || '';
  const expArtist = expectedTrack?.artist || expectedTrack?.artistName || '';
  const candArtist = candidate?.artist || candidate?.uploader || candidate?.channel || '';

  const titleSim = tokenCoverage(expTitle, candTitle);
  const artistSim = tokenCoverage(expArtist, `${candArtist} ${candTitle}`);

  let score = titleSim * 0.55 + artistSim * 0.25;

  // Duration comparison (weight 0.20)
  const expDurMs = Number(expectedTrack?.durationMs || 0);
  const candDurMs = Number(candidate?.durationMs || (candidate?.durationSec ? candidate.durationSec * 1000 : 0));
  if (expDurMs > 0 && candDurMs > 0) {
    const diffSec = Math.abs(expDurMs - candDurMs) / 1000;
    if (diffSec <= 3) {
      score += 0.2;
    } else if (diffSec <= 8) {
      score += 0.14;
      reasons.push(`duration_diff_${Math.round(diffSec)}s`);
    } else if (diffSec <= 20) {
      score += 0.05;
      reasons.push(`duration_mismatch_${Math.round(diffSec)}s`);
    } else {
      score -= 0.15;
      reasons.push(`large_duration_mismatch_${Math.round(diffSec)}s`);
    }
  } else {
    score += 0.1;
    reasons.push('duration_unknown');
  }

  // Variant modifier mismatch penalty (live/remix/cover/sped up)
  const expMods = extractModifiers(expTitle);
  const candMods = extractModifiers(candTitle);
  for (const mod of candMods) {
    if (!expMods.has(mod)) {
      score -= 0.22;
      reasons.push(`unexpected_modifier_${mod}`);
    }
  }
  for (const mod of expMods) {
    if (!candMods.has(mod)) {
      score -= 0.15;
      reasons.push(`missing_modifier_${mod}`);
    }
  }

  const clamped = Math.max(0, Math.min(1, Number(score.toFixed(4))));
  let confidence = 'low';
  if (clamped >= 0.78) confidence = 'high';
  else if (clamped >= 0.55) confidence = 'medium';

  return {
    score: clamped,
    confidence,
    ambiguous: clamped < 0.72,
    reasons,
    candidate,
  };
}

export function selectBestAudioMatch(expectedTrack, candidates = []) {
  if (!Array.isArray(candidates) || candidates.length === 0) {
    return { best: null, ambiguous: true, ranked: [] };
  }
  const ranked = candidates
    .map((c) => scoreAudioMatch(expectedTrack, c))
    .sort((a, b) => b.score - a.score);

  const best = ranked[0];
  const runnerUp = ranked[1];
  const closeTie = runnerUp && Math.abs(best.score - runnerUp.score) < 0.05 && best.score < 0.85;

  return {
    best,
    ambiguous: Boolean(best.ambiguous || closeTie),
    ranked,
  };
}
