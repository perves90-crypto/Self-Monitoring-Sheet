import { RotateCcw, Type, Palette, Sun, Moon, Monitor, Check, Pipette, Sparkles } from 'lucide-react';

type SettingsProps = {
  fontSize: number;
  onFontSizeChange: (size: number) => void;
  theme: string;
  onThemeChange: (theme: string) => void;
  customColor: string;
  onCustomColorChange: (color: string) => void;
};

const themes = [
  { id: 'ocean', name: 'Ocean Blue', color: '#1769aa', description: 'Classic professional blue' },
  { id: 'ruby', name: 'Ruby Red', color: '#d83b4b', description: 'Bold red accent' },
  { id: 'emerald', name: 'Emerald Green', color: '#159568', description: 'Fresh green accent' },
  { id: 'sunshine', name: 'Sunshine', color: '#d69b12', description: 'Warm yellow accent' },
  { id: 'violet', name: 'Royal Violet', color: '#7952c7', description: 'Elegant purple accent' },
  { id: 'sunset', name: 'Sunset Orange', color: '#e87532', description: 'Energetic orange accent' },
  { id: 'rose', name: 'Rose Pink', color: '#d94f91', description: 'Soft pink accent' },
  { id: 'teal', name: 'Teal Fresh', color: '#078b91', description: 'Modern teal accent' },
  { id: 'midnight', name: 'Midnight', color: '#344b70', description: 'Deep navy appearance' },
  { id: 'rainbow', name: 'Rainbow Seven', color: 'rainbow', description: 'Seven-color spectrum theme' },
];

export default function Settings({ fontSize, onFontSizeChange, theme, onThemeChange, customColor, onCustomColorChange }: SettingsProps) {
  return (
    <section className="settings-page">
      <div className="settings-heading">
        <div><h2>Display Settings</h2><p>Personalize the appearance of your application.</p></div>
        <span className="settings-current">{fontSize}px</span>
      </div>
      <article className="settings-card">
        <div className="settings-card-title"><Type size={15}/><h3>Font Size</h3></div>
        <div className="font-scale-labels"><span>4 px · Small</span><strong>{fontSize}px</strong><span>36 px · Large</span></div>
        <input className="font-size-slider" aria-label="Font size" type="range" min="4" max="36" step="1" value={fontSize} onChange={event => onFontSizeChange(Number(event.target.value))}/>
        <div className="font-size-ticks"><span>4</span><span>12</span><span>20</span><span>28</span><span>36</span></div>
        <button className="settings-reset" type="button" onClick={() => onFontSizeChange(8)}><RotateCcw size={12}/> Reset to Default (8px)</button>
      </article>
      <article className="settings-card theme-settings-card">
        <div className="settings-card-title"><Palette size={15}/><h3>Theme Studio</h3><span className="theme-count">10 READY THEMES</span></div>
        <p className="theme-description">Select a complete color style. Your choice applies across the application.</p>
        <div className="theme-gallery" role="group" aria-label="Ready-made color themes">
          {themes.map(item => <button key={item.id} type="button" className={'theme-tile ' + (theme === item.id ? 'selected' : '')} aria-pressed={theme === item.id} onClick={() => onThemeChange(item.id)}>
            <span className={'theme-swatch ' + (item.id === 'rainbow' ? 'rainbow-swatch' : '')} style={item.id === 'rainbow' ? undefined : { background: item.color }}><span/></span>
            <span className="theme-tile-name">{item.name}</span><span className="theme-tile-desc">{item.description}</span>
            {theme === item.id && <Check className="theme-check" size={13}/>}
          </button>)}
        </div>
        <div className="custom-theme">
          <div className="settings-card-title"><Pipette size={14}/><h3>Manual Color</h3></div>
          <p className="theme-description">Choose your own main accent color to create a personal theme.</p>
          <div className="custom-color-row">
            <input aria-label="Choose custom theme color" type="color" value={customColor} onChange={e => { onCustomColorChange(e.target.value); onThemeChange('custom'); }}/>
            <code>{customColor.toUpperCase()}</code>
            <button type="button" onClick={() => { onCustomColorChange('#1769aa'); onThemeChange('custom'); }}>Reset Color</button>
          </div>
          <button type="button" className="apply-custom-theme" onClick={() => onThemeChange('custom')}><Sparkles size={13}/> Apply My Custom Theme</button>
        </div>
        <div className="theme-mode-row">
          <span>Appearance Mode</span>
          <div className="theme-options" role="group" aria-label="Appearance mode">
            <button type="button" className={theme === 'dark' ? 'theme-option selected' : 'theme-option'} aria-pressed={theme === 'dark'} onClick={() => onThemeChange('dark')}><Moon size={14}/><span>Dark</span></button>
            <button type="button" className={theme === 'system' ? 'theme-option selected' : 'theme-option'} aria-pressed={theme === 'system'} onClick={() => onThemeChange('system')}><Monitor size={14}/><span>System</span></button>
            <button type="button" className={theme === 'ocean' || theme === 'ruby' || theme === 'emerald' || theme === 'sunshine' || theme === 'violet' || theme === 'sunset' || theme === 'rose' || theme === 'teal' || theme === 'midnight' || theme === 'rainbow' || theme === 'custom' ? 'theme-option selected' : 'theme-option'} aria-pressed={theme !== 'dark' && theme !== 'system'} onClick={() => onThemeChange('ocean')}><Sun size={14}/><span>Light</span></button>
          </div>
        </div>
      </article>
      <article className="settings-card settings-preview-card">
        <div className="settings-card-title"><Type size={15}/><h3>Live Preview</h3></div>
        <div className="settings-sample" style={{fontSize: fontSize + 'px'}}>
          <strong>Self Monitoring Sheet</strong><span>Daily Order Summary · December 2026</span>
          <div><span>Order Carton</span><b>1,250</b><span>IMS Carton</span><b>1,135</b></div>
        </div>
        <p className="settings-help">Theme and display changes apply immediately and are saved on this device.</p>
      </article>
      <div className="settings-footnote">Display preference · Font range: 4–36 px · Default: 8 px</div>
    </section>
  );
}
