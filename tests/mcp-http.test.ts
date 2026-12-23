import { randomUUID } from "node:crypto";
import { mkdir, readFile, rm, symlink } from "node:fs/promises";
import { request as httpRequest } from "node:http";
import { resolve } from "node:path";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import { Server as McpServer } from "@modelcontextprotocol/sdk/server/index.js";
import { StreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/streamableHttp.js";
import { afterEach, describe, expect, it, vi } from "vitest";
import { startMcpHttpServer, type StartedMcpHttpServer } from "../src/index.js";

const scratchDirs: string[] = [];
const activeClosers: Array<() => Promise<void>> = [];

afterEach(async () => {
  vi.restoreAllMocks();
  for (const close of activeClosers.splice(0).reverse()) {
    await close().catch(() => undefined);
  }
  for (const dir of scratchDirs.splice(0)) {
    await rm(dir, { recursive: true, force: true });
  }
});

async function makeScratchDir(prefix = "mcp-http-test"): Promise<string> {
  const dir = resolve(process.cwd(), `.${prefix}-${randomUUID()}`);
  await mkdir(dir, { recursive: true });
  scratchDirs.push(dir);
  return dir;
}

const sampleV2Scene = {
  version: "stickman.animation/v2",
  canvas: { width: 640, height: 360, fps: 15 },
  durationMs: 1200,
  actors: [
    {
      id: "presenter",
      x: 320,
      groundY: 295,
      scale: 1,
      facing: "right",
      color: "#1e293b",
      accessory: "tie",
      actions: [
        { action: "wave", startMs: 0, durationMs: 600 },
        { action: "thumbs-up", startMs: 600, durationMs: 600 }
      ]
    }
  ]
};

describe("Streamable HTTP MCP server", () => {
  it("serves GET /health and runs full stateful MCP workflow over StreamableHTTPClientTransport", async () => {
    const outputRoot = await makeScratchDir("mcp-http-root");
    const started: StartedMcpHttpServer = await startMcpHttpServer({
      outputRoot,
      host: "127.0.0.1",
      port: 0
    });
    activeClosers.push(() => started.close());

    expect(started.port).toBeGreaterThan(0);
    expect(started.stateless).toBe(false);

    // 1. Health endpoint
    const healthRes = await fetch(started.healthUrl);
    expect(healthRes.status).toBe(200);
    const healthJson = (await healthRes.json()) as Record<string, unknown>;
    expect(healthJson).toEqual({
      ok: true,
      name: "stickman-mcp",
      version: "0.5.2",
      transport: "streamable-http",
      mode: "stateful",
      endpoint: "/mcp",
      activeSessions: 0,
      capabilities: {
        tools: true,
        resources: true,
        prompts: true
      }
    });

    // 2. Real MCP SDK Client + StreamableHTTPClientTransport (stateful)
    const client = new Client({ name: "stickman-http-test", version: "1.0.0" });
    const transport = new StreamableHTTPClientTransport(new URL(started.url));
    activeClosers.push(async () => {
      await client.close();
    });
    await client.connect(transport);

    expect(transport.sessionId).toBeTruthy();
    expect(started.getActiveSessionCount()).toBe(1);
    expect(client.getServerVersion()).toEqual({ name: "stickman-mcp", version: "0.5.2" });

    // 3. listTools, listResources, listPrompts
    const [toolsRes, resourcesRes, promptsRes] = await Promise.all([
      client.listTools(),
      client.listResources(),
      client.listPrompts()
    ]);
    const toolNames = toolsRes.tools.map((t) => t.name);
    expect(toolNames).toContain("stickman_enhance");
    expect(toolNames).toContain("stickman_connect");
    expect(toolNames).toContain("stickman_doctor");
    expect(toolNames).toContain("stickman_export");
    expect(resourcesRes.resources.map((r) => r.uri)).toContain("stickman://guides/v04-living-motion");
    expect(promptsRes.prompts.map((p) => p.name)).toContain("create-living-animation");

    // 4. Call stickman_enhance
    const enhanceCall = await client.callTool({
      name: "stickman_enhance",
      arguments: {
        spec: sampleV2Scene,
        livingMotion: "expressive",
        transitionMode: "contact-matched",
        motionAccents: true
      }
    });
    expect(enhanceCall.isError).not.toBe(true);
    const enhancePayload = (enhanceCall.structuredContent as {
      result: {
        valid: boolean;
        spec: Record<string, unknown>;
        changes: string[];
        beforeScore: number;
        afterScore: number;
        beforeIssueCount: number;
        afterIssueCount: number;
        summary: string;
      };
    }).result;
    expect(enhancePayload.valid).toBe(true);
    expect(enhancePayload.spec.livingMotion).toBe("expressive");
    expect(enhancePayload.spec.transitionMode).toBe("contact-matched");
    expect(enhancePayload.spec.motionAccents).toBe(true);
    expect(enhancePayload.changes.length).toBeGreaterThanOrEqual(3);
    expect(typeof enhancePayload.beforeScore).toBe("number");
    expect(typeof enhancePayload.afterScore).toBe("number");
    expect(enhancePayload.summary).toContain("Enhanced animation");

    // 5. Call stickman_connect
    const connectCall = await client.callTool({
      name: "stickman_connect",
      arguments: {
        kind: "mcp-client",
        target: "vscode",
        transport: "http",
        url: started.url
      }
    });
    expect(connectCall.isError).not.toBe(true);
    const connectPayload = (connectCall.structuredContent as {
      result: { kind: string; target: string; transport: string; content: string; instructions: string[] };
    }).result;
    expect(connectPayload.kind).toBe("mcp-client");
    expect(connectPayload.target).toBe("vscode");
    expect(connectPayload.transport).toBe("http");
    expect(connectPayload.content).toContain(started.url);
    expect(connectPayload.instructions.length).toBeGreaterThan(0);

    // 6. Call stickman_doctor
    const doctorCall = await client.callTool({
      name: "stickman_doctor",
      arguments: {}
    });
    expect(doctorCall.isError).not.toBe(true);
    const doctorPayload = (doctorCall.structuredContent as {
      result: { ok: boolean; capabilities: Record<string, boolean> };
    }).result;
    expect(doctorPayload.ok).toBe(true);
    expect(doctorPayload.capabilities.lottie).toBe(true);
    expect(doctorPayload.capabilities.spriteSheet).toBe(true);
    expect(doctorPayload.capabilities.motionJson).toBe(true);
    expect(doctorPayload.capabilities.mcpHttp).toBe(true);

    // 7. Call stickman_export with format: "lottie"
    const exportCall = await client.callTool({
      name: "stickman_export",
      arguments: {
        animation: enhancePayload.spec,
        path: "http-wave.lottie.json",
        format: "lottie",
        name: "HTTP Wave"
      }
    });
    expect(exportCall.isError).not.toBe(true);
    const exportPayload = (exportCall.structuredContent as {
      result: { format: string; path: string; bytes: number; metadata?: { schemaVersion?: string; frameCount?: number } };
    }).result;
    expect(exportPayload.format).toBe("lottie");
    expect(exportPayload.path).toBe("http-wave.lottie.json");
    expect(exportPayload.bytes).toBeGreaterThan(200);
    expect(exportPayload.metadata?.schemaVersion).toBe("5.7.1");
    expect((exportPayload.metadata?.frameCount ?? 0)).toBeGreaterThan(0);

    const diskLottie = JSON.parse(await readFile(resolve(outputRoot, "http-wave.lottie.json"), "utf8")) as {
      v: string;
      nm: string;
      layers: unknown[];
    };
    expect(diskLottie.v).toBe("5.7.1");
    expect(diskLottie.nm).toBe("HTTP Wave");
    expect(diskLottie.layers.length).toBeGreaterThan(0);

    // 8. Terminate session via DELETE cleans up activeSessions
    await transport.terminateSession();
    expect(started.getActiveSessionCount()).toBe(0);
  });

  it("supports stateless mode with a real StreamableHTTPClientTransport client", async () => {
    const outputRoot = await makeScratchDir("mcp-http-stateless");
    const started = await startMcpHttpServer({
      outputRoot,
      host: "127.0.0.1",
      port: 0,
      stateless: true
    });
    activeClosers.push(() => started.close());

    const healthJson = (await (await fetch(started.healthUrl)).json()) as { mode: string };
    expect(healthJson.mode).toBe("stateless");

    const client = new Client({ name: "stickman-stateless-client", version: "1.0.0" });
    const transport = new StreamableHTTPClientTransport(new URL(started.url));
    activeClosers.push(async () => {
      await client.close();
    });
    await client.connect(transport);
    expect(transport.sessionId).toBeUndefined();

    const listed = await client.listTools();
    expect(listed.tools.map((t) => t.name)).toContain("stickman_doctor");

    const doctorRes = await client.callTool({ name: "stickman_doctor", arguments: {} });
    expect(doctorRes.isError).not.toBe(true);
    expect((doctorRes.structuredContent as { result: { capabilities: { lottie: boolean } } }).result.capabilities.lottie).toBe(true);
    expect(started.getActiveSessionCount()).toBe(0);
  });

  it("enforces Bearer auth on /mcp while keeping /health open for liveness probes", async () => {
    const outputRoot = await makeScratchDir("mcp-http-auth");
    const secretToken = "stickman-test-secret-token-2026";
    const started = await startMcpHttpServer({
      outputRoot,
      host: "127.0.0.1",
      port: 0,
      authToken: secretToken
    });
    activeClosers.push(() => started.close());

    // /health stays accessible without token
    const healthRes = await fetch(started.healthUrl);
    expect(healthRes.status).toBe(200);

    const initBody = JSON.stringify({
      jsonrpc: "2.0",
      id: 1,
      method: "initialize",
      params: {
        protocolVersion: "2025-03-26",
        capabilities: {},
        clientInfo: { name: "auth-check", version: "1.0.0" }
      }
    });

    // Missing Authorization header -> 401
    const unauthRes = await fetch(started.url, {
      method: "POST",
      headers: { "Content-Type": "application/json", Accept: "application/json, text/event-stream" },
      body: initBody
    });
    expect(unauthRes.status).toBe(401);

    // Wrong token -> 401
    const wrongRes = await fetch(started.url, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Accept: "application/json, text/event-stream",
        Authorization: "Bearer wrong-token-value"
      },
      body: initBody
    });
    expect(wrongRes.status).toBe(401);

    // Valid Bearer token -> connects cleanly via real MCP client
    const client = new Client({ name: "stickman-authed-client", version: "1.0.0" });
    const transport = new StreamableHTTPClientTransport(new URL(started.url), {
      requestInit: {
        headers: {
          Authorization: `Bearer ${secretToken}`
        }
      }
    });
    activeClosers.push(async () => {
      await client.close();
    });
    await client.connect(transport);
    const doctorRes = await client.callTool({ name: "stickman_doctor", arguments: {} });
    expect(doctorRes.isError).not.toBe(true);
  });

  it("handles CORS preflight OPTIONS /mcp with 204 and exposes Mcp-Session-Id", async () => {
    const outputRoot = await makeScratchDir("mcp-http-cors");
    const started = await startMcpHttpServer({
      outputRoot,
      host: "127.0.0.1",
      port: 0,
      corsOrigin: "https://studio.example.test"
    });
    activeClosers.push(() => started.close());

    const preflight = await fetch(started.url, {
      method: "OPTIONS",
      headers: {
        Origin: "https://studio.example.test",
        "Access-Control-Request-Method": "POST",
        "Access-Control-Request-Headers": "Content-Type, Mcp-Session-Id, Authorization"
      }
    });
    expect(preflight.status).toBe(204);
    expect(preflight.headers.get("access-control-allow-origin")).toBe("https://studio.example.test");
    expect(preflight.headers.get("access-control-expose-headers")).toContain("Mcp-Session-Id");
    expect(preflight.headers.get("access-control-allow-methods")).toContain("POST");
    expect(preflight.headers.get("access-control-allow-headers")).toContain("Mcp-Session-Id");
  });

  it("enforces request body size limits with 413 Payload Too Large", async () => {
    const outputRoot = await makeScratchDir("mcp-http-limit");
    const started = await startMcpHttpServer({
      outputRoot,
      host: "127.0.0.1",
      port: 0,
      maxBodyBytes: 2048
    });
    activeClosers.push(() => started.close());

    const oversizedBody = JSON.stringify({ jsonrpc: "2.0", id: 1, method: "ping", params: { pad: "x".repeat(4096) } });
    const res = await fetch(started.url, {
      method: "POST",
      headers: { "Content-Type": "application/json", Accept: "application/json, text/event-stream" },
      body: oversizedBody
    });
    expect(res.status).toBe(413);
  });

  it("enforces multi-root workspace confinement: allows secondary allowedRoots and blocks traversal & symlink escapes", async () => {
    const primaryRoot = await makeScratchDir("mcp-http-primary");
    const secondaryRoot = await makeScratchDir("mcp-http-secondary");
    const outsideDir = await makeScratchDir("mcp-http-outside");
    await symlink(outsideDir, resolve(secondaryRoot, "escape-link"), "junction");

    const started = await startMcpHttpServer({
      outputRoot: primaryRoot,
      allowedRoots: [secondaryRoot],
      host: "127.0.0.1",
      port: 0
    });
    activeClosers.push(() => started.close());

    const client = new Client({ name: "stickman-multiroot-client", version: "1.0.0" });
    const transport = new StreamableHTTPClientTransport(new URL(started.url));
    activeClosers.push(async () => {
      await client.close();
    });
    await client.connect(transport);

    // 1. Relative path defaults to primary outputRoot
    const relExport = await client.callTool({
      name: "stickman_export",
      arguments: {
        animation: sampleV2Scene,
        path: "primary.motion.json",
        format: "motion-json"
      }
    });
    expect(relExport.isError).not.toBe(true);
    const primaryContent = await readFile(resolve(primaryRoot, "primary.motion.json"), "utf8");
    expect(JSON.parse(primaryContent)).toMatchObject({ schemaVersion: "stickman.motion/1.0" });

    // 2. Absolute path inside secondary allowedRoot succeeds
    const secTarget = resolve(secondaryRoot, "nested", "secondary.lottie.json");
    const secExport = await client.callTool({
      name: "stickman_export",
      arguments: {
        animation: sampleV2Scene,
        path: secTarget,
        format: "lottie"
      }
    });
    expect(secExport.isError).not.toBe(true);
    const secContent = await readFile(secTarget, "utf8");
    expect(JSON.parse(secContent)).toMatchObject({ v: "5.7.1" });

    // 3. Relative path traversal rejected
    const relEscape = await client.callTool({
      name: "stickman_export",
      arguments: {
        animation: sampleV2Scene,
        path: "../escaped.lottie.json",
        format: "lottie"
      }
    });
    expect(relEscape.isError).toBe(true);

    // 4. Absolute path outside all allowed roots rejected
    const absEscape = await client.callTool({
      name: "stickman_export",
      arguments: {
        animation: sampleV2Scene,
        path: resolve(outsideDir, "forbidden.lottie.json"),
        format: "lottie"
      }
    });
    expect(absEscape.isError).toBe(true);

    // 5. Symlink escape inside secondary allowedRoot rejected
    const symEscape = await client.callTool({
      name: "stickman_export",
      arguments: {
        animation: sampleV2Scene,
        path: resolve(secondaryRoot, "escape-link", "via-symlink.lottie.json"),
        format: "lottie"
      }
    });
    expect(symEscape.isError).toBe(true);
  });

  it("closes transport and McpServer without leaking on rejected initialize requests (406)", async () => {
    const outputRoot = await makeScratchDir("mcp-http-init-leak");
    const started = await startMcpHttpServer({
      outputRoot,
      host: "127.0.0.1",
      port: 0,
      maxSessions: 1
    });
    activeClosers.push(() => started.close());

    const transportCloseSpy = vi.spyOn(StreamableHTTPServerTransport.prototype, "close");
    const serverCloseSpy = vi.spyOn(McpServer.prototype, "close");

    const initBody = JSON.stringify({
      jsonrpc: "2.0",
      id: 1,
      method: "initialize",
      params: {
        protocolVersion: "2025-03-26",
        capabilities: {},
        clientInfo: { name: "bad-accept-client", version: "1.0.0" }
      }
    });

    // Missing text/event-stream in Accept header triggers 406 from StreamableHTTPServerTransport
    for (let i = 0; i < 3; i++) {
      const res = await fetch(started.url, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Accept: "application/json"
        },
        body: initBody
      });
      expect(res.status).toBe(406);
      expect(started.getActiveSessionCount()).toBe(0);
    }

    expect(transportCloseSpy).toHaveBeenCalledTimes(3);
    expect(serverCloseSpy).toHaveBeenCalledTimes(3);

    const healthJson = (await (await fetch(started.healthUrl)).json()) as { activeSessions: number };
    expect(healthJson.activeSessions).toBe(0);

    // Server still accepts a legitimate client session cleanly (maxSessions: 1 not exhausted)
    const client = new Client({ name: "valid-after-406", version: "1.0.0" });
    const transport = new StreamableHTTPClientTransport(new URL(started.url));
    activeClosers.push(async () => {
      await client.close();
    });
    await client.connect(transport);
    expect(started.getActiveSessionCount()).toBe(1);
    await transport.terminateSession();
    expect(started.getActiveSessionCount()).toBe(0);
  });

  it("protects loopback server against DNS rebinding (Host/Origin) and enforces strict CORS preflight matching", async () => {
    const outputRoot = await makeScratchDir("mcp-http-dns-cors");
    const started = await startMcpHttpServer({
      outputRoot,
      host: "127.0.0.1",
      port: 0,
      corsOrigin: "https://studio.example.test"
    });
    activeClosers.push(() => started.close());

    const rawSend = (options: {
      method: string;
      path: string;
      headers: Record<string, string>;
      body?: string;
    }): Promise<{ status: number; headers: Record<string, string | string[] | undefined>; body: string }> =>
      new Promise((resolveReq, rejectReq) => {
        const req = httpRequest(
          {
            hostname: "127.0.0.1",
            port: started.port,
            method: options.method,
            path: options.path,
            headers: options.headers
          },
          (res) => {
            const chunks: Buffer[] = [];
            res.on("data", (chunk: Buffer) => chunks.push(chunk));
            res.on("end", () => {
              resolveReq({
                status: res.statusCode ?? 0,
                headers: res.headers,
                body: Buffer.concat(chunks).toString("utf8")
              });
            });
          }
        );
        req.on("error", rejectReq);
        if (options.body) req.write(options.body);
        req.end();
      });

    // 1. Non-loopback Host header rejected with 403 forbidden_host
    const evilHost = await rawSend({
      method: "GET",
      path: started.healthPath,
      headers: { Host: "evil.example.com" }
    });
    expect(evilHost.status).toBe(403);
    expect(JSON.parse(evilHost.body)).toMatchObject({ error: "forbidden_host" });

    const spoofedSubdomainHost = await rawSend({
      method: "POST",
      path: started.path,
      headers: {
        Host: "localhost.evil.com:3847",
        "Content-Type": "application/json"
      },
      body: "{}"
    });
    expect(spoofedSubdomainHost.status).toBe(403);
    expect(JSON.parse(spoofedSubdomainHost.body)).toMatchObject({ error: "forbidden_host" });

    // 2. Forbidden Origin on /mcp rejected with 403 forbidden_origin and no ACAO header
    const forbiddenOriginRes = await fetch(started.url, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Accept: "application/json, text/event-stream",
        Origin: "https://evil.example.test"
      },
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "ping" })
    });
    expect(forbiddenOriginRes.status).toBe(403);
    expect(await forbiddenOriginRes.json()).toMatchObject({ error: "forbidden_origin" });
    expect(forbiddenOriginRes.headers.get("access-control-allow-origin")).toBeNull();

    // 3. Loopback Origin on /mcp passes Origin guard (reaches MCP session check -> 400, not 403)
    const loopbackOriginRes = await fetch(started.url, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Accept: "application/json, text/event-stream",
        Origin: "http://localhost:5173"
      },
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "ping" })
    });
    expect(loopbackOriginRes.status).toBe(400);
    expect(loopbackOriginRes.headers.get("access-control-allow-origin")).toBeNull();

    // 4. Matching CORS preflight emits Access-Control-Allow-Origin
    const matchingPreflight = await fetch(started.url, {
      method: "OPTIONS",
      headers: {
        Origin: "https://studio.example.test",
        "Access-Control-Request-Method": "POST"
      }
    });
    expect(matchingPreflight.status).toBe(204);
    expect(matchingPreflight.headers.get("access-control-allow-origin")).toBe("https://studio.example.test");
    expect(matchingPreflight.headers.get("vary")).toBe("Origin");

    // 5. Non-matching CORS preflight omits Access-Control-Allow-Origin (never blindly echoes corsOrigin)
    const mismatchedPreflight = await fetch(started.url, {
      method: "OPTIONS",
      headers: {
        Origin: "https://untrusted.example.test",
        "Access-Control-Request-Method": "POST"
      }
    });
    expect(mismatchedPreflight.status).toBe(204);
    expect(mismatchedPreflight.headers.get("access-control-allow-origin")).toBeNull();
    expect(mismatchedPreflight.headers.get("vary")).toBe("Origin");

    // 6. Allowed corsOrigin passes Origin guard on /mcp and receives ACAO
    const allowedCorsPost = await fetch(started.url, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Accept: "application/json, text/event-stream",
        Origin: "https://studio.example.test"
      },
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "ping" })
    });
    expect(allowedCorsPost.status).toBe(400);
    expect(allowedCorsPost.headers.get("access-control-allow-origin")).toBe("https://studio.example.test");
  });
});
