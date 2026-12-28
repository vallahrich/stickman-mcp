# Stickman MCP

[![Release v0.5.4](https://img.shields.io/badge/release-v0.5.4-c3ff00?labelColor=09090b)](https://github.com/vallahrich/stickman-mcp/releases/tag/v0.5.4)
[![License: MIT + NOTICE](https://img.shields.io/badge/license-MIT%20%2B%20NOTICE-242424)](LICENSE)
[![Node.js 20+](https://img.shields.io/badge/node-20%2B-16a34a)](package.json)
[![Live Gallery](https://img.shields.io/badge/live_gallery-GitHub_Pages-0078d4)](https://vallahrich.github.io/stickman-mcp/)
[![203 Motions · 55 Props](https://img.shields.io/badge/runtime-203_motions_%C2%B7_55_props-5c5c5c)](https://vallahrich.github.io/stickman-mcp/#catalogue)

**Turn one sentence into a short animated film.** Your AI agent fills in the story, and Stickman MCP renders it on your own machine. No video AI, no cloud.

![An onboarding film made from the request "Make an onboarding film for Priya joining Fabrikam": a new hire says hello, gets help with a first task, ships a first deploy and gets a high-five](docs/film-preview.gif)

**[Watch all three films](https://vallahrich.github.io/stickman-mcp/#films)** · [Install in one line](#quick-start)

**Stickman MCP** is a deterministic local 2D stick-figure animation and multi-scene movie engine with a 21-tool stdio and Streamable HTTP MCP server on Node.js 20+.

> Every frame is a pure 30 fps function of validated JSON (`stickman.animation/v1`, `stickman.animation/v2`, or `stickman.movie/v1`)—no video AI API calls, remote renderers, or hidden network requests.
> Browse the [live studio & motion gallery](https://vallahrich.github.io/stickman-mcp/), or inspect [llms.txt](llms.txt) and [server.json](server.json).

---

## Quick Start

You need [Node.js 20+](https://nodejs.org). There is nothing to clone, build or download: `npx` runs the server straight from the [v0.5.4 release](https://github.com/vallahrich/stickman-mcp/releases/tag/v0.5.4). The first start takes about 20 seconds.

[![Install in VS Code](https://img.shields.io/badge/Install_in-VS_Code-0078d4?style=for-the-badge)](https://vscode.dev/redirect?url=vscode%3Amcp%2Finstall%3F%257B%2522name%2522%253A%2522stickman%2522%252C%2522command%2522%253A%2522npx%2522%252C%2522args%2522%253A%255B%2522-y%2522%252C%2522--package%253Dhttps%253A%252F%252Fgithub.com%252Fvallahrich%252Fstickman-mcp%252Freleases%252Fdownload%252Fv0.5.4%252Fvallahrich-stickman-mcp-0.5.4.tgz%2522%252C%2522stickman-mcp%2522%252C%2522--root%2522%252C%2522.%252Fstickman-output%2522%255D%257D)

**GitHub Copilot CLI**

```sh
copilot mcp add stickman -- npx -y --package=https://github.com/vallahrich/stickman-mcp/releases/download/v0.5.4/vallahrich-stickman-mcp-0.5.4.tgz stickman-mcp --root ./stickman-output
```

**Claude Code**

```sh
claude mcp add --transport stdio stickman -- npx -y --package=https://github.com/vallahrich/stickman-mcp/releases/download/v0.5.4/vallahrich-stickman-mcp-0.5.4.tgz stickman-mcp --root ./stickman-output
```

**OpenAI Codex CLI**

```sh
codex mcp add stickman -- npx -y --package=https://github.com/vallahrich/stickman-mcp/releases/download/v0.5.4/vallahrich-stickman-mcp-0.5.4.tgz stickman-mcp --root ./stickman-output
```

**VS Code (`.mcp.json`), Claude Desktop, Cursor and other clients**

```json
{
  "mcpServers": {
    "stickman": {
      "type": "stdio",
      "command": "npx",
      "args": [
        "-y",
        "--package=https://github.com/vallahrich/stickman-mcp/releases/download/v0.5.4/vallahrich-stickman-mcp-0.5.4.tgz",
        "stickman-mcp",
        "--root",
        "./stickman-output"
      ]
    }
  }
}
```

Then ask your agent:

> Make a stick figure that runs to a highlight, jumps, points at it, and export it as HTML.

Files are written to `./stickman-output`. To check your setup, run:

```sh
npx -y --package=https://github.com/vallahrich/stickman-mcp/releases/download/v0.5.4/vallahrich-stickman-mcp-0.5.4.tgz stickman doctor
```

See [docs/mcp-setup.md](docs/mcp-setup.md) for Streamable HTTP, multi-root confinement and verification.

## Make a short film

Three templates turn a few names and lines into a multi-character movie with four scenes, captions and an auto camera (about 35–50 seconds). [Watch them](https://vallahrich.github.io/stickman-mcp/#films).

| Template | Story |
|---|---|
| `incident-film` | Alert, war room, fix, all clear |
| `launch-film` | Problem, idea, launch day, happy user |
| `onboarding-film` | First day to first win |

Ask your agent:

> Make an onboarding film for Priya joining Fabrikam and export it as MP4.

The agent calls `stickman_story` with `{"id":"onboarding-film","fields":{"company":"Fabrikam","newHire":"Priya"}}`, changes lines or moves if you ask, and exports the returned `movie`. MP4 export needs FFmpeg.

## Run from source

```sh
git clone https://github.com/vallahrich/stickman-mcp.git
cd stickman-mcp
npm install
npm run build
```

Run common CLI checks, exports, and MCP servers:

```sh
# Environment diagnostics & client/framework config snippets
node dist/cli.js doctor --root ./output
node dist/cli.js connect claude-desktop --root ./output
node dist/cli.js connect react

# Apply v0.4 Living Motion upgrades, validate, critique, and export (zero native binaries)
node dist/cli.js enhance examples/v2-presentation-story.json --living-motion expressive --motion-accents --out ./output/living-story.json
node dist/cli.js critique --input examples/v4-living-motion-showcase.json --json
node dist/cli.js export examples/v4-living-motion-showcase.json --root ./output --output showcase.lottie.json --format lottie
node dist/cli.js export examples/v4-living-motion-showcase.json --root ./output --output showcase.spritesheet.svg --format spritesheet-svg
node dist/cli.js preview --input examples/v3-incident-warroom-movie.json --format html > warroom.html
node dist/cli.js storyboard --input examples/v2-two-actors-collab.json --blueprint > collab-blueprint.svg

# Launch MCP over stdio or Streamable HTTP
node dist/cli.js mcp --root ./output
node dist/cli.js mcp --http --port 3847 --root ./output --allow-root ./shared-assets
```

To point an MCP client at your checkout, use `node /path/to/stickman-mcp/dist/mcp.js` instead of `npx -y --package=… stickman-mcp` in the configs above.

Exports write only to new relative paths inside `--root` (or approved `--allow-root` directories in MCP mode); overwrites, absolute paths, traversal, and symlink directories are refused. SVG, CAD blueprint, HTML, Lottie, SVG sprite-sheet, and Motion JSON exports need no native binaries; optional `@resvg/resvg-js` and FFmpeg (`ffmpeg-static` or `PATH`) enable GIF, MP4, transparent WebM, and PNG critique sheets.

---

## Capabilities in `v0.4.0`

| Area | Summary | Details |
|---|---|---|
| **Living Motion Engine** | Secondary-motion physics (`livingMotion`), additive body-region `layers`, procedural `lookAt` tracking, contact-matched `transitionMode`, and velocity-driven `motionAccents`. | [Agent Integration](docs/agent-integration.md) |
| **Multi-Actor Scenes & Movies** | Cue-synced `stickman.animation/v2` scenes (203 actions, 55 props, shared `handoffTo`) and 1–16 scene `stickman.movie/v1` explainers with backdrops, transitions, virtual camera, 2.5D depth, and callouts. | [MCP Setup](docs/mcp-setup.md) |
| **Portable Exports & Embeds** | Zero-binary `lottie`, `spritesheet-svg`, `motion-json`, `svg`, `html`, and CAD `--blueprint` outputs; optional `gif`/`mp4`/transparent `webm`; `<stickman-player>` and framework snippets via `stickman connect`. | [Browser Integration](docs/browser-integration.md) |
| **Critique & Auto-Enhance Loop** | 6-axis scoring and annotated contact sheets (`stickman_critique`), automated Living Motion and critic fixes with score deltas (`stickman_enhance`), environment checks (`stickman_doctor`), and `ui://stickman/player`. | [Agent Integration](docs/agent-integration.md) |
| **Dual-Transport MCP** | Local `stdio` and Streamable HTTP (`--http`, `/mcp`, `/health`, `--cors`, `--auth-token`, `--stateless`) with repeatable `--allow-root` directory confinement. | [MCP Setup](docs/mcp-setup.md) |
| **Continuous Films & Authoring** | Locked-camera continuous film recipes with automatic pose-space bridges (`stickman_compose_film` / `stickman_render_film`) and key-pose drafting (`stickman_author_motion`). | [Film Recipes](docs/film-recipes.md) · [Motion Authoring](docs/motion-authoring.md) |

---

## Minimal Runnable Example (`stickman.movie/v1`)

Save as `handoff-movie.json` and run `node dist/cli.js preview --input handoff-movie.json --format html > handoff-movie.html` (or pass directly to `stickman_movie` / `stickman_critique`):

```json
{
  "version": "stickman.movie/v1",
  "title": "Release Handoff",
  "canvas": { "width": 1280, "height": 720, "fps": 30 },
  "trimIdleTails": true,
  "scenes": [
    {
      "id": "handoff",
      "title": "Handoff & Verify",
      "backdrop": "office",
      "camera": "auto-director",
      "spotlight": "auto",
      "actors": [
        {
          "id": "eng",
          "label": "Engineer",
          "x": 420,
          "depth": 0,
          "facing": "right",
          "accessory": "tie",
          "actions": [
            {
              "action": "hand-over",
              "handoffTo": { "actorId": "lead", "propType": "card", "propId": "release-card" },
              "say": "Release ready!",
              "emitCue": "passed"
            },
            { "action": "thumbs-up", "afterCue": "approved" }
          ]
        },
        {
          "id": "lead",
          "label": "Release Lead",
          "x": 820,
          "depth": 0.25,
          "facing": "left",
          "accessory": "glasses",
          "actions": [
            { "action": "catch", "afterCue": "passed", "emitCue": "caught" },
            { "action": "cheer", "afterCue": "caught", "badge": "✓ Shipped", "emitCue": "approved" }
          ]
        }
      ]
    }
  ]
}
```

---

## MCP Surface at a Glance

The MCP server exposes **21 tools**, **15 resources**, and **4 prompts** over strict JSON Schemas (see [docs/mcp-setup.md](docs/mcp-setup.md) for full schemas and URIs):

| Group | Tools | Mode |
|---|---|---|
| **Discovery & Contracts** | `stickman_discover`, `stickman_describe`, `stickman_schema`, `stickman_story` | Read-only |
| **Choreography & Movies** | `stickman_validate`, `stickman_compile`, `stickman_choreograph`, `stickman_movie` | Read-only |
| **Review, Critique & Polish** | `stickman_storyboard`, `stickman_critique`, `stickman_enhance` | Read-only |
| **Setup & Diagnostics** | `stickman_connect`, `stickman_doctor` | Read-only |
| **Preview & Export** | `stickman_preview`, `stickman_export` | Read-only / Writes under approved root |
| **Continuous Films** | `stickman_list_film_assets`, `stickman_check_join`, `stickman_compose_film`, `stickman_render_film` | Read-only / Writes under `--root` |
| **Motion Authoring** | `stickman_author_motion`, `stickman_preview_motion` | Writes draft/strip under `--root` |

- **15 Resources:** catalog, schemas (`v1`, `v2`, `movie-v1`), anchors, props, critique rubric, `stickman://guides/v04-living-motion`, `ui://stickman/player`, and 6 starter templates (`stickman://templates/*`).
- **4 Prompts:** `choreograph-slide`, `two-actor-dialogue`, `create-and-critique-movie`, and `create-living-animation`.

---

## When to Use / When Not to Use

| Use Stickman MCP When… | Choose Another Tool When… |
|---|---|
| You need **deterministic 2D technical explainers** for architecture diagrams, slides, docs, or release demos. | You need photorealistic generative video, VFX, or raster character art. |
| You want **zero per-render API cost**, instant local SVG/HTML/Lottie/WebM builds, and diffable JSON source files. | You need real-time 3D rigging, ragdoll physics, or interactive game-engine collision worlds. |
| You want an **AI agent to choreograph, critique, and iterate** inside a bounded `--root` workspace. | You need voiceover, TTS audio, or music mixing (Stickman exports silent visuals). |
| You need **reduced-motion/static fallbacks**, vector scaling, and offline HTML players. | You need arbitrary unscripted contact mechanics outside the 106 runtime actions and 55 geometric props. |

---

## Documentation & Provenance

- **Setup & Integration:** [MCP Setup](docs/mcp-setup.md) · [Agent Integration](docs/agent-integration.md) · [Browser Integration](docs/browser-integration.md) · [Design System (`DESIGN.md`)](DESIGN.md)
- **Authoring & Production:** [Film Recipes](docs/film-recipes.md) · [Motion Authoring](docs/motion-authoring.md) · [Roadmap](docs/roadmap.md) · [Release Verification](docs/releasing.md)
- **Discovery:** [llms.txt](llms.txt) · [server.json](server.json) · [CITATION.cff](CITATION.cff) · [Live Gallery & Atom Feed](https://vallahrich.github.io/stickman-mcp/)
- **Licensing & Rights:** Engine, authored key-pose specs, and geometric vector props are [MIT](LICENSE). Compact CMU-derived motion clips retain CMU's non-resale dataset terms; optional `@resvg/resvg-js` and `ffmpeg-static` retain their own licenses. See [NOTICE](NOTICE) and [docs/rights.md](docs/rights.md).
