# 1주차 로컬 실행·API 인수인계

## 무엇을 전달하는가

현재 로컬 작업본의 백엔드·촬영 CLI·기존 웹·테스트·데이터 계약이다.
GitHub main이나 다른 팀원의 컴퓨터에 이 버전이 반영됐다는 뜻은 아니다.
실제 팀 전달·이해 확인·계약 승인은 별도로 기록한다.

이번 변경은 장치 ID와 촬영 측 사진 ID, 재전송 중복 방지다.
기존 사진 조회는 유지하지만 **새 업로드에는 device_id와 photo_id가 필수**다.
기존 호출 코드와 촬영 명령도 같이 갱신해야 한다.

## 카메라 없이 먼저 실행

Python 3.12, uv, Node.js 22 이상과 npm을 준비한다.
처음에는 의존성 다운로드가 필요하다. 압축 파일은 새 빈 폴더에 풀고 프로젝트 루트에서 실행한다.
기존 프로젝트나 DB 위에 덮어쓰지 않는다.

```bash
uv sync --locked --python 3.12
npm --prefix apps/web ci
uv run pytest -q
npm --prefix apps/web run build
```

터미널 1:

```bash
uv run uvicorn apps.api.main:app --host 127.0.0.1 --port 8000
```

터미널 2:

```bash
npm --prefix apps/web run dev -- --strictPort
```

터미널 3:

```bash
uv run python -m apps.edge.mock --count 5 --interval 0
```

- 웹: http://127.0.0.1:5173
- API 설명: http://127.0.0.1:8000/docs
- 기계용 API 명세: http://127.0.0.1:8000/openapi.json
- 새 로컬 DB: `runtime/crackfinder.db`. 사용자 실제 사진 DB는 소스 묶음에 넣지 않는다.
- 모의 이벤트는 합성 시험 데이터이며 실제 AI 결과가 아니다.

## 카메라가 준비된 담당자의 실행

API가 켜진 컴퓨터에서, 실제 SSH 대상으로 바꿔 실행한다.
카메라가 있는 Linux 장치에는 v4l2-ctl과 timeout이 필요하다.

```bash
uv run python -m apps.edge.capture --ssh-target user@jetson \
  --device-id jetson-dev --camera-name SC-100 --count 3 --interval 2
```

`device_id`는 IP와 분리된 고정 장치 이름이다. 같은 장치는 IP가 바뀌어도 유지한다.
촬영마다 새 photo_id를 만들며, API 응답의 id는 그 번호와 같다.
사진은 `AI 분석 미실행`으로 저장된다.

## 첫 주 완료 조건 직접 시험

카메라가 있는 담당자는 아래 검증 명령을 쓸 수 있다. **새 사진을 두 장 찍는다.**

```bash
uv run python tests/check_camera_identity.py \
  --ssh-target user@jetson --device-id jetson-dev
```

정상 결과:

1. 사진 A를 같은 번호·메타데이터·JPEG로 세 번 보냄 → 응답 201, 200, 200 / 저장 1장.
2. 별도로 촬영한 사진 B를 새 번호로 보냄 → 201 / 총 2장.
3. A의 번호에 다른 JPEG 바이트를 보냄 → 409 / 기존 A와 총 2장 유지.
4. 목록 응답의 device_id가 입력한 장치 이름이며 원본 사진을 조회할 수 있음.

카메라가 없으면 `uv run pytest -q`로 같은 API·DB 규칙을 합성 이미지로 검사한다.
자동 테스트에는 실제 카메라 접속이 필요 없으며, 이 결과를 실기기 시험으로 표시하지 않는다.

## API를 사용하는 다른 담당자에게

- 사진 요청 메타데이터: `packages/contracts/examples/photo-upload.json`.
- 필드 규칙: `packages/contracts/schemas/photo-upload.schema.json`.
- 응답 규칙: `packages/contracts/schemas/stored-photo.schema.json`.
- 전송: POST `/inspections/{inspection_id}/photos`, 메타데이터는 query, 본문은 JPEG 바이트.
  Content-Type은 `image/jpeg`이며 multipart 업로드가 아니다.
- 조회: GET `/photos?inspection_id=...` 후 응답 image_url로 JPEG 조회.
- 동일 재전송에서는 원래 received_at까지 유지한다. 다른 장치·검사·내용으로 같은 번호를 재사용하면 409.
- 이전 장치 미기록 사진은 device_id가 null이다. 이를 인증이나 실제 출처 추정에 쓰지 않는다.
- 기존 detection-event 1.0은 그대로다. 사진 저장만으로 탐지 이벤트가 생기지 않는다.

## 공유 전후 확인란

- 준비 담당: 실행법·계약·검증 도구를 소스와 함께 보관.
- 수신 담당: 새 폴더에서 설치·테스트·API 조회를 실행하고 환경/결과를 기록.
- 팀: [합의 초안](week1-team-agreement.md)의 확인 상태를 실제 회의 후 갱신.
- 학교 서버: [확인표](week1-server-checklist.md)에 받은 답만 기록.

소스 파일 준비와 팀원이 이해하고 실행했다는 확인은 다르다.
계정·키·비밀번호·실제 사진·로컬 DB·런타임 로그·node_modules·가상환경은 공유 묶음에서 제외한다.
API는 loopback 전용이며, 외부/LAN 연결이나 학교 서버 배포를 완료한 상태가 아니다.
