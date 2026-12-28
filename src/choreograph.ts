import {
  CONTRACT_VERSION,
  CONTRACT_VERSION_V2,
  type ActionName,
  type ActorAccessory,
  type AddonConfig,
  type AddonSocket,
  type AddonType,
  type AnimationAction,
  type AnimationSpecV2,
  type CalloutIcon,
  type CalloutKind,
  type CalloutSpec,
  type CalloutTone,
  type CameraEase,
  type CameraFraming,
  type CameraKeyframe,
  type CameraSpec,
  type ChoreographAddonInput,
  type ChoreographActorInput,
  type ChoreographResult,
  type ChoreographTheme,
  type CompileResult,
  type CompiledActorSpec,
  type CompiledAnimation,
  type CustomMotionClipSpec,
  type CustomMotionDraftSpec,
  type Diagnostic,
  type GazeTarget,
  type HandoffSpec,
  type LivingMotionOption,
  type LookAtSpec,
  type MotionAccentsOption,
  type MotionLayerSpec,
  type PlaybackMode,
  type Point2D,
  type PropSpec,
  type ResolvedActorAction,
  type SampledActorFrame,
  type SampledAddon,
  type SampledFrame,
  type Segment,
  type StageAnchorName,
  type StagePropSpec,
  type TransitionMode,
  type ValidationResult
} from "./contract.js";
import {
  validateLivingMotionOption,
  validateLookAtSpec,
  validateMotionAccentsOption,
  validateMotionLayers,
  validateTransitionMode
} from "./contract-schema.js";
import { sampleCamera } from "./camera.js";
import { MIN_CALLOUT_DURATION_MS, hasSceneCallouts, sampleCallouts } from "./callouts.js";
// Circular with compiler.js; only used inside functions, never at module load.
import { sampleAnimation } from "./compiler.js";
import { V1_ENGINE_ACTIONS, markerEvents } from "./events.js";
import {
  sampleClipMotion,
  type MotionClip,
  type MotionClipFrame,
  type MotionClipLibrary,
  type MotionClipMeta,
  type PoseKey,
  type PoseKeyFrame
} from "./motion-clips.js";
import { RUNTIME_ACTION_NAMES, RUNTIME_MOTION_LIBRARY, getMotionClip, getMotionMeta } from "./motion-library.js";
import { CHAT_MOTION_LIBRARY } from "./chat-motions.js";
import {
  applyProceduralLookAt,
  blendActorFramesMasked,
  blendTransitionFrames,
  computeLayerWeight
} from "./motion-layers.js";
import { exchangeLegs } from "./rig-kinematics.js";
import {
  applyLivingMotionByActor,
  resolveLivingMotionConfig
} from "./secondary-motion.js";
import {
  ADDON_TYPES,
  ASYMMETRIC_FLIP_TYPES,
  PROP_DEFINITIONS,
  addonLifecycleState,
  computeAddonFlightPoint,
  defaultAddonForPropType,
  defaultAddonsForAction,
  sampleActionAddons,
  type AddonPoseSnapshot,
  type AdjacentActionContext
} from "./props.js";

export const STAGE_ANCHOR_NAMES: readonly StageAnchorName[] = Object.freeze([
  "offstage-left",
  "left",
  "center-left",
  "center",
  "center-right",
  "right",
  "offstage-right",
  "board",
  "door-left",
  "door-right",
  "hoop",
  "goal"
]);

export const ACTOR_ACCESSORIES: readonly ActorAccessory[] = Object.freeze([
  "none",
  "tie",
  "hat",
  "glasses",
  "badge"
]);

export const ENTRANCE_EXIT_ACTIONS: readonly string[] = Object.freeze([
  "walk-on",
  "walk-off",
  "walk",
  "run",
  "jog",
  "sneak"
]);

const ACTION_NAME_SET = new Set<string>(RUNTIME_ACTION_NAMES);
const ADDON_TYPE_SET = new Set<string>(ADDON_TYPES);
const ACCESSORY_SET = new Set<string>(ACTOR_ACCESSORIES);
const ENTRANCE_EXIT_SET = new Set<string>(ENTRANCE_EXIT_ACTIONS);
const PURE_LOCOMOTION_SET = new Set<string>(["walk", "run", "jog", "sneak", "walk-backwards", "moonwalk"]);
const ELEVATED_STAGE_ANCHORS = new Set<string>(["board", "hoop", "goal"]);

type Posture = "stand" | "seated" | "kneel" | "floor";
// Posture each built-in action starts and ends in; every other action starts and ends standing.
const ACTION_POSTURE: Readonly<Record<string, readonly [Posture, Posture]>> = {
  "frustrated-pc": ["seated", "seated"], "rage-type": ["seated", "seated"], "seated-idle": ["seated", "seated"],
  "type-at-desk": ["seated", "seated"], "video-call": ["seated", "seated"],
  "sit-down": ["stand", "seated"], "stand-up": ["seated", "stand"],
  "kneel-down": ["stand", "kneel"], "kneel-up": ["kneel", "stand"],
  "lie-down": ["stand", "floor"], "sit-floor": ["stand", "floor"], "get-up": ["floor", "stand"]
};
const RISE_FROM: Readonly<Record<Exclude<Posture, "stand">, string>> = { seated: "stand-up", kneel: "kneel-up", floor: "get-up" };
const startPosture = (action: string): Posture => ACTION_POSTURE[action]?.[0] ?? "stand";
const endPosture = (action: string): Posture => ACTION_POSTURE[action]?.[1] ?? "stand";

// The action to play from this posture, and the moves needed first to get there.
function fitPosture(action: string, posture: Posture): { action: string; before: string[] } {
  const need = startPosture(action);
  if (need === posture) return { action, before: [] };
  if (action === "sit-down" && posture === "seated") return { action: "seated-idle", before: [] };
  const before = posture === "stand" ? [] : [RISE_FROM[posture]];
  // Already on their feet: there is nothing left to rise from.
  if (Object.values(RISE_FROM).includes(action)) return { action: "idle", before };
  if (need === "seated") before.push("sit-down");
  return { action, before };
}
const HOLD_OR_SEATED_FINAL_ACTIONS = new Set<string>([
  "sit-down",
  "type-at-desk",
  "rage-type",
  "seated-idle",
  "video-call",
  "frustrated-pc",
  "lie-down",
  "sit-floor",
  "kneel-down",
  "crouch",
  "hold-pose",
  "static-pose",
  "think",
  "point",
  "present-card"
]);
const GAZE_MODES = new Set<string>(["forward", "down", "up", "target"]);
const DOWN_GAZE_ACTIONS = new Set<string>([
  "type-at-desk",
  "rage-type",
  "open-laptop",
  "video-call",
  "frustrated-pc",
  "tablet-tap",
  "write-notes",
  "check-watch",
  "pick-up",
  "put-down",
  "sit-floor",
  "sad-slump",
  "inspect-magnifier"
]);
const UP_GAZE_ACTIONS = new Set<string>([
  "idea",
  "basketball-shot",
  "climb-ladder",
  "hang-swing",
  "climb-ledge",
  "cheer"
]);
const TARGET_GAZE_ACTIONS = new Set<string>([
  "point",
  "write-board",
  "present",
  "present-card",
  "tap-element"
]);
const AIM_ADDON_PRIORITY = new Set<string>([
  "board",
  "card",
  "target",
  "window",
  "cursor",
  "sign",
  "hoop",
  "laptop",
  "tablet",
  "desk",
  "notebook",
  "magnifier",
  "watch"
]);
const HEX_COLOR = /^#[0-9a-fA-F]{6}$/;

const DEFAULT_CANVAS = Object.freeze({ width: 800, height: 450, fps: 30 });
const DEFAULT_ACTOR_COLOR = "#202124";

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function finiteNumber(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value);
}

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

function clamp01(value: number): number {
  return clamp(value, 0, 1);
}

function hasOnlyKeys(value: Record<string, unknown>, keys: readonly string[], path: string, errors: Diagnostic[]): void {
  for (const key of Object.keys(value)) {
    if (!keys.includes(key)) {
      errors.push({
        path: `${path}.${key}`,
        code: "unknown_field",
        message: `Unknown field "${key}". Remove it or use a supported v2 choreography field.`
      });
    }
  }
}

export function normalizeActionName(raw: string): string {
  const trimmed = raw.trim();
  const atIndex = trimmed.indexOf("@");
  if (atIndex <= 0) return trimmed;
  const base = trimmed.slice(0, atIndex);
  const version = trimmed.slice(atIndex + 1);
  if (/^\d+\.\d+\.\d+$/.test(version)) return base;
  return trimmed;
}

function closestActions(value: string): string[] {
  const needle = normalizeActionName(value).toLowerCase();
  const distance = (a: string, b: string): number => {
    const rows = Array.from({ length: a.length + 1 }, (_, i) => [i, ...Array<number>(b.length).fill(0)]);
    for (let j = 1; j <= b.length; j++) rows[0]![j] = j;
    for (let i = 1; i <= a.length; i++) {
      for (let j = 1; j <= b.length; j++) {
        rows[i]![j] = Math.min(
          rows[i - 1]![j]! + 1,
          rows[i]![j - 1]! + 1,
          rows[i - 1]![j - 1]! + (a[i - 1] === b[j - 1] ? 0 : 1)
        );
      }
    }
    return rows[a.length]![b.length]!;
  };
  return [...ACTION_NAME_SET]
    .map((id) => ({ id, score: distance(needle, id.toLowerCase()) }))
    .sort((a, b) => a.score - b.score || a.id.localeCompare(b.id))
    .slice(0, 3)
    .map((item) => item.id);
}

export function resolveStageAnchors(
  canvas: { width?: number; height?: number } = {},
  groundY?: number,
  customAnchors?: Record<string, Point2D | { x: number; y?: number }>
): Record<string, Point2D> {
  const width = finiteNumber(canvas.width) ? canvas.width : DEFAULT_CANVAS.width;
  const height = finiteNumber(canvas.height) ? canvas.height : DEFAULT_CANVAS.height;
  const floorY = finiteNumber(groundY) ? groundY : Math.round(height * 0.82);

  const anchors: Record<string, Point2D> = {
    "offstage-left": { x: -48, y: floorY },
    left: { x: Math.round(width * 0.18), y: floorY },
    "center-left": { x: Math.round(width * 0.35), y: floorY },
    center: { x: Math.round(width * 0.5), y: floorY },
    "center-right": { x: Math.round(width * 0.65), y: floorY },
    right: { x: Math.round(width * 0.82), y: floorY },
    "offstage-right": { x: width + 48, y: floorY },
    board: { x: Math.round(width * 0.62), y: Math.max(24, Math.round(floorY - height * 0.28)) },
    "door-left": { x: Math.round(width * 0.08), y: floorY },
    "door-right": { x: Math.round(width * 0.92), y: floorY },
    hoop: { x: Math.round(width * 0.84), y: Math.max(24, Math.round(floorY - height * 0.38)) },
    goal: { x: Math.round(width * 0.86), y: Math.max(24, Math.round(floorY - height * 0.14)) }
  };

  if (customAnchors && isRecord(customAnchors)) {
    for (const [name, raw] of Object.entries(customAnchors)) {
      if (isRecord(raw) && finiteNumber(raw.x)) {
        anchors[name] = {
          x: raw.x,
          y: finiteNumber(raw.y) ? raw.y : floorY
        };
      }
    }
  }

  return anchors;
}

function actorRigBaseScale(
  canvasWidth: number,
  actorGroundY: number,
  actions: readonly { action: string }[]
): number {
  const headroom = actions.some((a) => a.action === "stairs-up" || a.action === "stairs-down")
    ? 208
    : actions.some((a) => a.action === "jump" || a.action === "long-jump" || a.action === "basketball-shot" || a.action === "climb-ladder")
      ? 192
      : 174;
  return Math.min(1, canvasWidth / 180, (actorGroundY - 4) / headroom);
}

const DEFAULT_RIG: MotionClip["rig"] = Object.freeze({
  units: "normalized-height-100",
  height: 100,
  thigh: 22.5,
  shin: 22.5,
  foot: 7,
  torso: 30,
  neck: 4,
  headRadius: 11,
  upperArm: 17,
  forearm: 16
});

function getClipFromLibrary(library: MotionClipLibrary, actionName: string): MotionClip | undefined {
  return library.clips[actionName] ?? getMotionClip(actionName);
}

function getMetaFromLibrary(library: MotionClipLibrary, actionName: string): MotionClipMeta | undefined {
  return library.clips[actionName]?.meta ?? getMotionMeta(actionName);
}

function compileCustomMotionClip(
  keyName: string,
  raw: unknown,
  path: string,
  diagnostics: Diagnostic[]
): MotionClip | undefined {
  if (!isRecord(raw)) {
    diagnostics.push({ path, code: "invalid_type", message: `Custom motion "${keyName}" must be an object.` });
    return undefined;
  }

  const neutralTemplate = RUNTIME_MOTION_LIBRARY.clips.idle!.frames[0]!;

  if (Array.isArray(raw.frames)) {
    if (raw.frames.length < 2) {
      diagnostics.push({
        path: `${path}.frames`,
        code: "out_of_range",
        message: `Custom motion "${keyName}" frames array must contain at least 2 frames.`
      });
      return undefined;
    }
    const fps = raw.fps !== undefined ? (finiteNumber(raw.fps) && raw.fps > 0 && raw.fps <= 120 ? raw.fps : NaN) : 30;
    if (!Number.isFinite(fps)) {
      diagnostics.push({ path: `${path}.fps`, code: "out_of_range", message: "Custom motion fps must be between 0 and 120." });
      return undefined;
    }
    const loop = Boolean(raw.loop);
    const clip: MotionClip = {
      name: typeof raw.name === "string" && raw.name.trim() ? raw.name.trim() : keyName,
      fps,
      loop,
      frames: raw.frames as MotionClipFrame[],
      strideLength: finiteNumber(raw.strideLength) ? raw.strideLength : 0,
      markers: isRecord(raw.markers) ? (raw.markers as Record<string, number>) : {},
      rig: isRecord(raw.rig) ? (raw.rig as MotionClip["rig"]) : { ...DEFAULT_RIG },
      ...(Array.isArray(raw.poseKeys) ? { poseKeys: raw.poseKeys as PoseKeyFrame[] } : {}),
      ...(isRecord(raw.meta)
        ? { meta: raw.meta as unknown as MotionClipMeta }
        : typeof raw.prop === "string"
          ? {
              meta: {
                id: keyName,
                label: typeof raw.label === "string" ? raw.label : keyName,
                summary: "Custom authored motion",
                kind: loop ? "loop" : "oneshot",
                travel: raw.travel === "travel" ? "travel" : "in-place",
                facingChange: raw.facingChange === 90 || raw.facingChange === 180 ? raw.facingChange : 0,
                contacts: ["lFoot", "rFoot"],
                markers: isRecord(raw.markers) ? (raw.markers as Record<string, number>) : {},
                aim: raw.aim === "hand" || raw.aim === "head" ? raw.aim : null,
                prop: raw.prop,
                mirrorable: true,
                tags: [],
                durationS: Number((raw.frames.length / fps).toFixed(3)),
                quality: null,
                source: { authored: "custom" },
                license: "custom"
              }
            }
          : {})
    };
    return clip;
  }

  // Draft key-pose spec (as emitted by stickman_author_motion)
  const startLen = diagnostics.length;
  if (!finiteNumber(raw.frames) || !Number.isInteger(raw.frames) || raw.frames < 2 || raw.frames > 1800) {
    diagnostics.push({
      path: `${path}.frames`,
      code: "out_of_range",
      message: `Custom motion "${keyName}" frames must be an integer from 2 to 1800 (or an array of clip frames).`
    });
  }
  const fpsVal = raw.fps === undefined ? 30 : raw.fps;
  if (!finiteNumber(fpsVal) || fpsVal <= 0 || fpsVal > 120) {
    diagnostics.push({
      path: `${path}.fps`,
      code: "out_of_range",
      message: "Custom motion fps must be a finite number > 0 and <= 120."
    });
  }
  if (raw.loop !== undefined && typeof raw.loop !== "boolean") {
    diagnostics.push({ path: `${path}.loop`, code: "invalid_type", message: "Custom motion loop must be a boolean." });
  }
  if (raw.kind !== undefined && raw.kind !== "oneshot" && raw.kind !== "loop" && raw.kind !== "hold") {
    diagnostics.push({ path: `${path}.kind`, code: "invalid_enum", message: 'Custom motion kind must be "oneshot", "loop", or "hold".' });
  }
  if (raw.travel !== undefined && raw.travel !== "in-place" && raw.travel !== "travel") {
    diagnostics.push({ path: `${path}.travel`, code: "invalid_enum", message: 'Custom motion travel must be "in-place" or "travel".' });
  }
  if (raw.prop !== undefined && raw.prop !== null && typeof raw.prop !== "string") {
    diagnostics.push({ path: `${path}.prop`, code: "invalid_type", message: "Custom motion prop must be a string or null." });
  }
  if (!Array.isArray(raw.poseKeys) || raw.poseKeys.length < 1) {
    diagnostics.push({
      path: `${path}.poseKeys`,
      code: "required_array",
      message: `Custom motion "${keyName}" requires a non-empty poseKeys array.`
    });
  } else {
    for (let kIdx = 0; kIdx < raw.poseKeys.length; kIdx++) {
      const kf = raw.poseKeys[kIdx];
      const kfPath = `${path}.poseKeys[${kIdx}]`;
      if (!isRecord(kf) || !finiteNumber(kf.frame) || !isRecord(kf.pose)) {
        diagnostics.push({
          path: kfPath,
          code: "invalid_type",
          message: "Each poseKey must provide numeric frame and a pose object."
        });
        continue;
      }
      const p = kf.pose;
      if (!isRecord(p.rLeg) || !isRecord(p.lLeg) || !isRecord(p.rArm) || !isRecord(p.lArm)) {
        diagnostics.push({
          path: `${kfPath}.pose`,
          code: "invalid_type",
          message: "Each poseKey.pose must define rLeg, lLeg, rArm, and lArm objects."
        });
      }
    }
  }

  if (diagnostics.length > startLen) return undefined;

  const draft = raw as unknown as CustomMotionDraftSpec;
  const n = Math.max(2, Math.round(draft.frames));
  const fps = finiteNumber(draft.fps) ? draft.fps : 30;
  const loop = draft.loop ?? draft.kind === "loop";
  const sortedKeys = [...draft.poseKeys].sort((a, b) => a.frame - b.frame);
  const baseFrame: MotionClipFrame = {
    root: { x: 0, y: neutralTemplate.root.y },
    angles: neutralTemplate.angles,
    contacts: { l: true, r: true }
  };
  const markers: Record<string, number> = {};
  if (isRecord(draft.markers)) {
    for (const [mk, mv] of Object.entries(draft.markers)) {
      if (finiteNumber(mv)) markers[mk] = mv;
    }
  }
  const propName = typeof draft.prop === "string" && draft.prop.trim() ? draft.prop.trim() : null;
  const kind = draft.kind ?? (loop ? "loop" : "oneshot");
  const travel = draft.travel ?? "in-place";
  const facingChange = draft.facingChange === 90 || draft.facingChange === 180 ? draft.facingChange : 0;

  return {
    name: keyName,
    fps,
    loop: Boolean(loop),
    frames: Array.from({ length: n }, () => baseFrame),
    strideLength: finiteNumber(draft.strideLength) ? draft.strideLength : 0,
    markers,
    poseKeys: sortedKeys,
    rig: { ...DEFAULT_RIG },
    meta: {
      id: keyName,
      label: typeof draft.label === "string" && draft.label.trim() ? draft.label.trim() : keyName,
      summary: typeof draft.notes === "string" ? draft.notes : "Custom authored motion",
      kind,
      travel,
      facingChange,
      contacts: ["lFoot", "rFoot"],
      markers,
      aim: draft.aim === "hand" || draft.aim === "head" ? draft.aim : null,
      prop: propName,
      mirrorable: true,
      tags: Array.isArray(draft.tags) ? draft.tags.filter((t): t is string => typeof t === "string") : [],
      durationS: Number((n / fps).toFixed(3)),
      quality: null,
      source: { authored: "custom" },
      license: "custom"
    }
  };
}

function buildEffectiveMotionLibrary(
  customMotions: Record<string, CustomMotionClipSpec> | undefined
): MotionClipLibrary {
  if (!customMotions || Object.keys(customMotions).length === 0) {
    return CHAT_MOTION_LIBRARY;
  }
  const noop: Diagnostic[] = [];
  const customClips: Record<string, MotionClip> = {};
  for (const [key, raw] of Object.entries(customMotions)) {
    const compiled = compileCustomMotionClip(key, raw, `$.customMotions.${key}`, noop);
    if (compiled) customClips[key] = compiled;
  }
  if (Object.keys(customClips).length === 0) return CHAT_MOTION_LIBRARY;
  return {
    ...CHAT_MOTION_LIBRARY,
    clips: {
      ...CHAT_MOTION_LIBRARY.clips,
      ...customClips
    }
  };
}

function measureClipElevationEndpoints(clip: MotionClip | undefined): { startLift: number; endLift: number } {
  if (!clip?.poseKeys?.length) return { startLift: 0, endLift: 0 };
  const poseFootLift = (p: PoseKey): number => {
    if (p.lFoot && p.rFoot) return Math.min(p.lFoot.y, p.rFoot.y);
    if (p.lPlant !== undefined || p.rPlant !== undefined) return Math.min(p.lPlant ?? 0, p.rPlant ?? 0);
    return 0;
  };
  const first = clip.poseKeys[0]!.pose;
  const last = clip.poseKeys[clip.poseKeys.length - 1]!.pose;
  const rawStart = poseFootLift(first);
  const rawEnd = poseFootLift(last);
  const isHanging = clip.name === "hang-swing" || clip.meta?.prop === "bar";
  const startLift = !isHanging && rawStart > 6 ? rawStart : 0;
  const endLift =
    !isHanging && rawEnd > 6 && (!last.lFoot || !last.rFoot || Math.abs(last.lFoot.y - last.rFoot.y) <= 2)
      ? rawEnd
      : 0;
  return { startLift, endLift };
}

function clipDefaultPropFallbackAddons(
  actionName: string,
  library: MotionClipLibrary
): AddonConfig[] | undefined {
  if (defaultAddonsForAction(actionName).length > 0) return undefined;
  const propName = getMetaFromLibrary(library, actionName)?.prop;
  if (!propName || !ADDON_TYPE_SET.has(propName)) return undefined;
  return [defaultAddonForPropType(propName as AddonType)];
}

function isTravelActionName(actionName: string, library: MotionClipLibrary = RUNTIME_MOTION_LIBRARY): boolean {
  const meta = getMetaFromLibrary(library, actionName);
  return actionName === "walk" || actionName === "run" || (meta?.travel === "travel" && actionName !== "push");
}

// Stretched over a longer way, these are just a walk or run (and "jog" is always a run).
const GAIT_ALIASES: Readonly<Record<string, string>> = {
  "walk-start": "walk", "walk-stop": "walk", "walk-on": "walk", "walk-off": "walk", "run-start": "run", jog: "run"
};
// Stretched, these keep their upper body and walk underneath it, so the load goes all the way.
const CARRY_ACTIONS: ReadonlySet<string> = new Set(["drag-object", "pull", "push-walk"]);
// Fixed choreographies: the actor walks up first, then plays them over their own distance.
const APPROACH_ACTIONS: ReadonlySet<string> = new Set([
  "climb-down", "climb-ladder", "climb-ledge", "crawl", "enter-door", "exit-door", "hop", "hurdle",
  "lift-carry", "long-jump", "sidestep", "stairs-down", "stairs-up", "step-up", "trip", "vault", "walk-turn"
]);
// These move backwards, so the actor faces away from where they are going.
const BACKWARD_ACTIONS: ReadonlySet<string> = new Set(["climb-down", "moonwalk", "pull", "walk-backwards"]);

function travelDirection(actionName: string, startX: number, endX: number): -1 | 1 {
  const heading = Math.sign(endX - startX) as -1 | 1;
  return BACKWARD_ACTIONS.has(actionName) ? (-heading as -1 | 1) : heading;
}

// Whether a destination lies further than the clip travels on its own.
function isStretched(clip: MotionClip | undefined, distance: number, scale: number): boolean {
  const keys = clip?.poseKeys;
  if (!keys?.length) return false;
  const x = (pose: PoseKey): number => clamp(pose.facing ?? 1, -1, 1) * (pose.dx ?? 0);
  return distance > Math.abs(x(keys[keys.length - 1]!.pose) - x(keys[0]!.pose)) * scale + 8;
}

function clipTravelDistance(clip: MotionClip, scale: number): number {
  const keys = clip.poseKeys!;
  const x = (pose: PoseKey): number => clamp(pose.facing ?? 1, -1, 1) * (pose.dx ?? 0);
  return Math.abs(x(keys[keys.length - 1]!.pose) - x(keys[0]!.pose)) * scale;
}

// Fits a travelling pose loop to the distance: whole cycles, with the stride stretched to match
// so planted feet hold. Returns the clip and the duration that plays exactly those cycles.
function fitStride(clip: MotionClip, distance: number, scale: number): { clip: MotionClip; durationMs: number } {
  const stride = Math.abs(clip.strideLength) * scale;
  const cycles = Math.max(1, Math.round(distance / stride));
  const k = distance / (cycles * stride);
  const stretch = <T extends { x: number } | undefined>(point: T): T => (point ? { ...point, x: point.x * k } : point);
  const poseKeys = clip.poseKeys!.map(({ pose, ...key }) => ({
    ...key,
    pose: {
      ...pose,
      dx: (pose.dx ?? 0) * k,
      ...(pose.lFoot ? { lFoot: stretch(pose.lFoot) } : {}),
      ...(pose.rFoot ? { rFoot: stretch(pose.rFoot) } : {}),
      ...(pose.lHand ? { lHand: stretch(pose.lHand) } : {}),
      ...(pose.rHand ? { rHand: stretch(pose.rHand) } : {})
    }
  }));
  return {
    clip: { ...clip, poseKeys, strideLength: clip.strideLength * k },
    durationMs: (cycles * clip.frames.length * 1000) / clip.fps
  };
}

function clipPoseDxSpan(actionName: string, library: MotionClipLibrary = RUNTIME_MOTION_LIBRARY): number {
  const clip = getClipFromLibrary(library, actionName);
  if (!clip?.poseKeys || clip.poseKeys.length < 2) return 0;
  const first = clip.poseKeys[0]!.pose;
  const last = clip.poseKeys[clip.poseKeys.length - 1]!.pose;
  const f0 = clamp(first.facing ?? 1, -1, 1);
  const f1 = clamp(last.facing ?? 1, -1, 1);
  const x0 = f0 * (first.dx ?? 0);
  const x1 = f1 * (last.dx ?? 0);
  const net = x1 - x0;
  if (clip.meta?.facingChange === 180 || f0 * f1 < 0) {
    return Math.max(16, net);
  }
  return net;
}

function computeNaturalDurationMs(
  actionName: string,
  distance: number,
  effectiveScale: number,
  speed: number,
  library: MotionClipLibrary = RUNTIME_MOTION_LIBRARY
): number {
  const clip = getClipFromLibrary(library, actionName);
  const clipFrames = clip?.frames.length ?? 60;
  const clipFps = clip?.fps ?? 30;
  const rawClipDuration = Math.round((clipFrames / clipFps) * 1000 / speed);

  if (actionName === "hold-pose" || actionName === "static-pose") {
    return Math.max(300, Math.round(1000 / speed));
  }

  if (PURE_LOCOMOTION_SET.has(actionName)) {
    const basePxPerSec =
      actionName === "run"
        ? 220
        : actionName === "jog"
          ? 165
          : actionName === "moonwalk"
            ? 60
            : actionName === "sneak" || actionName === "walk-backwards"
              ? 75
              : 115;
    const effectiveSpeedPxPerSec = Math.max(20, basePxPerSec * Math.max(0.25, effectiveScale) * speed);
    const fromDistance = distance > 1 ? Math.round((distance / effectiveSpeedPxPerSec) * 1000) : rawClipDuration;
    return clamp(Math.max(400, rawClipDuration, fromDistance), 300, 120000);
  }

  return clamp(Math.max(300, rawClipDuration), 300, 120000);
}

function synthesizeForwardAimTarget(
  actionName: string,
  rootX: number,
  facing: -1 | 1,
  actorGroundY: number,
  effectiveScale: number,
  canvas: { width: number; height: number },
  library: MotionClipLibrary = RUNTIME_MOTION_LIBRARY
): Point2D {
  const meta = getMetaFromLibrary(library, actionName);
  const forwardOffset = Math.max(36, Math.round(120 * effectiveScale));
  let x = rootX + facing * forwardOffset;
  if (facing > 0) {
    x = rootX <= canvas.width - 12 ? clamp(x, Math.min(canvas.width - 8, rootX + 16), canvas.width - 8) : canvas.width - 4;
  } else {
    x = rootX >= 12 ? clamp(x, 8, Math.max(8, rootX - 16)) : 4;
  }
  const verticalLift = meta?.aim === "head" ? 108 * effectiveScale : 96 * effectiveScale;
  const y = clamp(Math.round(actorGroundY - verticalLift), 16, canvas.height - 16);
  return { x, y };
}

function computeCueOffsetMs(
  actionName: string,
  durationMs: number,
  speed: number,
  emitCueAt: string | undefined,
  path: string,
  diagnostics: Diagnostic[],
  library: MotionClipLibrary = RUNTIME_MOTION_LIBRARY
): number {
  const cueAt = emitCueAt ?? "end";
  if (cueAt === "start") return 0;
  if (cueAt === "end") return durationMs;

  const clip = getClipFromLibrary(library, actionName);
  const markers = clip?.markers ?? clip?.meta?.markers;
  if (!clip || !markers || !Object.hasOwn(markers, cueAt)) {
    const supported = markers ? Object.keys(markers).join(", ") : "none";
    diagnostics.push({
      path: `${path}.emitCueAt`,
      code: "invalid_cue_marker",
      message: `Action "${actionName}" does not define marker "${cueAt}". Use "start", "end", or a clip marker (${supported}).`
    });
    return durationMs;
  }

  const frame = markers[cueAt]!;
  const n = clip.frames.length;
  if (n < 2) return durationMs;
  let progress = 1;
  if (clip.loop && clip.meta?.kind !== "hold") {
    const cycles = clip.poseKeys?.length
      ? Math.max(1, Math.round((durationMs * speed) / ((n / clip.fps) * 1000)))
      : speed;
    progress = clamp01(frame / (cycles * n));
  } else {
    progress = clamp01(frame / ((n - 1) * speed));
  }
  return Math.round(progress * durationMs);
}

const ADDON_SOCKET_VALUES = ["rHand", "lHand", "bothHands", "aboveHead", "eyes", "wrist", "rFoot", "lFoot", "stage"] as const;
const ADDON_LAYER_VALUES = ["back", "front"] as const;
const ADDON_HINGE_VALUES = ["left", "right"] as const;
const ADDON_ENTER_VALUES = ["pop", "fade", "slide", "instant"] as const;
const ADDON_SLIDE_VALUES = ["left", "right", "top", "bottom"] as const;
const ADDON_EXIT_VALUES = ["shrink", "fade", "tip", "persist", "instant"] as const;

const ADDON_SOCKET_SET = new Set<string>(ADDON_SOCKET_VALUES);
const ADDON_LAYER_SET = new Set<string>(ADDON_LAYER_VALUES);
const ADDON_HINGE_SET = new Set<string>(ADDON_HINGE_VALUES);
const ADDON_ENTER_SET = new Set<string>(ADDON_ENTER_VALUES);
const ADDON_SLIDE_SET = new Set<string>(ADDON_SLIDE_VALUES);
const ADDON_EXIT_SET = new Set<string>(ADDON_EXIT_VALUES);

const ADDON_CONFIG_KEYS = [
  "id",
  "type",
  "actorId",
  "socket",
  "layer",
  "x",
  "y",
  "dx",
  "dy",
  "width",
  "height",
  "rotation",
  "scale",
  "opacity",
  "color",
  "secondaryColor",
  "text",
  "hinge",
  "doubleSided",
  "topLandingWidth",
  "open",
  "ink",
  "netBulge",
  "enter",
  "enterAt",
  "enterDuration",
  "slideFrom",
  "exit",
  "exitAt",
  "exitDuration",
  "persist",
  "attachWindow",
  "flight",
  "impact",
  "keyframes"
] as const;

function validateAddonPoint2D(value: unknown, pointPath: string, diagnostics: Diagnostic[]): void {
  if (!isRecord(value)) {
    diagnostics.push({
      path: pointPath,
      code: "invalid_type",
      message: "Point must be an object with finite numeric x and y."
    });
    return;
  }
  hasOnlyKeys(value, ["x", "y"], pointPath, diagnostics);
  if (!finiteNumber(value.x)) {
    diagnostics.push({ path: `${pointPath}.x`, code: "invalid_number", message: "x must be a finite number." });
  }
  if (!finiteNumber(value.y)) {
    diagnostics.push({ path: `${pointPath}.y`, code: "invalid_number", message: "y must be a finite number." });
  }
}

function validateAddonConfigFields(item: Record<string, unknown>, itemPath: string, diagnostics: Diagnostic[]): boolean {
  const startLen = diagnostics.length;
  hasOnlyKeys(item, ADDON_CONFIG_KEYS, itemPath, diagnostics);

  for (const strKey of ["id", "actorId"] as const) {
    const val = item[strKey];
    if (val !== undefined && (typeof val !== "string" || !val.trim())) {
      diagnostics.push({
        path: `${itemPath}.${strKey}`,
        code: "invalid_type",
        message: `${strKey} must be a non-empty string.`
      });
    }
  }

  for (const strKey of ["color", "secondaryColor"] as const) {
    const val = item[strKey];
    if (val !== undefined && (typeof val !== "string" || !val.trim())) {
      diagnostics.push({
        path: `${itemPath}.${strKey}`,
        code: "invalid_type",
        message: `${strKey} must be a non-empty color string.`
      });
    }
  }

  if (item.text !== undefined && typeof item.text !== "string") {
    diagnostics.push({
      path: `${itemPath}.text`,
      code: "invalid_type",
      message: "addon.text must be a string."
    });
  }

  if (item.socket !== undefined && (typeof item.socket !== "string" || !ADDON_SOCKET_SET.has(item.socket))) {
    diagnostics.push({
      path: `${itemPath}.socket`,
      code: "invalid_enum",
      message: `addon.socket must be one of: ${ADDON_SOCKET_VALUES.join(", ")}.`
    });
  }

  if (item.layer !== undefined && (typeof item.layer !== "string" || !ADDON_LAYER_SET.has(item.layer))) {
    diagnostics.push({
      path: `${itemPath}.layer`,
      code: "invalid_enum",
      message: `addon.layer must be one of: ${ADDON_LAYER_VALUES.join(", ")}.`
    });
  }

  if (item.hinge !== undefined && (typeof item.hinge !== "string" || !ADDON_HINGE_SET.has(item.hinge))) {
    diagnostics.push({
      path: `${itemPath}.hinge`,
      code: "invalid_enum",
      message: `addon.hinge must be one of: ${ADDON_HINGE_VALUES.join(", ")}.`
    });
  }

  if (item.enter !== undefined && (typeof item.enter !== "string" || !ADDON_ENTER_SET.has(item.enter))) {
    diagnostics.push({
      path: `${itemPath}.enter`,
      code: "invalid_enum",
      message: `addon.enter must be one of: ${ADDON_ENTER_VALUES.join(", ")}.`
    });
  }

  if (item.slideFrom !== undefined && (typeof item.slideFrom !== "string" || !ADDON_SLIDE_SET.has(item.slideFrom))) {
    diagnostics.push({
      path: `${itemPath}.slideFrom`,
      code: "invalid_enum",
      message: `addon.slideFrom must be one of: ${ADDON_SLIDE_VALUES.join(", ")}.`
    });
  }

  if (item.exit !== undefined && (typeof item.exit !== "string" || !ADDON_EXIT_SET.has(item.exit))) {
    diagnostics.push({
      path: `${itemPath}.exit`,
      code: "invalid_enum",
      message: `addon.exit must be one of: ${ADDON_EXIT_VALUES.join(", ")}.`
    });
  }

  if (item.persist !== undefined && typeof item.persist !== "boolean") {
    diagnostics.push({
      path: `${itemPath}.persist`,
      code: "invalid_type",
      message: "addon.persist must be a boolean."
    });
  }

  if (item.doubleSided !== undefined && typeof item.doubleSided !== "boolean") {
    diagnostics.push({
      path: `${itemPath}.doubleSided`,
      code: "invalid_type",
      message: "addon.doubleSided must be a boolean."
    });
  }

  for (const numKey of ["x", "y", "dx", "dy", "rotation"] as const) {
    const val = item[numKey];
    if (val !== undefined && !finiteNumber(val)) {
      diagnostics.push({
        path: `${itemPath}.${numKey}`,
        code: "invalid_number",
        message: `addon.${numKey} must be a finite number.`
      });
    }
  }

  for (const posKey of ["width", "height", "scale", "topLandingWidth"] as const) {
    const val = item[posKey];
    if (val !== undefined) {
      if (!finiteNumber(val)) {
        diagnostics.push({
          path: `${itemPath}.${posKey}`,
          code: "invalid_number",
          message: `addon.${posKey} must be a finite positive number.`
        });
      } else if (val <= 0) {
        diagnostics.push({
          path: `${itemPath}.${posKey}`,
          code: "out_of_range",
          message: `addon.${posKey} must be greater than 0.`
        });
      }
    }
  }

  for (const unitKey of ["opacity", "open", "ink", "enterAt", "enterDuration", "exitAt", "exitDuration"] as const) {
    const val = item[unitKey];
    if (val !== undefined) {
      if (!finiteNumber(val)) {
        diagnostics.push({
          path: `${itemPath}.${unitKey}`,
          code: "invalid_number",
          message: `addon.${unitKey} must be a finite number from 0 to 1.`
        });
      } else if (val < 0 || val > 1) {
        diagnostics.push({
          path: `${itemPath}.${unitKey}`,
          code: "out_of_range",
          message: `addon.${unitKey} must be between 0 and 1.`
        });
      }
    }
  }

  if (item.netBulge !== undefined) {
    if (!finiteNumber(item.netBulge)) {
      diagnostics.push({
        path: `${itemPath}.netBulge`,
        code: "invalid_number",
        message: "addon.netBulge must be a finite non-negative number."
      });
    } else if (item.netBulge < 0) {
      diagnostics.push({
        path: `${itemPath}.netBulge`,
        code: "out_of_range",
        message: "addon.netBulge must be >= 0."
      });
    }
  }

  if (item.attachWindow !== undefined) {
    const awPath = `${itemPath}.attachWindow`;
    if (!isRecord(item.attachWindow)) {
      diagnostics.push({ path: awPath, code: "invalid_type", message: "addon.attachWindow must be an object." });
    } else {
      hasOnlyKeys(item.attachWindow, ["from", "until", "pinOnRelease", "pinnedPoint"], awPath, diagnostics);
      for (const k of ["from", "until"] as const) {
        const v = item.attachWindow[k];
        if (v !== undefined) {
          if (!finiteNumber(v)) {
            diagnostics.push({ path: `${awPath}.${k}`, code: "invalid_number", message: `${k} must be a finite number from 0 to 1.` });
          } else if (v < 0 || v > 1) {
            diagnostics.push({ path: `${awPath}.${k}`, code: "out_of_range", message: `${k} must be between 0 and 1.` });
          }
        }
      }
      if (item.attachWindow.pinOnRelease !== undefined && typeof item.attachWindow.pinOnRelease !== "boolean") {
        diagnostics.push({ path: `${awPath}.pinOnRelease`, code: "invalid_type", message: "pinOnRelease must be a boolean." });
      }
      if (item.attachWindow.pinnedPoint !== undefined) {
        validateAddonPoint2D(item.attachWindow.pinnedPoint, `${awPath}.pinnedPoint`, diagnostics);
      }
    }
  }

  if (item.flight !== undefined) {
    const flPath = `${itemPath}.flight`;
    if (!isRecord(item.flight)) {
      diagnostics.push({ path: flPath, code: "invalid_type", message: "addon.flight must be an object." });
    } else {
      hasOnlyKeys(item.flight, ["from", "to", "target", "apex", "spin", "releaseOffset", "dropToGroundAt"], flPath, diagnostics);
      for (const reqKey of ["from", "to"] as const) {
        const v = item.flight[reqKey];
        if (!finiteNumber(v)) {
          diagnostics.push({ path: `${flPath}.${reqKey}`, code: "invalid_number", message: `flight.${reqKey} is required and must be a finite number from 0 to 1.` });
        } else if (v < 0 || v > 1) {
          diagnostics.push({ path: `${flPath}.${reqKey}`, code: "out_of_range", message: `flight.${reqKey} must be between 0 and 1.` });
        }
      }
      if (item.flight.target !== undefined) {
        if (typeof item.flight.target === "string") {
          if (!item.flight.target.trim()) {
            diagnostics.push({ path: `${flPath}.target`, code: "invalid_type", message: "flight.target string must be non-empty." });
          }
        } else if (isRecord(item.flight.target)) {
          validateAddonPoint2D(item.flight.target, `${flPath}.target`, diagnostics);
        } else {
          diagnostics.push({ path: `${flPath}.target`, code: "invalid_type", message: "flight.target must be a target id string or { x, y } point." });
        }
      }
      for (const k of ["apex", "spin"] as const) {
        if (item.flight[k] !== undefined && !finiteNumber(item.flight[k])) {
          diagnostics.push({ path: `${flPath}.${k}`, code: "invalid_number", message: `flight.${k} must be a finite number.` });
        }
      }
      if (item.flight.releaseOffset !== undefined) {
        validateAddonPoint2D(item.flight.releaseOffset, `${flPath}.releaseOffset`, diagnostics);
      }
      if (item.flight.dropToGroundAt !== undefined) {
        if (!finiteNumber(item.flight.dropToGroundAt)) {
          diagnostics.push({ path: `${flPath}.dropToGroundAt`, code: "invalid_number", message: "flight.dropToGroundAt must be a finite number from 0 to 1." });
        } else if (item.flight.dropToGroundAt < 0 || item.flight.dropToGroundAt > 1) {
          diagnostics.push({ path: `${flPath}.dropToGroundAt`, code: "out_of_range", message: "flight.dropToGroundAt must be between 0 and 1." });
        }
      }
    }
  }

  if (item.impact !== undefined) {
    const imPath = `${itemPath}.impact`;
    if (!isRecord(item.impact)) {
      diagnostics.push({ path: imPath, code: "invalid_type", message: "addon.impact must be an object." });
    } else {
      hasOnlyKeys(item.impact, ["at", "duration", "peakBulge"], imPath, diagnostics);
      if (!finiteNumber(item.impact.at)) {
        diagnostics.push({ path: `${imPath}.at`, code: "invalid_number", message: "impact.at is required and must be a finite number from 0 to 1." });
      } else if (item.impact.at < 0 || item.impact.at > 1) {
        diagnostics.push({ path: `${imPath}.at`, code: "out_of_range", message: "impact.at must be between 0 and 1." });
      }
      if (item.impact.duration !== undefined) {
        if (!finiteNumber(item.impact.duration)) {
          diagnostics.push({ path: `${imPath}.duration`, code: "invalid_number", message: "impact.duration must be a finite number from 0 to 1." });
        } else if (item.impact.duration < 0 || item.impact.duration > 1) {
          diagnostics.push({ path: `${imPath}.duration`, code: "out_of_range", message: "impact.duration must be between 0 and 1." });
        }
      }
      if (item.impact.peakBulge !== undefined) {
        if (!finiteNumber(item.impact.peakBulge)) {
          diagnostics.push({ path: `${imPath}.peakBulge`, code: "invalid_number", message: "impact.peakBulge must be a finite non-negative number." });
        } else if (item.impact.peakBulge < 0) {
          diagnostics.push({ path: `${imPath}.peakBulge`, code: "out_of_range", message: "impact.peakBulge must be >= 0." });
        }
      }
    }
  }

  if (item.keyframes !== undefined) {
    const kfBasePath = `${itemPath}.keyframes`;
    if (!Array.isArray(item.keyframes)) {
      diagnostics.push({ path: kfBasePath, code: "invalid_type", message: "addon.keyframes must be an array of keyframe objects." });
    } else {
      for (let kIdx = 0; kIdx < item.keyframes.length; kIdx++) {
        const kf = item.keyframes[kIdx];
        const kfPath = `${kfBasePath}[${kIdx}]`;
        if (!isRecord(kf)) {
          diagnostics.push({ path: kfPath, code: "invalid_type", message: "Each addon keyframe must be an object." });
          continue;
        }
        hasOnlyKeys(kf, ["at", "x", "y", "rotation", "scale", "opacity", "open", "ink", "netBulge"], kfPath, diagnostics);
        if (!finiteNumber(kf.at)) {
          diagnostics.push({ path: `${kfPath}.at`, code: "invalid_number", message: "keyframe.at is required and must be a finite number from 0 to 1." });
        } else if (kf.at < 0 || kf.at > 1) {
          diagnostics.push({ path: `${kfPath}.at`, code: "out_of_range", message: "keyframe.at must be between 0 and 1." });
        }
        for (const numK of ["x", "y", "rotation"] as const) {
          if (kf[numK] !== undefined && !finiteNumber(kf[numK])) {
            diagnostics.push({ path: `${kfPath}.${numK}`, code: "invalid_number", message: `keyframe.${numK} must be a finite number.` });
          }
        }
        if (kf.scale !== undefined) {
          if (!finiteNumber(kf.scale)) {
            diagnostics.push({ path: `${kfPath}.scale`, code: "invalid_number", message: "keyframe.scale must be a finite non-negative number." });
          } else if (kf.scale < 0) {
            diagnostics.push({ path: `${kfPath}.scale`, code: "out_of_range", message: "keyframe.scale must be >= 0." });
          }
        }
        for (const unitK of ["opacity", "open", "ink"] as const) {
          if (kf[unitK] !== undefined) {
            if (!finiteNumber(kf[unitK])) {
              diagnostics.push({ path: `${kfPath}.${unitK}`, code: "invalid_number", message: `keyframe.${unitK} must be a finite number from 0 to 1.` });
            } else if (kf[unitK] < 0 || kf[unitK] > 1) {
              diagnostics.push({ path: `${kfPath}.${unitK}`, code: "out_of_range", message: `keyframe.${unitK} must be between 0 and 1.` });
            }
          }
        }
        if (kf.netBulge !== undefined) {
          if (!finiteNumber(kf.netBulge)) {
            diagnostics.push({ path: `${kfPath}.netBulge`, code: "invalid_number", message: "keyframe.netBulge must be a finite non-negative number." });
          } else if (kf.netBulge < 0) {
            diagnostics.push({ path: `${kfPath}.netBulge`, code: "out_of_range", message: "keyframe.netBulge must be >= 0." });
          }
        }
      }
    }
  }

  return diagnostics.length === startLen;
}

interface NormalizedAddonResolution {
  enabled: boolean;
  overrides?: AddonConfig[];
  mergeDefaults: boolean;
  persist: boolean;
}

function normalizeActionAddon(
  actionName: string,
  addonInput: unknown,
  actionPersist: boolean | undefined,
  sceneAddons: "auto" | "none",
  path: string,
  diagnostics: Diagnostic[],
  library: MotionClipLibrary = RUNTIME_MOTION_LIBRARY
): NormalizedAddonResolution {
  const basePersist = Boolean(actionPersist);
  if (addonInput === undefined) {
    return {
      enabled: sceneAddons === "auto",
      mergeDefaults: true,
      persist: basePersist
    };
  }
  if (addonInput === false || addonInput === "none") {
    return { enabled: false, mergeDefaults: false, persist: false };
  }
  if (addonInput === true || addonInput === "auto") {
    return { enabled: true, mergeDefaults: true, persist: basePersist };
  }

  const convertItem = (item: unknown, itemPath: string): AddonConfig[] => {
    if (typeof item === "string") {
      if (!ADDON_TYPE_SET.has(item)) {
        diagnostics.push({
          path: itemPath,
          code: "unsupported_addon",
          message: `Unsupported addon type "${item}". Supported types: ${ADDON_TYPES.join(", ")}.`
        });
        return [];
      }
      return [{ type: item as AddonType, ...(basePersist ? { persist: true } : {}) }];
    }
    if (isRecord(item)) {
      if (item.type !== undefined) {
        const typeValid = typeof item.type === "string" && ADDON_TYPE_SET.has(item.type);
        if (!typeValid) {
          diagnostics.push({
            path: `${itemPath}.type`,
            code: "unsupported_addon",
            message: `Unsupported addon type "${String(item.type)}". Supported types: ${ADDON_TYPES.join(", ")}.`
          });
        }
        const fieldsValid = validateAddonConfigFields(item, itemPath, diagnostics);
        if (!typeValid || !fieldsValid) return [];
        const cfg = { ...(item as unknown as AddonConfig), type: item.type as AddonType };
        if (basePersist && cfg.persist === undefined) cfg.persist = true;
        return [cfg];
      }
      const fieldsValid = validateAddonConfigFields(item, itemPath, diagnostics);
      const defaults = defaultAddonsForAction(actionName);
      const fallbackDefaults = defaults.length > 0 ? defaults : (clipDefaultPropFallbackAddons(actionName, library) ?? []);
      if (fallbackDefaults.length === 0) {
        diagnostics.push({
          path: itemPath,
          code: "missing_addon_type",
          message: `Addon override on "${actionName}" must include "type" because "${actionName}" has no default addon.`
        });
        return [];
      }
      if (!fieldsValid) return [];
      return fallbackDefaults.map((def) => ({
        ...def,
        ...(item as Partial<AddonConfig>),
        type: def.type,
        ...(basePersist && item.persist === undefined ? { persist: true } : {})
      }));
    }
    diagnostics.push({
      path: itemPath,
      code: "invalid_type",
      message: "addon must be a boolean, \"auto\", \"none\", an addon type string, an addon config object, or an array of addons."
    });
    return [];
  };

  if (Array.isArray(addonInput)) {
    const items = addonInput.flatMap((entry, idx) => convertItem(entry, `${path}.addon[${idx}]`));
    const anyPersist = basePersist || items.some((c) => Boolean(c.persist));
    return {
      enabled: items.length > 0,
      overrides: items,
      mergeDefaults: sceneAddons === "auto",
      persist: anyPersist
    };
  }

  const overrides = convertItem(addonInput, `${path}.addon`);
  const anyPersist = basePersist || overrides.some((c) => Boolean(c.persist));
  return {
    enabled: overrides.length > 0,
    overrides,
    mergeDefaults: sceneAddons === "auto",
    persist: anyPersist
  };
}

function validateGazeTarget(raw: unknown, gazePath: string, diagnostics: Diagnostic[]): GazeTarget | undefined {
  if (typeof raw === "string") {
    if (!GAZE_MODES.has(raw)) {
      diagnostics.push({
        path: gazePath,
        code: "invalid_gaze",
        message: 'gaze must be "forward", "down", "up", "target", or a { x, y } point.'
      });
      return undefined;
    }
    return raw as GazeTarget;
  }
  if (isRecord(raw)) {
    const startLen = diagnostics.length;
    hasOnlyKeys(raw, ["x", "y"], gazePath, diagnostics);
    if (!finiteNumber(raw.x)) {
      diagnostics.push({ path: `${gazePath}.x`, code: "invalid_number", message: "gaze.x must be a finite number." });
    }
    if (!finiteNumber(raw.y)) {
      diagnostics.push({ path: `${gazePath}.y`, code: "invalid_number", message: "gaze.y must be a finite number." });
    }
    if (diagnostics.length > startLen) return undefined;
    return { x: raw.x as number, y: raw.y as number };
  }
  diagnostics.push({
    path: gazePath,
    code: "invalid_gaze",
    message: 'gaze must be "forward", "down", "up", "target", or a { x, y } point.'
  });
  return undefined;
}

export function resolveActorGazeDir(
  actionName: string,
  explicitGaze: GazeTarget | undefined,
  facing: number,
  head: Point2D,
  pointTarget?: Point2D,
  addons?: readonly SampledAddon[]
): Point2D {
  const dirSign = facing < -0.05 ? -1 : 1;
  const unitVec = (dx: number, dy: number): Point2D => {
    const len = Math.hypot(dx, dy);
    if (!Number.isFinite(len) || len <= 1e-6) return { x: dirSign, y: 0 };
    return { x: dx / len, y: dy / len };
  };
  const findAimAddonCenter = (): Point2D | undefined => {
    if (!addons || addons.length === 0) return undefined;
    const preferred = addons.find((a) => AIM_ADDON_PRIORITY.has(a.type)) ?? addons[0];
    if (!preferred) return undefined;
    return { x: preferred.x + preferred.width / 2, y: preferred.y + preferred.height / 2 };
  };

  const downVec: Point2D = { x: dirSign * 0.866025, y: 0.5 };
  const upVec: Point2D = { x: dirSign * 0.906308, y: -0.422618 };

  if (explicitGaze !== undefined) {
    if (typeof explicitGaze === "object") {
      return unitVec(explicitGaze.x - head.x, explicitGaze.y - head.y);
    }
    if (explicitGaze === "down") return downVec;
    if (explicitGaze === "up") return upVec;
    if (explicitGaze === "target") {
      const targetPt = pointTarget ?? findAimAddonCenter();
      return targetPt ? unitVec(targetPt.x - head.x, targetPt.y - head.y) : { x: dirSign, y: 0 };
    }
    return { x: dirSign, y: 0 };
  }

  if (DOWN_GAZE_ACTIONS.has(actionName)) {
    return downVec;
  }
  if (UP_GAZE_ACTIONS.has(actionName)) {
    if (actionName === "basketball-shot" && addons) {
      const hoop = addons.find((a) => a.type === "hoop");
      if (hoop) {
        const cx = hoop.x + hoop.width / 2;
        const cy = hoop.y + hoop.height / 2;
        const v = unitVec(cx - head.x, cy - head.y);
        if (v.y < -0.15) return v;
      }
    }
    return upVec;
  }
  if (TARGET_GAZE_ACTIONS.has(actionName)) {
    const targetPt = pointTarget ?? findAimAddonCenter();
    if (targetPt) return unitVec(targetPt.x - head.x, targetPt.y - head.y);
  }
  return { x: dirSign, y: 0 };
}

interface PendingActionNode {
  actorIdx: number;
  actionIdx: number;
  path: string;
  action: ActionName;
  rawStartMs?: number;
  durationMs: number;
  delayMs: number;
  from?: Point2D;
  to?: Point2D;
  target?: string;
  gaze?: GazeTarget;
  speed?: number;
  blendMs?: number;
  transitionMode?: TransitionMode;
  lookAt?: LookAtSpec;
  afterCue?: string;
  emitCue?: string;
  emitCueAt?: "start" | "end" | string;
  cueOffsetMs: number;
  addon?: ChoreographAddonInput;
  persist?: boolean;
  handoffTo?: HandoffSpec;
  toGround?: boolean;
  say?: string;
  think?: string;
  badge?: string;
  startMs: number;
  endMs: number;
}

const CAMERA_FRAMING_SET = new Set<string>(["center", "thirds-left", "thirds-right"]);const CAMERA_EASE_SET = new Set<string>(["inOut", "linear", "cut"]);
const CALLOUT_KIND_SET = new Set<string>(["speech", "thought", "status", "caption"]);
const CALLOUT_TONE_SET = new Set<string>(["neutral", "accent", "success", "warning", "danger"]);
const CALLOUT_ICON_SET = new Set<string>(["alert", "check", "info", "spark", "metric"]);

// Two-person moves where the hands should meet, and the marker at which they do.
const PARTNER_CONTACT: Readonly<Record<string, string>> = { "fist-bump": "bump", handshake: "pump1", "high-five": "slap" };

// How far in front of the actor the hand is at the moment of contact, in unscaled units.
function partnerReach(library: MotionClipLibrary, action: string): number {
  const clip = getClipFromLibrary(library, action)!;
  const progress = (clip.markers[PARTNER_CONTACT[action]!] ?? clip.frames.length / 2) / (clip.frames.length - 1);
  const pose = sampleClipMotion(library, { action, clipId: action, progress, startX: 0, endX: 0, groundY: 0, facing: 1, scale: 1 });
  return Math.max(...pose.segments!.filter((s) => s.id.endsWith("-forearm")).map((s) => s.x2));
}

// Turns partners toward each other, moves where their walks end so their hands meet, and
// makes the earlier one wait so both start together. Returns whether timing changed.
function alignPartners(
  actors: readonly { x: number; groundY: number; scale: number; nodes: PendingActionNode[] }[],
  width: number,
  library: MotionClipLibrary,
  syncStarts: boolean
): boolean {
  const xBefore = (actor: (typeof actors)[number], index: number): number =>
    actor.nodes.slice(0, index).reduce((x, node) => (isTravelActionName(node.action, library) && node.to ? node.to.x : x), actor.x);
  const scaleOf = (actor: (typeof actors)[number]): number =>
    Math.max(0.2, actorRigBaseScale(width, actor.groundY, actor.nodes) * actor.scale);
  const paired = new Set<PendingActionNode>();
  let delayed = false;
  for (const [i, first] of actors.entries()) {
    for (const [k, a] of first.nodes.entries()) {
      if (!PARTNER_CONTACT[a.action] || paired.has(a)) continue;
      for (const second of actors.slice(i + 1)) {
        const m = second.nodes.findIndex((b) => b.action === a.action && !paired.has(b) && Math.abs(b.startMs - a.startMs) <= 4000);
        if (m < 0 || first.groundY !== second.groundY) continue;
        const b = second.nodes[m]!;
        const xa = xBefore(first, k);
        const xb = xBefore(second, m);
        const side = Math.sign(xb - xa) || 1;
        const gap = partnerReach(library, a.action) * (scaleOf(first) + scaleOf(second));
        // Only people who already meet up; far-apart ones are not high-fiving each other.
        if (Math.abs(xb - xa) > 130 * (scaleOf(first) + scaleOf(second))) continue;
        const walks = [first.nodes[k - 1], second.nodes[m - 1]].map((node) => (node && isTravelActionName(node.action, library) && node.to ? node : undefined));
        const [walkA, walkB] = walks;
        const middle = walkA && walkB ? (xa + xb) / 2 : walkA ? xb - (side * gap) / 2 : xa + (side * gap) / 2;
        const newA = walkA ? middle - (side * gap) / 2 : xa;
        const newB = walkB ? middle + (side * gap) / 2 : xb;
        if (walkA) walkA.to = { ...walkA.to!, x: newA };
        if (walkB) walkB.to = { ...walkB.to!, x: newB };
        a.to = { x: newB, y: first.groundY };
        b.to = { x: newA, y: second.groundY };
        paired.add(a).add(b);
        const [early, owner] = a.startMs <= b.startMs ? [a, first] : [b, second];
        const wait = Math.abs(a.startMs - b.startMs);
        if (syncStarts && wait > 0 && owner.nodes.slice(owner.nodes.indexOf(early)).every((n) => n.rawStartMs === undefined)) {
          early.delayMs += wait;
          delayed = true;
        }
        break;
      }
    }
  }
  return delayed;
}

export function choreographAnimation(input: unknown): ChoreographResult {
  const diagnostics: Diagnostic[] = [];
  if (!isRecord(input)) {
    return {
      valid: false,
      diagnostics: [{ path: "$", code: "invalid_type", message: "Choreography input must be a JSON object." }]
    };
  }

  hasOnlyKeys(
    input,
    [
      "version",
      "canvas",
      "durationMs",
      "groundY",
      "theme",
      "addons",
      "anchors",
      "targets",
      "stageProps",
      "customMotions",
      "camera",
      "spotlight",
      "callouts",
      "livingMotion",
      "transitionMode",
      "layers",
      "lookAt",
      "motionAccents",
      "actors",
      "actor",
      "actions",
      "prop"
    ],
    "$",
    diagnostics
  );

  if (input.version !== undefined && input.version !== CONTRACT_VERSION_V2) {
    diagnostics.push({
      path: "$.version",
      code: "unsupported_version",
      message: `Expected "${CONTRACT_VERSION_V2}".`
    });
  }

  let width: number = DEFAULT_CANVAS.width;
  let height: number = DEFAULT_CANVAS.height;
  let fps: number = DEFAULT_CANVAS.fps;
  if (input.canvas !== undefined) {
    if (!isRecord(input.canvas)) {
      diagnostics.push({ path: "$.canvas", code: "invalid_type", message: "canvas must be an object." });
    } else {
      hasOnlyKeys(input.canvas, ["width", "height", "fps"], "$.canvas", diagnostics);
      for (const [field, min, max, fallback] of [
        ["width", 64, 4096, DEFAULT_CANVAS.width],
        ["height", 64, 4096, DEFAULT_CANVAS.height],
        ["fps", 1, 60, DEFAULT_CANVAS.fps]
      ] as const) {
        const val = input.canvas[field];
        if (val !== undefined) {
          if (!finiteNumber(val) || !Number.isInteger(val) || val < min || val > max) {
            diagnostics.push({
              path: `$.canvas.${field}`,
              code: "out_of_range",
              message: `${field} must be an integer from ${min} to ${max}.`
            });
          } else {
            if (field === "width") width = val;
            else if (field === "height") height = val;
            else fps = val;
          }
        } else {
          if (field === "width") width = fallback;
          else if (field === "height") height = fallback;
          else fps = fallback;
        }
      }
    }
  }
  const canvas = { width, height, fps };

  let sceneGroundY = Math.round(height * 0.82);
  if (input.groundY !== undefined) {
    if (!finiteNumber(input.groundY)) {
      diagnostics.push({ path: "$.groundY", code: "invalid_number", message: "groundY must be a finite number." });
    } else if (input.groundY < 0 || input.groundY > height) {
      diagnostics.push({ path: "$.groundY", code: "outside_canvas", message: "groundY must lie inside the canvas height." });
    } else {
      sceneGroundY = input.groundY;
    }
  }

  let theme: ChoreographTheme | undefined;
  if (input.theme !== undefined) {
    if (!isRecord(input.theme)) {
      diagnostics.push({ path: "$.theme", code: "invalid_type", message: "theme must be an object." });
    } else {
      hasOnlyKeys(input.theme, ["accentColor", "background", "style"], "$.theme", diagnostics);
      for (const field of ["accentColor", "background"] as const) {
        const val = input.theme[field];
        if (val !== undefined && (typeof val !== "string" || !HEX_COLOR.test(val))) {
          diagnostics.push({
            path: `$.theme.${field}`,
            code: "invalid_color",
            message: `theme.${field} must be a six-digit hex color such as #b11f4b.`
          });
        }
      }
      if (input.theme.style !== undefined && input.theme.style !== "default" && input.theme.style !== "blueprint") {
        diagnostics.push({
          path: "$.theme.style",
          code: "invalid_enum",
          message: 'theme.style must be "default" or "blueprint".'
        });
      }
      theme = {
        ...(typeof input.theme.accentColor === "string" ? { accentColor: input.theme.accentColor } : {}),
        ...(typeof input.theme.background === "string" ? { background: input.theme.background } : {}),
        ...(input.theme.style === "default" || input.theme.style === "blueprint" ? { style: input.theme.style } : {})
      };
    }
  }

  let sceneAddons: "auto" | "none" = "auto";
  if (input.addons !== undefined) {
    if (input.addons !== "auto" && input.addons !== "none") {
      diagnostics.push({
        path: "$.addons",
        code: "invalid_addons_mode",
        message: 'addons must be "auto" or "none".'
      });
    } else {
      sceneAddons = input.addons;
    }
  }

  let spotlight: boolean | "auto" | undefined;
  if (input.spotlight !== undefined) {
    if (typeof input.spotlight === "boolean" || input.spotlight === "auto") {
      spotlight = input.spotlight;
    } else {
      diagnostics.push({
        path: "$.spotlight",
        code: "invalid_type",
        message: 'spotlight must be a boolean or "auto".'
      });
    }
  }

  let sceneLivingMotion: LivingMotionOption | undefined;
  if (input.livingMotion !== undefined) {
    sceneLivingMotion = validateLivingMotionOption(input.livingMotion, "$.livingMotion", diagnostics);
  }
  let sceneTransitionMode: TransitionMode | undefined;
  if (input.transitionMode !== undefined) {
    sceneTransitionMode = validateTransitionMode(input.transitionMode, "$.transitionMode", diagnostics);
  }
  let sceneLookAt: LookAtSpec | undefined;
  if (input.lookAt !== undefined) {
    sceneLookAt = validateLookAtSpec(input.lookAt, "$.lookAt", diagnostics);
  }
  let sceneMotionAccents: MotionAccentsOption | undefined;
  if (input.motionAccents !== undefined) {
    sceneMotionAccents = validateMotionAccentsOption(input.motionAccents, "$.motionAccents", diagnostics);
  }

  if (input.durationMs !== undefined) {
    if (!finiteNumber(input.durationMs) || !Number.isInteger(input.durationMs) || input.durationMs < 100 || input.durationMs > 120000) {
      diagnostics.push({
        path: "$.durationMs",
        code: "out_of_range",
        message: "durationMs must be an integer from 100 to 120000."
      });
    }
  }

  const customAnchorsRaw: Record<string, Point2D> = {};
  for (const field of ["anchors", "targets"] as const) {
    const mapVal = input[field];
    if (mapVal === undefined) continue;
    if (!isRecord(mapVal)) {
      diagnostics.push({ path: `$.${field}`, code: "invalid_type", message: `${field} must map anchor names to x/y coordinates.` });
      continue;
    }
    for (const [name, pt] of Object.entries(mapVal)) {
      if (!/^[A-Za-z][A-Za-z0-9_-]{0,63}$/.test(name)) {
        diagnostics.push({
          path: `$.${field}.${name}`,
          code: "invalid_name",
          message: "Anchor/target names must start with a letter and contain only letters, digits, hyphens, or underscores."
        });
        continue;
      }
      if (!isRecord(pt) || !finiteNumber(pt.x) || (pt.y !== undefined && !finiteNumber(pt.y))) {
        diagnostics.push({
          path: `$.${field}.${name}`,
          code: "invalid_target",
          message: "Anchor/target coordinates require a finite numeric x and optional numeric y."
        });
        continue;
      }
      hasOnlyKeys(pt, ["x", "y"], `$.${field}.${name}`, diagnostics);
      const resolvedY = finiteNumber(pt.y) ? pt.y : sceneGroundY;
      customAnchorsRaw[name] = { x: pt.x, y: resolvedY };
    }
  }

  const anchors = resolveStageAnchors(canvas, sceneGroundY, customAnchorsRaw);

  // Parse & validate optional inline customMotions before validating actors/actions
  const customClips: Record<string, MotionClip> = {};
  let rawCustomMotions: Record<string, CustomMotionClipSpec> | undefined;
  if (input.customMotions !== undefined) {
    if (!isRecord(input.customMotions)) {
      diagnostics.push({
        path: "$.customMotions",
        code: "invalid_type",
        message: "customMotions must be an object mapping motion names to MotionClip or key-pose draft specs."
      });
    } else {
      rawCustomMotions = {};
      for (const [rawKey, rawSpec] of Object.entries(input.customMotions)) {
        const key = rawKey.trim();
        if (!key) {
          diagnostics.push({
            path: `$.customMotions.${rawKey}`,
            code: "invalid_name",
            message: "Custom motion name must be a non-empty string."
          });
          continue;
        }
        const compiledClip = compileCustomMotionClip(key, rawSpec, `$.customMotions.${key}`, diagnostics);
        if (compiledClip) {
          customClips[key] = compiledClip;
          rawCustomMotions[key] = structuredClone(rawSpec as CustomMotionClipSpec);
        }
      }
      if (Object.keys(rawCustomMotions).length === 0) rawCustomMotions = undefined;
    }
  }
  const effectiveLibrary: MotionClipLibrary =
    Object.keys(customClips).length > 0
      ? { ...CHAT_MOTION_LIBRARY, clips: { ...CHAT_MOTION_LIBRARY.clips, ...customClips } }
      : CHAT_MOTION_LIBRARY;

  // Parse & validate optional scene-level stageProps
  let resolvedStageProps: StagePropSpec[] | undefined;
  if (input.stageProps !== undefined) {
    if (!Array.isArray(input.stageProps)) {
      diagnostics.push({
        path: "$.stageProps",
        code: "invalid_type",
        message: "stageProps must be an array of stage prop objects."
      });
    } else {
      resolvedStageProps = [];
      const seenStagePropIds = new Set<string>();
      for (let spIdx = 0; spIdx < input.stageProps.length; spIdx++) {
        const rawSp = input.stageProps[spIdx];
        const spPath = `$.stageProps[${spIdx}]`;
        if (!isRecord(rawSp)) {
          diagnostics.push({ path: spPath, code: "invalid_type", message: "Each stageProp must be an object." });
          continue;
        }
        hasOnlyKeys(
          rawSp,
          ["id", "type", "x", "y", "anchor", "width", "height", "facing", "color", "text", "layer", "scale"],
          spPath,
          diagnostics
        );
        const startLen = diagnostics.length;
        const spId = typeof rawSp.id === "string" && rawSp.id.trim() ? rawSp.id.trim() : "";
        if (!spId) {
          diagnostics.push({ path: `${spPath}.id`, code: "invalid_id", message: "stageProp.id must be a non-empty string." });
        } else if (seenStagePropIds.has(spId)) {
          diagnostics.push({
            path: `${spPath}.id`,
            code: "duplicate_stage_prop_id",
            message: `Duplicate stageProp id "${spId}".`
          });
        } else {
          seenStagePropIds.add(spId);
        }
        if (typeof rawSp.type !== "string" || !ADDON_TYPE_SET.has(rawSp.type)) {
          diagnostics.push({
            path: `${spPath}.type`,
            code: "unsupported_addon",
            message: `Unsupported stageProp type "${String(rawSp.type)}". Supported types: ${ADDON_TYPES.join(", ")}.`
          });
        }
        if (rawSp.anchor !== undefined) {
          if (typeof rawSp.anchor !== "string" || !Object.hasOwn(anchors, rawSp.anchor)) {
            diagnostics.push({
              path: `${spPath}.anchor`,
              code: "unbound_target",
              message: `Unknown stage anchor "${String(rawSp.anchor)}" on stageProp.`
            });
          }
        }
        for (const numK of ["x", "y"] as const) {
          if (rawSp[numK] !== undefined && !finiteNumber(rawSp[numK])) {
            diagnostics.push({ path: `${spPath}.${numK}`, code: "invalid_number", message: `stageProp.${numK} must be a finite number.` });
          }
        }
        for (const posK of ["width", "height", "scale"] as const) {
          const v = rawSp[posK];
          if (v !== undefined) {
            if (!finiteNumber(v) || v <= 0 || (posK === "scale" && v > 5)) {
              diagnostics.push({
                path: `${spPath}.${posK}`,
                code: "out_of_range",
                message: posK === "scale" ? "stageProp.scale must be > 0 and <= 5." : `stageProp.${posK} must be > 0.`
              });
            }
          }
        }
        if (rawSp.facing !== undefined && rawSp.facing !== "left" && rawSp.facing !== "right") {
          diagnostics.push({ path: `${spPath}.facing`, code: "invalid_facing", message: 'stageProp.facing must be "left" or "right".' });
        }
        if (rawSp.color !== undefined && (typeof rawSp.color !== "string" || !rawSp.color.trim())) {
          diagnostics.push({ path: `${spPath}.color`, code: "invalid_type", message: "stageProp.color must be a non-empty string." });
        }
        if (rawSp.text !== undefined && typeof rawSp.text !== "string") {
          diagnostics.push({ path: `${spPath}.text`, code: "invalid_type", message: "stageProp.text must be a string." });
        }
        if (rawSp.layer !== undefined && rawSp.layer !== "back" && rawSp.layer !== "front") {
          diagnostics.push({ path: `${spPath}.layer`, code: "invalid_enum", message: 'stageProp.layer must be "back" or "front".' });
        }
        if (diagnostics.length === startLen) {
          resolvedStageProps.push({
            id: spId,
            type: rawSp.type as AddonType,
            ...(finiteNumber(rawSp.x) ? { x: rawSp.x } : {}),
            ...(finiteNumber(rawSp.y) ? { y: rawSp.y } : {}),
            ...(typeof rawSp.anchor === "string" ? { anchor: rawSp.anchor } : {}),
            ...(finiteNumber(rawSp.width) ? { width: rawSp.width } : {}),
            ...(finiteNumber(rawSp.height) ? { height: rawSp.height } : {}),
            ...(rawSp.facing === "left" || rawSp.facing === "right" ? { facing: rawSp.facing } : {}),
            ...(typeof rawSp.color === "string" ? { color: rawSp.color } : {}),
            ...(typeof rawSp.text === "string" ? { text: rawSp.text } : {}),
            ...(rawSp.layer === "back" || rawSp.layer === "front" ? { layer: rawSp.layer } : {}),
            ...(finiteNumber(rawSp.scale) ? { scale: rawSp.scale } : {})
          });
        }
      }
      if (resolvedStageProps.length === 0) resolvedStageProps = undefined;
    }
  }

  let rawActors: Array<{ spec: unknown; basePath: string }> = [];
  if (input.actors !== undefined) {
    if (!Array.isArray(input.actors)) {
      diagnostics.push({ path: "$.actors", code: "invalid_type", message: "actors must be an array of 1 to 8 actors." });
    } else if (input.actors.length < 1 || input.actors.length > 8) {
      diagnostics.push({
        path: "$.actors",
        code: "out_of_range",
        message: "actors must contain between 1 and 8 actors."
      });
    } else {
      rawActors = input.actors.map((spec, idx) => ({ spec, basePath: `$.actors[${idx}]` }));
    }
  } else if (input.actions !== undefined) {
    if (!Array.isArray(input.actions)) {
      diagnostics.push({ path: "$.actions", code: "required_array", message: "actions must be an array." });
    } else {
      const shorthandActor: ChoreographActorInput = isRecord(input.actor) ? (input.actor as ChoreographActorInput) : {};
      if (input.actor !== undefined && !isRecord(input.actor)) {
        diagnostics.push({ path: "$.actor", code: "invalid_type", message: "actor must be an object." });
      }
      rawActors = [
        {
          spec: {
            ...shorthandActor,
            id: typeof shorthandActor.id === "string" && shorthandActor.id.trim() ? shorthandActor.id : "actor",
            actions: input.actions
          },
          basePath: input.actor !== undefined ? "$.actor" : "$"
        }
      ];
    }
  } else {
    diagnostics.push({
      path: "$",
      code: "missing_actors_or_actions",
      message: "Provide either multi-actor `actors` (1..8) or single-actor `actions`."
    });
  }

  const resolvePointRef = (
    ref: unknown,
    actorFloorY: number,
    forTravel: boolean,
    isEntranceExit: boolean,
    refPath: string
  ): Point2D | undefined => {
    if (typeof ref === "string") {
      if (!Object.hasOwn(anchors, ref)) {
        diagnostics.push({
          path: refPath,
          code: "unbound_target",
          message: `Unknown stage anchor or target "${ref}". Supported stage anchors: ${STAGE_ANCHOR_NAMES.join(", ")}.`
        });
        return undefined;
      }
      const base = anchors[ref]!;
      const isOffstage = ref === "offstage-left" || ref === "offstage-right" || base.x < 0 || base.x > width;
      if (isOffstage && !isEntranceExit) {
        diagnostics.push({
          path: refPath,
          code: "target_outside_canvas",
          message: `Offstage anchor "${ref}" is only allowed on entrance/exit locomotion (${ENTRANCE_EXIT_ACTIONS.join(", ")}).`
        });
        return undefined;
      }
      if (base.y < 0 || base.y > height) {
        diagnostics.push({
          path: refPath,
          code: "target_outside_canvas",
          message: `Target "${ref}" y=${base.y} lies outside canvas height 0..${height}.`
        });
        return undefined;
      }
      if (forTravel && (ELEVATED_STAGE_ANCHORS.has(ref) || !Object.hasOwn(customAnchorsRaw, ref))) {
        return { x: base.x, y: actorFloorY };
      }
      return forTravel ? { x: base.x, y: base.y } : { ...base };
    }

    if (isRecord(ref)) {
      hasOnlyKeys(ref, ["x", "y"], refPath, diagnostics);
      if (!finiteNumber(ref.x) || (ref.y !== undefined && !finiteNumber(ref.y))) {
        diagnostics.push({
          path: refPath,
          code: "invalid_target",
          message: "Inline target must provide finite numeric x and optional numeric y."
        });
        return undefined;
      }
      const y = finiteNumber(ref.y) ? ref.y : actorFloorY;
      const isOffstageX = ref.x < 0 || ref.x > width;
      if (isOffstageX && (!isEntranceExit || ref.x < -240 || ref.x > width + 240)) {
        diagnostics.push({
          path: refPath,
          code: "target_outside_canvas",
          message: `Target x=${ref.x} lies outside canvas 0..${width}; offstage coordinates are only supported for entrance/exit locomotion.`
        });
        return undefined;
      }
      if (y < 0 || y > height) {
        diagnostics.push({
          path: refPath,
          code: "target_outside_canvas",
          message: `Target y=${y} lies outside canvas 0..${height}.`
        });
        return undefined;
      }
      return { x: ref.x, y: forTravel && ref.y === undefined ? actorFloorY : y };
    }

    diagnostics.push({
      path: refPath,
      code: "invalid_target",
      message: "Target must be an anchor name or { x, y? } coordinates."
    });
    return undefined;
  };

  const seenActorIds = new Set<string>();
  const anyActorUsesDepth = rawActors.some(({ spec: candidate }) => isRecord(candidate) && candidate.depth !== undefined);
  const horizonSpanPx = Math.round(height * 0.14);
  const compiledActorsDraft: Array<{
    id: string;
    label?: string;
    x: number;
    groundY: number;
    color: string;
    accessory?: ActorAccessory;
    accentColor?: string;
    scale: number;
    zIndex: number;
    depth?: number;
    facing: -1 | 1;
    gaze?: GazeTarget;
    livingMotion?: LivingMotionOption;
    transitionMode?: TransitionMode;
    layers?: MotionLayerSpec[];
    lookAt?: LookAtSpec;
    nodes: PendingActionNode[];
  }> = [];
  const allNodes: PendingActionNode[] = [];

  const isKnownLayerAction = (rawName: string): boolean => {
    const norm = normalizeActionName(rawName);
    return Object.hasOwn(customClips, norm) || ACTION_NAME_SET.has(norm);
  };
  let sceneLayers: MotionLayerSpec[] | undefined;
  if (input.layers !== undefined) {
    const validatedLayers = validateMotionLayers(input.layers, "$.layers", diagnostics, isKnownLayerAction);
    if (validatedLayers) {
      sceneLayers = validatedLayers.map((l) => ({ ...l, action: normalizeActionName(l.action) }));
    }
  }

  for (let actorIdx = 0; actorIdx < rawActors.length; actorIdx++) {
    const { spec: rawActor, basePath } = rawActors[actorIdx]!;
    const actionsArrayPath = input.actors !== undefined ? `${basePath}.actions` : "$.actions";
    if (!isRecord(rawActor)) {
      diagnostics.push({ path: basePath, code: "invalid_type", message: "Each actor must be an object." });
      continue;
    }

    hasOnlyKeys(
      rawActor,
      ["id", "label", "x", "groundY", "color", "accessory", "accentColor", "scale", "zIndex", "depth", "facing", "gaze", "livingMotion", "transitionMode", "layers", "lookAt", "actions"],
      basePath === "$" ? "$.actor" : basePath,
      diagnostics
    );

    const idPath = basePath === "$" ? "$.actor.id" : `${basePath}.id`;
    const actorId = typeof rawActor.id === "string" && rawActor.id.trim() ? rawActor.id.trim() : "";
    if (!actorId) {
      diagnostics.push({ path: idPath, code: "invalid_id", message: "Actor id must be a non-empty string." });
      continue;
    }
    if (seenActorIds.has(actorId)) {
      diagnostics.push({
        path: idPath,
        code: "duplicate_actor_id",
        message: `Duplicate actor id "${actorId}". Every actor in $.actors must have a unique id.`
      });
      continue;
    }
    seenActorIds.add(actorId);

    if (rawActor.label !== undefined && typeof rawActor.label !== "string") {
      diagnostics.push({ path: `${basePath}.label`, code: "invalid_type", message: "Actor label must be a string." });
    }

    let actorDepth: number | undefined;
    if (rawActor.depth !== undefined) {
      if (!finiteNumber(rawActor.depth) || rawActor.depth < 0 || rawActor.depth > 1) {
        diagnostics.push({
          path: `${basePath}.depth`,
          code: "out_of_range",
          message: "actor.depth must be a finite number from 0 to 1."
        });
      } else {
        actorDepth = rawActor.depth;
      }
    }

    let actorGroundY = actorDepth !== undefined
      ? Math.round(sceneGroundY - actorDepth * horizonSpanPx)
      : sceneGroundY;
    if (rawActor.groundY !== undefined) {
      if (!finiteNumber(rawActor.groundY)) {
        diagnostics.push({ path: `${basePath}.groundY`, code: "invalid_number", message: "actor.groundY must be a finite number." });
      } else if (rawActor.groundY < 0 || rawActor.groundY > height) {
        diagnostics.push({ path: `${basePath}.groundY`, code: "outside_canvas", message: "actor.groundY must lie inside the canvas." });
      } else {
        actorGroundY = rawActor.groundY;
      }
    }

    let actorColor = DEFAULT_ACTOR_COLOR;
    if (rawActor.color !== undefined) {
      if (typeof rawActor.color !== "string" || !HEX_COLOR.test(rawActor.color)) {
        diagnostics.push({
          path: `${basePath}.color`,
          code: "invalid_color",
          message: "Use a six-digit hex color such as #202124."
        });
      } else {
        actorColor = rawActor.color;
      }
    }

    let accessory: ActorAccessory | undefined;
    if (rawActor.accessory !== undefined) {
      if (typeof rawActor.accessory !== "string" || !ACCESSORY_SET.has(rawActor.accessory)) {
        diagnostics.push({
          path: `${basePath}.accessory`,
          code: "invalid_accessory",
          message: `Unsupported accessory "${String(rawActor.accessory)}". Supported: ${ACTOR_ACCESSORIES.join(", ")}.`
        });
      } else {
        accessory = rawActor.accessory as ActorAccessory;
      }
    }

    let accentColor = theme?.accentColor;
    if (rawActor.accentColor !== undefined) {
      if (typeof rawActor.accentColor !== "string" || !HEX_COLOR.test(rawActor.accentColor)) {
        diagnostics.push({
          path: `${basePath}.accentColor`,
          code: "invalid_color",
          message: "actor.accentColor must be a six-digit hex color such as #b11f4b."
        });
      } else {
        accentColor = rawActor.accentColor;
      }
    }

    let userScale = actorDepth !== undefined ? Number((1 - actorDepth * 0.32).toFixed(3)) : 1;
    if (rawActor.scale !== undefined) {
      if (!finiteNumber(rawActor.scale) || rawActor.scale < 0.25 || rawActor.scale > 2.5) {
        diagnostics.push({
          path: `${basePath}.scale`,
          code: "out_of_range",
          message: "actor.scale must be a finite number from 0.25 to 2.5."
        });
      } else {
        userScale = rawActor.scale;
      }
    }

    let zIndex = actorDepth !== undefined
      ? Math.round((1 - actorDepth) * 100)
      : anyActorUsesDepth
        ? 100
        : 0;
    if (rawActor.zIndex !== undefined) {
      if (!finiteNumber(rawActor.zIndex)) {
        diagnostics.push({ path: `${basePath}.zIndex`, code: "invalid_number", message: "actor.zIndex must be a finite number." });
      } else {
        zIndex = rawActor.zIndex;
      }
    }

    if (!Array.isArray(rawActor.actions)) {
      diagnostics.push({ path: actionsArrayPath, code: "required_array", message: "Actor actions must be an array." });
      continue;
    }

    const rawActionsList: unknown[] = rawActor.actions;
    const normalizedActionNames = rawActionsList.map((item) =>
      isRecord(item) && typeof item.action === "string" ? normalizeActionName(item.action) : ""
    );

    const baseRigScale = actorRigBaseScale(width, actorGroundY, normalizedActionNames.map((action) => ({ action })));
    if (baseRigScale * userScale < 0.2) {
      diagnostics.push({
        path: `${basePath}.groundY`,
        code: "rig_too_small",
        message: "This floor leaves too little headroom for a readable rig (minimum effective scale 0.2)."
      });
    }
    const effectiveScale = Math.max(0.2, baseRigScale * userScale);

    const firstActionName = normalizedActionNames[0] ?? "";
    const firstActionEntrance = ENTRANCE_EXIT_SET.has(firstActionName);
    const firstRawObj = isRecord(rawActionsList[0]) ? rawActionsList[0] : undefined;

    let initialX: number;
    if (rawActor.x !== undefined) {
      const actorXPath = basePath === "$" ? "$.actor.x" : `${basePath}.x`;
      if (typeof rawActor.x === "number") {
        if (!finiteNumber(rawActor.x)) {
          diagnostics.push({ path: actorXPath, code: "invalid_number", message: "actor.x must be a finite number or anchor name." });
          initialX = anchors["center-left"]!.x;
        } else {
          const isOffstage = rawActor.x < 0 || rawActor.x > width;
          if (isOffstage && (!firstActionEntrance || rawActor.x < -240 || rawActor.x > width + 240)) {
            diagnostics.push({
              path: actorXPath,
              code: "outside_canvas",
              message: "actor.x must lie inside the canvas unless the actor's first action is an entrance locomotion."
            });
          }
          initialX = rawActor.x;
        }
      } else if (typeof rawActor.x === "string") {
        const pt = resolvePointRef(rawActor.x, actorGroundY, true, firstActionEntrance, actorXPath);
        initialX = pt?.x ?? anchors["center-left"]!.x;
      } else {
        diagnostics.push({ path: actorXPath, code: "invalid_type", message: "actor.x must be a number or stage anchor name." });
        initialX = anchors["center-left"]!.x;
      }
    } else if (firstRawObj?.from !== undefined) {
      const fromPt = resolvePointRef(firstRawObj.from, actorGroundY, true, firstActionEntrance, `${actionsArrayPath}[0].from`);
      initialX = fromPt?.x ?? anchors["offstage-left"]!.x;
    } else if (firstActionName === "walk-on") {
      const firstToRef = firstRawObj?.to ?? firstRawObj?.target;
      const peekX = typeof firstToRef === "string" ? anchors[firstToRef]?.x : isRecord(firstToRef) && finiteNumber(firstToRef.x) ? firstToRef.x : undefined;
      initialX = peekX !== undefined && peekX > width * 0.7 ? anchors["offstage-right"]!.x : anchors["offstage-left"]!.x;
    } else if (rawActors.length === 1) {
      initialX = anchors["center-left"]!.x;
    } else {
      const defaultSlots: StageAnchorName[] = ["center-left", "center-right", "left", "right", "center"];
      const slot = defaultSlots[actorIdx % defaultSlots.length]!;
      initialX = anchors[slot]!.x;
    }

    let initialFacing: -1 | 1;
    if (rawActor.facing !== undefined) {
      if (rawActor.facing === 1 || rawActor.facing === "right") initialFacing = 1;
      else if (rawActor.facing === -1 || rawActor.facing === "left") initialFacing = -1;
      else {
        diagnostics.push({
          path: `${basePath}.facing`,
          code: "invalid_facing",
          message: 'actor.facing must be 1, -1, "right", or "left".'
        });
        initialFacing = 1;
      }
    } else if (initialX > width) {
      initialFacing = -1;
    } else if (initialX < 0) {
      initialFacing = 1;
    } else if (rawActors.length > 1 && actorIdx > 0 && compiledActorsDraft[0] && initialX > compiledActorsDraft[0].x) {
      initialFacing = -1;
    } else {
      initialFacing = 1;
    }

    let actorGaze: GazeTarget | undefined;
    if (rawActor.gaze !== undefined) {
      actorGaze = validateGazeTarget(rawActor.gaze, `${basePath === "$" ? "$.actor" : basePath}.gaze`, diagnostics);
    }

    const actorFieldBase = basePath === "$" ? "$.actor" : basePath;
    let actorLivingMotion: LivingMotionOption | undefined;
    if (rawActor.livingMotion !== undefined) {
      actorLivingMotion = validateLivingMotionOption(rawActor.livingMotion, `${actorFieldBase}.livingMotion`, diagnostics);
    }
    let actorTransitionMode: TransitionMode | undefined;
    if (rawActor.transitionMode !== undefined) {
      actorTransitionMode = validateTransitionMode(rawActor.transitionMode, `${actorFieldBase}.transitionMode`, diagnostics);
    }
    let actorLayers: MotionLayerSpec[] | undefined;
    if (rawActor.layers !== undefined) {
      const validated = validateMotionLayers(rawActor.layers, `${actorFieldBase}.layers`, diagnostics, isKnownLayerAction);
      if (validated) {
        actorLayers = validated.map((l) => ({ ...l, action: normalizeActionName(l.action) }));
      }
    }
    let actorLookAt: LookAtSpec | undefined;
    if (rawActor.lookAt !== undefined) {
      actorLookAt = validateLookAtSpec(rawActor.lookAt, `${actorFieldBase}.lookAt`, diagnostics);
    }

    let curX = initialX;
    let curFacing: -1 | 1 = initialFacing;
    // Unset until the first action, which decides whether the actor starts seated.
    let posture: Posture | undefined;
    const actorNodes: PendingActionNode[] = [];

    for (let i = 0; i < rawActionsList.length; i++) {
      const actionPath = `${actionsArrayPath}[${i}]`;
      const rawAct = rawActionsList[i];
      if (!isRecord(rawAct)) {
        diagnostics.push({ path: actionPath, code: "invalid_type", message: "Each action must be an object." });
        continue;
      }

      hasOnlyKeys(
        rawAct,
        [
          "action",
          "startMs",
          "durationMs",
          "delayMs",
          "from",
          "to",
          "target",
          "gaze",
          "speed",
          "blendMs",
          "transitionMode",
          "lookAt",
          "afterCue",
          "emitCue",
          "emitCueAt",
          "addon",
          "persist",
          "handoffTo",
          "toGround",
          "say",
          "think",
          "badge"
        ],
        actionPath,
        diagnostics
      );

      const rawName = typeof rawAct.action === "string" ? rawAct.action : "";
      let actionName = normalizeActionName(rawName);
      if (!rawName || (!Object.hasOwn(customClips, actionName) && !ACTION_NAME_SET.has(actionName))) {
        diagnostics.push({
          path: `${actionPath}.action`,
          code: "unsupported_action",
          message: `Unsupported action "${rawName}". Did you mean ${closestActions(rawName).join(", ")}? Supported actions: ${[...ACTION_NAME_SET].join(", ")}.`
        });
        continue;
      }
      // Explicit start times are left exactly as written.
      let riseFirst: string[] = [];
      if (rawAct.startMs === undefined && !Object.hasOwn(customClips, actionName)) {
        const fitted = fitPosture(actionName, posture ?? startPosture(actionName));
        actionName = fitted.action;
        riseFirst = fitted.before;
      }
      posture = Object.hasOwn(customClips, actionName) ? "stand" : endPosture(actionName);

      let speed: number | undefined;
      if (rawAct.speed !== undefined) {
        if (!finiteNumber(rawAct.speed) || rawAct.speed < 0.5 || rawAct.speed > 2) {
          diagnostics.push({ path: `${actionPath}.speed`, code: "out_of_range", message: "speed must be a number from 0.5 to 2." });
        } else {
          speed = rawAct.speed;
        }
      }
      const effectiveSpeed = speed ?? 1;

      let blendMs: number | undefined;
      if (rawAct.blendMs !== undefined) {
        if (!finiteNumber(rawAct.blendMs) || !Number.isInteger(rawAct.blendMs) || rawAct.blendMs < 0 || rawAct.blendMs > 5000) {
          diagnostics.push({ path: `${actionPath}.blendMs`, code: "out_of_range", message: "blendMs must be an integer from 0 to 5000." });
        } else {
          blendMs = rawAct.blendMs;
        }
      }

      let actionTransitionMode: TransitionMode | undefined;
      if (rawAct.transitionMode !== undefined) {
        actionTransitionMode = validateTransitionMode(rawAct.transitionMode, `${actionPath}.transitionMode`, diagnostics);
      }
      let actionLookAt: LookAtSpec | undefined;
      if (rawAct.lookAt !== undefined) {
        actionLookAt = validateLookAtSpec(rawAct.lookAt, `${actionPath}.lookAt`, diagnostics);
      }

      let delayMs = 0;
      if (rawAct.delayMs !== undefined) {
        if (!finiteNumber(rawAct.delayMs) || !Number.isInteger(rawAct.delayMs) || rawAct.delayMs < 0 || rawAct.delayMs > 60000) {
          diagnostics.push({ path: `${actionPath}.delayMs`, code: "out_of_range", message: "delayMs must be an integer from 0 to 60000." });
        } else {
          delayMs = rawAct.delayMs;
        }
      }

      let rawStartMs: number | undefined;
      if (rawAct.startMs !== undefined) {
        if (!finiteNumber(rawAct.startMs) || !Number.isInteger(rawAct.startMs) || rawAct.startMs < 0) {
          diagnostics.push({ path: `${actionPath}.startMs`, code: "invalid_time", message: "startMs must be a non-negative integer." });
        } else {
          rawStartMs = rawAct.startMs;
        }
      }

      let explicitDurationMs: number | undefined;
      if (rawAct.durationMs !== undefined) {
        if (!finiteNumber(rawAct.durationMs) || !Number.isInteger(rawAct.durationMs) || rawAct.durationMs < 100 || rawAct.durationMs > 120000) {
          diagnostics.push({ path: `${actionPath}.durationMs`, code: "invalid_duration", message: "durationMs must be an integer from 100 to 120000." });
        } else {
          explicitDurationMs = rawAct.durationMs;
        }
      }

      if (rawAct.persist !== undefined && typeof rawAct.persist !== "boolean") {
        diagnostics.push({ path: `${actionPath}.persist`, code: "invalid_type", message: "persist must be a boolean." });
      }
      if (rawAct.toGround !== undefined && typeof rawAct.toGround !== "boolean") {
        diagnostics.push({ path: `${actionPath}.toGround`, code: "invalid_type", message: "toGround must be a boolean." });
      }

      let handoffTo: HandoffSpec | undefined;
      if (rawAct.handoffTo !== undefined) {
        const hfPath = `${actionPath}.handoffTo`;
        if (!isRecord(rawAct.handoffTo)) {
          diagnostics.push({ path: hfPath, code: "invalid_type", message: "handoffTo must be an object with actorId." });
        } else {
          hasOnlyKeys(rawAct.handoffTo, ["actorId", "propType", "propId", "atProgress"], hfPath, diagnostics);
          const startLen = diagnostics.length;
          const targetActorId =
            typeof rawAct.handoffTo.actorId === "string" && rawAct.handoffTo.actorId.trim()
              ? rawAct.handoffTo.actorId.trim()
              : "";
          if (!targetActorId) {
            diagnostics.push({ path: `${hfPath}.actorId`, code: "invalid_id", message: "handoffTo.actorId must be a non-empty string." });
          }
          if (rawAct.handoffTo.propType !== undefined) {
            if (typeof rawAct.handoffTo.propType !== "string" || !ADDON_TYPE_SET.has(rawAct.handoffTo.propType)) {
              diagnostics.push({
                path: `${hfPath}.propType`,
                code: "unsupported_addon",
                message: `Unsupported handoffTo.propType "${String(rawAct.handoffTo.propType)}".`
              });
            }
          }
          if (
            rawAct.handoffTo.propId !== undefined &&
            (typeof rawAct.handoffTo.propId !== "string" || !rawAct.handoffTo.propId.trim())
          ) {
            diagnostics.push({ path: `${hfPath}.propId`, code: "invalid_id", message: "handoffTo.propId must be a non-empty string." });
          }
          if (rawAct.handoffTo.atProgress !== undefined) {
            if (!finiteNumber(rawAct.handoffTo.atProgress) || rawAct.handoffTo.atProgress < 0 || rawAct.handoffTo.atProgress > 1) {
              diagnostics.push({
                path: `${hfPath}.atProgress`,
                code: "out_of_range",
                message: "handoffTo.atProgress must be between 0 and 1."
              });
            }
          }
          if (diagnostics.length === startLen) {
            handoffTo = {
              actorId: targetActorId,
              ...(typeof rawAct.handoffTo.propType === "string" ? { propType: rawAct.handoffTo.propType as AddonType } : {}),
              ...(typeof rawAct.handoffTo.propId === "string" ? { propId: rawAct.handoffTo.propId.trim() } : {}),
              ...(finiteNumber(rawAct.handoffTo.atProgress) ? { atProgress: rawAct.handoffTo.atProgress } : {})
            };
          }
        }
      }

      const isEntranceExit = ENTRANCE_EXIT_SET.has(actionName);
      const isTravel = isTravelActionName(actionName, effectiveLibrary);
      const meta = getMetaFromLibrary(effectiveLibrary, actionName);

      let resolvedFrom: Point2D | undefined;
      if (rawAct.from !== undefined) {
        resolvedFrom = resolvePointRef(rawAct.from, actorGroundY, true, isEntranceExit, `${actionPath}.from`);
        if (resolvedFrom) curX = resolvedFrom.x;
      }

      const startX = curX;
      if ((startX < 0 || startX > width) && !isEntranceExit) {
        diagnostics.push({
          path: actionPath,
          code: "outside_canvas",
          message: `Actor "${actorId}" is offstage (x=${startX}) before "${actionName}". Use an entrance locomotion (${ENTRANCE_EXIT_ACTIONS.join(", ")}) to enter the canvas first.`
        });
      }
      let resolvedTo: Point2D | undefined;
      let targetLabel: string | undefined;

      if (rawAct.target !== undefined && typeof rawAct.target !== "string") {
        diagnostics.push({ path: `${actionPath}.target`, code: "invalid_type", message: "target must be an anchor or target name string." });
      }

      const rawDest = rawAct.to !== undefined ? rawAct.to : rawAct.target;
      const rawDestPath = rawAct.to !== undefined ? `${actionPath}.to` : `${actionPath}.target`;
      if (typeof rawAct.target === "string") targetLabel = rawAct.target;
      else if (typeof rawAct.to === "string") targetLabel = rawAct.to;

      if (rawDest !== undefined) {
        resolvedTo = resolvePointRef(rawDest, actorGroundY, isTravel, isEntranceExit, rawDestPath);
        if (isTravel && resolvedTo && Math.abs(resolvedTo.y - actorGroundY) > 0.001) {
          diagnostics.push({
            path: rawDestPath,
            code: "non_flat_ground",
            message: `Travel locomotion "${actionName}" requires flat ground y=${actorGroundY} (got y=${resolvedTo.y}).`
          });
        }
      } else if (isTravel) {
        if (actionName === "walk-on") {
          resolvedTo = startX > width / 2 ? { ...anchors.right!, y: actorGroundY } : { ...anchors.left!, y: actorGroundY };
        } else if (actionName === "walk-off") {
          resolvedTo = curFacing < 0 ? { ...anchors["offstage-left"]!, y: actorGroundY } : { ...anchors["offstage-right"]!, y: actorGroundY };
        } else if (PURE_LOCOMOTION_SET.has(actionName)) {
          diagnostics.push({
            path: `${actionPath}.to`,
            code: "unbound_target",
            message: `Locomotion "${actionName}" requires a \`to\` or \`target\` stage anchor or point.`
          });
        } else {
          const dxSpan = clipPoseDxSpan(actionName, effectiveLibrary);
          const naturalEndX = clamp(Math.round(startX + curFacing * dxSpan * effectiveScale), 24, width - 24);
          resolvedTo = { x: naturalEndX, y: actorGroundY };
        }
      } else if (actionName === "point" || Boolean(meta?.aim)) {
        // Sign 7: auto-synthesize a forward target for aim gestures when omitted in v2
        resolvedTo = synthesizeForwardAimTarget(actionName, startX, curFacing, actorGroundY, effectiveScale, canvas, effectiveLibrary);
      }

      const endX = isTravel && resolvedTo ? resolvedTo.x : startX;
      const distance = Math.abs(endX - startX);
      const builtIn = !Object.hasOwn(customClips, actionName);
      const clip = isTravel && builtIn ? getClipFromLibrary(effectiveLibrary, actionName) : undefined;
      const stretched = isStretched(clip, distance, effectiveScale);
      const approach = stretched && APPROACH_ACTIONS.has(actionName) ? distance - clipTravelDistance(clip!, effectiveScale) : 0;

      const playedDistance = distance - approach;
      // Stretched moves take as long as the gait underneath them would.
      const pacedAs = stretched && CARRY_ACTIONS.has(actionName) ? "walk-backwards"
        : stretched && actionName !== "jog" ? GAIT_ALIASES[actionName] ?? actionName : actionName;
      let durationMs = explicitDurationMs ?? computeNaturalDurationMs(pacedAs, playedDistance, effectiveScale, effectiveSpeed, effectiveLibrary);
      // With a fixed scene length, added moves must fit inside the action's own time.
      const fixedLength = input.durationMs !== undefined;
      let approachMs = 0;
      if (approach > 0) {
        const walkMs = Math.max(500, Math.round(approach / (115 * Math.max(0.25, effectiveScale) * effectiveSpeed) * 1000));
        const split = explicitDurationMs ?? (fixedLength || rawStartMs !== undefined
          ? computeNaturalDurationMs(actionName, playedDistance, effectiveScale, effectiveSpeed, effectiveLibrary) : undefined);
        approachMs = split === undefined ? walkMs : Math.round(split * walkMs / (walkMs + computeNaturalDurationMs(actionName, playedDistance, effectiveScale, effectiveSpeed, effectiveLibrary)));
        if (split !== undefined) durationMs = Math.max(100, split - approachMs);
      }

      let direction: -1 | 1 = curFacing;
      if (isTravel && distance > 1e-6) {
        direction = travelDirection(actionName, startX, endX);
      } else if (!isTravel && resolvedTo && Math.abs(resolvedTo.x - startX) > 1e-6) {
        direction = Math.sign(resolvedTo.x - startX) as -1 | 1;
      }

      curX = endX;
      curFacing = meta?.facingChange === 180 ? (-direction as -1 | 1) : direction;

      const addonRes = normalizeActionAddon(
        actionName,
        rawAct.addon,
        typeof rawAct.persist === "boolean" ? rawAct.persist : undefined,
        sceneAddons,
        actionPath,
        diagnostics,
        effectiveLibrary
      );

      let afterCue: string | undefined;
      if (rawAct.afterCue !== undefined) {
        if (typeof rawAct.afterCue !== "string" || !rawAct.afterCue.trim()) {
          diagnostics.push({
            path: `${actionPath}.afterCue`,
            code: "invalid_cue_reference",
            message: "afterCue must be a non-empty cue name."
          });
        } else {
          afterCue = rawAct.afterCue.trim();
        }
      }

      let emitCue: string | undefined;
      if (rawAct.emitCue !== undefined) {
        if (typeof rawAct.emitCue !== "string" || !rawAct.emitCue.trim()) {
          diagnostics.push({
            path: `${actionPath}.emitCue`,
            code: "invalid_cue_name",
            message: "emitCue must be a non-empty cue name."
          });
        } else {
          emitCue = rawAct.emitCue.trim();
        }
      }

      let emitCueAt: string | undefined;
      if (rawAct.emitCueAt !== undefined) {
        if (typeof rawAct.emitCueAt !== "string" || !rawAct.emitCueAt.trim()) {
          diagnostics.push({
            path: `${actionPath}.emitCueAt`,
            code: "invalid_cue_marker",
            message: 'emitCueAt must be "start", "end", or a clip marker name.'
          });
        } else {
          emitCueAt = rawAct.emitCueAt.trim();
        }
      }

      let actionGaze: GazeTarget | undefined;
      if (rawAct.gaze !== undefined) {
        actionGaze = validateGazeTarget(rawAct.gaze, `${actionPath}.gaze`, diagnostics);
      }

      let sayText: string | undefined;
      if (rawAct.say !== undefined) {
        if (typeof rawAct.say !== "string" || !rawAct.say.trim()) {
          diagnostics.push({ path: `${actionPath}.say`, code: "invalid_type", message: "action.say must be a non-empty string." });
        } else {
          sayText = rawAct.say.trim();
        }
      }

      let thinkText: string | undefined;
      if (rawAct.think !== undefined) {
        if (typeof rawAct.think !== "string" || !rawAct.think.trim()) {
          diagnostics.push({ path: `${actionPath}.think`, code: "invalid_type", message: "action.think must be a non-empty string." });
        } else {
          thinkText = rawAct.think.trim();
        }
      }

      let badgeText: string | undefined;
      if (rawAct.badge !== undefined) {
        if (typeof rawAct.badge !== "string" || !rawAct.badge.trim()) {
          diagnostics.push({ path: `${actionPath}.badge`, code: "invalid_type", message: "action.badge must be a non-empty string." });
        } else {
          badgeText = rawAct.badge.trim();
        }
      }

      const cueOffsetMs = emitCue
        ? computeCueOffsetMs(actionName, durationMs, effectiveSpeed, emitCueAt, actionPath, diagnostics, effectiveLibrary)
        : durationMs;

      const node: PendingActionNode = {
        actorIdx: compiledActorsDraft.length,
        actionIdx: actorNodes.length,
        path: actionPath,
        action: actionName,
        ...(rawStartMs !== undefined ? { rawStartMs } : {}),
        durationMs,
        delayMs,
        ...(resolvedFrom ? { from: resolvedFrom } : {}),
        ...(resolvedTo ? { to: resolvedTo } : {}),
        ...(targetLabel ? { target: targetLabel } : {}),
        ...(actionGaze !== undefined ? { gaze: actionGaze } : {}),
        ...(speed !== undefined ? { speed } : {}),
        ...(blendMs !== undefined ? { blendMs } : {}),
        ...(actionTransitionMode !== undefined ? { transitionMode: actionTransitionMode } : {}),
        ...(actionLookAt !== undefined ? { lookAt: actionLookAt } : {}),
        ...(afterCue !== undefined ? { afterCue } : {}),
        ...(emitCue !== undefined ? { emitCue } : {}),
        ...(emitCueAt !== undefined ? { emitCueAt } : {}),
        cueOffsetMs,
        ...(rawAct.addon !== undefined ? { addon: rawAct.addon as ChoreographAddonInput } : {}),
        ...(addonRes.persist ? { persist: true } : {}),
        ...(handoffTo !== undefined ? { handoffTo } : {}),
        ...(rawAct.toGround === true ? { toGround: true } : {}),
        ...(sayText !== undefined ? { say: sayText } : {}),
        ...(thinkText !== undefined ? { think: thinkText } : {}),
        ...(badgeText !== undefined ? { badge: badgeText } : {}),
        startMs: 0,
        endMs: 0
      };

      // Standing up, sitting down and walking up take over the original start timing;
      // the action follows straight after them.
      const addFirst = (lead: { action: string; durationMs: number; from?: Point2D; to?: Point2D }): void => {
        const first: PendingActionNode = {
          actorIdx: node.actorIdx,
          actionIdx: node.actionIdx,
          path: actionPath,
          action: lead.action,
          ...(node.rawStartMs !== undefined ? { rawStartMs: node.rawStartMs } : {}),
          durationMs: lead.durationMs,
          delayMs: node.delayMs,
          ...(lead.from ? { from: lead.from } : {}),
          ...(lead.to ? { to: lead.to } : {}),
          ...(actionGaze !== undefined ? { gaze: actionGaze } : {}),
          ...(speed !== undefined ? { speed } : {}),
          ...(node.blendMs !== undefined ? { blendMs: node.blendMs } : {}),
          ...(actionTransitionMode !== undefined ? { transitionMode: actionTransitionMode } : {}),
          ...(actionLookAt !== undefined ? { lookAt: actionLookAt } : {}),
          ...(node.afterCue !== undefined ? { afterCue: node.afterCue } : {}),
          cueOffsetMs: lead.durationMs,
          startMs: 0,
          endMs: 0
        };
        actorNodes.push(first);
        allNodes.push(first);
        node.actionIdx += 1;
        node.delayMs = 0;
        delete node.rawStartMs;
        delete node.from;
        delete node.afterCue;
        delete node.blendMs;
      };
      for (const move of riseFirst) {
        const moveMs = computeNaturalDurationMs(move, 0, effectiveScale, effectiveSpeed, effectiveLibrary);
        if (fixedLength) {
          if (node.durationMs - moveMs < 500) break;
          node.durationMs -= moveMs;
          node.cueOffsetMs = Math.min(node.cueOffsetMs, node.durationMs);
        }
        addFirst({ action: move, durationMs: moveMs });
      }
      if (approach > 0) {
        addFirst({
          action: "walk",
          durationMs: approachMs,
          ...(resolvedFrom ? { from: resolvedFrom } : {}),
          to: { x: startX + Math.sign(endX - startX) * approach, y: actorGroundY }
        });
      }

      actorNodes.push(node);
      allNodes.push(node);
    }

    compiledActorsDraft.push({
      id: actorId,
      ...(typeof rawActor.label === "string" ? { label: rawActor.label } : {}),
      x: initialX,
      groundY: actorGroundY,
      color: actorColor,
      ...(accessory !== undefined ? { accessory } : {}),
      ...(accentColor !== undefined ? { accentColor } : {}),
      scale: userScale,
      zIndex,
      ...(actorDepth !== undefined ? { depth: actorDepth } : {}),
      facing: initialFacing,
      ...(actorGaze !== undefined ? { gaze: actorGaze } : {}),
      ...(actorLivingMotion !== undefined ? { livingMotion: actorLivingMotion } : {}),
      ...(actorTransitionMode !== undefined ? { transitionMode: actorTransitionMode } : {}),
      ...(actorLayers !== undefined ? { layers: actorLayers } : {}),
      ...(actorLookAt !== undefined ? { lookAt: actorLookAt } : {}),
      nodes: actorNodes
    });
  }

  // Pass 2: Resolve cue emitters, check missing/duplicate/cyclic cues, and compute exact timestamps
  const cueEmitters = new Map<string, PendingActionNode>();
  for (const node of allNodes) {
    if (!node.emitCue) continue;
    if (cueEmitters.has(node.emitCue)) {
      diagnostics.push({
        path: `${node.path}.emitCue`,
        code: "duplicate_cue",
        message: `Cue "${node.emitCue}" is already emitted by another action; cue names must be unique.`
      });
    } else {
      cueEmitters.set(node.emitCue, node);
    }
  }

  for (const node of allNodes) {
    if (node.afterCue && !cueEmitters.has(node.afterCue)) {
      diagnostics.push({
        path: `${node.path}.afterCue`,
        code: "invalid_cue_reference",
        message: `Unknown cue "${node.afterCue}". Emit it from an action via emitCue.`
      });
    }
    if (node.handoffTo) {
      const senderId = compiledActorsDraft[node.actorIdx]?.id;
      if (!seenActorIds.has(node.handoffTo.actorId)) {
        diagnostics.push({
          path: `${node.path}.handoffTo.actorId`,
          code: "unknown_handoff_actor",
          message: `Unknown handoffTo actorId "${node.handoffTo.actorId}".`
        });
      } else if (node.handoffTo.actorId === senderId) {
        diagnostics.push({
          path: `${node.path}.handoffTo.actorId`,
          code: "invalid_handoff_target",
          message: `handoffTo.actorId cannot reference the same actor "${senderId}".`
        });
      }
    }
  }

  if (diagnostics.length === 0) {
    const state = new Map<PendingActionNode, "visiting" | "visited">();
    const reportedCycleNodes = new Set<PendingActionNode>();

    const dependenciesOf = (node: PendingActionNode): PendingActionNode[] => {
      const deps: PendingActionNode[] = [];
      const actorDraft = compiledActorsDraft[node.actorIdx]!;
      if (node.actionIdx > 0 && node.rawStartMs === undefined) {
        deps.push(actorDraft.nodes[node.actionIdx - 1]!);
      }
      if (node.afterCue) {
        const emitter = cueEmitters.get(node.afterCue);
        if (emitter) deps.push(emitter);
      }
      return deps;
    };

    const visit = (node: PendingActionNode, stack: PendingActionNode[]): void => {
      const curState = state.get(node);
      if (curState === "visited") return;
      if (curState === "visiting") {
        const cycleStart = stack.indexOf(node);
        const cycleSlice = cycleStart >= 0 ? stack.slice(cycleStart) : [node];
        for (const cyc of cycleSlice) {
          if (cyc.afterCue && !reportedCycleNodes.has(cyc)) {
            reportedCycleNodes.add(cyc);
            diagnostics.push({
              path: `${cyc.path}.afterCue`,
              code: "cyclic_cue_dependency",
              message: `Cyclic cue dependency detected involving cue "${cyc.afterCue}".`
            });
          }
        }
        return;
      }

      state.set(node, "visiting");
      stack.push(node);
      for (const dep of dependenciesOf(node)) {
        visit(dep, stack);
      }
      stack.pop();

      const actorDraft = compiledActorsDraft[node.actorIdx]!;
      const prevEnd = node.actionIdx > 0 ? actorDraft.nodes[node.actionIdx - 1]!.endMs : 0;
      if (node.rawStartMs !== undefined) {
        node.startMs = node.rawStartMs;
      } else if (node.afterCue) {
        const emitter = cueEmitters.get(node.afterCue)!;
        const cueTimeMs = emitter.startMs + emitter.cueOffsetMs;
        node.startMs = Math.round(Math.max(prevEnd, cueTimeMs) + node.delayMs);
      } else {
        node.startMs = Math.round(prevEnd + node.delayMs);
      }
      node.endMs = node.startMs + node.durationMs;
      state.set(node, "visited");
    };

    for (const node of allNodes) {
      visit(node, []);
    }
    // A fixed scene length leaves no room to make anyone wait.
    if (alignPartners(compiledActorsDraft, width, effectiveLibrary, input.durationMs === undefined)) {
      state.clear();
      for (const node of allNodes) {
        visit(node, []);
      }
    }
  }

  // Validate optional camera track / auto-director
  let resolvedCamera: CameraSpec | undefined;
  if (input.camera !== undefined) {
    if (input.camera === "auto-director") {
      resolvedCamera = "auto-director";
    } else if (Array.isArray(input.camera)) {
      const kfs: CameraKeyframe[] = [];
      for (let i = 0; i < input.camera.length; i++) {
        const rawKf = input.camera[i];
        const kfPath = `$.camera[${i}]`;
        if (!isRecord(rawKf)) {
          diagnostics.push({ path: kfPath, code: "invalid_type", message: "Each camera keyframe must be an object." });
          continue;
        }
        hasOnlyKeys(
          rawKf,
          ["timeMs", "atCue", "x", "y", "zoom", "followActor", "framing", "holdMs", "ease"],
          kfPath,
          diagnostics
        );
        const startLen = diagnostics.length;
        if (rawKf.timeMs !== undefined && (!finiteNumber(rawKf.timeMs) || rawKf.timeMs < 0)) {
          diagnostics.push({ path: `${kfPath}.timeMs`, code: "invalid_time", message: "camera.timeMs must be a non-negative finite number." });
        }
        if (rawKf.atCue !== undefined) {
          if (typeof rawKf.atCue !== "string" || !rawKf.atCue.trim()) {
            diagnostics.push({ path: `${kfPath}.atCue`, code: "invalid_cue_reference", message: "camera.atCue must be a non-empty string." });
          }
        }
        for (const coord of ["x", "y"] as const) {
          if (rawKf[coord] !== undefined && !finiteNumber(rawKf[coord])) {
            diagnostics.push({ path: `${kfPath}.${coord}`, code: "invalid_number", message: `camera.${coord} must be a finite number.` });
          }
        }
        if (rawKf.zoom !== undefined && (!finiteNumber(rawKf.zoom) || rawKf.zoom < 0.5 || rawKf.zoom > 3.0)) {
          diagnostics.push({ path: `${kfPath}.zoom`, code: "out_of_range", message: "camera.zoom must be a finite number from 0.5 to 3.0." });
        }
        if (rawKf.followActor !== undefined) {
          if (typeof rawKf.followActor !== "string" || !rawKf.followActor.trim()) {
            diagnostics.push({ path: `${kfPath}.followActor`, code: "invalid_id", message: "camera.followActor must be a non-empty actor id." });
          } else if (!seenActorIds.has(rawKf.followActor.trim())) {
            diagnostics.push({
              path: `${kfPath}.followActor`,
              code: "unknown_camera_actor",
              message: `Unknown camera.followActor "${rawKf.followActor.trim()}".`
            });
          }
        }
        if (rawKf.framing !== undefined && (typeof rawKf.framing !== "string" || !CAMERA_FRAMING_SET.has(rawKf.framing))) {
          diagnostics.push({
            path: `${kfPath}.framing`,
            code: "invalid_enum",
            message: 'camera.framing must be "center", "thirds-left", or "thirds-right".'
          });
        }
        if (rawKf.holdMs !== undefined && (!finiteNumber(rawKf.holdMs) || rawKf.holdMs < 0)) {
          diagnostics.push({ path: `${kfPath}.holdMs`, code: "out_of_range", message: "camera.holdMs must be a non-negative finite number." });
        }
        if (rawKf.ease !== undefined && (typeof rawKf.ease !== "string" || !CAMERA_EASE_SET.has(rawKf.ease))) {
          diagnostics.push({
            path: `${kfPath}.ease`,
            code: "invalid_enum",
            message: 'camera.ease must be "inOut", "linear", or "cut".'
          });
        }
        if (diagnostics.length === startLen) {
          kfs.push({
            ...(finiteNumber(rawKf.timeMs) ? { timeMs: rawKf.timeMs } : {}),
            ...(typeof rawKf.atCue === "string" ? { atCue: rawKf.atCue.trim() } : {}),
            ...(finiteNumber(rawKf.x) ? { x: rawKf.x } : {}),
            ...(finiteNumber(rawKf.y) ? { y: rawKf.y } : {}),
            ...(finiteNumber(rawKf.zoom) ? { zoom: rawKf.zoom } : {}),
            ...(typeof rawKf.followActor === "string" ? { followActor: rawKf.followActor.trim() } : {}),
            ...(typeof rawKf.framing === "string" ? { framing: rawKf.framing as CameraFraming } : {}),
            ...(finiteNumber(rawKf.holdMs) ? { holdMs: rawKf.holdMs } : {}),
            ...(typeof rawKf.ease === "string" ? { ease: rawKf.ease as CameraEase } : {})
          });
        }
      }
      resolvedCamera = kfs;
    } else {
      diagnostics.push({
        path: "$.camera",
        code: "invalid_type",
        message: 'camera must be "auto-director" or an array of CameraKeyframe objects.'
      });
    }
  }

  // Validate optional top-level editorial callouts
  let resolvedCallouts: CalloutSpec[] | undefined;
  if (input.callouts !== undefined) {
    if (!Array.isArray(input.callouts)) {
      diagnostics.push({ path: "$.callouts", code: "invalid_type", message: "callouts must be an array of CalloutSpec objects." });
    } else {
      const items: CalloutSpec[] = [];
      for (let i = 0; i < input.callouts.length; i++) {
        const rawC = input.callouts[i];
        const cPath = `$.callouts[${i}]`;
        if (!isRecord(rawC)) {
          diagnostics.push({ path: cPath, code: "invalid_type", message: "Each callout must be an object." });
          continue;
        }
        hasOnlyKeys(
          rawC,
          ["id", "kind", "text", "actorId", "startMs", "durationMs", "atCue", "tone", "icon"],
          cPath,
          diagnostics
        );
        const startLen = diagnostics.length;
        if (rawC.id !== undefined && (typeof rawC.id !== "string" || !rawC.id.trim())) {
          diagnostics.push({ path: `${cPath}.id`, code: "invalid_id", message: "callout.id must be a non-empty string." });
        }
        if (rawC.kind !== undefined && (typeof rawC.kind !== "string" || !CALLOUT_KIND_SET.has(rawC.kind))) {
          diagnostics.push({
            path: `${cPath}.kind`,
            code: "invalid_enum",
            message: 'callout.kind must be "speech", "thought", "status", or "caption".'
          });
        }
        if (typeof rawC.text !== "string" || !rawC.text.trim()) {
          diagnostics.push({ path: `${cPath}.text`, code: "invalid_type", message: "callout.text must be a non-empty string." });
        }
        if (rawC.actorId !== undefined) {
          if (typeof rawC.actorId !== "string" || !rawC.actorId.trim()) {
            diagnostics.push({ path: `${cPath}.actorId`, code: "invalid_id", message: "callout.actorId must be a non-empty actor id." });
          } else if (!seenActorIds.has(rawC.actorId.trim())) {
            diagnostics.push({
              path: `${cPath}.actorId`,
              code: "unknown_callout_actor",
              message: `Unknown callout.actorId "${rawC.actorId.trim()}".`
            });
          }
        }
        if (rawC.startMs !== undefined && (!finiteNumber(rawC.startMs) || rawC.startMs < 0)) {
          diagnostics.push({ path: `${cPath}.startMs`, code: "invalid_time", message: "callout.startMs must be a non-negative finite number." });
        }
        if (rawC.durationMs !== undefined && (!finiteNumber(rawC.durationMs) || rawC.durationMs <= 0)) {
          diagnostics.push({ path: `${cPath}.durationMs`, code: "invalid_duration", message: "callout.durationMs must be a positive finite number." });
        }
        if (rawC.atCue !== undefined && (typeof rawC.atCue !== "string" || !rawC.atCue.trim())) {
          diagnostics.push({ path: `${cPath}.atCue`, code: "invalid_cue_reference", message: "callout.atCue must be a non-empty string." });
        }
        if (rawC.tone !== undefined && (typeof rawC.tone !== "string" || !CALLOUT_TONE_SET.has(rawC.tone))) {
          diagnostics.push({
            path: `${cPath}.tone`,
            code: "invalid_enum",
            message: 'callout.tone must be "neutral", "accent", "success", "warning", or "danger".'
          });
        }
        if (rawC.icon !== undefined && (typeof rawC.icon !== "string" || !CALLOUT_ICON_SET.has(rawC.icon))) {
          diagnostics.push({
            path: `${cPath}.icon`,
            code: "invalid_enum",
            message: 'callout.icon must be "alert", "check", "info", "spark", or "metric".'
          });
        }
        if (diagnostics.length === startLen) {
          items.push({
            ...(typeof rawC.id === "string" ? { id: rawC.id.trim() } : {}),
            ...(typeof rawC.kind === "string" ? { kind: rawC.kind as CalloutKind } : {}),
            text: (rawC.text as string).trim(),
            ...(typeof rawC.actorId === "string" ? { actorId: rawC.actorId.trim() } : {}),
            ...(finiteNumber(rawC.startMs) ? { startMs: rawC.startMs } : {}),
            ...(finiteNumber(rawC.durationMs) ? { durationMs: rawC.durationMs } : {}),
            ...(typeof rawC.atCue === "string" ? { atCue: rawC.atCue.trim() } : {}),
            ...(typeof rawC.tone === "string" ? { tone: rawC.tone as CalloutTone } : {}),
            ...(typeof rawC.icon === "string" ? { icon: rawC.icon as CalloutIcon } : {})
          });
        }
      }
      if (items.length > 0) resolvedCallouts = items;
    }
  }

  if (diagnostics.length > 0) {
    return { valid: false, diagnostics };
  }

  let maxTimelineEndMs = 0;
  for (const actorDraft of compiledActorsDraft) {
    let lastEnd = 0;
    for (const node of actorDraft.nodes) {
      if (node.startMs < lastEnd) {
        diagnostics.push({
          path: `${node.path}.startMs`,
          code: "overlapping_actions",
          message: `Action "${node.action}" starts at ${node.startMs}ms before previous action ends at ${lastEnd}ms.`
        });
      }
      lastEnd = Math.max(lastEnd, node.endMs);
      maxTimelineEndMs = Math.max(maxTimelineEndMs, node.endMs);
      if (node.say || node.think || node.badge) {
        maxTimelineEndMs = Math.max(maxTimelineEndMs, node.startMs + Math.max(MIN_CALLOUT_DURATION_MS, node.durationMs));
      }
    }
  }
  if (resolvedCallouts && !finiteNumber(input.durationMs)) {
    for (const c of resolvedCallouts) {
      const cStart = c.startMs ?? (c.atCue && cueEmitters.has(c.atCue) ? cueEmitters.get(c.atCue)!.startMs + cueEmitters.get(c.atCue)!.cueOffsetMs : 0);
      const cDur = Math.max(MIN_CALLOUT_DURATION_MS, c.durationMs ?? 1500);
      maxTimelineEndMs = Math.max(maxTimelineEndMs, Math.round(cStart + cDur));
    }
  }

  let durationMs: number;
  if (finiteNumber(input.durationMs)) {
    durationMs = input.durationMs;
    for (const node of allNodes) {
      if (node.endMs > durationMs) {
        diagnostics.push({
          path: node.path,
          code: "action_exceeds_duration",
          message: `Action "${node.action}" ends at ${node.endMs}ms after animation durationMs (${durationMs}ms).`
        });
      }
    }
  } else {
    durationMs = maxTimelineEndMs > 0 ? clamp(Math.ceil(maxTimelineEndMs), 300, 120000) : 1000;
  }

  if (diagnostics.length > 0) {
    return { valid: false, diagnostics };
  }

  const compiledActors: CompiledActorSpec[] = compiledActorsDraft.map((actorDraft) => ({
    id: actorDraft.id,
    ...(actorDraft.label !== undefined ? { label: actorDraft.label } : {}),
    x: actorDraft.x,
    groundY: actorDraft.groundY,
    color: actorDraft.color,
    ...(actorDraft.accessory !== undefined ? { accessory: actorDraft.accessory } : {}),
    ...(actorDraft.accentColor !== undefined ? { accentColor: actorDraft.accentColor } : {}),
    scale: actorDraft.scale,
    zIndex: actorDraft.zIndex,
    ...(actorDraft.depth !== undefined ? { depth: actorDraft.depth } : {}),
    facing: actorDraft.facing,
    ...(actorDraft.gaze !== undefined ? { gaze: typeof actorDraft.gaze === "object" ? { ...actorDraft.gaze } : actorDraft.gaze } : {}),
    ...(actorDraft.livingMotion !== undefined ? { livingMotion: structuredClone(actorDraft.livingMotion) } : {}),
    ...(actorDraft.transitionMode !== undefined ? { transitionMode: actorDraft.transitionMode } : {}),
    ...(actorDraft.layers !== undefined ? { layers: actorDraft.layers.map((l) => ({ ...l })) } : {}),
    ...(actorDraft.lookAt !== undefined ? { lookAt: structuredClone(actorDraft.lookAt) } : {}),
    actions: actorDraft.nodes.map((node): ResolvedActorAction => ({
      action: node.action,
      startMs: node.startMs,
      durationMs: node.durationMs,
      ...(node.from ? { from: { ...node.from } } : {}),
      ...(node.to ? { to: { ...node.to } } : {}),
      ...(node.target !== undefined ? { target: node.target } : {}),
      ...(node.gaze !== undefined ? { gaze: typeof node.gaze === "object" ? { ...node.gaze } : node.gaze } : {}),
      ...(node.speed !== undefined ? { speed: node.speed } : {}),
      ...(node.blendMs !== undefined ? { blendMs: node.blendMs } : {}),
      ...(node.transitionMode !== undefined ? { transitionMode: node.transitionMode } : {}),
      ...(node.lookAt !== undefined ? { lookAt: structuredClone(node.lookAt) } : {}),
      ...(node.afterCue !== undefined ? { afterCue: node.afterCue } : {}),
      ...(node.emitCue !== undefined ? { emitCue: node.emitCue } : {}),
      ...(node.emitCueAt !== undefined ? { emitCueAt: node.emitCueAt } : {}),
      ...(node.addon !== undefined ? { addon: node.addon } : {}),
      ...(node.persist ? { persist: true } : {}),
      ...(node.handoffTo !== undefined ? { handoffTo: { ...node.handoffTo } } : {}),
      ...(node.toGround ? { toGround: true } : {}),
      ...(node.say !== undefined ? { say: node.say } : {}),
      ...(node.think !== undefined ? { think: node.think } : {}),
      ...(node.badge !== undefined ? { badge: node.badge } : {})
    }))
  }));

  const primary = compiledActors[0]!;
  const spec: AnimationSpecV2 = {
    version: CONTRACT_VERSION_V2,
    canvas,
    durationMs,
    groundY: sceneGroundY,
    ...(theme && Object.keys(theme).length > 0 ? { theme } : {}),
    addons: sceneAddons,
    ...(Object.keys(customAnchorsRaw).length > 0 ? { anchors: customAnchorsRaw } : {}),
    actor: {
      id: primary.id,
      ...(primary.label !== undefined ? { label: primary.label } : {}),
      x: primary.x,
      groundY: primary.groundY,
      color: primary.color,
      ...(primary.accessory !== undefined ? { accessory: primary.accessory } : {}),
      ...(primary.accentColor !== undefined ? { accentColor: primary.accentColor } : {}),
      scale: primary.scale,
      zIndex: primary.zIndex,
      ...(primary.depth !== undefined ? { depth: primary.depth } : {}),
      facing: primary.facing,
      ...(primary.gaze !== undefined ? { gaze: typeof primary.gaze === "object" ? { ...primary.gaze } : primary.gaze } : {}),
      ...(primary.livingMotion !== undefined ? { livingMotion: structuredClone(primary.livingMotion) } : {}),
      ...(primary.transitionMode !== undefined ? { transitionMode: primary.transitionMode } : {}),
      ...(primary.layers !== undefined ? { layers: primary.layers.map((l) => ({ ...l })) } : {}),
      ...(primary.lookAt !== undefined ? { lookAt: structuredClone(primary.lookAt) } : {})
    },
    ...(isRecord(input.prop) ? { prop: structuredClone(input.prop as unknown as PropSpec) } : {}),
    ...(resolvedStageProps ? { stageProps: resolvedStageProps.map((sp) => ({ ...sp })) } : {}),
    ...(rawCustomMotions ? { customMotions: structuredClone(rawCustomMotions) } : {}),
    ...(resolvedCamera !== undefined
      ? { camera: typeof resolvedCamera === "string" ? resolvedCamera : resolvedCamera.map((kf) => ({ ...kf })) }
      : {}),
    ...(spotlight !== undefined ? { spotlight } : {}),
    ...(resolvedCallouts ? { callouts: resolvedCallouts.map((c) => ({ ...c })) } : {}),
    ...(sceneLivingMotion !== undefined ? { livingMotion: structuredClone(sceneLivingMotion) } : {}),
    ...(sceneTransitionMode !== undefined ? { transitionMode: sceneTransitionMode } : {}),
    ...(sceneLayers !== undefined ? { layers: sceneLayers.map((l) => ({ ...l })) } : {}),
    ...(sceneLookAt !== undefined ? { lookAt: structuredClone(sceneLookAt) } : {}),
    ...(sceneMotionAccents !== undefined ? { motionAccents: structuredClone(sceneMotionAccents) } : {}),
    actors: compiledActors,
    actions: primary.actions.map((act) => structuredClone(act))
  };

  const program: CompiledAnimation = {
    contractVersion: CONTRACT_VERSION_V2,
    spec
  };
  const events = markerEvents(spec, effectiveLibrary);
  if (events.length > 0) program.events = events;

  return {
    valid: true,
    diagnostics: [],
    spec,
    program,
    anchors
  };
}

export function validateV2Animation(input: unknown): ValidationResult {
  const res = choreographAnimation(input);
  return { valid: res.valid, diagnostics: res.diagnostics };
}

export function compileV2Animation(input: unknown): CompileResult {
  const res = choreographAnimation(input);
  if (!res.valid || !res.program) {
    return { valid: false, diagnostics: res.diagnostics };
  }
  return { valid: true, diagnostics: [], program: res.program };
}

// ============================================================================
// Multi-Actor V2 Deterministic Sampler
// ============================================================================

interface ActorActionTrajectory {
  item: ResolvedActorAction;
  index: number;
  startX: number;
  endX: number;
  direction: -1 | 1;
  afterFacing: -1 | 1;
  isTravel: boolean;
  startElevationY: number;
  endElevationY: number;
  clipGroundY: number;
  descendsToGround: boolean;
  pointTarget?: Point2D;
  addonEnabled: boolean;
  addonOverrides?: AddonConfig[];
  addonMergeDefaults: boolean;
  addonPersist: boolean;
  fallbackDefaultAddons?: AddonConfig[];
}

interface ElevationPropSpan {
  sourceIdx: number;
  throughIdx: number;
  persistsAfterEnd: boolean;
  propId: string;
  propType: AddonType;
  doubleSided?: boolean;
  doubleSidedX?: number;
  doubleSidedWidth?: number;
  topLandingWidth?: number;
}

interface ResolvedHandoff {
  senderActorIdx: number;
  senderTrajIdx: number;
  receiverActorIdx: number;
  recvStartIdx: number;
  recvEndIdx: number;
  propType: AddonType;
  propId: string;
  enterStartMs: number;
  releaseMs: number;
  catchMs: number;
  chainEndMs: number;
  persist: boolean;
  overrideCfg?: AddonConfig;
}

interface RawActorPose {
  action: ActionName | "idle";
  x: number;
  groundY: number;
  head: Point2D;
  segments: Segment[];
  facing: number;
  articulated: boolean;
  activeIndex: number;
  prevCompletedIndex: number;
  nextPendingIndex: number;
}

// Waiting figures let their arms hang rather than keeping the idle clip's held-out hands or a walk's
// last swing. Raised or reaching arms stay as they are.
function relaxArms(pose: RawActorPose, scale: number): RawActorPose {
  const facing = Math.max(-1, Math.min(1, pose.facing));
  const segments = pose.segments.map((segment) => ({ ...segment }));
  for (const [side, outward, forward] of [["left", -1, -0.22], ["right", 1, 0.12]] as const) {
    const upper = segments.find((segment) => segment.id === `${side}-upper-arm`);
    const fore = segments.find((segment) => segment.id === `${side}-forearm`);
    if (!upper || !fore || fore.y2 - upper.y1 < 34 * scale) continue;
    const angle = facing * forward + (1 - Math.abs(facing)) * outward * 0.14;
    const upperLength = Math.hypot(upper.x2 - upper.x1, upper.y2 - upper.y1);
    const foreLength = Math.hypot(fore.x2 - fore.x1, fore.y2 - fore.y1);
    upper.x2 = upper.x1 + Math.sin(angle) * upperLength;
    upper.y2 = upper.y1 + Math.cos(angle) * upperLength;
    fore.x1 = upper.x2;
    fore.y1 = upper.y2;
    fore.x2 = fore.x1 + Math.sin(angle + facing * 0.18) * foreLength;
    fore.y2 = fore.y1 + Math.cos(angle + facing * 0.18) * foreLength;
  }
  return { ...pose, segments };
}

const wrapAngle = (angle: number): number => Math.atan2(Math.sin(angle), Math.cos(angle));

const followsDirectly = (previous: ActorActionTrajectory, next: ActorActionTrajectory): boolean =>
  previous.item.startMs + previous.item.durationMs === next.item.startMs;

// The v1 engine keeps planted feet still and limbs full length where the stock clips do not.
// Back-to-back actions it plays share one group, so it also handles the joins between them.
function groupV1Trajectories(
  trajectories: readonly ActorActionTrajectory[],
  library: MotionClipLibrary,
  scale: number
): (ActorActionTrajectory[] | undefined)[] {
  const groups: (ActorActionTrajectory[] | undefined)[] = [];
  trajectories.forEach((traj, i) => {
    const action = traj.item.action;
    const plays = V1_ENGINE_ACTIONS.has(action) || action === "jog"
      || (Object.hasOwn(GAIT_ALIASES, action) && traj.isTravel && isStretched(library.clips[action], Math.abs(traj.endX - traj.startX), scale));
    if (!plays || library.clips[action] !== RUNTIME_MOTION_LIBRARY.clips[action]) {
      groups.push(undefined);
      return;
    }
    const previous = trajectories[i - 1];
    const joined = groups[i - 1];
    if (previous && joined && followsDirectly(previous, traj) && previous.clipGroundY === traj.clipGroundY
      && !previous.descendsToGround && !traj.descendsToGround) {
      joined.push(traj);
      groups.push(joined);
    } else {
      groups.push([traj]);
    }
  });
  return groups;
}

// Samples v1 in a right-facing, unit-scale frame and maps it onto the actor. The uniform
// scale and mirror keep planted feet planted.
function sampleV1Pose(
  group: readonly ActorActionTrajectory[],
  traj: ActorActionTrajectory,
  progress: number,
  priorFacing: -1 | 1,
  groundY: number,
  scale: number,
  sceneDurationMs: number
): Pick<RawActorPose, "x" | "head" | "segments" | "facing" | "articulated"> {
  const first = group[0]!;
  const last = group[group.length - 1]!;
  const originX = 500;
  const originY = 400;
  const targets: Record<string, Point2D> = {};
  const actions: AnimationAction[] = group.map((t, i) => {
    const timed = { action: GAIT_ALIASES[t.item.action] ?? t.item.action, startMs: t.item.startMs - first.item.startMs, durationMs: t.item.durationMs };
    const to = t.isTravel ? { x: t.endX, y: groundY } : t.pointTarget;
    if (t.item.action === "wave" || !to) return timed;
    targets[`t${i}`] = { x: originX + priorFacing * (to.x - first.startX) / scale, y: originY + (to.y - groundY) / scale };
    return { ...timed, target: `t${i}` };
  });
  const groupEndMs = last.item.startMs + last.item.durationMs - first.item.startMs;
  // v1 holds a final point. Add a follow-up so the arm lowers when the scene carries on.
  if (last.item.action === "point" && first.item.startMs + groupEndMs < sceneDurationMs) {
    actions.push({ action: "wave", startMs: groupEndMs, durationMs: 1000 });
  }
  const frame = sampleAnimation({
    contractVersion: CONTRACT_VERSION,
    spec: {
      version: CONTRACT_VERSION,
      // Above 1000px the v1 sampler switches to motion clips.
      canvas: { width: 1000, height: 450, fps: 30 },
      durationMs: actions.reduce((end, a) => Math.max(end, a.startMs + a.durationMs), 0),
      actor: { x: originX, groundY: originY },
      targets,
      actions
    }
  }, traj.item.startMs - first.item.startMs + progress * traj.item.durationMs);
  const x = (value: number): number => first.startX + priorFacing * (value - originX) * scale;
  const y = (value: number): number => groundY + (value - originY) * scale;
  return {
    x: x(frame.x),
    head: { x: x(frame.head.x), y: y(frame.head.y) },
    segments: frame.segments.map((s) => ({ id: s.id, x1: x(s.x1), y1: y(s.y1), x2: x(s.x2), y2: y(s.y2) })),
    facing: traj.direction,
    articulated: true
  };
}

// A turn inside v1 leaves its legs labelled the other way round from the clips. Pair them by
// position so the blend doesn't walk the feet past each other.
function pairLegsByPosition(prior: RawActorPose, next: RawActorPose): RawActorPose {
  const footGap = (segments: readonly Segment[]): number => ["left-shin", "right-shin"].reduce((sum, id) =>
    sum + Math.abs((segments.find((s) => s.id === id)?.x2 ?? 0) - (next.segments.find((s) => s.id === id)?.x2 ?? 0)), 0);
  const exchanged = exchangeLegs(prior.segments);
  return footGap(exchanged) < footGap(prior.segments) - 0.5 ? { ...prior, segments: exchanged } : prior;
}

function extractPoseKinematics(pose: RawActorPose, effectiveScale: number) {
  const byId = new Map(pose.segments.map((s) => [s.id, s]));
  const torso = byId.get("torso")!;
  const pelvis = { x: torso.x1, y: torso.y1 };
  const chest = { x: torso.x2, y: torso.y2 };
  const torsoDx = chest.x - pelvis.x;
  const torsoDy = chest.y - pelvis.y;
  const tLen = Math.hypot(torsoDx, torsoDy) || 45 * effectiveScale;
  const tAngle = Math.atan2(torsoDx, -torsoDy);
  const neckDx = pose.head.x - chest.x;
  const neckDy = pose.head.y - chest.y;
  const nLen = Math.hypot(neckDx, neckDy) || 20.5 * effectiveScale;
  const nRel = wrapAngle(Math.atan2(neckDx, -neckDy) - tAngle);

  const arm = (side: "left" | "right") => {
    const ua = byId.get(`${side}-upper-arm`)!;
    const fa = byId.get(`${side}-forearm`)!;
    const shOff = { x: ua.x1 - chest.x, y: ua.y1 - chest.y };
    const uDx = ua.x2 - ua.x1;
    const uDy = ua.y2 - ua.y1;
    const uLen = Math.hypot(uDx, uDy) || 28 * effectiveScale;
    const uAngle = Math.atan2(uDx, uDy);
    const fDx = fa.x2 - fa.x1;
    const fDy = fa.y2 - fa.y1;
    const fLen = Math.hypot(fDx, fDy) || 28 * effectiveScale;
    const bend = wrapAngle(Math.atan2(fDx, fDy) - uAngle);
    return { shOff, uLen, uAngle, fLen, bend };
  };

  const leg = (side: "left" | "right") => {
    const th = byId.get(`${side}-thigh`)!;
    const sh = byId.get(`${side}-shin`)!;
    const hipOff = { x: th.x1 - pelvis.x, y: th.y1 - pelvis.y };
    const tDx = th.x2 - th.x1;
    const tDy = th.y2 - th.y1;
    const l1 = Math.hypot(tDx, tDy) || 36 * effectiveScale;
    const l1Angle = Math.atan2(tDx, tDy);
    const sDx = sh.x2 - sh.x1;
    const sDy = sh.y2 - sh.y1;
    const l2 = Math.hypot(sDx, sDy) || 36 * effectiveScale;
    const kneeBend = wrapAngle(Math.atan2(sDx, sDy) - l1Angle);
    return { hipOff, tLen: l1, tAngle: l1Angle, sLen: l2, kneeBend };
  };

  return {
    x: pose.x,
    pelvis,
    torsoLen: tLen,
    torsoAngle: tAngle,
    neckLen: nLen,
    neckRel: nRel,
    leftArm: arm("left"),
    rightArm: arm("right"),
    leftLeg: leg("left"),
    rightLeg: leg("right"),
    facing: pose.facing
  };
}

function solveTwoBoneFloorClamp(
  rootPt: Point2D,
  jointFk: Point2D,
  endFk: Point2D,
  l1: number,
  l2: number,
  floorY: number,
  defaultBranch: number
): { joint: Point2D; end: Point2D } {
  if (endFk.y <= floorY) return { joint: jointFk, end: endFk };
  const target = { x: endFk.x, y: floorY };
  const dx = target.x - rootPt.x;
  const dy = target.y - rootPt.y;
  const rawD = Math.hypot(dx, dy) || 1e-9;
  const d = Math.max(Math.abs(l1 - l2) + 1e-6, Math.min(l1 + l2 - 1e-6, rawD));
  const ux = dx / rawD;
  const uy = dy / rawD;
  const a = (l1 * l1 - l2 * l2 + d * d) / (2 * d);
  const h = Math.sqrt(Math.max(0, l1 * l1 - a * a));
  const perp = { x: uy, y: -ux };
  const dot = (jointFk.x - rootPt.x) * perp.x + (jointFk.y - rootPt.y) * perp.y;
  const branch = Math.abs(dot) > 1e-6 ? Math.sign(dot) : defaultBranch;
  return {
    joint: { x: rootPt.x + ux * a + perp.x * h * branch, y: rootPt.y + uy * a + perp.y * h * branch },
    end: { x: rootPt.x + ux * d, y: rootPt.y + uy * d }
  };
}

// Two-bone IK for a leg, bending the knee to the same side as `hint` (or forward).
function solveLeg(hip: Point2D, ankle: Point2D, l1: number, l2: number, hint: Point2D, facing: number): { knee: Point2D; ankle: Point2D } {
  const rawD = Math.hypot(ankle.x - hip.x, ankle.y - hip.y) || 1e-9;
  const d = Math.max(Math.abs(l1 - l2) + 1e-6, Math.min(l1 + l2 - 1e-6, rawD));
  const ux = (ankle.x - hip.x) / rawD;
  const uy = (ankle.y - hip.y) / rawD;
  const along = (l1 * l1 - l2 * l2 + d * d) / (2 * d);
  const h = Math.sqrt(Math.max(0, l1 * l1 - along * along));
  const side = (hint.x - hip.x) * uy - (hint.y - hip.y) * ux;
  const branch = Math.abs(side) > 1e-6 ? Math.sign(side) : facing >= 0 ? 1 : -1;
  return {
    knee: { x: hip.x + ux * along + uy * h * branch, y: hip.y + uy * along - ux * h * branch },
    ankle: { x: hip.x + ux * d, y: hip.y + uy * d }
  };
}

// The clip's upper body over walking legs, at the clip's own hip height so its hands stay put.
function walkUnder(clip: Pick<RawActorPose, "head" | "segments">, walk: Pick<RawActorPose, "x" | "head" | "segments" | "facing">): { head: Point2D; segments: Segment[] } {
  const clipHip = clip.segments.find((s) => s.id === "torso")!;
  const walkHip = walk.segments.find((s) => s.id === "torso")!;
  const dx = walkHip.x1 - clipHip.x1;
  const dy = clipHip.y1 - walkHip.y1;
  const moved = new Map(clip.segments.filter((s) => !/-(thigh|shin)$/.test(s.id)).map((s) => [s.id, { ...s, x1: s.x1 + dx, x2: s.x2 + dx }]));
  for (const side of ["left", "right"] as const) {
    const thigh = walk.segments.find((s) => s.id === `${side}-thigh`)!;
    const shin = walk.segments.find((s) => s.id === `${side}-shin`)!;
    const hip = { x: thigh.x1, y: thigh.y1 + dy };
    // Knees bend forward; taking the side from the walk flips it on deep crouches.
    const leg = solveLeg(hip, { x: shin.x2, y: shin.y2 }, Math.hypot(thigh.x2 - thigh.x1, thigh.y2 - thigh.y1),
      Math.hypot(shin.x2 - shin.x1, shin.y2 - shin.y1), { x: hip.x + walk.facing, y: hip.y }, walk.facing);
    moved.set(thigh.id, { id: thigh.id, x1: hip.x, y1: hip.y, x2: leg.knee.x, y2: leg.knee.y });
    moved.set(shin.id, { id: shin.id, x1: leg.knee.x, y1: leg.knee.y, x2: leg.ankle.x, y2: leg.ankle.y });
  }
  return { head: { x: clip.head.x + dx, y: clip.head.y }, segments: walk.segments.map((s) => moved.get(s.id) ?? s) };
}

const legOf = (pose: RawActorPose, side: "left" | "right", part: "thigh" | "shin"): Segment =>
  pose.segments.find((s) => s.id === `${side}-${part}`)!;

const isStanding = (pose: RawActorPose, scale: number): boolean => pose.groundY - legOf(pose, "left", "thigh").y1 > 40 * scale;

// Feet that must move between two standing poses, biggest move first.
function steppingFeet(prior: RawActorPose, next: RawActorPose, scale: number): ("left" | "right")[] {
  const floorY = next.groundY;
  if (!isStanding(prior, scale) || !isStanding(next, scale)) return [];
  const gap = (side: "left" | "right"): number => Math.abs(legOf(prior, side, "shin").x2 - legOf(next, side, "shin").x2);
  return (["left", "right"] as const)
    .filter((side) => gap(side) > 4 * scale
      && floorY - legOf(prior, side, "shin").y2 <= 1.5 * scale
      && floorY - legOf(next, side, "shin").y2 <= 1.5 * scale)
    .sort((a, b) => gap(b) - gap(a));
}

// Lifts and places those feet one after the other instead of letting a blend drag them.
// Only the offset at the join is eased away, so the next move keeps its own footwork.
function stepThroughSeam(
  blended: RawActorPose,
  prior: RawActorPose,
  start: RawActorPose,
  curr: RawActorPose,
  feet: readonly ("left" | "right")[],
  u: number,
  scale: number
): RawActorPose {
  const floorY = curr.groundY;
  const targets = (["left", "right"] as const).map((side) => {
    const a = legOf(prior, side, "shin");
    const b = legOf(start, side, "shin");
    const c = legOf(curr, side, "shin");
    const order = feet.indexOf(side);
    if (order < 0 && (floorY - a.y2 > 1.5 * scale || floorY - b.y2 > 1.5 * scale)) return undefined;
    const s = order < 0 ? u : clamp01(u * feet.length - order);
    const rest = 1 - s * s * s * (s * (s * 6 - 15) + 10);
    const lift = order < 0 ? 0 : Math.sin(Math.PI * s) * Math.min(9 * scale, Math.abs(b.x2 - a.x2) * 0.35);
    return { x: c.x2 + (a.x2 - b.x2) * rest, y: Math.min(floorY, c.y2 + (a.y2 - b.y2) * rest - lift) };
  });
  const legs = (["left", "right"] as const).map((side, i) => {
    const thigh = legOf(blended, side, "thigh");
    const shin = legOf(blended, side, "shin");
    const target = targets[i] ?? { x: shin.x2, y: shin.y2 };
    return { side, thigh, shin, target, l1: Math.hypot(thigh.x2 - thigh.x1, thigh.y2 - thigh.y1), l2: Math.hypot(shin.x2 - shin.x1, shin.y2 - shin.y1) };
  });
  // Lower the body just enough for a wide step to stay in reach.
  const drop = Math.max(0, ...legs.map(({ thigh, target, l1, l2 }) => {
    const reach = (l1 + l2) * 0.999;
    const dx = Math.min(reach, Math.abs(target.x - thigh.x1));
    return target.y - Math.sqrt(reach * reach - dx * dx) - thigh.y1;
  }));
  const down = (s: Segment): Segment => ({ ...s, y1: s.y1 + drop, y2: s.y2 + drop });
  const solved = new Map<string, Segment>();
  for (const { side, thigh, target, l1, l2, shin } of legs) {
    const hip = { x: thigh.x1, y: thigh.y1 + drop };
    const leg = solveLeg(hip, target, l1, l2, { x: thigh.x2, y: thigh.y2 + drop }, blended.facing);
    solved.set(thigh.id, { id: thigh.id, x1: hip.x, y1: hip.y, x2: leg.knee.x, y2: leg.knee.y });
    solved.set(shin.id, { id: shin.id, x1: leg.knee.x, y1: leg.knee.y, x2: leg.ankle.x, y2: leg.ankle.y });
  }
  return {
    ...blended,
    head: { x: blended.head.x, y: blended.head.y + drop },
    segments: blended.segments.map((s) => solved.get(s.id) ?? down(s))
  };
}
function inertializeActorPose(
  prior: RawActorPose,
  start: RawActorPose,
  curr: RawActorPose,
  w: number,
  effectiveScale: number
): RawActorPose {
  const Kp = extractPoseKinematics(prior, effectiveScale);
  const Ks = extractPoseKinematics(start, effectiveScale);
  const Kc = extractPoseKinematics(curr, effectiveScale);
  const inertVal = (p: number, s: number, c: number): number => c + w * (p - s);
  const inertLen = (p: number, s: number, c: number): number =>
    Math.max(Math.min(p, s, c), Math.min(Math.max(p, s, c), c + w * (p - s)));
  const inertAng = (p: number, s: number, c: number): number => c + w * wrapAngle(p - s);

  const floorY = curr.groundY;
  const blendedFacing = clamp(inertVal(Kp.facing, Ks.facing, Kc.facing), -1, 1);
  const dirSign = Math.sign(blendedFacing) || 1;
  const pelvis = {
    x: inertVal(Kp.pelvis.x, Ks.pelvis.x, Kc.pelvis.x),
    y: Math.min(floorY, inertVal(Kp.pelvis.y, Ks.pelvis.y, Kc.pelvis.y))
  };

  const evalLeg = (side: "leftLeg" | "rightLeg") => {
    const lp = Kp[side];
    const ls = Ks[side];
    const lc = Kc[side];
    const hipPt = {
      x: pelvis.x + inertVal(lp.hipOff.x, ls.hipOff.x, lc.hipOff.x),
      y: Math.min(floorY, pelvis.y + inertVal(lp.hipOff.y, ls.hipOff.y, lc.hipOff.y))
    };
    const l1 = inertLen(lp.tLen, ls.tLen, lc.tLen);
    const l2 = inertLen(lp.sLen, ls.sLen, lc.sLen);
    const ang1 = inertAng(lp.tAngle, ls.tAngle, lc.tAngle);
    const bend = inertAng(lp.kneeBend, ls.kneeBend, lc.kneeBend);
    const kneeFk = { x: hipPt.x + Math.sin(ang1) * l1, y: hipPt.y + Math.cos(ang1) * l1 };
    const ankleFk = { x: kneeFk.x + Math.sin(ang1 + bend) * l2, y: kneeFk.y + Math.cos(ang1 + bend) * l2 };
    return { hipPt, ...solveTwoBoneFloorClamp(hipPt, kneeFk, ankleFk, l1, l2, floorY, dirSign) };
  };

  let lLeg = evalLeg("leftLeg");
  let rLeg = evalLeg("rightLeg");
  const kneeExcess = Math.max(0, lLeg.joint.y - floorY, rLeg.joint.y - floorY);
  if (kneeExcess > 0) {
    pelvis.y -= kneeExcess;
    lLeg = evalLeg("leftLeg");
    rLeg = evalLeg("rightLeg");
  }

  const tLen = inertLen(Kp.torsoLen, Ks.torsoLen, Kc.torsoLen);
  const tAng = inertAng(Kp.torsoAngle, Ks.torsoAngle, Kc.torsoAngle);
  const chest = { x: pelvis.x + Math.sin(tAng) * tLen, y: pelvis.y - Math.cos(tAng) * tLen };
  const nLen = inertLen(Kp.neckLen, Ks.neckLen, Kc.neckLen);
  const nWorld = tAng + inertAng(Kp.neckRel, Ks.neckRel, Kc.neckRel);
  const headPt = { x: chest.x + Math.sin(nWorld) * nLen, y: chest.y - Math.cos(nWorld) * nLen };

  const evalArm = (side: "leftArm" | "rightArm") => {
    const ap = Kp[side];
    const as = Ks[side];
    const ac = Kc[side];
    const shPt = {
      x: chest.x + inertVal(ap.shOff.x, as.shOff.x, ac.shOff.x),
      y: Math.min(floorY, chest.y + inertVal(ap.shOff.y, as.shOff.y, ac.shOff.y))
    };
    const l1 = inertLen(ap.uLen, as.uLen, ac.uLen);
    const l2 = inertLen(ap.fLen, as.fLen, ac.fLen);
    const ang1 = inertAng(ap.uAngle, lsOrAc(as.uAngle), ac.uAngle);
    const bend = inertAng(ap.bend, as.bend, ac.bend);
    const elbowFk = { x: shPt.x + Math.sin(ang1) * l1, y: shPt.y + Math.cos(ang1) * l1 };
    const handFk = { x: elbowFk.x + Math.sin(ang1 + bend) * l2, y: elbowFk.y + Math.cos(ang1 + bend) * l2 };
    return { shPt, ...solveTwoBoneFloorClamp(shPt, elbowFk, handFk, l1, l2, floorY, -dirSign) };
  };

  function lsOrAc(v: number): number {
    return v;
  }

  const lArm = evalArm("leftArm");
  const rArm = evalArm("rightArm");

  const outSegments: Segment[] = [
    { id: "torso", x1: pelvis.x, y1: pelvis.y, x2: chest.x, y2: chest.y },
    { id: "left-upper-arm", x1: lArm.shPt.x, y1: lArm.shPt.y, x2: lArm.joint.x, y2: lArm.joint.y },
    { id: "left-forearm", x1: lArm.joint.x, y1: lArm.joint.y, x2: lArm.end.x, y2: lArm.end.y },
    { id: "right-upper-arm", x1: rArm.shPt.x, y1: rArm.shPt.y, x2: rArm.joint.x, y2: rArm.joint.y },
    { id: "right-forearm", x1: rArm.joint.x, y1: rArm.joint.y, x2: rArm.end.x, y2: rArm.end.y },
    { id: "left-thigh", x1: lLeg.hipPt.x, y1: lLeg.hipPt.y, x2: lLeg.joint.x, y2: lLeg.joint.y },
    { id: "left-shin", x1: lLeg.joint.x, y1: lLeg.joint.y, x2: lLeg.end.x, y2: lLeg.end.y },
    { id: "right-thigh", x1: rLeg.hipPt.x, y1: rLeg.hipPt.y, x2: rLeg.joint.x, y2: rLeg.joint.y },
    { id: "right-shin", x1: rLeg.joint.x, y1: rLeg.joint.y, x2: rLeg.end.x, y2: rLeg.end.y }
  ];

  return {
    ...curr,
    x: inertVal(Kp.x, Ks.x, Kc.x),
    head: headPt,
    segments: outSegments,
    facing: blendedFacing,
    articulated: Boolean(curr.articulated || (w > 0.5 && prior.articulated))
  };
}

function buildActorTrajectories(
  actor: CompiledActorSpec,
  sceneAddons: "auto" | "none",
  library: MotionClipLibrary,
  effectiveScale: number,
  canvasWidth: number
): ActorActionTrajectory[] {
  const noopDiagnostics: Diagnostic[] = [];
  let curX = actor.x;
  let curFacing: -1 | 1 = actor.facing;
  let curElevationY = 0;
  const trajectories: ActorActionTrajectory[] = [];

  for (let i = 0; i < actor.actions.length; i++) {
    const item = actor.actions[i]!;
    const clip = getClipFromLibrary(library, item.action);
    const meta = getMetaFromLibrary(library, item.action);
    const isTravel = isTravelActionName(item.action, library);
    let startX = item.from ? item.from.x : curX;
    let endX = isTravel ? (item.to?.x ?? startX) : startX;
    const distance = Math.abs(endX - startX);
    let direction: -1 | 1 = curFacing;
    if (isTravel && distance > 1e-6) {
      direction = travelDirection(item.action, startX, endX);
    } else if (!isTravel && item.to && Math.abs(item.to.x - startX) > 1e-6) {
      direction = Math.sign(item.to.x - startX) as -1 | 1;
    }

    // Keep in-place clips with deep backward run-ups (e.g., kick-ball) strictly inside [0..canvasWidth]
    if (!isTravel && clip?.poseKeys?.length) {
      let minLocalX = 0;
      let maxLocalX = 0;
      for (const kf of clip.poseKeys) {
        const p = kf.pose;
        const f = clamp(p.facing ?? 1, -1, 1);
        const candidates = [p.dx ?? 0, p.lFoot?.x ?? 0, p.rFoot?.x ?? 0];
        for (const cx of candidates) {
          const sx = f * cx;
          if (sx < minLocalX) minLocalX = sx;
          if (sx > maxLocalX) maxLocalX = sx;
        }
      }
      if (minLocalX < -80) {
        const backMargin = (Math.abs(minLocalX) + 27) * effectiveScale;
        const fwdMargin = (Math.max(0, maxLocalX) + 24) * effectiveScale;
        const clampedX =
          direction > 0
            ? clamp(startX, backMargin, Math.max(backMargin, canvasWidth - fwdMargin))
            : clamp(startX, fwdMargin, Math.max(fwdMargin, canvasWidth - backMargin));
        startX = clampedX;
        endX = clampedX;
      }
    }

    const afterFacing: -1 | 1 = meta?.facingChange === 180 ? (-direction as -1 | 1) : direction;
    curX = endX;
    curFacing = afterFacing;

    // Persistent elevation tracking (stairs-up / step-up / climb-ledge -> elevated stance -> stairs-down / climb-down / toGround)
    const { startLift, endLift } = measureClipElevationEndpoints(clip);
    const startLiftPx = startLift * effectiveScale;
    const endLiftPx = endLift * effectiveScale;
    const startElevationY = curElevationY;
    let clipGroundY = actor.groundY - curElevationY;
    let endElevationY = curElevationY;
    let descendsToGround = false;

    if (startLiftPx > 6 * effectiveScale && endLiftPx <= 2 * effectiveScale) {
      const targetAfter = Math.max(0, curElevationY - startLiftPx);
      clipGroundY = actor.groundY - targetAfter;
      endElevationY = targetAfter;
    } else if (endLiftPx > 6 * effectiveScale && startLiftPx <= 2 * effectiveScale) {
      clipGroundY = actor.groundY - curElevationY;
      endElevationY = curElevationY + endLiftPx;
    } else if (item.toGround === true && curElevationY > 0) {
      clipGroundY = actor.groundY - curElevationY;
      endElevationY = 0;
      descendsToGround = true;
    }
    curElevationY = Math.max(0, endElevationY);

    const addonNorm = normalizeActionAddon(item.action, item.addon, item.persist, sceneAddons, "$", noopDiagnostics, library);
    const fallbackDefaultAddons = clipDefaultPropFallbackAddons(item.action, library);
    trajectories.push({
      item,
      index: i,
      startX,
      endX,
      direction,
      afterFacing,
      isTravel,
      startElevationY,
      endElevationY: curElevationY,
      clipGroundY,
      descendsToGround,
      ...(!isTravel && item.to ? { pointTarget: item.to } : {}),
      addonEnabled: addonNorm.enabled,
      ...(addonNorm.overrides !== undefined ? { addonOverrides: addonNorm.overrides } : {}),
      addonMergeDefaults: addonNorm.mergeDefaults,
      addonPersist: addonNorm.persist,
      ...(fallbackDefaultAddons !== undefined ? { fallbackDefaultAddons } : {})
    });
  }

  return trajectories;
}

function toAdjacentAddonContext(traj: ActorActionTrajectory): AdjacentActionContext {
  return {
    action: traj.item.action,
    ...(traj.addonOverrides !== undefined ? { addons: traj.addonOverrides } : {}),
    mergeDefaults: traj.addonMergeDefaults
  };
}

function extractStageIdsForTrajectory(traj: ActorActionTrajectory): Set<string> {
  if (!traj.addonEnabled) return new Set<string>();
  const baseDefaults = defaultAddonsForAction(traj.item.action);
  const defaults = baseDefaults.length > 0 ? baseDefaults : (traj.fallbackDefaultAddons ?? []);
  const configs =
    traj.addonOverrides === undefined
      ? defaults
      : traj.addonMergeDefaults
        ? [...defaults, ...traj.addonOverrides]
        : traj.addonOverrides;
  const ids = new Set<string>();
  for (const cfg of configs) {
    const def = PROP_DEFINITIONS[cfg.type];
    if ((cfg.socket ?? def.socket) === "stage") {
      ids.add(cfg.id ?? cfg.type);
    }
  }
  return ids;
}

function resolveSceneStageProps(
  spec: AnimationSpecV2,
  anchors: Record<string, Point2D>,
  sceneGroundY: number
): {
  addons: SampledAddon[];
  ids: Set<string>;
  types: Set<AddonType>;
  targets: Map<string, { type: AddonType; x: number; y: number; width: number; height: number; flipX?: boolean }>;
} {
  const addons: SampledAddon[] = [];
  const ids = new Set<string>();
  const types = new Set<AddonType>();
  const targets = new Map<string, { type: AddonType; x: number; y: number; width: number; height: number; flipX?: boolean }>();
  if (!spec.stageProps || spec.stageProps.length === 0) {
    return { addons, ids, types, targets };
  }
  const themeAccent = spec.theme?.accentColor;
  for (const sp of spec.stageProps) {
    const def = PROP_DEFINITIONS[sp.type];
    const sc = sp.scale ?? 1;
    const width = Number(((sp.width ?? def.defaultSize.w) * sc).toFixed(3));
    const height = Number(((sp.height ?? def.defaultSize.h) * sc).toFixed(3));
    const anchorPt = sp.anchor ? anchors[sp.anchor] : undefined;
    const rawX =
      sp.x !== undefined
        ? anchorPt
          ? anchorPt.x + sp.x
          : sp.x
        : anchorPt
          ? anchorPt.x - width / 2
          : anchors.center!.x - width / 2;
    const rawY =
      sp.y !== undefined
        ? sp.y
        : sp.anchor && ELEVATED_STAGE_ANCHORS.has(sp.anchor) && anchorPt
          ? anchorPt.y - height / 2
          : sceneGroundY - height;
    const flipX = sp.facing === "left" && ASYMMETRIC_FLIP_TYPES.has(sp.type);
    const hinge: "left" | "right" | undefined =
      sp.type === "door"
        ? sp.facing === "left"
          ? "left"
          : "right"
        : sp.type === "stairs"
          ? "right"
          : undefined;
    const color =
      sp.color ??
      (themeAccent && def.defaultColor.toLowerCase() === "#b11f4b" ? themeAccent : def.defaultColor);

    const sampled: SampledAddon = {
      id: sp.id,
      type: sp.type,
      layer: sp.layer ?? "back",
      x: Number(rawX.toFixed(3)),
      y: Number(rawY.toFixed(3)),
      width,
      height,
      rotation: 0,
      scale: 1,
      opacity: 1,
      color,
      ...(hinge !== undefined ? { hinge } : {}),
      ...(flipX ? { flipX: true } : {}),
      ...(sp.text !== undefined ? { text: sp.text } : {})
    };
    addons.push(sampled);
    ids.add(sp.id);
    types.add(sp.type);
    const box = { type: sp.type, x: sampled.x, y: sampled.y, width: sampled.width, height: sampled.height, ...(flipX ? { flipX: true } : {}) };
    targets.set(sp.id, box);
    if (!targets.has(sp.type)) targets.set(sp.type, box);
  }
  return { addons, ids, types, targets };
}

function resolveActorElevationSpans(
  trajectories: readonly ActorActionTrajectory[],
  sceneStagePropTypes: ReadonlySet<AddonType>,
  sceneStagePropIds: ReadonlySet<string>,
  effectiveScale: number
): ElevationPropSpan[] {
  const spans: ElevationPropSpan[] = [];
  for (let i = 0; i < trajectories.length; i++) {
    const traj = trajectories[i]!;
    if (traj.endElevationY <= traj.startElevationY || !traj.addonEnabled) continue;
    const defaults = defaultAddonsForAction(traj.item.action);
    const stageProp = defaults.find((cfg) => cfg.type === "stairs" || cfg.type === "ledge");
    if (!stageProp) continue;
    const propId = stageProp.id ?? stageProp.type;
    if (sceneStagePropTypes.has(stageProp.type) || sceneStagePropIds.has(propId)) continue;

    let throughIdx = i;
    for (let j = i + 1; j < trajectories.length; j++) {
      const next = trajectories[j]!;
      if (next.startElevationY <= 0) break;
      throughIdx = j;
      if (next.endElevationY <= 0) break;
    }
    if (throughIdx > i) {
      const endTraj = trajectories[throughIdx]!;
      const hasExplicitStairsWidth = Boolean(
        traj.addonOverrides?.some((ov) => (ov.id === propId || ov.type === "stairs") && ov.width !== undefined)
      );
      const isSameDirPlatform =
        stageProp.type === "stairs" &&
        traj.item.action === "stairs-up" &&
        endTraj.item.action === "stairs-down" &&
        endTraj.direction === traj.direction &&
        !hasExplicitStairsWidth;
      let doubleSidedFields: Pick<ElevationPropSpan, "doubleSided" | "doubleSidedX" | "doubleSidedWidth" | "topLandingWidth"> = {};
      if (isSameDirPlatform) {
        const spanDistLocal = Math.abs(endTraj.startX - traj.startX) / Math.max(0.2, effectiveScale);
        const sideW = 66;
        const doubleSidedX = 46;
        const topLandingWidth = Math.max(36, Math.round(spanDistLocal + 41 - (doubleSidedX + sideW)));
        doubleSidedFields = {
          doubleSided: true,
          doubleSidedX,
          topLandingWidth,
          doubleSidedWidth: sideW * 2 + topLandingWidth
        };
      }
      spans.push({
        sourceIdx: i,
        throughIdx,
        persistsAfterEnd: endTraj.endElevationY > 0,
        propId,
        propType: stageProp.type,
        ...doubleSidedFields
      });
    }
  }
  return spans;
}

function withDoubleSidedStairsOverride(
  overrides: readonly AddonConfig[] | undefined,
  span: ElevationPropSpan | undefined
): AddonConfig[] | undefined {
  if (!span?.doubleSided) return overrides ? [...overrides] : undefined;
  const patch: AddonConfig = {
    id: span.propId,
    type: "stairs",
    ...(span.doubleSidedX !== undefined ? { x: span.doubleSidedX } : {}),
    ...(span.doubleSidedWidth !== undefined ? { width: span.doubleSidedWidth } : {}),
    doubleSided: true,
    ...(span.topLandingWidth !== undefined ? { topLandingWidth: span.topLandingWidth } : {})
  };
  if (!overrides || overrides.length === 0) return [patch];
  let replaced = false;
  const merged = overrides.map((ov) => {
    if (!replaced && (ov.id === span.propId || (ov.id === undefined && ov.type === "stairs"))) {
      replaced = true;
      return { ...patch, ...ov, doubleSided: ov.doubleSided ?? true };
    }
    return ov;
  });
  if (!replaced) merged.push(patch);
  return merged;
}

function handPointForPose(pose: RawActorPose, socket: AddonSocket): Point2D {
  const seg = (id: string): Segment | undefined => pose.segments.find((s) => s.id === id);
  const rFore = seg("right-forearm");
  const lFore = seg("left-forearm");
  if (socket === "bothHands" && rFore && lFore) {
    return { x: (rFore.x2 + lFore.x2) / 2, y: (rFore.y2 + lFore.y2) / 2 };
  }
  if (socket === "lHand" && lFore) return { x: lFore.x2, y: lFore.y2 };
  if (rFore) return { x: rFore.x2, y: rFore.y2 };
  if (lFore) return { x: lFore.x2, y: lFore.y2 };
  return { x: pose.x, y: pose.groundY - 70 };
}

function handoffPropCenterForPose(
  pose: RawActorPose,
  socket: AddonSocket,
  propType: AddonType,
  width: number,
  height: number,
  unit: number
): Point2D {
  const pt = handPointForPose(pose, socket);
  if (propType !== "card") return pt;
  const facing = pose.facing < 0 ? -1 : 1;
  const headR = 16.5 * unit;
  const cx = pt.x + facing * Math.max(4 * unit, width * 0.32);
  let cy = pt.y + 3 * unit;
  if (Math.abs(cx - pose.head.x) < headR + width / 2 + 6 * unit) {
    const minCardCenterY = pose.head.y + headR + height / 2 + 4 * unit;
    if (cy < minCardCenterY) cy = minCardCenterY;
  }
  return { x: cx, y: cy };
}

const RECEIVING_CHAIN_ACTIONS = new Set<string>(["catch", "present-card", "reveal", "hold-sign", "hand-over"]);

function resolveCrossActorHandoffs(
  actors: readonly CompiledActorSpec[],
  trajectoriesByActor: readonly (readonly ActorActionTrajectory[])[]
): ResolvedHandoff[] {
  const handoffs: ResolvedHandoff[] = [];
  const actorIndexById = new Map(actors.map((a, idx) => [a.id, idx]));

  for (let senderActorIdx = 0; senderActorIdx < actors.length; senderActorIdx++) {
    const senderTrajs = trajectoriesByActor[senderActorIdx]!;
    for (let senderTrajIdx = 0; senderTrajIdx < senderTrajs.length; senderTrajIdx++) {
      const sTraj = senderTrajs[senderTrajIdx]!;
      let targetActorIdx: number | undefined;
      let explicitSpec = sTraj.item.handoffTo;

      if (explicitSpec) {
        targetActorIdx = actorIndexById.get(explicitSpec.actorId);
      } else if (sTraj.item.action === "hand-over" && sTraj.item.emitCue) {
        // Implicit cue-linked handoff when hand-over emits a cue consumed by another actor's catch/present-card
        for (let otherIdx = 0; otherIdx < actors.length; otherIdx++) {
          if (otherIdx === senderActorIdx) continue;
          const otherTrajs = trajectoriesByActor[otherIdx]!;
          const match = otherTrajs.find(
            (t) => t.item.afterCue === sTraj.item.emitCue && RECEIVING_CHAIN_ACTIONS.has(t.item.action)
          );
          if (match) {
            targetActorIdx = otherIdx;
            break;
          }
        }
      }

      if (targetActorIdx === undefined || targetActorIdx === senderActorIdx) continue;
      const recvTrajs = trajectoriesByActor[targetActorIdx]!;
      if (recvTrajs.length === 0) continue;

      const senderDefaults = defaultAddonsForAction(sTraj.item.action);
      const propType: AddonType =
        explicitSpec?.propType ??
        sTraj.addonOverrides?.[0]?.type ??
        senderDefaults[0]?.type ??
        "card";
      const propId = explicitSpec?.propId ?? sTraj.addonOverrides?.[0]?.id ?? propType;
      const releaseProgress =
        explicitSpec?.atProgress ??
        senderDefaults[0]?.flight?.from ??
        0.571;
      const enterFrac = senderDefaults[0]?.enterAt ?? 0.08;
      const enterStartMs = sTraj.item.startMs + enterFrac * sTraj.item.durationMs;
      const releaseMs = sTraj.item.startMs + releaseProgress * sTraj.item.durationMs;

      // Locate receiving action on receiver actor
      let recvStartIdx = -1;
      if (sTraj.item.emitCue) {
        recvStartIdx = recvTrajs.findIndex((t) => t.item.afterCue === sTraj.item.emitCue);
      }
      if (recvStartIdx < 0) {
        recvStartIdx = recvTrajs.findIndex(
          (t) => t.item.startMs >= sTraj.item.startMs && RECEIVING_CHAIN_ACTIONS.has(t.item.action)
        );
      }
      if (recvStartIdx < 0) {
        recvStartIdx = recvTrajs.findIndex((t) => t.item.startMs + t.item.durationMs > releaseMs);
      }
      if (recvStartIdx < 0) continue;

      // Extend receiving chain across consecutive catch -> present-card / reveal / matching prop actions
      let recvEndIdx = recvStartIdx;
      for (let j = recvStartIdx + 1; j < recvTrajs.length; j++) {
        const nxt = recvTrajs[j]!;
        const nxtDefaults = defaultAddonsForAction(nxt.item.action);
        const matchesProp =
          nxtDefaults.some((d) => d.type === propType || (d.id ?? d.type) === propId) ||
          Boolean(nxt.addonOverrides?.some((d) => d.type === propType || d.id === propId));
        if (matchesProp) {
          recvEndIdx = j;
        } else {
          break;
        }
      }

      const recvFirst = recvTrajs[recvStartIdx]!;
      const recvLast = recvTrajs[recvEndIdx]!;
      const rawCatchMs =
        recvFirst.item.action === "catch"
          ? recvFirst.item.startMs + 0.276 * recvFirst.item.durationMs
          : recvFirst.item.startMs;
      const catchMs = Math.max(releaseMs + 60, rawCatchMs);
      const chainEndMs = recvLast.item.startMs + recvLast.item.durationMs;
      const persist = Boolean(sTraj.addonPersist || recvLast.addonPersist);
      const overrideCfg =
        sTraj.addonOverrides?.find((c) => c.type === propType || c.id === propId) ??
        recvFirst.addonOverrides?.find((c) => c.type === propType || c.id === propId) ??
        recvLast.addonOverrides?.find((c) => c.type === propType || c.id === propId);

      handoffs.push({
        senderActorIdx,
        senderTrajIdx,
        receiverActorIdx: targetActorIdx,
        recvStartIdx,
        recvEndIdx,
        propType,
        propId,
        enterStartMs,
        releaseMs,
        catchMs,
        chainEndMs,
        persist,
        ...(overrideCfg ? { overrideCfg } : {})
      });
    }
  }

  return handoffs;
}

export function sampleAnimationV2(
  program: CompiledAnimation,
  timeMs: number,
  mode: PlaybackMode = "normal"
): SampledFrame {
  if (typeof timeMs !== "number" || !Number.isFinite(timeMs)) {
    throw new TypeError("timeMs must be a finite number.");
  }
  if (mode !== "normal" && mode !== "reduced" && mode !== "static") {
    throw new TypeError('mode must be "normal", "reduced", or "static".');
  }

  const spec = program.spec as AnimationSpecV2;
  const requestedPlayheadT = mode === "normal" ? Math.min(spec.durationMs, Math.max(0, timeMs)) : spec.durationMs;
  const sceneAddonsMode: "auto" | "none" = spec.addons ?? "auto";
  const effectiveLibrary = buildEffectiveMotionLibrary(spec.customMotions);
  const sceneGroundY = spec.groundY ?? Math.round(spec.canvas.height * 0.82);
  const sceneAnchors = resolveStageAnchors(spec.canvas, sceneGroundY, spec.anchors);
  const sceneStage = resolveSceneStageProps(spec, sceneAnchors, sceneGroundY);

  interface ActorRuntimeCtx {
    actorIndex: number;
    actor: CompiledActorSpec;
    effectiveScale: number;
    trajectories: ActorActionTrajectory[];
    themeAccentColor?: string;
    elevationSpans: ElevationPropSpan[];
    sampleIdleClip: (rootX: number, facing: -1 | 1, progress: number, elevationY: number) => RawActorPose;
    sampleTrajectoryClip: (traj: ActorActionTrajectory, progress: number) => RawActorPose;
    poseAtTrajectoryProgress: (traj: ActorActionTrajectory) => (p: number) => AddonPoseSnapshot;
    sampleRawAt: (t: number) => RawActorPose;
    sampleBlendedAt: (evalTime: number, depth: number) => RawActorPose;
  }

  const actorContexts: ActorRuntimeCtx[] = spec.actors.map((actor, actorIndex) => {
    const baseRigScale = actorRigBaseScale(spec.canvas.width, actor.groundY, actor.actions);
    const effectiveScale = Math.max(0.2, baseRigScale * actor.scale);
    const trajectories = buildActorTrajectories(actor, sceneAddonsMode, effectiveLibrary, effectiveScale, spec.canvas.width);
    const themeAccentColor = actor.accentColor ?? spec.theme?.accentColor;
    const elevationSpans = resolveActorElevationSpans(trajectories, sceneStage.types, sceneStage.ids, effectiveScale);
    const v1Groups = groupV1Trajectories(trajectories, effectiveLibrary, effectiveScale);
    const strideFits = new WeakMap<ActorActionTrajectory, ReturnType<typeof fitStride>>();

    const sampleIdleClip = (rootX: number, facing: -1 | 1, progress: number, elevationY: number): RawActorPose => {
      const effGroundY = actor.groundY - Math.max(0, elevationY);
      const clip = sampleClipMotion(effectiveLibrary, {
        action: "idle",
        clipId: "idle",
        progress: clamp01(progress),
        startX: rootX,
        endX: rootX,
        groundY: effGroundY,
        facing,
        scale: effectiveScale
      });
      return {
        action: "idle",
        x: clip.rootX,
        groundY: actor.groundY,
        head: clip.headPoint!,
        segments: clip.segments!,
        facing: clip.facing ?? facing,
        articulated: Boolean(clip.articulated),
        activeIndex: -1,
        prevCompletedIndex: -1,
        nextPendingIndex: -1
      };
    };

    // The v1-played action whose final stance the actor still holds after action `index`.
    const settledV1 = (index: number): ActorActionTrajectory | undefined => {
      const traj = trajectories[index];
      if (v1Groups[index]) return traj;
      const previous = trajectories[index - 1];
      return traj?.item.action === "stop" && previous && v1Groups[index - 1] && followsDirectly(previous, traj)
        ? previous
        : undefined;
    };

    const sampleTrajectoryClip = (traj: ActorActionTrajectory, progress: number): RawActorPose => {
      const p = clamp01(progress);
      let effGroundY = traj.clipGroundY;
      if (traj.descendsToGround && traj.startElevationY > 0) {
        const dropT = clamp01((p - 0.25) / 0.4);
        effGroundY = actor.groundY - traj.startElevationY * (1 - dropT * dropT);
      }
      const indices = {
        activeIndex: traj.index,
        prevCompletedIndex: traj.index - 1,
        nextPendingIndex: traj.index + 1 < trajectories.length ? traj.index + 1 : -1
      };
      const group = v1Groups[traj.index];
      if (group) {
        const first = group[0]!;
        // An actor who opens the scene with one of these already faces that way; otherwise v1 turns first.
        const priorFacing = trajectories[first.index - 1]?.afterFacing
          ?? (first.item.startMs === 0 ? first.direction : actor.facing);
        return {
          action: traj.item.action,
          groundY: actor.groundY,
          ...sampleV1Pose(group, traj, p, priorFacing, effGroundY, effectiveScale, spec.durationMs),
          ...indices
        };
      }
      // Walking backwards, or taking a load further than its clip steps, uses the v1 walk.
      const builtIn = effectiveLibrary.clips[traj.item.action] === RUNTIME_MOTION_LIBRARY.clips[traj.item.action];
      const carried = builtIn && CARRY_ACTIONS.has(traj.item.action)
        && isStretched(effectiveLibrary.clips[traj.item.action], Math.abs(traj.endX - traj.startX), effectiveScale);
      if (builtIn && (traj.item.action === "walk-backwards" || carried)) {
        const backwards = BACKWARD_ACTIONS.has(traj.item.action);
        const gait = { ...traj, item: { ...traj.item, action: "walk", startMs: 0 }, ...(backwards ? { startX: traj.endX, endX: traj.startX } : {}) };
        // Backwards is the forward walk from the far end, played in reverse.
        const walk = sampleV1Pose([gait], gait, backwards ? 1 - p : p, traj.direction, effGroundY, effectiveScale, traj.item.durationMs);
        const load = carried ? sampleClipMotion(effectiveLibrary, {
          action: traj.item.action, clipId: traj.item.action, progress: p, durationMs: traj.item.durationMs,
          startX: walk.x, endX: walk.x, groundY: effGroundY, facing: traj.direction, scale: effectiveScale
        }) : undefined;
        return {
          action: traj.item.action,
          groundY: actor.groundY,
          ...walk,
          ...(load ? walkUnder({ head: load.headPoint!, segments: load.segments! }, walk) : {}),
          ...indices
        };
      }
      // v1 has already braked, so a following "stop" stands instead of replaying a running pose.
      const settled = traj.item.action === "stop" ? settledV1(traj.index) : undefined;
      if (settled) return { ...sampleTrajectoryClip(settled, 1), action: traj.item.action, ...indices };
      // `catch` is authored facing left (`poseKeys[0].pose.facing = -1`); normalize request.facing so
      // `actor.facing: "left"` (-1) faces left toward the sender rather than double-negating to +1.
      const clipDef = getClipFromLibrary(effectiveLibrary, traj.item.action);
      const clipStartFacing = clipDef?.poseKeys?.[0]?.pose.facing;
      const clipRequestFacing: -1 | 1 =
        traj.item.action === "catch" && clipStartFacing !== undefined && clipStartFacing < -0.5
          ? (-traj.direction as -1 | 1)
          : traj.direction;
      let motionLibrary = effectiveLibrary;
      let durationMs = traj.item.durationMs;
      let speed = traj.item.speed;
      if (builtIn && traj.isTravel && clipDef?.loop && clipDef.poseKeys?.length && clipDef.strideLength) {
        const fitted = strideFits.get(traj) ?? fitStride(clipDef, Math.abs(traj.endX - traj.startX), effectiveScale);
        strideFits.set(traj, fitted);
        motionLibrary = { ...effectiveLibrary, clips: { ...effectiveLibrary.clips, [traj.item.action]: fitted.clip } };
        durationMs = fitted.durationMs;
        speed = undefined;
      }
      const clip = sampleClipMotion(motionLibrary, {
        action: traj.item.action,
        clipId: traj.item.action,
        progress: p,
        durationMs,
        startX: traj.startX,
        endX: traj.endX,
        groundY: effGroundY,
        facing: clipRequestFacing,
        scale: effectiveScale,
        ...(traj.pointTarget ? { pointTarget: traj.pointTarget } : {}),
        ...(speed !== undefined ? { speed } : {})
      });
      let maxExcessY = 0;
      for (const seg of clip.segments!) {
        if (seg.y1 > actor.groundY) maxExcessY = Math.max(maxExcessY, seg.y1 - actor.groundY);
        if (seg.y2 > actor.groundY) maxExcessY = Math.max(maxExcessY, seg.y2 - actor.groundY);
      }
      const headPt = maxExcessY > 0 ? { x: clip.headPoint!.x, y: clip.headPoint!.y - maxExcessY } : clip.headPoint!;
      const segs = maxExcessY > 0
        ? clip.segments!.map((seg) => ({ id: seg.id, x1: seg.x1, y1: seg.y1 - maxExcessY, x2: seg.x2, y2: seg.y2 - maxExcessY }))
        : clip.segments!;
      const pose: RawActorPose = {
        action: traj.item.action,
        x: clip.rootX,
        groundY: actor.groundY,
        head: headPt,
        segments: segs,
        facing: clip.facing ?? traj.direction,
        articulated: Boolean(clip.articulated),
        ...indices
      };
      return builtIn && traj.item.action === "idle" ? relaxArms(pose, effectiveScale) : pose;
    };

    const poseAtTrajectoryProgress = (traj: ActorActionTrajectory) => (p: number): AddonPoseSnapshot => {
      const pose = sampleTrajectoryClip(traj, p);
      return {
        x: pose.x,
        groundY: pose.groundY,
        head: pose.head,
        segments: pose.segments,
        facing: pose.facing,
        scale: effectiveScale
      };
    };

    const sampleRawAt = (t: number): RawActorPose => {
      let idleX = trajectories[0]?.item.from ? trajectories[0].item.from.x : actor.x;
      let idleFacing: -1 | 1 = actor.facing;
      let idleElevationY = 0;
      let prevCompletedIndex = -1;
      let nextPendingIndex = -1;

      for (let i = 0; i < trajectories.length; i++) {
        const traj = trajectories[i]!;
        const start = traj.item.startMs;
        const end = start + traj.item.durationMs;
        if (t < start) {
          nextPendingIndex = i;
          if (traj.item.from && prevCompletedIndex < 0) idleX = traj.item.from.x;
          break;
        }
        const isLastAtEnd = i === trajectories.length - 1 && end === spec.durationMs && t <= end;
        if (t < end || isLastAtEnd) {
          const p = clamp01((t - start) / traj.item.durationMs);
          return sampleTrajectoryClip(traj, p);
        }
        idleX = traj.endX;
        idleFacing = traj.afterFacing;
        idleElevationY = traj.endElevationY;
        prevCompletedIndex = i;
      }

      // Keeping v1's stance avoids sliding the feet into the idle clip's stance. Someone
      // sitting, kneeling or lying stays that way while they wait.
      const previous = trajectories[prevCompletedIndex];
      const held = settledV1(prevCompletedIndex)
        ?? (previous && endPosture(previous.item.action) !== "stand" ? previous : undefined);
      let pose: RawActorPose = held
        ? { ...sampleTrajectoryClip(held, 1), action: "idle", activeIndex: -1 }
        : sampleIdleClip(idleX, idleFacing, ((t / 1000) % 2) / 2, idleElevationY);
      const standing = !previous || endPosture(previous.item.action) === "stand";
      if (standing && effectiveLibrary.clips.idle === RUNTIME_MOTION_LIBRARY.clips.idle) pose = relaxArms(pose, effectiveScale);
      pose.prevCompletedIndex = prevCompletedIndex;
      pose.nextPendingIndex = nextPendingIndex;
      return pose;
    };

    const rawToSampledActor = (pose: RawActorPose): SampledActorFrame => ({
      id: actor.id,
      action: pose.action,
      x: pose.x,
      groundY: pose.groundY,
      head: pose.head,
      segments: pose.segments,
      facing: pose.facing,
      ...(pose.articulated ? { articulated: true } : {}),
      color: actor.color,
      scale: effectiveScale,
      zIndex: actor.zIndex
    });

    const sampleBlendedAt = (evalTime: number, depth: number): RawActorPose => {
      const raw = sampleRawAt(evalTime);
      if (depth >= 2) return raw;

      let boundaryMs = 0;
      let effectiveBlendMs = 0;
      let effectiveTransitionMode: TransitionMode | undefined;
      if (raw.activeIndex >= 0) {
        const activeTraj = trajectories[raw.activeIndex]!;
        // v1 is already continuous across joined actions.
        const group = v1Groups[raw.activeIndex];
        if (group && group[0] !== activeTraj) return raw;
        boundaryMs = activeTraj.item.startMs;
        effectiveTransitionMode = activeTraj.item.transitionMode ?? actor.transitionMode ?? spec.transitionMode;
        if (boundaryMs > 0 || raw.activeIndex > 0) {
          const requested = activeTraj.item.blendMs !== undefined ? activeTraj.item.blendMs : 140;
          effectiveBlendMs = Math.min(requested, Math.floor(activeTraj.item.durationMs * 0.35));
        }
      } else if (raw.prevCompletedIndex >= 0) {
        const prevTraj = trajectories[raw.prevCompletedIndex]!;
        boundaryMs = prevTraj.item.startMs + prevTraj.item.durationMs;
        effectiveTransitionMode = prevTraj.item.transitionMode ?? actor.transitionMode ?? spec.transitionMode;
        const nextStart = raw.nextPendingIndex >= 0 ? trajectories[raw.nextPendingIndex]!.item.startMs : spec.durationMs;
        const idleSpan = Math.max(0, nextStart - boundaryMs);
        effectiveBlendMs = Math.min(140, idleSpan);
      }

      const fromV1 = settledV1(raw.activeIndex >= 0 ? raw.activeIndex - 1 : raw.prevCompletedIndex) !== undefined;
      const priorPoseAt = (startPose: RawActorPose): RawActorPose => {
        const prior = sampleBlendedAt(Math.max(0, boundaryMs - 1e-4), depth + 1);
        return fromV1 ? pairLegsByPosition(prior, startPose) : prior;
      };

      // Seams where feet must move get longer, so each foot has time to step.
      const linearSeam = !effectiveTransitionMode || effectiveTransitionMode === "linear";
      let steps: ("left" | "right")[] = [];
      let replant = false;
      if (linearSeam && effectiveBlendMs > 0 && boundaryMs > 0 && evalTime >= boundaryMs && evalTime < boundaryMs + 360) {
        const activeTraj = raw.activeIndex >= 0 ? trajectories[raw.activeIndex] : undefined;
        const startPose = sampleRawAt(boundaryMs);
        const prior = priorPoseAt(startPose);
        if (activeTraj?.item.blendMs === undefined && Math.abs(prior.x - startPose.x) <= 80 * effectiveScale) {
          steps = steppingFeet(prior, startPose, effectiveScale);
          const turning = prior.facing * startPose.facing < 0;
          replant = steps.length > 0 || (turning && isStanding(prior, effectiveScale) && isStanding(startPose, effectiveScale));
          const wanted = Math.max(180 * steps.length, turning ? 360 : 0);
          if (wanted > 0) {
            const room = activeTraj ? activeTraj.item.durationMs * 0.35
              : (raw.nextPendingIndex >= 0 ? trajectories[raw.nextPendingIndex]!.item.startMs : spec.durationMs) - boundaryMs;
            effectiveBlendMs = Math.max(effectiveBlendMs, Math.min(wanted, Math.floor(room)));
          }
        }
      }

      if (effectiveBlendMs > 0 && evalTime >= boundaryMs && evalTime < boundaryMs + effectiveBlendMs) {
        const u = clamp01((evalTime - boundaryMs) / effectiveBlendMs);
        if (effectiveTransitionMode && effectiveTransitionMode !== "linear" && boundaryMs > 0) {
          const startPose = evalTime === boundaryMs ? raw : sampleRawAt(boundaryMs);
          const priorPose = priorPoseAt(startPose);
          if (Math.abs(priorPose.x - startPose.x) <= 80 * effectiveScale) {
            const dtPrev = Math.min(20, boundaryMs);
            let prevVel: { vx: number; vy: number } | undefined;
            if (dtPrev > 1) {
              const earlier = sampleBlendedAt(Math.max(0, boundaryMs - dtPrev), depth + 1);
              const p1 = priorPose.segments.find((s) => s.id === "torso");
              const p0 = earlier.segments.find((s) => s.id === "torso");
              if (p1 && p0) {
                const maxTan = 48 * effectiveScale;
                prevVel = {
                  vx: clamp(((p1.x1 - p0.x1) / dtPrev) * effectiveBlendMs, -maxTan, maxTan),
                  vy: clamp(((p1.y1 - p0.y1) / dtPrev) * effectiveBlendMs, -maxTan, maxTan)
                };
              }
            }
            const blendedActor = blendTransitionFrames(
              rawToSampledActor(priorPose),
              rawToSampledActor(raw),
              u,
              effectiveTransitionMode,
              prevVel,
              undefined,
              { nextIsMoving: true }
            );
            return {
              ...raw,
              x: blendedActor.x,
              groundY: blendedActor.groundY,
              head: blendedActor.head,
              segments: blendedActor.segments,
              facing: blendedActor.facing ?? raw.facing,
              articulated: Boolean(blendedActor.articulated ?? raw.articulated)
            };
          }
        }
        const w = 1 - (3 * u * u - 2 * u * u * u);
        if (w > 1e-9 && boundaryMs > 0) {
          const startPose = evalTime === boundaryMs ? raw : sampleRawAt(boundaryMs);
          const priorPose = priorPoseAt(startPose);
          if (Math.abs(priorPose.x - startPose.x) <= 80 * effectiveScale) {
            const blended = inertializeActorPose(priorPose, startPose, raw, w, effectiveScale);
            return replant ? stepThroughSeam(blended, priorPose, startPose, raw, steps, u, effectiveScale) : blended;
          }
        }
      }
      return raw;
    };

    return {
      actorIndex,
      actor,
      effectiveScale,
      trajectories,
      ...(themeAccentColor !== undefined ? { themeAccentColor } : {}),
      elevationSpans,
      sampleIdleClip,
      sampleTrajectoryClip,
      poseAtTrajectoryProgress,
      sampleRawAt,
      sampleBlendedAt
    };
  });

  // Resolve cross-actor shared prop handoffs and build per-(actor, traj) suppression maps
  const handoffs = resolveCrossActorHandoffs(
    spec.actors,
    actorContexts.map((c) => c.trajectories)
  );
  const suppressedByTraj = new Map<string, { ids: Set<string>; types: Set<AddonType> }>();
  const markSuppressed = (actorIdx: number, trajIdx: number, id?: string, type?: AddonType): void => {
    const key = `${actorIdx}:${trajIdx}`;
    let entry = suppressedByTraj.get(key);
    if (!entry) {
      entry = { ids: new Set<string>(), types: new Set<AddonType>() };
      suppressedByTraj.set(key, entry);
    }
    if (id) entry.ids.add(id);
    if (type) entry.types.add(type);
  };
  for (const hf of handoffs) {
    markSuppressed(hf.senderActorIdx, hf.senderTrajIdx, hf.propId, hf.propType);
    const senderAction = actorContexts[hf.senderActorIdx]!.trajectories[hf.senderTrajIdx]!.item.action;
    if (senderAction === "hand-over") {
      markSuppressed(hf.senderActorIdx, hf.senderTrajIdx, "card", "card");
    }
    for (let j = hf.recvStartIdx; j <= hf.recvEndIdx; j++) {
      const rTraj = actorContexts[hf.receiverActorIdx]!.trajectories[j]!;
      markSuppressed(hf.receiverActorIdx, j, hf.propId, hf.propType);
      if (rTraj.item.action === "catch") {
        markSuppressed(hf.receiverActorIdx, j, "ball", "ball");
      }
    }
  }

  const filterActorAddons = (
    actorIdx: number,
    trajIdx: number,
    traj: ActorActionTrajectory,
    items: SampledAddon[],
    extraSuppressTypes?: ReadonlySet<AddonType>,
    extraSuppressIds?: ReadonlySet<string>
  ): SampledAddon[] => {
    const hfSup = suppressedByTraj.get(`${actorIdx}:${trajIdx}`);
    return items.filter((addon) => {
      if (hfSup && (hfSup.ids.has(addon.id) || hfSup.types.has(addon.type))) return false;
      if (extraSuppressIds?.has(addon.id) || extraSuppressTypes?.has(addon.type)) return false;
      const explicitOverride = Boolean(
        traj.addonOverrides?.some((ov) => ov.id === addon.id || (ov.id === undefined && ov.type === addon.type))
      );
      if (!explicitOverride && (sceneStage.ids.has(addon.id) || sceneStage.types.has(addon.type))) {
        return false;
      }
      return true;
    });
  };

  const applyActorLayers = (
    baseActor: SampledActorFrame,
    layers: readonly MotionLayerSpec[] | undefined,
    evalTimeMs: number,
    effectiveScale: number
  ): SampledActorFrame => {
    if (!layers || layers.length === 0) return baseActor;
    let current = baseActor;
    for (const layer of layers) {
      const startMs = layer.startMs ?? 0;
      const endMs = layer.endMs ?? spec.durationMs;
      const spanMs = Math.max(0, endMs - startMs);
      if (spanMs <= 0) continue;

      const maxWeight = layer.weight ?? 1;
      const blendInMs = layer.blendInMs ?? Math.min(120, spanMs * 0.2);
      const blendOutMs = layer.blendOutMs ?? Math.min(120, spanMs * 0.2);
      const rawWeight = computeLayerWeight(evalTimeMs, startMs, endMs, maxWeight, blendInMs, blendOutMs);
      if (rawWeight <= 1e-9) continue;

      const amplitude = layer.amplitude ?? 1;
      const effWeight = clamp01(rawWeight * Math.min(1, amplitude));
      if (effWeight <= 1e-9) continue;

      const speed = layer.speed ?? 1;
      const clipDef = getClipFromLibrary(effectiveLibrary, layer.action);
      const naturalDurMs = clipDef
        ? Math.max(200, (clipDef.frames.length / Math.max(1, clipDef.fps || 24)) * 1000)
        : Math.max(300, spanMs);
      const shouldLoop = layer.loop === true || (layer.loop === undefined && Boolean(clipDef?.loop));
      const localElapsedMs = Math.max(0, evalTimeMs - startMs) * speed;
      const progress = shouldLoop
        ? (localElapsedMs % naturalDurMs) / naturalDurMs
        : clamp01(localElapsedMs / Math.max(1, spanMs));

      const baseFacing: -1 | 1 = (current.facing ?? 1) < -0.05 ? -1 : 1;
      const layerFacing: -1 | 1 = layer.mirrored ? (-baseFacing as -1 | 1) : baseFacing;
      const clip = sampleClipMotion(effectiveLibrary, {
        action: layer.action,
        clipId: layer.action,
        progress,
        durationMs: naturalDurMs,
        startX: current.x,
        endX: current.x,
        groundY: current.groundY,
        facing: layerFacing,
        scale: effectiveScale,
        speed: 1
      });
      if (!clip.headPoint || !clip.segments) continue;

      let segments = clip.segments;
      if (layer.mirrored && layer.mask === "leftArm") {
        const swapId = (id: string): string => {
          if (id.startsWith("left-")) return `right-${id.slice(5)}`;
          if (id.startsWith("right-")) return `left-${id.slice(6)}`;
          return id;
        };
        segments = segments.map((s) => ({ ...s, id: swapId(s.id) }));
      }

      const overlayActor: SampledActorFrame = {
        ...current,
        action: layer.action,
        x: clip.rootX,
        groundY: current.groundY,
        head: clip.headPoint,
        segments,
        facing: clip.facing ?? layerFacing,
        ...(clip.articulated ? { articulated: true } : {})
      };
      current = blendActorFramesMasked(current, overlayActor, layer.mask, effWeight);
    }
    return current;
  };

  const sampleSceneAt = (playheadT: number): SampledFrame => {
  const sampledByIndex: Array<{
    actorIndex: number;
    zIndex: number;
    actorFrame: SampledActorFrame;
    addons: SampledAddon[];
    lookAt?: LookAtSpec;
  }> = [];

  for (const ctx of actorContexts) {
    const { actorIndex, actor, effectiveScale, trajectories, themeAccentColor, elevationSpans } = ctx;

    if (mode !== "normal") {
      let finalX = actor.x;
      let finalFacing: -1 | 1 = actor.facing;
      let finalElevationY = 0;
      let lastOnstageX: number | undefined = actor.x >= 0 && actor.x <= spec.canvas.width ? actor.x : undefined;
      let lastOnstageFacing: -1 | 1 = actor.facing;
      let lastOnstageElevationY = 0;
      let lastOnstageActionIdx = -1;

      for (const traj of trajectories) {
        finalX = traj.endX;
        finalFacing = traj.afterFacing;
        finalElevationY = traj.endElevationY;
        if (traj.endX >= 0 && traj.endX <= spec.canvas.width) {
          lastOnstageX = traj.endX;
          lastOnstageFacing = traj.afterFacing;
          lastOnstageElevationY = traj.endElevationY;
          lastOnstageActionIdx = traj.index;
        } else if (traj.startX >= 0 && traj.startX <= spec.canvas.width && lastOnstageX === undefined) {
          lastOnstageX = traj.startX;
          lastOnstageFacing = traj.direction;
          lastOnstageElevationY = traj.startElevationY;
        }
      }

      const endedOnstage = finalX >= 0 && finalX <= spec.canvas.width;
      const summaryX = endedOnstage
        ? finalX
        : lastOnstageX ?? clamp(finalX, Math.min(48, spec.canvas.width / 2), Math.max(48, spec.canvas.width - 48));
      const summaryFacing = endedOnstage ? finalFacing : lastOnstageFacing;
      const summaryElevationY = endedOnstage ? finalElevationY : lastOnstageElevationY;
      const summaryActIdx = endedOnstage ? trajectories.length - 1 : lastOnstageActionIdx;
      const summaryTraj = summaryActIdx >= 0 ? trajectories[summaryActIdx] : undefined;

      const finalPose =
        summaryTraj && HOLD_OR_SEATED_FINAL_ACTIONS.has(summaryTraj.item.action)
          ? ctx.sampleTrajectoryClip(summaryTraj, 1)
          : ctx.sampleIdleClip(summaryX, summaryFacing, 0, summaryElevationY);

      const actorFrame: SampledActorFrame = {
        id: actor.id,
        ...(actor.label !== undefined ? { label: actor.label } : {}),
        action: finalPose.action,
        x: finalPose.x,
        groundY: finalPose.groundY,
        head: finalPose.head,
        segments: finalPose.segments,
        facing: finalPose.facing,
        ...(finalPose.articulated ? { articulated: true } : {}),
        color: actor.color,
        ...(actor.accessory !== undefined ? { accessory: actor.accessory } : {}),
        ...(themeAccentColor !== undefined ? { accentColor: themeAccentColor } : {}),
        scale: effectiveScale,
        zIndex: actor.zIndex,
        ...(actor.depth !== undefined ? { depth: actor.depth } : {})
      };

      const finalAddons: SampledAddon[] = [];
      const seenAddonKeys = new Set<string>();
      for (let k = trajectories.length - 1; k >= 0; k--) {
        const traj = trajectories[k]!;
        if (!traj.addonEnabled) continue;
        const shouldInclude =
          traj.addonPersist ||
          (k === summaryActIdx && HOLD_OR_SEATED_FINAL_ACTIONS.has(traj.item.action)) ||
          (summaryElevationY > 0 && elevationSpans.some((sp) => sp.sourceIdx === k && sp.persistsAfterEnd));
        if (!shouldInclude) continue;
        const poseSnap = ctx.poseAtTrajectoryProgress(traj)(1);
        const sampled = filterActorAddons(
          actorIndex,
          k,
          traj,
          sampleActionAddons({
            action: traj.item.action,
            progress: 1,
            pose: poseSnap,
            originX: traj.startX,
            poseAtProgress: ctx.poseAtTrajectoryProgress(traj),
            actorId: actor.id,
            canvas: spec.canvas,
            ...(traj.addonOverrides !== undefined ? { addons: traj.addonOverrides } : {}),
            ...(traj.fallbackDefaultAddons !== undefined ? { fallbackDefaultAddons: traj.fallbackDefaultAddons } : {}),
            ...(sceneStage.targets.size > 0 ? { externalStageTargets: sceneStage.targets } : {}),
            mergeDefaults: traj.addonMergeDefaults,
            ...(themeAccentColor !== undefined ? { themeAccentColor } : {}),
            persist: true
          })
        );
        for (const addon of sampled) {
          if (!seenAddonKeys.has(addon.id)) {
            seenAddonKeys.add(addon.id);
            finalAddons.unshift(addon);
          }
        }
      }

      actorFrame.gazeDir = resolveActorGazeDir(
        finalPose.action,
        (summaryTraj && finalPose.action === summaryTraj.item.action ? summaryTraj.item.gaze : undefined) ?? actor.gaze,
        finalPose.facing,
        finalPose.head,
        summaryTraj?.pointTarget,
        finalAddons
      );

      sampledByIndex.push({ actorIndex, zIndex: actor.zIndex, actorFrame, addons: finalAddons });
      continue;
    }

    const blended = ctx.sampleBlendedAt(playheadT, 0);
    const actorFrame: SampledActorFrame = {
      id: actor.id,
      ...(actor.label !== undefined ? { label: actor.label } : {}),
      action: blended.action,
      x: blended.x,
      groundY: blended.groundY,
      head: blended.head,
      segments: blended.segments,
      facing: blended.facing,
      ...(blended.articulated ? { articulated: true } : {}),
      color: actor.color,
      ...(actor.accessory !== undefined ? { accessory: actor.accessory } : {}),
      ...(themeAccentColor !== undefined ? { accentColor: themeAccentColor } : {}),
      scale: effectiveScale,
      zIndex: actor.zIndex,
      ...(actor.depth !== undefined ? { depth: actor.depth } : {})
    };

    const actorAddons: SampledAddon[] = [];
    const activeIdx = blended.activeIndex;

    // Determine any anchored elevation props active right now
    const activeSpanIdsToPersistOut = new Set<string>();
    const activeSpanSuppressTypes = new Set<AddonType>();
    const activeSpanSuppressIds = new Set<string>();
    const anchoredElevationAddons: SampledAddon[] = [];

    for (const span of elevationSpans) {
      if (activeIdx === span.sourceIdx) {
        activeSpanIdsToPersistOut.add(span.propId);
        continue;
      }
      const inSpanAction = activeIdx > span.sourceIdx && activeIdx <= span.throughIdx;
      const inSpanIdle =
        activeIdx < 0 &&
        blended.prevCompletedIndex >= span.sourceIdx &&
        (blended.prevCompletedIndex < span.throughIdx || span.persistsAfterEnd);
      if (!inSpanAction && !inSpanIdle) continue;

      activeSpanSuppressTypes.add(span.propType);
      activeSpanSuppressIds.add(span.propId);

      const srcTraj = trajectories[span.sourceIdx]!;
      const spanAddonsOverride = withDoubleSidedStairsOverride(srcTraj.addonOverrides, span);
      const sampledSrc = sampleActionAddons({
        action: srcTraj.item.action,
        progress: 1,
        pose: ctx.poseAtTrajectoryProgress(srcTraj)(1),
        originX: srcTraj.startX,
        poseAtProgress: ctx.poseAtTrajectoryProgress(srcTraj),
        actorId: actor.id,
        canvas: spec.canvas,
        ...(spanAddonsOverride !== undefined ? { addons: spanAddonsOverride } : {}),
        mergeDefaults: srcTraj.addonMergeDefaults,
        ...(themeAccentColor !== undefined ? { themeAccentColor } : {}),
        persist: true
      });
      const anchored = sampledSrc.find((a) => a.id === span.propId || a.type === span.propType);
      if (!anchored) continue;

      let opacity = anchored.opacity;
      if (activeIdx === span.throughIdx && !span.persistsAfterEnd && !trajectories[span.throughIdx]!.addonPersist) {
        const endTraj = trajectories[span.throughIdx]!;
        const endProgress = clamp01((playheadT - endTraj.item.startMs) / endTraj.item.durationMs);
        const exitLife = addonLifecycleState({ exit: "fade", exitAt: 0.92, exitDuration: 0.08 }, endProgress);
        if (!exitLife.visible) continue;
        opacity = Number((opacity * exitLife.opacity).toFixed(3));
      }
      if (opacity > 0.001) {
        anchoredElevationAddons.push({ ...anchored, opacity });
      }
    }

    if (activeIdx >= 0) {
      const traj = trajectories[activeIdx]!;
      if (traj.addonEnabled) {
        const progress = clamp01((playheadT - traj.item.startMs) / traj.item.durationMs);
        const prevTraj = activeIdx > 0 ? trajectories[activeIdx - 1] : undefined;
        const nextTraj = activeIdx + 1 < trajectories.length ? trajectories[activeIdx + 1] : undefined;
        const sameSpotPrev = prevTraj && prevTraj.addonEnabled && Math.abs(prevTraj.endX - traj.startX) < 1e-3;
        const sameSpotNext = nextTraj && nextTraj.addonEnabled && Math.abs(traj.endX - nextTraj.startX) < 1e-3;

        const currentPoseSnap: AddonPoseSnapshot = {
          x: actorFrame.x,
          groundY: actorFrame.groundY,
          head: actorFrame.head,
          segments: actorFrame.segments,
          facing: traj.isTravel || Math.abs(actorFrame.facing ?? 1) < 0.05 ? traj.direction : (actorFrame.facing ?? traj.direction),
          scale: effectiveScale
        };

        const sourceSpan = elevationSpans.find((sp) => sp.sourceIdx === activeIdx);
        const activeAddonsOverride = withDoubleSidedStairsOverride(traj.addonOverrides, sourceSpan);

        const sampled = filterActorAddons(
          actorIndex,
          activeIdx,
          traj,
          sampleActionAddons({
            action: traj.item.action,
            progress,
            pose: currentPoseSnap,
            originX: traj.startX,
            poseAtProgress: ctx.poseAtTrajectoryProgress(traj),
            actorId: actor.id,
            canvas: spec.canvas,
            ...(activeAddonsOverride !== undefined ? { addons: activeAddonsOverride } : {}),
            ...(traj.fallbackDefaultAddons !== undefined ? { fallbackDefaultAddons: traj.fallbackDefaultAddons } : {}),
            ...(sceneStage.targets.size > 0 ? { externalStageTargets: sceneStage.targets } : {}),
            mergeDefaults: traj.addonMergeDefaults,
            ...(themeAccentColor !== undefined ? { themeAccentColor } : {}),
            ...(traj.addonPersist ? { persist: true } : {}),
            ...(sameSpotPrev ? { previousAction: toAdjacentAddonContext(prevTraj) } : {}),
            ...(sameSpotNext ? { nextAction: toAdjacentAddonContext(nextTraj) } : {}),
            ...(activeSpanIdsToPersistOut.size > 0
              ? { persistedStageIds: { toNext: activeSpanIdsToPersistOut } }
              : {})
          }),
          activeSpanSuppressTypes,
          activeSpanSuppressIds
        );
        actorAddons.push(...sampled);
      }
    } else if (blended.prevCompletedIndex >= 0) {
      // Bridge stage props across idle gaps at the same spot: shared ones between actions, and
      // all of them while the actor stays seated (or kneeling or lying) and waits.
      const prevTraj = trajectories[blended.prevCompletedIndex]!;
      const nextTraj = blended.nextPendingIndex >= 0 ? trajectories[blended.nextPendingIndex]! : undefined;
      const held = endPosture(prevTraj.item.action) !== "stand";
      const sameSpot = nextTraj?.addonEnabled && Math.abs(prevTraj.endX - nextTraj.startX) < 1e-3;
      if (prevTraj.addonEnabled && (held || sameSpot)) {
        const nextIds = nextTraj ? extractStageIdsForTrajectory(nextTraj) : new Set<string>();
        const keptIds = [...extractStageIdsForTrajectory(prevTraj)].filter((id) => held || nextIds.has(id));
        if (keptIds.length > 0) {
          const sampled = filterActorAddons(
            actorIndex,
            blended.prevCompletedIndex,
            prevTraj,
            sampleActionAddons({
              action: prevTraj.item.action,
              progress: 1,
              pose: ctx.poseAtTrajectoryProgress(prevTraj)(1),
              originX: prevTraj.startX,
              poseAtProgress: ctx.poseAtTrajectoryProgress(prevTraj),
              actorId: actor.id,
              canvas: spec.canvas,
              ...(prevTraj.addonOverrides !== undefined ? { addons: prevTraj.addonOverrides } : {}),
              ...(prevTraj.fallbackDefaultAddons !== undefined ? { fallbackDefaultAddons: prevTraj.fallbackDefaultAddons } : {}),
              mergeDefaults: prevTraj.addonMergeDefaults,
              ...(themeAccentColor !== undefined ? { themeAccentColor } : {}),
              persist: true
            }),
            activeSpanSuppressTypes,
            activeSpanSuppressIds
          );
          for (const addon of sampled) {
            if (keptIds.includes(addon.id)) actorAddons.push(addon);
          }
        }
      }
    }

    // Add anchored elevation props (e.g. stationary stairs across stairs-up -> cheer -> stairs-down)
    for (const anchored of anchoredElevationAddons) {
      if (!actorAddons.some((a) => a.id === anchored.id)) {
        actorAddons.unshift(anchored);
      }
    }

    // Carry forward explicitly persisted (`persist: true`) addons from earlier completed actions
    const completedCeiling = activeIdx >= 0 ? activeIdx - 1 : blended.prevCompletedIndex;
    const presentIds = new Set(actorAddons.map((a) => a.id));
    for (let j = completedCeiling; j >= 0; j--) {
      const earlier = trajectories[j]!;
      if (!earlier.addonEnabled || !earlier.addonPersist) continue;
      const persistedSample = filterActorAddons(
        actorIndex,
        j,
        earlier,
        sampleActionAddons({
          action: earlier.item.action,
          progress: 1,
          pose: ctx.poseAtTrajectoryProgress(earlier)(1),
          originX: earlier.startX,
          poseAtProgress: ctx.poseAtTrajectoryProgress(earlier),
          actorId: actor.id,
          canvas: spec.canvas,
          ...(earlier.addonOverrides !== undefined ? { addons: earlier.addonOverrides } : {}),
          ...(earlier.fallbackDefaultAddons !== undefined ? { fallbackDefaultAddons: earlier.fallbackDefaultAddons } : {}),
          mergeDefaults: earlier.addonMergeDefaults,
          ...(themeAccentColor !== undefined ? { themeAccentColor } : {}),
          persist: true
        })
      );
      for (const addon of persistedSample) {
        if (!presentIds.has(addon.id)) {
          presentIds.add(addon.id);
          actorAddons.unshift(addon);
        }
      }
    }

    const activeTraj = activeIdx >= 0 ? trajectories[activeIdx] : undefined;
    actorFrame.gazeDir = resolveActorGazeDir(
      actorFrame.action,
      activeTraj?.item.gaze ?? actor.gaze,
      actorFrame.facing ?? actor.facing,
      actorFrame.head,
      activeTraj?.pointTarget,
      actorAddons
    );

    const effectiveLayers = actor.layers ?? spec.layers;
    const layeredActorFrame =
      effectiveLayers && effectiveLayers.length > 0
        ? applyActorLayers(actorFrame, effectiveLayers, playheadT, effectiveScale)
        : actorFrame;

    const effectiveLookAt = activeTraj?.item.lookAt ?? actor.lookAt ?? spec.lookAt;
    sampledByIndex.push({
      actorIndex,
      zIndex: actor.zIndex,
      actorFrame: layeredActorFrame,
      addons: actorAddons,
      ...(effectiveLookAt !== undefined ? { lookAt: effectiveLookAt } : {})
    });
  }

  // Sample cross-actor shared handoff props (single continuous prop across sender -> arc -> receiver)
  const handoffAddons: SampledAddon[] = [];
  for (const hf of handoffs) {
    const senderCtx = actorContexts[hf.senderActorIdx]!;
    const receiverCtx = actorContexts[hf.receiverActorIdx]!;
    const senderTraj = senderCtx.trajectories[hf.senderTrajIdx]!;
    const recvFirstTraj = receiverCtx.trajectories[hf.recvStartIdx]!;
    const recvLastTraj = receiverCtx.trajectories[hf.recvEndIdx]!;
    const def = PROP_DEFINITIONS[hf.propType];
    const baseUnit = (senderCtx.effectiveScale + receiverCtx.effectiveScale) / 2;
    const width = Number(((hf.overrideCfg?.width ?? def.defaultSize.w) * baseUnit).toFixed(3));
    const height = Number(((hf.overrideCfg?.height ?? def.defaultSize.h) * baseUnit).toFixed(3));
    const themeColor = senderCtx.themeAccentColor ?? receiverCtx.themeAccentColor ?? spec.theme?.accentColor;
    const color =
      hf.overrideCfg?.color ??
      (themeColor && def.defaultColor.toLowerCase() === "#b11f4b" ? themeColor : def.defaultColor);
    const defaultSocket: AddonSocket =
      hf.overrideCfg?.socket ?? (def.socket === "stage" ? "rHand" : def.socket);

    if (mode !== "normal") {
      const keepSummary = hf.persist || HOLD_OR_SEATED_FINAL_ACTIONS.has(recvLastTraj.item.action);
      if (!keepSummary) continue;
      const rPose = receiverCtx.sampleTrajectoryClip(recvLastTraj, 1);
      const pt = handoffPropCenterForPose(rPose, defaultSocket, hf.propType, width, height, receiverCtx.effectiveScale);
      const flipX = (rPose.facing ?? 1) < 0 && ASYMMETRIC_FLIP_TYPES.has(hf.propType);
      handoffAddons.push({
        id: hf.propId,
        type: hf.propType,
        actorId: receiverCtx.actor.id,
        layer: hf.overrideCfg?.layer ?? "front",
        x: Number((pt.x - width / 2).toFixed(3)),
        y: Number((pt.y - height / 2).toFixed(3)),
        width,
        height,
        rotation: hf.overrideCfg?.rotation ?? 0,
        scale: 1,
        opacity: 1,
        color,
        ...(hf.overrideCfg?.secondaryColor !== undefined ? { secondaryColor: hf.overrideCfg.secondaryColor } : {}),
        ...(flipX ? { flipX: true } : {}),
        ...(hf.overrideCfg?.text !== undefined ? { text: hf.overrideCfg.text } : {})
      });
      continue;
    }

    if (playheadT < hf.enterStartMs - 1e-6) continue;
    if (!hf.persist && playheadT > hf.chainEndMs + 1e-6) continue;

    let cx = 0;
    let cy = 0;
    let opacity = 1;
    let scale = 1;
    let rotation = hf.overrideCfg?.rotation ?? 0;
    let ownerId = senderCtx.actor.id;
    let holderFacing = senderCtx.actor.facing;

    if (playheadT < hf.releaseMs) {
      const sPose = senderCtx.sampleBlendedAt(playheadT, 0);
      const pt = handoffPropCenterForPose(sPose, defaultSocket, hf.propType, width, height, senderCtx.effectiveScale);
      cx = pt.x;
      cy = pt.y;
      ownerId = senderCtx.actor.id;
      holderFacing = sPose.facing < 0 ? -1 : 1;
      const enterDur = Math.max(40, senderTraj.item.durationMs * 0.08);
      opacity = clamp01((playheadT - hf.enterStartMs) / enterDur);
    } else if (playheadT < hf.catchMs) {
      const sReleasePose = senderCtx.sampleBlendedAt(hf.releaseMs, 0);
      const rCatchPose = receiverCtx.sampleBlendedAt(hf.catchMs, 0);
      const startPt = handoffPropCenterForPose(sReleasePose, defaultSocket, hf.propType, width, height, senderCtx.effectiveScale);
      const catchSocket: AddonSocket = recvFirstTraj.item.action === "catch" ? "bothHands" : defaultSocket;
      const endPt = handoffPropCenterForPose(rCatchPose, catchSocket, hf.propType, width, height, receiverCtx.effectiveScale);
      const span = Math.max(1e-6, hf.catchMs - hf.releaseMs);
      const flightT = clamp01((playheadT - hf.releaseMs) / span);
      const dist = Math.hypot(endPt.x - startPt.x, endPt.y - startPt.y);
      const apex = dist > 40 ? Math.min(26, dist * 0.12) : 0;
      const fp = computeAddonFlightPoint(startPt, endPt, { from: 0, to: 1, apex }, flightT, 1);
      cx = fp.x;
      cy = fp.y;
      ownerId = flightT < 0.5 ? senderCtx.actor.id : receiverCtx.actor.id;
      holderFacing = flightT < 0.5 ? (sReleasePose.facing < 0 ? -1 : 1) : (rCatchPose.facing < 0 ? -1 : 1);
    } else {
      const evalT = Math.min(playheadT, hf.chainEndMs);
      const rPose = receiverCtx.sampleBlendedAt(evalT, 0);
      const activeRecvTraj =
        rPose.activeIndex >= hf.recvStartIdx && rPose.activeIndex <= hf.recvEndIdx
          ? receiverCtx.trajectories[rPose.activeIndex]!
          : recvLastTraj;
      const curSocket: AddonSocket = activeRecvTraj.item.action === "catch" ? "bothHands" : defaultSocket;
      const pt = handoffPropCenterForPose(rPose, curSocket, hf.propType, width, height, receiverCtx.effectiveScale);
      // Smooth short socket blend when transitioning from catch (bothHands) -> present-card (rHand)
      if (
        rPose.activeIndex > hf.recvStartIdx &&
        receiverCtx.trajectories[rPose.activeIndex - 1]?.item.action === "catch" &&
        evalT - activeRecvTraj.item.startMs < 120
      ) {
        const bothPt = handoffPropCenterForPose(rPose, "bothHands", hf.propType, width, height, receiverCtx.effectiveScale);
        const bt = clamp01((evalT - activeRecvTraj.item.startMs) / 120);
        cx = bothPt.x + (pt.x - bothPt.x) * bt;
        cy = bothPt.y + (pt.y - bothPt.y) * bt;
      } else {
        cx = pt.x;
        cy = pt.y;
      }
      ownerId = receiverCtx.actor.id;
      holderFacing = rPose.facing < 0 ? -1 : 1;

      if (!hf.persist) {
        const exitStart = hf.chainEndMs - Math.max(80, recvLastTraj.item.durationMs * 0.08);
        if (playheadT > exitStart) {
          opacity = clamp01(1 - (playheadT - exitStart) / Math.max(1e-6, hf.chainEndMs - exitStart));
        }
      }
    }

    if (opacity <= 0.001) continue;
    const flipX = holderFacing < 0 && ASYMMETRIC_FLIP_TYPES.has(hf.propType);
    handoffAddons.push({
      id: hf.propId,
      type: hf.propType,
      actorId: ownerId,
      layer: hf.overrideCfg?.layer ?? "front",
      x: Number((cx - width / 2).toFixed(3)),
      y: Number((cy - height / 2).toFixed(3)),
      width,
      height,
      rotation: Number(rotation.toFixed(3)),
      scale: Number(scale.toFixed(3)),
      opacity: Number(opacity.toFixed(3)),
      color,
      ...(hf.overrideCfg?.secondaryColor !== undefined ? { secondaryColor: hf.overrideCfg.secondaryColor } : {}),
      ...(flipX ? { flipX: true } : {}),
      ...(hf.overrideCfg?.text !== undefined ? { text: hf.overrideCfg.text } : {})
    });
  }

  const sortedEntries = [...sampledByIndex].sort((a, b) => a.zIndex - b.zIndex || a.actorIndex - b.actorIndex);
  const allAddons = [...sceneStage.addons, ...sortedEntries.flatMap((entry) => entry.addons), ...handoffAddons];

  // Apply procedural lookAt across actors using a clean snapshot of base+layered actors & props (no recursion)
  if (sampledByIndex.some((entry) => entry.lookAt !== undefined)) {
    const baseActorsById = new Map<string, SampledActorFrame>(
      sampledByIndex.map((entry) => [entry.actorFrame.id, entry.actorFrame])
    );
    for (const entry of sampledByIndex) {
      const lookAtSpec = entry.lookAt;
      if (!lookAtSpec) continue;
      let targetPoint: Point2D | null = null;
      if (lookAtSpec.target.kind === "point") {
        targetPoint = { x: lookAtSpec.target.x, y: lookAtSpec.target.y };
      } else if (lookAtSpec.target.kind === "actor") {
        const targetActor = baseActorsById.get(lookAtSpec.target.actorId);
        if (targetActor) {
          if (lookAtSpec.target.part === "hips") {
            const torso = targetActor.segments.find((s) => s.id === "torso");
            targetPoint = torso
              ? { x: torso.x1, y: torso.y1 }
              : { x: targetActor.x, y: targetActor.groundY - 70 * targetActor.scale };
          } else if (lookAtSpec.target.part === "hand") {
            const rFore = targetActor.segments.find((s) => s.id === "right-forearm");
            const lFore = targetActor.segments.find((s) => s.id === "left-forearm");
            if (rFore && lFore) {
              targetPoint = rFore.y2 <= lFore.y2 ? { x: rFore.x2, y: rFore.y2 } : { x: lFore.x2, y: lFore.y2 };
            } else if (rFore) {
              targetPoint = { x: rFore.x2, y: rFore.y2 };
            } else if (lFore) {
              targetPoint = { x: lFore.x2, y: lFore.y2 };
            } else {
              targetPoint = targetActor.head;
            }
          } else {
            targetPoint = targetActor.head;
          }
        }
      } else if (lookAtSpec.target.kind === "prop") {
        const targetPropId = lookAtSpec.target.propId;
        const propAddon =
          allAddons.find((a) => a.id === targetPropId) ??
          allAddons.find((a) => a.type === targetPropId);
        if (propAddon) {
          targetPoint = {
            x: propAddon.x + propAddon.width / 2,
            y: propAddon.y + propAddon.height / 2
          };
        }
      }
      if (targetPoint) {
        entry.actorFrame = applyProceduralLookAt(entry.actorFrame, targetPoint, {
          ...(lookAtSpec.weight !== undefined ? { weight: lookAtSpec.weight } : {}),
          ...(lookAtSpec.headTrack !== undefined ? { headTrack: lookAtSpec.headTrack } : {}),
          ...(lookAtSpec.torsoTrack !== undefined ? { torsoTrack: lookAtSpec.torsoTrack } : {})
        });
      }
    }
  }

  const primary = sampledByIndex[0]!.actorFrame;
  const sortedActors = sortedEntries.map((entry) => entry.actorFrame);

  const sampledFrame: SampledFrame = {
    timeMs: playheadT,
    action: primary.action,
    x: primary.x,
    groundY: primary.groundY,
    head: primary.head,
    segments: primary.segments,
    prop: null,
    ...(primary.facing !== undefined ? { facing: primary.facing } : {}),
    ...(primary.gazeDir !== undefined ? { gazeDir: primary.gazeDir } : {}),
    ...(primary.articulated ? { articulated: true } : {}),
    addons: allAddons,
    actors: sortedActors
  };

  if (spec.camera !== undefined) {
    sampledFrame.camera = sampleCamera(program, playheadT, sampledFrame);
  }

  if (hasSceneCallouts(program)) {
    sampledFrame.callouts = sampleCallouts(program, playheadT, sampledFrame);
  }

  const spotlightEnabled =
    spec.spotlight === true || (spec.spotlight === "auto" && spec.actors.length >= 3);
  if (spotlightEnabled && sortedActors.length > 0) {
    const SPOTLIGHT_DIM_OPACITY = 0.58;
    const SPOTLIGHT_PASSIVE_ACTIONS = new Set<string>(["idle", "seated-idle", "static-pose"]);
    const focalActorIds = new Set<string>();

    for (const actorFrame of sortedActors) {
      if (!SPOTLIGHT_PASSIVE_ACTIONS.has(actorFrame.action)) {
        focalActorIds.add(actorFrame.id);
      }
    }
    for (const callout of sampledFrame.callouts ?? []) {
      if (callout.actorId) focalActorIds.add(callout.actorId);
    }
    if (sampledFrame.camera?.activeActorId) {
      focalActorIds.add(sampledFrame.camera.activeActorId);
    }
    for (const ev of program.events ?? []) {
      if (ev.actorId && Math.abs(ev.timeMs - playheadT) <= 120) {
        const compiled = spec.actors.find((a) => a.id === ev.actorId);
        const emitsNamedCue = compiled?.actions.some((a) => a.emitCue === ev.marker);
        if (emitsNamedCue) focalActorIds.add(ev.actorId);
      }
    }

    const shouldDim = focalActorIds.size > 0 && focalActorIds.size < sortedActors.length;
    const actorOpacityMap = new Map<string, number>();

    for (const actorFrame of sortedActors) {
      if (!shouldDim || focalActorIds.has(actorFrame.id)) {
        actorFrame.opacity = 1;
        actorOpacityMap.set(actorFrame.id, 1);
      } else {
        // Compute smooth fade ramp near focal action transitions when in normal playback
        let dimWeight = 1;
        if (mode === "normal") {
          const compiled = spec.actors.find((a) => a.id === actorFrame.id);
          let nearestTransitionMs = Infinity;
          for (const act of compiled?.actions ?? []) {
            if (SPOTLIGHT_PASSIVE_ACTIONS.has(act.action)) continue;
            nearestTransitionMs = Math.min(
              nearestTransitionMs,
              Math.abs(playheadT - act.startMs),
              Math.abs(playheadT - (act.startMs + act.durationMs))
            );
          }
          if (nearestTransitionMs < 140) {
            const u = clamp01(nearestTransitionMs / 140);
            dimWeight = u * u * (3 - 2 * u);
          }
        }
        const opacity = Number((1 - (1 - SPOTLIGHT_DIM_OPACITY) * dimWeight).toFixed(3));
        actorFrame.opacity = opacity;
        actorOpacityMap.set(actorFrame.id, opacity);
      }
    }

    if (shouldDim && sampledFrame.addons) {
      sampledFrame.addons = sampledFrame.addons.map((addon) => {
        if (!addon.actorId) return addon;
        const ownerOpacity = actorOpacityMap.get(addon.actorId);
        if (ownerOpacity === undefined || ownerOpacity >= 0.999) return addon;
        return {
          ...addon,
          opacity: Number((addon.opacity * ownerOpacity).toFixed(3))
        };
      });
    }
  }

  return sampledFrame;
  };

  if (mode !== "normal") {
    return sampleSceneAt(requestedPlayheadT);
  }

  const actorLivingConfigMap = new Map<string, ReturnType<typeof resolveLivingMotionConfig>>();
  let anyLivingMotion = false;
  for (const actor of spec.actors) {
    const opt = actor.livingMotion !== undefined ? actor.livingMotion : spec.livingMotion;
    const cfg = resolveLivingMotionConfig(opt);
    actorLivingConfigMap.set(actor.id, cfg);
    if (cfg !== null) anyLivingMotion = true;
  }

  if (!anyLivingMotion) {
    return sampleSceneAt(requestedPlayheadT);
  }

  return applyLivingMotionByActor(
    sampleSceneAt,
    requestedPlayheadT,
    spec.durationMs,
    (actorId) => actorLivingConfigMap.get(actorId) ?? null,
    spec.actors[0]?.id
  );
}
