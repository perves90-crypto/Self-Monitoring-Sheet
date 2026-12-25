import { useEffect, useMemo, useState } from 'react';
import type { FormEvent } from 'react';
import { AlertCircle, CheckCircle2, FileText, Loader2, Plus, RefreshCw, ShieldCheck, X } from 'lucide-react';
import { supabase } from './lib/supabase';
import './supply-chain-workflow.css';
import {
  depositProofObjectPath,
  nextSupplyChainRole,
  rollbackSupplyChainRoles,
  validateDepositProofFile
} from './domain/supplyChainWorkflow';

type LocationOption = { location_id: string; location_name: string; location_code: string; location_type: string };
type SkuOption = { id: string; sku_code: string; sku_name: string };
type RecipientOption = { user_id: string; display_name: string; employee_code: string | null; role_key: string };
type Demand = {
  id: string; company_id: string; concern_id: string; demand_number: string;
  workflow_status: string; assigned_role: string; assigned_user_id: string;
  submitted_by: string; current_stage_rank: number; created_at: string; finance_verified_by?: string | null;
  bank_name: string; bank_branch: string; deposit_amount: number; deposit_date: string;
  deposit_reference: string; deposit_proof_path: string | null; remarks: string;
  distributor_location_id: string; depot_location_id: string | null;
};
type DemandLine = { id?: string; sku_id: string; requested_cartons: number; line_remarks: string; sku_name?: string; sku_code?: string };
type EntryFields = {
  distributorId: string; depotId: string; asmId: string; bankName: string;
  bankBranch: string; depositDate: string; depositAmount: string;
  depositReference: string; remarks: string;
};
type ActionMode = 'view' | 'forward' | 'rollback' | 'edit' | null;

const BUCKET = 'supply-chain-deposit-proofs';
const roleLabels: Record<string, string> = {
  primary: 'Primary', distributor: 'Distributor', asm: 'ASM', rsm: 'RSM',
  admin_department: 'Admin Department', order_management: 'Order Management',
  finance: 'Finance', distribution_manager: 'Distribution Manager', depot: 'Depot', system_owner: 'Founder / System Owner'
};
const statusLabels: Record<string, string> = {
  pending_asm: 'Pending ASM', pending_rsm: 'Pending RSM', pending_admin: 'Pending Admin Department',
  pending_order_management: 'Pending Order Management', pending_finance: 'Pending Finance',
  pending_distribution_manager: 'Pending Distribution Manager', delivery_pending: 'Delivery Pending',
  cancelled: 'Cancelled'
};
const emptyLine = (): DemandLine => ({ sku_id: '', requested_cartons: 1, line_remarks: '' });
const bangladeshToday = () => new Date(Date.now() + 6 * 60 * 60 * 1000).toISOString().slice(0, 10);
const newIdempotencyKey = () => globalThis.crypto.randomUUID();

export default function SupplyChainDemandWorkflow({
  mode, role, companyId, concernId, section, isSystemOwner = false, onChanged
}: {
  mode: 'entry' | 'review';
  role: string | null;
  section: string;
  companyId: string | null;
  concernId: string | null;
  isSystemOwner?: boolean;
  onChanged?: () => void;
}) {
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');
  const [userId, setUserId] = useState('');
  const [locations, setLocations] = useState<LocationOption[]>([]);
  const [depots, setDepots] = useState<LocationOption[]>([]);
  const [skus, setSkus] = useState<SkuOption[]>([]);
  const [asmOptions, setAsmOptions] = useState<RecipientOption[]>([]);
  const [rows, setRows] = useState<Demand[]>([]);
  const [reloadKey, setReloadKey] = useState(0);
  const [fields, setFields] = useState<EntryFields>({
    distributorId: '', depotId: '', asmId: '', bankName: '', bankBranch: '',
    depositDate: bangladeshToday(), depositAmount: '', depositReference: '', remarks: ''
  });
  const [lines, setLines] = useState<DemandLine[]>([emptyLine()]);
  const [proofFile, setProofFile] = useState<File | null>(null);
  const [uploadedProofPath, setUploadedProofPath] = useState('');
  const [idempotencyKey, setIdempotencyKey] = useState(newIdempotencyKey);
  const [proofInputKey, setProofInputKey] = useState(0);
  const [selected, setSelected] = useState<Demand | null>(null);
  const [selectedLines, setSelectedLines] = useState<DemandLine[]>([]);
  const [actionMode, setActionMode] = useState<ActionMode>(null);
  const [recipients, setRecipients] = useState<RecipientOption[]>([]);
  const [recipientId, setRecipientId] = useState('');
  const [reason, setReason] = useState('');
  const [editFields, setEditFields] = useState({ bankName: '', bankBranch: '', depositDate: '', depositAmount: '', depositReference: '', remarks: '' });
  const [editLines, setEditLines] = useState<DemandLine[]>([]);
  const [proofUrl, setProofUrl] = useState('');

  const locationById = useMemo(() => new Map(locations.map(item => [item.location_id, item])), [locations]);
  const visibleRows = useMemo(() => {
    if (mode !== 'review') return [];
    if (section === 'My Demand Register') {
      return rows.filter(row => row.submitted_by === userId);
    }
    if (section === 'Finance Approved Demands') {
      return rows.filter(row => row.finance_verified_by === userId);
    }
    const assignedQueues = new Set([
      'Demand Inbox','Demand Review','Returned to My Role','Forwarded Demands','Admin Demand Review',
      'Order Review Queue','Order Validation','Returned Orders','Forwarded to Finance',
      'Bank Deposit Verification','Payment Exceptions','Approved Demand Queue',
      'Demand Routing','Depot Allocation','Delivery Pending','Demand Fulfillment'
    ]);
    if (assignedQueues.has(section)) {
      return rows.filter(row => row.assigned_user_id === userId
        && (section !== 'Delivery Pending' || row.workflow_status === 'delivery_pending'));
    }
    return rows;
  }, [mode, rows, section, userId]);

  useEffect(() => {
    let alive = true;
    if (!supabase) {
      setError('Supabase is not configured.');
      setLoading(false);
      return () => { alive = false; };
    }
    void (async () => {
      try {
        const { data: { user }, error: authError } = await supabase.auth.getUser();
        if (authError || !user) throw authError || new Error('Please sign in again.');
        if (alive) setUserId(user.id);
      } catch (e) {
        if (alive) setError(e instanceof Error ? e.message : 'Could not verify the signed-in user.');
      }
    })();
    return () => { alive = false; };
  }, []);

  useEffect(() => {
    let alive = true;
    if (!supabase || !companyId || !concernId) {
      setLoading(false);
      setError('An unambiguous active Company and Concern membership is required.');
      return () => { alive = false; };
    }
    setLoading(true);
    setError('');
    void (async () => {
      try {
        if (mode === 'entry') {
          const [distributorResult, skuResult] = await Promise.all([
            supabase.rpc('supply_chain_list_demand_entry_locations', {
              p_company_id: companyId, p_concern_id: concernId,
              p_location_type: 'distributor', p_distributor_location_id: null
            }),
            supabase.from('sku_items').select('id,sku_code,sku_name').eq('is_active', true).order('sku_name')
          ]);
          if (distributorResult.error) throw distributorResult.error;
          if (skuResult.error) throw skuResult.error;
          if (alive) {
            setLocations((distributorResult.data || []) as LocationOption[]);
            setDepots([]);
            setSkus((skuResult.data || []) as SkuOption[]);
            setFields(current => ({
              ...current,
              distributorId: (distributorResult.data || []).length === 1 ? distributorResult.data![0].location_id : '',
              depotId: '',
              asmId: ''
            }));
          }
        } else {
          const [demandResult, locationResult, skuResult] = await Promise.all([
            supabase.from('supply_chain_demands')
              .select('id,company_id,concern_id,demand_number,workflow_status,assigned_role,assigned_user_id,submitted_by,current_stage_rank,created_at,bank_name,bank_branch,deposit_amount,deposit_date,deposit_reference,deposit_proof_path,remarks,distributor_location_id,depot_location_id,finance_verified_by')
              .eq('company_id', companyId).eq('concern_id', concernId)
              .order('created_at', { ascending: false }).limit(500),
            supabase.from('supply_chain_locations')
              .select('id,location_name,location_code,location_type,company_id,concern_id')
              .eq('company_id', companyId).eq('concern_id', concernId).eq('is_active', true),
            supabase.from('sku_items').select('id,sku_code,sku_name').eq('is_active', true).order('sku_name')
          ]);
          if (demandResult.error) throw demandResult.error;
          if (locationResult.error) throw locationResult.error;
          if (skuResult.error) throw skuResult.error;
          if (alive) {
            setRows((demandResult.data || []) as Demand[]);
            setLocations((locationResult.data || []).map(item => ({
              location_id: item.id, location_name: item.location_name,
              location_code: item.location_code, location_type: item.location_type
            })));
            setSkus((skuResult.data || []) as SkuOption[]);
          }
        }
      } catch (e) {
        if (alive) setError(e instanceof Error ? e.message : 'Could not load Supply Chain workflow data.');
      } finally {
        if (alive) setLoading(false);
      }
    })();
    return () => { alive = false; };
  }, [mode, companyId, concernId, reloadKey]);

  useEffect(() => {
    let alive = true;
    if (mode !== 'entry' || !supabase || !companyId || !concernId || !fields.distributorId) {
      setAsmOptions([]);
      setDepots([]);
      setLocations(current => current.filter(item => item.location_type !== 'depot'));
      setFields(current => current.asmId || current.depotId ? { ...current, asmId: '', depotId: '' } : current);
      return () => { alive = false; };
    }
    setDepots([]);
    setLocations(current => current.filter(item => item.location_type !== 'depot'));
    setFields(current => ({ ...current, asmId: '', depotId: '' }));
    void Promise.all([
      supabase.rpc('supply_chain_list_initial_asm_recipients', {
        p_company_id: companyId, p_concern_id: concernId,
        p_distributor_location_id: fields.distributorId
      }),
      supabase.rpc('supply_chain_list_demand_entry_locations', {
        p_company_id: companyId, p_concern_id: concernId,
        p_location_type: 'depot', p_distributor_location_id: fields.distributorId
      })
    ]).then(([asmResult, depotResult]) => {
      if (!alive) return;
      if (asmResult.error) { setError(asmResult.error.message); setAsmOptions([]); setDepots([]); setFields(current => ({ ...current, asmId: '', depotId: '' })); return; }
      if (depotResult.error) { setError(depotResult.error.message); setDepots([]); setFields(current => ({ ...current, depotId: '' })); return; }
      const options = (asmResult.data || []) as RecipientOption[];
      const assignedDepots = (depotResult.data || []) as LocationOption[];
      setAsmOptions(options);
      setDepots(assignedDepots);
      setLocations(current => [
        ...current.filter(item => item.location_type !== 'depot'),
        ...assignedDepots
      ]);
      setFields(current => ({
        ...current,
        asmId: options.length === 1 ? options[0].user_id : '',
        depotId: assignedDepots.length === 1 ? assignedDepots[0].location_id : ''
      }));
    });
    return () => { alive = false; };
  }, [mode, companyId, concernId, fields.distributorId, reloadKey]);

  const refresh = () => setReloadKey(value => value + 1);
  const updateField = (key: keyof EntryFields, value: string) => setFields(current => ({ ...current, [key]: value }));
  const updateLine = (index: number, patch: Partial<DemandLine>) => setLines(current => current.map((line, i) => i === index ? { ...line, ...patch } : line));
  const updateEditLine = (index: number, patch: Partial<DemandLine>) => setEditLines(current => current.map((line, i) => i === index ? { ...line, ...patch } : line));

  const discardUnlinkedProof = async () => {
    if (!supabase || !uploadedProofPath) return;
    try { await supabase.storage.from(BUCKET).remove([uploadedProofPath]); } catch { /* orphan cleanup is best-effort */ }
    setUploadedProofPath('');
  };

  const handleDistributorChange = (value: string) => {
    if (value !== fields.distributorId) {
      void discardUnlinkedProof();
      setProofFile(null);
      setProofInputKey(key => key + 1);
      setIdempotencyKey(newIdempotencyKey());
    }
    setFields(current => ({ ...current, distributorId: value, depotId: '', asmId: '' }));
  };

  const submitDemand = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!supabase || !companyId || !concernId || !userId) return;
    setBusy(true); setError(''); setSuccess('');
    try {
      if (!fields.distributorId || !fields.depotId || !fields.asmId) throw new Error('Select Distributor, Depot and initial ASM.');
      if (!fields.bankName.trim() || !fields.bankBranch.trim() || !fields.depositDate || !fields.depositReference.trim() || Number(fields.depositAmount) <= 0) {
        throw new Error('Complete all bank deposit details with a valid amount.');
      }
      if (!lines.length || lines.some(line => !line.sku_id || !Number.isFinite(Number(line.requested_cartons)) || Number(line.requested_cartons) <= 0)) {
        throw new Error('Add at least one valid SKU line with a quantity greater than zero.');
      }
      if (!uploadedProofPath && !proofFile) throw new Error('Upload the bank deposit proof document.');
      if (proofFile) {
        const validation = validateDepositProofFile(proofFile);
        if (validation) throw new Error(validation);
      }

      let proofPath = uploadedProofPath;
      if (!proofPath && proofFile) {
        const extension = proofFile.name.split('.').pop()?.toLowerCase() || '';
        proofPath = depositProofObjectPath(companyId, concernId, fields.distributorId, userId, globalThis.crypto.randomUUID(), extension);
        const { error: uploadError } = await supabase.storage.from(BUCKET).upload(proofPath, proofFile, {
          upsert: false, contentType: proofFile.type, cacheControl: '3600'
        });
        if (uploadError) throw uploadError;
        setUploadedProofPath(proofPath);
      }

      const { data, error: submitError } = await supabase.rpc('supply_chain_demand_submit', {
        p_distributor_location_id: fields.distributorId,
        p_depot_location_id: fields.depotId,
        p_initial_asm_user_id: fields.asmId,
        p_bank_name: fields.bankName.trim(),
        p_bank_branch: fields.bankBranch.trim(),
        p_deposit_date: fields.depositDate,
        p_deposit_amount: Number(fields.depositAmount),
        p_deposit_reference: fields.depositReference.trim(),
        p_deposit_proof_path: proofPath,
        p_remarks: fields.remarks.trim(),
        p_lines: lines.map(line => ({
          sku_id: line.sku_id,
          requested_cartons: Number(line.requested_cartons),
          line_remarks: line.line_remarks || ''
        })),
        p_idempotency_key: idempotencyKey,
        p_company_id: companyId,
        p_concern_id: concernId
      });
      if (submitError) throw submitError;
      setSuccess('Demand submitted successfully. Demand ID: ' + String(data));
      setFields({
        distributorId: locations.filter(item => item.location_type === 'distributor').length === 1
          ? locations.find(item => item.location_type === 'distributor')!.location_id : '',
        depotId: depots.length === 1 ? depots[0].location_id : '',
        asmId: asmOptions.length === 1 ? asmOptions[0].user_id : '', bankName: '', bankBranch: '', depositDate: bangladeshToday(),
        depositAmount: '', depositReference: '', remarks: ''
      });
      setLines([emptyLine()]); setProofFile(null); setUploadedProofPath('');
      setProofInputKey(key => key + 1); setIdempotencyKey(newIdempotencyKey());
      onChanged?.(); refresh();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Demand submission failed.');
    } finally { setBusy(false); }
  };

  const openDemand = async (demand: Demand) => {
    if (!supabase) return;
    setSelected(demand); setActionMode('view'); setError(''); setSuccess(''); setProofUrl('');
    setSelectedLines([]); setEditLines([]);
    const { data, error: lineError } = await supabase
      .from('supply_chain_demand_lines')
      .select('id,sku_id,requested_cartons,line_remarks')
      .eq('demand_id', demand.id);
    if (lineError) { setError(lineError.message); return; }
    const rawLines = (data || []) as DemandLine[];
    const skuIds = [...new Set(rawLines.map(line => line.sku_id))];
    let skuRows: SkuOption[] = [];
    if (skuIds.length) {
      const { data: skuData } = await supabase.from('sku_items').select('id,sku_code,sku_name').in('id', skuIds);
      skuRows = (skuData || []) as SkuOption[];
    }
    const skuMap = new Map(skuRows.map(item => [item.id, item]));
    const enriched = rawLines.map(line => ({
      ...line, sku_name: skuMap.get(line.sku_id)?.sku_name || 'SKU',
      sku_code: skuMap.get(line.sku_id)?.sku_code || ''
    }));
    setSelectedLines(enriched);
    setEditLines(rawLines.map(line => ({ ...line })));
    setEditFields({
      bankName: demand.bank_name, bankBranch: demand.bank_branch,
      depositDate: demand.deposit_date, depositAmount: String(demand.deposit_amount),
      depositReference: demand.deposit_reference, remarks: demand.remarks || ''
    });
  };

  const loadActionRecipients = async (kind: 'forward' | 'rollback') => {
    const client = supabase;
    if (!client || !selected) return;
    setBusy(true); setError(''); setRecipients([]); setRecipientId(''); setReason('');
    try {
      const targetRoles = kind === 'forward'
        ? [nextSupplyChainRole(selected.current_stage_rank)].filter(Boolean) as string[]
        : rollbackSupplyChainRoles(selected.current_stage_rank);
      if (!targetRoles.length) throw new Error(kind === 'forward' ? 'No next approval stage is available.' : 'This is the earliest approval stage; rollback is not available.');
      const results = await Promise.all(targetRoles.map(targetRole => client.rpc('supply_chain_list_demand_recipients', {
        p_demand_id: selected.id, p_target_role: targetRole
      })));
      const failed = results.find(result => result.error);
      if (failed?.error) throw failed.error;
      const options = results.flatMap(result => (result.data || []) as RecipientOption[]);
      if (!options.length) throw new Error('No authorized recipient is assigned for this stage and Distributor scope.');
      setRecipients(options);
      setActionMode(kind);
    } catch (e) { setError(e instanceof Error ? e.message : 'Could not load authorized recipients.'); }
    finally { setBusy(false); }
  };

  const performAction = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!supabase || !selected) return;
    setBusy(true); setError(''); setSuccess('');
    try {
      if (actionMode === 'forward') {
        if (!recipientId || !reason.trim()) throw new Error('Select the next approver and enter a forwarding note.');
        const { error: rpcError } = await supabase.rpc('supply_chain_demand_forward', {
          p_demand_id: selected.id, p_next_assignee_user_id: recipientId, p_reason: reason.trim()
        });
        if (rpcError) throw rpcError;
      } else if (actionMode === 'rollback') {
        if (!recipientId || !reason.trim()) throw new Error('Select an earlier approver and enter a rollback reason.');
        const { error: rpcError } = await supabase.rpc('supply_chain_demand_rollback', {
          p_demand_id: selected.id, p_recipient_user_id: recipientId, p_reason: reason.trim()
        });
        if (rpcError) throw rpcError;
      } else if (actionMode === 'edit') {
        if (!reason.trim()) throw new Error('An edit reason is required.');
        if (!editLines.length || editLines.some(line => !line.sku_id || Number(line.requested_cartons) <= 0)) {
          throw new Error('Every demand line must have a SKU and a quantity greater than zero.');
        }
        const { error: rpcError } = await supabase.rpc('supply_chain_demand_edit', {
          p_demand_id: selected.id,
          p_bank_name: editFields.bankName.trim(),
          p_bank_branch: editFields.bankBranch.trim(),
          p_deposit_date: editFields.depositDate,
          p_deposit_amount: Number(editFields.depositAmount),
          p_deposit_reference: editFields.depositReference.trim(),
          p_deposit_proof_path: selected.deposit_proof_path,
          p_remarks: editFields.remarks.trim(),
          p_lines: editLines.map(line => ({
            sku_id: line.sku_id, requested_cartons: Number(line.requested_cartons),
            line_remarks: line.line_remarks || ''
          })),
          p_reason: reason.trim()
        });
        if (rpcError) throw rpcError;
      }
      setSuccess(actionMode === 'forward' ? 'Demand forwarded.' : actionMode === 'rollback' ? 'Demand returned to the selected earlier approver.' : 'Demand updated. Finance verification has been reset.');
      setSelected(null); setActionMode(null); refresh(); onChanged?.();
    } catch (e) { setError(e instanceof Error ? e.message : 'Workflow action failed.'); }
    finally { setBusy(false); }
  };

  const openProof = async () => {
    if (!supabase || !selected?.deposit_proof_path) return;
    setBusy(true); setError('');
    try {
      const { data, error: signedError } = await supabase.storage.from(BUCKET).createSignedUrl(selected.deposit_proof_path, 120);
      if (signedError) throw signedError;
      setProofUrl(data.signedUrl);
    } catch (e) { setError(e instanceof Error ? e.message : 'Could not create a private proof link.'); }
    finally { setBusy(false); }
  };

  if (!supabase || !companyId || !concernId) {
    return <section className="supply-chain-notice"><AlertCircle size={18}/><div><strong>Tenant context required</strong><p>This account must have exactly one active primary Company–Concern membership selected before Supply Chain data can be loaded or changed.</p></div></section>;
  }

  return <section className="sc-workflow">
    {mode === 'entry' ? <>
      <header className="sc-workflow-title"><div><h3>Distributor Demand Entry</h3><p>Demand, bank deposit and SKU details are submitted together as one audited transaction.</p></div><span className="sc-secure-tag"><ShieldCheck size={13}/> Private & tenant scoped</span></header>
      {error && <div className="sc-message error"><AlertCircle size={15}/>{error}</div>}
      {success && <div className="sc-message success"><CheckCircle2 size={15}/>{success}</div>}
      {loading ? <div className="sc-loading"><Loader2 size={18}/> Loading authorized entry options…</div> : <form className="sc-entry-form" onSubmit={submitDemand}>
        <div className="sc-form-grid">
          <label>Distributor / DB Point<select required value={fields.distributorId} onChange={e => handleDistributorChange(e.target.value)}><option value="">Select Distributor</option>{locations.filter(item => item.location_type === 'distributor').map(item => <option key={item.location_id} value={item.location_id}>{item.location_name} ({item.location_code})</option>)}</select></label>
          <label>Supply Depot<select required value={fields.depotId} disabled={depots.length===1} onChange={e => updateField('depotId',e.target.value)}><option value="">Select Assigned Depot</option>{depots.map(item => <option key={item.location_id} value={item.location_id}>{item.location_name} ({item.location_code})</option>)}</select></label>
          <label>Initial ASM<select required value={fields.asmId} onChange={e => updateField('asmId',e.target.value)}><option value="">Select ASM</option>{asmOptions.map(item => <option key={item.user_id} value={item.user_id}>{item.display_name}{item.employee_code ? ' · '+item.employee_code : ''}</option>)}</select></label>
          <label>Bank Name<input required value={fields.bankName} onChange={e => updateField('bankName',e.target.value)} maxLength={120}/></label>
          <label>Bank Branch<input required value={fields.bankBranch} onChange={e => updateField('bankBranch',e.target.value)} maxLength={120}/></label>
          <label>Deposit Date<input required type="date" value={fields.depositDate} onChange={e => updateField('depositDate',e.target.value)}/></label>
          <label>Deposit Amount (BDT)<input required type="number" min="0.01" step="0.01" value={fields.depositAmount} onChange={e => updateField('depositAmount',e.target.value)}/></label>
          <label>Slip / Transaction Reference<input required value={fields.depositReference} onChange={e => updateField('depositReference',e.target.value)} maxLength={160}/></label>
        </div>
        <div className="sc-lines-editor"><div className="sc-lines-heading"><strong>Demand SKU Lines</strong><button type="button" onClick={() => setLines(current => [...current,emptyLine()])}><Plus size={14}/> Add SKU</button></div>
          {lines.map((line,index) => <div className="sc-line-row" key={index}>
            <select aria-label="SKU" required value={line.sku_id} onChange={e => updateLine(index,{sku_id:e.target.value})}><option value="">Select SKU</option>{skus.map(item => <option key={item.id} value={item.id}>{item.sku_name} · {item.sku_code}</option>)}</select>
            <input aria-label="Requested cartons" type="number" min="0.001" step="0.001" required value={line.requested_cartons} onChange={e => updateLine(index,{requested_cartons:Number(e.target.value)})}/>
            <input aria-label="Line remarks" placeholder="Line note (optional)" value={line.line_remarks} onChange={e => updateLine(index,{line_remarks:e.target.value})}/>
            <button type="button" aria-label="Remove SKU line" disabled={lines.length===1} onClick={() => setLines(current => current.filter((_,i)=>i!==index))}><X size={14}/></button>
          </div>)}
        </div>
        <label className="sc-wide-field">Remarks<textarea rows={2} value={fields.remarks} onChange={e => updateField('remarks',e.target.value)} maxLength={1000}/></label>
        <label className="sc-proof-upload"><span><FileText size={16}/> Bank Deposit Proof <small>PDF, PNG or JPG/JPEG · Maximum 10 MB · Private storage</small></span><input key={proofInputKey} type="file" accept=".pdf,.png,.jpg,.jpeg,application/pdf,image/png,image/jpeg" required={!uploadedProofPath} onChange={e => {
          const file=e.target.files?.[0]||null;
          if(file){const validation=validateDepositProofFile(file);if(validation){setError(validation);setProofFile(null);return;}void discardUnlinkedProof();setProofFile(file);setError('');}
        }}/>{proofFile && <small>Selected: {proofFile.name}</small>}{uploadedProofPath && <small>Proof uploaded securely and ready to submit.</small>}</label>
        <footer className="sc-form-footer"><span>Demand Number will be generated by the database. Duplicate retries use the same submission key.</span><button type="submit" disabled={busy || !fields.distributorId || !fields.depotId || !fields.asmId}>{busy ? <><Loader2 size={15}/> Submitting…</> : 'Submit Demand'}</button></footer>
      </form>}
    </> : <>
      <header className="sc-workflow-title"><div><h3>{section || 'Demand Inbox & Tracking'}</h3><p>Only demands returned by the active tenant and server-side role/scope policies are shown.</p></div><button type="button" className="sc-refresh" onClick={refresh} disabled={loading}><RefreshCw size={14}/> Refresh</button></header>
      {error && <div className="sc-message error"><AlertCircle size={15}/>{error}</div>}
      {success && <div className="sc-message success"><CheckCircle2 size={15}/>{success}</div>}
      {loading ? <div className="sc-loading"><Loader2 size={18}/> Loading authorized demands…</div> : visibleRows.length===0 ? <div className="sc-empty">No demand records are available in this authorized view.</div> : <div className="sc-table-wrap"><table className="sc-table"><thead><tr><th>Demand No.</th><th>Distributor</th><th>Depot</th><th>Deposit</th><th>Submitted</th><th>Status</th><th>Action</th></tr></thead><tbody>{visibleRows.map(row => <tr key={row.id}>
        <td><strong>{row.demand_number}</strong></td>
        <td>{locationById.get(row.distributor_location_id)?.location_name || '—'}</td>
        <td>{row.depot_location_id ? locationById.get(row.depot_location_id)?.location_name || '—' : 'Not allocated'}</td>
        <td>৳ {Number(row.deposit_amount).toLocaleString('en-BD',{maximumFractionDigits:2})}</td>
        <td>{new Date(row.created_at).toLocaleDateString('en-GB')}</td>
        <td><span className={'supply-chain-status status-'+row.workflow_status}>{statusLabels[row.workflow_status] || row.workflow_status}</span></td>
        <td><button type="button" className="sc-open-button" onClick={() => void openDemand(row)}>Open</button></td>
      </tr>)}</tbody></table></div>}
    </>}

    {selected && <div className="sc-modal-backdrop" role="presentation" onMouseDown={e => {if(e.target===e.currentTarget){setSelected(null);setActionMode(null);}}}>
      <section className="sc-modal" role="dialog" aria-modal="true" aria-labelledby="sc-demand-title">
        <header><div><small>SUPPLY CHAIN DEMAND</small><h3 id="sc-demand-title">{selected.demand_number}</h3></div><button type="button" aria-label="Close" onClick={() => {setSelected(null);setActionMode(null);}}><X size={18}/></button></header>
        <div className="sc-demand-meta"><span>{statusLabels[selected.workflow_status] || selected.workflow_status}</span><span>Assigned: {roleLabels[selected.assigned_role] || selected.assigned_role}</span><span>BDT {Number(selected.deposit_amount).toLocaleString('en-BD',{maximumFractionDigits:2})}</span></div>
        <div className="sc-detail-grid"><div><small>Distributor</small><strong>{locationById.get(selected.distributor_location_id)?.location_name || '—'}</strong></div><div><small>Depot</small><strong>{selected.depot_location_id ? locationById.get(selected.depot_location_id)?.location_name || '—' : 'Not allocated'}</strong></div><div><small>Bank</small><strong>{selected.bank_name} · {selected.bank_branch}</strong></div><div><small>Deposit date / reference</small><strong>{selected.deposit_date} · {selected.deposit_reference}</strong></div></div>
        <div className="sc-detail-lines"><strong>Requested SKU Lines</strong>{selectedLines.map(line=><div key={line.id||line.sku_id}><span>{line.sku_name} {line.sku_code ? '· '+line.sku_code : ''}</span><b>{Number(line.requested_cartons).toLocaleString('en-BD')} cartons</b></div>)}</div>
        {selected.remarks && <p className="sc-detail-remarks">{selected.remarks}</p>}
        <div className="sc-proof-view"><button type="button" onClick={() => void openProof()} disabled={!selected.deposit_proof_path || busy}><FileText size={14}/> View private deposit proof</button>{proofUrl && <a href={proofUrl} target="_blank" rel="noreferrer">Open proof document</a>}</div>
        {error && <div className="sc-message error"><AlertCircle size={14}/>{error}</div>}
        {actionMode==='view' && <footer className="sc-action-buttons">
          {(isSystemOwner || (selected.assigned_user_id===userId && selected.assigned_role===role)) && !['delivery_pending','cancelled'].includes(selected.workflow_status) && <>
            <button type="button" onClick={() => {setActionMode('edit');setReason('');}}>Edit Demand</button>
            <button type="button" onClick={() => void loadActionRecipients('forward')} disabled={busy}>Forward</button>
            {selected.current_stage_rank>1 && <button type="button" className="danger" onClick={() => void loadActionRecipients('rollback')} disabled={busy}>Rollback</button>}
          </>}
        </footer>}
        {(actionMode==='forward'||actionMode==='rollback') && <form className="sc-action-form" onSubmit={performAction}>
          <label>{actionMode==='forward'?'Next Approver':'Return To'}<select required value={recipientId} onChange={e=>setRecipientId(e.target.value)}><option value="">Select authorized recipient</option>{recipients.map(item=><option key={item.user_id} value={item.user_id}>{item.display_name}{item.employee_code?' · '+item.employee_code:''} — {roleLabels[item.role_key]||item.role_key}</option>)}</select></label>
          <label>{actionMode==='forward'?'Forward Note':'Rollback Reason'}<textarea required rows={2} value={reason} onChange={e=>setReason(e.target.value)} maxLength={1000}/></label>
          <div><button type="button" onClick={()=>setActionMode('view')}>Cancel</button><button type="submit" disabled={busy||!recipientId||!reason.trim()}>{busy?'Saving…':actionMode==='forward'?'Confirm Forward':'Confirm Rollback'}</button></div>
        </form>}
        {actionMode==='edit' && <form className="sc-action-form" onSubmit={performAction}>
          <div className="sc-form-grid">
            <label>Bank Name<input required value={editFields.bankName} onChange={e=>setEditFields(v=>({...v,bankName:e.target.value}))}/></label>
            <label>Bank Branch<input required value={editFields.bankBranch} onChange={e=>setEditFields(v=>({...v,bankBranch:e.target.value}))}/></label>
            <label>Deposit Date<input required type="date" value={editFields.depositDate} onChange={e=>setEditFields(v=>({...v,depositDate:e.target.value}))}/></label>
            <label>Deposit Amount<input required type="number" min="0.01" step="0.01" value={editFields.depositAmount} onChange={e=>setEditFields(v=>({...v,depositAmount:e.target.value}))}/></label>
            <label>Deposit Reference<input required value={editFields.depositReference} onChange={e=>setEditFields(v=>({...v,depositReference:e.target.value}))}/></label>
            <label>Remarks<input value={editFields.remarks} onChange={e=>setEditFields(v=>({...v,remarks:e.target.value}))}/></label>
          </div>
          <div className="sc-lines-editor"><div className="sc-lines-heading"><strong>Edit Demand Lines</strong><button type="button" onClick={()=>setEditLines(v=>[...v,emptyLine()])}><Plus size={13}/> Add SKU</button></div>
            {editLines.map((line,index)=><div className="sc-line-row" key={index}><select required value={line.sku_id} onChange={e=>updateEditLine(index,{sku_id:e.target.value})}><option value="">Select SKU</option>{skus.map(item=><option key={item.id} value={item.id}>{item.sku_name} · {item.sku_code}</option>)}</select><input type="number" min="0.001" step="0.001" required value={line.requested_cartons} onChange={e=>updateEditLine(index,{requested_cartons:Number(e.target.value)})}/><input placeholder="Line note" value={line.line_remarks} onChange={e=>updateEditLine(index,{line_remarks:e.target.value})}/><button type="button" disabled={editLines.length===1} onClick={()=>setEditLines(v=>v.filter((_,i)=>i!==index))}><X size={13}/></button></div>)}
          </div>
          <label>Edit Reason<textarea required rows={2} value={reason} onChange={e=>setReason(e.target.value)} maxLength={1000}/></label>
          <p className="sc-edit-warning">Every edit is audited and Finance verification is reset. Existing proof remains private and unchanged.</p>
          <div><button type="button" onClick={()=>setActionMode('view')}>Cancel</button><button type="submit" disabled={busy}>{busy?'Saving…':'Save Audited Changes'}</button></div>
        </form>}
      </section>
    </div>}
  </section>;
}
