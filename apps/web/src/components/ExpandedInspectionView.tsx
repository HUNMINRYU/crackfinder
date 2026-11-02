/** 검사 확대 팝업의 단일·분할 보기, 전체 화면과 키보드 포커스를 관리합니다. */
import { useEffect, useRef, useState, type ReactNode } from 'react';

type ViewMode = 'pipeline' | 'camera' | 'split';

interface Props {
  initialView: 'pipeline' | 'camera';
  pipeline: ReactNode;
  camera: ReactNode;
  recorded: boolean;
  onClose: () => void;
}

function ViewIcon({ mode }: { mode: ViewMode | 'fullscreen' }) {
  return <svg className="dashboard-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    {mode === 'pipeline' ? <><path d="m12 3 9 5v8l-9 5-9-5V8Z M3 8l9 5 9-5 M12 13v8 M7.5 5.5l9 5" /></>
      : mode === 'camera' ? <><path d="M8 6l2-3h4l2 3h4v14H4V6Z" /><circle cx="12" cy="12" r="4" /></>
      : mode === 'split' ? <><rect x="3" y="4" width="18" height="16" rx="2" /><path d="M12 4v16" /></>
      : <path d="M8 3H3v5 M16 3h5v5 M21 16v5h-5 M8 21H3v-5" />}
  </svg>;
}

export default function ExpandedInspectionView({ initialView, pipeline, camera, recorded, onClose }: Props) {
  const [mode, setMode] = useState<ViewMode>(initialView);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [fullscreenError, setFullscreenError] = useState('');
  const dialogRef = useRef<HTMLElement>(null);
  const cameraTitle = recorded ? '녹화 영상' : '실시간 카메라';
  const title = mode === 'split' ? `3D 파이프라인 · ${cameraTitle}` : mode === 'pipeline' ? '3D 파이프라인 뷰어' : cameraTitle;

  useEffect(() => {
    const previousFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    dialogRef.current?.querySelector<HTMLButtonElement>('button')?.focus();
    const onFullscreenChange = () => setIsFullscreen(document.fullscreenElement === dialogRef.current);
    const onKeyDown = (event: KeyboardEvent) => {
      // 전체 화면의 Escape는 브라우저에 맡기고, 팝업에서는 닫기와 포커스 순환을 처리합니다.
      if (event.key === 'Escape' && !document.fullscreenElement) onClose();
      if (event.key !== 'Tab') return;
      const focusable = [...(dialogRef.current?.querySelectorAll<HTMLElement>('button:not([disabled]), [href], input, textarea, select, [tabindex="0"]') ?? [])].filter((element) => element.getClientRects().length > 0);
      const first = focusable[0]; const last = focusable[focusable.length - 1];
      if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last?.focus(); }
      else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first?.focus(); }
    };
    document.addEventListener('fullscreenchange', onFullscreenChange);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.body.style.overflow = previousOverflow;
      document.removeEventListener('fullscreenchange', onFullscreenChange);
      document.removeEventListener('keydown', onKeyDown);
      previousFocus?.focus();
    };
  }, [onClose]);

  const toggleFullscreen = async () => {
    setFullscreenError('');
    try {
      if (document.fullscreenElement === dialogRef.current) await document.exitFullscreen();
      else await dialogRef.current?.requestFullscreen();
    } catch {
      setFullscreenError('전체 화면을 열 수 없습니다. 현재 팝업에서 계속 볼 수 있습니다.');
    }
  };
  const close = async () => {
    try {
      if (document.fullscreenElement === dialogRef.current) await document.exitFullscreen();
    } finally { onClose(); }
  };

  return <div className="expanded-view-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget) void close(); }}>
    <section ref={dialogRef} className={`expanded-view-modal${isFullscreen ? ' is-fullscreen' : ''}`} role="dialog" aria-modal="true" aria-label={title}>
      <header className="expanded-view-toolbar">
        <div className="expanded-view-heading"><ViewIcon mode={mode} /><span>{title}</span></div>
        <div className="expanded-view-switch" role="group" aria-label="확대 화면 배치">
          {([{ id: 'pipeline', label: '3D만 보기' }, { id: 'camera', label: '카메라만 보기' }, { id: 'split', label: '분할 화면' }] as const).map((view) =>
            <button key={view.id} type="button" aria-pressed={mode === view.id} onClick={() => setMode(view.id)}><ViewIcon mode={view.id} /><span>{view.label}</span></button>
          )}
        </div>
        <div className="expanded-view-actions">
          <button className="modal-action-button" type="button" onClick={() => void toggleFullscreen()} aria-label={isFullscreen ? '전체 화면 종료' : '전체 화면으로 보기'}><ViewIcon mode="fullscreen" /><span>{isFullscreen ? '전체 화면 종료' : '전체 화면'}</span></button>
          <button className="modal-close-button" type="button" onClick={() => void close()} aria-label="확대 보기 닫기">×</button>
        </div>
      </header>
      {fullscreenError && <p className="expanded-view-error" role="status">{fullscreenError}</p>}
      {/* 같은 검사 데이터를 두 영역에 전달하며, 분할 전환 시 보이는 뷰어의 상태는 유지합니다. */}
      <div className={`expanded-view-content${mode === 'split' ? ' is-split' : ''}`}>
        {mode !== 'camera' && <section className="expanded-view-pane" aria-label="3D 파이프라인 영역">
          {mode === 'split' && <h3 className="expanded-pane-title"><ViewIcon mode="pipeline" />3D 파이프라인 뷰어</h3>}
          <div className="expanded-view-viewport">{pipeline}</div>
        </section>}
        {mode !== 'pipeline' && <section className="expanded-view-pane" aria-label={`${cameraTitle} 영역`}>
          {mode === 'split' && <h3 className="expanded-pane-title"><ViewIcon mode="camera" />{cameraTitle}</h3>}
          <div className="expanded-view-viewport expanded-camera-viewport">{camera}</div>
        </section>}
      </div>
    </section>
  </div>;
}
