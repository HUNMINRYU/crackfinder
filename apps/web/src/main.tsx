/** 목업 대시보드와 전역 스타일을 브라우저 화면에 연결하는 시작 파일입니다. */
import React from 'react';
import { createRoot } from 'react-dom/client';
import App from './App';
import ResponsivePreview from './ResponsivePreview';
import './style.css';

// 개발용 쿼리가 있을 때만 미리보기 도구를 열어 실제 대시보드 화면을 기기 폭으로 보여줍니다.
const isResponsivePreview = import.meta.env.DEV && new URLSearchParams(window.location.search).has('responsive-preview');

createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    {isResponsivePreview ? <ResponsivePreview /> : <App />}
  </React.StrictMode>
);
