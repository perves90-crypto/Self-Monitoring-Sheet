import { useState } from 'react';
import { Building2, ShieldCheck } from 'lucide-react';
import { supabase } from './lib/supabase';

export default function CompanyConcernSetup() {
  const [companyName, setCompanyName] = useState('T.K Group');
  const [companyAddress, setCompanyAddress] = useState('T. K. Bhaban (2nd Floor), 13, Karwan Bazar, Dhaka-1215');
  const [companyPhone, setCompanyPhone] = useState('+880-2-9115210, 9144136, 9142876');
  const [companyEmail, setCompanyEmail] = useState('info@tkgroupbd.com');
  const [workingDays, setWorkingDays] = useState('Saturday to Thursday (Friday Closed), except government holidays');
  const [workingHours, setWorkingHours] = useState('9:00 AM to 5:00 PM');
  const [concernCode, setConcernCode] = useState('TKFOOD');
  const [concernName, setConcernName] = useState('T.K Food Product Distributions Limited');
  const [brandName, setBrandName] = useState('Pusti Happy Time');
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');

  const create = async () => {
    setMessage('');
    const required = [companyName, companyAddress, companyPhone, companyEmail, workingDays, workingHours, concernCode, concernName, brandName];
    if (required.some(value => !value.trim())) {
      setMessage('Please complete every required field.');
      return;
    }
    if (!/^[^\\s@]+@[^\\s@]+\\.[^\\s@]+$/.test(companyEmail.trim())) {
      setMessage('Enter a valid official company email address.');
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
          company_email: companyEmail,
          working_days: workingDays,
          working_hours: workingHours,
          concern_code: concernCode,
          concern_name: concernName,
          brand_name: brandName,
        },
      });
      if (error) throw error;
      if (data?.error) throw new Error(data.error);
      setMessage(data?.message || 'Company, Concern and Brand created successfully.');
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'Unable to create Company, Concern and Brand.');
    } finally {
      setBusy(false);
    }
  };

  return <article className="settings-card security-settings-card">
    <div className="settings-card-title"><Building2 size={16}/><h3>Company, Concern & Brand Setup</h3><span className="theme-count">PLATFORM ADMIN</span></div>
    <div className="security-notice"><ShieldCheck size={17}/><div><strong>Initial Tenant Registration</strong><span>Company contact details, Concern identity and Brand are stored separately. Each Concern retains its own administrators and independent Common Password.</span></div></div>
    <h4>Company Profile</h4>
    <div className="password-fields">
      <label>Company Name<input value={companyName} onChange={event=>setCompanyName(event.target.value)} maxLength={160}/></label>
      <label>Official Email<input type="email" value={companyEmail} onChange={event=>setCompanyEmail(event.target.value)} maxLength={254}/></label>
    </div>
    <label className="settings-concern-select">Registered Office Address<textarea value={companyAddress} onChange={event=>setCompanyAddress(event.target.value)} maxLength={500} rows={2}/></label>
    <label className="settings-concern-select">Office Phone Numbers<input value={companyPhone} onChange={event=>setCompanyPhone(event.target.value)} maxLength={100}/></label>
    <div className="password-fields">
      <label>Working Days<input value={workingDays} onChange={event=>setWorkingDays(event.target.value)} maxLength={120}/></label>
      <label>Working Hours<input value={workingHours} onChange={event=>setWorkingHours(event.target.value)} maxLength={120}/></label>
    </div>
    <h4>Concern Profile</h4>
    <div className="password-fields">
      <label>Concern Code<input value={concernCode} onChange={event=>setConcernCode(event.target.value.toUpperCase())} maxLength={32}/></label>
      <label>Concern Name<input value={concernName} onChange={event=>setConcernName(event.target.value)} maxLength={160}/></label>
    </div>
    <h4>Brand Profile</h4>
    <label className="settings-concern-select">Brand Name<input value={brandName} onChange={event=>setBrandName(event.target.value)} maxLength={120}/></label>
    <button type="button" className="password-save-button" disabled={busy} onClick={()=>void create()}>{busy ? 'Creating…' : 'Create Company, Concern & Brand'}</button>
    <p className="settings-help" role="status">{message || 'Review the prefilled information before creating. Creation requires an active Platform Admin role and will assign the creator as Concern Admin.'}</p>
  </article>;
}
