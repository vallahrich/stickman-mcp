import type { Point2D, SampledActorFrame } from "./contract.js";
import {
  buildActorSegments,
  clamp,
  clamp01,
  extractActorRig,
  lerp,
  lerpAngle,
  solveFkTwoBone,
  solveTwoBoneIK,
  type ArmRig,
  type LegRig,
  type LimbChain
} from "./rig-kinematics.js";

export type LayerMask =
  | "upperBody"
  | "leftArm"
  | "rightArm"
  | "bothArms"
  | "head"
  | "torso"
  | "fullBody";

export interface MotionLayerSpec {
  id?: string;
  action: string;
  mask: LayerMask;
  startMs?: number;
  endMs?: number;
  weight?: number;
  blendInMs?: number;
  blendOutMs?: number;
  loop?: boolean;
  speed?: number;
  amplitude?: number;
  mirrored?: boolean;
}

export type TransitionMode = "linear" | "smooth" | "contact-matched" | "snappy";

export type LookAtTarget =
  | { kind: "point"; x: number; y: number }
  | { kind: "actor"; actorId: string; part?: "head" | "hips" | "hand" }
  | { kind: "prop"; propId: string };

export interface LookAtSpec {
  target: LookAtTarget;
  weight?: number;
  headTrack?: number;
  torsoTrack?: number;
}

function smoothstep(u: number): number {
  const t = clamp01(u);
  return t * t * (3 - 2 * t);
}

function smootherstep(u: number): number {
  const t = clamp01(u);
  return t * t * t * (t * (6 * t - 15) + 10);
}

function normalizeVec(x: number, y: number, fallbackX: number, fallbackY = 0): Point2D {
  const len = Math.hypot(x, y);
  if (!Number.isFinite(len) || len <= 1e-6) return { x: fallbackX, y: fallbackY };
  return { x: x / len, y: y / len };
}

function slerpDirection(from: Point2D, to: Point2D, t: number): Point2D {
  const a = normalizeVec(from.x, from.y, 1, 0);
  const b = normalizeVec(to.x, to.y, a.x, a.y);
  const angA = Math.atan2(a.y, a.x);
  const angB = Math.atan2(b.y, b.x);
  const outAng = lerpAngle(angA, angB, clamp01(t));
  return { x: Math.cos(outAng), y: Math.sin(outAng) };
}

export function computeLayerWeight(
  timeMs: number,
  startMs: number,
  endMs: number,
  maxWeight: number,
  blendInMs: number,
  blendOutMs: number
): number {
  const clampedMax = clamp01(maxWeight);
  if (clampedMax <= 0) return 0;
  const span = endMs - startMs;
  if (span <= 0) return 0;
  if (timeMs < startMs || timeMs > endMs) return 0;

  let effIn = Math.max(0, blendInMs);
  let effOut = Math.max(0, blendOutMs);
  const totalBlend = effIn + effOut;
  if (totalBlend > span && totalBlend > 0) {
    const scale = span / totalBlend;
    effIn *= scale;
    effOut *= scale;
  }

  const inWeight = effIn > 0 ? smoothstep((timeMs - startMs) / effIn) : 1;
  const outWeight = effOut > 0 ? smoothstep((endMs - timeMs) / effOut) : 1;
  return clampedMax * Math.min(inWeight, outWeight);
}

export function blendActorFramesMasked(
  base: SampledActorFrame,
  overlay: SampledActorFrame,
  mask: LayerMask,
  weight: number
): SampledActorFrame {
  const w = clamp01(weight);
  if (w <= 1e-9) return base;

  const kb = extractActorRig(base);
  const ko = extractActorRig(overlay);
  if (!kb || !ko) return base;

  const wFull = mask === "fullBody" ? w : 0;
  const wTorso = mask === "torso" || mask === "upperBody" || mask === "fullBody" ? w : 0;
  const wHead = mask === "head" || mask === "upperBody" || mask === "fullBody" ? w : 0;
  const wLeftArm = mask === "leftArm" || mask === "bothArms" || mask === "upperBody" || mask === "fullBody" ? w : 0;
  const wRightArm = mask === "rightArm" || mask === "bothArms" || mask === "upperBody" || mask === "fullBody" ? w : 0;

  const floorY = base.groundY;
  const outFacing = wFull > 0 ? clamp(lerp(kb.facing, ko.facing, wFull), -1, 1) : kb.facing;
  const dirSign = outFacing < -0.05 ? -1 : 1;

  const pelvis: Point2D = wFull > 0
    ? { x: lerp(kb.pelvis.x, ko.pelvis.x, wFull), y: Math.min(floorY, lerp(kb.pelvis.y, ko.pelvis.y, wFull)) }
    : { x: kb.pelvis.x, y: kb.pelvis.y };

  const evalLeg = (bLeg: LegRig, oLeg: LegRig): LimbChain => {
    if (wFull <= 0) {
      return {
        root: { x: pelvis.x + bLeg.hipOff.x, y: pelvis.y + bLeg.hipOff.y },
        joint: { x: bLeg.knee.x, y: bLeg.knee.y },
        end: { x: bLeg.foot.x, y: bLeg.foot.y }
      };
    }
    const root: Point2D = {
      x: pelvis.x + lerp(bLeg.hipOff.x, oLeg.hipOff.x, wFull),
      y: Math.min(floorY, pelvis.y + lerp(bLeg.hipOff.y, oLeg.hipOff.y, wFull))
    };
    const tAngle = lerpAngle(bLeg.tAngle, oLeg.tAngle, wFull);
    const kneeBend = lerpAngle(bLeg.kneeBend, oLeg.kneeBend, wFull);
    const enforceFloor = bLeg.foot.y <= floorY + 1e-5;
    return { root, ...solveFkTwoBone(root, tAngle, kneeBend, bLeg.tLen, bLeg.sLen, floorY, bLeg.pole, enforceFloor) };
  };

  const lLegOut = evalLeg(kb.leftLeg, ko.leftLeg);
  const rLegOut = evalLeg(kb.rightLeg, ko.rightLeg);

  const torsoAngle = lerpAngle(kb.torsoAngle, ko.torsoAngle, wTorso);
  const chest: Point2D = {
    x: pelvis.x + Math.sin(torsoAngle) * kb.torsoLen,
    y: pelvis.y - Math.cos(torsoAngle) * kb.torsoLen
  };

  const neckRel = lerpAngle(kb.neckRel, ko.neckRel, wHead);
  const neckWorld = torsoAngle + neckRel;
  const head: Point2D = {
    x: chest.x + Math.sin(neckWorld) * kb.neckLen,
    y: chest.y - Math.cos(neckWorld) * kb.neckLen
  };

  const evalArm = (bArm: ArmRig, oArm: ArmRig, wArm: number): LimbChain => {
    const root: Point2D = {
      x: chest.x + lerp(bArm.shOff.x, oArm.shOff.x, wArm),
      y: chest.y + lerp(bArm.shOff.y, oArm.shOff.y, wArm)
    };
    const uAngle = lerpAngle(bArm.uRel, oArm.uRel, wArm) - torsoAngle;
    const bend = lerpAngle(bArm.bend, oArm.bend, wArm);
    const enforceFloor = bArm.hand.y <= floorY + 1e-5;
    return { root, ...solveFkTwoBone(root, uAngle, bend, bArm.uLen, bArm.fLen, floorY, -dirSign, enforceFloor) };
  };

  const lArmOut = evalArm(kb.leftArm, ko.leftArm, wLeftArm);
  const rArmOut = evalArm(kb.rightArm, ko.rightArm, wRightArm);

  let outGaze: Point2D | undefined = base.gazeDir;
  if (wHead > 0 && overlay.gazeDir) {
    const baseGaze = base.gazeDir ?? { x: dirSign, y: 0 };
    outGaze = slerpDirection(baseGaze, overlay.gazeDir, wHead);
  }

  return {
    ...base,
    x: wFull > 0 ? lerp(base.x, overlay.x, wFull) : base.x,
    head,
    segments: buildActorSegments(pelvis, chest, lArmOut, rArmOut, lLegOut, rLegOut),
    ...(base.facing !== undefined || wFull > 0 ? { facing: outFacing } : {}),
    ...(outGaze !== undefined ? { gazeDir: outGaze } : {})
  };
}

export function applyProceduralLookAt(
  actor: SampledActorFrame,
  targetPoint: { x: number; y: number },
  opts?: { weight?: number; headTrack?: number; torsoTrack?: number }
): SampledActorFrame {
  const weight = clamp01(opts?.weight ?? 1);
  const headTrack = clamp01(opts?.headTrack ?? 0.8);
  const torsoTrack = clamp01(opts?.torsoTrack ?? 0.25);

  if (weight <= 1e-9) return actor;

  const k = extractActorRig(actor);
  if (!k) return actor;

  const dx = targetPoint.x - k.head.x;
  const dy = targetPoint.y - k.head.y;
  const dist = Math.hypot(dx, dy);
  if (!Number.isFinite(dist) || dist <= 1e-6) return actor;

  const desiredGaze: Point2D = { x: dx / dist, y: dy / dist };
  const baseDirSign = k.facing < -0.05 ? -1 : 1;
  const baseGaze: Point2D = actor.gazeDir
    ? normalizeVec(actor.gazeDir.x, actor.gazeDir.y, baseDirSign, 0)
    : { x: baseDirSign, y: 0 };

  const outGaze = slerpDirection(baseGaze, desiredGaze, weight);

  const horizCommitment = clamp01((Math.abs(desiredGaze.x) - 0.1) / 0.35);
  const targetFacing = desiredGaze.x >= 0 ? 1 : -1;
  const outFacing = clamp(
    lerp(k.facing, targetFacing, weight * Math.max(headTrack, 0.5) * horizCommitment),
    -1,
    1
  );
  const lookSign = desiredGaze.x >= 0 ? 1 : -1;

  const torsoHorizLean = desiredGaze.x * 0.14;
  const torsoPitchLean = desiredGaze.y > 0
    ? lookSign * desiredGaze.y * 0.045
    : -lookSign * Math.abs(desiredGaze.y) * 0.035;
  const torsoDelta = clamp((torsoHorizLean + torsoPitchLean) * weight * torsoTrack, -0.2, 0.2);
  const outTorsoAngle = k.torsoAngle + torsoDelta;

  const pelvis = k.pelvis;
  const chest: Point2D = {
    x: pelvis.x + Math.sin(outTorsoAngle) * k.torsoLen,
    y: pelvis.y - Math.cos(outTorsoAngle) * k.torsoLen
  };

  const headHorizTilt = desiredGaze.x * 0.2;
  const headPitchTilt = desiredGaze.y > 0
    ? lookSign * desiredGaze.y * 0.2
    : -lookSign * Math.abs(desiredGaze.y) * 0.14;
  const neckDelta = clamp((headHorizTilt + headPitchTilt) * weight * headTrack, -0.36, 0.36);
  const outNeckWorld = outTorsoAngle + k.neckRel + neckDelta;
  const head: Point2D = {
    x: chest.x + Math.sin(outNeckWorld) * k.neckLen,
    y: chest.y - Math.cos(outNeckWorld) * k.neckLen
  };

  const floorY = actor.groundY;
  const rebuildArm = (arm: ArmRig): LimbChain => {
    const root: Point2D = { x: chest.x + arm.shOff.x, y: chest.y + arm.shOff.y };
    const enforceFloor = arm.hand.y <= floorY + 1e-5;
    return {
      root,
      ...solveFkTwoBone(root, arm.uAngle - torsoDelta * 0.5, arm.bend, arm.uLen, arm.fLen, floorY, -lookSign, enforceFloor)
    };
  };
  const passLeg = (leg: LegRig): LimbChain => ({
    root: { x: pelvis.x + leg.hipOff.x, y: pelvis.y + leg.hipOff.y },
    joint: leg.knee,
    end: leg.foot
  });

  return {
    ...actor,
    head,
    segments: buildActorSegments(pelvis, chest, rebuildArm(k.leftArm), rebuildArm(k.rightArm), passLeg(k.leftLeg), passLeg(k.rightLeg)),
    facing: outFacing,
    gazeDir: outGaze
  };
}

export function computeTransitionCurve(t: number, mode: TransitionMode): number {
  const u = clamp01(t);
  switch (mode) {
    case "linear":
      return u;
    case "smooth":
      return smoothstep(u);
    case "snappy":
      return 1 - Math.pow(1 - u, 3);
    case "contact-matched":
      return smootherstep(u);
  }
}

export function blendTransitionFrames(
  prev: SampledActorFrame,
  next: SampledActorFrame,
  alpha: number,
  mode: TransitionMode,
  prevVel?: { vx: number; vy: number },
  nextVel?: { vx: number; vy: number },
  options?: { nextIsMoving?: boolean }
): SampledActorFrame {
  const u = clamp01(alpha);
  if (u <= 1e-9) return prev;
  if (u >= 1 - 1e-9) return next;

  const kp = extractActorRig(prev);
  const kn = extractActorRig(next);
  if (!kp || !kn) return u < 0.5 ? prev : next;

  const w = computeTransitionCurve(u, mode);
  const floorY = lerp(prev.groundY, next.groundY, w);
  const rigUnit = Math.max(0.05, lerp(kp.torsoLen, kn.torsoLen, w) / 45);

  // When `next` is already sampled at a moving evalTime, lerp(prev, next(u), w(u)) already
  // exits at next'(1), so adding h11 * nextVel would double exit velocity and dip backward.
  const h10 = u * u * u - 2 * u * u + u;
  const h11 = u * u * u - u * u;
  const m0x = prevVel?.vx ?? 0;
  const m0y = prevVel?.vy ?? 0;
  const applyExitTangent = !options?.nextIsMoving;
  const m1x = applyExitTangent ? (nextVel?.vx ?? 0) : 0;
  const m1y = applyExitTangent ? (nextVel?.vy ?? 0) : 0;

  const pelvisX = lerp(kp.pelvis.x, kn.pelvis.x, w) + h10 * m0x + h11 * m1x;
  const pelvisY = Math.min(floorY, lerp(kp.pelvis.y, kn.pelvis.y, w) + h10 * m0y + h11 * m1y);

  const outFacing = clamp(lerp(kp.facing, kn.facing, w), -1, 1);
  const dirSign = outFacing < -0.05 ? -1 : 1;

  interface SolvedFkLeg extends LimbChain {
    tLen: number;
    sLen: number;
    pole: number;
  }

  const buildFkLeg = (pelvisPt: Point2D, pLeg: LegRig, nLeg: LegRig): SolvedFkLeg => {
    const root: Point2D = {
      x: pelvisPt.x + lerp(pLeg.hipOff.x, nLeg.hipOff.x, w),
      y: Math.min(floorY, pelvisPt.y + lerp(pLeg.hipOff.y, nLeg.hipOff.y, w))
    };
    const tLen = lerp(pLeg.tLen, nLeg.tLen, w);
    const sLen = lerp(pLeg.sLen, nLeg.sLen, w);
    const tAngle = lerpAngle(pLeg.tAngle, nLeg.tAngle, w);
    const kneeBend = lerpAngle(pLeg.kneeBend, nLeg.kneeBend, w);
    const pole = u < 0.5 ? pLeg.pole : nLeg.pole;
    const enforceFloor = pLeg.foot.y <= prev.groundY + 1e-5 && nLeg.foot.y <= next.groundY + 1e-5;
    return { root, ...solveFkTwoBone(root, tAngle, kneeBend, tLen, sLen, floorY, pole, enforceFloor), tLen, sLen, pole };
  };

  let pelvis: Point2D = { x: pelvisX, y: pelvisY };
  let lLegOut = buildFkLeg(pelvis, kp.leftLeg, kn.leftLeg);
  let rLegOut = buildFkLeg(pelvis, kp.rightLeg, kn.rightLeg);

  if (mode === "contact-matched") {
    const footTol = 4.0 * rigUnit;

    const selectPinStrategy = (
      pLeg: LegRig,
      nLeg: LegRig,
      pPlanted: boolean,
      nPlanted: boolean,
      isPrimarySupport: boolean
    ): Point2D | null => {
      if (!pPlanted && !nPlanted && !isPrimarySupport) return null;

      if (pPlanted) {
        const releaseT = smootherstep(clamp01((u - 0.6) / 0.4));
        const liftArc =
          Math.abs(nLeg.foot.x - pLeg.foot.x) > 2 * rigUnit && nPlanted
            ? -Math.sin(Math.PI * releaseT) * Math.min(6 * rigUnit, Math.abs(nLeg.foot.x - pLeg.foot.x) * 0.25)
            : 0;
        return {
          x: lerp(pLeg.foot.x, nLeg.foot.x, releaseT),
          y: Math.min(floorY, lerp(pLeg.foot.y, nLeg.foot.y, releaseT) + liftArc)
        };
      }

      if (nPlanted) {
        const plantT = smootherstep(clamp01(u / 0.4));
        return {
          x: lerp(pLeg.foot.x, nLeg.foot.x, plantT),
          y: Math.min(floorY, lerp(pLeg.foot.y, nLeg.foot.y, plantT))
        };
      }

      const releaseT = smootherstep(clamp01((u - 0.55) / 0.45));
      return {
        x: lerp(pLeg.foot.x, nLeg.foot.x, releaseT),
        y: Math.min(floorY, lerp(pLeg.foot.y, nLeg.foot.y, releaseT))
      };
    };

    const legPairs = [
      { pLeg: kp.leftLeg, nLeg: kn.leftLeg, otherFootY: kp.rightLeg.foot.y, fk: lLegOut },
      { pLeg: kp.rightLeg, nLeg: kn.rightLeg, otherFootY: kp.leftLeg.foot.y, fk: rLegOut }
    ] as const;

    const pinTargets = legPairs.map(({ pLeg, nLeg, otherFootY }) =>
      selectPinStrategy(
        pLeg,
        nLeg,
        pLeg.foot.y >= prev.groundY - footTol,
        nLeg.foot.y >= next.groundY - footTol,
        pLeg.foot.y >= otherFootY - 0.5 * rigUnit
      )
    );

    // Nudge pelvis before solving IK so both legs share the exact final pelvis when a pinned foot stretches reach.
    for (let i = 0; i < legPairs.length; i++) {
      const target = pinTargets[i];
      if (!target) continue;
      const fk = legPairs[i]!.fk;
      const maxReach = (fk.tLen + fk.sLen) * 0.996;
      const hipX = pelvis.x + (fk.root.x - pelvisX);
      const hipY = Math.min(floorY, pelvis.y + (fk.root.y - pelvisY));
      const dx = target.x - hipX;
      const dy = target.y - hipY;
      const d = Math.hypot(dx, dy);
      if (d > maxReach && d > 1e-6) {
        const pull = (d - maxReach) * 0.5;
        pelvis = {
          x: pelvis.x + (dx / d) * pull,
          y: Math.min(floorY, pelvis.y + (dy / d) * pull)
        };
      }
    }

    if (pelvis.x !== pelvisX || pelvis.y !== pelvisY) {
      lLegOut = buildFkLeg(pelvis, kp.leftLeg, kn.leftLeg);
      rLegOut = buildFkLeg(pelvis, kp.rightLeg, kn.rightLeg);
    }

    const solvePinnedLeg = (
      fkLeg: SolvedFkLeg,
      pLeg: LegRig,
      nLeg: LegRig,
      target: Point2D | null
    ): SolvedFkLeg => {
      if (!target) return fkLeg;
      if (pLeg.pole === nLeg.pole) {
        return { ...fkLeg, ...solveTwoBoneIK(fkLeg.root, target, fkLeg.tLen, fkLeg.sLen, fkLeg.pole) };
      }
      // Smoothly glide the knee across the midline when transitioning between opposite knee poles (e.g. side <-> front)
      // while re-projecting onto exact thigh/shin lengths so bones never shrink or snap 25px at u = 0.5.
      const a = solveTwoBoneIK(fkLeg.root, target, fkLeg.tLen, fkLeg.sLen, pLeg.pole);
      const b = solveTwoBoneIK(fkLeg.root, target, fkLeg.tLen, fkLeg.sLen, nLeg.pole);
      const midJ = { x: lerp(a.joint.x, b.joint.x, w), y: lerp(a.joint.y, b.joint.y, w) };
      const jDx = midJ.x - fkLeg.root.x;
      const jDy = midJ.y - fkLeg.root.y;
      const jD = Math.hypot(jDx, jDy) || 1;
      const joint = { x: fkLeg.root.x + (jDx / jD) * fkLeg.tLen, y: fkLeg.root.y + (jDy / jD) * fkLeg.tLen };
      const midE = { x: lerp(a.end.x, b.end.x, w), y: lerp(a.end.y, b.end.y, w) };
      const eDx = midE.x - joint.x;
      const eDy = midE.y - joint.y;
      const eD = Math.hypot(eDx, eDy) || 1;
      const rawEy = joint.y + (eDy / eD) * fkLeg.sLen;
      let end: Point2D;
      if (rawEy > floorY) {
        const clampedDy = floorY - joint.y;
        const remX = Math.sqrt(Math.max(0, fkLeg.sLen * fkLeg.sLen - clampedDy * clampedDy));
        end = { x: joint.x + (eDx >= 0 ? remX : -remX), y: floorY };
      } else {
        end = { x: joint.x + (eDx / eD) * fkLeg.sLen, y: rawEy };
      }
      return { ...fkLeg, joint, end };
    };

    lLegOut = solvePinnedLeg(lLegOut, kp.leftLeg, kn.leftLeg, pinTargets[0]!);
    rLegOut = solvePinnedLeg(rLegOut, kp.rightLeg, kn.rightLeg, pinTargets[1]!);
  }

  const torsoLen = lerp(kp.torsoLen, kn.torsoLen, w);
  const torsoAngle = lerpAngle(kp.torsoAngle, kn.torsoAngle, w);
  const chest: Point2D = {
    x: pelvis.x + Math.sin(torsoAngle) * torsoLen,
    y: pelvis.y - Math.cos(torsoAngle) * torsoLen
  };

  const neckLen = lerp(kp.neckLen, kn.neckLen, w);
  const neckRel = lerpAngle(kp.neckRel, kn.neckRel, w);
  const head: Point2D = {
    x: chest.x + Math.sin(torsoAngle + neckRel) * neckLen,
    y: chest.y - Math.cos(torsoAngle + neckRel) * neckLen
  };

  const evalArm = (pArm: ArmRig, nArm: ArmRig): LimbChain => {
    const root: Point2D = {
      x: chest.x + lerp(pArm.shOff.x, nArm.shOff.x, w),
      y: Math.min(floorY, chest.y + lerp(pArm.shOff.y, nArm.shOff.y, w))
    };
    const uLen = lerp(pArm.uLen, nArm.uLen, w);
    const fLen = lerp(pArm.fLen, nArm.fLen, w);
    const uAngle = lerpAngle(pArm.uRel, nArm.uRel, w) - torsoAngle;
    const bend = lerpAngle(pArm.bend, nArm.bend, w);
    const enforceFloor = pArm.hand.y <= prev.groundY + 1e-5 && nArm.hand.y <= next.groundY + 1e-5;
    return { root, ...solveFkTwoBone(root, uAngle, bend, uLen, fLen, floorY, -dirSign, enforceFloor) };
  };

  const lArmOut = evalArm(kp.leftArm, kn.leftArm);
  const rArmOut = evalArm(kp.rightArm, kn.rightArm);

  let outGaze: Point2D | undefined;
  if (prev.gazeDir || next.gazeDir) {
    const gPrev = prev.gazeDir ?? { x: kp.facing < 0 ? -1 : 1, y: 0 };
    const gNext = next.gazeDir ?? { x: kn.facing < 0 ? -1 : 1, y: 0 };
    outGaze = slerpDirection(gPrev, gNext, w);
  }

  const outX = lerp(prev.x, next.x, w) + h10 * m0x + h11 * m1x;
  const hasFacing = prev.facing !== undefined || next.facing !== undefined;
  const isArticulated = Boolean(u < 0.5 ? prev.articulated : next.articulated);

  return {
    ...(u < 0.5 ? prev : next),
    x: outX,
    groundY: floorY,
    head,
    segments: buildActorSegments(pelvis, chest, lArmOut, rArmOut, lLegOut, rLegOut),
    ...(hasFacing ? { facing: outFacing } : {}),
    ...(outGaze !== undefined ? { gazeDir: outGaze } : {}),
    ...(isArticulated ? { articulated: true } : {})
  };
}
