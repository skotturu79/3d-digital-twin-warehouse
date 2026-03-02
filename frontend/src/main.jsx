import React from 'react'
import ReactDOM from 'react-dom/client'
import App from './App.jsx'
import './global.css'
import ErrorBoundary from './components/ErrorBoundary.jsx'
// Lightweight client error reporter to backend debug log
if (typeof window !== 'undefined') {
  const send = (payload) => {
    try {
      navigator.sendBeacon('/api/debug/clientError', new Blob([JSON.stringify(payload)], { type: 'application/json' }));
    } catch {
      try { fetch('/api/debug/clientError', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload) }); } catch {}
    }
  };
  window.addEventListener('error', (e) => {
    send({ type: 'error', message: String(e.message), filename: e.filename, lineno: e.lineno, colno: e.colno, stack: e.error && e.error.stack ? String(e.error.stack) : null, ts: Date.now() });
  });
  window.addEventListener('unhandledrejection', (e) => {
    send({ type: 'unhandledrejection', reason: e && e.reason ? String(e.reason) : null, stack: e && e.reason && e.reason.stack ? String(e.reason.stack) : null, ts: Date.now() });
  });
}

ReactDOM.createRoot(document.getElementById('root')).render(
  <React.StrictMode>
    <ErrorBoundary>
      <App />
    </ErrorBoundary>
  </React.StrictMode>
)