/** 대시보드 목록과 필터를 표시하고 사용자의 선택을 상위 화면으로 전달합니다. */
import type { Inspection } from '../mockData';
import type { DetectionEvent } from './DetectionLogPanel';
import { DashboardIcon } from './DashboardIcons';
import { countSeverities, getVisibleDefects } from '../utils/defectReview';
import type { useDashboard } from '../hooks/useDashboard';

type Props = { model: ReturnType<typeof useDashboard>; inspections: Inspection[]; eventsMap: Record<string, DetectionEvent[]>; onOpenInspection: (id: string) => void; onCreate: () => void };
export default function Dashboard({ model, inspections, eventsMap, onOpenInspection, onCreate }: Props) {
  const { streamStatusLabel, totalDefects, totalSeverityCounts, filteredInspections, allVisibleInspectionsSelected, toggleVisibleInspections, toggleInspectionSelection, connectionChecks, activeAdvancedFilterCount, applyDashboardFilter, searchTerm, setSearchTerm, statusFilter, setStatusFilter, setDashboardFilter, sortBy, setSortBy, sortDirection, setSortDirection, typeFilter, setTypeFilter, robotConnectionFilter, setRobotConnectionFilter, isAdvancedFilterOpen, setIsAdvancedFilterOpen, zoneFilter, setZoneFilter, periodFilter, setPeriodFilter, selectedInspectionIds, setSelectedInspectionIds, isInspectionSelectionMode, setIsInspectionSelectionMode, isDeleteConfirmOpen, setIsDeleteConfirmOpen, deleteDialogRef, selectionToggleRef, deleteSelectedInspections } = model;
  return <>
        <main className="main-dashboard" id="main-content">
          <div className="main-dashboard-heading">
            <div>
              <h1>관로 검사 대시보드</h1>
              <p>검사 진행 상태와 로봇 연결, 발견된 결함을 확인합니다.</p>
            </div>
          </div>

          <div className="home-summary-grid" aria-label="검사 현황 요약">
            <button className="home-summary-card" type="button" onClick={() => applyDashboardFilter('all')}><span>등록 검사</span><strong>{inspections.length}<small>건</small></strong><small className="summary-subtext">진행 중 {inspections.filter((item) => item.inspection_status === 'in_progress').length} · 완료 {inspections.filter((item) => item.inspection_status === 'complete').length}</small></button>
            <button className="home-summary-card" type="button" onClick={() => applyDashboardFilter('offline')}><span>연결 확인 필요</span><strong>{connectionChecks.length}<small>건</small></strong><small className="summary-subtext">연결 중 {connectionChecks.filter((item) => item.stream_status === 'connecting').length} · 오프라인 {connectionChecks.filter((item) => item.stream_status === 'offline').length}</small></button>
            <button className="home-summary-card home-summary-defects" type="button" onClick={() => applyDashboardFilter('defects')}>
              <span>탐지 결함</span><strong>{totalDefects}<small>건</small></strong>
              {/* 실제 결함 수를 비율로 나눠 심각도 구성을 한눈에 비교하게 합니다. */}
              <span className="severity-meter" role="img" aria-label={`높음 ${totalSeverityCounts.high}건, 보통 ${totalSeverityCounts.medium}건, 낮음 ${totalSeverityCounts.low}건`}>
                <i className="high" style={{ flexGrow: totalDefects ? totalSeverityCounts.high : 1 }} />
                <i className="medium" style={{ flexGrow: totalDefects ? totalSeverityCounts.medium : 1 }} />
                <i className="low" style={{ flexGrow: totalDefects ? totalSeverityCounts.low : 1 }} />
              </span>
              <small className="summary-subtext severity-breakdown"><span className="high">높음 {totalSeverityCounts.high}</span><span className="medium">보통 {totalSeverityCounts.medium}</span><span className="low">낮음 {totalSeverityCounts.low}</span></small>
            </button>
          </div>

          <section className="main-inspection-panel">
            <div className="main-inspection-toolbar">
              <div><h2>검사 목록</h2><span>{filteredInspections.length}개 관로 검사</span></div>
              <label className="inspection-search-field">
                <span aria-hidden="true">⌕</span>
                <input type="search" name="inspectionSearch" autoComplete="off" aria-label="구역, 담당자, 로봇 검색" placeholder="구역, 담당자, 로봇 검색" value={searchTerm} onChange={(event) => setSearchTerm(event.target.value)} />
              </label>
            </div>
            <div className="inspection-list-tools">
              <div className="inspection-filter-actions">
                <div className="filter-chips" role="group" aria-label="검사 상태 필터">
                  {([['all', '전체'], ['in_progress', '진행 중'], ['complete', '완료']] as const).map(([value, label]) => <button key={value} type="button" className={statusFilter === value ? 'active' : ''} aria-pressed={statusFilter === value} onClick={() => { setStatusFilter(value); setDashboardFilter('all'); }}>{label}</button>)}
                </div>
                <div className="inspection-selection-controls">
                  <button ref={selectionToggleRef} type="button" className={`inspection-selection-toggle${isInspectionSelectionMode ? ' active' : ''}`} aria-pressed={isInspectionSelectionMode} onClick={() => {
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
            <a className="inspection-row-open" href={`/?inspection=${encodeURIComponent(inspection.id)}`} onClick={(event) => { if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return; event.preventDefault(); onOpenInspection(inspection.id); }}><strong>{inspection.name}<em className={`inspection-type-tag ${inspection.inspection_type === '긴급' ? 'urgent' : ''}`}>{inspection.inspection_type}</em></strong><small><DashboardIcon name="pin" />{inspection.location}</small></a>
                  </span>
                  {/* 표에서는 값별 열로 나누고, 태블릿에서는 정보 성격별 세 묶음으로 배치합니다. */}
                  <div className="inspection-row-meta-group"><span className="inspection-row-date">{inspection.date}</span><span className="inspection-row-assignee">{inspection.assignee}</span></div>
                  <div className="inspection-row-range-group"><span className="inspection-row-range">{inspection.start_position_m.toFixed(1)} ~ {inspection.end_position_m.toFixed(1)} m</span><span className="inspection-row-robot robot-id-cell">{inspection.robot_id}</span></div>
                  <div className="inspection-row-summary-group">
                    <span className="inspection-row-count inspection-defect-count"><strong>{getVisibleDefects(eventsMap[inspection.id] ?? []).length}<small>개</small></strong><span className="mini-severity-counts">{Object.entries(countSeverities(eventsMap[inspection.id] ?? [])).filter(([, count]) => count > 0).map(([level, count]) => <i className={level} key={level}>{({ high: '높음', medium: '보통', low: '낮음' } as Record<string, string>)[level]} {count}</i>)}</span></span>
                    <div className="inspection-row-status-group"><span className={`inspection-stage-tag ${inspection.inspection_status}`}>{inspection.inspection_status === 'scheduled' ? '예정' : inspection.inspection_status === 'in_progress' ? '진행 중' : '완료'}</span>
                      {inspection.inspection_status === 'complete' ? <span className="inspection-connection-unused" aria-label="완료된 검사">—</span> : <span className={`connection-status ${inspection.stream_status}`}><i className="connection-status-dot" />{streamStatusLabel[inspection.stream_status]}</span>}
                    </div>
                  </div>
                  <a className="inspection-list-chevron" href={`/?inspection=${encodeURIComponent(inspection.id)}`} aria-label={`${inspection.name} 검사 화면 열기`} onClick={(event) => { if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return; event.preventDefault(); onOpenInspection(inspection.id); }}>›</a>
                </div>
              ))}
              {filteredInspections.length === 0 && (inspections.length === 0 ? <div className="inspection-empty-state"><strong>등록된 검사가 없습니다</strong><span>첫 검사를 등록해 보세요.</span><button type="button" className="main-add-button" onClick={() => onCreate()}>+ 새 검사 등록</button></div> : <div className="inspection-empty-state">검색 결과가 없습니다.</div>)}
            </div>
            </div>
          </section>
        </main>
        {isDeleteConfirmOpen && <div className="inspection-delete-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget) setIsDeleteConfirmOpen(false); }}>
          <section ref={deleteDialogRef} className="inspection-delete-dialog" role="alertdialog" aria-modal="true" aria-labelledby="inspection-delete-title" aria-describedby="inspection-delete-description">
            <span className="type-label">검사 목록 관리</span>
            <h2 id="inspection-delete-title">선택한 검사 삭제</h2>
            <p id="inspection-delete-description">선택한 {selectedInspectionIds.length}건의 검사와 연결된 결함 데이터를 이 탭의 목록에서 삭제합니다.</p>
            <div className="inspection-delete-actions"><button type="button" className="inspection-delete-cancel" onClick={() => setIsDeleteConfirmOpen(false)}>취소</button><button type="button" className="inspection-delete-confirm" onClick={deleteSelectedInspections}>검사 삭제</button></div>
          </section>
        </div>}
  </>;
}
