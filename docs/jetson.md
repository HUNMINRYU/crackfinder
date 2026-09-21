# Jetson 첫 연결 체크리스트

현재 저장소는 Jetson 실기기에서 검증되지 않았습니다. 노트북 mock 실행이 된다고 GPU 추론까지 된 것은 아닙니다.

1. 기존 데이터를 백업하고 JetPack·메모리·저장공간을 기록합니다. 무조건 재설치하지 않습니다.
2. 설치 환경 확인: cat /etc/nv_tegra_release, python3 --version, free -h, df -h /
3. Python CPU mock부터 실행합니다. PyTorch/CUDA는 기본 의존성에 포함하지 않습니다.
4. NVIDIA 호환표에 맞춘 PyTorch 환경을 AI 담당과 정하고 GPU 추론을 별도 시험합니다.
5. USB 카메라 또는 녹화 입력을 연결하고 프레임 번호·촬영 시각·처리 지연을 기록합니다.
6. 실제 LAN 연결 전 인증·방화벽 정책을 구현합니다. 개발용 무인증 API를 인터넷에 공개하지 않습니다.
7. 같은 환경 폴더를 동시에 수정하지 않고, 모델·전처리·TensorRT 엔진의 버전을 기록합니다.

공식 참고: https://docs.nvidia.com/deeplearning/frameworks/install-pytorch-jetson-platform/index.html
