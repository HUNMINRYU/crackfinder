/** 초기 프로토타입의 시작 파일이며 StrictMode로 React 생명주기 문제를 확인합니다. */
import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import App from './App.jsx'

createRoot(document.getElementById('root')).render(
  <StrictMode>
    <App />
  </StrictMode>,
)
