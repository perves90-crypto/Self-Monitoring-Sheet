import React from 'react';
import { createRoot } from 'react-dom/client';
import WorkCalendar from './WorkCalendar';
import './styles.css';

function WorkCalendarPreview() {
  return <div className="app-shell">
    <header className="dashboard-header">
      <div className="header-brand">
        <div className="brand-symbol">SMS</div>
        <div className="brand-copy"><h1>Work Calendar</h1><span>Self Monitoring Sheet · Interactive Page Preview</span></div>
      </div>
      <div className="header-right"><span className="preview-label">LOCAL CALENDAR · PREVIEW</span></div>
    </header>
    <main className="dashboard-content">
      <WorkCalendar />
    </main>
  </div>;
}
createRoot(document.getElementById('root')!).render(<React.StrictMode><WorkCalendarPreview /></React.StrictMode>);
