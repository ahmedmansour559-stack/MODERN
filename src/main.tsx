import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import App from './App.tsx';
import { ErrorBoundary } from './components/ErrorBoundary.tsx';
import { LanguageProvider } from './lib/i18n.tsx';
import './index.css';

if (typeof window !== 'undefined' && 'serviceWorker' in navigator) {
  let refreshing = false;
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (refreshing) return;
    refreshing = true;
    window.location.reload();
  });
  window.addEventListener('load', () => {
    navigator.serviceWorker
      .getRegistrations()
      .then((regs) => {
        regs.forEach((reg) => {
          reg.update().catch(() => {});
        });
      })
      .catch(() => {});
  });
}

if (typeof window !== 'undefined' && typeof document !== 'undefined') {
  const viewportMeta = document.querySelector<HTMLMetaElement>('meta[name="viewport"]');
  if (viewportMeta) {
    const defaultViewport = 'width=device-width, initial-scale=1.0, viewport-fit=cover';
    const noAutoZoomViewport =
      'width=device-width, initial-scale=1.0, maximum-scale=1.0, viewport-fit=cover';
    let restoreTimer: number | null = null;

    const lockBriefly = (target: EventTarget | null) => {
      if (window.innerWidth >= 768) return;
      if (!(target instanceof HTMLElement)) return;
      const tag = target.tagName;
      if (tag !== 'INPUT' && tag !== 'TEXTAREA' && tag !== 'SELECT') return;
      viewportMeta.setAttribute('content', noAutoZoomViewport);
      if (restoreTimer !== null) window.clearTimeout(restoreTimer);
      restoreTimer = window.setTimeout(() => {
        viewportMeta.setAttribute('content', defaultViewport);
      }, 380);
    };

    document.addEventListener('touchstart', (e) => lockBriefly(e.target), { passive: true });
    document.addEventListener('focusin', (e) => lockBriefly(e.target));
    document.addEventListener('focusout', () => {
      if (restoreTimer !== null) window.clearTimeout(restoreTimer);
      viewportMeta.setAttribute('content', defaultViewport);
    });
  }
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <ErrorBoundary>
      <LanguageProvider>
        <App />
      </LanguageProvider>
    </ErrorBoundary>
  </StrictMode>,
);
