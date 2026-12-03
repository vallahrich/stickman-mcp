import { describe, expect, it } from "vitest";
import {
  CONTRACT_VERSION,
  CONTRACT_VERSION_V2,
  type AnimationSpec,
  type AnimationSpecV2,
  type SampledActorFrame,
  type Segment
} from "../src/contract.js";
import { animationSchema, animationSchemaV2 } from "../src/contract-schema.js";
import { compileAnimation, sampleAnimation, validateAnimation } from "../src/compiler.js";
import { choreographAnimation } from "../src/choreograph.js";
import { renderAnimatedSvg, renderHtml, renderSvgFrame } from "../src/render.js";
import { critiqueAnimation, enhanceAnimationSpec, evaluateAnimationQuality } from "../src/critic.js";

function segmentLengths(segments: readonly Segment[]): Map<string, number> {
  return new Map(segments.map((s) => [s.id, Math.hypot(s.x2 - s.x1, s.y2 - s.y1)]));
}

function assertBoneLengthsPreserved(
  actual: readonly Segment[],
  reference: readonly Segment[],
  tol = 0.05
): void {
  const actMap = segmentLengths(actual);
  const refMap = segmentLengths(reference);
  expect(actMap.size).toBe(refMap.size);
  for (const [id, expectedLen] of refMap.entries()) {
    const got = actMap.get(id);
    expect(got, `missing segment ${id}`).toBeDefined();
    expect(Math.abs(got! - expectedLen), `bone length drift on ${id}`).toBeLessThanOrEqual(tol);
  }
}

function assertAboveFloor(segments: readonly Segment[], groundY: number, tol = 0.05): void {
  for (const seg of segments) {
    expect(seg.y1, `${seg.id}.y1 below floor`).toBeLessThanOrEqual(groundY + tol);
    expect(seg.y2, `${seg.id}.y2 below floor`).toBeLessThanOrEqual(groundY + tol);
  }
}

function getSeg(segments: readonly Segment[], id: string): Segment {
  const seg = segments.find((s) => s.id === id);
  if (!seg) throw new Error(`Missing segment ${id}`);
  return seg;
}

describe("Wave 2A: v0.4.0 Motion Engine Integration", () => {
  describe("1. Contract schema & validation (v1 + v2)", () => {
    it("accepts livingMotion, layers, lookAt, transitionMode, motionAccents on v1 specs", () => {
      const spec: AnimationSpec = {
        version: CONTRACT_VERSION,
        canvas: { width: 640, height: 360, fps: 30 },
        durationMs: 2200,
        actor: {
          x: 120,
          groundY: 290,
          color: "#202124",
          livingMotion: "subtle",
          transitionMode: "contact-matched",
          layers: [{ id: "wave-arm", action: "wave", mask: "rightArm", startMs: 200, endMs: 1800, weight: 0.9 }],
          lookAt: { target: { kind: "point", x: 520, y: 140 }, weight: 0.85, headTrack: 0.8, torsoTrack: 0.25 }
        },
        targets: { dest: { x: 420, y: 290 } },
        livingMotion: { preset: "expressive", breathing: 0.7 },
        transitionMode: "smooth",
        motionAccents: { trails: true, impacts: true, dynamicShadow: true, intensity: 1.1 },
        actions: [
          {
            action: "walk",
            startMs: 0,
            durationMs: 1600,
            target: "dest",
            transitionMode: "contact-matched",
            lookAt: { target: { kind: "point", x: 520, y: 150 }, weight: 0.7 }
          },
          { action: "wave", startMs: 1600, durationMs: 600, blendMs: 180, transitionMode: "snappy" }
        ]
      };

      const validation = validateAnimation(spec);
      expect(validation.valid, JSON.stringify(validation.diagnostics)).toBe(true);
      expect(animationSchema.properties.livingMotion).toBeDefined();
      expect(animationSchema.properties.motionAccents).toBeDefined();
      expect(animationSchema.properties.layers).toBeDefined();
      expect(animationSchema.properties.lookAt).toBeDefined();
      expect(animationSchema.properties.transitionMode).toBeDefined();
    });

    it("accepts livingMotion, layers, lookAt, transitionMode, motionAccents on v2 specs", () => {
      const res = choreographAnimation({
        version: CONTRACT_VERSION_V2,
        canvas: { width: 800, height: 450, fps: 30 },
        durationMs: 2400,
        livingMotion: "expressive",
        transitionMode: "contact-matched",
        motionAccents: true,
        actors: [
          {
            id: "a",
            x: "left",
            livingMotion: "subtle",
            layers: [{ action: "wave", mask: "rightArm", startMs: 0, endMs: 1800, loop: true }],
            actions: [{ action: "walk", to: "right", durationMs: 2000, transitionMode: "smooth" }]
          },
          {
            id: "b",
            x: "center",
            livingMotion: "none",
            lookAt: { target: { kind: "actor", actorId: "a", part: "head" }, weight: 1, headTrack: 0.9, torsoTrack: 0.3 },
            actions: [{ action: "idle", durationMs: 2000 }]
          }
        ]
      });

      expect(res.valid, JSON.stringify(res.diagnostics)).toBe(true);
      expect(res.spec?.livingMotion).toBe("expressive");
      expect(res.spec?.transitionMode).toBe("contact-matched");
      expect(res.spec?.motionAccents).toBe(true);
      expect(res.spec?.actors[0]?.layers).toHaveLength(1);
      expect(res.spec?.actors[1]?.lookAt?.target).toEqual({ kind: "actor", actorId: "a", part: "head" });
      expect(animationSchemaV2.properties.livingMotion).toBeDefined();
      expect(animationSchemaV2.properties.motionAccents).toBeDefined();
    });

    it("rejects invalid v0.4 field values cleanly", () => {
      const badV1 = validateAnimation({
        version: CONTRACT_VERSION,
        canvas: { width: 640, height: 360, fps: 30 },
        durationMs: 1000,
        livingMotion: "invalid-preset",
        transitionMode: "elastic",
        layers: [{ action: "wave", mask: "leftLeg" }],
        lookAt: { target: { kind: "point", x: 100 } },
        motionAccents: { intensity: 99 },
        actions: [{ action: "wave", startMs: 0, durationMs: 800 }]
      });
      expect(badV1.valid).toBe(false);
      const codes = new Set(badV1.diagnostics.map((d) => d.code));
      expect(codes.has("invalid_living_motion")).toBe(true);
      expect(codes.has("invalid_transition_mode")).toBe(true);
      expect(codes.has("invalid_layer_mask")).toBe(true);
      expect(codes.has("invalid_look_at_target")).toBe(true);
      expect(codes.has("out_of_range")).toBe(true);
    });
  });

  describe("2. Additive masked motion layers (walk + rightArm wave)", () => {
    it("v1: walk with rightArm wave layer keeps walking legs, attaches arm to shoulder, preserves bone lengths", () => {
      const baseSpec: AnimationSpec = {
        version: CONTRACT_VERSION,
        canvas: { width: 640, height: 360, fps: 30 },
        durationMs: 2000,
        actor: { x: 120, groundY: 290 },
        targets: { end: { x: 460, y: 290 } },
        actions: [{ action: "walk", startMs: 0, durationMs: 2000, target: "end" }]
      };
      const layeredSpec: AnimationSpec = {
        ...baseSpec,
        layers: [{ action: "wave", mask: "rightArm", startMs: 0, endMs: 2000, weight: 1, loop: true }]
      };

      const baseComp = compileAnimation(baseSpec);
      const layeredComp = compileAnimation(layeredSpec);
      expect(baseComp.valid, JSON.stringify(baseComp.diagnostics)).toBe(true);
      expect(layeredComp.valid, JSON.stringify(layeredComp.diagnostics)).toBe(true);

      let maxRightHandDiff = 0;
      for (const t of [400, 700, 1000, 1300, 1600]) {
        const baseFrame = sampleAnimation(baseComp.program!, t);
        const layeredFrame = sampleAnimation(layeredComp.program!, t);

        // Legs must remain identical to base walking legs
        for (const legId of ["left-thigh", "left-shin", "right-thigh", "right-shin"]) {
          const bSeg = getSeg(baseFrame.segments, legId);
          const lSeg = getSeg(layeredFrame.segments, legId);
          expect(lSeg.x1).toBeCloseTo(bSeg.x1, 4);
          expect(lSeg.y1).toBeCloseTo(bSeg.y1, 4);
          expect(lSeg.x2).toBeCloseTo(bSeg.x2, 4);
          expect(lSeg.y2).toBeCloseTo(bSeg.y2, 4);
        }

        // Right arm must stay attached to chest/shoulder of walking torso (within shoulder half-width)
        const torso = getSeg(layeredFrame.segments, "torso");
        const rUpper = getSeg(layeredFrame.segments, "right-upper-arm");
        const rFore = getSeg(layeredFrame.segments, "right-forearm");
        expect(Math.hypot(rUpper.x1 - torso.x2, rUpper.y1 - torso.y2)).toBeLessThan(12);
        expect(rFore.x1).toBeCloseTo(rUpper.x2, 4);
        expect(rFore.y1).toBeCloseTo(rUpper.y2, 4);

        // Bone lengths strictly preserved
        assertBoneLengthsPreserved(layeredFrame.segments, baseFrame.segments, 0.05);
        assertAboveFloor(layeredFrame.segments, layeredFrame.groundY, 0.05);

        const bHand = getSeg(baseFrame.segments, "right-forearm");
        const diff = Math.hypot(rFore.x2 - bHand.x2, rFore.y2 - bHand.y2);
        if (diff > maxRightHandDiff) maxRightHandDiff = diff;
      }

      // Waving right arm must visibly diverge from plain walk arm swing
      expect(maxRightHandDiff).toBeGreaterThan(15);
    });

    it("v2: actor walk with rightArm wave layer preserves walking legs and bone lengths", () => {
      const baseRes = choreographAnimation({
        version: CONTRACT_VERSION_V2,
        canvas: { width: 800, height: 450, fps: 30 },
        durationMs: 2000,
        actors: [{ id: "walker", x: "left", actions: [{ action: "walk", to: "right", durationMs: 2000 }] }]
      });
      const layeredRes = choreographAnimation({
        version: CONTRACT_VERSION_V2,
        canvas: { width: 800, height: 450, fps: 30 },
        durationMs: 2000,
        actors: [
          {
            id: "walker",
            x: "left",
            layers: [{ action: "wave", mask: "rightArm", weight: 1, loop: true }],
            actions: [{ action: "walk", to: "right", durationMs: 2000 }]
          }
        ]
      });
      expect(baseRes.valid).toBe(true);
      expect(layeredRes.valid).toBe(true);

      let maxRightHandDiff = 0;
      for (const t of [400, 800, 1200, 1600]) {
        const b = sampleAnimation(baseRes.program!, t);
        const l = sampleAnimation(layeredRes.program!, t);
        const bLShin = getSeg(b.segments, "left-shin");
        const lLShin = getSeg(l.segments, "left-shin");
        expect(lLShin.x2).toBeCloseTo(bLShin.x2, 4);
        expect(lLShin.y2).toBeCloseTo(bLShin.y2, 4);
        assertBoneLengthsPreserved(l.segments, b.segments, 0.05);
        const bHand = getSeg(b.segments, "right-forearm");
        const lHand = getSeg(l.segments, "right-forearm");
        maxRightHandDiff = Math.max(maxRightHandDiff, Math.hypot(lHand.x2 - bHand.x2, lHand.y2 - bHand.y2));
      }
      expect(maxRightHandDiff).toBeGreaterThan(15);
    });

    it("does not double-apply layer speed: non-looping speed: 2 over 1000ms finishes at 500ms (not 250ms)", () => {
      // v1 check
      const v1Comp = compileAnimation({
        version: CONTRACT_VERSION,
        canvas: { width: 640, height: 360, fps: 30 },
        durationMs: 1000,
        actor: { x: 240, groundY: 290 },
        layers: [
          {
            action: "jump",
            mask: "rightArm",
            startMs: 0,
            endMs: 1000,
            weight: 1,
            blendInMs: 0,
            blendOutMs: 0,
            loop: false,
            speed: 2
          }
        ],
        actions: [{ action: "idle", startMs: 0, durationMs: 1000 }]
      });
      expect(v1Comp.valid, JSON.stringify(v1Comp.diagnostics)).toBe(true);

      const v1At250 = getSeg(sampleAnimation(v1Comp.program!, 250).segments, "right-forearm");
      const v1At500 = getSeg(sampleAnimation(v1Comp.program!, 500).segments, "right-forearm");
      const v1At750 = getSeg(sampleAnimation(v1Comp.program!, 750).segments, "right-forearm");

      // At 250ms the clip should be at progress=0.5 (mid-clip), NOT already finished at 500ms pose
      expect(Math.hypot(v1At250.x2 - v1At500.x2, v1At250.y2 - v1At500.y2)).toBeGreaterThan(20);
      // By 500ms the clip has finished (progress=1.0), matching 750ms
      expect(Math.hypot(v1At500.x2 - v1At750.x2, v1At500.y2 - v1At750.y2)).toBeLessThan(1e-3);

      // v2 check
      const v2Res = choreographAnimation({
        version: CONTRACT_VERSION_V2,
        canvas: { width: 800, height: 450, fps: 30 },
        durationMs: 1000,
        actors: [
          {
            id: "a",
            x: "center",
            layers: [
              {
                action: "jump",
                mask: "rightArm",
                startMs: 0,
                endMs: 1000,
                weight: 1,
                blendInMs: 0,
                blendOutMs: 0,
                loop: false,
                speed: 2
              }
            ],
            actions: [{ action: "idle", durationMs: 1000 }]
          }
        ]
      });
      expect(v2Res.valid, JSON.stringify(v2Res.diagnostics)).toBe(true);

      const v2At250 = getSeg(sampleAnimation(v2Res.program!, 250).segments, "right-forearm");
      const v2At500 = getSeg(sampleAnimation(v2Res.program!, 500).segments, "right-forearm");
      const v2At750 = getSeg(sampleAnimation(v2Res.program!, 750).segments, "right-forearm");

      expect(Math.hypot(v2At250.x2 - v2At500.x2, v2At250.y2 - v2At500.y2)).toBeGreaterThan(20);
      expect(Math.hypot(v2At500.x2 - v2At750.x2, v2At500.y2 - v2At750.y2)).toBeLessThan(1e-3);
    });
  });

  describe("3. Procedural LookAt tracking across actors and props", () => {
    it("v2: actor B tracks actor A's head dynamically as actor A walks past B", () => {
      const res = choreographAnimation({
        version: CONTRACT_VERSION_V2,
        canvas: { width: 800, height: 450, fps: 30 },
        durationMs: 2400,
        actors: [
          {
            id: "a",
            x: "left",
            actions: [{ action: "walk", to: "right", durationMs: 2400 }]
          },
          {
            id: "b",
            x: "center",
            facing: "right",
            lookAt: {
              target: { kind: "actor", actorId: "a", part: "head" },
              weight: 1,
              headTrack: 0.9,
              torsoTrack: 0.3
            },
            actions: [{ action: "idle", durationMs: 2400 }]
          }
        ]
      });
      expect(res.valid, JSON.stringify(res.diagnostics)).toBe(true);

      const early = sampleAnimation(res.program!, 150);
      const late = sampleAnimation(res.program!, 2250);

      const aEarly = early.actors!.find((a) => a.id === "a")!;
      const bEarly = early.actors!.find((a) => a.id === "b")!;
      const aLate = late.actors!.find((a) => a.id === "a")!;
      const bLate = late.actors!.find((a) => a.id === "b")!;

      // Early: A is to the left of B -> B gazes left (gazeDir.x < 0, facing < 0)
      expect(aEarly.head.x).toBeLessThan(bEarly.head.x);
      expect(bEarly.gazeDir?.x).toBeLessThan(-0.3);
      expect(bEarly.facing).toBeLessThan(0);

      // Late: A has walked past B to the right -> B gazes right (gazeDir.x > 0, facing > 0)
      expect(aLate.head.x).toBeGreaterThan(bLate.head.x);
      expect(bLate.gazeDir?.x).toBeGreaterThan(0.3);
      expect(bLate.facing).toBeGreaterThan(0);

      // Bone lengths stay preserved during lookAt
      assertBoneLengthsPreserved(bEarly.segments, bLate.segments, 0.05);
    });

    it("supports mutual actor lookAt without recursion and prop lookAt targeting", () => {
      const res = choreographAnimation({
        version: CONTRACT_VERSION_V2,
        canvas: { width: 800, height: 450, fps: 30 },
        durationMs: 1200,
        stageProps: [{ id: "board-1", type: "board", x: 640, y: 240 }],
        actors: [
          {
            id: "a",
            x: "left",
            lookAt: { target: { kind: "actor", actorId: "b", part: "head" } },
            actions: [{ action: "idle", durationMs: 1200 }]
          },
          {
            id: "b",
            x: "center",
            lookAt: { target: { kind: "prop", propId: "board-1" } },
            actions: [{ action: "idle", durationMs: 1200 }]
          }
        ]
      });
      expect(res.valid, JSON.stringify(res.diagnostics)).toBe(true);
      const frame = sampleAnimation(res.program!, 600);
      const a = frame.actors!.find((item) => item.id === "a")!;
      const b = frame.actors!.find((item) => item.id === "b")!;
      expect(a.gazeDir?.x).toBeGreaterThan(0.5);
      expect(b.gazeDir?.x).toBeGreaterThan(0.5);
    });
  });

  describe("4. Living motion determinism, bone preservation & per-actor overrides", () => {
    it("livingMotion: 'expressive' is bit-exact deterministic on random-access scrubbing and preserves bone lengths", () => {
      const baseRes = choreographAnimation({
        version: CONTRACT_VERSION_V2,
        canvas: { width: 800, height: 450, fps: 30 },
        durationMs: 2200,
        actors: [
          {
            id: "hero",
            x: "left",
            actions: [
              { action: "walk", to: "center", durationMs: 1200 },
              { action: "wave", durationMs: 1000 }
            ]
          }
        ]
      });
      const livingRes = choreographAnimation({
        version: CONTRACT_VERSION_V2,
        canvas: { width: 800, height: 450, fps: 30 },
        durationMs: 2200,
        livingMotion: "expressive",
        actors: [
          {
            id: "hero",
            x: "left",
            actions: [
              { action: "walk", to: "center", durationMs: 1200 },
              { action: "wave", durationMs: 1000 }
            ]
          }
        ]
      });
      expect(baseRes.valid).toBe(true);
      expect(livingRes.valid).toBe(true);

      // Random-access scrubbing order must produce identical results
      const fA = sampleAnimation(livingRes.program!, 1450);
      sampleAnimation(livingRes.program!, 200);
      sampleAnimation(livingRes.program!, 2100);
      const fB = sampleAnimation(livingRes.program!, 1450);
      expect(fB).toEqual(fA);

      // Verify organic living motion alters pose subtly while preserving bone lengths & floor safety
      let maxDelta = 0;
      for (const t of [300, 650, 1200, 1650, 1950]) {
        const baseFrame = sampleAnimation(baseRes.program!, t);
        const liveFrame = sampleAnimation(livingRes.program!, t);
        assertBoneLengthsPreserved(liveFrame.segments, baseFrame.segments, 0.08);
        assertAboveFloor(liveFrame.segments, liveFrame.groundY, 0.05);
        maxDelta = Math.max(
          maxDelta,
          Math.hypot(liveFrame.head.x - baseFrame.head.x, liveFrame.head.y - baseFrame.head.y)
        );
      }
      expect(maxDelta).toBeGreaterThan(0.2);
    });

    it("supports per-actor livingMotion override (actor 'none' opts out of scene 'expressive')", () => {
      const noLiving = choreographAnimation({
        version: CONTRACT_VERSION_V2,
        canvas: { width: 800, height: 450, fps: 30 },
        durationMs: 1500,
        actors: [
          { id: "a", x: "left", actions: [{ action: "idle", durationMs: 1500 }] },
          { id: "b", x: "right", actions: [{ action: "idle", durationMs: 1500 }] }
        ]
      });
      const mixedLiving = choreographAnimation({
        version: CONTRACT_VERSION_V2,
        canvas: { width: 800, height: 450, fps: 30 },
        durationMs: 1500,
        livingMotion: "expressive",
        actors: [
          { id: "a", x: "left", actions: [{ action: "idle", durationMs: 1500 }] },
          { id: "b", x: "right", livingMotion: "none", actions: [{ action: "idle", durationMs: 1500 }] }
        ]
      });
      expect(noLiving.valid).toBe(true);
      expect(mixedLiving.valid).toBe(true);

      const fBase = sampleAnimation(noLiving.program!, 750);
      const fMixed = sampleAnimation(mixedLiving.program!, 750);
      const aBase = fBase.actors!.find((x) => x.id === "a")!;
      const aMixed = fMixed.actors!.find((x) => x.id === "a")!;
      const bBase = fBase.actors!.find((x) => x.id === "b")!;
      const bMixed = fMixed.actors!.find((x) => x.id === "b")!;

      // Actor B opted out -> exact match with baseline
      expect(bMixed.segments).toEqual(bBase.segments);
      expect(bMixed.head).toEqual(bBase.head);
      // Actor A inherited expressive living motion -> differs from baseline
      expect(Math.hypot(aMixed.head.x - aBase.head.x, aMixed.head.y - aBase.head.y)).toBeGreaterThan(0.05);
    });
  });

  describe("5. Contact-matched & smooth transitions", () => {
    it("transitionMode: 'contact-matched' blends consecutive actions smoothly with preserved bone lengths", () => {
      const res = choreographAnimation({
        version: CONTRACT_VERSION_V2,
        canvas: { width: 800, height: 450, fps: 30 },
        durationMs: 2200,
        transitionMode: "contact-matched",
        actors: [
          {
            id: "actor",
            x: "left",
            actions: [
              { action: "walk", to: "center", durationMs: 1200 },
              { action: "present", durationMs: 1000, blendMs: 220 }
            ]
          }
        ]
      });
      expect(res.valid, JSON.stringify(res.diagnostics)).toBe(true);

      const unblendedRes = choreographAnimation({
        version: CONTRACT_VERSION_V2,
        canvas: { width: 800, height: 450, fps: 30 },
        durationMs: 2200,
        actors: [
          {
            id: "actor",
            x: "left",
            actions: [
              { action: "walk", to: "center", durationMs: 1200 },
              { action: "present", durationMs: 1000, blendMs: 0 }
            ]
          }
        ]
      });
      expect(unblendedRes.valid).toBe(true);

      const refWalk = segmentLengths(sampleAnimation(res.program!, 1199).segments);
      const samples: SampledActorFrame[] = [];
      for (let t = 1175; t <= 1450; t += 25) {
        const f = sampleAnimation(res.program!, t);
        const actor = f.actors![0]!;
        if (t >= 1200) {
          const refTargetAtT = segmentLengths(sampleAnimation(unblendedRes.program!, t).segments);
          const curLens = segmentLengths(actor.segments);
          for (const [id, len] of curLens.entries()) {
            const lo = Math.min(refWalk.get(id)!, refTargetAtT.get(id)!) - 0.15;
            const hi = Math.max(refWalk.get(id)!, refTargetAtT.get(id)!) + 0.15;
            expect(len, `bone ${id} length out of blended range at t=${t}`).toBeGreaterThanOrEqual(lo);
            expect(len, `bone ${id} length out of blended range at t=${t}`).toBeLessThanOrEqual(hi);
          }
        }
        assertAboveFloor(actor.segments, actor.groundY, 0.05);
        samples.push(actor);
      }

      // Check smooth progression across the boundary at 1200ms (no huge seam snap)
      const preBoundary = samples[0]!;
      const atBoundary = samples[1]!;
      const postBoundary = samples[2]!;
      const headStepAt = Math.hypot(atBoundary.head.x - preBoundary.head.x, atBoundary.head.y - preBoundary.head.y);
      const headStepPost = Math.hypot(postBoundary.head.x - atBoundary.head.x, postBoundary.head.y - atBoundary.head.y);
      expect(headStepAt).toBeLessThan(18);
      expect(headStepPost).toBeLessThan(18);

      // Also verify v1 constant-length rig preserves exact bone lengths across contact-matched transition
      const v1Comp = compileAnimation({
        version: CONTRACT_VERSION,
        canvas: { width: 640, height: 360, fps: 30 },
        durationMs: 2200,
        actor: { x: 120, groundY: 290 },
        targets: { mid: { x: 340, y: 290 } },
        transitionMode: "contact-matched",
        actions: [
          { action: "walk", startMs: 0, durationMs: 1400, target: "mid" },
          { action: "wave", startMs: 1400, durationMs: 800, blendMs: 200 }
        ]
      });
      expect(v1Comp.valid, JSON.stringify(v1Comp.diagnostics)).toBe(true);
      const v1Ref = sampleAnimation(v1Comp.program!, 600);
      for (const t of [1400, 1440, 1500, 1560, 1600]) {
        const f = sampleAnimation(v1Comp.program!, t);
        assertBoneLengthsPreserved(f.segments, v1Ref.segments, 0.05);
        assertAboveFloor(f.segments, f.groundY, 0.05);
      }
    });

    it("idle -> run with transitionMode: 'smooth' has no backward X dip and smooth exit velocity at blend end", () => {
      const res = choreographAnimation({
        version: CONTRACT_VERSION_V2,
        canvas: { width: 800, height: 450, fps: 30 },
        durationMs: 2000,
        transitionMode: "smooth",
        actors: [
          {
            id: "runner",
            x: "left",
            actions: [
              { action: "idle", durationMs: 500 },
              { action: "run", to: "right", durationMs: 1500, blendMs: 200 }
            ]
          }
        ]
      });
      expect(res.valid, JSON.stringify(res.diagnostics)).toBe(true);

      const startFrame = sampleAnimation(res.program!, 500);
      const startX = startFrame.x;
      const startPelvisX = getSeg(startFrame.segments, "torso").x1;

      // Sample every 10ms across the 500..700ms blend and 700..760ms post-blend
      const xs: number[] = [];
      const pelvisXs: number[] = [];
      for (let t = 500; t <= 760; t += 10) {
        const f = sampleAnimation(res.program!, t);
        xs.push(f.x);
        pelvisXs.push(getSeg(f.segments, "torso").x1);
      }

      // No backward dip below idle starting X anywhere during the blend
      for (let i = 0; i <= 20; i++) {
        expect(xs[i]!, `backward root X dip at t=${500 + i * 10}`).toBeGreaterThanOrEqual(startX - 1e-4);
        expect(pelvisXs[i]!, `backward pelvis X dip at t=${500 + i * 10}`).toBeGreaterThanOrEqual(startPelvisX - 1e-4);
        if (i > 0) {
          expect(xs[i]!, `non-monotonic root X at t=${500 + i * 10}`).toBeGreaterThanOrEqual(xs[i - 1]! - 1e-4);
        }
      }

      // Exit velocity right before blend end (690->700ms) must smoothly match post-blend velocity (700->710ms)
      // (Previously h11 * m1 doubled exit velocity so vBeforeExit was ~2x vAfterExit)
      const vBeforeExit = xs[20]! - xs[19]!; // 690->700ms
      const vAfterExit = xs[21]! - xs[20]!;  // 700->710ms
      expect(vAfterExit).toBeGreaterThan(0.5);
      expect(Math.abs(vBeforeExit - vAfterExit) / vAfterExit).toBeLessThan(0.25);
    });
  });

  describe("6. Motion accents rendering & legacy byte-identity", () => {
    it("emits valid SVG with dynamic shadows and motion trails when motionAccents is enabled, and preserves legacy SVG when disabled", () => {
      const baseRes = choreographAnimation({
        version: CONTRACT_VERSION_V2,
        canvas: { width: 800, height: 450, fps: 30 },
        durationMs: 1800,
        actors: [
          {
            id: "runner",
            x: "left",
            actions: [
              { action: "run", to: "center-right", durationMs: 1100 },
              { action: "jump", durationMs: 700 }
            ]
          }
        ]
      });
      expect(baseRes.valid).toBe(true);

      // Legacy output when motionAccents is omitted vs explicitly false is byte-identical
      const legacyDefault = renderSvgFrame(baseRes.program!, 500);
      const legacyExplicitFalse = renderSvgFrame(baseRes.program!, 500, "normal", { motionAccents: false });
      expect(legacyExplicitFalse).toBe(legacyDefault);
      expect(legacyDefault).not.toContain('data-part="dynamic-shadow"');
      expect(legacyDefault).not.toContain('data-part="motion-trail"');

      // Enabled via option emits dynamic shadows and velocity trails
      const withAccents = renderSvgFrame(baseRes.program!, 500, "normal", { motionAccents: true });
      expect(withAccents).toContain("<svg");
      expect(withAccents).toContain("</svg>");
      expect(withAccents).not.toMatch(/\b(NaN|Infinity|undefined)\b/);
      expect(withAccents).toContain('data-part="dynamic-shadow"');
      expect(withAccents).toContain('data-part="motion-trail"');

      // Enabled via spec.motionAccents works automatically in renderSvgFrame and renderAnimatedSvg
      const accentedRes = choreographAnimation({
        version: CONTRACT_VERSION_V2,
        canvas: { width: 800, height: 450, fps: 30 },
        durationMs: 1600,
        motionAccents: { trails: true, impacts: true, dynamicShadow: true, intensity: 1.2 },
        actors: [
          {
            id: "jumper",
            x: "center",
            actions: [{ action: "jump", durationMs: 1600 }]
          }
        ]
      });
      expect(accentedRes.valid).toBe(true);
      const animSvg = renderAnimatedSvg(accentedRes.program!);
      expect(animSvg).toContain('data-part="dynamic-shadow"');
      expect(animSvg).not.toMatch(/\b(NaN|Infinity|undefined)\b/);

      // Shadow should shrink (smaller rx) when actor is airborne near jump apex vs grounded at t=0
      const groundSvg = renderSvgFrame(accentedRes.program!, 0);
      const apexSvg = renderSvgFrame(accentedRes.program!, 720);
      const rxGround = Number(groundSvg.match(/data-part="dynamic-shadow"[^>]*rx="([0-9.]+)"/)?.[1] ?? "0");
      const rxApex = Number(apexSvg.match(/data-part="dynamic-shadow"[^>]*rx="([0-9.]+)"/)?.[1] ?? "0");
      expect(rxGround).toBeGreaterThan(0);
      expect(rxApex).toBeGreaterThan(0);
      expect(rxApex).toBeLessThan(rxGround);
    });

    it("renderHtml(program, { motionAccents: true }) forwards motionAccents and emits dynamic-shadow", () => {
      const v2Res = choreographAnimation({
        version: CONTRACT_VERSION_V2,
        canvas: { width: 800, height: 450, fps: 30 },
        durationMs: 1200,
        actors: [{ id: "runner", x: "left", actions: [{ action: "run", to: "center", durationMs: 1200 }] }]
      });
      expect(v2Res.valid).toBe(true);

      const v2HtmlNoAccents = renderHtml(v2Res.program!);
      expect(v2HtmlNoAccents).not.toContain('data-part="dynamic-shadow"');

      const v2HtmlWithAccents = renderHtml(v2Res.program!, { motionAccents: true });
      expect(v2HtmlWithAccents).toContain('data-part="dynamic-shadow"');
      // Compact player payload script also carries dynamic-shadow for animated HTML playback
      const scriptMatch = /<script id="stickman-player">([\s\S]+?)<\/script>/.exec(v2HtmlWithAccents);
      expect(scriptMatch?.[1]).toContain("dynamic-shadow");

      // Also verify v1 program with options.motionAccents: true
      const v1Comp = compileAnimation({
        version: CONTRACT_VERSION,
        canvas: { width: 640, height: 360, fps: 30 },
        durationMs: 1200,
        actor: { x: 140, groundY: 290 },
        actions: [{ action: "wave", startMs: 0, durationMs: 1200 }]
      });
      expect(v1Comp.valid).toBe(true);
      const v1HtmlWithAccents = renderHtml(v1Comp.program!, { motionAccents: true });
      expect(v1HtmlWithAccents).toContain('data-part="dynamic-shadow"');
      expect(v1HtmlWithAccents).toContain('id="scene"');
    });
  });

  describe("7. Critic adaptive boundary sampling & enhanceAnimationSpec", () => {
    it("includes adaptive boundary timestamps (boundary - 25, boundary, boundary + 25) in critiqueAnimation", async () => {
      const res = choreographAnimation({
        version: CONTRACT_VERSION_V2,
        canvas: { width: 800, height: 450, fps: 30 },
        durationMs: 2200,
        actors: [
          {
            id: "presenter",
            x: "center",
            actions: [
              { action: "wave", startMs: 0, durationMs: 1000 },
              { action: "idle", startMs: 1000, durationMs: 1200 }
            ]
          }
        ]
      });
      expect(res.valid).toBe(true);

      const critique = await critiqueAnimation(res.program!, { includePng: false });
      const ts = new Set(critique.report.sampledTimestampsMs);
      expect(ts.has(975)).toBe(true);
      expect(ts.has(1000)).toBe(true);
      expect(ts.has(1025)).toBe(true);

      // Should surface advisory living_motion_opportunity for static hold without livingMotion
      const livingIssue = critique.report.issues.find((i) => i.code === "living_motion_opportunity");
      expect(livingIssue).toBeDefined();
      expect(livingIssue?.severity).toBe("info");
    });

    it("enhanceAnimationSpec upgrades both v1 and v2 specs cleanly with non-empty changes and valid output", () => {
      const v2Res = choreographAnimation({
        version: CONTRACT_VERSION_V2,
        canvas: { width: 800, height: 450, fps: 30 },
        durationMs: 2200,
        actors: [
          {
            id: "alice",
            x: "center-left",
            actions: [
              { action: "wave", durationMs: 1000 },
              { action: "thumbs-up", durationMs: 1200 }
            ]
          },
          {
            id: "bob",
            x: "center-right",
            actions: [{ action: "idle", durationMs: 2200 }]
          }
        ]
      });
      expect(v2Res.valid).toBe(true);

      const enhancedV2 = enhanceAnimationSpec(v2Res.spec as AnimationSpecV2, {
        livingMotion: "expressive",
        transitionMode: "contact-matched",
        motionAccents: true
      });

      expect(enhancedV2.changes.length).toBeGreaterThan(0);
      expect(enhancedV2.spec.livingMotion).toBe("expressive");
      expect(enhancedV2.spec.transitionMode).toBe("contact-matched");
      expect(enhancedV2.spec.motionAccents).toBe(true);
      expect(enhancedV2.beforeCritique.overallScore).toBe(enhancedV2.beforeScore);
      expect(enhancedV2.afterCritique.overallScore).toBe(enhancedV2.afterScore);
      expect(enhancedV2.afterScore).toBeGreaterThanOrEqual(enhancedV2.beforeScore);
      // Original spec must not be mutated
      expect(v2Res.spec!.livingMotion).toBeUndefined();
      // Upgraded spec compiles cleanly
      const recompiled = compileAnimation(enhancedV2.spec);
      expect(recompiled.valid, JSON.stringify(recompiled.diagnostics)).toBe(true);

      // Also verify v1 spec enhancement
      const v1Spec: AnimationSpec = {
        version: CONTRACT_VERSION,
        canvas: { width: 640, height: 360, fps: 30 },
        durationMs: 2000,
        actor: { x: 140, groundY: 290 },
        targets: { mid: { x: 360, y: 290 } },
        actions: [
          { action: "walk", startMs: 0, durationMs: 1200, target: "mid" },
          { action: "wave", startMs: 1200, durationMs: 800 }
        ]
      };
      const enhancedV1 = enhanceAnimationSpec(v1Spec);
      expect(enhancedV1.changes.length).toBeGreaterThan(0);
      expect(enhancedV1.spec.livingMotion).toBe("subtle");
      expect(enhancedV1.spec.transitionMode).toBe("contact-matched");
      expect(enhancedV1.spec.motionAccents).toBe(true);
      expect(validateAnimation(enhancedV1.spec).valid).toBe(true);
      const afterEval = evaluateAnimationQuality(compileAnimation(enhancedV1.spec).program!);
      expect(afterEval.overallScore).toBe(enhancedV1.afterScore);
    });
  });
});
