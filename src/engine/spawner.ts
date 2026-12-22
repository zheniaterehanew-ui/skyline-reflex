// Non-overlapping arena target spawner and physics updater for Skyline Reflex.
import type { PhaseConfig, TargetKind } from "./scoring.ts";

export interface ArenaTarget {
  id: number;
  kind: TargetKind;
  x: number;
  y: number;
  vx: number;
  vy: number;
  baseRadius: number;
  radius: number;
  spawnedAtMs: number;
  lifetimeMs: number;
  pulsePhase: number;
}

export interface ArenaBounds {
  width: number;
  height: number;
  paddingX: number;
  paddingY: number;
}

export function createTarget(params: {
  id: number;
  bounds: ArenaBounds;
  phase: PhaseConfig;
  existing: readonly ArenaTarget[];
  nowMs: number;
  rng?: () => number;
}): ArenaTarget {
  const rand = params.rng ?? Math.random;
  const roll = rand();
  let kind: TargetKind = "standard";
  if (roll < params.phase.decoyChance) {
    kind = "decoy";
  } else if (roll < params.phase.decoyChance + params.phase.jetBoostChance) {
    kind = "jet_boost";
  }

  const minDim = Math.min(params.bounds.width, params.bounds.height);
  const rawBase = Math.max(26, Math.min(44, minDim * 0.068)) * params.phase.radiusScale;
  const baseRadius = kind === "jet_boost" ? rawBase * 0.84 : kind === "decoy" ? rawBase * 0.94 : rawBase;

  const minX = params.bounds.paddingX + baseRadius;
  const maxX = Math.max(minX + 10, params.bounds.width - params.bounds.paddingX - baseRadius);
  const minY = params.bounds.paddingY + baseRadius;
  const maxY = Math.max(minY + 10, params.bounds.height - params.bounds.paddingY - baseRadius);

  // Pick a spawn position well separated from existing targets to guarantee fair flick drills.
  let chosenX = minX + rand() * (maxX - minX);
  let chosenY = minY + rand() * (maxY - minY);
  let bestClearance = -1;

  for (let attempt = 0; attempt < 14; attempt++) {
    const cx = minX + rand() * (maxX - minX);
    const cy = minY + rand() * (maxY - minY);
    let minClear = Infinity;
    for (const other of params.existing) {
      const d = Math.hypot(cx - other.x, cy - other.y) - (baseRadius + other.baseRadius + 24);
      if (d < minClear) minClear = d;
    }
    if (minClear >= 0) {
      chosenX = cx;
      chosenY = cy;
      break;
    }
    if (minClear > bestClearance) {
      bestClearance = minClear;
      chosenX = cx;
      chosenY = cy;
    }
  }

  const speed = kind === "jet_boost"
    ? Math.max(70, params.phase.targetSpeedPxPerSec * 1.35)
    : params.phase.targetSpeedPxPerSec;
  const angle = rand() * Math.PI * 2;
  const vx = speed > 0 ? Math.cos(angle) * speed : 0;
  const vy = speed > 0 ? Math.sin(angle) * speed : 0;

  return {
    id: params.id,
    kind,
    x: chosenX,
    y: chosenY,
    vx,
    vy,
    baseRadius,
    radius: baseRadius,
    spawnedAtMs: params.nowMs,
    lifetimeMs: kind === "jet_boost" ? Math.round(params.phase.targetLifetimeMs * 0.82) : params.phase.targetLifetimeMs,
    pulsePhase: rand() * Math.PI * 2
  };
}

export function stepTargets(
  targets: ArenaTarget[],
  bounds: ArenaBounds,
  dtSec: number,
  nowMs: number
): { active: ArenaTarget[]; expiredStandardCount: number } {
  const active: ArenaTarget[] = [];
  let expiredStandardCount = 0;

  for (const t of targets) {
    const ageMs = nowMs - t.spawnedAtMs;
    if (ageMs >= t.lifetimeMs) {
      if (t.kind === "standard") {
        expiredStandardCount += 1;
      }
      continue;
    }

    const lifeRatio = ageMs / t.lifetimeMs;
    // Smooth pop-in (first 10%) and gentle urgency shrink (last 35%)
    const scale = lifeRatio < 0.1
      ? 0.45 + (lifeRatio / 0.1) * 0.55
      : lifeRatio > 0.65
        ? Math.max(0.58, 1 - ((lifeRatio - 0.65) / 0.35) * 0.42)
        : 1;
    t.radius = t.baseRadius * scale;

    t.x += t.vx * dtSec;
    t.y += t.vy * dtSec;

    const minX = bounds.paddingX + t.radius;
    const maxX = bounds.width - bounds.paddingX - t.radius;
    const minY = bounds.paddingY + t.radius;
    const maxY = bounds.height - bounds.paddingY - t.radius;

    if (t.x < minX) {
      t.x = minX;
      t.vx = Math.abs(t.vx);
    } else if (t.x > maxX) {
      t.x = maxX;
      t.vx = -Math.abs(t.vx);
    }
    if (t.y < minY) {
      t.y = minY;
      t.vy = Math.abs(t.vy);
    } else if (t.y > maxY) {
      t.y = maxY;
      t.vy = -Math.abs(t.vy);
    }

    active.push(t);
  }

  return { active, expiredStandardCount };
}
