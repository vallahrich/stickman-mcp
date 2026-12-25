import { spawnSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { RELEASE_TARBALL_URL } from "../src/connect.js";

const scratchDirs: string[] = [];

afterEach(async () => {
  for (const dir of scratchDirs.splice(0)) {
    await rm(dir, { recursive: true, force: true });
  }
});

async function createScratchDir(): Promise<string> {
  const dir = resolve(process.cwd(), `.cli-v04-test-${randomUUID()}`);
  await mkdir(dir, { recursive: true });
  scratchDirs.push(dir);
  return dir;
}

function invokeCli(args: string[]): { status: number | null; stdout: string; stderr: string } {
  const child = spawnSync(process.execPath, [resolve(process.cwd(), "dist", "cli.js"), ...args], {
    encoding: "utf8",
    windowsHide: true,
    timeout: 15_000
  });
  expect(child.error).toBeUndefined();
  return {
    status: child.status,
    stdout: child.stdout,
    stderr: child.stderr
  };
}

describe("CLI v0.4 commands and portable exports", () => {
  it("lists v0.4 commands and portable formats in help output and delegates mcp subcommand", () => {
    const help = invokeCli(["help"]);
    expect(help.status).toBe(0);
    for (const token of ["connect", "doctor", "enhance", "mcp", "lottie", "spritesheet-svg", "motion-json"]) {
      expect(help.stdout).toContain(token);
    }

    const mcpBadFlag = invokeCli(["mcp", "--not-a-real-mcp-flag"]);
    expect(mcpBadFlag.status).toBe(1);
    expect(mcpBadFlag.stderr).toContain("Unknown MCP server option");
  });

  it("supports connect (and init alias) for MCP clients and framework embeds", () => {
    const claude = invokeCli(["connect", "claude-desktop"]);
    expect(claude.status).toBe(0);
    expect(claude.stdout).toContain("Target: claude-desktop (stdio)");
    expect(claude.stdout).toContain('"mcpServers"');
    expect(claude.stdout).toContain(RELEASE_TARBALL_URL);

    const initAlias = invokeCli(["init", "claude-desktop", "--json"]);
    expect(initAlias.status).toBe(0);
    const claudeJson = JSON.parse(initAlias.stdout) as {
      target: string;
      transport: string;
      format: string;
      content: string;
      instructions: string[];
    };
    expect(claudeJson.target).toBe("claude-desktop");
    expect(claudeJson.transport).toBe("stdio");
    expect(claudeJson.format).toBe("json");
    expect(JSON.parse(claudeJson.content)).toHaveProperty("mcpServers.stickman");

    const vscodeHttp = invokeCli([
      "connect",
      "vscode",
      "--transport",
      "http",
      "--port",
      "4100",
      "--auth-token-env",
      "TOKEN"
    ]);
    expect(vscodeHttp.status).toBe(0);
    expect(vscodeHttp.stdout).toContain("Target: vscode (http)");
    expect(vscodeHttp.stdout).toContain('"servers"');
    expect(vscodeHttp.stdout).toContain("http://127.0.0.1:4100/mcp");
    expect(vscodeHttp.stdout).toContain("Bearer ${env:TOKEN}");

    const react = invokeCli(["connect", "react"]);
    expect(react.status).toBe(0);
    expect(react.stdout).toContain("Framework: react (StickmanScene.tsx)");
    expect(react.stdout).toContain("registerStickmanPlayerElement");
    expect(react.stdout).toContain("<stickman-player");

    const vueFlag = invokeCli(["connect", "--framework", "vue", "--json"]);
    expect(vueFlag.status).toBe(0);
    const vueJson = JSON.parse(vueFlag.stdout) as { framework: string; filenameHint: string; code: string };
    expect(vueJson.framework).toBe("vue");
    expect(vueJson.filenameHint).toBe("StickmanScene.vue");
    expect(vueJson.code).toContain("<stickman-player");

    const badTarget = invokeCli(["connect", "not-a-target"]);
    expect(badTarget.status).toBe(1);
    expect(badTarget.stderr).toContain("Unsupported connect target");
  });

  it("supports doctor in JSON and formatted report modes", async () => {
    const dir = await createScratchDir();

    const docJson = invokeCli(["doctor", "--root", dir, "--json"]);
    expect(docJson.status).toBe(0);
    const report = JSON.parse(docJson.stdout) as {
      ok: boolean;
      nodeVersion: string;
      platform: string;
      checks: Array<{ id: string; status: string }>;
      capabilities: {
        svg: boolean;
        html: boolean;
        lottie: boolean;
        spriteSheet: boolean;
        motionJson: boolean;
        mcpStdio: boolean;
        mcpHttp: boolean;
      };
    };
    expect(report.ok).toBe(true);
    expect(report.nodeVersion).toBe(process.version);
    expect(report.capabilities.lottie).toBe(true);
    expect(report.capabilities.spriteSheet).toBe(true);
    expect(report.capabilities.motionJson).toBe(true);
    expect(report.capabilities.mcpStdio).toBe(true);
    expect(report.capabilities.mcpHttp).toBe(true);
    expect(report.checks.some((c) => c.id === "root-dir" && c.status === "ok")).toBe(true);

    const docText = invokeCli(["doctor", "--root", dir]);
    expect(docText.status).toBe(0);
    expect(docText.stdout).toContain("Stickman MCP Doctor");
    expect(docText.stdout).toContain("Capabilities:");
    expect(docText.stdout).toContain("Lottie: yes");
  });

  it("supports enhance with living-motion, transition-mode, motion-accents, --out, and --json", async () => {
    const dir = await createScratchDir();
    const specPath = resolve(dir, "input.json");
    const outPath = resolve(dir, "upgraded.json");

    await writeFile(
      specPath,
      JSON.stringify({
        actor: { id: "host", x: "left" },
        actions: [
          { action: "walk-on", to: "center" },
          { action: "think" },
          { action: "wave" }
        ]
      }),
      "utf8"
    );

    const enhJson = invokeCli([
      "enhance",
      specPath,
      "--living-motion",
      "expressive",
      "--transition-mode",
      "contact-matched",
      "--motion-accents",
      "--json"
    ]);
    expect(enhJson.status).toBe(0);
    const parsed = JSON.parse(enhJson.stdout) as {
      valid: boolean;
      spec: {
        version: string;
        livingMotion: string;
        transitionMode: string;
        motionAccents: boolean;
      };
      changes: string[];
      beforeScore: number;
      afterScore: number;
      beforeIssues: number;
      afterIssues: number;
      summary: string;
    };
    expect(parsed.valid).toBe(true);
    expect(parsed.spec.version).toBe("stickman.animation/v2");
    expect(parsed.spec.livingMotion).toBe("expressive");
    expect(parsed.spec.transitionMode).toBe("contact-matched");
    expect(parsed.spec.motionAccents).toBe(true);
    expect(parsed.changes.length).toBeGreaterThan(0);
    expect(typeof parsed.beforeScore).toBe("number");
    expect(typeof parsed.afterScore).toBe("number");
    expect(parsed.summary).toContain("score");

    // Stdout spec + stderr summary mode
    const enhStdout = invokeCli([
      "enhance",
      specPath,
      "--living-motion",
      "snappy",
      "--no-critic-fixes"
    ]);
    expect(enhStdout.status).toBe(0);
    const stdoutSpec = JSON.parse(enhStdout.stdout) as { livingMotion: string };
    expect(stdoutSpec.livingMotion).toBe("snappy");
    expect(enhStdout.stderr).toContain("score");

    // --out file mode
    const enhOut = invokeCli([
      "enhance",
      specPath,
      "--out",
      outPath,
      "--living-motion",
      "cartoon",
      "--motion-accents"
    ]);
    expect(enhOut.status).toBe(0);
    expect(enhOut.stdout).toContain("Wrote upgraded spec to");
    const saved = JSON.parse(await readFile(outPath, "utf8")) as {
      livingMotion: string;
      motionAccents: boolean;
    };
    expect(saved.livingMotion).toBe("cartoon");
    expect(saved.motionAccents).toBe(true);
  });

  it("supports portable zero-binary exports (lottie, spritesheet-svg, motion-json) with explicit format and auto-inference", async () => {
    const dir = await createScratchDir();
    const outRoot = resolve(dir, "exports");
    await mkdir(outRoot, { recursive: true });
    const specPath = resolve(dir, "scene.json");

    await writeFile(
      specPath,
      JSON.stringify({
        actor: { id: "host", x: "center" },
        actions: [{ action: "wave" }, { action: "cheer" }]
      }),
      "utf8"
    );

    // 1. Explicit --format lottie with positional spec + portable options
    const lottieRes = invokeCli([
      "export",
      specPath,
      "--root",
      outRoot,
      "--output",
      "demo.lottie.json",
      "--format",
      "lottie",
      "--name",
      "WaveDemo",
      "--precision",
      "2",
      "--background",
      "#f8fafc"
    ]);
    expect(lottieRes.status).toBe(0);
    expect(JSON.parse(lottieRes.stdout)).toMatchObject({
      format: "lottie",
      path: "demo.lottie.json",
      mimeType: "application/json"
    });
    const lottieDoc = JSON.parse(await readFile(resolve(outRoot, "demo.lottie.json"), "utf8")) as {
      v: string;
      nm: string;
      layers: unknown[];
    };
    expect(lottieDoc.v).toBe("5.7.1");
    expect(lottieDoc.nm).toBe("WaveDemo");
    expect(lottieDoc.layers.length).toBeGreaterThan(0);

    // 2. Explicit --format spritesheet-svg with --columns & --max-frames
    const spriteRes = invokeCli([
      "export",
      specPath,
      "--root",
      outRoot,
      "--output",
      "demo.spritesheet.svg",
      "--format",
      "spritesheet-svg",
      "--columns",
      "4",
      "--max-frames",
      "8"
    ]);
    expect(spriteRes.status).toBe(0);
    const spriteOutcome = JSON.parse(spriteRes.stdout) as {
      format: string;
      path: string;
      metadata: { frameCount: number; atlas: { columns: number } };
    };
    expect(spriteOutcome.format).toBe("spritesheet-svg");
    expect(spriteOutcome.metadata.frameCount).toBe(8);
    expect(spriteOutcome.metadata.atlas.columns).toBe(4);
    const spriteSvg = await readFile(resolve(outRoot, "demo.spritesheet.svg"), "utf8");
    expect(spriteSvg).toContain("<svg");

    // 3. Explicit --format motion-json
    const motionRes = invokeCli([
      "export",
      specPath,
      "--root",
      outRoot,
      "--output",
      "demo.motion.json",
      "--format",
      "motion-json",
      "--fps",
      "10",
      "--precision",
      "2"
    ]);
    expect(motionRes.status).toBe(0);
    expect(JSON.parse(motionRes.stdout)).toMatchObject({
      format: "motion-json",
      path: "demo.motion.json",
      mimeType: "application/json"
    });
    const motionDoc = JSON.parse(await readFile(resolve(outRoot, "demo.motion.json"), "utf8")) as {
      schemaVersion: string;
      meta: { fps: number; frameCount: number };
      frames: unknown[];
    };
    expect(motionDoc.schemaVersion).toBe("stickman.motion/1.0");
    expect(motionDoc.meta.fps).toBe(10);
    expect(motionDoc.frames.length).toBe(motionDoc.meta.frameCount);
    expect(motionDoc.frames.length).toBeGreaterThan(0);

    // 4. Auto-inferred formats when --format is omitted
    const inferredLottie = invokeCli([
      "export",
      specPath,
      "--root",
      outRoot,
      "--output",
      "auto.lottie.json"
    ]);
    expect(inferredLottie.status).toBe(0);
    expect(JSON.parse(inferredLottie.stdout)).toMatchObject({ format: "lottie", path: "auto.lottie.json" });

    const inferredSprite = invokeCli([
      "export",
      specPath,
      "--root",
      outRoot,
      "--output",
      "auto.spritesheet.svg",
      "--max-frames",
      "4"
    ]);
    expect(inferredSprite.status).toBe(0);
    expect(JSON.parse(inferredSprite.stdout)).toMatchObject({
      format: "spritesheet-svg",
      path: "auto.spritesheet.svg"
    });

    const inferredMotion = invokeCli([
      "export",
      specPath,
      "--root",
      outRoot,
      "--output",
      "auto.motion.json",
      "--max-frames",
      "4"
    ]);
    expect(inferredMotion.status).toBe(0);
    expect(JSON.parse(inferredMotion.stdout)).toMatchObject({
      format: "motion-json",
      path: "auto.motion.json"
    });
  }, 60_000);
});
