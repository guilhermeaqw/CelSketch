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
  // Log every long task (not just the batch's worst) with its context, so the
  // registro can tell drawing stalls from alt-tab repaint and hidden-window
  // work: the 2026-12-19 logs could not separate those three.
  new PerformanceObserver(list=>{
    for(const entry of list.getEntries()){
      if(entry.duration<100)continue;
      const drawing=(window as Window&{__celsketchDrawing?:boolean}).__celsketchDrawing;
      const name=drawing?'renderer:longTaskDrawing'
        :document.hidden||!document.hasFocus()?'renderer:longTaskUnfocused'
        :'renderer:longTask';
      window.harmonyAPI?.logEvent?.(name,entry.duration);
    }
  }).observe({entryTypes:['longtask']});
}
