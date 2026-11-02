# 공통 계약 1.0

REST의 실행 기준은 FastAPI /docs·/openapi.json입니다. detection-event.schema.json은 수신 이벤트 문서이며 변경 시 backend 모델과 함께 검증합니다.

- captured_at: timezone을 포함한 촬영 시각, 수신 시각 received_at과 다름
- frame_id: 0 이상의 정수. event_id는 재전송에도 유지하는 UUID
- observed_position_m: 촬영 당시 로봇 추정 위치(m), 미수신 null. 결함의 정밀 3D 좌표 아님
- bbox: null 또는 정규화 [x,y,width,height], 범위와 우측/하단 경계가 1 이내
- score: 0~1 모델 점수, 보정된 정확 확률로 주장하지 않음
- source_mode: mock / replay / live. 모의 이벤트와 실제 사진 입력은 분리
- model_version: 모델/전처리 배포 버전을 추적할 식별자

WebSocket: {"type":"detection"|"review","event":저장된_이벤트}. DB에 review와 received_at을 추가합니다. 거리 로그와 실제 카메라 이벤트는 후속 이슈에서 확장합니다.

프론트는 이벤트가 없을 때 빈 상태를 표시하며 임의 감지를 생성하지 않습니다.

## 입력과 응답 스키마
- `schemas/detection-event.schema.json`: 생산기가 POST하는 입력 이벤트.
- `schemas/stored-event.schema.json`: 저장 후 `review`와 `received_at`을 포함하는 API 응답.
- `tests/test_contracts.py`가 예제·길이 제한·실제 API 왕복을 검증합니다.

## 사진 업로드 계약 — 1주차 로컬 구현안

탐지 이벤트 1.0은 바꾸지 않습니다. 아래 사진 계약은 구현·검증 후 팀 검토할 초안이며
팀 전체가 합의했다는 뜻은 아닙니다.

`POST /inspections/{inspection_id}/photos`에 JPEG 바이트를 보냅니다.
`Content-Type: image/jpeg`, 아래 항목은 쿼리 매개변수입니다.

| 항목 | 규칙 |
|---|---|
| `photo_id` | 필수 UUID. 촬영 측이 사진마다 한 번 생성하며, 같은 사진의 재전송에는 같은 번호 사용 |
| `device_id` | 필수 고정 장치 이름. 1~64자 영문 대소문자·숫자·`.`·`_`·`-`, 첫 글자는 영문/숫자. 대소문자 구분 |
| `captured_at` | 필수 시간대 포함 ISO 촬영 시각. 재전송 시 변경하지 않음 |
| `frame_id` | 0 이상의 검사 내 표시 번호. 기본 0. 고유 사진 번호를 대신하지 않음 |
| `camera_name` | 기본 `USB camera`. 1~100자. 같은 장치에 연결한 카메라를 설명하는 이름 |

- 새 `photo_id`: **201**, 응답의 `id`는 입력 `photo_id`와 같습니다.
- 같은 번호·같은 메타데이터·동일 JPEG 원본 바이트: **200**, 처음 저장한 응답을 그대로 반환합니다.
  `received_at`도 바꾸지 않으며 행을 추가하지 않습니다. 시각은 같은 순간인지를 비교합니다.
- 이미 저장된 번호에 다른 장치·검사·촬영 시각·프레임·카메라 이름·JPEG를 보내면 **409**입니다.
- 별도 촬영은 새 번호를 사용합니다. 사진 바이트가 같아도 번호가 다르면 별도 사진입니다.
- `device_id`는 사진의 출처 표시이지 인증 정보가 아닙니다. API는 계속 loopback 전용입니다.
- 기존 장치 정보 없는 사진은 `device_id: null`로 조회합니다. 과거 출처를 추정해서 채우지 않습니다.
- 사진은 `inference_status: not_run`이며, 사진 저장으로 탐지 이벤트를 만들지 않습니다.
- 요청 메타데이터: `schemas/photo-upload.schema.json`, 예제: `examples/photo-upload.json`.
- 저장 응답: `schemas/stored-photo.schema.json`. 실제 HTTP 명세는 `/openapi.json`에서 확인합니다.

## AI 결과와 사진 연결 (2026-10-26)

- 탐지 이벤트에 선택 항목 `photo_id`를 추가했습니다. 값이 있으면 같은 검사에 저장된 사진이어야 하며, 아니면 422입니다.
  `photo_id`가 없는 기존 1.0 이벤트는 저장 응답에도 `photo_id`가 나타나지 않아 재전송 비교가 그대로입니다.
- 사진의 `inference_status`는 `not_run` / `done` / `failed`입니다. `photo_id`가 담긴 이벤트가 저장되면 `done`이 됩니다.
- 분석 실패는 `PUT /photos/{photo_id}/analysis`에 `{"status":"failed","model_version","error"}`로 기록합니다. 이미 `done`인 사진은 409로 거부합니다.
- `GET /photos?inference_status=not_run`으로 분석 대기 사진만 조회합니다. 업로드 응답(영수증)은 바뀌지 않으며, 현재 상태는 조회 시 합쳐서 보여줍니다.
- 묶음 클래스(AI 파트 C안 등)는 팀 결정 전이라 아직 필드를 두지 않았습니다. `class_id`에는 모델 원본 코드(예: `CR`)를 그대로 저장합니다.

## 장면 상태 분리와 위치 기록 (2026-11-02)

- 저장 응답에 `defect_count`가 붙습니다. `IN`(관 내부)·`PJ`(정상 이음부)·`OUT`(관 외부)는 결함이 아닌 장면 상태라 세지 않습니다.
  `defect_count`가 0인 이벤트는 웹의 검토 대기·완료 수에서 빠집니다. 조회할 때 계산하므로 이전에 저장한 이벤트에도 적용됩니다.
- 탐지 이벤트에 선택 항목 `position: {s_m, source, est_error_m}`을 추가했습니다.
  `s_m`은 관 입구부터의 거리(m), `source`는 `marker`(표식 인식) / `interpolated`(표식 사이 보간) / `wheel` / `cable`, `est_error_m`은 추정 오차(모르면 null)입니다.
  `position`을 보낼 때는 `observed_position_m`이 `s_m`과 같아야 합니다(다르면 422). 없으면 응답에 `position` 키가 나타나지 않습니다.
- 아직 위치를 계산해 넣는 생산자(표식 인식)는 없습니다. 분석 프로그램은 지금 `position` 없이 저장합니다.
- AI 파트 C안(묶음 이름)이 정해지면 같은 방식으로 조회 시 묶음 이름을 붙일 예정입니다.

## 검사 정보·상태·삭제와 보수 판정 (2026-11-02, 3D 대시보드 연결)

- `POST /inspections`에 선택 항목을 추가했습니다: `inspection_status`(scheduled / in_progress / complete, 기본 in_progress), `location`, `scheduled_at`(시간대 포함), `start_position_m`, `end_position_m`(시작보다 커야 함), `assignee`, `robot_id`, `inspection_type`(정기·긴급·정밀), `diameter_mm`, `material`, `memo`.
- `PATCH /inspections/{id}` `{"inspection_status": ...}`로 상태를 바꿉니다. `DELETE /inspections/{id}`는 검사와 그 이벤트·사진·분석 기록을 함께 지웁니다(204, 없으면 404).
- 검토 판정에 `repair_needed`(보수 필요), `repair_done`(보수 완료)을 추가했습니다.

**호출부 변경:** 과거 사진 업로드 호출에는 `photo_id`, `device_id`가 없었습니다.
이제 두 항목이 빠지면 422이며, 촬영 CLI에는 `--device-id`를 명시해야 합니다.
기존 저장 데이터는 유지되지만 예전 클라이언트 코드는 새 계약에 맞춰 갱신해야 합니다.
재전송 대기 사진의 영구 보관·자동 복구는 2주차 범위로 남겨둡니다.
