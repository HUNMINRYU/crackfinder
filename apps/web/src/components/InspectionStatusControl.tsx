/** 검사 상태를 명시적으로 선택하도록 하여 우발적인 상태 변경을 줄입니다. */
import type { Inspection } from '../mockData';

type Status = Inspection['inspection_status'];
export default function InspectionStatusControl({ value, onChange }: { value: Status; onChange: (value: Status) => void }) {
  return <label className={`inspection-status-control ${value}`}>
    <span>검사 상태</span>
    <select aria-label="검사 상태 변경" value={value} onChange={(event) => onChange(event.target.value as Status)}>
      <option value="scheduled">예정</option><option value="in_progress">진행 중</option><option value="complete">완료</option>
    </select>
  </label>;
}
