import React, { Suspense, lazy } from 'react';
import ReactDOM from 'react-dom/client';
import './index.css';
import './studio.css';
import './themes.css';
import './graphite.css';
import './theme';

// Lazy-split the 3 Electron window entrypoints so Launcher & Reference Window boot near-instantly!
const App = lazy(() => import('./App'));
const LauncherApp = lazy(() =>
  import('./components/LauncherApp').then((m) => ({ default: m.LauncherApp }))
);
const ReferenceWindow = lazy(() =>
  import('./components/ReferenceWindow').then((m) => ({ default: m.ReferenceWindow }))
);

const mode = new URLSearchParams(window.location.search).get('mode');

const BootFallback: React.FC = () => (
  <div
    style={{
      width: '100vw',
      height: '100vh',
      background: 'var(--bg-app)'
    }}
  />
);

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <Suspense fallback={<BootFallback />}>
      {mode === 'launcher' ? (
        <LauncherApp />
      ) : mode === 'reference' ? (
        <ReferenceWindow standalone />
      ) : (
        <App />
      )}
    </Suspense>
  </React.StrictMode>
);

window.addEventListener('error',()=>window.harmonyAPI?.logEvent?.('renderer:error',0));
window.addEventListener('unhandledrejection',()=>window.harmonyAPI?.logEvent?.('renderer:rejection',0));
if(PerformanceObserver.supportedEntryTypes.includes('longtask')){
  new PerformanceObserver(list=>{
    const worst=Math.max(...list.getEntries().map(t=>t.duration));
    if(worst>=100)window.harmonyAPI?.logEvent?.('renderer:longTask',worst);
  }).observe({entryTypes:['longtask']});
}
