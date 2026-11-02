# CrackFinder

**UnderLab의 관로 점검 로봇·AI 분석·웹 관제 캡스톤 프로젝트.**
Jetson Orin Nano와 점검 로봇을 연결하기 전에, 네 명이 같은 데이터 규격으로 병렬 개발하는 모노레포입니다.

[작업 보드](https://github.com/users/HUNMINRYU/projects/1) · [역할 분담](docs/team.md) · [개발 가이드](docs/development.md) · [통신 계약](packages/contracts/README.md)

> [!IMPORTANT]
> 현재는 **실제 사진 입력과 mock 추론을 분리한 개발 코드**입니다. USB 카메라 사진을 SSH로 받아 저장·조회할 수 있지만, 실제 AI 모델·모터·거리 센서는 연결되어 있지 않습니다. 화면의 관로는 CSS 설계도이며 3D 복원이나 실측 결과가 아닙니다. 인증이 없으므로 API와 웹을 외부 또는 LAN에 공개하지 마세요.

## 지금 되는 것

- Python mock 생산기 → FastAPI → SQLite 저장 → React 웹 표시
- Jetson USB 카메라 새 촬영 → 인증된 SSH 전송 → 로컬 API·SQLite 사진 저장 → 웹 조회
- 복구용 촬영 CLI: Mac에 원본·사진 번호를 먼저 보관하고, API 중단 후 같은 사진을 중복 없이 재전송
- 점검 목록, 이벤트 조회, 작업자의 확인·기각·대기 및 메모 저장
- 스키마 검증, 중복 이벤트 처리, WebSocket 알림 API
- 웹의 2초 간격 HTTP 조회 및 연결 오류 표시
- 미수신 위치를 `null`/알 수 없음으로 유지

실제 사진은 `live` 검사에 저장되며 `AI 분석 미실행`으로 표시됩니다.
사진 저장이 탐지 이벤트를 만들지는 않습니다. 영상 재생 입력·실시간 스트리밍·실제 추론은 후속 작업입니다.

## 실행 화면 예시

mock 이벤트를 실제 API에 저장하고 브라우저에서 조회한 화면입니다.

![관제 화면: mock 이벤트 5개, 검토 완료 1개](docs/images/dashboard.png)

<details>
<summary>검토 메모 저장 예시</summary>

![mock 이벤트 확인과 메모 저장](docs/images/review-example.png)

</details>

## 빠른 시작

Git, Node.js 22 LTS(npm 포함), uv를 준비하세요. Python은 3.12를 기준으로 검증했습니다. 비공개 저장소 접근권한도 필요합니다.

```powershell
git clone https://github.com/HUNMINRYU/crackfinder.git
cd crackfinder
uv sync --locked --python 3.12
npm --prefix apps/web ci
```

**터미널 1: API**

```powershell
uv run uvicorn apps.api.main:app --host 127.0.0.1 --port 8000
```

**터미널 2: 웹** (저장소 루트)

```powershell
npm --prefix apps/web run dev
```

**3D 대시보드 예시 데이터** (저장소 루트, 처음 한 번)

```powershell
uv run python -m apps.edge.seed_demo
```

웹은 API에서 검사·결함을 받아 3D 관로에 표시하고, 등록·상태·판정 변경을 API에 저장합니다. 자세한 연결 기준은 [설명서](설명서.md)의 ‘백엔드 연결’ 절에 있습니다.

**터미널 3: 모의 이벤트 5개 전송** (저장소 루트)

```powershell
uv run python -m apps.edge.mock --count 5 --interval 1
```

- 웹: http://127.0.0.1:5173
- API 문서: http://127.0.0.1:8000/docs
- 웹에 이벤트 5개와 위치 미수신이 표시되면 메모를 적고 확인/기각을 시험하세요.
- 생산기는 실행할 때마다 새 점검을 생성합니다. 기존 점검을 보고 있다면 선택 목록에서 새 점검으로 바꾸세요.

**실제 사진을 새로 촬영하려면** API와 웹을 켠 Mac에서 실행합니다:

```bash
uv run python -m apps.edge.capture --ssh-target user@jetson --device-id jetson-dev --camera-name SC-100 --name "USB 사진 검사"
```

실제 SSH 대상으로 바꾸고, 웹에서 새 `live` 검사를 선택하세요.
이미지와 촬영 정보는 SQLite에 함께 보존됩니다.
장치 ID는 IP가 바뀌어도 유지합니다. 사진 ID는 촬영 측이 생성하며 같은 사진의 동일 재전송은 중복 저장하지 않습니다.
[연결 조건·기존 검사에 사진 추가·실패 시 확인 방법](apps/edge/README.md#usb-카메라-새-사진-촬영)

API 중단에 대비해 사진을 보관하려면 별도의
[미전송 사진 복구 명령](apps/edge/README.md#미전송-사진-보관과-복구)을 사용하세요.
대기 사진은 현재 촬영을 제어하는 Mac에 저장됩니다. Jetson 단독 촬영이나
Jetson–Mac SSH 단절 중 촬영을 구현한 것은 아닙니다.

## 10월 1주차 공유 준비

- [팀 역할·데이터 합의 초안](docs/week1-team-agreement.md)
- [학교 서버 확인표](docs/week1-server-checklist.md)
- [로컬 실행·API 인수인계](docs/week1-handoff.md)

자료 준비와 실제 팀 합의·학교 서버 배정은 다릅니다. 확인하지 않은 항목은 미확인으로 남깁니다.

## 저장소 지도

| 경로 | 책임 |
|---|---|
| `apps/web` | 이우진: 웹 관제·검토, 향후 3D |
| `apps/api` | 류훈민: 점검·이벤트·검토 API와 저장 |
| `apps/edge` | 류훈민: mock 전송·SSH USB 사진 입력, 향후 추론 연결 |
| `packages/inference` | 조현민: 현재 mock predictor, 향후 모델 어댑터 |
| `packages/contracts` | 전원: 이벤트 JSON Schema와 예제 |
| `firmware/controller`, `hardware` | 서은빈: 제어·배선·BOM·안전 설계 문서 |
| `tests`, `.github` | 자동 검사·협업 템플릿 |
| `configs`, `docs` | 설정 예제·설계·회의·실험 기록 |

역할은 주 담당 책임이지 혼자만 수정하는 영역이 아닙니다.

## 검증

```powershell
uv run pytest
uv run python tests/smoke_http.py
npm --prefix apps/web run build
```

초기 검증에서 백엔드 테스트 54개, 실제 HTTP mock 전송, 웹 타입 검사·빌드를 통과했습니다. 브라우저에서도 이벤트 5개 표시와 검토 메모 저장을 확인했습니다. 하드웨어·AI 성능 검증을 뜻하지 않습니다. [검증 기록](docs/verification.md)

## 다음 개발

1. [담당별 첫 이슈](https://github.com/HUNMINRYU/crackfinder/issues)에서 작업을 선택합니다.
2. 짧은 `feat/번호-설명` 브랜치에서 개발하고 PR로 검토합니다.
3. [Jetson 환경 확인](docs/jetson.md), [데이터·모델 관리](docs/data-and-models.md), [구조](docs/architecture.md)를 따라 실제 모듈을 교체합니다.

대용량 영상·학습 데이터·가중치·개인정보는 Git에 넣지 않습니다.
