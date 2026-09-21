# 공통 계약 1.0

REST의 실행 기준은 FastAPI /docs·/openapi.json입니다. detection-event.schema.json은 수신 이벤트 문서이며 변경 시 backend 모델과 함께 검증합니다.

- captured_at: timezone을 포함한 촬영 시각, 수신 시각 received_at과 다름
- frame_id: 0 이상의 정수. event_id는 재전송에도 유지하는 UUID
- observed_position_m: 촬영 당시 로봇 추정 위치(m), 미수신 null. 결함의 정밀 3D 좌표 아님
- bbox: null 또는 정규화 [x,y,width,height], 범위와 우측/하단 경계가 1 이내
- score: 0~1 모델 점수, 보정된 정확 확률로 주장하지 않음
- source_mode: mock / replay / live. 현재 생성기는 mock만 구현
- model_version: 모델/전처리 배포 버전을 추적할 식별자

WebSocket: {"type":"detection"|"review","event":저장된_이벤트}. DB에 review와 received_at을 추가합니다. 거리 로그와 실제 카메라 이벤트는 후속 이슈에서 확장합니다.

프론트는 이벤트가 없을 때 빈 상태를 표시하며 임의 감지를 생성하지 않습니다.

## 입력과 응답 스키마
- `schemas/detection-event.schema.json`: 생산기가 POST하는 입력 이벤트.
- `schemas/stored-event.schema.json`: 저장 후 `review`와 `received_at`을 포함하는 API 응답.
- `tests/test_contracts.py`가 예제·길이 제한·실제 API 왕복을 검증합니다.
