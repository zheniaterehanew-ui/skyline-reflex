// Application wiring: HUD, Booth Kiosk Auto-Attract timer, Offline Leaderboard, and Operator Drawer.
import "./styles.css";
import { SkylineReflexGame, renderShotHeatmap, type HudSnapshot, type ScreenMode } from "./engine/game.ts";
import { BoothLeaderboard } from "./engine/leaderboard.ts";
import type { RunSummary, ShotTelemetry } from "./engine/scoring.ts";

const IDLE_ATTRACT_TIMEOUT_MS = 30_000;

const byId = <T extends HTMLElement>(id: string): T => {
  const el = document.getElementById(id);
  if (!el) throw new Error(`Missing required element #${id}`);
  return el as T;
};

const canvas = byId<HTMLCanvasElement>("arena-canvas");
const attractOverlay = byId<HTMLElement>("overlay-attract");
const countdownOverlay = byId<HTMLElement>("overlay-countdown");
const resultsOverlay = byId<HTMLElement>("overlay-results");
const operatorDrawer = byId<HTMLElement>("operator-drawer");

const hudScore = byId<HTMLElement>("hud-score");
const hudTimer = byId<HTMLElement>("hud-timer");
const hudCombo = byId<HTMLElement>("hud-combo");
const hudAcc = byId<HTMLElement>("hud-acc");
const hudPhase = byId<HTMLElement>("hud-phase");
const hudPhaseSub = byId<HTMLElement>("hud-phase-sub");
const countdownNum = byId<HTMLElement>("countdown-num");
const idleHint = byId<HTMLElement>("idle-reset-hint");

const leaderboard = new BoothLeaderboard();
let latestSummary: RunSummary | null = null;
let scoreSavedForCurrentRun = false;
let idleTimerId: number | null = null;
let idleCountdownIntervalId: number | null = null;
let idleSecondsLeft = 30;

function renderLeaderboardInto(listEl: HTMLElement, highlightId?: string): void {
  const top = leaderboard.getTop(8);
  listEl.innerHTML = "";
  if (!top.length) {
    const li = document.createElement("li");
    li.className = "lb-empty";
    li.textContent = "No booth scores yet — be the first on the board!";
    listEl.append(li);
    return;
  }
  top.forEach((entry, idx) => {
    const li = document.createElement("li");
    li.className = "lb-row" + (entry.id === highlightId ? " lb-row-highlight" : "");
    li.innerHTML = `
      <span class="lb-rank">#${idx + 1}</span>
      <span class="lb-tag"></span>
      <span class="lb-tier"></span>
      <span class="lb-meta">${entry.accuracyPct}% · ${entry.avgReactionMs}ms</span>
      <strong class="lb-score">${entry.score.toLocaleString()}</strong>
    `;
    const tagEl = li.querySelector(".lb-tag");
    const tierEl = li.querySelector(".lb-tier");
    if (tagEl) tagEl.textContent = entry.tag;
    if (tierEl) tierEl.textContent = entry.rankLabel;
    listEl.append(li);
  });
}

function refreshAllLeaderboards(highlightId?: string): void {
  renderLeaderboardInto(byId<HTMLElement>("attract-leaderboard"), highlightId);
  renderLeaderboardInto(byId<HTMLElement>("results-leaderboard"), highlightId);
}

function clearIdleTimers(): void {
  if (idleTimerId !== null) {
    window.clearTimeout(idleTimerId);
    idleTimerId = null;
  }
  if (idleCountdownIntervalId !== null) {
    window.clearInterval(idleCountdownIntervalId);
    idleCountdownIntervalId = null;
  }
  idleHint.textContent = "";
}

function armBoothAutoAttract(): void {
  clearIdleTimers();
  idleSecondsLeft = Math.round(IDLE_ATTRACT_TIMEOUT_MS / 1000);
  idleHint.textContent = `Booth auto-reset in ${idleSecondsLeft}s`;
  idleCountdownIntervalId = window.setInterval(() => {
    idleSecondsLeft = Math.max(0, idleSecondsLeft - 1);
    idleHint.textContent = `Booth auto-reset in ${idleSecondsLeft}s`;
  }, 1000);
  idleTimerId = window.setTimeout(() => {
    clearIdleTimers();
    game.returnToAttract();
  }, IDLE_ATTRACT_TIMEOUT_MS);
}

function showOverlayForMode(mode: ScreenMode): void {
  attractOverlay.hidden = mode !== "attract";
  countdownOverlay.hidden = mode !== "countdown";
  resultsOverlay.hidden = mode !== "results";
  canvas.classList.toggle("is-playing", mode === "playing");
  if (mode === "results") {
    armBoothAutoAttract();
  } else {
    clearIdleTimers();
  }
}

function onHudUpdate(hud: HudSnapshot): void {
  hudScore.textContent = hud.score.toLocaleString();
  hudTimer.textContent = `${hud.timeRemainingSec.toFixed(1)}s`;
  hudCombo.textContent = `${hud.combo} (x${hud.multiplier})`;
  hudAcc.textContent = `${hud.accuracyPct}%`;
  hudPhase.textContent = hud.phaseLabel;
  hudPhaseSub.textContent = hud.phaseSubtitle;
  if (hud.mode === "countdown") {
    countdownNum.textContent = String(hud.countdownValue);
  }
}

function onRunComplete(summary: RunSummary, shots: ShotTelemetry[]): void {
  latestSummary = summary;
  scoreSavedForCurrentRun = false;

  byId<HTMLElement>("res-score").textContent = summary.score.toLocaleString();
  const rankBadge = byId<HTMLElement>("res-rank");
  rankBadge.textContent = summary.rank.label;
  rankBadge.style.borderColor = summary.rank.color;
  rankBadge.style.color = summary.rank.color;
  byId<HTMLElement>("res-tagline").textContent = summary.rank.tagline;

  byId<HTMLElement>("res-acc").textContent = `${summary.accuracyPct}%`;
  byId<HTMLElement>("res-reaction").textContent = summary.avgReactionMs ? `${summary.avgReactionMs} ms` : "—";
  byId<HTMLElement>("res-best").textContent = summary.bestReactionMs ? `${summary.bestReactionMs} ms` : "—";
  byId<HTMLElement>("res-combo").textContent = `${summary.peakCombo}`;
  byId<HTMLElement>("res-bullseye").textContent = `${summary.bullseyePct}%`;
  byId<HTMLElement>("res-kpm").textContent = `${summary.targetsPerMin}/m`;

  const saveForm = byId<HTMLFormElement>("save-score-form");
  saveForm.hidden = false;
  byId<HTMLElement>("save-score-status").textContent = "";
  const tagInput = byId<HTMLInputElement>("player-tag-input");
  tagInput.value = "";
  tagInput.focus();

  renderShotHeatmap(byId<HTMLCanvasElement>("shot-heatmap"), shots);
  refreshAllLeaderboards();
}

const game = new SkylineReflexGame(canvas, {
  onHudUpdate,
  onRunComplete,
  onModeChange: showOverlayForMode
});

// Start / Play Again buttons
byId<HTMLButtonElement>("btn-play-start").addEventListener("click", () => game.startRun());
byId<HTMLButtonElement>("btn-play-again").addEventListener("click", () => game.startRun());
byId<HTMLButtonElement>("btn-back-attract").addEventListener("click", () => game.returnToAttract());

// Duration quick-toggle pills on Attract screen
for (const btn of document.querySelectorAll<HTMLButtonElement>("[data-duration]")) {
  btn.addEventListener("click", () => {
    const secs = Number(btn.dataset.duration || "45");
    game.setDurationSec(secs);
    for (const peer of document.querySelectorAll<HTMLButtonElement>("[data-duration]")) {
      peer.classList.toggle("active", peer === btn);
    }
    const opDur = byId<HTMLSelectElement>("op-duration");
    opDur.value = String(secs);
  });
}

// Save score to local offline booth leaderboard
byId<HTMLFormElement>("save-score-form").addEventListener("submit", (e) => {
  e.preventDefault();
  if (!latestSummary || scoreSavedForCurrentRun) return;
  const tagInput = byId<HTMLInputElement>("player-tag-input");
  const { entry, position } = leaderboard.recordScore({
    tag: tagInput.value,
    score: latestSummary.score,
    accuracyPct: latestSummary.accuracyPct,
    avgReactionMs: latestSummary.avgReactionMs,
    rankLabel: latestSummary.rank.label,
    durationSec: latestSummary.durationSec
  });
  scoreSavedForCurrentRun = true;
  byId<HTMLFormElement>("save-score-form").hidden = true;
  byId<HTMLElement>("save-score-status").textContent = `Locked in as ${entry.tag} — Ranked #${position} on this booth!`;
  refreshAllLeaderboards(entry.id);
  armBoothAutoAttract();
});

// Typing in tag resets the booth idle auto-return timer
byId<HTMLInputElement>("player-tag-input").addEventListener("input", () => {
  if (game.getMode() === "results") armBoothAutoAttract();
});

// Mute toggle
const muteBtn = byId<HTMLButtonElement>("btn-mute");
muteBtn.addEventListener("click", () => {
  game.audio.enabled = !game.audio.enabled;
  muteBtn.textContent = game.audio.enabled ? "SFX: ON" : "SFX: OFF";
});

// Fullscreen kiosk toggle
byId<HTMLButtonElement>("btn-fullscreen").addEventListener("click", () => {
  if (!document.fullscreenElement) {
    void document.documentElement.requestFullscreen?.().catch(() => {});
  } else {
    void document.exitFullscreen?.().catch(() => {});
  }
});

// Booth Operator Drawer (button or Ctrl+Shift+B)
const toggleOperator = (): void => {
  operatorDrawer.hidden = !operatorDrawer.hidden;
};
byId<HTMLButtonElement>("btn-operator").addEventListener("click", toggleOperator);
byId<HTMLButtonElement>("btn-op-close").addEventListener("click", toggleOperator);

byId<HTMLSelectElement>("op-duration").addEventListener("change", (e) => {
  const val = Number((e.target as HTMLSelectElement).value);
  game.setDurationSec(val);
});

byId<HTMLButtonElement>("btn-op-export").addEventListener("click", () => {
  const csv = leaderboard.exportCsv();
  const blob = new Blob([csv], { type: "text/csv;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = "skyline-reflex-booth-leaderboard.csv";
  document.body.append(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
});

byId<HTMLButtonElement>("btn-op-reset-seed").addEventListener("click", () => {
  leaderboard.resetToSeeded();
  refreshAllLeaderboards();
});

byId<HTMLButtonElement>("btn-op-clear").addEventListener("click", () => {
  leaderboard.clearAll();
  refreshAllLeaderboards();
});

// Keyboard shortcuts for booth convenience
window.addEventListener("keydown", (e) => {
  if (e.ctrlKey && e.shiftKey && e.key.toLowerCase() === "b") {
    e.preventDefault();
    toggleOperator();
    return;
  }
  if (e.key === "Escape" && game.getMode() === "playing") {
    game.returnToAttract();
  }
});

refreshAllLeaderboards();
showOverlayForMode("attract");
