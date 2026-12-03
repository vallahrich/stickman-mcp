import { actionCatalog } from "./catalog.js";
import {
  CONTRACT_VERSION,
  CONTRACT_VERSION_MOVIE,
  CONTRACT_VERSION_V2,
  type Diagnostic,
  type LayerMask,
  type LivingMotionOption,
  type LivingMotionPreset,
  type LookAtSpec,
  type LookAtTarget,
  type MotionAccentsOption,
  type MotionLayerSpec,
  type TransitionMode
} from "./contract.js";
import { RUNTIME_ACTION_NAMES } from "./motion-library.js";
import { ADDON_TYPES } from "./props.js";

export const LIVING_MOTION_PRESETS = Object.freeze([
  "none",
  "subtle",
  "expressive",
  "snappy",
  "cartoon"
] as const);

export const LAYER_MASKS = Object.freeze([
  "upperBody",
  "leftArm",
  "rightArm",
  "bothArms",
  "head",
  "torso",
  "fullBody"
] as const);

export const TRANSITION_MODES = Object.freeze([
  "linear",
  "smooth",
  "contact-matched",
  "snappy"
] as const);

export const LOOK_AT_ACTOR_PARTS = Object.freeze([
  "head",
  "hips",
  "hand"
] as const);

const LIVING_MOTION_PRESET_SET = new Set<string>(LIVING_MOTION_PRESETS);
const LAYER_MASK_SET = new Set<string>(LAYER_MASKS);
const TRANSITION_MODE_SET = new Set<string>(TRANSITION_MODES);
const LOOK_AT_ACTOR_PART_SET = new Set<string>(LOOK_AT_ACTOR_PARTS);

const livingMotionSchemaDef = {
  oneOf: [
    { enum: LIVING_MOTION_PRESETS },
    {
      type: "object",
      additionalProperties: false,
      properties: {
        preset: { enum: LIVING_MOTION_PRESETS },
        breathing: { type: "number", minimum: 0, maximum: 2 },
        followThrough: { type: "number", minimum: 0, maximum: 2 },
        overshoot: { type: "number", minimum: 0, maximum: 2 },
        momentumLean: { type: "number", minimum: 0, maximum: 2 },
        headLag: { type: "number", minimum: 0, maximum: 2 },
        settleCushion: { type: "number", minimum: 0, maximum: 2 },
        microDrift: { type: "number", minimum: 0, maximum: 2 }
      }
    }
  ]
} as const;

const transitionModeSchemaDef = {
  enum: TRANSITION_MODES
} as const;

const layerMaskSchemaDef = {
  enum: LAYER_MASKS
} as const;

const motionLayerSchemaDef = {
  type: "object",
  additionalProperties: false,
  required: ["action", "mask"],
  properties: {
    id: { type: "string", minLength: 1 },
    action: { type: "string", minLength: 1 },
    mask: { $ref: "#/$defs/layerMask" },
    startMs: { type: "number", minimum: 0 },
    endMs: { type: "number", minimum: 0 },
    weight: { type: "number", minimum: 0, maximum: 1 },
    blendInMs: { type: "number", minimum: 0 },
    blendOutMs: { type: "number", minimum: 0 },
    loop: { type: "boolean" },
    speed: { type: "number", exclusiveMinimum: 0, maximum: 4 },
    amplitude: { type: "number", minimum: 0, maximum: 2 },
    mirrored: { type: "boolean" }
  }
} as const;

const lookAtTargetSchemaDef = {
  oneOf: [
    {
      type: "object",
      additionalProperties: false,
      required: ["kind", "x", "y"],
      properties: {
        kind: { const: "point" },
        x: { type: "number" },
        y: { type: "number" }
      }
    },
    {
      type: "object",
      additionalProperties: false,
      required: ["kind", "actorId"],
      properties: {
        kind: { const: "actor" },
        actorId: { type: "string", minLength: 1 },
        part: { enum: LOOK_AT_ACTOR_PARTS }
      }
    },
    {
      type: "object",
      additionalProperties: false,
      required: ["kind", "propId"],
      properties: {
        kind: { const: "prop" },
        propId: { type: "string", minLength: 1 }
      }
    }
  ]
} as const;

const lookAtSchemaDef = {
  type: "object",
  additionalProperties: false,
  required: ["target"],
  properties: {
    target: { $ref: "#/$defs/lookAtTarget" },
    weight: { type: "number", minimum: 0, maximum: 1 },
    headTrack: { type: "number", minimum: 0, maximum: 1 },
    torsoTrack: { type: "number", minimum: 0, maximum: 1 }
  }
} as const;

const motionAccentsSchemaDef = {
  oneOf: [
    { type: "boolean" },
    {
      type: "object",
      additionalProperties: false,
      properties: {
        trails: { type: "boolean" },
        impacts: { type: "boolean" },
        dynamicShadow: { type: "boolean" },
        intensity: { type: "number", minimum: 0, maximum: 2 }
      }
    }
  ]
} as const;

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isFiniteNum(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value);
}

function checkAllowedKeys(
  value: Record<string, unknown>,
  keys: readonly string[],
  path: string,
  diagnostics: Diagnostic[]
): void {
  for (const key of Object.keys(value)) {
    if (!keys.includes(key)) {
      diagnostics.push({
        path: `${path}.${key}`,
        code: "unknown_field",
        message: `Unknown field "${key}". Remove it or use a supported contract field.`
      });
    }
  }
}

export function validateLivingMotionOption(
  value: unknown,
  path: string,
  diagnostics: Diagnostic[]
): LivingMotionOption | undefined {
  if (typeof value === "string") {
    if (!LIVING_MOTION_PRESET_SET.has(value)) {
      diagnostics.push({
        path,
        code: "invalid_living_motion",
        message: `Unsupported livingMotion preset "${value}". Supported: ${LIVING_MOTION_PRESETS.join(", ")}.`
      });
      return undefined;
    }
    return value as LivingMotionPreset;
  }
  if (!isPlainRecord(value)) {
    diagnostics.push({
      path,
      code: "invalid_type",
      message: "livingMotion must be a preset name or configuration object."
    });
    return undefined;
  }
  const weightFields = [
    "breathing",
    "followThrough",
    "overshoot",
    "momentumLean",
    "headLag",
    "settleCushion",
    "microDrift"
  ] as const;
  checkAllowedKeys(value, ["preset", ...weightFields], path, diagnostics);
  if (value.preset !== undefined) {
    if (typeof value.preset !== "string" || !LIVING_MOTION_PRESET_SET.has(value.preset)) {
      diagnostics.push({
        path: `${path}.preset`,
        code: "invalid_living_motion",
        message: `Unsupported livingMotion preset "${String(value.preset)}". Supported: ${LIVING_MOTION_PRESETS.join(", ")}.`
      });
    }
  }
  for (const field of weightFields) {
    const v = value[field];
    if (v !== undefined && (!isFiniteNum(v) || v < 0 || v > 2)) {
      diagnostics.push({
        path: `${path}.${field}`,
        code: "out_of_range",
        message: `${field} must be a finite number from 0 to 2.`
      });
    }
  }
  return structuredClone(value as LivingMotionOption);
}

export function validateTransitionMode(
  value: unknown,
  path: string,
  diagnostics: Diagnostic[]
): TransitionMode | undefined {
  if (typeof value !== "string" || !TRANSITION_MODE_SET.has(value)) {
    diagnostics.push({
      path,
      code: "invalid_transition_mode",
      message: `Unsupported transitionMode "${String(value)}". Supported: ${TRANSITION_MODES.join(", ")}.`
    });
    return undefined;
  }
  return value as TransitionMode;
}

export function validateLookAtSpec(
  value: unknown,
  path: string,
  diagnostics: Diagnostic[]
): LookAtSpec | undefined {
  if (!isPlainRecord(value)) {
    diagnostics.push({
      path,
      code: "invalid_type",
      message: "lookAt must be an object with a target."
    });
    return undefined;
  }
  checkAllowedKeys(value, ["target", "weight", "headTrack", "torsoTrack"], path, diagnostics);
  const rawTarget = value.target;
  let validTarget: LookAtTarget | undefined;
  if (!isPlainRecord(rawTarget) || typeof rawTarget.kind !== "string") {
    diagnostics.push({
      path: `${path}.target`,
      code: "invalid_look_at_target",
      message: 'lookAt.target must be an object with kind "point", "actor", or "prop".'
    });
  } else if (rawTarget.kind === "point") {
    checkAllowedKeys(rawTarget, ["kind", "x", "y"], `${path}.target`, diagnostics);
    if (!isFiniteNum(rawTarget.x) || !isFiniteNum(rawTarget.y)) {
      diagnostics.push({
        path: `${path}.target`,
        code: "invalid_look_at_target",
        message: 'lookAt.target with kind "point" requires finite numeric x and y.'
      });
    } else {
      validTarget = { kind: "point", x: rawTarget.x, y: rawTarget.y };
    }
  } else if (rawTarget.kind === "actor") {
    checkAllowedKeys(rawTarget, ["kind", "actorId", "part"], `${path}.target`, diagnostics);
    if (typeof rawTarget.actorId !== "string" || !rawTarget.actorId.trim()) {
      diagnostics.push({
        path: `${path}.target.actorId`,
        code: "invalid_look_at_target",
        message: 'lookAt.target with kind "actor" requires a non-empty actorId.'
      });
    } else if (
      rawTarget.part !== undefined &&
      (typeof rawTarget.part !== "string" || !LOOK_AT_ACTOR_PART_SET.has(rawTarget.part))
    ) {
      diagnostics.push({
        path: `${path}.target.part`,
        code: "invalid_look_at_target",
        message: `lookAt.target.part must be one of ${LOOK_AT_ACTOR_PARTS.join(", ")}.`
      });
    } else {
      validTarget = {
        kind: "actor",
        actorId: rawTarget.actorId.trim(),
        ...(rawTarget.part !== undefined ? { part: rawTarget.part as "head" | "hips" | "hand" } : {})
      };
    }
  } else if (rawTarget.kind === "prop") {
    checkAllowedKeys(rawTarget, ["kind", "propId"], `${path}.target`, diagnostics);
    if (typeof rawTarget.propId !== "string" || !rawTarget.propId.trim()) {
      diagnostics.push({
        path: `${path}.target.propId`,
        code: "invalid_look_at_target",
        message: 'lookAt.target with kind "prop" requires a non-empty propId.'
      });
    } else {
      validTarget = { kind: "prop", propId: rawTarget.propId.trim() };
    }
  } else {
    diagnostics.push({
      path: `${path}.target.kind`,
      code: "invalid_look_at_target",
      message: `Unsupported lookAt.target.kind "${rawTarget.kind}". Expected "point", "actor", or "prop".`
    });
  }

  for (const field of ["weight", "headTrack", "torsoTrack"] as const) {
    const v = value[field];
    if (v !== undefined && (!isFiniteNum(v) || v < 0 || v > 1)) {
      diagnostics.push({
        path: `${path}.${field}`,
        code: "out_of_range",
        message: `${field} must be a finite number from 0 to 1.`
      });
    }
  }

  if (!validTarget) return undefined;
  return {
    target: validTarget,
    ...(isFiniteNum(value.weight) ? { weight: value.weight } : {}),
    ...(isFiniteNum(value.headTrack) ? { headTrack: value.headTrack } : {}),
    ...(isFiniteNum(value.torsoTrack) ? { torsoTrack: value.torsoTrack } : {})
  };
}

export function validateMotionLayers(
  value: unknown,
  path: string,
  diagnostics: Diagnostic[],
  isKnownAction?: (action: string) => boolean
): MotionLayerSpec[] | undefined {
  if (!Array.isArray(value)) {
    diagnostics.push({
      path,
      code: "invalid_type",
      message: "layers must be an array of motion layer specifications."
    });
    return undefined;
  }
  const out: MotionLayerSpec[] = [];
  for (let i = 0; i < value.length; i++) {
    const itemPath = `${path}[${i}]`;
    const item = value[i];
    if (!isPlainRecord(item)) {
      diagnostics.push({
        path: itemPath,
        code: "invalid_type",
        message: "Each motion layer must be an object."
      });
      continue;
    }
    checkAllowedKeys(
      item,
      ["id", "action", "mask", "startMs", "endMs", "weight", "blendInMs", "blendOutMs", "loop", "speed", "amplitude", "mirrored"],
      itemPath,
      diagnostics
    );
    if (item.id !== undefined && (typeof item.id !== "string" || !item.id.trim())) {
      diagnostics.push({ path: `${itemPath}.id`, code: "invalid_id", message: "layer.id must be a non-empty string." });
    }
    if (typeof item.action !== "string" || !item.action.trim()) {
      diagnostics.push({ path: `${itemPath}.action`, code: "invalid_action", message: "layer.action must be a non-empty string." });
    } else if (isKnownAction && !isKnownAction(item.action.trim())) {
      diagnostics.push({
        path: `${itemPath}.action`,
        code: "unsupported_action",
        message: `Unsupported layer action "${item.action}".`
      });
    }
    if (typeof item.mask !== "string" || !LAYER_MASK_SET.has(item.mask)) {
      diagnostics.push({
        path: `${itemPath}.mask`,
        code: "invalid_layer_mask",
        message: `Unsupported layer mask "${String(item.mask)}". Supported: ${LAYER_MASKS.join(", ")}.`
      });
    }
    if (item.startMs !== undefined && (!isFiniteNum(item.startMs) || item.startMs < 0)) {
      diagnostics.push({ path: `${itemPath}.startMs`, code: "out_of_range", message: "layer.startMs must be a non-negative finite number." });
    }
    if (item.endMs !== undefined && (!isFiniteNum(item.endMs) || item.endMs < 0)) {
      diagnostics.push({ path: `${itemPath}.endMs`, code: "out_of_range", message: "layer.endMs must be a non-negative finite number." });
    }
    if (isFiniteNum(item.startMs) && isFiniteNum(item.endMs) && item.endMs < item.startMs) {
      diagnostics.push({ path: `${itemPath}.endMs`, code: "out_of_range", message: "layer.endMs must be greater than or equal to layer.startMs." });
    }
    if (item.weight !== undefined && (!isFiniteNum(item.weight) || item.weight < 0 || item.weight > 1)) {
      diagnostics.push({ path: `${itemPath}.weight`, code: "out_of_range", message: "layer.weight must be a finite number from 0 to 1." });
    }
    if (item.blendInMs !== undefined && (!isFiniteNum(item.blendInMs) || item.blendInMs < 0)) {
      diagnostics.push({ path: `${itemPath}.blendInMs`, code: "out_of_range", message: "layer.blendInMs must be a non-negative finite number." });
    }
    if (item.blendOutMs !== undefined && (!isFiniteNum(item.blendOutMs) || item.blendOutMs < 0)) {
      diagnostics.push({ path: `${itemPath}.blendOutMs`, code: "out_of_range", message: "layer.blendOutMs must be a non-negative finite number." });
    }
    if (item.loop !== undefined && typeof item.loop !== "boolean") {
      diagnostics.push({ path: `${itemPath}.loop`, code: "invalid_type", message: "layer.loop must be a boolean." });
    }
    if (item.speed !== undefined && (!isFiniteNum(item.speed) || item.speed <= 0 || item.speed > 4)) {
      diagnostics.push({ path: `${itemPath}.speed`, code: "out_of_range", message: "layer.speed must be a finite number in (0, 4]." });
    }
    if (item.amplitude !== undefined && (!isFiniteNum(item.amplitude) || item.amplitude < 0 || item.amplitude > 2)) {
      diagnostics.push({ path: `${itemPath}.amplitude`, code: "out_of_range", message: "layer.amplitude must be a finite number from 0 to 2." });
    }
    if (item.mirrored !== undefined && typeof item.mirrored !== "boolean") {
      diagnostics.push({ path: `${itemPath}.mirrored`, code: "invalid_type", message: "layer.mirrored must be a boolean." });
    }

    if (typeof item.action === "string" && item.action.trim() && typeof item.mask === "string" && LAYER_MASK_SET.has(item.mask)) {
      out.push({
        ...(typeof item.id === "string" && item.id.trim() ? { id: item.id.trim() } : {}),
        action: item.action.trim(),
        mask: item.mask as LayerMask,
        ...(isFiniteNum(item.startMs) ? { startMs: item.startMs } : {}),
        ...(isFiniteNum(item.endMs) ? { endMs: item.endMs } : {}),
        ...(isFiniteNum(item.weight) ? { weight: item.weight } : {}),
        ...(isFiniteNum(item.blendInMs) ? { blendInMs: item.blendInMs } : {}),
        ...(isFiniteNum(item.blendOutMs) ? { blendOutMs: item.blendOutMs } : {}),
        ...(typeof item.loop === "boolean" ? { loop: item.loop } : {}),
        ...(isFiniteNum(item.speed) ? { speed: item.speed } : {}),
        ...(isFiniteNum(item.amplitude) ? { amplitude: item.amplitude } : {}),
        ...(typeof item.mirrored === "boolean" ? { mirrored: item.mirrored } : {})
      });
    }
  }
  return out;
}

export function validateMotionAccentsOption(
  value: unknown,
  path: string,
  diagnostics: Diagnostic[]
): MotionAccentsOption | undefined {
  if (typeof value === "boolean") return value;
  if (!isPlainRecord(value)) {
    diagnostics.push({
      path,
      code: "invalid_type",
      message: "motionAccents must be a boolean or configuration object."
    });
    return undefined;
  }
  checkAllowedKeys(value, ["trails", "impacts", "dynamicShadow", "intensity"], path, diagnostics);
  for (const field of ["trails", "impacts", "dynamicShadow"] as const) {
    if (value[field] !== undefined && typeof value[field] !== "boolean") {
      diagnostics.push({ path: `${path}.${field}`, code: "invalid_type", message: `${field} must be a boolean.` });
    }
  }
  if (value.intensity !== undefined && (!isFiniteNum(value.intensity) || value.intensity < 0 || value.intensity > 2)) {
    diagnostics.push({ path: `${path}.intensity`, code: "out_of_range", message: "intensity must be a finite number from 0 to 2." });
  }
  return structuredClone(value as MotionAccentsOption);
}

export const animationSchema = {
  $schema: "https://json-schema.org/draft/2020-12/schema",
  $id: "https://stickman-mcp.dev/schemas/animation-v1.json",
  title: "Stickman animation",
  type: "object",
  additionalProperties: false,
  required: ["version", "canvas", "durationMs", "actions"],
  properties: {
    version: { const: CONTRACT_VERSION },
    canvas: {
      type: "object",
      additionalProperties: false,
      required: ["width", "height", "fps"],
      properties: {
        width: { type: "integer", minimum: 64, maximum: 4096 },
        height: { type: "integer", minimum: 64, maximum: 4096 },
        fps: { type: "integer", minimum: 1, maximum: 60 }
      }
    },
    durationMs: { type: "integer", minimum: 100, maximum: 120000 },
    actor: {
      type: "object",
      additionalProperties: false,
      properties: {
        x: { type: "number" },
        groundY: { type: "number" },
        color: { type: "string", pattern: "^#[0-9a-fA-F]{6}$" },
        livingMotion: { $ref: "#/$defs/livingMotion" },
        transitionMode: { $ref: "#/$defs/transitionMode" },
        layers: { type: "array", items: { $ref: "#/$defs/motionLayer" } },
        lookAt: { $ref: "#/$defs/lookAt" }
      }
    },
    livingMotion: { $ref: "#/$defs/livingMotion" },
    transitionMode: { $ref: "#/$defs/transitionMode" },
    layers: { type: "array", items: { $ref: "#/$defs/motionLayer" } },
    lookAt: { $ref: "#/$defs/lookAt" },
    motionAccents: { $ref: "#/$defs/motionAccents" },
    targets: {
      type: "object",
      additionalProperties: { $ref: "#/$defs/point" }
    },
    prop: {
      type: "object",
      additionalProperties: false,
      required: ["id", "x", "y", "width", "height", "toX", "handle"],
      properties: {
        id: { type: "string", minLength: 1 },
        x: { type: "number" },
        y: { type: "number" },
        width: { type: "number", exclusiveMinimum: 0 },
        height: { type: "number", exclusiveMinimum: 0 },
        toX: { type: "number" },
        handle: { $ref: "#/$defs/point" }
      }
    },
    actions: {
      type: "array",
      items: {
        type: "object",
        additionalProperties: false,
        required: ["action", "startMs", "durationMs"],
        properties: {
          action: { enum: RUNTIME_ACTION_NAMES },
          startMs: { type: "integer", minimum: 0 },
          durationMs: { type: "integer", minimum: 300 },
          speed: { type: "number", minimum: 0.5, maximum: 2 },
          blendMs: { type: "integer", minimum: 0, maximum: 5000 },
          target: { type: "string", minLength: 1 },
          transitionMode: { $ref: "#/$defs/transitionMode" },
          lookAt: { $ref: "#/$defs/lookAt" }
        }
      }
    }
  },
  $defs: {
    point: {
      type: "object",
      additionalProperties: false,
      required: ["x", "y"],
      properties: { x: { type: "number" }, y: { type: "number" } }
    },
    livingMotion: livingMotionSchemaDef,
    transitionMode: transitionModeSchemaDef,
    layerMask: layerMaskSchemaDef,
    motionLayer: motionLayerSchemaDef,
    lookAtTarget: lookAtTargetSchemaDef,
    lookAt: lookAtSchemaDef,
    motionAccents: motionAccentsSchemaDef
  }
} as const;

const V2_ACTION_IDS = Object.freeze([
  ...RUNTIME_ACTION_NAMES,
  ...actionCatalog.map((item) => item.id)
]);

export const animationSchemaV2 = {
  $schema: "https://json-schema.org/draft/2020-12/schema",
  $id: "https://stickman-mcp.dev/schemas/animation-v2.json",
  title: "Stickman animation v2",
  type: "object",
  additionalProperties: false,
  required: ["version"],
  anyOf: [
    { required: ["actors"] },
    { required: ["actions"] }
  ],
  properties: {
    version: { const: CONTRACT_VERSION_V2 },
    canvas: {
      type: "object",
      additionalProperties: false,
      properties: {
        width: { type: "integer", minimum: 64, maximum: 4096 },
        height: { type: "integer", minimum: 64, maximum: 4096 },
        fps: { type: "integer", minimum: 1, maximum: 60 }
      }
    },
    durationMs: { type: "integer", minimum: 100, maximum: 120000 },
    groundY: { type: "number" },
    theme: {
      type: "object",
      additionalProperties: false,
      properties: {
        accentColor: { type: "string", pattern: "^#[0-9a-fA-F]{6}$" },
        background: { type: "string", pattern: "^#[0-9a-fA-F]{6}$" },
        style: { enum: ["default", "blueprint"] }
      }
    },
    addons: { enum: ["auto", "none"] },
    anchors: {
      type: "object",
      additionalProperties: { $ref: "#/$defs/partialPoint" }
    },
    targets: {
      type: "object",
      additionalProperties: { $ref: "#/$defs/partialPoint" }
    },
    actor: {
      type: "object",
      additionalProperties: false,
      properties: {
        id: { type: "string", minLength: 1 },
        label: { type: "string" },
        x: { oneOf: [{ type: "number" }, { type: "string", minLength: 1 }] },
        groundY: { type: "number" },
        color: { type: "string", pattern: "^#[0-9a-fA-F]{6}$" },
        accessory: { enum: ["none", "tie", "hat", "glasses", "badge"] },
        accentColor: { type: "string", pattern: "^#[0-9a-fA-F]{6}$" },
        scale: { type: "number", minimum: 0.25, maximum: 2.5 },
        zIndex: { type: "number" },
        depth: { type: "number", minimum: 0, maximum: 1 },
        facing: { enum: [-1, 1, "left", "right"] },
        gaze: { $ref: "#/$defs/gazeTarget" },
        livingMotion: { $ref: "#/$defs/livingMotion" },
        transitionMode: { $ref: "#/$defs/transitionMode" },
        layers: { type: "array", items: { $ref: "#/$defs/motionLayer" } },
        lookAt: { $ref: "#/$defs/lookAt" }
      }
    },
    livingMotion: { $ref: "#/$defs/livingMotion" },
    transitionMode: { $ref: "#/$defs/transitionMode" },
    layers: { type: "array", items: { $ref: "#/$defs/motionLayer" } },
    lookAt: { $ref: "#/$defs/lookAt" },
    motionAccents: { $ref: "#/$defs/motionAccents" },
    prop: {
      type: "object",
      additionalProperties: false,
      required: ["id", "x", "y", "width", "height", "toX", "handle"],
      properties: {
        id: { type: "string", minLength: 1 },
        x: { type: "number" },
        y: { type: "number" },
        width: { type: "number", exclusiveMinimum: 0 },
        height: { type: "number", exclusiveMinimum: 0 },
        toX: { type: "number" },
        handle: { $ref: "#/$defs/point" }
      }
    },
    stageProps: {
      type: "array",
      items: { $ref: "#/$defs/stageProp" }
    },
    customMotions: {
      type: "object",
      additionalProperties: { $ref: "#/$defs/customMotion" }
    },
    camera: {
      oneOf: [
        { const: "auto-director" },
        { type: "array", items: { $ref: "#/$defs/cameraKeyframe" } }
      ]
    },
    spotlight: {
      oneOf: [
        { type: "boolean" },
        { const: "auto" }
      ]
    },
    callouts: {
      type: "array",
      items: { $ref: "#/$defs/calloutSpec" }
    },
    actors: {
      type: "array",
      minItems: 1,
      maxItems: 8,
      items: { $ref: "#/$defs/actorSpec" }
    },
    actions: {
      type: "array",
      items: { $ref: "#/$defs/choreographAction" }
    }
  },
  $defs: {
    point: {
      type: "object",
      additionalProperties: false,
      required: ["x", "y"],
      properties: { x: { type: "number" }, y: { type: "number" } }
    },
    livingMotion: livingMotionSchemaDef,
    transitionMode: transitionModeSchemaDef,
    layerMask: layerMaskSchemaDef,
    motionLayer: motionLayerSchemaDef,
    lookAtTarget: lookAtTargetSchemaDef,
    lookAt: lookAtSchemaDef,
    motionAccents: motionAccentsSchemaDef,
    partialPoint: {
      type: "object",
      additionalProperties: false,
      required: ["x"],
      properties: { x: { type: "number" }, y: { type: "number" } }
    },
    targetRef: {
      oneOf: [
        { type: "string", minLength: 1 },
        { $ref: "#/$defs/partialPoint" }
      ]
    },
    gazeTarget: {
      oneOf: [
        { enum: ["forward", "down", "up", "target"] },
        { $ref: "#/$defs/point" }
      ]
    },
    addonConfig: {
      type: "object",
      additionalProperties: false,
      properties: {
        id: { type: "string", minLength: 1 },
        type: { enum: ADDON_TYPES },
        actorId: { type: "string", minLength: 1 },
        socket: { enum: ["rHand", "lHand", "bothHands", "aboveHead", "eyes", "wrist", "rFoot", "lFoot", "stage"] },
        layer: { enum: ["back", "front"] },
        x: { type: "number" },
        y: { type: "number" },
        dx: { type: "number" },
        dy: { type: "number" },
        width: { type: "number", exclusiveMinimum: 0 },
        height: { type: "number", exclusiveMinimum: 0 },
        rotation: { type: "number" },
        scale: { type: "number", exclusiveMinimum: 0 },
        opacity: { type: "number", minimum: 0, maximum: 1 },
        color: { type: "string" },
        secondaryColor: { type: "string" },
        text: { type: "string" },
        hinge: { enum: ["left", "right"] },
        doubleSided: { type: "boolean" },
        topLandingWidth: { type: "number", exclusiveMinimum: 0 },
        open: { type: "number", minimum: 0, maximum: 1 },
        ink: { type: "number", minimum: 0, maximum: 1 },
        netBulge: { type: "number", minimum: 0 },
        enter: { enum: ["pop", "fade", "slide", "instant"] },
        enterAt: { type: "number", minimum: 0, maximum: 1 },
        enterDuration: { type: "number", minimum: 0, maximum: 1 },
        slideFrom: { enum: ["left", "right", "top", "bottom"] },
        exit: { enum: ["shrink", "fade", "tip", "persist", "instant"] },
        exitAt: { type: "number", minimum: 0, maximum: 1 },
        exitDuration: { type: "number", minimum: 0, maximum: 1 },
        persist: { type: "boolean" },
        attachWindow: {
          type: "object",
          additionalProperties: false,
          properties: {
            from: { type: "number", minimum: 0, maximum: 1 },
            until: { type: "number", minimum: 0, maximum: 1 },
            pinOnRelease: { type: "boolean" },
            pinnedPoint: { $ref: "#/$defs/point" }
          }
        },
        flight: {
          type: "object",
          additionalProperties: false,
          required: ["from", "to"],
          properties: {
            from: { type: "number", minimum: 0, maximum: 1 },
            to: { type: "number", minimum: 0, maximum: 1 },
            target: {
              oneOf: [
                { type: "string", minLength: 1 },
                { $ref: "#/$defs/point" }
              ]
            },
            apex: { type: "number" },
            spin: { type: "number" },
            releaseOffset: { $ref: "#/$defs/point" },
            dropToGroundAt: { type: "number", minimum: 0, maximum: 1 }
          }
        },
        impact: {
          type: "object",
          additionalProperties: false,
          required: ["at"],
          properties: {
            at: { type: "number", minimum: 0, maximum: 1 },
            duration: { type: "number", minimum: 0, maximum: 1 },
            peakBulge: { type: "number", minimum: 0 }
          }
        },
        keyframes: {
          type: "array",
          items: {
            type: "object",
            additionalProperties: false,
            required: ["at"],
            properties: {
              at: { type: "number", minimum: 0, maximum: 1 },
              x: { type: "number" },
              y: { type: "number" },
              rotation: { type: "number" },
              scale: { type: "number", minimum: 0 },
              opacity: { type: "number", minimum: 0, maximum: 1 },
              open: { type: "number", minimum: 0, maximum: 1 },
              ink: { type: "number", minimum: 0, maximum: 1 },
              netBulge: { type: "number", minimum: 0 }
            }
          }
        }
      }
    },
    addonItem: {
      oneOf: [
        { enum: ADDON_TYPES },
        { $ref: "#/$defs/addonConfig" }
      ]
    },
    stageProp: {
      type: "object",
      additionalProperties: false,
      required: ["id", "type"],
      properties: {
        id: { type: "string", minLength: 1 },
        type: { enum: ADDON_TYPES },
        x: { type: "number" },
        y: { type: "number" },
        anchor: { type: "string", minLength: 1 },
        width: { type: "number", exclusiveMinimum: 0 },
        height: { type: "number", exclusiveMinimum: 0 },
        facing: { enum: ["left", "right"] },
        color: { type: "string", minLength: 1 },
        text: { type: "string" },
        layer: { enum: ["back", "front"] },
        scale: { type: "number", exclusiveMinimum: 0, maximum: 5 }
      }
    },
    handoffSpec: {
      type: "object",
      additionalProperties: false,
      required: ["actorId"],
      properties: {
        actorId: { type: "string", minLength: 1 },
        propType: { enum: ADDON_TYPES },
        propId: { type: "string", minLength: 1 },
        atProgress: { type: "number", minimum: 0, maximum: 1 }
      }
    },
    customMotion: {
      type: "object",
      additionalProperties: true,
      required: ["frames"],
      properties: {
        id: { type: "string", minLength: 1 },
        name: { type: "string", minLength: 1 },
        label: { type: "string" },
        frames: {
          oneOf: [
            { type: "integer", minimum: 2, maximum: 1800 },
            { type: "array", minItems: 2 }
          ]
        },
        fps: { type: "number", exclusiveMinimum: 0, maximum: 120 },
        loop: { type: "boolean" },
        kind: { enum: ["oneshot", "loop", "hold"] },
        travel: { enum: ["in-place", "travel"] },
        facingChange: { enum: [0, 90, 180] },
        prop: { oneOf: [{ type: "string" }, { type: "null" }] },
        aim: { oneOf: [{ enum: ["hand", "head"] }, { type: "null" }] },
        markers: { type: "object", additionalProperties: { type: "number" } },
        strideLength: { type: "number" },
        poseKeys: { type: "array", minItems: 1 }
      }
    },
    cameraKeyframe: {
      type: "object",
      additionalProperties: false,
      properties: {
        timeMs: { type: "number", minimum: 0 },
        atCue: { type: "string", minLength: 1 },
        x: { type: "number" },
        y: { type: "number" },
        zoom: { type: "number", minimum: 0.5, maximum: 3 },
        followActor: { type: "string", minLength: 1 },
        framing: { enum: ["center", "thirds-left", "thirds-right"] },
        holdMs: { type: "number", minimum: 0 },
        ease: { enum: ["inOut", "linear", "cut"] }
      }
    },
    calloutSpec: {
      type: "object",
      additionalProperties: false,
      required: ["text"],
      properties: {
        id: { type: "string", minLength: 1 },
        kind: { enum: ["speech", "thought", "status", "caption"] },
        text: { type: "string", minLength: 1 },
        actorId: { type: "string", minLength: 1 },
        startMs: { type: "number", minimum: 0 },
        durationMs: { type: "number", exclusiveMinimum: 0 },
        atCue: { type: "string", minLength: 1 },
        tone: { enum: ["neutral", "accent", "success", "warning", "danger"] },
        icon: { enum: ["alert", "check", "info", "spark", "metric"] }
      }
    },
    choreographAction: {
      type: "object",
      additionalProperties: false,
      required: ["action"],
      properties: {
        action: {
          anyOf: [
            { enum: V2_ACTION_IDS },
            { type: "string", minLength: 1 }
          ]
        },
        startMs: { type: "integer", minimum: 0 },
        durationMs: { type: "integer", minimum: 100 },
        delayMs: { type: "integer", minimum: 0 },
        from: { $ref: "#/$defs/targetRef" },
        to: { $ref: "#/$defs/targetRef" },
        target: { type: "string", minLength: 1 },
        gaze: { $ref: "#/$defs/gazeTarget" },
        speed: { type: "number", minimum: 0.5, maximum: 2 },
        blendMs: { type: "integer", minimum: 0, maximum: 5000 },
        transitionMode: { $ref: "#/$defs/transitionMode" },
        lookAt: { $ref: "#/$defs/lookAt" },
        afterCue: { type: "string", minLength: 1 },
        emitCue: { type: "string", minLength: 1 },
        emitCueAt: { type: "string", minLength: 1 },
        addon: {
          oneOf: [
            { type: "boolean" },
            { enum: ["auto", "none"] },
            { $ref: "#/$defs/addonItem" },
            { type: "array", items: { $ref: "#/$defs/addonItem" } }
          ]
        },
        persist: { type: "boolean" },
        handoffTo: { $ref: "#/$defs/handoffSpec" },
        toGround: { type: "boolean" },
        say: { type: "string", minLength: 1 },
        think: { type: "string", minLength: 1 },
        badge: { type: "string", minLength: 1 }
      }
    },
    actorSpec: {
      type: "object",
      additionalProperties: false,
      required: ["id", "actions"],
      properties: {
        id: { type: "string", minLength: 1 },
        label: { type: "string" },
        x: { oneOf: [{ type: "number" }, { type: "string", minLength: 1 }] },
        groundY: { type: "number" },
        color: { type: "string", pattern: "^#[0-9a-fA-F]{6}$" },
        accessory: { enum: ["none", "tie", "hat", "glasses", "badge"] },
        accentColor: { type: "string", pattern: "^#[0-9a-fA-F]{6}$" },
        scale: { type: "number", minimum: 0.25, maximum: 2.5 },
        zIndex: { type: "number" },
        depth: { type: "number", minimum: 0, maximum: 1 },
        facing: { enum: [-1, 1, "left", "right"] },
        gaze: { $ref: "#/$defs/gazeTarget" },
        livingMotion: { $ref: "#/$defs/livingMotion" },
        transitionMode: { $ref: "#/$defs/transitionMode" },
        layers: { type: "array", items: { $ref: "#/$defs/motionLayer" } },
        lookAt: { $ref: "#/$defs/lookAt" },
        actions: {
          type: "array",
          items: { $ref: "#/$defs/choreographAction" }
        }
      }
    }
  }
} as const;

export const BACKDROP_PRESETS = Object.freeze([
  "none",
  "office",
  "datacenter",
  "war-room",
  "classroom",
  "court",
  "outdoor"
] as const);

export const SCENE_TRANSITION_KINDS = Object.freeze([
  "cut",
  "fade",
  "wipe"
] as const);

export const movieSchema = {
  $schema: "https://json-schema.org/draft/2020-12/schema",
  $id: "https://stickman-mcp.dev/schemas/movie-v1.json",
  title: "Stickman multi-scene movie",
  type: "object",
  additionalProperties: false,
  required: ["scenes"],
  properties: {
    version: { const: CONTRACT_VERSION_MOVIE },
    title: { type: "string", minLength: 1 },
    canvas: {
      type: "object",
      additionalProperties: false,
      properties: {
        width: { type: "integer", minimum: 64, maximum: 4096 },
        height: { type: "integer", minimum: 64, maximum: 4096 },
        fps: { type: "integer", minimum: 1, maximum: 60 }
      }
    },
    theme: animationSchemaV2.properties.theme,
    trimIdleTails: { type: "boolean" },
    scenes: {
      type: "array",
      minItems: 1,
      maxItems: 16,
      items: { $ref: "#/$defs/movieScene" }
    }
  },
  $defs: {
    ...animationSchemaV2.$defs,
    sceneTransition: {
      oneOf: [
        { enum: SCENE_TRANSITION_KINDS },
        {
          type: "object",
          additionalProperties: false,
          required: ["kind"],
          properties: {
            kind: { enum: SCENE_TRANSITION_KINDS },
            durationMs: { type: "integer", minimum: 0, maximum: 5000 }
          }
        }
      ]
    },
    movieScene: {
      type: "object",
      additionalProperties: false,
      required: ["id"],
      anyOf: [
        { required: ["actors"] },
        { required: ["actions"] }
      ],
      properties: {
        id: { type: "string", minLength: 1 },
        title: { type: "string" },
        caption: { type: "string" },
        backdrop: { enum: BACKDROP_PRESETS },
        transition: { $ref: "#/$defs/sceneTransition" },
        trimIdleTails: { type: "boolean" },
        maxIdleTailMs: { type: "integer", minimum: 0, maximum: 30000 },
        durationMs: animationSchemaV2.properties.durationMs,
        groundY: animationSchemaV2.properties.groundY,
        theme: animationSchemaV2.properties.theme,
        addons: animationSchemaV2.properties.addons,
        anchors: animationSchemaV2.properties.anchors,
        targets: animationSchemaV2.properties.targets,
        actor: animationSchemaV2.properties.actor,
        stageProps: animationSchemaV2.properties.stageProps,
        customMotions: animationSchemaV2.properties.customMotions,
        camera: animationSchemaV2.properties.camera,
        spotlight: animationSchemaV2.properties.spotlight,
        callouts: animationSchemaV2.properties.callouts,
        livingMotion: animationSchemaV2.properties.livingMotion,
        transitionMode: animationSchemaV2.properties.transitionMode,
        layers: animationSchemaV2.properties.layers,
        lookAt: animationSchemaV2.properties.lookAt,
        motionAccents: animationSchemaV2.properties.motionAccents,
        actors: animationSchemaV2.properties.actors,
        actions: animationSchemaV2.properties.actions
      }
    }
  }
} as const;

