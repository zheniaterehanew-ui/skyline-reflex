# SKYLINE REFLEX — Cloud9 × JetBrains Booth Esports Aim & Reaction Arena

**Live Playable Game:** `https://zheniaterehanew-ui.github.io/skyline-reflex/`  
**Category:** Category 3 — Event Mini-Game (*Cloud9 × JetBrains: Sky's The Limit Hackathon 2026*)  
**License:** MIT (`LICENSE`)

---

## Overview

**Skyline Reflex** is a fast-paced, zero-tutorial, 100% offline-capable esports aim, flick, and reaction-time mini-game engineered specifically for **Cloud9 × JetBrains live event booths** (LCS, VCT, GDC, convention activations).

Fans walking up to a booth click **PLAY**, test their reflexes across 3 escalating esports phases in 45 seconds (30s / 45s / 60s operator presets), receive a **Pro Telemetry Skill Card** with a live **Shot Precision Heatmap**, and lock their 3–10 character arcade tag onto the **Offline Local Live Leaderboard**—with **zero Wi-Fi required** and automatic idle booth reset for the next fan in line.

---

## Key Features

- **3 Escalating Esports Phases in One 45s Run:**
  1. **Phase 1 — Grid Flick:** High-speed precision cyan cores (`+150` inner Bullseye vs `+85` outer ring) + reaction-time speed bonuses (`<=320ms`).
  2. **Phase 2 — Clutch & Decoy:** Moving targets + golden **Jet-Boost bonus orbs** (`+240 × combo`) + crimson hexagonal **Flash Decoys (`✕`)** that penalize careless spamming (`-300` & combo break; shape-distinct for colorblind accessibility).
  3. **Phase 3 — Sky's The Limit Overdrive:** Shrinking high-tempo multi-targets with combo multipliers scaling up to **`x5 OVERDRIVE`**.
- **Pro Esports Skill Telemetry & Shot Precision Heatmap:**
  - Displays Final Score, Esports Tier (`BOOTH ROOKIE` → `SKY'S THE LIMIT`), Accuracy %, Avg Reaction Time (ms), Best Flick (ms), Peak Combo, Bullseye Rate %, Targets/Min, and a live Canvas scatter heatmap showing exactly where shots landed relative to the 42% bullseye ring.
- **True Booth Kiosk Readiness:**
  - **100% Offline Local Live Leaderboard** (`localStorage` persisted) with formula-safe CSV export (`CWE-1236` neutralized) for booth prize giveaways.
  - **Auto-Attract Mode:** Automatically resets cleanly back to the animated attract screen after 30s idle so booths never stall on a previous fan's score screen.
  - **Booth Operator Panel (`Ctrl+Shift+B` or `BOOTH` button):** Switch session duration (30s / 45s / 60s), export CSV leaderboard, toggle fullscreen kiosk mode, or clear/reset scores cleanly between event days.
  - **Zero External Assets / Zero Copyright Risk:** Pure TypeScript + HTML5 Canvas 2D + synthesized Web Audio API esports SFX (toggleable `SFX: ON/OFF`).

---

## JetBrains Tooling Workflow

Built and verified using **JetBrains WebStorm** (non-commercial hackathon edition):
- Strict TypeScript type-checking (`tsconfig.json`) and live WebStorm code inspections across `src/engine/` (`scoring.ts`, `spawner.ts`, `leaderboard.ts`, `audio.ts`, `game.ts`).
- Vitest test runner integration (`tests/engine.test.ts`) for rapid deterministic verification of phase timing, combo math, physics boundary bounces, offline leaderboard persistence, and CSV formula safety.
- Committed `.idea/` project configuration as supporting evidence of the JetBrains IDE setup.

---

## Local Development & Verification

```bash
npm install
npm run typecheck   # Strict TypeScript check
npm test            # Vitest deterministic engine tests
npm run dev         # Local dev server on http://localhost:5173
npm run build       # Production static bundle in dist/
```
