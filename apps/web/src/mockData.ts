/** API 없이 검사 흐름을 확인할 수 있도록 화면에 제공하는 목업 데이터입니다. */
import { DetectionEvent } from './components/DetectionLogPanel';

export type Inspection = {
  id: string;
  name: string;
  source_mode: string;
  location: string;
  date: string;
  start_position_m: number;
  end_position_m: number;
  /** 현재 관로 안에서 로봇이 위치한 거리이며, 결함 좌표와 별도로 관리합니다. */
  robot_position_m?: number;
  assignee: string;
  robot_id: string;
  stream_status: 'live' | 'connecting' | 'offline';
  inspection_status: 'scheduled' | 'in_progress' | 'complete';
  inspection_type: '정기' | '긴급' | '정밀';
  diameter_mm: number;
  material: string;
  memo: string;
};

// 첫 화면에서 연결 상태, 진행 상태, 검사 유형별 예시를 모두 확인할 수 있게 구성합니다.
export const INITIAL_INSPECTIONS: Inspection[] = [
  {
    id: 'insp-001',
    name: 'A구역 하수관로 정기검사 01',
    source_mode: 'live',
    location: 'A구역 하수관로',
    date: '2026.10.25 14:32',
    start_position_m: 0,
    end_position_m: 12.5,
    robot_position_m: 6.25,
    assignee: '현장 점검팀',
    robot_id: 'CF-RB-01',
    stream_status: 'connecting',
    inspection_status: 'in_progress', inspection_type: '정기', diameter_mm: 800, material: '콘크리트', memo: '',
  },
  {
    id: 'insp-002',
    name: 'B구역 하수관로 정기검사 02',
    source_mode: 'mock',
    location: 'B구역 하수관로',
    date: '2026.10.24 15:20',
    start_position_m: 0,
    end_position_m: 9.8,
    assignee: '김민서',
    robot_id: 'CF-RB-02',
    stream_status: 'offline',
    inspection_status: 'complete', inspection_type: '정기', diameter_mm: 600, material: '철근 콘크리트', memo: '',
  },
  {
    id: 'insp-003',
    name: 'C구역 하수관로 긴급검사 01',
    source_mode: 'mock',
    location: 'C구역 하수관로',
    date: '2026.10.23 10:05',
    start_position_m: 0,
    end_position_m: 15,
    assignee: '박지훈',
    robot_id: 'CF-RB-03',
    stream_status: 'connecting',
    inspection_status: 'complete', inspection_type: '긴급', diameter_mm: 1000, material: '콘크리트', memo: '',
  },
];

// 검사 ID와 둘레 방향(clock, 12시 기준)을 목록·3D·2D 화면이 공통으로 사용합니다.
export const INITIAL_EVENTS: Record<string, DetectionEvent[]> = {
  'insp-001': [
    {
      event_id: 'evt-1',
      frame_id: 12,
      captured_at: new Date().toISOString(),
      source_mode: 'live',
      model_version: 'v1',
      detections: [{ class_id: '균열(Crack)', score: 0.95 }],
      observed_position_m: 3.20,
      clock: 2,
      review: { decision: 'pending', note: '' },
    },
    {
      event_id: 'evt-2',
      frame_id: 45,
      captured_at: new Date().toISOString(),
      source_mode: 'live',
      model_version: 'v1',
      detections: [{ class_id: '누수(Leakage)', score: 0.65 }],
      observed_position_m: 7.45,
      clock: 6,
      review: { decision: 'pending', note: '' },
    },
    {
      event_id: 'evt-3',
      frame_id: 88,
      captured_at: new Date().toISOString(),
      source_mode: 'live',
      model_version: 'v1',
      detections: [{ class_id: '표면 손상', score: 0.30 }],
      observed_position_m: 10.12,
      clock: 9,
      review: { decision: 'pending', note: '' },
    },
  ],
  'insp-002': [
    {
      event_id: 'evt-4',
      frame_id: 24,
      captured_at: new Date().toISOString(),
      source_mode: 'mock',
      model_version: 'v1',
      detections: [{ class_id: '누수(Leakage)', score: 0.72 }],
      observed_position_m: 2.85,
      clock: 4,
      review: { decision: 'pending', note: '' },
    },
    {
      event_id: 'evt-5',
      frame_id: 68,
      captured_at: new Date().toISOString(),
      source_mode: 'mock',
      model_version: 'v1',
      detections: [{ class_id: '표면 손상', score: 0.34 }],
      observed_position_m: 8.1,
      clock: 10,
      review: { decision: 'pending', note: '' },
    },
  ],
  'insp-003': [
    {
      event_id: 'evt-6',
      frame_id: 17,
      captured_at: new Date().toISOString(),
      source_mode: 'mock',
      model_version: 'v1',
      detections: [{ class_id: '균열(Crack)', score: 0.91 }],
      observed_position_m: 11.4,
      clock: 3,
      review: { decision: 'pending', note: '' },
    },
  ],
};
