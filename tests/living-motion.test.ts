import { describe, expect, it } from "vitest";
import { compileAnimation, sampleAnimation } from "../src/compiler.js";
import type { AnimationSpec, ChoreographInput, SampledActorFrame, SampledFrame, Segment } from "../src/contract.js";
import {
  applyLivingMotion,
  applyLivingMotionToActor,
  resolveLivingMotionConfig,
  type LivingMotionPreset
} from "../src/secondary-motion.js";
import {
  applyProceduralLookAt,
  blendActorFramesMasked,
  blendTransitionFrames,
  computeLayerWeight,
  computeTransitionCurve,
  type LayerMask
} from "../src/motion-layers.js";

function segById(segments: readonly Segment[], id: string): Segment {
  const seg = segments.find((s) => s.id === id);
  if (!seg) throw new Error(`Missing segment "${id}"`);
  return seg;
}

function segLen(seg: Segment): number {
  return Math.hypot(seg.x2 - seg.x1, seg.y2 - seg.y1);
}

function assertBoneLengthsPreserved(
  original: { head: { x: number; y: number }; segments: Segment[] },
  modified: { head: { x: number; y: number }; segments: Segment[] },
  tolerance = 1e-3
): void {
  expect(modified.segments).toHaveLength(original.segments.length);
  for (const origSeg of original.segments) {
    const modSeg = segById(modified.segments, origSeg.id);
    expect(segLen(modSeg)).toBeCloseTo(segLen(origSeg), 2);
    expect(Math.abs(segLen(modSeg) - segLen(origSeg))).toBeLessThanOrEqual(tolerance);
  }

  const origTorso = segById(original.segments, "torso");
  const modTorso = segById(modified.segments, "torso");
  const origNeck = Math.hypot(original.head.x - origTorso.x2, original.head.y - origTorso.y2);
  const modNeck = Math.hypot(modified.head.x - modTorso.x2, modified.head.y - modTorso.y2);
  expect(Math.abs(modNeck - origNeck)).toBeLessThanOrEqual(tolerance);

  // Check elbow and knee joint continuity (zero detachment)
  const pairs: readonly [string, string][] = [
    ["left-upper-arm", "left-forearm"],
    ["right-upper-arm", "right-forearm"],
    ["left-thigh", "left-shin"],
    ["right-thigh", "right-shin"]
  ];
  for (const [parentId, childId] of pairs) {
    const p = segById(modified.segments, parentId);
    const c = segById(modified.segments, childId);
    expect(Math.hypot(p.x2 - c.x1, p.y2 - c.y1)).toBeLessThan(1e-4);
  }
}

function makeSyntheticActor(opts: {
  id?: string;
  x?: number;
  groundY?: number;
  pelvisY?: number;
  facing?: number;
  torsoAngle?: number;
  rightArmUp?: boolean;
  leftArmUp?: boolean;
  leftFootX?: number;
  leftFootY?: number;
  rightFootX?: number;
  rightFootY?: number;
}): SampledActorFrame {
  const groundY = opts.groundY ?? 300;
  const x = opts.x ?? 200;
  const pelvisY = opts.pelvisY ?? groundY - 68;
  const torsoLen = 45;
  const neckLen = 16.5;
  const armLen = 28;
  const legLen = 36;
  const tAng = opts.torsoAngle ?? 0;

  const pelvis = { x, y: pelvisY };
  const chest = {
    x: pelvis.x + Math.sin(tAng) * torsoLen,
    y: pelvis.y - Math.cos(tAng) * torsoLen
  };
  const head = {
    x: chest.x + Math.sin(tAng) * neckLen,
    y: chest.y - Math.cos(tAng) * neckLen
  };

  const buildArm = (up: boolean, sideSign: number) => {
    const uAng = up ? sideSign * 2.2 : sideSign * 0.25;
    const bend = up ? sideSign * 0.7 : sideSign * 0.15;
    const elbow = { x: chest.x + Math.sin(uAng) * armLen, y: chest.y + Math.cos(uAng) * armLen };
    const hand = { x: elbow.x + Math.sin(uAng + bend) * armLen, y: elbow.y + Math.cos(uAng + bend) * armLen };
    return { elbow, hand };
  };

  const solveLeg = (footX: number, footY: number, pole: number) => {
    const dx = footX - pelvis.x;
    const dy = footY - pelvis.y;
    const rawD = Math.hypot(dx, dy);
    const d = Math.min(legLen * 2 - 1e-4, Math.max(1e-4, rawD));
    const ux = rawD > 1e-6 ? dx / rawD : 0;
    const uy = rawD > 1e-6 ? dy / rawD : 1;
    const a = d / 2;
    const h = Math.sqrt(Math.max(0, legLen * legLen - a * a));
    const knee = { x: pelvis.x + ux * a + uy * h * pole, y: pelvis.y + uy * a - ux * h * pole };
    const foot = { x: pelvis.x + ux * d, y: pelvis.y + uy * d };
    return { knee, foot };
  };

  const facing = opts.facing ?? 1;
  const lArm = buildArm(Boolean(opts.leftArmUp), -1);
  const rArm = buildArm(Boolean(opts.rightArmUp), 1);
  const lLeg = solveLeg(opts.leftFootX ?? x - 10, opts.leftFootY ?? groundY, facing >= 0 ? 1 : -1);
  const rLeg = solveLeg(opts.rightFootX ?? x + 10, opts.rightFootY ?? groundY, facing >= 0 ? 1 : -1);

  return {
    id: opts.id ?? "actor-1",
    action: "idle",
    x,
    groundY,
    head,
    facing,
    gazeDir: { x: facing >= 0 ? 1 : -1, y: 0 },
    color: "#202124",
    scale: 1,
    zIndex: 0,
    segments: [
      { id: "torso", x1: pelvis.x, y1: pelvis.y, x2: chest.x, y2: chest.y },
      { id: "left-upper-arm", x1: chest.x, y1: chest.y, x2: lArm.elbow.x, y2: lArm.elbow.y },
      { id: "left-forearm", x1: lArm.elbow.x, y1: lArm.elbow.y, x2: lArm.hand.x, y2: lArm.hand.y },
      { id: "right-upper-arm", x1: chest.x, y1: chest.y, x2: rArm.elbow.x, y2: rArm.elbow.y },
      { id: "right-forearm", x1: rArm.elbow.x, y1: rArm.elbow.y, x2: rArm.hand.x, y2: rArm.hand.y },
      { id: "left-thigh", x1: pelvis.x, y1: pelvis.y, x2: lLeg.knee.x, y2: lLeg.knee.y },
      { id: "left-shin", x1: lLeg.knee.x, y1: lLeg.knee.y, x2: lLeg.foot.x, y2: lLeg.foot.y },
      { id: "right-thigh", x1: pelvis.x, y1: pelvis.y, x2: rLeg.knee.x, y2: rLeg.knee.y },
      { id: "right-shin", x1: rLeg.knee.x, y1: rLeg.knee.y, x2: rLeg.foot.x, y2: rLeg.foot.y }
    ]
  };
}

describe("secondary-motion: deterministic living physics layer", () => {
  const walkJumpSpec: AnimationSpec = {
    version: "stickman.animation/v1",
    canvas: { width: 640, height: 360, fps: 30 },
    durationMs: 3200,
    actor: { x: 140, groundY: 290, color: "#202124" },
    targets: { dest: { x: 420, y: 290 } },
    actions: [
      { action: "walk", startMs: 0, durationMs: 1800, target: "dest" },
      { action: "jump", startMs: 1800, durationMs: 1000 }
    ]
  };

  it("returns null config and exact original pose for undefined and 'none'", () => {
    expect(resolveLivingMotionConfig(undefined)).toBeNull();
    expect(resolveLivingMotionConfig("none")).toBeNull();
    expect(resolveLivingMotionConfig({ preset: "none" })).toBeNull();

    const compiled = compileAnimation(walkJumpSpec);
    expect(compiled.valid).toBe(true);
    const program = compiled.program!;
    const sampleAt = (t: number) => sampleAnimation(program, t);

    for (const t of [0, 450, 1200, 2300, 3200]) {
      const base = sampleAt(t);
      expect(applyLivingMotion(sampleAt, t, walkJumpSpec.durationMs, undefined)).toEqual(base);
      expect(applyLivingMotion(sampleAt, t, walkJumpSpec.durationMs, "none")).toEqual(base);
      expect(applyLivingMotion(sampleAt, t, walkJumpSpec.durationMs, { preset: "none" })).toEqual(base);
    }
  });

  it("is 100% deterministic and scrub-invariant across random-access timestamps", () => {
    const compiled = compileAnimation(walkJumpSpec);
    expect(compiled.valid).toBe(true);
    const program = compiled.program!;
    const sampleAt = (t: number) => sampleAnimation(program, t);

    const forwardTimes = [0, 333, 700, 1150, 1790, 2250, 2600, 3000];
    const forwardFrames = forwardTimes.map((t) =>
      applyLivingMotion(sampleAt, t, walkJumpSpec.durationMs, "expressive")
    );

    // Scrub backwards and in scrambled order; results must match bit-for-bit
    const scrambledIndices = [5, 1, 7, 0, 4, 2, 6, 3];
    for (const idx of scrambledIndices) {
      const t = forwardTimes[idx]!;
      const scrubbed = applyLivingMotion(sampleAt, t, walkJumpSpec.durationMs, "expressive");
      expect(scrubbed).toEqual(forwardFrames[idx]);
    }
  });

  it("preserves exact bone lengths and joint connectivity across all presets", () => {
    const compiled = compileAnimation(walkJumpSpec);
    expect(compiled.valid).toBe(true);
    const program = compiled.program!;
    const sampleAt = (t: number) => sampleAnimation(program, t);

    const presets: readonly LivingMotionPreset[] = ["subtle", "expressive", "snappy", "cartoon"];
    const sampleTimes = [0, 250, 600, 950, 1400, 1850, 2250, 2550, 2750, 3100];

    for (const preset of presets) {
      let totalDisplacement = 0;
      for (const t of sampleTimes) {
        const orig = sampleAt(t);
        const mod = applyLivingMotion(sampleAt, t, walkJumpSpec.durationMs, preset);
        assertBoneLengthsPreserved(orig, mod, 1e-2);
        totalDisplacement += Math.hypot(mod.head.x - orig.head.x, mod.head.y - orig.head.y);
      }
      // Verify the preset genuinely introduces living motion rather than being a no-op
      expect(totalDisplacement).toBeGreaterThan(1.0);
    }
  });

  it("de-synchronizes breathing phases across multiple actors so they don't breathe in unison", () => {
    const multiSpec: ChoreographInput = {
      version: "stickman.animation/v2",
      canvas: { width: 800, height: 450, fps: 30 },
      durationMs: 3000,
      actors: [
        { id: "alice", x: 250, actions: [{ action: "idle", startMs: 0, durationMs: 3000 }] },
        { id: "bob", x: 550, actions: [{ action: "idle", startMs: 0, durationMs: 3000 }] }
      ]
    };
    const compiled = compileAnimation(multiSpec);
    expect(compiled.valid).toBe(true);
    const program = compiled.program!;
    const sampleAt = (t: number) => sampleAnimation(program, t);

    const config = { preset: "expressive" as const, breathing: 1.2, microDrift: 0, followThrough: 0, overshoot: 0, momentumLean: 0, headLag: 0, settleCushion: 0 };

    const deltasA: number[] = [];
    const deltasB: number[] = [];
    for (let t = 200; t <= 2600; t += 200) {
      const raw = sampleAt(t);
      const living = applyLivingMotion(sampleAt, t, 3000, config);
      const rawA = raw.actors!.find((a) => a.id === "alice")!;
      const rawB = raw.actors!.find((a) => a.id === "bob")!;
      const livA = living.actors!.find((a) => a.id === "alice")!;
      const livB = living.actors!.find((a) => a.id === "bob")!;

      assertBoneLengthsPreserved(rawA, livA, 1e-2);
      assertBoneLengthsPreserved(rawB, livB, 1e-2);

      const rawShA = segById(rawA.segments, "right-upper-arm").y1;
      const livShA = segById(livA.segments, "right-upper-arm").y1;
      const rawShB = segById(rawB.segments, "right-upper-arm").y1;
      const livShB = segById(livB.segments, "right-upper-arm").y1;

      deltasA.push(livShA - rawShA);
      deltasB.push(livShB - rawShB);
    }

    // Both actors visibly breathe, and their phase offsets differ meaningfully
    const maxAbsA = Math.max(...deltasA.map(Math.abs));
    const maxAbsB = Math.max(...deltasB.map(Math.abs));
    expect(maxAbsA).toBeGreaterThan(0.3);
    expect(maxAbsB).toBeGreaterThan(0.3);

    const maxPhaseDiff = Math.max(...deltasA.map((d, i) => Math.abs(d - deltasB[i]!)));
    expect(maxPhaseDiff).toBeGreaterThan(0.3);
  });

  it("applies landing settle cushion without pushing feet below ground or breaking leg bones", () => {
    const groundY = 300;
    const durationMs = 1000;

    // Synthetic jump landing: airborne descending from t=0..500, touches down at t=500 and holds on ground
    const sampleJumpActor = (t: number): SampledActorFrame => {
      const clampedT = Math.max(0, Math.min(durationMs, t));
      let lift = 0;
      if (clampedT < 500) {
        const u = clampedT / 500;
        // Parabolic descent: peaks at t=250 (lift=60), lands at t=500 (lift=0)
        lift = 60 * Math.sin(Math.PI * u);
      }
      const footY = groundY - lift;
      const pelvisY = groundY - 68 - lift;
      return makeSyntheticActor({
        id: "jumper",
        x: 240,
        groundY,
        pelvisY,
        leftFootX: 230,
        leftFootY: footY,
        rightFootX: 250,
        rightFootY: footY
      });
    };

    const cfg = resolveLivingMotionConfig({
      preset: "expressive",
      breathing: 0,
      microDrift: 0,
      settleCushion: 1.2
    })!;

    // Right after landing (t = 533ms), pelvis should dip downward (larger y) as a settle cushion
    const rawAfterLanding = sampleJumpActor(533);
    const cushionedAfterLanding = applyLivingMotionToActor(sampleJumpActor, 533, durationMs, cfg);

    const rawPelvisY = segById(rawAfterLanding.segments, "torso").y1;
    const cushionedPelvisY = segById(cushionedAfterLanding.segments, "torso").y1;
    expect(cushionedPelvisY).toBeGreaterThan(rawPelvisY + 1.0);

    // Check every timestamp around and after landing: feet never go below groundY, bone lengths stay exact
    for (let t = 400; t <= 750; t += 25) {
      const raw = sampleJumpActor(t);
      const out = applyLivingMotionToActor(sampleJumpActor, t, durationMs, cfg);
      assertBoneLengthsPreserved(raw, out, 1e-2);
      const lFootY = segById(out.segments, "left-shin").y2;
      const rFootY = segById(out.segments, "right-shin").y2;
      expect(lFootY).toBeLessThanOrEqual(groundY + 1e-4);
      expect(rFootY).toBeLessThanOrEqual(groundY + 1e-4);
    }
  });

  it("does not levitate floor-seated sit-floor pelvis above its authored height under livingMotion: 'cartoon'", () => {
    const baseSpec: ChoreographInput = {
      version: "stickman.animation/v2",
      canvas: { width: 800, height: 450, fps: 30 },
      durationMs: 2000,
      actors: [{ id: "sitter", x: "center", actions: [{ action: "sit-floor", startMs: 0, durationMs: 2000 }] }]
    };
    const compiled = compileAnimation(baseSpec);
    expect(compiled.valid, JSON.stringify(compiled.diagnostics)).toBe(true);
    const program = compiled.program!;
    const sampleAt = (t: number) => sampleAnimation(program, t);

    // Check timestamps where the actor is seated on the floor (pelvis near groundY)
    let checkedFloorSeated = 0;
    for (let t = 1100; t <= 1900; t += 100) {
      const authored = sampleAt(t);
      const living = applyLivingMotion(sampleAt, t, 2000, "cartoon");
      const authoredPelvisY = segById(authored.segments, "torso").y1;
      const livingPelvisY = segById(living.segments, "torso").y1;

      assertBoneLengthsPreserved(authored, living, 1e-2);
      expect(livingPelvisY).toBeLessThanOrEqual(authored.groundY + 1e-4);
      if (authoredPelvisY >= authored.groundY - 12) {
        checkedFloorSeated++;
        // Pelvis must never be lifted above its authored floor-seated height
        expect(livingPelvisY).toBeGreaterThanOrEqual(authoredPelvisY - 1e-4);
      }
    }
    expect(checkedFloorSeated).toBeGreaterThan(0);
  });
});

describe("motion-layers: masked blending, lookAt, and contact-matched transitions", () => {
  it("computes smoothstep C1 layer weights cleanly", () => {
    expect(computeLayerWeight(50, 100, 1000, 1, 200, 200)).toBe(0);
    expect(computeLayerWeight(1050, 100, 1000, 1, 200, 200)).toBe(0);
    expect(computeLayerWeight(100, 100, 1000, 1, 200, 200)).toBe(0);
    expect(computeLayerWeight(200, 100, 1000, 1, 200, 200)).toBeCloseTo(0.5, 5);
    expect(computeLayerWeight(500, 100, 1000, 0.8, 200, 200)).toBeCloseTo(0.8, 5);
    expect(computeLayerWeight(900, 100, 1000, 0.8, 200, 200)).toBeCloseTo(0.4, 5);
    expect(computeLayerWeight(1000, 100, 1000, 0.8, 200, 200)).toBe(0);

    // Overlapping blendIn + blendOut > span scales proportionally without crashing
    expect(computeLayerWeight(300, 100, 500, 1, 400, 400)).toBeCloseTo(1, 5);
    expect(computeLayerWeight(100, 100, 500, 1, 0, 0)).toBe(1);
  });

  it("attaches upperBody, rightArm, leftArm, and head overlays onto a moving base actor without detaching joints or distorting legs", () => {
    // Base actor is walking at x=420 with a wide stride and forward lean
    const baseWalk = makeSyntheticActor({
      id: "walker",
      x: 420,
      groundY: 300,
      pelvisY: 234,
      torsoAngle: 0.14,
      rightArmUp: false,
      leftArmUp: false,
      leftFootX: 398,
      leftFootY: 300,
      rightFootX: 444,
      rightFootY: 292
    });

    // Overlay actor is standing far away at x=120 waving right arm up & tilting head
    const waveOverlay = makeSyntheticActor({
      id: "waver",
      x: 120,
      groundY: 300,
      pelvisY: 232,
      torsoAngle: -0.08,
      rightArmUp: true,
      leftArmUp: true,
      leftFootX: 112,
      leftFootY: 300,
      rightFootX: 128,
      rightFootY: 300
    });
    waveOverlay.gazeDir = { x: -0.707, y: -0.707 };

    const masks: readonly LayerMask[] = ["rightArm", "leftArm", "bothArms", "upperBody", "head", "torso"];
    for (const mask of masks) {
      const blended = blendActorFramesMasked(baseWalk, waveOverlay, mask, 1.0);
      assertBoneLengthsPreserved(baseWalk, blended, 1e-2);

      // Legs must remain 100% identical to baseWalk (zero distortion)
      for (const legSegId of ["left-thigh", "left-shin", "right-thigh", "right-shin"]) {
        expect(segById(blended.segments, legSegId)).toEqual(segById(baseWalk.segments, legSegId));
      }

      // Shoulders stay attached to the moving base actor's chest (near x=420, NOT pulled to x=120!)
      const blendedTorso = segById(blended.segments, "torso");
      const rUpper = segById(blended.segments, "right-upper-arm");
      const lUpper = segById(blended.segments, "left-upper-arm");
      expect(Math.hypot(rUpper.x1 - blendedTorso.x2, rUpper.y1 - blendedTorso.y2)).toBeLessThan(1e-4);
      expect(Math.hypot(lUpper.x1 - blendedTorso.x2, lUpper.y1 - blendedTorso.y2)).toBeLessThan(1e-4);
      expect(rUpper.x1).toBeGreaterThan(380);
    }

    // Specifically verify rightArm overlay lifts the right hand up while keeping left arm untouched
    const rightArmOnly = blendActorFramesMasked(baseWalk, waveOverlay, "rightArm", 1.0);
    expect(segById(rightArmOnly.segments, "right-forearm").y2).toBeLessThan(
      segById(baseWalk.segments, "right-forearm").y2 - 20
    );
    expect(segById(rightArmOnly.segments, "left-forearm").y2).toBeCloseTo(
      segById(baseWalk.segments, "left-forearm").y2,
      3
    );

    // Specifically verify leftArm overlay lifts the left hand up while keeping right arm untouched
    const leftArmOnly = blendActorFramesMasked(baseWalk, waveOverlay, "leftArm", 1.0);
    expect(segById(leftArmOnly.segments, "left-forearm").y2).toBeLessThan(
      segById(baseWalk.segments, "left-forearm").y2 - 20
    );
    expect(segById(leftArmOnly.segments, "right-forearm").y2).toBeCloseTo(
      segById(baseWalk.segments, "right-forearm").y2,
      3
    );

    // Specifically verify head overlay blends gazeDir
    const headOnly = blendActorFramesMasked(baseWalk, waveOverlay, "head", 1.0);
    expect(headOnly.gazeDir?.x).toBeCloseTo(waveOverlay.gazeDir.x, 2);
    expect(headOnly.gazeDir?.y).toBeCloseTo(waveOverlay.gazeDir.y, 2);
  });

  it("rotates gazeDir, facing, and head smoothly toward left, right, up, and down targets", () => {
    const base = makeSyntheticActor({ id: "observer", x: 300, groundY: 300, facing: 1 });

    const lookLeft = applyProceduralLookAt(base, { x: 80, y: base.head.y }, { weight: 1, headTrack: 1, torsoTrack: 0.3 });
    const lookRight = applyProceduralLookAt(base, { x: 520, y: base.head.y }, { weight: 1, headTrack: 1, torsoTrack: 0.3 });
    const lookUp = applyProceduralLookAt(base, { x: 340, y: base.head.y - 160 }, { weight: 1, headTrack: 1, torsoTrack: 0.3 });
    const lookDown = applyProceduralLookAt(base, { x: 340, y: base.head.y + 160 }, { weight: 1, headTrack: 1, torsoTrack: 0.3 });

    for (const pose of [lookLeft, lookRight, lookUp, lookDown]) {
      assertBoneLengthsPreserved(base, pose, 1e-2);
      expect(Math.hypot(pose.gazeDir!.x, pose.gazeDir!.y)).toBeCloseTo(1, 4);
    }

    // Left vs Right gaze, facing, and head horizontal shift
    expect(lookLeft.gazeDir!.x).toBeLessThan(-0.95);
    expect(lookLeft.facing!).toBeLessThan(0);
    expect(lookLeft.head.x).toBeLessThan(base.head.x);

    expect(lookRight.gazeDir!.x).toBeGreaterThan(0.95);
    expect(lookRight.facing!).toBeGreaterThan(0);
    expect(lookRight.head.x).toBeGreaterThan(base.head.x);

    // Up vs Down vertical gaze
    expect(lookUp.gazeDir!.y).toBeLessThan(-0.85);
    expect(lookDown.gazeDir!.y).toBeGreaterThan(0.85);

    // Partial weight interpolates smoothly between base and full lookAt
    const halfLeft = applyProceduralLookAt(base, { x: 80, y: base.head.y }, { weight: 0.5, headTrack: 1, torsoTrack: 0.3 });
    expect(halfLeft.head.x).toBeLessThan(base.head.x);
    expect(halfLeft.head.x).toBeGreaterThan(lookLeft.head.x);
  });

  it("prevents planted foot slip in contact-matched transitions compared to linear blending and preserves leg bone lengths", () => {
    expect(computeTransitionCurve(0, "linear")).toBe(0);
    expect(computeTransitionCurve(1, "linear")).toBe(1);
    expect(computeTransitionCurve(0.5, "smooth")).toBeCloseTo(0.5, 5);
    expect(computeTransitionCurve(0.25, "snappy")).toBeGreaterThan(0.5);
    expect(computeTransitionCurve(0.5, "contact-matched")).toBeCloseTo(0.5, 5);

    const groundY = 300;
    // prev: left foot firmly planted at x=190, y=300; right foot slightly lifted swinging
    const prev = makeSyntheticActor({
      id: "runner",
      x: 200,
      groundY,
      pelvisY: 234,
      leftFootX: 190,
      leftFootY: groundY,
      rightFootX: 214,
      rightFootY: groundY - 12
    });
    // next: actor moved forward to x=226, left foot now at x=216, right foot planted at x=236
    const next = makeSyntheticActor({
      id: "runner",
      x: 226,
      groundY,
      pelvisY: 234,
      leftFootX: 216,
      leftFootY: groundY,
      rightFootX: 236,
      rightFootY: groundY
    });

    // Measure planted left foot horizontal slip during the loaded first half of the transition (alpha = 0.4)
    const linearMid = blendTransitionFrames(prev, next, 0.4, "linear");
    const contactMid = blendTransitionFrames(prev, next, 0.4, "contact-matched");

    const prevLeftFootX = segById(prev.segments, "left-shin").x2;
    const linearLeftSlip = Math.abs(segById(linearMid.segments, "left-shin").x2 - prevLeftFootX);
    const contactLeftSlip = Math.abs(segById(contactMid.segments, "left-shin").x2 - prevLeftFootX);

    expect(linearLeftSlip).toBeGreaterThan(5);
    expect(contactLeftSlip).toBeLessThan(0.5);
    expect(contactLeftSlip).toBeLessThan(linearLeftSlip);

    // Check bone length preservation and floor safety across full alpha sweep for all modes
    const modes = ["linear", "smooth", "snappy", "contact-matched"] as const;
    for (const mode of modes) {
      for (const alpha of [0, 0.2, 0.4, 0.6, 0.8, 1]) {
        const frame = blendTransitionFrames(prev, next, alpha, mode, { vx: 20, vy: 0 }, { vx: 10, vy: 0 });
        assertBoneLengthsPreserved(prev, frame, 1e-2);
        expect(segById(frame.segments, "left-shin").y2).toBeLessThanOrEqual(groundY + 1e-4);
        expect(segById(frame.segments, "right-shin").y2).toBeLessThanOrEqual(groundY + 1e-4);
      }
    }

    // Verify Hermite velocity continuity influences midpoint trajectory
    const noVel = blendTransitionFrames(prev, next, 0.25, "smooth");
    const withPosVel = blendTransitionFrames(prev, next, 0.25, "smooth", { vx: 40, vy: 0 }, { vx: 0, vy: 0 });
    expect(withPosVel.x).toBeGreaterThan(noVel.x + 2);
  });

  it("maps a rigidly clockwise-rotated torso+arm onto an upright base with correct torso-relative angle sign", () => {
    const base = makeSyntheticActor({ id: "upright", x: 240, groundY: 300, torsoAngle: 0 });
    const overlay = makeSyntheticActor({ id: "tilted", x: 240, groundY: 300, torsoAngle: 0.4 });

    // Place overlay right arm rigidly rotated clockwise by +0.4 rad (torsoAngle=+0.4 => uAngle=-0.4)
    const oTorso = segById(overlay.segments, "torso");
    const oChest = { x: oTorso.x2, y: oTorso.y2 };
    const uAngleIn = -0.4;
    const armLen = 28;
    const oElbow = { x: oChest.x + Math.sin(uAngleIn) * armLen, y: oChest.y + Math.cos(uAngleIn) * armLen };
    const oHand = { x: oElbow.x + Math.sin(uAngleIn) * armLen, y: oElbow.y + Math.cos(uAngleIn) * armLen };
    overlay.segments = overlay.segments.map((s) => {
      if (s.id === "right-upper-arm") return { ...s, x1: oChest.x, y1: oChest.y, x2: oElbow.x, y2: oElbow.y };
      if (s.id === "right-forearm") return { ...s, x1: oElbow.x, y1: oElbow.y, x2: oHand.x, y2: oHand.y };
      return s;
    });

    const blended = blendActorFramesMasked(base, overlay, "rightArm", 1.0);
    assertBoneLengthsPreserved(base, blended, 1e-2);

    const rUa = segById(blended.segments, "right-upper-arm");
    const outUAngle = Math.atan2(rUa.x2 - rUa.x1, rUa.y2 - rUa.y1);
    // Rigidly rotating back from torsoAngle=+0.4 to upright torsoAngle=0 must map uAngle=-0.4 to ~0 (not -0.8)
    expect(outUAngle).toBeCloseTo(0, 3);
  });
});
