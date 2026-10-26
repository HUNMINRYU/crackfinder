# 초기 검증 기록

2026-09-21, Windows 로컬 환경, Python 3.12와 Node.js 기반 검증.

- 백엔드 pytest: 54개 통과, 외부 라이브러리 deprecation 경고 2개.
- 실제 Uvicorn + HTTPX mock 생산기: 이벤트 5개 저장, 위치 전부 null.
- 웹 TypeScript + Vite production build 통과.
- 브라우저: API 연결됨, 이벤트 5개·대기 5개 표시 후 FRAME 4 확인/메모 저장. 대기 4개·완료 1개 반영.
- 웹 production dependencies audit: 알려진 취약점 0개(초기 설치 시점).

실제 Jetson GPU, 카메라, 영상 재생 입력, 학습 모델 정확도, MCU, 모터, 엔코더, LAN 보안, 배포는 시험하지 않았습니다. mock 테스트 통과를 실제 결함 탐지 성능으로 주장하지 않습니다.

정확한 재현 명령은 README와 각 앱 README를 참고합니다. CI 결과는 GitHub Actions에서 별도로 확인합니다.

## 10월 1주차 로컬 작업본 검증

- Python 테스트 131개 통과, 기존 외부 라이브러리 경고 2개.
- 사진의 촬영 측 UUID와 고정 장치 ID를 요청·저장·응답에 연결.
- 동일 사진 세 번 전송: 201, 200, 200 / 저장 한 장 / 최초 응답과 수신 시각 유지.
- 다른 새 사진 ID는 같은 이미지 바이트여도 별도 저장.
- 같은 번호의 다른 JPEG·장치·검사·시각·프레임·카메라 이름은 409로 거부.
- 독립 앱 인스턴스의 동시 재전송 및 DB 재시작 후 중복 방지를 자동 검사.
- 기존 장치 정보 없는 사진은 null로 조회하며 이미지·기존 기록을 보존.
- 실제 Jetson USB 카메라의 새 사진 A/B로 `tests/check_camera_identity.py` 실행:
  A 세 번 전송 후 한 장, B 추가 후 두 장, 충돌 409, 원본 유지.
- 실제 API 재시작 후 A 재전송은 200이고 기존 received_at을 유지.
- `--device-id jetson-dev`를 사용한 실제 촬영 CLI 실행 성공.
- 웹 TypeScript 검사·프로덕션 빌드 통과.

위 결과는 현재 로컬 작업본 기준이다. 팀원이 전달받아 실행한 결과나 학교 서버 검증이 아니다.
팀 계약 합의·학교 서버 조건은 각각 week1-team-agreement.md와 week1-server-checklist.md에서
미확인 상태로 관리한다. 자동 재전송 대기 보관·AI 추론·로봇/거리 연결은 아직 포함하지 않는다.

## 2026-10-19 미전송 사진 보관·복구

현재 Mac 촬영 제어기에 SQLite 대기 보관과 명시적 재전송 CLI를 추가했습니다.
기존 `apps.edge.capture`와 API·사진 계약은 유지했습니다.

- 전체 Python 테스트 173개 통과. 기존 Starlette HTTPX·AnyIO deprecation 경고 2개.
- 실제 HTTP mock smoke와 웹 타입 검사·프로덕션 빌드 통과.
- Jetson SC-100에서 API 중단 중 새 사진 5장, 1,520,830바이트 보관.
- 촬영 프로세스 종료 후 별도 프로세스에서 대기 5장 확인, API 재시작 후 대기 0장·저장 5장.
- 원래 대기 기록을 재전송해도 저장 5장 유지. 최초 5회 201, 재전송 5회 200.
- API 재시작 후에도 원본 SHA-256·촬영 정보·최초 응답과 수신 시각 유지.
- 모든 사진은 `AI 분석 미실행`; 탐지 이벤트 0개.

새 4개 소스·테스트의 독립 basedpyright 검사에서는 오류 0개이나 엄격 경고 522개로
종료 코드 1이었습니다. SQLite 바인딩·pytest fixture 타입 및 도달 불가 분기 경고를
숨기지 않았습니다. 기존 mock 생산기의 모델 변환 타입 진단과 LSP 신규 모듈 캐시 문제도
남아 있으며, 이를 타입 검사 전체 통과로 표시하지 않습니다.

[구현 범위·재현 명령·실제 증거·제한](experiments/2026-10-19-photo-recovery.md)
및 [사용법](../apps/edge/README.md#미전송-사진-보관과-복구)을 참고하세요.
Jetson 단독 오프라인 촬영, SSH 단절 중 촬영, AI·로봇·서버 이전은 이번 결과가 아닙니다.
