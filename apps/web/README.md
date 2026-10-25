# CrackFinder 웹 프론트엔드

React, TypeScript, Vite, React Three Fiber로 만든 관로 검사 대시보드입니다. 현재 검사·결함 데이터와 상태 변경은 `src/mockData.ts` 및 화면 내부 상태로 동작하며 백엔드 API와 연결되지 않습니다.

## 실행

저장소 루트에서 의존성을 설치하고 개발 서버를 실행합니다.

```powershell
npm --prefix apps/web ci
npm --prefix apps/web run dev
```

개발 서버는 `http://127.0.0.1:5173`에서 열립니다. 화면 상태는 새로고침하면 초기 목업 데이터로 돌아갑니다.
페이지를 처음 열거나 새로고침하면 검사 상세가 아닌 관로 검사 대시보드가 먼저 표시됩니다.

## 검사

```powershell
npm --prefix apps/web run build
```

빌드는 TypeScript 검사 후 Vite 번들을 생성합니다. 3D 뷰어는 해당 화면을 표시할 때 별도 청크로 불러옵니다.

## 연결 범위

현재 데이터는 브라우저 안에서만 유지됩니다. 로봇·카메라 스트림, 실제 점군, AI 추론 및 백엔드 저장 기능은 연결되어 있지 않습니다. 관로 형상과 결함 위치는 화면 흐름을 확인하기 위한 목업입니다.
