import React, { useState } from 'react';
import PhotoModal from './PhotoModal';

export type Decision = 'pending' | 'confirmed' | 'rejected';

export type DetectionEvent = {
  event_id: string;
  frame_id: number;
  captured_at: string;
  source_mode: 'mock' | 'replay' | 'live';
  model_version: string;
  detections: { class_id: string; score: number }[];
  observed_position_m: number | null;
  review: { decision: Decision; note: string };
};

type FilterType = 'all' | 'pending' | 'confirmed' | 'high_risk';

interface Props {
  events: DetectionEvent[];
  connection: 'checking' | 'online' | 'offline';
  activeEventId: string | null;
  onSelectEvent: (event: DetectionEvent) => void;
  onReview: (eventId: string, decision: Decision, note: string) => Promise<void>;
}

export default function DetectionLogPanel({
  events,
  connection,
  activeEventId,
  onSelectEvent,
  onReview,
}: Props) {
  const [filter, setFilter] = useState<FilterType>('all');
  const [selectedEventForModal, setSelectedEventForModal] = useState<DetectionEvent | null>(null);

  // 세그먼트 필터링 로직
  const filteredEvents = events.filter((evt) => {
    if (filter === 'pending') return evt.review.decision === 'pending';
    if (filter === 'confirmed') return evt.review.decision === 'confirmed';
    if (filter === 'high_risk') return evt.detections.some((d) => d.score >= 0.8);
    return true;
  });

  if (connection === 'offline') {
    return (
      <section className="events-section">
        <div className="card" style={{ padding: '32px', textAlign: 'center', background: '#fef3f2', border: '1px solid #fda29b' }}>
          <h3 style={{ color: '#f04438', marginBottom: '8px' }}>백엔드 서버 연결 끊김</h3>
          <p style={{ color: '#b42318', fontSize: '14px' }}>서버가 응답하지 않아 최신 데이터를 불러올 수 없습니다.</p>
        </div>
      </section>
    );
  }

  return (
    <section className="events-section">
      <div className="events-section-header">
        <div>
          <h2>실시간 탐지 검토 목록 ({filteredEvents.length})</h2>
        </div>

        {/* Toss Style Segmented Control */}
        <div className="segmented-control">
          <button className={`segment-btn ${filter === 'all' ? 'active' : ''}`} onClick={() => setFilter('all')}>
            전체
          </button>
          <button className={`segment-btn ${filter === 'pending' ? 'active' : ''}`} onClick={() => setFilter('pending')}>
            검토 대기
          </button>
          <button className={`segment-btn ${filter === 'confirmed' ? 'active' : ''}`} onClick={() => setFilter('confirmed')}>
            확인됨
          </button>
          <button className={`segment-btn ${filter === 'high_risk' ? 'active' : ''}`} onClick={() => setFilter('high_risk')}>
            고위험 (80%↑)
          </button>
        </div>
      </div>

      {filteredEvents.length === 0 ? (
        <div className="card" style={{ padding: '48px', textAlign: 'center', color: '#8b95a1' }}>
          <h3>조건에 맞는 탐지 항목이 없습니다.</h3>
        </div>
      ) : (
        <div className="event-card-list">
          {filteredEvents.map((event) => (
            <div
              key={event.event_id}
              onClick={() => {
                onSelectEvent(event);
                setSelectedEventForModal(event);
              }}
            >
              <EventCard
                event={event}
                isSelected={event.event_id === activeEventId}
              />
            </div>
          ))}
        </div>
      )}

      <PhotoModal
        event={selectedEventForModal}
        onClose={() => setSelectedEventForModal(null)}
        onReview={onReview}
      />
    </section>
  );
}

function EventCard({ event, isSelected }: { event: DetectionEvent; isSelected: boolean }) {
  return (
    <div className={`card event-item-card ${isSelected ? 'active-selected' : ''}`}>
      <div className="event-item-header">
        <strong>프레임 #{event.frame_id}</strong>
        <span className={`badge ${event.review.decision}`}>
          {event.review.decision === 'pending' ? '대기' : event.review.decision === 'confirmed' ? '확인' : '기각'}
        </span>
      </div>

      <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '13px', color: '#8b95a1' }}>
        <span>위치: {event.observed_position_m != null ? `${event.observed_position_m.toFixed(2)}m` : '위치 미수신'}</span>
        <span>{event.source_mode.toUpperCase()}</span>
      </div>

      <div style={{ minHeight: '36px' }}>
        {event.detections.length > 0 ? (
          event.detections.map((d, i) => (
            <div key={i} style={{ fontSize: '14px', fontWeight: 600, color: d.score >= 0.8 ? '#f04438' : '#191f28' }}>
              {d.class_id} ({(d.score * 100).toFixed(1)}%)
            </div>
          ))
        ) : (
          <span style={{ fontSize: '13px', color: '#b0b8c1' }}>분석 완료 (결함 없음)</span>
        )}
      </div>

      {event.review.note && (
        <p style={{ fontSize: '12px', color: '#0064ff', background: '#e8f3ff', padding: '6px 10px', borderRadius: '6px' }}>
          메모: {event.review.note}
        </p>
      )}
    </div>
  );
}