# Stickman MCP

**Turn one sentence into a short animated film.** Your AI agent fills in the story, and Stickman MCP renders it on your own machine. No video AI, no cloud.

![An onboarding film made from one request: a new hire says hello, gets help with a first task, ships a first deploy and gets a high-five](https://raw.githubusercontent.com/vallahrich/stickman-mcp/vallahrich-stickman-mcp-engine/docs/film-preview.gif)

[Watch all three films](https://vallahrich.github.io/stickman-mcp/#films) · [Source](https://github.com/vallahrich/stickman-mcp)

## Install

You need Node.js 20+.

```sh
copilot mcp add stickman -- npx -y stickman-mcp --root ./stickman-output
claude mcp add --transport stdio stickman -- npx -y stickman-mcp --root ./stickman-output
codex mcp add stickman -- npx -y stickman-mcp --root ./stickman-output
```

VS Code, Claude Desktop, Cursor and other clients:

```json
{
  "mcpServers": {
    "stickman": {
      "command": "npx",
      "args": ["-y", "stickman-mcp", "--root", "./stickman-output"]
    }
  }
}
```

Then ask your agent:

> Make an onboarding film for Priya joining Fabrikam and export it as MP4.

Check your setup with `npx -y -p stickman-mcp stickman doctor`.

## What you get

- **Fill-in films:** `stickman_story` offers `incident-film`, `launch-film` and `onboarding-film`; add names and lines.
- **203 motions and 55 props** for multi-character scenes and multi-scene movies with captions and an auto camera.
- **21 MCP tools**, 15 resources and 4 prompts over stdio or Streamable HTTP (`--http`, listens on 127.0.0.1 by default; `--auth-token-env` adds a token).
- **Exports:** HTML, SVG, Lottie, sprite sheet and motion JSON need nothing extra; GIF, MP4 and transparent WebM use the optional FFmpeg installed with the package.
- **Deterministic:** the same input always gives the same frames.

Files are only written to new paths inside `--root` (and any `--allow-root` folders).

## Library

```js
import { getFilm, composeMovie, exportAnimation } from "stickman-mcp";

const { movie } = composeMovie(getFilm("onboarding-film", { newHire: "Priya" }).movie);
await exportAnimation(movie, "./stickman-output", "onboarding.html", "html");
```

Also available: `/browser` (`<stickman-player>`), `/room`, `/keyboard`, `/film`, `/motion-authoring`, `/connect`, `/mcp-http` and `/export-portable`.

## License

The code is MIT (see LICENSE). Motion data derived from the CMU mocap database has its own terms (NOTICE and docs/rights.md): don't resell it as a standalone dataset.

Version {{VERSION}} · [Setup guide](https://github.com/vallahrich/stickman-mcp/blob/vallahrich-stickman-mcp-engine/docs/mcp-setup.md) · [Issues](https://github.com/vallahrich/stickman-mcp/issues)
