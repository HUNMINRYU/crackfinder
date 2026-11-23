/** 탐지 항목을 선택하고 검토 대화상자를 여는 이벤트 로그 패널입니다. */
import React, { useState } from 'react';
import PhotoModal from './PhotoModal';

export type Decision = 'pending' | 'confirmed' | 'rejected' | 'repair_needed' | 'repair_done';

export type DetectionEvent = {
  event_id: string;
  frame_id: number;
  captured_at: string;
  source_mode: 'mock' | 'replay' | 'live';
  model_version: string;
  // bbox는 사진 기준 0~1 비율의 [x, y, 너비, 높이]이며, 박스 없는 모의 데이터는 비어 있습니다.
  detections: { class_id: string; score: number; bbox?: [number, number, number, number] | null }[];
  observed_position_m: number | null;
  // 관 내부 둘레 위치를 1~12시 방향으로 표현합니다.
  clock: number;
  review: { decision: Decision; note: string };
  review_status?: '미검토' | '확인됨' | '오탐' | '보수 필요' | '보수 완료';
  size?: { length_mm: number; width_mm: number };
  // 결함을 찾은 원본 사진 주소입니다. 실제 촬영 사진을 분석한 결과에만 있습니다.
  photo_url?: string;
};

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
  // 선택한 카드의 이벤트 정보를 검토 대화상자에 표시합니다.
  const [selectedEventForModal, setSelectedEventForModal] = useState<DetectionEvent | null>(null);

  if (connection === 'offline') {
    return (
      <div className="panel-border" style={{ padding: '24px', textAlign: 'center', background: '#FDF2F2', borderColor: '#D9383A' }}>
        <h3 style={{ color: '#D9383A', fontSize: '13px' }}>서버 연결 끊김</h3>
      </div>
    );
  }

  return (
    <div className="panel-border">
      <div className="panel-header">
        <h2>DETECTION REVIEW LOG ({events.length})</h2>
      </div>

      {events.length === 0 ? (
        <div style={{ padding: '32px', textAlign: 'center', color: '#777777', fontSize: '13px' }}>
          저장된 탐지 항목이 없습니다.
        </div>
      ) : (
        <div className="event-card-list-horizontal">
          {events.map((event) => (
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
    </div>
  );
}

function EventCard({ event, isSelected }: { event: DetectionEvent; isSelected: boolean }) {
  // 카드에는 프레임 요약을 표시하고 상세 판정은 PhotoModal에서 처리합니다.
  return (
    <div className={`event-item-card ${isSelected ? 'active-selected' : ''}`}>
      <div className="event-item-header">
        <strong style={{ fontSize: '13px' }}>FRAME #{event.frame_id}</strong>
        <span className={`badge ${event.review.decision}`}>
          {event.review.decision}
        </span>
      </div>

      <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '11px', color: '#777777' }}>
        <span>POS: {event.observed_position_m != null ? `${event.observed_position_m.toFixed(2)}m` : 'N/A'}</span>
        <span>MODE: {event.source_mode.toUpperCase()}</span>
      </div>

      <div style={{ minHeight: '32px' }}>
        {event.detections.length > 0 ? (
          event.detections.map((d, i) => (
            <div key={i} style={{ fontSize: '12px', fontWeight: 700, color: '#D9383A' }}>
              {d.class_id} ({(d.score * 100).toFixed(1)}%)
            </div>
          ))
        ) : (
          <span style={{ fontSize: '11px', color: '#999999', fontStyle: 'italic' }}>NO ANOMALIES</span>
        )}
      </div>

      {event.review.note && (
        <p style={{ fontSize: '11px', color: '#171717', background: '#F5F5F3', border: '1px solid #E2E2DE', padding: '6px', borderRadius: '2px' }}>
          MEMO: {event.review.note}
        </p>
      )}
    </div>
  );
}
