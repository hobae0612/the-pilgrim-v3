import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App.tsx';
import './index.css';
import { registerPilgrimServiceWorker } from './lib/pwa-register.ts';
import { usePwaSyncStore } from './stores/pwa-sync.ts';

const rootEl = document.getElementById('root');
if (!rootEl) {
  throw new Error('Root element #root not found');
}

createRoot(rootEl).render(
  <StrictMode>
    <App />
  </StrictMode>,
);

void registerPilgrimServiceWorker({
  onUpdateAvailable: (reg) => {
    usePwaSyncStore.getState().setUpdateAvailable(reg);
  },
});
