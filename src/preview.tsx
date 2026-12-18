import React from 'react';
import { createRoot } from 'react-dom/client';
import TeamManagement from './TeamManagement';
import './styles.css';

function PreviewApp() {
  return <div className="app-shell">
    <header className="dashboard-header">
      <div className="header-brand">
        <div className="brand-symbol">SMS</div>
        <div className="brand-copy"><h1>Team Management</h1><span>Self Monitoring Sheet · Interactive Page Preview</span></div>
      </div>
      <div className="header-right"><span className="preview-label">SAMPLE DATA · PREVIEW ONLY</span></div>
    </header>
    <TeamManagement />
  </div>;
}

createRoot(document.getElementById('root')!).render(<React.StrictMode><PreviewApp /></React.StrictMode>);