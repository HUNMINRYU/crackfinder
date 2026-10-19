import React, { useState } from 'react';
import { DetectionEvent, Decision } from './DetectionLogPanel';

interface PhotoModalProps {
  event: DetectionEvent | null;
  onClose: () => void;
  onReview: (eventId: string, decision: Decision, note: string) => Promise<void>;
}

export default function PhotoModal({ event, onClose, onReview }: PhotoModalProps) {
  if (!event) return null;

  const [note, setNote] = useState(event.review.note || '');
  const [saving, setSaving] = useState(false);

  const handleReview = async (decision: Decision) => {
    setSaving(true);
    await onReview(event.event_id, decision, note);
    setSaving(false);
    onClose();
  };

  return (
    <div style={{
      position: 'fixed', top: 0, left: 0, right: 0, bottom: 0,
      backgroundColor: 'rgba(23, 23, 23, 0.75)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 1000
    }}>
      <div className="panel-border" style={{ width: '90%', maxWidth: '680px', background: '#FFFFFF', padding: '24px' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '20px', paddingBottom: '12px', borderBottom: '1px solid #D8D8D4' }}>
          <h2 style={{ fontSize: '15px', fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.03em' }}>
            FRAME #{event.frame_id} INSPECTION DETAIL
          </h2>
          <button onClick={onClose} style={{ border: 'none', background: 'none', fontSize: '18px', cursor: 'pointer', color: '#171717' }}>✕</button>
        </div>

        {/* 원본 사진 오버레이 및 카메라 피드 뷰포트 */}
        <div style={{
          width: '100%', height: '300px', backgroundColor: '#0D0D0D', border: '1px solid #171717',
          display: 'flex', alignItems: 'center', justifyContent: 'center', color: '#777777', fontSize: '13px', position: 'relative'
        }}>
          <span>[ CAMERA FEED / JPEG FRAME SNAPSHOT ]</span>
          {event.detections.length === 0 && (
            <div style={{ position: 'absolute', bottom: 12, left: 12, background: '#171717', border: '1px solid #D8D8D4', padding: '4px 8px', color: '#FFFFFF', fontSize: '11px', textTransform: 'uppercase' }}>
              STATUS: NO ANOMALY DETECTED
            </div>
          )}
        </div>

        {/* AI 탐지 정보 */}
        <div style={{ margin: '20px 0' }}>
          <h4 style={{ fontSize: '11px', fontWeight: 700, color: '#777777', textTransform: 'uppercase', letterSpacing: '0.05em', marginBottom: '8px' }}>
            AI DETECTION RESULTS
          </h4>
          {event.detections.length > 0 ? (
            event.detections.map((d, i) => (
              <div key={i} style={{ display: 'flex', justifyContent: 'space-between', padding: '10px 12px', border: '1px solid #D8D8D4', background: '#F5F5F3', marginBottom: '6px', fontSize: '13px' }}>
                <span>CLASS: <strong style={{ color: '#171717' }}>{d.class_id}</strong></span>
                <span>CONFIDENCE: <strong style={{ color: d.score >= 0.8 ? '#D9383A' : '#171717' }}>{(d.score * 100).toFixed(1)}%</strong></span>
              </div>
            ))
          ) : (
            <p style={{ fontSize: '13px', color: '#777777', fontStyle: 'italic' }}>No defects detected in this frame.</p>
          )}
        </div>

        {/* 메모 및 판정 처리 */}
        <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
          <label style={{ fontSize: '11px', fontWeight: 700, color: '#777777', textTransform: 'uppercase' }}>OPERATOR NOTES</label>
          <input
            type="text"
            placeholder="Enter review memo or notes..."
            value={note}
            onChange={(e) => setNote(e.target.value)}
            disabled={saving}
          />
          <div style={{ display: 'flex', gap: '8px', marginTop: '8px' }}>
            <button className="btn-primary" onClick={() => handleReview('confirmed')} disabled={saving} style={{ flex: 1 }}>
              CONFIRM DEFECT
            </button>
            <button className="btn-secondary" onClick={() => handleReview('rejected')} disabled={saving} style={{ flex: 1, color: '#D9383A', borderColor: '#D9383A' }}>
              REJECT (FALSE POSITIVE)
            </button>
            <button className="btn-secondary" onClick={() => handleReview('pending')} disabled={saving} style={{ flex: 1 }}>
              SET PENDING
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}