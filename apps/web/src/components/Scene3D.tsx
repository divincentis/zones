import { useEffect, useMemo, useRef, useState } from 'react';
import { CameraRig, standardViewOffset, CAMERA_FOV, type ViewRequest } from './CameraRig';
import { roofFaces } from '../lib/sceneModel';
import { Canvas, useFrame, useThree } from '@react-three/fiber';
import { OrbitControls, GizmoHelper, GizmoViewport } from '@react-three/drei';
import { roofHeightAt, type Vec2 } from '@zones/engine';
import { SceneDimensions, type Facing } from './SceneDimensions';
import { zoneSurfaceArea, type ComputationResult } from '../lib/buildModel';
import type { AnyZoneId } from '../lib/zoneColors';
import { useZoneColors } from '../lib/zoneColors';
import { describeRoofHover, describeWallHover, type HoverInfo } from '../lib/hoverInfo';
import { planToWorld, wallPieceCorners, type Vec3 } from '../lib/vec3';
import { ZoneQuad } from './ZoneQuad';
import type { LengthUnits } from '../lib/lengthFormat';

interface Props {
  result: ComputationResult;
  onHover: (info: HoverInfo | null) => void;
  hovered: HoverInfo | null;
  onCanvasReady?: (canvas: HTMLCanvasElement | null) => void;
  /** Board width (ft) to round zone-width call-outs up to, mirroring the "Zone areas" table. null/undefined = off. */
  boardSize?: number | null;
  units: LengthUnits;
  /** Whether the dimension call-outs are drawn. */
  showLabels: boolean;
  viewRequest: ViewRequest;
}

/** A colour from the page's theme (theme.css), re-read when the OS switches between light and dark. */
function useThemeColor(name: string, fallback: string): string {
  const read = () =>
    typeof document === 'undefined'
      ? fallback
      : getComputedStyle(document.documentElement).getPropertyValue(name).trim() || fallback;
  const [color, setColor] = useState(read);
  useEffect(() => {
    setColor(read());
    const scheme = window.matchMedia('(prefers-color-scheme: dark)');
    const onChange = () => setColor(read());
    scheme.addEventListener('change', onChange);
    return () => scheme.removeEventListener('change', onChange);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [name]);
  return color;
}

const DEFAULT_FACING: Facing = { sx: 1, sy: 1 };

function sameFacing(a: Facing, b: Facing): boolean {
  return a.sx === b.sx && a.sy === b.sy;
}

/**
 * Tracks which side of the building the camera is currently on (plan x/y
 * sign relative to center) so dimension annotations can stay anchored to
 * the "user side" as the user orbits, instead of defaulting to a fixed
 * corner that can end up facing away from the viewer. Only calls back when
 * the side actually flips, so orbiting doesn't force a re-render every
 * frame.
 */
function FacingTracker({ center, onChange }: { center: Vec3; onChange: (facing: Facing) => void }) {
  const camera = useThree((state) => state.camera);
  const lastRef = useRef<Facing>(DEFAULT_FACING);

  useFrame(() => {
    const next: Facing = {
      // Plan x is world Z and plan y is world X (see planToWorld).
      sx: camera.position.z >= center[2] ? 1 : -1,
      sy: camera.position.x >= center[0] ? 1 : -1,
    };
    if (!sameFacing(next, lastRef.current)) {
      lastRef.current = next;
      onChange(next);
    }
  });

  return null;
}

export function Scene3D({
  result,
  onHover,
  hovered,
  onCanvasReady,
  boardSize,
  units,
  showLabels,
  viewRequest,
}: Props) {
  useEffect(() => () => onCanvasReady?.(null), [onCanvasReady]);
  const colors = useZoneColors();
  const { building, roof, walls, step } = result;
  const renderedRoofPieces = useMemo(() => roofFaces(result), [result]);
  const [facing, setFacing] = useState<Facing>(DEFAULT_FACING);

  // A stepped building's extents span both sections, and its tallest point is
  // the upper eave — frame the camera on all of it, not just the primary
  // rectangle, or the second section sits outside the view.
  const allVertices = step ? [...building.vertices, ...step.upper.vertices] : building.vertices;
  const topHeight = renderedRoofPieces.reduce(
    (top, piece) => Math.max(top, ...piece.corners.map((p) => p[1])),
    building.eaveHeight
  );
  const maxSpan = Math.max(...allVertices.map((v) => Math.hypot(v[0], v[1])), topHeight);
  const xs = allVertices.map((v) => v[0]);
  const ys = allVertices.map((v) => v[1]);
  const extent = { x: Math.max(...xs) - Math.min(...xs), y: Math.max(...ys) - Math.min(...ys), height: topHeight };
  const planCenter: Vec2 = [(Math.min(...xs) + Math.max(...xs)) / 2, (Math.min(...ys) + Math.max(...ys)) / 2];
  const center = planToWorld(planCenter, topHeight / 2);
  const ground = planToWorld(planCenter, 0);
  // Quiet enough to sit under the building rather than compete with it.
  const gridLine = useThemeColor('--gridline', '#e4dfd4');
  const gridAxis = useThemeColor('--baseline', '#cdc6b8');
  const initialOffset = standardViewOffset('corner', maxSpan, extent, 1);

  return (
    <Canvas
      frameloop="demand"
      gl={{ preserveDrawingBuffer: true }}
      onCreated={(state) => {
        onCanvasReady?.(state.gl.domElement);
        // Without preventDefault() here, a lost WebGL context (GPU driver reset, tab
        // backgrounding, too many contexts across tabs) is never restored — the canvas
        // stays permanently blank while the DOM-based dimension labels keep rendering
        // on top, since those are unaffected by the GL context. Allowing restoration
        // and forcing a fresh frame afterward brings the 3D geometry back.
        const canvas = state.gl.domElement;
        const handleContextLost = (event: Event) => {
          event.preventDefault();
        };
        const handleContextRestored = () => {
          state.invalidate();
        };
        canvas.addEventListener('webglcontextlost', handleContextLost);
        canvas.addEventListener('webglcontextrestored', handleContextRestored);
      }}
      camera={{
        position: [center[0] + initialOffset[0], center[1] + initialOffset[1], center[2] + initialOffset[2]],
        fov: CAMERA_FOV,
        far: Math.max(1000, maxSpan * 20),
      }}
    >
      <CameraRig maxSpan={maxSpan} center={center} extent={extent} request={viewRequest} />
      <FacingTracker center={center} onChange={setFacing} />
      <ambientLight intensity={0.65} />
      {/* The main light from the front right, where the corner view stands;
          a weak one from behind so the far walls are not flat black. */}
      <directionalLight position={[center[0] - maxSpan, maxSpan * 1.5, center[2] + maxSpan]} intensity={1.1} />
      <directionalLight position={[center[0] + maxSpan, maxSpan, center[2] - maxSpan]} intensity={0.3} />

      <gridHelper args={[maxSpan * 3, 24, gridAxis, gridLine]} position={ground} />

      {renderedRoofPieces.map((piece, i) => {
        const zoneId = piece.zoneId as AnyZoneId;
        const corners = piece.corners;
        const isHovered = hovered?.source === 'roof' && hovered.zoneId === zoneId;
        return (
          <ZoneQuad
            key={`roof-${i}`}
            corners={corners}
            color={colors[zoneId] ?? '#999'}
            hovered={isHovered}
            onHoverStart={() =>
              onHover(
                describeRoofHover(
                  zoneId,
                  zoneSurfaceArea(result, zoneId),
                  roof,
                  units,
                  result.layout === 'rounded' ? result.boardSizeFt : undefined
                )
              )
            }
            onHoverEnd={() => onHover(null)}
          />
        );
      })}

      {/* Neutral context only. Split each edge at its midpoint for gable peaks. */}
      {!walls.a &&
        building.vertices.flatMap((a, i) => {
          const b = building.vertices[(i + 1) % building.vertices.length]!;
          const m: Vec2 = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
          const height = roofHeightAt(building);
          return (
            [
              [a, m],
              [m, b],
            ] as const
          ).map(([p, q], j) => (
            <ZoneQuad
              key={'context' + i + j}
              color="#939ca7"
              hovered={false}
              onHoverStart={() => onHover(null)}
              onHoverEnd={() => onHover(null)}
              corners={[
                planToWorld(p, 0),
                planToWorld(q, 0),
                planToWorld(q, height(q)),
                planToWorld(p, height(p)),
              ]}
            />
          ));
        })}
      {/* Both sections' walls when stepped. The engine has already dropped the
          lower section's buried wall and raised the upper section's shared
          wall to the lower roof line (steppedWallZones.ts), so this renders
          exactly the exposed surface. */}
      {(step
        ? [
            { node: building, walls },
            { node: step.upper, walls: step.upperWalls },
          ]
        : [{ node: building, walls }]
      ).map((section, s) =>
        section.walls.pieces.map((piece, i) => {
          const zoneId = piece.zoneId as AnyZoneId;
          const start = section.node.vertices[piece.edgeIndex]!;
          const end = section.node.vertices[(piece.edgeIndex + 1) % section.node.vertices.length]!;
          const corners = wallPieceCorners(piece, start, end);
          const isHovered = hovered?.source === 'wall' && hovered.zoneId === zoneId;
          return (
            <ZoneQuad
              key={`wall-${s}-${i}`}
              corners={corners}
              color={colors[zoneId] ?? '#999'}
              hovered={isHovered}
              onHoverStart={() =>
                onHover(
                  describeWallHover(
                    zoneId,
                    zoneSurfaceArea(result, zoneId),
                    section.walls,
                    units,
                    step ? (s === 0 ? 'lower section' : 'upper section') : undefined
                  )
                )
              }
              onHoverEnd={() => onHover(null)}
            />
          );
        })
      )}

      {showLabels && (
        <SceneDimensions
          result={result}
          maxSpan={maxSpan}
          topHeight={topHeight}
          facing={facing}
          units={units}
          boardSize={boardSize}
        />
      )}

      <OrbitControls makeDefault target={center} />
      <GizmoHelper alignment="bottom-right" margin={[60, 60]}>
        {/* Labelled with the plan's axes, not three.js's own: its X carries
            plan y, its Y is up (Z to anyone in construction), and its Z
            carries plan x — see planToWorld. */}
        <GizmoViewport labels={['Y', 'Z', 'X']} />
      </GizmoHelper>
    </Canvas>
  );
}
