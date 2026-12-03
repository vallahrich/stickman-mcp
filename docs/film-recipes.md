# Film Recipes via MCP

Describe a continuous silent short film as **validated JSON data**, then compose
before rendering. The film MCP tools run the same locked-camera continuous
performance pipeline as the showcase films, with deterministic join-cost
analysis and bounded pose-space transitions between difficult joins.

**Safety and review boundary:** Recipes are strict JSON only—no executable
code, raw SVG/HTML, custom filenames, or shell arguments are accepted—and never
modify approved motion specs. `outputDir` must be a new relative path inside
`--root` (absolute paths, traversal, existing files/directories, and symlink
parents are refused; failed renders remove the reserved directory). Mechanical
and continuity gates verify joint bounds, not visual naturalness; always review
QA sheets or previews before accepting a scene.

## Tools and execution

Build the project and launch the stdio server with an explicit export root:

```sh
npm run build
node dist/mcp.js --root ./approved-output
```

The four film tools follow the standard `{result}` / `{error: {code, message}}`
MCP contract (`invalid_arguments` for schema errors; `execution_error` with the
offending path, frame, or join for semantic/continuity failures):

- `stickman_list_film_assets({})`: returns qualified authored film motion IDs,
  frame counts, and kinds (`oneshot`/`loop`/`travel`), plus available kits,
  headwear, places, set prop types, overlay types, `joinCount`, and the strict
  JSON Schema (`recipeSchema`).
- `stickman_check_join({motionA, motionB})`: returns the precomputed film-scale
  hard-join cost, continuity limit (**14**), bridge recommendation, and a
  suggested 6–24 frame bridge length.
- `stickman_compose_film({recipe})`: validates and composes lead and supporting
  actors without rendering. Returns `frames`, `seconds`, `fps: 30`, scene
  ranges (including the blend leading into each scene's first item),
  per-item ranges (inclusive ends; zero-duration relocates are marked
  `instantaneous`), `bridges` (`from`, `to`, timeline range, frames, and
  before/after costs), and `continuity.lead` / `continuity.actors` (max joint
  step, limit **14**, worst frame, surrounding join).
- `stickman_render_film({recipe, outputDir, preview?, qaFrames?})`: runs the
  same validation and continuity gates (no rendering occurs if composition
  fails), then writes a silent H.264 MP4, poster PNG, WebVTT captions, and an
  optional QA contact sheet PNG into `outputDir`. Results include written file
  paths, encoded-media SHA-256, and source/continuity provenance.

Normal output is 1280×720 at 30 fps. Setting `preview: true` runs full
composition and continuity QA, then samples every second source frame at
640×360 and encodes at 15 fps (duration is preserved within one preview frame,
not sped up). `qaFrames` samples 1–24 evenly spaced frames including endpoints
(`1` uses frame 0). Captions and QA sheets use the original 30 fps timeline.
Full-minute renders can take several minutes—set your MCP client request
timeout accordingly. Rendering requires the optional `@resvg/resvg-js` and
`ffmpeg-static` packages, with no browser or external service.

Every cue must start at local frame 0 or the next ordered cue with at least
**75 frames** of reading time; lead and individual actor performances must not
exceed **1800 frames** (60 s).

## Recipe contract

The authoritative schema is `src/film-schema.ts` (also returned by
`stickman_list_film_assets`). Every object rejects unknown keys, including
nested walks, overlays, and tweens. Optional arrays default to empty.

| Field | Meaning |
| --- | --- |
| `id`, `title` | Lowercase-hyphenated ID (up to 64 chars) and human title |
| `performance` | Nonempty ordered lead performance items |
| `scenes` | Ordered, unique `{id, title, place, cues, overlays?}` definitions |
| `summary`, `poster` | Optional summary and original-timeline poster frame |
| `bridge` | Optional `"auto"` (default) or `"off"` transition policy |
| `set` | Optional `{motion, root, types, hideDuring?}` fixed set props |
| `extras` | Optional supporting motion clips or continuous actor timelines |

### Automatic transitions

With `bridge: "auto"` (the MCP default), the composer checks each join against
the continuity limit (**14**). When needed, it inserts an eased pose-space
bridge (up to 24 frames) and may advance the entry to the next authored pose
key if the opening pose shifts too rapidly. Interpolation stays in pose/angle
space so limb lengths remain fixed, rooted feet follow the pose solver, and
motion/set props fade across the bridge. Any join still above 14 after 24
frames fails composition. Set `bridge: "off"` to disallow generated bridges.

Deterministic pair costs live in `motions/join-matrix.json` (regenerated with
`npm run motions:joins`). See `examples/films/bridge-demo.json` for an
8.2-second preview demonstrating a walk bridged into a look-around pose.

### Performances

Each item contains exactly one of `motion`, `walk`, or `relocate`:

- `{motion: "wave", root: 400, beat: "welcome", hold: 90}`: approved motion
  clip. The first motion requires `root` unless preceded by `relocate`; later
  roots are rejected because the pelvis pins automatically. `hold` appends end
  frames; `cycles` (1–20) applies to loop clips only; `until` trims a one-shot
  on an authored key frame; `keep` retains named prop types.
- `{walk: {to: 700, pace: 18}, beat: "arrival"}`: generated walk toward the
  next motion's start pose. Requires an established starting root, a following
  motion, and at least 48 film pixels of travel (`pace` is 8–60 frames per
  half-step). Does not accept `cycles`, `until`, or `root`.
- `{relocate: -80}`: intentional off-screen staging cut excluded from
  joint-step checks at that frame. Only `beat` is additionally allowed, and a
  performance cannot end on `relocate`.

Motion and walk items may include `beat` (lead only), `gap` (1–180 blend
frames), `hold`, `fadeOut`, `keep`, and either `laurel` or
`headwear: "laurel" | "none"` (not both). Each scene needs one lead `beat` in
scene order; scene 1 starts at frame 0.

### Scenes, cues, and extras

`place` is `office`, `city`, `senate`, `gaul`, or `rubicon`. Scene boundaries
dissolve between different places under a locked camera. `state` defaults to
the scene ID. `cues` are ordered `{frame, text}` entries in local scene frames
starting at 0, burned into the frame and exported to WebVTT (keep each cue to
at most two lines).

`extras` require an inclusive `from`/`until` scene window (`scale` defaults to
`1`, `delay` to `0` within the window, with an 18-frame entrance/exit fade):

- **Motion extra** (`kind: "motion"`): `{motion: "nod", root: 850, scale: 0.55, from: "welcome", until: "ready", delay: 12}`. Loops repeat; one-shots hold their last frame. Continuity includes loop wrap where applicable.
- **Actor extra** (`kind: "actor"`): `{actor: [{motion: "nod", root: 850, hold: 200}], scale: 0.55, ...}`. Uses the same composition and continuity gates on an actor-local timeline (no scene beats). Optional `kit: "legionary" | "standard" | "dagger"`, `mirror: true` (around the 1280px stage), and `lift` (vertical film-pixel offset) apply only to actor extras.

### Declarative overlays

Each overlay requires `{type, x, y, from, to}` (`from` inclusive, `to`
exclusive, in local scene frames, bounded by the scene). `fade` defaults to 12
frames per end (`0` disables fade, and both fades must fit within the window).
Optional `scale` defaults to `1`; `tween: {x?, y?, scale?}` eases across the
visibility window.

Supported types include the showcase primitives—`text`, `label` (`text`,
optional `size`), `bubble` (`text`, optional `second`, `width`), `scroll`/`card`
(`text`, optional `width`), `tick`, `package-box` (optional `text`),
`rect-plate` (`width`, `height`)—plus the geometric runtime add-on types
(supporting optional `color`, `rotation`, `width`, `height`, and `text`). All
text is escaped; raw markup is not accepted.

## Runnable example

`examples/films/team-handoff.json` is a 309-frame (10.3 s) two-scene demo with
a wave/nod lead, two smaller supporting actors, bubble, scroll, and tick (max
joint step 13.45 lead / 5.04 per actor):

```sh
npm run build
node examples/films/render.mjs ./output
```

`examples/films/render.mjs` connects over stdio, calls
`stickman_list_film_assets`, `stickman_compose_film`, and
`stickman_render_film` with `preview: true` and `qaFrames: 8`, and writes
preview/QA artifacts (640×360 15 fps preview MP4, poster PNG, WebVTT captions,
and an 8-frame QA contact sheet) into `output/team-handoff`. For a full
1280×720 30 fps MCP render, call `stickman_render_film` with `preview: false`
(or omit `preview`). Remove the target folder or pick a new `outputDir` before
rerunning.

## Relationship to v0.4.0 Living Motion and current limits

- **v0.4.0 Living Motion features** (`livingMotion`, additive `layers`,
  procedural `lookAt`, `transitionMode`, and `motionAccents`) apply to
  `stickman.animation/v1`, `stickman.animation/v2`, and `stickman.movie/v1`
  scenes compiled and exported via `stickman_compile`, `stickman_choreograph`,
  `stickman_movie`, `stickman_enhance`, and `stickman_export`.
- **Film recipes** (`stickman_compose_film` / `stickman_render_film`) directly
  support locked-camera continuous performances, join-cost analysis
  (`stickman_check_join`), automatic pose-space bridges, fixed `set` props,
  supporting `extras`, and declarative overlays. They share the showcase
  rendering pipeline (`scripts/film/runtime.mjs` and `scripts/film/api.mjs`,
  imported via module-relative URL from `src/film.ts` so the packaged tarball
  works from any client working directory). Showcase JS recipes keep their
  bespoke overlays; JSON recipes always use declarative overlays even if an ID
  matches a showcase ID.
- **Pose authoring** is already available via `stickman_author_motion` and
  `stickman_preview_motion` (see [Motion Authoring Guide](motion-authoring.md)).
- **Remaining limits:** Supporting formations must be authored as individual
  `extras`; there is no automatic crowd solver or arbitrary actor-to-actor
  hand-contact physics.
