# Mock edge producer

**LOCAL LOOPBACK DEVELOPMENT ONLY.** 합성 transport 테스트이며 카메라/모터/CUDA가 필요 없습니다.
루트에서 API를 시작한 다음 `uv run python -m apps.edge.mock --count 5 --interval 1`.
매번 mock 검사를 새로 만들고 지정된 개수만 전송한 뒤 종료합니다.
`--count` >=1, `--interval` 유한수 >=0. HTTP timeout은 5초이며 실패 시 비정상 종료합니다.
`--base-url`은 loopback HTTP만 허용. 프록시 환경변수는 사용하지 않습니다.
source_mode=mock, model_version=mock-v0, class_id=test_candidate,
observed_position_m=null 고정. 위치 센서나 학습 모델을 흉내 낸 수치가 아닙니다.
