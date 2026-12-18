import React from 'react';
import { createRoot } from 'react-dom/client';
import SKUStock from './SKUStock';
import './styles.css';
function Preview(){return <div className="app-shell"><main className="secondary-page"><SKUStock/></main></div>}
createRoot(document.getElementById('root')!).render(<React.StrictMode><Preview/></React.StrictMode>);
