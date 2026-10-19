import React from 'react';
import { DetectionEvent, Decision } from './DetectionLogPanel';

interface PhotoModalProps {
  event: DetectionEvent | null;
  onClose: () => void;
  onReview: (eventId: string, decision: Decision, note: string) => Promise<void>;
}

export default function PhotoModal({ event, onClose, onReview }: PhotoModalProps) {
  if (!event) return null;

  const [note, setNote] = React.useState(event.review.note || '');
  const [saving, setSaving] = React.useState(false);

  const handleReview = async (decision: Decision) => {
    setSaving(true);
    await onReview(event.event_id, decision, note);
    setSaving(false);
    onClose();
  };

  return (
    <div style={{
      position: 'fixed', top: 0, left: 0, right: 0, bottom: 0,
      backgroundColor: 'rgba(0,0,0,0.6)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 1000
    }}>
      <div className="card" style={{ width: '90%', maxWidth: '720px', maxHeight: '90vh', overflowY: 'auto' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '16px' }}>
          <h2>프레임 #{event.frame_id} 상세 검토</h2>
          <button onClick={onClose} style={{ border: 'none', background: 'none', fontSize: '20px', cursor: 'pointer' }}>✕</button>
        </div>

        {/* 사진 및 분석 오버레이 영역 */}
        <div style={{
          width: '100%', height: '320px', backgroundColor: '#191f28', borderRadius: '12px',
          display: 'flex', alignItems: 'center', justifyContent: 'center', color: '#8b95a1', position: 'relative'
        }}>
          <span>원본 사진 이미지 데이터 수신 대기 중 (JPEG)</span>
          {event.detections.length === 0 && (
            <div style={{ position: 'absolute', bottom: 12, left: 12, background: 'rgba(0,0,0,0.7)', padding: '4px 8px', borderRadius: '4px', color: '#fff', fontSize: '12px' }}>
              분석 상태: 미분석 또는 특이사항 없음
            </div>
          )}
        </div>

        {/* AI 탐지 결과 정보 */}
        <div style={{ margin: '16px 0' }}>
          <h4 style={{ fontSize: '14px', color: '#8b95a1', marginBottom: '8px' }}>AI 탐지 항목</h4>
          {event.detections.length > 0 ? (
            event.detections.map((d, i) => (
              <div key={i} style={{ display: 'flex', justifyContent: 'space-between', padding: '8px 12px', background: '#f2f4f6', borderRadius: '8px', marginBottom: '4px' }}>
                <span>클래스: <strong>{d.class_id}</strong></span>
                <span>신뢰도: <strong>{(d.score * 100).toFixed(1)}%</strong></span>
              </div>
            ))
          ) : (
            <p style={{ fontSize: '14px', color: '#b0b8c1' }}>탐지된 결함이 없습니다.</p>
          )}
        </div>

        {/* 작업자 메모 및 판정 입력 */}
        <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
          <label style={{ fontSize: '14px', fontWeight: 600 }}>판정 메모</label>
          <input
            type="text"
            placeholder="현장 특이사항 및 판단 근거 작성"
            value={note}
            onChange={(e) => setNote(e.target.value)}
            disabled={saving}
          />
          <div style={{ display: 'flex', gap: '8px', marginTop: '8px' }}>
            <button className="btn-primary" onClick={() => handleReview('confirmed')} disabled={saving} style={{ flex: 1 }}>
              결함 확인
            </button>
            <button className="btn-sm" onClick={() => handleReview('rejected')} disabled={saving} style={{ flex: 1, background: '#fef3f2', color: '#f04438', border: 'none' }}>
              오탐 기각
            </button>
            <button className="btn-sm" onClick={() => handleReview('pending')} disabled={saving} style={{ flex: 1 }}>
              대기로 변경
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}