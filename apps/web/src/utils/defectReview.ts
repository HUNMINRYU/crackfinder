/** 검토 상태와 결함 표시 기준을 목록·팝업·뷰어에서 함께 사용합니다. */
import type { DetectionEvent } from '../components/DetectionLogPanel';

export const REVIEW_STATUSES = ['미검토', '확인됨', '오탐', '보수 필요', '보수 완료'] as const;
export type ReviewStatus = typeof REVIEW_STATUSES[number];
export type ReviewFilter = '전체' | ReviewStatus;
export const REVIEW_TONES: Record<ReviewStatus, string> = {
  미검토: 'pending', 확인됨: 'confirmed', 오탐: 'false-positive', '보수 필요': 'repair-needed', '보수 완료': 'repair-complete',
};
const REVIEW_STORAGE_KEY = 'crackfinder-defect-reviews';

// 목업에서도 같은 탭을 새로고침하면 판정과 메모를 이어서 확인할 수 있게 합니다.
export function restoreReviewEvents(initial: Record<string, DetectionEvent[]>): Record<string, DetectionEvent[]> {
  try {
    const saved: unknown = JSON.parse(sessionStorage.getItem(REVIEW_STORAGE_KEY) || '{}');
    if (!saved || typeof saved !== 'object') return initial;
    return Object.fromEntries(Object.entries(initial).map(([inspectionId, events]) => [inspectionId, events.map((event) => {
      const entry = (saved as Record<string, unknown>)[event.event_id];
      if (!entry || typeof entry !== 'object') return event;
      const candidate = entry as { status?: unknown; note?: unknown };
      if (!REVIEW_STATUSES.includes(candidate.status as ReviewStatus) || typeof candidate.note !== 'string') return event;
      const status = candidate.status as ReviewStatus;
      return { ...event, review_status: status, review: { decision: status === '미검토' ? 'pending' : status === '오탐' ? 'rejected' : 'confirmed', note: candidate.note } };
    })]));
  } catch { return initial; }
}

export function persistReviewEvents(eventsMap: Record<string, DetectionEvent[]>) {
  try {
    const reviews = Object.fromEntries(Object.values(eventsMap).flat().map((event) => [event.event_id, { status: getReviewStatus(event), note: event.review.note }]));
    sessionStorage.setItem(REVIEW_STORAGE_KEY, JSON.stringify(reviews));
  } catch {
    // 저장 공간이 제한된 환경에서도 열린 팝업의 검토 작업은 계속할 수 있습니다.
  }
}

export function getReviewStatus(event: DetectionEvent): ReviewStatus {
  return event.review_status ?? (event.review.decision === 'rejected' ? '오탐' : event.review.decision === 'confirmed' ? '확인됨' : '미검토');
}

// 오탐도 원본 기록은 남기되 실제 결함 수와 기본 뷰어에서는 제외합니다.
export function getVisibleDefects(events: DetectionEvent[]) {
  return events.filter((event) => getReviewStatus(event) !== '오탐');
}

export function getDefectLabel(classId: string) {
  const names: Record<string, string> = { Crack: '균열', Leakage: '누수', '균열(Crack)': '균열', '누수(Leakage)': '누수', 'Surface Damage': '표면 손상' };
  return names[classId] ?? classId;
}

export function getDefectSeverity(score: number) {
  if (score >= 0.8) return { label: '높음', level: 'high' as const, color: '#e5484d' };
  if (score >= 0.5) return { label: '보통', level: 'medium' as const, color: '#d97706' };
  return { label: '낮음', level: 'low' as const, color: '#16804a' };
}

// 모든 집계에서 오탐을 제외하고 동일한 신뢰도 구간을 사용합니다.
export function countSeverities(events: DetectionEvent[]) {
  return getVisibleDefects(events).reduce((counts, event) => {
    const level = getDefectSeverity(event.detections[0]?.score ?? 0).level;
    counts[level] += 1;
    return counts;
  }, { high: 0, medium: 0, low: 0 });
}
