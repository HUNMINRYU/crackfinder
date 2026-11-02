/** 화면 컴포넌트가 공유하는 검사 정보 형식입니다. 실제 값은 api/crackfinder.ts가 백엔드 응답을 이 형식으로 바꿔 채웁니다. */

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
