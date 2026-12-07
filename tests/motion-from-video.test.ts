import { readFile } from "node:fs/promises";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { actionCatalog, describeAction } from "../src/catalog.js";
// @ts-expect-error Motion factory helpers are authored in plain ESM.
import { buildKeyPoseClip, keyPoseGates } from "../scripts/motions/keypose.mjs";
// @ts-expect-error Motion retargeter is authored in plain ESM.
import { normalizeLandmarkFrame, retargetLandmarksToSpec } from "../scripts/motions/from-video.mjs";
// @ts-expect-error Corpus analyzer is authored in plain ESM.
import { measureBiomechanics } from "../scripts/motions/analyze-human-corpus.mjs";
// @ts-expect-error Naturalizer is authored in plain ESM.
import { naturalizeSpecFromHuman } from "../scripts/motions/naturalize-from-human.mjs";
// @ts-expect-error Human comparator is authored in plain ESM.
import { scoreAgainstHumanCorpus } from "../scripts/motions/compare-human.mjs";

function makeStandingNamedFrame({
  pelvisX = 320,
  pelvisY = 260,
  leanRad = 0.04,
  rArmRaiseRad = 0,
  rElbowBendRad = 0.5,
  lArmRaiseRad = 0,
  lElbowBendRad = 0.5,
  strideX = 0
} = {}) {
  const torso = 90;
  const thigh = 72;
  const shin = 72;
  const upperArm = 56;
  const forearm = 56;

  const chestX = pelvisX + Math.sin(leanRad) * torso;
  const chestY = pelvisY - Math.cos(leanRad) * torso;
  const noseX = chestX + Math.sin(leanRad) * 32 + 12;
  const noseY = chestY - Math.cos(leanRad) * 32;

  const rKneeX = pelvisX + strideX * 0.55 + 14;
  const rKneeY = pelvisY + Math.sqrt(Math.max(100, thigh * thigh - (rKneeX - pelvisX) ** 2));
  const rAnkleX = pelvisX + strideX + 8;
  const rAnkleY = rKneeY + Math.sqrt(Math.max(100, shin * shin - (rAnkleX - rKneeX) ** 2));

  const lKneeX = pelvisX - strideX * 0.55 - 4;
  const lKneeY = pelvisY + Math.sqrt(Math.max(100, thigh * thigh - (lKneeX - pelvisX) ** 2));
  const lAnkleX = pelvisX - strideX - 10;
  const lAnkleY = lKneeY + Math.sqrt(Math.max(100, shin * shin - (lAnkleX - lKneeX) ** 2));

  const rElbowX = chestX + Math.sin(rArmRaiseRad) * upperArm;
  const rElbowY = chestY + Math.cos(rArmRaiseRad) * upperArm;
  const rWristX = rElbowX + Math.sin(rArmRaiseRad + rElbowBendRad) * forearm;
  const rWristY = rElbowY + Math.cos(rArmRaiseRad + rElbowBendRad) * forearm;

  const lElbowX = chestX + Math.sin(lArmRaiseRad) * upperArm;
  const lElbowY = chestY + Math.cos(lArmRaiseRad) * upperArm;
  const lWristX = lElbowX + Math.sin(lArmRaiseRad + lElbowBendRad) * forearm;
  const lWristY = lElbowY + Math.cos(lArmRaiseRad + lElbowBendRad) * forearm;

  return {
    nose: { x: noseX, y: noseY },
    lShoulder: { x: chestX - 4, y: chestY },
    rShoulder: { x: chestX + 4, y: chestY },
    lElbow: { x: lElbowX, y: lElbowY },
    rElbow: { x: rElbowX, y: rElbowY },
    lWrist: { x: lWristX, y: lWristY },
    rWrist: { x: rWristX, y: rWristY },
    lHip: { x: pelvisX - 3, y: pelvisY },
    rHip: { x: pelvisX + 3, y: pelvisY },
    lKnee: { x: lKneeX, y: lKneeY },
    rKnee: { x: rKneeX, y: rKneeY },
    lAnkle: { x: lAnkleX, y: lAnkleY },
    rAnkle: { x: rAnkleX, y: rAnkleY }
  };
}

describe("Wave 1: catalog metadata & human-video landmark retargeter", () => {
  it("exposes category, group, and tags directly on actionCatalog and describeAction", () => {
    expect(actionCatalog.length).toBeGreaterThanOrEqual(106);
    for (const entry of actionCatalog) {
      expect(typeof entry.category).toBe("string");
      expect(entry.category.length).toBeGreaterThan(0);
      expect(typeof entry.group).toBe("string");
      expect(Array.isArray(entry.tags)).toBe(true);
    }
    const idea = describeAction("idea");
    expect(idea?.category).toBe("presentation");
    expect(idea?.group).toBe("Presentation");
    expect(idea?.tags).toContain("aha");
  });

  it("normalizes COCO-17 and MediaPipe-33 landmark arrays into canonical joints", () => {
    const named = makeStandingNamedFrame();
    const coco = Array.from({ length: 17 }, () => ({ x: 0, y: 0 }));
    coco[0] = named.nose;
    coco[5] = named.lShoulder;
    coco[6] = named.rShoulder;
    coco[7] = named.lElbow;
    coco[8] = named.rElbow;
    coco[9] = named.lWrist;
    coco[10] = named.rWrist;
    coco[11] = named.lHip;
    coco[12] = named.rHip;
    coco[13] = named.lKnee;
    coco[14] = named.rKnee;
    coco[15] = named.lAnkle;
    coco[16] = named.rAnkle;

    const normCoco = normalizeLandmarkFrame({ keypoints: coco }, "coco");
    expect(normCoco.rWrist).toEqual(named.rWrist);
    expect(normCoco.lAnkle).toEqual(named.lAnkle);

    const mp = Array.from({ length: 33 }, () => ({ x: 0, y: 0 }));
    mp[0] = named.nose;
    mp[11] = named.lShoulder;
    mp[12] = named.rShoulder;
    mp[13] = named.lElbow;
    mp[14] = named.rElbow;
    mp[15] = named.lWrist;
    mp[16] = named.rWrist;
    mp[23] = named.lHip;
    mp[24] = named.rHip;
    mp[25] = named.lKnee;
    mp[26] = named.rKnee;
    mp[27] = named.lAnkle;
    mp[28] = named.rAnkle;

    const normMp = normalizeLandmarkFrame({ landmarks: mp }, "mediapipe");
    expect(normMp.rElbow).toEqual(named.rElbow);
    expect(normMp.lHip).toEqual(named.lHip);
  });

  it("retargets a 30fps human gesture sequence into simplified poseKeys that pass keyPoseGates", async () => {
    const frames = Array.from({ length: 45 }, (_, i) => {
      const u = i / 44;
      const waveEnv = Math.sin(Math.PI * u);
      const waveOsc = Math.sin(u * Math.PI * 4) * 0.22 * waveEnv;
      return makeStandingNamedFrame({
        leanRad: 0.04 + 0.05 * waveEnv,
        rArmRaiseRad: 0.1 + 1.45 * waveEnv + waveOsc,
        rElbowBendRad: 0.45 + 0.75 * waveEnv - waveOsc * 0.5
      });
    });

    const spec = retargetLandmarksToSpec(
      { fps: 30, frames },
      { id: "human-wave-draft", label: "Human Wave Draft", category: "gestures" }
    );

    expect(spec.status).toBe("draft");
    expect(spec.frames).toBe(45);
    expect(spec.poseKeys.length).toBeGreaterThanOrEqual(4);
    expect(spec.poseKeys.length).toBeLessThanOrEqual(14);
    expect(spec.poseKeys[0].frame).toBe(0);
    expect(spec.poseKeys[spec.poseKeys.length - 1].frame).toBe(44);

    const baselines = JSON.parse(await readFile(path.resolve("motions", "baselines.json"), "utf8"));
    const neutral = (baselines.clips ?? baselines).idle.frames[0];
    const clip = buildKeyPoseClip(spec, neutral);
    const gates = await keyPoseGates(clip, spec);
    expect(gates.passed, JSON.stringify(gates.failures)).toBe(true);
  });

  it("applies 12-video empirical human biomechanics feedback to improve kinetic-chain overlap while preserving keyPoseGates", async () => {
    const ref = JSON.parse(await readFile(path.resolve("motions", "templates", "human-reference.json"), "utf8"));
    expect(ref.empiricalSignatures.corpusVideosAccepted).toBeGreaterThanOrEqual(12);
    expect(ref.empiricalSignatures.shoulderToElbowLagFrames).toBeGreaterThan(0);

    const neutral = {
      anchor: "both", lean: 2, neck: -1, bob: 0, dx: 0, facing: 1,
      rLeg: { hip: 5, knee: 13 }, lLeg: { hip: -8, knee: 14 },
      rFoot: { x: 6, y: 0 }, lFoot: { x: -8, y: 0 },
      rArm: { shoulder: -8, elbow: 32 }, lArm: { shoulder: 6, elbow: 28 }
    };
    const rawSpec = {
      id: "naturalize-test",
      kind: "oneshot",
      travel: "in-place",
      frames: 60,
      loop: false,
      poseKeys: [
        { frame: 0, ease: "inOut", pose: neutral },
        { frame: 24, ease: "inOut", pose: { ...neutral, lean: 12, neck: 6, rArm: { shoulder: 92, elbow: 18 } } },
        { frame: 40, ease: "inOut", pose: { ...neutral, lean: 10, neck: 4, rArm: { shoulder: 84, elbow: 26 } } },
        { frame: 59, ease: "inOut", pose: neutral }
      ]
    };

    const naturalized = naturalizeSpecFromHuman(rawSpec, ref.empiricalSignatures, 1.0);
    expect(naturalized.poseKeys[0].pose).toEqual(neutral);
    expect(naturalized.poseKeys[naturalized.poseKeys.length - 1].pose).toEqual(neutral);
    expect(naturalized.poseKeys.length).toBeGreaterThan(rawSpec.poseKeys.length);

    const baselines = JSON.parse(await readFile(path.resolve("motions", "baselines.json"), "utf8"));
    const idleFrame = (baselines.clips ?? baselines).idle.frames[0];
    const clip = buildKeyPoseClip(naturalized, idleFrame);
    const gates = await keyPoseGates(clip, naturalized);
    expect(gates.passed, JSON.stringify(gates.failures)).toBe(true);

    const bio = measureBiomechanics(
      naturalized.poseKeys.map((k: { pose: unknown }) => k.pose),
      30
    );
    const score = scoreAgainstHumanCorpus(bio, ref.empiricalSignatures);
    expect(score.overall).toBeGreaterThan(50);
  });
});
