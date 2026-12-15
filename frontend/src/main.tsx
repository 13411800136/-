import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App';
import './styles/global.css';
import './styles/design.css';
import './styles/dashboard-extra.css';
import './styles/style-presets.css';
import './styles/chat.css';
import './styles/settings.css';
import './styles/finish-fixes.css';
import './styles/theme-system.css';
import './styles/motion.css';
import './styles/theme-consistency.css';
import './styles/legacy-line.css';
import './styles/login-auth.css';
import './styles/ui-enhancements.css';
import './styles/sidebar-enhancements.css';

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>
);
