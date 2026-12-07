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
| **Overall Human Naturalism (0–100)** | 71 | **76.6** | **+5.6** |
| Kinetic-Chain Overlap (`chainScore`) | 73.5 | **75.5** | **+2.0** |
| Pelvis Weight-Shift (`bobScore`) | 48.1 | **69.8** | **+21.7** |
| Free-Arm Counter-Balance (`freeScore`) | 81.4 | **83.7** | **+2.3** |
| Velocity Smoothness (`bellScore`) | 77.4 | **77.6** | **+0.2** |
| Motions with Real Kinetic-Chain Lag | 114 / 200 | **121 / 200** | **+7** |
| Motions Scoring Below 70 | 84 | **73** | **-11** |

## 3. Category Breakdown (Including Gestures & Emotions)

| Category | Count | Before | After | Delta | Motions < 70 |
| --- | ---: | ---: | ---: | ---: | ---: |
| `basic` | 28 | 62.3 | **63** | **+0.7** | 18 |
| `gestures` | 57 | 74.3 | **82.2** | **+7.9** | 13 |
| `it` | 29 | 73.6 | **80** | **+6.4** | 7 |
| `presentation` | 38 | 71.9 | **79.6** | **+7.7** | 11 |
| `sport` | 19 | 65.8 | **66.9** | **+1.1** | 13 |
| `work` | 29 | 72.3 | **77.4** | **+5.1** | 11 |

## 4. Top Motion Improvements (96 Specs Upgraded, 0 Gate Regressions)

| Motion | Category | Before | After | Gain | Mode |
| --- | --- | ---: | ---: | ---: | --- |
| `hand-over` | `gestures` | 48.2 | **96.4** | **+48.2** | full-human-feedback |
| `reveal` | `gestures` | 59 | **96.2** | **+37.2** | full-human-feedback |
| `scratch-head` | `gestures` | 58.2 | **89.9** | **+31.7** | full-human-feedback |
| `point-up-left` | `presentation` | 63.5 | **90.9** | **+27.4** | bob+free-polish |
| `head-shake` | `gestures` | 27.1 | **53.4** | **+26.3** | full-human-feedback-0.75 |
| `arms-crossed` | `gestures` | 57.9 | **81.7** | **+23.8** | full-human-feedback |
| `count-123` | `presentation` | 67.3 | **89.8** | **+22.5** | bob+free-polish |
| `log-tail` | `it` | 74.2 | **96.1** | **+21.9** | bob+free-polish |
| `sad-slump` | `gestures` | 70.8 | **92.7** | **+21.9** | full-human-feedback |
| `swipe-next` | `gestures` | 75.8 | **97.5** | **+21.7** | chain+bob-0.6 |
| `punch` | `gestures` | 67.6 | **87.2** | **+19.6** | full-human-feedback-0.75 |
| `step-up` | `gestures` | 63.7 | **82.9** | **+19.2** | full-human-feedback |
| `tap-element` | `gestures` | 54.4 | **72.6** | **+18.2** | full-human-feedback-0.75 |
| `hammer-build` | `work` | 76.4 | **94.4** | **+18** | bob+free-polish |
| `nervous-fidget` | `gestures` | 78.2 | **95.1** | **+16.9** | bob-polish |
| `zoom-chart` | `it` | 81 | **97.9** | **+16.9** | bob+free-polish |
| `confused-tilt` | `gestures` | 75 | **90.8** | **+15.8** | bob+free-polish |
| `eyeroll-shrug` | `gestures` | 77.2 | **92.4** | **+15.2** | bob+free-polish |
| `proud-chest` | `gestures` | 70.7 | **85.4** | **+14.7** | bob+free-polish |
| `stretch-yawn` | `gestures` | 79 | **93.2** | **+14.2** | bob+free-polish |
| `write-scroll` | `work` | 82.4 | **96.4** | **+14** | bob+free-polish |
| `calm-breathe` | `gestures` | 76.6 | **90.4** | **+13.8** | bob+free-polish |
| `note-take-standing` | `presentation` | 83.2 | **97** | **+13.8** | bob+free-polish |
| `reveal-curtain` | `presentation` | 79.7 | **93.3** | **+13.6** | bob+free-polish |
| `compare-balance` | `presentation` | 80.3 | **93.7** | **+13.4** | bob+free-polish |

## 5. Protected Motions (Preserved Verbatim for Precision Contacts / Baselines)

- **Immutable mocap baselines & static holds (7):** `walk`, `run`, `jump`, `stop`, `point`, `idle`, `static-pose`, `hold-pose`.
- **Precision prop-contact / elevated / travel specs (66):** kept exact so millimeter hand-to-prop locks (pen nib, tablet bezel, cable socket, server rails, door occlusion, stairs/ladders) never drift.
- **Already optimal / no strict score gain (34):** retained unchanged when candidate did not strictly improve naturalism + pass all gates.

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
