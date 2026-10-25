/** 연결 상태를 표시하는 공통 대시보드 헤더입니다. */
import React from 'react';

interface HeaderProps {
  connection: 'checking' | 'online' | 'offline';
}

export default function Header({ connection }: HeaderProps) {
  return (
    <header className="header">
      <div className="brand-section">
        <h1>CrackFinder.</h1>
      </div>

      <div className="header-right">
        <div className="telemetry-group">
          <div className="telemetry-item">
            <span>배터리</span> <b>88%</b>
          </div>
          <div className="telemetry-item">
            <span>속도</span> <b>0.2 m/s</b>
          </div>
          <div className="telemetry-item">
            <span>무선</span> <b>Good</b>
          </div>
        </div>

        <div className="status-badge">
          <span className="status-dot" />
          {connection === 'online' ? '시스템 정상' : connection === 'checking' ? '연결 확인 중' : '연결 끊김'}
        </div>
      </div>
    </header>
  );
}
