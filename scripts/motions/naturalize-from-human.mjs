import { readdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { buildKeyPoseClip, keyPoseGates } from "./keypose.mjs";
import { anatomicalGates } from "./helpers.mjs";

const repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
const round1 = (v) => Math.round(v * 10) / 10;
const lerp = (a, b, u) => a + (b - a) * u;
const smooth = (u) => {
  const t = clamp(u, 0, 1);
  return t * t * (3 - 2 * t);
};

function interpolatePoseAt(poseKeys, frameFloat) {
  if (frameFloat <= poseKeys[0].frame) return poseKeys[0].pose;
  const last = poseKeys[poseKeys.length - 1];
  if (frameFloat >= last.frame) return last.pose;
  let i = 0;
  while (i < poseKeys.length - 2 && poseKeys[i + 1].frame < frameFloat) i++;
  const a = poseKeys[i];
  const b = poseKeys[i + 1];
  const span = Math.max(1e-6, b.frame - a.frame);
  const rawU = clamp((frameFloat - a.frame) / span, 0, 1);
  const u = a.ease === "linear" ? rawU : smooth(rawU);
  const pa = a.pose;
  const pb = b.pose;
  return {
    anchor: u < 0.5 ? pa.anchor : pb.anchor,
    lean: lerp(pa.lean ?? 0, pb.lean ?? 0, u),
    neck: lerp(pa.neck ?? 0, pb.neck ?? 0, u),
    bob: lerp(pa.bob ?? 0, pb.bob ?? 0, u),
    dx: lerp(pa.dx ?? 0, pb.dx ?? 0, u),
    facing: lerp(pa.facing ?? 1, pb.facing ?? 1, u),
    rLeg: { hip: lerp(pa.rLeg.hip, pb.rLeg.hip, u), knee: lerp(pa.rLeg.knee, pb.rLeg.knee, u) },
    lLeg: { hip: lerp(pa.lLeg.hip, pb.lLeg.hip, u), knee: lerp(pa.lLeg.knee, pb.lLeg.knee, u) },
    rFoot: { x: lerp(pa.rFoot.x, pb.rFoot.x, u), y: lerp(pa.rFoot.y, pb.rFoot.y, u) },
    lFoot: { x: lerp(pa.lFoot.x, pb.lFoot.x, u), y: lerp(pa.lFoot.y, pb.lFoot.y, u) },
    rArm: { shoulder: lerp(pa.rArm.shoulder, pb.rArm.shoulder, u), elbow: lerp(pa.rArm.elbow, pb.rArm.elbow, u) },
    lArm: { shoulder: lerp(pa.lArm.shoulder, pb.lArm.shoulder, u), elbow: lerp(pa.lArm.elbow, pb.lArm.elbow, u) }
  };
}

/**
 * Apply empirical 12-video human biomechanical feedback to a pose-key spec:
 * 1. Kinetic-chain overlap: torso lean leads by ~1-2f, elbow/forearm & head trail shoulder by ~2.5f.
 * 2. Coupled weight-shift cushioning: subtle pelvis bob & knee softness proportional to torso lean.
 * 3. Free-arm counter-balance: non-active arm responds naturally instead of freezing rigid.
 * Frame 0 and frame N-1 remain bit-for-bit identical for seamless chaining.
 */
export function naturalizeSpecFromHuman(spec, empirical, intensity = 1.0) {
  if (!Array.isArray(spec.poseKeys) || spec.poseKeys.length < 3) return spec;
  const n = spec.frames;
  const keys = spec.poseKeys;
  const torsoLead = clamp((empirical.torsoToShoulderLagFrames ?? 1) * 1.4 * intensity, 0.5, 3);
  const elbowLag = clamp((empirical.shoulderToElbowLagFrames ?? 2.5) * 1.15 * intensity, 1.0, 4.0);
  const headLag = clamp(1.5 * intensity, 0.5, 2.5);
  const bobRate = clamp((empirical.targetBobPerLeanDeg ?? 0.35) * 0.48 * intensity, 0.05, 0.22);

  // Measure active vs free arm span so we only add subtle counter-balance to an under-animated free arm.
  const rSpan =
    Math.max(...keys.map((k) => k.pose.rArm.shoulder)) - Math.min(...keys.map((k) => k.pose.rArm.shoulder));
  const lSpan =
    Math.max(...keys.map((k) => k.pose.lArm.shoulder)) - Math.min(...keys.map((k) => k.pose.lArm.shoulder));
  const lIsFree = rSpan > 35 && lSpan < rSpan * 0.28;
  const rIsFree = lSpan > 35 && rSpan < lSpan * 0.28;
  const baseRSh = keys[0].pose.rArm.shoulder;
  const baseLSh = keys[0].pose.lArm.shoulder;
  const baseLean = keys[0].pose.lean ?? 2;

  // Build dense sampling grid of existing key frames plus mid-beat follow-through frames
  // so kinetic-chain lag (2.5 frames) is explicitly represented in poseKeys!
  const sampleFrameSet = new Set(keys.map((k) => k.frame));
  for (let i = 1; i < keys.length - 1; i++) {
    const f = keys[i].frame;
    const prevGap = f - keys[i - 1].frame;
    const nextGap = keys[i + 1].frame - f;
    if (prevGap >= 10) sampleFrameSet.add(f - 3);
    if (nextGap >= 10) sampleFrameSet.add(f + 3);
  }
  const sortedFrames = [...sampleFrameSet].sort((a, b) => a - b);

  const newPoseKeys = sortedFrames.map((frameIdx) => {
    if (frameIdx === 0) return structuredClone(keys[0]);
    if (frameIdx === n - 1) return structuredClone(keys[keys.length - 1]);

    // Smooth envelope tapering to 0 at start and end so boundaries stay seamlessly locked.
    const edgeDist = Math.min(frameIdx, n - 1 - frameIdx);
    const env = smooth(edgeDist / 8);

    const pNow = interpolatePoseAt(keys, frameIdx);
    const pLead = interpolatePoseAt(keys, clamp(frameIdx + torsoLead, 0, n - 1));
    const pLag = interpolatePoseAt(keys, clamp(frameIdx - elbowLag, 0, n - 1));
    const pHeadLag = interpolatePoseAt(keys, clamp(frameIdx - headLag, 0, n - 1));

    const lean = round1(lerp(pNow.lean, pLead.lean, 0.72 * env));
    const neck = round1(clamp(lerp(pNow.neck, pHeadLag.neck, 0.78 * env), -32, 32));

    // Kinetic-chain lag on elbows (forearms follow shoulder drive by ~2.5 frames)
    const rElbow = round1(clamp(lerp(pNow.rArm.elbow, pLag.rArm.elbow, 0.85 * env), 8, 148));
    const lElbow = round1(clamp(lerp(pNow.lArm.elbow, pLag.lArm.elbow, 0.85 * env), 8, 148));

    // Subtle free-arm counter-balance opposite the active shoulder swing
    let rShoulder = pNow.rArm.shoulder;
    let lShoulder = pNow.lArm.shoulder;
    if (lIsFree) {
      const activeDelta = pNow.rArm.shoulder - baseRSh;
      lShoulder = clamp(pNow.lArm.shoulder - activeDelta * 0.16 * intensity * env, -42, 145);
    } else if (rIsFree) {
      const activeDelta = pNow.lArm.shoulder - baseLSh;
      rShoulder = clamp(pNow.rArm.shoulder - activeDelta * 0.16 * intensity * env, -42, 145);
    }

    // Coupled human weight-shift cushioning (soft knee flexion produces a genuine 1.2-2.6u pelvis dip
    // when both feet are grounded and the torso leans or arms drive strongly).
    let bob = pNow.bob;
    let rKnee = pNow.rLeg.knee;
    let lKnee = pNow.lLeg.knee;
    let rHip = pNow.rLeg.hip;
    let lHip = pNow.lLeg.hip;
    const leanDelta = Math.abs(lean - baseLean);
    const armDrive = Math.max(Math.abs(rShoulder - baseRSh), Math.abs(lShoulder - baseLSh));
    const engagement = Math.max(leanDelta, armDrive * 0.12);
    if (pNow.anchor === "both" && bob > -2.5 && bob < 0.8 && engagement > 2.5) {
      const targetDip = clamp(engagement * bobRate * 1.45 * env, 0, 3.2);
      const kneeAdd = clamp(targetDip * 5.2, 0, 14);
      bob = pNow.bob - targetDip;
      rKnee = clamp(pNow.rLeg.knee + kneeAdd, 8, 130);
      lKnee = clamp(pNow.lLeg.knee + kneeAdd, 8, 130);
      rHip = clamp(pNow.rLeg.hip + kneeAdd * 0.45, -60, 100);
      lHip = clamp(pNow.lLeg.hip + kneeAdd * 0.3, -60, 100);
    }

    return {
      frame: frameIdx,
      ease: "inOut",
      pose: {
        anchor: pNow.anchor,
        lean,
        neck,
        bob: round1(bob),
        dx: round1(pNow.dx),
        facing: round1(pNow.facing),
        rLeg: { hip: round1(rHip), knee: round1(rKnee) },
        lLeg: { hip: round1(lHip), knee: round1(lKnee) },
        rFoot: { x: round1(pNow.rFoot.x), y: round1(pNow.rFoot.y) },
        lFoot: { x: round1(pNow.lFoot.x), y: round1(pNow.lFoot.y) },
        rArm: { shoulder: round1(rShoulder), elbow: rElbow },
        lArm: { shoulder: round1(lShoulder), elbow: lElbow }
      }
    };
  });

  return {
    ...spec,
    notes: `${spec.notes ?? ""} Naturalized via 12-video human corpus feedback (kinetic-chain overlap, coupled weight-shift, counter-arm balance).`.trim(),
    poseKeys: newPoseKeys
  };
}

async function runCli() {
  const ref = JSON.parse(await readFile(path.join(repo, "motions", "templates", "human-reference.json"), "utf8"));
  const empirical = ref.empiricalSignatures;
  const baselines = JSON.parse(await readFile(path.join(repo, "motions", "baselines.json"), "utf8"));
  const neutralFrame = (baselines.clips ?? baselines).idle.frames[0];
  const specsDir = path.join(repo, "motions", "specs");
  const files = (await readdir(specsDir)).filter((f) => f.endsWith(".json")).sort();

  let upgraded = 0;
  let keptOriginal = 0;
  const downgraded = [];

  for (const file of files) {
    const fullPath = path.join(specsDir, file);
    const spec = JSON.parse(await readFile(fullPath, "utf8"));
    if (!/^V05-/.test(spec.wave ?? "")) continue;
    if ((spec.notes ?? "").includes("Naturalized via 12-video human corpus")) {
      keptOriginal++;
      continue;
    }

    let accepted = null;
    for (const intensity of [1.0, 0.7, 0.45]) {
      const cand = naturalizeSpecFromHuman(spec, empirical, intensity);
      const clip = buildKeyPoseClip(cand, neutralFrame);
      const kp = await keyPoseGates(clip, cand);
      const anat = anatomicalGates(clip, cand).filter((g) => !g.pass);
      if (kp.passed && anat.length === 0) {
        accepted = { cand, intensity };
        break;
      }
    }

    if (accepted) {
      await writeFile(fullPath, `${JSON.stringify(accepted.cand, null, 2)}\n`);
      upgraded++;
      if (accepted.intensity < 1.0) downgraded.push({ id: spec.id, intensity: accepted.intensity });
    } else {
      keptOriginal++;
    }
  }

  console.log(JSON.stringify({ upgraded, keptOriginal, downgraded }, null, 2));
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  runCli().catch((err) => {
    console.error(err instanceof Error ? err.message : String(err));
    process.exit(1);
  });
}
