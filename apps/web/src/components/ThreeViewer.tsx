import React from 'react';
import { Canvas } from '@react-three/fiber';
import { OrbitControls } from '@react-three/drei';
import * as THREE from 'three';

function Pipe() {
  return (
    <mesh rotation={[Math.PI / 2, 0, 0]}>
      <cylinderGeometry args={[2, 2, 10, 32, 1, true]} />
      <meshStandardMaterial color="gray" side={THREE.DoubleSide} wireframe={true} />
    </mesh>
  );
}

function DefectMarker({ position }: { position: [number, number, number] }) {
  if (!position) return null;
  return (
    <mesh position={position}>
      <sphereGeometry args={[0.2, 16, 16]} />
      <meshStandardMaterial color="red" />
    </mesh>
  );
}

function Robot({ zPosition }: { zPosition: number }) {
  return (
    <mesh position={[0, -1.5, zPosition]}>
      <boxGeometry args={[0.5, 0.5, 0.8]} />
      <meshStandardMaterial color="blue" />
    </mesh>
  );
}

interface ThreeViewerProps {
  robotZ: number;
}

export default function ThreeViewer({ robotZ }: ThreeViewerProps) {
  return (
    <div style={{ width: '100%', height: '100%', position: 'relative' }}>
      <Canvas camera={{ position: [0, 2, 8] }}>
        <ambientLight intensity={0.5} />
        <directionalLight position={[10, 10, 10]} intensity={1} />

        <Pipe />
        <DefectMarker position={[1.4, 1.4, 0]} />
        <Robot zPosition={robotZ} />

        <OrbitControls />
      </Canvas>
    </div>
  );
}