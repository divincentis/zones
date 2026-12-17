import { useMemo } from 'react';
import * as THREE from 'three';
import type { ThreeEvent } from '@react-three/fiber';
import type { Vec3 } from '../lib/vec3';

interface Props {
  corners: Vec3[];
  color: string;
  hovered: boolean;
  onHoverStart: (e: ThreeEvent<PointerEvent | MouseEvent>) => void;
  onHoverEnd: () => void;
}

/** A convex face in world space — roof pieces are rectangles on their roof plane, wall pieces vertical quads whose top (and sometimes base) follows the roof line. */
export function ZoneQuad({ corners, color, hovered, onHoverStart, onHoverEnd }: Props) {
  const geometry = useMemo(() => {
    const geo = new THREE.BufferGeometry();
    const positions = new Float32Array(corners.flat());
    geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    // Hip clipping can produce triangles and polygons with more than four vertices.
    const indices: number[] = [];
    for (let i = 2; i < corners.length; i++) indices.push(0, i - 1, i);
    geo.setIndex(indices);
    geo.computeVertexNormals();
    return geo;
  }, [corners]);

  return (
    <mesh
      geometry={geometry}
      onPointerOver={(e) => {
        e.stopPropagation();
        onHoverStart(e);
      }}
      onPointerOut={(e) => {
        e.stopPropagation();
        onHoverEnd();
      }}
      // A finger never hovers: it lands and lifts without moving, which is a
      // click and nothing else. Treat that as pointing at the zone too. (A
      // drag to turn the model is not a click, so it doesn't pick anything.)
      onClick={(e) => {
        e.stopPropagation();
        onHoverStart(e);
      }}
    >
      <meshStandardMaterial
        color={color}
        side={THREE.DoubleSide}
        emissive={hovered ? color : '#000000'}
        emissiveIntensity={hovered ? 0.35 : 0}
      />
    </mesh>
  );
}
