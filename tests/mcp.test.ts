import { spawnSync } from "node:child_process";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import { CallToolResultSchema, ErrorCode } from "@modelcontextprotocol/sdk/types.js";
import { mkdtemp, readFile, readdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { resolve } from "node:path";
import { runInNewContext } from "node:vm";
import { afterEach, describe, expect, it } from "vitest";
import { choreographAnimation } from "../src/choreograph.js";
import { compileAnimation, sampleAnimation, validateAnimation } from "../src/compiler.js";
import { animationSchema, animationSchemaV2 } from "../src/contract-schema.js";
import { renderAnimatedSvg, renderHtml, renderSvgFrame } from "../src/render.js";
import type { AnimationSpec } from "../src/contract.js";
import { ADDON_TYPES } from "../src/props.js";
import { actionCatalog } from "../src/catalog.js";
import { getStory, storyCatalog } from "../src/stories.js";
import { filmCatalog, getFilm } from "../src/film-templates.js";

const connections: { client: Client; root: string }[] = [];
type ToolResponse = Awaited<ReturnType<Client["callTool"]>>;

afterEach(async () => {
  for (const { client, root } of connections.splice(0)) {
    try {
      await client.close();
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  }
});

async function connect() {
  const root = await mkdtemp(resolve(tmpdir(), "stickman-mcp-test-"));
  const transport = new StdioClientTransport({
    command: process.execPath,
    args: [resolve(process.cwd(), "dist", "mcp.js"), "--root", root],
    stderr: "pipe"
  });
  const stderr: string[] = [];
  const transportErrors: Error[] = [];
  transport.stderr?.on("data", (chunk: Buffer) => stderr.push(chunk.toString()));
  transport.onerror = (error) => transportErrors.push(error);
  const client = new Client({ name: "stickman-test-client", version: "1.0.0" });
  connections.push({ client, root });
  await client.connect(transport);
  const listed = await client.listTools();
  return { client, root, listed, stderr, transportErrors };
}

function text(response: ToolResponse): string {
  return CallToolResultSchema.parse(response).content.map((item) => "text" in item ? item.text : "").join("");
}

function expectResult(response: ToolResponse, expected: unknown): void {
  expect(response.isError).not.toBe(true);
  expect(JSON.parse(text(response))).toEqual(expected);
  expect(response.structuredContent).toEqual({ result: expected });
}

const scene = {
  version: "stickman.animation/v1",
  canvas: { width: 640, height: 360, fps: 24 },
  durationMs: 4000,
  actor: { x: 40, groundY: 210 },
  targets: { arrival: { x: 105, y: 210 } },
  prop: { id: "crate", x: 150, y: 160, width: 50, height: 50, toX: 250, handle: { x: 5, y: 8 } },
  actions: [
    { action: "walk", startMs: 0, durationMs: 1000, target: "arrival" },
    { action: "push", startMs: 1000, durationMs: 2600, target: "crate" }
  ]
} satisfies AnimationSpec;

describe("stdio MCP protocol", () => {
  it("negotiates v0.4.0 capabilities (tools, resources, prompts) and advertises twenty-one strict, annotated tools with output schemas", async () => {
    const { client, listed, stderr, transportErrors } = await connect();
    expect(client.getServerVersion()).toEqual({ name: "stickman-mcp", version: "0.5.3" });
    expect(client.getServerCapabilities()).toMatchObject({
      tools: {},
      resources: {},
      prompts: {}
    });
    expect(listed.tools.map((tool) => tool.name)).toEqual([
      "stickman_compose_film", "stickman_render_film", "stickman_list_film_assets", "stickman_author_motion", "stickman_preview_motion", "stickman_check_join",
      "stickman_discover", "stickman_describe", "stickman_schema", "stickman_validate",
      "stickman_compile", "stickman_choreograph", "stickman_storyboard", "stickman_preview", "stickman_export", "stickman_story",
      "stickman_movie", "stickman_critique",
      "stickman_enhance", "stickman_connect", "stickman_doctor"
    ]);
    for (const tool of listed.tools) {
      expect(tool.inputSchema.additionalProperties).toBe(false);
      expect(tool.outputSchema?.type).toBe("object");
      expect(tool.annotations).toMatchObject({
        readOnlyHint: !["stickman_export", "stickman_render_film", "stickman_author_motion", "stickman_preview_motion"].includes(tool.name),
        destructiveHint: false,
        idempotentHint: !["stickman_export", "stickman_render_film", "stickman_author_motion", "stickman_preview_motion"].includes(tool.name),
        openWorldHint: false
      });
    }
    expect(stderr).toEqual([]);
    expect(transportErrors).toEqual([]);
  });

  it("preserves text payloads and supplies validated structured results for animation tools", async () => {
    const { client, root, stderr, transportErrors } = await connect();
    const discovery = await client.callTool({ name: "stickman_discover" });
    const catalog: unknown = JSON.parse(text(discovery));
    expect(Array.isArray(catalog)).toBe(true);
    expectResult(discovery, catalog);
    const description = await client.callTool({ name: "stickman_describe", arguments: { id: "walk@1.0.0" } });
    const described: unknown = JSON.parse(text(description));
    expect(described).toMatchObject({ id: "walk@1.0.0", action: "walk" });
    expectResult(description, described);
    expectResult(await client.callTool({ name: "stickman_schema" }), animationSchema);
    expectResult(await client.callTool({ name: "stickman_validate", arguments: { animation: scene } }), validateAnimation(scene));

    const compiled = compileAnimation(scene);
    expect(compiled.valid).toBe(true);
    expectResult(await client.callTool({ name: "stickman_compile", arguments: { animation: scene } }), compiled);
    const program = compiled.program!;
    expectResult(await client.callTool({
      name: "stickman_preview",
      arguments: { animation: scene, format: "svg", timeMs: 1100, mode: "normal" }
    }), { format: "svg", content: renderSvgFrame(program, 1100) });
    const htmlResponse = await client.callTool({
      name: "stickman_preview",
      arguments: { animation: scene, format: "html" }
    });
    const htmlPayload: { format: string; content: string } = JSON.parse(text(htmlResponse));
    expectResult(htmlResponse, htmlPayload);
    expect(htmlPayload.format).toBe("html");
    expect(htmlPayload.content.split("<script>")[0]).toBe(renderHtml(program).split("<script>")[0]);
    const initialStage = /<div id="stage">([\s\S]+?)<\/div>/.exec(htmlPayload.content);
    expect(initialStage).not.toBeNull();
    expect(initialStage![1]).toBe(renderSvgFrame(program, 0));
    const embedded = /;const sample=([\s\S]+?);const svg=/.exec(htmlPayload.content);
    expect(embedded).not.toBeNull();
    const browserSample: unknown = runInNewContext(`(${embedded![1]})`);
    if (typeof browserSample !== "function") throw new Error("HTML preview must contain an executable sampler.");
    for (const timeMs of [0, 1000, 1520, 2300, 3132, 3340, 3600, 4000]) {
      for (const mode of ["normal", "reduced", "static"] as const) {
        expect(browserSample(program, timeMs, mode)).toEqual(sampleAnimation(program, timeMs, mode));
      }
    }
    for (const mode of ["reduced", "static"] as const) {
      expectResult(await client.callTool({
        name: "stickman_preview",
        arguments: { animation: scene, mode }
      }), { format: "svg", content: renderSvgFrame(program, 0, mode) });
    }
    const exported = await client.callTool({
      name: "stickman_export",
      arguments: { animation: scene, path: "motion.svg", format: "svg" }
    });
    const contents = await readFile(resolve(root, "motion.svg"), "utf8");
    expect(contents).toBe(renderAnimatedSvg(program));
    expectResult(exported, {
      format: "svg", path: "motion.svg", bytes: Buffer.byteLength(contents), warnings: [],
      estimatedWork: { frameCount: 96, pixelsPerFrame: 640 * 360, totalRasterPixels: 96 * 640 * 360 }
    });
    expect(stderr).toEqual([]);
    expect(transportErrors).toEqual([]);
  });

  it("discovers executable stories and previews them through the same MCP compiler", async () => {
    const { client, stderr } = await connect();
    expectResult(await client.callTool({ name: "stickman_story" }), [...storyCatalog(), ...filmCatalog()]);
    const film = getFilm("launch-film", { product: "Orbit" });
    expectResult(await client.callTool({ name: "stickman_story", arguments: { id: "launch-film", fields: { product: "Orbit" } } }), film);
    const misplaced = await client.callTool({ name: "stickman_story", arguments: { id: storyCatalog()[0].id, fields: { product: "Orbit" } } });
    expect(misplaced.isError).toBe(true);
    for (const { id } of storyCatalog()) {
      const story = getStory(id);
      expectResult(await client.callTool({ name: "stickman_story", arguments: { id } }), story);
      expectResult(await client.callTool({ name: "stickman_validate", arguments: { animation: story.animation } }), { valid: true, diagnostics: [] });
      const compiled = compileAnimation(story.animation);
      expectResult(await client.callTool({ name: "stickman_compile", arguments: { animation: story.animation } }), compiled);
      expectResult(await client.callTool({ name: "stickman_preview", arguments: { animation: story.animation, timeMs: 3000 } }),
        { format: "svg", content: renderSvgFrame(compiled.program!, 3000) });
    }
    const unknown = await client.callTool({ name: "stickman_story", arguments: { id: "unknown" } });
    expect(unknown.isError).toBe(true);
    expect(unknown.structuredContent).toMatchObject({ error: { code: "execution_error" } });
    expect(stderr).toEqual([]);
  });

  it("rejects missing, extra, incorrectly typed and invalid enum arguments without coercion", async () => {
    const { client, root } = await connect();
    const invalidCalls = [
      { name: "stickman_story", arguments: { id: "" } },
      { name: "stickman_story", arguments: { id: 42 } },
      { name: "stickman_story", arguments: { id: null } },
      { name: "stickman_story", arguments: { root } },
      { name: "stickman_discover", arguments: { root } },
      { name: "stickman_schema", arguments: { unused: true } },
      { name: "stickman_describe", arguments: {} },
      { name: "stickman_describe", arguments: { id: 123 } },
      { name: "stickman_validate", arguments: {} },
      { name: "stickman_validate", arguments: { animation: [] } },
      { name: "stickman_validate", arguments: { animation: null } },
      { name: "stickman_compile", arguments: { animation: scene, root } },
      { name: "stickman_preview", arguments: { animation: scene, timeMs: "100" } },
      { name: "stickman_preview", arguments: { animation: scene, timeMs: null } },
      { name: "stickman_preview", arguments: { animation: scene, timeMs: false } },
      { name: "stickman_preview", arguments: { animation: scene, mode: "fast" } },
      { name: "stickman_preview", arguments: { animation: scene, mode: null } },
      { name: "stickman_preview", arguments: { animation: scene, format: "gif" } },
      { name: "stickman_preview", arguments: { animation: scene, format: null } },
      { name: "stickman_preview", arguments: { animation: scene, style: "neon" } },
      { name: "stickman_preview", arguments: { animation: scene, style: null } },
      { name: "stickman_storyboard", arguments: { animation: scene, theme: "neon" } },
      { name: "stickman_export", arguments: { animation: scene, format: "svg" } },
      { name: "stickman_export", arguments: { animation: scene, path: 42, format: "svg" } },
      { name: "stickman_export", arguments: { animation: scene, path: "bad.svg", format: "invalid" } },
      { name: "stickman_export", arguments: { animation: scene, path: "bad.svg", format: "svg", style: "neon" } },
      { name: "stickman_export", arguments: { animation: scene, path: "bad.svg", format: "svg", root } }
    ];
    for (const call of invalidCalls) {
      const response = await client.callTool(call);
      expect(response.isError, JSON.stringify(call)).toBe(true);
      expect(response.structuredContent).toMatchObject({
        error: { code: "invalid_arguments", message: expect.any(String) }
      });
      expect(text(response).length).toBeGreaterThan(0);
    }
    expect(await readdir(root)).toEqual([]);
    expectResult(await client.callTool({ name: "stickman_schema" }), animationSchema);
  });

  it("distinguishes unknown tools from recoverable execution failures and animation diagnostics", async () => {
    const { client } = await connect();
    await expect(client.callTool({ name: "stickman_missing" })).rejects.toMatchObject({
      code: ErrorCode.InvalidParams
    });
    const unknownId = await client.callTool({ name: "stickman_describe", arguments: { id: "fly@1.0.0" } });
    expect(unknownId.isError).toBe(true);
    expect(unknownId.structuredContent).toMatchObject({ error: { code: "execution_error" } });

    const invalid = { ...scene, actions: [{ action: "fly", startMs: 0, durationMs: 500 }] };
    const diagnostics = validateAnimation(invalid);
    const validated = await client.callTool({ name: "stickman_validate", arguments: { animation: invalid } });
    expectResult(validated, diagnostics);
    expect(diagnostics.valid).toBe(false);
    for (const name of ["stickman_compile", "stickman_preview", "stickman_export"]) {
      const response = await client.callTool({
        name, arguments: { animation: invalid, ...(name === "stickman_export" ? { path: "bad.svg", format: "svg" } : {}) }
      });
      expect(response.isError).toBe(true);
      expect(JSON.parse(text(response))).toEqual(diagnostics);
      expect(response.structuredContent).toEqual({ result: diagnostics });
    }
    expectResult(await client.callTool({ name: "stickman_validate", arguments: { animation: scene } }), validateAnimation(scene));
  });

  it("enforces the launch-time export root and refuses traversal, absolute paths and overwrites", async () => {
    const { client, root } = await connect();
    const source = compileAnimation(scene).program!;
    const first = await client.callTool({
      name: "stickman_export", arguments: { animation: scene, path: "nested/frame.svg", format: "svg" }
    });
    expect(first.isError).not.toBe(true);
    const contents = await readFile(resolve(root, "nested", "frame.svg"), "utf8");
    expect(contents).toBe(renderAnimatedSvg(source));
    for (const path of ["nested/frame.svg", "../outside.svg", resolve(root, "absolute.svg"), "wrong.html"]) {
      const response = await client.callTool({
        name: "stickman_export", arguments: { animation: scene, path, format: "svg" }
      });
      expect(response.isError, path).toBe(true);
      expect(response.structuredContent).toMatchObject({
        error: { code: "execution_error", message: expect.any(String) }
      });
    }
    expect(await readFile(resolve(root, "nested", "frame.svg"), "utf8")).toBe(contents);
    expect(await readdir(root)).toEqual(["nested"]);
  });

  it("reports invalid startup arguments on stderr without emitting protocol-breaking stdout", () => {
    for (const args of [["--unknown"], ["--root"], ["--root", "a", "--root", "b"]]) {
      const child = spawnSync(process.execPath, [
        resolve(process.cwd(), "dist", "mcp.js"), ...args
      ], { encoding: "utf8", windowsHide: true, timeout: 10_000 });
      expect(child.error).toBeUndefined();
      expect(child.status).toBe(1);
      expect(child.stdout).toBe("");
      expect(child.stderr).toMatch(/--root|Unknown MCP server option/);
    }
  });

  it("supports v0.2.0 filtered discover, bare describe, v2 schema, choreograph, storyboard PNG, resources, and prompts", async () => {
    const { client, stderr } = await connect();

    // Filtered discover & bare describe
    const bulbActions = await client.callTool({ name: "stickman_discover", arguments: { prop: "bulb" } });
    expect(bulbActions.isError).not.toBe(true);
    expect((bulbActions.structuredContent as { result: Array<{ action: string }> }).result.map((a) => a.action)).toContain("idea");

    const bareDescribe = await client.callTool({ name: "stickman_describe", arguments: { id: "idea" } });
    expect(bareDescribe.isError).not.toBe(true);
    expect(bareDescribe.structuredContent).toMatchObject({ result: { action: "idea", id: "idea@1.1.0", prop: "bulb" } });

    // Schema v2
    expectResult(await client.callTool({ name: "stickman_schema", arguments: { version: "v2" } }), animationSchemaV2);

    // Choreograph + Storyboard (including real PNG ImageContent)
    const shorthandScene = {
      actors: [
        { id: "lead", x: "left", facing: "right", accessory: "tie" as const, actions: [{ action: "wave", emitCue: "hi" }] },
        { id: "peer", x: "right", facing: "left", accessory: "glasses" as const, actions: [{ action: "nod", afterCue: "hi" }] }
      ]
    };
    const choreoResponse = await client.callTool({ name: "stickman_choreograph", arguments: { scene: shorthandScene } });
    expect(choreoResponse.isError).not.toBe(true);
    const expectedChoreo = choreographAnimation(shorthandScene);
    const choreoPayload = (choreoResponse.structuredContent as { result: Record<string, unknown> }).result;
    expect(choreoPayload.valid).toBe(true);
    expect(choreoPayload.spec).toEqual(expectedChoreo.spec);

    const sbCall = await client.callTool({
      name: "stickman_storyboard",
      arguments: { animation: choreoPayload.spec, columns: 3, maxPanels: 6 }
    });
    expect(sbCall.isError).not.toBe(true);
    const parsedSb = CallToolResultSchema.parse(sbCall);
    const sbData = (sbCall.structuredContent as { result: { valid: boolean; svg: string; rasterizerAvailable: boolean; analysis: { actorIds: string[]; outOfBoundsCount: number; actorOverlapWarnings: unknown[] } } }).result;
    expect(sbData.valid).toBe(true);
    expect(sbData.svg).toContain("<svg");
    expect(sbData.analysis.actorIds).toEqual(["lead", "peer"]);
    expect(sbData.analysis.outOfBoundsCount).toBe(0);
    expect(sbData.analysis.actorOverlapWarnings).toEqual([]);
    expect(sbData.rasterizerAvailable).toBe(true);
    const imgBlock = parsedSb.content.find((item) => item.type === "image");
    expect(imgBlock).toBeDefined();
    if (imgBlock && imgBlock.type === "image") {
      expect(imgBlock.mimeType).toBe("image/png");
      expect(Buffer.from(imgBlock.data, "base64").subarray(0, 8)).toEqual(
        Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])
      );
    }

    const bpCall = await client.callTool({
      name: "stickman_storyboard",
      arguments: { animation: choreoPayload.spec, columns: 3, maxPanels: 6, theme: "blueprint", includePng: false }
    });
    expect(bpCall.isError).not.toBe(true);
    const bpData = (bpCall.structuredContent as { result: { svg: string } }).result;
    expect(bpData.svg).toContain('data-theme="blueprint"');
    expect(bpData.svg).toContain('id="sm-bp-hatch"');
    expect(bpData.svg).toContain("T+0.00s");

    // Full-stage blueprint preview & export (v1 prop + v2 hatched addon)
    const v1BpPreview = await client.callTool({
      name: "stickman_preview",
      arguments: { animation: scene, format: "svg-frame", timeMs: 1500, style: "blueprint" }
    });
    expect(v1BpPreview.isError).not.toBe(true);
    const v1BpContent = (v1BpPreview.structuredContent as { result: { format: string; content: string } }).result;
    expect(v1BpContent.format).toBe("svg-frame");
    expect(v1BpContent.content).toContain('id="sm-bp-hatch"');
    expect(v1BpContent.content).toContain('fill="url(#sm-bp-hatch)"');
    expect(v1BpContent.content).toContain("144u");

    const v2BpScene = {
      theme: { style: "blueprint" as const },
      actor: { id: "inventor", x: "center" },
      actions: [{ action: "idea" }]
    };
    const v2BpPreview = await client.callTool({
      name: "stickman_preview",
      arguments: { animation: v2BpScene, format: "svg" }
    });
    expect(v2BpPreview.isError).not.toBe(true);
    const v2BpSvg = (v2BpPreview.structuredContent as { result: { content: string } }).result.content;
    expect(v2BpSvg).toContain('id="sm-bp-hatch"');
    expect(v2BpSvg).toContain('fill="url(#sm-bp-hatch)"');
    expect(v2BpSvg).toContain('stroke-dasharray="4 3"');

    // Resources (15 total)
    const { resources } = await client.listResources();
    const uris = resources.map((r) => r.uri);
    expect(uris).toEqual([
      "stickman://catalog",
      "stickman://schema/v1",
      "stickman://schema/v2",
      "stickman://anchors",
      "stickman://props",
      "stickman://templates/presentation-pitch",
      "stickman://templates/two-actor-dialogue",
      "stickman://templates/idea-reveal",
      "stickman://templates/sports-action",
      "ui://stickman/player",
      "stickman://schema/movie-v1",
      "stickman://rubric/human-critique",
      "stickman://templates/incident-warroom-movie",
      "stickman://templates/two-actor-handoff",
      "stickman://guides/v04-living-motion"
    ]);
    const catalogRes = await client.readResource({ uri: "stickman://catalog" });
    expect(JSON.parse((catalogRes.contents[0] as { text: string }).text)).toMatchObject({
      totalActions: actionCatalog.length,
      propSummary: { totalProps: ADDON_TYPES.length }
    });

    // Prompts (4 total)
    const { prompts } = await client.listPrompts();
    expect(prompts.map((p) => p.name)).toEqual([
      "choreograph-slide",
      "two-actor-dialogue",
      "create-and-critique-movie",
      "create-living-animation"
    ]);
    const promptRes = await client.getPrompt({ name: "choreograph-slide", arguments: { topic: "Cloud migration" } });
    expect(promptRes.messages[0]?.content.type).toBe("text");

    expect(stderr).toEqual([]);
  });
});
