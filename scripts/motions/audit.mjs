import { readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { actionCatalog, compileAnimation, sampleAnimation, RUNTIME_MOTION_LIBRARY } from "../../dist/index.js";

const repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
const jsonMode = process.argv.includes("--json");
const strictMode = process.argv.includes("--strict");

const TRAVEL_ACTIONS = new Set(["walk", "run", "jog", "walk-backwards"]);
const BONE_TARGETS = [
  ["left-thigh", 36],
  ["left-shin", 36],
  ["right-thigh", 36],
  ["right-shin", 36],
  ["left-upper-arm", 28],
  ["left-forearm", 28],
  ["right-upper-arm", 28],
  ["right-forearm", 28]
];

const rows = [];
for (const meta of actionCatalog) {
  const action = meta.action;
  const isTravel = TRAVEL_ACTIONS.has(action);
  const compiled = compileAnimation({
    version: "stickman.animation/v2",
    canvas: { width: 800, height: 450, fps: 30 },
    actors: [
      {
        id: "a",
        x: isTravel ? "left" : "center",
        facing: "right",
        actions: [{ action, ...(isTravel ? { to: "right" } : {}) }]
      }
    ]
  });

  if (!compiled.valid || !compiled.program) {
    rows.push({
      action,
      id: meta.id,
      valid: false,
      diagnostics: compiled.diagnostics
    });
    continue;
  }

  const program = compiled.program;
  const durationMs = program.spec.durationMs;
  const steps = Math.max(2, Math.round((durationMs / 1000) * 30));
  let minBoneRatio = 1;
  let worstBone = "";
  let worstBoneFacing = 1;
  let maxFloorPenPx = 0;
  let maxJointStepPx = 0;
  let worstStepJoint = "";
  let outOfBoundsFrames = 0;
  let prevPts = null;

  for (let i = 0; i <= steps; i++) {
    const t = (durationMs * i) / steps;
    const frame = sampleAnimation(program, t, "normal");
    const actor = frame.actors?.[0];
    if (!actor) continue;
    const segById = new Map(actor.segments.map((s) => [s.id, s]));
    const torso = segById.get("torso");
    const torsoLen = torso ? Math.hypot(torso.x2 - torso.x1, torso.y2 - torso.y1) : 45;
    const unit = (torsoLen || 45) / 45;

    for (const [segId, nominal] of BONE_TARGETS) {
      const seg = segById.get(segId);
      if (!seg) continue;
      const ratio = Math.hypot(seg.x2 - seg.x1, seg.y2 - seg.y1) / (nominal * unit);
      if (ratio < minBoneRatio) {
        minBoneRatio = ratio;
        worstBone = segId;
        worstBoneFacing = actor.facing ?? 1;
      }
    }

    let frameOob = false;
    const pts = {};
    for (const seg of actor.segments) {
      if (seg.y2 > actor.groundY + 1) {
        maxFloorPenPx = Math.max(maxFloorPenPx, seg.y2 - actor.groundY);
      }
      if (seg.x2 < 0 || seg.x2 > 800 || seg.y2 < 0 || seg.y2 > 450) {
        frameOob = true;
      }
      pts[seg.id] = { x: seg.x2, y: seg.y2 };
    }
    if (frameOob) outOfBoundsFrames++;

    if (prevPts) {
      for (const [k, pt] of Object.entries(pts)) {
        const prev = prevPts[k];
        if (!prev) continue;
        const step = Math.hypot(pt.x - prev.x, pt.y - prev.y);
        if (step > maxJointStepPx) {
          maxJointStepPx = step;
          worstStepJoint = k;
        }
      }
    }
    prevPts = pts;
  }

  const clip = RUNTIME_MOTION_LIBRARY.clips[action];
  rows.push({
    action,
    id: meta.id,
    valid: true,
    durationMs: Math.round(durationMs),
    frames: clip?.frames?.length ?? 0,
    poseKeyDriven: Boolean(clip?.poseKeys?.length),
    minBoneRatio: Number(minBoneRatio.toFixed(2)),
    worstBone,
    worstBoneFacing: Number(worstBoneFacing.toFixed(2)),
    maxFloorPenPx: Number(maxFloorPenPx.toFixed(2)),
    maxJointStepPx: Number(maxJointStepPx.toFixed(1)),
    worstStepJoint,
    outOfBoundsFrames
  });
}

const pkg = JSON.parse(await readFile(path.join(repo, "package.json"), "utf8"));
const invalid = rows.filter((r) => !r.valid);
const floorFails = rows.filter((r) => r.valid && r.maxFloorPenPx > 1);
const severeCollapse = rows.filter((r) => r.valid && r.minBoneRatio < 0.5).sort((a, b) => a.minBoneRatio - b.minBoneRatio);
const moderateCollapse = rows.filter((r) => r.valid && r.minBoneRatio >= 0.5 && r.minBoneRatio < 0.65).sort((a, b) => a.minBoneRatio - b.minBoneRatio);
const highVelocity = rows.filter((r) => r.valid && r.maxJointStepPx > 18).sort((a, b) => b.maxJointStepPx - a.maxJointStepPx);

const summary = {
  version: pkg.version,
  totalActions: rows.length,
  validActions: rows.length - invalid.length,
  floorPenetrations: floorFails.length,
  severeBoneCollapseCount: severeCollapse.length,
  moderateBoneCollapseCount: moderateCollapse.length,
  highVelocityCount: highVelocity.length,
  cleanPercentage: Number(
    (((rows.length - invalid.length - floorFails.length - severeCollapse.length) / Math.max(1, rows.length)) * 100).toFixed(1)
  )
};

if (jsonMode) {
  console.log(JSON.stringify({ summary, invalid, floorFails, severeCollapse, moderateCollapse, highVelocity }, null, 2));
} else {
  console.log(`Stickman MCP v${summary.version} · 30fps Runtime Motion Audit (${summary.validActions}/${summary.totalActions} valid)`);
  console.log(`  Floor penetrations (>1px): ${summary.floorPenetrations}`);
  console.log(`  Severe 2D bone collapse (<0.50x): ${summary.severeBoneCollapseCount}`);
  for (const r of severeCollapse) {
    console.log(`    - ${r.action} (${r.minBoneRatio}x ${r.worstBone}, facing=${r.worstBoneFacing})`);
  }
  console.log(`  Moderate 2D bone collapse (0.50x-0.65x): ${summary.moderateBoneCollapseCount}`);
  console.log(`  High 30fps velocity (>18px/frame): ${summary.highVelocityCount}`);
  for (const r of highVelocity) {
    console.log(`    - ${r.action} (${r.maxJointStepPx}px ${r.worstStepJoint})`);
  }
  console.log(`  Audit pass rate (no floor/severe collapse): ${summary.cleanPercentage}%`);
}

if (invalid.length > 0 || floorFails.length > 0 || (strictMode && severeCollapse.length > 0)) {
  process.exit(1);
}
