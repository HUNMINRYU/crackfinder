/** 백엔드 API에서 받은 검사·결함 데이터로 대시보드와 검사 상세 화면을 전환하고, 등록·상태·판정 변경을 서버에 저장합니다. */
import { useCallback, useEffect, useState } from 'react';
import type { Inspection } from './mockData';
import { exportInspectionPdf } from './utils/exportInspectionPdf';
import InspectionFormModal from './components/InspectionFormModal';
import InspectionDetail from './components/InspectionDetail';
import Dashboard from './components/Dashboard';
import { useDashboard } from './hooks/useDashboard';
import { useBackendData } from './hooks/useBackendData';
import { createInspection as createInspectionOnServer, deleteInspection, saveReview as saveReviewOnServer, updateInspectionStatus } from './api/crackfinder';
import { getInspectionIdFromUrl, updateInspectionUrl } from './utils/inspectionSession';
import type { ReviewStatus } from './utils/defectReview';

export default function App() {
  // 검사·결함·판정은 백엔드가 기준이며, 화면은 주기적으로 받아온 값을 그대로 표시합니다.
  const { inspections, eventsMap, latestPhotos, loaded, error, refresh } = useBackendData();
  const [actionError, setActionError] = useState('');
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
  // 주소에 검사 ID가 있으면 상세 화면, 없으면 대시보드입니다. 서버에 없는 검사 ID면 대시보드로 돌아갑니다.
  const [selectedInspectionId, setSelectedInspectionId] = useState<string | null>(getInspectionIdFromUrl);
  const currentInspection = inspections.find((inspection) => inspection.id === selectedInspectionId);
  const isInspectionListOpen = selectedInspectionId === null || (loaded && !currentInspection);
  const currentEvents = currentInspection ? eventsMap[currentInspection.id] ?? [] : [];
  const [isInspectionFormOpen, setIsInspectionFormOpen] = useState(false);
  const [isExportingReport, setIsExportingReport] = useState(false);
  const [reportExportError, setReportExportError] = useState('');

  // 브라우저 뒤로·앞으로 이동도 주소의 검사 선택에 맞춥니다.
  useEffect(() => {
    const handlePopState = () => setSelectedInspectionId(getInspectionIdFromUrl());
    window.addEventListener('popstate', handlePopState);
    return () => window.removeEventListener('popstate', handlePopState);
  }, []);

  // 서버 변경 뒤에는 바로 다시 받아 화면을 갱신하고, 실패하면 알림을 남긴 채 호출한 쪽에도 실패를 전달합니다.
  const runOnServer = async (action: () => Promise<unknown>, failure: string) => {
    setActionError('');
    try { await action(); await refresh(); }
    catch (caught) { setActionError(failure); throw caught; }
  };
  const saveReview = (eventId: string, status: ReviewStatus, note: string) =>
    runOnServer(() => saveReviewOnServer(eventId, status, note), '검토 결과를 저장하지 못했습니다.');
  const openInspection = (inspectionId: string) => {
    updateInspectionUrl(inspectionId);
    setSelectedInspectionId(inspectionId);
  };
  const deleteInspections = (ids: string[]) => {
    void runOnServer(() => Promise.all(ids.map(deleteInspection)), '선택한 검사를 삭제하지 못했습니다.').catch(() => undefined);
  };
  const dashboard = useDashboard(inspections, eventsMap, deleteInspections);
  const handleExportReport = async () => {
    if (isExportingReport || !currentInspection) return;
    setIsExportingReport(true); setReportExportError('');
    try { await exportInspectionPdf(currentInspection, currentEvents); }
    catch (error) { setReportExportError('PDF 저장에 실패했습니다. 다시 시도해 주세요.'); console.error(error); }
    finally { setIsExportingReport(false); }
  };

  // 상태는 사용자가 원하는 값을 직접 선택하며, 연결 상태는 최근 사진 수신 여부로 표시합니다.
  const changeInspectionStatus = (status: Inspection['inspection_status']) => {
    if (!currentInspection) return;
    void runOnServer(() => updateInspectionStatus(currentInspection.id, status), '검사 상태를 바꾸지 못했습니다.').catch(() => undefined);
  };

  const closeInspectionForm = useCallback(() => setIsInspectionFormOpen(false), []);
  const createInspection = async (inspection: Inspection, saveOnly: boolean) => {
    try {
      let createdId = '';
      await runOnServer(async () => { createdId = (await createInspectionOnServer(inspection)).id; }, '검사를 등록하지 못했습니다. API 서버 연결을 확인해 주세요.');
      setIsInspectionFormOpen(false);
      if (!saveOnly) openInspection(createdId);
    } catch { /* 알림은 runOnServer가 남기며 등록 창은 열어 둡니다. */ }
  };

  return (
    <div className="app-container">
      <a className="skip-link" href="#main-content">본문으로 건너뛰기</a>
      <header className="top-nav inspection-nav">
        {isInspectionListOpen || !currentInspection ? (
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
            <a className="back-to-list-button" href="/" onClick={(event) => { if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return; event.preventDefault(); updateInspectionUrl(null); setSelectedInspectionId(null); }}>← 검사 목록</a>
            <div className="inspection-breadcrumb"><span>CrackFinder.</span><span>/</span><span>검사 목록</span><span>/</span><strong>{currentInspection.name}</strong></div>
            <div className="header-actions">{themeButton}<button className="report-export-button" type="button" title={reportExportError || "PDF 파일로 저장"} aria-label="검사 리포트 PDF 내보내기" disabled={isExportingReport} onClick={() => void handleExportReport()}>{isExportingReport ? "PDF 저장 중…" : reportExportError ? "PDF 저장 다시 시도" : "리포트 내보내기(PDF)"}</button></div>
          </>
        )}
      </header>

      {/* 서버 연결이나 저장이 실패하면 화면 위에 알리고, 마지막으로 받은 데이터는 그대로 둡니다. */}
      {error && <p className="backend-status-banner" role="alert">백엔드 API에 연결하지 못했습니다({error}). {loaded ? '마지막으로 받은 데이터를 표시합니다.' : 'API 서버가 실행 중인지 확인해 주세요.'}</p>}
      {actionError && <p className="backend-status-banner" role="alert">{actionError}</p>}

      {isInspectionListOpen ? (
        <Dashboard model={dashboard} inspections={inspections} eventsMap={eventsMap} onOpenInspection={openInspection} onCreate={() => setIsInspectionFormOpen(true)} />
      ) : currentInspection ? (
        <InspectionDetail key={currentInspection.id} currentInspection={currentInspection} currentEvents={currentEvents} latestPhoto={latestPhotos[currentInspection.id]} changeInspectionStatus={changeInspectionStatus} onSaveReview={saveReview} />
      ) : (
        <p className="backend-loading" role="status">검사 정보를 불러오는 중…</p>
      )}
      <InspectionFormModal isOpen={isInspectionFormOpen} onClose={closeInspectionForm} onCreate={(inspection, saveOnly) => void createInspection(inspection, saveOnly)} />
    </div>
  );
}
