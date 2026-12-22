import { describe, expect, it } from "vitest";
import {
  computeRunSummary,
  getComboMultiplier,
  getPhaseForElapsed,
  getRankForScore,
  scoreTargetHit
} from "../src/engine/scoring.ts";
import { BoothLeaderboard, sanitizePlayerTag, type StorageLike } from "../src/engine/leaderboard.ts";
import { createTarget, stepTargets, type ArenaBounds } from "../src/engine/spawner.ts";

class MemoryStorage implements StorageLike {
  private map = new Map<string, string>();
  getItem(key: string): string | null { return this.map.get(key) ?? null; }
  setItem(key: string, value: string): void { this.map.set(key, value); }
  removeItem(key: string): void { this.map.delete(key); }
}

describe("Skyline Reflex scoring & phase progression", () => {
  it("transitions across all 3 phases across a 45s booth session", () => {
    expect(getPhaseForElapsed(0, 45).id).toBe("grid_flick");
    expect(getPhaseForElapsed(14.9, 45).id).toBe("grid_flick");
    expect(getPhaseForElapsed(15.1, 45).id).toBe("clutch_decoy");
    expect(getPhaseForElapsed(30.1, 45).id).toBe("sky_overdrive");
  });

  it("scales combo multipliers cleanly up to x5 overdrive", () => {
    expect(getComboMultiplier(0)).toBe(1);
    expect(getComboMultiplier(3)).toBe(2);
    expect(getComboMultiplier(8)).toBe(3);
    expect(getComboMultiplier(15)).toBe(4);
    expect(getComboMultiplier(24)).toBe(5);
  });

  it("rewards bullseye speed hits and penalizes flash decoys", () => {
    const bull = scoreTargetHit({
      kind: "standard",
      distanceRatio: 0.18,
      reactionMs: 260,
      comboBeforeHit: 7 // newCombo = 8 -> x3
    });
    expect(bull.bullseye).toBe(true);
    expect(bull.multiplier).toBe(3);
    expect(bull.pointsDelta).toBe((150 + 50) * 3);

    const jet = scoreTargetHit({
      kind: "jet_boost",
      distanceRatio: 0.25,
      reactionMs: 280,
      comboBeforeHit: 2 // newCombo = 3 -> x2
    });
    expect(jet.pointsDelta).toBe((240 + 50) * 2);

    const decoy = scoreTargetHit({
      kind: "decoy",
      distanceRatio: 0.1,
      reactionMs: 200,
      comboBeforeHit: 18
    });
    expect(decoy.pointsDelta).toBe(-300);
    expect(decoy.newCombo).toBe(0);
    expect(decoy.multiplier).toBe(1);
  });

  it("computes accurate run summary telemetry and rank tiers", () => {
    const summary = computeRunSummary({
      score: 15200,
      hits: 42,
      bullseyes: 21,
      misses: 6,
      decoyHits: 2,
      reactionSamplesMs: [220, 300, 380],
      peakCombo: 19,
      durationSec: 45
    });
    expect(summary.shotsFired).toBe(50);
    expect(summary.accuracyPct).toBe(84);
    expect(summary.bullseyePct).toBe(50);
    expect(summary.avgReactionMs).toBe(300);
    expect(summary.bestReactionMs).toBe(220);
    expect(summary.targetsPerMin).toBe(56);
    expect(summary.rank.id).toBe("PRO_READY");
    expect(getRankForScore(21500).id).toBe("SKYS_THE_LIMIT");
  });
});

describe("Booth offline leaderboard & CSV safety", () => {
  it("sanitizes arcade tags, sorts scores descending, and persists offline", () => {
    expect(sanitizePlayerTag(" c9@pro! ")).toBe("C9PRO");
    expect(sanitizePlayerTag("   ")).toBe("PLAYER");

    const mem = new MemoryStorage();
    const board = new BoothLeaderboard(mem);
    const { position } = board.recordScore({
      tag: "ACE99",
      score: 19950,
      accuracyPct: 97,
      avgReactionMs: 245,
      rankLabel: "STAGE PRO",
      durationSec: 45
    });
    expect(position).toBe(1);

    // Reload from same offline storage
    const reloaded = new BoothLeaderboard(mem);
    expect(reloaded.getTop(1)[0].tag).toBe("ACE99");
    expect(reloaded.getTop(1)[0].score).toBe(19950);
  });

  it("neutralizes spreadsheet formula characters in exported booth CSV", () => {
    const mem = new MemoryStorage();
    const board = new BoothLeaderboard(mem);
    board.clearAll();
    board.recordScore({
      tag: "TEST",
      score: 5000,
      accuracyPct: 88,
      avgReactionMs: 310,
      rankLabel: "=CMD()",
      durationSec: 45
    });
    const csv = board.exportCsv();
    expect(csv).toContain("\"'=CMD()\"");
  });
});

describe("Arena spawner & physics bounds", () => {
  const bounds: ArenaBounds = { width: 1200, height: 700, paddingX: 60, paddingY: 90 };

  it("spawns targets inside safe bounds and bounces smoothly without escaping", () => {
    const phase = getPhaseForElapsed(35, 45);
    const t = createTarget({ id: 1, bounds, phase, existing: [], nowMs: 1000, rng: () => 0.5 });
    expect(t.x).toBeGreaterThanOrEqual(bounds.paddingX);
    expect(t.x).toBeLessThanOrEqual(bounds.width - bounds.paddingX);

    // Force target against left wall moving left and verify bounce
    t.x = bounds.paddingX;
    t.vx = -200;
    const { active } = stepTargets([t], bounds, 0.2, 1200);
    expect(active.length).toBe(1);
    expect(active[0].vx).toBeGreaterThan(0);

    // Expire target after lifetime
    const afterExpiry = stepTargets(active, bounds, 0.1, 1000 + t.lifetimeMs + 50);
    expect(afterExpiry.active.length).toBe(0);
  });
});
