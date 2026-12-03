import { randomUUID } from "node:crypto";
import { mkdir, readFile, rm } from "node:fs/promises";
import { resolve } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import {
  LOTTIE_SPEC_VERSION,
  MOTION_SCHEMA_VERSION,
  applyLivingMotion,
  blendActorFramesMasked,
  choreographAnimation,
  compileAnimation,
  exportAnimation,
  generateMcpClientConfig,
  inferExportFormatFromPath,
  planAnimationExport,
  renderArtifact,
  renderLottieJson,
  renderMotionJson,
  renderSpriteSheetSvg,
  runDoctor,
  type AnimationSpec,
  type ExportProgress,
  type LottieDocument,
  type MotionInterchangeDocument
} from "../src/index.js";

const folders: string[] = [];

async function tempDirectory(): Promise<string> {
  const directory = resolve(process.cwd(), `.stickman-v04-export-test-${randomUUID()}`);
  await mkdir(directory, { recursive: true });
  folders.push(directory);
  return directory;
}

afterEach(async () => {
  await Promise.all(folders.splice(0).map((folder) => rm(folder, { recursive: true, force: true })));
});

const v1Spec: AnimationSpec = {
  version: "stickman.animation/v1",
  canvas: { width: 320, height: 240, fps: 12 },
  durationMs: 1000,
  actor: { x: 90, groundY: 200, color: "#1e293b" },
  targets: { dest: { x: 210, y: 200 } },
  actions: [
    { action: "walk", startMs: 0, durationMs: 600, target: "dest" },
    { action: "wave", startMs: 600, durationMs: 400 }
  ]
};

const forbiddenNativeDeps = {
  loadResvg: async () => {
    throw new Error("Portable export must not load @resvg/resvg-js");
  },
  runEncoder: async () => {
    throw new Error("Portable export must not invoke FFmpeg");
  }
};

describe("v0.4 portable exports (exportAnimation & planAnimationExport)", () => {
  it("resolves format, extension, MIME type, and zero-native requirement in planAnimationExport", () => {
    const program = compileAnimation(v1Spec).program!;

    const lottieExplicit = planAnimationExport(program, "lottie");
    expect(lottieExplicit.format).toBe("lottie");
    expect(lottieExplicit.extension).toBe(".lottie.json");
    expect(lottieExplicit.mimeType).toBe("application/json");
    expect(lottieExplicit.requiresNativeBinaries).toBe(false);
    expect(lottieExplicit.estimatedWork).toEqual({
      frameCount: 24,
      pixelsPerFrame: 0,
      totalRasterPixels: 0
    });
    expect(lottieExplicit.warnings).toEqual([]);

    const spriteExplicit = planAnimationExport(program, "spritesheet-svg");
    expect(spriteExplicit.format).toBe("spritesheet-svg");
    expect(spriteExplicit.extension).toBe(".spritesheet.svg");
    expect(spriteExplicit.mimeType).toBe("image/svg+xml");
    expect(spriteExplicit.requiresNativeBinaries).toBe(false);
    expect(spriteExplicit.estimatedWork).toEqual({
      frameCount: 12,
      pixelsPerFrame: 0,
      totalRasterPixels: 0
    });

    const motionExplicit = planAnimationExport(program, "motion-json");
    expect(motionExplicit.format).toBe("motion-json");
    expect(motionExplicit.extension).toBe(".motion.json");
    expect(motionExplicit.mimeType).toBe("application/json");
    expect(motionExplicit.requiresNativeBinaries).toBe(false);
    expect(motionExplicit.estimatedWork).toEqual({
      frameCount: 12,
      pixelsPerFrame: 0,
      totalRasterPixels: 0
    });

    // Respects default 30fps canvas for motion-json and requested fps/maxFrames overrides
    const defaultFpsProgram = choreographAnimation({
      actions: [{ action: "wave", durationMs: 1000 }]
    }).program!;
    expect(planAnimationExport(defaultFpsProgram, "motion-json").estimatedWork).toEqual({
      frameCount: 30,
      pixelsPerFrame: 0,
      totalRasterPixels: 0
    });
    expect(planAnimationExport(defaultFpsProgram, "lottie", undefined, { fps: 10 }).estimatedWork).toEqual({
      frameCount: 10,
      pixelsPerFrame: 0,
      totalRasterPixels: 0
    });
    expect(
      planAnimationExport(defaultFpsProgram, "spritesheet-svg", undefined, { fps: 20, maxFrames: 8 }).estimatedWork
    ).toEqual({
      frameCount: 8,
      pixelsPerFrame: 0,
      totalRasterPixels: 0
    });

    // Filename suffix inference
    expect(planAnimationExport(program, "hero.lottie.json").format).toBe("lottie");
    expect(planAnimationExport(program, "hero.spritesheet.svg").format).toBe("spritesheet-svg");
    expect(planAnimationExport(program, "hero.motion.json").format).toBe("motion-json");
    expect(planAnimationExport(program, undefined, "nested/clip.lottie.json").format).toBe("lottie");
    expect(inferExportFormatFromPath("unknown.bin")).toBeUndefined();
    expect(() => planAnimationExport(program, "unknown.bin")).toThrow("Cannot resolve export format");
  });

  it("exports Lottie JSON end-to-end with zero native dependencies, options, metadata, and progress", async () => {
    const root = await tempDirectory();
    const program = compileAnimation(v1Spec).program!;
    const events: ExportProgress[] = [];

    const result = await exportAnimation(program, root, "hero.lottie.json", "lottie", {
      ...forbiddenNativeDeps,
      name: "Hero Walk & Wave",
      background: "#f8fafc",
      precision: 2,
      fps: 10,
      pretty: true,
      onProgress: (progress) => {
        events.push(progress);
      }
    });

    expect(result.format).toBe("lottie");
    expect(result.path).toBe("hero.lottie.json");
    expect(result.outputPath).toBe(resolve(root, "hero.lottie.json"));
    expect(result.mimeType).toBe("application/json");
    expect(result.bytes).toBeGreaterThan(200);
    expect(result.warnings).toEqual([]);
    expect(result.metadata?.schemaVersion).toBe(LOTTIE_SPEC_VERSION);
    expect(result.metadata?.frameCount).toBeGreaterThanOrEqual(2);
    expect(events.map((e) => e.phase)).toEqual(["prepare", "complete"]);

    const raw = await readFile(result.outputPath!, "utf8");
    const parsed = JSON.parse(raw) as LottieDocument;
    expect(parsed.v).toBe(LOTTIE_SPEC_VERSION);
    expect(parsed.nm).toBe("Hero Walk & Wave");
    expect(parsed.fr).toBe(10);
    expect(parsed.w).toBe(320);
    expect(parsed.h).toBe(240);
    expect(parsed.layers.length).toBeGreaterThan(0);

    // Also allows plain .json when format is explicit, and infers format when omitted for .lottie.json
    const plainJson = await exportAnimation(program, root, "plain.json", "lottie", forbiddenNativeDeps);
    expect(plainJson.format).toBe("lottie");
    expect(plainJson.bytes).toBeGreaterThan(200);

    const inferred = await exportAnimation(program, root, "auto.lottie.json", undefined, forbiddenNativeDeps);
    expect(inferred.format).toBe("lottie");
    expect(inferred.mimeType).toBe("application/json");
  });

  it("exports SVG sprite sheet end-to-end with clean SVG output and companion CSS/atlas metadata", async () => {
    const root = await tempDirectory();
    const program = choreographAnimation({
      canvas: { width: 320, height: 240, fps: 12 },
      actions: [{ action: "wave", durationMs: 800, say: "Hi!" }]
    }).program!;
    const events: ExportProgress[] = [];

    const result = await exportAnimation(program, root, "wave.spritesheet.svg", "spritesheet-svg", {
      ...forbiddenNativeDeps,
      columns: 4,
      maxFrames: 8,
      precision: 2,
      className: "hero-sprite",
      animationName: "hero-wave",
      onProgress: (progress) => {
        events.push(progress);
      }
    });

    expect(result.format).toBe("spritesheet-svg");
    expect(result.path).toBe("wave.spritesheet.svg");
    expect(result.outputPath).toBe(resolve(root, "wave.spritesheet.svg"));
    expect(result.mimeType).toBe("image/svg+xml");
    expect(result.bytes).toBeGreaterThan(500);
    expect(result.warnings).toEqual([]);
    expect(events.map((e) => e.phase)).toEqual(["prepare", "complete"]);

    expect(result.metadata?.atlas).toBeDefined();
    expect(result.metadata?.atlas?.columns).toBe(4);
    expect(result.metadata?.atlas?.frameCount).toBe(8);
    expect(result.metadata?.atlas?.rows).toBe(2);
    expect(result.metadata?.frameCount).toBe(8);
    expect(result.metadata?.cssSnippet).toContain(".hero-sprite");
    expect(result.metadata?.cssSnippet).toContain("@keyframes hero-wave");
    expect(result.metadata?.cssSnippet).toContain('background-image: url("wave.spritesheet.svg");');
    expect(result.estimatedWork).toEqual({
      frameCount: 8,
      pixelsPerFrame: 0,
      totalRasterPixels: 0
    });

    const svg = await readFile(result.outputPath!, "utf8");
    expect(svg).toContain("<svg ");
    expect(svg).toContain('data-frame="0"');
    expect(svg).toContain('data-frame="7"');
    expect(svg.trimEnd().endsWith("</svg>")).toBe(true);

    // Also supports nested relative paths (basename in cssSnippet) and plain .svg with explicit format
    const nestedSheet = await exportAnimation(program, root, "nested/scene.spritesheet.svg", "spritesheet-svg", {
      ...forbiddenNativeDeps,
      maxFrames: 4
    });
    expect(nestedSheet.metadata?.cssSnippet).toContain('background-image: url("scene.spritesheet.svg");');

    const plainSvg = await exportAnimation(program, root, "sheet.svg", "spritesheet-svg", {
      ...forbiddenNativeDeps,
      maxFrames: 4
    });
    expect(plainSvg.format).toBe("spritesheet-svg");
    expect(plainSvg.metadata?.frameCount).toBe(4);
    expect(plainSvg.metadata?.cssSnippet).toContain('background-image: url("sheet.svg");');
  });

  it("attaches informational Lottie warnings when exporting scenes with props, callouts, accessories, or motionAccents", async () => {
    const root = await tempDirectory();
    const richProgram = choreographAnimation({
      motionAccents: true,
      actors: [
        {
          id: "speaker",
          x: "center",
          accessory: "glasses",
          actions: [{ action: "present-card", durationMs: 800, say: "v0.4" }]
        }
      ]
    }).program!;

    const plan = planAnimationExport(richProgram, "lottie");
    expect(plan.warnings).toHaveLength(1);
    expect(plan.warnings[0]).toContain("props/addons");
    expect(plan.warnings[0]).toContain("callouts");
    expect(plan.warnings[0]).toContain("actor accessories");
    expect(plan.warnings[0]).toContain("motionAccents");

    const exported = await exportAnimation(richProgram, root, "rich.lottie.json", "lottie", forbiddenNativeDeps);
    expect(exported.warnings).toEqual(plan.warnings);
  });

  it("exports portable motion JSON end-to-end with schema version, skeleton, and frame states", async () => {
    const root = await tempDirectory();
    const program = compileAnimation(v1Spec).program!;
    const events: ExportProgress[] = [];

    const result = await exportAnimation(program, root, "walk.motion.json", "motion-json", {
      ...forbiddenNativeDeps,
      fps: 10,
      precision: 2,
      pretty: true,
      onProgress: (progress) => {
        events.push(progress);
      }
    });

    expect(result.format).toBe("motion-json");
    expect(result.path).toBe("walk.motion.json");
    expect(result.outputPath).toBe(resolve(root, "walk.motion.json"));
    expect(result.mimeType).toBe("application/json");
    expect(result.bytes).toBeGreaterThan(500);
    expect(result.warnings).toEqual([]);
    expect(result.metadata?.schemaVersion).toBe(MOTION_SCHEMA_VERSION);
    expect(result.metadata?.frameCount).toBeGreaterThanOrEqual(2);
    expect(events.map((e) => e.phase)).toEqual(["prepare", "complete"]);

    const raw = await readFile(result.outputPath!, "utf8");
    const parsed = JSON.parse(raw) as MotionInterchangeDocument;
    expect(parsed.schemaVersion).toBe(MOTION_SCHEMA_VERSION);
    expect(parsed.meta.frameCount).toBe(result.metadata?.frameCount);
    expect(parsed.skeleton.length).toBeGreaterThan(0);
    expect(parsed.frames.length).toBe(parsed.meta.frameCount);
    expect(parsed.frames[0]?.actors[0]?.joints.head).toBeDefined();

    // Plain .json with explicit format also works
    const plain = await exportAnimation(program, root, "rig.json", "motion-json", forbiddenNativeDeps);
    expect(plain.format).toBe("motion-json");
  });

  it("supports renderArtifact, enforces extension validation, and honors AbortSignal and progress errors", async () => {
    const root = await tempDirectory();
    const program = compileAnimation(v1Spec).program!;

    const lottieStr = renderArtifact(program, "lottie", { name: "Artifact Test" });
    expect((JSON.parse(lottieStr) as LottieDocument).nm).toBe("Artifact Test");

    const spriteStr = renderArtifact(program, "spritesheet-svg", { maxFrames: 4, columns: 2 });
    expect(spriteStr).toContain("<svg ");
    expect(spriteStr).toContain('data-frame="3"');

    const motionStr = renderArtifact(program, "motion-json", { fps: 8 });
    expect((JSON.parse(motionStr) as MotionInterchangeDocument).schemaVersion).toBe(MOTION_SCHEMA_VERSION);

    // Mismatched extensions are rejected
    await expect(exportAnimation(program, root, "wrong.svg", "lottie")).rejects.toThrow(".json");
    await expect(exportAnimation(program, root, "wrong.json", "spritesheet-svg")).rejects.toThrow(".svg");
    await expect(exportAnimation(program, root, "wrong.svg", "motion-json")).rejects.toThrow(".json");

    // Pre-aborted signal prevents writing files
    const controller = new AbortController();
    controller.abort();
    await expect(
      exportAnimation(program, root, "cancelled.lottie.json", "lottie", { signal: controller.signal })
    ).rejects.toMatchObject({ name: "AbortError" });
    await expect(readFile(resolve(root, "cancelled.lottie.json"))).rejects.toThrow();

    // Progress callback errors propagate and clean up any written artifact
    await expect(
      exportAnimation(program, root, "progress-err.motion.json", "motion-json", {
        onProgress: (p) => {
          if (p.phase === "complete") throw new Error("downstream progress failure");
        }
      })
    ).rejects.toThrow("downstream progress failure");
    await expect(readFile(resolve(root, "progress-err.motion.json"))).rejects.toThrow();
  });

  it("re-exports all v0.4 modules from the root package entry without collisions", () => {
    expect(typeof renderLottieJson).toBe("function");
    expect(typeof renderSpriteSheetSvg).toBe("function");
    expect(typeof renderMotionJson).toBe("function");
    expect(typeof applyLivingMotion).toBe("function");
    expect(typeof blendActorFramesMasked).toBe("function");
    expect(typeof generateMcpClientConfig).toBe("function");
    expect(typeof runDoctor).toBe("function");
  });
});
