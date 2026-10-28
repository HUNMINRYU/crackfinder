/** 기기별 화면 폭을 선택해 대시보드를 iframe으로 미리 보는 개발 도구입니다. */
import React, { useState } from 'react';
import './responsivePreview.css';

const previewSizes = [
  { id: 'mobile', label: '모바일', width: 390, height: 844 },
  { id: 'tablet-portrait', label: '태블릿 세로', width: 820, height: 1180 },
  { id: 'tablet-landscape', label: '태블릿 가로', width: 1180, height: 820 },
  { id: 'desktop', label: '데스크톱', width: 1440, height: 900 },
] as const;

export default function ResponsivePreview() {
  const [activeSize, setActiveSize] = useState<(typeof previewSizes)[number]>(previewSizes[1]);

  return <main className="responsive-preview-page">
    <header className="responsive-preview-toolbar">
      <div className="responsive-preview-heading">
        <strong>화면 크기 미리보기</strong>
        <span>{activeSize.width} × {activeSize.height}</span>
      </div>
      <div className="responsive-preview-presets" role="group" aria-label="미리보기 화면 크기">
        {previewSizes.map((size) => <button key={size.id} type="button" className={size.id === activeSize.id ? 'active' : ''} aria-pressed={size.id === activeSize.id} onClick={() => setActiveSize(size)}>{size.label}</button>)}
      </div>
      <button type="button" className="responsive-preview-exit" onClick={() => { window.location.href = '/'; }}>대시보드로 돌아가기</button>
    </header>
    <section className="responsive-preview-stage" aria-label={`${activeSize.label} 미리보기`}>
      <iframe title={`${activeSize.label} 대시보드 화면`} src="/" width={activeSize.width} height={activeSize.height} style={{ width: activeSize.width, height: activeSize.height }} />
    </section>
  </main>;
}
