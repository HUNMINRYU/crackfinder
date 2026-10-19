import React from 'react';

interface HeaderProps {
  connection: 'checking' | 'online' | 'offline';
}

export default function Header({ connection }: HeaderProps) {
  return (
    <header className="header">
      <div className="brand">
        <h1>CrackFinder<span>.</span></h1>
      </div>

      <div className="header-right">
        {/* 실시간 로봇 상태 인디케이터 */}
        <div className="telemetry-group">
          <div className="telemetry-item">
            <span>🔋</span> 배터리 <b>88%</b>
          </div>
          <div className="telemetry-item">
            <span>⚡</span> 속도 <b>0.2 m/s</b>
          </div>
          <div className="telemetry-item">
            <span>📶</span> 무선 <b>Good</b>
          </div>
        </div>

        <div className={`status-badge ${connection}`}>
          <span className="status-dot" />
          {connection === 'online' ? '시스템 정상' : connection === 'checking' ? '연결 확인 중' : '연결 끊김'}
        </div>
      </div>
    </header>
  );
}