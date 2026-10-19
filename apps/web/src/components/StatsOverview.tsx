import React from 'react';

interface StatsProps {
  total: number;
  pending: number;
  locationReceivedCount: number;
}

export default function StatsOverview({ total, pending, locationReceivedCount }: StatsProps) {
  return (
    <div className="stats-grid">
      <div className="card stat-card">
        <p>전체 수신 이벤트</p>
        <h3>{total}건</h3>
      </div>
      <div className="card stat-card">
        <p>검토 대기중</p>
        <h3 style={{ color: '#0064ff' }}>{pending}건</h3>
      </div>
      <div className="card stat-card">
        <p>검토 완료</p>
        <h3>{total - pending}건</h3>
      </div>
      <div className="card stat-card">
        <p>실시간 위치 수신</p>
        <h3>{locationReceivedCount}건</h3>
      </div>
    </div>
  );
}