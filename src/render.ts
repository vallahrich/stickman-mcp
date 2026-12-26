import {
  CONTRACT_VERSION_V2,
  type AnimationSpec,
  type AnimationSpecV2,
  type CompiledAnimation,
  type MotionAccentsOption,
  type PlaybackMode,
  type Point2D,
  type RenderStyle,
  type SampledActorFrame,
  type SampledFrame
} from "./contract.js";
import { cameraSvgTransform } from "./camera.js";
import { renderCalloutSvg } from "./callouts.js";
import { resolveStageAnchors } from "./choreograph.js";
import { sampleAnimation } from "./compiler.js";
import { sampleClipMotion } from "./motion-clips.js";
import { RUNTIME_MOTION_LIBRARY } from "./motion-library.js";
import { renderAddonSvg, renderBlueprintDefsSvg } from "./props.js";
import { buildCompactPlayerPayload, renderCompactPlayerScript } from "./player-runtime.js";

function xml(value: string): string {
  return value
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\uFFFE\uFFFF]/g, "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&apos;");
}

function scriptJson(value: unknown): string {
  return JSON.stringify(value).replaceAll("<", "\\u003c").replaceAll(">", "\\u003e").replaceAll("&", "\\u0026").replaceAll("\u2028", "\\u2028").replaceAll("\u2029", "\\u2029");
}

function number(value: number, decimals = 3): string {
  const factor = 10 ** decimals;
  const rounded = Math.round(value * factor) / factor;
  return (Math.abs(rounded) < 1e-6 ? 0 : rounded).toString();
}

export function frameGeometry(frame: SampledFrame) {
  // Serialized via .toString() into standalone HTML previews — keep self-contained.
  const segs: Record<string, (typeof frame.segments)[number]> = Object.create(null);
  for (let i = 0; i < frame.segments.length; i++) {
    const seg = frame.segments[i]!;
    segs[seg.id] = seg;
  }
  const torso = segs["torso"];
  const leftUpperArm = segs["left-upper-arm"];
  const rightUpperArm = segs["right-upper-arm"];
  const leftThigh = segs["left-thigh"];
  const rightThigh = segs["right-thigh"];
  const leftShin = segs["left-shin"];
  const rightShin = segs["right-shin"];
  const leftForearm = segs["left-forearm"];
  const rightForearm = segs["right-forearm"];
  if (!torso || !leftUpperArm || !rightUpperArm || !leftThigh || !rightThigh || !leftShin || !rightShin || !leftForearm || !rightForearm) throw new Error("Pose is missing required torso or limb segments.");
  const scale = Math.hypot(torso.x2 - torso.x1, torso.y2 - torso.y1) / 30;
  if (!Number.isFinite(scale) || scale <= 0) throw new Error("Pose has an invalid torso length.");
  const headRadius = 11 * scale;
  const strokeWidth = Math.max(1.25, 2.97 * Math.pow(scale / 1.5, 0.75));
  const torsoDirection = frame.facing ?? (torso.x2 - torso.x1);
  const kneeDirection = (leftThigh.x2 + rightThigh.x2) / 2 - torso.x1;
  let direction: number;
  if (Math.abs(torsoDirection) > 0.1 * scale) {
    direction = torsoDirection;
  } else if (Math.abs(kneeDirection) > 0.1 * scale) {
    direction = kneeDirection;
  } else if (frame.gazeDir && Number.isFinite(frame.gazeDir.x) && Math.abs(frame.gazeDir.x) > 0.15) {
    direction = frame.gazeDir.x;
  } else if (Math.abs(rightUpperArm.x1 - leftUpperArm.x1) > 0.5 * scale) {
    direction = rightUpperArm.x1 - leftUpperArm.x1;
  } else if (Math.abs(rightThigh.x1 - leftThigh.x1) > 0.5 * scale) {
    direction = rightThigh.x1 - leftThigh.x1;
  } else {
    direction = kneeDirection;
  }
  const dirSign = direction < 0 ? -1 : 1;
  const nearSide = direction < 0 ? "left" : "right";
  const farSide = nearSide === "left" ? "right" : "left";
  const frontView = frame.facing !== undefined && Math.abs(frame.facing) < 0.3;
  const frontArm = frame.action === "point" ? "right" : nearSide;
  const backArm = frontArm === "left" ? "right" : "left";
  const farLeg = `${farSide}-leg`;
  const nearLeg = `${nearSide}-leg`;
  const farArm = `${backArm}-arm`;
  const nearArm = `${frontArm}-arm`;
  const segmentOrder = frontView ? ["left-leg", "right-leg", "torso", "left-arm", "right-arm"] : [farArm, farLeg, "torso", nearLeg, nearArm];
  const format = (value: number): string => {
    const rounded = Number(value.toFixed(3));
    return (Math.abs(rounded) < 1e-6 ? 0 : rounded).toString();
  };
  const path = (x1: number, y1: number, x2: number, y2: number): string =>
    `M${format(x1)} ${format(y1)}L${format(x2)} ${format(y2)}`;
  const limbPath = (
    rx: number, ry: number, jx: number, jy: number, ex: number, ey: number, articulated: boolean
  ): string => {
    const dx = ex - rx;
    const dy = ey - ry;
    const length = Math.hypot(dx, dy);
    if (length <= 1e-6) return path(rx, ry, ex, ey);
    const signedDistance = ((jx - rx) * dy - (jy - ry) * dx) / length;
    if (Math.abs(signedDistance) < 0.85 * scale) return path(rx, ry, ex, ey);
    if (articulated) {
      const l1 = Math.hypot(jx - rx, jy - ry);
      const l2 = Math.hypot(ex - jx, ey - jy);
      if (l1 <= 1e-6 || l2 <= 1e-6) return path(rx, ry, ex, ey);
      const r = Math.min(l1, l2) * 0.22;
      const ax = jx + (rx - jx) * r / l1;
      const ay = jy + (ry - jy) * r / l1;
      const bx = jx + (ex - jx) * r / l2;
      const by = jy + (ey - jy) * r / l2;
      return `M${format(rx)} ${format(ry)}L${format(ax)} ${format(ay)}Q${format(jx)} ${format(jy)} ${format(bx)} ${format(by)}L${format(ex)} ${format(ey)}`;
    }
    const limitedDistance = Math.max(-0.15 * length, Math.min(0.15 * length, signedDistance));
    const midX = (rx + ex) / 2;
    const midY = (ry + ey) / 2;
    const cx = midX + dy / length * limitedDistance * 2;
    const cy = midY - dx / length * limitedDistance * 2;
    return `M${format(rx)} ${format(ry)}Q${format(cx)} ${format(cy)} ${format(ex)} ${format(ey)}`;
  };
  const limb = (id: string, upper: typeof leftUpperArm, lower: typeof leftForearm, kind: "arm" | "leg", near: boolean) => {
    let d = limbPath(upper.x1, upper.y1, upper.x2, upper.y2, lower.x2, lower.y2, Boolean(frame.articulated));
    // Front-facing poses set the shoulders beside the neck; bridge that gap so arms stay attached.
    if (kind === "arm" && Math.hypot(upper.x1 - torso.x2, upper.y1 - torso.y2) > 2 * scale) {
      d = `M${format(torso.x2)} ${format(torso.y2)}L${d.slice(1)}`;
    }
    return { id, kind, near, d };
  };
  const torsoDx = torso.x2 - torso.x1;
  const torsoDy = torso.y2 - torso.y1;
  const torsoLen = Math.hypot(torsoDx, torsoDy);
  const tUnitX = torsoDx / torsoLen;
  const tUnitY = torsoDy / torsoLen;
  const forwardPerpX = -tUnitY * dirSign;
  const forwardPerpY = tUnitX * dirSign;
  const forwardCurveActions = new Set([
    "run", "run-start", "jog", "crouch", "sit-down", "seated-idle",
    "type-at-desk", "rage-type", "open-laptop", "video-call", "frustrated-pc",
    "sad-slump", "bow", "sneak", "crawl", "push", "push-walk",
    "pick-up", "put-down", "lift-carry", "write-notes", "tablet-tap",
    "hurdle", "long-jump", "vault"
  ]);
  const openChestActions = new Set([
    "cheer", "fist-pump", "idea", "present", "present-card", "reveal",
    "surprised", "basketball-shot", "throw-ball", "jump", "hop"
  ]);
  const torsoLeanForward = (torsoDx * dirSign) / torsoLen;
  const headLead = ((frame.head.x - torso.x2) * dirSign) / Math.max(1, headRadius);
  const avgAnkleY = (leftShin.y2 + rightShin.y2) / 2;
  const crouchRatio = Math.max(0, Math.min(1, 1 - (avgAnkleY - torso.y1) / (48 * scale)));
  let spineBendRatio: number;
  if (forwardCurveActions.has(frame.action)) {
    spineBendRatio = -Math.min(
      0.085,
      Math.max(0.03, 0.035 + Math.max(0, torsoLeanForward) * 0.075 + crouchRatio * 0.04)
    );
  } else if (openChestActions.has(frame.action)) {
    spineBendRatio = Math.min(
      0.085,
      Math.max(0.036, 0.04 + Math.max(0, -torsoLeanForward) * 0.085)
    );
  } else if (torsoLeanForward >= 0) {
    spineBendRatio = -Math.min(0.035, Math.max(0.006, torsoLeanForward * 0.06));
  } else {
    spineBendRatio = Math.min(0.035, Math.max(0.006, (-torsoLeanForward) * 0.06));
  }
  if (frontView) {
    spineBendRatio *= 0.55;
  }
  const spineMidX = (torso.x1 + torso.x2) / 2 + forwardPerpX * (torsoLen * spineBendRatio);
  const spineMidY = (torso.y1 + torso.y2) / 2 + forwardPerpY * (torsoLen * spineBendRatio);
  const torsoPath = `M${format(torso.x1)} ${format(torso.y1)}Q${format(spineMidX)} ${format(spineMidY)} ${format(torso.x2)} ${format(torso.y2)}`;
  const headVectorLength = Math.hypot(frame.head.x - torso.x2, frame.head.y - torso.y2);
  let head = headVectorLength > 1e-6
    ? {
        x: torso.x2 + (frame.head.x - torso.x2) / headVectorLength * headRadius,
        y: torso.y2 + (frame.head.y - torso.y2) / headVectorLength * headRadius
      }
    : frame.head;
  if (headVectorLength > 1e-6) {
    let pitchRad = 0;
    if (frame.gazeDir && Number.isFinite(frame.gazeDir.x) && Number.isFinite(frame.gazeDir.y)) {
      const gLen = Math.hypot(frame.gazeDir.x, frame.gazeDir.y);
      if (gLen > 1e-6) {
        const gy = frame.gazeDir.y / gLen;
        pitchRad += Math.max(-0.09, Math.min(0.09, gy * 0.14)) * dirSign;
      }
    } else if (
      frame.action === "jump" || frame.action === "hop" || frame.action === "long-jump" ||
      frame.action === "hurdle" || frame.action === "vault"
    ) {
      const clearance = Math.max(0, Math.min(frame.groundY - leftShin.y2, frame.groundY - rightShin.y2));
      const airFactor = Math.min(1, clearance / (24 * scale));
      pitchRad += (crouchRatio * 0.06 - airFactor * 0.04) * dirSign;
    }
    if (Math.abs(pitchRad) > 1e-5) {
      const nx = (head.x - torso.x2) / headRadius;
      const ny = (head.y - torso.y2) / headRadius;
      const c = Math.cos(pitchRad);
      const s = Math.sin(pitchRad);
      const candX = torso.x2 + (nx * c - ny * s) * headRadius;
      const candY = torso.y2 + (nx * s + ny * c) * headRadius;
      const maxHeadY = frame.groundY - headRadius - strokeWidth / 2;
      if (candY <= maxHeadY + 1e-6 && Math.hypot(candX - head.x, candY - head.y) <= 2.2 * scale) {
        head = { x: candX, y: candY };
      }
    }
  }
  const footPath = (shin: typeof leftShin): string => {
    const halfLength = 5.5 * scale;
    const clearance = Math.max(0, frame.groundY - shin.y2);
    const desiredAngle = Math.atan2(shin.x2 - shin.x1, shin.y2 - shin.y1) * 0.3;
    const limit = Math.asin(Math.min(1, clearance / halfLength));
    const angle = Math.max(-Math.min(0.3, limit), Math.min(Math.min(0.3, limit), desiredAngle));
    const dx = Math.cos(angle) * halfLength;
    const dy = Math.sin(angle) * halfLength;
    return path(shin.x2 - dx, shin.y2 - dy, shin.x2 + dx, shin.y2 + dy);
  };
  const limbs = [
    limb("left-arm", leftUpperArm, leftForearm, "arm", frontArm === "left"),
    limb("right-arm", rightUpperArm, rightForearm, "arm", frontArm === "right"),
    limb("left-leg", leftThigh, leftShin, "leg", nearSide === "left"),
    limb("right-leg", rightThigh, rightShin, "leg", nearSide === "right")
  ];
  return {
    scale, headRadius, strokeWidth, head, nearSide, frontArm,
    rearSegments: [] as string[], segmentOrder, limbs,
    handlePath: frame.prop ? path(frame.prop.handleX, frame.prop.handleY - 5 * scale, frame.prop.handleX, frame.prop.handleY + 5 * scale) : null,
    paths: [
      { id: "torso", d: torsoPath, near: true },
      { id: "left-foot", d: footPath(leftShin), near: nearSide === "left" },
      { id: "right-foot", d: footPath(rightShin), near: nearSide === "right" },
      {
        id: "point-finger",
        d: (() => {
          const dx = rightForearm.x2 - torso.x2, dy = rightForearm.y2 - torso.y2;
          const reach = Math.hypot(dx, dy);
          if (!Number.isFinite(reach) || reach <= 0) throw new Error("Pointing pose has an invalid arm reach.");
          const extension = frame.action === "point" ? 7 * scale : 0;
          return path(rightForearm.x2, rightForearm.y2,
            rightForearm.x2 + dx / reach * extension, rightForearm.y2 + dy / reach * extension);
        })(),
        near: true, strokeWidth: strokeWidth
      }
    ]
  };
}

export interface RenderStyleOptions {
  style?: RenderStyle;
  transparent?: boolean;
  motionAccents?: MotionAccentsOption;
}

export interface SceneRenderOptions {
  defaultColor?: string;
  themeAccentColor?: string;
  minStrokeWidth?: number;
  decimals?: number;
  compact?: boolean;
  blueprint?: boolean;
  hatchPatternId?: string;
  motionAccents?: MotionAccentsOption;
  trailFrames?: readonly SampledFrame[];
}

export interface ResolvedMotionAccents {
  trails: boolean;
  impacts: boolean;
  dynamicShadow: boolean;
  intensity: number;
}

export function resolveMotionAccents(option?: MotionAccentsOption): ResolvedMotionAccents | null {
  if (!option) return null;
  if (option === true) {
    return { trails: true, impacts: true, dynamicShadow: true, intensity: 1 };
  }
  const intensity =
    typeof option.intensity === "number" && Number.isFinite(option.intensity)
      ? Math.max(0, Math.min(2, option.intensity))
      : 1;
  const trails = option.trails ?? true;
  const impacts = option.impacts ?? true;
  const dynamicShadow = option.dynamicShadow ?? true;
  if ((!trails && !impacts && !dynamicShadow) || intensity <= 1e-6) return null;
  return { trails, impacts, dynamicShadow, intensity };
}

function frameActorsOrPrimary(frame: SampledFrame, defaultColor: string): SampledActorFrame[] {
  if (frame.actors && frame.actors.length > 0) return frame.actors;
  const torso = frame.segments.find((s) => s.id === "torso");
  const scale = torso ? Math.max(0.2, Math.hypot(torso.x2 - torso.x1, torso.y2 - torso.y1) / 45) : 1;
  return [
    {
      id: "actor",
      action: frame.action,
      x: frame.x,
      groundY: frame.groundY,
      head: frame.head,
      segments: frame.segments,
      ...(frame.facing !== undefined ? { facing: frame.facing } : {}),
      ...(frame.gazeDir !== undefined ? { gazeDir: frame.gazeDir } : {}),
      ...(frame.articulated ? { articulated: true } : {}),
      color: defaultColor,
      scale,
      zIndex: 0
    }
  ];
}

export function renderDynamicShadowsSvg(
  frame: SampledFrame,
  config: ResolvedMotionAccents,
  options: { defaultColor: string; blueprint: boolean; decimals: number }
): string {
  if (!config.dynamicShadow) return "";
  const n = (v: number): string => number(v, options.decimals);
  const actors = frameActorsOrPrimary(frame, options.defaultColor);
  const shadowFill = options.blueprint ? "#1e3a5f" : "#0f172a";
  const parts: string[] = [];

  for (const actor of actors) {
    const torso = actor.segments.find((s) => s.id === "torso");
    const lShin = actor.segments.find((s) => s.id === "left-shin");
    const rShin = actor.segments.find((s) => s.id === "right-shin");
    if (!torso || !lShin || !rShin) continue;

    const rigScale = Math.max(0.2, Math.hypot(torso.x2 - torso.x1, torso.y2 - torso.y1) / 30);
    const footMidX = (lShin.x2 + rShin.x2) / 2;
    const comX = torso.x1 * 0.6 + footMidX * 0.4;
    const footSpread = Math.abs(lShin.x2 - rShin.x2);
    const minFootClearance = Math.max(0, Math.min(actor.groundY - lShin.y2, actor.groundY - rShin.y2));
    const elevFactor = Math.max(0, Math.min(1, minFootClearance / (55 * rigScale)));

    const rx = Math.max(6, (15 * rigScale + footSpread * 0.22) * (1 - 0.4 * elevFactor));
    const ry = Math.max(1.6, 2.9 * rigScale * (1 - 0.32 * elevFactor));
    const actorOpacity = actor.opacity !== undefined ? actor.opacity : 1;
    const opacity = Math.min(0.32, 0.14 * (1 - 0.55 * elevFactor) * config.intensity * actorOpacity);
    if (opacity <= 0.005) continue;

    parts.push(
      `<ellipse data-part="dynamic-shadow" data-actor="${xml(actor.id)}" cx="${n(comX)}" cy="${n(actor.groundY)}" rx="${n(rx)}" ry="${n(ry)}" fill="${shadowFill}" fill-opacity="${n(opacity)}" stroke="none"/>`
    );
  }
  return parts.length > 0 ? `<g data-layer="motion-accents-shadow">${parts.join("")}</g>` : "";
}

export function renderMotionTrailsAndImpactsSvg(
  frame: SampledFrame,
  config: ResolvedMotionAccents,
  options: {
    defaultColor: string;
    themeAccentColor?: string;
    blueprint: boolean;
    decimals: number;
    trailFrames?: readonly SampledFrame[];
  }
): string {
  if (!config.trails && !config.impacts) return "";
  const trailFrames = options.trailFrames;
  if (!trailFrames || trailFrames.length === 0) return "";
  const prev1 = trailFrames[0];
  if (!prev1) return "";
  const prev2 = trailFrames[1];
  const dt1Sec = (frame.timeMs - prev1.timeMs) / 1000;
  if (!Number.isFinite(dt1Sec) || dt1Sec <= 0.004 || dt1Sec > 0.25) return "";

  const n = (v: number): string => number(v, options.decimals);
  const actorsNow = frameActorsOrPrimary(frame, options.defaultColor);
  const actorsPrev1 = frameActorsOrPrimary(prev1, options.defaultColor);
  const actorsPrev2 = prev2 ? frameActorsOrPrimary(prev2, options.defaultColor) : [];
  const parts: string[] = [];

  for (const actor of actorsNow) {
    const p1Actor = actorsPrev1.find((a) => a.id === actor.id);
    if (!p1Actor) continue;
    const p2Actor = actorsPrev2.find((a) => a.id === actor.id);
    const torso = actor.segments.find((s) => s.id === "torso");
    if (!torso) continue;

    const rigScale = Math.max(0.2, Math.hypot(torso.x2 - torso.x1, torso.y2 - torso.y1) / 30);
    const strokeW = Math.max(1.0, 2.97 * Math.pow(rigScale / 1.5, 0.75));
    const accentStroke = options.blueprint
      ? "#1e3a5f"
      : xml(actor.accentColor ?? options.themeAccentColor ?? actor.color);
    const actorOpacity = actor.opacity !== undefined ? actor.opacity : 1;

    const segEnd = (a: SampledActorFrame | undefined, id: string): Point2D | null => {
      const s = a?.segments.find((seg) => seg.id === id);
      return s ? { x: s.x2, y: s.y2 } : null;
    };

    if (config.trails) {
      const speedThreshold = 150 * rigScale;
      const tracked: Array<{ name: string; p0: Point2D | null; p1: Point2D | null; p2: Point2D | null }> = [
        { name: "left-hand", p0: segEnd(actor, "left-forearm"), p1: segEnd(p1Actor, "left-forearm"), p2: segEnd(p2Actor, "left-forearm") },
        { name: "right-hand", p0: segEnd(actor, "right-forearm"), p1: segEnd(p1Actor, "right-forearm"), p2: segEnd(p2Actor, "right-forearm") },
        { name: "left-foot", p0: segEnd(actor, "left-shin"), p1: segEnd(p1Actor, "left-shin"), p2: segEnd(p2Actor, "left-shin") },
        { name: "right-foot", p0: segEnd(actor, "right-shin"), p1: segEnd(p1Actor, "right-shin"), p2: segEnd(p2Actor, "right-shin") },
        { name: "head", p0: actor.head, p1: p1Actor.head, p2: p2Actor ? p2Actor.head : null }
      ];

      for (const item of tracked) {
        if (!item.p0 || !item.p1) continue;
        const dist1 = Math.hypot(item.p0.x - item.p1.x, item.p0.y - item.p1.y);
        const speed = dist1 / dt1Sec;
        if (speed < speedThreshold || dist1 < 2.2 * rigScale) continue;
        // Skip teleports/discontinuities
        if (dist1 > 120 * rigScale) continue;

        const speedNorm = Math.min(1, (speed - speedThreshold) / (260 * rigScale));
        const trailOpacity = Math.min(0.45, (0.14 + 0.24 * speedNorm) * config.intensity * actorOpacity);
        const trailSw = Math.max(0.9, strokeW * (0.45 + 0.25 * speedNorm));

        const hasP2 = item.p2 !== null && Math.hypot(item.p1.x - item.p2.x, item.p1.y - item.p2.y) < 120 * rigScale;
        const d = hasP2
          ? `M${n(item.p2!.x)} ${n(item.p2!.y)}Q${n(item.p1.x)} ${n(item.p1.y)} ${n(item.p0.x)} ${n(item.p0.y)}`
          : `M${n(item.p1.x)} ${n(item.p1.y)}L${n(item.p0.x)} ${n(item.p0.y)}`;

        parts.push(
          `<path data-part="motion-trail" data-actor="${xml(actor.id)}" data-joint="${item.name}" d="${d}" fill="none" stroke="${accentStroke}" stroke-width="${n(trailSw)}" stroke-opacity="${n(trailOpacity)}" stroke-linecap="round"/>`
        );
      }
    }

    if (config.impacts) {
      const impactOpacity = Math.min(0.55, 0.36 * config.intensity * actorOpacity);
      const tickSw = Math.max(0.9, strokeW * 0.45);
      // 1. Foot landing impacts
      for (const side of ["left", "right"] as const) {
        const segId = `${side}-shin`;
        const f0 = segEnd(actor, segId);
        const f1 = segEnd(p1Actor, segId);
        const f2 = segEnd(p2Actor, segId);
        if (!f0 || !f1) continue;
        const nowClear = actor.groundY - f0.y;
        const prevClear = Math.max(actor.groundY - f1.y, f2 ? actor.groundY - f2.y : 0);
        if (nowClear <= 2.5 * rigScale && prevClear >= 5.5 * rigScale && f0.y > f1.y + 0.5 * rigScale) {
          const tickLen = Math.max(3, 5.5 * rigScale);
          const baseY = actor.groundY;
          const rays = [
            { a: -Math.PI * 0.84, r0: 3 * rigScale, r1: 3 * rigScale + tickLen },
            { a: -Math.PI * 0.68, r0: 3.5 * rigScale, r1: 3.5 * rigScale + tickLen * 0.8 },
            { a: -Math.PI * 0.32, r0: 3.5 * rigScale, r1: 3.5 * rigScale + tickLen * 0.8 },
            { a: -Math.PI * 0.16, r0: 3 * rigScale, r1: 3 * rigScale + tickLen }
          ];
          const d = rays
            .map(
              (ray) =>
                `M${n(f0.x + Math.cos(ray.a) * ray.r0)} ${n(baseY + Math.sin(ray.a) * ray.r0)}L${n(f0.x + Math.cos(ray.a) * ray.r1)} ${n(baseY + Math.sin(ray.a) * ray.r1)}`
            )
            .join("");
          parts.push(
            `<g data-part="impact-burst" data-actor="${xml(actor.id)}" data-kind="foot-land"><path d="${d}" fill="none" stroke="${accentStroke}" stroke-width="${n(tickSw)}" stroke-opacity="${n(impactOpacity)}" stroke-linecap="round"/></g>`
          );
        }
      }

      // 2. Two-hand clap / contact accent burst
      const lh0 = segEnd(actor, "left-forearm");
      const rh0 = segEnd(actor, "right-forearm");
      const lh1 = segEnd(p1Actor, "left-forearm");
      const rh1 = segEnd(p1Actor, "right-forearm");
      if (lh0 && rh0 && lh1 && rh1) {
        const distNow = Math.hypot(lh0.x - rh0.x, lh0.y - rh0.y);
        const distPrev1 = Math.hypot(lh1.x - rh1.x, lh1.y - rh1.y);
        const lh2 = segEnd(p2Actor, "left-forearm");
        const rh2 = segEnd(p2Actor, "right-forearm");
        const distPrev2 = lh2 && rh2 ? Math.hypot(lh2.x - rh2.x, lh2.y - rh2.y) : distPrev1;
        if (distNow <= 8 * rigScale && Math.max(distPrev1, distPrev2) >= 16 * rigScale) {
          const cx = (lh0.x + rh0.x) / 2;
          const cy = (lh0.y + rh0.y) / 2;
          const r0 = 3.2 * rigScale;
          const r1 = 7.8 * rigScale;
          const angles = [-Math.PI * 0.75, -Math.PI * 0.25, Math.PI * 0.25, Math.PI * 0.75];
          const d = angles
            .map(
              (a) =>
                `M${n(cx + Math.cos(a) * r0)} ${n(cy + Math.sin(a) * r0)}L${n(cx + Math.cos(a) * r1)} ${n(cy + Math.sin(a) * r1)}`
            )
            .join("");
          parts.push(
            `<g data-part="impact-burst" data-actor="${xml(actor.id)}" data-kind="hand-clap"><path d="${d}" fill="none" stroke="${accentStroke}" stroke-width="${n(tickSw)}" stroke-opacity="${n(impactOpacity)}" stroke-linecap="round"/></g>`
          );
        }
      }
    }
  }

  return parts.length > 0 ? `<g data-layer="motion-accents">${parts.join("")}</g>` : "";
}

function compactPathNumbers(d: string, decimals: number): string {
  if (decimals >= 3) return d;
  return d.replace(/-?\d+\.\d+/g, (raw) => number(Number(raw), decimals));
}

function compactAddonSvgNumbers(svg: string, decimals: number, stripLineJoins = false): string {
  let out =
    decimals >= 3
      ? svg
      : svg.replace(
          /\b(d|x|y|cx|cy|r|rx|ry|width|height|stroke-width|font-size|opacity|transform|points)="([^"]+)"/g,
          (_full, attr: string, val: string) => `${attr}="${compactPathNumbers(val, decimals)}"`
        );
  if (stripLineJoins) {
    out = out
      .replaceAll(' stroke-linecap="round"', "")
      .replaceAll(' stroke-linejoin="round"', "");
  }
  return out;
}

export function actorToSampledFrame(actor: SampledActorFrame, timeMs = 0): SampledFrame {
  return {
    timeMs,
    action: actor.action,
    x: actor.x,
    groundY: actor.groundY,
    head: actor.head,
    segments: actor.segments,
    prop: null,
    ...(actor.facing !== undefined ? { facing: actor.facing } : {}),
    ...(actor.gazeDir !== undefined ? { gazeDir: actor.gazeDir } : {}),
    ...(actor.articulated ? { articulated: true } : {})
  };
}

export function renderActorAccessorySvg(
  actor: SampledActorFrame,
  geometry: ReturnType<typeof frameGeometry>,
  themeAccentColor?: string,
  decimals = 3
): string {
  const accessory = actor.accessory;
  if (!accessory || accessory === "none") return "";

  const torso = actor.segments.find((segment) => segment.id === "torso");
  if (!torso) return "";

  const accent = xml(actor.accentColor ?? themeAccentColor ?? "#2563eb");
  const stroke = xml(actor.color);
  const n = (value: number): string => number(value, decimals);
  const sw = geometry.strokeWidth;
  const hr = geometry.headRadius;
  const hx = geometry.head.x;
  const hy = geometry.head.y;

  const torsoDx = torso.x1 - torso.x2;
  const torsoDy = torso.y1 - torso.y2;
  const torsoLen = Math.hypot(torsoDx, torsoDy) || 30 * geometry.scale;
  const downX = torsoDx / torsoLen;
  const downY = torsoDy / torsoLen;

  const neckToHeadLen = Math.hypot(hx - torso.x2, hy - torso.y2);
  const upX = neckToHeadLen > 1e-6 ? (hx - torso.x2) / neckToHeadLen : -downX;
  const upY = neckToHeadLen > 1e-6 ? (hy - torso.y2) / neckToHeadLen : -downY;
  const tanX = -upY;
  const tanY = upX;

  const facingVal =
    actor.facing !== undefined
      ? Math.max(-1, Math.min(1, actor.facing))
      : geometry.nearSide === "left"
        ? -1
        : 1;
  const dirSign = facingVal < 0 ? -1 : 1;

  if (accessory === "tie") {
    const chestShift = facingVal * hr * 0.14;
    const perpX = -downY;
    const perpY = downX;
    const startX = torso.x2 + downX * (torsoLen * 0.06) + perpX * chestShift;
    const startY = torso.y2 + downY * (torsoLen * 0.06) + perpY * chestShift;
    const knotY = torsoLen * 0.08;
    const midDist = torsoLen * 0.3;
    const tipDist = torsoLen * 0.44;
    const wTop = hr * 0.14;
    const wMid = hr * 0.23;

    const pt = (along: number, across: number): string =>
      `${n(startX + downX * along + perpX * across)},${n(startY + downY * along + perpY * across)}`;

    const points = [
      pt(0, -wTop),
      pt(0, wTop),
      pt(knotY, wTop * 0.72),
      pt(midDist, wMid),
      pt(tipDist, 0),
      pt(midDist, -wMid),
      pt(knotY, -wTop * 0.72)
    ].join(" ");
    return `<g data-accessory="tie"><polygon points="${points}" fill="${accent}" stroke="${stroke}" stroke-width="${n(Math.max(0.9, sw * 0.32))}" stroke-linejoin="round"/></g>`;
  }

  if (accessory === "hat") {
    const hPt = (u: number, t: number): { x: number; y: number } => ({
      x: hx + upX * u + tanX * t,
      y: hy + upY * u + tanY * t
    });
    const baseLeft = hPt(hr * 0.72, -hr * 0.84);
    const baseRight = hPt(hr * 0.72, hr * 0.84);
    const crownLeft = hPt(hr * 1.32, -hr * 0.56);
    const crownRight = hPt(hr * 1.32, hr * 0.56);
    const brimBack = hPt(hr * 0.7, -dirSign * hr * 0.92);
    const brimFront = hPt(hr * 0.66, dirSign * hr * 1.28);
    const crownPath = `M${n(baseLeft.x)} ${n(baseLeft.y)}L${n(crownLeft.x)} ${n(crownLeft.y)}L${n(crownRight.x)} ${n(crownRight.y)}L${n(baseRight.x)} ${n(baseRight.y)}Z`;
    const brimPath = `M${n(brimBack.x)} ${n(brimBack.y)}L${n(brimFront.x)} ${n(brimFront.y)}`;
    return (
      `<g data-accessory="hat">` +
      `<path d="${crownPath}" fill="${accent}" stroke="${stroke}" stroke-width="${n(Math.max(1.1, sw * 0.45))}" stroke-linejoin="round"/>` +
      `<path d="${brimPath}" fill="none" stroke="${accent}" stroke-width="${n(Math.max(1.8, sw * 0.82))}" stroke-linecap="round"/>` +
      `</g>`
    );
  }

  if (accessory === "glasses") {
    const eyeBaseX = hx + upX * (hr * 0.06);
    const eyeBaseY = hy + upY * (hr * 0.06);
    const frameSw = n(Math.max(1.3, sw * 0.52));
    const halfH = hr * 0.19;
    const lensQuad = (centerT: number, halfW: number): string => {
      const p1 = { x: eyeBaseX + upX * halfH + tanX * (centerT - halfW), y: eyeBaseY + upY * halfH + tanY * (centerT - halfW) };
      const p2 = { x: eyeBaseX + upX * halfH + tanX * (centerT + halfW), y: eyeBaseY + upY * halfH + tanY * (centerT + halfW) };
      const p3 = { x: eyeBaseX - upX * halfH + tanX * (centerT + halfW), y: eyeBaseY - upY * halfH + tanY * (centerT + halfW) };
      const p4 = { x: eyeBaseX - upX * halfH + tanX * (centerT - halfW), y: eyeBaseY - upY * halfH + tanY * (centerT - halfW) };
      return `M${n(p1.x)} ${n(p1.y)}L${n(p2.x)} ${n(p2.y)}L${n(p3.x)} ${n(p3.y)}L${n(p4.x)} ${n(p4.y)}Z`;
    };
    const segLine = (t1: number, t2: number): string => {
      const a = { x: eyeBaseX + tanX * t1, y: eyeBaseY + tanY * t1 };
      const b = { x: eyeBaseX + tanX * t2, y: eyeBaseY + tanY * t2 };
      return `M${n(a.x)} ${n(a.y)}L${n(b.x)} ${n(b.y)}`;
    };

    if (Math.abs(facingVal) < 0.35) {
      const leftLens = lensQuad(-hr * 0.36, hr * 0.22);
      const rightLens = lensQuad(hr * 0.36, hr * 0.22);
      const bridge = segLine(-hr * 0.14, hr * 0.14);
      return `<g data-accessory="glasses" fill="#ffffff" fill-opacity="0.7" stroke="${accent}" stroke-width="${frameSw}" stroke-linejoin="round"><path d="${leftLens}"/><path d="${rightLens}"/><path d="${bridge}" fill="none"/></g>`;
    }

    const nearT = dirSign * hr * 0.16;
    const farT = dirSign * hr * 0.64;
    const nearW = hr * 0.21;
    const farW = hr * 0.17;
    const nearLens = lensQuad(nearT, nearW);
    const farLens = lensQuad(farT, farW);
    const bridge = segLine(nearT + dirSign * nearW, farT - dirSign * farW);
    const temple = segLine(-dirSign * hr * 0.62, nearT - dirSign * nearW);
    return `<g data-accessory="glasses" fill="#ffffff" fill-opacity="0.7" stroke="${accent}" stroke-width="${frameSw}" stroke-linejoin="round"><path d="${temple}" fill="none"/><path d="${nearLens}"/><path d="${farLens}"/><path d="${bridge}" fill="none"/></g>`;
  }

  if (accessory === "badge") {
    const perpX = -downY;
    const perpY = downX;
    const cx = torso.x2 + downX * (torsoLen * 0.22) + perpX * (dirSign * hr * 0.24);
    const cy = torso.y2 + downY * (torsoLen * 0.22) + perpY * (dirSign * hr * 0.24);
    const r = Math.max(1.8, hr * 0.2);
    return `<g data-accessory="badge"><circle cx="${n(cx)}" cy="${n(cy)}" r="${n(r)}" fill="${accent}" stroke="#ffffff" stroke-width="${n(Math.max(0.9, sw * 0.32))}"/></g>`;
  }

  return "";
}

export type HandGlyphKind = "thumbs-up" | "point" | "open" | "grip";

const POINT_GLYPH_ACTIONS = new Set<string>(["point", "idea", "tap-element", "tablet-tap"]);
const OPEN_GLYPH_ACTIONS = new Set<string>([
  "wave", "stop-hand", "cheer", "surprised", "beckon", "shrug", "present", "reveal"
]);
const TWO_HAND_OPEN_ACTIONS = new Set<string>(["cheer", "surprised", "shrug", "reveal"]);
const GRIP_GLYPH_ACTIONS = new Set<string>([
  "hold-sign", "phone-call", "write-board", "write-notes", "open-door",
  "pick-up", "lift-carry", "pull", "plug-cable", "rack-server",
  "inspect-magnifier", "hand-over", "catch"
]);
const TWO_HAND_GRIP_ACTIONS = new Set<string>([
  "hold-sign", "pick-up", "lift-carry", "pull", "rack-server", "hand-over", "catch"
]);

export function resolveHandGlyphKind(action: string): HandGlyphKind | null {
  if (action === "thumbs-up") return "thumbs-up";
  if (POINT_GLYPH_ACTIONS.has(action)) return "point";
  if (OPEN_GLYPH_ACTIONS.has(action)) return "open";
  if (GRIP_GLYPH_ACTIONS.has(action) || action.startsWith("pull-banner")) return "grip";
  return null;
}

export function renderActorGazeSvg(
  actor: SampledActorFrame,
  geometry: ReturnType<typeof frameGeometry>,
  decimals = 3
): string {
  const n = (value: number): string => number(value, decimals);
  const hr = geometry.headRadius;
  const hx = geometry.head.x;
  const hy = geometry.head.y;
  const facingVal =
    actor.facing !== undefined
      ? Math.max(-1, Math.min(1, actor.facing))
      : geometry.nearSide === "left"
        ? -1
        : 1;
  const absFacing = Math.abs(facingVal);
  const dirSign = facingVal < 0 ? -1 : 1;

  let gx = dirSign;
  let gy = 0;
  if (actor.gazeDir && Number.isFinite(actor.gazeDir.x) && Number.isFinite(actor.gazeDir.y)) {
    const gLen = Math.hypot(actor.gazeDir.x, actor.gazeDir.y);
    if (gLen > 1e-6) {
      gx = actor.gazeDir.x / gLen;
      gy = actor.gazeDir.y / gLen;
    }
  }

  const eyeR = Math.max(0.85, hr * 0.105);
  const maxOffset = Math.max(0.5, hr * 0.56);
  const clampInside = (dx: number, dy: number): Point2D => {
    const d = Math.hypot(dx, dy);
    if (d <= maxOffset) return { x: hx + dx, y: hy + dy };
    const k = maxOffset / d;
    return { x: hx + dx * k, y: hy + dy * k };
  };

  const dyBase = Math.max(-hr * 0.46, Math.min(hr * 0.36, -hr * 0.1 + gy * hr * 0.34));
  const fill = xml(actor.color);

  if (absFacing >= 0.72) {
    const dx = Math.max(-hr * 0.5, Math.min(hr * 0.5, dirSign * hr * 0.32 + gx * hr * 0.14));
    const pt = clampInside(dx, dyBase);
    return `<g data-part="gaze" fill="${fill}" stroke="none"><circle cx="${n(pt.x)}" cy="${n(pt.y)}" r="${n(eyeR)}"/></g>`;
  }

  const shiftX = Math.max(-hr * 0.3, Math.min(hr * 0.3, facingVal * hr * 0.22 + gx * hr * 0.14));
  const sep = hr * (0.24 - absFacing * 0.08);
  const leftEye = clampInside(shiftX - sep, dyBase);
  const rightEye = clampInside(shiftX + sep, dyBase);
  return (
    `<g data-part="gaze" fill="${fill}" stroke="none">` +
    `<circle cx="${n(leftEye.x)}" cy="${n(leftEye.y)}" r="${n(eyeR)}"/>` +
    `<circle cx="${n(rightEye.x)}" cy="${n(rightEye.y)}" r="${n(eyeR)}"/>` +
    `</g>`
  );
}

export function renderActorHandGlyphsSvg(
  actor: SampledActorFrame,
  geometry: ReturnType<typeof frameGeometry>,
  strokeWidth: number,
  decimals = 3
): string {
  const kind = resolveHandGlyphKind(actor.action);
  if (!kind) return "";

  const leftForearm = actor.segments.find((s) => s.id === "left-forearm");
  const rightForearm = actor.segments.find((s) => s.id === "right-forearm");
  if (!leftForearm || !rightForearm) return "";

  const n = (value: number): string => number(value, decimals);
  const u = geometry.scale;
  const facingVal =
    actor.facing !== undefined
      ? Math.max(-1, Math.min(1, actor.facing))
      : geometry.nearSide === "left"
        ? -1
        : 1;
  const dirSign = facingVal < 0 ? -1 : 1;
  const color = xml(actor.color);

  const pickHigherSide = (): "left" | "right" =>
    rightForearm.y2 <= leftForearm.y2 + 1e-3 ? "right" : "left";

  let sides: ReadonlyArray<"left" | "right">;
  if (kind === "open" && TWO_HAND_OPEN_ACTIONS.has(actor.action)) {
    sides = ["left", "right"];
  } else if (kind === "grip" && (TWO_HAND_GRIP_ACTIONS.has(actor.action) || actor.action.startsWith("pull-banner"))) {
    sides = ["left", "right"];
  } else if (actor.action === "point") {
    sides = ["right"];
  } else {
    sides = [pickHigherSide()];
  }

  const glyphPieces = sides.map((side) => {
    const seg = side === "left" ? leftForearm : rightForearm;
    const wx = seg.x2;
    const wy = seg.y2;
    const rawDx = seg.x2 - seg.x1;
    const rawDy = seg.y2 - seg.y1;
    const len = Math.hypot(rawDx, rawDy) || 1;
    const ux = rawDx / len;
    const uy = rawDy / len;
    // Choose perpendicular pointing upward/inward relative to facing
    let px = -uy;
    let py = ux;
    if (py > 0) {
      px = -px;
      py = -py;
    }

    if (kind === "thumbs-up") {
      const fx = wx + ux * 1.1 * u;
      const fy = wy + uy * 1.1 * u;
      const fistR = Math.max(1.6, 2.25 * u);
      const thumbSw = Math.max(1.1, strokeWidth * 0.78);
      const tx0 = fx - dirSign * 0.55 * u;
      const ty0 = fy - 1.2 * u;
      const tcx = fx - dirSign * 0.95 * u;
      const tcy = fy - 4.8 * u;
      const tx1 = fx + dirSign * 0.55 * u;
      const ty1 = fy - 6.1 * u;
      return (
        `<circle cx="${n(fx)}" cy="${n(fy)}" r="${n(fistR)}" fill="${color}" stroke="none"/>` +
        `<path d="M${n(tx0)} ${n(ty0)}Q${n(tcx)} ${n(tcy)} ${n(tx1)} ${n(ty1)}" fill="none" stroke="${color}" stroke-width="${n(thumbSw)}" stroke-linecap="round"/>`
      );
    }

    if (kind === "point") {
      const tipX = wx + ux * 5.2 * u;
      const tipY = wy + uy * 5.2 * u;
      const tBaseX = wx + ux * 0.6 * u;
      const tBaseY = wy + uy * 0.6 * u;
      const tTipX = wx + ux * 2.1 * u + px * 1.7 * u;
      const tTipY = wy + uy * 2.1 * u + py * 1.7 * u;
      const fingerSw = Math.max(1.0, strokeWidth * 0.72);
      return `<path d="M${n(wx)} ${n(wy)}L${n(tipX)} ${n(tipY)}M${n(tBaseX)} ${n(tBaseY)}L${n(tTipX)} ${n(tTipY)}" fill="none" stroke="${color}" stroke-width="${n(fingerSw)}" stroke-linecap="round"/>`;
    }

    if (kind === "open") {
      const raySw = Math.max(0.95, strokeWidth * 0.62);
      const baseAngle = Math.atan2(uy, ux);
      const rays: Array<[number, number]> = [
        [-0.56, 3.2 * u],
        [0, 4.1 * u],
        [0.56, 3.2 * u]
      ];
      const d = rays
        .map(([da, rLen]) => {
          const a = baseAngle + da;
          return `M${n(wx)} ${n(wy)}L${n(wx + Math.cos(a) * rLen)} ${n(wy + Math.sin(a) * rLen)}`;
        })
        .join("");
      return `<path d="${d}" fill="none" stroke="${color}" stroke-width="${n(raySw)}" stroke-linecap="round"/>`;
    }

    // "grip": compact C-grip arc + palm knot
    const cx = wx + ux * 1.2 * u;
    const cy = wy + uy * 1.2 * u;
    const r = Math.max(1.4, 2.1 * u);
    const gripSw = Math.max(1.0, strokeWidth * 0.7);
    const a0x = cx - px * r;
    const a0y = cy - py * r;
    const ctrlX = cx + ux * (r * 1.45);
    const ctrlY = cy + uy * (r * 1.45);
    const a1x = cx + px * r;
    const a1y = cy + py * r;
    return (
      `<path d="M${n(a0x)} ${n(a0y)}Q${n(ctrlX)} ${n(ctrlY)} ${n(a1x)} ${n(a1y)}" fill="none" stroke="${color}" stroke-width="${n(gripSw)}" stroke-linecap="round"/>` +
      `<circle cx="${n(wx)}" cy="${n(wy)}" r="${n(Math.max(0.95, strokeWidth * 0.44))}" fill="${color}" stroke="none"/>`
    );
  });

  return `<g data-part="hand-glyph" data-glyph="${kind}">${glyphPieces.join("")}</g>`;
}

export function renderActorFigureSvg(
  actor: SampledActorFrame,
  timeMs = 0,
  options: SceneRenderOptions = {}
): string {
  const decimals = options.decimals ?? 3;
  const compact = options.compact === true;
  const isBlueprint = options.blueprint === true;
  const effectiveActor: SampledActorFrame = isBlueprint
    ? {
        ...actor,
        color: "#0f172a",
        accentColor: "#1e3a5f"
      }
    : actor;
  const n = (value: number): string => number(value, decimals);
  const sample = actorToSampledFrame(effectiveActor, timeMs);
  const geometry = frameGeometry(sample);
  const strokeWidth = Math.max(geometry.strokeWidth, options.minStrokeWidth ?? 0);
  const limbById = new Map(geometry.limbs.map((item) => [item.id, item]));
  const detailById = new Map(geometry.paths.map((item) => [item.id, item]));
  const dFmt = (d: string): string => compactPathNumbers(d, decimals);
  const segAttr = (id: string): string => (compact ? "" : ` data-segment="${id}"`);

  const footForSide = (side: "left" | "right"): string => {
    const foot = detailById.get(`${side}-foot`);
    return foot ? `<path${segAttr(foot.id)} d="${dFmt(foot.d)}"/>` : "";
  };
  const limb = (id: string): string => {
    const item = limbById.get(id);
    if (!item) throw new Error(`Missing limb ${id}.`);
    const foot = item.kind === "leg" ? footForSide(id.startsWith("left") ? "left" : "right") : "";
    return `<path${segAttr(item.id)} d="${dFmt(item.d)}"/>${foot}`;
  };

  const torsoD = dFmt(
    detailById.get("torso")?.d ??
      `M${n(effectiveActor.segments[0]!.x1)} ${n(effectiveActor.segments[0]!.y1)}L${n(effectiveActor.segments[0]!.x2)} ${n(effectiveActor.segments[0]!.y2)}`
  );
  const rawGazeSvg = renderActorGazeSvg(effectiveActor, geometry, decimals);
  const gazeSvg = compact ? compactAddonSvgNumbers(rawGazeSvg, decimals, true) : rawGazeSvg;
  const rawAccessorySvg = renderActorAccessorySvg(
    effectiveActor,
    geometry,
    isBlueprint ? "#1e3a5f" : options.themeAccentColor,
    decimals
  );
  const accessorySvg = compact ? compactAddonSvgNumbers(rawAccessorySvg, decimals, true) : rawAccessorySvg;
  const rawHandGlyphsSvg = renderActorHandGlyphsSvg(effectiveActor, geometry, strokeWidth, decimals);
  const handGlyphsSvg = compact ? compactAddonSvgNumbers(rawHandGlyphsSvg, decimals, true) : rawHandGlyphsSvg;
  const accessoryAttr =
    !compact && effectiveActor.accessory && effectiveActor.accessory !== "none"
      ? ` data-accessory-type="${xml(effectiveActor.accessory)}"`
      : "";
  const opacityAttr =
    effectiveActor.opacity !== undefined && effectiveActor.opacity < 0.999
      ? ` opacity="${n(effectiveActor.opacity)}"`
      : "";
  const depthShadowSvg =
    effectiveActor.depth !== undefined && effectiveActor.depth > 0.05
      ? `<ellipse data-part="depth-shadow" cx="${n(effectiveActor.x)}" cy="${n(effectiveActor.groundY)}" rx="${n(Math.max(10, 18 * geometry.scale))}" ry="${n(Math.max(2.2, 3.4 * geometry.scale))}" fill="${isBlueprint ? "#1e3a5f" : "#0f172a"}" fill-opacity="${isBlueprint ? "0.12" : "0.1"}" stroke="${isBlueprint ? "#1e3a5f" : "none"}"${isBlueprint ? ' stroke-width="0.6" stroke-dasharray="2 2"' : ""}/>`
      : "";
  const joinAttrs = compact ? "" : ` stroke-linecap="round" stroke-linejoin="round"`;
  const headFill = isBlueprint ? "#f8fafc" : "#fff";
  const headStrokeAttrs = compact ? "" : ` stroke="${xml(effectiveActor.color)}" stroke-width="${n(strokeWidth)}"`;

  return (
    `<g data-actor="${xml(effectiveActor.id)}" data-action="${xml(effectiveActor.action)}"${accessoryAttr}${opacityAttr} fill="none" stroke="${xml(effectiveActor.color)}" stroke-width="${n(strokeWidth)}"${joinAttrs}>` +
    `${depthShadowSvg}` +
    `${limb(geometry.segmentOrder[0]!)}${limb(geometry.segmentOrder[1]!)}` +
    `<path${segAttr("torso")} d="${torsoD}"/>` +
    `<circle${segAttr("head")} cx="${n(geometry.head.x)}" cy="${n(geometry.head.y)}" r="${n(geometry.headRadius)}" fill="${headFill}"${headStrokeAttrs}/>` +
    `${gazeSvg}${accessorySvg}` +
    `${limb(geometry.segmentOrder[3]!)}${limb(geometry.segmentOrder[4]!)}` +
    `${handGlyphsSvg}</g>`
  );
}

export function renderSceneInnerSvg(frame: SampledFrame, options: SceneRenderOptions = {}): string {
  const decimals = options.decimals ?? 3;
  const isBlueprint = options.blueprint === true;
  const hatchPatternId = options.hatchPatternId ?? "sm-bp-hatch";
  const n = (value: number): string => number(value, decimals);
  const defaultColor = isBlueprint ? "#0f172a" : (options.defaultColor ?? "#202124");
  const hasActors = Boolean(frame.actors && frame.actors.length > 0);
  const actorMap = new Map<string, SampledActorFrame>(
    hasActors ? frame.actors!.map((actor) => [actor.id, actor]) : []
  );

  const renderLayerAddons = (layer: "back" | "front"): string => {
    if (!frame.addons || frame.addons.length === 0) return "";
    return frame.addons
      .filter((addon) => addon.layer === layer)
      .map((addon) => {
        const owner = addon.actorId !== undefined ? actorMap.get(addon.actorId) : undefined;
        const baseSw = owner ? Math.max(1.25, 2.97 * Math.pow(owner.scale, 0.75)) : 2.5;
        const sw = Math.max(baseSw, options.minStrokeWidth ?? 0);
        const svg = renderAddonSvg(addon, {
          strokeWidth: sw,
          themeColor: isBlueprint ? "#1e3a5f" : (owner?.color ?? defaultColor),
          ...(isBlueprint ? { blueprint: true, hatchPatternId } : {})
        });
        return decimals < 3 || options.compact === true
          ? compactAddonSvgNumbers(svg, decimals, options.compact === true)
          : svg;
      })
      .join("");
  };

  const backAddons = renderLayerAddons("back");
  const accentsCfg = resolveMotionAccents(options.motionAccents);
  const shadowAccentsMarkup = accentsCfg
    ? renderDynamicShadowsSvg(frame, accentsCfg, { defaultColor, blueprint: isBlueprint, decimals })
    : "";

  let actorsMarkup: string;
  if (hasActors) {
    actorsMarkup = frame.actors!
      .map((actor) => renderActorFigureSvg(actor, frame.timeMs, options))
      .join("");
  } else {
    const fallbackActor: SampledActorFrame = {
      id: "actor",
      action: frame.action,
      x: frame.x,
      groundY: frame.groundY,
      head: frame.head,
      segments: frame.segments,
      ...(frame.facing !== undefined ? { facing: frame.facing } : {}),
      ...(frame.gazeDir !== undefined ? { gazeDir: frame.gazeDir } : {}),
      ...(frame.articulated ? { articulated: true } : {}),
      color: defaultColor,
      scale: 1,
      zIndex: 0
    };
    actorsMarkup = renderActorFigureSvg(fallbackActor, frame.timeMs, options);
  }

  const frontAccentsMarkup = accentsCfg
    ? renderMotionTrailsAndImpactsSvg(frame, accentsCfg, {
        defaultColor,
        ...(options.themeAccentColor !== undefined ? { themeAccentColor: options.themeAccentColor } : {}),
        blueprint: isBlueprint,
        decimals,
        ...(options.trailFrames !== undefined ? { trailFrames: options.trailFrames } : {})
      })
    : "";

  let propMarkup = "";
  if (frame.prop) {
    const geometry = frameGeometry(frame);
    const sw = Math.max(geometry.strokeWidth, options.minStrokeWidth ?? 0);
    const propFill = isBlueprint ? `url(#${xml(hatchPatternId)})` : "#fff";
    const propStroke = isBlueprint ? "#1e3a5f" : xml(defaultColor);
    const handleStroke = isBlueprint ? "#0f172a" : xml(defaultColor);
    const propStyleAttr = isBlueprint ? ' data-style="blueprint"' : "";
    propMarkup =
      `<g data-prop="${xml(frame.prop.id)}"${propStyleAttr}>` +
      `<rect x="${n(frame.prop.x)}" y="${n(frame.prop.y)}" width="${n(frame.prop.width)}" height="${n(frame.prop.height)}" rx="3" fill="${propFill}" stroke="${propStroke}" stroke-width="${n(sw)}"/>` +
      (geometry.handlePath
        ? `<path data-part="handle" d="${compactPathNumbers(geometry.handlePath, decimals)}" fill="none" stroke="${handleStroke}" stroke-width="${n(1.4 * geometry.scale)}" stroke-linecap="round"/>`
        : "") +
      `</g>`;
  }

  const frontAddons = renderLayerAddons("front");
  const calloutsMarkup =
    frame.callouts && frame.callouts.length > 0
      ? `<g data-layer="callouts">${frame.callouts
          .map((callout) => renderCalloutSvg(callout, { blueprint: isBlueprint, decimals }))
          .join("")}</g>`
      : "";
  return `${backAddons}${shadowAccentsMarkup}${actorsMarkup}${frontAccentsMarkup}${propMarkup}${frontAddons}${calloutsMarkup}`;
}

function isMultiSceneFrame(frame: SampledFrame, program?: CompiledAnimation): boolean {
  return (
    program?.contractVersion === CONTRACT_VERSION_V2 ||
    Boolean(frame.actors && frame.actors.length > 0) ||
    Boolean(frame.addons && frame.addons.length > 0) ||
    Boolean(frame.camera) ||
    Boolean(frame.callouts && frame.callouts.length > 0)
  );
}

function v1FrameMarkup(
  frame: SampledFrame,
  color: string,
  width: number,
  height: number,
  transparent = false,
  motionAccents?: MotionAccentsOption,
  trailFrames?: readonly SampledFrame[]
): string {
  const geometry = frameGeometry(frame);
  const limbById = new Map(geometry.limbs.map(limb => [limb.id, limb]));
  const detailById = new Map(geometry.paths.map(item => [item.id, item]));
  const footForSide = (side: "left" | "right"): string => {
    const foot = detailById.get(`${side}-foot`);
    return foot ? `<path id="${foot.id}" d="${foot.d}"/>` : "";
  };
  const limb = (id: string): string => {
    const item = limbById.get(id);
    if (!item) throw new Error(`Missing limb ${id}.`);
    const foot = item.kind === "leg" ? footForSide(id.startsWith("left") ? "left" : "right") : "";
    return `<path id="${item.id}" d="${item.d}"/>${foot}`;
  };
  const figure = `${limb(geometry.segmentOrder[0]!)}${limb(geometry.segmentOrder[1]!)}<path id="torso" d="${geometry.paths.find(item => item.id === "torso")?.d ?? `M${number(frame.segments[0]!.x1)} ${number(frame.segments[0]!.y1)}L${number(frame.segments[0]!.x2)} ${number(frame.segments[0]!.y2)}`}"/>` +
    `<circle id="head" cx="${number(geometry.head.x)}" cy="${number(geometry.head.y)}" r="${number(geometry.headRadius)}" fill="#ffffff" stroke="${xml(color)}" stroke-width="${number(geometry.strokeWidth)}"/>` +
    `${limb(geometry.segmentOrder[3]!)}${limb(geometry.segmentOrder[4]!)}` +
    `${detailById.get("point-finger") ? `<path id="point-finger" d="${detailById.get("point-finger")!.d}"/>` : ""}`;
  const prop = frame.prop
    ? `<g id="prop"><rect x="${number(frame.prop.x)}" y="${number(frame.prop.y)}" width="${number(frame.prop.width)}" height="${number(frame.prop.height)}" rx="3" fill="#fff" stroke="${xml(color)}" stroke-width="${number(geometry.strokeWidth)}"/><path id="handle" d="${geometry.handlePath}" fill="none" stroke="${xml(color)}" stroke-width="${number(1.4 * geometry.scale)}" stroke-linecap="round"/></g>`
    : "";
  const accentsCfg = resolveMotionAccents(motionAccents);
  const shadowAccents = accentsCfg
    ? renderDynamicShadowsSvg(frame, accentsCfg, { defaultColor: color, blueprint: false, decimals: 3 })
    : "";
  const frontAccents = accentsCfg
    ? renderMotionTrailsAndImpactsSvg(frame, accentsCfg, {
        defaultColor: color,
        blueprint: false,
        decimals: 3,
        ...(trailFrames !== undefined ? { trailFrames } : {})
      })
    : "";
  const bgRect = transparent ? "" : `<rect width="100%" height="100%" fill="#ffffff"/>`;
  return `<svg xmlns="http://www.w3.org/2000/svg" role="img" aria-label="Stick figure ${xml(frame.action)} at ${number(frame.timeMs)} milliseconds" viewBox="0 0 ${width} ${height}" width="${width}" height="${height}">
${bgRect}<path id="ground" d="M0 ${number(frame.groundY)}H${width}" stroke="#d8dbe0" stroke-width="1"/>
${shadowAccents}<g fill="none" stroke="${xml(color)}" stroke-width="${number(geometry.strokeWidth)}" stroke-linecap="round" stroke-linejoin="round">${figure}</g>${frontAccents}${prop}
</svg>`;
}

function renderCameraGroupSvg(
  frame: SampledFrame,
  width: number,
  height: number,
  content: string,
  decimals = 3
): string {
  if (!frame.camera) return content;
  const camTransform = cameraSvgTransform(frame.camera, width, height, decimals);
  const transformAttr = camTransform ? ` transform="${camTransform}"` : "";
  return `<g data-camera="true" data-camera-zoom="${number(frame.camera.zoom, 3)}" data-camera-viewbox="${xml(frame.camera.viewBox)}"${transformAttr}>${content}</g>`;
}

function multiSceneFrameMarkup(
  frame: SampledFrame,
  width: number,
  height: number,
  options: {
    defaultColor?: string;
    themeAccentColor?: string;
    background?: string;
    transparent?: boolean;
    motionAccents?: MotionAccentsOption;
    trailFrames?: readonly SampledFrame[];
  } = {}
): string {
  const background = options.background ?? "#ffffff";
  const bgRect = options.transparent ? "" : `<rect width="100%" height="100%" fill="${xml(background)}"/>`;
  const inner = renderSceneInnerSvg(frame, {
    ...(options.defaultColor !== undefined ? { defaultColor: options.defaultColor } : {}),
    ...(options.themeAccentColor !== undefined ? { themeAccentColor: options.themeAccentColor } : {}),
    ...(options.motionAccents !== undefined ? { motionAccents: options.motionAccents } : {}),
    ...(options.trailFrames !== undefined ? { trailFrames: options.trailFrames } : {})
  });
  const groundLine = `<path id="ground" d="M0 ${number(frame.groundY)}H${width}" stroke="#d8dbe0" stroke-width="1"/>`;
  if (frame.camera) {
    const camWrapped = renderCameraGroupSvg(frame, width, height, `${groundLine}${inner}`, 3);
    return `<svg xmlns="http://www.w3.org/2000/svg" role="img" aria-label="Stick figure ${xml(frame.action)} at ${number(frame.timeMs)} milliseconds" viewBox="0 0 ${width} ${height}" width="${width}" height="${height}">
<defs><clipPath id="sm-cam-clip"><rect width="${width}" height="${height}"/></clipPath></defs>
${bgRect}
<g id="scene" clip-path="url(#sm-cam-clip)">${camWrapped}</g>
</svg>`;
  }
  return `<svg xmlns="http://www.w3.org/2000/svg" role="img" aria-label="Stick figure ${xml(frame.action)} at ${number(frame.timeMs)} milliseconds" viewBox="0 0 ${width} ${height}" width="${width}" height="${height}">
${bgRect}${groundLine}
<g id="scene">${inner}</g>
</svg>`;
}

export const BLUEPRINT_STAGE_STYLE =
  `.bp-d{font:10px Consolas,"Courier New",Courier,monospace;fill:#1e3a5f}` +
  `.bp-a{font:700 10px Consolas,"Courier New",Courier,monospace;fill:#0f172a;text-anchor:middle}` +
  `.bp-ax{font:8.5px Consolas,"Courier New",Courier,monospace;fill:#334155;text-anchor:middle}`;

function resolveRenderStyle(program: CompiledAnimation, options?: RenderStyleOptions): RenderStyle {
  if (options?.style !== undefined) {
    if (options.style !== "default" && options.style !== "blueprint") {
      throw new TypeError('Render style must be "default" or "blueprint".');
    }
    return options.style;
  }
  const v2Spec = program.contractVersion === CONTRACT_VERSION_V2 ? (program.spec as AnimationSpecV2) : undefined;
  return v2Spec?.theme?.style === "blueprint" ? "blueprint" : "default";
}

function renderBlueprintRegistrationMarkSvg(cx: number, cy: number, arm = 5, decimals = 1): string {
  const n = (v: number): string => number(v, decimals);
  return `<path data-part="registration-mark" d="M${n(cx - arm)} ${n(cy)}H${n(cx + arm)}M${n(cx)} ${n(cy - arm)}V${n(cy + arm)}" fill="none" stroke="#1e3a5f" stroke-width="1"/>`;
}

export function renderBlueprintStageBackdropSvg(
  width: number,
  height: number,
  groundY: number,
  customAnchors?: Record<string, Point2D>,
  decimals = 2,
  transparent = false
): string {
  const n = (v: number): string => number(v, decimals);
  const clampVal = (v: number, lo: number, hi: number): number => Math.max(lo, Math.min(hi, v));
  const margin = Math.min(12, Math.max(4, Math.floor(Math.min(width, height) * 0.08)));
  const regMarks = [
    renderBlueprintRegistrationMarkSvg(margin, margin, 5, 1),
    renderBlueprintRegistrationMarkSvg(width - margin, margin, 5, 1),
    renderBlueprintRegistrationMarkSvg(margin, height - margin, 5, 1),
    renderBlueprintRegistrationMarkSvg(width - margin, height - margin, 5, 1)
  ].join("");

  const anchors = resolveStageAnchors({ width, height }, groundY, customAnchors);
  const anchorEntries = [
    ["L", anchors.left?.x ?? Math.round(width * 0.18)],
    ["CL", anchors["center-left"]?.x ?? Math.round(width * 0.35)],
    ["C", anchors.center?.x ?? Math.round(width * 0.5)],
    ["CR", anchors["center-right"]?.x ?? Math.round(width * 0.65)],
    ["R", anchors.right?.x ?? Math.round(width * 0.82)]
  ] as const;

  const placeBelow = groundY <= height - 26;
  const codeY = placeBelow ? clampVal(groundY + 14, 12, height - 12) : clampVal(groundY - 16, 12, height - 4);
  const coordY = placeBelow ? clampVal(groundY + 24, 20, height - 3) : clampVal(groundY - 6, 20, height - 2);

  const anchorTicks = anchorEntries
    .map(([code, wx]) => {
      const ax = n(wx);
      const xInt = Math.round(wx) || 0;
      return (
        `<g data-anchor-tick="${code}">` +
        `<line x1="${ax}" y1="${n(groundY - 4)}" x2="${ax}" y2="${n(groundY + 4)}" stroke="#1e3a5f" stroke-width="1"/>` +
        `<text class="bp-a" x="${ax}" y="${n(codeY)}">${code}</text>` +
        `<text class="bp-ax" x="${ax}" y="${n(coordY)}">X=${xInt}</text>` +
        `</g>`
      );
    })
    .join("");

  const gyInt = Math.round(groundY) || 0;
  const datumLabelY = n(Math.max(16, groundY - 6));

  const opaqueStageBg =
    `<rect width="100%" height="100%" fill="#f8fafc"/>` +
    `<rect width="100%" height="100%" fill="url(#sm-bp-grid)"/>`;
  const stageBg = transparent
    ? `<rect width="100%" height="100%" fill="url(#sm-bp-grid)"/>`
    : opaqueStageBg;

  return (
    stageBg +
    `<rect x="1.5" y="1.5" width="${n(Math.max(1, width - 3))}" height="${n(Math.max(1, height - 3))}" fill="none" stroke="#cbd5e1" stroke-width="1"/>` +
    `<g data-part="registration-marks">${regMarks}</g>` +
    `<path id="ground" data-part="ground-datum" d="M0 ${n(groundY)}H${width}" fill="none" stroke="#1e3a5f" stroke-width="1" stroke-dasharray="4 3"/>` +
    `<text class="bp-d" data-part="datum-label" x="${n(Math.max(8, width - 10))}" y="${datumLabelY}" text-anchor="end">Y=${gyInt}</text>` +
    `<g data-part="anchor-ticks">${anchorTicks}</g>`
  );
}

function renderBlueprintActorDimensionsSvg(frame: SampledFrame, width: number, decimals = 2): string {
  const n = (v: number): string => number(v, decimals);
  const clampVal = (v: number, lo: number, hi: number): number => Math.max(lo, Math.min(hi, v));
  const actors: ReadonlyArray<{ id: string; x: number; groundY: number; scale: number }> =
    frame.actors && frame.actors.length > 0
      ? frame.actors
      : [{ id: "actor", x: frame.x, groundY: frame.groundY, scale: 1 }];

  return actors
    .map((actor) => {
      const gy = actor.groundY;
      const actorScale = Number.isFinite(actor.scale) && actor.scale > 0 ? actor.scale : 1;
      const scaledHeightPx = 144 * actorScale;
      const leaderTopY = clampVal(gy - scaledHeightPx, 12, Math.max(14, gy - 16));
      const leaderX = clampVal(actor.x - 28 * actorScale - 10, 8, Math.max(8, width - 64));
      const rootTickX = clampVal(actor.x, 4, Math.max(4, width - 4));
      const rootLabelX = clampVal(rootTickX + 4, 8, Math.max(8, width - 56));
      const xInt = Math.round(actor.x) || 0;
      const heightCallout =
        Math.abs(actorScale - 1) < 0.005
          ? "144u"
          : `144u (${Math.round(scaledHeightPx) || 0}px)`;

      return (
        `<g data-part="dimension-leader" data-actor-dimension="${xml(actor.id)}">` +
        `<line data-part="rig-height-leader" x1="${n(leaderX)}" y1="${n(leaderTopY)}" x2="${n(leaderX)}" y2="${n(gy)}" stroke="#1e3a5f" stroke-width="1" stroke-dasharray="2 2"/>` +
        `<line x1="${n(leaderX - 4)}" y1="${n(leaderTopY)}" x2="${n(leaderX + 4)}" y2="${n(leaderTopY)}" stroke="#1e3a5f" stroke-width="1"/>` +
        `<line x1="${n(leaderX - 4)}" y1="${n(gy)}" x2="${n(leaderX + 4)}" y2="${n(gy)}" stroke="#1e3a5f" stroke-width="1"/>` +
        `<text class="bp-d" data-part="rig-height-label" x="${n(leaderX + 5)}" y="${n((leaderTopY + gy) / 2)}">${heightCallout}</text>` +
        `<line data-part="actor-root-tick" x1="${n(rootTickX)}" y1="${n(gy - 5)}" x2="${n(rootTickX)}" y2="${n(gy + 5)}" stroke="#0f172a" stroke-width="1.1"/>` +
        `<text class="bp-d" data-part="actor-root-label" x="${n(rootLabelX)}" y="${n(Math.max(16, gy - 6))}">x=${xInt}</text>` +
        `</g>`
      );
    })
    .join("");
}

export function renderBlueprintFrameSceneSvg(
  frame: SampledFrame,
  width: number,
  decimals = 3,
  motionAccents?: MotionAccentsOption,
  trailFrames?: readonly SampledFrame[]
): string {
  const inner = renderSceneInnerSvg(frame, {
    defaultColor: "#0f172a",
    themeAccentColor: "#1e3a5f",
    blueprint: true,
    decimals,
    ...(motionAccents !== undefined ? { motionAccents } : {}),
    ...(trailFrames !== undefined ? { trailFrames } : {})
  });
  const dimensions = renderBlueprintActorDimensionsSvg(frame, width, decimals);
  return `${inner}${dimensions}`;
}

function blueprintFrameMarkup(
  frame: SampledFrame,
  width: number,
  height: number,
  customAnchors?: Record<string, Point2D>,
  transparent = false,
  motionAccents?: MotionAccentsOption,
  trailFrames?: readonly SampledFrame[]
): string {
  const backdrop = renderBlueprintStageBackdropSvg(width, height, frame.groundY, customAnchors, 3, transparent);
  const sceneInner = renderBlueprintFrameSceneSvg(frame, width, 3, motionAccents, trailFrames);
  return `<svg xmlns="http://www.w3.org/2000/svg" data-style="blueprint" role="img" aria-label="Stick figure ${xml(frame.action)} at ${number(frame.timeMs)} milliseconds" viewBox="0 0 ${width} ${height}" width="${width}" height="${height}">
${renderBlueprintDefsSvg()}<style>${BLUEPRINT_STAGE_STYLE}</style>
${backdrop}
<g id="scene">${sceneInner}</g>
</svg>`;
}

export function renderSvgFrame(
  program: CompiledAnimation,
  timeMs = 0,
  mode: PlaybackMode = "normal",
  options?: RenderStyleOptions
): string {
  const style = resolveRenderStyle(program, options);
  const transparent = options?.transparent === true;
  const effectiveAccents = options?.motionAccents !== undefined ? options.motionAccents : program.spec.motionAccents;
  const accentsCfg = resolveMotionAccents(effectiveAccents);
  const frame = sampleAnimation(program, timeMs, mode);
  let trailFrames: SampledFrame[] | undefined;
  if (accentsCfg && mode === "normal" && timeMs > 0 && (accentsCfg.trails || accentsCfg.impacts)) {
    const t1 = Math.max(0, timeMs - 30);
    const t2 = Math.max(0, timeMs - 60);
    trailFrames = t2 < t1 ? [sampleAnimation(program, t1, mode), sampleAnimation(program, t2, mode)] : [sampleAnimation(program, t1, mode)];
  }
  const { width, height } = program.spec.canvas;
  const v2Spec = program.contractVersion === CONTRACT_VERSION_V2 ? (program.spec as AnimationSpecV2) : undefined;
  if (style === "blueprint") {
    return blueprintFrameMarkup(frame, width, height, v2Spec?.anchors, transparent, effectiveAccents, trailFrames);
  }
  const defaultColor = program.spec.actor?.color ?? "#202124";
  if (!isMultiSceneFrame(frame, program)) {
    return v1FrameMarkup(frame, defaultColor, width, height, transparent, effectiveAccents, trailFrames);
  }
  return multiSceneFrameMarkup(frame, width, height, {
    defaultColor,
    transparent,
    ...(v2Spec?.theme?.accentColor !== undefined ? { themeAccentColor: v2Spec.theme.accentColor } : {}),
    ...(v2Spec?.theme?.background !== undefined ? { background: v2Spec.theme.background } : {}),
    ...(effectiveAccents !== undefined ? { motionAccents: effectiveAccents } : {}),
    ...(trailFrames !== undefined ? { trailFrames } : {})
  });
}

function animateAttribute(attribute: string, values: number[], durationSeconds: number, keyTimes: string): string {
  return `<animate attributeName="${attribute}" dur="${number(durationSeconds)}s" values="${values.map((v) => number(v)).join(";")}" keyTimes="${keyTimes}" fill="freeze" calcMode="discrete"/>`;
}

export interface CoalescedSvgSlices {
  frameGroups: string;
  extraKeyframes: string;
  hasHoldFinal: boolean;
}

export function buildCoalescedSvgSlices<T extends { timeMs: number }>(
  samples: readonly T[],
  renderInner: (sample: T, idx: number) => string,
  seconds: number,
  extraAttrs?: (sample: T) => string,
  sameBucket?: (a: T, b: T) => boolean
): CoalescedSvgSlices {
  const intervals = Math.max(1, samples.length - 1);
  const runs: Array<{ sample: T; firstIdx: number; count: number; inner: string; isLast: boolean }> = [];

  for (let idx = 0; idx < samples.length; idx++) {
    const sample = samples[idx]!;
    const inner = renderInner(sample, idx);
    const prev = runs[runs.length - 1];
    if (prev && prev.inner === inner && (!sameBucket || sameBucket(prev.sample, sample))) {
      prev.count++;
    } else {
      runs.push({ sample, firstIdx: idx, count: 1, inner, isLast: false });
    }
  }
  if (runs.length > 0) {
    runs[runs.length - 1]!.isLast = true;
  }

  const extraCounts = new Set<number>();
  let hasHoldFinal = false;
  const groups = runs.map((run) => {
    const attrs = extraAttrs ? extraAttrs(run.sample) : "";
    const delaySec = (seconds * run.firstIdx) / intervals;
    if (run.isLast) {
      if (run.count === 1) {
        return `<g class="sm-f sm-last" data-frame="${run.firstIdx}"${attrs} data-time-ms="${number(run.sample.timeMs, 1)}">${run.inner}</g>`;
      }
      hasHoldFinal = true;
      const delayStyle = run.firstIdx > 0 ? ` style="animation-delay:${number(delaySec, 4)}s"` : "";
      return `<g class="sm-f sm-hold" data-frame="${run.firstIdx}"${attrs} data-time-ms="${number(run.sample.timeMs, 1)}"${delayStyle}>${run.inner}</g>`;
    }
    if (run.count === 1) {
      return `<g class="sm-f" data-frame="${run.firstIdx}"${attrs} data-time-ms="${number(run.sample.timeMs, 1)}" style="animation-delay:${number(delaySec, 4)}s">${run.inner}</g>`;
    }
    extraCounts.add(run.count);
    return `<g class="sm-f" data-frame="${run.firstIdx}"${attrs} data-time-ms="${number(run.sample.timeMs, 1)}" style="animation-name:sm-s${run.count};animation-delay:${number(delaySec, 4)}s">${run.inner}</g>`;
  });

  const extraKeyframes = [...extraCounts]
    .sort((a, b) => a - b)
    .map((count) => {
      const pct = number(Math.min(100, (count * 100) / intervals), 4);
      return `@keyframes sm-s${count}{0%{visibility:visible}${pct}%{visibility:hidden}100%{visibility:hidden}}`;
    })
    .join("");

  return {
    frameGroups: groups.join(""),
    extraKeyframes,
    hasHoldFinal
  };
}

function lookupTrailFramesForSample(
  program: CompiledAnimation,
  samples: readonly SampledFrame[],
  idx: number,
  accentsCfg: ResolvedMotionAccents | null
): SampledFrame[] | undefined {
  if (!accentsCfg || (!accentsCfg.trails && !accentsCfg.impacts) || idx <= 0) return undefined;
  const current = samples[idx]!;
  if (current.timeMs <= 0) return undefined;
  const findNearestBefore = (targetMs: number): SampledFrame | undefined => {
    let best: SampledFrame | undefined;
    let bestDiff = Infinity;
    for (let j = idx - 1; j >= 0; j--) {
      const cand = samples[j]!;
      const diff = Math.abs(cand.timeMs - targetMs);
      if (diff < bestDiff) {
        bestDiff = diff;
        best = cand;
      }
      if (cand.timeMs < targetMs - 40) break;
    }
    return best;
  };
  const p1 = findNearestBefore(Math.max(0, current.timeMs - 30)) ?? sampleAnimation(program, Math.max(0, current.timeMs - 30));
  const p2 = current.timeMs >= 60 ? (findNearestBefore(current.timeMs - 60) ?? sampleAnimation(program, current.timeMs - 60)) : undefined;
  return p2 && p2.timeMs < p1.timeMs ? [p1, p2] : [p1];
}

function renderBlueprintAnimatedSvg(
  program: CompiledAnimation,
  samples: readonly SampledFrame[],
  motionAccents?: MotionAccentsOption
): string {
  const { durationMs, canvas } = program.spec;
  const v2Spec = program.contractVersion === CONTRACT_VERSION_V2 ? (program.spec as AnimationSpecV2) : undefined;
  const accentsCfg = resolveMotionAccents(motionAccents);
  const seconds = Math.max(0.1, durationMs / 1000);
  const intervals = Math.max(1, samples.length - 1);
  const slicePercent = number(100 / intervals, 4);
  const durStr = `${number(seconds, 4)}s`;
  const firstGroundY = samples[0]?.groundY ?? canvas.height * 0.82;
  const backdrop = renderBlueprintStageBackdropSvg(canvas.width, canvas.height, firstGroundY, v2Spec?.anchors, 2);

  const { frameGroups, extraKeyframes, hasHoldFinal } = buildCoalescedSvgSlices(
    samples,
    (sample, idx) =>
      renderBlueprintFrameSceneSvg(
        sample,
        canvas.width,
        2,
        motionAccents,
        lookupTrailFramesForSample(program, samples, idx, accentsCfg)
      ),
    seconds
  );

  const reducedSample = sampleAnimation(program, durationMs, "reduced");
  const reducedInner = renderBlueprintFrameSceneSvg(reducedSample, canvas.width, 2, motionAccents);

  const style =
    `${BLUEPRINT_STAGE_STYLE}` +
    `.sm-f{visibility:hidden;animation:sm-slice ${durStr} steps(1,end) 0s 1 normal forwards}` +
    `.sm-f.sm-last{animation-name:sm-final}` +
    (hasHoldFinal ? `.sm-f.sm-hold{animation-name:sm-hold}` : "") +
    `.sm-reduced{display:none}` +
    `@keyframes sm-slice{0%{visibility:visible}${slicePercent}%{visibility:hidden}100%{visibility:hidden}}` +
    `${extraKeyframes}` +
    `@keyframes sm-final{0%{visibility:hidden}100%{visibility:visible}}` +
    (hasHoldFinal ? `@keyframes sm-hold{0%{visibility:visible}100%{visibility:visible}}` : "") +
    `@media (prefers-reduced-motion:reduce){.sm-f{animation:none!important;visibility:hidden!important}.sm-reduced{display:inline}}`;

  return `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" data-style="blueprint" viewBox="0 0 ${canvas.width} ${canvas.height}" width="${canvas.width}" height="${canvas.height}" role="img" aria-label="Deterministic stick figure animation">
${renderBlueprintDefsSvg()}<style>${style}</style>
${backdrop}
${frameGroups}<g class="sm-reduced">${reducedInner}</g></svg>`;
}

function renderMultiSceneAnimatedSvg(
  program: CompiledAnimation,
  samples: readonly SampledFrame[],
  motionAccents?: MotionAccentsOption
): string {
  const { durationMs, canvas } = program.spec;
  const v2Spec = program.contractVersion === CONTRACT_VERSION_V2 ? (program.spec as AnimationSpecV2) : undefined;
  const accentsCfg = resolveMotionAccents(motionAccents);
  const defaultColor = program.spec.actor?.color ?? "#202124";
  const themeAccentColor = v2Spec?.theme?.accentColor;
  const background = v2Spec?.theme?.background ?? "#ffffff";
  const seconds = Math.max(0.1, durationMs / 1000);
  const intervals = Math.max(1, samples.length - 1);
  const slicePercent = number(100 / intervals, 4);
  const durStr = `${number(seconds, 4)}s`;

  const renderOpts: SceneRenderOptions = {
    defaultColor,
    ...(themeAccentColor !== undefined ? { themeAccentColor } : {}),
    decimals: 2,
    ...(motionAccents !== undefined ? { motionAccents } : {})
  };

  const hasCamera = samples.some((sample) => Boolean(sample.camera));
  const firstGroundY = samples[0]?.groundY ?? canvas.height * 0.82;

  const renderAnimatedFrameBody = (sample: SampledFrame, idx = -1): string => {
    const trailFrames = idx >= 0 ? lookupTrailFramesForSample(program, samples, idx, accentsCfg) : undefined;
    const inner = renderSceneInnerSvg(sample, trailFrames ? { ...renderOpts, trailFrames } : renderOpts);
    if (!hasCamera) return inner;
    const groundLine = `<path d="M0 ${number(sample.groundY)}H${canvas.width}" stroke="#d8dbe0" stroke-width="1"/>`;
    return renderCameraGroupSvg(sample, canvas.width, canvas.height, `${groundLine}${inner}`, 2);
  };

  const { frameGroups, extraKeyframes, hasHoldFinal } = buildCoalescedSvgSlices(
    samples,
    (sample, idx) => renderAnimatedFrameBody(sample, idx),
    seconds
  );

  const reducedSample = sampleAnimation(program, durationMs, "reduced");
  const reducedInner = renderAnimatedFrameBody(reducedSample, -1);

  const style =
    `.sm-f{visibility:hidden;animation:sm-slice ${durStr} steps(1,end) 0s 1 normal forwards}` +
    `.sm-f.sm-last{animation-name:sm-final}` +
    (hasHoldFinal ? `.sm-f.sm-hold{animation-name:sm-hold}` : "") +
    `.sm-reduced{display:none}` +
    `@keyframes sm-slice{0%{visibility:visible}${slicePercent}%{visibility:hidden}100%{visibility:hidden}}` +
    `${extraKeyframes}` +
    `@keyframes sm-final{0%{visibility:hidden}100%{visibility:visible}}` +
    (hasHoldFinal ? `@keyframes sm-hold{0%{visibility:visible}100%{visibility:visible}}` : "") +
    `@media (prefers-reduced-motion:reduce){.sm-f{animation:none!important;visibility:hidden!important}.sm-reduced{display:inline}}`;

  if (hasCamera) {
    return `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${canvas.width} ${canvas.height}" width="${canvas.width}" height="${canvas.height}" role="img" aria-label="Deterministic stick figure animation">
<defs><clipPath id="sm-cam-clip"><rect width="${canvas.width}" height="${canvas.height}"/></clipPath></defs>
<style>${style}</style>
<rect width="100%" height="100%" fill="${xml(background)}"/>
<g clip-path="url(#sm-cam-clip)">${frameGroups}<g class="sm-reduced">${reducedInner}</g></g></svg>`;
  }

  return `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${canvas.width} ${canvas.height}" width="${canvas.width}" height="${canvas.height}" role="img" aria-label="Deterministic stick figure animation">
<style>${style}</style>
<rect width="100%" height="100%" fill="${xml(background)}"/><path id="ground" d="M0 ${number(firstGroundY)}H${canvas.width}" stroke="#d8dbe0" stroke-width="1"/>
${frameGroups}<g class="sm-reduced">${reducedInner}</g></svg>`;
}

export function renderAnimatedSvg(program: CompiledAnimation, options?: RenderStyleOptions): string {
  const style = resolveRenderStyle(program, options);
  const effectiveAccents = options?.motionAccents !== undefined ? options.motionAccents : program.spec.motionAccents;
  const hasAccents = resolveMotionAccents(effectiveAccents) !== null;
  const { durationMs, canvas } = program.spec;
  // A cached vector frame must retain its solved bone lengths and contacts;
  // interpolating separate endpoints between poses breaks those constraints.
  const frames = Math.max(2, Math.ceil(durationMs * canvas.fps / 1000) + 1);
  const samples = Array.from({ length: frames }, (_, index) => sampleAnimation(program, durationMs * index / (frames - 1)));
  if (style === "blueprint") {
    return renderBlueprintAnimatedSvg(program, samples, effectiveAccents);
  }
  if (hasAccents || samples.some((sample) => isMultiSceneFrame(sample, program))) {
    return renderMultiSceneAnimatedSvg(program, samples, effectiveAccents);
  }
  const shapes = samples.map(frameGeometry);
  const keys = samples.map((_, index) => (index / (frames - 1)).toString()).join(";");
  const seconds = durationMs / 1000;
  const first = samples[0]!;
  const firstShape = shapes[0]!;
  const color = program.spec.actor?.color ?? "#202124";
  const limbFor = (shape: typeof firstShape, side: "left" | "right", kind: "arm" | "leg") =>
    shape.limbs.find(limb => limb.id === `${side}-${kind}`)!;
  const pathFor = (shape: typeof firstShape, id: string) => shape.paths.find(item => item.id === id)!;
  const animatedPath = (id: string, initialD: string, values: string[], visibility?: string[]): string =>
    `<path id="${id}" d="${initialD}"><animate attributeName="d" dur="${number(seconds)}s" values="${values.join(";")}" keyTimes="${keys}" fill="freeze" calcMode="discrete"/>${visibility ? `<animate attributeName="visibility" dur="${number(seconds)}s" values="${visibility.join(";")}" keyTimes="${keys}" fill="freeze" calcMode="discrete"/>` : ""}</path>`;
  const limbLayer = (near: boolean): string => {
    const name = near ? "near" : "far";
    const sides = (["left", "right"] as const).flatMap(side => (["arm", "leg"] as const).map(kind => {
      const limbs = shapes.map(shape => limbFor(shape, side, kind));
      const visibility = limbs.map(limb => limb.near === near ? "visible" : "hidden");
      const foot = kind === "leg"
        ? animatedPath(`${name}-${side}-foot`, pathFor(firstShape, `${side}-foot`).d, shapes.map(shape => pathFor(shape, `${side}-foot`).d), visibility)
        : "";
      return animatedPath(`${name}-${side}-${kind}`, limbs[0]!.d, limbs.map(limb => limb.d), visibility) + foot;
    })).join("");
    return `<g data-layer="${name}">${sides}</g>`;
  };
  const torso = animatedPath("torso", pathFor(firstShape, "torso").d, shapes.map(shape => pathFor(shape, "torso").d));
  const pointFinger = animatedPath("point-finger", pathFor(firstShape, "point-finger").d, shapes.map(shape => pathFor(shape, "point-finger").d));
  const head = `<circle id="head" cx="${number(firstShape.head.x)}" cy="${number(firstShape.head.y)}" r="${number(firstShape.headRadius)}" fill="#fff" stroke="${xml(color)}" stroke-width="${number(firstShape.strokeWidth)}">${animateAttribute("cx", shapes.map(shape => shape.head.x), seconds, keys)}${animateAttribute("cy", shapes.map(shape => shape.head.y), seconds, keys)}</circle>`;
  const prop = first.prop
    ? `<g id="prop"><rect y="${number(first.prop.y)}" width="${number(first.prop.width)}" height="${number(first.prop.height)}" rx="3" fill="#fff" stroke="${xml(color)}" stroke-width="${number(firstShape.strokeWidth)}">${animateAttribute("x", samples.map(s => s.prop!.x), seconds, keys)}</rect><path id="handle" d="${firstShape.handlePath}" fill="none" stroke="${xml(color)}" stroke-width="${number(1.4 * firstShape.scale)}" stroke-linecap="round"><animate attributeName="d" dur="${number(seconds)}s" values="${shapes.map(shape => shape.handlePath).join(";")}" keyTimes="${keys}" fill="freeze" calcMode="discrete"/></path></g>`
    : "";
  return `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${canvas.width} ${canvas.height}" width="${canvas.width}" height="${canvas.height}" role="img" aria-label="Deterministic stick figure animation">
<rect width="100%" height="100%" fill="#fff"/><path id="ground" d="M0 ${number(first.groundY)}H${canvas.width}" stroke="#d8dbe0"/>
<g fill="none" stroke="${xml(color)}" stroke-width="${number(firstShape.strokeWidth)}" stroke-linecap="round" stroke-linejoin="round">${limbLayer(false)}${torso}${head}${limbLayer(true)}${pointFinger}</g>${prop}</svg>`;
}

const HTML_SHELL_STYLE = `
:root {
  color-scheme: light;
  --cp-bg: #f7f4ef;
  --cp-bg-elevated: #fcfbf8;
  --cp-surface: #ffffff;
  --cp-surface-soft: #f5f5f5;
  --cp-border: #dedede;
  --cp-border-strong: #919191;
  --cp-text: #242424;
  --cp-text-muted: #5c5c5c;
  --cp-text-soft: #6f6f6f;
  --cp-actor-ink: #202124;
  --cp-accent: #b11f4b;
  --cp-accent-hover: #9a1a41;
  --cp-accent-soft: rgba(177, 31, 75, 0.08);
  --cp-accent-fg: #ffffff;
  --cp-success: #16a34a;
  --cp-danger: #dc2626;
  --cp-warning: #f59e0b;
  --cp-link: #0078d4;
  --cp-ease-out: cubic-bezier(0.22, 1, 0.36, 1);
  --cp-dur-fast: 140ms;
  --cp-dur-enter: 180ms;
  --cp-card-shadow: 0 1px 2px rgba(0, 0, 0, 0.04), 0 8px 24px rgba(0, 0, 0, 0.06);
  --cp-shadow: 0 18px 48px rgba(0, 0, 0, 0.12);
  --cp-overlay: rgba(255, 255, 255, 0.8);
  --cp-panel: rgba(255, 255, 255, 0.86);
  --cp-panel-strong: rgba(255, 255, 255, 0.96);
  --cp-sheen: rgba(255, 255, 255, 0.55);
  --cp-highlight: rgba(177, 31, 75, 0.12);
}
html[data-theme="dark"] {
  color-scheme: dark;
  --cp-bg: #09090b;
  --cp-bg-elevated: #111115;
  --cp-surface: #14141a;
  --cp-surface-soft: #1c1c24;
  --cp-border: #262630;
  --cp-border-strong: #3e3e4d;
  --cp-text: #f4f4f6;
  --cp-text-muted: #a1a1aa;
  --cp-text-soft: #c2c2cc;
  --cp-actor-ink: #f4f4f6;
  --cp-accent: #c3ff00;
  --cp-accent-hover: #d4ff4d;
  --cp-accent-soft: rgba(195, 255, 0, 0.12);
  --cp-accent-fg: #09090b;
  --cp-success: #4ade80;
  --cp-danger: #f87171;
  --cp-warning: #fbbf24;
  --cp-link: #7dd3fc;
  --cp-ease-out: cubic-bezier(0.22, 1, 0.36, 1);
  --cp-dur-fast: 140ms;
  --cp-dur-enter: 180ms;
  --cp-card-shadow: 0 1px 2px rgba(0, 0, 0, 0.36), 0 10px 28px rgba(0, 0, 0, 0.44);
  --cp-shadow: 0 20px 56px rgba(0, 0, 0, 0.56);
  --cp-overlay: rgba(9, 9, 11, 0.88);
  --cp-panel: rgba(20, 20, 26, 0.84);
  --cp-panel-strong: rgba(20, 20, 26, 0.98);
  --cp-sheen: rgba(255, 255, 255, 0.04);
  --cp-highlight: rgba(195, 255, 0, 0.12);
}
body{margin:0;background:var(--cp-bg);color:var(--cp-text);font:16px "Segoe UI",Aptos,Calibri,-apple-system,BlinkMacSystemFont,sans-serif}
main{max-width:1000px;margin:2rem auto;padding:1rem}svg{display:block;width:100%;height:auto;background:var(--cp-surface);border:1px solid var(--cp-border);border-radius:0.625rem;box-shadow:var(--cp-card-shadow)}
nav{display:flex;gap:1rem;align-items:center;flex-wrap:wrap;padding:.8rem 0}input[type="range"]{min-width:12rem;accent-color:var(--cp-accent)}
button,select{font:inherit;background:var(--cp-surface);color:var(--cp-text);border:1px solid var(--cp-border);border-radius:0.625rem;padding:.35rem .6rem;transition:border-color var(--cp-dur-fast) var(--cp-ease-out),background-color var(--cp-dur-fast) var(--cp-ease-out),transform var(--cp-dur-fast) var(--cp-ease-out),opacity var(--cp-dur-fast) var(--cp-ease-out)}
button{cursor:pointer}button:hover,select:hover{border-color:var(--cp-accent)}button:active{transform:scale(0.98)}:focus-visible{outline:3px solid var(--cp-accent);outline-offset:4px}
.cp-timecode,output,[data-timecode],[data-frame-counter]{font-variant-numeric:tabular-nums;font-family:Consolas,"Courier New",Courier,monospace;font-size:.875rem;color:var(--cp-text-muted);min-width:11ch;text-align:right}
@media (prefers-reduced-motion: reduce){*,*::before,*::after{transition:none!important;animation:none!important}}
`;

function renderBakedHtml(
  program: CompiledAnimation,
  style: RenderStyle,
  motionAccents?: MotionAccentsOption
): string {
  const { durationMs, canvas } = program.spec;
  const effectiveAccents = motionAccents !== undefined ? motionAccents : program.spec.motionAccents;
  const accentOpt = effectiveAccents !== undefined ? { motionAccents: effectiveAccents } : {};
  let svg = renderSvgFrame(program, 0, "normal", { style, ...accentOpt });
  if (style !== "blueprint" && !svg.includes('id="scene"')) {
    const sample0 = sampleAnimation(program, 0, "normal");
    svg = multiSceneFrameMarkup(sample0, canvas.width, canvas.height, {
      defaultColor: program.spec.actor?.color ?? "#202124",
      ...accentOpt
    });
  }
  const controls = `<label>Motion mode <select id="mode"><option value="normal">Normal</option><option value="reduced">Reduced</option><option value="static">Static</option></select></label><label>Playhead <input id="seek" type="range" min="0" max="${durationMs}" step="1" value="0"></label><output id="timecode" class="cp-timecode" data-timecode="true" for="seek">0.00s / ${(durationMs / 1000).toFixed(2)}s</output><button id="toggle" type="button">Pause</button>`;
  const payload = buildCompactPlayerPayload(program, { style, ...accentOpt });
  const script = renderCompactPlayerScript(payload);

  return `<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Stickman animation</title>
<script>(()=>{const param=new URLSearchParams(window.location.search).get("scoutTheme");const theme=param||(window.matchMedia("(prefers-color-scheme: dark)").matches?"dark":"light");document.documentElement.setAttribute("data-theme",theme);})();</script>
<style>${HTML_SHELL_STYLE}</style>
<main><nav>${controls}</nav><div id="stage">${svg}</div></main><script id="stickman-player">${script}</script></html>`;
}

export function renderHtml(program: CompiledAnimation, options?: RenderStyleOptions): string {
  const style = resolveRenderStyle(program, options);
  const v1Spec = program.contractVersion !== CONTRACT_VERSION_V2 ? (program.spec as AnimationSpec) : undefined;
  const usesV04Features = Boolean(
    options?.motionAccents ||
    v1Spec?.motionAccents ||
    v1Spec?.livingMotion ||
    v1Spec?.actor?.livingMotion ||
    v1Spec?.layers?.length ||
    v1Spec?.actor?.layers?.length ||
    v1Spec?.lookAt ||
    v1Spec?.actor?.lookAt ||
    (v1Spec?.transitionMode && v1Spec.transitionMode !== "linear") ||
    (v1Spec?.actor?.transitionMode && v1Spec.actor.transitionMode !== "linear") ||
    v1Spec?.actions.some((a) => a.lookAt !== undefined || (a.transitionMode && a.transitionMode !== "linear"))
  );
  if (style === "blueprint" || program.contractVersion === CONTRACT_VERSION_V2 || usesV04Features) {
    return renderBakedHtml(program, style, options?.motionAccents);
  }
  const { canvas } = program.spec;
  const svg = v1FrameMarkup(sampleAnimation(program, 0), program.spec.actor?.color ?? "#202124", canvas.width, canvas.height);
  const controls = `<label>Motion mode <select id="mode"><option value="normal">Normal</option><option value="reduced">Reduced</option><option value="static">Static</option></select></label><label>Playhead <input id="seek" type="range" min="0" max="${program.spec.durationMs}" step="1" value="0"></label><output id="timecode" class="cp-timecode" data-timecode="true" for="seek">0.00s / ${(program.spec.durationMs / 1000).toFixed(2)}s</output><button id="toggle" type="button">Pause</button>`;
  const neededClipIds = new Set<string>(["idle", "walk", "run", "jump", "stop", "point"]);
  for (const act of v1Spec?.actions ?? []) neededClipIds.add(act.action);
  const subsetClips: Record<string, (typeof RUNTIME_MOTION_LIBRARY.clips)[string]> = {};
  for (const id of neededClipIds) {
    const clip = RUNTIME_MOTION_LIBRARY.clips[id];
    if (clip) subsetClips[id] = clip;
  }
  const subsetLibrary = { ...RUNTIME_MOTION_LIBRARY, clips: subsetClips };
  const script = `(()=>{"use strict";const program=${scriptJson(program)};const geometry=${frameGeometry.toString()};const sample=(program,timeMs,mode)=>{const RUNTIME_MOTION_LIBRARY=${scriptJson(subsetLibrary)};globalThis.__stickmanMotionLibrary=RUNTIME_MOTION_LIBRARY;const sampleClipMotion=${sampleClipMotion.toString()};globalThis.__stickmanSampleClipMotion=sampleClipMotion;return (${sampleAnimation.toString()})(program,timeMs,mode);};const svg=document.querySelector("#stage svg");
const modeSelect=document.querySelector("#mode"),seek=document.querySelector("#seek"),toggle=document.querySelector("#toggle"),timecode=document.getElementById?document.getElementById("timecode"):null;
const duration=program.spec.durationMs;
let mode=matchMedia("(prefers-reduced-motion: reduce)").matches?"reduced":"normal";
modeSelect.value=mode;let time=0;let playing=mode==="normal";let previous=0;let requestId=null;
toggle.textContent=playing?"Pause":"Play";
function draw(){
const frameDuration=1000/program.spec.canvas.fps;
const sampleTime=mode==="normal"?Math.min(program.spec.durationMs,Math.floor(time/frameDuration+1e-9)*1000/program.spec.canvas.fps):time;
const frame=sample(program,sampleTime,mode),shape=geometry(frame);
for(const limb of shape.limbs){const el=document.getElementById(limb.id);if(!el)throw Error("Missing limb "+limb.id);el.setAttribute("d",limb.d);}
for(const detail of shape.paths){const el=document.getElementById(detail.id);if(el)el.setAttribute("d",detail.d);}
const head=document.getElementById("head");head.setAttribute("cx",shape.head.x);head.setAttribute("cy",shape.head.y);head.setAttribute("r",shape.headRadius);
function appendDrawn(id){const el=document.getElementById(id);if(el)el.parentNode.appendChild(el);if(id.endsWith("-leg")){const foot=document.getElementById(id.replace("-leg","-foot"));if(foot)foot.parentNode.appendChild(foot);}}
for(const id of shape.segmentOrder.slice(0,3)){appendDrawn(id);}
head.parentNode.appendChild(head);
for(const id of shape.segmentOrder.slice(3)){appendDrawn(id);}
const finger=document.getElementById("point-finger");if(finger)finger.parentNode.appendChild(finger);
document.getElementById("ground").setAttribute("d","M0 "+frame.groundY+"H"+program.spec.canvas.width);
svg.setAttribute("aria-label","Stick figure "+frame.action+" at "+frame.timeMs+" milliseconds");
const prop=document.querySelector("#prop");if(frame.prop&&prop){prop.querySelector("rect").setAttribute("x",frame.prop.x);document.getElementById("handle").setAttribute("d",shape.handlePath);}
seek.value=String(frame.timeMs);
if(timecode)timecode.textContent=(frame.timeMs/1000).toFixed(2)+"s / "+(duration/1000).toFixed(2)+"s";
}
function stop(){playing=false;previous=0;if(requestId!==null){cancelAnimationFrame(requestId);requestId=null;}toggle.textContent="Play";}
function schedule(){if(playing&&requestId===null)requestId=requestAnimationFrame(tick);}
const events=program.events||[];let emitted=-1;function emit(from,to){for(const e of events){if(e.timeMs>from&&e.timeMs<=to){const detail={...e};document.dispatchEvent(new CustomEvent("stickman:marker",{detail}));if(typeof window!=="undefined"&&window.parent&&window.parent!==window)window.parent.postMessage({type:"stickman:marker",...detail},"*");}}}
function tick(now){requestId=null;if(!playing)return;if(previous)time+=now-previous;previous=now;if(time>=duration){time=duration;stop();}const before=emitted;emitted=time;emit(before,time);draw();schedule();}
function start(){if(mode!=="normal"){mode="normal";modeSelect.value=mode;}if(time>=duration)time=0;emitted=time>0?time:-1;playing=true;previous=0;toggle.textContent="Pause";draw();schedule();}
modeSelect.addEventListener("change",()=>{stop();mode=modeSelect.value;if(mode==="normal"){time=0;start();}else{time=duration;draw();}});
seek.addEventListener("input",()=>{time=Number(seek.value);emitted=time;previous=0;draw();});
toggle.addEventListener("click",()=>{if(playing)stop();else start();});
draw();schedule();})();`;
  return `<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Stickman animation</title>
<script>(()=>{const param=new URLSearchParams(window.location.search).get("scoutTheme");const theme=param||(window.matchMedia("(prefers-color-scheme: dark)").matches?"dark":"light");document.documentElement.setAttribute("data-theme",theme);})();</script>
<style>${HTML_SHELL_STYLE}</style>
<main><nav>${controls}</nav><div id="stage">${svg}</div></main><script id="stickman-player">${script}</script></html>`;
}

export const renderHtmlPreview = renderHtml;
export { HTML_SHELL_STYLE };
