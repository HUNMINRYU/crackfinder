/** 목업 기반 대시보드의 검사 선택, 필터, 검토 상태와 팝업 화면을 관리합니다. */
import { useCallback, useEffect, useState } from 'react';
import { INITIAL_INSPECTIONS, INITIAL_EVENTS, Inspection } from './mockData';
import { DetectionEvent, Decision } from './components/DetectionLogPanel';
import { exportInspectionPdf } from './utils/exportInspectionPdf';
import InspectionFormModal from './components/InspectionFormModal';
import InspectionDetail from './components/InspectionDetail';
import Dashboard from './components/Dashboard';
import { useDashboard } from './hooks/useDashboard';
import { DELETED_INSPECTIONS_STORAGE_KEY, getDeletedInspectionIds, getInitialInspections, getInspectionRoute, updateInspectionUrl } from './utils/inspectionSession';
import { restoreReviewEvents, persistReviewEvents, type ReviewStatus } from './utils/defectReview';

export default function App() {
  // 백엔드 연동 전까지 화면 상태는 프론트엔드 안에서 관리합니다.
  const [inspections, setInspections] = useState<Inspection[]>(getInitialInspections);
  const [deletedInspectionIds, setDeletedInspectionIds] = useState<string[]>(getDeletedInspectionIds);
  // 선택한 테마는 같은 브라우저의 미리보기와 다음 방문에도 유지합니다.
  const [darkMode, setDarkMode] = useState(() => {
    try { return localStorage.getItem('crackfinder-theme') === 'dark'; } catch { return false; }
  });
  useEffect(() => {
    document.documentElement.dataset.theme = darkMode ? 'dark' : 'light';
    try { localStorage.setItem('crackfinder-theme', darkMode ? 'dark' : 'light'); } catch { /* 저장이 차단돼도 현재 화면에서는 전환합니다. */ }
  }, [darkMode]);
  useEffect(() => {
    const syncTheme = (event: StorageEvent) => { if (event.key === 'crackfinder-theme') setDarkMode(event.newValue === 'dark'); };
    window.addEventListener('storage', syncTheme);
    return () => window.removeEventListener('storage', syncTheme);
  }, []);
  const themeButton = <button className="theme-toggle" type="button" aria-label={darkMode ? '라이트 모드로 전환' : '다크 모드로 전환'} title={darkMode ? '라이트 모드로 전환' : '다크 모드로 전환'} onClick={() => setDarkMode((previous) => !previous)}>
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{darkMode ? <><circle cx="12" cy="12" r="4"/><path d="M12 2v2m0 16v2M2 12h2m16 0h2M4.9 4.9l1.4 1.4m11.4 11.4 1.4 1.4M19.1 4.9l-1.4 1.4M6.3 17.7l-1.4 1.4"/></> : <path d="M20.5 14.4A8.5 8.5 0 0 1 9.6 3.5 8.5 8.5 0 1 0 20.5 14.4Z"/>}</svg>
  </button>;
  const [initialRoute] = useState(() => getInspectionRoute(inspections));
  const [selectedInspectionId, setSelectedInspectionId] = useState<string>(initialRoute.inspectionId);
  const [eventsMap, setEventsMap] = useState(() => restoreReviewEvents(INITIAL_EVENTS));
  // 기본 주소는 대시보드이며 검사 상세 주소로 직접 들어오면 해당 검사를 복원합니다.
  const [isInspectionListOpen, setIsInspectionListOpen] = useState(initialRoute.isInspectionListOpen);
  const [isInspectionFormOpen, setIsInspectionFormOpen] = useState(false);
  const [isExportingReport, setIsExportingReport] = useState(false);
  const [reportExportError, setReportExportError] = useState('');
  useEffect(() => { persistReviewEvents(eventsMap); }, [eventsMap]);

  // 새로 등록한 목업 검사만 탭 세션에 보관해 새로고침 시 상세 맥락을 잃지 않게 합니다.
  useEffect(() => {
    const created = inspections.filter((inspection) => !INITIAL_INSPECTIONS.some((initial) => initial.id === inspection.id));
    try {
      sessionStorage.setItem('crackfinder-created-inspections', JSON.stringify(created));
    } catch {
      // 세션 저장이 제한된 브라우저에서도 현재 화면 흐름은 계속 동작하게 둡니다.
    }
  }, [inspections]);

  useEffect(() => {
    try {
      sessionStorage.setItem(DELETED_INSPECTIONS_STORAGE_KEY, JSON.stringify(deletedInspectionIds));
    } catch {
      // 저장이 제한된 브라우저에서도 현재 화면의 선택·삭제 상태는 계속 유지합니다.
    }
  }, [deletedInspectionIds]);

  // 브라우저 뒤로·앞으로 이동도 주소의 검사 선택과 화면 상태에 맞춥니다.
  useEffect(() => {
    const handlePopState = () => {
      const route = getInspectionRoute(inspections);
      setSelectedInspectionId(route.inspectionId);
      setIsInspectionListOpen(route.isInspectionListOpen);
    };
    window.addEventListener('popstate', handlePopState);
    return () => window.removeEventListener('popstate', handlePopState);
  }, [inspections]);

  // 상세 패널이 같은 검사 정보를 기준으로 상태와 수치를 표시하도록 선택 항목에서 값을 계산합니다.
  const currentInspection = inspections.find(i => i.id === selectedInspectionId) || inspections[0] || INITIAL_INSPECTIONS[0];
  const currentEvents = eventsMap[selectedInspectionId] || [];

  const handleReview = async (eventId: string, decision: Decision, note: string, status?: ReviewStatus) => {
    setEventsMap((prev) => {
      const list = prev[selectedInspectionId] || [];
      const updatedList = list.map((evt) =>
        evt.event_id === eventId ? { ...evt, review: { decision, note }, review_status: status ?? evt.review_status } : evt
      );
      return { ...prev, [selectedInspectionId]: updatedList };
    });
  };

  const saveReview = async (eventId: string, status: ReviewStatus, note: string) => {
    await handleReview(eventId, status === '미검토' ? 'pending' : status === '오탐' ? 'rejected' : 'confirmed', note, status);
  };
  // 검사명과 행 끝 화살표가 같은 상세 화면 전환을 공유합니다.
  const openInspection = (inspectionId: string) => {
    updateInspectionUrl(inspectionId);
    setSelectedInspectionId(inspectionId);
    setIsInspectionListOpen(false);
  };
  const deleteInspections = (ids: string[]) => {
    const idsToDelete = new Set(ids);
    const initialIdsToDelete = inspections.filter((inspection) => idsToDelete.has(inspection.id) && INITIAL_INSPECTIONS.some((initial) => initial.id === inspection.id)).map((inspection) => inspection.id);
    setInspections((previous) => previous.filter((inspection) => !idsToDelete.has(inspection.id)));
    setEventsMap((previous) => Object.fromEntries(Object.entries(previous).filter(([id]) => !idsToDelete.has(id))));
    setDeletedInspectionIds((previous) => [...new Set([...previous, ...initialIdsToDelete])]);
  };
  const dashboard = useDashboard(inspections, eventsMap, deleteInspections);
  const handleExportReport = async () => {
    if (isExportingReport) return;
    setIsExportingReport(true); setReportExportError('');
    try { await exportInspectionPdf(currentInspection, currentEvents); }
    catch (error) { setReportExportError('PDF 저장에 실패했습니다. 다시 시도해 주세요.'); console.error(error); }
    finally { setIsExportingReport(false); }
  };

  // 상태는 사용자가 원하는 값을 직접 선택하며, 연결 상태는 관측값으로 표시합니다.
  const changeInspectionStatus = (status: Inspection['inspection_status']) => {
    setInspections((previous) => previous.map((inspection) => inspection.id === selectedInspectionId ? { ...inspection, inspection_status: status } : inspection));
  };

  const closeInspectionForm = useCallback(() => setIsInspectionFormOpen(false), []);
  const createInspection = (inspection: Inspection, saveOnly: boolean) => {
    setInspections((previous) => [inspection, ...previous]);
    setEventsMap((previous) => ({ ...previous, [inspection.id]: [] }));
    setSelectedInspectionId(inspection.id);
    setIsInspectionFormOpen(false);
    setIsInspectionListOpen(saveOnly);
    updateInspectionUrl(saveOnly ? null : inspection.id);
  };

  return (
    <div className="app-container">
      <a className="skip-link" href="#main-content">본문으로 건너뛰기</a>
      <header className="top-nav inspection-nav">
        {isInspectionListOpen ? (
          <>
            <div className="main-header-brand">
              {/* 관로 단면을 단순화한 표식을 제품명 옆에 두어 관제 화면의 정체성을 드러냅니다. */}
              <svg className="brand-pipe-mark" aria-hidden="true" viewBox="0 0 24 24" fill="none">
                <circle cx="12" cy="12" r="9" />
                <circle cx="12" cy="12" r="5.5" />
                <path d="M3.5 12h3M17.5 12h3" />
                <circle className="brand-pipe-mark-signal" cx="12" cy="12" r="1.4" />
              </svg>
              <div className="brand-logo">CrackFinder.</div>
              <span>하수관로 검사 관제</span>
            </div>
            <div className="header-actions">{themeButton}{import.meta.env.DEV && window.self === window.top && <button className="responsive-preview-launch" type="button" onClick={() => { window.location.href = '/?responsive-preview=1'; }}>화면 크기 미리보기</button>}<button className="main-add-button" type="button" onClick={() => { setIsInspectionFormOpen(true); }}>+ 새 검사 등록</button></div>
          </>
        ) : (
          <>
            <a className="back-to-list-button" href="/" onClick={(event) => { if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return; event.preventDefault(); updateInspectionUrl(null); setIsInspectionListOpen(true); }}>← 검사 목록</a>
            <div className="inspection-breadcrumb"><span>CrackFinder.</span><span>/</span><span>검사 목록</span><span>/</span><strong>{currentInspection.name}</strong></div>
            <div className="header-actions">{themeButton}<button className="report-export-button" type="button" title={reportExportError || "PDF 파일로 저장"} aria-label="검사 리포트 PDF 내보내기" disabled={isExportingReport} onClick={() => void handleExportReport()}>{isExportingReport ? "PDF 저장 중…" : reportExportError ? "PDF 저장 다시 시도" : "리포트 내보내기(PDF)"}</button></div>
          </>
        )}
      </header>

      {isInspectionListOpen ? (
      <>
        <Dashboard model={dashboard} inspections={inspections} eventsMap={eventsMap} onOpenInspection={openInspection} onCreate={() => setIsInspectionFormOpen(true)} />
      </>
      ) : (
      <InspectionDetail key={currentInspection.id} currentInspection={currentInspection} currentEvents={currentEvents} changeInspectionStatus={changeInspectionStatus} onSaveReview={saveReview} />
      )}
      <InspectionFormModal isOpen={isInspectionFormOpen} onClose={closeInspectionForm} onCreate={createInspection} />
    </div>
  );
}
