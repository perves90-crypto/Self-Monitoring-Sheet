import { useState } from 'react';
import { Building2, Download, X } from 'lucide-react';
import * as XLSX from 'xlsx';

type SetupValues = {
  companyName: string; legalName: string; address: string; phone: string;
  email: string; website: string; currency: string; timezone: string;
  financialYearStart: string; logoFileName: string; taxId: string;
};

const empty: SetupValues = {
  companyName: '', legalName: '', address: '', phone: '', email: '', website: '',
  currency: 'BDT', timezone: 'Asia/Dhaka', financialYearStart: '07-01', logoFileName: '', taxId: ''
};

export default function CompanySetupWizard() {
  const [open, setOpen] = useState(false);
  const [values, setValues] = useState<SetupValues>(empty);
  const [error, setError] = useState('');

  const update = (key: keyof SetupValues, value: string) => setValues(current => ({ ...current, [key]: value }));

  const exportSetup = (event: React.FormEvent) => {
    event.preventDefault();
    setError('');
    if (!values.companyName.trim() || !values.address.trim() || !values.phone.trim()) {
      setError('Complete all required fields marked with a red star.');
      return;
    }
    const workbook = XLSX.utils.book_new();
    const rows = [
      { Field: 'Company Display Name', Value: values.companyName.trim(), Requirement: 'REQUIRED' },
      { Field: 'Legal / Registered Name', Value: values.legalName.trim(), Requirement: 'OPTIONAL' },
      { Field: 'Company Address', Value: values.address.trim(), Requirement: 'REQUIRED' },
      { Field: 'Contact Number', Value: values.phone.trim(), Requirement: 'REQUIRED' },
      { Field: 'Official Email', Value: values.email.trim(), Requirement: 'OPTIONAL' },
      { Field: 'Website', Value: values.website.trim(), Requirement: 'OPTIONAL' },
      { Field: 'Currency', Value: values.currency, Requirement: 'REQUIRED' },
      { Field: 'Time Zone', Value: values.timezone, Requirement: 'REQUIRED' },
      { Field: 'Financial Year Start (MM-DD)', Value: values.financialYearStart, Requirement: 'REQUIRED' },
      { Field: 'Company Logo File Name', Value: values.logoFileName, Requirement: 'OPTIONAL - upload logo separately' },
      { Field: 'Tax / Registration ID', Value: values.taxId.trim(), Requirement: 'OPTIONAL' }
    ];
    const sheet = XLSX.utils.json_to_sheet(rows);
    sheet['!cols'] = [{ wch: 36 }, { wch: 54 }, { wch: 42 }];
    XLSX.utils.book_append_sheet(workbook, sheet, 'Company Information');
    XLSX.writeFile(workbook, 'Company_Initial_Setup.xlsx');
    setOpen(false);
  };

  const field = (label: string, key: keyof SetupValues, required: boolean, placeholder: string, type = 'text') => (
    <label className="company-setup-field">
      <span>{label} {required ? <b className="company-setup-required">*</b> : <em>Optional</em>}</span>
      <input type={type} value={values[key]} onChange={event => update(key, event.target.value)} placeholder={placeholder} required={required}/>
    </label>
  );

  return <>
    <button type="button" className="company-setup-open" onClick={() => setOpen(true)}><Building2 size={16}/> Initial Company Setup</button>
    {open && <div className="company-setup-backdrop" role="presentation" onMouseDown={event => { if (event.target === event.currentTarget) setOpen(false); }}>
      <section className="company-setup-dialog" role="dialog" aria-modal="true" aria-labelledby="company-setup-title">
        <header><div><span>FIRST-TIME CONFIGURATION</span><h3 id="company-setup-title">Company & System Setup</h3><p>Enter the institution details. Required fields have a red star.</p></div><button type="button" aria-label="Close" onClick={() => setOpen(false)}><X size={18}/></button></header>
        <form onSubmit={exportSetup}>
          <div className="company-setup-grid">
            {field('Company Display Name','companyName',true,'Enter institution name')}
            {field('Legal / Registered Name','legalName',false,'Optional registered name')}
            {field('Company Address','address',true,'Full office address')}
            {field('Contact Number','phone',true,'01XXXXXXXXX','tel')}
            {field('Official Email','email',false,'name@company.com','email')}
            {field('Website','website',false,'https://')}
            <label className="company-setup-field"><span>Currency <b className="company-setup-required">*</b></span><select value={values.currency} onChange={event => update('currency',event.target.value)}><option value="BDT">BDT — Bangladeshi Taka</option><option value="USD">USD — US Dollar</option><option value="INR">INR — Indian Rupee</option></select></label>
            <label className="company-setup-field"><span>Time Zone <b className="company-setup-required">*</b></span><select value={values.timezone} onChange={event => update('timezone',event.target.value)}><option value="Asia/Dhaka">Asia/Dhaka</option><option value="UTC">UTC</option></select></label>
            <label className="company-setup-field"><span>Financial Year Start <b className="company-setup-required">*</b></span><input type="text" value={values.financialYearStart} onChange={event => update('financialYearStart',event.target.value)} placeholder="MM-DD" pattern="(0[1-9]|1[0-2])-(0[1-9]|[12][0-9]|3[01])" required/></label>
            {field('Tax / Registration ID','taxId',false,'Optional registration number')}
            <label className="company-setup-field company-setup-wide"><span>Company Logo <em>Optional</em></span><input type="file" accept="image/png,image/jpeg,image/webp,image/svg+xml" onChange={event => update('logoFileName',event.target.files?.[0]?.name || '')}/>{values.logoFileName && <small>{values.logoFileName} — upload the logo separately when importing company data.</small>}</label>
          </div>
          {error && <p className="company-setup-error">{error}</p>}
          <footer><small>* Required · Optional fields may be left blank. This exports a setup workbook; it does not write to the live database.</small><button type="submit"><Download size={15}/> Download Setup Excel</button></footer>
        </form>
      </section>
    </div>}
  </>;
}
