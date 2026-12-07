import { execFileSync } from "node:child_process";
import { readdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { buildKeyPoseClip, keyPoseGates } from "./keypose.mjs";
import { anatomicalGates } from "./helpers.mjs";
import { measureBiomechanics } from "./analyze-human-corpus.mjs";
import { scoreAgainstHumanCorpus } from "./compare-human.mjs";

const repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
const DEG = 180 / Math.PI;
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
const round1 = (v) => Math.round(v * 10) / 10;
const round2 = (v) => Math.round(v * 100) / 100;
const lerp = (a, b, u) => a + (b - a) * u;
const smooth = (u) => {
  const t = clamp(u, 0, 1);
  return t * t * (3 - 2 * t);
};
const wrapDeg = (deg) => ((deg + 180) % 360 + 360) % 360 - 180;

const IMMUTABLE_BASELINES = new Set(["walk", "run", "jump", "stop", "point", "idle", "static-pose", "hold-pose"]);
const PROTECTED_PROP_CONTACTS = new Set([
  "tablet-tap", "inspect-magnifier", "video-call", "dance", "hang-swing", "climb-ledge",
  "open-laptop", "frustrated-pc", "write-notes", "plug-cable", "rack-server", "write-board",
  "type-at-desk", "pull-banner", "pull-banner-top", "pull-banner-bottom", "pull-banner-left",
  "pull-banner-right", "look-around", "enter-door", "exit-door", "open-door", "climb-ladder",
  "climb-down", "stairs-up", "stairs-down", "basketball-shot", "throw-ball", "kick-ball",
  "drag-window", "drag-object", "hold-sign", "push", "push-walk", "pull", "lift-carry",
  "pick-up", "put-down", "catch", "fall-get-up", "crawl", "lie-down", "get-up", "sit-down",
  "stand-up", "sit-floor", "seated-idle", "kneel-down", "kneel-up", "kneel-library-transition",
  "walk-on", "walk-off", "walk-start", "walk-stop", "walk-turn", "walk-backwards", "run-start",
  "jog", "skip", "hop", "hurdle", "long-jump", "vault", "roll", "sneak", "deep-library-bow"
]);

const TRAVEL_ACTIONS = new Set(["walk", "run", "jog", "walk-backwards"]);

function sampledActorToStylePose(actor, baseHipY) {
  const seg = Object.fromEntries(actor.segments.map((s) => [s.id, s]));
  const dir = (actor.facing ?? 1) < -0.05 ? -1 : 1;
  const torso = seg["torso"];
  const unit = (Math.hypot(torso.x2 - torso.x1, torso.y2 - torso.y1) || 45) / 45;
  const lean = Math.atan2(dir * (torso.x2 - torso.x1), torso.y1 - torso.y2) * DEG;
  const headWorld = Math.atan2(dir * (actor.head.x - torso.x2), torso.y2 - actor.head.y) * DEG;
  const down = (s) => Math.atan2(dir * (s.x2 - s.x1), s.y2 - s.y1) * DEG;
  const rt = down(seg["right-thigh"]), rs = down(seg["right-shin"]);
  const lt = down(seg["left-thigh"]), ls = down(seg["left-shin"]);
  const ru = down(seg["right-upper-arm"]), rf = down(seg["right-forearm"]);
  const lu = down(seg["left-upper-arm"]), lf = down(seg["left-forearm"]);
  return {
    lean,
    neck: wrapDeg(headWorld - lean),
    bob: (baseHipY - torso.y1) / unit,
    rLeg: { hip: rt, knee: clamp(wrapDeg(rt - rs), 0, 145) },
    lLeg: { hip: lt, knee: clamp(wrapDeg(lt - ls), 0, 145) },
    rArm: { shoulder: ru, elbow: clamp(wrapDeg(rf - ru), 0, 155) },
    lArm: { shoulder: lu, elbow: clamp(wrapDeg(lf - lu), 0, 155) }
  };
}

function measureClipNaturalism(clip, sampleClipMotion, target) {
  const n = clip.frames.length;
  const poses = [];
  let baseHipY = null;
  let minBone = 1;
  let maxFloorPen = 0;

  for (let f = 0; f < n; f++) {
    const p = sampleClipMotion(
      { version: 1, fps: 30, rig: clip.rig, clips: { [clip.name]: clip } },
      { action: clip.name, clipId: clip.name, progress: clip.loop ? f / n : f / Math.max(1, n - 1), startX: 400, endX: 400, groundY: 369, facing: 1, scale: 1 }
    );
    const segs = p.segments;
    const byId = Object.fromEntries(segs.map((s) => [s.id, s]));
    const torso = byId["torso"];
    if (baseHipY === null) baseHipY = torso.y1;
    const unit = (Math.hypot(torso.x2 - torso.x1, torso.y2 - torso.y1) || 45) / 45;
    for (const [k, exp] of [["left-thigh", 36], ["left-shin", 36], ["right-thigh", 36], ["right-shin", 36], ["left-upper-arm", 28], ["left-forearm", 28], ["right-upper-arm", 28], ["right-forearm", 28]]) {
      const s = byId[k];
      minBone = Math.min(minBone, Math.hypot(s.x2 - s.x1, s.y2 - s.y1) / (exp * unit));
    }
    for (const s of segs) {
      if (s.y2 > 369 + 1) maxFloorPen = Math.max(maxFloorPen, s.y2 - 369);
    }
    poses.push(sampledActorToStylePose({ segments: segs, head: p.headPoint, facing: p.facing }, baseHipY));
  }

  const bio = measureBiomechanics(poses, 30);
  const score = scoreAgainstHumanCorpus(bio, target);
  return { bio, score, minBone: round2(minBone), maxFloorPen: round2(maxFloorPen) };
}

function lerpOpt(a, b, u) {
  if (a == null && b == null) return undefined;
  return lerp(a ?? b ?? 0, b ?? a ?? 0, u);
}

function lerpPointOpt(a, b, u) {
  if (!a && !b) return undefined;
  const pa = a ?? b;
  const pb = b ?? a;
  return { x: lerp(pa.x, pb.x, u), y: lerp(pa.y, pb.y, u) };
}

function interpolateRichPose(poseKeys, frameFloat) {
  if (frameFloat <= poseKeys[0].frame) return poseKeys[0].pose;
  const last = poseKeys[poseKeys.length - 1];
  if (frameFloat >= last.frame) return last.pose;
  let i = 0;
  while (i < poseKeys.length - 2 && poseKeys[i + 1].frame < frameFloat) i++;
  const a = poseKeys[i];
  const b = poseKeys[i + 1];
  const span = Math.max(1e-6, b.frame - a.frame);
  const rawU = clamp((frameFloat - a.frame) / span, 0, 1);
  const u = a.ease === "linear" ? rawU : a.ease === "hold" ? 0 : smooth(rawU);
  const pa = a.pose;
  const pb = b.pose;

  const out = {
    anchor: u < 0.5 ? pa.anchor : pb.anchor,
    lean: lerp(pa.lean ?? 0, pb.lean ?? 0, u),
    neck: lerp(pa.neck ?? 0, pb.neck ?? 0, u),
    bob: lerp(pa.bob ?? 0, pb.bob ?? 0, u),
    dx: lerp(pa.dx ?? 0, pb.dx ?? 0, u),
    ...(pa.dy != null || pb.dy != null ? { dy: lerpOpt(pa.dy, pb.dy, u) } : {}),
    ...(pa.facing != null || pb.facing != null ? { facing: lerp(pa.facing ?? 1, pb.facing ?? 1, u) } : {}),
    ...(pa.sway != null || pb.sway != null ? { sway: lerpOpt(pa.sway, pb.sway, u) } : {}),
    ...(pa.headShift != null || pb.headShift != null ? { headShift: lerpOpt(pa.headShift, pb.headShift, u) } : {}),
    rLeg: {
      hip: lerp(pa.rLeg.hip, pb.rLeg.hip, u),
      knee: lerp(pa.rLeg.knee, pb.rLeg.knee, u),
      ...(pa.rLeg.lift != null || pb.rLeg.lift != null ? { lift: lerpOpt(pa.rLeg.lift, pb.rLeg.lift, u) } : {})
    },
    lLeg: {
      hip: lerp(pa.lLeg.hip, pb.lLeg.hip, u),
      knee: lerp(pa.lLeg.knee, pb.lLeg.knee, u),
      ...(pa.lLeg.lift != null || pb.lLeg.lift != null ? { lift: lerpOpt(pa.lLeg.lift, pb.lLeg.lift, u) } : {})
    },
    ...(pa.rFoot || pb.rFoot ? { rFoot: lerpPointOpt(pa.rFoot, pb.rFoot, u) } : {}),
    ...(pa.lFoot || pb.lFoot ? { lFoot: lerpPointOpt(pa.lFoot, pb.lFoot, u) } : {}),
    rArm: {
      shoulder: lerp(pa.rArm.shoulder, pb.rArm.shoulder, u),
      elbow: lerp(pa.rArm.elbow, pb.rArm.elbow, u),
      ...(pa.rArm.spread != null || pb.rArm.spread != null ? { spread: lerpOpt(pa.rArm.spread, pb.rArm.spread, u) } : {}),
      ...(pa.rArm.elbowSpread != null || pb.rArm.elbowSpread != null ? { elbowSpread: lerpOpt(pa.rArm.elbowSpread, pb.rArm.elbowSpread, u) } : {})
    },
    lArm: {
      shoulder: lerp(pa.lArm.shoulder, pb.lArm.shoulder, u),
      elbow: lerp(pa.lArm.elbow, pb.lArm.elbow, u),
      ...(pa.lArm.spread != null || pb.lArm.spread != null ? { spread: lerpOpt(pa.lArm.spread, pb.lArm.spread, u) } : {}),
      ...(pa.lArm.elbowSpread != null || pb.lArm.elbowSpread != null ? { elbowSpread: lerpOpt(pa.lArm.elbowSpread, pb.lArm.elbowSpread, u) } : {})
    },
    ...(pa.rHand || pb.rHand ? { rHand: lerpPointOpt(pa.rHand, pb.rHand, u) } : {}),
    ...(pa.lHand || pb.lHand ? { lHand: lerpPointOpt(pa.lHand, pb.lHand, u) } : {}),
    ...(pa.rHandW != null || pb.rHandW != null ? { rHandW: lerpOpt(pa.rHandW, pb.rHandW, u) } : {}),
    ...(pa.lHandW != null || pb.lHandW != null ? { lHandW: lerpOpt(pa.lHandW, pb.lHandW, u) } : {})
  };
  return out;
}

/**
 * Full-catalog biomechanical improvement transform grounded in our 12-video human corpus.
 * Preserves all optional pose properties (spread, sway, lift, facing, rHand/lHand) and
 * exact frame 0 / N-1 neutral chaining boundaries.
 */
export function improveSpecFromHumanCorpus(spec, empirical, { intensity = 1.0, boostBob = true, boostFreeArm = true, boostChain = true } = {}) {
  const keys = spec.poseKeys;
  if (!Array.isArray(keys) || keys.length < 3) return spec;
  const n = spec.frames;
  const hasRHand = keys.some((k) => k.pose.rHand && (k.pose.rHandW ?? 1) > 0);
  const hasLHand = keys.some((k) => k.pose.lHand && (k.pose.lHandW ?? 1) > 0);
  const hasFacingTurn = keys.some((k) => Math.abs((k.pose.facing ?? 1) - (keys[0].pose.facing ?? 1)) > 0.25);

  const torsoLead = boostChain ? clamp((empirical.torsoToShoulderLagFrames ?? 1) * 1.4 * intensity, 0.5, 3) : 0;
  const elbowLag = boostChain ? clamp((empirical.shoulderToElbowLagFrames ?? 2.5) * 1.15 * intensity, 1.0, 4.0) : 0;
  const headLag = boostChain ? clamp(1.5 * intensity, 0.5, 2.5) : 0;
  const bobRate = clamp((empirical.targetBobPerLeanDeg ?? 0.355) * 0.72 * intensity, 0.08, 0.32);

  const rSpan = Math.max(...keys.map((k) => k.pose.rArm.shoulder)) - Math.min(...keys.map((k) => k.pose.rArm.shoulder));
  const lSpan = Math.max(...keys.map((k) => k.pose.lArm.shoulder)) - Math.min(...keys.map((k) => k.pose.lArm.shoulder));
  const lIsFree = boostFreeArm && !hasLHand && rSpan > 15 && lSpan < Math.max(12, rSpan * 0.32);
  const rIsFree = boostFreeArm && !hasRHand && lSpan > 15 && rSpan < Math.max(12, lSpan * 0.32);
  const bothArmsStill = boostFreeArm && !hasRHand && !hasLHand && rSpan < 10 && lSpan < 10;

  const baseRSh = keys[0].pose.rArm.shoulder;
  const baseLSh = keys[0].pose.lArm.shoulder;
  const baseLean = keys[0].pose.lean ?? 2;

  const sampleFrames = new Set(keys.map((k) => k.frame));
  if (boostChain) {
    for (let i = 1; i < keys.length - 1; i++) {
      const f = keys[i].frame;
      if (f - keys[i - 1].frame >= 9) sampleFrames.add(f - 3);
      if (keys[i + 1].frame - f >= 9) sampleFrames.add(f + 3);
    }
  }
  const sortedFrames = [...sampleFrames].sort((a, b) => a - b);

  const newPoseKeys = sortedFrames.map((frameIdx) => {
    if (frameIdx === 0) return structuredClone(keys[0]);
    if (frameIdx === n - 1) return structuredClone(keys[keys.length - 1]);

    const edgeDist = Math.min(frameIdx, n - 1 - frameIdx);
    const env = smooth(edgeDist / 7);
    const uClip = frameIdx / Math.max(1, n - 1);
    const pNow = interpolateRichPose(keys, frameIdx);
    const pLead = boostChain ? interpolateRichPose(keys, clamp(frameIdx + torsoLead, 0, n - 1)) : pNow;
    const pLag = boostChain ? interpolateRichPose(keys, clamp(frameIdx - elbowLag, 0, n - 1)) : pNow;
    const pHeadLag = boostChain ? interpolateRichPose(keys, clamp(frameIdx - headLag, 0, n - 1)) : pNow;

    let lean = boostChain ? lerp(pNow.lean, pLead.lean, 0.72 * env) : pNow.lean;
    const neck = boostChain ? clamp(lerp(pNow.neck, pHeadLag.neck, 0.78 * env), -32, 32) : pNow.neck;

    let rShoulder = pNow.rArm.shoulder;
    let lShoulder = pNow.lArm.shoulder;
    let rElbow = !hasRHand && boostChain ? clamp(lerp(pNow.rArm.elbow, pLag.rArm.elbow, 0.85 * env), 8, 148) : pNow.rArm.elbow;
    let lElbow = !hasLHand && boostChain ? clamp(lerp(pNow.lArm.elbow, pLag.lArm.elbow, 0.85 * env), 8, 148) : pNow.lArm.elbow;

    if (lIsFree) {
      const activeDelta = pNow.rArm.shoulder - baseRSh;
      lShoulder = clamp(pNow.lArm.shoulder - activeDelta * 0.22 * intensity * env, -48, 145);
      lElbow = clamp(lElbow + Math.abs(activeDelta) * 0.08 * intensity * env, 12, 135);
    } else if (rIsFree) {
      const activeDelta = pNow.lArm.shoulder - baseLSh;
      rShoulder = clamp(pNow.rArm.shoulder - activeDelta * 0.22 * intensity * env, -48, 145);
      rElbow = clamp(rElbow + Math.abs(activeDelta) * 0.08 * intensity * env, 12, 135);
    } else if (bothArmsStill) {
      // Subtle expressive breathing/posture response on head-only gestures (e.g. head-shake, nod).
      const pulse = Math.sin(Math.PI * uClip) * intensity * env;
      const lagPulse = Math.sin(Math.PI * clamp(uClip - 0.06, 0, 1)) * intensity * env;
      lean = clamp(lean + 2.5 * pulse, -45, 55);
      rShoulder = clamp(rShoulder + 8 * pulse, -45, 145);
      rElbow = clamp(rElbow + 10 * lagPulse, 12, 140);
      lShoulder = clamp(lShoulder - 4 * pulse, -45, 145);
      lElbow = clamp(lElbow + 5 * lagPulse, 12, 140);
    }

    let bob = pNow.bob;
    let rKnee = pNow.rLeg.knee;
    let lKnee = pNow.lLeg.knee;
    let rHip = pNow.rLeg.hip;
    let lHip = pNow.lLeg.hip;
    if (boostBob && pNow.anchor === "both" && !hasFacingTurn && pNow.dy == null && bob > -2.5 && bob < 1.0) {
      const leanDelta = Math.abs(lean - baseLean);
      const armDrive = Math.max(Math.abs(rShoulder - baseRSh), Math.abs(lShoulder - baseLSh));
      const engagement = Math.max(leanDelta, armDrive * 0.16, bothArmsStill ? 5 * Math.sin(Math.PI * uClip) : 0);
      if (engagement > 2) {
        const targetDip = clamp(engagement * bobRate * 1.5 * env, 0, 3.6);
        const kneeAdd = clamp(targetDip * 6.5, 0, 18);
        bob = pNow.bob - targetDip;
        rKnee = clamp(pNow.rLeg.knee + kneeAdd, 8, 130);
        lKnee = clamp(pNow.lLeg.knee + kneeAdd, 8, 130);
        rHip = clamp(pNow.rLeg.hip + kneeAdd * 0.5, -60, 100);
        lHip = clamp(pNow.lLeg.hip + kneeAdd * 0.35, -60, 100);
      }
    }

    const poseOut = {
      anchor: pNow.anchor,
      lean: round1(lean),
      neck: round1(neck),
      bob: round1(bob),
      dx: round1(pNow.dx),
      ...(pNow.dy != null ? { dy: round1(pNow.dy) } : {}),
      ...(pNow.facing != null ? { facing: round2(pNow.facing) } : {}),
      ...(pNow.sway != null ? { sway: round1(pNow.sway) } : {}),
      ...(pNow.headShift != null ? { headShift: round1(pNow.headShift) } : {}),
      rLeg: { hip: round1(rHip), knee: round1(rKnee), ...(pNow.rLeg.lift != null ? { lift: round1(pNow.rLeg.lift) } : {}) },
      lLeg: { hip: round1(lHip), knee: round1(lKnee), ...(pNow.lLeg.lift != null ? { lift: round1(pNow.lLeg.lift) } : {}) },
      ...(pNow.rFoot ? { rFoot: { x: round1(pNow.rFoot.x), y: round1(pNow.rFoot.y) } } : {}),
      ...(pNow.lFoot ? { lFoot: { x: round1(pNow.lFoot.x), y: round1(pNow.lFoot.y) } } : {}),
      rArm: {
        shoulder: round1(rShoulder),
        elbow: round1(rElbow),
        ...(pNow.rArm.spread != null ? { spread: round1(pNow.rArm.spread) } : {}),
        ...(pNow.rArm.elbowSpread != null ? { elbowSpread: round1(pNow.rArm.elbowSpread) } : {})
      },
      lArm: {
        shoulder: round1(lShoulder),
        elbow: round1(lElbow),
        ...(pNow.lArm.spread != null ? { spread: round1(pNow.lArm.spread) } : {}),
        ...(pNow.lArm.elbowSpread != null ? { elbowSpread: round1(pNow.lArm.elbowSpread) } : {})
      },
      ...(pNow.rHand ? { rHand: { x: round2(pNow.rHand.x), y: round2(pNow.rHand.y) } } : {}),
      ...(pNow.lHand ? { lHand: { x: round2(pNow.lHand.x), y: round2(pNow.lHand.y) } } : {}),
      ...(pNow.rHandW != null ? { rHandW: round2(pNow.rHandW) } : {}),
      ...(pNow.lHandW != null ? { lHandW: round2(pNow.lHandW) } : {})
    };

    return { frame: frameIdx, ease: "inOut", pose: poseOut };
  });

  return {
    ...spec,
    poseKeys: newPoseKeys
  };
}

async function analyzeAll200(target) {
  const { actionCatalog, compileAnimation, sampleAnimation, RUNTIME_MOTION_LIBRARY } = await import(`../../dist/index.js?v=${Date.now()}`);
  const rows = [];
  for (const meta of actionCatalog) {
    const isT = TRAVEL_ACTIONS.has(meta.action);
    const c = compileAnimation({
      version: "stickman.animation/v2",
      canvas: { width: 800, height: 450, fps: 30 },
      actors: [{ id: "a", x: isT ? "left" : "center", facing: "right", actions: [{ action: meta.action, ...(isT ? { to: "right" } : {}) }] }]
    });
    if (!c.valid || !c.program) continue;
    const dur = c.program.spec.durationMs;
    const steps = Math.max(4, Math.round((dur / 1000) * 30));
    const poses = [];
    let baseHipY = null;
    for (let i = 0; i <= steps; i++) {
      const a = sampleAnimation(c.program, (dur * i) / steps, "normal").actors[0];
      const t = a.segments.find((s) => s.id === "torso");
      if (baseHipY === null) baseHipY = t.y1;
      poses.push(sampledActorToStylePose(a, baseHipY));
    }
    const bio = measureBiomechanics(poses, 30);
    const score = scoreAgainstHumanCorpus(bio, target);
    const clip = RUNTIME_MOTION_LIBRARY.clips[meta.action];
    const isV05 = /^V05-/.test(clip?.meta?.wave ?? "");
    const reasons = [];
    if (bio.shoulderToElbowLagFrames < 0.8) reasons.push("zero-chain-lag");
    if (bio.bobRangeUnits < 1.0) reasons.push("frozen-pelvis-bob");
    if (bio.freeArmCounterRatio < 0.14) reasons.push("stiff-free-arm");
    if (score.bellScore < 65) reasons.push("flat-velocity-profile");
    rows.push({ id: meta.action, category: meta.category, group: meta.group, isV05, score, bio, reasons });
  }
  return rows;
}

function summarize(rows) {
  const avg = (arr, fn) => Number((arr.reduce((s, x) => s + fn(x), 0) / Math.max(1, arr.length)).toFixed(1));
  const byCategory = {};
  for (const r of rows) (byCategory[r.category] ??= []).push(r);
  const categories = Object.fromEntries(
    Object.entries(byCategory).map(([cat, list]) => [
      cat,
      {
        count: list.length,
        overall: avg(list, (x) => x.score.overall),
        chainScore: avg(list, (x) => x.score.chainScore),
        bellScore: avg(list, (x) => x.score.bellScore),
        freeScore: avg(list, (x) => x.score.freeScore),
        bobScore: avg(list, (x) => x.score.bobScore),
        below70: list.filter((x) => x.score.overall < 70).length
      }
    ])
  );
  return {
    total: rows.length,
    overall: avg(rows, (x) => x.score.overall),
    chainScore: avg(rows, (x) => x.score.chainScore),
    bellScore: avg(rows, (x) => x.score.bellScore),
    freeScore: avg(rows, (x) => x.score.freeScore),
    bobScore: avg(rows, (x) => x.score.bobScore),
    positiveChainLag: rows.filter((x) => x.bio.shoulderToElbowLagFrames >= 0.8).length,
    below70: rows.filter((x) => x.score.overall < 70).length,
    categories
  };
}

function renderMarkdownReport({ target, beforeSummary, afterSummary, upgrades, skipped, beforeRows, afterRows }) {
  const afterById = new Map(afterRows.map((r) => [r.id, r]));
  const beforeById = new Map(beforeRows.map((r) => [r.id, r]));
  const deltas = upgrades
    .map((u) => ({
      ...u,
      b: beforeById.get(u.id)?.score.overall ?? u.beforeOverall,
      a: afterById.get(u.id)?.score.overall ?? u.afterOverall,
      gain: Number(((afterById.get(u.id)?.score.overall ?? u.afterOverall) - (beforeById.get(u.id)?.score.overall ?? u.beforeOverall)).toFixed(1))
    }))
    .sort((x, y) => y.gain - x.gain);

  const lines = [
    "# Stickman MCP — 200-Motion Human-Video Analysis & Improvement Report",
    "",
    `Generated automatically by \`scripts/motions/improve-all.mjs\` against our quality-gated **${target.corpusVideosAccepted}-video open-license Wikimedia Commons human corpus** ([motions/templates/human-reference.json](../motions/templates/human-reference.json)).`,
    "",
    "## 1. Empirical Human Corpus Targets (12 Clean Videos)",
    "",
    `- **Torso → Shoulder phase lag:** \`${target.torsoToShoulderLagFrames} frames\` (~33 ms @ 30 fps)`,
    `- **Shoulder → Elbow overlapping action lag:** \`${target.shoulderToElbowLagFrames} frames\` (~83 ms @ 30 fps)`,
    `- **Minimum-jerk velocity bell ratio:** \`${target.targetVelocityBellRatio}\``,
    `- **Free-arm counter-balance ratio:** \`${target.targetFreeArmCounterRatio}\` (~37% opposite-arm swing)`,
    `- **Pelvis bob / weight-shift coupling:** \`${target.targetBobPerLeanDeg} u/deg\``,
    "",
    "## 2. Full 200-Motion Catalog: Before vs. After",
    "",
    "| Metric (All 200 Runtime Actions) | Before | After | Delta |",
    "| --- | ---: | ---: | ---: |",
    `| **Overall Human Naturalism (0–100)** | ${beforeSummary.overall} | **${afterSummary.overall}** | **+${(afterSummary.overall - beforeSummary.overall).toFixed(1)}** |`,
    `| Kinetic-Chain Overlap (\`chainScore\`) | ${beforeSummary.chainScore} | **${afterSummary.chainScore}** | **+${(afterSummary.chainScore - beforeSummary.chainScore).toFixed(1)}** |`,
    `| Pelvis Weight-Shift (\`bobScore\`) | ${beforeSummary.bobScore} | **${afterSummary.bobScore}** | **+${(afterSummary.bobScore - beforeSummary.bobScore).toFixed(1)}** |`,
    `| Free-Arm Counter-Balance (\`freeScore\`) | ${beforeSummary.freeScore} | **${afterSummary.freeScore}** | **+${(afterSummary.freeScore - beforeSummary.freeScore).toFixed(1)}** |`,
    `| Velocity Smoothness (\`bellScore\`) | ${beforeSummary.bellScore} | **${afterSummary.bellScore}** | **+${(afterSummary.bellScore - beforeSummary.bellScore).toFixed(1)}** |`,
    `| Motions with Real Kinetic-Chain Lag | ${beforeSummary.positiveChainLag} / 200 | **${afterSummary.positiveChainLag} / 200** | **+${afterSummary.positiveChainLag - beforeSummary.positiveChainLag}** |`,
    `| Motions Scoring Below 70 | ${beforeSummary.below70} | **${afterSummary.below70}** | **${afterSummary.below70 - beforeSummary.below70}** |`,
    "",
    "## 3. Category Breakdown (Including Gestures & Emotions)",
    "",
    "| Category | Count | Before | After | Delta | Motions < 70 |",
    "| --- | ---: | ---: | ---: | ---: | ---: |"
  ];

  for (const cat of Object.keys(afterSummary.categories).sort()) {
    const b = beforeSummary.categories[cat];
    const a = afterSummary.categories[cat];
    const d = (a.overall - b.overall).toFixed(1);
    lines.push(`| \`${cat}\` | ${a.count} | ${b.overall} | **${a.overall}** | **${Number(d) >= 0 ? "+" : ""}${d}** | ${a.below70} |`);
  }

  lines.push(
    "",
    `## 4. Top Motion Improvements (${upgrades.length} Specs Upgraded, 0 Gate Regressions)`,
    "",
    "| Motion | Category | Before | After | Gain | Mode |",
    "| --- | --- | ---: | ---: | ---: | --- |"
  );

  for (const item of deltas.slice(0, 25)) {
    lines.push(`| \`${item.id}\` | \`${item.category}\` | ${item.b} | **${item.a}** | **+${item.gain}** | ${item.mode} |`);
  }

  lines.push(
    "",
    "## 5. Protected Motions (Preserved Verbatim for Precision Contacts / Baselines)",
    "",
    `- **Immutable mocap baselines & static holds (${skipped.filter((s) => s.reason === "immutable-baseline").length}):** \`walk\`, \`run\`, \`jump\`, \`stop\`, \`point\`, \`idle\`, \`static-pose\`, \`hold-pose\`.`,
    `- **Precision prop-contact / elevated / travel specs (${skipped.filter((s) => s.reason === "protected-prop-contact").length}):** kept exact so millimeter hand-to-prop locks (pen nib, tablet bezel, cable socket, server rails, door occlusion, stairs/ladders) never drift.`,
    `- **Already optimal / no strict score gain (${skipped.filter((s) => s.reason === "already-optimal").length}):** retained unchanged when candidate did not strictly improve naturalism + pass all gates.`,
    "",
    "## 6. How to Re-Run This Automation",
    "",
    "```bash",
    "# 1. Extract & analyze new open-license human reference videos (optional)",
    "npm run motions:from-video -- --video .release-local/refs/<clip.mp4> --id <draft>",
    "node scripts/motions/analyze-human-corpus.mjs .release-local/refs",
    "",
    "# 2. Generate a fresh 200-motion analysis report (read-only)",
    "npm run motions:report",
    "",
    "# 3. Run the complete closed-loop improvement + assemble + check + audit",
    "npm run motions:improve-all",
    "```",
    ""
  );
  return lines.join("\n");
}

async function runCli() {
  const apply = process.argv.includes("--apply");
  const analyzeJson = process.argv.includes("--analyze-json");
  const ref = JSON.parse(await readFile(path.join(repo, "motions", "templates", "human-reference.json"), "utf8"));
  const target = ref.empiricalSignatures;
  const baselines = JSON.parse(await readFile(path.join(repo, "motions", "baselines.json"), "utf8"));
  const neutralFrame = (baselines.clips ?? baselines).idle.frames[0];
  const { sampleClipMotion } = await import("../../dist/motion-clips.js");

  const beforeRows = await analyzeAll200(target);
  const beforeSummary = summarize(beforeRows);

  if (analyzeJson) {
    console.log(JSON.stringify({ rows: beforeRows, summary: beforeSummary }));
    return;
  }

  if (!apply) {
    console.log(JSON.stringify({ mode: "analyze-only", summary: beforeSummary }, null, 2));
    return;
  }

  const specsDir = path.join(repo, "motions", "specs");
  const files = (await readdir(specsDir)).filter((f) => f.endsWith(".json")).sort();
  const upgrades = [];
  const skipped = [];

  for (const file of files) {
    const id = file.replace(/\.json$/, "");
    if (IMMUTABLE_BASELINES.has(id)) {
      skipped.push({ id, reason: "immutable-baseline" });
      continue;
    }
    if (PROTECTED_PROP_CONTACTS.has(id)) {
      skipped.push({ id, reason: "protected-prop-contact" });
      continue;
    }

    const fullPath = path.join(specsDir, file);
    const spec = JSON.parse(await readFile(fullPath, "utf8"));
    if (!Array.isArray(spec.poseKeys) || spec.poseKeys.length < 3 || spec.loop) {
      skipped.push({ id, reason: "non-keypose-or-loop" });
      continue;
    }

    const baseClip = buildKeyPoseClip(spec, neutralFrame);
    const baseMetrics = measureClipNaturalism(baseClip, sampleClipMotion, target);
    const isV05 = /^V05-/.test(spec.wave ?? "");
    const alreadyNaturalized = (spec.notes ?? "").includes("Naturalized via 12-video human corpus");

    // Choose focused upgrades: v0.5 motions already have chain lag, so target bob & free-arm deficits;
    // v0.1-v0.4 free-body motions get full kinetic-chain + bob + free-arm naturalization.
    const candidateConfigs = alreadyNaturalized
      ? [
          { mode: "bob+free-polish", intensity: 1.0, boostChain: false, boostBob: true, boostFreeArm: true },
          { mode: "bob-polish", intensity: 0.85, boostChain: false, boostBob: true, boostFreeArm: false }
        ]
      : [
          { mode: "full-human-feedback", intensity: 1.0, boostChain: true, boostBob: true, boostFreeArm: true },
          { mode: "full-human-feedback-0.75", intensity: 0.75, boostChain: true, boostBob: true, boostFreeArm: true },
          { mode: "chain+bob-0.6", intensity: 0.6, boostChain: true, boostBob: true, boostFreeArm: false }
        ];

    let best = null;
    for (const cfg of candidateConfigs) {
      const candSpec = improveSpecFromHumanCorpus(spec, target, cfg);
      const candClip = buildKeyPoseClip(candSpec, neutralFrame);
      const kp = await keyPoseGates(candClip, candSpec);
      if (!kp.passed) continue;
      const anat = anatomicalGates(candClip, candSpec).filter((g) => !g.pass);
      if (anat.length > 0) continue;

      const candMetrics = measureClipNaturalism(candClip, sampleClipMotion, target);
      if (candMetrics.maxFloorPen > baseMetrics.maxFloorPen + 0.1) continue;
      if (candMetrics.minBone < baseMetrics.minBone - 0.04) continue;
      if (candMetrics.score.overall > baseMetrics.score.overall + 0.4) {
        if (!best || candMetrics.score.overall > best.metrics.score.overall) {
          best = { spec: candSpec, metrics: candMetrics, mode: cfg.mode };
        }
      }
    }

    if (best) {
      const tag = "Improved via 12-video human-corpus automation.";
      const notes = best.spec.notes ?? "";
      if (!notes.includes(tag)) best.spec.notes = `${notes} ${tag}`.trim();
      await writeFile(fullPath, `${JSON.stringify(best.spec, null, 2)}\n`);
      upgrades.push({
        id,
        category: spec.category ?? (isV05 ? "v05" : "gestures"),
        mode: best.mode,
        beforeOverall: baseMetrics.score.overall,
        afterOverall: best.metrics.score.overall
      });
    } else {
      skipped.push({ id, reason: "already-optimal" });
    }
  }

  // Re-assemble runtime library, rebuild dist/, and refresh join-matrix.json so all tests stay deterministic.
  execFileSync(process.execPath, [path.join(repo, "scripts", "motions", "assemble.mjs")], { cwd: repo, stdio: "inherit" });
  execFileSync("npm", ["run", "-s", "build"], { cwd: repo, stdio: "inherit" });
  execFileSync(process.execPath, [path.join(repo, "scripts", "motions", "joins.mjs")], { cwd: repo, stdio: "inherit" });

  // Measure AFTER scores in a fresh Node process so ESM caches reload the newly assembled motion-library.js.
  const freshJson = execFileSync(
    process.execPath,
    [path.join(repo, "scripts", "motions", "improve-all.mjs"), "--analyze-json"],
    { cwd: repo, encoding: "utf8", maxBuffer: 20 * 1024 * 1024 }
  );
  const { rows: afterRows, summary: afterSummary } = JSON.parse(freshJson);

  const md = renderMarkdownReport({ target, beforeSummary, afterSummary, upgrades, skipped, beforeRows, afterRows });
  const reportPath = path.join(repo, "docs", "motion-improvement-report.md");
  await writeFile(reportPath, md, "utf8");

  console.log(
    JSON.stringify(
      {
        upgradedCount: upgrades.length,
        before: { overall: beforeSummary.overall, chainScore: beforeSummary.chainScore, bobScore: beforeSummary.bobScore, freeScore: beforeSummary.freeScore, below70: beforeSummary.below70 },
        after: { overall: afterSummary.overall, chainScore: afterSummary.chainScore, bobScore: afterSummary.bobScore, freeScore: afterSummary.freeScore, below70: afterSummary.below70 },
        reportPath
      },
      null,
      2
    )
  );
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  runCli().catch((err) => {
    console.error(err instanceof Error ? err.message : String(err));
    process.exit(1);
  });
}
