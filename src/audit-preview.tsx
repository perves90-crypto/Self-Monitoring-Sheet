import React from 'react';
import { createRoot } from 'react-dom/client';
import AuditTrail from './AuditTrail';
import './styles.css';
function AuditPreview(){return <div className="app-shell"><header className="dashboard-header"><div className="header-brand"><div className="brand-symbol">SMS</div><div className="brand-copy"><h1>Audit Trail</h1><span>Self Monitoring Sheet · Admin Preview</span></div></div><div className="header-right"><span className="preview-label">SAMPLE DATA · PREVIEW ONLY</span></div></header><AuditTrail/></div>}
createRoot(document.getElementById('root')!).render(<React.StrictMode><AuditPreview/></React.StrictMode>);
