# Inference integration contract

현재는 **MockPredictor만** 제공합니다. 학습 가중치, 실제 이미지 분석, live 추론은 없습니다.
`from packages.inference import MockPredictor`로 가져와 `predict(frame_id)`를 호출합니다.
동일 frame_id에는 동일 score/box를 반환하며 버전은 `mock-v0`입니다.
출력: `[{"class_id":"test_candidate","score":0.5,"bbox":[0.1,0.2,0.3,0.15]}]`.
frame_id에 따라 score는 결정적으로 변하며 신뢰도/정확도 측정값이 아닌 합성 테스트값입니다.

향후 모델 adapter도 detection 배열을 반환해야 합니다. class_id는 문자열,
score는 유한한 0..1, bbox는 null 또는 정규화 [x,y,w,h]이며 x+w<=1, y+h<=1입니다.
실제 모델 버전/데이터 출처를 별도 표기하고 성능을 검증한 뒤 통합해야 합니다.
원본 이미지 좌표는 adapter에서 정규화합니다. event UUID/검사 ID/시간대 포함 촬영시각은
producer가 담당합니다. observed_position_m은 실제 측정 근거가 없으면 null입니다.
mock producer는 live 모드로 전환되지 않습니다. API의 live/replay enum은 미래 계약일 뿐입니다.
모터 명령, 주행 제어 또는 안전 판단을 이 인터페이스에 추가하지 않습니다.
