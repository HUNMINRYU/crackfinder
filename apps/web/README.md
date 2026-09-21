# CrackFinder Web

React + TypeScript + Vite 기반 한국어 개발용 대시보드입니다.

저장소 루트에서:

```powershell
npm --prefix apps/web install
npm --prefix apps/web run dev
npm --prefix apps/web run build
```

빌드는 `tsc -b && vite build`로 타입 검사 후 번들을 생성합니다. 현재 Windows 실행 환경에서 `node.cmd` 래퍼가 깨진 경우 `$env:PATH='C:\Program Files\nodejs;'+$env:PATH`를 적용한 다음 같은 명령을 실행하세요.

API 기본값은 `http://127.0.0.1:8000`입니다. 필요하면 `apps/web/.env.local`에 `VITE_API_URL=http://127.0.0.1:8000`을 설정하세요. VITE 변수는 브라우저에 공개되므로 비밀키를 넣지 마세요.

`GET /health`, `GET /inspections`, `GET /events`를 약 2초마다 순차 확인합니다. 요청 중에는 중복 폴링하지 않습니다. HTTP 실패 시 연결 오류와 마지막 데이터 가능성을 표시합니다. WebSocket은 사용하지 않습니다. 백엔드 CORS 설정이 개발 UI origin을 허용해야 합니다.

이 UI는 모의 이벤트를 자동 생성하지 않습니다. 저장소 루트에서 `uv run python -m apps.edge.mock --count 5 --interval 1`을 실행하면 생산기가 검사를 생성합니다. 목록에 검사가 없다면 첫 수신 검사가 자동 선택됩니다. 기존 검사 선택 중 새 검사가 만들어지면 선택 목록에서 새 검사를 선택하세요. 검사 생성 버튼은 모의 검사만 생성합니다.

이벤트 카드에서 확인/기각/대기 초기화와 메모를 함께 저장할 수 있습니다. 촬영 시각은 브라우저 현지 시간대로 표시됩니다. null 위치는 알 수 없음으로 유지합니다. 모델 점수는 안전 확률이 아닙니다.

2m 배관 그림은 CSS 기반 정적 설계도입니다. 실제 측정, Three.js 모델, 위치 추정 또는 영상이 아니며 측정 마커를 생성하지 않습니다. 카메라, 로봇, 실제 AI 모델은 연결되어 있지 않습니다. 글꼴은 Google Fonts에서 선택적으로 내려받으며 오프라인에서는 시스템 글꼴로 대체됩니다.
