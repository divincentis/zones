import { useEffect } from 'react';
import type * as THREE from 'three';
import { useThree } from '@react-three/fiber';
import type { OrbitControls as OrbitControlsImpl } from 'three-stdlib';
import type { Vec3 } from '../lib/vec3';

// Multiplier on the camera's default distance from the building, so the
// initial framing sits back from the model a bit rather than crowding it —
// far enough that the height dimension, which stands off the left-hand
// corner, is inside the frame rather than cut by its edge.
const CAMERA_DISTANCE_SCALE = 1.3;

/** Vertical field of view, degrees. */
export const CAMERA_FOV = 40;

/**
 * The standard views. 'corner' is the one the scene opens in: from in front
 * of the building (the bottom of the plan) and to its right, so that length
 * runs left to right as it does on the plan. 'top' looks straight down with
 * the plan's own orientation; 'front' is the elevation of the bottom wall.
 */
export type StandardView = 'corner' | 'top' | 'front';

/** Which view was last asked for; `id` changes with every request, so asking for the same one twice still counts. */
export interface ViewRequest {
  view: StandardView;
  id: number;
}

/**
 * Where the camera stands for a standard view, relative to the point it
 * looks at. World X is plan y and world Z is plan x (see planToWorld), so
 * "in front" — toward the bottom of the plan — is world -X.
 */
export function standardViewOffset(
  view: StandardView,
  maxSpan: number,
  extent: { x: number; y: number; height: number },
  aspect: number
): Vec3 {
  // How far back a `size`-high subject fills the frame top to bottom.
  const toFit = (size: number) => size / (2 * Math.tan((CAMERA_FOV * Math.PI) / 360));
  if (view === 'top') {
    const distance = toFit(Math.max(extent.y, extent.x / aspect)) * 1.3 + extent.height;
    // A hair in front of straight overhead, which is what makes the top of
    // the screen the top of the plan: the controls keep the camera upright,
    // and exactly overhead there is no upright to keep.
    return [-distance * 0.001, distance, 0];
  }
  if (view === 'front') {
    const distance = toFit(Math.max(extent.height, extent.x / aspect)) * 1.3 + extent.y / 2;
    return [-distance, 0, 0];
  }
  const distance = maxSpan * CAMERA_DISTANCE_SCALE * (aspect >= 1 ? 1 : Math.min(2.2, 1 / aspect));
  return [-distance * 1.09, distance * 0.84, distance * 0.75];
}

/**
 * Canvas's `camera={{ position }}` shorthand only applies once, at creation
 * (react-three-fiber never re-applies it on later renders). Left alone, the
 * camera stays frozen at the dimensions the building had on first mount, so
 * resizing the building — especially by a lot — leaves the camera pointed at
 * a target that jumped away, at a distance/near/far tuned for the old scale.
 * That's what makes the model hard to find and can clip it entirely (far
 * plane too close for the new span). Refit the camera imperatively whenever
 * the building's span or center actually changes, or a standard view is
 * asked for.
 */
export function CameraRig({
  maxSpan,
  center,
  extent,
  request,
}: {
  maxSpan: number;
  center: Vec3;
  extent: { x: number; y: number; height: number };
  request: ViewRequest;
}) {
  const camera = useThree((state) => state.camera) as THREE.PerspectiveCamera;
  const controls = useThree((state) => state.controls) as unknown as OrbitControlsImpl | null;
  const get = useThree((state) => state.get);
  // The field of view is fixed vertically, so a portrait viewport — a phone —
  // sees less from side to side and the default distance crops the building.
  // The views stand back in proportion (standardViewOffset). Tracked here in
  // tenths, and left at 1 for anything landscape, so that turning a phone
  // refits the view but dragging a desktop window's edge never does, and
  // never throws away the angle the user had turned the model to.
  const portrait = useThree((state) => {
    const aspect = state.size.height > 0 ? state.size.width / state.size.height : 1;
    return aspect >= 1 ? 1 : Math.round(aspect * 10) / 10;
  });

  useEffect(() => {
    const { size } = get();
    const aspect = size.height > 0 ? size.width / size.height : 1;
    const offset = standardViewOffset(request.view, maxSpan, extent, aspect);
    camera.position.set(center[0] + offset[0], center[1] + offset[1], center[2] + offset[2]);
    camera.near = 0.1;
    camera.far = Math.max(1000, maxSpan * 20);
    camera.updateProjectionMatrix();
    camera.lookAt(center[0], center[1], center[2]);

    if (controls) {
      controls.target.set(center[0], center[1], center[2]);
      controls.update();
    }
    get().invalidate();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    camera,
    controls,
    maxSpan,
    portrait,
    request.view,
    request.id,
    extent.x,
    extent.y,
    extent.height,
    center[0],
    center[1],
    center[2],
  ]);

  return null;
}
