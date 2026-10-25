/** 목업 대시보드와 전역 스타일을 브라우저 화면에 연결하는 시작 파일입니다. */
import React from 'react';
import { createRoot } from 'react-dom/client';
import App from './App';
import './style.css';

createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>
);
