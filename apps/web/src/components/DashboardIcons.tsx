/** 관제 화면에서 공유하는 선 아이콘과 카메라 대기 화면입니다. */
export type DashboardIconName = 'box' | 'calendar' | 'camera' | 'chart' | 'warning' | 'expand' | 'fullscreen' | 'pin' | 'ruler' | 'person' | 'robot';
export type StreamStatus = 'live' | 'connecting' | 'offline';
export function CameraViewport({ date, status, recorded = false, expanded = false, photo }: { date: string; status: StreamStatus; recorded?: boolean; expanded?: boolean; photo?: { url: string; captured_at: string } }) {
  // 실시간 영상 전송 전까지는 로봇이 마지막으로 올린 사진을 보여줍니다. 사진이 없으면 기존 대기 화면을 유지합니다.
  if (photo) return (
    <div className={`camera-screen camera-screen-live camera-screen-photo${expanded ? ' camera-screen-expanded' : ''}`}>
      <img className="camera-latest-photo" src={photo.url} alt={`로봇이 마지막으로 저장한 관로 내부 사진 · ${new Date(photo.captured_at).toLocaleString('ko-KR', { hour12: false })}`} />
      <div className="camera-label">카메라 01<br/><strong>최근 저장 사진</strong></div>
      <div className="camera-timestamp">{new Date(photo.captured_at).toLocaleTimeString('ko-KR', { hour12: false })}</div>
    </div>
  );
  return (
    <div className={`camera-screen camera-screen-${status}${expanded ? ' camera-screen-expanded' : ''}`}>
      <div className="camera-label">
        카메라 01<br/><strong>관로 내부</strong>
      </div>
      {(recorded || status !== 'connecting') && <div className="camera-timestamp">{recorded || status === 'offline' ? `마지막 프레임 ${date}:17` : `${date}:17`}</div>}
      <div className="camera-stream-placeholder">
        <DashboardIcon name="camera" />
        {recorded ? <span>녹화 영상 대기 중</span> : status === 'connecting' ? <><i className="camera-spinner" /><span>연결 중…</span></> : <span>{status === 'offline' ? '카메라 연결을 확인해 주세요' : '영상 데이터를 기다리는 중'}</span>}
      </div>
    </div>
  );
}

export function DashboardIcon({ name }: { name: DashboardIconName }) {
  const sharedProps = {
    'aria-hidden': true as const,
    className: 'dashboard-icon',
    fill: 'none',
    stroke: 'currentColor',
    strokeLinecap: 'round' as const,
    strokeLinejoin: 'round' as const,
    strokeWidth: 1.8,
    viewBox: '0 0 24 24',
  };

  switch (name) {
    case 'box':
      return <svg {...sharedProps}><path d="m12 3 8.5 4.75v8.5L12 21l-8.5-4.75v-8.5L12 3Z" /><path d="m3.8 7.9 8.2 4.6 8.2-4.6M12 12.5V21M7.8 5.35l8.3 4.65M16.2 5.35 7.9 10" /></svg>;
    case 'calendar':
      return <svg {...sharedProps}><rect x="3.5" y="5" width="17" height="16" rx="2" /><path d="M7.5 3v4M16.5 3v4M3.5 9.5h17M8 13h.01M8 16.5h.01M12 13h.01m-.01 3.5h.01m4-3.5h.01" /><path d="m15.2 17 1.2 1.2 2.2-2.4" /></svg>;
    case 'camera':
      return <svg {...sharedProps}><path d="M4 7h3l1.5-2h7L17 7h3a1.5 1.5 0 0 1 1.5 1.5v10A1.5 1.5 0 0 1 20 20H4a1.5 1.5 0 0 1-1.5-1.5v-10A1.5 1.5 0 0 1 4 7Z" /><circle cx="12" cy="13" r="3.5" /></svg>;
    case 'chart':
      return <svg {...sharedProps}><path d="M4 20V4M4 20h17" /><path d="M8 16v-5M12 16V7M16 16v-8M20 16v-4" /></svg>;
    case 'warning':
      return <svg {...sharedProps}><path d="M10.3 4.6 2.9 18a2 2 0 0 0 1.75 3h14.7a2 2 0 0 0 1.75-3L13.7 4.6a2 2 0 0 0-3.4 0Z" /><path d="M12 9v4.5M12 17h.01" /></svg>;
    case 'expand':
      return <svg {...sharedProps}><path d="M8 4H5a1 1 0 0 0-1 1v3M16 4h3a1 1 0 0 1 1 1v3M20 16v3a1 1 0 0 1-1 1h-3M8 20H5a1 1 0 0 1-1-1v-3" /></svg>;
    case 'fullscreen':
      return <svg {...sharedProps}><path d="M8 3H5a2 2 0 0 0-2 2v3M16 3h3a2 2 0 0 1 2 2v3M21 16v3a2 2 0 0 1-2 2h-3M3 16v3a2 2 0 0 0 2 2h3" /></svg>;
    case 'pin':
      return <svg {...sharedProps}><path d="M20 10c0 5-8 11-8 11S4 15 4 10a8 8 0 1 1 16 0Z" /><circle cx="12" cy="10" r="2.5" /></svg>;
    case 'ruler':
      return <svg {...sharedProps}><path d="M4 7h16v10H4zM8 7v4m4-4v2m4-2v4m4-4v2" /></svg>;
    case 'person':
      return <svg {...sharedProps}><circle cx="12" cy="7" r="3.5" /><path d="M4.5 21v-2.5a7.5 7.5 0 0 1 15 0V21" /></svg>;
    case 'robot':
      return <svg {...sharedProps}><rect x="5" y="7" width="14" height="13" rx="3" /><path d="M12 7V3M10 3h4M2 12v5m20-5v5M9 16h6" /><circle cx="9" cy="12" r=".75" /><circle cx="15" cy="12" r=".75" /></svg>;
  }
}

