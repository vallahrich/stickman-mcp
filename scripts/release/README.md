# Stickman MCP and animation library

Local deterministic stick-figure animation for presentations, explainers,
websites and silent films. Node.js 20+.

This connected release candidate includes the library, CLI, stdio + Streamable
HTTP MCP server, film composer/renderer, motion authoring, approved motion assets
and pose library. The matching offline gallery is a separate site archive. It
demonstrates motion previews, two original silent films and a native Stickman
cloud story. No external presentation renderer, private history or dependency
binaries ship.

## Install the reviewed local candidate

```sh
npm install ./vallahrich-stickman-mcp-0.4.0-rc.1.tgz
npx stickman discover
npx stickman schema
npx stickman doctor
```

Install dependencies normally for rendering: the optional SVG rasterizer and
ffmpeg-static are needed for film/video and PNG strips. Their separate licenses
apply; see NOTICE. SVG/HTML engine exports and zero-binary portable exports
(`lottie`, `spritesheet-svg`, `motion-json`) do not need those renderers.
No package is currently published on npm. The tarball retains `private: true`.

## Library

```js
import { compileAnimation, choreographAnimation } from "@vallahrich/stickman-mcp";
// Also available: /browser (<stickman-player>, bindScrollTimeline, overlay), /room (renderRoomBlueprintSvg), /keyboard, /film, /motion-authoring, /connect, /mcp-http, /export-portable.
```

Node-only `/film` and `/motion-authoring` entries expose the same packaged
composer/render and draft/preview APIs used by the MCP server.

Use `stickman discover`, `stickman schema --version v1|v2|movie-v1`, or MCP resources
(`stickman://catalog`, `stickman://anchors`, `stickman://props`,
`stickman://schema/v1`, `stickman://schema/v2`, `stickman://schema/movie-v1`,
`stickman://rubric/human-critique`, `stickman://guides/v04-living-motion`,
`ui://stickman/player`, and `stickman://templates/*`) to inspect the runtime
contracts. The runtime exposes 106 deterministic actions and 55 geometric vector
props/add-ons across single-actor `stickman.animation/v1`, multi-actor
`stickman.animation/v2`, and multi-scene `stickman.movie/v1`, while the offline
showcase gallery includes 97 mechanically qualified film/preview cards (from the
100-entry ledger; `sneak`, `roll` and `dance` are excluded from the gallery).

## Connect the local MCP (stdio & Streamable HTTP)

Launch `node /path/to/node_modules/@vallahrich/stickman-mcp/dist/mcp.js
--root /path/to/output` from your client's stdio MCP configuration, or use the
installed `stickman-mcp --root /path/to/output` executable. Generate client
configs and framework embeds with `npx stickman connect <target>`.

```json
{
  "mcpServers": {
    "stickman": {
      "command": "node",
      "args": ["./node_modules/@vallahrich/stickman-mcp/dist/mcp.js", "--root", "./stickman-output"]
    }
  }
}
```

For Streamable HTTP transport, start the server with `--http` (loopback
`127.0.0.1:3847` by default, exposing `/mcp` and `/health`):

```sh
npx stickman-mcp --http --root ./stickman-output --allow-root ./shared-exports --auth-token-env STICKMAN_MCP_TOKEN
```

Resolve relative paths against the client's launch directory; absolute paths
are more reliable. Stdio requires no network listener or credential; `--http`
binds loopback by default and supports optional bearer auth (`--auth-token-env`)
and multi-root confinement (`--allow-root`). File-writing tools stay strictly
under the launch-time `--root` (and any configured `--allow-root`); review
destinations.

Discover → choreograph / movie → enhance / critique / storyboard → compile → preview → export.
Server surface: **21 MCP tools** (including `stickman_choreograph` for multi-actor
`v2` scenes, `stickman_movie` for multi-scene `stickman.movie/v1`, `stickman_critique`
for 6-axis perceptual quality scoring, `stickman_storyboard` for SVG/PNG
contact sheets and spatial/seam lint, `stickman_enhance` for v0.4 `livingMotion`
/ `transitionMode` / `motionAccents` upgrades and critic-driven fixes,
`stickman_connect` for MCP client configs and framework embeds, `stickman_doctor`
for capability checks, and `stickman_export` with zero-binary portable formats
`lottie`, `spritesheet-svg`, and `motion-json`), **15 resources** (including
`ui://stickman/player` and `stickman://guides/v04-living-motion`), and
**4 MCP prompts** (`choreograph-slide`, `two-actor-dialogue`,
`create-and-critique-movie`, `create-living-animation`). Film tools:
`stickman_list_film_assets`, `stickman_compose_film`, `stickman_render_film`,
`stickman_check_join`. Examples ship in `examples/` and `examples/films/`.
Author with `stickman_author_motion`: the JSON draft and PNG strip go into a
**new** outputDir under --root, never the installed library.
Preview that draft using `stickman_preview_motion` with `draftDir` equal to
the author's outputDir and a different new outputDir. Without draftDir, preview
reads packaged motions. Drafts do not become approved film assets automatically.
Continuity/anatomy checks are not a promise of arbitrary contact-safe actions.

## Offline site and rights

Extract the matching site zip and serve its directory using a local static
server; no build is required. It contains no analytics, remote renderer or
tracking. Playback is optional and honors reduced-motion defaults.
The separate curated source ZIP can rebuild the package and demos:

```sh
npm install
npm run build
npm run site:showcase -- ./local-site
```

Then set `STICKMAN_SITE_OUTPUT` to that fresh `local-site` directory and run
`npm run site:build -- --release-candidate`. This builds locally only.
For example in PowerShell: `$env:STICKMAN_SITE_OUTPUT = "$PWD/local-site"`.
Do not run npm pack on the private development checkout or assume the source
ZIP is the complete private repository.

LICENSE covers original code and authored vector/key-pose work. CMU-derived
motion data retains its own permission/restriction and attribution in NOTICE
and docs/rights.md; it is not MIT and must not be resold as a standalone dataset.

This is local preparation, **not approval for publication**. Final content,
conversion notices, immutable checksums and destination need owner sign-off.
