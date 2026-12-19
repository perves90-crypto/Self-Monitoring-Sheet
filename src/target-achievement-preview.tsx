import React from 'react';
import { createRoot } from 'react-dom/client';
import TargetAchievement from './TargetAchievement';
import './styles.css';

function TargetAchievementPreview() {
  return <div className="app-shell">
    <header className="dashboard-header">
      <div className="header-brand">
        <div className="brand-symbol">SMS</div>
        <div className="brand-copy"><h1>Target &amp; Achievement</h1><span>Self Monitoring Sheet · Interactive Page Preview</span></div>
      </div>
      <div className="header-right"><span className="preview-label">TARGET REPORT · PREVIEW</span></div>
    </header>
    <main className="dashboard-content">
      <TargetAchievement />
    </main>
  </div>;
}
createRoot(document.getElementById('root')!).render(<React.StrictMode><TargetAchievementPreview /></React.StrictMode>);
