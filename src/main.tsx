import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import './styles/tokens.css';
import './styles/app.css';
import App from './App';
import { language, t } from './i18n';

document.documentElement.lang = language;
document.title = t.appName;
document.querySelector('meta[name="description"]')?.setAttribute('content', t.desc);
document.querySelector('meta[name="apple-mobile-web-app-title"]')?.setAttribute('content', t.appName);
if (language === 'pt') {
  document.querySelector('link[rel="manifest"]')?.setAttribute('href', './manifest.pt.webmanifest');
}

const rootElement = document.getElementById('root');

if (!rootElement) {
  throw new Error('Missing #root in index.html.');
}

createRoot(rootElement).render(
  <StrictMode>
    <App />
  </StrictMode>
);

if (import.meta.env.PROD && 'serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('./sw.js').catch(() => {
      // The app still works online if registration is unavailable.
    });
  });
}
