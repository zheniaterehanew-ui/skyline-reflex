// High-framerate Canvas 2D esports aim & reflex engine for Skyline Reflex.
// Built with zero-leak object lifecycle for sustained 8-hour booth kiosk runs.
import { ArcadeAudio } from "./audio.ts";
import {
  type GamePhaseId,
  type RunSummary,
  type ShotTelemetry,
  computeRunSummary,
  getComboMultiplier,
  getPhaseForElapsed,
  scoreTargetHit
} from "./scoring.ts";
import { type ArenaBounds, type ArenaTarget, createTarget, stepTargets } from "./spawner.ts";

export type ScreenMode = "attract" | "countdown" | "playing" | "results";

interface Particle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  life: number;
  maxLife: number;
  radius: number;
  color: string;
}

interface FloatingText {
  x: number;
  y: number;
  vy: number;
  text: string;
  subtext: string;
  color: string;
  life: number;
  maxLife: number;
}

export interface HudSnapshot {
  mode: ScreenMode;
  score: number;
  timeRemainingSec: number;
  durationSec: number;
  combo: number;
  multiplier: number;
  accuracyPct: number;
  phaseLabel: string;
  phaseSubtitle: string;
  phaseId: GamePhaseId;
  countdownValue: number;
}

export interface GameCallbacks {
  onHudUpdate: (hud: HudSnapshot) => void;
  onRunComplete: (summary: RunSummary, shots: ShotTelemetry[]) => void;
  onModeChange: (mode: ScreenMode) => void;
}

export class SkylineReflexGame {
  private readonly canvas: HTMLCanvasElement;
  private readonly ctx: CanvasRenderingContext2D;
  private readonly callbacks: GameCallbacks;
  public readonly audio = new ArcadeAudio();

  private mode: ScreenMode = "attract";
  private durationSec = 45;
  private rafId: number | null = null;
  private lastFrameMs = 0;
  private runStartedAtMs = 0;
  private countdownStartedAtMs = 0;
  private lastSpawnMs = 0;
  private nextTargetId = 1;

  private width = 1280;
  private height = 720;
  private dpr = 1;

  private pointerX = 640;
  private pointerY = 360;
  private pointerInside = false;
  private crosshairPulse = 0;
  private screenShake = 0;
  private flashOverlayAlpha = 0;
  private flashOverlayColor = "#fe315d";
  private phaseBannerTimer = 0;
  private phaseBannerText = "";

  private score = 0;
  private combo = 0;
  private peakCombo = 0;
  private hits = 0;
  private bullseyes = 0;
  private misses = 0;
  private decoyHits = 0;
  private reactionSamplesMs: number[] = [];
  private shotTelemetry: ShotTelemetry[] = [];
  private activePhaseId: GamePhaseId = "grid_flick";

  private targets: ArenaTarget[] = [];
  private particles: Particle[] = [];
  private floats: FloatingText[] = [];
  private attractOrbs: Array<{ x: number; y: number; vx: number; vy: number; r: number; hue: string }> = [];

  constructor(canvas: HTMLCanvasElement, callbacks: GameCallbacks) {
    this.canvas = canvas;
    const ctx = canvas.getContext("2d");
    if (!ctx) {
      throw new Error("Canvas 2D context is unavailable.");
    }
    this.ctx = ctx;
    this.callbacks = callbacks;

    this.resize();
    this.initAttractOrbs();
    this.bindInputs();
    this.startLoop();
  }

  public getMode(): ScreenMode {
    return this.mode;
  }

  public getDurationSec(): number {
    return this.durationSec;
  }

  public setDurationSec(seconds: number): void {
    this.durationSec = Math.max(15, Math.min(120, Math.round(seconds)));
    this.emitHud(performance.now());
  }

  public resize(): void {
    const rect = this.canvas.getBoundingClientRect();
    this.width = Math.max(320, Math.floor(rect.width || window.innerWidth));
    this.height = Math.max(300, Math.floor(rect.height || window.innerHeight));
    this.dpr = Math.min(2, window.devicePixelRatio || 1);
    this.canvas.width = Math.floor(this.width * this.dpr);
    this.canvas.height = Math.floor(this.height * this.dpr);
    this.ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
  }

  private initAttractOrbs(): void {
    this.attractOrbs = [];
    const colors = ["#00aeef", "#38bdf8", "#ff8a00", "#fe315d", "#a855f7"];
    for (let i = 0; i < 8; i++) {
      this.attractOrbs.push({
        x: 120 + Math.random() * Math.max(200, this.width - 240),
        y: 120 + Math.random() * Math.max(180, this.height - 240),
        vx: (Math.random() - 0.5) * 90,
        vy: (Math.random() - 0.5) * 90,
        r: 22 + Math.random() * 18,
        hue: colors[i % colors.length]
      });
    }
  }

  public startRun(): void {
    this.resetRunState();
    this.mode = "countdown";
    this.countdownStartedAtMs = performance.now();
    this.callbacks.onModeChange(this.mode);
    this.audio.playPhaseUp();
    this.emitHud(this.countdownStartedAtMs);
  }

  public returnToAttract(): void {
    this.resetRunState();
    this.mode = "attract";
    this.callbacks.onModeChange(this.mode);
    this.emitHud(performance.now());
  }

  private resetRunState(): void {
    this.score = 0;
    this.combo = 0;
    this.peakCombo = 0;
    this.hits = 0;
    this.bullseyes = 0;
    this.misses = 0;
    this.decoyHits = 0;
    this.reactionSamplesMs = [];
    this.shotTelemetry = [];
    this.targets = [];
    this.particles = [];
    this.floats = [];
    this.activePhaseId = "grid_flick";
    this.screenShake = 0;
    this.flashOverlayAlpha = 0;
    this.phaseBannerTimer = 0;
    this.nextTargetId = 1;
  }

  public destroy(): void {
    if (this.rafId !== null) {
      cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
  }

  private getArenaBounds(): ArenaBounds {
    return {
      width: this.width,
      height: this.height,
      paddingX: Math.min(72, Math.max(36, this.width * 0.06)),
      paddingY: Math.min(110, Math.max(82, this.height * 0.14))
    };
  }

  private bindInputs(): void {
    window.addEventListener("resize", () => this.resize());

    this.canvas.addEventListener("pointermove", (e) => {
      const rect = this.canvas.getBoundingClientRect();
      this.pointerX = e.clientX - rect.left;
      this.pointerY = e.clientY - rect.top;
      this.pointerInside = true;
    });

    this.canvas.addEventListener("pointerleave", () => {
      this.pointerInside = false;
    });

    this.canvas.addEventListener("pointerdown", (e) => {
      if (e.button !== 0 && e.pointerType === "mouse") return;
      const rect = this.canvas.getBoundingClientRect();
      this.pointerX = e.clientX - rect.left;
      this.pointerY = e.clientY - rect.top;
      this.pointerInside = true;
      if (this.mode === "playing") {
        this.handleShot(this.pointerX, this.pointerY, performance.now());
      }
    });
  }

  private handleShot(x: number, y: number, nowMs: number): void {
    this.crosshairPulse = 1;
    // Check topmost target first (reverse iteration)
    let hitIndex = -1;
    let bestDist = Infinity;

    for (let i = this.targets.length - 1; i >= 0; i--) {
      const t = this.targets[i];
      const dist = Math.hypot(x - t.x, y - t.y);
      // Generous +4px hitbox feel for crisp esports responsiveness
      if (dist <= t.radius + 4 && dist < bestDist) {
        bestDist = dist;
        hitIndex = i;
      }
    }

    if (hitIndex === -1) {
      this.misses += 1;
      this.combo = 0;
      this.audio.playMiss();
      this.spawnBurst(x, y, "#64748b", 6);
      this.floats.push({
        x,
        y: y - 10,
        vy: -42,
        text: "MISS",
        subtext: "COMBO RESET",
        color: "#94a3b8",
        life: 0.48,
        maxLife: 0.48
      });
      this.emitHud(nowMs);
      return;
    }

    const [target] = this.targets.splice(hitIndex, 1);
    const reactionMs = Math.max(60, Math.round(nowMs - target.spawnedAtMs));
    const distanceRatio = Math.min(1, bestDist / Math.max(1, target.radius));

    const outcome = scoreTargetHit({
      kind: target.kind,
      distanceRatio,
      reactionMs,
      comboBeforeHit: this.combo
    });

    this.score = Math.max(0, this.score + outcome.pointsDelta);
    this.combo = outcome.newCombo;
    if (this.combo > this.peakCombo) {
      this.peakCombo = this.combo;
    }

    if (target.kind === "decoy") {
      this.decoyHits += 1;
      this.screenShake = 11;
      this.flashOverlayColor = "#fe315d";
      this.flashOverlayAlpha = 0.28;
      this.audio.playDecoy();
      this.spawnBurst(target.x, target.y, "#fe315d", 20);
      this.floats.push({
        x: target.x,
        y: target.y - 12,
        vy: -55,
        text: outcome.label,
        subtext: "AVOID RED DECOYS",
        color: "#ff5c7c",
        life: 0.85,
        maxLife: 0.85
      });
    } else {
      this.hits += 1;
      if (outcome.bullseye) this.bullseyes += 1;
      this.reactionSamplesMs.push(reactionMs);
      this.shotTelemetry.push({
        normalizedDx: Math.max(-1, Math.min(1, (x - target.x) / Math.max(1, target.radius))),
        normalizedDy: Math.max(-1, Math.min(1, (y - target.y) / Math.max(1, target.radius))),
        bullseye: outcome.bullseye,
        reactionMs
      });

      const burstColor = target.kind === "jet_boost"
        ? "#ff8a00"
        : outcome.bullseye
          ? "#38f9d7"
          : "#00aeef";
      this.audio.playHit(outcome.bullseye, outcome.multiplier, target.kind === "jet_boost");
      this.spawnBurst(target.x, target.y, burstColor, outcome.bullseye ? 18 : 11);
      if (target.kind === "jet_boost") {
        this.flashOverlayColor = "#ff8a00";
        this.flashOverlayAlpha = 0.14;
      }
      this.floats.push({
        x: target.x,
        y: target.y - 12,
        vy: -60,
        text: outcome.label,
        subtext: `${reactionMs}ms · x${outcome.multiplier}`,
        color: burstColor,
        life: 0.72,
        maxLife: 0.72
      });
    }

    // Keep flow electric: if fewer than 2 non-decoy targets remain, immediately spawn one.
    const activeValid = this.targets.filter((t) => t.kind !== "decoy").length;
    if (activeValid < 2) {
      const elapsedSec = (nowMs - this.runStartedAtMs) / 1000;
      const phase = getPhaseForElapsed(elapsedSec, this.durationSec);
      this.targets.push(createTarget({
        id: this.nextTargetId++,
        bounds: this.getArenaBounds(),
        phase,
        existing: this.targets,
        nowMs
      }));
      this.lastSpawnMs = nowMs;
    }

    this.emitHud(nowMs);
  }

  private spawnBurst(x: number, y: number, color: string, count: number): void {
    // Cap particle pool cleanly for sustained booth sessions
    if (this.particles.length > 160) {
      this.particles.splice(0, this.particles.length - 120);
    }
    for (let i = 0; i < count; i++) {
      const angle = (Math.PI * 2 * i) / count + (Math.random() - 0.5) * 0.4;
      const speed = 75 + Math.random() * 210;
      const life = 0.28 + Math.random() * 0.24;
      this.particles.push({
        x,
        y,
        vx: Math.cos(angle) * speed,
        vy: Math.sin(angle) * speed,
        life,
        maxLife: life,
        radius: 2 + Math.random() * 3.5,
        color
      });
    }
  }

  private startLoop(): void {
    this.lastFrameMs = performance.now();
    const tick = (nowMs: number) => {
      const dtSec = Math.min(0.05, Math.max(0.001, (nowMs - this.lastFrameMs) / 1000));
      this.lastFrameMs = nowMs;
      this.update(dtSec, nowMs);
      this.render(nowMs);
      this.rafId = requestAnimationFrame(tick);
    };
    this.rafId = requestAnimationFrame(tick);
  }

  private update(dtSec: number, nowMs: number): void {
    this.crosshairPulse = Math.max(0, this.crosshairPulse - dtSec * 5.5);
    this.screenShake = Math.max(0, this.screenShake - dtSec * 36);
    this.flashOverlayAlpha = Math.max(0, this.flashOverlayAlpha - dtSec * 1.4);
    this.phaseBannerTimer = Math.max(0, this.phaseBannerTimer - dtSec);

    // Update particles & floating labels
    for (let i = this.particles.length - 1; i >= 0; i--) {
      const p = this.particles[i];
      p.x += p.vx * dtSec;
      p.y += p.vy * dtSec;
      p.vx *= 0.94;
      p.vy *= 0.94;
      p.life -= dtSec;
      if (p.life <= 0) this.particles.splice(i, 1);
    }
    for (let i = this.floats.length - 1; i >= 0; i--) {
      const f = this.floats[i];
      f.y += f.vy * dtSec;
      f.life -= dtSec;
      if (f.life <= 0) this.floats.splice(i, 1);
    }

    if (this.mode === "attract" || this.mode === "results") {
      for (const orb of this.attractOrbs) {
        orb.x += orb.vx * dtSec;
        orb.y += orb.vy * dtSec;
        if (orb.x < orb.r || orb.x > this.width - orb.r) orb.vx *= -1;
        if (orb.y < orb.r || orb.y > this.height - orb.r) orb.vy *= -1;
      }
      return;
    }

    if (this.mode === "countdown") {
      const elapsed = nowMs - this.countdownStartedAtMs;
      if (elapsed >= 2100) {
        this.mode = "playing";
        this.runStartedAtMs = nowMs;
        this.lastSpawnMs = nowMs - 800;
        this.phaseBannerText = "PHASE 1 · GRID FLICK";
        this.phaseBannerTimer = 1.6;
        this.callbacks.onModeChange(this.mode);
      }
      this.emitHud(nowMs);
      return;
    }

    // Playing state
    const elapsedSec = (nowMs - this.runStartedAtMs) / 1000;
    if (elapsedSec >= this.durationSec) {
      this.finishRun();
      return;
    }

    const phase = getPhaseForElapsed(elapsedSec, this.durationSec);
    if (phase.id !== this.activePhaseId) {
      this.activePhaseId = phase.id;
      this.phaseBannerText = phase.label;
      this.phaseBannerTimer = 1.9;
      this.audio.playPhaseUp();
    }

    const bounds = this.getArenaBounds();
    const stepped = stepTargets(this.targets, bounds, dtSec, nowMs);
    this.targets = stepped.active;
    if (stepped.expiredStandardCount > 0) {
      this.combo = 0;
    }

    if (this.targets.length < phase.maxTargets && nowMs - this.lastSpawnMs >= phase.spawnIntervalMs) {
      this.targets.push(createTarget({
        id: this.nextTargetId++,
        bounds,
        phase,
        existing: this.targets,
        nowMs
      }));
      this.lastSpawnMs = nowMs;
    }

    this.emitHud(nowMs);
  }

  private finishRun(): void {
    this.mode = "results";
    this.targets = [];
    this.audio.playFinish();
    const summary = computeRunSummary({
      score: this.score,
      hits: this.hits,
      bullseyes: this.bullseyes,
      misses: this.misses,
      decoyHits: this.decoyHits,
      reactionSamplesMs: this.reactionSamplesMs,
      peakCombo: this.peakCombo,
      durationSec: this.durationSec
    });
    this.callbacks.onModeChange(this.mode);
    this.callbacks.onRunComplete(summary, [...this.shotTelemetry]);
  }

  private emitHud(nowMs: number): void {
    const elapsedSec = this.mode === "playing" ? Math.max(0, (nowMs - this.runStartedAtMs) / 1000) : 0;
    const timeRemainingSec = this.mode === "playing"
      ? Math.max(0, this.durationSec - elapsedSec)
      : this.durationSec;
    const phase = getPhaseForElapsed(elapsedSec, this.durationSec);
    const shots = this.hits + this.misses + this.decoyHits;
    const accuracyPct = shots > 0 ? Math.round((this.hits / shots) * 100) : 100;
    const countdownValue = this.mode === "countdown"
      ? Math.max(1, 3 - Math.floor((nowMs - this.countdownStartedAtMs) / 700))
      : 0;

    this.callbacks.onHudUpdate({
      mode: this.mode,
      score: this.score,
      timeRemainingSec,
      durationSec: this.durationSec,
      combo: this.combo,
      multiplier: getComboMultiplier(this.combo),
      accuracyPct,
      phaseLabel: phase.label,
      phaseSubtitle: phase.subtitle,
      phaseId: phase.id,
      countdownValue
    });
  }

  private render(nowMs: number): void {
    const ctx = this.ctx;
    ctx.save();

    if (this.screenShake > 0.2) {
      const dx = (Math.random() - 0.5) * this.screenShake;
      const dy = (Math.random() - 0.5) * this.screenShake;
      ctx.translate(dx, dy);
    }

    // 1. Deep Cloud9 esports arena gradient background
    const bg = ctx.createRadialGradient(
      this.width * 0.5, this.height * 0.38, 40,
      this.width * 0.5, this.height * 0.5, Math.max(this.width, this.height) * 0.8
    );
    bg.addColorStop(0, this.activePhaseId === "sky_overdrive" && this.mode === "playing" ? "#111b3b" : "#0b1e3b");
    bg.addColorStop(0.65, "#061024");
    bg.addColorStop(1, "#030712");
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, this.width, this.height);

    // 2. Subtle tactical neon arena grid
    ctx.strokeStyle = this.activePhaseId === "sky_overdrive" && this.mode === "playing"
      ? "rgba(254, 49, 93, 0.11)"
      : "rgba(0, 174, 239, 0.10)";
    ctx.lineWidth = 1;
    const spacing = 64;
    const offset = ((nowMs * 0.018) % spacing);
    ctx.beginPath();
    for (let x = offset; x < this.width; x += spacing) {
      ctx.moveTo(x, 0);
      ctx.lineTo(x, this.height);
    }
    for (let y = offset; y < this.height; y += spacing) {
      ctx.moveTo(0, y);
      ctx.lineTo(this.width, y);
    }
    ctx.stroke();

    // 3. Ambient attract orbs when not actively playing
    if (this.mode === "attract" || this.mode === "results") {
      for (const orb of this.attractOrbs) {
        ctx.save();
        ctx.globalAlpha = 0.22;
        ctx.beginPath();
        ctx.arc(orb.x, orb.y, orb.r, 0, Math.PI * 2);
        ctx.strokeStyle = orb.hue;
        ctx.lineWidth = 2.5;
        ctx.stroke();
        ctx.beginPath();
        ctx.arc(orb.x, orb.y, orb.r * 0.35, 0, Math.PI * 2);
        ctx.fillStyle = orb.hue;
        ctx.fill();
        ctx.restore();
      }
    }

    // 4. Arena playfield border frame
    const bounds = this.getArenaBounds();
    ctx.strokeStyle = "rgba(56, 189, 248, 0.22)";
    ctx.lineWidth = 1.5;
    ctx.strokeRect(
      bounds.paddingX - 10,
      bounds.paddingY - 10,
      this.width - (bounds.paddingX - 10) * 2,
      this.height - (bounds.paddingY - 10) * 2
    );

    // 5. Render active targets
    for (const t of this.targets) {
      this.drawTarget(ctx, t, nowMs);
    }

    // 6. Particles
    for (const p of this.particles) {
      ctx.save();
      ctx.globalAlpha = Math.max(0, p.life / p.maxLife);
      ctx.fillStyle = p.color;
      ctx.beginPath();
      ctx.arc(p.x, p.y, p.radius, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }

    // 7. Floating hit/reaction callouts
    for (const f of this.floats) {
      ctx.save();
      ctx.globalAlpha = Math.max(0, Math.min(1, (f.life / f.maxLife) * 1.4));
      ctx.textAlign = "center";
      ctx.font = "800 18px system-ui, -apple-system, sans-serif";
      ctx.fillStyle = f.color;
      ctx.fillText(f.text, f.x, f.y);
      ctx.font = "600 12px system-ui, -apple-system, sans-serif";
      ctx.fillStyle = "#e2e8f0";
      ctx.fillText(f.subtext, f.x, f.y + 16);
      ctx.restore();
    }

    // 8. Phase transition banner
    if (this.phaseBannerTimer > 0 && this.mode === "playing") {
      ctx.save();
      ctx.globalAlpha = Math.min(1, this.phaseBannerTimer);
      ctx.textAlign = "center";
      ctx.font = "900 32px system-ui, -apple-system, sans-serif";
      ctx.fillStyle = this.activePhaseId === "sky_overdrive" ? "#fe315d" : "#38bdf8";
      ctx.fillText(this.phaseBannerText, this.width / 2, bounds.paddingY + 34);
      ctx.restore();
    }

    // 9. Screen flash feedback
    if (this.flashOverlayAlpha > 0.01) {
      ctx.fillStyle = this.flashOverlayColor;
      ctx.globalAlpha = this.flashOverlayAlpha;
      ctx.fillRect(0, 0, this.width, this.height);
      ctx.globalAlpha = 1;
    }

    // 10. Custom pro esports crosshair during active play
    if (this.mode === "playing" && this.pointerInside) {
      this.drawCrosshair(ctx, this.pointerX, this.pointerY);
    }

    ctx.restore();
  }

  private drawTarget(ctx: CanvasRenderingContext2D, t: ArenaTarget, nowMs: number): void {
    const lifeLeft = Math.max(0, 1 - (nowMs - t.spawnedAtMs) / t.lifetimeMs);
    const pulse = 1 + Math.sin(nowMs * 0.012 + t.pulsePhase) * 0.04;
    const r = t.radius * pulse;

    ctx.save();
    ctx.translate(t.x, t.y);

    if (t.kind === "decoy") {
      // Crimson hexagonal Flash Decoy with crisp X symbol (instant visual + shape distinction)
      ctx.beginPath();
      for (let i = 0; i < 6; i++) {
        const a = (Math.PI / 3) * i - Math.PI / 6;
        const px = Math.cos(a) * r;
        const py = Math.sin(a) * r;
        if (i === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      }
      ctx.closePath();
      ctx.fillStyle = "rgba(254, 49, 93, 0.24)";
      ctx.fill();
      ctx.strokeStyle = "#fe315d";
      ctx.lineWidth = 3;
      ctx.stroke();

      const xSize = r * 0.38;
      ctx.strokeStyle = "#ffffff";
      ctx.lineWidth = 3.5;
      ctx.lineCap = "round";
      ctx.beginPath();
      ctx.moveTo(-xSize, -xSize);
      ctx.lineTo(xSize, xSize);
      ctx.moveTo(xSize, -xSize);
      ctx.lineTo(-xSize, xSize);
      ctx.stroke();
      ctx.restore();
      return;
    }

    const isJet = t.kind === "jet_boost";
    const outerColor = isJet ? "#ff8a00" : "#00aeef";
    const coreColor = isJet ? "#fde047" : "#38f9d7";

    // Outer glow & body
    ctx.beginPath();
    ctx.arc(0, 0, r, 0, Math.PI * 2);
    ctx.fillStyle = isJet ? "rgba(255, 138, 0, 0.24)" : "rgba(0, 174, 239, 0.20)";
    ctx.fill();
    ctx.strokeStyle = outerColor;
    ctx.lineWidth = 3;
    ctx.stroke();

    // Lifetime radial countdown ring
    ctx.beginPath();
    ctx.arc(0, 0, r + 6, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * lifeLeft);
    ctx.strokeStyle = isJet ? "#fbbf24" : "rgba(56, 249, 215, 0.85)";
    ctx.lineWidth = 2.5;
    ctx.stroke();

    // Inner bullseye zone (matches 0.42 bullseye threshold visually!)
    ctx.beginPath();
    ctx.arc(0, 0, r * 0.42, 0, Math.PI * 2);
    ctx.fillStyle = coreColor;
    ctx.fill();

    ctx.beginPath();
    ctx.arc(0, 0, r * 0.14, 0, Math.PI * 2);
    ctx.fillStyle = "#061024";
    ctx.fill();

    ctx.restore();
  }

  private drawCrosshair(ctx: CanvasRenderingContext2D, x: number, y: number): void {
    const gap = 6 + this.crosshairPulse * 7;
    const len = 11;
    const color = this.combo >= 15 ? "#ff8a00" : "#38f9d7";
    ctx.save();
    ctx.strokeStyle = color;
    ctx.lineWidth = 2.2;
    ctx.beginPath();
    ctx.moveTo(x - gap - len, y); ctx.lineTo(x - gap, y);
    ctx.moveTo(x + gap, y); ctx.lineTo(x + gap + len, y);
    ctx.moveTo(x, y - gap - len); ctx.lineTo(x, y - gap);
    ctx.moveTo(x, y + gap); ctx.lineTo(x, y + gap + len);
    ctx.stroke();
    ctx.fillStyle = "#ffffff";
    ctx.beginPath();
    ctx.arc(x, y, 2, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }
}

/**
 * Renders the player's shot precision scatter heatmap onto a small results canvas.
 */
export function renderShotHeatmap(canvas: HTMLCanvasElement, shots: readonly ShotTelemetry[]): void {
  const ctx = canvas.getContext("2d");
  if (!ctx) return;
  const w = canvas.width;
  const h = canvas.height;
  const cx = w / 2;
  const cy = h / 2;
  const maxR = Math.min(w, h) * 0.42;

  ctx.clearRect(0, 0, w, h);
  ctx.fillStyle = "#08142b";
  ctx.fillRect(0, 0, w, h);

  // Outer target ring
  ctx.beginPath();
  ctx.arc(cx, cy, maxR, 0, Math.PI * 2);
  ctx.strokeStyle = "rgba(0, 174, 239, 0.55)";
  ctx.lineWidth = 2;
  ctx.stroke();

  // Inner bullseye ring (42% radius)
  ctx.beginPath();
  ctx.arc(cx, cy, maxR * 0.42, 0, Math.PI * 2);
  ctx.fillStyle = "rgba(56, 249, 215, 0.14)";
  ctx.fill();
  ctx.strokeStyle = "rgba(56, 249, 215, 0.85)";
  ctx.lineWidth = 1.5;
  ctx.stroke();

  // Crosshair axes
  ctx.strokeStyle = "rgba(148, 163, 184, 0.25)";
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(cx - maxR - 8, cy); ctx.lineTo(cx + maxR + 8, cy);
  ctx.moveTo(cx, cy - maxR - 8); ctx.lineTo(cx, cy + maxR + 8);
  ctx.stroke();

  // Shot impact dots
  for (const s of shots) {
    const px = cx + s.normalizedDx * maxR;
    const py = cy + s.normalizedDy * maxR;
    ctx.beginPath();
    ctx.arc(px, py, s.bullseye ? 4 : 3.2, 0, Math.PI * 2);
    ctx.fillStyle = s.bullseye ? "#38f9d7" : "#ff8a00";
    ctx.fill();
  }
}
