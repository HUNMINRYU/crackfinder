# CrackFinder 웹 프론트엔드

React, TypeScript, Vite, React Three Fiber로 만든 관로 검사 대시보드입니다. 검사·결함·판정 데이터는 백엔드 API(`src/api/crackfinder.ts`)에서 받아 오고 변경도 API에 저장합니다.

## 실행

저장소 루트에서 의존성을 설치하고 개발 서버를 실행합니다.

```powershell
npm --prefix apps/web ci
npm --prefix apps/web run dev
```

개발 서버는 `http://127.0.0.1:5173`에서 열립니다. 직접 등록한 검사, 삭제한 기본 검사와 결함 판정은 현재 탭의 세션 저장소에 보관됩니다. 기본 목업 검사의 상태 변경은 새로고침 시 초기값으로 돌아갑니다.
페이지를 처음 열거나 새로고침하면 검사 상세가 아닌 관로 검사 대시보드가 먼저 표시됩니다.

## 검사

```powershell
npm --prefix apps/web run build
```

빌드는 TypeScript 검사 후 Vite 번들을 생성합니다. 3D 뷰어는 해당 화면을 표시할 때 별도 청크로 불러옵니다.

## 연결 범위

API(`uv run uvicorn apps.api.main:app --port 8000`)를 먼저 실행합니다. 예시 데이터는 `uv run python -m apps.edge.seed_demo`로 넣습니다. 다른 주소의 API는 `VITE_API_URL`로 지정합니다.
카메라 칸은 로봇이 마지막으로 올린 사진이며 실시간 영상 스트림이 아닙니다. 연결 기준과 아직 목업인 부분은 저장소 루트 `설명서.md`의 ‘백엔드 연결’ 절에 있습니다.
