#!/usr/bin/env python3
"""
Extract 2D human pose landmarks (MediaPipe Pose 33 landmarks) from a local
open-license human reference video into JSON consumed by scripts/motions/from-video.mjs.

Usage:
  uv run --with mediapipe --with opencv-python python scripts/motions/extract-pose.py \
      --video .release-local/refs/human-walk.webm \
      --out .release-local/refs/human-walk.landmarks.json \
      [--max-frames 180] [--start-sec 0] [--model .release-local/models/pose_landmarker_lite.task]
"""

from __future__ import annotations

import argparse
import json
import os
import sys
import urllib.request
from pathlib import Path

import cv2
import mediapipe as mp
from mediapipe.tasks import python as mp_python
from mediapipe.tasks.python import vision

MODEL_URL = (
    "https://storage.googleapis.com/mediapipe-models/pose_landmarker/"
    "pose_landmarker_lite/float16/latest/pose_landmarker_lite.task"
)


def ensure_model(model_path: Path) -> Path:
    if model_path.exists() and model_path.stat().st_size > 100_000:
        return model_path
    model_path.parent.mkdir(parents=True, exist_ok=True)
    urllib.request.urlretrieve(MODEL_URL, model_path)
    return model_path


def extract_video_landmarks(
    video_path: Path,
    model_path: Path,
    start_sec: float = 0.0,
    max_frames: int = 180,
    min_visibility: float = 0.25,
) -> dict:
    if not video_path.exists():
        raise FileNotFoundError(f"Video not found: {video_path}")

    ensure_model(model_path)

    cap = cv2.VideoCapture(str(video_path))
    if not cap.isOpened():
        raise RuntimeError(f"OpenCV failed to open video: {video_path}")

    fps = float(cap.get(cv2.CAP_PROP_FPS) or 30.0)
    if fps <= 1.0 or fps > 240.0:
        fps = 30.0
    width = int(cap.get(cv2.CAP_PROP_FRAME_WIDTH) or 640)
    height = int(cap.get(cv2.CAP_PROP_FRAME_HEIGHT) or 480)

    if start_sec > 0:
        cap.set(cv2.CAP_PROP_POS_MSEC, start_sec * 1000.0)

    options = vision.PoseLandmarkerOptions(
        base_options=mp_python.BaseOptions(model_asset_path=str(model_path)),
        running_mode=vision.RunningMode.VIDEO,
        num_poses=1,
        min_pose_detection_confidence=0.45,
        min_pose_presence_confidence=0.45,
        min_tracking_confidence=0.45,
    )

    frames = []
    detected = 0
    read_count = 0
    last_good = None

    with vision.PoseLandmarker.create_from_options(options) as landmarker:
        while read_count < max_frames:
            ok, bgr = cap.read()
            if not ok:
                break
            rgb = cv2.cvtColor(bgr, cv2.COLOR_BGR2RGB)
            mp_image = mp.Image(image_format=mp.ImageFormat.SRGB, data=rgb)
            ts_ms = int(round((start_sec + read_count / fps) * 1000.0))
            result = landmarker.detect_for_video(mp_image, ts_ms)
            read_count += 1

            if result.pose_landmarks and len(result.pose_landmarks) > 0:
                lms = result.pose_landmarks[0]
                pts = [
                    {
                        "x": round(float(lm.x) * width, 2),
                        "y": round(float(lm.y) * height, 2),
                        "visibility": round(float(getattr(lm, "visibility", 1.0)), 3),
                    }
                    for lm in lms
                ]
                core_indices = [0, 11, 12, 13, 14, 15, 16, 23, 24, 25, 26, 27, 28]
                avg_vis = sum(pts[i]["visibility"] for i in core_indices) / len(core_indices)
                if avg_vis >= min_visibility:
                    last_good = pts
                    detected += 1
                    frames.append({"frame": read_count - 1, "timestampMs": ts_ms, "avgVisibility": round(avg_vis, 3), "landmarks": pts})
                    continue

            if last_good is not None:
                frames.append({"frame": read_count - 1, "timestampMs": ts_ms, "interpolated": True, "landmarks": last_good})

    cap.release()

    return {
        "format": "mediapipe",
        "fps": round(fps, 3),
        "width": width,
        "height": height,
        "video": video_path.name,
        "framesRead": read_count,
        "framesDetected": detected,
        "frames": frames,
    }


def main() -> int:
    parser = argparse.ArgumentParser(description="Extract MediaPipe Pose 33-landmark JSON from a reference video.")
    parser.add_argument("--video", required=True, help="Path to local open-license human reference video")
    parser.add_argument("--out", required=True, help="Output JSON path for extracted 2D landmarks")
    parser.add_argument("--start-sec", type=float, default=0.0, help="Start offset in seconds")
    parser.add_argument("--max-frames", type=int, default=180, help="Maximum video frames to process")
    parser.add_argument(
        "--model",
        default=str(Path(__file__).resolve().parents[2] / ".release-local" / "models" / "pose_landmarker_lite.task"),
        help="Path to MediaPipe pose_landmarker_lite.task model file",
    )
    args = parser.parse_args()

    payload = extract_video_landmarks(
        video_path=Path(args.video).resolve(),
        model_path=Path(args.model).resolve(),
        start_sec=args.start_sec,
        max_frames=args.max_frames,
    )
    out_path = Path(args.out).resolve()
    out_path.parent.mkdir(parents=True, exist_ok=True)
    out_path.write_text(json.dumps(payload, indent=2) + "\n", encoding="utf-8")
    print(
        json.dumps(
            {
                "video": payload["video"],
                "fps": payload["fps"],
                "framesRead": payload["framesRead"],
                "framesDetected": payload["framesDetected"],
                "framesKept": len(payload["frames"]),
                "out": str(out_path),
            }
        )
    )
    if len(payload["frames"]) < 2:
        print("Error: fewer than 2 valid human pose frames detected.", file=sys.stderr)
        return 1
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
