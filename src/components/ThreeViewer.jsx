/** 관로 형상, 결함 마커, 로봇 이동을 확인하는 초기 3D 장면 프로토타입입니다. */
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

function DefectMarker({ position }) {
  return (
    <mesh position={position}>
      <sphereGeometry args={[0.2, 16, 16]} />
      <meshStandardMaterial color="red" />
    </mesh>
  );
}

function Robot({ zPosition }) {
  return (
    <mesh position={[0, -1.5, zPosition]}>
      <boxGeometry args={[0.5, 0.5, 0.8]} />
      <meshStandardMaterial color="blue" />
    </mesh>
  );
}

export default function ThreeViewer({ robotZ }) {
  return (
    <div style={{ width: '100%', height: '100%', position: 'relative' }}>
      <div style={{ position: 'absolute', top: 20, left: 20, zIndex: 10, backgroundColor: 'rgba(0,0,0,0.6)', padding: '5px 10px', borderRadius: '5px' }}>
        3D 관로 디지털 트윈
      </div>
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
