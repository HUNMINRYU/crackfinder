import { DetectionEvent } from './components/DetectionLogPanel';

export type Inspection = {
  id: string;
  name: string;
  source_mode: string;
};

export const INITIAL_INSPECTIONS: Inspection[] = [
  { id: 'insp-001', name: 'A구역 하수관로 정기검사 01', source_mode: 'mock' },
  { id: 'insp-002', name: 'B구역 곡선 배관 테스트 02', source_mode: 'replay' },
];

export const INITIAL_EVENTS: Record<string, DetectionEvent[]> = {
  'insp-001': [
    {
      event_id: 'evt-101',
      frame_id: 12,
      captured_at: new Date().toISOString(),
      source_mode: 'mock',
      model_version: 'crack-detector-v1.0',
      detections: [{ class_id: '균열(Crack)', score: 0.88 }],
      observed_position_m: -3.2,
      review: { decision: 'pending', note: '' },
    },
    {
      event_id: 'evt-102',
      frame_id: 25,
      captured_at: new Date().toISOString(),
      source_mode: 'mock',
      model_version: 'crack-detector-v1.0',
      detections: [{ class_id: '누수(Leakage)', score: 0.94 }],
      observed_position_m: -1.5,
      review: { decision: 'confirmed', note: '접합부 누수 현상 확인됨' },
    },
    {
      event_id: 'evt-103',
      frame_id: 40,
      captured_at: new Date().toISOString(),
      source_mode: 'mock',
      model_version: 'crack-detector-v1.0',
      detections: [],
      observed_position_m: 0.8,
      review: { decision: 'pending', note: '' },
    },
  ],
  'insp-002': [
    {
      event_id: 'evt-201',
      frame_id: 5,
      captured_at: new Date().toISOString(),
      source_mode: 'replay',
      model_version: 'crack-detector-v1.0',
      detections: [{ class_id: '미세균열', score: 0.65 }],
      observed_position_m: -4.0,
      review: { decision: 'rejected', note: '배관 표면 단순 오염으로 확인' },
    },
  ],
};