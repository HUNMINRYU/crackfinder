# Mock edge producer

**LOCAL LOOPBACK DEVELOPMENT ONLY.** 합성 transport 테스트이며 카메라/모터/CUDA가 필요 없습니다.
루트에서 API를 시작한 다음 `uv run python -m apps.edge.mock --count 5 --interval 1`.
매번 mock 검사를 새로 만들고 지정된 개수만 전송한 뒤 종료합니다.
`--count` >=1, `--interval` 유한수 >=0. HTTP timeout은 5초이며 실패 시 비정상 종료합니다.
`--base-url`은 loopback HTTP만 허용. 프록시 환경변수는 사용하지 않습니다.
source_mode=mock, model_version=mock-v0, class_id=test_candidate,
observed_position_m=null 고정. 위치 센서나 학습 모델을 흉내 낸 수치가 아닙니다.

## USB 카메라 새 사진 촬영

이 명령은 **API가 실행되는 Mac에서** 실행합니다. Jetson에 API를 설치하거나
API를 LAN에 공개하지 않습니다. 정상 인증되는 SSH 대상으로 새 촬영을 요청하고
JPEG 바이트를 SSH로 받아 로컬 API에 업로드합니다.

```bash
uv run python -m apps.edge.capture --ssh-target user@jetson --device-id jetson-dev --camera-name SC-100 --name "USB 사진 검사"
```

한 장씩 수동 실행하는 대신, 횟수와 간격을 지정해 연속 촬영할 수 있습니다:

```bash
uv run python -m apps.edge.capture --ssh-target user@jetson \
  --device-id jetson-dev --camera-name SC-100 --name "USB 연속 촬영" --count 10 --interval 2
```

이 명령은 같은 검사에 새 사진 10장을 저장합니다. `--count` 기본값은 1이고
1 이상의 정수만 허용합니다. `--interval` 기본값은 2초이고 유한한 0 이상 숫자만 허용합니다.
간격은 **촬영 시작 간 최소 간격**입니다. 촬영·전송·저장에 걸린 시간을 빼고 남은 시간만
기다립니다. 처리에 2초보다 오래 걸리면 끝나는 대로 다음 촬영을 시작하며,
밀린 촬영을 병렬로 실행하거나 몰아서 따라잡지 않습니다. 마지막 사진 뒤에는 기다리지 않습니다.
동영상 30 fps 전송이 아니라, 유한 횟수의 새 정지 사진 수집입니다.

`user@jetson`은 실제 SSH 사용자·호스트 또는 Tailscale 주소로 바꿉니다.
SSH 첫 접속은 새 호스트 키를 등록하며 변경된 호스트 키는 허용하지 않습니다.
Tailscale SSH의 추가 인증이 필요한 경우 터미널에 표시된 공식 인증 절차를 완료합니다.
비밀번호를 명령행·코드·문서에 넣지 않습니다.

`--device-id`는 필수 고정 장치 이름입니다. 예: `jetson-dev`, `pi-dev`.
IP 주소가 바뀌어도 같은 장치이면 이름을 유지하고, 다른 장치에는 다른 이름을 사용하세요.
1~64자의 영문 대소문자·숫자·`.`·`_`·`-`를 쓰고 첫 글자는 영문/숫자여야 합니다.
카메라 경로 `--device /dev/video0` 및 표시 이름 `--camera-name`과는 별개입니다.
장치 이름은 인증 수단이 아니며 서버 주소는 계속 loopback만 허용합니다.

- Jetson에는 `v4l2-ctl`과 `timeout`이 있어야 합니다.
- 기본 카메라 `/dev/video0`, MJPEG 1280×720, 요청 30 fps입니다.
  초기 29프레임을 건너뛴 다음 새 프레임 한 장을 받습니다.
  해당 형식을 지원하지 않는 카메라는 실패하며 다른 형식으로 몰래 대체하지 않습니다.
- 촬영 시각은 촬영 제어기(Mac)의 UTC 요청 시각입니다. 센서의 하드웨어 타임스탬프가 아닙니다.
- 명령 한 번당 새 `live` 검사를 하나 만들며 모든 사진이 같은 검사에 저장됩니다.
  `--frame-id`는 시작 번호(기본 0)이고, 실행 중에는 사진마다 1씩 증가합니다.
  기존 검사에 추가하려면 출력된 검사 ID와 다음 시작 번호를 사용합니다:

```bash
uv run python -m apps.edge.capture --ssh-target user@jetson \
  --inspection-id EXISTING_LIVE_INSPECTION_UUID --frame-id 10 \
  --device-id jetson-dev --count 5 --interval 2 --camera-name SC-100
```

- `--device /dev/video1` 등으로 캡처 장치를 선택할 수 있습니다. 메타데이터 노드가 아닌 영상 노드를 사용하세요.
- `--base-url`은 기존 mock 생산기와 같이 loopback HTTP만 허용합니다.
- 지정한 횟수의 촬영·업로드가 끝나면 종료하며, 상시 촬영하거나 예전 이미지 파일을 재사용하지 않습니다.
- 사진마다 새 UTC 촬영 요청 시각을 기록합니다. 성공한 사진 메타데이터 JSON을 한 줄씩 즉시 출력합니다.
- 사진 번호(photo_id)는 촬영 직전에 한 번 만들고 업로드에 전달합니다. 응답 id는 같은 번호입니다.
  같은 사진을 재전송하는 호출자는 이 번호·메타데이터·JPEG를 모두 유지해야 합니다.
  이 명령을 다시 실행하면 새로운 사진을 찍으므로 새 번호가 생성됩니다.
- 원격 임시 사진 파일을 만들지 않습니다. 업로드한 사진은 Mac의 `runtime/crackfinder.db`에 저장됩니다.
- 기존 사진에 대한 덮어쓰기·자동 재시도는 없습니다. 다시 실행하면 새 촬영입니다.
- API나 SSH·카메라가 실패하면 즉시 비정상 종료하며 다음 사진을 촬영하지 않습니다.
  `Ctrl+C`는 종료 코드 130으로 중단합니다. 이미 성공한 사진은 삭제하지 않습니다.
  표준 오류에 `saved`, `inspection_id`, `next_frame_id`를 표시합니다.
  API를 먼저 켜고 카메라를 점유한 앱이 없는지 확인하세요.
- `saved`는 서버의 성공 응답까지 받은 사진 수입니다. 업로드 중 연결이 끊겼다면 서버에는 저장됐지만
  응답만 받지 못했을 수도 있으므로, 재실행 전에 웹에서 마지막 사진을 확인하세요.
  다시 실행할 때 시작 프레임 번호는 자동 계산하지 않으며 `--frame-id`로 지정합니다.

웹에서 새 live 검사를 선택하면 사진과 `AI 분석 미실행`을 확인할 수 있습니다.
실제 모델이나 위치 추정값은 생성하지 않습니다.
