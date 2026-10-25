/** 검사 위치를 선택 가능한 결함 마커로 표시하는 3D·2D 관로 뷰어입니다. */
import React, { useEffect, useRef, useState } from 'react';
import { Canvas, useThree } from '@react-three/fiber';
import { Html, Line, OrbitControls } from '@react-three/drei';
import * as THREE from 'three';

type DefectLevel = 'high' | 'medium' | 'low';
type ViewerDefect = {
  id: string;
  label: string;
  position: number;
  level: DefectLevel;
  color: string;
};

interface ThreeViewerProps {
  robotZ: number | null;
  defects: ViewerDefect[];
  selectedDefectId: string | null;
  onSelectDefect: (id: string) => void;
  pointCloudLoading: boolean;
  rangeStartM: number;
  rangeEndM: number;
}

function Pipe({ length, mode, rangeStartM, rangeEndM }: { length: number; mode: '3d' | '2d'; rangeStartM: number; rangeEndM: number }) {
  // 2D 모드에서는 검사 구간을 평면으로 펼치되 길이 방향 위치는 유지합니다.
  if (mode === '2d') return <group position={[0, -0.08, 0]}><mesh rotation={[-Math.PI / 2, 0, 0]}><planeGeometry args={[length, Math.PI * 4]} /><meshStandardMaterial color="#71838c" side={THREE.DoubleSide} transparent opacity={0.72} /></mesh><gridHelper args={[length, Math.max(4, Math.round(length / 0.5)), '#aab9bf', '#84959d']} /><Html position={[-length / 2, 1.2, 0]} center><span className="pipe-end-label">{rangeStartM.toFixed(1)}m</span></Html><Html position={[length / 2, 1.2, 0]} center><span className="pipe-end-label">{rangeEndM.toFixed(1)}m</span></Html><Html position={[0, 1.2, 5.9]} center><span className="pipe-end-label">단면 펼침도</span></Html></group>;
  return (
    <group rotation={[Math.PI / 2, 0, 0]}>
      <mesh>
        <cylinderGeometry args={[2, 2, length, 24, 10, true]} />
        <meshStandardMaterial color="#9eabb3" side={THREE.DoubleSide} transparent opacity={0.13} metalness={0.25} roughness={0.38} depthWrite={false} />
      </mesh>
      <mesh>
        <cylinderGeometry args={[2.006, 2.006, length, 20, 8, true]} />
        <meshBasicMaterial color="#b8c6ce" side={THREE.DoubleSide} wireframe transparent opacity={0.11} depthWrite={false} />
      </mesh>
      <mesh position={[0, length / 2 - 0.02, 0]}>
        <torusGeometry args={[2, 0.045, 8, 40]} />
        <meshStandardMaterial color="#c2d0d7" metalness={0.25} roughness={0.35} />
      </mesh>
      <mesh position={[0, -length / 2 + 0.02, 0]}>
        <torusGeometry args={[2, 0.045, 8, 40]} />
        <meshStandardMaterial color="#c2d0d7" metalness={0.25} roughness={0.35} />
      </mesh>
      <Html position={[0, length / 2 + 0.16, 0]} center><span className="pipe-end-label">{rangeStartM.toFixed(1)}m</span></Html>
      <Html position={[0, -length / 2 - 0.16, 0]} center><span className="pipe-end-label">{rangeEndM.toFixed(1)}m</span></Html>
    </group>
  );
}

function DefectMarker({
  defect,
  selected,
  onSelect,
  hovered,
  onHover,
  rangeStartM,
  rangeEndM,
  mode,
}: {
  defect: ViewerDefect;
  selected: boolean;
  onSelect: () => void;
  hovered: boolean;
  onHover: (value: boolean) => void;
  rangeStartM: number;
  rangeEndM: number;
  mode: '3d' | '2d';
}) {
  // 측정 거리를 검사 구간의 중앙 기준 3D 장면 좌표로 변환합니다.
  const z = defect.position - (rangeStartM + rangeEndM) / 2;
  const markerPosition: [number, number, number] = mode === '2d' ? [z, 1.88, 0] : [0, 1.88, z];
  const labelPosition: [number, number, number] = mode === '2d' ? [z, 2.63, 0] : [0, 2.63, z];

  return (
    <group>
      <Line points={[markerPosition, mode === '2d' ? [z, 2.58, 0] : [0, 2.58, z]]} color={defect.color} lineWidth={selected || hovered ? 2 : 1.25} transparent opacity={0.92} />
      <mesh
        position={markerPosition}
        onClick={(event) => { event.stopPropagation(); onSelect(); }}
        onPointerOver={(event) => { event.stopPropagation(); onHover(true); document.body.style.cursor = 'pointer'; }}
        onPointerOut={() => { onHover(false); document.body.style.cursor = ''; }}
      >
        <sphereGeometry args={[selected || hovered ? 0.19 : 0.13, 20, 20]} />
        <meshStandardMaterial color={defect.color} emissive={defect.color} emissiveIntensity={selected || hovered ? 1.3 : 0.45} />
      </mesh>
      <Html position={labelPosition} center distanceFactor={mode === '2d' ? 12 : 10} zIndexRange={[20, 0]}>
        <div className={`three-defect-tooltip${hovered ? ' is-hovered' : ''}`} style={{ borderColor: defect.color }}>
          <strong style={{ color: defect.color }}>{defect.label}</strong>
          <span>위치 {defect.position.toFixed(2)} m</span>
          {hovered && <i className="marker-thumbnail-preview" />}
        </div>
      </Html>
      {(selected || hovered) && (
        <mesh position={markerPosition} rotation={[Math.PI / 2, 0, 0]}>
          <torusGeometry args={[0.28, 0.025, 8, 32]} />
          <meshBasicMaterial color={defect.color} transparent opacity={0.9} />
        </mesh>
      )}
    </group>
  );
}

function Robot({ positionM, rangeStartM, rangeEndM }: { positionM: number; rangeStartM: number; rangeEndM: number }) {
  const z = positionM - (rangeStartM + rangeEndM) / 2;
  return (
    <group position={[0, -1.25, z]}>
      <mesh>
        <boxGeometry args={[0.54, 0.38, 0.7]} />
        <meshStandardMaterial color="#60a5fa" metalness={0.25} roughness={0.45} />
      </mesh>
      <mesh position={[0, 0.23, 0]}>
        <sphereGeometry args={[0.13, 16, 16]} />
        <meshStandardMaterial color="#bfdbfe" emissive="#2563eb" emissiveIntensity={0.35} />
      </mesh>
    </group>
  );
}

function CameraSetup({ mode, controlsRef, length }: { mode: '3d' | '2d'; controlsRef: React.MutableRefObject<any>; length: number }) {
  const { camera } = useThree();

  useEffect(() => {
    camera.up.set(0, 1, 0);
    if (mode === '2d') {
      camera.position.set(0, Math.max(16, length * 2.2), 0.01);
      camera.up.set(0, 0, -1);
    } else {
      const scale = Math.max(8, length);
      camera.position.set(scale * 0.85, scale * 0.56, scale * 0.85);
    }
    camera.lookAt(0, 0, 0);
    camera.updateProjectionMatrix();
    controlsRef.current?.target.set(0, 0, 0);
    controlsRef.current?.update();
  }, [camera, controlsRef, mode, length]);

  return null;
}

export default function ThreeViewer({ robotZ, defects, selectedDefectId, onSelectDefect, pointCloudLoading, rangeStartM, rangeEndM }: ThreeViewerProps) {
  // 뷰어별 모드와 카메라 조작 상태를 분리해 여러 뷰가 서로 영향을 주지 않게 합니다.
  const [mode, setMode] = useState<'3d' | '2d'>('3d');
  const [hoveredDefectId, setHoveredDefectId] = useState<string | null>(null);
  const controlsRef = useRef<any>(null);
  const pipeLength = Math.max(1, rangeEndM - rangeStartM);
  const distanceTicks = Array.from({ length: Math.floor(pipeLength / 2.5) + 1 }, (_, index) => rangeStartM + index * 2.5);
  if (distanceTicks[distanceTicks.length - 1] < rangeEndM - 0.01) distanceTicks.push(rangeEndM);

  const resetView = () => {
    const controls = controlsRef.current;
    if (!controls) return;
    controls.target.set(0, 0, 0);
    if (mode === '2d') {
      controls.object.position.set(0, Math.max(16, pipeLength * 2.2), 0.01);
      controls.object.up.set(0, 0, -1);
    } else {
      const scale = Math.max(8, pipeLength);
      controls.object.position.set(scale * 0.85, scale * 0.56, scale * 0.85);
      controls.object.up.set(0, 1, 0);
    }
    controls.object.lookAt(0, 0, 0);
    controls.update();
  };

  const zoom = (factor: number) => {
    const controls = controlsRef.current;
    if (!controls) return;
    const direction = controls.object.position.clone().sub(controls.target).multiplyScalar(factor);
    controls.object.position.copy(controls.target).add(direction);
    controls.update();
  };

  const rotate = () => {
    const controls = controlsRef.current;
    if (!controls || mode !== '3d') return;
    controls.setAzimuthalAngle(controls.getAzimuthalAngle() + Math.PI / 6);
    controls.update();
  };

  return (
    <div className="three-viewer">
      <Canvas camera={{ position: [8, 5, 8], fov: 42 }} dpr={[1, 1.75]}>
        <color attach="background" args={['#121619']} />
        {mode === '3d' && <fog attach="fog" args={['#121619', 13, 28]} />}
        <ambientLight intensity={0.9} />
        <directionalLight position={[7, 10, 8]} intensity={1.4} />
        <pointLight position={[-5, 3, 0]} color="#6ab6d8" intensity={18} distance={18} />
        <Pipe length={pipeLength} mode={mode} rangeStartM={rangeStartM} rangeEndM={rangeEndM} />
        {defects.map((defect) => (
          <DefectMarker
            key={defect.id}
            defect={defect}
            selected={defect.id === selectedDefectId}
            hovered={defect.id === hoveredDefectId}
            onSelect={() => onSelectDefect(defect.id)}
            onHover={(value) => setHoveredDefectId(value ? defect.id : null)}
            rangeStartM={rangeStartM}
            rangeEndM={rangeEndM}
            mode={mode}
          />
        ))}
        {robotZ != null && mode === '3d' && <Robot positionM={robotZ} rangeStartM={rangeStartM} rangeEndM={rangeEndM} />}
        <CameraSetup mode={mode} controlsRef={controlsRef} length={pipeLength} />
        <OrbitControls ref={controlsRef} enableRotate={mode === '3d'} minDistance={3.5} maxDistance={Math.max(20, pipeLength * 2.5)} enableDamping dampingFactor={0.08} />
      </Canvas>

      <div className="viewer-control-toolbar">
        <div className="viewer-mode-toggle" role="group" aria-label="뷰어 모드">
          <button className={mode === '3d' ? 'is-active' : ''} type="button" aria-pressed={mode === '3d'} onClick={() => setMode('3d')}>3D</button>
          <button className={mode === '2d' ? 'is-active' : ''} type="button" aria-pressed={mode === '2d'} onClick={() => setMode('2d')}>2D</button>
        </div>
        <div className="viewer-camera-tools" role="group" aria-label="뷰어 조작">
          <button type="button" title="회전" aria-label="회전" onClick={rotate}>↻</button>
          <button type="button" title="확대" aria-label="확대" onClick={() => zoom(0.82)}>＋</button>
          <button type="button" title="축소" aria-label="축소" onClick={() => zoom(1.22)}>−</button>
          <button type="button" title="시점 초기화" aria-label="시점 초기화" onClick={resetView}>⌂</button>
        </div>
      </div>
      {mode === '2d' && <div className="viewer-2d-caption">단면 펼침도</div>}

      {pointCloudLoading ? (
        <div className="point-cloud-loading" aria-live="polite">
          <div className="point-cloud-skeleton"><span /><span /><span /></div>
          <span>점군 데이터를 불러오는 중</span>
        </div>
      ) : defects.length === 0 ? (
        <div className="point-cloud-empty">표시할 결함이 없습니다</div>
      ) : null}

      <div className="viewer-overlay-bottom">
        <div className="viewer-legend" aria-label="결함 종류 범례">
          <span><i className="high" />균열</span><span><i className="medium" />누수</span><span><i className="low" />표면 손상</span>
        </div>
        <div className="distance-scale">
        <div className="distance-scale-track">
          {distanceTicks.map((tick) => <i className="distance-scale-tick" key={tick} style={{ left: `${((tick - rangeStartM) / pipeLength) * 100}%` }}><span>{tick.toFixed(1)}</span></i>)}
          {selectedDefectId && defects.find((defect) => defect.id === selectedDefectId) && <i className="distance-selection-handle" style={{ left: `${Math.min(100, Math.max(0, ((defects.find((defect) => defect.id === selectedDefectId)!.position - rangeStartM) / pipeLength) * 100))}%` }} />}
            {defects.map((defect) => {
              const left = Math.min(100, Math.max(0, ((defect.position - rangeStartM) / pipeLength) * 100));
              return (
                <button
                  className={`distance-marker ${defect.level}${defect.id === selectedDefectId ? ' is-selected' : ''}`}
                  key={defect.id}
                  type="button"
                  style={{ left: `${left}%`, '--marker-color': defect.color } as React.CSSProperties}
                  title={`${defect.label} · 위치 ${defect.position.toFixed(2)} m`}
                  aria-label={`${defect.label}, 위치 ${defect.position.toFixed(2)}미터 선택`}
                  aria-pressed={defect.id === selectedDefectId}
                  onClick={() => onSelectDefect(defect.id)}
                />
              );
            })}
          </div>
          <div className="distance-scale-labels"><span>{rangeStartM.toFixed(1)} m</span><span>{rangeEndM.toFixed(1)} m</span></div>
        </div>
      </div>
    </div>
  );
}
