import React, { useState } from 'react';
import Header from './components/Header';
import StatsOverview from './components/StatsOverview';
import DetectionLogPanel, { Decision, DetectionEvent } from './components/DetectionLogPanel';
import ThreeViewer from './components/ThreeViewer';
import { INITIAL_INSPECTIONS, INITIAL_EVENTS, Inspection } from './mockData';

export default function App() {
  const [inspections, setInspections] = useState<Inspection[]>(INITIAL_INSPECTIONS);
  const [selectedInspectionId, setSelectedInspectionId] = useState<string>('insp-001');
  const [eventsMap, setEventsMap] = useState(INITIAL_EVENTS);
  const [newInspectionName, setNewInspectionName] = useState('');
  const [activeEvent, setActiveEvent] = useState<DetectionEvent | null>(null);

  const currentEvents = eventsMap[selectedInspectionId] || [];

  const handleCreateInspection = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newInspectionName.trim()) return;

    const newId = `insp-${Date.now()}`;
    const newInspection: Inspection = {
      id: newId,
      name: newInspectionName.trim(),
      source_mode: 'mock',
    };

    setInspections((prev) => [newInspection, ...prev]);
    setEventsMap((prev) => ({ ...prev, [newId]: [] }));
    setSelectedInspectionId(newId);
    setNewInspectionName('');
  };

  const handleReview = async (eventId: string, decision: Decision, note: string) => {
    setEventsMap((prev) => {
      const list = prev[selectedInspectionId] || [];
      const updatedList = list.map((evt) =>
        evt.event_id === eventId ? { ...evt, review: { decision, note } } : evt
      );
      return { ...prev, [selectedInspectionId]: updatedList };
    });
  };

  // CSV 리포트 내보내기 다운로드 기능
  const handleExportCSV = () => {
    if (currentEvents.length === 0) {
      alert('내보낼 데이터가 없습니다.');
      return;
    }

    const headers = ['Event ID', 'Frame ID', 'Position(m)', 'Detections', 'Decision', 'Note'];
    const rows = currentEvents.map((e) => [
      e.event_id,
      e.frame_id,
      e.observed_position_m ?? 'N/A',
      e.detections.map((d) => `${d.class_id}(${(d.score * 100).toFixed(0)}%)`).join('; ') || 'None',
      e.review.decision,
      `"${e.review.note || ''}"`,
    ]);

    const csvContent = 'data:text/csv;charset=utf-8,\uFEFF' + [headers, ...rows].map((r) => r.join(',')).join('\n');
    const encodedUri = encodeURI(csvContent);
    const link = document.createElement('a');
    link.setAttribute('href', encodedUri);
    link.setAttribute('download', `CrackFinder_Report_${selectedInspectionId}.csv`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  };

  const pendingCount = currentEvents.filter((e) => e.review.decision === 'pending').length;
  const locationCount = currentEvents.filter((e) => e.observed_position_m != null).length;

  // 카드 클릭 시 3D 로봇 위치 업데이트 (양방향 연동)
  const currentRobotZ = activeEvent?.observed_position_m ?? (currentEvents[0]?.observed_position_m ?? -5);

  return (
    <div className="app-container">
      <Header connection="online" />

      {/* Control Panel */}
      <div className="control-row">
        <select
          value={selectedInspectionId}
          onChange={(e) => {
            setSelectedInspectionId(e.target.value);
            setActiveEvent(null);
          }}
        >
          {inspections.map((i) => (
            <option key={i.id} value={i.id}>
              {i.name} ({i.source_mode})
            </option>
          ))}
        </select>

        <form onSubmit={handleCreateInspection} style={{ display: 'flex', gap: '8px', flex: 1 }}>
          <input
            type="text"
            placeholder="새 모의 검사 이름 입력 후 엔터"
            value={newInspectionName}
            onChange={(e) => setNewInspectionName(e.target.value)}
            style={{ flex: 1 }}
          />
          <button type="submit" className="btn-primary">
            + 새 검사 생성
          </button>
        </form>

        <button className="btn-secondary" onClick={handleExportCSV}>
          📄 리포트 내보내기 (CSV)
        </button>
      </div>

      <StatsOverview
        total={currentEvents.length}
        pending={pendingCount}
        locationReceivedCount={locationCount}
      />

      {/* Main Grid */}
      <div className="visual-grid">
        <div className="card">
          <div className="panel-header">
            <h2>3D 디지털 트윈 관제</h2>
            {activeEvent && (
              <span style={{ fontSize: '13px', color: '#0064ff', fontWeight: 600 }}>
                선택 위치: {activeEvent.observed_position_m}m (프레임 #{activeEvent.frame_id})
              </span>
            )}
          </div>
          <div style={{ height: '320px', width: '100%', borderRadius: '12px', overflow: 'hidden' }}>
            <ThreeViewer robotZ={currentRobotZ} />
          </div>
        </div>

        <div className="card">
          <div className="panel-header">
            <h2>실시간 카메라 스트림</h2>
          </div>
          <div
            style={{
              height: '320px',
              background: '#191f28',
              borderRadius: '12px',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              color: '#8b95a1',
            }}
          >
            카메라 스트리밍 준비 완료 (Mock Mode)
          </div>
        </div>
      </div>

      <DetectionLogPanel
        events={currentEvents}
        connection="online"
        activeEventId={activeEvent?.event_id || null}
        onSelectEvent={(evt) => setActiveEvent(evt)}
        onReview={handleReview}
      />
    </div>
  );
}