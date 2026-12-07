# Stickman MCP — 200-Motion Human-Video Analysis & Improvement Report

Generated automatically by `scripts/motions/improve-all.mjs` against our quality-gated **12-video open-license Wikimedia Commons human corpus** ([motions/templates/human-reference.json](../motions/templates/human-reference.json)).

## 1. Empirical Human Corpus Targets (12 Clean Videos)

- **Torso → Shoulder phase lag:** `1 frames` (~33 ms @ 30 fps)
- **Shoulder → Elbow overlapping action lag:** `2.5 frames` (~83 ms @ 30 fps)
- **Minimum-jerk velocity bell ratio:** `2.67`
- **Free-arm counter-balance ratio:** `0.368` (~37% opposite-arm swing)
- **Pelvis bob / weight-shift coupling:** `0.355 u/deg`

## 2. Full 200-Motion Catalog: Before vs. After

| Metric (All 200 Runtime Actions) | Before | After | Delta |
| --- | ---: | ---: | ---: |
| **Overall Human Naturalism (0–100)** | 69.4 | **76.4** | **+7.0** |
| Kinetic-Chain Overlap (`chainScore`) | 48.8 | **66.5** | **+17.7** |
| Pelvis Weight-Shift (`bobScore`) | 85.2 | **85.1** | **+-0.1** |
| Free-Arm Counter-Balance (`freeScore`) | 81.9 | **84.1** | **+2.2** |
| Velocity Smoothness (`bellScore`) | 75.8 | **76.9** | **+1.1** |
| Motions with Real Kinetic-Chain Lag | 29 / 200 | **91 / 200** | **+62** |
| Motions Scoring Below 70 | 97 | **79** | **-18** |

## 3. Category Breakdown (Including Gestures & Emotions)

| Category | Count | Before | After | Delta | Motions < 70 |
| --- | ---: | ---: | ---: | ---: | ---: |
| `basic` | 28 | 65.3 | **66** | **+0.7** | 18 |
| `gestures` | 57 | 69.7 | **78.3** | **+8.6** | 22 |
| `it` | 29 | 72.4 | **84.2** | **+11.8** | 7 |
| `presentation` | 38 | 71.9 | **77.1** | **+5.2** | 10 |
| `sport` | 19 | 66.5 | **67.4** | **+0.9** | 12 |
| `work` | 29 | 68.7 | **79.4** | **+10.7** | 10 |

## 4. Top Motion Improvements (75 Specs Upgraded, 0 Gate Regressions)

| Motion | Category | Before | After | Gain | Mode |
| --- | --- | ---: | ---: | ---: | --- |
| `drink-cup` | `work` | 61.9 | **94** | **+32.1** | full-human-feedback |
| `salute` | `gestures` | 65.3 | **97.3** | **+32** | full-human-feedback |
| `hand-over` | `gestures` | 64.2 | **95.5** | **+31.3** | full-human-feedback |
| `server-restart` | `it` | 64.8 | **94.8** | **+30** | full-human-feedback |
| `shoulder-tap` | `gestures` | 68.8 | **96.8** | **+28** | full-human-feedback |
| `knock-door` | `work` | 69.9 | **97.6** | **+27.7** | full-human-feedback |
| `flip-chart` | `presentation` | 69.4 | **96.7** | **+27.3** | full-human-feedback |
| `ring-bell` | `work` | 71.9 | **98.1** | **+26.2** | full-human-feedback |
| `laser-pointer` | `presentation` | 73 | **98.8** | **+25.8** | full-human-feedback |
| `connect-nodes` | `it` | 72 | **97.1** | **+25.1** | full-human-feedback-0.75 |
| `point-partner` | `gestures` | 69.6 | **94.7** | **+25.1** | full-human-feedback |
| `interview-sit` | `gestures` | 57.6 | **82.4** | **+24.8** | full-human-feedback |
| `monitor-wall` | `it` | 73.1 | **97.8** | **+24.7** | full-human-feedback |
| `toast` | `gestures` | 70.4 | **94.7** | **+24.3** | full-human-feedback |
| `reveal` | `gestures` | 72.2 | **96.4** | **+24.2** | full-human-feedback-0.75 |
| `exhausted-lean` | `gestures` | 66.2 | **89.8** | **+23.6** | full-human-feedback |
| `lock-shield` | `it` | 68.2 | **91.6** | **+23.4** | full-human-feedback |
| `coffee-sip` | `gestures` | 72.2 | **95.4** | **+23.2** | full-human-feedback |
| `fist-bump` | `gestures` | 72.4 | **95.6** | **+23.2** | full-human-feedback-0.75 |
| `pass-clipboard` | `gestures` | 72.2 | **95.2** | **+23** | full-human-feedback |
| `raise-flag` | `work` | 72.8 | **95.6** | **+22.8** | full-human-feedback |
| `introduce-partner` | `gestures` | 73.1 | **95.8** | **+22.7** | full-human-feedback-0.75 |
| `high-five` | `gestures` | 76.1 | **98.7** | **+22.6** | full-human-feedback |
| `pass-baton` | `gestures` | 73.4 | **95.8** | **+22.4** | full-human-feedback |
| `underline-board` | `presentation` | 74.6 | **97** | **+22.4** | full-human-feedback-0.75 |

## 5. Protected Motions (Preserved Verbatim for Precision Contacts / Baselines)

- **Immutable mocap baselines & static holds (7):** `walk`, `run`, `jump`, `stop`, `point`, `idle`, `static-pose`, `hold-pose`.
- **Precision prop-contact / elevated / travel specs (66):** kept exact so millimeter hand-to-prop locks (pen nib, tablet bezel, cable socket, server rails, door occlusion, stairs/ladders) never drift.
- **Already optimal / no strict score gain (55):** retained unchanged when candidate did not strictly improve naturalism + pass all gates.

## 6. How to Re-Run This Automation

```bash
# 1. Extract & analyze new open-license human reference videos (optional)
npm run motions:from-video -- --video .release-local/refs/<clip.mp4> --id <draft>
node scripts/motions/analyze-human-corpus.mjs .release-local/refs

# 2. Generate a fresh 200-motion analysis report (read-only)
npm run motions:report

# 3. Run the complete closed-loop improvement + assemble + check + audit
npm run motions:improve-all
```
