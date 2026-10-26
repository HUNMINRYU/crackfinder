# 개발환경과 첫 실행

## 공통
README의 빠른 시작으로 먼저 mock 흐름을 재현합니다. Windows PowerShell, macOS/Linux 터미널에서 명령은 동일하며 경로는 저장소 루트 기준입니다. Node.js 22 LTS, uv, Python 3.12를 권장합니다. `uv sync --locked --python 3.12`, `npm --prefix apps/web ci`로 잠금 파일 기준 설치합니다.

## 역할별 시작
- 서은빈: hardware/bom.csv와 firmware/controller 문서 검토. 전원·통신·안전 조건을 먼저 합의하고 모터 연결 전 정지 수단을 시험합니다.
- 류훈민: apps/api와 apps/edge. API·DB·연결 오류부터 확인하고 Jetson 실제 버전은 docs/jetson.md에 기록합니다.
- 조현민: packages/inference. 영상/라벨 샘플·클래스 매핑·모델 입출력을 확인합니다. mock 점수는 학습 성능이 아닙니다.
- 이우진: apps/web. API 조회·검토 UX부터 개선하고 실제 Three.js/영상 스트림은 후속 연결합니다.

## 설정
- DB 기본값: `runtime/crackfinder.db`. 첫 실행에 생성됩니다.
- PowerShell DB 변경: `$env:CRACKFINDER_DB_PATH = "runtime/demo.db"`.
- macOS/Linux DB 변경: `export CRACKFINDER_DB_PATH=runtime/demo.db`.
- `configs/.env.example`은 참고용이며 API가 자동으로 로드하지 않습니다.
- 웹 설정은 `apps/web/.env.local`의 `VITE_API_URL=http://127.0.0.1:8000`. VITE 변수에는 비밀키를 넣지 않습니다.
- CORS는 localhost/127.0.0.1의 5173 포트만 허용합니다. 다른 포트로 자동 변경됐다면 기존 서버를 확인하고 5173으로 다시 시작하세요.
- API는 단일 worker·loopback 전용 개발 서버입니다. 인증과 암호화가 없으므로 `0.0.0.0`으로 열거나 배포하지 않습니다. Jetson LAN 연결 전 보안 구현이 먼저 필요합니다.
- 사진 촬영 CLI의 `--device-id`는 고정 장치 이름입니다. API 인증 정보나 카메라 경로가 아닙니다.
- [1주차 인수인계](week1-handoff.md)에 카메라 없는 실행과 실제 사진 재전송 시험을 분리해 적었습니다.

## 자주 만나는 문제
- API 연결 안 됨: API 터미널의 오류와 `/health` 확인. 웹은 마지막 데이터를 표시할 수 있으므로 연결 표시를 확인합니다.
- 이벤트 0개: 검사 생성 버튼은 빈 검사만 만듭니다. mock 생산기를 실행하고 해당 검사를 선택합니다.
- uv/Python 오류: 실제 설치 경로와 `PYTHONHOME`/`PYTHONPATH`의 잘못된 전역 설정을 확인합니다. 표준 설치에서는 별도 설정이 필요 없습니다.
- npm 실패: Node 22의 `node --version`, `npm --version` 확인 후 잠금 파일 기준 `npm ci`.
- mock 점수·거리: 모델 점수는 합성값이고 위치는 null입니다. 모델/엔코더 연결 전 실제 탐지로 해석하지 않습니다.

## 첫 PR
```powershell
git switch main
git pull --ff-only
git switch -c feat/1-camera-input
# 구현과 테스트 후
git add apps/edge docs/jetson.md
git commit -m "feat(edge): document camera input experiment"
git push -u origin feat/1-camera-input
```
변경한 경로만 추가하고 GitHub에서 PR을 엽니다. 리뷰어의 실제 계정 등록 전에는 Issue에 이름과 검토 요청을 기록합니다.
