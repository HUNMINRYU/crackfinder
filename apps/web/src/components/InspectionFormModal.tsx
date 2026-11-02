/** 검사 등록 입력, 유효성 검사와 대화상자 포커스를 관리합니다. */
import React, { useEffect, useRef, useState } from 'react';
import type { Inspection } from '../mockData';

type Props = { isOpen: boolean; onClose: () => void; onCreate: (inspection: Inspection, saveOnly: boolean) => void };
export default function InspectionFormModal({ isOpen, onClose, onCreate }: Props) {
  const [inspectionFormError, setInspectionFormError] = useState('');
  const [showAdditionalFields, setShowAdditionalFields] = useState(false);
  const [isInspectionNameEdited, setIsInspectionNameEdited] = useState(false);
  const [formErrors, setFormErrors] = useState<Record<string, string>>({});
  const firstFormInputRef = useRef<HTMLInputElement>(null);
  const formModalRef = useRef<HTMLElement>(null);
  const [inspectionForm, setInspectionForm] = useState(() => createEmptyInspectionForm());
  // 등록 대화상자가 열린 동안 키보드 포커스가 대화상자 안에 머물도록 합니다.
  useEffect(() => {
    if (!isOpen) return;
    setInspectionFormError('');
    setFormErrors({});
    setIsInspectionNameEdited(false);
    const previousFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    // 태블릿에서 가상 키보드가 갑자기 열리지 않도록 자동 포커스는 데스크톱에만 적용합니다.
    if (window.matchMedia('(min-width: 1025px)').matches) firstFormInputRef.current?.focus();
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') { onClose(); return; }
      if (event.key !== 'Tab' || !formModalRef.current) return;
      const focusable = [...formModalRef.current.querySelectorAll<HTMLElement>('button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled])')];
      if (!focusable.length) return;
      const first = focusable[0]; const last = focusable[focusable.length - 1];
      if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last.focus(); }
      else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first.focus(); }
    };
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('keydown', onKeyDown);
      if (previousFocus?.isConnected) previousFocus.focus();
    };
  }, [isOpen, onClose]);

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
      window.requestAnimationFrame(() => formModalRef.current?.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus());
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
    onCreate(newInspection, saveOnly);
    setInspectionForm(createEmptyInspectionForm());
  };

  if (!isOpen) return null;
  return (
        
          <div className="inspection-form-backdrop" onMouseDown={(event) => {
            if (event.target === event.currentTarget) onClose();
          }}>
            <section className="inspection-form-modal" ref={formModalRef} role="dialog" aria-modal="true" aria-labelledby="inspection-form-title">
              <header className="inspection-form-header">
                <div><h2 id="inspection-form-title">새 검사 등록</h2></div>
                <button className="review-modal-close" type="button" title="닫기" onClick={() => onClose()} aria-label="등록 창 닫기">✕</button>
              </header>
              <p className="inspection-form-description">관로와 담당 정보를 입력해 검사를 준비합니다.</p>
              <form noValidate onSubmit={handleCreateInspection}>
                {/* 추가 정보가 열려도 등록 버튼은 고정하고 입력 영역만 스크롤합니다. */}
                <div className="inspection-form-scroll">
                <div className="inspection-form-grid">
                  <label className="form-field form-field-wide"><span className="form-field-label">검사 이름 <b>*</b></span><input ref={firstFormInputRef} name="inspectionName" autoComplete="off" required aria-invalid={Boolean(formErrors.name)} aria-describedby={formErrors.name ? 'inspection-name-error' : undefined} value={inspectionForm.name} onChange={(event) => { setIsInspectionNameEdited(true); setInspectionForm((previous) => ({ ...previous, name: event.target.value })); }} placeholder="위치를 입력하면 이름을 제안합니다" />{formErrors.name && <small id="inspection-name-error" className="field-error">{formErrors.name}</small>}</label>
                  <label className="form-field"><span className="form-field-label">위치 <b>*</b></span><input name="inspectionLocation" autoComplete="off" required aria-invalid={Boolean(formErrors.location)} aria-describedby={formErrors.location ? 'inspection-location-error' : undefined} value={inspectionForm.location} onChange={(event) => setInspectionForm((previous) => ({ ...previous, location: event.target.value, name: isInspectionNameEdited ? previous.name : `${event.target.value} ${previous.inspection_type}검사 01` }))} placeholder="예: A구역 하수관로" />{formErrors.location && <small id="inspection-location-error" className="field-error">{formErrors.location}</small>}</label>
                  <label className="form-field"><span className="form-field-label">검사일 <b>*</b></span><input type="datetime-local" name="inspectionDate" autoComplete="off" required aria-invalid={Boolean(formErrors.date)} aria-describedby={formErrors.date ? 'inspection-date-error' : undefined} className="styled-date-input" value={inspectionForm.date} onChange={(event) => setInspectionForm((previous) => ({ ...previous, date: event.target.value }))} />{formErrors.date && <small id="inspection-date-error" className="field-error">{formErrors.date}</small>}</label>
                  <div className="form-field form-field-wide">
                    <span>검사 구간 (m) <b>*</b></span>
                    <div className="inspection-range-inputs">
                      <label><small>시작</small><span className="unit-input"><input type="number" name="startPositionM" autoComplete="off" min="0" step="0.1" required aria-invalid={Boolean(formErrors.start_position_m)} aria-describedby={formErrors.start_position_m ? 'inspection-start-error' : undefined} value={inspectionForm.start_position_m} onChange={(event) => setInspectionForm((previous) => ({ ...previous, start_position_m: event.target.value }))} /><i>m</i></span>{formErrors.start_position_m && <small id="inspection-start-error" className="field-error">{formErrors.start_position_m}</small>}</label>
                      <span>~</span>
                      <label><small>종료</small><span className="unit-input"><input type="number" name="endPositionM" autoComplete="off" min="0.1" step="0.1" required aria-invalid={Boolean(formErrors.end_position_m)} aria-describedby={formErrors.end_position_m ? 'inspection-end-error' : undefined} value={inspectionForm.end_position_m} onChange={(event) => setInspectionForm((previous) => ({ ...previous, end_position_m: event.target.value }))} /><i>m</i></span>{formErrors.end_position_m && <small id="inspection-end-error" className="field-error">{formErrors.end_position_m}</small>}</label>
                    </div>
                  </div>
                  <label className="form-field">담당자<input name="assignee" autoComplete="off" list="assignee-options" value={inspectionForm.assignee} onChange={(event) => setInspectionForm((previous) => ({ ...previous, assignee: event.target.value }))} placeholder="담당자 이름 또는 팀" /><datalist id="assignee-options"><option value="현장 점검팀" /><option value="김민서" /><option value="박지훈" /></datalist></label>
                  <label className="form-field"><span className="form-field-label">로봇 ID <b>*</b></span><select name="robotId" autoComplete="off" required aria-invalid={Boolean(formErrors.robot_id)} aria-describedby={formErrors.robot_id ? 'inspection-robot-error' : undefined} value={inspectionForm.robot_id} onChange={(event) => setInspectionForm((previous) => ({ ...previous, robot_id: event.target.value }))}><option value="">로봇 선택</option><option value="CF-RB-01">CF-RB-01 · 연결 중</option><option value="CF-RB-02">CF-RB-02 · 오프라인</option><option value="CF-RB-03">CF-RB-03 · 연결 중</option><option value="CF-RB-04">CF-RB-04 · 연결됨</option></select>{inspectionForm.robot_id === 'CF-RB-02' && <small className="field-warning">선택한 로봇은 오프라인 상태입니다.</small>}{formErrors.robot_id && <small id="inspection-robot-error" className="field-error">{formErrors.robot_id}</small>}</label>
                </div>
                <button className="additional-fields-toggle" type="button" aria-expanded={showAdditionalFields} onClick={() => setShowAdditionalFields((value) => !value)}>추가 정보 <span>{showAdditionalFields ? '−' : '+'}</span></button>
                {showAdditionalFields && <div className="inspection-form-grid additional-fields"><label className="form-field">검사 유형<select value={inspectionForm.inspection_type} onChange={(event) => setInspectionForm((previous) => ({ ...previous, inspection_type: event.target.value as Inspection['inspection_type'], name: isInspectionNameEdited ? previous.name : `${previous.location} ${event.target.value}검사 01` }))}><option>정기</option><option>긴급</option><option>정밀</option></select></label><label className="form-field">관 직경<select value={inspectionForm.diameter_mm} onChange={(event) => setInspectionForm((previous) => ({ ...previous, diameter_mm: event.target.value }))}><option value="600">600 mm</option><option value="800">800 mm</option><option value="1000">1,000 mm</option><option value="1200">1,200 mm</option></select></label><label className="form-field">관 재질<select value={inspectionForm.material} onChange={(event) => setInspectionForm((previous) => ({ ...previous, material: event.target.value }))}><option>콘크리트</option><option>철근 콘크리트</option><option>PVC</option><option>주철</option></select></label><label className="form-field form-field-wide">메모<textarea value={inspectionForm.memo} onChange={(event) => setInspectionForm((previous) => ({ ...previous, memo: event.target.value }))} placeholder="현장 특이사항" /></label></div>}
                {inspectionFormError && <p className="inspection-form-error" role="alert">{inspectionFormError}</p>}
                </div>
                <footer className="inspection-form-actions">
                  <button className="inspection-form-cancel" type="button" onClick={() => onClose()}>취소</button>
                  <button className="inspection-form-cancel" type="submit" value="save">등록만 하기</button>
                  <button className="main-add-button" type="submit" value="open">등록하고 검사 화면 열기</button>
                </footer>
              </form>
            </section>
          </div>
  );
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
