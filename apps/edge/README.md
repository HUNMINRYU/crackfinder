# Mock edge producer

**LOCAL LOOPBACK DEVELOPMENT ONLY.** 합성 transport 테스트이며 카메라/모터/CUDA가 필요 없습니다.
루트에서 API를 시작한 다음 `uv run python -m apps.edge.mock --count 5 --interval 1`.
매번 mock 검사를 새로 만들고 지정된 개수만 전송한 뒤 종료합니다.
`--count` >=1, `--interval` 유한수 >=0. HTTP timeout은 5초이며 실패 시 비정상 종료합니다.
`--base-url`은 loopback HTTP가 기본이며, 다른 주소는 `CRACKFINDER_API_TOKEN`이 설정된 경우에만 허용합니다(아래 'Jetson D435i 촬영' 참고). 프록시 환경변수는 사용하지 않습니다.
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
장치 이름은 인증 수단이 아닙니다. 서버 인증은 `CRACKFINDER_API_TOKEN` 공유 토큰으로 합니다.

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
- `--base-url`은 기존 mock 생산기와 같이 loopback HTTP가 기본이며, 다른 주소는 `CRACKFINDER_API_TOKEN`이 있어야 합니다.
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

## 미전송 사진 보관과 복구

위 `apps.edge.capture`는 기존 즉시 업로드 명령입니다. API 중단에 대비하려면
아래 **별도 명령 `apps.edge.recovery`**를 사용합니다. 기존 명령의 동작은 바꾸지 않았습니다.

### 1. API가 켜져 있을 때 검사 준비

저장소 루트에서 실행합니다. 공통 옵션 `--outbox`, `--base-url`, `--max-photos`,
`--max-bytes`는 `prepare`·`capture`·`flush`·`status` **앞에** 적습니다.

```bash
uv run python -m apps.edge.recovery prepare --name "복구 가능한 사진 검사"
```

출력된 `inspection_id`를 보관합니다. 아래 `EXISTING_LIVE_INSPECTION_UUID`를 그 값으로
바꿉니다. 검사 준비는 API가 켜져 있어야 하며, 실제로 존재하는 `live` 검사를 사용합니다.

### 2. 새 사진 촬영과 보관

```bash
uv run python -m apps.edge.recovery capture \
  --inspection-id EXISTING_LIVE_INSPECTION_UUID \
  --ssh-target user@jetson --device-id jetson-dev --camera-name SC-100 \
  --count 5 --interval 2
```

- 새 JPEG를 SSH로 받은 뒤, 사진 번호·검사 번호·장치·시각·프레임·카메라 이름과
  원본을 Mac의 `runtime/pending-photos.sqlite3`에 한 트랜잭션으로 먼저 저장합니다.
- API가 꺼져 있어도 SSH 촬영이 가능하면 지정한 횟수만큼 새 사진을 보관합니다.
  각 촬영 뒤 대기 사진을 오래된 순서로 전송하므로 촬영 도중 API가 복구되면 함께 비웁니다.
- 연결 오류와 서버 5xx는 원본을 남기고 다음 촬영을 진행합니다. 4xx, 잘못된 응답,
  SSH·카메라·로컬 저장 오류는 촬영을 멈춥니다. 이미 보관한 사진은 지우지 않습니다.
- API 성공 응답의 사진·검사·장치·촬영 정보와 바이트 수가 일치한 사진만 대기 목록에서
  제거합니다. 서버 저장 뒤 응답만 잃어도 원래 번호로 재전송하여 중복 저장을 방지합니다.
- 모든 촬영이 끝났지만 미전송 사진이 남으면 **종료 코드 3**입니다. 저장 실패로
  모두 사라졌다는 뜻이 아닙니다. 마지막 JSON의 `pending`, `next_frame_id`를 확인합니다.
- 새 촬영을 이어갈 때는 같은 검사 번호와 마지막 `next_frame_id`를 `--frame-id`로
  지정합니다. 재실행만으로 프레임 번호를 자동 계산하지 않습니다.

### 3. API를 복구한 뒤 재전송

```bash
uv run python -m apps.edge.recovery status
uv run python -m apps.edge.recovery flush
uv run python -m apps.edge.recovery status
```

`status`는 API·SSH 없이 대기 사진 수와 JPEG 바이트 합계를 표시합니다.
`flush`는 새 사진을 찍지 않고 보관된 원본·번호를 그대로 전송합니다. 정상적으로 비우면
종료 코드 0, `pending: 0`입니다. 프로그램을 종료했다가 다시 실행해도 같은 파일을 읽습니다.
`Ctrl+C`는 종료 코드 130이며, 이미 커밋된 대기 사진은 유지합니다.

### 보관 한도와 실행 환경

- 기본 한도는 대기 사진 1,000장, JPEG 합계 256MiB입니다. 촬영 전에 최대 JPEG
  한 장(8MiB)을 보관할 여유를 확인하므로 바이트 한도에 가까우면 일찍 중단할 수 있습니다.
  꽉 찼다고 오래된 사진을 덮어쓰거나 버리지 않습니다.
- 예: `uv run python -m apps.edge.recovery --max-photos 100 --max-bytes 67108864 status`.
  한도는 JPEG 합계 기준이며 SQLite 파일·저널의 물리적 용량 상한이 아닙니다.
- 다른 대기 파일은 `--outbox runtime/another-pending.sqlite3`로 지정합니다.
  같은 대기 파일에는 촬영·복구 명령을 한 번에 하나만 실행합니다. 서버별 파일을 구분하고,
  API DB와 같은 파일을 사용하지 않습니다.
- API가 다른 포트라면 모든 네트워크 명령에 같은 `--base-url http://127.0.0.1:PORT`를
  지정합니다. 다른 DB에 검사 번호가 없으면 404로 멈추고 원본을 남깁니다.
  미전송 파일을 지우거나 사진 번호를 새로 만들어 문제를 숨기지 않습니다.
- 대기 사진은 **현재 촬영 제어기인 Mac의 영구 보관 파일**에 있습니다. Jetson에
  프로그램을 설치하거나 Jetson 단독 오프라인 촬영을 구현하지 않았습니다.
  Jetson 전원·카메라·SSH가 끊기면 새 촬영은 멈추며, 이미 Mac에 보관한 사진만 복구합니다.
- API 주소는 loopback HTTP가 기본이고, 다른 주소는 `CRACKFINDER_API_TOKEN`이 있어야 합니다. 프록시 환경변수는 사용하지 않습니다.
  AI 분석·모터·거리 센서·영상 스트리밍은 이 명령의 범위가 아닙니다.

실제 카메라가 있는 담당자는 아래 수동 검증 도구로 API 중단·다섯 장 보관·재시작·복구를
한 번에 확인할 수 있습니다. **새 사진 다섯 장을 촬영**하고, 별도의 검증용 DB와
대기 파일을 `runtime/`에 보관합니다. 기본 사용자 DB나 기존 API를 중단하지 않습니다.

```bash
uv run --no-sync python tests/check_photo_recovery.py \
  --ssh-target user@jetson --device-id jetson-dev
```

구성 의도: 검사 준비 → 촬영·보관 → 상태 확인·복구 순서로 바로 실행할 수 있게 나눴습니다.
현재 Mac 보관과 향후 Jetson 단독 보관을 구분하여 실제로 가능한 복구 범위를 명시했습니다.

## Jetson D435i 촬영 → 노트북 API (Wi-Fi·Tailscale)

D435i는 Jetson에 USB 3로 꽂고, **촬영 명령을 Jetson에서** 실행합니다. 사진은 Jetson의 대기 파일에 먼저 저장된 뒤 노트북 API로 전송되므로, 와이파이가 끊겨도 원본이 남습니다.

1. 노트북에서 API를 네트워크에 엽니다. 토큰 없이 `--host 0.0.0.0`으로 열지 않습니다.

```bash
export CRACKFINDER_API_TOKEN=$(python3 -c "import secrets;print(secrets.token_urlsafe(24))")
echo $CRACKFINDER_API_TOKEN   # 이 값을 Jetson에도 똑같이 설정
uv run uvicorn apps.api.main:app --host 0.0.0.0 --port 8000
```

- 토큰이 설정되면 노트북 자신(127.0.0.1)을 뺀 모든 요청에 `Authorization: Bearer <토큰>`이 필요합니다. 없거나 틀리면 401, WebSocket은 1008로 닫힙니다.
- 노트북 브라우저의 웹 화면은 자기 자신에서 접속하므로 바뀌는 것이 없습니다.

2. Jetson에서 같은 토큰을 설정하고 검사를 만든 뒤 촬영합니다. `<노트북IP>`는 같은 핫스팟의 IP 또는 Tailscale IP(`tailscale ip -4`)입니다.

```bash
export CRACKFINDER_API_TOKEN=<노트북과 같은 값>
R="uv run --with pyrealsense2 python -m apps.edge.recovery --base-url http://<노트북IP>:8000"
$R prepare --name "D435i 검사"
$R capture --camera realsense --inspection-id <출력된 ID> --device-id jetson-d435i --camera-name D435i --count 10 --interval 1
$R status   # 미전송 사진 수
$R flush    # 연결이 돌아온 뒤 남은 사진 재전송
```

- 컬러 1280×720 JPEG(품질 90)을 찍습니다. 시작할 때 자동 노출이 안정되도록 30프레임을 버립니다. 촬영 시각은 Jetson의 UTC 시각입니다.
- 깊이·IMU는 아직 업로드하지 않습니다. 2026-11-23 실측에서 IMU 센서는 보이지 않았습니다.
- 토큰 없이 노트북이 아닌 주소를 주면 시작 전에 종료 코드 2로 멈춥니다.
- 기존 `--camera ssh-usb`(기본값, Mac이 SSH로 웹캠을 찍는 방식)는 그대로이며 `--ssh-target`이 필요합니다.

## 시연 전체 실행 순서 (노트북 + Jetson)

2026-11-23 실측한 순서입니다. 노트북에서 API와 웹을 띄우고, Jetson에서 촬영과 AI 분석을 각각 터미널 하나씩 띄웁니다. 노트북과 Jetson은 같은 핫스팟이나 Tailscale에 연결합니다.

**노트북 터미널 1 — API**

```bash
export CRACKFINDER_API_TOKEN=<시연용 토큰>
uv run uvicorn apps.api.main:app --host 0.0.0.0 --port 8000
```

**노트북 터미널 2 — 웹** (`http://127.0.0.1:5173` 접속)

```bash
cd apps/web && npm run dev
```

**Jetson 터미널 1 — 촬영** (검사 만들기 → 1초 간격 촬영)

```bash
export CRACKFINDER_API_TOKEN=<같은 토큰>
R="uv run --with pyrealsense2 python -m apps.edge.recovery --base-url http://<노트북IP>:8000"
$R prepare --name "모형 관 시연"                       # 출력된 inspection_id 기록
$R capture --camera realsense --exposure <값> --inspection-id <ID> \
  --device-id jetson-d435i --camera-name D435i --count 600 --interval 1
```

**Jetson 터미널 2 — AI 분석** (GPU, 새 사진이 오면 계속 분석)

```bash
export CRACKFINDER_API_TOKEN=<같은 토큰>
.venv/bin/python -m apps.edge.analyze --model best.pt --model-version crackfinder-best \
  --base-url http://<노트북IP>:8000 --inspection-id <ID> \
  --markers runtime/markers/table.json --watch 2
```

- 웹에서 검사를 열면 로봇 위치와 결함이 3D 관 위에 표시되고, "상세 검토"에서 원본 사진 위 결함 박스와 이름을 볼 수 있습니다.
- 끝낼 때는 두 Jetson 터미널에서 `Ctrl+C`를 누릅니다. 와이파이가 끊겼다면 연결을 되살린 뒤 `$R flush`로 남은 사진을 보냅니다.
- Jetson의 YOLO는 GPU(`cuda:0`)에서 사진 1장에 약 0.083초 걸립니다(CPU는 약 5초). 실행할 때 나오는 "No published PyTorch CUDA builds … support this GPU" 경고는 무시해도 됩니다.

### 한 장씩 찍기 (`--manual`, `--preview`)

- `--manual`: 터미널에서 Enter를 누를 때마다 한 장 찍습니다. `q`+Enter로 끝냅니다. `--count`는 최대 장수입니다.
- `--preview --markers runtime/markers/table.json`: Jetson 화면에 실시간 카메라 창을 띄웁니다. 보이는 표식을 초록 테두리로 표시하고, 표식 번호·붙인 위치·카메라까지 거리와 계산된 로봇 위치를 화면 위쪽에 보여 줍니다. 원하는 위치에서 **Space 또는 Enter**로 찍고, **Q 또는 Esc**로 끝냅니다. 창이 필요하므로 Jetson 모니터의 터미널에서 실행합니다.
- 두 방식 모두 버튼을 누른 순간의 사진을 저장하고, 업로드·미전송 보관은 일반 촬영과 같습니다.

### 구간 표식으로 위치 붙이기 (`--markers`)

- `apps.edge.markers sheet`로 만든 `table.json`을 주면, 사진에서 ArUco 표식을 찾아 이벤트에 위치(`position`, `source=marker`)를 붙입니다. 실제로 붙인 거리를 줄자로 재서 `table.json` 값을 고친 뒤 씁니다.
- 표식이 안 보이는 사진은 앞뒤 표식 사진의 촬영 시각으로 위치를 나눠 붙입니다(`source=interpolated`). 앞뒤 표식이 없으면 위치는 비워 둡니다(추정하지 않음).
- `--watch`일 때 표식 없는 사진은 다음 표식을 최대 `--hold`초(기본 10초) 기다렸다가 저장합니다. 그래서 웹에 결과가 몇 초 늦게 뜰 수 있습니다.
- `--hfov`는 컬러 카메라 가로 화각입니다(D435i 기본 69°). 카메라 보정 전이라 위치 오차를 거리의 25% + 5cm로 함께 저장합니다.

### 노출 고정 (`--exposure`)

- 모형 관 안에서는 조명이 일정하므로 자동 노출을 끄고 값을 고정합니다. 그래야 사진끼리 밝기가 같아져 AI 결과를 비교할 수 있습니다.
- 값의 단위는 카메라 단위이며, 2026-11-23 실측 기준 범위는 1~10000, 자동 노출 시작값은 166입니다. 범위를 벗어나면 촬영 전에 멈춥니다.
- LED를 켠 관 안에서 사진을 몇 장 찍어 보고 너무 어둡거나 밝지 않은 값을 골라 `table.json`과 함께 기록해 둡니다.

## 저장된 사진 AI 분석 (YOLO)

분석하지 않은 사진(`inference_status: not_run`)을 가져와 YOLO로 판정하고, 결과를 `photo_id`가 연결된 탐지 이벤트로 저장합니다.
같은 사진·같은 모델 버전은 항상 같은 `event_id`를 쓰므로 다시 실행해도 결과가 중복되지 않습니다.

```bash
uv sync --group inference   # 처음 한 번: ultralytics·torch 설치(AGPL-3.0, 수 GB)
uv run --no-sync python -m apps.edge.analyze --model best.pt --model-version crackfinder-yolov8m-r1
```

- `--model`: AI 담당이 준 가중치 파일. 연결 확인만 할 때는 공개 `yolov8n.pt`(COCO 사물 80종, 균열 모델 아님)를 써도 됩니다.
- `--inspection-id`로 특정 검사만, `--conf`·`--imgsz`로 판정 기준·입력 크기를 바꿉니다.
- 모델 오류나 형식이 맞지 않는 출력은 해당 사진을 `failed`로 기록하고 다음 사진으로 넘어갑니다. API 통신 오류는 종료 코드 1로 멈춥니다.
- 웹의 사진 패널 하단에 미실행·완료·실패 상태가 표시되고, 결과는 탐지 이벤트 목록에 나타납니다.

## 구간 표식으로 로봇 위치 구하기 (초안, 2026-11-02)

`apps/edge/markers.py`는 모형 관에 붙일 ArUco 표식(DICT_4X4_50)을 인쇄하고, 사진에서 표식을 찾아 로봇 위치(`position`)를 계산합니다. OpenCV가 필요하므로 `--group inference` 환경에서 실행합니다.

```bash
# 1. 인쇄물 만들기: 0 m부터 0.5 m 간격 11장, 표식 한 변 100 mm
uv run --group inference python -m apps.edge.markers sheet --count 11 --spacing 0.5 --size-mm 100 --out runtime/markers
# 2. 실제 붙인 위치를 줄자로 재서 runtime/markers/table.json의 거리 값을 고칩니다.
# 3. 사진에서 위치 계산
uv run --group inference python -m apps.edge.markers detect runtime/markers/table.json photo.jpg --hfov 69
```

- 인쇄할 때 **배율 100%(실제 크기)**로 뽑고, 아래 100 mm 선을 자로 재서 확인합니다. 크기가 다르면 거리 계산이 틀어집니다.
- 로봇 위치 = 가장 크게 보인 표식의 위치 − 카메라에서 표식까지 거리. 거리는 표식 크기와 카메라 가로 화각(`--hfov`, D435i 컬러 69°)으로 계산합니다. 카메라 보정 전이라 예상 오차는 거리의 25% + 5 cm로 적습니다.
- 표식 사이 사진은 `interpolate()`가 앞뒤 표식 시각으로 선형 보간합니다(`source=interpolated`). 처음 표식 전·마지막 표식 뒤는 위치 미상(null)입니다.
- 2026-11-23부터 `apps.edge.analyze --markers`로 AI 분석 결과에 위치를 붙입니다(위 '시연 전체 실행 순서' 참고). 화각 보정은 카메라를 로봇에 장착한 뒤 합니다.
