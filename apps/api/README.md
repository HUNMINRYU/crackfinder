# CrackFinder API: 로컬 mock 개발 전용

**LOCAL LOOPBACK DEVELOPMENT ONLY. 인증 없음. 외부/LAN 공개 금지.**
학습 모델, 결함 판정, 카메라, 모터 제어가 없습니다. 합성 데이터만 시연합니다.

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

- `GET /health`: status=ok, mode=development, mock_only=true.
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

replay/live enum은 미래 통합 수신 계약이며 실제 구현/장비 연결을 의미하지 않습니다.
보존/삭제 정책, 인증, 배포, 실제 추론은 구현하지 않았습니다. 장기/대규모 트래픽용이 아닙니다.
