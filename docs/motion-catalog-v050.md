# Stickman MCP v0.5.0 Motion Catalog Expansion Plan (106 → 200 Actions)

This document tracks the **v0.5.0 expansion** from the shipping v0.4.0 catalog (**106** actions) to a **200-action** runtime library. The original 100-motion v0.1–v0.4 ledger in [`motion-catalog-plan.md`](./motion-catalog-plan.md) remains frozen as an immutable provenance baseline.

## Stage 0 — Open-License Human Reference Templates (Done)

To ground new motions in natural human weight shift, anticipation, foot-contact locking, and arm/leg phase lag, we extract 30fps MediaPipe Pose landmarks from open-license human videos (stored locally in `.release-local/refs/`, never committed or distributed) using:

```bash
npm run motions:from-video -- --video .release-local/refs/<clip.mp4> --id <draft-id> --out motions/specs/<draft-id>.json
```

Distilled biomechanical archetypes live in [`motions/templates/human-reference.json`](../motions/templates/human-reference.json):
- `standing-neutral` (chain-compatible start/end stance)
- `reach-and-actuate` (anticipation → reach → hold → cushioned settle)
- `braced-pull-push` (wide stance, knee bend, pelvis dip, torso counter-lean)
- `two-hand-console` (forward lean, paired forearm articulation, head tracking)
- `elevated-alert` (upward sightline, chest-open posture, high reach)
- `stair-climb-cadence` (distilled from CC BY-SA human stair-ascent footage)

## Automated Quality Bar (Every New Motion)

Every v0.5.0 motion must pass all of:
1. `keyPoseGates` (zero backward knees, zero hyperextended elbows, limb stretch <= 4%, zero ground penetration, max joint step <= 14u/frame, angular velocity <= 4500 deg/s, zero foot slide while planted).
2. `anatomicalGates` and `npm run motions:check`.
3. `npm run motions:audit` (30fps runtime verification: 0 floor penetrations, readable 2D silhouettes, bounded velocity).
4. `npm run release:check` (explicit MIT `"dataset": "authored"` provenance in `scripts/release/policy.mjs`).

## Wave Plan (~94 New Actions)

### Wave 2 — IT & Engineering (+20)

| Motion | Template | Kind | Status |
| --- | --- | --- | --- |
| `deploy-switch` | `braced-pull-push` | oneshot | user-approved |
| `debug-trace` | `two-hand-console` | oneshot | user-approved |
| `merge-branch` | `two-hand-console` | oneshot | user-approved |
| `firefight-extinguish` | `braced-pull-push` | oneshot | user-approved |
| `lock-shield` | `braced-pull-push` | oneshot | user-approved |
| `unlock-vault` | `braced-pull-push` | oneshot | user-approved |
| `connect-nodes` | `reach-and-actuate` | oneshot | user-approved |
| `monitor-wall` | `elevated-alert` | oneshot | user-approved |
| `server-restart` | `braced-pull-push` | oneshot | user-approved |
| `code-review` | `two-hand-console` | oneshot | user-approved |
| `whiteboard-erase` | `reach-and-actuate` | oneshot | user-approved |
| `sticky-note` | `reach-and-actuate` | oneshot | user-approved |
| `alert-siren` | `elevated-alert` | oneshot | user-approved |
| `scan-qr` | `two-hand-console` | oneshot | user-approved |
| `pull-lever` | `braced-pull-push` | oneshot | user-approved |
| `press-button` | `reach-and-actuate` | oneshot | user-approved |
| `swap-drive` | `reach-and-actuate` | oneshot | user-approved |
| `zoom-chart` | `two-hand-console` | oneshot | user-approved |
| `log-tail` | `two-hand-console` | oneshot | user-approved |
| `pipeline-flow` | `reach-and-actuate` | oneshot | user-approved |

### Wave 3 — Two-Actor & Social (+20) — Shipped (`user-approved`)
`handshake`, `high-five`, `fist-bump`, `pass-baton`, `shoulder-tap`, `debate-point`, `listen-nod`, `interview-sit`, `introduce-partner`, `toast`, `salute`, `whisper`, `applaud-seated`, `accept-award`, `pass-clipboard`, `greet-bow`, `team-huddle`, `point-partner`, `wave-both`, `agree-shrug`.

### Wave 4 — Presentation & Explainer (+20) — Shipped (`user-approved`)
`count-123`, `compare-balance`, `timeline-sweep`, `reveal-curtain`, `point-up-left`, `point-up-right`, `podium-speak`, `laser-pointer`, `flip-chart`, `read-book`, `mic-drop`, `frame-callout`, `underline-board`, `check-list`, `show-chart`, `step-forward-cue`, `open-arms-welcome`, `hands-on-hips`, `note-take-standing`, `close-presentation`.

### Wave 5 — Expressive Emotions (+18) — Shipped (`user-approved`)
`sigh-relief`, `sweat-wipe`, `mind-blown`, `confused-tilt`, `celebrate-jump`, `exhausted-lean`, `coffee-sip`, `stretch-yawn`, `panic-run`, `tiptoe`, `triumph-pose`, `lightbulb-snap`, `laugh-hard`, `eyeroll-shrug`, `nervous-fidget`, `proud-chest`, `shocked-step-back`, `calm-breathe`.

### Wave 6 — Narrative, Historical & Everyday (+16) — Shipped (`user-approved`)
`march-shield`, `proclaim-scroll`, `write-scroll`, `raise-flag`, `row-boat`, `hammer-build`, `carry-heavy`, `open-umbrella`, `check-phone`, `drive-wheel`, `drink-cup`, `open-book`, `knock-door`, `ring-bell`, `sweep-broom`, `plant-flag`.

**Total shipping runtime catalog: 200 actions (192 key-pose clips + 6 mocap baselines + static/hold poses).**
