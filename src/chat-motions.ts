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

// Chat scenes (v2) sample from this. Films keep the library clips, which turn toward their slides.
export const CHAT_MOTION_LIBRARY: MotionClipLibrary = {
  ...RUNTIME_MOTION_LIBRARY,
  clips: {
    ...RUNTIME_MOTION_LIBRARY.clips,
    present: { ...RUNTIME_MOTION_LIBRARY.clips.present!, poseKeys: present }
  }
};
