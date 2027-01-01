import React from 'react';
import { createRoot } from 'react-dom/client';
import App from './App';
import './index.css';
import { recordHealth } from './lib/rollout';
import { APP_VERSION } from './lib/version';

/** White screen kabhi na aaye: koi bhi render ghalti ho to Urdu
 *  paigham + dobara kholne ka button, hisaab (IndexedDB) mehfooz. */
class ErrorBoundary extends React.Component<{ children: React.ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() { return { failed: true }; }
  componentDidCatch() {
    /* ghalti pakri gayi, white screen nahi. Sehat record mein sirf
       code jata hai — ghalti ka text/naam/number kabhi nahi. */
    recordHealth({ kind: 'error', ok: false, code: 'render-error', version: APP_VERSION });
  }
  render() {
    if (!this.state.failed) return this.props.children;
    return (
      <div dir="rtl" style={{ maxWidth: 480, margin: '48px auto', padding: 24, textAlign: 'center', fontFamily: "'Noto Naskh Arabic', sans-serif" }}>
        <h2 style={{ color: '#0F766E' }}>ٹھیکے دار کھاتہ</h2>
        <p style={{ fontSize: 18, lineHeight: 1.9 }}>کچھ گڑبڑ ہو گئی ہے، لیکن آپ کا حساب محفوظ ہے۔ نیچے والا بٹن دبا کر ایپ دوبارہ کھولیں۔</p>
        <p style={{ color: '#64748B' }}>Something went wrong, but your khata data is safe.</p>
        <button
          onClick={() => window.location.reload()}
          style={{ background: '#0F766E', color: '#fff', border: 0, borderRadius: 14, padding: '14px 28px', fontSize: 18, fontWeight: 700, cursor: 'pointer' }}
        >ایپ دوبارہ کھولیں (Refresh)</button>
      </div>
    );
  }
}

createRoot(document.getElementById('root')!).render(
  <React.StrictMode><ErrorBoundary><App /></ErrorBoundary></React.StrictMode>,
);
if ('serviceWorker' in navigator && /^https?:$/.test(location.protocol)) {
  window.addEventListener('load', () => navigator.serviceWorker.register('sw.js').then(r => r.update()).catch(() => {}));
}
