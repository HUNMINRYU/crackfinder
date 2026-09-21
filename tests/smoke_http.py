"""Optional real-HTTP smoke check: python tests/smoke_http.py. No hardware."""
import os
from pathlib import Path
import socket
import subprocess
import sys
import tempfile
import time
import httpx

root = Path(__file__).resolve().parents[1]
with socket.socket() as sock:
    sock.bind(("127.0.0.1", 0))
    port = sock.getsockname()[1]
url = f"http://127.0.0.1:{port}"
with tempfile.TemporaryDirectory(dir=root / "tests", prefix=".smoke-") as temp:
    env = dict(os.environ, CRACKFINDER_DB_PATH=str(Path(temp) / "smoke.db"), PYTHONDONTWRITEBYTECODE="1")
    server = subprocess.Popen([sys.executable, "-m", "uvicorn", "apps.api.main:app", "--host", "127.0.0.1", "--port", str(port)],
                              cwd=root, env=env, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    try:
        with httpx.Client(base_url=url, timeout=2, trust_env=False) as client:
            for attempt in range(100):
                try:
                    response = client.get("/health")
                    response.raise_for_status()
                    break
                except httpx.HTTPError:
                    if server.poll() is not None:
                        raise RuntimeError("Uvicorn stopped before startup")
                    time.sleep(0.1)
            else:
                raise RuntimeError("Uvicorn startup timeout")
            subprocess.run([sys.executable, "-m", "apps.edge.mock", "--count", "5", "--interval", "0", "--base-url", url],
                           cwd=root, env=env, check=True, timeout=30)
            events = client.get("/events").json()
            assert len(events) == 5
            assert all(e["observed_position_m"] is None and e["source_mode"] == "mock" for e in events)
            print("PASS: Uvicorn + HTTPX CLI producer stored 5 mock events with null positions")
    finally:
        server.terminate()
        try:
            server.wait(timeout=5)
        except subprocess.TimeoutExpired:
            server.kill()
            server.wait(timeout=5)
