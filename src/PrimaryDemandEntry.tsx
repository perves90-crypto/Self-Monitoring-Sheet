import { useMemo, useState } from 'react';
import { AlertCircle, ArrowLeft, ArrowRight, Paperclip, CheckCircle2 } from 'lucide-react';
import './primary-demand-entry.css';
import { validatePrimaryDemandDraft } from './domain/primaryDemandValidation';

export type PrimaryDemandParty = {
  id: string;
  name: string;
  availableBalance: number | null;
  national?: string;
  zone?: string;
  division?: string;
  region?: string;
  area?: string;
};

export type PrimaryDemandBankAccount = {
  id: string;
  label: string;
  accountNumber: string;
};

export type PrimaryDemandSku = {
  id: string;
  code: string;
  name: string;
  category: string;
  subCategory: string;
  depotStock: number | null;
  unapprovedDemand: number | null;
  depotApprovedUndelivered: number | null;
  availableStock: number | null;
  partyApprovedUndelivered: number;
  dpRate: number | null;
  piecesPerCarton?: number | null;
};

export type PrimaryDemandEntryProps = {
  parties: PrimaryDemandParty[];
  bankAccounts: PrimaryDemandBankAccount[];
  skus: PrimaryDemandSku[];
  depotName: string | null;
  loading?: boolean;
  onPaymentEvidenceSubmit: (input: {
    partyId: string;
    companyBankAccountId: string;
    payingBank: string;
    payingBranch: string;
    paymentDate: string;
    amount: number;
    slip: File;
  }) => Promise<void>;
  onOrderDraftChange?: (input: { partyId: string; quantities: Record<string, number> }) => void;
  onOrderSubmit?: (input: { partyId: string; quantities: Record<string, number>; idempotencyKey: string }) => Promise<{ orderId: string; orderNumber: string; status: string }>;
};

const money = (amount: number | null) =>
  amount === null ? 'যাচাই হয়নি' : `৳ ${amount.toLocaleString('en-BD', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

export default function PrimaryDemandEntry({
  parties,
  bankAccounts,
  skus,
  depotName,
  loading = false,
  onPaymentEvidenceSubmit,
  onOrderDraftChange,
  onOrderSubmit,
}: PrimaryDemandEntryProps) {
  const [step, setStep] = useState<1 | 2 | 3>(1);
  const [partyId, setPartyId] = useState('');
  const [hierarchy, setHierarchy] = useState({ national: '', zone: '', division: '', region: '', area: '' });
  const [bankAccountId, setBankAccountId] = useState('');
  const [payingBank, setPayingBank] = useState('');
  const [payingBranch, setPayingBranch] = useState('');
  const [paymentDate, setPaymentDate] = useState('');
  const [amount, setAmount] = useState('');
  const [slip, setSlip] = useState<File | null>(null);
  const [quantities, setQuantities] = useState<Record<string, number>>({});
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [orderRequestKey, setOrderRequestKey] = useState('');

  const party = parties.find((item) => item.id === partyId) ?? null;
  const filteredParties = parties.filter((item) =>
    (!hierarchy.national || item.national === hierarchy.national) &&
    (!hierarchy.zone || item.zone === hierarchy.zone) &&
    (!hierarchy.division || item.division === hierarchy.division) &&
    (!hierarchy.region || item.region === hierarchy.region) &&
    (!hierarchy.area || item.area === hierarchy.area)
  );
  const hierarchyLevels = ['national', 'zone', 'division', 'region', 'area'] as const;
  const updateHierarchy = (level: typeof hierarchyLevels[number], value: string) => {
    const index = hierarchyLevels.indexOf(level);
    const next = { ...hierarchy };
    hierarchyLevels.slice(index).forEach((key) => { next[key] = ''; });
    next[level] = value;
    setHierarchy(next);
    setPartyId('');
    setOrderRequestKey('');
  };
  const selectedBankAccount = bankAccounts.find((item) => item.id === bankAccountId) ?? null;
  const orderTotal = useMemo(() => skus.reduce((sum, sku) => sum + (quantities[sku.id] || 0) * (sku.dpRate ?? 0), 0), [quantities, skus]);

  const setQuantity = (skuId: string, raw: string) => {
    const next = { ...quantities };
    if (raw === '') delete next[skuId];
    else next[skuId] = Number(raw);
    setQuantities(next);
    setOrderRequestKey('');
    if (partyId) onOrderDraftChange?.({ partyId, quantities: next });
  };

  const submitPaymentEvidence = async () => {
    if (!party || !selectedBankAccount || !payingBank.trim() || !payingBranch.trim() || !paymentDate || !(Number(amount) > 0) || !slip) {
      setMessage('সব ব্যাংক তথ্য ও ব্যাংক স্লিপ সংযুক্ত করুন।');
      return;
    }
    setBusy(true);
    setMessage('');
    try {
      await onPaymentEvidenceSubmit({
        partyId: party.id,
        companyBankAccountId: selectedBankAccount.id,
        payingBank: payingBank.trim(),
        payingBranch: payingBranch.trim(),
        paymentDate,
        amount: Number(amount),
        slip,
      });
      setStep(3);
    } catch {
      setMessage('পেমেন্ট তথ্য জমা হয়নি। আবার চেষ্টা করুন।');
    } finally {
      setBusy(false);
    }
  };

  const submitOrder = async () => {
    if (!party || !onOrderSubmit) {
      setMessage('অনুমোদিত Distributor বা Submit Service পাওয়া যায়নি।');
      return;
    }
    const validation = validatePrimaryDemandDraft(quantities, skus, party.availableBalance);
    if (!validation.valid) {
      const messages: Record<string, string> = {
        quantity_required: 'কমপক্ষে একটি SKU-এর DO Quantity লিখুন।',
        quantity_must_be_positive: 'DO Quantity শূন্যের বেশি এবং সঠিক সংখ্যা হতে হবে।',
        quantity_precision_exceeded: 'Carton Quantity সর্বোচ্চ তিন দশমিক ঘর পর্যন্ত লিখুন।',
        sku_or_dp_rate_unverified: 'SKU অথবা DP Rate যাচাই করা যায়নি।',
        stock_unverified: 'Depot Available Stock যাচাই করা যায়নি।',
        quantity_exceeds_available_stock: 'DO Quantity Available Stock-এর বেশি হতে পারবে না।',
        available_balance_unverified: 'Available Balance এখনো যাচাই হয়নি।',
        amount_exceeds_available_balance: 'DO Amount Available Balance-এর বেশি। Quantity পরিবর্তন করে আবার চেষ্টা করুন।',
      };
      setMessage(messages[validation.reason] ?? 'DO তথ্য যাচাই করা যায়নি।');
      return;
    }
    setBusy(true);
    setMessage('');
    try {
      const idempotencyKey = orderRequestKey || crypto.randomUUID();
      if (!orderRequestKey) setOrderRequestKey(idempotencyKey);
      const result = await onOrderSubmit({ partyId: party.id, quantities, idempotencyKey });
      setMessage(`DO সফলভাবে জমা হয়েছে। Order No: ${result.orderNumber}`);
      setOrderRequestKey('');
    } catch {
      setMessage('DO জমা হয়নি। Stock ও Balance যাচাই করে আবার চেষ্টা করুন।');
    } finally {
      setBusy(false);
    }
  };

  const groupedSkus = useMemo(() => {
    const groups = new Map<string, Map<string, PrimaryDemandSku[]>>();
    skus.forEach((sku) => {
      if (!groups.has(sku.category)) groups.set(sku.category, new Map());
      const subs = groups.get(sku.category)!;
      if (!subs.has(sku.subCategory)) subs.set(sku.subCategory, []);
      subs.get(sku.subCategory)!.push(sku);
    });
    return groups;
  }, [skus]);

  return (
    <main className="primary-demand">
      <header className="pd-heading">
        <div>
          <p className="pd-eyebrow">PRIMARY MENU</p>
          <h1>Primary Demand / DB Order</h1>
          <p className="pd-step-label">Step {step} of 3 · {step === 1 ? 'Party Selection' : step === 2 ? 'Bank Information' : 'SKU Order Entry'}</p>
        </div>
        <div className="pd-progress" aria-label={`Step ${step} of 3`}>
          {[1, 2, 3].map((item) => <span key={item} className={item <= step ? 'active' : ''} />)}
        </div>
      </header>

      {loading ? <p className="pd-empty">তথ্য লোড হচ্ছে...</p> : null}

      {step === 1 && (
        <section className="pd-panel">
          <h2>Party Selection</h2>
          {parties.length === 0 && <p className="pd-empty" role="status">No authorized DB / Distributor records are connected yet. The live organization and party service must be configured before this step can be used.</p>}
          <div className="pd-hierarchy">
            {hierarchyLevels.map((level, index) => {
              const parentFiltered = parties.filter((item) =>
                hierarchyLevels.slice(0, index).every((parent) => !hierarchy[parent] || item[parent] === hierarchy[parent])
              );
              const values = [...new Set(parentFiltered.map((item) => item[level]).filter(Boolean))] as string[];
              const previousSelected = index === 0 || hierarchyLevels.slice(0, index).every((parent) => Boolean(hierarchy[parent]));
              return <label key={level}>{level.charAt(0).toUpperCase() + level.slice(1)}
                <select value={hierarchy[level]} disabled={!previousSelected || values.length === 0} onChange={(event) => updateHierarchy(level, event.target.value)}>
                  <option value="">Select {level}</option>
                  {values.map((value) => <option key={value} value={value}>{value}</option>)}
                </select>
              </label>;
            })}
          </div>
          <label className="pd-field">DB / Distributor
            <select value={partyId} disabled={!hierarchy.area} onChange={(event) => { setPartyId(event.target.value); setOrderRequestKey(''); }}>
              <option value="">Select Party</option>
              {filteredParties.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
            </select>
          </label>
          {party && <p className="pd-balance"><span>Available Balance</span><strong>{money(party.availableBalance)}</strong></p>}
          <div className="pd-actions"><button type="button" disabled={!party} onClick={() => setStep(2)}>NEXT <ArrowRight size={16}/></button></div>
        </section>
      )}

      {step === 2 && (
        <section className="pd-panel">
          <div className="pd-panel-top"><button className="pd-back" type="button" onClick={() => setStep(1)}><ArrowLeft size={16}/> Back</button><h2>Bank Information</h2>
            {bankAccounts.length === 0 && <p className="pd-empty" role="status">Approved company bank accounts are not connected yet. No account or payment details can be submitted.</p>}</div>
          <label className="pd-field">Company Receiving Account
            <select value={bankAccountId} onChange={(event) => setBankAccountId(event.target.value)}>
              <option value="">Select Company Account</option>
              {bankAccounts.map((account) => <option key={account.id} value={account.id}>{account.label}</option>)}
            </select>
          </label>
          <label className="pd-field">Account Number<input readOnly value={selectedBankAccount?.accountNumber ?? ''} placeholder="Auto-filled from selected account"/></label>
          <div className="pd-two-col">
            <label className="pd-field">Paying Bank<input value={payingBank} onChange={(event) => setPayingBank(event.target.value)} /></label>
            <label className="pd-field">Paying Branch<input value={payingBranch} onChange={(event) => setPayingBranch(event.target.value)} /></label>
            <label className="pd-field">Payment Date<input type="date" value={paymentDate} onChange={(event) => setPaymentDate(event.target.value)} /></label>
            <label className="pd-field">Deposit Amount<input type="number" min="0.01" step="0.01" value={amount} onChange={(event) => setAmount(event.target.value)} /></label>
          </div>
          <label className="pd-upload"><Paperclip size={18}/><span>{slip ? slip.name : 'Attach Bank Slip'}</span><input type="file" accept="image/*,.pdf" onChange={(event) => setSlip(event.target.files?.[0] ?? null)}/></label>
          <p className="pd-note">জমার তথ্য Finance যাচাই না করা পর্যন্ত Verified Balance হিসেবে গণ্য হবে না।</p>
          {message && <p className="pd-message" role="alert">{message}</p>}
          <div className="pd-actions"><button type="button" disabled={busy} onClick={submitPaymentEvidence}>{busy ? 'Submitting...' : 'SUBMIT'} <ArrowRight size={16}/></button></div>
        </section>
      )}

      {step === 3 && (
        <section className="pd-order">
          <div className="pd-order-head">
            <div><button className="pd-back" type="button" onClick={() => setStep(2)}><ArrowLeft size={16}/> Back</button><h2>SKU Order Entry</h2>
            {skus.length === 0 && <p className="pd-empty" role="status">The secured SKU and Depot stock services are not connected yet. DO submission is unavailable.</p>}<p>{depotName ? `Depot: ${depotName}` : 'Depot assignment will be confirmed by server'}</p></div>
            {party && <div className="pd-balance compact"><span>Available Balance</span><strong>{money(party.availableBalance)}</strong></div>}
          </div>
          {[...groupedSkus.entries()].map(([category, subCategories]) => (
            <section className="pd-category" key={category}>
              <h3>{category}</h3>
              {[...subCategories.entries()].map(([subCategory, rows]) => (
                <div key={subCategory} className="pd-subcategory">
                  <h4>{subCategory}</h4>
                  {rows.map((sku) => (
                    <article className="pd-sku-row" key={sku.id}>
                      <div className="pd-sku-title">
                        <strong>{sku.name}</strong><small>{sku.code}</small>
                        {sku.partyApprovedUndelivered > 0 && <span className="pd-party-pending"><AlertCircle size={14}/>{sku.partyApprovedUndelivered.toLocaleString('en-BD')} CTN</span>}
                      </div>
                      <div className="pd-stock-line" aria-label={`Stock information for ${sku.name}`}>
                        <span>Depot <b>{sku.depotStock ?? '—'}</b></span>
                        <span>Unapproved <b>{sku.unapprovedDemand ?? '—'}</b></span>
                        <span>Approved UD <b>{sku.depotApprovedUndelivered ?? '—'}</b></span>
                        <span>Available <b>{sku.availableStock ?? '—'}</b></span>
                      </div>
                      <label className="pd-qty">DO Quantity (CTN)
                        <input aria-label={`DO quantity for ${sku.name}`} type="number" min="0" step="0.001" value={quantities[sku.id] ?? ''} onChange={(event) => setQuantity(sku.id, event.target.value)} />
                      </label>
                    </article>
                  ))}
                </div>
              ))}
            </section>
          ))}
          <footer className="pd-order-footer">
            <div><span>Current DO Amount (DP Rate estimate)</span><strong>{money(orderTotal)}</strong></div>
            {message && <p className="pd-message" role="alert">{message}</p>}
            <button type="button" disabled={busy || !onOrderSubmit} onClick={submitOrder}>{busy ? 'Submitting...' : 'SUBMIT DO'} <CheckCircle2 size={16}/></button>
          </footer>
        </section>
      )}
    </main>
  );
}
