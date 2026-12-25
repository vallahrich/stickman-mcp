import type { Point2D, SampledActorFrame, SampledFrame, Segment } from "./contract.js";

export type LimbSide = "left" | "right";

export interface TwoBoneSolution {
  joint: Point2D;
  end: Point2D;
}

export interface LimbChain extends TwoBoneSolution {
  root: Point2D;
}

export interface ArmRig {
  shOff: Point2D;
  uLen: number;
  uAngle: number;
  uRel: number;
  fLen: number;
  bend: number;
  elbow: Point2D;
  hand: Point2D;
}

export interface LegRig {
  hipOff: Point2D;
  tLen: number;
  tAngle: number;
  sLen: number;
  kneeBend: number;
  knee: Point2D;
  foot: Point2D;
  pole: number;
}

export interface ActorRig {
  pelvis: Point2D;
  chest: Point2D;
  head: Point2D;
  torsoLen: number;
  torsoAngle: number;
  neckLen: number;
  neckRel: number;
  leftArm: ArmRig;
  rightArm: ArmRig;
  leftLeg: LegRig;
  rightLeg: LegRig;
  facing: number;
}

export function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

export function clamp01(value: number): number {
  return clamp(value, 0, 1);
}

export function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

export function dist(a: Point2D, b: Point2D): number {
  return Math.hypot(b.x - a.x, b.y - a.y);
}

export function wrapAngle(angle: number): number {
  let a = angle;
  while (a > Math.PI) a -= 2 * Math.PI;
  while (a < -Math.PI) a += 2 * Math.PI;
  return a;
}

export function lerpAngle(a: number, b: number, t: number): number {
  return a + wrapAngle(b - a) * t;
}

export function hashString(value: string): number {
  let hash = 2166136261;
  for (let i = 0; i < value.length; i++) {
    hash ^= value.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return hash >>> 0;
}

export function indexSegments(segments: readonly Segment[]): Record<string, Segment> {
  const byId: Record<string, Segment> = Object.create(null);
  for (let i = 0; i < segments.length; i++) {
    const seg = segments[i]!;
    byId[seg.id] = seg;
  }
  return byId;
}

/** Side-on legs look identical: returns the same pose with its leg labels exchanged. */
export function exchangeLegs(segments: readonly Segment[]): Segment[] {
  const byId = indexSegments(segments);
  return segments.map((segment) => {
    const leg = /^(left|right)-(thigh|shin)$/.exec(segment.id);
    const mate = leg && byId[`${leg[1] === "left" ? "right" : "left"}-${leg[2]}`];
    return mate ? { ...mate, id: segment.id } : segment;
  });
}

export function indexFrameActors(frame: SampledFrame): Map<string, SampledActorFrame> {
  const byId = new Map<string, SampledActorFrame>();
  const actors = frame.actors;
  if (actors) {
    for (let i = 0; i < actors.length; i++) {
      const actor = actors[i]!;
      byId.set(actor.id, actor);
    }
  }
  return byId;
}

export function extractActorRig(actor: SampledActorFrame): ActorRig | null {
  const segs = indexSegments(actor.segments);
  const torso = segs["torso"];
  const lUa = segs["left-upper-arm"];
  const lFa = segs["left-forearm"];
  const rUa = segs["right-upper-arm"];
  const rFa = segs["right-forearm"];
  const lTh = segs["left-thigh"];
  const lSh = segs["left-shin"];
  const rTh = segs["right-thigh"];
  const rSh = segs["right-shin"];

  if (!torso || !lUa || !lFa || !rUa || !rFa || !lTh || !lSh || !rTh || !rSh) return null;

  const pelvis: Point2D = { x: torso.x1, y: torso.y1 };
  const chest: Point2D = { x: torso.x2, y: torso.y2 };
  const torsoDx = chest.x - pelvis.x;
  const torsoDy = chest.y - pelvis.y;
  const torsoLen = Math.hypot(torsoDx, torsoDy);
  if (!Number.isFinite(torsoLen) || torsoLen <= 1e-6) return null;

  // Torso/neck angles are measured clockwise from straight up (-Y); limb angles from straight down (+Y).
  const torsoAngle = Math.atan2(torsoDx, -torsoDy);
  const neckDx = actor.head.x - chest.x;
  const neckDy = actor.head.y - chest.y;
  const neckLen = Math.hypot(neckDx, neckDy);
  const neckRel = neckLen > 1e-6 ? wrapAngle(Math.atan2(neckDx, -neckDy) - torsoAngle) : 0;

  const facing =
    actor.facing !== undefined && Number.isFinite(actor.facing)
      ? clamp(actor.facing, -1, 1)
      : Math.abs(torsoDx) > 1e-4
        ? Math.sign(torsoDx)
        : 1;
  const dirSign = facing < -0.05 ? -1 : 1;

  const parseArm = (ua: Segment, fa: Segment): ArmRig => {
    const shOff: Point2D = { x: ua.x1 - chest.x, y: ua.y1 - chest.y };
    const uDx = ua.x2 - ua.x1;
    const uDy = ua.y2 - ua.y1;
    const uLen = Math.hypot(uDx, uDy);
    const uAngle = uLen > 1e-6 ? Math.atan2(uDx, uDy) : 0;
    const fDx = fa.x2 - fa.x1;
    const fDy = fa.y2 - fa.y1;
    const fLen = Math.hypot(fDx, fDy);
    const fAngle = fLen > 1e-6 ? Math.atan2(fDx, fDy) : uAngle;
    return {
      shOff,
      uLen,
      uAngle,
      uRel: wrapAngle(uAngle + torsoAngle),
      fLen,
      bend: wrapAngle(fAngle - uAngle),
      elbow: { x: ua.x2, y: ua.y2 },
      hand: { x: fa.x2, y: fa.y2 }
    };
  };

  const parseLeg = (th: Segment, sh: Segment): LegRig => {
    const hipOff: Point2D = { x: th.x1 - pelvis.x, y: th.y1 - pelvis.y };
    const tDx = th.x2 - th.x1;
    const tDy = th.y2 - th.y1;
    const tLen = Math.hypot(tDx, tDy);
    const tAngle = tLen > 1e-6 ? Math.atan2(tDx, tDy) : 0;
    const sDx = sh.x2 - sh.x1;
    const sDy = sh.y2 - sh.y1;
    const sLen = Math.hypot(sDx, sDy);
    const sAngle = sLen > 1e-6 ? Math.atan2(sDx, sDy) : tAngle;
    const kneeBend = wrapAngle(sAngle - tAngle);

    const hfDx = sh.x2 - th.x1;
    const hfDy = sh.y2 - th.y1;
    const hfLen = Math.hypot(hfDx, hfDy);
    let pole = dirSign;
    if (hfLen > 1e-6) {
      const perpX = hfDy / hfLen;
      const perpY = -hfDx / hfLen;
      const dot = (th.x2 - th.x1) * perpX + (th.y2 - th.y1) * perpY;
      if (Math.abs(dot) > 1e-5) pole = Math.sign(dot);
    }

    return {
      hipOff,
      tLen,
      tAngle,
      sLen,
      kneeBend,
      knee: { x: th.x2, y: th.y2 },
      foot: { x: sh.x2, y: sh.y2 },
      pole
    };
  };

  return {
    pelvis,
    chest,
    head: { x: actor.head.x, y: actor.head.y },
    torsoLen,
    torsoAngle,
    neckLen,
    neckRel,
    leftArm: parseArm(lUa, lFa),
    rightArm: parseArm(rUa, rFa),
    leftLeg: parseLeg(lTh, lSh),
    rightLeg: parseLeg(rTh, rSh),
    facing
  };
}

export function solveTwoBoneIK(
  rootPt: Point2D,
  targetPt: Point2D,
  l1: number,
  l2: number,
  pole: number
): TwoBoneSolution {
  const dx = targetPt.x - rootPt.x;
  const dy = targetPt.y - rootPt.y;
  const rawDist = Math.hypot(dx, dy);
  const minDist = Math.abs(l1 - l2) + 1e-5;
  const maxDist = Math.max(minDist, l1 + l2 - 1e-5);
  const targetDist = clamp(rawDist, minDist, maxDist);

  const ux = rawDist > 1e-9 ? dx / rawDist : 0;
  const uy = rawDist > 1e-9 ? dy / rawDist : 1;
  const a = (l1 * l1 - l2 * l2 + targetDist * targetDist) / (2 * targetDist);
  const h = Math.sqrt(Math.max(0, l1 * l1 - a * a));
  const perpX = uy;
  const perpY = -ux;
  const branch = pole >= 0 ? 1 : -1;

  return {
    joint: {
      x: rootPt.x + ux * a + perpX * h * branch,
      y: rootPt.y + uy * a + perpY * h * branch
    },
    end: {
      x: rootPt.x + ux * targetDist,
      y: rootPt.y + uy * targetDist
    }
  };
}

export function solveTwoBoneFloorSafe(
  rootPt: Point2D,
  jointFk: Point2D,
  endFk: Point2D,
  l1: number,
  l2: number,
  floorY: number,
  defaultPole: number,
  enforceFloor: boolean
): TwoBoneSolution {
  if (!enforceFloor || endFk.y <= floorY) {
    return { joint: jointFk, end: endFk };
  }
  const target: Point2D = { x: endFk.x, y: floorY };
  const dx = target.x - rootPt.x;
  const dy = target.y - rootPt.y;
  const rawDist = Math.hypot(dx, dy);
  let pole = defaultPole;
  if (rawDist > 1e-6) {
    const perpX = dy / rawDist;
    const perpY = -dx / rawDist;
    const dot = (jointFk.x - rootPt.x) * perpX + (jointFk.y - rootPt.y) * perpY;
    if (Math.abs(dot) > 1e-5) pole = Math.sign(dot);
  }
  return solveTwoBoneIK(rootPt, target, l1, l2, pole);
}

export function solveFkTwoBone(
  rootPt: Point2D,
  angle1: number,
  bend: number,
  l1: number,
  l2: number,
  floorY: number,
  defaultPole: number,
  enforceFloor: boolean
): TwoBoneSolution {
  const jointFk: Point2D = {
    x: rootPt.x + Math.sin(angle1) * l1,
    y: rootPt.y + Math.cos(angle1) * l1
  };
  const endFk: Point2D = {
    x: jointFk.x + Math.sin(angle1 + bend) * l2,
    y: jointFk.y + Math.cos(angle1 + bend) * l2
  };
  return solveTwoBoneFloorSafe(rootPt, jointFk, endFk, l1, l2, floorY, defaultPole, enforceFloor);
}

export function buildActorSegments(
  pelvis: Point2D,
  chest: Point2D,
  leftArm: LimbChain,
  rightArm: LimbChain,
  leftLeg: LimbChain,
  rightLeg: LimbChain
): Segment[] {
  return [
    { id: "torso", x1: pelvis.x, y1: pelvis.y, x2: chest.x, y2: chest.y },
    { id: "left-upper-arm", x1: leftArm.root.x, y1: leftArm.root.y, x2: leftArm.joint.x, y2: leftArm.joint.y },
    { id: "left-forearm", x1: leftArm.joint.x, y1: leftArm.joint.y, x2: leftArm.end.x, y2: leftArm.end.y },
    { id: "right-upper-arm", x1: rightArm.root.x, y1: rightArm.root.y, x2: rightArm.joint.x, y2: rightArm.joint.y },
    { id: "right-forearm", x1: rightArm.joint.x, y1: rightArm.joint.y, x2: rightArm.end.x, y2: rightArm.end.y },
    { id: "left-thigh", x1: leftLeg.root.x, y1: leftLeg.root.y, x2: leftLeg.joint.x, y2: leftLeg.joint.y },
    { id: "left-shin", x1: leftLeg.joint.x, y1: leftLeg.joint.y, x2: leftLeg.end.x, y2: leftLeg.end.y },
    { id: "right-thigh", x1: rightLeg.root.x, y1: rightLeg.root.y, x2: rightLeg.joint.x, y2: rightLeg.joint.y },
    { id: "right-shin", x1: rightLeg.joint.x, y1: rightLeg.joint.y, x2: rightLeg.end.x, y2: rightLeg.end.y }
  ];
}

export function projectPrimaryActorToFrame(
  baseFrame: SampledFrame,
  primary: SampledActorFrame,
  actors?: SampledActorFrame[]
): SampledFrame {
  return {
    ...baseFrame,
    x: primary.x,
    groundY: primary.groundY,
    head: primary.head,
    segments: primary.segments,
    ...(actors !== undefined ? { actors } : {}),
    ...(primary.facing !== undefined ? { facing: primary.facing } : {}),
    ...(primary.gazeDir !== undefined ? { gazeDir: primary.gazeDir } : {})
  };
}
