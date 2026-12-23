import {
  CONTRACT_VERSION_V2,
  type ActorAccessory,
  type AnimationSpec,
  type AnimationSpecV2,
  type CalloutKind,
  type CalloutTone,
  type CompiledAnimation,
  type MotionAccentsOption,
  type PlaybackMode,
  type Point2D,
  type RenderStyle,
  type SampledActorFrame,
  type SampledFrame,
  type Segment
} from "./contract.js";
import { hasSceneCallouts } from "./callouts.js";
import { sampleAnimation } from "./compiler.js";
import { defaultAddonsForAction } from "./props.js";
import { actorToSampledFrame, frameGeometry, renderSvgFrame } from "./render.js";
import { clamp, clamp01, indexSegments } from "./rig-kinematics.js";

export const LOTTIE_SPEC_VERSION = "5.7.1" as const;
export const MOTION_SCHEMA_VERSION = "stickman.motion/1.0" as const;
export const PORTABLE_EXPORT_GENERATOR = "stickman-mcp/0.4.0" as const;

export type RgbaNormalized = [number, number, number, number];

const NAMED_CSS_HEX: Readonly<Record<string, string>> = {
  transparent: "#00000000", black: "#000", white: "#fff", red: "#f00", green: "#008000",
  blue: "#00f", yellow: "#ff0", cyan: "#0ff", aqua: "#0ff", magenta: "#f0f", fuchsia: "#f0f",
  gray: "#808080", grey: "#808080", silver: "#c0c0c0", maroon: "#800000", olive: "#808000",
  lime: "#0f0", teal: "#008080", navy: "#000080", purple: "#800080", orange: "#ffa500",
  pink: "#ffc0cb", brown: "#a52a2a", gold: "#ffd700", coral: "#ff7f50", crimson: "#dc143c",
  indigo: "#4b0082", violet: "#ee82ee", salmon: "#fa8072", tomato: "#ff6347",
  turquoise: "#40e0d0", skyblue: "#87ceeb", steelblue: "#4682b4", slategray: "#708090",
  slategrey: "#708090", darkslategray: "#2f4f4f", darkslategrey: "#2f4f4f",
  lightgray: "#d3d3d3", lightgrey: "#d3d3d3", darkgray: "#a9a9a9", darkgrey: "#a9a9a9",
  whitesmoke: "#f5f5f5", ivory: "#fffff0", beige: "#f5f5dc", charcoal: "#202124"
};

const REQUIRED_SEGMENT_IDS = [
  "torso",
  "left-upper-arm",
  "left-forearm",
  "right-upper-arm",
  "right-forearm",
  "left-thigh",
  "left-shin",
  "right-thigh",
  "right-shin"
] as const;

type RequiredSegmentId = (typeof REQUIRED_SEGMENT_IDS)[number];
type RequiredSegments = Record<RequiredSegmentId, Segment>;

const unitClamp = (v: number): number => (Number.isFinite(v) ? clamp01(v) : 0);

function roundNum(value: number, precision: number): number {
  if (!Number.isFinite(value)) return 0;
  const factor = 10 ** precision;
  const rounded = Math.round(value * factor) / factor;
  return Math.abs(rounded) < 1e-9 ? 0 : rounded;
}

function normalizePrecision(precision?: number, fallback = 2): number {
  if (precision === undefined) return fallback;
  if (!Number.isFinite(precision)) throw new RangeError("precision must be a finite number.");
  return clamp(Math.round(precision), 0, 6);
}

function normalizePositiveNumber(value: number | undefined, fallback: number, name: string): number {
  const resolved = value ?? fallback;
  if (typeof resolved !== "number" || !Number.isFinite(resolved) || resolved <= 0) {
    throw new RangeError(`${name} must be a positive finite number.`);
  }
  return resolved;
}

function escapeXml(value: string): string {
  return value
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\uFFFE\uFFFF]/g, "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&apos;");
}

function hslToRgb(hDeg: number, s: number, l: number): [number, number, number] {
  const h = (((hDeg % 360) + 360) % 360) / 360;
  const sat = unitClamp(s);
  const light = unitClamp(l);
  if (sat === 0) return [light, light, light];
  const q = light < 0.5 ? light * (1 + sat) : light + sat - light * sat;
  const p = 2 * light - q;
  const hue2rgb = (tIn: number): number => {
    const t = tIn < 0 ? tIn + 1 : tIn > 1 ? tIn - 1 : tIn;
    if (t < 1 / 6) return p + (q - p) * 6 * t;
    if (t < 1 / 2) return q;
    if (t < 2 / 3) return p + (q - p) * (2 / 3 - t) * 6;
    return p;
  };
  return [hue2rgb(h + 1 / 3), hue2rgb(h), hue2rgb(h - 1 / 3)];
}

function parseAlphaToken(token?: string): number {
  if (token === undefined) return 1;
  return unitClamp(parseFloat(token) / (token.endsWith("%") ? 100 : 1));
}

export function cssColorToLottieRgba(color: string, precision = 4): RgbaNormalized {
  const p = normalizePrecision(precision, 4);
  const trimmed = color.trim().toLowerCase();
  if (!trimmed) return [0, 0, 0, 1];
  const raw = NAMED_CSS_HEX[trimmed] ?? trimmed;

  if (raw.startsWith("#")) {
    const hex = raw.slice(1);
    if (/^([0-9a-f]{3,4}|[0-9a-f]{6}|[0-9a-f]{8})$/.test(hex)) {
      const full = hex.length <= 4 ? [...hex].map((c) => c + c).join("") : hex;
      const r = parseInt(full.slice(0, 2), 16) / 255;
      const g = parseInt(full.slice(2, 4), 16) / 255;
      const b = parseInt(full.slice(4, 6), 16) / 255;
      const a = full.length === 8 ? parseInt(full.slice(6, 8), 16) / 255 : 1;
      return [roundNum(r, p), roundNum(g, p), roundNum(b, p), roundNum(a, p)];
    }
  }

  const fnMatch = /^(rgba?|hsla?)\(\s*([^)]+)\s*\)$/.exec(raw);
  if (fnMatch) {
    const parts = fnMatch[2]!.replace("/", " ").split(/[\s,]+/).filter(Boolean);
    if (parts.length >= 3) {
      const a = parseAlphaToken(parts[3]);
      if (fnMatch[1]!.startsWith("rgb")) {
        const ch = (tok: string): number =>
          unitClamp(parseFloat(tok) / (tok.endsWith("%") ? 100 : 255));
        return [roundNum(ch(parts[0]!), p), roundNum(ch(parts[1]!), p), roundNum(ch(parts[2]!), p), roundNum(a, p)];
      }
      const [r, g, b] = hslToRgb(parseFloat(parts[0]!), parseFloat(parts[1]!) / 100, parseFloat(parts[2]!) / 100);
      return [roundNum(r, p), roundNum(g, p), roundNum(b, p), roundNum(a, p)];
    }
  }

  return [roundNum(32 / 255, p), roundNum(33 / 255, p), roundNum(36 / 255, p), 1];
}

const getDefaultActorColor = (compiled: CompiledAnimation): string => compiled.spec.actor?.color ?? "#202124";

const getThemeBackground = (compiled: CompiledAnimation): string | undefined =>
  compiled.contractVersion === CONTRACT_VERSION_V2
    ? (compiled.spec as AnimationSpecV2).theme?.background
    : undefined;

function extractFrameActors(frame: SampledFrame, defaultColor: string): SampledActorFrame[] {
  if (frame.actors && frame.actors.length > 0) return frame.actors;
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
      scale: 1,
      zIndex: 0
    }
  ];
}

function sampleFrames(
  compiled: CompiledAnimation,
  fps: number,
  mode: PlaybackMode,
  includeTerminal: boolean
): { frames: SampledFrame[]; frameCount: number } {
  const durationMs = compiled.spec.durationMs;
  const frameCount = Math.max(2, Math.ceil((durationMs * fps) / 1000));
  // Lottie samples frameCount + 1 points (t = 0..op) so the terminal keyframe lands at t = op.
  const steps = includeTerminal ? frameCount : frameCount - 1;
  const frames: SampledFrame[] = [];
  for (let i = 0; i <= steps; i++) {
    frames.push(sampleAnimation(compiled, (durationMs * i) / steps, mode));
  }
  return { frames, frameCount };
}

function hasActiveMotionAccents(option?: MotionAccentsOption): boolean {
  if (!option) return false;
  if (option === true) return true;
  const intensity =
    typeof option.intensity === "number" && Number.isFinite(option.intensity)
      ? clamp(option.intensity, 0, 2)
      : 1;
  return ((option.trails ?? true) || (option.impacts ?? true) || (option.dynamicShadow ?? true)) && intensity > 1e-6;
}

export function collectLottieExportWarnings(compiled: CompiledAnimation): string[] {
  const omitted: string[] = [];
  if (compiled.contractVersion === CONTRACT_VERSION_V2) {
    const v2 = compiled.spec as AnimationSpecV2;
    const hasActionAddons = v2.actors.some((actor) =>
      actor.actions.some((act) => {
        if (act.addon === false || act.addon === "none") return false;
        if (act.addon !== undefined && act.addon !== true && act.addon !== "auto") return true;
        if (v2.addons === "none" && act.addon !== true && act.addon !== "auto") return false;
        return defaultAddonsForAction(act.action).length > 0;
      })
    );
    if ((v2.stageProps && v2.stageProps.length > 0) || hasActionAddons) omitted.push("props/addons");
    if (hasSceneCallouts(compiled)) omitted.push("callouts");
    if (Boolean(v2.actor?.accessory) || v2.actors.some((a) => Boolean(a.accessory))) {
      omitted.push("actor accessories");
    }
  }
  if (hasActiveMotionAccents(compiled.spec.motionAccents)) omitted.push("motionAccents");
  if (omitted.length === 0) return [];
  return [
    `Lottie export renders core skeleton, head, and ground-shadow vector layers only; omitted scene features: ${omitted.join(", ")}. Use "svg", "html", "spritesheet-svg", or video export to preserve all visual layers.`
  ];
}

function requireActorSegments(segments: readonly Segment[]): RequiredSegments {
  const byId = indexSegments(segments);
  for (const id of REQUIRED_SEGMENT_IDS) {
    if (!byId[id]) throw new Error(`Sampled actor frame is missing required segment "${id}".`);
  }
  return byId as RequiredSegments;
}

export interface LottieExportOptions {
  fps?: number;
  width?: number;
  height?: number;
  name?: string;
  precision?: number;
  background?: string | null;
  includeGround?: boolean;
  includeShadow?: boolean;
  mode?: PlaybackMode;
  pretty?: boolean;
}

export interface LottieEasingHandle {
  x: number | number[];
  y: number | number[];
}

export interface LottieBezierShape {
  c: boolean;
  v: Array<[number, number]>;
  i: Array<[number, number]>;
  o: Array<[number, number]>;
}

export interface LottieKeyframe<T> {
  t: number;
  s: T;
  i?: LottieEasingHandle;
  o?: LottieEasingHandle;
}

export interface LottieStaticProperty<T> { a: 0; k: T; }
export interface LottieAnimatedProperty<T> { a: 1; k: Array<LottieKeyframe<T>>; }
export type LottieProperty<T> = LottieStaticProperty<T> | LottieAnimatedProperty<T>;
export type LottieScalarProperty = LottieStaticProperty<number> | LottieAnimatedProperty<[number]>;
export type LottieShapeProperty = LottieStaticProperty<LottieBezierShape> | LottieAnimatedProperty<[LottieBezierShape]>;

export interface LottieTransform {
  o: LottieScalarProperty;
  r: LottieScalarProperty;
  p: LottieProperty<[number, number] | [number, number, number]>;
  a: LottieProperty<[number, number] | [number, number, number]>;
  s: LottieProperty<[number, number] | [number, number, number]>;
  sk?: LottieScalarProperty;
  sa?: LottieScalarProperty;
}

export interface LottieGroupTransform extends LottieTransform { ty: "tr"; }
export interface LottiePathShape { ty: "sh"; nm: string; ind?: number; ks: LottieShapeProperty; }
export interface LottieEllipseShape { ty: "el"; nm: string; d?: number; p: LottieProperty<[number, number]>; s: LottieProperty<[number, number]>; }
export interface LottieRectShape { ty: "rc"; nm: string; d?: number; p: LottieProperty<[number, number]>; s: LottieProperty<[number, number]>; r: LottieScalarProperty; }
export interface LottieStrokeStyle { ty: "st"; nm: string; c: LottieProperty<RgbaNormalized>; o: LottieScalarProperty; w: LottieScalarProperty; lc: 1 | 2 | 3; lj: 1 | 2 | 3; ml?: number; }
export interface LottieFillStyle { ty: "fl"; nm: string; c: LottieProperty<RgbaNormalized>; o: LottieScalarProperty; r?: 1 | 2; }
export interface LottieShapeGroup { ty: "gr"; nm: string; it: LottieShapeItem[]; }

export type LottieShapeItem =
  | LottieShapeGroup
  | LottiePathShape
  | LottieEllipseShape
  | LottieRectShape
  | LottieStrokeStyle
  | LottieFillStyle
  | LottieGroupTransform;

export interface LottieShapeLayer {
  ddd: 0; ind: number; ty: 4; nm: string; sr: 1; ks: LottieTransform; ao: 0;
  shapes: LottieShapeItem[]; ip: number; op: number; st: 0; bm: 0;
}

export interface LottieDocument {
  v: typeof LOTTIE_SPEC_VERSION; fr: number; ip: 0; op: number; w: number; h: number;
  nm: string; ddd: 0; assets: unknown[]; layers: LottieShapeLayer[];
}

type KeyframeTangentKind = "scalar" | "spatial" | "vec2";

const staticProp = <T>(k: T): LottieStaticProperty<T> => ({ a: 0, k });

// Bodymovin linear handles: spatial 2D / shape use scalar 0.5; 1D scalars use [0.5];
// non-spatial 2D (e.g. el.s) require 2-element [0.5, 0.5].
function linearHandle(kind: KeyframeTangentKind): LottieEasingHandle {
  if (kind === "spatial") return { x: 0.5, y: 0.5 };
  return kind === "scalar" ? { x: [0.5], y: [0.5] } : { x: [0.5, 0.5], y: [0.5, 0.5] };
}

function makeLinearKeyframes<T>(
  values: readonly T[],
  kind: KeyframeTangentKind
): LottieAnimatedProperty<T> {
  const last = values.length - 1;
  return {
    a: 1,
    k: values.map((s, t) =>
      t < last ? { t, s, i: linearHandle(kind), o: linearHandle(kind) } : { t, s }
    )
  };
}

function scalarProp(values: readonly number[]): LottieScalarProperty {
  const first = values[0]!;
  return values.every((v) => v === first)
    ? staticProp(first)
    : makeLinearKeyframes(values.map((v): [number] => [v]), "scalar");
}

function vec2Prop(
  values: ReadonlyArray<[number, number]>,
  kind: "spatial" | "vec2"
): LottieProperty<[number, number]> {
  const [fx, fy] = values[0]!;
  return values.every(([x, y]) => x === fx && y === fy)
    ? staticProp([fx, fy])
    : makeLinearKeyframes(values, kind);
}

const makeLayerTransform = (o: LottieScalarProperty = staticProp(100)): LottieTransform => ({
  o, r: staticProp(0), p: staticProp([0, 0, 0]), a: staticProp([0, 0, 0]), s: staticProp([100, 100, 100])
});

const makeGroupTransform = (
  p: LottieProperty<[number, number]> = staticProp([0, 0]),
  o: LottieScalarProperty = staticProp(100)
): LottieGroupTransform => ({
  ty: "tr", p, a: staticProp([0, 0]), s: staticProp([100, 100]), r: staticProp(0), o,
  sk: staticProp(0), sa: staticProp(0)
});

const makeStroke = (c: RgbaNormalized, w: number, nm = "Stroke"): LottieStrokeStyle => ({
  ty: "st", nm, c: staticProp(c), o: staticProp(Math.round(unitClamp(c[3]) * 100)), w: staticProp(w),
  lc: 2, lj: 2, ml: 4
});

const makeFill = (nm: string, c: RgbaNormalized, o: LottieScalarProperty = staticProp(100)): LottieFillStyle => ({
  ty: "fl", nm, c: staticProp(c), o, r: 1
});

const makeGroup = (nm: string, it: LottieShapeItem[]): LottieShapeGroup => ({ ty: "gr", nm, it });

const makePath = (nm: string, ks: LottieShapeProperty): LottiePathShape => ({ ty: "sh", nm, ind: 0, ks });

const makeEllipse = (nm: string, s: LottieProperty<[number, number]>): LottieEllipseShape => ({
  ty: "el", nm, d: 1, p: staticProp([0, 0]), s
});

const makeRect = (nm: string, p: [number, number], s: [number, number], r: number): LottieRectShape => ({
  ty: "rc", nm, d: 1, p: staticProp(p), s: staticProp(s), r: staticProp(r)
});

const makeLayer = (
  ind: number,
  nm: string,
  shapes: LottieShapeItem[],
  op: number,
  opacity?: LottieScalarProperty
): LottieShapeLayer => ({
  ddd: 0, ind, ty: 4, nm, sr: 1, ks: makeLayerTransform(opacity), ao: 0, shapes, ip: 0, op, st: 0, bm: 0
});

function makePolylineBezier(points: ReadonlyArray<[number, number]>): LottieBezierShape {
  return {
    c: false,
    v: points.map(([x, y]) => [x, y]),
    i: points.map(() => [0, 0]),
    o: points.map(() => [0, 0])
  };
}

// Converts a quadratic Bezier (P0, Q, P2) into an exact 2-vertex cubic Lottie Bezier.
function makeQuadraticSpineBezier(
  p0: [number, number],
  ctrl: [number, number],
  p2: [number, number],
  precision: number
): LottieBezierShape {
  return {
    c: false,
    v: [p0, p2],
    i: [[0, 0], [roundNum(((ctrl[0] - p2[0]) * 2) / 3, precision), roundNum(((ctrl[1] - p2[1]) * 2) / 3, precision)]],
    o: [[roundNum(((ctrl[0] - p0[0]) * 2) / 3, precision), roundNum(((ctrl[1] - p0[1]) * 2) / 3, precision)], [0, 0]]
  };
}

function parseQuadraticTorsoControl(d: string | undefined, fallback: [number, number]): [number, number] {
  const m = d ? /Q(-?\d+(?:\.\d+)?)\s+(-?\d+(?:\.\d+)?)/.exec(d) : null;
  if (!m) return fallback;
  const cx = Number(m[1]), cy = Number(m[2]);
  return Number.isFinite(cx) && Number.isFinite(cy) ? [cx, cy] : fallback;
}

function parseFootEndpoints(
  d: string | undefined,
  fallback: [[number, number], [number, number]]
): [[number, number], [number, number]] {
  const m = d ? /M(-?\d+(?:\.\d+)?)\s+(-?\d+(?:\.\d+)?)L(-?\d+(?:\.\d+)?)\s+(-?\d+(?:\.\d+)?)/.exec(d) : null;
  if (!m) return fallback;
  const nums = [Number(m[1]), Number(m[2]), Number(m[3]), Number(m[4])];
  return nums.every(Number.isFinite) ? [[nums[0]!, nums[1]!], [nums[2]!, nums[3]!]] : fallback;
}

type LimbPartSpec =
  | { kind: "torso"; groupName: string; pathName: string }
  | { kind: "chain"; groupName: string; pathName: string; upper: RequiredSegmentId; lower: RequiredSegmentId }
  | { kind: "foot"; groupName: string; pathName: string; pathId: string; shin: RequiredSegmentId };

const ACTOR_LIMB_SPECS: readonly LimbPartSpec[] = [
  { kind: "chain", groupName: "Right Arm", pathName: "Right Arm Path", upper: "right-upper-arm", lower: "right-forearm" },
  { kind: "chain", groupName: "Right Leg", pathName: "Right Leg Path", upper: "right-thigh", lower: "right-shin" },
  { kind: "foot", groupName: "Right Foot", pathName: "Right Foot Path", pathId: "right-foot", shin: "right-shin" },
  { kind: "torso", groupName: "Torso", pathName: "Torso Path" },
  { kind: "chain", groupName: "Left Leg", pathName: "Left Leg Path", upper: "left-thigh", lower: "left-shin" },
  { kind: "foot", groupName: "Left Foot", pathName: "Left Foot Path", pathId: "left-foot", shin: "left-shin" },
  { kind: "chain", groupName: "Left Arm", pathName: "Left Arm Path", upper: "left-upper-arm", lower: "left-forearm" }
];

export function renderLottieJson(
  compiled: CompiledAnimation,
  options: LottieExportOptions = {}
): LottieDocument {
  const fps = normalizePositiveNumber(options.fps, 24, "fps");
  const srcWidth = compiled.spec.canvas.width;
  const srcHeight = compiled.spec.canvas.height;
  const width = Math.round(normalizePositiveNumber(options.width, srcWidth, "width"));
  const height = Math.round(normalizePositiveNumber(options.height, srcHeight, "height"));
  const precision = normalizePrecision(options.precision, 2);
  const mode = options.mode ?? "normal";
  const includeGround = options.includeGround ?? true;
  const includeShadow = options.includeShadow ?? true;
  const name = options.name ?? "Stickman Animation";

  const scaleX = width / srcWidth;
  const scaleY = height / srcHeight;
  const uniformScale = Math.min(scaleX, scaleY);
  const pt = (x: number, y: number): [number, number] => [
    roundNum(x * scaleX, precision),
    roundNum(y * scaleY, precision)
  ];

  const { frames, frameCount } = sampleFrames(compiled, fps, mode, true);
  const defaultColor = getDefaultActorColor(compiled);

  // Discover actors across all frames and order by zIndex descending (Lottie top-most first)
  const actorMap = new Map<string, { id: string; zIndex: number; color: string; lastKnown: SampledActorFrame }>();
  for (const frame of frames) {
    for (const actor of extractFrameActors(frame, defaultColor)) {
      if (!actorMap.has(actor.id)) {
        actorMap.set(actor.id, { id: actor.id, zIndex: actor.zIndex, color: actor.color, lastKnown: actor });
      }
    }
  }
  const orderedActors = [...actorMap.values()].sort((a, b) => b.zIndex - a.zIndex);

  const layers: LottieShapeLayer[] = [];
  let nextLayerInd = 1;

  // Optional v1 pushed prop layer
  const firstProp = frames.find((f) => f.prop !== null)?.prop;
  if (firstProp) {
    let lastProp = firstProp;
    const propPositions = frames.map((frame) => {
      lastProp = frame.prop ?? lastProp;
      return pt(lastProp.x + lastProp.width / 2, lastProp.y + lastProp.height / 2);
    });
    const propStrokeWidth = roundNum(Math.max(1, frameGeometry(frames[0]!).strokeWidth * uniformScale), precision);
    layers.push(
      makeLayer(nextLayerInd++, `Prop: ${firstProp.id}`, [
        makeGroup(firstProp.id, [
          makeRect("Prop Rect", [0, 0], [roundNum(firstProp.width * scaleX, precision), roundNum(firstProp.height * scaleY, precision)], roundNum(3 * uniformScale, precision)),
          makeStroke(cssColorToLottieRgba(defaultColor), propStrokeWidth),
          makeFill("Prop Fill", cssColorToLottieRgba("#ffffff")),
          makeGroupTransform(makeLinearKeyframes(propPositions, "spatial"))
        ])
      ], frameCount)
    );
  }

  // Actor shape layers
  for (const record of orderedActors) {
    const limbTracks: LottieBezierShape[][] = ACTOR_LIMB_SPECS.map(() => []);
    const headPositions: Array<[number, number]> = [];
    const headSizes: Array<[number, number]> = [];
    const shadowPositions: Array<[number, number]> = [];
    const shadowSizes: Array<[number, number]> = [];
    const shadowOpacities: number[] = [];
    const layerOpacities: number[] = [];

    let strokeWidthSum = 0;
    let lastActor = record.lastKnown;

    for (const frame of frames) {
      const found = extractFrameActors(frame, defaultColor).find((a) => a.id === record.id);
      const actor = found ?? lastActor;
      if (found) lastActor = found;

      layerOpacities.push(roundNum(found ? unitClamp(actor.opacity ?? 1) * 100 : 0, 1));

      const geom = frameGeometry(actorToSampledFrame(actor, frame.timeMs));
      strokeWidthSum += geom.strokeWidth * uniformScale;

      const segs = requireActorSegments(actor.segments);
      const pathById: Record<string, string> = Object.create(null);
      for (const item of geom.paths) pathById[item.id] = item.d;

      const footHalf = 5.5 * geom.scale;
      for (let i = 0; i < ACTOR_LIMB_SPECS.length; i++) {
        const spec = ACTOR_LIMB_SPECS[i]!;
        if (spec.kind === "torso") {
          const t = segs["torso"];
          const ctrl = parseQuadraticTorsoControl(pathById["torso"], [(t.x1 + t.x2) / 2, (t.y1 + t.y2) / 2]);
          limbTracks[i]!.push(makeQuadraticSpineBezier(pt(t.x1, t.y1), pt(ctrl[0], ctrl[1]), pt(t.x2, t.y2), precision));
        } else if (spec.kind === "chain") {
          const u = segs[spec.upper], l = segs[spec.lower];
          const points = [pt(u.x1, u.y1), pt(u.x2, u.y2), pt(l.x2, l.y2)];
          if (spec.upper.endsWith("-arm")) {
            // Lottie morphing needs a fixed vertex count: side views collapse this onto the shoulder.
            const torso = segs["torso"];
            const bridged = Math.hypot(u.x1 - torso.x2, u.y1 - torso.y2) > 2 * geom.scale;
            points.unshift(bridged ? pt(torso.x2, torso.y2) : points[0]!);
          }
          limbTracks[i]!.push(makePolylineBezier(points));
        } else {
          const shin = segs[spec.shin];
          const [f0, f1] = parseFootEndpoints(pathById[spec.pathId], [
            [shin.x2 - footHalf, shin.y2],
            [shin.x2 + footHalf, shin.y2]
          ]);
          limbTracks[i]!.push(makePolylineBezier([pt(f0[0], f0[1]), pt(f1[0], f1[1])]));
        }
      }

      headPositions.push(pt(geom.head.x, geom.head.y));
      headSizes.push([roundNum(geom.headRadius * 2 * scaleX, precision), roundNum(geom.headRadius * 2 * scaleY, precision)]);

      const minClearance = Math.max(0, Math.min(actor.groundY - segs["left-shin"].y2, actor.groundY - segs["right-shin"].y2));
      const heightRatio = unitClamp(minClearance / Math.max(1, 60 * geom.scale));
      const shadowScale = 1 - heightRatio * 0.45;
      shadowPositions.push(pt(actor.x, actor.groundY));
      shadowSizes.push([
        roundNum(Math.max(8, 32 * geom.scale * shadowScale) * scaleX, precision),
        roundNum(Math.max(2, 6 * geom.scale * shadowScale) * scaleY, precision)
      ]);
      shadowOpacities.push(roundNum((1 - heightRatio * 0.6) * 14, 1));
    }

    const avgStrokeWidth = roundNum(Math.max(1, strokeWidthSum / Math.max(1, frames.length)), precision);
    const strokeRgba = cssColorToLottieRgba(record.color);

    const actorShapes: LottieShapeItem[] = [
      makeGroup("Head", [
        makeEllipse("Head Ellipse", vec2Prop(headSizes, "vec2")),
        makeStroke(strokeRgba, avgStrokeWidth),
        makeFill("Head Fill", cssColorToLottieRgba("#ffffff")),
        makeGroupTransform(makeLinearKeyframes(headPositions, "spatial"))
      ]),
      ...ACTOR_LIMB_SPECS.map((spec, idx) =>
        makeGroup(spec.groupName, [
          makePath(spec.pathName, makeLinearKeyframes(limbTracks[idx]!.map((b): [LottieBezierShape] => [b]), "spatial")),
          makeStroke(strokeRgba, avgStrokeWidth),
          makeGroupTransform()
        ])
      )
    ];

    if (includeShadow) {
      actorShapes.push(
        makeGroup("Ground Shadow", [
          makeEllipse("Shadow Ellipse", vec2Prop(shadowSizes, "vec2")),
          makeFill("Shadow Fill", [0.0588, 0.0902, 0.1647, 1], scalarProp(shadowOpacities)),
          makeGroupTransform(makeLinearKeyframes(shadowPositions, "spatial"))
        ])
      );
    }

    layers.push(makeLayer(nextLayerInd++, `Actor: ${record.id}`, actorShapes, frameCount, scalarProp(layerOpacities)));
  }

  if (includeGround && frames.length > 0) {
    const groundY = roundNum(frames[0]!.groundY * scaleY, precision);
    layers.push(
      makeLayer(nextLayerInd++, "Ground", [
        makeGroup("Ground Line", [
          makePath("Horizon Path", staticProp(makePolylineBezier([[0, groundY], [width, groundY]]))),
          makeStroke(cssColorToLottieRgba("#d8dbe0"), roundNum(Math.max(1, uniformScale), precision)),
          makeGroupTransform()
        ])
      ], frameCount)
    );
  }

  // Optional background rect layer (bottom-most in Lottie)
  const resolvedBackground =
    options.background === undefined ? (getThemeBackground(compiled) ?? "#ffffff") : options.background;
  if (resolvedBackground && resolvedBackground.trim().toLowerCase() !== "transparent") {
    const bgRgba = cssColorToLottieRgba(resolvedBackground);
    if (bgRgba[3] > 0) {
      layers.push(
        makeLayer(nextLayerInd++, "Background", [
          makeGroup("Background Rect", [
            makeRect("Stage Rect", [roundNum(width / 2, precision), roundNum(height / 2, precision)], [width, height], 0),
            makeFill("Background Fill", bgRgba, staticProp(Math.round(unitClamp(bgRgba[3]) * 100))),
            makeGroupTransform()
          ])
        ], frameCount)
      );
    }
  }

  return { v: LOTTIE_SPEC_VERSION, fr: fps, ip: 0, op: frameCount, w: width, h: height, nm: name, ddd: 0, assets: [], layers };
}

export function renderLottieJsonString(
  compiled: CompiledAnimation,
  options: LottieExportOptions = {}
): string {
  const doc = renderLottieJson(compiled, options);
  return options.pretty ? JSON.stringify(doc, null, 2) : JSON.stringify(doc);
}

export interface SpriteSheetExportOptions {
  fps?: number;
  columns?: number;
  width?: number;
  height?: number;
  maxFrames?: number;
  mode?: PlaybackMode;
  style?: RenderStyle;
  transparent?: boolean;
  className?: string;
  animationName?: string;
  sheetUrl?: string;
  precision?: number;
}

export interface SpriteSheetFrameEntry {
  index: number; timeMs: number; x: number; y: number; width: number; height: number;
}

export interface SpriteSheetAtlas {
  frameWidth: number; frameHeight: number; totalWidth: number; totalHeight: number;
  frameCount: number; columns: number; rows: number; fps: number; durationMs: number;
  frames: SpriteSheetFrameEntry[];
}

export interface SpriteSheetArtifact {
  svg: string;
  cssSnippet: string;
  atlas: SpriteSheetAtlas;
}

const escapeRegExp = (value: string): string => value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const escapeCssUrl = (url: string): string => url.replaceAll("\\", "\\\\").replaceAll('"', '\\"').replace(/[\r\n]/g, "");

function stripAndScopeSvgFrame(
  frameSvg: string,
  frameIndex: number,
  srcWidth: number,
  srcHeight: number
): { defs: string[]; styles: string[]; body: string } {
  const withoutDecl = frameSvg.replace(/^<\?xml[^?]*\?>\s*/i, "").trim();
  const openMatch = /^<svg\b[^>]*>/i.exec(withoutDecl);
  const closeIdx = withoutDecl.lastIndexOf("</svg>");
  let inner =
    openMatch && closeIdx > openMatch[0].length
      ? withoutDecl.slice(openMatch[0].length, closeIdx).trim()
      : withoutDecl;

  // Replace percentage full-canvas rect sizing so each frame stays strictly inside its cell
  inner = inner.replace(/\bwidth="100%"\s+height="100%"/g, `width="${srcWidth}" height="${srcHeight}"`);

  const styles: string[] = [];
  inner = inner.replace(/<style\b[^>]*>([\s\S]*?)<\/style>/gi, (_full, css: string) => {
    const trimmed = css.trim();
    if (trimmed) styles.push(trimmed);
    return "";
  });

  // Prefix every local id="..." (longest first) so hoisted defs and clip-paths never collide across cells
  const ids = new Set<string>();
  inner.replace(/\bid="([^"]+)"/g, (_full, id: string) => {
    ids.add(id);
    return _full;
  });
  for (const id of [...ids].sort((a, b) => b.length - a.length)) {
    const escaped = escapeRegExp(id);
    const prefixed = `f${frameIndex}-${id}`;
    inner = inner
      .replace(new RegExp(`\\bid="${escaped}"`, "g"), `id="${prefixed}"`)
      .replace(new RegExp(`url\\(#${escaped}\\)`, "g"), `url(#${prefixed})`)
      .replace(new RegExp(`\\b(xlink:)?href="#${escaped}"`, "g"), (_m, ns: string | undefined) =>
        `${ns ?? ""}href="#${prefixed}"`
      );
  }

  const defs: string[] = [];
  inner = inner.replace(/<defs\b[^>]*>([\s\S]*?)<\/defs>/gi, (_full, content: string) => {
    const trimmed = content.trim();
    if (trimmed) defs.push(trimmed);
    return "";
  });

  return { defs, styles, body: inner.trim() };
}

function buildSpriteSheetCssSnippet(
  atlas: SpriteSheetAtlas,
  className: string,
  animationName: string,
  sheetUrl: string
): string {
  const durationSec = roundNum(Math.max(0.1, atlas.durationMs / 1000), 3);
  const { frameWidth, frameHeight, totalWidth, totalHeight, frameCount, columns, rows } = atlas;
  const baseRules = [
    `.${className} {`,
    `  width: ${frameWidth}px;`,
    `  height: ${frameHeight}px;`,
    `  background-image: url("${escapeCssUrl(sheetUrl)}");`,
    `  background-repeat: no-repeat;`,
    `  background-size: ${totalWidth}px ${totalHeight}px;`
  ];

  if (rows <= 1) {
    return [
      ...baseRules,
      `  animation: ${animationName} ${durationSec}s steps(${frameCount}) infinite;`,
      `}`,
      `@keyframes ${animationName} {`,
      `  from { background-position: 0px 0px; }`,
      `  to { background-position: -${totalWidth}px 0px; }`,
      `}`
    ].join("\n");
  }

  if (frameCount === columns * rows) {
    const rowDurationSec = roundNum(durationSec / rows, 3);
    return [
      ...baseRules,
      `  animation:`,
      `    ${animationName}-x ${rowDurationSec}s steps(${columns}) infinite,`,
      `    ${animationName}-y ${durationSec}s steps(${rows}) infinite;`,
      `}`,
      `@keyframes ${animationName}-x {`,
      `  from { background-position-x: 0px; }`,
      `  to { background-position-x: -${totalWidth}px; }`,
      `}`,
      `@keyframes ${animationName}-y {`,
      `  from { background-position-y: 0px; }`,
      `  to { background-position-y: -${totalHeight}px; }`,
      `}`
    ].join("\n");
  }

  // Partial last row: explicit frame positions with steps(1, end) so empty cells never flash
  const stops = atlas.frames.map(
    (entry, idx) => `  ${roundNum((idx / frameCount) * 100, 2)}% { background-position: -${entry.x}px -${entry.y}px; }`
  );
  const last = atlas.frames[atlas.frames.length - 1]!;
  stops.push(`  100% { background-position: -${last.x}px -${last.y}px; }`);

  return [
    ...baseRules,
    `  animation: ${animationName} ${durationSec}s steps(1, end) infinite;`,
    `}`,
    `@keyframes ${animationName} {`,
    ...stops,
    `}`
  ].join("\n");
}

export function renderSpriteSheetSvg(
  compiled: CompiledAnimation,
  options: SpriteSheetExportOptions = {}
): SpriteSheetArtifact {
  const fps = normalizePositiveNumber(options.fps, 12, "fps");
  const srcWidth = compiled.spec.canvas.width;
  const srcHeight = compiled.spec.canvas.height;
  const frameWidth = Math.round(normalizePositiveNumber(options.width, srcWidth, "width"));
  const frameHeight = Math.round(normalizePositiveNumber(options.height, srcHeight, "height"));
  const maxFrames = clamp(Math.floor(normalizePositiveNumber(options.maxFrames, 60, "maxFrames")), 1, 240);
  const precision = normalizePrecision(options.precision, 2);
  const mode = options.mode ?? "normal";
  const className = options.className ?? "stickman-sprite";
  const animationName = options.animationName ?? "stickman-play";
  const sheetUrl = options.sheetUrl?.trim() ? options.sheetUrl.trim() : "sprite-sheet.svg";

  const durationMs = compiled.spec.durationMs;
  const rawCount = Math.max(2, Math.ceil((durationMs * fps) / 1000));
  const frameCount = Math.min(rawCount, maxFrames);
  const effectiveFps =
    rawCount > maxFrames ? roundNum((frameCount * 1000) / Math.max(1, durationMs), 2) : fps;

  const columns =
    options.columns !== undefined
      ? clamp(Math.floor(normalizePositiveNumber(options.columns, frameCount, "columns")), 1, frameCount)
      : frameCount;
  const rows = Math.ceil(frameCount / columns);
  const totalWidth = columns * frameWidth;
  const totalHeight = rows * frameHeight;

  const styleOptions =
    options.style !== undefined || options.transparent !== undefined
      ? {
          ...(options.style !== undefined ? { style: options.style } : {}),
          ...(options.transparent !== undefined ? { transparent: options.transparent } : {})
        }
      : undefined;

  const scaleX = frameWidth / srcWidth;
  const scaleY = frameHeight / srcHeight;
  const needsScale = Math.abs(scaleX - 1) > 1e-6 || Math.abs(scaleY - 1) > 1e-6;
  const scaleTransform = needsScale ? `scale(${roundNum(scaleX, precision)}, ${roundNum(scaleY, precision)})` : "";

  const hoistedDefs: string[] = [
    `<clipPath id="sm-sheet-cell"><rect width="${frameWidth}" height="${frameHeight}"/></clipPath>`
  ];
  const uniqueStyles = new Set<string>();
  const frameGroups: string[] = [];
  const atlasFrames: SpriteSheetFrameEntry[] = [];

  for (let i = 0; i < frameCount; i++) {
    const timeMs = frameCount <= 1 ? 0 : roundNum((durationMs * i) / (frameCount - 1), 2);
    const x = (i % columns) * frameWidth;
    const y = Math.floor(i / columns) * frameHeight;

    const { defs, styles, body } = stripAndScopeSvgFrame(
      renderSvgFrame(compiled, timeMs, mode, styleOptions),
      i,
      srcWidth,
      srcHeight
    );
    hoistedDefs.push(...defs);
    for (const css of styles) uniqueStyles.add(css);

    const innerContent = needsScale ? `<g transform="${scaleTransform}">${body}</g>` : body;
    frameGroups.push(
      `<g data-frame="${i}" data-time-ms="${timeMs}" transform="translate(${x}, ${y})" clip-path="url(#sm-sheet-cell)">${innerContent}</g>`
    );
    atlasFrames.push({ index: i, timeMs, x, y, width: frameWidth, height: frameHeight });
  }

  const styleBlock = uniqueStyles.size > 0 ? `<style>${[...uniqueStyles].join("")}</style>` : "";
  const svg =
    `<?xml version="1.0" encoding="UTF-8"?>\n` +
    `<svg xmlns="http://www.w3.org/2000/svg" role="img" aria-label="${escapeXml(
      `Stickman sprite sheet (${frameCount} frames, ${columns}x${rows})`
    )}" viewBox="0 0 ${totalWidth} ${totalHeight}" width="${totalWidth}" height="${totalHeight}">` +
    `<defs>${hoistedDefs.join("")}</defs>${styleBlock}${frameGroups.join("")}</svg>`;

  const atlas: SpriteSheetAtlas = {
    frameWidth, frameHeight, totalWidth, totalHeight, frameCount, columns, rows,
    fps: effectiveFps, durationMs, frames: atlasFrames
  };

  return { svg, cssSnippet: buildSpriteSheetCssSnippet(atlas, className, animationName, sheetUrl), atlas };
}

export type MotionJointName =
  | "hips" | "neck" | "head"
  | "leftShoulder" | "leftElbow" | "leftWrist"
  | "rightShoulder" | "rightElbow" | "rightWrist"
  | "leftHip" | "leftKnee" | "leftAnkle"
  | "rightHip" | "rightKnee" | "rightAnkle";

export type MotionBonePair = [MotionJointName, MotionJointName];

export const STANDARD_SKELETON_BONES: ReadonlyArray<readonly [MotionJointName, MotionJointName]> = [
  ["hips", "neck"], ["neck", "head"],
  ["neck", "leftShoulder"], ["leftShoulder", "leftElbow"], ["leftElbow", "leftWrist"],
  ["neck", "rightShoulder"], ["rightShoulder", "rightElbow"], ["rightElbow", "rightWrist"],
  ["hips", "leftHip"], ["leftHip", "leftKnee"], ["leftKnee", "leftAnkle"],
  ["hips", "rightHip"], ["rightHip", "rightKnee"], ["rightKnee", "rightAnkle"]
] as const;

export interface MotionJsonExportOptions {
  fps?: number; precision?: number; mode?: PlaybackMode; pretty?: boolean;
}

export interface MotionActorMeta {
  id: string; label?: string; color: string; accessory?: ActorAccessory;
  accentColor?: string; scale: number; zIndex: number;
}

export interface MotionInterchangeMeta {
  schemaVersion: typeof MOTION_SCHEMA_VERSION;
  generator: string;
  contractVersion: CompiledAnimation["contractVersion"];
  durationMs: number;
  fps: number;
  frameCount: number;
  viewBox: { width: number; height: number };
  actors: MotionActorMeta[];
}

export interface MotionActorRoot { x: number; y: number; groundY: number; scale: number; }
export interface MotionFootContacts {
  leftFoot: boolean; rightFoot: boolean; leftFootClearance: number; rightFootClearance: number;
}
export interface MotionBounds { minX: number; minY: number; maxX: number; maxY: number; width: number; height: number; }

export interface MotionActorFrameState {
  id: string; action: string; phase: number; facing: number; gazeDir: Point2D;
  root: MotionActorRoot; joints: Record<MotionJointName, Point2D>;
  contacts: MotionFootContacts; bounds: MotionBounds;
}

export interface MotionCameraState {
  x: number; y: number; zoom: number; viewBox: string; activeActorId?: string;
}

export interface MotionPropState {
  id: string; type: string; actorId?: string; layer?: "back" | "front";
  x: number; y: number; width: number; height: number;
  rotation?: number; scale?: number; opacity?: number;
  handleX?: number; handleY?: number; text?: string;
}

export interface MotionCalloutState {
  id: string; kind: CalloutKind; text: string; actorId?: string; tone: CalloutTone;
  x: number; y: number; width: number; height: number; opacity: number;
}

export interface MotionInterchangeFrame {
  index: number; timeMs: number; camera?: MotionCameraState;
  actors: MotionActorFrameState[]; props?: MotionPropState[]; callouts?: MotionCalloutState[];
}

export interface MotionInterchangeDocument {
  schemaVersion: typeof MOTION_SCHEMA_VERSION;
  meta: MotionInterchangeMeta;
  skeleton: MotionBonePair[];
  frames: MotionInterchangeFrame[];
}

function resolveActorActionPhase(
  compiled: CompiledAnimation,
  actorId: string,
  timeMs: number,
  precision: number
): number {
  const actions: ReadonlyArray<{ startMs: number; durationMs: number }> =
    compiled.contractVersion === CONTRACT_VERSION_V2
      ? (compiled.spec as AnimationSpecV2).actors.find((a) => a.id === actorId)?.actions ?? []
      : (compiled.spec as AnimationSpec).actions;

  for (const act of actions) {
    if (act.durationMs <= 0) continue;
    if (timeMs >= act.startMs - 1e-6 && timeMs < act.startMs + act.durationMs - 1e-6) {
      return roundNum(unitClamp((timeMs - act.startMs) / act.durationMs), precision);
    }
  }

  if (timeMs >= compiled.spec.durationMs - 1e-6) {
    for (let i = actions.length - 1; i >= 0; i--) {
      const act = actions[i]!;
      if (act.durationMs > 0 && timeMs >= act.startMs - 1e-6 && timeMs <= act.startMs + act.durationMs + 1e-6) {
        return roundNum(unitClamp((timeMs - act.startMs) / act.durationMs), precision);
      }
    }
  }
  return 0;
}

function buildMotionActorState(
  compiled: CompiledAnimation,
  actor: SampledActorFrame,
  timeMs: number,
  precision: number
): MotionActorFrameState {
  const geom = frameGeometry(actorToSampledFrame(actor, timeMs));
  const segs = requireActorSegments(actor.segments);
  const torso = segs["torso"];
  const lUpper = segs["left-upper-arm"], lLower = segs["left-forearm"];
  const rUpper = segs["right-upper-arm"], rLower = segs["right-forearm"];
  const lThigh = segs["left-thigh"], lShin = segs["left-shin"];
  const rThigh = segs["right-thigh"], rShin = segs["right-shin"];

  const pt = (x: number, y: number): Point2D => ({ x: roundNum(x, precision), y: roundNum(y, precision) });

  const joints: Record<MotionJointName, Point2D> = {
    hips: pt(torso.x1, torso.y1),
    neck: pt(torso.x2, torso.y2),
    head: pt(geom.head.x, geom.head.y),
    leftShoulder: pt(lUpper.x1, lUpper.y1),
    leftElbow: pt(lUpper.x2, lUpper.y2),
    leftWrist: pt(lLower.x2, lLower.y2),
    rightShoulder: pt(rUpper.x1, rUpper.y1),
    rightElbow: pt(rUpper.x2, rUpper.y2),
    rightWrist: pt(rLower.x2, rLower.y2),
    leftHip: pt(lThigh.x1, lThigh.y1),
    leftKnee: pt(lThigh.x2, lThigh.y2),
    leftAnkle: pt(lShin.x2, lShin.y2),
    rightHip: pt(rThigh.x1, rThigh.y1),
    rightKnee: pt(rThigh.x2, rThigh.y2),
    rightAnkle: pt(rShin.x2, rShin.y2)
  };

  const facing = roundNum(actor.facing ?? (geom.nearSide === "left" ? -1 : 1), precision);
  let gazeX = facing < 0 ? -1 : 1;
  let gazeY = 0;
  if (actor.gazeDir && Number.isFinite(actor.gazeDir.x) && Number.isFinite(actor.gazeDir.y)) {
    const len = Math.hypot(actor.gazeDir.x, actor.gazeDir.y);
    if (len > 1e-6) {
      gazeX = actor.gazeDir.x / len;
      gazeY = actor.gazeDir.y / len;
    }
  }

  const contactThreshold = Math.max(2.5, 3 * geom.scale);
  const leftClearance = Math.max(0, actor.groundY - lShin.y2);
  const rightClearance = Math.max(0, actor.groundY - rShin.y2);

  let minX = geom.head.x - geom.headRadius, maxX = geom.head.x + geom.headRadius;
  let minY = geom.head.y - geom.headRadius, maxY = geom.head.y + geom.headRadius;
  for (const joint of Object.values(joints)) {
    if (joint.x < minX) minX = joint.x;
    if (joint.x > maxX) maxX = joint.x;
    if (joint.y < minY) minY = joint.y;
    if (joint.y > maxY) maxY = joint.y;
  }
  const rMinX = roundNum(minX, precision), rMinY = roundNum(minY, precision);
  const rMaxX = roundNum(maxX, precision), rMaxY = roundNum(maxY, precision);

  return {
    id: actor.id,
    action: actor.action,
    phase: resolveActorActionPhase(compiled, actor.id, timeMs, precision),
    facing,
    gazeDir: { x: roundNum(gazeX, precision), y: roundNum(gazeY, precision) },
    root: {
      x: roundNum(actor.x, precision),
      y: roundNum(torso.y1, precision),
      groundY: roundNum(actor.groundY, precision),
      scale: roundNum(actor.scale, precision)
    },
    joints,
    contacts: {
      leftFoot: leftClearance <= contactThreshold,
      rightFoot: rightClearance <= contactThreshold,
      leftFootClearance: roundNum(leftClearance, precision),
      rightFootClearance: roundNum(rightClearance, precision)
    },
    bounds: {
      minX: rMinX, minY: rMinY, maxX: rMaxX, maxY: rMaxY,
      width: roundNum(Math.max(0, rMaxX - rMinX), precision),
      height: roundNum(Math.max(0, rMaxY - rMinY), precision)
    }
  };
}

function toMotionActorMeta(
  src: { id: string; label?: string; color: string; accessory?: ActorAccessory; accentColor?: string; scale: number; zIndex: number },
  precision: number
): MotionActorMeta {
  return {
    id: src.id,
    ...(src.label !== undefined ? { label: src.label } : {}),
    color: src.color,
    ...(src.accessory !== undefined ? { accessory: src.accessory } : {}),
    ...(src.accentColor !== undefined ? { accentColor: src.accentColor } : {}),
    scale: roundNum(src.scale, precision),
    zIndex: src.zIndex
  };
}

export function renderMotionJson(
  compiled: CompiledAnimation,
  options: MotionJsonExportOptions = {}
): MotionInterchangeDocument {
  const fps = normalizePositiveNumber(options.fps, compiled.spec.canvas.fps || 30, "fps");
  const precision = normalizePrecision(options.precision, 2);
  const mode = options.mode ?? "normal";

  const { frames, frameCount } = sampleFrames(compiled, fps, mode, false);
  const defaultColor = getDefaultActorColor(compiled);

  const actorMetaMap = new Map<string, MotionActorMeta>();
  if (compiled.contractVersion === CONTRACT_VERSION_V2) {
    for (const actorSpec of (compiled.spec as AnimationSpecV2).actors) {
      actorMetaMap.set(actorSpec.id, toMotionActorMeta(actorSpec, precision));
    }
  }

  const outFrames: MotionInterchangeFrame[] = frames.map((frame, index) => {
    const sampledActors = extractFrameActors(frame, defaultColor);
    for (const actor of sampledActors) {
      if (!actorMetaMap.has(actor.id)) actorMetaMap.set(actor.id, toMotionActorMeta(actor, precision));
    }

    const props: MotionPropState[] = [];
    if (frame.prop) {
      props.push({
        id: frame.prop.id, type: "crate",
        x: roundNum(frame.prop.x, precision), y: roundNum(frame.prop.y, precision),
        width: roundNum(frame.prop.width, precision), height: roundNum(frame.prop.height, precision),
        handleX: roundNum(frame.prop.handleX, precision), handleY: roundNum(frame.prop.handleY, precision)
      });
    }
    for (const addon of frame.addons ?? []) {
      props.push({
        id: addon.id, type: addon.type,
        ...(addon.actorId !== undefined ? { actorId: addon.actorId } : {}),
        layer: addon.layer,
        x: roundNum(addon.x, precision), y: roundNum(addon.y, precision),
        width: roundNum(addon.width, precision), height: roundNum(addon.height, precision),
        rotation: roundNum(addon.rotation, precision), scale: roundNum(addon.scale, precision),
        opacity: roundNum(addon.opacity, precision),
        ...(addon.text !== undefined ? { text: addon.text } : {})
      });
    }

    const callouts: MotionCalloutState[] = (frame.callouts ?? []).map((c) => ({
      id: c.id, kind: c.kind, text: c.text,
      ...(c.actorId !== undefined ? { actorId: c.actorId } : {}),
      tone: c.tone,
      x: roundNum(c.x, precision), y: roundNum(c.y, precision),
      width: roundNum(c.width, precision), height: roundNum(c.height, precision),
      opacity: roundNum(c.opacity, precision)
    }));

    const camera: MotionCameraState | undefined = frame.camera
      ? {
          x: roundNum(frame.camera.x, precision),
          y: roundNum(frame.camera.y, precision),
          zoom: roundNum(frame.camera.zoom, precision),
          viewBox: frame.camera.viewBox,
          ...(frame.camera.activeActorId !== undefined ? { activeActorId: frame.camera.activeActorId } : {})
        }
      : undefined;

    return {
      index,
      timeMs: roundNum(frame.timeMs, precision),
      ...(camera !== undefined ? { camera } : {}),
      actors: sampledActors.map((actor) => buildMotionActorState(compiled, actor, frame.timeMs, precision)),
      ...(props.length > 0 ? { props } : {}),
      ...(callouts.length > 0 ? { callouts } : {})
    };
  });

  return {
    schemaVersion: MOTION_SCHEMA_VERSION,
    meta: {
      schemaVersion: MOTION_SCHEMA_VERSION,
      generator: PORTABLE_EXPORT_GENERATOR,
      contractVersion: compiled.contractVersion,
      durationMs: compiled.spec.durationMs,
      fps,
      frameCount,
      viewBox: { width: compiled.spec.canvas.width, height: compiled.spec.canvas.height },
      actors: [...actorMetaMap.values()]
    },
    skeleton: STANDARD_SKELETON_BONES.map(([parent, child]) => [parent, child]),
    frames: outFrames
  };
}

export function renderMotionJsonString(
  compiled: CompiledAnimation,
  options: MotionJsonExportOptions = {}
): string {
  const doc = renderMotionJson(compiled, options);
  return options.pretty ? JSON.stringify(doc, null, 2) : JSON.stringify(doc);
}
