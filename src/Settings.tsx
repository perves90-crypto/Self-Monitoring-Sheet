import { RotateCcw, Type } from 'lucide-react';

type SettingsProps = {
  fontSize: number;
  onFontSizeChange: (size: number) => void;
};

export default function Settings({ fontSize, onFontSizeChange }: SettingsProps) {
  return (
    <section className="settings-page">
      <div className="settings-heading">
        <div><h2>Display Settings</h2><p>Adjust the application text size for comfortable viewing.</p></div>
        <span className="settings-current">{fontSize}px</span>
      </div>
      <article className="settings-card">
        <div className="settings-card-title"><Type size={15}/><h3>Font Size</h3></div>
        <div className="font-scale-labels"><span>4 px · Small</span><strong>{fontSize}px</strong><span>36 px · Large</span></div>
        <input className="font-size-slider" aria-label="Font size" type="range" min="4" max="36" step="1" value={fontSize} onChange={event => onFontSizeChange(Number(event.target.value))}/>
        <div className="font-size-ticks"><span>4</span><span>12</span><span>20</span><span>28</span><span>36</span></div>
        <button className="settings-reset" type="button" onClick={() => onFontSizeChange(8)}><RotateCcw size={12}/> Reset to Default (8px)</button>
      </article>
      <article className="settings-card settings-preview-card">
        <div className="settings-card-title"><Type size={15}/><h3>Live Preview</h3></div>
        <div className="settings-sample" style={{fontSize: fontSize + 'px'}}>
          <strong>Self Monitoring Sheet</strong>
          <span>Daily Order Summary · December 2026</span>
          <div><span>Order Carton</span><b>1,250</b><span>IMS Carton</span><b>1,135</b></div>
        </div>
        <p className="settings-help">Changes apply immediately and are saved on this device.</p>
      </article>
      <div className="settings-footnote">Display preference · Available range: 4–36 px · Default: 8 px</div>
    </section>
  );
}
