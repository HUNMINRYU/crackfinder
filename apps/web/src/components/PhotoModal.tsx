/** 선택된 탐지 이벤트의 메모와 판정을 관리하는 검토 대화상자입니다. */
import React, { useState } from 'react';
import { DetectionEvent, Decision } from './DetectionLogPanel';
import AnnotatedPhoto from './AnnotatedPhoto';

interface PhotoModalProps {
  event: DetectionEvent | null;
  onClose: () => void;
  onReview: (eventId: string, decision: Decision, note: string) => Promise<void>;
}

interface PhotoModalContentProps extends Omit<PhotoModalProps, 'event'> {
  event: DetectionEvent;
}

export default function PhotoModal({ event, ...props }: PhotoModalProps) {
  // 다른 이벤트를 열면 해당 이벤트의 메모를 기준으로 입력 상태를 초기화합니다.
  if (!event) return null;

  return <PhotoModalContent key={event.event_id} event={event} {...props} />;
}

function PhotoModalContent({ event, onClose, onReview }: PhotoModalContentProps) {
  const [note, setNote] = useState(event.review.note || '');
  const [saving, setSaving] = useState(false);

  // 판정 저장이 끝난 뒤 대화상자를 닫고, 성공 여부와 관계없이 저장 상태를 해제합니다.
  const handleReview = async (decision: Decision) => {
    setSaving(true);
    try {
      await onReview(event.event_id, decision, note);
      onClose();
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="review-modal-backdrop">
      <section className="review-modal" role="dialog" aria-modal="true" aria-labelledby="review-modal-title">
        <header className="review-modal-header">
          <h2 id="review-modal-title">프레임 #{event.frame_id} 상세 검토</h2>
          <button className="review-modal-close" type="button" onClick={onClose} aria-label="닫기">✕</button>
        </header>

        <div className="review-frame-preview">
          {/* 실제 촬영 사진이 연결된 이벤트만 원본과 결함 박스를 보여 주고, 모의 이벤트는 자리표시를 유지합니다. */}
          {event.photo_url
            ? <AnnotatedPhoto src={event.photo_url} alt={`프레임 #${event.frame_id} 원본 사진`} boxes={event.detections} />
            : <span>[ 카메라 캡처 원본 이미지 ]</span>}
          {event.detections.length === 0 && (
            <div className="review-empty-status">탐지된 이상 항목 없음</div>
          )}
        </div>

        <section className="review-section" aria-labelledby="detection-results-title">
          <h3 id="detection-results-title">AI 탐지 결과</h3>
          {event.detections.length > 0 ? (
            <div className="review-detection-list">
              {event.detections.map((detection, index) => (
                <div className="review-detection-row" key={`${detection.class_id}-${index}`}>
                  <span><span className="review-field-label">탐지 유형</span><strong>{localizeDetectionName(detection.class_id)}</strong></span>
                  <span><span className="review-field-label">신뢰도</span><strong className={detection.score >= 0.8 ? 'review-confidence-high' : ''}>{(detection.score * 100).toFixed(1)}%</strong></span>
                </div>
              ))}
            </div>
          ) : (
            <p className="review-no-detections">이 프레임에서 탐지된 결함이 없습니다.</p>
          )}
        </section>

        <div className="review-memo-field">
          <label htmlFor="review-note">작업자 메모</label>
          <input
            id="review-note"
            type="text"
            placeholder="검토 내용이나 특이사항을 입력하세요"
            value={note}
            onChange={(event) => setNote(event.target.value)}
            disabled={saving}
          />
        </div>

        <div className="review-action-row">
          <button className="review-action-button review-confirm-button" type="button" onClick={() => void handleReview('confirmed')} disabled={saving}>
            {saving ? '저장 중...' : '결함 확인 (승인)'}
          </button>
          <button className="review-action-button review-reject-button" type="button" onClick={() => void handleReview('rejected')} disabled={saving}>
            오탐지 (기각)
          </button>
          <button className="review-action-button review-pending-button" type="button" onClick={() => void handleReview('pending')} disabled={saving}>
            검토 보류
          </button>
        </div>
      </section>
    </div>
  );
}

function localizeDetectionName(classId: string) {
  const translations: Record<string, string> = {
    Crack: '균열',
    Leakage: '누수',
    '균열(Crack)': '균열',
    '누수(Leakage)': '누수',
    'Surface Damage': '표면 손상',
  };

  return translations[classId] ?? classId;
}
