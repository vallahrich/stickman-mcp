import { randomUUID } from "node:crypto";
import { mkdir, readFile, rm, symlink } from "node:fs/promises";
import { resolve } from "node:path";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { afterEach, describe, expect, it } from "vitest";
import { createMcpServer, parseMcpArgs } from "../src/mcp.js";

const scratchDirs: string[] = [];
const activeClosers: Array<() => Promise<void>> = [];

afterEach(async () => {
  for (const close of activeClosers.splice(0).reverse()) {
    await close().catch(() => undefined);
  }
  for (const dir of scratchDirs.splice(0)) {
    await rm(dir, { recursive: true, force: true });
  }
});

async function makeScratchDir(prefix = "mcp-v04-test"): Promise<string> {
  const dir = resolve(process.cwd(), `.${prefix}-${randomUUID()}`);
  await mkdir(dir, { recursive: true });
  scratchDirs.push(dir);
  return dir;
}

async function connectInMemory(allowedRoots?: string[]) {
  const outputRoot = await makeScratchDir("mcp-v04-root");
  const server = allowedRoots
    ? createMcpServer({ outputRoot, allowedRoots })
    : createMcpServer(outputRoot);
  const client = new Client({ name: "stickman-v04-client", version: "0.4.0" });
  const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
  activeClosers.push(async () => {
    await client.close();
    await server.close();
  });
  await Promise.all([server.connect(serverTransport), client.connect(clientTransport)]);
  return { client, outputRoot };
}

const layeredLivingScene = {
  version: "stickman.animation/v2",
  canvas: { width: 640, height: 360, fps: 15 },
  durationMs: 1200,
  livingMotion: "expressive",
  transitionMode: "contact-matched",
  motionAccents: { trails: true, impacts: true, dynamicShadow: true, intensity: 0.9 },
  actors: [
    {
      id: "guide",
      x: 240,
      groundY: 295,
      scale: 1,
      facing: "right",
      color: "#0f172a",
      accessory: "glasses",
      lookAt: { target: { kind: "point", x: 520, y: 180 }, weight: 0.9 },
      layers: [{ action: "wave", mask: "rightArm", weight: 0.85, blendInMs: 120, blendOutMs: 120 }],
      actions: [
        { action: "walk", startMs: 0, durationMs: 600, to: { x: 360, y: 295 } },
        { action: "idea", startMs: 600, durationMs: 600 }
      ]
    }
  ]
};

describe("MCP v0.4 tools, portable exports, resources, prompts, and CLI args", () => {
  it("exposes v0.4 resource stickman://guides/v04-living-motion and prompt create-living-animation", async () => {
    const { client } = await connectInMemory();

    const { resources } = await client.listResources();
    const guideMeta = resources.find((r) => r.uri === "stickman://guides/v04-living-motion");
    expect(guideMeta).toBeDefined();
    expect(guideMeta?.mimeType).toBe("text/markdown");

    const guideRes = await client.readResource({ uri: "stickman://guides/v04-living-motion" });
    const guideText = (guideRes.contents[0] as { text: string }).text;
    expect(guideText).toContain("livingMotion");
    expect(guideText).toContain("layers");
    expect(guideText).toContain("lookAt");
    expect(guideText).toContain("transitionMode");
    expect(guideText).toContain("motionAccents");
    expect(guideText).toContain("lottie");
    expect(guideText).toContain("spritesheet-svg");
    expect(guideText).toContain("motion-json");

    const { prompts } = await client.listPrompts();
    expect(prompts.map((p) => p.name)).toContain("create-living-animation");
    const promptRes = await client.getPrompt({
      name: "create-living-animation",
      arguments: { topic: "Streaming AI pipeline", exportFormat: "spritesheet-svg" }
    });
    const promptText = promptRes.messages[0]?.content.type === "text" ? promptRes.messages[0].content.text : "";
    expect(promptText).toContain("stickman://guides/v04-living-motion");
    expect(promptText).toContain("livingMotion");
    expect(promptText).toContain("contact-matched");
    expect(promptText).toContain("motionAccents");
    expect(promptText).toContain("stickman_enhance");
    expect(promptText).toContain("spritesheet-svg");

    // Existing core tools advertise v0.4 features in descriptions
    const { tools } = await client.listTools();
    for (const toolName of ["stickman_validate", "stickman_compile", "stickman_choreograph"]) {
      const desc = tools.find((t) => t.name === toolName)?.description ?? "";
      expect(desc).toContain("livingMotion");
      expect(desc).toContain("transitionMode");
      expect(desc).toContain("motionAccents");
    }
  });

  it("enhances shorthand and v2 specs with stickman_enhance and returns before/after scores + playerPayload", async () => {
    const { client } = await connectInMemory();

    // Shorthand choreography input works directly
    const shorthandRes = await client.callTool({
      name: "stickman_enhance",
      arguments: {
        spec: {
          actor: { id: "hero", x: "center", accessory: "tie" },
          actions: [{ action: "wave" }, { action: "idea" }]
        },
        livingMotion: "snappy",
        transitionMode: "contact-matched",
        motionAccents: true,
        applyCriticFixes: true
      }
    });
    expect(shorthandRes.isError).not.toBe(true);
    const data = (shorthandRes.structuredContent as {
      result: {
        valid: boolean;
        spec: { livingMotion: string; transitionMode: string; motionAccents: boolean };
        changes: string[];
        beforeScore: number;
        afterScore: number;
        beforeIssueCount: number;
        afterIssueCount: number;
        summary: string;
        playerPayload: { kind: string; v: number };
      };
    }).result;
    expect(data.valid).toBe(true);
    expect(data.spec.livingMotion).toBe("snappy");
    expect(data.spec.transitionMode).toBe("contact-matched");
    expect(data.spec.motionAccents).toBe(true);
    expect(data.changes.length).toBeGreaterThan(0);
    expect(data.afterScore).toBeGreaterThanOrEqual(data.beforeScore - 0.5);
    expect(data.playerPayload).toMatchObject({ kind: "animation", v: 1 });

    // Invalid spec returns structured validation failure (not crash)
    const invalidRes = await client.callTool({
      name: "stickman_enhance",
      arguments: {
        spec: { version: "stickman.animation/v2", actors: [] }
      }
    });
    expect(invalidRes.isError).toBe(true);
    expect(invalidRes.structuredContent).toMatchObject({
      result: { valid: false, diagnostics: expect.any(Array) }
    });
  });

  it("generates MCP client configs and framework embeds via stickman_connect", async () => {
    const { client } = await connectInMemory();

    const mcpClientRes = await client.callTool({
      name: "stickman_connect",
      arguments: {
        kind: "mcp-client",
        target: "cursor",
        transport: "http",
        port: 4000,
        authTokenEnv: "STICKMAN_TOKEN"
      }
    });
    expect(mcpClientRes.isError).not.toBe(true);
    const mcpData = (mcpClientRes.structuredContent as {
      result: { kind: string; target: string; transport: string; content: string; instructions: string[] };
    }).result;
    expect(mcpData.kind).toBe("mcp-client");
    expect(mcpData.target).toBe("cursor");
    expect(mcpData.transport).toBe("http");
    expect(mcpData.content).toContain("4000");
    expect(mcpData.content).toContain("STICKMAN_TOKEN");
    expect(mcpData.instructions.length).toBeGreaterThan(0);

    const reactRes = await client.callTool({
      name: "stickman_connect",
      arguments: {
        kind: "framework-embed",
        target: "react",
        animationName: "HeroWave",
        width: 800,
        height: 450,
        autoplay: true,
        loop: true
      }
    });
    expect(reactRes.isError).not.toBe(true);
    const reactData = (reactRes.structuredContent as {
      result: { kind: string; framework: string; filenameHint: string; code: string; installHint: string };
    }).result;
    expect(reactData.kind).toBe("framework-embed");
    expect(reactData.framework).toBe("react");
    expect(reactData.filenameHint).toBe("HeroWave.tsx");
    expect(reactData.code).toContain("registerStickmanPlayerElement");
    expect(reactData.installHint).toContain("@vallahrich/stickman-mcp");

    // Mismatched kind/target returns clean execution_error
    const mismatchRes = await client.callTool({
      name: "stickman_connect",
      arguments: {
        kind: "mcp-client",
        target: "react"
      }
    });
    expect(mismatchRes.isError).toBe(true);
    expect(mismatchRes.structuredContent).toMatchObject({
      error: { code: "execution_error" }
    });
  });

  it("reports environment capabilities via stickman_doctor", async () => {
    const { client, outputRoot } = await connectInMemory();

    const doctorRes = await client.callTool({
      name: "stickman_doctor",
      arguments: { rootDir: outputRoot }
    });
    expect(doctorRes.isError).not.toBe(true);
    const report = (doctorRes.structuredContent as {
      result: {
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
          gifVideo: boolean;
          mcpStdio: boolean;
          mcpHttp: boolean;
        };
      };
    }).result;
    expect(report.ok).toBe(true);
    expect(report.nodeVersion).toMatch(/^v\d+/);
    expect(report.checks.some((c) => c.id === "root-dir" && c.status === "ok")).toBe(true);
    expect(report.capabilities).toMatchObject({
      svg: true,
      html: true,
      lottie: true,
      spriteSheet: true,
      motionJson: true,
      mcpStdio: true,
      mcpHttp: true
    });
  });

  it("confines stickman_doctor rootDir to outputRoot and configured allowedRoots", async () => {
    const secondaryRoot = await makeScratchDir("mcp-v04-doctor-allowed");
    const outsideDir = await makeScratchDir("mcp-v04-doctor-outside");
    const { client, outputRoot } = await connectInMemory([secondaryRoot]);
    await symlink(outsideDir, resolve(outputRoot, "escape-doctor-link"), "junction");

    // Default (omitted rootDir) and outputRoot/allowedRoot succeed
    const defaultRes = await client.callTool({ name: "stickman_doctor", arguments: {} });
    expect(defaultRes.isError).not.toBe(true);

    const allowedRes = await client.callTool({
      name: "stickman_doctor",
      arguments: { rootDir: secondaryRoot }
    });
    expect(allowedRes.isError).not.toBe(true);

    // Out-of-root absolute path rejected
    const outsideRes = await client.callTool({
      name: "stickman_doctor",
      arguments: { rootDir: outsideDir }
    });
    expect(outsideRes.isError).toBe(true);
    expect(outsideRes.structuredContent).toMatchObject({
      error: { code: "execution_error" }
    });

    // Relative parent traversal rejected
    const traversalRes = await client.callTool({
      name: "stickman_doctor",
      arguments: { rootDir: "../outside" }
    });
    expect(traversalRes.isError).toBe(true);

    // Symlink escape inside outputRoot rejected
    const symlinkRes = await client.callTool({
      name: "stickman_doctor",
      arguments: { rootDir: resolve(outputRoot, "escape-doctor-link") }
    });
    expect(symlinkRes.isError).toBe(true);
  });

  it("exports zero-binary portable formats (lottie, spritesheet-svg, motion-json) with rich metadata via stickman_export", async () => {
    const { client, outputRoot } = await connectInMemory();

    // 1. Lottie JSON
    const lottieCall = await client.callTool({
      name: "stickman_export",
      arguments: {
        animation: layeredLivingScene,
        path: "scene.lottie.json",
        format: "lottie",
        name: "Living Guide",
        precision: 2,
        background: "#ffffff"
      }
    });
    expect(lottieCall.isError).not.toBe(true);
    const lottieResult = (lottieCall.structuredContent as {
      result: {
        format: string;
        path: string;
        bytes: number;
        mimeType: string;
        metadata: { schemaVersion: string; frameCount: number; fps: number };
      };
    }).result;
    expect(lottieResult.format).toBe("lottie");
    expect(lottieResult.mimeType).toBe("application/json");
    expect(lottieResult.metadata.schemaVersion).toBe("5.7.1");
    expect(lottieResult.metadata.frameCount).toBeGreaterThan(0);
    const lottieDisk = JSON.parse(await readFile(resolve(outputRoot, "scene.lottie.json"), "utf8")) as {
      v: string;
      nm: string;
    };
    expect(lottieDisk.v).toBe("5.7.1");
    expect(lottieDisk.nm).toBe("Living Guide");

    // 2. SVG Sprite Sheet with CSS steps() snippet & atlas metadata
    const spriteCall = await client.callTool({
      name: "stickman_export",
      arguments: {
        animation: layeredLivingScene,
        path: "scene.spritesheet.svg",
        format: "spritesheet-svg",
        columns: 4,
        maxFrames: 12,
        precision: 1
      }
    });
    expect(spriteCall.isError).not.toBe(true);
    const spriteResult = (spriteCall.structuredContent as {
      result: {
        format: string;
        mimeType: string;
        metadata: {
          frameCount: number;
          cssSnippet: string;
          atlas: { columns: number; rows: number; frameCount: number };
        };
      };
    }).result;
    expect(spriteResult.format).toBe("spritesheet-svg");
    expect(spriteResult.mimeType).toBe("image/svg+xml");
    expect(spriteResult.metadata.cssSnippet).toContain("steps(");
    expect(spriteResult.metadata.atlas.columns).toBe(4);
    expect(spriteResult.metadata.atlas.frameCount).toBeLessThanOrEqual(12);
    const spriteSvg = await readFile(resolve(outputRoot, "scene.spritesheet.svg"), "utf8");
    expect(spriteSvg).toContain("<svg");

    // 3. Motion JSON
    const motionCall = await client.callTool({
      name: "stickman_export",
      arguments: {
        animation: layeredLivingScene,
        path: "scene.motion.json",
        format: "motion-json",
        precision: 2
      }
    });
    expect(motionCall.isError).not.toBe(true);
    const motionResult = (motionCall.structuredContent as {
      result: {
        format: string;
        mimeType: string;
        metadata: { schemaVersion: string; frameCount: number };
      };
    }).result;
    expect(motionResult.format).toBe("motion-json");
    expect(motionResult.mimeType).toBe("application/json");
    expect(motionResult.metadata.schemaVersion).toBe("stickman.motion/1.0");
    const motionDisk = JSON.parse(await readFile(resolve(outputRoot, "scene.motion.json"), "utf8")) as {
      schemaVersion: string;
      frames: unknown[];
    };
    expect(motionDisk.schemaVersion).toBe("stickman.motion/1.0");
    expect(motionDisk.frames.length).toBeGreaterThan(0);
  });

  it("parses --http, --allow-root, --cors, --auth-token, and --stateless CLI flags cleanly", () => {
    const parsed = parseMcpArgs([
      "--http",
      "--host",
      "0.0.0.0",
      "--port",
      "4123",
      "--path",
      "/custom-mcp",
      "--root",
      "./out-primary",
      "--allow-root",
      "./out-extra-1",
      "--allow-root",
      "./out-extra-2",
      "--cors",
      "https://app.example.com",
      "--auth-token",
      "secret123",
      "--stateless",
      "--max-sessions",
      "50"
    ]);
    expect(parsed).toEqual({
      outputRoot: resolve("./out-primary"),
      allowedRoots: [resolve("./out-extra-1"), resolve("./out-extra-2")],
      http: true,
      host: "0.0.0.0",
      port: 4123,
      path: "/custom-mcp",
      corsOrigin: "https://app.example.com",
      authToken: "secret123",
      stateless: true,
      maxSessions: 50
    });

    // Bare --cors defaults to "*"
    const bareCors = parseMcpArgs(["--http", "--cors", "--stateless"], {});
    expect(bareCors.corsOrigin).toBe("*");
    expect(bareCors.stateless).toBe(true);

    // --auth-token-env reads from the specified env var
    const fromEnv = parseMcpArgs(
      ["--http", "--auth-token-env", "MY_CUSTOM_MCP_TOKEN"],
      { MY_CUSTOM_MCP_TOKEN: "env-secret-42" }
    );
    expect(fromEnv.authToken).toBe("env-secret-42");

    // --auth-token-env fails closed when missing or empty
    expect(() =>
      parseMcpArgs(["--http", "--auth-token-env", "MISSING_TOKEN_VAR"], {})
    ).toThrow(/MISSING_TOKEN_VAR/);
    expect(() =>
      parseMcpArgs(["--http", "--auth-token-env", "EMPTY_TOKEN_VAR"], { EMPTY_TOKEN_VAR: "   " })
    ).toThrow(/EMPTY_TOKEN_VAR/);

    // Falls back to STICKMAN_MCP_AUTH_TOKEN when neither flag is passed
    const fallbackEnv = parseMcpArgs(["--http"], { STICKMAN_MCP_AUTH_TOKEN: "fallback-secret-99" });
    expect(fallbackEnv.authToken).toBe("fallback-secret-99");

    // Explicit --auth-token takes precedence over STICKMAN_MCP_AUTH_TOKEN
    const explicitWins = parseMcpArgs(["--http", "--auth-token", "explicit-token"], {
      STICKMAN_MCP_AUTH_TOKEN: "fallback-secret-99"
    });
    expect(explicitWins.authToken).toBe("explicit-token");

    // Rejects combining --auth-token and --auth-token-env
    expect(() =>
      parseMcpArgs(
        ["--http", "--auth-token", "a", "--auth-token-env", "MY_TOKEN"],
        { MY_TOKEN: "b" }
      )
    ).toThrow(/Cannot combine/);
  });
});
