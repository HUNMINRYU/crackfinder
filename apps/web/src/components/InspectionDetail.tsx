/** 검사 정보, 관로 뷰어와 카메라·결함 검토 화면의 상태를 관리합니다. */
import { lazy, Suspense, useCallback, useEffect, useState } from 'react';
import type { Inspection } from '../mockData';
import type { LatestPhoto } from '../api/crackfinder';
import type { DetectionEvent } from './DetectionLogPanel';
import type { ViewerDefect } from './ThreeViewer';
import { DashboardIcon, CameraViewport, type StreamStatus } from './DashboardIcons';
import InspectionStatusControl from './InspectionStatusControl';
import ExpandedInspectionView from './ExpandedInspectionView';
import DefectReviewWorkspace from './DefectReviewWorkspace';
import { getReviewStatus, getVisibleDefects, countSeverities, getDefectLabel as localizeDefectName, getDefectSeverity as getSeverity, REVIEW_TONES, type ReviewStatus, type ReviewFilter } from '../utils/defectReview';

const ThreeViewer = lazy(() => import('./ThreeViewer'));
type ExpandedView = 'pipeline' | 'camera' | null;
type DefectLevel = 'high' | 'medium' | 'low';
type Props = { currentInspection: Inspection; currentEvents: DetectionEvent[]; latestPhoto?: LatestPhoto; changeInspectionStatus: (status: Inspection['inspection_status']) => void; onSaveReview: (eventId: string, status: ReviewStatus, note: string) => Promise<void> };
export default function InspectionDetail({ currentInspection, currentEvents, latestPhoto, changeInspectionStatus, onSaveReview }: Props) {
  const [reviewSession, setReviewSession] = useState<{ eventId?: string; filter: ReviewFilter } | null>(null);
  const closeReviewWorkspace = useCallback(() => setReviewSession(null), []);
  const [selectedDefectId, setSelectedDefectId] = useState<string | null>(null);
  const [pointCloudLoading, setPointCloudLoading] = useState(true);
  const [expandedView, setExpandedView] = useState<ExpandedView>(null);
  const closeExpandedView = useCallback(() => setExpandedView(null), []);
  const streamStatus = currentInspection.stream_status;
  const streamStatusLabel: Record<StreamStatus, string> = { live: '연결됨', connecting: '연결 중', offline: '오프라인' };
  // 목업 화면에서도 뷰어의 데이터 로딩 상태를 확인할 수 있도록 잠시 대기합니다.
  useEffect(() => {
    const timeout = window.setTimeout(() => setPointCloudLoading(false), 900);
    return () => window.clearTimeout(timeout);
  }, []);

  // 미검토·조치 대기는 요약에 남기고, 검토 기록 전체는 팝업에서 조회합니다.
  const visibleEvents = getVisibleDefects(currentEvents);
  const pendingCount = currentEvents.filter((event) => getReviewStatus(event) === '미검토').length;
  const repairCount = currentEvents.filter((event) => getReviewStatus(event) === '보수 필요').length;
  const attentionEvents = visibleEvents.filter((event) => ['미검토', '보수 필요'].includes(getReviewStatus(event))).sort((a, b) => {
    const priority = Number(getReviewStatus(a) !== '미검토') - Number(getReviewStatus(b) !== '미검토');
    return priority || (b.detections[0]?.score ?? 0) - (a.detections[0]?.score ?? 0);
  });
  const saveReview = async (eventId: string, status: ReviewStatus, note: string) => {
    await onSaveReview(eventId, status, note);
    if (status === '오탐' && selectedDefectId === eventId) setSelectedDefectId(null);
  };
  // 같은 결함을 다시 고르면 선택을 해제해 뷰어의 결함 팝업도 닫습니다.
  const toggleDefectSelection = (eventId: string) => {
    setSelectedDefectId((selectedId) => selectedId === eventId ? null : eventId);
  };

  const viewerDefects: ViewerDefect[] = visibleEvents.flatMap((event) => {
    const detection = event.detections[0];
    if (!detection || event.observed_position_m == null) return [];
    const severity = getSeverity(detection.score);
    return [{ id: event.event_id, label: localizeDefectName(detection.class_id), position: event.observed_position_m, clock: event.clock, level: severity.level, color: severity.color }];
  });
  const inspectionLengthM = Math.max(0, currentInspection.end_position_m - currentInspection.start_position_m);
  const severityCounts = countSeverities(visibleEvents);
  const defectDensity = (inspectionLengthM > 0 ? visibleEvents.length / inspectionLengthM : 0).toFixed(2);
  return (
      <>
      <div className="dashboard-main-grid" id="main-content" role="main">

        {/* 검사 정보와 3D 뷰어를 배치하는 왼쪽 영역 */}
        <div className="left-stack">
          <div className="inspection-header-box">
            <div className="inspection-title-row">
              <h1>{currentInspection.name}</h1>
              <InspectionStatusControl value={currentInspection.inspection_status} onChange={changeInspectionStatus} />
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
                {/* 모든 메타 정보에 같은 선 아이콘 체계를 사용해 항목을 구분하고 시작선을 맞춥니다. */}
                <DashboardIcon name="person" />
                <div className="meta-text-col"><span className="title">담당자</span><span className="value">{currentInspection.assignee}</span></div>
              </div>
              <div className="meta-group">
                <DashboardIcon name="robot" />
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
              {currentInspection.inspection_status !== 'complete' && <span className={`connection-status ${streamStatus}`}><span className="connection-status-dot" />{streamStatusLabel[streamStatus]}</span>}
            </div>
            <div className="camera-view-wrap">
              <CameraViewport date={currentInspection.date} status={streamStatus} recorded={currentInspection.inspection_status === 'complete'} photo={latestPhoto} />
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
                  <div className="val">{visibleEvents.length}<small>건</small></div>
                </div>
                <div className="stat-cell-box summary-primary-stat">
                  <div className="title">결함 밀도</div>
                  <div className="val">{defectDensity}<small>개/m</small></div>
                </div>
              </div>
              <div className="stat-cell-box severity-stat-cell">
                <div className="title">심각도별 결함 수</div>
                <div className="severity-stack"><i className="high" style={{ width: `${visibleEvents.length ? severityCounts.high / visibleEvents.length * 100 : 0}%` }} /><i className="medium" style={{ width: `${visibleEvents.length ? severityCounts.medium / visibleEvents.length * 100 : 0}%` }} /><i className="low" style={{ width: `${visibleEvents.length ? severityCounts.low / visibleEvents.length * 100 : 0}%` }} /></div><div className="severity-counts"><span className="high">높음 {severityCounts.high}</span><span className="medium">보통 {severityCounts.medium}</span><span className="low">낮음 {severityCounts.low}</span></div>
              </div>
            </div>
          </div>

          <div className="side-panel-card defects-panel-card">
            <div className="side-panel-header">
              <span className="side-panel-title"><DashboardIcon name="warning" /> 주요 결함</span>
              <span className="count-pill">{attentionEvents.length}</span>
            </div>
            <p className="defect-attention-summary">미검토 {pendingCount}건 · 보수 필요 {repairCount}건</p>
            {/* 본문에는 대기 항목 세 개만 두고 전체 검토는 작업 팝업으로 연결합니다. */}
            <div className="defect-cards-list">
              {attentionEvents.slice(0, 3).map((evt) => {
                const det = evt.detections[0];
                if (!det) return null;
                const severity = getSeverity(det.score);
                const selected = evt.event_id === selectedDefectId;

                return (
                  <div key={evt.event_id} className={`defect-row-item severity-${severity.level}${selected ? ' is-selected' : ''}`}>
                    <button className="defect-row-select" type="button" aria-pressed={selected} aria-label={`${localizeDefectName(det.class_id)} · 위치 ${evt.observed_position_m?.toFixed(2) ?? '알 수 없음'} m · ${evt.clock}시 결함 선택`} onClick={() => toggleDefectSelection(evt.event_id)}>
                      <span className={`defect-severity-mark ${severity.level}`} aria-hidden="true" />
                      <span className="defect-meta-col">
                        <strong>{localizeDefectName(det.class_id)}</strong>
                        <span>위치 {evt.observed_position_m?.toFixed(2) ?? '알 수 없음'} m · {evt.clock}시</span>
                        <small>AI 신뢰도 {(det.score * 100).toFixed(0)}%</small>
                      </span>
                      <span className="defect-status-col"><span className={`risk-tag ${severity.level}`} title={severityTooltip(severity.level)}>{severity.label}</span><span className={`defect-review-badge ${REVIEW_TONES[getReviewStatus(evt)]}`}>{getReviewStatus(evt)}</span></span>
                    </button>
                    {selected && <button className="defect-detail-button" type="button" aria-label={`${localizeDefectName(det.class_id)} 상세 검토`} onClick={() => setReviewSession({ eventId: evt.event_id, filter: '전체' })}>상세 검토</button>}
                  </div>
                );
              })}
              {attentionEvents.length === 0 && <div className="defects-empty-state">{currentEvents.length ? '대기 중인 결함이 없습니다' : '발견된 결함 없음'}</div>}
            </div>
            <button className="defect-review-open" type="button" onClick={() => setReviewSession({ filter: pendingCount ? '미검토' : '전체' })}>전체 결함 검토 <span>{currentEvents.length}건 <span aria-hidden="true">↗</span></span></button>
          </div>

        </div>
      </div>

      {reviewSession && <DefectReviewWorkspace
        inspectionName={currentInspection.name}
        events={currentEvents}
        initialFilter={reviewSession.filter}
        initialEventId={reviewSession.eventId}
        onSelect={setSelectedDefectId}
        onSave={saveReview}
        onClose={closeReviewWorkspace}
      />}

      {expandedView && <ExpandedInspectionView
        initialView={expandedView}
        onClose={closeExpandedView}
        recorded={currentInspection.inspection_status === 'complete'}
        pipeline={<Suspense fallback={<div className="viewer-loading-state">3D 뷰어를 불러오는 중…</div>}><ThreeViewer robotPositionM={currentInspection.inspection_status === 'in_progress' ? currentInspection.robot_position_m ?? null : null} defects={viewerDefects} selectedDefectId={selectedDefectId} onSelectDefect={setSelectedDefectId} pointCloudLoading={pointCloudLoading} rangeStartM={currentInspection.start_position_m} rangeEndM={currentInspection.end_position_m} /></Suspense>}
        camera={<CameraViewport date={currentInspection.date} status={streamStatus} recorded={currentInspection.inspection_status === 'complete'} photo={latestPhoto} expanded />}
      />}
      </>
  );
}

function severityTooltip(level: DefectLevel) {
  const criteria: Record<DefectLevel, string> = {
    high: '높음: 신뢰도 80% 이상',
    medium: '보통: 신뢰도 50% 이상 80% 미만',
    low: '낮음: 신뢰도 50% 미만',
  };
  return criteria[level];
}

