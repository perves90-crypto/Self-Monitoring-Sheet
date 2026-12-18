import React from 'react';
import { createRoot } from 'react-dom/client';
import Reports from './Reports';
import './styles.css';

function ReportsPreview() {
  return <div className="app-shell">
    <header className="dashboard-header">
      <div className="header-brand">
        <div className="brand-symbol">SMS</div>
        <div className="brand-copy"><h1>Reports</h1><span>Self Monitoring Sheet · Interactive Page Preview</span></div>
      </div>
      <div className="header-right"><span className="preview-label">SAMPLE DATA · PREVIEW ONLY</span></div>
    </header>
    <Reports />
  </div>;
}
createRoot(document.getElementById('root')!).render(<React.StrictMode><ReportsPreview /></React.StrictMode>);