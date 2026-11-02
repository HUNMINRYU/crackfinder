/** 같은 거리·시계 방향 좌표로 3D 관로와 2D 전개도를 표시하는 뷰어입니다. */
import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Canvas, useFrame, useThree } from '@react-three/fiber';
import { Html, Line, OrbitControls } from '@react-three/drei';
import * as THREE from 'three';

export type ViewerDefect = {
  id: string;
  label: string;
  position: number;
  clock: number;
  level: 'high' | 'medium' | 'low';
  color: string;
};
interface ThreeViewerProps {
  robotPositionM: number | null;
  defects: ViewerDefect[];
  selectedDefectId: string | null;
  onSelectDefect: (id: string | null) => void;
  pointCloudLoading: boolean;
  rangeStartM: number;
  rangeEndM: number;
}

function Pipe({ length, rangeStartM, rangeEndM, labelPortal }: { length: number; rangeStartM: number; rangeEndM: number; labelPortal: React.RefObject<HTMLDivElement> }) {
  // 거리 증가 방향을 X축으로 통일하고, 단면 링의 중심과 반지름을 관로 끝에 맞춥니다.
  return <group>
    <mesh rotation={[0, 0, Math.PI / 2]}>
      <cylinderGeometry args={[2, 2, length, 32, 10, true]} />
      <meshStandardMaterial color="#9eabb3" side={THREE.DoubleSide} transparent opacity={0.13} metalness={0.25} roughness={0.38} depthWrite={false} />
    </mesh>
    <mesh rotation={[0, 0, Math.PI / 2]}>
      <cylinderGeometry args={[2.006, 2.006, length, 20, 8, true]} />
      <meshBasicMaterial color="#b8c6ce" side={THREE.DoubleSide} wireframe transparent opacity={0.11} depthWrite={false} />
    </mesh>
    {[-1, 1].map((end) => <group key={end} position={[end * length / 2, 0, 0]}>
      <mesh rotation={[0, Math.PI / 2, 0]}>
        <torusGeometry args={[2, 0.045, 8, 64]} />
        <meshStandardMaterial color="#c2d0d7" metalness={0.25} roughness={0.35} />
      </mesh>
    </group>)}
    <Html portal={labelPortal} position={[-length / 2, 2.55, 0]} center><span className="pipe-end-label">{rangeStartM.toFixed(1)}m</span></Html>
    <Html portal={labelPortal} position={[length / 2, 2.55, 0]} center><span className="pipe-end-label">{rangeEndM.toFixed(1)}m</span></Html>
  </group>;
}

/** 카메라에서 보이는 원통 외곽을 계산해 연결선과 라벨을 바깥 여백에 배치합니다. */
function DefectCallout({ defect, markerPosition, length, labelPortal, onClose }: {
  defect: ViewerDefect; markerPosition: [number, number, number]; length: number;
  labelPortal: React.RefObject<HTMLDivElement>; onClose: () => void;
}) {
  const anchorRef = useRef<THREE.Group>(null);
  const lineRef = useRef<React.ElementRef<typeof Line>>(null);
  const { camera, size } = useThree();
  const ringSamples = useMemo(() => [-1, 1].flatMap((end) => Array.from({ length: 32 }, (_, index) => {
    const angle = index / 32 * Math.PI * 2;
    return new THREE.Vector3(end * length / 2, Math.cos(angle) * 2.05, Math.sin(angle) * 2.05);
  })), [length]);
  const scratch = useMemo(() => ({ point: new THREE.Vector3(), marker: new THREE.Vector3(), elbow: new THREE.Vector3(), label: new THREE.Vector3(), positions: new Float32Array(9) }), []);

  useFrame(() => {
    if (!anchorRef.current || !lineRef.current) return;
    let top = Infinity; let bottom = -Infinity;
    for (const sample of ringSamples) {
      scratch.point.copy(sample).project(camera);
      const y = (1 - scratch.point.y) * size.height / 2;
      top = Math.min(top, y); bottom = Math.max(bottom, y);
    }
    scratch.marker.set(...markerPosition).project(camera);
    const markerX = (scratch.marker.x + 1) * size.width / 2;
    const markerY = (1 - scratch.marker.y) * size.height / 2;
    let above = markerY < (top + bottom) / 2;
    // 툴바와 거리 바가 차지하는 영역을 피해 여유가 있는 쪽으로 연결선을 뺍니다.
    if (above && top < 145 && size.height - bottom > 170) above = false;
    if (!above && size.height - bottom < 170 && top > 145) above = true;
    const direction = above ? -1 : 1;
    const edgeY = above ? top : bottom;
    const labelX = THREE.MathUtils.clamp(markerX + 20, 80, size.width - 80);
    const labelY = THREE.MathUtils.clamp(edgeY + direction * 68, 86, size.height - 112);
    const elbowY = edgeY + direction * 28;
    const unproject = (target: THREE.Vector3, x: number, y: number) => target.set(x / size.width * 2 - 1, 1 - y / size.height * 2, scratch.marker.z).unproject(camera);
    unproject(scratch.elbow, markerX, elbowY);
    unproject(scratch.label, labelX, labelY);
    anchorRef.current.position.copy(scratch.label);
    scratch.positions.set(markerPosition, 0);
    scratch.elbow.toArray(scratch.positions, 3); scratch.label.toArray(scratch.positions, 6);
    lineRef.current.geometry.setPositions(scratch.positions);
  });

  return <>
    <Line ref={lineRef} points={[markerPosition, markerPosition, markerPosition]} color={defect.color} lineWidth={1.25} transparent opacity={0.85} depthTest={false} />
    <group ref={anchorRef}><Html portal={labelPortal} center zIndexRange={[20, 0]}>
      {/* 선택한 결함의 이름·거리·방향을 한 줄로 묶어 뷰어를 덜 가립니다. */}
      <div className="three-defect-tooltip is-selected three-defect-callout" style={{ borderColor: defect.color }}>
        <button className="three-defect-tooltip-close" type="button" title="결함 라벨 닫기" aria-label={`${defect.label} 결함 라벨 닫기`}
          onClick={(event) => { event.stopPropagation(); onClose(); }}>×</button>
        <strong style={{ color: defect.color }}>{defect.label}</strong><span>{defect.position.toFixed(2)} m · {defect.clock}시</span>
      </div>
    </Html></group>
  </>;
}

function DefectMarker({ defect, selected, dimmed, onSelect, onCloseLabel, hovered, onHover, midpoint, length, labelPortal }: {
  defect: ViewerDefect; selected: boolean; dimmed: boolean; onSelect: () => void; onCloseLabel: () => void;
  hovered: boolean; onHover: (value: boolean) => void; midpoint: number; length: number; labelPortal: React.RefObject<HTMLDivElement>;
}) {
  // 12시를 위쪽으로 두고 시계 방향을 관로 단면의 Y·Z 좌표로 변환합니다.
  const angle = (defect.clock % 12) / 12 * Math.PI * 2;
  const radial = new THREE.Vector3(0, Math.cos(angle), Math.sin(angle));
  const markerPosition: [number, number, number] = [defect.position - midpoint, radial.y * 2.04, radial.z * 2.04];
  const ringRotation = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 0, 1), radial);
  return <group>
    <mesh position={markerPosition} onClick={(event) => { event.stopPropagation(); onSelect(); }}
      onPointerOver={(event) => { event.stopPropagation(); onHover(true); document.body.style.cursor = 'pointer'; }}
      onPointerOut={() => { onHover(false); document.body.style.cursor = ''; }}>
      <sphereGeometry args={[selected || hovered ? 0.19 : 0.13, 20, 20]} />
      <meshStandardMaterial color={defect.color} emissive={defect.color} emissiveIntensity={selected || hovered ? 1.3 : 0.45} transparent opacity={dimmed ? 0.6 : 1} />
    </mesh>
    {/* 기본 화면에는 결함 점만 두고, 선택한 결함의 설명만 연결선과 함께 표시합니다. */}
    {selected && <DefectCallout defect={defect} markerPosition={markerPosition} length={length} labelPortal={labelPortal} onClose={onCloseLabel} />}
    {(selected || hovered) && <mesh position={markerPosition} quaternion={ringRotation}><torusGeometry args={[0.28, 0.025, 8, 32]} /><meshBasicMaterial color={defect.color} /></mesh>}
  </group>;
}

function RobotMarker({ positionM, midpoint }: { positionM: number; midpoint: number }) {
  // 로봇은 결함 마커와 분리해 관로 바깥쪽에 실루엣으로 표시합니다.
  return <group position={[positionM - midpoint, 2.72, 0]}>
    <Line points={[[0, -0.18, 0], [0, -0.62, 0]]} color="#79c7e8" lineWidth={1.5} transparent opacity={0.9} />
    <Html center distanceFactor={13} zIndexRange={[20, 0]}>
      <div className="viewer-robot-marker" title={`로봇 위치 ${positionM.toFixed(2)} m`} aria-label={`로봇 위치 ${positionM.toFixed(2)} 미터`}>
        <svg viewBox="0 0 32 32" aria-hidden="true" focusable="false">
          <path d="M16 5V2m-2 0h4M8 12a8 8 0 0 1 16 0v10H8V12Zm-3 2v6h3m19-6v6h-3M12 16h.01M20 16h.01M13 22v3h6v-3m-3 3v4" />
        </svg>
        <span>로봇 · {positionM.toFixed(2)} m</span>
      </div>
    </Html>
  </group>;
}

function CameraSetup({ controlsRef, length }: { controlsRef: React.MutableRefObject<any>; length: number }) {
  const { camera, size } = useThree();
  useEffect(() => {
    // 초기 시점에서 반드시 왼쪽부터 오른쪽으로 거리가 증가하도록 배치합니다.
    camera.up.set(0, 1, 0);
    const scale = Math.max(8, length);
    // 세로로 긴 화면에서는 관로 양끝이 잘리지 않도록 시야 폭에 맞춰 카메라를 물립니다.
    const narrowViewFactor = Math.max(1, 1.45 / (size.width / Math.max(1, size.height)));
    camera.position.set(scale * 0.12 * narrowViewFactor, scale * 0.52 * narrowViewFactor, scale * 1.3 * narrowViewFactor);
    camera.lookAt(0, 0, 0);
    camera.updateProjectionMatrix();
    controlsRef.current?.target.set(0, 0, 0);
    controlsRef.current?.update();
  }, [camera, controlsRef, length, size.width, size.height]);
  return null;
}

export default function ThreeViewer({ robotPositionM, defects, selectedDefectId, onSelectDefect, pointCloudLoading, rangeStartM, rangeEndM }: ThreeViewerProps) {
  const [mode, setMode] = useState<'3d' | '2d'>('3d');
  const [hoveredDefectId, setHoveredDefectId] = useState<string | null>(null);
  const [flatZoom, setFlatZoom] = useState(1);
  const [flatCenter, setFlatCenter] = useState(0.5);
  const [plotBounds, setPlotBounds] = useState({ left: 48, width: 0 });
  const rootRef = useRef<HTMLDivElement>(null);
  const trackRef = useRef<HTMLDivElement>(null);
  const labelPortalRef = useRef<HTMLDivElement>(null!);
  const controlsRef = useRef<any>(null);
  const dragRef = useRef<{ x: number; center: number } | null>(null);
  const pipeLength = Math.max(0.001, rangeEndM - rangeStartM);
  const midpoint = (rangeStartM + rangeEndM) / 2;
  const visibleFraction = 1 / flatZoom;
  const visibleStart = Math.min(1 - visibleFraction, Math.max(0, flatCenter - visibleFraction / 2));
  const selectedDefect = defects.find((defect) => defect.id === selectedDefectId);
  const distanceTicks = Array.from({ length: Math.floor(pipeLength / 2.5) + 1 }, (_, index) => rangeStartM + index * 2.5);
  if (distanceTicks[distanceTicks.length - 1] < rangeEndM - 0.01) distanceTicks.push(rangeEndM);
  const percentage = (position: number) => ((position - rangeStartM) / pipeLength - (mode === '2d' ? visibleStart : 0)) * (mode === '2d' ? flatZoom : 1) * 100;

  // 거리 바의 실제 내부 폭을 읽어 전개도와 모든 결함 점의 가로 좌표를 일치시킵니다.
  useLayoutEffect(() => {
    const root = rootRef.current; const track = trackRef.current;
    if (!root || !track) return;
    const measure = () => { const rect = track.getBoundingClientRect(); const parent = root.getBoundingClientRect(); setPlotBounds({ left: rect.left - parent.left, width: Math.max(0, rect.width) }); };
    const observer = new ResizeObserver(measure);
    observer.observe(root); observer.observe(track); measure();
    return () => observer.disconnect();
  }, [mode]);

  // 확대 중 다른 결함을 선택하면 해당 위치가 보이는 구간으로 이동하되 선택값은 부모가 유지합니다.
  useEffect(() => {
    if (selectedDefect) setFlatCenter((selectedDefect.position - rangeStartM) / pipeLength);
  }, [selectedDefectId, rangeStartM, pipeLength]);

  const resetView = () => {
    if (mode === '2d') { setFlatZoom(1); setFlatCenter(0.5); return; }
    const controls = controlsRef.current;
    if (!controls) return;
    const scale = Math.max(8, pipeLength);
    controls.target.set(0, 0, 0); controls.object.up.set(0, 1, 0);
    controls.object.position.set(scale * 0.12, scale * 0.52, scale * 1.3);
    controls.object.lookAt(0, 0, 0); controls.update();
  };
  const zoom = (factor: number) => {
    if (mode === '2d') { setFlatZoom((value) => Math.min(4, Math.max(1, value / factor))); return; }
    const controls = controlsRef.current;
    if (!controls) return;
    const direction = controls.object.position.clone().sub(controls.target).multiplyScalar(factor);
    direction.clampLength(controls.minDistance, controls.maxDistance);
    controls.object.position.copy(controls.target).add(direction); controls.update();
  };
  const rotate = () => { const controls = controlsRef.current; if (controls) { controls.setAzimuthalAngle(controls.getAzimuthalAngle() + Math.PI / 6); controls.update(); } };

  // 인접 태그가 겹치면 같은 마커 주변에서 위아래로 엇갈리게 배치합니다.
  const plotWidth = Math.max(1, plotBounds.width - 2);
  const tagBoxes: { x: number; y: number }[] = [];
  const flatDefects = defects.filter((defect) => percentage(defect.position) >= 0 && percentage(defect.position) <= 100).map((defect) => {
    const x = percentage(defect.position) / 100 * plotWidth;
    const y = (defect.clock % 12) / 12 * 250;
    const tagWidth = Math.min(170, Math.max(120, plotWidth));
    const tagX = Math.max(0, Math.min(plotWidth - tagWidth, x + (x > plotWidth * 0.67 ? -tagWidth - 14 : 14)));
    const candidates = [-26, 20, -70, 62].map((offset) => Math.max(4, Math.min(188, y + offset)));
    const tagY = candidates.find((top) => !tagBoxes.some((box) => Math.abs(tagX - box.x) < tagWidth + 6 && Math.abs(top - box.y) < 62)) ?? candidates[0];
    tagBoxes.push({ x: tagX, y: tagY });
    return { defect, x, y, tagX, tagY };
  });

  return <div className={`three-viewer${mode === '2d' ? ' is-2d' : ''}`} ref={rootRef}>
    <div className={`viewer-scene${mode === '2d' ? ' is-hidden' : ''}`}><Canvas frameloop={mode === '3d' ? 'always' : 'never'} camera={{ position: [1.5, 6.5, 16.25], fov: 42 }} dpr={[1, 1.75]}>
      <color attach="background" args={['#121619']} /><fog attach="fog" args={['#121619', 18, 42]} />
      <ambientLight intensity={0.9} /><directionalLight position={[7, 10, 8]} intensity={1.4} />
      <pointLight position={[-5, 3, 0]} color="#6ab6d8" intensity={18} distance={18} />
      <Pipe length={pipeLength} rangeStartM={rangeStartM} rangeEndM={rangeEndM} labelPortal={labelPortalRef} />
      {defects.map((defect) => <DefectMarker key={defect.id} defect={defect} selected={defect.id === selectedDefectId}
        dimmed={!!selectedDefectId && defect.id !== selectedDefectId} hovered={defect.id === hoveredDefectId}
        onSelect={() => onSelectDefect(defect.id)} onCloseLabel={() => onSelectDefect(null)}
        onHover={(value) => setHoveredDefectId(value ? defect.id : null)} midpoint={midpoint} length={pipeLength} labelPortal={labelPortalRef} />)}
      {robotPositionM != null && <RobotMarker positionM={robotPositionM} midpoint={midpoint} />}
      <CameraSetup controlsRef={controlsRef} length={pipeLength} />
      <OrbitControls ref={controlsRef} minDistance={3.5} maxDistance={Math.max(24, pipeLength * 2.5)} enableDamping dampingFactor={0.08} />
    </Canvas><div className="viewer-scene-labels" ref={labelPortalRef} /></div>
    {mode === '2d' && <>
      <div className="viewer-2d-caption"><strong>단면 펼침도</strong><span>관 내부를 펼친 그림 · 가로 = 거리, 세로 = 둘레 방향</span></div>
      <div className="viewer-flat-strip" style={{ left: plotBounds.left, width: plotBounds.width || 'calc(100% - 96px)' }}>
        <div className="viewer-clock-axis">{[12, 3, 6, 9, 12].map((clock, index) => <span key={index} style={{ top: `${index * 25}%` }}>{clock}시</span>)}</div>
        <div className="viewer-flat-plot" aria-label="거리와 시계 방향으로 펼친 결함 위치" onPointerDown={(event) => {
          if (flatZoom === 1 || (event.target as HTMLElement).closest('button')) return;
          dragRef.current = { x: event.clientX, center: Math.max(visibleFraction / 2, Math.min(1 - visibleFraction / 2, flatCenter)) }; event.currentTarget.setPointerCapture(event.pointerId);
        }} onPointerMove={(event) => { if (dragRef.current) setFlatCenter(Math.min(1 - visibleFraction / 2, Math.max(visibleFraction / 2, dragRef.current.center - (event.clientX - dragRef.current.x) / plotWidth / flatZoom))); }}
          onPointerUp={() => { dragRef.current = null; }} onPointerCancel={() => { dragRef.current = null; }}>
          {[0, 25, 50, 75, 100].map((top) => <i className="viewer-flat-grid-line" key={top} style={{ top: `${top}%` }} />)}
          {distanceTicks.filter((tick) => percentage(tick) >= 0 && percentage(tick) <= 100).map((tick) => <i className="viewer-flat-grid-column" key={tick} style={{ left: `${percentage(tick)}%` }} />)}
          {flatDefects.map(({ defect, x, y, tagX, tagY }) => <React.Fragment key={defect.id}>
            <button className={`distance-marker viewer-flat-marker ${defect.level}${defect.id === selectedDefectId ? ' is-selected' : selectedDefectId ? ' is-muted' : ''}`} style={{ left: x, top: y, '--marker-color': defect.color } as React.CSSProperties}
              title={`${defect.label} · 위치 ${defect.position.toFixed(2)} m · ${defect.clock}시 방향`} aria-label={`${defect.label}, ${defect.position.toFixed(2)}미터, ${defect.clock}시 방향 선택`} aria-pressed={defect.id === selectedDefectId} onClick={() => onSelectDefect(defect.id)} />
            <button type="button" className={`three-defect-tooltip viewer-flat-tag${defect.id === selectedDefectId ? ' is-selected' : selectedDefectId ? ' is-muted' : ''}`} style={{ left: tagX, top: tagY, borderColor: defect.color }} onClick={() => onSelectDefect(defect.id)}>
              <strong style={{ color: defect.color }}>{defect.label}</strong><span>위치 {defect.position.toFixed(2)} m</span>
            </button>
          </React.Fragment>)}
        </div>
        <div className="viewer-flat-distance-axis">{distanceTicks.filter((tick) => percentage(tick) >= 0 && percentage(tick) <= 100).map((tick) => <span key={tick} style={{ left: `${percentage(tick)}%` }}>{Number(tick.toFixed(1))}{tick === rangeEndM ? 'm' : ''}</span>)}</div>
      </div>
    </>}
    <div className="viewer-control-toolbar">
      <div className="viewer-mode-toggle" role="group" aria-label="뷰어 모드">
        <button className={mode === '3d' ? 'is-active' : ''} type="button" aria-pressed={mode === '3d'} onClick={() => setMode('3d')}>3D</button>
        <button className={mode === '2d' ? 'is-active' : ''} type="button" aria-pressed={mode === '2d'} onClick={() => setMode('2d')}>2D</button>
      </div>
      <div className="viewer-camera-tools" role="group" aria-label="뷰어 조작">
        {mode === '3d' && <button type="button" title="회전" aria-label="회전" onClick={rotate}>↻</button>}
        <button type="button" title={mode === '2d' ? '거리 방향 확대' : '확대'} aria-label="확대" onClick={() => zoom(0.82)}>＋</button>
        <button type="button" title={mode === '2d' ? '거리 방향 축소' : '축소'} aria-label="축소" onClick={() => zoom(1.22)}>−</button>
        <button type="button" title="시점 초기화" aria-label="시점 초기화" onClick={resetView}>⌂</button>
      </div>
    </div>
    {pointCloudLoading ? <div className="point-cloud-loading" aria-live="polite"><div className="point-cloud-skeleton"><span /><span /><span /></div><span>점군 데이터를 불러오는 중</span></div>
      : defects.length === 0 ? <div className="point-cloud-empty">표시할 결함이 없습니다</div> : null}
    <div className="viewer-overlay-bottom">
      <div className="viewer-legend" aria-label="결함 종류 범례"><span><i className="high" />균열</span><span><i className="medium" />누수</span><span><i className="low" />표면 손상</span></div>
      <div className="distance-scale">
        {mode === '2d' && flatZoom > 1 && <div className="distance-window-overview" title={`전체 구간 중 현재 보이는 범위: ${(rangeStartM + visibleStart * pipeLength).toFixed(2)} ~ ${(rangeStartM + (visibleStart + visibleFraction) * pipeLength).toFixed(2)} m`}><i style={{ left: `${visibleStart * 100}%`, width: `${visibleFraction * 100}%` }} /></div>}
        <div className="distance-scale-track" ref={trackRef}>
          {distanceTicks.filter((tick) => percentage(tick) >= 0 && percentage(tick) <= 100).map((tick) => <i className="distance-scale-tick" key={tick} style={{ left: `${percentage(tick)}%` }}><span>{tick.toFixed(1)}</span></i>)}
          {selectedDefect && percentage(selectedDefect.position) >= 0 && percentage(selectedDefect.position) <= 100 && <i className="distance-selection-handle" style={{ left: `${percentage(selectedDefect.position)}%` }} />}
          {defects.filter((defect) => percentage(defect.position) >= 0 && percentage(defect.position) <= 100).map((defect) => <button className={`distance-marker ${defect.level}${defect.id === selectedDefectId ? ' is-selected' : ''}`} key={defect.id} type="button" style={{ left: `${percentage(defect.position)}%`, '--marker-color': defect.color } as React.CSSProperties}
            title={`${defect.label} · 위치 ${defect.position.toFixed(2)} m · ${defect.clock}시 방향`} aria-label={`${defect.label}, 위치 ${defect.position.toFixed(2)}미터 선택`} aria-pressed={defect.id === selectedDefectId} onClick={() => onSelectDefect(defect.id)} />)}
        </div>
        <div className="distance-scale-labels"><span>{(rangeStartM + (mode === '2d' ? visibleStart : 0) * pipeLength).toFixed(1)} m</span><span>{(mode === '2d' ? rangeStartM + (visibleStart + visibleFraction) * pipeLength : rangeEndM).toFixed(1)} m</span></div>
      </div>
    </div>
  </div>;
}
