/** 카메라 자리 표시와 로봇 이동 거리를 보여주는 초기 대시보드 프로토타입입니다. */
export default function Dashboard({ displayDistance }) {
  return (
    <div style={{ padding: '30px', display: 'flex', flexDirection: 'column', gap: '20px', height: '100%' }}>
      <h2>UnderLab 관제 대시보드</h2>
      
      {/* 실시간 영상 화면 */}
      <div style={{ 
        width: '100%', 
        aspectRatio: '16/9', 
        backgroundColor: 'black', 
        border: '2px solid #444', 
        position: 'relative', 
        display: 'flex', 
        alignItems: 'center', 
        justifyContent: 'center',
        borderRadius: '8px'
      }}>
        <div style={{ position: 'absolute', top: 15, left: 15, color: 'red', fontWeight: 'bold' }}>
          🔴 REC
        </div>
        <p style={{ color: '#888' }}>카메라 영상 스트리밍 대기 중...</p>
      </div>

      {/* 상태 로그 패널 */}
      <div style={{ backgroundColor: '#2a2a2a', padding: '20px', borderRadius: '8px' }}>
        <h3 style={{ marginBottom: '15px' }}>실시간 탐지 로그</h3>
        <p style={{ fontSize: '1.2rem', color: '#4ade80' }}>▶ 로봇 이동 거리: {displayDistance}m</p>
        <hr style={{ border: '0.5px solid #444', margin: '15px 0' }} />
        <p style={{ color: '#f87171' }}>[5.0m] 우측 벽면 균열 탐지 - 정확도 85%</p>
        <p style={{ color: '#9ca3af' }}>[2.1m] 미세 스크래치 (위험도 낮음)</p>
      </div>
    </div>
  );
}
