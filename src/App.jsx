/** 목업 로봇 이동과 패널 크기 조절을 확인하는 초기 프론트엔드 프로토타입입니다. */
import { useState, useEffect } from 'react';
import Dashboard from './components/Dashboard';
import ThreeViewer from './components/ThreeViewer';

function App() {
  const [robotZ, setRobotZ] = useState(-5);
  const [leftWidth, setLeftWidth] = useState(40);
  const [isDragging, setIsDragging] = useState(false);

  // 로봇 더미 데이터 이동
  useEffect(() => {
    const interval = setInterval(() => {
      setRobotZ((prev) => (prev >= 5 ? -5 : prev + 0.1));
    }, 100);
    return () => clearInterval(interval);
  }, []);

  // 마우스 드래그 화면 너비 조절
  useEffect(() => {
    const handleMouseMove = (e) => {
      if (!isDragging) return;
      const newWidth = (e.clientX / window.innerWidth) * 100;
      if (newWidth > 20 && newWidth < 80) setLeftWidth(newWidth);
    };
    const handleMouseUp = () => setIsDragging(false);

    if (isDragging) {
      window.addEventListener('mousemove', handleMouseMove);
      window.addEventListener('mouseup', handleMouseUp);
    }
    return () => {
      window.removeEventListener('mousemove', handleMouseMove);
      window.removeEventListener('mouseup', handleMouseUp);
    };
  }, [isDragging]);

  const displayDistance = (robotZ + 5).toFixed(1);

  return (
    <div style={{ display: 'flex', width: '100vw', height: '100vh', backgroundColor: '#1a1a1a', color: 'white', userSelect: isDragging ? 'none' : 'auto' }}>
      
      {/* 1. 좌측 컴포넌트 불러오기 (데이터 넘겨주기) */}
      <div style={{ width: `${leftWidth}%` }}>
        <Dashboard displayDistance={displayDistance} />
      </div>

      {/* 2. 크기 조절 선 */}
      <div 
        onMouseDown={() => setIsDragging(true)}
        style={{
          width: '8px',
          cursor: 'col-resize',
          backgroundColor: isDragging ? '#4ade80' : '#333',
          transition: 'background-color 0.2s',
          zIndex: 50
        }}
      />

      {/* 3. 우측 컴포넌트 불러오기 (데이터 넘겨주기) */}
      <div style={{ width: `${100 - leftWidth}%` }}>
        <ThreeViewer robotZ={robotZ} />
      </div>

    </div>
  );
}

export default App;
