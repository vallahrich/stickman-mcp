import { readdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { frameToStylePose, normalizeLandmarkFrame } from "./from-video.mjs";

const repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
const round = (v, d = 3) => {
  const f = 10 ** d;
  return Math.round(v * f) / f;
};

const REFERENCE_META = {
  "stairs": { title: "File:Man ascending stairs.ogv", url: "https://commons.wikimedia.org/wiki/File:Man_ascending_stairs.ogv", license: "CC BY-SA 3.0", family: "locomotion" },
  "squat": { title: "File:Squat - exercise demonstration video.webm", url: "https://commons.wikimedia.org/wiki/File:Squat_-_exercise_demonstration_video.webm", license: "CC BY 3.0", family: "posture" },
  "deadlift": { title: "File:Deadlift - exercise demonstration video.webm", url: "https://commons.wikimedia.org/wiki/File:Deadlift_-_exercise_demonstration_video.webm", license: "CC BY 3.0", family: "lifting" },
  "overhead-press": { title: "File:Shoulder press - exercise demonstration video.webm", url: "https://commons.wikimedia.org/wiki/File:Shoulder_press_-_exercise_demonstration_video.webm", license: "CC BY 3.0", family: "reach" },
  "pull-up": { title: "File:Pull-ups - exercise demonstration video.webm", url: "https://commons.wikimedia.org/wiki/File:Pull-ups_-_exercise_demonstration_video.webm", license: "CC BY 3.0", family: "pull" },
  "power-jump": { title: "File:Conditioning Drill 1- Power Jump.webm", url: "https://commons.wikimedia.org/wiki/File:Conditioning_Drill_1-_Power_Jump.webm", license: "Public domain", family: "jump" },
  "staggered-jump": { title: "File:Conditioning Drill 3- Alternate Staggered Squat Jump.webm", url: "https://commons.wikimedia.org/wiki/File:Conditioning_Drill_3-_Alternate_Staggered_Squat_Jump.webm", license: "Public domain", family: "jump" },
  "hand-wave": { title: "File:HandWaveExample.webm", url: "https://commons.wikimedia.org/wiki/File:HandWaveExample.webm", license: "CC BY-SA 4.0", family: "gesture" },
  "gesture-thanks-cc0": { title: "File:BIM terima kasih.webm", url: "https://commons.wikimedia.org/wiki/File:BIM_terima_kasih.webm", license: "CC0", family: "gesture" },
  "gesture-hello": { title: 'File:"Hello" in Nigerian sign language.webm', url: "https://commons.wikimedia.org/wiki/File:%22Hello%22_in_Nigerian_sign_language.webm", license: "CC BY-SA 4.0", family: "gesture" },
  "gesture-thanks-nsl": { title: "File:‘thank you’ in Nigerian Sign Language.webm", url: "https://commons.wikimedia.org/wiki/File:%E2%80%98thank_you%E2%80%99_in_Nigerian_Sign_Language.webm", license: "CC BY-SA 4.0", family: "gesture" },
  "gesture-hi-arsl": { title: "File:Armenian Sign Language (ArSL) - ողջույն - hi!.webm", url: "https://commons.wikimedia.org/wiki/File:Armenian_Sign_Language_(ArSL)_-_%D5%B8%D5%B2%D5%BB%D5%B8%D6%82%D5%B5%D5%B6_-_hi!.webm", license: "CC BY-SA 4.0", family: "gesture" },
  "boxing-pd": { title: "File:Boxing 1892 by William Dickson.webm", url: "https://commons.wikimedia.org/wiki/File:Boxing_1892_by_William_Dickson.webm", license: "Public domain", family: "action" },
  "jogging": { title: "File:Jogging - near arakawa river - tokyo japan - 2022 may 3.webm", url: "https://commons.wikimedia.org/wiki/File:Jogging_-_near_arakawa_river_-_tokyo_japan_-_2022_may_3.webm", license: "CC BY 4.0", family: "locomotion" }
};

function median(values) {
  if (values.length === 0) return 0;
  const s = [...values].sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 === 0 ? (s[m - 1] + s[m]) * 0.5 : s[m];
}

function diffAbs(series) {
  const out = [];
  for (let i = 1; i < series.length; i++) out.push(Math.abs(series[i] - series[i - 1]));
  return out;
}

/**
 * Find cross-correlation lag in frames (positive = `lead` peaks before `follow`)
 * over [-maxLag..+maxLag].
 */
export function crossCorrelationLag(lead, follow, maxLag = 6) {
  const n = Math.min(lead.length, follow.length);
  if (n < maxLag * 2 + 4) return { lag: 0, corr: 0 };
  const meanA = lead.reduce((s, v) => s + v, 0) / n;
  const meanB = follow.reduce((s, v) => s + v, 0) / n;
  const a = lead.map((v) => v - meanA);
  const b = follow.map((v) => v - meanB);

  let bestLag = 0;
  let bestCorr = -Infinity;
  for (let lag = -maxLag; lag <= maxLag; lag++) {
    let num = 0;
    let denA = 0;
    let denB = 0;
    for (let i = 0; i < n; i++) {
      const j = i + lag;
      if (j < 0 || j >= n) continue;
      num += a[i] * b[j];
      denA += a[i] * a[i];
      denB += b[j] * b[j];
    }
    const denom = Math.sqrt(denA * denB);
    const corr = denom > 1e-6 ? num / denom : 0;
    if (corr > bestCorr) {
      bestCorr = corr;
      bestLag = lag;
    }
  }
  return { lag: bestLag, corr: round(bestCorr, 3) };
}

/**
 * Compute biomechanical naturalism signatures from a sequence of StylePose frames at 30fps.
 */
export function measureBiomechanics(poses, fps = 30) {
  const leans = poses.map((p) => p.lean);
  const necks = poses.map((p) => p.neck);
  const bobs = poses.map((p) => p.bob);
  const rSh = poses.map((p) => p.rArm.shoulder);
  const rEl = poses.map((p) => p.rArm.elbow);
  const lSh = poses.map((p) => p.lArm.shoulder);
  const lEl = poses.map((p) => p.lArm.elbow);
  const rKn = poses.map((p) => p.rLeg.knee);
  const lKn = poses.map((p) => p.lLeg.knee);

  const range = (arr) => Math.max(...arr) - Math.min(...arr);
  const rRange = range(rSh) + range(rEl);
  const lRange = range(lSh) + range(lEl);
  const activeSh = rRange >= lRange ? rSh : lSh;
  const activeEl = rRange >= lRange ? rEl : lEl;
  const freeSh = rRange >= lRange ? lSh : rSh;

  const vLean = diffAbs(leans);
  const vNeck = diffAbs(necks);
  const vSh = diffAbs(activeSh);
  const vEl = diffAbs(activeEl);
  const vFreeSh = diffAbs(freeSh);

  const torsoToShoulder = crossCorrelationLag(vLean, vSh, 6);
  const shoulderToElbow = crossCorrelationLag(vSh, vEl, 6);
  const torsoToHead = crossCorrelationLag(vLean, vNeck, 6);

  // Measure attack / settle asymmetry on the primary active arm angle.
  const minA = Math.min(...activeSh);
  const maxA = Math.max(...activeSh);
  const spanA = maxA - minA;
  let attackRatio = 0.5;
  if (spanA > 12) {
    const peakIdx = activeSh.indexOf(maxA);
    const troughBefore = Math.max(0, activeSh.slice(0, peakIdx + 1).reduce((best, v, i, arr) => (v < arr[best] ? i : best), 0));
    let settleAfter = activeSh.length - 1;
    for (let i = peakIdx + 1; i < activeSh.length; i++) {
      if (activeSh[i] <= minA + spanA * 0.25) {
        settleAfter = i;
        break;
      }
    }
    const beatLen = settleAfter - troughBefore;
    if (beatLen >= 6 && peakIdx > troughBefore && settleAfter > peakIdx) {
      attackRatio = (peakIdx - troughBefore) / beatLen;
    }
  }

  // Velocity bell ratio (peak / mean moving speed; minimum-jerk bell ≈ 1.88-2.5)
  const movingSpeeds = vSh.filter((v) => v > 0.4);
  const meanMoving = movingSpeeds.length ? movingSpeeds.reduce((s, v) => s + v, 0) / movingSpeeds.length : 0;
  const maxMoving = movingSpeeds.length ? Math.max(...movingSpeeds) : 0;
  const velocityBellRatio = meanMoving > 1e-4 ? maxMoving / meanMoving : 1;

  // Free-arm liveness (free arm moves subtly when active arm / torso moves)
  const activeSpan = Math.max(1, range(activeSh));
  const freeArmCounterRatio = range(freeSh) / activeSpan;

  // Pelvis bob & knee-softness coupling with torso lean
  const leanSpan = Math.max(1, range(leans));
  const bobRange = range(bobs);
  const kneeRange = Math.max(range(rKn), range(lKn));
  const bobPerLeanDeg = bobRange / leanSpan;
  const kneePerLeanDeg = kneeRange / leanSpan;

  const scaleTo30 = 30 / Math.max(1, fps);
  return {
    frames: poses.length,
    torsoToShoulderLagFrames: round(torsoToShoulder.lag * scaleTo30, 2),
    torsoToShoulderCorr: torsoToShoulder.corr,
    shoulderToElbowLagFrames: round(shoulderToElbow.lag * scaleTo30, 2),
    shoulderToElbowCorr: shoulderToElbow.corr,
    torsoToHeadLagFrames: round(torsoToHead.lag * scaleTo30, 2),
    attackRatio: round(attackRatio, 3),
    velocityBellRatio: round(velocityBellRatio, 2),
    freeArmCounterRatio: round(Math.min(1, freeArmCounterRatio), 3),
    leanRangeDeg: round(range(leans), 1),
    activeShoulderRangeDeg: round(range(activeSh), 1),
    activeElbowRangeDeg: round(range(activeEl), 1),
    bobRangeUnits: round(bobRange, 2),
    bobPerLeanDeg: round(Math.min(2, bobPerLeanDeg), 3),
    kneePerLeanDeg: round(Math.min(4, kneePerLeanDeg), 3)
  };
}

export async function analyzeCorpusDirectory(refsDir) {
  const files = (await readdir(refsDir)).filter((f) => f.endsWith(".landmarks.json")).sort();
  const accepted = [];
  const rejected = [];

  for (const file of files) {
    const id = file.replace(/\.landmarks\.json$/, "");
    const raw = JSON.parse(await readFile(path.join(refsDir, file), "utf8"));
    const detectionRate = raw.framesRead > 0 ? raw.framesDetected / raw.framesRead : 0;
    const visibilities = (raw.frames ?? []).map((f) => f.avgVisibility).filter((v) => typeof v === "number");
    const avgVis = visibilities.length ? visibilities.reduce((s, v) => s + v, 0) / visibilities.length : 0;

    if (detectionRate < 0.85 || avgVis < 0.58 || (raw.frames?.length ?? 0) < 30) {
      rejected.push({ id, reason: `low-tracking (detection=${round(detectionRate, 2)}, vis=${round(avgVis, 2)})` });
      continue;
    }

    const normalized = raw.frames.map((f) => normalizeLandmarkFrame(f, "mediapipe"));
    const torsoLens = normalized.map((j) => {
      const hip = { x: (j.lHip.x + j.rHip.x) * 0.5, y: (j.lHip.y + j.rHip.y) * 0.5 };
      const sh = { x: (j.lShoulder.x + j.rShoulder.x) * 0.5, y: (j.lShoulder.y + j.rShoulder.y) * 0.5 };
      return Math.hypot(sh.x - hip.x, sh.y - hip.y);
    });
    const medTorso = median(torsoLens);
    const meanTorso = torsoLens.reduce((s, v) => s + v, 0) / torsoLens.length;
    const torsoStd = Math.sqrt(torsoLens.reduce((s, v) => s + (v - meanTorso) ** 2, 0) / torsoLens.length);
    const torsoCv = meanTorso > 1e-3 ? torsoStd / meanTorso : 1;

    if (torsoCv > 0.28 || medTorso < 35) {
      rejected.push({ id, reason: `unstable-scale (torsoCv=${round(torsoCv, 2)}, medTorso=${round(medTorso, 1)}px)` });
      continue;
    }

    const unitScale = medTorso / 45;
    const ankleYs = normalized.flatMap((j) => [j.lAnkle.y, j.rAnkle.y]).sort((a, b) => a - b);
    const floorY = ankleYs[Math.min(ankleYs.length - 1, Math.floor(ankleYs.length * 0.92))];
    const originPelvisX = (normalized[0].lHip.x + normalized[0].rHip.x) * 0.5;
    const firstHipHeightU = (floorY - (normalized[0].lHip.y + normalized[0].rHip.y) * 0.5) / unitScale;
    const standingHipHeight = Math.max(52, Math.min(74, firstHipHeightU));
    const avgNoseOffset =
      normalized.reduce((s, j) => s + (j.nose.x - (j.lShoulder.x + j.rShoulder.x) * 0.5), 0) / normalized.length;
    const facing = avgNoseOffset >= 0 ? 1 : -1;

    const poses = normalized.map((j) =>
      frameToStylePose(j, { unitScale, originPelvisX, floorY, standingHipHeight, facing, travel: false })
    );
    const bio = measureBiomechanics(poses, raw.fps || 30);
    const meta = REFERENCE_META[id] ?? { title: raw.video, url: "", license: "open-license", family: "general" };
    accepted.push({
      id,
      ...meta,
      fps: raw.fps,
      framesDetected: raw.framesDetected,
      avgVisibility: round(avgVis, 3),
      torsoCv: round(torsoCv, 3),
      biomechanics: bio
    });
  }

  const positiveChainLags = accepted
    .map((r) => r.biomechanics.shoulderToElbowLagFrames)
    .filter((v) => v > 0 && v <= 5);
  const positiveTorsoLags = accepted
    .map((r) => r.biomechanics.torsoToShoulderLagFrames)
    .filter((v) => v >= 0 && v <= 5);
  const attackRatios = accepted
    .map((r) => r.biomechanics.attackRatio)
    .filter((v) => v >= 0.2 && v <= 0.75);
  const bellRatios = accepted.map((r) => r.biomechanics.velocityBellRatio).filter((v) => v >= 1.2 && v <= 6);
  const counterRatios = accepted.map((r) => r.biomechanics.freeArmCounterRatio).filter((v) => v > 0.05 && v < 0.95);
  const bobCouplings = accepted.map((r) => r.biomechanics.bobPerLeanDeg).filter((v) => v > 0.02 && v < 1.2);

  const empiricalSignatures = {
    corpusVideosAccepted: accepted.length,
    corpusVideosRejected: rejected.length,
    torsoToShoulderLagFrames: round(positiveTorsoLags.length ? median(positiveTorsoLags) : 2, 2),
    shoulderToElbowLagFrames: round(positiveChainLags.length ? median(positiveChainLags) : 2.5, 2),
    targetAttackRatio: round(attackRatios.length ? median(attackRatios) : 0.38, 3),
    targetVelocityBellRatio: round(bellRatios.length ? median(bellRatios) : 2.35, 2),
    targetFreeArmCounterRatio: round(counterRatios.length ? median(counterRatios) : 0.28, 3),
    targetBobPerLeanDeg: round(bobCouplings.length ? median(bobCouplings) : 0.18, 3)
  };

  return { empiricalSignatures, accepted, rejected };
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  const refsDir = path.resolve(process.argv[2] ?? path.join(repo, ".release-local", "refs"));
  const result = await analyzeCorpusDirectory(refsDir);
  const templatePath = path.join(repo, "motions", "templates", "human-reference.json");
  const existing = JSON.parse(await readFile(templatePath, "utf8"));
  const updated = {
    ...existing,
    schema: "stickman.human-reference-templates/v2",
    generatedFrom: `Quality-gated corpus of ${result.accepted.length} open-license Wikimedia Commons human videos (out of ${result.accepted.length + result.rejected.length} screened) analyzed via MediaPipe PoseLandmarker (scripts/motions/extract-pose.py + scripts/motions/analyze-human-corpus.mjs).`,
    empiricalSignatures: result.empiricalSignatures,
    references: result.accepted.map((r) => ({
      id: r.id,
      title: r.title,
      url: r.url,
      license: r.license,
      family: r.family,
      framesDetected: r.framesDetected,
      avgVisibility: r.avgVisibility,
      torsoCv: r.torsoCv,
      biomechanics: r.biomechanics
    })),
    rejectedScreenings: result.rejected
  };
  await writeFile(templatePath, `${JSON.stringify(updated, null, 2)}\n`);
  console.log(JSON.stringify({ empiricalSignatures: result.empiricalSignatures, accepted: result.accepted.map((r) => r.id), rejected: result.rejected }, null, 2));
}
