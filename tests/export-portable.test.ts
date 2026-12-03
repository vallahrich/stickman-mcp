import { describe, expect, it } from "vitest";
import { choreographAnimation } from "../src/choreograph.js";
import { compileAnimation } from "../src/compiler.js";
import type { AnimationSpec, CompiledAnimation } from "../src/contract.js";
import {
  LOTTIE_SPEC_VERSION,
  MOTION_SCHEMA_VERSION,
  STANDARD_SKELETON_BONES,
  collectLottieExportWarnings,
  cssColorToLottieRgba,
  renderLottieJson,
  renderLottieJsonString,
  renderMotionJson,
  renderMotionJsonString,
  renderSpriteSheetSvg,
  type LottieDocument,
  type LottieEllipseShape,
  type LottiePathShape,
  type LottieShapeGroup,
  type LottieShapeItem
} from "../src/export-portable.js";

function compileWalkWaveV1(): CompiledAnimation {
  const spec: AnimationSpec = {
    version: "stickman.animation/v1",
    canvas: { width: 320, height: 240, fps: 12 },
    durationMs: 1500,
    actor: { x: 80, groundY: 200, color: "#1e293b" },
    targets: { dest: { x: 190, y: 200 } },
    actions: [
      { action: "walk", startMs: 0, durationMs: 900, target: "dest" },
      { action: "wave", startMs: 900, durationMs: 600 }
    ]
  };
  const result = compileAnimation(spec);
  expect(result.diagnostics).toEqual([]);
  expect(result.valid).toBe(true);
  return result.program!;
}

function compileMultiActorV2(): CompiledAnimation {
  const result = choreographAnimation({
    canvas: { width: 480, height: 270, fps: 12 },
    theme: { accentColor: "#2563eb", background: "#f8fafc" },
    camera: [
      { timeMs: 0, x: 240, y: 135, zoom: 1.0 },
      { timeMs: 900, x: 260, y: 130, zoom: 1.15 }
    ],
    actors: [
      {
        id: "alice",
        label: "Alice",
        x: "left",
        color: "#0f172a",
        accessory: "tie",
        accentColor: "#e11d48",
        zIndex: 2,
        actions: [
          { action: "wave", say: "Hello team!", durationMs: 700 },
          { action: "point", to: "right", durationMs: 600 }
        ]
      },
      {
        id: "bob",
        label: "Bob",
        x: "right",
        color: "#334155",
        accessory: "glasses",
        scale: 0.95,
        zIndex: 1,
        actions: [
          { action: "idle", durationMs: 500 },
          { action: "cheer", durationMs: 800 }
        ]
      }
    ]
  });
  expect(result.diagnostics).toEqual([]);
  expect(result.valid).toBe(true);
  return result.program!;
}

function assertWellFormedSvg(svg: string): void {
  expect(svg.length).toBeGreaterThan(0);
  expect(svg).not.toMatch(/<script\b/i);
  expect(svg).not.toMatch(/\b(NaN|Infinity|undefined)\b/);
  expect(svg).not.toMatch(/(?<![A-Za-z0-9._-])-(0(?:\.0+)?)(?![A-Za-z0-9._-])/);

  const withoutXmlDecl = svg.replace(/^<\?xml[^?]*\?>\s*/, "");
  expect(withoutXmlDecl.startsWith("<svg ")).toBe(true);
  expect(withoutXmlDecl.endsWith("</svg>")).toBe(true);

  const stack: string[] = [];
  const tagRe = /<\/?([A-Za-z][A-Za-z0-9:-]*)(\s[^<>]*?)?(\/?)>/g;
  let match: RegExpExecArray | null;
  while ((match = tagRe.exec(withoutXmlDecl)) !== null) {
    const full = match[0];
    const tag = match[1]!;
    const selfClosing = match[3] === "/";
    if (full.startsWith("</")) {
      expect(stack.pop()).toBe(tag);
    } else if (!selfClosing) {
      stack.push(tag);
    }
  }
  expect(stack).toEqual([]);
}

function collectShapeItems(items: LottieShapeItem[]): LottieShapeItem[] {
  const out: LottieShapeItem[] = [];
  for (const item of items) {
    out.push(item);
    if (item.ty === "gr") {
      out.push(...collectShapeItems(item.it));
    }
  }
  return out;
}

describe("cssColorToLottieRgba", () => {
  it("normalizes hex, rgb/rgba, hsl, and named CSS colors into [0..1]", () => {
    expect(cssColorToLottieRgba("#ffffff")).toEqual([1, 1, 1, 1]);
    expect(cssColorToLottieRgba("#000")).toEqual([0, 0, 0, 1]);
    expect(cssColorToLottieRgba("#ff000080")).toEqual([1, 0, 0, 0.502]);
    expect(cssColorToLottieRgba("rgb(0, 128, 255)")).toEqual([0, 0.502, 1, 1]);
    expect(cssColorToLottieRgba("rgba(255, 0, 128, 0.25)")).toEqual([1, 0, 0.502, 0.25]);
    expect(cssColorToLottieRgba("hsl(120, 100%, 50%)")).toEqual([0, 1, 0, 1]);
    expect(cssColorToLottieRgba("crimson")).toEqual([0.8627, 0.0784, 0.2353, 1]);
    expect(cssColorToLottieRgba("transparent")).toEqual([0, 0, 0, 0]);
  });
});

describe("Lottie JSON export", () => {
  it("exports valid Bodymovin 5.7.1 Lottie JSON for a single-actor walk + wave animation", () => {
    const program = compileWalkWaveV1();
    const doc = renderLottieJson(program, { fps: 24, name: "Walk And Wave", precision: 2 });

    expect(doc.v).toBe(LOTTIE_SPEC_VERSION);
    expect(doc.fr).toBe(24);
    expect(doc.ip).toBe(0);
    expect(doc.op).toBe(Math.ceil((1500 * 24) / 1000));
    expect(doc.w).toBe(320);
    expect(doc.h).toBe(240);
    expect(doc.nm).toBe("Walk And Wave");
    expect(doc.ddd).toBe(0);
    expect(doc.assets).toEqual([]);
    expect(doc.layers.length).toBeGreaterThanOrEqual(3); // Actor, Ground, Background

    const layerInds = new Set<number>();
    for (const layer of doc.layers) {
      expect(layer.ty).toBe(4);
      expect(layer.ip).toBe(0);
      expect(layer.op).toBe(doc.op);
      expect(layerInds.has(layer.ind)).toBe(false);
      layerInds.add(layer.ind);
    }

    const actorLayer = doc.layers.find((l) => l.nm === "Actor: actor");
    expect(actorLayer).toBeDefined();
    const allItems = collectShapeItems(actorLayer!.shapes);

    const animatedPaths = allItems.filter(
      (item): item is LottiePathShape => item.ty === "sh" && item.ks.a === 1
    );
    // Torso, Left Arm, Right Arm, Left Leg, Right Leg, Left Foot, Right Foot
    expect(animatedPaths.length).toBe(7);

    for (const pathItem of animatedPaths) {
      if (pathItem.ks.a !== 1) throw new Error("Expected animated shape");
      // frameCount + 1 keyframes at t = 0..op so final keyframe lands exactly at t = op (zero frozen tail frame)
      expect(pathItem.ks.k.length).toBe(doc.op + 1);
      expect(pathItem.ks.k[0]!.t).toBe(0);
      expect(pathItem.ks.k[pathItem.ks.k.length - 1]!.t).toBe(doc.op);
      const expectedVertices = pathItem.ks.k[0]!.s[0].v.length;
      expect(expectedVertices).toBeGreaterThanOrEqual(2);
      for (const kf of pathItem.ks.k) {
        const bez = kf.s[0];
        expect(bez.v.length).toBe(expectedVertices);
        expect(bez.i.length).toBe(expectedVertices);
        expect(bez.o.length).toBe(expectedVertices);
        for (const pt of [...bez.v, ...bez.i, ...bez.o]) {
          expect(Number.isFinite(pt[0])).toBe(true);
          expect(Number.isFinite(pt[1])).toBe(true);
        }
      }
    }

    // Strokes must use round caps/joins and normalized [0..1] colors
    const strokes = allItems.filter((item) => item.ty === "st");
    expect(strokes.length).toBeGreaterThanOrEqual(7);
    for (const stroke of strokes) {
      expect(stroke.lc).toBe(2);
      expect(stroke.lj).toBe(2);
      expect(stroke.c.a).toBe(0);
      if (stroke.c.a === 0) {
        expect(stroke.c.k).toHaveLength(4);
        for (const ch of stroke.c.k) {
          expect(ch).toBeGreaterThanOrEqual(0);
          expect(ch).toBeLessThanOrEqual(1);
        }
      }
    }

    // Head ellipse + animated group transform p
    const headGroup = actorLayer!.shapes.find(
      (s): s is LottieShapeGroup => s.ty === "gr" && s.nm === "Head"
    );
    expect(headGroup).toBeDefined();
    expect(headGroup!.it.some((item) => item.ty === "el")).toBe(true);
    const headTr = headGroup!.it.find((item) => item.ty === "tr");
    expect(headTr).toBeDefined();
    expect(headTr!.p.a).toBe(1);
    if (headTr!.p.a === 1) {
      expect(headTr!.p.k.length).toBe(doc.op + 1);
      expect(headTr!.p.k[0]!.t).toBe(0);
      expect(headTr!.p.k[headTr!.p.k.length - 1]!.t).toBe(doc.op);
    }

    // Ground shadow ellipse
    const shadowGroup = actorLayer!.shapes.find(
      (s): s is LottieShapeGroup => s.ty === "gr" && s.nm === "Ground Shadow"
    );
    expect(shadowGroup).toBeDefined();

    // Compact JSON payload check
    const rawJson = renderLottieJsonString(program, { fps: 24, precision: 2 });
    expect(rawJson).not.toMatch(/\b(NaN|Infinity)\b/);
    expect(Buffer.byteLength(rawJson, "utf8")).toBeLessThan(80_000);
    const parsed = JSON.parse(rawJson) as LottieDocument;
    expect(parsed.v).toBe(LOTTIE_SPEC_VERSION);
  });

  it("supports multi-actor v2 scenes, zIndex ordering, custom dimensions, and transparent background", () => {
    const program = compileMultiActorV2();
    const doc = renderLottieJson(program, {
      fps: 12,
      width: 640,
      height: 360,
      background: null,
      includeShadow: false
    });

    expect(doc.w).toBe(640);
    expect(doc.h).toBe(360);
    expect(doc.layers.some((l) => l.nm === "Background")).toBe(false);

    const aliceIdx = doc.layers.findIndex((l) => l.nm === "Actor: alice");
    const bobIdx = doc.layers.findIndex((l) => l.nm === "Actor: bob");
    expect(aliceIdx).toBeGreaterThanOrEqual(0);
    expect(bobIdx).toBeGreaterThan(aliceIdx); // Higher zIndex (alice=2) renders above bob=1 in Lottie

    const aliceLayer = doc.layers[aliceIdx]!;
    expect(aliceLayer.shapes.some((s) => s.ty === "gr" && s.nm === "Ground Shadow")).toBe(false);
  });

  it("emits 2-element tangent arrays on animated 2D non-spatial el.s properties and reports warnings for omitted scene features", () => {
    const jumpSpec: AnimationSpec = {
      version: "stickman.animation/v1",
      canvas: { width: 320, height: 240, fps: 12 },
      durationMs: 1000,
      actor: { x: 160, groundY: 200, color: "#1e293b" },
      actions: [{ action: "jump", startMs: 0, durationMs: 1000 }]
    };
    const jumpProgram = compileAnimation(jumpSpec).program!;
    const doc = renderLottieJson(jumpProgram, { fps: 12, includeShadow: true });

    const actorLayer = doc.layers.find((l) => l.nm === "Actor: actor")!;
    const shadowGroup = actorLayer.shapes.find(
      (s): s is LottieShapeGroup => s.ty === "gr" && s.nm === "Ground Shadow"
    )!;
    const shadowEllipse = shadowGroup.it.find(
      (item): item is LottieEllipseShape => item.ty === "el" && item.nm === "Shadow Ellipse"
    )!;
    expect(shadowEllipse.s.a).toBe(1);
    if (shadowEllipse.s.a === 1) {
      expect(shadowEllipse.s.k.length).toBe(doc.op + 1);
      expect(shadowEllipse.s.k[shadowEllipse.s.k.length - 1]!.t).toBe(doc.op);
      for (let idx = 0; idx < shadowEllipse.s.k.length - 1; idx++) {
        const kf = shadowEllipse.s.k[idx]!;
        expect(kf.i).toEqual({ x: [0.5, 0.5], y: [0.5, 0.5] });
        expect(kf.o).toEqual({ x: [0.5, 0.5], y: [0.5, 0.5] });
      }
      expect(shadowEllipse.s.k[shadowEllipse.s.k.length - 1]!.i).toBeUndefined();
    }

    // Plain skeleton scene has no Lottie warnings
    expect(collectLottieExportWarnings(jumpProgram)).toEqual([]);

    // Scene with props/addons, callouts, actor accessories, and motionAccents reports all omitted features
    const richProgram = choreographAnimation({
      canvas: { width: 480, height: 270, fps: 24 },
      motionAccents: true,
      actors: [
        {
          id: "host",
          x: "center",
          accessory: "tie",
          actions: [{ action: "present-card", durationMs: 1000, say: "Look here!" }]
        }
      ]
    }).program!;
    const warnings = collectLottieExportWarnings(richProgram);
    expect(warnings).toHaveLength(1);
    expect(warnings[0]).toContain("props/addons");
    expect(warnings[0]).toContain("callouts");
    expect(warnings[0]).toContain("actor accessories");
    expect(warnings[0]).toContain("motionAccents");
  });
});

describe("SVG sprite sheet export", () => {
  it("renders a valid horizontal strip SVG, non-colliding IDs, accurate atlas, and CSS steps()", () => {
    const program = compileWalkWaveV1();
    const artifact = renderSpriteSheetSvg(program, { fps: 10 });

    assertWellFormedSvg(artifact.svg);

    const { atlas, cssSnippet } = artifact;
    expect(atlas.frameWidth).toBe(320);
    expect(atlas.frameHeight).toBe(240);
    expect(atlas.frameCount).toBe(15);
    expect(atlas.columns).toBe(15);
    expect(atlas.rows).toBe(1);
    expect(atlas.totalWidth).toBe(320 * 15);
    expect(atlas.totalHeight).toBe(240);
    expect(atlas.durationMs).toBe(1500);
    expect(atlas.frames).toHaveLength(15);

    expect(artifact.svg).toContain(`viewBox="0 0 ${atlas.totalWidth} ${atlas.totalHeight}"`);

    // Check data-frame groups and atlas coordinates
    const frameMatches = [...artifact.svg.matchAll(/<g data-frame="(\d+)"[^>]*transform="translate\((\d+), (\d+)\)"/g)];
    expect(frameMatches).toHaveLength(15);
    for (let i = 0; i < 15; i++) {
      const m = frameMatches[i]!;
      expect(Number(m[1])).toBe(i);
      expect(Number(m[2])).toBe(i * 320);
      expect(Number(m[3])).toBe(0);
      expect(atlas.frames[i]).toMatchObject({
        index: i,
        x: i * 320,
        y: 0,
        width: 320,
        height: 240
      });
    }

    // Verify zero duplicate id="..." attributes across the entire sprite sheet
    const ids = [...artifact.svg.matchAll(/\bid="([^"]+)"/g)].map((m) => m[1]!);
    expect(ids.length).toBeGreaterThan(15);
    expect(new Set(ids).size).toBe(ids.length);

    // Verify no nested <svg> elements remain
    expect(artifact.svg.match(/<svg\b/g)?.length).toBe(1);

    // Verify CSS snippet uses @keyframes, steps(15), and default sprite-sheet.svg filename
    expect(cssSnippet).toContain("@keyframes stickman-play");
    expect(cssSnippet).toContain("steps(15)");
    expect(cssSnippet).toContain('background-image: url("sprite-sheet.svg");');
    expect(cssSnippet).toContain(`background-size: ${atlas.totalWidth}px ${atlas.totalHeight}px;`);

    // Custom sheetUrl overrides the CSS background-image URL
    const customSheet = renderSpriteSheetSvg(program, {
      fps: 10,
      sheetUrl: "walk-wave.spritesheet.svg"
    });
    expect(customSheet.cssSnippet).toContain('background-image: url("walk-wave.spritesheet.svg");');
  });

  it("handles multi-actor v2 scenes with camera defs, blueprint defs, custom grid columns, and maxFrames cap", () => {
    const program = compileMultiActorV2();

    // Multi-row grid with camera clipPath defs
    const grid = renderSpriteSheetSvg(program, { fps: 12, columns: 4, maxFrames: 10 });
    assertWellFormedSvg(grid.svg);
    expect(grid.atlas.frameCount).toBe(10);
    expect(grid.atlas.columns).toBe(4);
    expect(grid.atlas.rows).toBe(3);
    expect(grid.atlas.totalWidth).toBe(480 * 4);
    expect(grid.atlas.totalHeight).toBe(270 * 3);
    expect(grid.atlas.frames[4]).toMatchObject({ index: 4, x: 0, y: 270 });
    expect(grid.atlas.frames[5]).toMatchObject({ index: 5, x: 480, y: 270 });
    expect(grid.cssSnippet).toContain("steps(1, end)");

    const gridIds = [...grid.svg.matchAll(/\bid="([^"]+)"/g)].map((m) => m[1]!);
    expect(new Set(gridIds).size).toBe(gridIds.length);
    // Ensure camera clip-path url(#...) references point to existing scoped IDs
    const idSet = new Set(gridIds);
    for (const ref of grid.svg.matchAll(/url\(#([^)]+)\)/g)) {
      expect(idSet.has(ref[1]!)).toBe(true);
    }

    // Blueprint style with <pattern> defs and custom dimensions
    const bp = renderSpriteSheetSvg(program, {
      fps: 6,
      columns: 3,
      maxFrames: 6,
      width: 240,
      height: 135,
      style: "blueprint"
    });
    assertWellFormedSvg(bp.svg);
    expect(bp.atlas.frameCount).toBe(6);
    expect(bp.atlas.columns).toBe(3);
    expect(bp.atlas.rows).toBe(2);
    expect(bp.cssSnippet).toContain("steps(3)");
    expect(bp.cssSnippet).toContain("steps(2)");
    const bpIds = [...bp.svg.matchAll(/\bid="([^"]+)"/g)].map((m) => m[1]!);
    expect(new Set(bpIds).size).toBe(bpIds.length);
  });
});

describe("Portable Motion JSON export", () => {
  it("exports schemaVersion, exact bone hierarchy, monotonic timestamps, and finite joints for v1", () => {
    const program = compileWalkWaveV1();
    const doc = renderMotionJson(program, { fps: 12, precision: 2 });

    expect(doc.schemaVersion).toBe(MOTION_SCHEMA_VERSION);
    expect(doc.meta.schemaVersion).toBe(MOTION_SCHEMA_VERSION);
    expect(doc.meta.durationMs).toBe(1500);
    expect(doc.meta.fps).toBe(12);
    expect(doc.meta.frameCount).toBe(doc.frames.length);
    expect(doc.meta.viewBox).toEqual({ width: 320, height: 240 });
    expect(doc.meta.actors).toHaveLength(1);
    expect(doc.skeleton).toEqual(STANDARD_SKELETON_BONES.map(([a, b]) => [a, b]));

    const skeletonJointSet = new Set<string>(doc.skeleton.flat());

    let prevTime = -1;
    for (let i = 0; i < doc.frames.length; i++) {
      const frame = doc.frames[i]!;
      expect(frame.index).toBe(i);
      expect(frame.timeMs).toBeGreaterThan(prevTime);
      prevTime = frame.timeMs;

      expect(frame.actors).toHaveLength(1);
      const actor = frame.actors[0]!;
      expect(actor.id).toBe("actor");
      expect(actor.phase).toBeGreaterThanOrEqual(0);
      expect(actor.phase).toBeLessThanOrEqual(1);
      expect(Number.isFinite(actor.facing)).toBe(true);
      expect(Number.isFinite(actor.gazeDir.x)).toBe(true);
      expect(Number.isFinite(actor.gazeDir.y)).toBe(true);

      // Every joint key in actor.joints must match the skeleton bone hierarchy exactly
      const jointKeys = new Set<string>(Object.keys(actor.joints));
      expect(jointKeys).toEqual(skeletonJointSet);
      for (const pt of Object.values(actor.joints)) {
        expect(Number.isFinite(pt.x)).toBe(true);
        expect(Number.isFinite(pt.y)).toBe(true);
      }

      expect(typeof actor.contacts.leftFoot).toBe("boolean");
      expect(typeof actor.contacts.rightFoot).toBe("boolean");
      expect(actor.bounds.width).toBeGreaterThan(0);
      expect(actor.bounds.height).toBeGreaterThan(0);
      expect(actor.bounds.maxX).toBeGreaterThanOrEqual(actor.bounds.minX);
      expect(actor.bounds.maxY).toBeGreaterThanOrEqual(actor.bounds.minY);
    }

    expect(doc.frames[0]!.timeMs).toBe(0);
    expect(doc.frames[doc.frames.length - 1]!.timeMs).toBe(1500);

    const raw = renderMotionJsonString(program, { fps: 12, precision: 2 });
    expect(raw).not.toMatch(/\b(NaN|Infinity)\b/);
    expect(JSON.parse(raw).schemaVersion).toBe(MOTION_SCHEMA_VERSION);
  });

  it("exports multi-actor v2 scenes with camera, props/addons, and callouts", () => {
    const program = compileMultiActorV2();
    const doc = renderMotionJson(program, { fps: 10, precision: 2 });

    expect(doc.meta.actors.map((a) => a.id)).toEqual(["alice", "bob"]);
    expect(doc.frames.every((f) => f.actors.length === 2)).toBe(true);
    expect(doc.frames.some((f) => f.camera !== undefined && f.camera.zoom >= 1)).toBe(true);
    expect(doc.frames.some((f) => f.callouts !== undefined && f.callouts.length > 0)).toBe(true);
  });

  it("resolves exact action boundary phase to 0 on the incoming action instead of stale phase 1", () => {
    const boundarySpec: AnimationSpec = {
      version: "stickman.animation/v1",
      canvas: { width: 320, height: 240, fps: 10 },
      durationMs: 1000,
      actor: { x: 160, groundY: 200, color: "#1e293b" },
      actions: [
        { action: "wave", startMs: 0, durationMs: 500 },
        { action: "cheer", startMs: 500, durationMs: 500 }
      ]
    };
    const program = compileAnimation(boundarySpec).program!;
    // fps = 11 -> 11 frames (0..10), so frame index 5 lands at exact timeMs = 500 and index 10 at 1000
    const doc = renderMotionJson(program, { fps: 11, precision: 4 });
    const atBoundary = doc.frames.find((f) => Math.abs(f.timeMs - 500) < 1e-6);
    expect(atBoundary).toBeDefined();
    expect(atBoundary!.actors[0]!.action).toBe("cheer");
    expect(atBoundary!.actors[0]!.phase).toBe(0);

    const atEnd = doc.frames[doc.frames.length - 1]!;
    expect(atEnd.timeMs).toBe(1000);
    expect(atEnd.actors[0]!.action).toBe("cheer");
    expect(atEnd.actors[0]!.phase).toBe(1);
  });

  it("rejects invalid numeric options with RangeError", () => {
    const program = compileWalkWaveV1();
    expect(() => renderLottieJson(program, { fps: 0 })).toThrow(RangeError);
    expect(() => renderSpriteSheetSvg(program, { columns: -2 })).toThrow(RangeError);
    expect(() => renderMotionJson(program, { fps: Number.NaN })).toThrow(RangeError);
  });
});
