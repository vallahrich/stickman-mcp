# Website/deck integration and keyboard diagnostics

The browser adapter mounts stickman scenes as a **transparent SVG overlay**
(`mountBrowserAnimation`) or a **standalone `<stickman-player>` Web Component**
(`registerStickmanPlayerElement`) in an explicitly approved host. Both consume
the same compiled `stickman.animation/v1`, `stickman.animation/v2`, and
`stickman.movie/v1` programs and canonical sampler as MCP, compact HTML
(`COMPACT_CLIENT_RENDERER_JS`), `ui://stickman/player`, SVG preview, and video
export. It is not a second animation engine or a browser-exposed stdio transport.

Typical flow: the client resolves user intent (for example, walking to a card
and pointing) to supported actions and DOM targets, calls `stickman_compile`,
and passes the compiled program to the browser adapter.

## Run the integration example

```sh
npm run preview:deck
```

Open the printed localhost URL, choose **Compile with MCP and mount**, and play
or scrub the deck clock. The example measures real DOM anchors (~64 CSS px
actor), compiles via an SDK client connected to the built stdio MCP server,
keeps the target card button clickable over a transparent overlay, drives
playback from an external deck clock, and invalidates stale anchors on layout
changes.

The preview binds to `127.0.0.1` on an ephemeral port and accepts only known
example/module paths and same-origin JSON compile requests. It is a local
development preview, not a production HTTP MCP endpoint (see
[docs/mcp-setup.md](mcp-setup.md) for Streamable HTTP).

## Browser-only entry

Import from `@vallahrich/stickman-mcp/browser` in browser bundles (not the root
entry, which includes Node filesystem and encoder helpers):

```typescript
import {
  createBrowserScene, measureHostViewport, mapElementAnchor,
  viewportToScene, projectTravelAnchor, mountBrowserAnimation,
  registerStickmanPlayerElement
} from "@vallahrich/stickman-mcp/browser";

const projection = createBrowserScene(measureHostViewport(host), 64);
const target = mapElementAnchor(projection, targetElement);
const arrival = projectTravelAnchor(
  mapElementAnchor(projection, arrivalElement),
  groundY,
  projection.canvas
);

// Author validated v1/v2 data in this virtual scene and compile via MCP/library.
const player = mountBrowserAnimation(host, compiledProgram, {
  approved: true,
  clock: "external",
  onInvalidate: reason => notifyAndRemap(reason)
});

deck.onTime(timeMs => player.seek(timeMs));
deck.onPause(() => player.pause());
deck.onDispose(() => player.dispose());
```

For standalone embeds without host-anchor coordinate projection, register
`<stickman-player>` once:

```typescript
registerStickmanPlayerElement(); // defines <stickman-player>
const el = document.querySelector("stickman-player")!;
el.setProgram(compiledV2Program); // accepts compiled program, v1/v2 spec, or ChoreographInput
el.play(); // also supports pause(), seek(ms), setMode("normal"|"reduced"|"static"), dispose()
```

`<stickman-player>` observes `program`, `mode`, and `autoplay` attributes,
honors `prefers-reduced-motion: reduce` unless overridden, and emits
`stickman:marker` `CustomEvent`s. For scroll-linked timelines,
`bindScrollTimeline(player, target, options)` maps container scroll progress to
`player.seek(ms)` (falling back to the reduced/static summary state when
reduced motion is active).

The consumer owns `host`, `groundY`, `compiledProgram`, deck clock events, and
remapping callbacks.

## Framework embeds, zero-binary exports, and `motionAccents`

### Framework snippets (`stickman connect` / `generateFrameworkEmbed`)

Generate component snippets via CLI, `stickman_connect`
(`kind: "framework-embed"`), or `generateFrameworkEmbed`:

```sh
node dist/cli.js connect <target>
# targets: react | vue | svelte | nextjs | vanilla | web-component | lottie-react | css-sprite
```

- `react`, `vue`, `svelte`, `nextjs`, `vanilla`, and `web-component` wrap
  `<stickman-player>` from `@vallahrich/stickman-mcp/browser`.
- `lottie-react` wires exported `.lottie.json` files into `lottie-react`.
- `css-sprite` pairs `.spritesheet.svg` with zero-JS CSS `steps()` keyframes.

### Zero-binary portable exports

Without `@resvg/resvg-js` or FFmpeg, `stickman export` / `stickman_export`
produces three web-ready formats from compiled animations:

- `lottie` (`.lottie.json`): Lottie v5.7.1 vector animation (core skeleton,
  head, and ground-shadow layers).
- `spritesheet-svg` (`.spritesheet.svg`): SVG grid sprite sheet with frame
  atlas metadata for CSS playback.
- `motion-json` (`.motion.json`): `stickman.motion/1.0` sampled frame, joint,
  and prop data for custom Canvas, WebGL, or game-engine renderers.

### `motionAccents` in browser and HTML rendering

Setting `motionAccents: true` (or a config object) on a `v1`, `v2`, or movie
scene renders deterministic velocity trails, landing impact sparks, and dynamic
ground shadows in SVG frames, HTML previews, and `<stickman-player>`. Portable
`lottie` export covers core skeleton/head/shadow layers only; use `svg`,
`html`, `spritesheet-svg`, `<stickman-player>`, or video export to keep
`motionAccents`, props, and callouts.

## Coordinates and sizing

Use one isotropic scene projection for the actor, ground, travel, and pointing
targets—scaling only the actor around its root breaks target direction and
contact geometry. `createBrowserScene(rect, standingHeightCss)` picks a virtual
canvas for the host (ceiling/letterboxing makes rendered height approximate).

- `measureHostViewport` accounts for borders, scroll offsets, and positive
  axis-aligned zoom in viewport CSS pixels (not device pixels).
- `mapElementAnchor` uses border-box center; `projectTravelAnchor` projects X
  onto the flat floor while pointing preserves both X and Y.
- For rotated or skewed planar hosts, mount the SVG first and use its
  `mapViewportPoint` / `mapElement` screen-transform mapping (invalid or
  non-planar transforms throw rather than approximating).
- Canvas axes are bounded to 64–4096 units; use a bounded overlay region or
  larger actor on huge slides rather than stretching axes or clamping anchors.
- The host must already be positioned, unless `positionHost: "relative"` is set
  explicitly (disposal restores only its own untouched position change).

## Playback and cleanup

- Mount starts paused (`play()` is explicit). With `clock: "external"`,
  `seek(t)` is the sole clock and no internal RAF runs; internal mode stops at
  the end without auto-looping (seek to `0` to replay).
- `prefers-reduced-motion` overrides normal motion with the canonical final
  state; preference changes halt active playback.
- `cancel()` is terminal and hides the overlay; `dispose()` removes owned DOM
  nodes, observers, and scheduled frames. Both are idempotent.
- Resize, captured scroll, disconnection, or transform changes invalidate the
  mapping, stop playback, and hide stale pointing. If an anchor moves without a
  host resize/scroll, call `invalidateLayout()`, remap, recompile, and remount.
- The overlay creates DOM nodes with scoped references and
  `pointer-events: none`; it never executes HTML or scripts from documents.

## Keyboard testbed (experimental diagnostic)

Keyboard steering (`@vallahrich/stickman-mcp/keyboard`:
`createKeyboardController`, `bindFocusedKeyboard`) tests responsiveness,
locomotion, and state hand-offs using the shared skeletal kernel and
`createSvgPainter`. Controls (arrows/A/D, Shift, Space, point trigger) are
captured only while the playground has focus, released on blur, and never
intercept keys globally. Do not reuse a rendering port after disposal.

The original finite-clip version scored 4.6/10 and was rejected for 500–700 ms
clip-endpoint latency. The current iteration uses timestamped intent and
explicit world-root/contact planning.

## 2.5D room preview (experimental diagnostic)

**2.5D room preview** mounts an orthographic isometric stage with world X/Z
floor coordinates, Y height, collision footprints, and depth-ordered layers for
a flat paper-style actor (WASD/arrows, default 48px figure). Each grounded foot
projects to its own floor Y through the shared FK/IK solver; the legacy flat-floor
v1 schema is not silently reinterpreted as 3D. See
[verified 2.5D research](2.5d-research.md) for precedents and pivot criteria.

**Diagnostic limits:** Both the keyboard controller and 2.5D room preview are
unscored experimental diagnostics outside the scripted animation score and
without a dedicated MCP authoring/export schema. Chromium and unit checks
verify focus, key repeat, bounds, jump/release wiring, and cleanup, not
human-natural motion quality; faster-locomotion cadence/flight refinement and
unthrottled browser visual review remain open. (These limits do not apply to
the independently reviewed authored v1 run clips.)
