# Jetson 첫 연결 체크리스트

개발용 Jetson Orin Nano Super와 SC-100 USB 카메라에서 새 사진 촬영·전송을 검증했습니다.
확인된 OS는 Ubuntu 24.04.5 LTS, L4T 39.2.1입니다. GPU 추론·실제 모델은 아직 검증하지 않았습니다.
설치 환경을 다시 만들기 전에 현재 상태를 확인합니다.

실제 촬영 명령은 API가 실행되는 Mac에서 사용합니다:

```bash
uv run python -m apps.edge.capture --ssh-target user@jetson \
  --device-id jetson-dev --camera-name SC-100 --count 3 --interval 2
```

실제 SSH 대상으로 바꾸되 장치 이름은 IP가 바뀌어도 유지합니다.
USB 카메라의 MJPEG 1280×720 입력과 v4l2-ctl을 사용합니다.
CSI NoIR 카메라와 GPU 추론 성공을 이 시험 결과로 주장하지 않습니다.

1. 기존 데이터를 백업하고 JetPack·메모리·저장공간을 기록합니다. 무조건 재설치하지 않습니다.
2. 설치 환경 확인: cat /etc/nv_tegra_release, python3 --version, free -h, df -h /
3. Python CPU mock부터 실행합니다. PyTorch/CUDA는 기본 의존성에 포함하지 않습니다.
4. NVIDIA 호환표에 맞춘 PyTorch 환경을 AI 담당과 정하고 GPU 추론을 별도 시험합니다.
5. USB 카메라 또는 녹화 입력을 연결하고 프레임 번호·촬영 시각·처리 지연을 기록합니다.
6. 실제 LAN 연결 전 인증·방화벽 정책을 구현합니다. 개발용 무인증 API를 인터넷에 공개하지 않습니다.
7. 같은 환경 폴더를 동시에 수정하지 않고, 모델·전처리·TensorRT 엔진의 버전을 기록합니다.

공식 참고: https://docs.nvidia.com/deeplearning/frameworks/install-pytorch-jetson-platform/index.html
