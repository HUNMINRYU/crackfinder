/** 목업 기반 대시보드의 검사 선택, 필터, 검토 상태와 팝업 화면을 관리합니다. */
import React, { lazy, Suspense, useEffect, useRef, useState } from 'react';
import { INITIAL_INSPECTIONS, INITIAL_EVENTS, Inspection } from './mockData';
import { DetectionEvent, Decision } from './components/DetectionLogPanel';
import type { ViewerDefect } from './components/ThreeViewer';
import { exportInspectionPdf } from './utils/exportInspectionPdf';

// 파이프라인 화면을 열 때만 Three.js를 불러와 초기 대시보드 로딩 부담을 줄입니다.
const ThreeViewer = lazy(() => import('./components/ThreeViewer'));

type DashboardIconName = 'box' | 'calendar' | 'camera' | 'chart' | 'warning' | 'expand' | 'fullscreen' | 'pin' | 'ruler';
type ExpandedView = 'pipeline' | 'camera' | null;
type StreamStatus = 'live' | 'connecting' | 'offline';
type DefectLevel = 'high' | 'medium' | 'low';
const DELETED_INSPECTIONS_STORAGE_KEY = 'crackfinder-deleted-inspections';

// 삭제한 기본 목업 검사는 현재 탭 세션에서 다시 나타나지 않도록 ID만 보관합니다.
function getDeletedInspectionIds(): string[] {
  try {
    const saved = JSON.parse(sessionStorage.getItem(DELETED_INSPECTIONS_STORAGE_KEY) || '[]');
    return Array.isArray(saved) ? saved.filter((id): id is string => typeof id === 'string') : [];
  } catch {
    return [];
  }
}

// 새 검사만 현재 브라우저 탭 세션에 보관해 상세 주소 새로고침도 같은 목업을 복원합니다.
function getInitialInspections(): Inspection[] {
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
function getInspectionRoute(availableInspections: Inspection[] = INITIAL_INSPECTIONS) {
  const inspectionId = new URLSearchParams(window.location.search).get('inspection');
  const isKnownInspection = availableInspections.some((inspection) => inspection.id === inspectionId);
  return isKnownInspection && inspectionId
    ? { inspectionId, isInspectionListOpen: false }
    : { inspectionId: INITIAL_INSPECTIONS[0].id, isInspectionListOpen: true };
}

function updateInspectionUrl(inspectionId: string | null) {
  const url = new URL(window.location.href);
  if (inspectionId) url.searchParams.set('inspection', inspectionId);
  else url.searchParams.delete('inspection');
  window.history.pushState({}, '', `${url.pathname}${url.search}${url.hash}`);
}



function CameraViewport({ date, status, recorded = false, expanded = false, onReconnect }: { date: string; status: StreamStatus; recorded?: boolean; expanded?: boolean; onReconnect?: () => void }) {
  return (
    <div className={`camera-screen camera-screen-${status}${expanded ? ' camera-screen-expanded' : ''}`}>
      <div className="camera-label">
        카메라 01<br/><strong>관로 내부</strong>
      </div>
      {(recorded || status !== 'connecting') && <div className="camera-timestamp">{recorded || status === 'offline' ? `마지막 프레임 ${date}:17` : `${date}:17`}</div>}
      <div className="camera-stream-placeholder">
        <DashboardIcon name="camera" />
        {recorded ? <span>녹화 영상 대기 중</span> : status === 'connecting' ? <><i className="camera-spinner" /><span>연결 중…</span></> : <span>{status === 'offline' ? '카메라 연결을 확인해 주세요' : '영상 데이터를 기다리는 중'}</span>}
        {!recorded && status === 'offline' && onReconnect && <button className="camera-reconnect-button" type="button" onClick={onReconnect}>다시 연결</button>}
      </div>
    </div>
  );
}

/** 검사 구간 위에 실제 결함 위치와 진행 중인 로봇 위치를 겹쳐 보여줍니다. */
function InspectionRangeTrack({ inspection, events }: { inspection: Inspection; events: DetectionEvent[] }) {
  const length = Math.max(0, inspection.end_position_m - inspection.start_position_m);
  const positionPercent = (position: number) => Math.max(0, Math.min(100, ((position - inspection.start_position_m) / (length || 1)) * 100));
  const robotPosition = inspection.inspection_status === 'in_progress' ? inspection.robot_position_m : undefined;

  return (
    <span className="inspection-range-track" aria-hidden="true">
      {robotPosition != null && <i className="inspection-range-progress" style={{ width: `${positionPercent(robotPosition)}%` }} />}
      {events.filter((event) => event.observed_position_m != null).map((event) => {
        const score = event.detections[0]?.score ?? 0;
        const severity = score >= 0.8 ? 'high' : score >= 0.5 ? 'medium' : 'low';
        return <i className={`inspection-range-defect ${severity}`} key={event.event_id} style={{ left: `${positionPercent(event.observed_position_m!)}%` }} />;
      })}
      {robotPosition != null && <i className="inspection-range-robot" style={{ left: `${positionPercent(robotPosition)}%` }} />}
    </span>
  );
}

function DashboardIcon({ name }: { name: DashboardIconName }) {
  const sharedProps = {
    'aria-hidden': true as const,
    className: 'dashboard-icon',
    fill: 'none',
    stroke: 'currentColor',
    strokeLinecap: 'round' as const,
    strokeLinejoin: 'round' as const,
    strokeWidth: 1.8,
    viewBox: '0 0 24 24',
  };

  switch (name) {
    case 'box':
      return <svg {...sharedProps}><path d="m12 3 8.5 4.75v8.5L12 21l-8.5-4.75v-8.5L12 3Z" /><path d="m3.8 7.9 8.2 4.6 8.2-4.6M12 12.5V21M7.8 5.35l8.3 4.65M16.2 5.35 7.9 10" /></svg>;
    case 'calendar':
      return <svg {...sharedProps}><rect x="3.5" y="5" width="17" height="16" rx="2" /><path d="M7.5 3v4M16.5 3v4M3.5 9.5h17M8 13h.01M8 16.5h.01M12 13h.01m-.01 3.5h.01m4-3.5h.01" /><path d="m15.2 17 1.2 1.2 2.2-2.4" /></svg>;
    case 'camera':
      return <svg {...sharedProps}><path d="M4 7h3l1.5-2h7L17 7h3a1.5 1.5 0 0 1 1.5 1.5v10A1.5 1.5 0 0 1 20 20H4a1.5 1.5 0 0 1-1.5-1.5v-10A1.5 1.5 0 0 1 4 7Z" /><circle cx="12" cy="13" r="3.5" /></svg>;
    case 'chart':
      return <svg {...sharedProps}><path d="M4 20V4M4 20h17" /><path d="M8 16v-5M12 16V7M16 16v-8M20 16v-4" /></svg>;
    case 'warning':
      return <svg {...sharedProps}><path d="M10.3 4.6 2.9 18a2 2 0 0 0 1.75 3h14.7a2 2 0 0 0 1.75-3L13.7 4.6a2 2 0 0 0-3.4 0Z" /><path d="M12 9v4.5M12 17h.01" /></svg>;
    case 'expand':
      return <svg {...sharedProps}><path d="M8 4H5a1 1 0 0 0-1 1v3M16 4h3a1 1 0 0 1 1 1v3M20 16v3a1 1 0 0 1-1 1h-3M8 20H5a1 1 0 0 1-1-1v-3" /></svg>;
    case 'fullscreen':
      return <svg {...sharedProps}><path d="M8 3H5a2 2 0 0 0-2 2v3M16 3h3a2 2 0 0 1 2 2v3M21 16v3a2 2 0 0 1-2 2h-3M3 16v3a2 2 0 0 0 2 2h3" /></svg>;
    case 'pin':
      return <svg {...sharedProps}><path d="M20 10c0 5-8 11-8 11S4 15 4 10a8 8 0 1 1 16 0Z" /><circle cx="12" cy="10" r="2.5" /></svg>;
    case 'ruler':
      return <svg {...sharedProps}><path d="M4 7h16v10H4zM8 7v4m4-4v2m4-2v4m4-4v2" /></svg>;
  }
}

export default function App() {
  // 백엔드 연동 전까지 화면 상태는 프론트엔드 안에서 관리합니다.
  const [inspections, setInspections] = useState<Inspection[]>(getInitialInspections);
  const [deletedInspectionIds, setDeletedInspectionIds] = useState<string[]>(getDeletedInspectionIds);
  const [selectedInspectionIds, setSelectedInspectionIds] = useState<string[]>([]);
  const [isInspectionSelectionMode, setIsInspectionSelectionMode] = useState(false);
  const [isDeleteConfirmOpen, setIsDeleteConfirmOpen] = useState(false);
  const [initialRoute] = useState(() => getInspectionRoute(inspections));
  const [selectedInspectionId, setSelectedInspectionId] = useState<string>(initialRoute.inspectionId);
  const [eventsMap, setEventsMap] = useState(INITIAL_EVENTS);
  const [activeEvent, setActiveEvent] = useState<DetectionEvent | null>(null);
  const [selectedDefectId, setSelectedDefectId] = useState<string | null>(null);
  // 기본 주소는 대시보드이며 검사 상세 주소로 직접 들어오면 해당 검사를 복원합니다.
  const [isInspectionListOpen, setIsInspectionListOpen] = useState(initialRoute.isInspectionListOpen);
  const [isInspectionFormOpen, setIsInspectionFormOpen] = useState(false);
  const [inspectionFormError, setInspectionFormError] = useState('');
  const [searchTerm, setSearchTerm] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | 'in_progress' | 'complete'>('all');
  const [dashboardFilter, setDashboardFilter] = useState<'all' | 'offline' | 'defects'>('all');
  const [sortBy, setSortBy] = useState<'date' | 'defects'>('date');
  const [sortDirection, setSortDirection] = useState<'asc' | 'desc'>('desc');
  const [typeFilter, setTypeFilter] = useState('all');
  const [robotConnectionFilter, setRobotConnectionFilter] = useState<'all' | StreamStatus>('all');
  // 보조 필터는 사용자가 펼칠 때만 보여 기본 목록 도구의 밀도를 낮춥니다.
  const [isAdvancedFilterOpen, setIsAdvancedFilterOpen] = useState(false);
  const [isExportingReport, setIsExportingReport] = useState(false);
  const [reportExportError, setReportExportError] = useState('');
  const [zoneFilter, setZoneFilter] = useState('all');
  const [periodFilter, setPeriodFilter] = useState('all');
  const [showAdditionalFields, setShowAdditionalFields] = useState(false);
  const [isInspectionNameEdited, setIsInspectionNameEdited] = useState(false);
  const [formErrors, setFormErrors] = useState<Record<string, string>>({});
  const [selectedReviewStatus, setSelectedReviewStatus] = useState<Record<string, string>>({});
  const [activeReviewNote, setActiveReviewNote] = useState('');
  const firstFormInputRef = useRef<HTMLInputElement>(null);
  const formModalRef = useRef<HTMLElement>(null);
  const [inspectionForm, setInspectionForm] = useState(() => createEmptyInspectionForm());
  const [pointCloudLoading, setPointCloudLoading] = useState(true);
  const [expandedView, setExpandedView] = useState<ExpandedView>(null);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const expandedViewRef = useRef<HTMLDivElement>(null);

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
  const streamStatus = currentInspection.stream_status;

  const handleReview = async (eventId: string, decision: Decision, note: string, status?: '확인됨' | '오탐' | '보수 필요' | '보수 완료') => {
    setEventsMap((prev) => {
      const list = prev[selectedInspectionId] || [];
      const updatedList = list.map((evt) =>
        evt.event_id === eventId ? { ...evt, review: { decision, note }, review_status: status ?? evt.review_status } : evt
      );
      return { ...prev, [selectedInspectionId]: updatedList };
    });
  };

  const getSeverity = (score: number) => {
    if (score >= 0.8) return { label: '높음', level: 'high' as const, color: '#e5484d' };
    if (score >= 0.5) return { label: '보통', level: 'medium' as const, color: '#d97706' };
    return { label: '낮음', level: 'low' as const, color: '#16804a' };
  };

  const viewerDefects: ViewerDefect[] = currentEvents.flatMap((event) => {
    const detection = event.detections[0];
    if (!detection || event.observed_position_m == null) return [];
    const severity = getSeverity(detection.score);
    return [{ id: event.event_id, label: localizeDefectName(detection.class_id), position: event.observed_position_m, clock: event.clock, level: severity.level, color: severity.color }];
  });
  const inspectionLengthM = Math.max(0, currentInspection.end_position_m - currentInspection.start_position_m);
  const selectedDefect = currentEvents.find((event) => event.event_id === selectedDefectId) ?? null;
  const severityCounts = countSeverities(currentEvents);
  const defectDensity = (inspectionLengthM > 0 ? currentEvents.length / inspectionLengthM : 0).toFixed(2);
  const streamStatusLabel: Record<StreamStatus, string> = { live: '연결됨', connecting: '연결 중', offline: '오프라인' };
  const totalDefects = Object.values(eventsMap).reduce((total, events) => total + events.length, 0);
  const totalSeverityCounts = countSeverities(Object.values(eventsMap).flat());
  // 검색어와 필터를 먼저 적용한 뒤 화면에 표시할 검사 목록을 정렬합니다.
  const filteredInspections = inspections.filter((inspection) => {
    const query = searchTerm.trim().toLocaleLowerCase();
    const matchesQuery = !query || [inspection.name, inspection.location, inspection.assignee, inspection.robot_id].some((value) => value.toLocaleLowerCase().includes(query));
    const matchesStatus = statusFilter === 'all' || inspection.inspection_status === statusFilter;
    const matchesRobot = robotConnectionFilter === 'all' || (inspection.inspection_status !== 'complete' && inspection.stream_status === robotConnectionFilter);
    const matchesDashboard = dashboardFilter === 'all' || (dashboardFilter === 'offline' ? inspection.inspection_status !== 'complete' && inspection.stream_status !== 'live' : (eventsMap[inspection.id]?.length ?? 0) > 0);
    const matchesType = typeFilter === 'all' || inspection.inspection_type === typeFilter;
    const matchesZone = zoneFilter === 'all' || inspection.location === zoneFilter;
    const matchesPeriod = periodFilter === 'all' || (periodFilter === 'today' ? inspection.date.slice(0, 10) === new Date().toISOString().slice(0, 10).replaceAll('-', '.') : periodFilter === 'week' ? Date.now() - Date.parse(inspection.date.replaceAll('.', '-')) <= 7 * 86400000 : true);
    return matchesQuery && matchesStatus && matchesRobot && matchesDashboard && matchesType && matchesZone && matchesPeriod;
  }).sort((a, b) => {
    const value = sortBy === 'date' ? a.date.localeCompare(b.date) : (eventsMap[a.id]?.length ?? 0) - (eventsMap[b.id]?.length ?? 0);
    return sortDirection === 'asc' ? value : -value;
  });
  const allVisibleInspectionsSelected = filteredInspections.length > 0 && filteredInspections.every((inspection) => selectedInspectionIds.includes(inspection.id));
  const toggleVisibleInspections = () => {
    const visibleIds = filteredInspections.map((inspection) => inspection.id);
    setSelectedInspectionIds((previous) => allVisibleInspectionsSelected
      ? previous.filter((id) => !visibleIds.includes(id))
      : [...new Set([...previous, ...visibleIds])]);
  };
  const toggleInspectionSelection = (inspectionId: string) => {
    setSelectedInspectionIds((previous) => previous.includes(inspectionId)
      ? previous.filter((id) => id !== inspectionId)
      : [...previous, inspectionId]);
  };
  // 검사명과 행 끝 화살표가 같은 상세 화면 전환을 공유합니다.
  const openInspection = (inspectionId: string) => {
    updateInspectionUrl(inspectionId);
    setSelectedInspectionId(inspectionId);
    setSelectedDefectId(null);
    setIsInspectionListOpen(false);
  };
  const deleteSelectedInspections = () => {
    const idsToDelete = new Set(selectedInspectionIds);
    const initialIdsToDelete = inspections
      .filter((inspection) => idsToDelete.has(inspection.id) && INITIAL_INSPECTIONS.some((initial) => initial.id === inspection.id))
      .map((inspection) => inspection.id);
    const removedEventIds = new Set(inspections
      .filter((inspection) => idsToDelete.has(inspection.id))
      .flatMap((inspection) => eventsMap[inspection.id] ?? [])
      .map((event) => event.event_id));

    setInspections((previous) => previous.filter((inspection) => !idsToDelete.has(inspection.id)));
    setEventsMap((previous) => Object.fromEntries(Object.entries(previous).filter(([inspectionId]) => !idsToDelete.has(inspectionId))));
    setSelectedReviewStatus((previous) => Object.fromEntries(Object.entries(previous).filter(([eventId]) => !removedEventIds.has(eventId))));
    setDeletedInspectionIds((previous) => [...new Set([...previous, ...initialIdsToDelete])]);
    setSelectedInspectionIds([]);
    setSelectedDefectId(null);
    setIsDeleteConfirmOpen(false);
  };

  const connectionChecks = inspections.filter((inspection) => inspection.inspection_status !== 'complete' && inspection.stream_status !== 'live');
  const activeAdvancedFilterCount = [robotConnectionFilter !== 'all', typeFilter !== 'all', zoneFilter !== 'all', periodFilter !== 'all'].filter(Boolean).length;
  // 요약 카드를 누르면 이전 필터와 충돌하지 않도록 같은 집계 기준으로 목록을 다시 엽니다.
  const applyDashboardFilter = (filter: typeof dashboardFilter) => {
    setDashboardFilter(filter); setStatusFilter('all'); setRobotConnectionFilter('all');
    setTypeFilter('all'); setZoneFilter('all'); setPeriodFilter('all'); setSearchTerm('');
  };
  const handleExportReport = async () => {
    if (isExportingReport) return;
    setIsExportingReport(true); setReportExportError('');
    try { await exportInspectionPdf(currentInspection, currentEvents); }
    catch (error) { setReportExportError('PDF 저장에 실패했습니다. 다시 시도해 주세요.'); console.error(error); }
    finally { setIsExportingReport(false); }
  };

  // 목업 화면에서도 뷰어의 데이터 로딩 상태를 확인할 수 있도록 잠시 대기합니다.
  useEffect(() => {
    const timeout = window.setTimeout(() => setPointCloudLoading(false), 900);
    return () => window.clearTimeout(timeout);
  }, []);

  // 등록 대화상자가 열린 동안 키보드 포커스가 대화상자 안에 머물도록 합니다.
  useEffect(() => {
    if (!isInspectionFormOpen) return;
    firstFormInputRef.current?.focus();
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') { setIsInspectionFormOpen(false); return; }
      if (event.key !== 'Tab' || !formModalRef.current) return;
      const focusable = [...formModalRef.current.querySelectorAll<HTMLElement>('button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled])')];
      if (!focusable.length) return;
      const first = focusable[0]; const last = focusable[focusable.length - 1];
      if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last.focus(); }
      else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first.focus(); }
    };
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [isInspectionFormOpen]);

  // 확대 화면을 브라우저 전체 화면 기능 및 Escape 키 동작과 동기화합니다.
  useEffect(() => {
    const handleFullscreenChange = () => setIsFullscreen(document.fullscreenElement === expandedViewRef.current);
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || !expandedView) return;
      if (document.fullscreenElement) {
        void document.exitFullscreen().catch((error) => {
          console.error('Fullscreen could not be exited.', error);
          setExpandedView(null);
        });
      } else {
        setExpandedView(null);
      }
    };

    document.addEventListener('fullscreenchange', handleFullscreenChange);
    document.addEventListener('keydown', handleKeyDown);
    document.body.style.overflow = expandedView ? 'hidden' : '';

    return () => {
      document.removeEventListener('fullscreenchange', handleFullscreenChange);
      document.removeEventListener('keydown', handleKeyDown);
      document.body.style.overflow = '';
    };
  }, [expandedView]);

  const toggleFullscreen = async () => {
    const target = expandedViewRef.current;
    if (!target) return;

    try {
      if (document.fullscreenElement === target) {
        await document.exitFullscreen();
      } else {
        await target.requestFullscreen();
      }
    } catch (error) {
      console.error('Fullscreen could not be changed.', error);
    }
  };

  const closeExpandedView = async () => {
    try {
      if (document.fullscreenElement) {
        await document.exitFullscreen();
      }
    } finally {
      setExpandedView(null);
    }
  };

  const cycleStreamStatus = () => {
    const order: StreamStatus[] = ['connecting', 'live', 'offline'];
    const nextStatus = order[(order.indexOf(streamStatus) + 1) % order.length];
    setInspections((previous) => previous.map((inspection) => inspection.id === selectedInspectionId
      ? { ...inspection, stream_status: nextStatus }
      : inspection));
  };

  const cycleInspectionStatus = () => {
    const order: Inspection['inspection_status'][] = ['scheduled', 'in_progress', 'complete'];
    const next = order[(order.indexOf(currentInspection.inspection_status) + 1) % order.length];
    setInspections((previous) => previous.map((inspection) => inspection.id === selectedInspectionId ? { ...inspection, inspection_status: next } : inspection));
  };

  // 입력값을 검증해 검사 정보를 화면에 등록합니다. 목업 흐름에서는 API를 호출하지 않습니다.
  const handleCreateInspection = (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const submitter = (event.nativeEvent as SubmitEvent).submitter;
    const saveOnly = submitter instanceof HTMLButtonElement && submitter.value === 'save';
    const start = Number(inspectionForm.start_position_m);
    const end = Number(inspectionForm.end_position_m);
    const errors: Record<string, string> = {};
    if (!inspectionForm.date) errors.date = '검사일을 선택해 주세요.';
    if (!inspectionForm.name.trim()) errors.name = '검사 이름을 입력해 주세요.';
    if (!inspectionForm.location.trim()) errors.location = '위치를 입력해 주세요.';
    if (!inspectionForm.robot_id) errors.robot_id = '검사에 사용할 로봇을 선택해 주세요.';
    if (!inspectionForm.start_position_m || start < 0 || !Number.isFinite(start)) errors.start_position_m = '0 이상의 시작 위치를 입력해 주세요.';
    if (!inspectionForm.end_position_m || !Number.isFinite(end)) errors.end_position_m = '종료 위치를 입력해 주세요.';
    else if (end <= start) errors.end_position_m = '종료 위치는 시작 위치보다 커야 합니다.';
    setFormErrors(errors);
    if (Object.keys(errors).length) {
      setInspectionFormError('입력 항목을 확인해 주세요.');
      return;
    }

    const newId = `insp-${Date.now()}`;
    const newInspection: Inspection = {
      id: newId,
      name: inspectionForm.name.trim(),
      source_mode: 'mock',
      location: inspectionForm.location.trim(),
      date: inspectionForm.date.replace('T', ' ').replaceAll('-', '.'),
      start_position_m: start,
      end_position_m: end,
      assignee: inspectionForm.assignee.trim(),
      robot_id: inspectionForm.robot_id.trim(),
      stream_status: inspectionForm.robot_id === 'CF-RB-02' ? 'offline' : inspectionForm.robot_id === 'CF-RB-04' ? 'live' : 'connecting',
      inspection_status: inspectionForm.date > new Date().toISOString().slice(0, 16) ? 'scheduled' : 'in_progress',
      inspection_type: inspectionForm.inspection_type,
      diameter_mm: Number(inspectionForm.diameter_mm) || 800,
      material: inspectionForm.material,
      memo: inspectionForm.memo,
    };
    setInspections((previous) => [newInspection, ...previous]);
    setEventsMap((previous) => ({ ...previous, [newId]: [] }));
    setSelectedInspectionId(newId);
    setSelectedDefectId(null);
    setIsInspectionFormOpen(false);
    setIsInspectionListOpen(saveOnly);
    updateInspectionUrl(saveOnly ? null : newId);
    setInspectionFormError('');
    setFormErrors({});
    setInspectionForm(createEmptyInspectionForm());
  };

  return (
    <div className="app-container">
      <header className="top-nav inspection-nav">
        {isInspectionListOpen ? (
          <>
            <div className="main-header-brand"><div className="brand-logo">CrackFinder.</div><span>하수관로 검사 관제</span></div>
            <div className="header-actions"><span className="mock-data-indicator"><i /> 목업 데이터</span><button className="main-add-button" type="button" onClick={() => { setInspectionFormError(''); setFormErrors({}); setIsInspectionNameEdited(false); setIsInspectionFormOpen(true); }}>+ 새 검사 등록</button></div>
          </>
        ) : (
          <>
            <button className="back-to-list-button" type="button" onClick={() => { updateInspectionUrl(null); setIsInspectionListOpen(true); }}>← 검사 목록</button>
            <div className="inspection-breadcrumb"><span>CrackFinder.</span><span>/</span><span>검사 목록</span><span>/</span><strong>{currentInspection.name}</strong></div>
            <div className="header-actions"><span className="mock-data-indicator"><i /> 목업 데이터</span><button className="report-export-button" type="button" title={reportExportError || "PDF 파일로 저장"} aria-label="검사 리포트 PDF 내보내기" disabled={isExportingReport} onClick={() => void handleExportReport()}>{isExportingReport ? "PDF 저장 중…" : reportExportError ? "PDF 저장 다시 시도" : "리포트 내보내기(PDF)"}</button></div>
          </>
        )}
      </header>

      {isInspectionListOpen ? (
      <>
        <main className="main-dashboard">
          <div className="main-dashboard-heading">
            <div>
              <span className="type-label">현장 관제</span>
              <h1>관로 검사 대시보드</h1>
              <p>구역별 검사 현황과 등록 정보를 한 곳에서 관리합니다.</p>
            </div>
          </div>

          <div className="home-summary-grid" aria-label="검사 현황 요약">
            <button className="home-summary-card" type="button" onClick={() => applyDashboardFilter('all')}><span>등록 검사</span><strong>{inspections.length}<small>건</small></strong><small className="summary-subtext">진행 중 {inspections.filter((item) => item.inspection_status === 'in_progress').length} · 완료 {inspections.filter((item) => item.inspection_status === 'complete').length}</small></button>
            <button className="home-summary-card" type="button" onClick={() => applyDashboardFilter('offline')}><span>연결 확인 필요</span><strong>{connectionChecks.length}<small>건</small></strong><small className="summary-subtext">연결 중 {connectionChecks.filter((item) => item.stream_status === 'connecting').length} · 오프라인 {connectionChecks.filter((item) => item.stream_status === 'offline').length}</small></button>
            <button className="home-summary-card" type="button" onClick={() => applyDashboardFilter('defects')}><span>탐지 결함</span><strong>{totalDefects}<small>건</small></strong><small className="summary-subtext">높음 {totalSeverityCounts.high} · 보통 {totalSeverityCounts.medium} · 낮음 {totalSeverityCounts.low}</small></button>
          </div>

          <section className="main-inspection-panel">
            <div className="main-inspection-toolbar">
              <div><h2>검사 목록</h2><span>{filteredInspections.length}개 관로 검사</span></div>
              <label className="inspection-search-field">
                <span>⌕</span>
                <input type="search" placeholder="구역, 담당자, 로봇 검색" value={searchTerm} onChange={(event) => setSearchTerm(event.target.value)} />
              </label>
            </div>
            <div className="inspection-list-tools">
              <div className="inspection-filter-actions">
                <div className="filter-chips" role="group" aria-label="검사 상태 필터">
                  {([['all', '전체'], ['in_progress', '진행 중'], ['complete', '완료']] as const).map(([value, label]) => <button key={value} type="button" className={statusFilter === value ? 'active' : ''} onClick={() => { setStatusFilter(value); setDashboardFilter('all'); }}>{label}</button>)}
                </div>
                <div className="inspection-selection-controls">
                  <button type="button" className={`inspection-selection-toggle${isInspectionSelectionMode ? ' active' : ''}`} onClick={() => {
                    setIsInspectionSelectionMode((previous) => !previous);
                    setSelectedInspectionIds([]);
                  }}>{isInspectionSelectionMode ? '선택 취소' : '선택'}</button>
                  {isInspectionSelectionMode && <div className="inspection-selection-actions"><small>선택 {selectedInspectionIds.length}건</small><button type="button" className="inspection-delete-button" disabled={selectedInspectionIds.length === 0} onClick={() => setIsDeleteConfirmOpen(true)}>삭제</button></div>}
                </div>
              </div>
              <div className="inspection-list-quick-tools">
                <label className="inspection-sort-control">정렬 <select aria-label="검사 목록 정렬" value={`${sortBy}-${sortDirection}`} onChange={(event) => { const [by, dir] = event.target.value.split('-') as ['date' | 'defects', 'asc' | 'desc']; setSortBy(by); setSortDirection(dir); }}><option value="date-desc">검사일 최신순</option><option value="date-asc">검사일 오래된순</option><option value="defects-desc">결함 많은순</option><option value="defects-asc">결함 적은순</option></select></label>
                <button className={`advanced-filter-toggle${isAdvancedFilterOpen ? ' active' : ''}`} type="button" aria-expanded={isAdvancedFilterOpen} aria-controls="advanced-inspection-filters" onClick={() => setIsAdvancedFilterOpen((previous) => !previous)}>
                  상세 필터{activeAdvancedFilterCount > 0 && <span>{activeAdvancedFilterCount}</span>}<i aria-hidden="true">{isAdvancedFilterOpen ? '−' : '+'}</i>
                </button>
              </div>
            </div>
            {isAdvancedFilterOpen && <div className="inspection-advanced-filter-panel" id="advanced-inspection-filters">
              <div className="inspection-advanced-filter-heading"><span>추가 조건</span>{activeAdvancedFilterCount > 0 && <button type="button" onClick={() => { setRobotConnectionFilter('all'); setTypeFilter('all'); setZoneFilter('all'); setPeriodFilter('all'); }}>초기화</button>}</div>
              <div className="inspection-advanced-filter-grid">
                <label>로봇 연결 <select value={robotConnectionFilter} aria-label="로봇 연결 필터" onChange={(event) => { setRobotConnectionFilter(event.target.value as typeof robotConnectionFilter); setDashboardFilter('all'); }}><option value="all">전체</option><option value="live">연결됨</option><option value="connecting">연결 중</option><option value="offline">오프라인</option></select></label>
                <label>유형 <select value={typeFilter} aria-label="검사 유형 필터" onChange={(event) => setTypeFilter(event.target.value)}><option value="all">전체</option><option value="정기">정기</option><option value="긴급">긴급</option><option value="정밀">정밀</option></select></label>
                <label>구역 <select value={zoneFilter} aria-label="구역 필터" onChange={(event) => setZoneFilter(event.target.value)}><option value="all">전체</option>{[...new Set(inspections.map((i) => i.location))].map((location) => <option key={location} value={location}>{location}</option>)}</select></label>
                <label>기간 <select value={periodFilter} aria-label="검사 기간 필터" onChange={(event) => setPeriodFilter(event.target.value)}><option value="all">전체 기간</option><option value="today">오늘</option><option value="week">최근 7일</option></select></label>
              </div>
            </div>}
            <div className="inspection-table-scroll"><div className="inspection-table-head">
              <span className={`inspection-name-heading${isInspectionSelectionMode ? ' is-selectable' : ''}`}>{isInspectionSelectionMode && <label><input type="checkbox" aria-label="표시된 검사 전체 선택" checked={allVisibleInspectionsSelected} onChange={toggleVisibleInspections} /></label>}<span>검사 / 위치</span></span><span>검사일</span><span>검사 구간</span><span>담당자</span><span>로봇 ID</span><span>결함</span><span>검사 상태</span><span>로봇 연결</span><i />
            </div>
            <div className="inspection-table-body">
              {filteredInspections.map((inspection) => (
                <div className={`inspection-table-row${selectedInspectionIds.includes(inspection.id) ? ' is-selected' : ''}`} key={inspection.id}>
                  <span className={`inspection-row-name${isInspectionSelectionMode ? ' is-selectable' : ''}`}>
                    {isInspectionSelectionMode && <label className="inspection-row-select"><input type="checkbox" aria-label={`${inspection.name} 선택`} checked={selectedInspectionIds.includes(inspection.id)} onChange={() => toggleInspectionSelection(inspection.id)} /></label>}
                    <button className="inspection-row-open" type="button" onClick={() => openInspection(inspection.id)}><strong>{inspection.name}<em className={`inspection-type-tag ${inspection.inspection_type === '긴급' ? 'urgent' : ''}`}>{inspection.inspection_type}</em></strong><small><DashboardIcon name="pin" />{inspection.location}</small></button>
                  </span>
                  <span className="inspection-row-date">{inspection.date}</span>
                  <span className="inspection-row-range"><span>{inspection.start_position_m.toFixed(1)} ~ {inspection.end_position_m.toFixed(1)} m</span><InspectionRangeTrack inspection={inspection} events={eventsMap[inspection.id] ?? []} /></span>
                  <span className="inspection-row-assignee">{inspection.assignee}</span>
                  <span className="inspection-row-robot robot-id-cell">{inspection.robot_id}</span>
                  <span className="inspection-row-count inspection-defect-count"><strong>{eventsMap[inspection.id]?.length ?? 0}<small>개</small></strong><span className="mini-severity-counts">{Object.entries(countSeverities(eventsMap[inspection.id] ?? [])).filter(([, count]) => count > 0).map(([level, count]) => <i className={level} key={level}>{({ high: '높음', medium: '보통', low: '낮음' } as Record<string, string>)[level]} {count}</i>)}</span></span>
                  <span className={`inspection-stage-tag ${inspection.inspection_status}`}>{inspection.inspection_status === 'scheduled' ? '예정' : inspection.inspection_status === 'in_progress' ? '진행 중' : '완료'}</span>
                  {inspection.inspection_status === 'complete' ? <span className="inspection-connection-unused" aria-label="완료된 검사">—</span> : <span className={`connection-status ${inspection.stream_status}`}><i className="connection-status-dot" />{streamStatusLabel[inspection.stream_status]}</span>}
                  <button className="inspection-list-chevron" type="button" aria-label={`${inspection.name} 검사 화면 열기`} onClick={() => openInspection(inspection.id)}>›</button>
                </div>
              ))}
              {filteredInspections.length === 0 && (inspections.length === 0 ? <div className="inspection-empty-state"><strong>등록된 검사가 없습니다</strong><span>첫 검사를 등록해 보세요.</span><button type="button" className="main-add-button" onClick={() => setIsInspectionFormOpen(true)}>+ 새 검사 등록</button></div> : <div className="inspection-empty-state">검색 결과가 없습니다.</div>)}
            </div>
            </div>
          </section>
        </main>
        {isDeleteConfirmOpen && <div className="inspection-delete-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget) setIsDeleteConfirmOpen(false); }}>
          <section className="inspection-delete-dialog" role="alertdialog" aria-modal="true" aria-labelledby="inspection-delete-title" aria-describedby="inspection-delete-description">
            <span className="type-label">검사 목록 관리</span>
            <h2 id="inspection-delete-title">선택한 검사 삭제</h2>
            <p id="inspection-delete-description">선택한 {selectedInspectionIds.length}건의 검사와 연결된 결함 데이터를 이 탭의 목록에서 삭제합니다.</p>
            <div className="inspection-delete-actions"><button type="button" className="inspection-delete-cancel" onClick={() => setIsDeleteConfirmOpen(false)}>취소</button><button type="button" className="inspection-delete-confirm" onClick={deleteSelectedInspections}>검사 삭제</button></div>
          </section>
        </div>}
        {isInspectionFormOpen && (
          <div className="inspection-form-backdrop" onMouseDown={(event) => {
            if (event.target === event.currentTarget) setIsInspectionFormOpen(false);
          }}>
            <section className="inspection-form-modal" ref={formModalRef} role="dialog" aria-modal="true" aria-labelledby="inspection-form-title">
              <header className="inspection-form-header">
                <div><h2 id="inspection-form-title">새 검사 등록</h2></div>
                <button className="review-modal-close" type="button" title="닫기" onClick={() => setIsInspectionFormOpen(false)} aria-label="등록 창 닫기">✕</button>
              </header>
              <p className="inspection-form-description">관로와 담당 정보를 입력해 검사를 준비합니다.</p>
              <form onSubmit={handleCreateInspection}>
                {/* 추가 정보가 열려도 등록 버튼은 고정하고 입력 영역만 스크롤합니다. */}
                <div className="inspection-form-scroll">
                <div className="inspection-form-grid">
                  <label className="form-field form-field-wide"><span className="form-field-label">검사 이름 <b>*</b></span><input ref={firstFormInputRef} value={inspectionForm.name} onChange={(event) => { setIsInspectionNameEdited(true); setInspectionForm((previous) => ({ ...previous, name: event.target.value })); }} placeholder="위치를 입력하면 이름을 제안합니다" />{formErrors.name && <small className="field-error">{formErrors.name}</small>}</label>
                  <label className="form-field"><span className="form-field-label">위치 <b>*</b></span><input value={inspectionForm.location} onChange={(event) => setInspectionForm((previous) => ({ ...previous, location: event.target.value, name: isInspectionNameEdited ? previous.name : `${event.target.value} ${previous.inspection_type}검사 01` }))} placeholder="예: A구역 하수관로" />{formErrors.location && <small className="field-error">{formErrors.location}</small>}</label>
                  <label className="form-field">검사일<input type="datetime-local" className="styled-date-input" value={inspectionForm.date} onChange={(event) => setInspectionForm((previous) => ({ ...previous, date: event.target.value }))} />{formErrors.date && <small className="field-error">{formErrors.date}</small>}</label>
                  <div className="form-field form-field-wide">
                    <span>검사 구간 (m) <b>*</b></span>
                    <div className="inspection-range-inputs">
                      <label><small>시작</small><span className="unit-input"><input type="number" min="0" step="0.1" value={inspectionForm.start_position_m} onChange={(event) => setInspectionForm((previous) => ({ ...previous, start_position_m: event.target.value }))} /><i>m</i></span>{formErrors.start_position_m && <small className="field-error">{formErrors.start_position_m}</small>}</label>
                      <span>~</span>
                      <label><small>종료</small><span className="unit-input"><input type="number" min="0.1" step="0.1" value={inspectionForm.end_position_m} onChange={(event) => setInspectionForm((previous) => ({ ...previous, end_position_m: event.target.value }))} /><i>m</i></span>{formErrors.end_position_m && <small className="field-error">{formErrors.end_position_m}</small>}</label>
                    </div>
                  </div>
                  <label className="form-field">담당자<input list="assignee-options" value={inspectionForm.assignee} onChange={(event) => setInspectionForm((previous) => ({ ...previous, assignee: event.target.value }))} placeholder="담당자 이름 또는 팀" /><datalist id="assignee-options"><option value="현장 점검팀" /><option value="김민서" /><option value="박지훈" /></datalist></label>
                  <label className="form-field"><span className="form-field-label">로봇 ID <b>*</b></span><select value={inspectionForm.robot_id} onChange={(event) => setInspectionForm((previous) => ({ ...previous, robot_id: event.target.value }))}><option value="">로봇 선택</option><option value="CF-RB-01">CF-RB-01 · 연결 중</option><option value="CF-RB-02">CF-RB-02 · 오프라인</option><option value="CF-RB-03">CF-RB-03 · 연결 중</option><option value="CF-RB-04">CF-RB-04 · 연결됨</option></select>{inspectionForm.robot_id === 'CF-RB-02' && <small className="field-warning">선택한 로봇은 오프라인 상태입니다.</small>}{formErrors.robot_id && <small className="field-error">{formErrors.robot_id}</small>}</label>
                </div>
                <button className="additional-fields-toggle" type="button" aria-expanded={showAdditionalFields} onClick={() => setShowAdditionalFields((value) => !value)}>추가 정보 <span>{showAdditionalFields ? '−' : '+'}</span></button>
                {showAdditionalFields && <div className="inspection-form-grid additional-fields"><label className="form-field">검사 유형<select value={inspectionForm.inspection_type} onChange={(event) => setInspectionForm((previous) => ({ ...previous, inspection_type: event.target.value as Inspection['inspection_type'], name: isInspectionNameEdited ? previous.name : `${previous.location} ${event.target.value}검사 01` }))}><option>정기</option><option>긴급</option><option>정밀</option></select></label><label className="form-field">관 직경<select value={inspectionForm.diameter_mm} onChange={(event) => setInspectionForm((previous) => ({ ...previous, diameter_mm: event.target.value }))}><option value="600">600 mm</option><option value="800">800 mm</option><option value="1000">1,000 mm</option><option value="1200">1,200 mm</option></select></label><label className="form-field">관 재질<select value={inspectionForm.material} onChange={(event) => setInspectionForm((previous) => ({ ...previous, material: event.target.value }))}><option>콘크리트</option><option>철근 콘크리트</option><option>PVC</option><option>주철</option></select></label><label className="form-field form-field-wide">메모<textarea value={inspectionForm.memo} onChange={(event) => setInspectionForm((previous) => ({ ...previous, memo: event.target.value }))} placeholder="현장 특이사항" /></label></div>}
                {inspectionFormError && <p className="inspection-form-error" role="alert">{inspectionFormError}</p>}
                </div>
                <footer className="inspection-form-actions">
                  <button className="inspection-form-cancel" type="button" onClick={() => setIsInspectionFormOpen(false)}>취소</button>
                  <button className="inspection-form-cancel" type="submit" value="save">등록만 하기</button>
                  <button className="main-add-button" type="submit" value="open">등록하고 검사 화면 열기</button>
                </footer>
              </form>
            </section>
          </div>
        )}
      </>
      ) : (
      <>
      <div className="dashboard-main-grid">

        {/* 검사 정보와 3D 뷰어를 배치하는 왼쪽 영역 */}
        <div className="left-stack">
          <div className="inspection-header-box">
            <div className="inspection-title-row">
              <h1>{currentInspection.name}</h1>
              <button className={`inspection-stage-tag ${currentInspection.inspection_status}`} type="button" title="검사 진행 상태 변경" aria-label="검사 진행 상태 변경" onClick={cycleInspectionStatus}>
                검사 상태 · {currentInspection.inspection_status === 'scheduled' ? '예정' : currentInspection.inspection_status === 'in_progress' ? '진행 중' : '완료'}
              </button>
            </div>
            <div className="meta-info-row">
              <div className="meta-group">
                <DashboardIcon name="pin" />
                <div className="meta-text-col">
                  <span className="title">위치</span>
                  <span className="value">{currentInspection.location}</span>
                </div>
              </div>
              <div className="meta-group">
                <DashboardIcon name="calendar" />
                <div className="meta-text-col">
                  <span className="title">검사일</span>
                  <span className="value">{currentInspection.date}</span>
                </div>
              </div>
              <div className="meta-group">
                <DashboardIcon name="ruler" />
                <div className="meta-text-col"><span className="title">검사 구간</span><span className="value">{currentInspection.start_position_m.toFixed(1)} ~ {currentInspection.end_position_m.toFixed(1)} m</span></div>
              </div>
              <div className="meta-group">
                <div className="meta-text-col"><span className="title">담당자</span><span className="value">{currentInspection.assignee}</span></div>
              </div>
              <div className="meta-group">
                <div className="meta-text-col"><span className="title">로봇 ID</span><span className="value">{currentInspection.robot_id}</span></div>
              </div>
            </div>
          </div>

          <div className="viewer-card-modern">
            <div className="card-top-bar">
              <span className="viewer-title"><DashboardIcon name="box" /> 3D 파이프라인 뷰어</span>
              <button className="view-action-button" type="button" aria-label="3D 뷰어를 팝업으로 보기" title="팝업으로 보기" onClick={() => setExpandedView('pipeline')}>
                <DashboardIcon name="expand" />
                <span>팝업으로 보기</span>
              </button>
            </div>
            <div className="viewer-viewport">
              <Suspense fallback={<div className="viewer-loading-state">3D 뷰어를 불러오는 중…</div>}><ThreeViewer
                robotPositionM={currentInspection.inspection_status === 'in_progress' ? currentInspection.robot_position_m ?? null : null}
                defects={viewerDefects}
                selectedDefectId={selectedDefectId}
                onSelectDefect={setSelectedDefectId}
                pointCloudLoading={pointCloudLoading}
                rangeStartM={currentInspection.start_position_m}
                rangeEndM={currentInspection.end_position_m}
              /></Suspense>
            </div>
          </div>
        </div>

        {/* 카메라, 검사 요약, 결함 목록을 배치하는 오른쪽 영역 */}
        <div className="right-sidebar">

          <div className="side-panel-card">
            <div className="side-panel-header">
              <span className="side-panel-title"><DashboardIcon name="camera" /> {currentInspection.inspection_status === 'complete' ? '녹화 영상' : '실시간 카메라'}</span>
              {currentInspection.inspection_status !== 'complete' && <button className={`connection-status ${streamStatus}`} type="button" title="목업 로봇 연결 상태 변경" aria-label={`로봇 연결 상태 ${streamStatusLabel[streamStatus]}; 상태 변경`} onClick={cycleStreamStatus}><span className="connection-status-dot" />{streamStatusLabel[streamStatus]}</button>}
            </div>
            <div className="camera-view-wrap">
              <CameraViewport date={currentInspection.date} status={streamStatus} recorded={currentInspection.inspection_status === 'complete'} onReconnect={cycleStreamStatus} />
              <button className="view-action-button camera-expand-button" type="button" aria-label="카메라 뷰를 팝업으로 보기" title="팝업으로 보기" onClick={() => setExpandedView('camera')}>
                <DashboardIcon name="expand" />
              </button>
            </div>
          </div>

          <div className="side-panel-card">
            <div className="side-panel-header">
              <span className="side-panel-title"><DashboardIcon name="chart" /> 검사 요약</span>
            </div>
            {/* 핵심 수치는 한 줄의 공유 표면에 모으고, 심각도 분포는 아래 전체 폭으로 둡니다. */}
            <div className="inspection-summary-grid">
              <div className="inspection-summary-primary">
                <div className="stat-cell-box summary-primary-stat">
                  <div className="title">총 검사 구간</div>
                  <div className="val">{inspectionLengthM.toFixed(1)}<small>m</small></div>
                </div>
                <div className="stat-cell-box summary-primary-stat">
                  <div className="title">총 결함 수</div>
                  <div className="val">{currentEvents.length}<small>건</small></div>
                </div>
                <div className="stat-cell-box summary-primary-stat">
                  <div className="title">결함 밀도</div>
                  <div className="val">{defectDensity}<small>개/m</small></div>
                </div>
              </div>
              <div className="stat-cell-box severity-stat-cell">
                <div className="title">심각도별 결함 수</div>
                <div className="severity-stack"><i className="high" style={{ width: `${currentEvents.length ? severityCounts.high / currentEvents.length * 100 : 0}%` }} /><i className="medium" style={{ width: `${currentEvents.length ? severityCounts.medium / currentEvents.length * 100 : 0}%` }} /><i className="low" style={{ width: `${currentEvents.length ? severityCounts.low / currentEvents.length * 100 : 0}%` }} /></div><div className="severity-counts"><span className="high">높음 {severityCounts.high}</span><span className="medium">보통 {severityCounts.medium}</span><span className="low">낮음 {severityCounts.low}</span></div>
              </div>
            </div>
          </div>

          <div className="side-panel-card defects-panel-card">
            <div className="side-panel-header">
              <span className="side-panel-title"><DashboardIcon name="warning" /> 주요 결함</span>
              <span className="count-pill">{currentEvents.length}</span>
            </div>
            {/* 샘플에 원본 프레임이 없으므로 대체 이미지를 그리지 않고 검사 수치만 표시합니다. */}
            <div className="defect-cards-list">
              {[...currentEvents].sort((a, b) => (b.detections[0]?.score ?? 0) - (a.detections[0]?.score ?? 0)).map((evt) => {
                const det = evt.detections[0];
                if (!det) return null;
                const severity = getSeverity(det.score);
                const selected = evt.event_id === selectedDefectId;

                return (
                  <div key={evt.event_id} role="button" tabIndex={0} aria-pressed={selected} className={`defect-row-item${selected ? ' is-selected' : ''}`} onClick={() => setSelectedDefectId(evt.event_id)} onKeyDown={(event) => { if (event.target === event.currentTarget && (event.key === 'Enter' || event.key === ' ')) { event.preventDefault(); setSelectedDefectId(evt.event_id); } }}>
                    <span className={`defect-severity-mark ${severity.level}`} aria-hidden="true" />
                    <div className="defect-meta-col">
                      <h4>{localizeDefectName(det.class_id)}</h4>
                      <p>위치 {evt.observed_position_m?.toFixed(2) ?? '알 수 없음'} m · {evt.clock}시 · {evt.size?.length_mm != null && evt.size?.width_mm != null ? `${evt.size.length_mm} × ${evt.size.width_mm} mm` : '크기 미기록'}</p>
                      <small>AI 신뢰도 {(det.score * 100).toFixed(0)}%</small>
                      {selected && <button className="defect-detail-button" type="button" aria-label={`${localizeDefectName(det.class_id)} 상세 검토`} onClick={(event) => { event.stopPropagation(); setActiveEvent(evt); setActiveReviewNote(evt.review.note); }}>상세 검토</button>}
                    </div>
                    <div className="defect-status-col"><span className={`risk-tag ${severity.level}`} title={severityTooltip(severity.level)}>{severity.label}</span><span className="defect-review-status">{selectedReviewStatus[evt.event_id] ?? evt.review_status ?? '미검토'}</span></div>
                  </div>
                );
              })}
              {currentEvents.length === 0 && <div className="defects-empty-state">발견된 결함 없음</div>}
            </div>
          </div>

        </div>
      </div>

      {activeEvent && <div className="defect-drawer-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget) setActiveEvent(null); }}><aside className="defect-drawer" role="dialog" aria-modal="true" aria-labelledby="defect-drawer-title"><header><div><span className="type-label">결함 상세 검토</span><h2 id="defect-drawer-title">프레임 #{activeEvent.frame_id}</h2></div><button type="button" title="닫기" aria-label="결함 상세 패널 닫기" onClick={() => setActiveEvent(null)}>×</button></header><div className="drawer-defect-image" role="img" aria-label="원본 프레임 이미지 없음"><span>원본 프레임이 없습니다</span></div><dl><div><dt>탐지 유형</dt><dd>{localizeDefectName(activeEvent.detections[0]?.class_id ?? '')}</dd></div><div><dt>위치</dt><dd>{activeEvent.observed_position_m?.toFixed(2) ?? '—'} m · {activeEvent.clock}시 방향</dd></div><div><dt>크기</dt><dd>{activeEvent.size?.length_mm != null && activeEvent.size?.width_mm != null ? `길이 ${activeEvent.size.length_mm} mm · 폭 ${activeEvent.size.width_mm} mm` : '크기 미기록'}</dd></div><div><dt>AI 신뢰도</dt><dd>{((activeEvent.detections[0]?.score ?? 0) * 100).toFixed(0)}%</dd></div><div><dt>심각도</dt><dd>{getSeverity(activeEvent.detections[0]?.score ?? 0).label}</dd></div></dl><label className="drawer-memo">작업자 메모<textarea value={activeReviewNote} onChange={(event) => setActiveReviewNote(event.target.value)} placeholder="검토 메모를 입력하세요" /></label><div className="drawer-status-actions">{(['확인됨', '오탐', '보수 필요', '보수 완료'] as const).map((status) => <button type="button" key={status} className={selectedReviewStatus[activeEvent.event_id] === status ? 'active' : ''} onClick={() => { setSelectedReviewStatus((previous) => ({ ...previous, [activeEvent.event_id]: status })); void handleReview(activeEvent.event_id, status === '오탐' ? 'rejected' : 'confirmed', activeReviewNote, status); }}>{status}</button>)}</div></aside></div>}

      {expandedView && (
        <div className="expanded-view-backdrop" onMouseDown={(event) => {
          if (event.target === event.currentTarget) void closeExpandedView();
        }}>
          <section
            className={`expanded-view-modal${isFullscreen ? ' is-fullscreen' : ''}`}
            ref={expandedViewRef}
            role="dialog"
            aria-modal="true"
            aria-label={expandedView === 'pipeline' ? '확대된 3D 파이프라인 뷰어' : currentInspection.inspection_status === 'complete' ? '확대된 녹화 영상' : '확대된 실시간 카메라 뷰'}
          >
            <header className="expanded-view-toolbar">
              <div className="expanded-view-heading">
                <DashboardIcon name={expandedView === 'pipeline' ? 'box' : 'camera'} />
                {expandedView === 'pipeline' ? '3D 파이프라인 뷰어' : currentInspection.inspection_status === 'complete' ? '녹화 영상' : '실시간 카메라 스트림'}
              </div>
              <div className="expanded-view-actions">
                <button className="modal-action-button" type="button" onClick={() => void toggleFullscreen()} aria-label={isFullscreen ? '전체 화면 종료' : '전체 화면으로 보기'} title={isFullscreen ? '전체 화면 종료' : '전체 화면으로 보기'}>
                  <DashboardIcon name="fullscreen" />
                  <span>{isFullscreen ? '전체 화면 종료' : '전체 화면'}</span>
                </button>
                <button className="modal-close-button" type="button" onClick={() => void closeExpandedView()} aria-label="닫기" title="닫기">×</button>
              </div>
            </header>
            <div className={`expanded-view-viewport${expandedView === 'camera' ? ' expanded-camera-viewport' : ''}`}>
              {expandedView === 'pipeline'
                ? <Suspense fallback={<div className="viewer-loading-state">3D 뷰어를 불러오는 중…</div>}><ThreeViewer robotPositionM={currentInspection.inspection_status === 'in_progress' ? currentInspection.robot_position_m ?? null : null} defects={viewerDefects} selectedDefectId={selectedDefectId} onSelectDefect={setSelectedDefectId} pointCloudLoading={pointCloudLoading} rangeStartM={currentInspection.start_position_m} rangeEndM={currentInspection.end_position_m} /></Suspense>
                : <CameraViewport date={currentInspection.date} status={streamStatus} recorded={currentInspection.inspection_status === 'complete'} expanded />}
            </div>
          </section>
        </div>
      )}
      </>
      )}
    </div>
  );
}

function localizeDefectName(classId: string) {
  const names: Record<string, string> = {
    Crack: '균열',
    Leakage: '누수',
    '균열(Crack)': '균열',
    '누수(Leakage)': '누수',
    'Surface Damage': '표면 손상',
  };
  return names[classId] ?? classId;
}

function severityTooltip(level: DefectLevel) {
  const criteria: Record<DefectLevel, string> = {
    high: '높음: 신뢰도 80% 이상',
    medium: '보통: 신뢰도 50% 이상 80% 미만',
    low: '낮음: 신뢰도 50% 미만',
  };
  return criteria[level];
}

type InspectionFormDraft = {
  name: string;
  location: string;
  date: string;
  start_position_m: string;
  end_position_m: string;
  assignee: string;
  robot_id: string;
  inspection_type: Inspection['inspection_type'];
  diameter_mm: string;
  material: string;
  memo: string;
};

function createEmptyInspectionForm(): InspectionFormDraft {
  const localNow = new Date();
  localNow.setMinutes(localNow.getMinutes() - localNow.getTimezoneOffset());
  return {
    name: '',
    location: '',
    date: localNow.toISOString().slice(0, 16),
    start_position_m: '0',
    end_position_m: '12.5',
    assignee: '',
    robot_id: '',
    inspection_type: '정기',
    diameter_mm: '800',
    material: '콘크리트',
    memo: '',
  };
}

// 목록 미니 배지와 요약 수치에 동일한 심각도 분류 기준을 적용합니다.
function countSeverities(events: DetectionEvent[]) {
  return events.reduce((counts, event) => {
    const score = event.detections[0]?.score ?? 0;
    counts[score >= .8 ? 'high' : score >= .5 ? 'medium' : 'low'] += 1;
    return counts;
  }, { high: 0, medium: 0, low: 0 });
}
