# CrackFinder

**UnderLab의 관로 점검 로봇·AI 분석·웹 관제 캡스톤 프로젝트.**
Jetson Orin Nano와 점검 로봇을 연결하기 전에, 네 명이 같은 데이터 규격으로 병렬 개발하는 모노레포입니다.

[작업 보드](https://github.com/users/HUNMINRYU/projects/1) · [역할 분담](docs/team.md) · [개발 가이드](docs/development.md) · [통신 계약](packages/contracts/README.md)

> [!IMPORTANT]
> 현재는 **mock 개발용 시작 코드**입니다. 실제 AI 모델·카메라·모터·거리 센서는 연결되어 있지 않습니다. 관로 화면은 목업 3D 시각화이며 실제 측량이나 공간 복원 결과가 아닙니다. 인증이 없으므로 API와 웹을 외부 또는 LAN에 공개하지 마세요.

## 현재 구현 상태

- FastAPI mock API와 SQLite 저장소, 이벤트 스키마 검증 및 중복 전송 처리를 제공합니다.
- 웹 대시보드는 검사 목록·상세 화면·필터·등록·검토 흐름을 브라우저 목업 데이터로 보여줍니다.
- 현재 웹 화면은 API와 연결되지 않으며 입력한 변경 사항은 브라우저 안의 화면 상태로만 유지됩니다.
- 실제 카메라·AI 추론·모터·거리 센서는 아직 연결되어 있지 않습니다.

`replay/live`는 계약에 예약된 모드입니다. 영상 재생 입력·실제 추론·하드웨어 연동은 후속 작업입니다.

## 실행 화면 예시

아래 이미지는 이전 API 연동 검증에서 생성한 예시입니다. 현재 웹 대시보드는 목업 데이터로 동작합니다.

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

**터미널 2: 웹 대시보드** (저장소 루트)

```powershell
npm --prefix apps/web run dev
```

웹 대시보드는 목업 데이터로 바로 확인할 수 있습니다. API 전송 흐름도 별도로 확인하려면 다음 명령을 실행하세요.

```powershell
uv run python -m apps.edge.mock --count 5 --interval 1
```

- 웹: http://127.0.0.1:5173
- API 문서: http://127.0.0.1:8000/docs
- 웹: 목업 검사 목록과 상세 화면
- API 문서: http://127.0.0.1:8000/docs
- mock 생산기는 API에 새 점검과 이벤트를 저장하며, 현재 웹 대시보드에는 전송 결과가 표시되지 않습니다.

## 저장소 지도

| 경로 | 책임 |
|---|---|
| `apps/web` | 이우진: 웹 관제·검토, 향후 3D |
| `apps/api` | 류훈민: 점검·이벤트·검토 API와 저장 |
| `apps/edge` | 류훈민: 현재 mock 전송, 향후 Jetson 입력·추론 연결 |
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
