/** 목업 검사 세션과 상세 주소 복원을 관리합니다. */
import { INITIAL_INSPECTIONS, type Inspection } from '../mockData';

export const DELETED_INSPECTIONS_STORAGE_KEY = 'crackfinder-deleted-inspections';

// 삭제한 기본 목업 검사는 현재 탭 세션에서 다시 나타나지 않도록 ID만 보관합니다.
export function getDeletedInspectionIds(): string[] {
  try {
    const saved = JSON.parse(sessionStorage.getItem(DELETED_INSPECTIONS_STORAGE_KEY) || '[]');
    return Array.isArray(saved) ? saved.filter((id): id is string => typeof id === 'string') : [];
  } catch {
    return [];
  }
}

// 새 검사만 현재 브라우저 탭 세션에 보관해 상세 주소 새로고침도 같은 목업을 복원합니다.
export function getInitialInspections(): Inspection[] {
  try {
    const saved = JSON.parse(sessionStorage.getItem('crackfinder-created-inspections') || '[]') as Inspection[];
    const created = Array.isArray(saved) ? saved.filter((inspection) => inspection && typeof inspection.id === 'string' && typeof inspection.name === 'string') : [];
    const deleted = new Set(getDeletedInspectionIds());
    return [...created, ...INITIAL_INSPECTIONS.filter((inspection) => !deleted.has(inspection.id))];
  } catch {
    return INITIAL_INSPECTIONS;
  }
}

// 공유하거나 새로고침해도 초기 목업 검사 상세 주소를 복원할 수 있게 URL을 사용합니다.
export function getInspectionRoute(availableInspections: Inspection[] = INITIAL_INSPECTIONS) {
  const inspectionId = new URLSearchParams(window.location.search).get('inspection');
  const isKnownInspection = availableInspections.some((inspection) => inspection.id === inspectionId);
  return isKnownInspection && inspectionId
    ? { inspectionId, isInspectionListOpen: false }
    : { inspectionId: INITIAL_INSPECTIONS[0].id, isInspectionListOpen: true };
}

export function updateInspectionUrl(inspectionId: string | null) {
  const url = new URL(window.location.href);
  if (inspectionId) url.searchParams.set('inspection', inspectionId);
  else url.searchParams.delete('inspection');
  window.history.pushState({}, '', `${url.pathname}${url.search}${url.hash}`);
}



