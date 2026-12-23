import { useState } from 'react';
import { Building2, Layers3, ShieldCheck } from 'lucide-react';
import { supabase } from './lib/supabase';

export default function CompanyConcernSetup() {
  const [companyName, setCompanyName] = useState('');
  const [companyAddress, setCompanyAddress] = useState('');
  const [companyPhone, setCompanyPhone] = useState('');
  const [concernCode, setConcernCode] = useState('');
  const [concernName, setConcernName] = useState('');
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');

  const create = async () => {
    setMessage('');
    if (!companyName.trim() || !companyAddress.trim() || !companyPhone.trim() || !concernCode.trim() || !concernName.trim()) {
      setMessage('Please complete every required field.');
      return;
    }
    if (!supabase) {
      setMessage('Database connection is not configured.');
      return;
    }
    setBusy(true);
    try {
      const { data, error } = await supabase.functions.invoke('company-concern-setup', {
        body: {
          company_name: companyName,
          company_address: companyAddress,
          company_phone: companyPhone,
          concern_code: concernCode,
          concern_name: concernName,
        },
      });
      if (error) throw error;
      if (data?.error) throw new Error(data.error);
      setMessage(data?.message || 'Company and Concern created successfully.');
      setCompanyName('');
      setCompanyAddress('');
      setCompanyPhone('');
      setConcernCode('');
      setConcernName('');
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'Unable to create Company and Concern.');
    } finally {
      setBusy(false);
    }
  };

  return <article className="settings-card security-settings-card">
    <div className="settings-card-title"><Building2 size={16}/><h3>Company & Concern Setup</h3><span className="theme-count">PLATFORM ADMIN</span></div>
    <div className="security-notice"><ShieldCheck size={17}/><div><strong>Create a Company and Its First Concern</strong><span>Each Company can have multiple independent Concerns. Every Concern has its own administrators and a separate Common Password.</span></div></div>
    <div className="password-fields">
      <label>Company Name<input value={companyName} onChange={event=>setCompanyName(event.target.value)} maxLength={160} placeholder="Enter registered company name"/></label>
      <label>Company Phone<input value={companyPhone} onChange={event=>setCompanyPhone(event.target.value)} maxLength={40} placeholder="Company contact number"/></label>
    </div>
    <label className="settings-concern-select">Company Full Address<textarea value={companyAddress} onChange={event=>setCompanyAddress(event.target.value)} maxLength={500} rows={3} placeholder="Enter complete company address"/></label>
    <div className="password-fields">
      <label>First Concern Code<input value={concernCode} onChange={event=>setConcernCode(event.target.value.toUpperCase())} maxLength={32} placeholder="e.g. CONCERN-01"/></label>
      <label>First Concern Name<input value={concernName} onChange={event=>setConcernName(event.target.value)} maxLength={160} placeholder="Enter Concern name"/></label>
    </div>
    <button type="button" className="password-save-button" disabled={busy} onClick={()=>void create()}>{busy ? 'Creating…' : 'Create Company & First Concern'}</button>
    <p className="settings-help" role="status">{message || 'The signed-in account must already have an active Admin, System Admin, or National Admin role. The creator becomes Concern Admin for the first Concern.'}</p>
  </article>;
}
