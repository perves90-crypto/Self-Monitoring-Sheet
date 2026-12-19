import React from 'react';
import { createRoot } from 'react-dom/client';
import TeamManagement from './TeamManagement';
import './styles.css';

function TeamManagementPreview() {
  return <div className="app-shell">
    <header className="dashboard-header">
      <div className="header-brand">
        <div className="brand-symbol">SMS</div>
        <div className="brand-copy"><h1>Team Management</h1><span>Self Monitoring Sheet · Interactive Page Preview</span></div>
      </div>
      <div className="header-right"><span className="preview-label">TEAM DIRECTORY · PREVIEW</span></div>
    </header>
    <main className="dashboard-content">
      <TeamManagement />
    </main>
  </div>;
}
createRoot(document.getElementById('root')!).render(<React.StrictMode><TeamManagementPreview /></React.StrictMode>);
