/** 검사 상세 주소(?inspection=검사ID)를 읽고 바꿔 새로고침·뒤로 가기에도 같은 검사를 엽니다. */

export function getInspectionIdFromUrl(): string | null {
  return new URLSearchParams(window.location.search).get('inspection');
}

export function updateInspectionUrl(inspectionId: string | null) {
  const url = new URL(window.location.href);
  if (inspectionId) url.searchParams.set('inspection', inspectionId);
  else url.searchParams.delete('inspection');
  window.history.pushState({}, '', `${url.pathname}${url.search}${url.hash}`);
}
