import type { MotionClipLibrary, PoseKeyFrame } from "./motion-clips.js";
import { RUNTIME_MOTION_LIBRARY } from "./motion-library.js";

// Side-on with planted feet. Each row: frame, lean, neck, right arm, left arm, ease.
const PRESENT_KEYS: ReadonlyArray<[number, number, number, [number, number], [number, number], PoseKeyFrame["ease"]?]> = [
  [0, 0, 0, [18, 11], [-18, 0], "inOut"],
  [7, -2, 1, [4, 34], [-16, 4], "inOut"],
  [18, 0, -1, [34, 74], [-20, 8], "inOut"],
  [30, 3, -5, [88, 42], [-26, 12], "out"],
  [38, 4, -6, [96, 26], [-28, 12], "inOut"],
  [46, 3, -5, [92, 30], [-26, 12], "hold"],
  [52, 3, -5, [92, 30], [-26, 12], "inOut"],
  [62, 0, 0, [42, 52], [-21, 6], "inOut"],
  [71, 0, 0, [18, 11], [-18, 0]]
];

const present: PoseKeyFrame[] = PRESENT_KEYS.map(([frame, lean, neck, right, left, ease]) => ({
  frame,
  pose: {
    anchor: "both", lean, neck, bob: 0, facing: 1, dx: 0,
    rLeg: { hip: 19, knee: 23 }, lLeg: { hip: 4, knee: 23 },
    rFoot: { x: 9, y: 0 }, lFoot: { x: -9, y: 0 },
    rArm: { shoulder: right[0], elbow: right[1] }, lArm: { shoulder: left[0], elbow: left[1] }
  },
  ...(ease ? { ease } : {})
}));

// A halt: the front foot steps out, takes the weight while the body leans back, then steps home.
// Each row: frame, lean, neck, root x, knee, front foot x and lift, right arm, left arm, ease.
const STOP_KEYS: ReadonlyArray<[number, number, number, number, number, [number, number], [number, number], [number, number], PoseKeyFrame["ease"]?]> = [
  [0, 0, 0, 0, 23, [9, 0], [18, 11], [-18, 0], "inOut"],
  [8, 4, 0, 2, 26, [17, 7], [30, 30], [6, 20], "out"],
  [13, -3, 2, 4, 31, [28, 2], [50, 33], [30, 26], "linear"],
  [15, -5, 3, 5, 34, [28, 0], [58, 34], [40, 28], "out"],
  [21, -10, 5, 4, 46, [28, 0], [74, 26], [56, 22], "inOut"],
  [37, -3, 2, 6, 30, [28, 0], [40, 24], [18, 18], "inOut"],
  [45, 0, 0, 3, 26, [19, 6], [24, 16], [-8, 8], "inOut"],
  [50, 0, 0, 0, 23, [9, 2], [19, 12], [-16, 2], "linear"],
  [52, 0, 0, 0, 23, [9, 0], [18, 11], [-18, 0], "inOut"],
  [59, 0, 0, 0, 23, [9, 0], [18, 11], [-18, 0]]
];

const stop: PoseKeyFrame[] = STOP_KEYS.map(([frame, lean, neck, dx, knee, front, right, left, ease]) => ({
  frame,
  pose: {
    anchor: front[1] ? "l" : "both", lean, neck, bob: 0, facing: 1, dx,
    rLeg: { hip: 19, knee }, lLeg: { hip: 4, knee },
    rFoot: { x: front[0], y: front[1] }, lFoot: { x: -9, y: 0 },
    rArm: { shoulder: right[0], elbow: right[1] }, lArm: { shoulder: left[0], elbow: left[1] }
  },
  ...(ease ? { ease } : {})
}));

// The library's timing, with movements changed so they read at slide size.
const reshape = (id: string, change: (pose: PoseKeyFrame["pose"], frame: number) => Partial<PoseKeyFrame["pose"]>) => {
  const clip = RUNTIME_MOTION_LIBRARY.clips[id]!;
  return { ...clip, poseKeys: clip.poseKeys!.map((key) => ({ ...key, pose: { ...key.pose, ...change(key.pose, key.frame) } })) };
};

// The library slap goes almost straight up, so partners would have to stand nose to nose.
const HIGH_FIVE_SLAP: Readonly<Record<number, { shoulder: number; elbow: number }>> = {
  25: { shoulder: 126, elbow: 28 }, 28: { shoulder: 122, elbow: 16 }, 36: { shoulder: 122, elbow: 18 }, 39: { shoulder: 116, elbow: 22 }
};

// Chat scenes (v2) sample from this. Films and v1 keep the library clips.
export const CHAT_MOTION_LIBRARY: MotionClipLibrary = {
  ...RUNTIME_MOTION_LIBRARY,
  clips: {
    ...RUNTIME_MOTION_LIBRARY.clips,
    present: { ...RUNTIME_MOTION_LIBRARY.clips.present!, poseKeys: present },
    stop: { ...RUNTIME_MOTION_LIBRARY.clips.stop!, poseKeys: stop },
    // Side-on, so the head travels down and forward where you can see it.
    nod: reshape("nod", (pose) => ({ facing: 1, neck: pose.neck * 1.5, lean: pose.lean * 1.2, bob: Math.min(0, pose.bob) * 3 })),
    "head-shake": reshape("head-shake", (pose) => ({ headShift: (pose.headShift ?? 0) * 2, neck: pose.neck * 1.5 })),
    "high-five": reshape("high-five", (pose, frame) => (HIGH_FIVE_SLAP[frame] ? { rArm: { ...pose.rArm, ...HIGH_FIVE_SLAP[frame] } } : {}))
  }
};
