/** 여러 결함을 상태별로 찾아 사진·메모·판정을 연속 검토하는 팝업입니다. */
import { useEffect, useRef, useState } from 'react';
import type { DetectionEvent } from './DetectionLogPanel';
import AnnotatedPhoto from './AnnotatedPhoto';
import { getDefectLabel, getDefectSeverity, getReviewStatus, REVIEW_STATUSES, REVIEW_TONES, type ReviewFilter, type ReviewStatus } from '../utils/defectReview';

interface Props {
  inspectionName: string;
  events: DetectionEvent[];
  initialFilter: ReviewFilter;
  initialEventId?: string;
  onSelect: (id: string | null) => void;
  onSave: (eventId: string, status: ReviewStatus, note: string) => Promise<void>;
  onClose: () => void;
}

export default function DefectReviewWorkspace({ inspectionName, events, initialFilter, initialEventId, onSelect, onSave, onClose }: Props) {
  const [filter, setFilter] = useState<ReviewFilter>(initialFilter);
  const [selectedId, setSelectedId] = useState<string | null>(initialEventId ?? null);
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const [showDetail, setShowDetail] = useState(Boolean(initialEventId));
  const [saving, setSaving] = useState(false);
  const [feedback, setFeedback] = useState('');
  const [error, setError] = useState('');
  const dialogRef = useRef<HTMLElement>(null);
  const savingRef = useRef(false);
  const focusAfterSaveRef = useRef(false);
  const detailHeadingRef = useRef<HTMLHeadingElement>(null);
  const ordered = [...events].filter((event) => event.detections.length).sort((a, b) => (b.detections[0]?.score ?? 0) - (a.detections[0]?.score ?? 0));
  const visible = ordered.filter((event) => filter === '전체' || getReviewStatus(event) === filter);
  const active = visible.find((event) => event.event_id === selectedId) ?? visible[0] ?? null;
  const activeId = active?.event_id ?? null;
  const activeStatus = active ? getReviewStatus(active) : '미검토';
  const pendingCount = ordered.filter((event) => getReviewStatus(event) === '미검토').length;
  const activeIndex = visible.findIndex((event) => event.event_id === activeId);
  const note = active ? drafts[active.event_id] ?? active.review.note : '';

  useEffect(() => { onSelect(activeId); }, [activeId, onSelect]);
  useEffect(() => { savingRef.current = saving; }, [saving]);
  useEffect(() => {
    if (saving || !focusAfterSaveRef.current) return;
    focusAfterSaveRef.current = false;
    // 저장 뒤 비활성화된 버튼에 포커스가 사라지지 않도록 새 상세 또는 현재 필터로 옮깁니다.
    if (activeId) detailHeadingRef.current?.focus();
    else dialogRef.current?.querySelector<HTMLButtonElement>('.defect-workspace-filters button[aria-pressed="true"]')?.focus();
  }, [activeId, saving]);
  useEffect(() => {
    const previousFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    dialogRef.current?.querySelector<HTMLButtonElement>('button')?.focus();
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') { if (!savingRef.current) onClose(); return; }
      if (event.key !== 'Tab') return;
      const controls = [...(dialogRef.current?.querySelectorAll<HTMLElement>('button:not(:disabled), textarea:not(:disabled), [tabindex="0"]') ?? [])].filter((element) => element.getClientRects().length);
      const first = controls[0]; const last = controls[controls.length - 1];
      if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last?.focus(); }
      else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first?.focus(); }
    };
    document.addEventListener('keydown', onKeyDown);
    return () => { document.body.style.overflow = previousOverflow; document.removeEventListener('keydown', onKeyDown); previousFocus?.focus(); };
  }, [onClose]);

  const save = async (status: ReviewStatus) => {
    if (!active || saving) return;
    setSaving(true); setError('');
    try {
      await onSave(active.event_id, status, note);
      // 현재 필터에서 빠지는 항목은 다음 대기 항목으로 넘겨 검토 흐름을 이어갑니다.
      const movesOut = filter !== '전체' && status !== filter;
      const next = visible[activeIndex + 1] ?? visible[activeIndex - 1] ?? null;
      focusAfterSaveRef.current = true;
      if (movesOut) { setSelectedId(next?.event_id ?? null); if (!next) setShowDetail(false); }
      setFeedback(`${getDefectLabel(active.detections[0]?.class_id ?? '')} · 프레임 #${active.frame_id} ${status} 저장${movesOut && next ? '. 다음 결함을 열었습니다.' : '.'}`);
    } catch { setError('저장하지 못했습니다. 입력한 메모는 유지됩니다. 다시 시도해 주세요.'); }
    finally { setSaving(false); }
  };
  const changeFilter = (value: ReviewFilter) => { setFilter(value); setSelectedId(null); setShowDetail(false); setError(''); };
  const choose = (eventId: string) => { setSelectedId(eventId); setShowDetail(true); setError(''); };

  return <div className="defect-workspace-backdrop" onMouseDown={(event) => { if (!saving && event.target === event.currentTarget) onClose(); }}>
    <section className={`defect-workspace${showDetail ? ' is-detail' : ''}`} ref={dialogRef} role="dialog" aria-modal="true" aria-labelledby="defect-workspace-title">
      <header className="defect-workspace-header">
        <div><h2 id="defect-workspace-title">결함 검토</h2><p>{inspectionName}</p></div>
        <span className="defect-workspace-progress">전체 {ordered.length}건 · 미검토 {pendingCount}건</span>
        <button type="button" className="defect-workspace-close" aria-label="결함 검토 닫기" disabled={saving} onClick={onClose}>×</button>
      </header>
      <div className="defect-workspace-filters" role="group" aria-label="결함 검토 상태 필터">
        {(['전체', ...REVIEW_STATUSES] as const).map((status) => <button type="button" key={status} disabled={saving} aria-pressed={filter === status} onClick={() => changeFilter(status)}>{status}<span>{status === '전체' ? ordered.length : ordered.filter((event) => getReviewStatus(event) === status).length}</span></button>)}
      </div>
      <div className="defect-workspace-body">
        <aside className="defect-workspace-list" aria-label="검토할 결함 목록">
          <div className="defect-workspace-list-heading"><strong>{filter} {visible.length}건</strong><span>AI 신뢰도순</span></div>
          <div className="defect-workspace-list-items">
            {visible.map((event) => { const detection = event.detections[0]; const severity = getDefectSeverity(detection.score); const status = getReviewStatus(event);
              return <button type="button" key={event.event_id} disabled={saving} className="defect-workspace-item" aria-pressed={activeId === event.event_id} aria-label={`${getDefectLabel(detection.class_id)} 프레임 ${event.frame_id} 검토`} onClick={() => choose(event.event_id)}>
                <span className="defect-workspace-item-main"><strong>{getDefectLabel(detection.class_id)}</strong><span className={`defect-review-badge ${REVIEW_TONES[status]}`}>{status}</span></span>
                <span className="defect-workspace-item-position">{event.observed_position_m?.toFixed(2) ?? '—'} m · {event.clock}시 방향 <span>#{event.frame_id}</span></span>
                <span className="defect-workspace-item-meta"><span className={`risk-tag ${severity.level}`}>{severity.label}</span><span>AI 신뢰도 {(detection.score * 100).toFixed(0)}%</span></span>
              </button>;
            })}
            {!visible.length && <div className="defect-workspace-empty"><strong>{filter === '미검토' ? '미검토 결함이 없습니다' : `${filter} 항목이 없습니다`}</strong><p>{ordered.length ? '다른 상태를 선택해 검토 기록을 확인하세요.' : '탐지된 결함이 없습니다.'}</p></div>}
          </div>
        </aside>
        <section className="defect-workspace-detail" aria-label="선택한 결함 상세">
          {active ? <>
            <header className="defect-workspace-detail-header"><button className="defect-workspace-back" type="button" disabled={saving} onClick={() => setShowDetail(false)}>← 목록</button><h3 ref={detailHeadingRef} tabIndex={-1}>{getDefectLabel(active.detections[0]?.class_id ?? '')} <span>프레임 #{active.frame_id}</span></h3><span className="defect-workspace-pager">{activeIndex + 1} / {visible.length}</span></header>
            <div className="defect-workspace-detail-scroll">
              {active.photo_url
                ? <div className="defect-workspace-image"><AnnotatedPhoto src={active.photo_url} alt={`${getDefectLabel(active.detections[0]?.class_id ?? '')} 프레임 #${active.frame_id} 원본 사진`} boxes={active.detections} /></div>
                : <div className="defect-workspace-image" role="img" aria-label="원본 프레임 이미지 없음"><span>원본 프레임이 없습니다</span></div>}
              <dl className="defect-workspace-facts"><div><dt>위치</dt><dd>{active.observed_position_m?.toFixed(2) ?? '—'} m · {active.clock}시 방향</dd></div><div><dt>AI 신뢰도</dt><dd>{((active.detections[0]?.score ?? 0) * 100).toFixed(0)}%</dd></div><div><dt>심각도</dt><dd>{getDefectSeverity(active.detections[0]?.score ?? 0).label}</dd></div><div><dt>검토 상태</dt><dd><span className={`defect-review-badge ${REVIEW_TONES[activeStatus]}`}>{activeStatus}</span></dd></div></dl>
              <div className="defect-workspace-memo"><label htmlFor="defect-workspace-note">작업자 메모</label><textarea id="defect-workspace-note" value={note} disabled={saving} placeholder="검토 내용이나 조치 사항을 입력하세요" onChange={(event) => setDrafts((previous) => ({ ...previous, [active.event_id]: event.target.value }))} /><button type="button" disabled={saving || note === active.review.note} onClick={() => void save(activeStatus)}>메모 저장</button></div>
            </div>
            <footer className="defect-workspace-decision">
              <div className="defect-workspace-decision-heading"><span>{saving ? '저장 중…' : filter === '미검토' ? '판정하면 다음 미검토 결함으로 이동합니다' : '판정을 선택하면 메모와 함께 저장합니다'}</span>{activeStatus !== '미검토' && <button type="button" disabled={saving} onClick={() => void save('미검토')}>미검토로 되돌리기</button>}</div>
              <div className="defect-workspace-actions">{REVIEW_STATUSES.filter((status) => status !== '미검토').map((status) => <button key={status} type="button" disabled={saving} className={REVIEW_TONES[status]} aria-pressed={activeStatus === status} onClick={() => void save(status)}>{status}</button>)}</div>
              {error && <p role="alert" className="defect-workspace-error">{error}</p>}
            </footer>
          </> : <div className="defect-workspace-empty"><strong>검토할 결함이 없습니다</strong><p>목록 위의 상태 필터에서 다른 항목을 확인할 수 있습니다.</p><button type="button" onClick={() => changeFilter('전체')}>전체 결함 보기</button></div>}
        </section>
      </div>
      <p className="defect-workspace-feedback" role="status" aria-live="polite">{feedback || '검토 기록은 상태별 목록에서 다시 확인하고 변경할 수 있습니다.'}</p>
    </section>
  </div>;
}
