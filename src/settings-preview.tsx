import React, { useState } from 'react';
import { createRoot } from 'react-dom/client';
import Settings from './Settings';
import './styles.css';

function SettingsPreview() {
  const [fontSize, setFontSize] = useState(() => Number(localStorage.getItem('sms-font-size') || 8));
  const [theme, setTheme] = useState(() => localStorage.getItem('sms-theme') || 'ocean');
  const [customColor, setCustomColor] = useState(() => localStorage.getItem('sms-custom-color') || '#1769aa');
  const saveTheme = (value: string) => { setTheme(value); localStorage.setItem('sms-theme', value); };
  const saveColor = (value: string) => { setCustomColor(value); localStorage.setItem('sms-custom-color', value); };
  return <div className="app-shell" data-theme={theme} style={{'--app-font': fontSize + 'px', '--accent-color': theme === 'custom' ? customColor : undefined} as React.CSSProperties}>
    <header className="dashboard-header"><div className="header-brand"><div className="brand-symbol">SMS</div><div className="brand-copy"><h1>Settings</h1><span>Self Monitoring Sheet · Interactive Page Preview</span></div></div><div className="header-right"><span className="preview-label">LOCAL PREVIEW</span></div></header>
    <main className="secondary-page"><Settings fontSize={fontSize} onFontSizeChange={size => { setFontSize(size); localStorage.setItem('sms-font-size', String(size)); }} theme={theme} onThemeChange={saveTheme} customColor={customColor} onCustomColorChange={saveColor}/></main>
  </div>;
}
createRoot(document.getElementById('root')!).render(<React.StrictMode><SettingsPreview /></React.StrictMode>);
