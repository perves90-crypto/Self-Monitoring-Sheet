import React from 'react';
import { createRoot } from 'react-dom/client';
import DailySalesReport from './DailySalesReport';
import './styles.css';
function Preview(){return <div className="app-shell"><header className="dashboard-header"><div className="header-brand"><div className="brand-symbol">SMS</div><div className="brand-copy"><h1>Daily Sales Report</h1><span>Self Monitoring Sheet · Interactive Page Preview</span></div></div><div className="header-right"><span className="preview-label">LOCAL PREVIEW · CENTRAL SKU MASTER</span></div></header><DailySalesReport/></div>}
createRoot(document.getElementById('root')!).render(<React.StrictMode><Preview/></React.StrictMode>);
