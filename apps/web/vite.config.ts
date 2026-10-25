import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
// 뷰어 라이브러리를 별도 청크로 나누고 요청 전까지 불러오지 않습니다.
export default defineConfig({
  plugins: [react()],
  build: {
    // Three.js는 단일 라이브러리 모듈이며 측정된 gzip 크기는 약 191KB입니다.
    chunkSizeWarningLimit: 800,
    rollupOptions: {
      output: {
        manualChunks(id) {
          if (!id.includes('node_modules')) return;
          if (id.includes('/three/')) return 'three-core';
          if (id.includes('/@react-three/drei/')) return 'three-drei';
          if (id.includes('/@react-three/fiber/')) return 'three-fiber';
          if (id.includes('/react-dom/') || id.includes('/react/')) return 'react-vendor';
        },
      },
    },
  },
});
