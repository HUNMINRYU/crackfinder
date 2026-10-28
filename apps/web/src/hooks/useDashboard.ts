/** 검사 목록의 검색·필터·선택 및 삭제 확인 상태를 화면 이동 중에도 유지합니다. */
import { useEffect, useRef, useState } from 'react';
import type { Inspection } from '../mockData';
import type { DetectionEvent } from '../components/DetectionLogPanel';
import type { StreamStatus } from '../components/DashboardIcons';
import { getVisibleDefects, countSeverities } from '../utils/defectReview';

export function useDashboard(inspections: Inspection[], eventsMap: Record<string, DetectionEvent[]>, onDelete: (ids: string[]) => void) {
  const [selectedInspectionIds, setSelectedInspectionIds] = useState<string[]>([]);
  const [isInspectionSelectionMode, setIsInspectionSelectionMode] = useState(false);
  const [isDeleteConfirmOpen, setIsDeleteConfirmOpen] = useState(false);
  const [searchTerm, setSearchTerm] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | 'in_progress' | 'complete'>('all');
  const [dashboardFilter, setDashboardFilter] = useState<'all' | 'offline' | 'defects'>('all');
  const [sortBy, setSortBy] = useState<'date' | 'defects'>('date');
  const [sortDirection, setSortDirection] = useState<'asc' | 'desc'>('desc');
  const [typeFilter, setTypeFilter] = useState('all');
  const [robotConnectionFilter, setRobotConnectionFilter] = useState<'all' | StreamStatus>('all');
  // 보조 필터는 사용자가 펼칠 때만 보여 기본 목록 도구의 밀도를 낮춥니다.
  const [isAdvancedFilterOpen, setIsAdvancedFilterOpen] = useState(false);
  const [zoneFilter, setZoneFilter] = useState('all');
  const [periodFilter, setPeriodFilter] = useState('all');
  const deleteDialogRef = useRef<HTMLElement>(null);
  const selectionToggleRef = useRef<HTMLButtonElement>(null);
  const deleteReturnFocusRef = useRef<HTMLElement | null>(null);

  const streamStatusLabel: Record<StreamStatus, string> = { live: '연결됨', connecting: '연결 중', offline: '오프라인' };
  const totalDefects = Object.values(eventsMap).reduce((total, events) => total + getVisibleDefects(events).length, 0);
  const totalSeverityCounts = countSeverities(Object.values(eventsMap).flat());
  // 검색어와 필터를 먼저 적용한 뒤 화면에 표시할 검사 목록을 정렬합니다.
  const filteredInspections = inspections.filter((inspection) => {
    const query = searchTerm.trim().toLocaleLowerCase();
    const matchesQuery = !query || [inspection.name, inspection.location, inspection.assignee, inspection.robot_id].some((value) => value.toLocaleLowerCase().includes(query));
    const matchesStatus = statusFilter === 'all' || inspection.inspection_status === statusFilter;
    const matchesRobot = robotConnectionFilter === 'all' || (inspection.inspection_status !== 'complete' && inspection.stream_status === robotConnectionFilter);
    const matchesDashboard = dashboardFilter === 'all' || (dashboardFilter === 'offline' ? inspection.inspection_status !== 'complete' && inspection.stream_status !== 'live' : (getVisibleDefects(eventsMap[inspection.id] ?? []).length) > 0);
    const matchesType = typeFilter === 'all' || inspection.inspection_type === typeFilter;
    const matchesZone = zoneFilter === 'all' || inspection.location === zoneFilter;
    const matchesPeriod = periodFilter === 'all' || (periodFilter === 'today' ? inspection.date.slice(0, 10) === new Date().toISOString().slice(0, 10).replaceAll('-', '.') : periodFilter === 'week' ? Date.now() - Date.parse(inspection.date.replaceAll('.', '-')) <= 7 * 86400000 : true);
    return matchesQuery && matchesStatus && matchesRobot && matchesDashboard && matchesType && matchesZone && matchesPeriod;
  }).sort((a, b) => {
    const value = sortBy === 'date' ? a.date.localeCompare(b.date) : getVisibleDefects(eventsMap[a.id] ?? []).length - getVisibleDefects(eventsMap[b.id] ?? []).length;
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
  const connectionChecks = inspections.filter((inspection) => inspection.inspection_status !== 'complete' && inspection.stream_status !== 'live');
  const activeAdvancedFilterCount = [robotConnectionFilter !== 'all', typeFilter !== 'all', zoneFilter !== 'all', periodFilter !== 'all'].filter(Boolean).length;
  // 요약 카드를 누르면 이전 필터와 충돌하지 않도록 같은 집계 기준으로 목록을 다시 엽니다.
  const applyDashboardFilter = (filter: typeof dashboardFilter) => {
    setDashboardFilter(filter); setStatusFilter('all'); setRobotConnectionFilter('all');
    setTypeFilter('all'); setZoneFilter('all'); setPeriodFilter('all'); setSearchTerm('');
  };
  const deleteSelectedInspections = () => {
    onDelete(selectedInspectionIds);
    setSelectedInspectionIds([]);
    deleteReturnFocusRef.current = selectionToggleRef.current;
    setIsDeleteConfirmOpen(false);
  };
  // 삭제 확인 중 키보드 포커스를 대화상자 안에 두고 닫을 때 호출 위치로 돌려보냅니다.
  useEffect(() => {
    if (!isDeleteConfirmOpen) return;
    const previousFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const dialog = deleteDialogRef.current;
    dialog?.querySelector<HTMLButtonElement>('button')?.focus();
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') { setIsDeleteConfirmOpen(false); return; }
      if (event.key !== 'Tab' || !dialog) return;
      const controls = [...dialog.querySelectorAll<HTMLButtonElement>('button:not([disabled])')];
      const first = controls[0]; const last = controls[controls.length - 1];
      if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last?.focus(); }
      else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first?.focus(); }
    };
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('keydown', onKeyDown);
      const returnFocus = deleteReturnFocusRef.current ?? previousFocus;
      deleteReturnFocusRef.current = null;
      if (returnFocus?.isConnected && !('disabled' in returnFocus && returnFocus.disabled)) returnFocus.focus();
      else selectionToggleRef.current?.focus();
    };
  }, [isDeleteConfirmOpen]);

  return { streamStatusLabel, totalDefects, totalSeverityCounts, filteredInspections, allVisibleInspectionsSelected, toggleVisibleInspections, toggleInspectionSelection, connectionChecks, activeAdvancedFilterCount, applyDashboardFilter, searchTerm, setSearchTerm, statusFilter, setStatusFilter, setDashboardFilter, sortBy, setSortBy, sortDirection, setSortDirection, typeFilter, setTypeFilter, robotConnectionFilter, setRobotConnectionFilter, isAdvancedFilterOpen, setIsAdvancedFilterOpen, zoneFilter, setZoneFilter, periodFilter, setPeriodFilter, selectedInspectionIds, setSelectedInspectionIds, isInspectionSelectionMode, setIsInspectionSelectionMode, isDeleteConfirmOpen, setIsDeleteConfirmOpen, deleteDialogRef, selectionToggleRef, deleteSelectedInspections };
}
