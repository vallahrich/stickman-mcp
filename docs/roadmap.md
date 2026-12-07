# Stickman MCP roadmap

This document summarizes current shipped status, historical quality baselines,
and concrete remaining work. Mechanical gates and tests verify determinism and
bounds; they do not substitute for visual review or universal motion-generation
claims.

## Current status (`v0.4.0` shipped)

`0.4.0` preserves backwards compatibility across `stickman.animation/v1`,
`stickman.animation/v2`, and `stickman.movie/v1` while adding:

- **Living Motion Engine:** `livingMotion` secondary physics, additive
  body-region `layers`, procedural `lookAt` tracking, contact-matched
  `transitionMode`, and velocity-driven `motionAccents` (see
  [Agent Integration](agent-integration.md)).
- **Critique & auto-enhance loop:** adaptive critic v2 advisories (velocity
  pops, foot slip, static holds) plus `stickman_enhance` / `stickman enhance`
  reporting before/after 6-axis scores.
- **Streamable HTTP & multi-root MCP:** `--http` (`/mcp`, `/health`, `--cors`,
  `--auth-token`, `--stateless`) alongside `stdio`, repeatable `--allow-root`
  confinement, and `stickman connect` / `stickman doctor` (21 tools, 15
  resources, 4 prompts; see [MCP Setup](mcp-setup.md)).
- **Zero-binary portable exports & embeds:** `lottie`, `spritesheet-svg`, and
  `motion-json` exports plus 8 framework embed generators (see
  [Browser Integration](browser-integration.md)).

## In Progress: `v0.5.0` — 200-Motion Catalog & Human-Reference Biomechanics

Target milestone to expand the shipping catalog from **106 → ~200 runtime actions** (tracked in [`docs/motion-catalog-v050.md`](motion-catalog-v050.md)) while keeping bundle size lean and enforcing mechanical silhouette/continuity gates across every clip:

1. **Stage 0 & Wave 1 (Done):**
   - Built `npm run motions:audit` (30fps runtime audit) and `npm run motions:from-video` (`scripts/motions/extract-pose.py` + `scripts/motions/from-video.mjs`) to extract MediaPipe Pose landmarks from open-license human videos into distilled biomechanical archetypes ([`motions/templates/human-reference.json`](../motions/templates/human-reference.json)).
   - Compacted `src/generated/motion-library.ts` by **77%** (3.3 MB → 751 KB) via `frameCount` hydration and surfaced `category`, `group`, and `tags` directly on `actionCatalog` and `stickman_discover`.
2. **Waves 2–6 — 94 New Motions Shipped (106 → 200 Runtime Actions):**
   - **Wave 2 · IT & Engineering (+20)**, **Wave 3 · Two-Actor & Social (+20)**, **Wave 4 · Presentation & Explainer (+20)**, **Wave 5 · Expressive Emotions (+18)**, and **Wave 6 · Narrative, Historical & Everyday (+16)** — all mechanically verified via `keyPoseGates`, `motions:check`, `motions:audit` (**200/200 valid, 0 floor penetrations, 96.5% clean**), and `release:check` in a **1.0 MB** compact library.
3. **Remaining `v0.5.0` polish:**
   - Requalify `sneak`, `dance`, and `roll`, refine remaining 3/4-view forearm silhouettes, and cut the `v0.5.0` release tag & tarball.

## Historical baseline

### Releases `0.1.0`–`0.3.1`

- **`0.1.0`:** Deterministic single-actor rig, 6 versioned actions, SVG/HTML
  export, and local stdio MCP server.
- **`0.2.0`–`0.3.1`:** Expanded to **106 runtime actions** and **55 geometric
  props** (appear, attach, ballistic arc, shared `handoffTo`, disappear); added
  `stickman.animation/v2`, `stickman.movie/v1` (backdrops, camera, 2.5D depth,
  spotlight, callouts), 6-axis `stickman_critique`, `stickman_storyboard` +
  CAD blueprints, `<stickman-player>`, `ui://stickman/player`, transparent VP9
  WebM, and discovery metadata (`llms.txt`, `server.json`, `CITATION.cff`).

### Continuous film phases

1. **Phase 1 — Film composer in MCP:** Done (`stickman_list_film_assets`,
   `stickman_compose_film`, `stickman_render_film`, shared showcase pipeline).
   See [Film Recipes](film-recipes.md).
2. **Phase 2 — Automatic transitions & join matrix:** Done (`motions:joins`,
   `stickman_check_join`, default pose-space bridges).
3. **Phase 3 — Pose authoring:** Done (`stickman_author_motion`,
   `stickman_preview_motion`, reusable pose library, human approval gate). See
   [Motion Authoring](motion-authoring.md).
4. **Phase 4 — Multi-actor v2 choreography & storyboard lint:** Core shipped in
   `0.2.0`; dense crowd formations and arbitrary actor-to-actor hand-contact
   constraints remain open.
5. **Phase 5 — Storyboard QA & progress/cancellation:** Core shipped in
   `0.2.0`; automated full-film visual repair loops remain open.

### Scored quality records & catalog baselines

- **Scripted motion V7 (provisionally accepted):** Replaced the rejected ~3/10
  coordinate-motion baseline with fixed-length FK/IK, world-space foot plants,
  run flight, supported turns, and loaded push mechanics. Independent review
  scored **8.27/10** normal and **8.155/10** at 48px (all reviewed actions
  >= 8.0; `run -> jump -> point` 8.4/8.3; see
  [motion-quality-plan.md](motion-quality-plan.md)). Quality bar for future
  milestones remains >= 8.0 weighted score, no reviewed clip below 8.0, and an
  architecture checkpoint below 5.0.
- **Motion catalog:** Development builds retain **98** approved motions; the
  rating-free release-style catalogue ships **97** entries (`sneak` requires
  mechanical requalification). Target coverage is tracked in
  [motion-catalog-plan.md](motion-catalog-plan.md).
- **Presentation & showcase pilots:** Retired earlier IT comparison (**1/10**)
  and initial three-slide source-deck HTML (**2/10**) treatments are retained
  as rejected baselines, not approved templates. Active showcase assets are
  bounded to the on-prem-to-cloud slide and two < 60 s continuous story videos.

## Concrete remaining work

1. **Motion catalog & rig extensions:**
   - Mechanically requalify `sneak` and complete the remaining target motions
     in [motion-catalog-plan.md](motion-catalog-plan.md) (>= 8/10 user review
     gate), explicitly promoting approved clips into the runtime library.
   - Extend head/neck clearance and support modeling to qualify a complete
     forward roll without torso/floor intersection, and visually requalify
     `fall-get-up` under strict `gates.headFloor: true`.
2. **Multi-actor contact physics & film QA:**
   - Add contact-aware cross-slide chaining, dense crowd formations, and
     arbitrary actor-to-actor hand-contact constraints.
   - Build an automated visual critique/repair loop for continuous film recipes
     comparable to `stickman_critique` / `stickman_enhance` on v2/movie scenes.
3. **Experimental 2.5D room & keyboard diagnostic:**
   - Complete unthrottled browser review of the timestamped-intent keyboard
     controller and 2.5D room preview, and refine fast-locomotion flight and
     directional cadence (see [Browser Integration](browser-integration.md) and
     [2.5d-research.md](2.5d-research.md)).
4. **Source-deck & AI-assisted authoring workflows:**
   - Qualify the [offline PPTX-to-HTML path](offline-presentations.md) on real
     source decks with presenter-controlled beats and unthrottled playback
     review (keeping private source decks out of the repo).
   - Evolve offline AI motion authoring toward structured example retrieval,
     retargeted trajectory proposals from explicitly authorized references,
     world-space contact repair, and an immutable evaluation corpus of
     approved/rejected clips (preserving deterministic playback).
5. **Public release readiness:**
   - Complete owner final-file/provenance sign-off, dependency audit
     remediation, and publication approval before any public npm/site release
     (see [releasing.md](releasing.md)).

## Canonical repository

Development is canonical in
[`vallahrich/stickman-mcp`](https://github.com/vallahrich/stickman-mcp)
(default branch: `vallahrich-stickman-mcp-engine`), with no external repository
mirroring.

## Public references

Research pointers only—no third-party artwork or external source is imported:

- [Rive bones](https://rive.app/docs/editor/manipulating-shapes/bones),
  [IK constraints](https://rive.app/docs/editor/constraints/ik-constraint),
  and [state machines](https://rive.app/docs/editor/state-machine/state-machine)
- [SVG animation (MDN)](https://developer.mozilla.org/en-US/docs/Web/SVG/SVG_animation_with_SMIL)
  and [`prefers-reduced-motion` (MDN)](https://developer.mozilla.org/en-US/docs/Web/CSS/@media/prefers-reduced-motion)
- [FFmpeg documentation](https://ffmpeg.org/documentation.html)
