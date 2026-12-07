import { execFile } from "node:child_process";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { promisify } from "node:util";
import { buildKeyPoseClip, keyPoseGates } from "./keypose.mjs";

const execFileAsync = promisify(execFile);
const repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");

const DEG = 180 / Math.PI;
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
const round1 = (v) => Math.round(v * 10) / 10;
const wrapDeg = (deg) => ((deg + 180) % 360 + 360) % 360 - 180;

// Standard MediaPipe Pose (33 landmarks) indices
const MP_IDX = {
  nose: 0,
  lShoulder: 11,
  rShoulder: 12,
  lElbow: 13,
  rElbow: 14,
  lWrist: 15,
  rWrist: 16,
  lHip: 23,
  rHip: 24,
  lKnee: 25,
  rKnee: 26,
  lAnkle: 27,
  rAnkle: 28
};

// Standard COCO-17 keypoint indices (MoveNet, YOLOv8-Pose, RTMPose, MMPose)
const COCO_IDX = {
  nose: 0,
  lShoulder: 5,
  rShoulder: 6,
  lElbow: 7,
  rElbow: 8,
  lWrist: 9,
  rWrist: 10,
  lHip: 11,
  rHip: 12,
  lKnee: 13,
  rKnee: 14,
  lAnkle: 15,
  rAnkle: 16
};

const REQUIRED_JOINTS = [
  "nose",
  "lShoulder",
  "rShoulder",
  "lElbow",
  "rElbow",
  "lWrist",
  "rWrist",
  "lHip",
  "rHip",
  "lKnee",
  "rKnee",
  "lAnkle",
  "rAnkle"
];

function mid(a, b) {
  return { x: (a.x + b.x) * 0.5, y: (a.y + b.y) * 0.5 };
}

function dist(a, b) {
  return Math.hypot(b.x - a.x, b.y - a.y);
}

/**
 * Normalize one frame from MediaPipe (33 landmarks), COCO (17 keypoints),
 * or named joint coordinates into canonical { x, y } image-space joints
 * (x right, y down).
 */
export function normalizeLandmarkFrame(rawFrame, format = "auto") {
  if (!rawFrame || typeof rawFrame !== "object") {
    throw new TypeError("Landmark frame must be an object.");
  }

  const arr = rawFrame.landmarks ?? rawFrame.keypoints ?? (Array.isArray(rawFrame) ? rawFrame : null);
  if (Array.isArray(arr)) {
    const detected =
      format === "mediapipe" || (format === "auto" && arr.length >= 29)
        ? MP_IDX
        : format === "coco" || (format === "auto" && arr.length >= 17)
          ? COCO_IDX
          : null;
    if (!detected) {
      throw new Error(`Unsupported landmark array length ${arr.length} for format "${format}". Expected MediaPipe (33) or COCO (17).`);
    }
    const out = {};
    for (const [name, idx] of Object.entries(detected)) {
      const pt = arr[idx];
      if (!pt || !Number.isFinite(pt.x) || !Number.isFinite(pt.y)) {
        throw new Error(`Missing or non-finite landmark "${name}" at index ${idx}.`);
      }
      out[name] = { x: Number(pt.x), y: Number(pt.y) };
    }
    return out;
  }

  const out = {};
  for (const name of REQUIRED_JOINTS) {
    const pt = rawFrame[name];
    if (!pt || !Number.isFinite(pt.x) || !Number.isFinite(pt.y)) {
      throw new Error(`Missing or non-finite named joint "${name}".`);
    }
    out[name] = { x: Number(pt.x), y: Number(pt.y) };
  }
  return out;
}

/**
 * Convert a single normalized 2D human frame into a Stickman StylePose.
 * Stickman's local coordinate conventions:
 * - Standing torso length = 45u, leg = 36+36 = 72u, arm = 28+28 = 56u
 * - `lean`: torso tilt forward in degrees (positive = leaning toward facing direction)
 * - `neck`: head pitch relative to torso in degrees
 * - `rLeg/lLeg.hip`: thigh angle from vertical down (positive = leg forward)
 * - `rLeg/lLeg.knee`: knee flexion in degrees (>= 0, shin bends backward from thigh)
 * - `rArm/lArm.shoulder`: upper arm angle from vertical down (positive = arm forward)
 * - `rArm/lArm.elbow`: elbow flexion in degrees (>= 0, forearm bends forward/up from upper arm)
 */
export function frameToStylePose(joints, context) {
  const { unitScale, originPelvisX, floorY, standingHipHeight, facing, travel } = context;
  const dir = facing < -0.05 ? -1 : 1;

  const pelvis = mid(joints.lHip, joints.rHip);
  const chest = mid(joints.lShoulder, joints.rShoulder);

  // Torso lean: angle from vertical UP (0,-1) toward facing direction (+dir, 0)
  const leanRaw = Math.atan2(dir * (chest.x - pelvis.x), pelvis.y - chest.y) * DEG;
  const lean = round1(clamp(leanRaw, -55, 65));

  // Neck angle relative to torso
  const headWorld = Math.atan2(dir * (joints.nose.x - chest.x), chest.y - joints.nose.y) * DEG;
  const neck = round1(clamp(wrapDeg(headWorld - leanRaw), -35, 35));

  // Downward segment angle in degrees (positive = rotated forward in facing direction)
  const downAngle = (a, b) => Math.atan2(dir * (b.x - a.x), b.y - a.y) * DEG;

  const solveLeg = (hip, knee, ankle) => {
    const thighDeg = downAngle(hip, knee);
    const shinDeg = downAngle(knee, ankle);
    const kneeFlex = clamp(wrapDeg(thighDeg - shinDeg), 0, 145);
    return {
      hip: round1(clamp(thighDeg, -75, 110)),
      knee: round1(kneeFlex)
    };
  };

  const solveArm = (shoulder, elbow, wrist, sideSign) => {
    const upperDeg = downAngle(shoulder, elbow);
    const foreDeg = downAngle(elbow, wrist);
    const elbowFlex = clamp(wrapDeg(foreDeg - upperDeg), 0, 155);
    const absFac = Math.abs(facing);
    const arm = {
      shoulder: round1(clamp(upperDeg, -140, 175)),
      elbow: round1(elbowFlex)
    };
    if (absFac < 0.4) {
      const spreadDeg = Math.atan2(sideSign * (elbow.x - shoulder.x), Math.max(4, elbow.y - shoulder.y)) * DEG;
      if (Math.abs(spreadDeg) > 8) {
        arm.spread = round1(clamp(spreadDeg, -20, 110));
      }
    }
    return arm;
  };

  const rLeg = solveLeg(joints.rHip, joints.rKnee, joints.rAnkle);
  const lLeg = solveLeg(joints.lHip, joints.lKnee, joints.lAnkle);
  const rArm = solveArm(joints.rShoulder, joints.rElbow, joints.rWrist, 1);
  const lArm = solveArm(joints.lShoulder, joints.lElbow, joints.lWrist, -1);

  const rFootH = Math.max(0, (floorY - joints.rAnkle.y) / unitScale);
  const lFootH = Math.max(0, (floorY - joints.lAnkle.y) / unitScale);
  const rPlanted = rFootH <= 3.0;
  const lPlanted = lFootH <= 3.0;

  let anchor = null;
  if (rPlanted && lPlanted) anchor = "both";
  else if (rPlanted) anchor = "r";
  else if (lPlanted) anchor = "l";

  const dx = travel ? round1((dir * (pelvis.x - originPelvisX)) / unitScale) : 0;
  const hipHeightU = (floorY - pelvis.y) / unitScale;
  const bob = round1(clamp(hipHeightU - standingHipHeight, -28, 32));

  const rFootX = round1((dir * (joints.rAnkle.x - originPelvisX)) / unitScale - (travel ? 0 : dx));
  const lFootX = round1((dir * (joints.lAnkle.x - originPelvisX)) / unitScale - (travel ? 0 : dx));

  return {
    anchor,
    lean,
    neck,
    bob,
    dx,
    facing: round1(clamp(facing, -1, 1)),
    rLeg,
    lLeg,
    rFoot: { x: rFootX, y: round1(rPlanted ? 0 : rFootH) },
    lFoot: { x: lFootX, y: round1(lPlanted ? 0 : lFootH) },
    rArm,
    lArm
  };
}

function poseFeatureVector(pose) {
  return [
    pose.lean,
    pose.neck * 0.6,
    pose.bob * 1.5,
    pose.dx * 0.4,
    pose.rLeg.hip,
    pose.rLeg.knee,
    pose.lLeg.hip,
    pose.lLeg.knee,
    pose.rArm.shoulder,
    pose.rArm.elbow,
    pose.lArm.shoulder,
    pose.lArm.elbow
  ];
}

function rdpKeyframeIndices(poses, toleranceDeg = 8.5, maxKeys = 14) {
  const n = poses.length;
  if (n <= 2) return Array.from({ length: n }, (_, i) => i);

  const vecs = poses.map(poseFeatureVector);
  const keep = new Set([0, n - 1]);

  // Preserve foot-contact anchor transitions so grounded steps never float mid-stride.
  for (let i = 1; i < n - 1; i++) {
    if (poses[i].anchor !== poses[i - 1].anchor) {
      keep.add(i);
    }
  }

  const segError = (i0, i1, i) => {
    const u = (i - i0) / Math.max(1, i1 - i0);
    const a = vecs[i0];
    const b = vecs[i1];
    const m = vecs[i];
    let maxDiff = 0;
    for (let k = 0; k < a.length; k++) {
      const pred = a[k] + (b[k] - a[k]) * u;
      maxDiff = Math.max(maxDiff, Math.abs(m[k] - pred));
    }
    return maxDiff;
  };

  const splitRange = (start, end) => {
    if (end - start <= 1) return;
    let bestIdx = -1;
    let bestErr = 0;
    for (let i = start + 1; i < end; i++) {
      const err = segError(start, end, i);
      if (err > bestErr) {
        bestErr = err;
        bestIdx = i;
      }
    }
    if (bestIdx > 0 && bestErr > toleranceDeg) {
      keep.add(bestIdx);
      splitRange(start, bestIdx);
      splitRange(bestIdx, end);
    }
  };

  splitRange(0, n - 1);

  let sorted = [...keep].sort((a, b) => a - b);
  while (sorted.length > maxKeys) {
    let dropPos = -1;
    let minLoss = Infinity;
    for (let i = 1; i < sorted.length - 1; i++) {
      const loss = segError(sorted[i - 1], sorted[i + 1], sorted[i]);
      if (loss < minLoss) {
        minLoss = loss;
        dropPos = i;
      }
    }
    if (dropPos < 0) break;
    sorted.splice(dropPos, 1);
  }
  return sorted;
}

function resampleJointFrames(jointFrames, sourceFps, targetFps = 30) {
  if (!Number.isFinite(sourceFps) || sourceFps <= 0 || Math.abs(sourceFps - targetFps) < 0.25) {
    return jointFrames;
  }
  const durationS = (jointFrames.length - 1) / sourceFps;
  const targetCount = Math.max(2, Math.round(durationS * targetFps) + 1);
  const out = [];
  for (let i = 0; i < targetCount; i++) {
    const srcPos = (i / (targetCount - 1)) * (jointFrames.length - 1);
    const i0 = Math.floor(srcPos);
    const i1 = Math.min(jointFrames.length - 1, i0 + 1);
    const u = srcPos - i0;
    const frame = {};
    for (const name of REQUIRED_JOINTS) {
      frame[name] = {
        x: jointFrames[i0][name].x + (jointFrames[i1][name].x - jointFrames[i0][name].x) * u,
        y: jointFrames[i0][name].y + (jointFrames[i1][name].y - jointFrames[i0][name].y) * u
      };
    }
    out.push(frame);
  }
  return out;
}

function median3(a, b, c) {
  return a + b + c - Math.min(a, b, c) - Math.max(a, b, c);
}

function smoothJointFrames(jointFrames, passes = 1) {
  if (jointFrames.length < 3) return jointFrames;
  // 3-frame median despike removes single-frame detector jitter on real-world video.
  let curr = jointFrames.map((frame, i) => {
    if (i === 0 || i === jointFrames.length - 1) return frame;
    const prev = jointFrames[i - 1];
    const next = jointFrames[i + 1];
    const out = {};
    for (const name of REQUIRED_JOINTS) {
      out[name] = {
        x: median3(prev[name].x, frame[name].x, next[name].x),
        y: median3(prev[name].y, frame[name].y, next[name].y)
      };
    }
    return out;
  });
  for (let p = 0; p < passes; p++) {
    curr = curr.map((frame, i) => {
      if (i === 0 || i === curr.length - 1) return frame;
      const prev = curr[i - 1];
      const next = curr[i + 1];
      const out = {};
      for (const name of REQUIRED_JOINTS) {
        out[name] = {
          x: prev[name].x * 0.25 + frame[name].x * 0.5 + next[name].x * 0.25,
          y: prev[name].y * 0.25 + frame[name].y * 0.5 + next[name].y * 0.25
        };
      }
      return out;
    });
  }
  return curr;
}

/**
 * Retarget a sequence of 2D human pose landmark frames into a Stickman draft motion spec.
 */
export function retargetLandmarksToSpec(input, options = {}) {
  const rawFrames = Array.isArray(input) ? input : input?.frames;
  if (!Array.isArray(rawFrames) || rawFrames.length < 2) {
    throw new Error("Input landmark payload must contain at least 2 frames.");
  }

  const format = options.format ?? input?.format ?? "auto";
  const sourceFps = Number(options.sourceFps ?? input?.fps ?? 30);
  const smoothPasses = Math.max(0, Math.round(options.smoothPasses ?? 1));
  const id = options.id ?? input?.id ?? "human-reference-draft";
  const label = options.label ?? input?.label ?? id.replaceAll("-", " ");
  const kind = options.kind ?? (options.loop ? "loop" : "oneshot");
  const loop = Boolean(options.loop ?? kind === "loop");
  const travel = options.travel ?? "in-place";
  const category = options.category ?? "gestures";
  const toleranceDeg = Number(options.toleranceDeg ?? 8.5);
  const maxKeys = Math.max(3, Math.round(options.maxKeys ?? 14));

  const normalized = rawFrames.map((f) => normalizeLandmarkFrame(f, format));
  const resampled = resampleJointFrames(normalized, sourceFps, 30);
  const smoothed = smoothJointFrames(resampled, smoothPasses);

  // Estimate median torso length to establish rig unit scale (45u = torso height).
  const torsoLengths = smoothed
    .map((j) => dist(mid(j.lHip, j.rHip), mid(j.lShoulder, j.rShoulder)))
    .filter((v) => v > 1e-4)
    .sort((a, b) => a - b);
  if (torsoLengths.length === 0) {
    throw new Error("Could not estimate torso height from input landmarks.");
  }
  const medianTorso = torsoLengths[Math.floor(torsoLengths.length / 2)];
  const unitScale = medianTorso / 45;

  // Estimate floorY from the 92nd percentile of lowest ankle Y (image-space Y grows downward).
  const ankleYs = smoothed
    .flatMap((j) => [j.lAnkle.y, j.rAnkle.y])
    .sort((a, b) => a - b);
  const floorY = ankleYs[Math.min(ankleYs.length - 1, Math.floor(ankleYs.length * 0.92))];

  // Estimate facing from net horizontal travel or nose offset relative to shoulders.
  let facing = options.facing;
  if (facing === undefined) {
    const pStart = mid(smoothed[0].lHip, smoothed[0].rHip);
    const pEnd = mid(smoothed[smoothed.length - 1].lHip, smoothed[smoothed.length - 1].rHip);
    const netDx = pEnd.x - pStart.x;
    if (Math.abs(netDx) > medianTorso * 0.4) {
      facing = netDx >= 0 ? 1 : -1;
    } else {
      const avgNoseOffset =
        smoothed.reduce((acc, j) => acc + (j.nose.x - mid(j.lShoulder, j.rShoulder).x), 0) / smoothed.length;
      const shoulderWidth =
        smoothed.reduce((acc, j) => acc + Math.abs(j.rShoulder.x - j.lShoulder.x), 0) / smoothed.length;
      if (shoulderWidth > medianTorso * 0.55 && Math.abs(avgNoseOffset) < medianTorso * 0.12) {
        facing = 0;
      } else {
        facing = avgNoseOffset >= 0 ? 1 : -1;
      }
    }
  }

  const originPelvisX = mid(smoothed[0].lHip, smoothed[0].rHip).x;
  const firstHipHeightU = (floorY - mid(smoothed[0].lHip, smoothed[0].rHip).y) / unitScale;
  const standingHipHeight = clamp(firstHipHeightU, 52, 74);

  const poses = smoothed.map((j) =>
    frameToStylePose(j, {
      unitScale,
      originPelvisX,
      floorY,
      standingHipHeight,
      facing,
      travel: travel === "travel"
    })
  );

  // Enforce clean loop closure if requested.
  if (loop && poses.length > 2) {
    poses[poses.length - 1] = structuredClone(poses[0]);
  }

  const keyIndices = rdpKeyframeIndices(poses, toleranceDeg, maxKeys);
  const poseKeys = keyIndices.map((frameIdx) => ({
    frame: frameIdx,
    pose: poses[frameIdx],
    ease: "inOut"
  }));

  const strideLength =
    travel === "travel"
      ? round1(Math.abs(poses[poses.length - 1].dx - poses[0].dx))
      : 0;

  return {
    id,
    label,
    summary: options.summary ?? `${label} motion retargeted from open-source human reference landmarks.`,
    status: "draft",
    category,
    kind,
    travel,
    view: Math.abs(facing) < 0.35 ? "front" : "side",
    contacts: ["lFoot", "rFoot"],
    prop: options.prop ?? null,
    aim: null,
    facingChange: 0,
    mirrorable: true,
    tags: options.tags ?? ["human-reference", category],
    source: {
      dataset: "human-video-reference",
      reference: options.reference ?? input?.reference ?? "open-license-human-video",
      license: options.referenceLicense ?? input?.referenceLicense ?? "CC0 / original retargeted poseKeys"
    },
    frames: poses.length,
    loop,
    strideLength,
    markers: {
      start: 0,
      peak: poseKeys[Math.floor(poseKeys.length / 2)]?.frame ?? Math.floor(poses.length / 2),
      end: poses.length - 1
    },
    poseKeys
  };
}

/**
 * Extract 30fps PNG frames and an optional horizontal contact sheet from a local
 * open-license human reference video using ffmpeg-static.
 */
export async function extractVideoReferenceFrames(videoPath, outDir, { fps = 30, maxSeconds = 10 } = {}) {
  const ffmpegMod = await import("ffmpeg-static");
  const ffmpegBin = ffmpegMod.default ?? ffmpegMod;
  if (typeof ffmpegBin !== "string" || !ffmpegBin) {
    throw new Error("ffmpeg-static binary is unavailable. Install optional dependencies first.");
  }
  await mkdir(outDir, { recursive: true });
  const pattern = path.join(outDir, "frame-%04d.png");
  await execFileAsync(ffmpegBin, [
    "-y",
    "-i",
    videoPath,
    "-t",
    String(maxSeconds),
    "-vf",
    `fps=${fps},scale=640:-2`,
    pattern
  ]);
  return { outDir, pattern, fps };
}

async function runCli() {
  const args = process.argv.slice(2);
  const getArg = (flag) => {
    const idx = args.indexOf(flag);
    return idx >= 0 ? args[idx + 1] : undefined;
  };

  const extractVideo = getArg("--extract-frames");
  if (extractVideo) {
    const outDir = path.resolve(getArg("--out-dir") ?? path.join(repo, ".release-local", "video-frames"));
    const fps = Number(getArg("--fps") ?? 30);
    const maxSeconds = Number(getArg("--max-seconds") ?? 8);
    const res = await extractVideoReferenceFrames(path.resolve(extractVideo), outDir, { fps, maxSeconds });
    console.log(JSON.stringify({ extracted: true, ...res }, null, 2));
    return;
  }

  const videoPath = getArg("--video");
  let inputPath = getArg("--landmarks");
  if (videoPath && !inputPath) {
    const tmpOut = path.resolve(
      getArg("--landmarks-out") ??
        path.join(repo, ".release-local", "refs", `${path.parse(videoPath).name}.landmarks.json`)
    );
    const uvArgs = [
      "run",
      "--with",
      "mediapipe",
      "--with",
      "opencv-python",
      "python",
      path.join(repo, "scripts", "motions", "extract-pose.py"),
      "--video",
      path.resolve(videoPath),
      "--out",
      tmpOut
    ];
    if (getArg("--start-sec")) uvArgs.push("--start-sec", getArg("--start-sec"));
    if (getArg("--max-frames")) uvArgs.push("--max-frames", getArg("--max-frames"));
    await execFileAsync("uv", uvArgs, { cwd: repo, maxBuffer: 10 * 1024 * 1024 });
    inputPath = tmpOut;
  }

  if (!inputPath) {
    console.error(
      "Usage:\n" +
        "  node scripts/motions/from-video.mjs --video <human.mp4|webm> --id <motion-id> [--out <spec.json>] [--start-sec 0] [--max-frames 120] [--travel in-place|travel] [--loop]\n" +
        "  node scripts/motions/from-video.mjs --landmarks <pose.json> --id <motion-id> [--out <spec.json>] [--travel in-place|travel] [--loop] [--category gestures]\n" +
        "  node scripts/motions/from-video.mjs --extract-frames <reference.mp4> --out-dir <dir> [--fps 30] [--max-seconds 8]"
    );
    process.exit(2);
  }

  const raw = JSON.parse(await readFile(path.resolve(inputPath), "utf8"));
  const spec = retargetLandmarksToSpec(raw, {
    id: getArg("--id"),
    label: getArg("--label"),
    category: getArg("--category"),
    travel: getArg("--travel"),
    loop: args.includes("--loop"),
    format: getArg("--format"),
    toleranceDeg: getArg("--tolerance") ? Number(getArg("--tolerance")) : undefined,
    maxKeys: getArg("--max-keys") ? Number(getArg("--max-keys")) : undefined,
    reference: getArg("--reference")
  });

  const baselinesRaw = JSON.parse(await readFile(path.join(repo, "motions", "baselines.json"), "utf8"));
  const neutralFrame = (baselinesRaw.clips ?? baselinesRaw).idle.frames[0];
  const clip = buildKeyPoseClip(spec, neutralFrame);
  const gates = await keyPoseGates(clip, spec);

  const outPath = getArg("--out");
  if (outPath) {
    await mkdir(path.dirname(path.resolve(outPath)), { recursive: true });
    await writeFile(path.resolve(outPath), `${JSON.stringify(spec, null, 2)}\n`);
  }

  console.log(
    JSON.stringify(
      {
        id: spec.id,
        frames: spec.frames,
        poseKeys: spec.poseKeys.length,
        passed: gates.passed,
        failures: gates.failures,
        writtenTo: outPath ? path.resolve(outPath) : null
      },
      null,
      2
    )
  );
  if (!gates.passed) process.exit(1);
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  runCli().catch((err) => {
    console.error(err instanceof Error ? err.message : String(err));
    process.exit(1);
  });
}
