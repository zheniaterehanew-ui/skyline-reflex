// Offline Booth-Ready Local Live Leaderboard (persisted in localStorage, zero Wi-Fi required).
// Supports CSV/JSON export for Cloud9 booth operators, formula-safe CSV escaping, and clean reset.

export interface LeaderboardEntry {
  id: string;
  tag: string;
  score: number;
  accuracyPct: number;
  avgReactionMs: number;
  rankLabel: string;
  durationSec: number;
  recordedAt: string;
}

export interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

const STORAGE_KEY = "skyline_reflex_booth_leaderboard_v1";
const MAX_ENTRIES = 50;

export const SEEDED_BOOTH_ENTRIES: readonly LeaderboardEntry[] = [
  {
    id: "seed-1",
    tag: "SKY9",
    score: 16240,
    accuracyPct: 94,
    avgReactionMs: 288,
    rankLabel: "STAGE PRO",
    durationSec: 60,
    recordedAt: "2026-12-20T10:00:00.000Z"
  },
  {
    id: "seed-2",
    tag: "JETB",
    score: 12450,
    accuracyPct: 91,
    avgReactionMs: 332,
    rankLabel: "CLUTCH ACE",
    durationSec: 60,
    recordedAt: "2026-12-20T10:15:00.000Z"
  },
  {
    id: "seed-3",
    tag: "FLCK",
    score: 8920,
    accuracyPct: 86,
    avgReactionMs: 390,
    rankLabel: "ARENA STRIKER",
    durationSec: 60,
    recordedAt: "2026-12-20T10:30:00.000Z"
  }
];

export function sanitizePlayerTag(raw: string): string {
  const cleaned = String(raw || "")
    .toUpperCase()
    .replace(/[^A-Z0-9_-]/g, "")
    .slice(0, 10);
  return cleaned || "PLAYER";
}

export class BoothLeaderboard {
  private readonly storage: StorageLike | null;
  private entries: LeaderboardEntry[] = [];

  constructor(storage?: StorageLike | null) {
    this.storage = storage !== undefined
      ? storage
      : (typeof globalThis.localStorage !== "undefined" ? globalThis.localStorage : null);
    this.entries = this.load();
  }

  private load(): LeaderboardEntry[] {
    if (!this.storage) {
      return SEEDED_BOOTH_ENTRIES.map((e) => ({ ...e }));
    }
    try {
      const raw = this.storage.getItem(STORAGE_KEY);
      if (!raw) {
        return SEEDED_BOOTH_ENTRIES.map((e) => ({ ...e }));
      }
      const parsed = JSON.parse(raw);
      if (!Array.isArray(parsed)) {
        return SEEDED_BOOTH_ENTRIES.map((e) => ({ ...e }));
      }
      return this.sortEntries(parsed.filter(isValidEntry)).slice(0, MAX_ENTRIES);
    } catch {
      return SEEDED_BOOTH_ENTRIES.map((e) => ({ ...e }));
    }
  }

  private save(): void {
    if (!this.storage) return;
    try {
      this.storage.setItem(STORAGE_KEY, JSON.stringify(this.entries));
    } catch {
      // Ignore quota errors on locked-down kiosk browsers.
    }
  }

  private sortEntries(list: LeaderboardEntry[]): LeaderboardEntry[] {
    return [...list].sort((a, b) => {
      if (b.score !== a.score) return b.score - a.score;
      if (b.accuracyPct !== a.accuracyPct) return b.accuracyPct - a.accuracyPct;
      return a.avgReactionMs - b.avgReactionMs;
    });
  }

  getTop(limit = 10): LeaderboardEntry[] {
    return this.entries.slice(0, limit).map((e) => ({ ...e }));
  }

  getAll(): LeaderboardEntry[] {
    return this.entries.map((e) => ({ ...e }));
  }

  recordScore(input: {
    tag: string;
    score: number;
    accuracyPct: number;
    avgReactionMs: number;
    rankLabel: string;
    durationSec: number;
  }): { entry: LeaderboardEntry; position: number } {
    const entry: LeaderboardEntry = {
      id: `run-${Date.now()}-${Math.floor(Math.random() * 10000)}`,
      tag: sanitizePlayerTag(input.tag),
      score: Math.max(0, Math.round(input.score)),
      accuracyPct: Math.max(0, Math.min(100, Math.round(input.accuracyPct))),
      avgReactionMs: Math.max(0, Math.round(input.avgReactionMs)),
      rankLabel: String(input.rankLabel || "BOOTH ROOKIE").slice(0, 32),
      durationSec: Math.max(15, Math.round(input.durationSec)),
      recordedAt: new Date().toISOString()
    };

    this.entries = this.sortEntries([...this.entries, entry]).slice(0, MAX_ENTRIES);
    this.save();
    const idx = this.entries.findIndex((e) => e.id === entry.id);
    return { entry, position: idx === -1 ? this.entries.length + 1 : idx + 1 };
  }

  resetToSeeded(): void {
    this.entries = SEEDED_BOOTH_ENTRIES.map((e) => ({ ...e }));
    this.save();
  }

  clearAll(): void {
    this.entries = [];
    this.save();
  }

  exportCsv(): string {
    const safeCell = (val: string | number): string => {
      const str = String(val);
      const neutralized = /^[=+\-@\t\r]/.test(str) ? `'${str}` : str;
      return `"${neutralized.replace(/"/g, '""')}"`;
    };
    const header = ["Rank", "Tag", "Score", "AccuracyPct", "AvgReactionMs", "Tier", "DurationSec", "RecordedAt"];
    const rows = this.entries.map((e, i) => [
      i + 1,
      e.tag,
      e.score,
      e.accuracyPct,
      e.avgReactionMs,
      e.rankLabel,
      e.durationSec,
      e.recordedAt
    ].map(safeCell).join(","));
    return [header.join(","), ...rows].join("\n");
  }
}

function isValidEntry(item: unknown): item is LeaderboardEntry {
  if (!item || typeof item !== "object") return false;
  const obj = item as Record<string, unknown>;
  return (
    typeof obj.id === "string" &&
    typeof obj.tag === "string" &&
    typeof obj.score === "number" &&
    typeof obj.accuracyPct === "number" &&
    typeof obj.avgReactionMs === "number"
  );
}
