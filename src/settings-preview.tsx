import React, { useState } from 'react';
import { createRoot } from 'react-dom/client';
import Settings from './Settings';
import './styles.css';

function getReadableTextColor(hex: string) {
  const clean = hex.replace('#', '');
  if (!/^[0-9a-fA-F]{6}$/.test(clean)) return '#ffffff';
  const channels = [0, 2, 4].map(index => parseInt(clean.slice(index, index + 2), 16) / 255);
  const linear = channels.map(value => value <= 0.04045 ? value / 12.92 : Math.pow((value + 0.055) / 1.055, 2.4));
  const luminance = 0.2126 * linear[0] + 0.7152 * linear[1] + 0.0722 * linear[2];
  const whiteContrast = 1.05 / (luminance + 0.05);
  const blackContrast = (luminance + 0.05) / 0.05;
  return whiteContrast >= blackContrast ? '#ffffff' : '#17212b';
}

function SettingsPreview() {
  const [fontSize, setFontSize] = useState(() => Number(localStorage.getItem('sms-font-size') || 8));
  const [theme, setTheme] = useState(() => localStorage.getItem('sms-theme') || 'ocean');
  const [customColor, setCustomColor] = useState(() => localStorage.getItem('sms-custom-color') || '#1769aa');
  const saveTheme = (value: string) => { setTheme(value); localStorage.setItem('sms-theme', value); };
  const saveColor = (value: string) => { setCustomColor(value); localStorage.setItem('sms-custom-color', value); };
  return <div className="app-shell" data-theme={theme} style={{'--app-font': fontSize + 'px', '--accent-color': theme === 'custom' ? customColor : undefined, '--accent-contrast': getReadableTextColor(theme === 'custom' ? customColor : theme === 'rainbow' ? '#7952c7' : ({ ruby:'#d83b4b', emerald:'#159568', sunshine:'#d69b12', violet:'#7952c7', sunset:'#e87532', rose:'#d94f91', teal:'#078b91', midnight:'#344b70' } as Record<string,string>)[theme] || '#1769aa')} as React.CSSProperties}>
    <header className="dashboard-header"><div className="header-brand"><div className="brand-symbol">SMS</div><div className="brand-copy"><h1>Settings</h1><span>Self Monitoring Sheet · Interactive Page Preview</span></div></div><div className="header-right"><span className="preview-label">LOCAL PREVIEW</span></div></header>
    <main className="secondary-page"><Settings fontSize={fontSize} onFontSizeChange={size => { setFontSize(size); localStorage.setItem('sms-font-size', String(size)); }} theme={theme} onThemeChange={saveTheme} customColor={customColor} onCustomColorChange={saveColor}/></main>
  </div>;
}
createRoot(document.getElementById('root')!).render(<React.StrictMode><SettingsPreview /></React.StrictMode>);
