import React, { useState } from 'react';
import Header from './components/Header';
import StatsOverview from './components/StatsOverview';
import DetectionLogPanel, { Decision, DetectionEvent } from './components/DetectionLogPanel';
import ThreeViewer from './components/ThreeViewer';
import { INITIAL_INSPECTIONS, INITIAL_EVENTS, Inspection } from './mockData';

type FilterType = 'all' | 'pending' | 'confirmed' | 'high_risk';

export default function App() {
  const [inspections, setInspections] = useState<Inspection[]>(INITIAL_INSPECTIONS);
  const [selectedInspectionId, setSelectedInspectionId] = useState<string>('insp-001');
  const [eventsMap, setEventsMap] = useState(INITIAL_EVENTS);
  const [newInspectionName, setNewInspectionName] = useState('');
  const [activeEvent, setActiveEvent] = useState<DetectionEvent | null>(null);
  const [filter, setFilter] = useState<FilterType>('all');

  const currentEvents = eventsMap[selectedInspectionId] || [];

  // 오른쪽 하단 필터 박스 로직
  const filteredEvents = currentEvents.filter((evt) => {
    if (filter === 'pending') return evt.review.decision === 'pending';
    if (filter === 'confirmed') return evt.review.decision === 'confirmed';
    if (filter === 'high_risk') return evt.detections.some((d) => d.score >= 0.8);
    return true;
  });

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

  const currentRobotZ = activeEvent?.observed_position_m ?? (currentEvents[0]?.observed_position_m ?? -5);

  return (
    <div className="app-container">
      <Header connection="online" />

      {/* Control Panel Toolbar */}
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
              {i.name} ({i.source_mode.toUpperCase()})
            </option>
          ))}
        </select>

        <form onSubmit={handleCreateInspection} style={{ display: 'flex', gap: '8px', flex: 1 }}>
          <input
            type="text"
            placeholder="Enter new inspection session name..."
            value={newInspectionName}
            onChange={(e) => setNewInspectionName(e.target.value)}
            style={{ flex: 1 }}
          />
          <button type="submit" className="btn-primary">
            + CREATE INSPECTION
          </button>
        </form>

        <button className="btn-secondary" onClick={handleExportCSV}>
          EXPORT REPORT (CSV)
        </button>
      </div>

      {/* 이미지와 동일한 2컬럼 레이아웃 구도 */}
      <div className="dashboard-grid">
        {/* 왼쪽 컬럼: 3D 뷰어 + 하단 탐지 카드리스트 */}
        <div className="left-column">
          <div className="panel-border">
            <div className="panel-header">
              <h2>3D PIPELINE TWIN VIEWER</h2>
              {activeEvent && (
                <span style={{ fontSize: '11px', color: '#171717', fontWeight: 700 }}>
                  SELECTED FRAME #{activeEvent.frame_id} ({activeEvent.observed_position_m}m)
                </span>
              )}
            </div>
            <div style={{ height: '360px', width: '100%', overflow: 'hidden', background: '#F5F5F3' }}>
              <ThreeViewer robotZ={currentRobotZ} />
            </div>
          </div>

          <DetectionLogPanel
            events={filteredEvents}
            connection="online"
            activeEventId={activeEvent?.event_id || null}
            onSelectEvent={(evt) => setActiveEvent(evt)}
            onReview={handleReview}
          />
        </div>

        {/* 오른쪽 컬럼: 라이브 카메라 + 2x2 통계 + 하단 세그먼트 필터 */}
        <div className="right-column">
          <div className="panel-border">
            <div className="panel-header">
              <h2>LIVE CAMERA STREAM</h2>
            </div>
            <div
              style={{
                height: '240px',
                background: '#0D0D0D',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                color: '#777777',
                fontSize: '11px',
                letterSpacing: '0.05em',
              }}
            >
              [ CAMERA FEED STANDBY / MOCK STREAM ]
            </div>
          </div>

          <StatsOverview
            total={currentEvents.length}
            pending={pendingCount}
            locationReceivedCount={locationCount}
          />

          {/* 이미지 우측 하단의 필터 선택 박스 */}
          <div className="filter-box-card">
            <div className="filter-segmented-grid">
              <button className={`filter-btn ${filter === 'all' ? 'active' : ''}`} onClick={() => setFilter('all')}>
                ALL
              </button>
              <button className={`filter-btn ${filter === 'pending' ? 'active' : ''}`} onClick={() => setFilter('pending')}>
                PENDING
              </button>
              <button className={`filter-btn ${filter === 'confirmed' ? 'active' : ''}`} onClick={() => setFilter('confirmed')}>
                CONFIRMED
              </button>
              <button className={`filter-btn ${filter === 'high_risk' ? 'active' : ''}`} onClick={() => setFilter('high_risk')}>
                HIGH RISK (80%↑)
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}