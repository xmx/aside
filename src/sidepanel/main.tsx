import { createRoot } from 'react-dom/client';
import { initTheme } from '../shared/theme';
import { App } from './App';
import './styles.css';

initTheme();

const container = document.getElementById('root');
if (!container) throw new Error('side panel is missing #root');

createRoot(container).render(<App />);