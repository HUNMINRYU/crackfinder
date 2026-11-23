/** 백엔드 API 호출과, 응답을 화면 형식(Inspection·DetectionEvent)으로 바꾸는 변환을 한곳에 모읍니다. */
import type { Inspection } from '../mockData';
import type { DetectionEvent } from '../components/DetectionLogPanel';
import { DECISION_TO_STATUS, STATUS_TO_DECISION, type ReviewStatus } from '../utils/defectReview';

export const API_BASE = (import.meta.env.VITE_API_URL || 'http://127.0.0.1:8000').replace(/\/$/, '');

// 정상 관 내부·정상 이음부·관 외부는 결함이 아닌 장면 상태라 결함 목록과 3D 표시에서 뺍니다(백엔드 defect_count와 같은 기준).
const SCENE_CLASSES = new Set(['IN', 'PJ', 'OUT']);
// 최근 저장 사진이 이 시간 안에 들어왔을 때만 로봇 연결을 '연결됨'으로 봅니다.
const LIVE_WINDOW_MS = 15_000;

type ApiInspection = {
  id: string; name: string; source_mode: string; created_at: string;
  inspection_status?: Inspection['inspection_status']; location?: string | null; scheduled_at?: string | null;
  start_position_m?: number | null; end_position_m?: number | null; assignee?: string | null; robot_id?: string | null;
  inspection_type?: Inspection['inspection_type'] | null; diameter_mm?: number | null; material?: string | null; memo?: string | null;
};
type ApiEvent = {
  event_id: string; frame_id: number; captured_at: string; source_mode: DetectionEvent['source_mode']; model_version: string;
  detections: { class_id: string; score: number; bbox: [number, number, number, number] | null }[];
  observed_position_m: number | null; photo_id?: string; defect_count: number;
  review: { decision: keyof typeof DECISION_TO_STATUS; note: string };
};
type ApiPhoto = { id: string; captured_at: string; received_at: string; image_url: string; device_id: string | null };
export type LatestPhoto = { url: string; captured_at: string };
export type BackendSnapshot = { inspections: Inspection[]; eventsMap: Record<string, DetectionEvent[]>; latestPhotos: Record<string, LatestPhoto> };

async function request<T>(route: string, init?: RequestInit): Promise<T> {
  const response = await fetch(API_BASE + route, { ...init, signal: AbortSignal.timeout(8000), headers: { 'Content-Type': 'application/json', ...init?.headers } });
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  return (response.status === 204 ? undefined : await response.json()) as T;
}

// 화면은 'YYYY.MM.DD HH:mm' 형식의 현지 시각을 씁니다.
function formatDate(iso: string) {
  const date = new Date(iso);
  const pad = (value: number) => String(value).padStart(2, '0');
  return `${date.getFullYear()}.${pad(date.getMonth() + 1)}.${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

// 카메라가 관 중심에서 정면을 본다고 가정해 박스 중심이 화면 중심에서 어느 쪽에 있는지를 시계 방향(12시=위)으로 바꿉니다.
// 정확한 둘레 위치는 깊이 정보로 다시 계산해야 하며, 박스가 없거나 중심에 있으면 12시로 둡니다.
function clockFromBox(bbox: ApiEvent['detections'][number]['bbox']) {
  if (!bbox) return 12;
  const dx = bbox[0] + bbox[2] / 2 - 0.5;
  const dy = bbox[1] + bbox[3] / 2 - 0.5;
  if (Math.hypot(dx, dy) < 0.05) return 12;
  const degrees = (Math.atan2(dx, -dy) * 180 / Math.PI + 360) % 360;
  return Math.round(degrees / 30) % 12 || 12;
}

function toEvent(event: ApiEvent): DetectionEvent | null {
  const defects = event.detections.filter((detection) => !SCENE_CLASSES.has(detection.class_id)).sort((a, b) => b.score - a.score);
  if (event.defect_count === 0 || defects.length === 0) return null;
  return {
    event_id: event.event_id, frame_id: event.frame_id, captured_at: event.captured_at, source_mode: event.source_mode,
    model_version: event.model_version, detections: defects.map(({ class_id, score, bbox }) => ({ class_id, score, bbox })),
    observed_position_m: event.observed_position_m, clock: clockFromBox(defects[0].bbox), review: event.review,
    review_status: DECISION_TO_STATUS[event.review.decision],
    photo_url: event.photo_id ? `${API_BASE}/photos/${event.photo_id}/image` : undefined,
  };
}

function toInspection(inspection: ApiInspection, events: ApiEvent[], photo: ApiPhoto | undefined): Inspection {
  const positions = events.flatMap((event) => event.observed_position_m == null ? [] : [event]);
  // 로봇 위치는 결함과 별개로, 위치가 기록된 가장 최근 촬영 시점의 값을 씁니다.
  const latest = [...positions].sort((a, b) => b.captured_at.localeCompare(a.captured_at))[0];
  const status = inspection.inspection_status ?? 'in_progress';
  const recent = photo ? Date.now() - Date.parse(photo.received_at) < LIVE_WINDOW_MS : false;
  const stream_status: Inspection['stream_status'] = status === 'complete' ? 'offline' : recent ? 'live' : photo ? 'offline' : 'connecting';
  return {
    id: inspection.id, name: inspection.name, source_mode: inspection.source_mode,
    location: inspection.location ?? '위치 미입력', date: formatDate(inspection.scheduled_at ?? inspection.created_at),
    start_position_m: inspection.start_position_m ?? 0,
    // 구간을 입력하지 않은 예전 검사는 관측된 위치가 모두 보이도록 끝 위치를 정합니다.
    end_position_m: inspection.end_position_m ?? Math.max(10, ...positions.map((event) => event.observed_position_m ?? 0)),
    robot_position_m: latest?.observed_position_m ?? undefined,
    assignee: inspection.assignee ?? '', robot_id: inspection.robot_id ?? photo?.device_id ?? '미지정', stream_status,
    inspection_status: status, inspection_type: inspection.inspection_type ?? '정기',
    diameter_mm: inspection.diameter_mm ?? 0, material: inspection.material ?? '미입력', memo: inspection.memo ?? '',
  };
}

export async function loadSnapshot(): Promise<BackendSnapshot> {
  const inspections = await request<ApiInspection[]>('/inspections');
  const rows = await Promise.all(inspections.map(async (inspection) => {
    const id = encodeURIComponent(inspection.id);
    const [events, photos] = await Promise.all([
      request<ApiEvent[]>(`/events?inspection_id=${id}&limit=200`),
      // 사진 업로드는 실제 촬영(live) 검사에만 있으므로 다른 검사는 조회하지 않습니다.
      inspection.source_mode === 'live' ? request<ApiPhoto[]>(`/photos?inspection_id=${id}&limit=1`) : Promise.resolve([]),
    ]);
    return { inspection, events, photo: photos[0] };
  }));
  return {
    inspections: rows.map(({ inspection, events, photo }) => toInspection(inspection, events, photo)),
    eventsMap: Object.fromEntries(rows.map(({ inspection, events }) => [inspection.id, events.flatMap((event) => toEvent(event) ?? [])])),
    latestPhotos: Object.fromEntries(rows.flatMap(({ inspection, photo }) => photo ? [[inspection.id, { url: API_BASE + photo.image_url, captured_at: photo.captured_at }]] : [])),
  };
}

// 화면에서 등록하는 검사는 로봇이 실제 사진을 올릴 검사이므로 live로 만듭니다.
export async function createInspection(form: Inspection): Promise<{ id: string }> {
  const scheduledAt = new Date(form.date.replace(' ', 'T').replaceAll('.', '-'));
  return request<{ id: string }>('/inspections', { method: 'POST', body: JSON.stringify({
    name: form.name, source_mode: 'live', inspection_status: form.inspection_status, location: form.location,
    scheduled_at: Number.isNaN(scheduledAt.getTime()) ? null : scheduledAt.toISOString(),
    start_position_m: form.start_position_m, end_position_m: form.end_position_m, assignee: form.assignee || null,
    robot_id: form.robot_id || null, inspection_type: form.inspection_type, diameter_mm: form.diameter_mm || null,
    material: form.material || null, memo: form.memo || null,
  }) });
}

export function updateInspectionStatus(inspectionId: string, status: Inspection['inspection_status']) {
  return request(`/inspections/${encodeURIComponent(inspectionId)}`, { method: 'PATCH', body: JSON.stringify({ inspection_status: status }) });
}

export function deleteInspection(inspectionId: string) {
  return request(`/inspections/${encodeURIComponent(inspectionId)}`, { method: 'DELETE' });
}

export function saveReview(eventId: string, status: ReviewStatus, note: string) {
  return request(`/events/${encodeURIComponent(eventId)}/review`, { method: 'PATCH', body: JSON.stringify({ decision: STATUS_TO_DECISION[status], note }) });
}
