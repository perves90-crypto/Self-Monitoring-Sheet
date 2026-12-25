import { useEffect, useState } from 'react';

type ClockPrefs = { enabled: boolean; interval: number; language: 'bn' | 'en' | 'both'; includeDate: boolean; voiceURI: string };
const KEY = 'sms-speaking-clock';
const defaults: ClockPrefs = { enabled: false, interval: 15, language: 'both', includeDate: true, voiceURI: '' };
function readPrefs(): ClockPrefs {
  try { return { ...defaults, ...JSON.parse(localStorage.getItem(KEY) || '{}') }; } catch { return defaults; }
}
function phrase(date: Date, language: 'bn' | 'en', includeDate: boolean) {
  const time = date.toLocaleTimeString(language === 'bn' ? 'bn-BD' : 'en-US', { timeZone: 'Asia/Dhaka', hour: 'numeric', minute: '2-digit', hour12: true });
  const day = date.toLocaleDateString(language === 'bn' ? 'bn-BD' : 'en-US', { timeZone: 'Asia/Dhaka', weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
  return language === 'bn' ? `এখন সময় ${time}।${includeDate ? ` আজ ${day}।` : ''}` : `The time is ${time}.${includeDate ? ` Today is ${day}.` : ''}`;
}
export function speakClockNow(prefs = readPrefs()) {
  if (!('speechSynthesis' in window)) return;
  const synth = window.speechSynthesis;
  synth.cancel();
  const langs = prefs.language === 'both' ? ['bn', 'en'] as const : [prefs.language] as const;
  langs.forEach((lang, index) => {
    const utterance = new SpeechSynthesisUtterance(phrase(new Date(), lang, prefs.includeDate));
    utterance.lang = lang === 'bn' ? 'bn-BD' : 'en-US';
    const voice = synth.getVoices().find(item => item.voiceURI === prefs.voiceURI && item.lang.toLowerCase().startsWith(lang));
    if (voice) utterance.voice = voice;
    utterance.rate = 0.96; utterance.pitch = 1;
    if (index) utterance.onstart = () => {};
    synth.speak(utterance);
  });
}
export default function SpeakingClockSettings() {
  const [prefs, setPrefs] = useState<ClockPrefs>(readPrefs);
  const [voices, setVoices] = useState<SpeechSynthesisVoice[]>([]);
  useEffect(() => {
    if (!('speechSynthesis' in window)) return;
    const load = () => setVoices(window.speechSynthesis.getVoices());
    load(); window.speechSynthesis.addEventListener?.('voiceschanged', load);
    return () => window.speechSynthesis.removeEventListener?.('voiceschanged', load);
  }, []);
  const save = (next: ClockPrefs) => { setPrefs(next); localStorage.setItem(KEY, JSON.stringify(next)); };
  const preview = () => speakClockNow(prefs);
  return <article className="settings-card">
    <div className="settings-card-title"><h3>Speaking Clock</h3></div>
    <p className="settings-help">Speaks only while the app is open and this browser tab is active. Uses only voices installed on this device.</p>
    <label className="settings-help"><input type="checkbox" checked={prefs.enabled} onChange={e => save({...prefs, enabled:e.target.checked})}/> Enable Speaking Clock</label>
    <label className="settings-help">Speak every
      <select value={prefs.interval} onChange={e => save({...prefs, interval:Number(e.target.value)})}>{[5,10,15,20,30,60].map(n=><option key={n} value={n}>{n} minutes</option>)}</select>
    </label>
    <label className="settings-help">Language
      <select value={prefs.language} onChange={e => save({...prefs, language:e.target.value as ClockPrefs['language']})}><option value="bn">বাংলা</option><option value="en">English</option><option value="both">বাংলা + English</option></select>
    </label>
    <label className="settings-help"><input type="checkbox" checked={prefs.includeDate} onChange={e => save({...prefs, includeDate:e.target.checked})}/> Include date</label>
    <label className="settings-help">Device voice
      <select value={prefs.voiceURI} onChange={e => save({...prefs, voiceURI:e.target.value})}><option value="">Automatic (device default)</option>{voices.map(v=><option key={v.voiceURI} value={v.voiceURI}>{v.name} — {v.lang}</option>)}</select>
    </label>
    <p className="settings-help">Available voices: {voices.length}. The device may provide fewer than 20; gender and age are not reliably identified by browser voice data.</p>
    <button type="button" className="apply-custom-theme" onClick={preview}>Preview Voice</button>
  </article>;
}
