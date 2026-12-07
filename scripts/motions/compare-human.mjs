import { readdir, readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { compileAnimation, sampleAnimation } from "../../dist/index.js";
import { measureBiomechanics } from "./analyze-human-corpus.mjs";

const repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
const DEG = 180 / Math.PI;
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
const round = (v, d = 2) => {
  const f = 10 ** d;
  return Math.round(v * f) / f;
};
const wrapDeg = (deg) => ((deg + 180) % 360 + 360) % 360 - 180;

function sampledActorToStylePose(actor, baseHipY) {
  const seg = Object.fromEntries(actor.segments.map((s) => [s.id, s]));
  const dir = (actor.facing ?? 1) < -0.05 ? -1 : 1;
  const torso = seg["torso"];
  const torsoLen = Math.hypot(torso.x2 - torso.x1, torso.y2 - torso.y1) || 45;
  const unit = torsoLen / 45;

  const lean = Math.atan2(dir * (torso.x2 - torso.x1), torso.y1 - torso.y2) * DEG;
  const headWorld = Math.atan2(dir * (actor.head.x - torso.x2), torso.y2 - actor.head.y) * DEG;
  const neck = wrapDeg(headWorld - lean);
  const downAng = (s) => Math.atan2(dir * (s.x2 - s.x1), s.y2 - s.y1) * DEG;

  const rThigh = downAng(seg["right-thigh"]);
  const rShin = downAng(seg["right-shin"]);
  const lThigh = downAng(seg["left-thigh"]);
  const lShin = downAng(seg["left-shin"]);
  const rUp = downAng(seg["right-upper-arm"]);
  const rFo = downAng(seg["right-forearm"]);
  const lUp = downAng(seg["left-upper-arm"]);
  const lFo = downAng(seg["left-forearm"]);

  return {
    lean,
    neck,
    bob: (baseHipY - torso.y1) / unit,
    rLeg: { hip: rThigh, knee: clamp(wrapDeg(rThigh - rShin), 0, 145) },
    lLeg: { hip: lThigh, knee: clamp(wrapDeg(lThigh - lShin), 0, 145) },
    rArm: { shoulder: rUp, elbow: clamp(wrapDeg(rFo - rUp), 0, 155) },
    lArm: { shoulder: lUp, elbow: clamp(wrapDeg(lFo - lUp), 0, 155) }
  };
}

/**
 * Score one Stickman motion (0..100) against the empirical 12-video human corpus signatures.
 * Standing gestures (small pelvis vertical range) are scored for crisp upright posture rather
 * than athletic squat/deadlift bob coupling, preventing unnatural knee-buckling incentives.
 */
export function scoreAgainstHumanCorpus(bio, target, options = {}) {
  // 1. Kinetic-chain overlapping action (shoulder->elbow lag > 0, ideal ~1.5..3.5 frames)
  const lag = bio.shoulderToElbowLagFrames;
  const chainScore =
    lag >= 1 && lag <= 4.5
      ? 100
      : lag > 0 && lag < 1
        ? 60 + lag * 40
        : lag > 4.5
          ? Math.max(40, 100 - (lag - 4.5) * 15)
          : Math.max(25, 45 + lag * 10);

  // 2. Velocity bell-curve smoothness (human target ~2.67)
  const bellDiff = Math.abs(bio.velocityBellRatio - target.targetVelocityBellRatio);
  const bellScore = clamp(100 - bellDiff * 28, 20, 100);

  // 3. Free-arm counter-balance liveness (human target ~0.37, avoid dead-frozen 0.0)
  const freeScore =
    bio.freeArmCounterRatio >= 0.14 && bio.freeArmCounterRatio <= 0.85
      ? 100 - Math.abs(bio.freeArmCounterRatio - target.targetFreeArmCounterRatio) * 45
      : bio.freeArmCounterRatio < 0.14
        ? clamp((bio.freeArmCounterRatio / 0.14) * 70, 10, 70)
        : 85;

  // 4. Pelvis bob / weight-shift coupling:
  // Standing gestures (hand wave, sign language, expressive standing poses) naturally have
  // 0..3u vertical bob; only dynamic locomotion / crouch / jump motions couple pelvis drop to lean.
  const standingGesture = options.standingGesture ?? bio.bobRangeUnits < 4.0;
  const bobScore = standingGesture
    ? (bio.bobRangeUnits <= 3.5 ? 95 : clamp(95 - (bio.bobRangeUnits - 3.5) * 10, 50, 95))
    : clamp(100 - Math.abs(bio.bobPerLeanDeg - target.targetBobPerLeanDeg) * 60, 55, 100);

  const overall = round(chainScore * 0.35 + bellScore * 0.25 + freeScore * 0.2 + bobScore * 0.2, 1);
  return {
    overall,
    chainScore: round(chainScore, 1),
    bellScore: round(bellScore, 1),
    freeScore: round(freeScore, 1),
    bobScore: round(bobScore, 1)
  };
}

export async function benchmarkWaveMotions(waveFilter = /^V05-/) {
  const ref = JSON.parse(await readFile(path.join(repo, "motions", "templates", "human-reference.json"), "utf8"));
  const target = ref.empiricalSignatures;
  const specFiles = (await readdir(path.join(repo, "motions", "specs"))).filter((f) => f.endsWith(".json")).sort();
  const rows = [];

  for (const file of specFiles) {
    const spec = JSON.parse(await readFile(path.join(repo, "motions", "specs", file), "utf8"));
    if (waveFilter && !waveFilter.test(spec.wave ?? "")) continue;
    const compiled = compileAnimation({
      version: "stickman.animation/v2",
      canvas: { width: 800, height: 450, fps: 30 },
      actors: [{ id: "a", x: "center", facing: "right", actions: [{ action: spec.id }] }]
    });
    if (!compiled.valid || !compiled.program) continue;
    const dur = compiled.program.spec.durationMs;
    const steps = Math.max(4, Math.round((dur / 1000) * 30));
    const poses = [];
    let baseHipY = null;
    for (let i = 0; i <= steps; i++) {
      const f = sampleAnimation(compiled.program, (dur * i) / steps, "normal");
      const actor = f.actors[0];
      const torso = actor.segments.find((s) => s.id === "torso");
      if (baseHipY === null) baseHipY = torso.y1;
      poses.push(sampledActorToStylePose(actor, baseHipY));
    }
    const bio = measureBiomechanics(poses, 30);
    const score = scoreAgainstHumanCorpus(bio, target);
    rows.push({ id: spec.id, wave: spec.wave, bio, score });
  }

  const avg = (fn) => round(rows.reduce((s, r) => s + fn(r), 0) / Math.max(1, rows.length), 1);
  return {
    count: rows.length,
    corpusTarget: target,
    averages: {
      overall: avg((r) => r.score.overall),
      chainScore: avg((r) => r.score.chainScore),
      bellScore: avg((r) => r.score.bellScore),
      freeScore: avg((r) => r.score.freeScore),
      bobScore: avg((r) => r.score.bobScore),
      positiveChainLagCount: rows.filter((r) => r.bio.shoulderToElbowLagFrames >= 0.8).length
    },
    lowest: [...rows].sort((a, b) => a.score.overall - b.score.overall).slice(0, 8).map((r) => ({ id: r.id, overall: r.score.overall, lag: r.bio.shoulderToElbowLagFrames, bob: r.bio.bobRangeUnits, free: r.bio.freeArmCounterRatio })),
    highest: [...rows].sort((a, b) => b.score.overall - a.score.overall).slice(0, 5).map((r) => ({ id: r.id, overall: r.score.overall, lag: r.bio.shoulderToElbowLagFrames, bob: r.bio.bobRangeUnits, free: r.bio.freeArmCounterRatio }))
  };
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  const allMode = process.argv.includes("--all");
  const report = await benchmarkWaveMotions(allMode ? null : /^V05-/);
  console.log(JSON.stringify(report, null, 2));
}
