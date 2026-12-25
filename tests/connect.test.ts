import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { compileAnimation } from "../src/compiler.js";
import {
  BROWSER_PACKAGE_ENTRY,
  DEFAULT_HTTP_PORT,
  FRAMEWORK_TARGETS,
  MCP_BIN_NAME,
  MCP_CLIENT_TARGETS,
  PACKAGE_NAME,
  RELEASE_TARBALL_URL,
  formatDoctorReport,
  generateFrameworkEmbed,
  generateMcpClientConfig,
  isFrameworkTarget,
  isMcpClientTarget,
  isMcpTransportMode,
  runDoctor,
  type DoctorReport,
  type FrameworkTarget,
  type McpClientTarget
} from "../src/connect.js";

describe("MCP Client Config Generator (generateMcpClientConfig)", () => {
  const jsonTargets: readonly McpClientTarget[] = [
    "claude-desktop",
    "cursor",
    "vscode",
    "copilot-cli",
    "windsurf"
  ];

  it("exposes all 7 MCP client targets and type guards", () => {
    expect(MCP_CLIENT_TARGETS).toEqual([
      "claude-desktop",
      "cursor",
      "vscode",
      "copilot-cli",
      "windsurf",
      "http-client",
      "docker"
    ]);
    for (const target of MCP_CLIENT_TARGETS) {
      expect(isMcpClientTarget(target)).toBe(true);
    }
    expect(isMcpClientTarget("unknown-client")).toBe(false);
    expect(isMcpTransportMode("stdio")).toBe(true);
    expect(isMcpTransportMode("http")).toBe(true);
    expect(isMcpTransportMode("websocket")).toBe(false);
  });

  it("generates valid configs for all 7 targets in stdio mode", () => {
    for (const target of MCP_CLIENT_TARGETS) {
      const result = generateMcpClientConfig({
        target,
        transport: "stdio",
        rootDir: "./my-animations",
        serverName: "stickman-demo"
      });

      expect(result.target).toBe(target);
      expect(result.transport).toBe("stdio");
      expect(result.configPathHint.length).toBeGreaterThan(0);
      expect(result.content.trim().length).toBeGreaterThan(0);
      expect(result.instructions.length).toBeGreaterThan(0);
      expect(result.notes.length).toBeGreaterThan(0);

      if (result.format === "json") {
        const parsed = JSON.parse(result.content) as Record<string, Record<string, Record<string, unknown>>>;
        const containerKey = target === "vscode" ? "servers" : "mcpServers";
        expect(parsed[containerKey]).toBeDefined();
        const entry = parsed[containerKey]!["stickman-demo"]!;
        expect(entry.command).toBe("npx");
        expect(entry.args).toEqual(["-y", `--package=${RELEASE_TARBALL_URL}`, MCP_BIN_NAME, "--root", "./my-animations"]);
        if (target === "vscode") {
          expect(entry.type).toBe("stdio");
        } else if (target === "copilot-cli") {
          expect(entry.type).toBe("local");
          expect(entry.tools).toEqual(["*"]);
        }
      } else if (target === "http-client") {
        expect(result.format).toBe("shell");
        expect(result.content).toContain("@modelcontextprotocol/sdk/client/stdio.js");
        expect(result.content).toContain("StdioClientTransport");
        expect(result.content).toContain("./my-animations");
      } else if (target === "docker") {
        expect(result.format).toBe("dockerfile");
        expect(result.content).toContain("FROM node:22-slim AS builder");
        expect(result.content).toContain("FROM node:22-slim AS runtime");
        expect(result.content).toContain(`ENTRYPOINT ["${MCP_BIN_NAME}"]`);
        expect(result.content).toContain("docker run --rm -i");
      }
    }
  });

  it("generates valid configs for all 7 targets in http mode with url and port substitution", () => {
    for (const target of MCP_CLIENT_TARGETS) {
      const result = generateMcpClientConfig({
        target,
        transport: "http",
        port: 4921,
        serverName: "stickman-remote"
      });

      expect(result.target).toBe(target);
      expect(result.transport).toBe("http");
      expect(result.content).toContain("4921");

      if (jsonTargets.includes(target)) {
        expect(result.format).toBe("json");
        const parsed = JSON.parse(result.content) as Record<string, Record<string, Record<string, unknown>>>;
        const containerKey = target === "vscode" ? "servers" : "mcpServers";
        const entry = parsed[containerKey]!["stickman-remote"]!;
        const urlField = target === "windsurf" ? "serverUrl" : "url";
        expect(entry[urlField]).toBe("http://127.0.0.1:4921/mcp");
        expect(entry.headers).toBeUndefined();
        if (target === "vscode" || target === "copilot-cli") {
          expect(entry.type).toBe("http");
        }
      } else if (target === "http-client") {
        expect(result.format).toBe("shell");
        expect(result.content).toContain("@modelcontextprotocol/sdk/client/streamableHttp.js");
        expect(result.content).toContain("StreamableHTTPClientTransport");
        expect(result.content).toContain("http://127.0.0.1:4921/mcp");
        expect(result.content).toContain("http://127.0.0.1:4921/health");
        expect(result.content).toContain("curl");
        expect(result.content).toContain('"method":"initialize"');
      } else if (target === "docker") {
        expect(result.format).toBe("dockerfile");
        expect(result.content).toContain("EXPOSE 4921");
        expect(result.content).toContain(`"--http", "--host", "0.0.0.0", "--port", "4921"`);
        expect(result.content).toContain("docker run --rm -p 4921:4921");
      }
    }
  });

  it("wires Bearer Authorization headers across all HTTP targets when authTokenEnv is set", () => {
    for (const target of MCP_CLIENT_TARGETS) {
      const result = generateMcpClientConfig({
        target,
        transport: "http",
        url: "https://mcp.example.com:8443/mcp",
        authTokenEnv: "STICKMAN_MCP_TOKEN"
      });

      if (result.format === "json") {
        const parsed = JSON.parse(result.content) as Record<string, Record<string, Record<string, unknown>>>;
        const containerKey = target === "vscode" ? "servers" : "mcpServers";
        const entry = parsed[containerKey]!["stickman"]!;
        const urlField = target === "windsurf" ? "serverUrl" : "url";
        expect(entry[urlField]).toBe("https://mcp.example.com:8443/mcp");
        const headers = entry.headers as Record<string, string>;
        expect(headers.Authorization).toContain("Bearer ");
        expect(headers.Authorization).toContain("STICKMAN_MCP_TOKEN");
      } else if (target === "http-client") {
        expect(result.content).toContain("https://mcp.example.com:8443/mcp");
        expect(result.content).toContain("https://mcp.example.com:8443/health");
        expect(result.content).toContain("process.env.STICKMAN_MCP_TOKEN");
        expect(result.content).toContain("Authorization: Bearer ${STICKMAN_MCP_TOKEN}");
      } else if (target === "docker") {
        expect(result.content).toContain("EXPOSE 8443");
        expect(result.content).toContain('ENV STICKMAN_MCP_TOKEN=""');
        expect(result.content).toContain('"--auth-token-env", "STICKMAN_MCP_TOKEN"');
        expect(result.content).toContain("--auth-token-env STICKMAN_MCP_TOKEN");
        expect(result.content).toContain("-e STICKMAN_MCP_TOKEN");
        expect(result.instructions.join(" ")).toContain("--auth-token-env STICKMAN_MCP_TOKEN");
        expect(result.notes.join(" ")).toContain("Authorization: Bearer");
      }
    }
  });

  it("supports custom command overrides and defaults docker/http-client to http on default port 3847", () => {
    const dockerDefault = generateMcpClientConfig({ target: "docker" });
    expect(dockerDefault.transport).toBe("http");
    expect(dockerDefault.content).toContain(`--port", "${DEFAULT_HTTP_PORT}"`);
    expect(dockerDefault.content).toContain(`--http --host 0.0.0.0 --port ${DEFAULT_HTTP_PORT}`);

    const httpClientDefault = generateMcpClientConfig({ target: "http-client" });
    expect(httpClientDefault.transport).toBe("http");
    expect(httpClientDefault.content).toContain(`http://127.0.0.1:${DEFAULT_HTTP_PORT}/mcp`);

    const nodeStdio = generateMcpClientConfig({
      target: "vscode",
      transport: "stdio",
      command: "node",
      rootDir: "/var/stickman"
    });
    const parsedNode = JSON.parse(nodeStdio.content) as {
      servers: { stickman: { command: string; args: string[] } };
    };
    expect(parsedNode.servers.stickman.command).toBe("node");
    expect(parsedNode.servers.stickman.args).toEqual(["./dist/mcp.js", "--root", "/var/stickman"]);

    const binStdio = generateMcpClientConfig({
      target: "cursor",
      transport: "stdio",
      command: MCP_BIN_NAME,
      rootDir: "/var/stickman"
    });
    const parsedBin = JSON.parse(binStdio.content) as {
      mcpServers: { stickman: { command: string; args: string[] } };
    };
    expect(parsedBin.mcpServers.stickman.command).toBe(MCP_BIN_NAME);
    expect(parsedBin.mcpServers.stickman.args).toEqual(["--root", "/var/stickman"]);
  });

  it("rejects invalid target, transport, port, and authTokenEnv inputs", () => {
    expect(() =>
      generateMcpClientConfig({ target: "invalid" as McpClientTarget })
    ).toThrow(TypeError);
    expect(() =>
      generateMcpClientConfig({ target: "cursor", transport: "sse" as "http" })
    ).toThrow(TypeError);
    expect(() =>
      generateMcpClientConfig({ target: "cursor", transport: "http", port: 70000 })
    ).toThrow(RangeError);
    expect(() =>
      generateMcpClientConfig({ target: "cursor", transport: "http", authTokenEnv: "BAD TOKEN;rm" })
    ).toThrow(TypeError);
  });
});

describe("Framework Integration & Embed Generator (generateFrameworkEmbed)", () => {
  const customSpec = JSON.stringify({
    version: "2.0",
    canvas: { width: 800, height: 450, fps: 30 },
    actors: [{ id: "narrator", start: { anchor: "center" }, timeline: [{ action: "wave", durationMs: 1200 }] }]
  });

  it("exposes all 8 framework targets and type guard", () => {
    expect(FRAMEWORK_TARGETS).toEqual([
      "react",
      "vue",
      "svelte",
      "nextjs",
      "vanilla",
      "web-component",
      "lottie-react",
      "css-sprite"
    ]);
    for (const fw of FRAMEWORK_TARGETS) {
      expect(isFrameworkTarget(fw)).toBe(true);
    }
    expect(isFrameworkTarget("angular")).toBe(false);
  });

  it("generates idiomatic snippets for all 8 frameworks using real package/element names", () => {
    const expectations: Record<FrameworkTarget, { lang: string; tokens: string[] }> = {
      react: {
        lang: "tsx",
        tokens: [BROWSER_PACKAGE_ENTRY, "registerStickmanPlayerElement", "<stickman-player", "export function HeroWalk"]
      },
      vue: {
        lang: "vue",
        tokens: ["<script setup lang=\"ts\">", BROWSER_PACKAGE_ENTRY, "registerStickmanPlayerElement", "<stickman-player"]
      },
      svelte: {
        lang: "svelte",
        tokens: ["<script lang=\"ts\">", "onMount", BROWSER_PACKAGE_ENTRY, "<stickman-player"]
      },
      nextjs: {
        lang: "tsx",
        tokens: ['"use client";', `import("${BROWSER_PACKAGE_ENTRY}")`, "<stickman-player", "export default function HeroWalk"]
      },
      vanilla: {
        lang: "ts",
        tokens: [PACKAGE_NAME, BROWSER_PACKAGE_ENTRY, "mountBrowserAnimation", "approved: true", "export function mountHeroWalk"]
      },
      "web-component": {
        lang: "html",
        tokens: ["<stickman-player", BROWSER_PACKAGE_ENTRY, "registerStickmanPlayerElement", 'id="hero-walk-player"']
      },
      "lottie-react": {
        lang: "tsx",
        tokens: ['from "lottie-react"', "<Lottie", "export function HeroWalkLottie"]
      },
      "css-sprite": {
        lang: "html",
        tokens: ["@keyframes hero-walk-play", "hero-walk-sprite.svg", "steps(var(--frames))", "prefers-reduced-motion"]
      }
    };

    for (const framework of FRAMEWORK_TARGETS) {
      const embed = generateFrameworkEmbed({
        framework,
        animationName: "hero-walk",
        width: 800,
        height: 450,
        autoplay: true,
        loop: true,
        interactive: true,
        specJson: customSpec
      });

      expect(embed.framework).toBe(framework);
      expect(embed.language).toBe(expectations[framework].lang);
      expect(embed.filenameHint.length).toBeGreaterThan(0);
      expect(embed.installHint.length).toBeGreaterThan(0);
      expect(embed.notes.length).toBeGreaterThan(0);
      expect(embed.code).toContain("800");
      expect(embed.code).toContain("450");

      for (const token of expectations[framework].tokens) {
        expect(embed.code).toContain(token);
      }
    }
  });

  it("respects autoplay=false, loop=false, and interactive=false options", () => {
    const reactStatic = generateFrameworkEmbed({
      framework: "react",
      animationName: "DemoClip",
      autoplay: false,
      loop: false,
      interactive: false
    });
    expect(reactStatic.code).not.toContain("el.play();");
    expect(reactStatic.code).not.toContain("tickLoop");
    const reactElementTag = reactStatic.code.match(/<stickman-player[\s\S]*?\/>/)?.[0] ?? "";
    expect(reactElementTag).toContain("<stickman-player");
    expect(reactElementTag).not.toContain("controls");
    expect(reactElementTag).not.toContain("autoplay");

    const lottieStatic = generateFrameworkEmbed({
      framework: "lottie-react",
      animationName: "DemoClip",
      autoplay: false,
      loop: false,
      interactive: false
    });
    expect(lottieStatic.code).toContain("autoplay={false}");
    expect(lottieStatic.code).toContain("loop={false}");
    expect(lottieStatic.code).toContain('import animationData from "./demo-clip.lottie.json"');
    expect(lottieStatic.code).not.toContain("<button");

    const spriteStatic = generateFrameworkEmbed({
      framework: "css-sprite",
      animationName: "DemoClip",
      autoplay: false,
      loop: false,
      interactive: false
    });
    expect(spriteStatic.code).toContain("animation-play-state: paused;");
    expect(spriteStatic.code).toContain("steps(calc(var(--frames) - 1), end) 1 forwards;");
    expect(spriteStatic.code).toContain("calc(-640px * (var(--frames) - 1)) 0;");
    expect(spriteStatic.code).not.toContain('type="checkbox"');
  });

  it("emits a canonical v2 default spec that passes real compileAnimation", () => {
    const vanilla = generateFrameworkEmbed({ framework: "vanilla" });
    const match = vanilla.code.match(/const spec = (\{[\s\S]*?\n\});/);
    expect(match).not.toBeNull();
    const parsed = JSON.parse(match![1]!) as Record<string, unknown>;
    expect(parsed.version).toBe("stickman.animation/v2");

    const compiled = compileAnimation(parsed);
    expect(compiled.valid).toBe(true);
    expect(compiled.diagnostics).toEqual([]);
    expect(compiled.program).toBeDefined();
  });

  it("uses end-frame hold for non-looping css-sprite and full-strip wrap for looping css-sprite", () => {
    const nonLooping = generateFrameworkEmbed({
      framework: "css-sprite",
      animationName: "OneShot",
      width: 400,
      height: 225,
      loop: false
    });
    expect(nonLooping.code).toContain("steps(calc(var(--frames) - 1), end) 1 forwards;");
    expect(nonLooping.code).toContain("to { background-position: calc(-400px * (var(--frames) - 1)) 0; }");
    expect(nonLooping.code).not.toContain("calc(-400px * var(--frames)) 0;");

    const looping = generateFrameworkEmbed({
      framework: "css-sprite",
      animationName: "LoopingWalk",
      width: 400,
      height: 225,
      loop: true
    });
    expect(looping.code).toContain("steps(var(--frames)) infinite forwards;");
    expect(looping.code).toContain("to { background-position: calc(-400px * var(--frames)) 0; }");
  });

  it("pauses safely instead of calling .dispose() in react and nextjs useEffect cleanups", () => {
    for (const loop of [true, false]) {
      const reactEmbed = generateFrameworkEmbed({
        framework: "react",
        animationName: "StrictModeDemo",
        loop
      });
      const reactCleanup = reactEmbed.code.match(/return \(\) => \{[\s\S]*?\};/)?.[0] ?? "";
      expect(reactCleanup).not.toBe("");
      expect(reactEmbed.code).not.toContain(".dispose(");
      expect(reactCleanup).toContain('el.removeEventListener("stickman:marker", handleMarker);');
      expect(reactCleanup).toContain("el.pause?.();");
      if (loop) {
        expect(reactCleanup).toContain("window.cancelAnimationFrame(rafId);");
      } else {
        expect(reactCleanup).not.toContain("cancelAnimationFrame");
      }

      const nextEmbed = generateFrameworkEmbed({
        framework: "nextjs",
        animationName: "StrictModeDemo",
        loop
      });
      const nextCleanup = nextEmbed.code.match(/return \(\) => \{[\s\S]*?\};/)?.[0] ?? "";
      expect(nextCleanup).not.toBe("");
      expect(nextEmbed.code).not.toContain(".dispose(");
      expect(nextCleanup).toContain("disposed = true;");
      expect(nextCleanup).toContain("playerRef.current?.pause?.();");
      if (loop) {
        expect(nextCleanup).toContain("window.cancelAnimationFrame(rafId);");
      } else {
        expect(nextCleanup).not.toContain("cancelAnimationFrame");
      }
    }
  });

  it("rejects unsupported frameworks, invalid specJson, and non-positive dimensions", () => {
    expect(() =>
      generateFrameworkEmbed({ framework: "ember" as FrameworkTarget })
    ).toThrow(TypeError);
    expect(() =>
      generateFrameworkEmbed({ framework: "react", specJson: "{not-json" })
    ).toThrow(TypeError);
    expect(() =>
      generateFrameworkEmbed({ framework: "react", width: 0 })
    ).toThrow(RangeError);
    expect(() =>
      generateFrameworkEmbed({ framework: "vue", height: -100 })
    ).toThrow(RangeError);
  });
});

describe("Environment Doctor (runDoctor & formatDoctorReport)", () => {
  it("returns a well-structured DoctorReport with capabilities and checks", async () => {
    const report = await runDoctor({ rootDir: process.cwd() });

    expect(report.ok).toBe(true);
    expect(report.nodeVersion).toBe(process.version);
    expect(report.platform).toBe(`${process.platform}-${process.arch}`);
    expect(report.checks.length).toBeGreaterThanOrEqual(7);

    const checkById = new Map(report.checks.map((c) => [c.id, c]));
    expect(checkById.get("node-version")?.status).toBe("ok");
    expect(checkById.get("dist-build")).toBeDefined();
    expect(checkById.get("resvg")).toBeDefined();
    expect(checkById.get("ffmpeg")).toBeDefined();
    expect(checkById.get("mcp-stdio")?.status).toBe("ok");
    expect(checkById.get("mcp-http")?.status).toBe("ok");
    expect(checkById.get("root-dir")?.status).toBe("ok");

    // Zero-dep formats and MCP transports are always enabled in this repo environment
    expect(report.capabilities.svg).toBe(true);
    expect(report.capabilities.html).toBe(true);
    expect(report.capabilities.lottie).toBe(true);
    expect(report.capabilities.spriteSheet).toBe(true);
    expect(report.capabilities.motionJson).toBe(true);
    expect(report.capabilities.mcpStdio).toBe(true);
    expect(report.capabilities.mcpHttp).toBe(true);

    const expectedGifVideo =
      checkById.get("resvg")?.status === "ok" && checkById.get("ffmpeg")?.status === "ok";
    expect(report.capabilities.gifVideo).toBe(expectedGifVideo);
  });

  it("handles missing rootDir cleanly (warn) and file path as rootDir (error)", async () => {
    const missingDirReport = await runDoctor({
      rootDir: resolve(process.cwd(), "__nonexistent_stickman_doctor_root__")
    });
    const missingCheck = missingDirReport.checks.find((c) => c.id === "root-dir");
    expect(missingCheck?.status).toBe("warn");
    expect(missingCheck?.remediation).toBeTruthy();
    expect(missingDirReport.ok).toBe(true);

    const filePathReport = await runDoctor({
      rootDir: resolve(process.cwd(), "package.json")
    });
    const fileCheck = filePathReport.checks.find((c) => c.id === "root-dir");
    expect(fileCheck?.status).toBe("error");
    expect(fileCheck?.remediation).toBeTruthy();
    expect(filePathReport.ok).toBe(false);
  });

  it("formats DoctorReport into readable CLI output including remediations and capabilities", () => {
    const sampleReport: DoctorReport = {
      ok: true,
      nodeVersion: "v22.12.0",
      platform: "darwin-arm64",
      checks: [
        {
          id: "node-version",
          label: "Node.js runtime",
          status: "ok",
          detail: "Node.js v22.12.0 meets >= 20 requirement."
        },
        {
          id: "ffmpeg",
          label: "Optional video encoder (FFmpeg)",
          status: "warn",
          detail: "FFmpeg not found.",
          remediation: "Install ffmpeg-static or add ffmpeg to PATH."
        }
      ],
      capabilities: {
        svg: true,
        html: true,
        lottie: true,
        spriteSheet: true,
        motionJson: true,
        gifVideo: false,
        mcpStdio: true,
        mcpHttp: true
      }
    };

    const formatted = formatDoctorReport(sampleReport);
    expect(formatted).toContain("Stickman MCP Doctor — READY");
    expect(formatted).toContain("Node v22.12.0 (darwin-arm64)");
    expect(formatted).toContain("[OK]   Node.js runtime");
    expect(formatted).toContain("[WARN] Optional video encoder (FFmpeg)");
    expect(formatted).toContain("Fix: Install ffmpeg-static or add ffmpeg to PATH.");
    expect(formatted).toContain("SVG: yes");
    expect(formatted).toContain("GIF/MP4/WebM: no");
    expect(formatted).toContain("MCP HTTP: yes");
  });
});
