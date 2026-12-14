import './mock-chrome';
import { createRoot } from 'react-dom/client';
import { initTheme } from '../shared/theme';
import { App } from '../sidepanel/App';
import '../sidepanel/styles.css';

initTheme();

const container = document.getElementById('root');
if (!container) throw new Error('preview is missing #root');

createRoot(container).render(<App />);

// Convenience for design review: ?settings opens the settings view.
if (new URLSearchParams(location.search).has('settings')) {
  setTimeout(() => {
    document.querySelector<HTMLButtonElement>('button[aria-label="设置"]')?.click();
  }, 80);
}