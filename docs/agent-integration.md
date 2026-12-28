# Agent integration guide

Stickman MCP provides deterministic 2D stick-figure animations for IT
presentations, websites, explainers, and silent videos over local **stdio** or
**Streamable HTTP** (`--http`). It does not execute authored code or call an
external video AI service.

## References

- [MCP setup & verification](mcp-setup.md): stdio/HTTP launch flags, multi-root
  confinement (`--allow-root`), `stickman connect <target>`, and tool schemas.
- [Browser integration](browser-integration.md): `<stickman-player>`, slide
  overlays, and framework embeds.
- [Film recipes](film-recipes.md): continuous locked-camera short films.
- Site manifests: [capabilities.json](capabilities.json),
  [catalogue.json](catalogue.json), and [stories.json](stories.json).
- Always read tool input contracts from `stickman_schema` or the running
  server's advertised schemas; do not infer arguments from catalogue previews.

## Check capabilities first (`stickman_doctor`)

Call read-only `stickman_doctor` before choosing an export format to inspect
Node.js, compiled `dist/` status, optional `@resvg/resvg-js` / FFmpeg
availability, and root writability:

- **Zero native binaries:** `svg`, `html`, `lottie`, `spritesheet-svg`,
  `motion-json`, `mcpStdio`, `mcpHttp`.
- **Requires `@resvg/resvg-js` + FFmpeg:** `gif`, `mp4`, transparent `webm`,
  and PNG critique sheets.

## Authoring, critique, and enhance loop

Start from `stickman://guides/v04-living-motion`, `stickman://anchors`,
`stickman://props`, a `stickman://templates/*` resource, or the
`create-living-animation` prompt, then iterate:

1. **Choreograph or compile:** Call `stickman_choreograph` (semantic anchors,
   multi-actor `emitCue`/`afterCue` sync, accessories, v0.4 `livingMotion`,
   additive `layers`, `lookAt`, `transitionMode`, `motionAccents`) or validate
   and compile explicit `v1`/`v2`/`movie-v1` documents.
2. **Critique & auto-enhance:** Run `stickman_enhance` (with
   `applyCriticFixes: true`) to apply Living Motion defaults, smoother
   transitions, camera/spotlight focus, and callout-pacing fixes while getting
   before/after 6-axis score deltas. Re-check with `stickman_critique` or
   `stickman_storyboard` until `passed: true` and `outOfBoundsCount === 0`.
3. **Preview, export, or embed:** Export via `stickman_export` and optionally
   call `stickman_connect` (`kind: "framework-embed"`) for framework snippets.

For reusable IT narratives, call `stickman_story` with `{}` to list recipes,
then with `{"id": "cloud-journey"}` (or `incident-resolution`,
`deployment-rollout`). Pass the returned `animation` to validate/compile/export
and keep its separate `cues` in the presentation host (`composeStory` /
`storyState` in the library handle custom steps and bidirectional seeking).

For a full multi-character film, call `stickman_story` with `incident-film`,
`launch-film` or `onboarding-film` and optional `fields` for names and lines
(the call without an ID lists them). The returned `movie` is a complete
`stickman.movie/v1` document with four captioned scenes, three characters, fades
and the auto camera. Change lines, moves or scenes as needed, then pass it to
`stickman_movie`, `stickman_critique` or `stickman_export`. The library exposes
the same templates as `filmCatalog` and `getFilm`.

## Multi-root workspaces & Streamable HTTP

- **Multi-root confinement:** Pass `--root <dir>` plus repeatable
  `--allow-root <dir>` flags when writing exports to separate workspace folders.
  Relative paths resolve under `--root`; overwrites, traversal, symlink
  directories, and paths outside approved roots are rejected.
- **Streamable HTTP (`--http`):** Connect via `StreamableHTTPClientTransport`
  to `/mcp` and probe `GET /health`. Use `stickman_connect` /
  `stickman connect http-client --transport http` to generate a typed client
  snippet. See [MCP setup](mcp-setup.md) for `--cors`, `--auth-token`, and
  `--stateless` flags.

## Staging guidance and limits

- Stage actors inside slide content (pointing at named targets, explaining
  diagrams, demonstrating workflows) rather than in an isolated presenter box.
- In `stickman.animation/v2` scenes, `walk`, `run`, `jump`, `wave` and `point`
  use the same engine as v1: planted feet, full-length limbs, and smooth joins
  between back-to-back actions from this group. `point` raises the arm, holds it,
  and lowers it unless it ends the scene; `jump`, `wave` and `point` marker times
  follow that motion. A `stop` directly after one of these stands still; a `stop`
  on its own steps into a brake and settles. `present` in v2 is side-on with
  planted feet; films keep the library clips, where `present` turns toward a
  slide. `nod` and `head-shake` use larger head movements. Custom motions with
  the same names replace this behaviour.
- A travel action never stretches a move over a long way. `walk-start`,
  `walk-stop`, `walk-on`, `walk-off`, `run-start` and `jog` become a real walk or
  run; `walk-backwards`, `pull`, `push-walk` and `drag-object` walk under their
  upper body; other moves, such as `vault` or `enter-door`, get a `walk` action
  first that ends where the move's own distance reaches the destination. Feet
  step, rather than slide, between stances.
- The engine tracks each actor's posture. A standing move after a seated one
  gets `stand-up` first (seated moves such as `rage-type` get `sit-down`), and a
  seated actor stays seated while waiting for a cue. Actions with an explicit
  `startMs` are left as written.
- When two actors do `high-five`, `handshake` or `fist-bump` at the same time
  close to each other, they face each other, start together and their walks end
  where the hands meet.
- For films, set `"camera": "auto-director"` on each movie scene; without it the
  camera shows the whole stage and figures are small. The auto camera never cuts
  off an actor who has started moving in the scene, so close-ups happen while the
  others have not joined yet.
- While standing and waiting, a figure lets its arms hang; raised or reaching
  arms stay as they are. Speech bubbles and captions keep their size up to an
  800×450 canvas and grow with larger ones (1.6× at 1280×720).
- Only actions returned by `stickman_discover` on the running server are valid
  runtime verbs; catalogue approval alone does not promote a motion into MCP,
  and a matching ID does not guarantee an identical reviewed revision.
- This package is not published on npm; connection requires a reviewed checkout
  (or release tarball), Node.js 20+, and built `dist/`. General contact-safe
  novel combinations and cross-slide continuity remain qualification work.
- This document is ordinary metadata, not a public-registry listing or
  automatic client setup; the local preview site is marked `noindex`.
