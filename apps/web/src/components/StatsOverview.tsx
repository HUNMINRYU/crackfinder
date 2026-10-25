/** 부모 컴포넌트가 전달한 이벤트 수를 요약해 표시하는 통계 그리드입니다. */
import React from 'react';

interface StatsProps {
  total: number;
  pending: number;
  locationReceivedCount: number;
}

export default function StatsOverview({ total, pending, locationReceivedCount }: StatsProps) {
  return (
    <div className="stats-2x2-grid">
      <div className="stat-cell">
        <p>TOTAL EVENTS</p>
        <h3>{total}</h3>
      </div>
      <div className="stat-cell">
        <p>PENDING REVIEW</p>
        <h3>{pending}</h3>
      </div>
      <div className="stat-cell">
        <p>REVIEWED</p>
        <h3>{total - pending}</h3>
      </div>
      <div className="stat-cell">
        <p>POSITION TRACKED</p>
        <h3>{locationReceivedCount}</h3>
      </div>
    </div>
  );
}
