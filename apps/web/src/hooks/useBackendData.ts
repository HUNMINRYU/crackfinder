/** 백엔드의 검사·결함·최근 사진을 주기적으로 받아 화면 상태로 보관합니다. */
import { useCallback, useEffect, useRef, useState } from 'react';
import { loadSnapshot, type BackendSnapshot } from '../api/crackfinder';

const POLL_MS = 3000;

export function useBackendData() {
  const [snapshot, setSnapshot] = useState<BackendSnapshot>({ inspections: [], eventsMap: {}, latestPhotos: {} });
  const [loaded, setLoaded] = useState(false);
  const [error, setError] = useState('');
  const inFlight = useRef(false);

  // 이전 요청이 끝나기 전에는 다시 요청하지 않아 느린 연결에서 응답 순서가 뒤바뀌지 않게 합니다.
  const refresh = useCallback(async () => {
    if (inFlight.current) return;
    inFlight.current = true;
    try {
      setSnapshot(await loadSnapshot());
      setLoaded(true);
      setError('');
    } catch (caught) {
      // 연결이 끊겨도 마지막으로 받은 데이터는 그대로 두고 오류만 알립니다.
      setError(caught instanceof Error ? caught.message : '연결 오류');
    } finally {
      inFlight.current = false;
    }
  }, []);

  useEffect(() => {
    void refresh();
    const timer = window.setInterval(() => void refresh(), POLL_MS);
    return () => window.clearInterval(timer);
  }, [refresh]);

  return { ...snapshot, loaded, error, refresh };
}
