/** 검토 상태와 결함 표시 기준을 목록·팝업·뷰어에서 함께 사용합니다. */
import type { Decision, DetectionEvent } from '../components/DetectionLogPanel';

export const REVIEW_STATUSES = ['미검토', '확인됨', '오탐', '보수 필요', '보수 완료'] as const;
export type ReviewStatus = typeof REVIEW_STATUSES[number];
export type ReviewFilter = '전체' | ReviewStatus;
export const REVIEW_TONES: Record<ReviewStatus, string> = {
  미검토: 'pending', 확인됨: 'confirmed', 오탐: 'false-positive', '보수 필요': 'repair-needed', '보수 완료': 'repair-complete',
};
// 화면의 다섯 가지 검토 상태와 백엔드 판정 값을 서로 바꿉니다. 판정과 메모는 백엔드에 저장됩니다.
export const STATUS_TO_DECISION: Record<ReviewStatus, Decision> = {
  미검토: 'pending', 확인됨: 'confirmed', 오탐: 'rejected', '보수 필요': 'repair_needed', '보수 완료': 'repair_done',
};
export const DECISION_TO_STATUS = Object.fromEntries(Object.entries(STATUS_TO_DECISION).map(([status, decision]) => [decision, status])) as Record<Decision, ReviewStatus>;

export function getReviewStatus(event: DetectionEvent): ReviewStatus {
  return event.review_status ?? DECISION_TO_STATUS[event.review.decision];
}

// 오탐도 원본 기록은 남기되 실제 결함 수와 기본 뷰어에서는 제외합니다.
export function getVisibleDefects(events: DetectionEvent[]) {
  return events.filter((event) => getReviewStatus(event) !== '오탐');
}

export function getDefectLabel(classId: string) {
  // AI 모델(AI Hub 하수관로 11종)의 클래스 코드를 한글 이름으로 보여줍니다.
  const names: Record<string, string> = {
    CR: '균열', SD: '표면 손상', BK: '파손', LP: '연결관 돌출', JF: '이음부 손상', JD: '이음부 단차', DS: '토사 퇴적', ETC: '기타 결함',
    Crack: '균열', Leakage: '누수', '균열(Crack)': '균열', '누수(Leakage)': '누수', 'Surface Damage': '표면 손상',
  };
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
