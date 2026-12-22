import { useEffect, useRef, useState } from 'react';
import { supabase } from './lib/supabase';
import { RotateCcw, Type, Palette, Sun, Moon, Monitor, Check, Pipette, Sparkles, UserRound, Camera, ShieldCheck, LockKeyhole, Eye, EyeOff, Save, Trash2 } from 'lucide-react';

type SettingsProps = {
  fontSize: number;
  onFontSizeChange: (size: number) => void;
  theme: string;
  onThemeChange: (theme: string) => void;
  customColor: string;
  onCustomColorChange: (color: string) => void;
  canManageTeam?: boolean;
  activeSection?: string;
  onSectionChange?: (section: string) => void;
  onNavigateTeam?: () => void;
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

export default function Settings({ fontSize, onFontSizeChange, theme, onThemeChange, customColor, onCustomColorChange, canManageTeam = false, activeSection = 'My Profile', onSectionChange, onNavigateTeam }: SettingsProps) {
  const [profileStoragePrefix, setProfileStoragePrefix] = useState('');
  const [photo, setPhoto] = useState<string>('');

  const [cropSource, setCropSource] = useState('');
  const [cropZoom, setCropZoom] = useState(1);
  const [cropX, setCropX] = useState(50);
  const [cropY, setCropY] = useState(50);
  const [cropError, setCropError] = useState('');
  const cropDragRef = useRef<{ x: number; y: number } | null>(null);
  const [profileName, setProfileName] = useState('');
  const [designation, setDesignation] = useState('');
  const [contact, setContact] = useState('');
  useEffect(() => {
    let active = true;
    const loadAccountProfile = async () => {
      if (!supabase) return;
      const { data, error } = await supabase.auth.getUser();
      if (!active || error || !data.user?.id) return;
      const prefix = 'sms-profile:' + data.user.id + ':';
      setProfileStoragePrefix(prefix);
      setPhoto(localStorage.getItem(prefix + 'photo') || '');
      setProfileName(localStorage.getItem(prefix + 'name') || '');
      setDesignation(localStorage.getItem(prefix + 'designation') || '');
      setContact(localStorage.getItem(prefix + 'contact') || '');
    };
    void loadAccountProfile();
    return () => { active = false; };
  }, []);

  const [showPassword, setShowPassword] = useState(false);
  const [profileSaved, setProfileSaved] = useState(false);
  const [ownPassword, setOwnPassword] = useState('');
  const [confirmOwnPassword, setConfirmOwnPassword] = useState('');
  const [ownPasswordBusy, setOwnPasswordBusy] = useState(false);
  const [ownPasswordMessage, setOwnPasswordMessage] = useState('');
  const [commonPassword, setCommonPassword] = useState('');
  const [confirmCommonPassword, setConfirmCommonPassword] = useState('');
  const [commonPasswordBusy, setCommonPasswordBusy] = useState(false);
  const [commonPasswordMessage, setCommonPasswordMessage] = useState('');

  const handlePhoto = (file?: File) => {
    if (!file || !file.type.startsWith('image/')) return;
    if (file.size > 3 * 1024 * 1024) { window.alert('Please select an image smaller than 3 MB.'); return; }
    const reader = new FileReader();
    reader.onload = () => {
      setCropSource(String(reader.result || ''));
      setCropZoom(1);
      setCropX(50);
      setCropY(50);
      setCropError('');
    };
    reader.readAsDataURL(file);
  };

  const saveCroppedPhoto = () => {
    if (!cropSource) return;
    const image = new Image();
    image.onload = () => {
      const size = 640;
      const scale = Math.max(size / image.naturalWidth, size / image.naturalHeight) * cropZoom;
      const width = image.naturalWidth * scale;
      const height = image.naturalHeight * scale;
      const canvas = document.createElement('canvas');
      canvas.width = size;
      canvas.height = size;
      const context = canvas.getContext('2d');
      if (!context) { setCropError('Unable to crop this image.'); return; }
      context.drawImage(image, (size - width) * cropX / 100, (size - height) * cropY / 100, width, height);
      const value = canvas.toDataURL('image/jpeg', 0.9);
      try {
        if (!profileStoragePrefix) { setCropError('Your account is not ready. Please reopen My Profile.'); return; }
        localStorage.setItem(profileStoragePrefix + 'photo', value);
        setPhoto(value);
        setCropSource('');
        setCropError('');
      } catch {
        setCropError('This image is too large to save on this device.');
      }
    };
    image.onerror = () => setCropError('Unable to read this image.');
    image.src = cropSource;
  };

  const saveProfile = () => {
    if (!profileStoragePrefix) { window.alert('Your account is not ready. Please reopen My Profile.'); return; }
    localStorage.setItem(profileStoragePrefix + 'name', profileName);
    localStorage.setItem(profileStoragePrefix + 'designation', designation);
    localStorage.setItem(profileStoragePrefix + 'contact', contact);
    setProfileSaved(true);
    window.setTimeout(() => setProfileSaved(false), 1800);
  };

  return (
    <section className="settings-page">
      <div className="settings-heading">
        <div><h2>{activeSection}</h2><p>Manage your profile, security and application preferences.</p></div>
        <span className="settings-current">{fontSize}px</span>
      </div>
      <nav className="settings-subnav" aria-label="Settings sections">
        {['My Profile','Account Security','Team','Common Password Set','Display Settings','Theme Settings','Manual Color'].map(item => <button type="button" key={item} className={activeSection === item ? 'active' : ''} aria-current={activeSection === item ? 'page' : undefined} onClick={() => onSectionChange?.(item)}>{item}</button>)}
      </nav>
      {activeSection === 'Team' && <article className="settings-card"><div className="settings-card-title"><UserRound size={15}/><h3>Team</h3></div><p className="settings-help">Manage team members, roles, area assignments and team access from Team Management.</p><button type="button" className="apply-custom-theme" onClick={onNavigateTeam}>Open Team Management</button></article>}
      <article className="settings-card profile-settings-card" style={{display: activeSection === 'My Profile' ? undefined : 'none'}}>
        <div className="settings-card-title"><UserRound size={15}/><h3>My Profile</h3><span className="theme-count">PERSONAL DETAILS</span></div>
        <div className="profile-photo-row">
          <div className="profile-avatar profile-avatar-large">{photo ? <img src={photo} alt="Profile" /> : <UserRound size={42}/>}</div>
          <div className="profile-photo-actions">
            <strong>Profile Photo</strong>
            <span>JPG, PNG or WEBP · Maximum 3 MB</span>
            <div className="profile-photo-buttons">
              <label className="profile-upload-button"><Camera size={13}/> Upload Photo<input type="file" accept="image/*" onChange={event => { handlePhoto(event.target.files?.[0]); event.currentTarget.value = ''; }}/></label>
              {photo && <button type="button" className="profile-edit-button" onClick={() => { setCropSource(photo); setCropZoom(1); setCropX(50); setCropY(50); setCropError(''); }}><Pipette size={12}/> Edit Photo</button>}
              {photo && <button type="button" className="profile-remove-button" onClick={() => { setPhoto(''); if (profileStoragePrefix) localStorage.removeItem(profileStoragePrefix + 'photo'); setCropSource(''); }}><Trash2 size={12}/> Remove</button>}
            </div>
          </div>
        </div>
        {cropSource && <div className="profile-crop-editor" role="dialog" aria-modal="true" aria-label="Resize and crop profile photo">
          <div className="profile-crop-heading"><strong>Resize & Crop Photo</strong><span>Adjust your photo inside the circular frame.</span></div>
          <div className="profile-crop-stage" onPointerDown={event=>{event.preventDefault();event.currentTarget.setPointerCapture(event.pointerId);if(cropZoom<=1.01)setCropZoom(1.5);cropDragRef.current={x:event.clientX,y:event.clientY};}} onPointerMove={event=>{if(!cropDragRef.current)return;const rect=event.currentTarget.getBoundingClientRect();const dx=event.clientX-cropDragRef.current.x;const dy=event.clientY-cropDragRef.current.y;cropDragRef.current={x:event.clientX,y:event.clientY};setCropX(value=>Math.max(0,Math.min(100,value-(dx/Math.max(1,rect.width))*100)));setCropY(value=>Math.max(0,Math.min(100,value-(dy/Math.max(1,rect.height))*100)));}} onPointerUp={()=>{cropDragRef.current=null;}} onPointerCancel={()=>{cropDragRef.current=null;}} onLostPointerCapture={()=>{cropDragRef.current=null;}} role="slider" aria-label="Drag photo to reposition" aria-valuetext={`Horizontal ${Math.round(cropX)} percent, vertical ${Math.round(cropY)} percent`} tabIndex={0} onKeyDown={event=>{if(event.key==='ArrowLeft')setCropX(value=>Math.max(0,value-2));if(event.key==='ArrowRight')setCropX(value=>Math.min(100,value+2));if(event.key==='ArrowUp')setCropY(value=>Math.max(0,value-2));if(event.key==='ArrowDown')setCropY(value=>Math.min(100,value+2));}}><img draggable={false} src={cropSource} alt="Crop preview" style={{width:'100%',height:'100%',objectFit:'cover',transformOrigin:'center center',transform:'translate('+(((50-cropX)/50)*((cropZoom-1)/(2*cropZoom))*100)+'%, '+(((50-cropY)/50)*((cropZoom-1)/(2*cropZoom))*100)+'%) scale('+cropZoom+')'}}/><span className="profile-crop-guide"/><span className="profile-crop-drag-hint">Drag photo to move</span></div>
          <div className="profile-crop-controls">
            <label>Zoom <strong>{Math.round(cropZoom * 100)}%</strong><input aria-label="Photo zoom" type="range" min="1" max="3" step="0.01" value={cropZoom} onChange={event=>setCropZoom(Number(event.target.value))}/></label>
            <label>Horizontal position <strong>{cropX}%</strong><div className="profile-crop-horizontal">
              <button type="button" aria-label="Move photo left" onClick={()=>setCropX(value=>Math.max(0,value-5))}>← Move Left</button>
              <input aria-label="Horizontal crop position" type="range" min="0" max="100" value={cropX} onChange={event=>setCropX(Number(event.target.value))}/>
              <button type="button" aria-label="Move photo right" onClick={()=>setCropX(value=>Math.min(100,value+5))}>Move Right →</button>
            </div></label>
            <label>Vertical position <strong>{cropY}%</strong><input aria-label="Vertical crop position" type="range" min="0" max="100" value={cropY} onChange={event=>setCropY(Number(event.target.value))}/></label>
          </div>
          {cropError && <p className="profile-crop-error" role="alert">{cropError}</p>}
          <div className="profile-crop-actions"><button type="button" className="profile-crop-cancel" onClick={()=>{setCropSource('');setCropError('');}}>Cancel</button><button type="button" className="profile-crop-save" onClick={saveCroppedPhoto}><Check size={13}/> Save Photo</button></div>
        </div>}
        <div className="profile-fields-grid">
          <label>Full Name<input value={profileName} onChange={event => setProfileName(event.target.value)} placeholder="Enter your full name"/></label>
          <label>Designation<input value={designation} onChange={event => setDesignation(event.target.value)} placeholder="Your designation"/></label>
          <label>Contact Number<input value={contact} onChange={event => setContact(event.target.value)} placeholder="Enter contact number"/></label>
          <label>Employee ID<input value="Available after account setup" readOnly /></label>
        </div>
        <div className="profile-save-row"><button type="button" className="apply-custom-theme" onClick={saveProfile}><Save size={13}/>{profileSaved ? 'Saved on This Device' : 'Save Profile'}</button><span>Profile details are currently stored on this device.</span></div>
      </article>
      <article className="settings-card security-settings-card" style={{display: activeSection === 'Account Security' ? undefined : 'none'}}>
        <div className="settings-card-title"><ShieldCheck size={15}/><h3>Account Security</h3><span className="theme-count">PASSWORD</span></div>
        <div className="security-notice"><LockKeyhole size={17}/><div><strong>Optional Personal Password</strong><span>You can keep using the Common Password or set your own password at any time. Changing it is not mandatory.</span></div></div>
        <div className="password-fields">
          <label>New Personal Password<div className="password-input-wrap"><input type={showPassword ? 'text' : 'password'} value={ownPassword} onChange={e=>setOwnPassword(e.target.value)} placeholder="At least 8 characters" autoComplete="new-password"/><button type="button" aria-label="Toggle password visibility" onClick={()=>setShowPassword(v=>!v)}>{showPassword ? <EyeOff size={14}/> : <Eye size={14}/>}</button></div></label>
          <label>Confirm Personal Password<div className="password-input-wrap"><input type={showPassword ? 'text' : 'password'} value={confirmOwnPassword} onChange={e=>setConfirmOwnPassword(e.target.value)} placeholder="Re-enter new password" autoComplete="new-password"/><LockKeyhole size={14}/></div></label>
        </div>
        <button type="button" className="password-save-button" disabled={ownPasswordBusy || !ownPassword || !confirmOwnPassword || !supabase} onClick={async()=>{
          setOwnPasswordMessage('');
          if(ownPassword.length<8){setOwnPasswordMessage('Use at least 8 characters.');return}
          if(ownPassword!==confirmOwnPassword){setOwnPasswordMessage('Passwords do not match.');return}
          setOwnPasswordBusy(true);
          try{const {error}=await supabase!.auth.updateUser({password:ownPassword});if(error)throw error;setOwnPassword('');setConfirmOwnPassword('');setOwnPasswordMessage('Personal password updated successfully.')}
          catch(error){setOwnPasswordMessage(error instanceof Error?error.message:'Unable to update password.')}
          finally{setOwnPasswordBusy(false)}
        }}>{ownPasswordBusy?'Updating…':'Save Personal Password'}</button>
        {ownPasswordMessage && <p className="settings-help" role="status">{ownPasswordMessage}</p>}
      </article>
      <article className="settings-card security-settings-card" style={{display: activeSection === 'Common Password Set' && canManageTeam ? undefined : 'none'}}>
        <div className="settings-card-title"><ShieldCheck size={15}/><h3>Team Common Password</h3><span className="theme-count">ADMIN ONLY</span></div>
        <div className="security-notice"><LockKeyhole size={17}/><div><strong>Set or Rotate Common Password</strong><span>This password is used for first login and account recovery. It is stored as a server-side hash and is never displayed again.</span></div></div>
        <div className="password-fields">
          <label>New Common Password<div className="password-input-wrap"><input type={showPassword?'text':'password'} value={commonPassword} onChange={e=>setCommonPassword(e.target.value)} placeholder="At least 8 characters" autoComplete="new-password"/><button type="button" aria-label="Toggle password visibility" onClick={()=>setShowPassword(v=>!v)}>{showPassword?<EyeOff size={14}/>:<Eye size={14}/>}</button></div></label>
          <label>Confirm Common Password<div className="password-input-wrap"><input type={showPassword?'text':'password'} value={confirmCommonPassword} onChange={e=>setConfirmCommonPassword(e.target.value)} placeholder="Re-enter common password" autoComplete="new-password"/><LockKeyhole size={14}/></div></label>
        </div>
        <button type="button" className="password-save-button" disabled={commonPasswordBusy || !commonPassword || !confirmCommonPassword || !supabase} onClick={async()=>{
          setCommonPasswordMessage('');
          if(commonPassword.length<8){setCommonPasswordMessage('Use at least 8 characters.');return}
          if(commonPassword!==confirmCommonPassword){setCommonPasswordMessage('Passwords do not match.');return}
          setCommonPasswordBusy(true);
          try{const {data,error}=await supabase!.functions.invoke('team-auth-admin',{body:{password:commonPassword}});if(error)throw error;if(data?.error)throw new Error(data.error);setCommonPassword('');setConfirmCommonPassword('');setCommonPasswordMessage('Common Password updated successfully.')}
          catch(error){setCommonPasswordMessage(error instanceof Error?error.message:'Unable to update Common Password.')}
          finally{setCommonPasswordBusy(false)}
        }}>{commonPasswordBusy?'Saving…':'Update Common Password'}</button>
        {commonPasswordMessage && <p className="settings-help" role="status">{commonPasswordMessage}</p>}
      </article>
      {activeSection === 'Common Password Set' && !canManageTeam && <article className="settings-card"><div className="settings-card-title"><ShieldCheck size={15}/><h3>Administrator Access Required</h3></div><p className="settings-help">Only authorized administrators can set or rotate the team Common Password.</p></article>}
      <div className="settings-heading settings-display-heading" style={{display: activeSection === 'Display Settings' ? undefined : 'none'}}>
        <div><h2>Display Settings</h2><p>Personalize the appearance of your application.</p></div>
      </div>
      <article className="settings-card" style={{display: activeSection === 'Display Settings' ? undefined : 'none'}}>
        <div className="settings-card-title"><Type size={15}/><h3>Font Size</h3></div>
        <div className="font-scale-labels"><span>4 px · Small</span><strong>{fontSize}px</strong><span>36 px · Large</span></div>
        <input className="font-size-slider" aria-label="Font size" type="range" min="4" max="36" step="1" value={fontSize} onChange={event => onFontSizeChange(Number(event.target.value))}/>
        <div className="font-size-ticks"><span>4</span><span>12</span><span>20</span><span>28</span><span>36</span></div>
        <button className="settings-reset" type="button" onClick={() => onFontSizeChange(8)}><RotateCcw size={12}/> Reset to Default (8px)</button>
      </article>
      <article className="settings-card theme-settings-card" style={{display: activeSection === 'Theme Settings' || activeSection === 'Manual Color' ? undefined : 'none'}}>
        <div className="settings-card-title"><Palette size={15}/><h3>Theme Studio</h3><span className="theme-count">10 READY THEMES</span></div>
        <p className="theme-description" style={{display: activeSection === 'Theme Settings' ? undefined : 'none'}}>Select a complete color style. Your choice applies across the application.</p>
        <div className="theme-gallery" style={{display: activeSection === 'Theme Settings' ? undefined : 'none'}} role="group" aria-label="Ready-made color themes">
          {themes.map(item => <button key={item.id} type="button" className={'theme-tile ' + (theme === item.id ? 'selected' : '')} aria-pressed={theme === item.id} onClick={() => onThemeChange(item.id)}>
            <span className={'theme-swatch ' + (item.id === 'rainbow' ? 'rainbow-swatch' : '')} style={item.id === 'rainbow' ? undefined : { background: item.color }}><span/></span>
            <span className="theme-tile-name">{item.name}</span><span className="theme-tile-desc">{item.description}</span>
            {theme === item.id && <Check className="theme-check" size={13}/>}
          </button>)}
        </div>
        <div className="custom-theme" style={{display: activeSection === 'Manual Color' ? undefined : 'none'}}>
          <div className="settings-card-title"><Pipette size={14}/><h3>Manual Color</h3></div>
          <p className="theme-description">Choose your own main accent color to create a personal theme.</p>
          <div className="custom-color-row">
            <input aria-label="Choose custom theme color" type="color" value={customColor} onChange={event => { onCustomColorChange(event.target.value); onThemeChange('custom'); }}/>
            <code>{customColor.toUpperCase()}</code>
            <button type="button" onClick={() => { onCustomColorChange('#1769aa'); onThemeChange('custom'); }}>Reset Color</button>
          </div>
          <button type="button" className="apply-custom-theme" onClick={() => onThemeChange('custom')}><Sparkles size={13}/> Apply My Custom Theme</button>
        </div>
        <div className="theme-mode-row" style={{display: activeSection === 'Theme Settings' ? undefined : 'none'}}>
          <span>Appearance Mode</span>
          <div className="theme-options" role="group" aria-label="Appearance mode">
            <button type="button" className={theme === 'dark' ? 'theme-option selected' : 'theme-option'} aria-pressed={theme === 'dark'} onClick={() => onThemeChange('dark')}><Moon size={14}/><span>Dark</span></button>
            <button type="button" className={theme === 'system' ? 'theme-option selected' : 'theme-option'} aria-pressed={theme === 'system'} onClick={() => onThemeChange('system')}><Monitor size={14}/><span>System</span></button>
            <button type="button" className={theme !== 'dark' && theme !== 'system' ? 'theme-option selected' : 'theme-option'} aria-pressed={theme !== 'dark' && theme !== 'system'} onClick={() => onThemeChange('ocean')}><Sun size={14}/><span>Light</span></button>
          </div>
        </div>
      </article>
      <article className="settings-card settings-preview-card" style={{display: activeSection === 'Display Settings' || activeSection === 'Theme Settings' ? undefined : 'none'}}>
        <div className="settings-card-title"><Type size={15}/><h3>Live Preview</h3></div>
        <div className="settings-sample" style={{fontSize: fontSize + 'px'}}>
          <strong>Self Monitoring Sheet</strong><span>Daily Order Summary · December 2026</span>
          <div><span>Order Carton</span><b>1,250</b><span>IMS Carton</span><b>1,135</b></div>
        </div>
        <p className="settings-help">Theme and display changes apply immediately and are saved on this device.</p>
      </article>
      <div className="settings-footnote">Profile & display preferences · Font range: 4–36 px · Default: 8 px</div>
    </section>
  );
}
