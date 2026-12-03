import type { Point2D, SampledActorFrame, SampledFrame } from "./contract.js";
import {
  buildActorSegments,
  clamp,
  extractActorRig,
  hashString,
  indexFrameActors,
  indexSegments,
  projectPrimaryActorToFrame,
  solveFkTwoBone,
  solveTwoBoneIK,
  wrapAngle,
  type ActorRig,
  type ArmRig,
  type LegRig,
  type LimbChain,
  type LimbSide
} from "./rig-kinematics.js";

export type LivingMotionPreset = "none" | "subtle" | "expressive" | "snappy" | "cartoon";

export interface LivingMotionConfig {
  preset?: LivingMotionPreset;
  breathing?: number;
  followThrough?: number;
  overshoot?: number;
  momentumLean?: number;
  headLag?: number;
  settleCushion?: number;
  microDrift?: number;
}

export type LivingMotionOption = LivingMotionPreset | LivingMotionConfig;

export interface ResolvedLivingMotionConfig {
  preset: LivingMotionPreset;
  breathing: number;
  followThrough: number;
  overshoot: number;
  momentumLean: number;
  headLag: number;
  settleCushion: number;
  microDrift: number;
}

type LivingMotionWeights = Omit<ResolvedLivingMotionConfig, "preset">;

const PRESET_WEIGHTS: Record<LivingMotionPreset, LivingMotionWeights> = {
  none: {
    breathing: 0,
    followThrough: 0,
    overshoot: 0,
    momentumLean: 0,
    headLag: 0,
    settleCushion: 0,
    microDrift: 0
  },
  subtle: {
    breathing: 0.45,
    followThrough: 0.4,
    overshoot: 0.25,
    momentumLean: 0.35,
    headLag: 0.35,
    settleCushion: 0.45,
    microDrift: 0.35
  },
  expressive: {
    breathing: 0.85,
    followThrough: 0.85,
    overshoot: 0.65,
    momentumLean: 0.75,
    headLag: 0.75,
    settleCushion: 0.85,
    microDrift: 0.7
  },
  snappy: {
    breathing: 0.4,
    followThrough: 0.65,
    overshoot: 0.9,
    momentumLean: 0.8,
    headLag: 0.55,
    settleCushion: 0.7,
    microDrift: 0.3
  },
  cartoon: {
    breathing: 1.25,
    followThrough: 1.35,
    overshoot: 1.45,
    momentumLean: 1.25,
    headLag: 1.25,
    settleCushion: 1.35,
    microDrift: 1.0
  }
};

const TRAIL_OFFSETS_MS = [0, 33, 66, 100, 140] as const;
const BREATH_HZ = 0.35;

function clampWeight(value: number | undefined, fallback: number): number {
  if (typeof value !== "number" || !Number.isFinite(value)) return fallback;
  return clamp(value, 0, 2);
}

function hashActorPhase(actorId: string): number {
  return ((hashString(actorId) % 10007) / 10007) * 2 * Math.PI;
}

export function resolveLivingMotionConfig(option?: LivingMotionOption): ResolvedLivingMotionConfig | null {
  if (option === undefined || option === "none") return null;

  if (typeof option === "string") {
    const weights = PRESET_WEIGHTS[option];
    if (!weights) return null;
    return { preset: option, ...weights };
  }

  const preset: LivingMotionPreset = option.preset ?? "subtle";
  const base = PRESET_WEIGHTS[preset] ?? PRESET_WEIGHTS.subtle;

  const resolved: ResolvedLivingMotionConfig = {
    preset,
    breathing: clampWeight(option.breathing, base.breathing),
    followThrough: clampWeight(option.followThrough, base.followThrough),
    overshoot: clampWeight(option.overshoot, base.overshoot),
    momentumLean: clampWeight(option.momentumLean, base.momentumLean),
    headLag: clampWeight(option.headLag, base.headLag),
    settleCushion: clampWeight(option.settleCushion, base.settleCushion),
    microDrift: clampWeight(option.microDrift, base.microDrift)
  };

  const totalEnergy =
    resolved.breathing +
    resolved.followThrough +
    resolved.overshoot +
    resolved.momentumLean +
    resolved.headLag +
    resolved.settleCushion +
    resolved.microDrift;

  if (totalEnergy <= 1e-9) return null;
  return resolved;
}

export function applyLivingMotionToActor(
  sampleActorAt: (timeMs: number) => SampledActorFrame,
  timeMs: number,
  durationMs: number,
  config: ResolvedLivingMotionConfig
): SampledActorFrame {
  const safeDuration = Number.isFinite(durationMs) ? Math.max(0, durationMs) : 0;
  const clampTime = (t: number): number => clamp(t, 0, safeDuration);
  const tNow = clampTime(timeMs);

  const times: number[] = [];
  const rawSamples: SampledActorFrame[] = [];
  for (let i = 0; i < TRAIL_OFFSETS_MS.length; i++) {
    const ti = clampTime(tNow - TRAIL_OFFSETS_MS[i]!);
    times.push(ti);
    rawSamples.push(sampleActorAt(ti));
  }

  const current = rawSamples[0]!;
  const k0 = extractActorRig(current);
  if (!k0) return current;

  const trail: ActorRig[] = [k0];
  for (let i = 1; i < rawSamples.length; i++) {
    trail.push(extractActorRig(rawSamples[i]!) ?? k0);
  }

  const rigUnit = Math.max(0.05, k0.torsoLen / 45);
  const dirSign = k0.facing < -0.05 ? -1 : 1;
  const phaseOffset = hashActorPhase(current.id);
  const tSec = tNow / 1000;

  const dt01 = (times[0]! - times[1]!) / 1000;
  const dt12 = (times[1]! - times[2]!) / 1000;
  const dt23 = (times[2]! - times[3]!) / 1000;
  const dt34 = (times[3]! - times[4]!) / 1000;

  const velAt = (a: Point2D, b: Point2D, dt: number): { vx: number; vy: number } =>
    dt > 1e-4 ? { vx: (a.x - b.x) / dt, vy: (a.y - b.y) / dt } : { vx: 0, vy: 0 };

  const v0 = velAt(trail[0]!.pelvis, trail[1]!.pelvis, dt01);
  const v1 = velAt(trail[1]!.pelvis, trail[2]!.pelvis, dt12);
  const v2 = velAt(trail[2]!.pelvis, trail[3]!.pelvis, dt23);
  const v3 = velAt(trail[3]!.pelvis, trail[4]!.pelvis, dt34);

  const avgDt02 = (dt01 + dt12) * 0.5;
  const ax = avgDt02 > 1e-4 ? (v0.vx - v1.vx) / avgDt02 : 0;
  const ay = avgDt02 > 1e-4 ? (v0.vy - v1.vy) / avgDt02 : 0;

  const speed = Math.hypot(v0.vx, v0.vy);
  const prevSpeed = Math.hypot(v1.vx, v1.vy);

  const expWeightedAngleDiff = (getter: (k: ActorRig) => number, tauSec: number): number => {
    const cur = getter(trail[0]!);
    let weightedSum = 0;
    let weightTotal = 0;
    for (let i = 1; i < trail.length; i++) {
      const dt = (times[0]! - times[i]!) / 1000;
      if (dt <= 1e-4) continue;
      const w = Math.exp(-dt / tauSec);
      weightedSum += w * wrapAngle(getter(trail[i]!) - cur);
      weightTotal += w;
    }
    return weightTotal > 1e-6 ? weightedSum / weightTotal : 0;
  };

  const breathPhase = 2 * Math.PI * BREATH_HZ * tSec + phaseOffset;
  const breathWave = Math.sin(breathPhase) + 0.14 * Math.sin(2 * breathPhase - 0.55);
  const breathScale = config.breathing;

  const stillness = 1 / (1 + speed / (60 * rigUnit));
  const driftTorso =
    stillness *
    config.microDrift *
    (0.015 * Math.sin(2 * Math.PI * 0.19 * tSec + phaseOffset * 1.3) +
      0.008 * Math.sin(2 * Math.PI * 0.31 * tSec + phaseOffset * 0.7));
  const driftHead =
    stillness *
    config.microDrift *
    (0.022 * Math.sin(2 * Math.PI * 0.23 * tSec + phaseOffset * 1.9 + 0.8));

  const velLean = Math.tanh(v0.vx / (170 * rigUnit)) * 0.14 * config.momentumLean;
  const accLean = -Math.tanh(ax / (950 * rigUnit)) * 0.09 * config.momentumLean;
  const breathTorso = -dirSign * 0.014 * breathWave * breathScale;

  const groundY = current.groundY;
  const footTolerance = 3.0 * rigUnit;
  const lPlanted = k0.leftLeg.foot.y >= groundY - footTolerance;
  const rPlanted = k0.rightLeg.foot.y >= groundY - footTolerance;
  const groundedNow = lPlanted || rPlanted;

  let landingStrength = 0;
  if (config.settleCushion > 0 && groundedNow) {
    const downSpeeds = [v0.vy, v1.vy, v2.vy, v3.vy];
    let peakDownVy = 0;
    let peakIdx = 0;
    for (let i = 1; i < downSpeeds.length; i++) {
      const vy = downSpeeds[i]!;
      if (vy > peakDownVy) {
        peakDownVy = vy;
        peakIdx = i;
      }
    }

    let maxPriorAirClearance = 0;
    for (let i = 1; i < trail.length; i++) {
      const lowestFootY = Math.max(trail[i]!.leftLeg.foot.y, trail[i]!.rightLeg.foot.y);
      maxPriorAirClearance = Math.max(maxPriorAirClearance, groundY - lowestFootY);
    }

    const strongDecel = peakDownVy > 32 * rigUnit && v0.vy < peakDownVy * 0.75;
    const touchdownFromAir = maxPriorAirClearance > 1.5 * rigUnit && peakDownVy > 18 * rigUnit;

    if (strongDecel || touchdownFromAir) {
      const speedImpact = clamp((peakDownVy - 16 * rigUnit) / (150 * rigUnit), 0, 1);
      const decelBoost = clamp((-ay) / (600 * rigUnit), 0, 1);
      const impactMag = clamp(Math.max(speedImpact, speedImpact * 0.65 + decelBoost * 0.55), 0, 1);
      const impactAgeMs = TRAIL_OFFSETS_MS[peakIdx] ?? 33;
      const ageNorm = clamp(impactAgeMs / 140, 0, 1);
      const envelope = Math.sin(Math.PI * Math.min(1, ageNorm * 1.15 + 0.15)) * Math.exp(-ageNorm * 0.9);
      landingStrength = clamp(impactMag * Math.max(0.35, envelope), 0, 1);
    }
  }

  const hipDip = landingStrength * 8.5 * rigUnit * config.settleCushion;
  let breathPelvisDy = -0.35 * rigUnit * breathWave * breathScale;

  const plantedMinPelvisY = (leg: LegRig, planted: boolean): number => {
    if (!planted) return -Infinity;
    const maxReach = (leg.tLen + leg.sLen) * 0.996;
    const dx = leg.foot.x - (k0.pelvis.x + leg.hipOff.x);
    return leg.foot.y - leg.hipOff.y - Math.sqrt(Math.max(0, maxReach * maxReach - dx * dx));
  };
  const minSafePelvisY = Math.max(
    plantedMinPelvisY(k0.leftLeg, lPlanted),
    plantedMinPelvisY(k0.rightLeg, rPlanted)
  );

  const maxSafePelvisY = Math.min(groundY, Math.max(k0.pelvis.y, groundY - 8 * rigUnit));
  const pelvisOnFloor = k0.pelvis.y >= groundY - 8 * rigUnit;
  if (hipDip > 0 || pelvisOnFloor) breathPelvisDy = 0;

  let pelvisY = k0.pelvis.y + hipDip + breathPelvisDy;
  if (Number.isFinite(minSafePelvisY)) {
    pelvisY = Math.max(pelvisY, minSafePelvisY);
  }
  pelvisY = Math.min(pelvisY, maxSafePelvisY);
  const pelvis: Point2D = { x: k0.pelvis.x, y: pelvisY };

  const rebuildLeg = (leg: LegRig, isPlanted: boolean): LimbChain => {
    const root: Point2D = {
      x: pelvis.x + leg.hipOff.x,
      y: Math.min(groundY, pelvis.y + leg.hipOff.y)
    };
    const origAboveFloor = leg.foot.y <= groundY + 1e-5;

    if (isPlanted && Math.abs(pelvis.y - k0.pelvis.y) > 1e-6) {
      const pinnedFoot: Point2D = {
        x: leg.foot.x,
        y: origAboveFloor ? Math.min(groundY, leg.foot.y) : leg.foot.y
      };
      const solved = solveTwoBoneIK(root, pinnedFoot, leg.tLen, leg.sLen, leg.pole);
      if (origAboveFloor && (solved.end.y > groundY + 1e-6 || solved.joint.y > groundY + 1e-6)) {
        const clampedFoot: Point2D = { x: solved.end.x, y: Math.min(groundY, solved.end.y) };
        return { root, ...solveTwoBoneIK(root, clampedFoot, leg.tLen, leg.sLen, leg.pole) };
      }
      return { root, ...solved };
    }

    return {
      root,
      ...solveFkTwoBone(root, leg.tAngle, leg.kneeBend, leg.tLen, leg.sLen, groundY, leg.pole, origAboveFloor)
    };
  };

  const leftLegOut = rebuildLeg(k0.leftLeg, lPlanted);
  const rightLegOut = rebuildLeg(k0.rightLeg, rPlanted);

  const landingLean = dirSign * 0.06 * landingStrength * config.settleCushion;
  const torsoLag = expWeightedAngleDiff((k) => k.torsoAngle, 0.075) * 0.2 * config.followThrough;
  const torsoDelta = clamp(velLean + accLean + breathTorso + driftTorso + landingLean + torsoLag, -0.28, 0.28);
  const outTorsoAngle = k0.torsoAngle + torsoDelta;

  const chest: Point2D = {
    x: pelvis.x + Math.sin(outTorsoAngle) * k0.torsoLen,
    y: pelvis.y - Math.cos(outTorsoAngle) * k0.torsoLen
  };

  const torsoAngVel0 = dt01 > 1e-4 ? wrapAngle(trail[0]!.torsoAngle - trail[1]!.torsoAngle) / dt01 : 0;
  const torsoAngVel1 = dt12 > 1e-4 ? wrapAngle(trail[1]!.torsoAngle - trail[2]!.torsoAngle) / dt12 : 0;
  const torsoAngDecel = avgDt02 > 1e-4 ? (torsoAngVel0 - torsoAngVel1) / avgDt02 : 0;

  const isDeceleratingX = v1.vx * ax < 0 || (prevSpeed > 15 * rigUnit && speed < prevSpeed * 0.85);
  const overshootSignX = Math.abs(v1.vx) > 1e-3 ? Math.sign(v1.vx) : Math.sign(v0.vx);
  const decelRatioX = isDeceleratingX ? Math.tanh(Math.abs(ax) / (700 * rigUnit)) : 0;

  const headTrailDiff = expWeightedAngleDiff((k) => k.torsoAngle + k.neckRel, 0.085);
  const headVelDrag = -Math.tanh(v0.vx / (220 * rigUnit)) * 0.08 * config.headLag;
  const headOvershoot =
    (overshootSignX * decelRatioX * 0.11 - Math.tanh(torsoAngDecel / 24) * 0.05) * config.overshoot;
  const headBreath = -dirSign * 0.018 * breathWave * breathScale;

  const neckDelta = clamp(
    headTrailDiff * 0.45 * config.headLag + headVelDrag + headOvershoot + headBreath + driftHead,
    -0.3,
    0.3
  );
  const outNeckWorld = outTorsoAngle + k0.neckRel + neckDelta;
  let head: Point2D = {
    x: chest.x + Math.sin(outNeckWorld) * k0.neckLen,
    y: chest.y - Math.cos(outNeckWorld) * k0.neckLen
  };
  if (k0.head.y <= groundY + 1e-5 && head.y > groundY && chest.y <= groundY) {
    const dyMax = groundY - chest.y;
    const dxOnCircle = Math.sqrt(Math.max(0, k0.neckLen * k0.neckLen - dyMax * dyMax));
    const headSide = head.x >= chest.x ? 1 : -1;
    head = { x: chest.x + headSide * dxOnCircle, y: groundY };
  }

  const rebuildArm = (side: LimbSide): LimbChain => {
    const isLeft = side === "left";
    const sideSign = isLeft ? -1 : 1;
    const arm = isLeft ? k0.leftArm : k0.rightArm;
    const armGetter = (k: ActorRig): ArmRig => (isLeft ? k.leftArm : k.rightArm);
    const drift =
      stillness *
      config.microDrift *
      (0.026 * Math.sin(2 * Math.PI * 0.21 * tSec + phaseOffset * 1.1 + (isLeft ? 0.4 : 1.5)));

    const upperTrail = expWeightedAngleDiff((k) => armGetter(k).uAngle, 0.075);
    const bendTrail = expWeightedAngleDiff((k) => armGetter(k).bend, 0.1);

    const uVel0 = dt01 > 1e-4 ? wrapAngle(armGetter(trail[0]!).uAngle - armGetter(trail[1]!).uAngle) / dt01 : 0;
    const uVel1 = dt12 > 1e-4 ? wrapAngle(armGetter(trail[1]!).uAngle - armGetter(trail[2]!).uAngle) / dt12 : 0;
    const uAcc = avgDt02 > 1e-4 ? (uVel0 - uVel1) / avgDt02 : 0;
    const uDecelOvershoot = uVel1 * uAcc < 0 ? Math.sign(uVel1) * Math.tanh(Math.abs(uAcc) / 35) * 0.14 : 0;

    // +x velocity drags hanging arms backward (-uAngle in the +Y downward arm convention).
    const armVelDrag = -Math.tanh(v0.vx / (200 * rigUnit)) * 0.13 * config.followThrough;
    const armLinearOvershoot = overshootSignX * decelRatioX * 0.14 * config.overshoot;
    const armLandingDrop = -dirSign * 0.06 * landingStrength * config.settleCushion;
    const armBreath = sideSign * 0.025 * breathWave * breathScale;

    const uDelta = clamp(
      upperTrail * 0.42 * config.followThrough +
        armVelDrag +
        armLinearOvershoot +
        uDecelOvershoot * config.overshoot +
        armLandingDrop +
        armBreath +
        drift,
      -0.36,
      0.36
    );

    const forearmWhip = -Math.tanh(uVel0 / 8) * 0.11 * config.followThrough;
    const bendDelta = clamp(
      bendTrail * 0.5 * config.followThrough +
        forearmWhip +
        uDecelOvershoot * 1.25 * config.overshoot,
      -0.42,
      0.42
    );

    const shBreathDx = sideSign * 0.4 * rigUnit * breathWave * breathScale;
    const shBreathDy = -0.85 * rigUnit * breathWave * breathScale;
    const root: Point2D = {
      x: chest.x + arm.shOff.x + shBreathDx,
      y: Math.min(groundY, chest.y + arm.shOff.y + shBreathDy)
    };

    const origHandAboveFloor = arm.hand.y <= groundY + 1e-5;
    return {
      root,
      ...solveFkTwoBone(root, arm.uAngle + uDelta, arm.bend + bendDelta, arm.uLen, arm.fLen, groundY, -dirSign, origHandAboveFloor)
    };
  };

  const leftArmOut = rebuildArm("left");
  const rightArmOut = rebuildArm("right");

  return {
    ...current,
    head,
    segments: buildActorSegments(pelvis, chest, leftArmOut, rightArmOut, leftLegOut, rightLegOut)
  };
}

function frameToSyntheticActor(frame: SampledFrame): SampledActorFrame {
  const torso = indexSegments(frame.segments)["torso"];
  const scale = torso ? Math.max(0.05, Math.hypot(torso.x2 - torso.x1, torso.y2 - torso.y1) / 45) : 1;
  return {
    id: "primary",
    action: frame.action,
    x: frame.x,
    groundY: frame.groundY,
    head: frame.head,
    segments: frame.segments,
    color: "#202124",
    scale,
    zIndex: 0,
    ...(frame.facing !== undefined ? { facing: frame.facing } : {}),
    ...(frame.gazeDir !== undefined ? { gazeDir: frame.gazeDir } : {}),
    ...(frame.articulated !== undefined ? { articulated: frame.articulated } : {})
  };
}

export function applyLivingMotionByActor(
  sampleAt: (timeMs: number) => SampledFrame,
  timeMs: number,
  durationMs: number,
  resolveActorConfig: (actorId: string) => ResolvedLivingMotionConfig | null,
  primaryActorId?: string
): SampledFrame {
  const safeDuration = Number.isFinite(durationMs) ? Math.max(0, durationMs) : 0;
  const tNow = clamp(timeMs, 0, safeDuration);

  const frameCache = new Map<number, { frame: SampledFrame; actorsById: Map<string, SampledActorFrame> }>();
  const cachedEntry = (t: number) => {
    const clamped = clamp(t, 0, safeDuration);
    let entry = frameCache.get(clamped);
    if (!entry) {
      const frame = sampleAt(clamped);
      entry = { frame, actorsById: indexFrameActors(frame) };
      frameCache.set(clamped, entry);
    }
    return entry;
  };

  const baseFrame = cachedEntry(tNow).frame;
  const baseActors = baseFrame.actors;
  if (!baseActors || baseActors.length === 0) {
    const cfg = resolveActorConfig("primary");
    if (!cfg) return baseFrame;
    const updatedPrimary = applyLivingMotionToActor(
      (t) => frameToSyntheticActor(cachedEntry(t).frame),
      tNow,
      safeDuration,
      cfg
    );
    return projectPrimaryActorToFrame(baseFrame, updatedPrimary);
  }

  let anyApplied = false;
  const updatedActors = baseActors.map((actor) => {
    const cfg = resolveActorConfig(actor.id);
    if (!cfg) return actor;
    anyApplied = true;
    return applyLivingMotionToActor(
      (t) => cachedEntry(t).actorsById.get(actor.id) ?? actor,
      tNow,
      safeDuration,
      cfg
    );
  });

  if (!anyApplied) return baseFrame;
  const primary =
    (primaryActorId ? updatedActors.find((a) => a.id === primaryActorId) : undefined) ?? updatedActors[0];
  if (!primary) return baseFrame;
  return projectPrimaryActorToFrame(baseFrame, primary, updatedActors);
}

export function applyLivingMotion(
  sampleAt: (timeMs: number) => SampledFrame,
  timeMs: number,
  durationMs: number,
  option?: LivingMotionOption
): SampledFrame {
  const config = resolveLivingMotionConfig(option);
  if (!config) return sampleAt(timeMs);
  return applyLivingMotionByActor(sampleAt, timeMs, durationMs, () => config);
}
