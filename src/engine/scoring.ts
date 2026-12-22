// Deterministic esports scoring, combo multiplier, phase progression, and skill-rank telemetry.

export type GamePhaseId = "grid_flick" | "clutch_decoy" | "sky_overdrive";

export type TargetKind = "standard" | "jet_boost" | "decoy";

export type RankTierId =
  | "ROOKIE"
  | "CHALLENGER"
  | "STRIKER"
  | "ACE"
  | "PRO_READY"
  | "SKYS_THE_LIMIT";

export interface RankTier {
  id: RankTierId;
  label: string;
  minScore: number;
  color: string;
  tagline: string;
}

export interface PhaseConfig {
  id: GamePhaseId;
  label: string;
  subtitle: string;
  maxTargets: number;
  spawnIntervalMs: number;
  targetLifetimeMs: number;
  targetSpeedPxPerSec: number;
  decoyChance: number;
  jetBoostChance: number;
  radiusScale: number;
}

export interface ShotTelemetry {
  normalizedDx: number; // -1..1 relative to target radius
  normalizedDy: number; // -1..1 relative to target radius
  bullseye: boolean;
  reactionMs: number;
}

export interface RunSummary {
  score: number;
  hits: number;
  bullseyes: number;
  misses: number;
  decoyHits: number;
  shotsFired: number;
  accuracyPct: number;
  bullseyePct: number;
  avgReactionMs: number;
  bestReactionMs: number;
  peakCombo: number;
  targetsPerMin: number;
  durationSec: number;
  rank: RankTier;
}

export const RANK_TIERS: readonly RankTier[] = [
  { id: "ROOKIE", label: "BOOTH ROOKIE", minScore: 0, color: "#94a3b8", tagline: "Warmed up and ready for another queue." },
  { id: "CHALLENGER", label: "ACADEMY CHALLENGER", minScore: 2500, color: "#38bdf8", tagline: "Clean flick fundamentals under pressure." },
  { id: "STRIKER", label: "ARENA STRIKER", minScore: 5500, color: "#00aeef", tagline: "Sharp crosshair placement and quick switches." },
  { id: "ACE", label: "CLUTCH ACE", minScore: 9500, color: "#a855f7", tagline: "Tournament-grade reflexes and decoy discipline." },
  { id: "PRO_READY", label: "STAGE PRO", minScore: 14500, color: "#ff8a00", tagline: "Main-stage ready — crowds are watching." },
  { id: "SKYS_THE_LIMIT", label: "SKY'S THE LIMIT", minScore: 20000, color: "#fe315d", tagline: "Elite ceiling shattered — peak booth legend!" }
] as const;

export function getPhaseForElapsed(elapsedSec: number, durationSec: number): PhaseConfig {
  const ratio = durationSec > 0 ? Math.min(1, Math.max(0, elapsedSec / durationSec)) : 0;
  if (ratio < 1 / 3) {
    return {
      id: "grid_flick",
      label: "PHASE 1 · GRID FLICK",
      subtitle: "Snap onto cyan cores — center hits earn +150 Bullseye",
      maxTargets: 3,
      spawnIntervalMs: 740,
      targetLifetimeMs: 2400,
      targetSpeedPxPerSec: 0,
      decoyChance: 0,
      jetBoostChance: 0.14,
      radiusScale: 1.0
    };
  }
  if (ratio < 2 / 3) {
    return {
      id: "clutch_decoy",
      label: "PHASE 2 · CLUTCH & DECOY",
      subtitle: "Track moving orbs — AVOID crimson Flash Decoys!",
      maxTargets: 4,
      spawnIntervalMs: 620,
      targetLifetimeMs: 2150,
      targetSpeedPxPerSec: 88,
      decoyChance: 0.22,
      jetBoostChance: 0.18,
      radiusScale: 0.92
    };
  }
  return {
    id: "sky_overdrive",
    label: "PHASE 3 · SKY'S THE LIMIT",
    subtitle: "OVERDRIVE! High-speed shrinking cores — push the multiplier!",
    maxTargets: 5,
    spawnIntervalMs: 500,
    targetLifetimeMs: 1850,
    targetSpeedPxPerSec: 135,
    decoyChance: 0.24,
    jetBoostChance: 0.22,
    radiusScale: 0.84
  };
}

export function getComboMultiplier(combo: number): number {
  if (combo >= 24) return 5;
  if (combo >= 15) return 4;
  if (combo >= 8) return 3;
  if (combo >= 3) return 2;
  return 1;
}

export function scoreTargetHit(params: {
  kind: TargetKind;
  distanceRatio: number; // 0 = exact center, 1 = outer edge
  reactionMs: number;
  comboBeforeHit: number;
}): {
  pointsDelta: number;
  newCombo: number;
  multiplier: number;
  bullseye: boolean;
  label: string;
} {
  if (params.kind === "decoy") {
    return {
      pointsDelta: -300,
      newCombo: 0,
      multiplier: 1,
      bullseye: false,
      label: "FLASH DECOY -300"
    };
  }

  const newCombo = params.comboBeforeHit + 1;
  const multiplier = getComboMultiplier(newCombo);
  const bullseye = params.distanceRatio <= 0.42;
  const speedBonus = params.reactionMs <= 320 ? 50 : params.reactionMs <= 550 ? 25 : 0;

  if (params.kind === "jet_boost") {
    const base = bullseye ? 240 : 170;
    const pointsDelta = (base + speedBonus) * multiplier;
    return {
      pointsDelta,
      newCombo,
      multiplier,
      bullseye,
      label: bullseye ? `JET CORE +${pointsDelta}` : `JET BOOST +${pointsDelta}`
    };
  }

  const base = bullseye ? 150 : 85;
  const pointsDelta = (base + speedBonus) * multiplier;
  return {
    pointsDelta,
    newCombo,
    multiplier,
    bullseye,
    label: bullseye ? `BULLSEYE +${pointsDelta}` : `+${pointsDelta}`
  };
}

export function getRankForScore(score: number): RankTier {
  let matched = RANK_TIERS[0];
  for (const tier of RANK_TIERS) {
    if (score >= tier.minScore) {
      matched = tier;
    }
  }
  return matched;
}

export function computeRunSummary(input: {
  score: number;
  hits: number;
  bullseyes: number;
  misses: number;
  decoyHits: number;
  reactionSamplesMs: number[];
  peakCombo: number;
  durationSec: number;
}): RunSummary {
  const clampedScore = Math.max(0, Math.round(input.score));
  const shotsFired = input.hits + input.misses + input.decoyHits;
  const accuracyPct = shotsFired > 0 ? Math.round((input.hits / shotsFired) * 100) : 0;
  const bullseyePct = input.hits > 0 ? Math.round((input.bullseyes / input.hits) * 100) : 0;
  const validReactions = input.reactionSamplesMs.filter((n) => Number.isFinite(n) && n > 0);
  const avgReactionMs = validReactions.length
    ? Math.round(validReactions.reduce((a, b) => a + b, 0) / validReactions.length)
    : 0;
  const bestReactionMs = validReactions.length ? Math.round(Math.min(...validReactions)) : 0;
  const targetsPerMin = input.durationSec > 0 ? Math.round((input.hits / input.durationSec) * 60) : 0;

  return {
    score: clampedScore,
    hits: input.hits,
    bullseyes: input.bullseyes,
    misses: input.misses,
    decoyHits: input.decoyHits,
    shotsFired,
    accuracyPct,
    bullseyePct,
    avgReactionMs,
    bestReactionMs,
    peakCombo: input.peakCombo,
    targetsPerMin,
    durationSec: input.durationSec,
    rank: getRankForScore(clampedScore)
  };
}
