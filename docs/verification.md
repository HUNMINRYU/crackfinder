# 초기 검증 기록

2026-09-21, Windows 로컬 환경, Python 3.12와 Node.js 기반 검증.

- 백엔드 pytest: 54개 통과, 외부 라이브러리 deprecation 경고 2개.
- 실제 Uvicorn + HTTPX mock 생산기: 이벤트 5개 저장, 위치 전부 null.
- 웹 TypeScript + Vite production build 통과.
- 브라우저: API 연결됨, 이벤트 5개·대기 5개 표시 후 FRAME 4 확인/메모 저장. 대기 4개·완료 1개 반영.
- 웹 production dependencies audit: 알려진 취약점 0개(초기 설치 시점).

실제 Jetson GPU, 카메라, 영상 재생 입력, 학습 모델 정확도, MCU, 모터, 엔코더, LAN 보안, 배포는 시험하지 않았습니다. mock 테스트 통과를 실제 결함 탐지 성능으로 주장하지 않습니다.

정확한 재현 명령은 README와 각 앱 README를 참고합니다. CI 결과는 GitHub Actions에서 별도로 확인합니다.
