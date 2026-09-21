import React, { useCallback, useEffect, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import './style.css';
type Decision = 'pending' | 'confirmed' | 'rejected';
type Inspection = { id: string; name: string; source_mode: string; status: string; created_at: string };
type DetectionEvent = { schema_version: string; event_id: string; inspection_id: string; frame_id: number; captured_at: string; source_mode: 'mock' | 'replay' | 'live'; model_version: string; detections: {class_id: string; score: number; bbox: null | [number, number, number, number]}[]; observed_position_m: number | null; review: { decision: Decision; note: string }; received_at: string };
const API = (import.meta.env.VITE_API_URL || 'http://127.0.0.1:8000').replace(/\/$/, '');
const decisions: Record<Decision,string> = {pending:'검토 대기', confirmed:'확인', rejected:'기각'};
const date = (value: string) => { const d = new Date(value); return Number.isNaN(d.getTime()) ? value : d.toLocaleString('ko-KR', {hour12:false}); };
async function request<T>(route: string, options?: RequestInit): Promise<T> {
  const response = await fetch(API + route, {...options, signal: AbortSignal.timeout(6000), headers: {'Content-Type':'application/json', ...options?.headers}});
  if (!response.ok) throw new Error('HTTP ' + response.status + ' · 요청을 처리하지 못했습니다.');
  return response.json() as Promise<T>;
}
function EventCard({event, onReviewed}: {event:DetectionEvent; onReviewed:()=>void}) {
  const [note,setNote] = useState(event.review.note || '');
  const [saving,setSaving] = useState(false);
  const [error,setError] = useState('');
  useEffect(()=>setNote(event.review.note || ''), [event.review.note]);
  async function review(decision:Decision) {
    setSaving(true); setError('');
    try { await request<DetectionEvent>('/events/' + encodeURIComponent(event.event_id) + '/review', {method:'PATCH',body:JSON.stringify({decision,note})}); onReviewed(); }
    catch(e) {setError(e instanceof Error ? e.message : '검토 저장 실패');}
    finally {setSaving(false);}
  }
  return <article className="event-card">
    <div className="event-title"><div><span className="frame-label">FRAME</span><h3>{event.frame_id}</h3></div><span className={'pill ' + event.review.decision}>{decisions[event.review.decision]}</span></div>
    <div className="event-tags"><span className="tag">{event.source_mode.toUpperCase()}{event.source_mode === 'mock' ? ' · 테스트 데이터' : ''}</span><span>{event.model_version}</span></div>
    <dl className="event-meta"><div><dt>촬영 시각</dt><dd>{date(event.captured_at)}</dd></div><div><dt>관측 위치</dt><dd>{event.observed_position_m == null ? '알 수 없음 · 위치 미수신' : event.observed_position_m.toFixed(3) + ' m'}</dd></div></dl>
    <div className="detection-list">{event.detections.length ? event.detections.map((d,i)=><div className="detection" key={i}><span>클래스 <b>{d.class_id}</b></span><span>모델 점수 <strong>{(d.score * 100).toFixed(1)}%</strong></span></div>) : <p className="muted">탐지 항목 없음</p>}</div>
    <label className="note-label" htmlFor={'note-' + event.event_id}>검토 메모</label><textarea id={'note-' + event.event_id} value={note} onChange={e=>setNote(e.target.value)} placeholder="판단 근거를 남겨 주세요" rows={2} disabled={saving}/>
    <div className="review-actions"><button className="confirm" disabled={saving} onClick={()=>review('confirmed')}>확인</button><button disabled={saving} onClick={()=>review('rejected')}>기각</button><button className="reset" disabled={saving} onClick={()=>review('pending')}>대기로 초기화</button></div>
    {error && <p className="error" role="alert">{error}</p>}{saving && <p className="muted" role="status">검토 저장 중…</p>}
    <details><summary>원본 JSON</summary><pre>{JSON.stringify(event,null,2)}</pre></details>
  </article>;
}
function App() {
  const [inspections,setInspections] = useState<Inspection[]>([]);
  const [selected,setSelected] = useState('');
  const [events,setEvents] = useState<DetectionEvent[]>([]);
  const [connection,setConnection] = useState<'checking'|'online'|'offline'>('checking');
  const [error,setError] = useState('');
  const [name,setName] = useState('');
  const [creating,setCreating] = useState(false);
  const [createError,setCreateError] = useState('');
  const [lastSync,setLastSync] = useState('');
  const [loading,setLoading] = useState(false);
  const generation = useRef(0);
  const refreshing = useRef(false);
  const refresh = useCallback(async () => {
    if(refreshing.current) return;
    refreshing.current = true;
    const id = generation.current;
    setLoading(true);
    const failures: string[] = [];
    try {
      const health = await request<{status:string}>('/health');
      if(id !== generation.current) return;
      setConnection(health.status === 'ok' ? 'online' : 'offline');
      if(health.status !== 'ok') failures.push('서버 상태가 정상 응답이 아닙니다.');
      const list = await request<Inspection[]>('/inspections');
      if(id !== generation.current) return;
      setInspections(list);
      if(!selected && list.length) setSelected(list[0].id);
      if(selected) {
        const data = await request<DetectionEvent[]>('/events?inspection_id=' + encodeURIComponent(selected));
        if(id !== generation.current) return;
        setEvents(data);
      }
      setLastSync(new Date().toLocaleTimeString('ko-KR',{hour12:false}));
    } catch(e) {
      if(id !== generation.current) return;
      failures.push(e instanceof Error ? e.message : '연결 오류');
      setConnection('offline');
    } finally {
      refreshing.current = false;
      if(id === generation.current) {setError(failures.join(' ')); setLoading(false);}
    }
  },[selected]);
  useEffect(()=>{ generation.current++; setEvents([]); setLastSync(''); void refresh(); const timer = window.setInterval(()=>void refresh(),2000); return ()=>{window.clearInterval(timer); generation.current++;}; },[refresh]);
  async function createInspection(e:React.FormEvent) {
    e.preventDefault(); setCreating(true); setCreateError('');
    try {
      const item = await request<Inspection>('/inspections',{method:'POST',body:JSON.stringify({name:name.trim(),source_mode:'mock'})});
      setInspections(prev=>[item,...prev.filter(i=>i.id !== item.id)]); setSelected(item.id); setName('');
    } catch(e) {setCreateError(e instanceof Error ? e.message : '검사 생성 실패');}
    finally {setCreating(false);}
  }
  const pending = events.filter(e=>e.review.decision === 'pending').length;
  const active = inspections.find(i=>i.id === selected);
  return <div className="app-shell">
    <aside className="sidebar"><a className="brand" href="#"><span className="brand-symbol">U<span/></span><span>UNDERLAB<small>ROBOTICS LAB</small></span></a><div className="workspace-label">WORKSPACE / 01</div><div className="nav-active"><span className="nav-icon">▦</span>검사 대시보드<span className="nav-dot"/></div><div className="sidebar-project"><span className="eyebrow">CAPSTONE PROJECT</span><h2>CrackFinder</h2><p>배관 균열 탐지<br/>검토 워크스페이스</p><div className="project-line"/><span className="version">DEVELOPMENT · v0.1</span></div><div className="sidebar-bottom"><span className="small-dot"/> 개발 환경<br/><small>Human-in-the-loop review</small></div></aside>
    <main><header className="topbar"><span>워크스페이스 <span className="slash">/</span> <b>검사 대시보드</b></span><span className={'connection ' + connection} role="status"><i/>{connection === 'online' ? '백엔드 연결됨' : connection === 'checking' ? '연결 확인 중' : '백엔드 연결 끊김'}</span></header>
    <div className="content"><div className="page-heading"><div><span className="eyebrow teal">PIPE INSPECTION WORKSPACE</span><h1>작은 균열도, 놓치지 않도록.</h1><p>배관 검사 데이터를 모으고, 탐지 결과를 직접 검토하세요.</p></div><div className="mode-badge"><i/> MOCK TEST <span>테스트 데이터</span></div></div>
    <div className="notice"><span className="notice-mark">i</span><div><strong>실제 AI 모델·카메라·로봇 미연결</strong><span>이 화면은 캡스톤 개발용입니다. 모의 이벤트는 실제 균열이나 안전 상태를 나타내지 않습니다.</span></div><span className="notice-label">DEVELOPMENT ONLY</span></div>
    <section className="control-panel" aria-label="검사 선택 및 생성"><div className="inspection-select"><label htmlFor="inspection">현재 검사</label><select id="inspection" value={selected} onChange={e=>setSelected(e.target.value)}><option value="">검사를 선택하세요</option>{inspections.map(i=><option value={i.id} key={i.id}>{i.name} · {i.source_mode}</option>)}</select></div><form onSubmit={createInspection}><label htmlFor="inspection-name">새 모의 검사</label><div className="create-row"><input id="inspection-name" value={name} onChange={e=>setName(e.target.value)} placeholder="예: 직선 배관 테스트 01" required maxLength={120}/><button className="primary" disabled={creating || !name.trim()} type="submit">{creating ? '생성 중…' : '+ 검사 생성'}</button></div></form><button className="refresh" onClick={()=>void refresh()} disabled={loading}>새로고침</button></section>
    {createError && <p className="error error-banner" role="alert">검사 생성 실패: {createError}</p>}{error && <div className="error error-banner" role="alert">데이터를 새로 받지 못했습니다. {error}<span>백엔드 실행 상태와 API 주소를 확인해 주세요. 기존 데이터가 있다면 마지막 수신 결과입니다.</span></div>}
    <div className="stats"><div><span>수신 이벤트</span><strong>{events.length.toString().padStart(2,'0')}<small>건</small></strong><p>선택한 검사에 저장된 데이터</p></div><div><span>검토 대기</span><strong className="teal">{pending.toString().padStart(2,'0')}<small>건</small></strong><p>사람의 확인이 필요한 이벤트</p></div><div><span>검토 완료</span><strong>{(events.length - pending).toString().padStart(2,'0')}<small>건</small></strong><p>확인 또는 기각 처리</p></div><div><span>실제 위치 수신</span><strong>{events.filter(e=>e.observed_position_m != null).length.toString().padStart(2,'0')}<small>건</small></strong><p>미수신 위치는 추정하지 않습니다</p></div></div>
    <div className="visual-grid"><section className="panel pipe-panel"><div className="panel-heading"><h2><span className="section-index">01</span>배관 설계 모델</h2><span className="tag">SCHEMATIC</span></div><div className="pipe-scene"><div className="grid-plane"/><div className="pipe"><div className="pipe-body"/><div className="pipe-ring left"/><div className="pipe-ring right"/><div className="pipe-centerline"/></div><span className="pipe-label">STRAIGHT PIPE</span><div className="dimension"><span/>2.0 m · 설계 길이<span/></div><span className="axis">Y ↑<br/>└ X</span></div><div className="panel-foot"><span className="small-dot"/><strong>설계 모델 · 실제 위치 미수신</strong><span>위치 마커 없음</span></div></section><section className="panel camera-panel"><div className="panel-heading"><h2><span className="section-index">02</span>카메라 입력</h2><span className="tag">NOT CONNECTED</span></div><div className="camera-placeholder"><div className="camera-icon"><span/></div><h3>카메라 입력 준비 중</h3><p>실제 영상 스트림이 연결되어 있지 않습니다.</p><span className="camera-corner tl"/><span className="camera-corner tr"/><span className="camera-corner bl"/><span className="camera-corner br"/></div><div className="panel-foot"><span className="small-dot muted-dot"/><strong>영상 미수신</strong><span>가상 영상을 표시하지 않습니다</span></div></section></div>
    <section className="events-section"><div className="events-heading"><div><span className="eyebrow teal">DETECTION REVIEW</span><h2>탐지 이벤트 <span>{events.length}</span></h2></div><div className="sync"><span className={'small-dot ' + (connection === 'online' ? '' : 'muted-dot')}/>{lastSync ? '마지막 갱신 ' + lastSync : '수신 대기'}<small>HTTP · 2초 주기 확인</small></div></div>{active && <p className="active-caption">{active.name} <span>검사 ID: {active.id}</span></p>}
    {events.length ? <><p className="score-note">모델 점수는 탐지 출력값이며, 안전 확률이 아닙니다. 확인·기각·초기화 시 메모가 함께 저장됩니다.</p><div className="event-grid">{events.map(event=><EventCard key={event.event_id} event={event} onReviewed={()=>void refresh()}/>)}</div></> : <div className="empty-state"><div className="empty-icon">[ · ]</div><h3>{selected ? '아직 수신된 이벤트가 없습니다' : '첫 번째 검사 데이터를 기다리고 있어요'}</h3><p>모의 생산기를 실행하면 검사가 생성되고 이벤트가 자동으로 표시됩니다.<br/>화면에서 검사를 만들더라도 이벤트는 자동 생성되지 않습니다.</p><code>uv run python -m apps.edge.mock --count 5 --interval 1</code><span>저장소 루트에서 실행 · 최신 검사 목록을 2초마다 확인</span></div>}</section>
    <footer><span>UNDERLAB <b>/</b> CrackFinder · Capstone Starter</span><span>API <code>{API}</code></span></footer></div></main>
  </div>;
}
createRoot(document.getElementById('root')!).render(<React.StrictMode><App/></React.StrictMode>);
