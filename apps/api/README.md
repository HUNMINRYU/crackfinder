# CrackFinder API: 로컬 개발 전용

**LOCAL LOOPBACK DEVELOPMENT ONLY. 인증 없음. 외부/LAN 공개 금지.**
실제 카메라 사진의 저장·조회와 모의 탐지 이벤트를 분리합니다.
학습 모델, 실제 결함 판정, 모터 제어는 없습니다.

프로젝트 루트에서 Python >=3.10 및 uv로 실행:

```powershell
uv run uvicorn apps.api.main:app --host 127.0.0.1 --port 8000
# 별도 터미널
uv run python -m apps.edge.mock --count 5 --interval 1
uv run pytest
```

필요하면 `uv sync --python 3.12`로 Python 3.12 환경을 만듭니다.
uv 없이 `pip install -e . pytest` 후 동일 모듈 명령을 사용할 수 있습니다.

- DB: 기본 `runtime/crackfinder.db`, 서버 lifespan 시작 시 자동 생성.
- `CRACKFINDER_DB_PATH` 환경변수로 변경. `.env`는 자동으로 읽지 않습니다.
- PowerShell 예: `$env:CRACKFINDER_DB_PATH = 'runtime/demo.db'`.
- CORS: `http://localhost:5173`, `http://127.0.0.1:5173`만 허용. 인증이 아닙니다.
- 단일 worker만 사용. WebSocket 알림은 프로세스 메모리 기반이며 재연결 시 재전송하지 않습니다.
- `GET /events?inspection_id=...` polling으로 복구하세요. 최근 데이터만 제공하며 무손실 스트림이 아닙니다.

## API

`/docs`에서 Pydantic 계약을 확인할 수 있습니다.

- `GET /health`: status=ok, mode=development, mock_only=false, inference_mode=mock_only.
  실제 사진은 받지만 학습 모델은 실행하지 않는다는 뜻입니다.
- `POST /inspections`: name, source_mode(mock/replay/live), 201로 active 검사 생성.
- `GET /inspections`: 최근 생성순 배열. limit 기본/최대 200.
- `POST /events`: schema_version=1.0, UUID event_id, inspection_id, frame_id>=0,
  시간대 포함 captured_at, source_mode, model_version, detections, observed_position_m 필수.
  관측 위치를 모르면 null. bbox는 null 또는 정규화 [x,y,w,h], 프레임 밖 불가.
  score는 0..1. 숫자는 유한해야 합니다. 없는 검사/모드 불일치는 422.
- 저장 이벤트는 review={decision:pending,note:""}, received_at이 추가됩니다.
- 동일 UUID와 동일 검증/정규화 원본 payload 재전송은 200, 중복 저장/알림 없음.
  다른 payload는 409. review를 바꾼 뒤 재전송해도 현재 review를 유지합니다.
- `GET /events?inspection_id=...&limit=200`: 최근 수신순 배열, 최대 200.
  inspection_id 생략 시 전체 검사 최근 이벤트. 없는 ID는 빈 배열.
- `PATCH /events/{event_id}/review`: decision=pending/confirmed/rejected, note 최대 1000자.
  없는 이벤트 404, 입력 오류 422. review 확정은 실제 결함을 증명하지 않습니다.
- `WS /ws/events`: 변경 시 {type:detection|review,event:저장이벤트} 전송.
  브라우저 Origin도 위 로컬 프런트엔드만 허용. Origin 없는 로컬 CLI도 가능.

## 실제 사진 API

- `POST /inspections/{inspection_id}/photos`: `live` 검사에 JPEG 한 장을 저장합니다.
  본문은 JPEG 원본 바이트, `Content-Type: image/jpeg`입니다.
  쿼리는 촬영 측 UUID `photo_id`, 고정 장치 이름 `device_id`, 시간대 포함 ISO `captured_at` 필수,
  `frame_id` 기본 0, `camera_name` 기본 `USB camera`입니다.
  `device_id`는 첫 글자가 영문/숫자인 1~64자 영문 대소문자·숫자·`.`·`_`·`-` 이름입니다.
  최초 저장 응답 201에는 `id`(입력 photo_id와 동일), `device_id`, 검사 ID, 촬영·수신 시각, 카메라 이름, 픽셀 크기, 파일 크기,
  `image_url`, `source_mode=live`, `inference_status=not_run`이 들어갑니다.
  8 MiB 초과는 413, MIME 불일치는 415, 잘못된 JPEG·16메가픽셀 초과·메타데이터 오류는 422,
  없는 검사는 404, mock/replay 검사에 사진을 넣으면 422입니다.
  같은 photo_id와 동일한 메타데이터·JPEG를 다시 보내면 200으로 첫 응답을 그대로 반환합니다.
  received_at은 바뀌지 않습니다. 같은 번호에 다른 내용·장치·검사를 보내면 409입니다.
- `GET /photos?inspection_id=...&limit=200`: 최근 저장순 메타데이터 목록.
  limit 기본/최대 200. 검사 ID 생략 시 전체 목록입니다.
- `GET /photos/{photo_id}/image`: 원본 JPEG. 없는 사진은 404입니다.

JPEG와 메타데이터는 같은 SQLite 트랜잭션으로 저장됩니다.
DB를 다시 열어도 사진이 유지되며, 별도 공개 파일 서버나 파일 경로 입력은 없습니다.
사진 번호는 모든 장치·검사에서 유일한 UUID입니다. 서로 다른 새 사진에는 항상 새 번호를 쓰세요.
기존 저장 사진은 보존되며 장치 정보가 없으면 device_id가 null입니다.
새 업로드에는 장치/사진 번호가 필수이므로 기존 호출부도 함께 갱신해야 합니다.
사진은 탐지 이벤트가 아니며 업로드만으로 결함·정상 판정을 만들지 않습니다.
사진 목록은 HTTP로 조회하고 기존 이벤트 WebSocket에는 전송하지 않습니다.

촬영·SSH 전송 사용법은 [edge 안내](../edge/README.md)를 보세요.
live 사진 입력은 구현되어 있지만 영상 스트리밍·실제 모델 추론은 별도입니다.
이 중복 방지는 사진을 자동 재전송하는 기능이 아닙니다. 미전송 사진 보관·복구는 아직 없습니다.
보존/삭제 정책, 인증, 배포, 실제 추론은 구현하지 않았습니다. 장기/대규모 트래픽용이 아닙니다.
