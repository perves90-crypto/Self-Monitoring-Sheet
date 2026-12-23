import { useEffect, useState } from 'react';
import { LockKeyhole, ShieldCheck, Eye, EyeOff } from 'lucide-react';
import { supabase } from './lib/supabase';

type ConcernMembership = {
  concern_id: string;
  role_key: string;
  is_primary: boolean;
  concerns?: { concern_name?: string; companies?: { display_name?: string } };
};

export default function ConcernPasswordSettings() {
  const [memberships, setMemberships] = useState<ConcernMembership[]>([]);
  const [concernId, setConcernId] = useState('');
  const [password, setPassword] = useState('');
  const [confirmation, setConfirmation] = useState('');
  const [visible, setVisible] = useState(false);
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(true);
  const [message, setMessage] = useState('');

  useEffect(() => {
    let active = true;
    const load = async () => {
      if (!supabase) { setLoading(false); return; }
      try {
        const { data: authData } = await supabase.auth.getUser();
        if (!authData.user) return;
        const { data, error } = await supabase
          .from('user_concern_memberships')
          .select('concern_id, role_key, is_primary, concerns!inner(concern_name, companies!inner(display_name))')
          .eq('user_id', authData.user.id)
          .eq('is_active', true)
          .in('role_key', ['concern_admin', 'platform_super_admin']);
        if (error) throw error;
        if (!active) return;
        const rows = (data || []) as unknown as ConcernMembership[];
        setMemberships(rows);
        setConcernId(rows.find(row => row.is_primary)?.concern_id || rows[0]?.concern_id || '');
      } catch {
        if (active) setMemberships([]);
      } finally {
        if (active) setLoading(false);
      }
    };
    void load();
    return () => { active = false; };
  }, []);

  const selected = memberships.find(row => row.concern_id === concernId);
  const updatePassword = async () => {
    setMessage('');
    if (password.length < 8 || password.length > 128) {
      setMessage('Use 8–128 characters.');
      return;
    }
    if (password !== confirmation) {
      setMessage('Passwords do not match.');
      return;
    }
    if (!supabase || !concernId) return;
    setBusy(true);
    try {
      const { data, error } = await supabase.functions.invoke('concern-common-password', {
        body: { concern_id: concernId, password },
      });
      if (error) throw error;
      if (data?.error) throw new Error(data.error);
      setPassword('');
      setConfirmation('');
      setMessage('This Concern Common Password was updated. It will not be displayed again.');
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'Unable to update Concern Common Password.');
    } finally {
      setBusy(false);
    }
  };

  return <article className="settings-card security-settings-card">
    <div className="settings-card-title"><ShieldCheck size={15}/><h3>Concern Common Password</h3><span className="theme-count">CONCERN ADMIN ONLY</span></div>
    <div className="security-notice"><LockKeyhole size={17}/><div><strong>Set or Rotate This Concern's Password</strong><span>Every Concern must use a different Common Password across all Companies. The password is securely hashed and never displayed again.</span></div></div>
    {loading ? <p className="settings-help">Loading your assigned Concerns…</p> : !memberships.length ? <p className="settings-help">No Concern Admin access is assigned to this account. A Platform Super Admin must create the Company and Concern and assign your access first.</p> : <>
      <label className="settings-concern-select">Company & Concern
        <select value={concernId} onChange={event => { setConcernId(event.target.value); setPassword(''); setConfirmation(''); setMessage(''); }}>
          {memberships.map(row => <option key={row.concern_id} value={row.concern_id}>{row.concerns?.companies?.display_name || 'Company'} — {row.concerns?.concern_name || 'Concern'}</option>)}
        </select>
      </label>
      <div className="password-fields">
        <label>New Common Password<div className="password-input-wrap"><input type={visible ? 'text' : 'password'} value={password} onChange={event => setPassword(event.target.value)} placeholder="8–128 characters" autoComplete="new-password"/><button type="button" aria-label="Toggle password visibility" onClick={() => setVisible(value => !value)}>{visible ? <EyeOff size={14}/> : <Eye size={14}/>}</button></div></label>
        <label>Confirm Common Password<div className="password-input-wrap"><input type={visible ? 'text' : 'password'} value={confirmation} onChange={event => setConfirmation(event.target.value)} placeholder="Re-enter password" autoComplete="new-password"/><LockKeyhole size={14}/></div></label>
      </div>
      <button type="button" className="password-save-button" disabled={busy || !selected || !password || !confirmation} onClick={() => void updatePassword()}>{busy ? 'Saving…' : 'Update Concern Common Password'}</button>
    </>}
    {message && <p className="settings-help" role="status">{message}</p>}
  </article>;
}
