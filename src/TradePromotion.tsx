import { useEffect, useMemo, useState } from 'react';
import { Plus, Save } from 'lucide-react';
import { getCentralSkuMaster } from './domain/skuMaster';
import { useDisplayUnit, convertCartons, unitLabel } from './domain/displayUnit';
import { supabase } from './lib/supabase';

type Offer={id:string;skuCode:string;buyQty:number;freeQty:number;startDate:string;endDate:string;scopeSoId:string;active:boolean;createdAt:string};
type Activation={id:string;offerId:string;soId:string;dbCode:string;active:boolean;activatedAt:string;deactivatedAt?:string};
type Lifting={id:string;date:string;soId:string;dbCode:string;skuCode:string;quantity:number;paidQty:number;freeQty:number;regularRate:number;effectiveRate:number;totalValue:number;offerId?:string};
type DBStock={dbCode:string;skuCode:string;openingQty:number;liftingQty:number;transferInQty?:number;transferOutQty?:number;salesOutQty?:number;salesOutValue?:number;salesOutUnvaluedQty?:number;quantity:number;updatedAt:string;source:string;liftingValue?:number;stockValue?:number};
type EntryContext={role:'so'|'distributor';db_code:string;db_name:string;sales_officer_id:string|null;sales_officers:Array<{employee_id:string;name:string}>};
const OFFER_KEY='sms-trade-offers-v1',ACTIVATION_KEY='sms-trade-activations-v1',LIFTING_KEY='sms-db-lifting-entries-v1',DB_STOCK_KEY='sms-db-sku-stock-v1';
const read=<T,>(key:string,fallback:T):T=>{try{const v=JSON.parse(localStorage.getItem(key)||'null');return v===null?fallback:v as T}catch{return fallback}};
const money=(n:number)=>n.toLocaleString('en-US',{minimumFractionDigits:2,maximumFractionDigits:2});
const today=()=>new Date().toLocaleDateString('en-CA');

export default function TradePromotion({role,accountName}:{role:string;accountName:string}){
 const [displayUnit] = useDisplayUnit();
 const displayLabel = unitLabel(displayUnit);
 const showQty = (quantity:number,skuCode:string) => convertCartons(quantity,skus.find(s=>s.code===skuCode),displayUnit);
 const admin=role.toLowerCase().includes('admin');
 const stockEntryRole=['so','distributor'].includes(role.toLowerCase());
 const skus=useMemo(()=>getCentralSkuMaster().filter(s=>s.active),[]);
 const [offers,setOffers]=useState<Offer[]>(()=>read(OFFER_KEY,[]));
 const [activations,setActivations]=useState<Activation[]>(()=>read(ACTIVATION_KEY,[]));
 const [liftings,setLiftings]=useState<Lifting[]>(()=>read(LIFTING_KEY,[]));
 const [stocks,setStocks]=useState<DBStock[]>(()=>read(DB_STOCK_KEY,[]));
 const [tab,setTab]=useState<'Lifting Entry'|'Trade Offer Setup'|'Promotion History'>(admin?'Trade Offer Setup':'Lifting Entry');
 const [soId,setSoId]=useState('');
 const [soName,setSoName]=useState(accountName||'');
 const [dbCode,setDbCode]=useState('');
 const [entryContext,setEntryContext]=useState<EntryContext|null>(null);
 const [contextLoading,setContextLoading]=useState(stockEntryRole);
 const [challanNumber,setChallanNumber]=useState('');
 const [saving,setSaving]=useState(false);
 const [skuFilter,setSkuFilter]=useState('');
 const [qty,setQty]=useState<Record<string,string>>({});
 const [form,setForm]=useState({skuCode:'',buyQty:'12',freeQty:'1',startDate:today(),endDate:'',scopeSoId:''});
 const [message,setMessage]=useState('');
 const saveOffers=(v:Offer[])=>{setOffers(v);localStorage.setItem(OFFER_KEY,JSON.stringify(v))};
 const saveActivations=(v:Activation[])=>{setActivations(v);localStorage.setItem(ACTIVATION_KEY,JSON.stringify(v))};
 const saveLiftings=(v:Lifting[])=>{setLiftings(v);localStorage.setItem(LIFTING_KEY,JSON.stringify(v))};
 useEffect(()=>{
  if(admin||!stockEntryRole){setContextLoading(false);return}
  if(!supabase){setContextLoading(false);setMessage('Central database connection is required for globally unique challan submission.');return}
  let alive=true;
  void (async()=>{
   try{
    const {data,error}=await supabase.rpc('sku_stock_get_entry_context');
    if(!alive)return;
    if(error){setMessage('Unable to load your assigned Distributor Point: '+error.message);return}
    const context=data as EntryContext;
    setEntryContext(context);setDbCode(String(context.db_code||'').toUpperCase());
    if(context.role==='so'){setSoId(context.sales_officer_id||'');setSoName(accountName||'');}
    else {const selected=context.sales_officers?.[0];setSoId(selected?.employee_id||'');setSoName(selected?.name||'');}
   }catch(error){
    if(alive)setMessage(error instanceof Error?error.message:'Unable to load stock entry context.');
   }finally{
    if(alive)setContextLoading(false);
   }
  })();
  return()=>{alive=false};
 },[admin,stockEntryRole,accountName]);
 const skuMap=useMemo(()=>new Map(skus.map(s=>[s.code,s])),[skus]);
 const eligibleOffers=offers.filter(o=>o.active&&o.startDate<=today()&&(!o.endDate||o.endDate>=today())&&(!o.scopeSoId||o.scopeSoId===soId.trim()));
 const activeFor=(code:string)=>{const offer=eligibleOffers.find(o=>o.skuCode===code);if(!offer)return undefined;return activations.find(a=>a.offerId===offer.id&&a.soId===soId.trim()&&a.dbCode===dbCode.trim().toUpperCase()&&a.active)?offer:undefined};
 const createOffer=()=>{
  const sku=skuMap.get(form.skuCode),buy=Number(form.buyQty),free=Number(form.freeQty);
  if(!sku||buy<=0||free<=0||!form.startDate||(form.endDate&&form.endDate<form.startDate)){setMessage('Enter a SKU, valid Buy/Free quantities and valid offer dates.');return}
  const next:Offer={id:crypto.randomUUID(),skuCode:sku.code,buyQty:buy,freeQty:free,startDate:form.startDate,endDate:form.endDate,scopeSoId:form.scopeSoId.trim(),active:true,createdAt:new Date().toISOString()};
  saveOffers([next,...offers]);setMessage('Trade offer published for eligible Sales Officers.');setForm({...form,skuCode:'',scopeSoId:''});
 };
 const toggleOffer=(id:string)=>saveOffers(offers.map(o=>o.id===id?{...o,active:!o.active}:o));
 const activate=(offer:Offer)=>{
  if(!soId.trim()||!dbCode.trim()){setMessage('Enter Sales Officer ID and Distributor Point before activating an offer.');return}
  const found=activations.find(a=>a.offerId===offer.id&&a.soId===soId.trim()&&a.dbCode===dbCode.trim().toUpperCase());
  const next=found?activations.map(a=>a.id===found.id?{...a,active:!a.active,activatedAt:!a.active?new Date().toISOString():a.activatedAt,deactivatedAt:a.active?new Date().toISOString():undefined}:a):[{id:crypto.randomUUID(),offerId:offer.id,soId:soId.trim(),dbCode:dbCode.trim().toUpperCase(),active:true,activatedAt:new Date().toISOString()},...activations];
  saveActivations(next);setMessage(found?.active?'Promotion deactivated. Regular TP Rate will apply.':'Promotion activated for this Distributor Point.');
 };
 const saveLifting=async()=>{
   if(saving)return;
   const so=soId.trim(),db=dbCode.trim().toUpperCase();
   if(!challanNumber.trim()){setMessage('Enter the Challan Number before submitting.');return}
   if(!db||!entryContext||(entryContext.role==='so'&&!so)){setMessage('Your assigned Sales Officer / Distributor Point is not available. Contact Admin.');return}
   if(!supabase){setMessage('Central database connection is required. Local-only challan submission is disabled.');return}
   const {data:precheck,error:precheckError}=await supabase.rpc('sku_stock_check_challan',{p_challan_number:challanNumber.trim()});
   if(precheckError){setMessage(precheckError.message);return}
   const duplicate=precheck as {status?:string;challan_number?:string;submitted_at?:string;submitted_by_name?:string;submitter_role?:string};
   if(duplicate?.status==='duplicate'){
    const submittedAt=duplicate.submitted_at?new Date(duplicate.submitted_at).toLocaleString('en-GB'):'Date unavailable';
    const submittedRole=duplicate.submitter_role==='distributor'?'Distributor':'Sales Officer';
    setMessage('Already Submitted This Challan · '+(duplicate.challan_number||challanNumber.trim())+' · '+submittedAt+' · Submitted by '+(duplicate.submitted_by_name||'Unknown User')+' ('+submittedRole+').');
    return;
   }
   const lines=skus.filter(s=>Number.isFinite(Number(qty[s.code]))&&Number(qty[s.code])>0);
   if(!lines.length){setMessage('Enter at least one Carton/Bag quantity.');return}
   const records:Lifting[]=lines.map(s=>{
    const quantity=Number(qty[s.code]),offer=activeFor(s.code),regularRate=Number(s.tpRate??s.price??s.dpRate??0);
    const freeQty=offer?Math.floor(quantity/(offer.buyQty+offer.freeQty))*offer.freeQty:0;
    const paidQty=quantity-freeQty,totalValue=paidQty*regularRate,effectiveRate=quantity?totalValue/quantity:regularRate;
    return {id:crypto.randomUUID(),date:today(),soId:so,dbCode:db,skuCode:s.code,quantity,paidQty,freeQty,regularRate,effectiveRate,totalValue,offerId:offer?.id};
   });
   setSaving(true);
   try{
    const {data,error}=await supabase.rpc('sku_stock_submit_challan',{
     p_challan_number:challanNumber.trim(),
     p_sales_officer_id:so||null,
     p_items:records.map(r=>({sku_code:r.skuCode,quantity:r.quantity,line_value:r.totalValue})),
     p_note:null
    });
    if(error)throw error;
    const result=data as {status?:string;challan_number?:string;submitted_at?:string;submitted_by_name?:string;submitter_role?:string};
    if(result?.status==='duplicate'){
     const submittedAt=result.submitted_at?new Date(result.submitted_at).toLocaleString('en-GB'):'Date unavailable';
     const submittedBy=result.submitted_by_name||'Unknown User';
     const submittedRole=result.submitter_role==='distributor'?'Distributor':'Sales Officer';
     setMessage('Already Submitted This Challan · '+(result.challan_number||challanNumber.trim())+' · '+submittedAt+' · Submitted by '+submittedBy+' ('+submittedRole+').');
     return;
    }
    if(result?.status!=='submitted')throw new Error('The central database did not confirm this challan submission.');
    saveLiftings([...records,...liftings]);
    const {data:stockDocument,error:stockError}=await supabase.from('sku_stock_documents').select('payload').eq('document_type','db_stock').eq('document_key',db).eq('scope_db_code',db).maybeSingle();
    if(!stockError&&Array.isArray(stockDocument?.payload))setStocks(stockDocument.payload as DBStock[]);
    setQty({});setChallanNumber('');
    setMessage('Successfully! Challan '+(result.challan_number||challanNumber.trim())+' submitted. Central DB stock updated.');
   }catch(error){
    setMessage(error instanceof Error?error.message:'Challan submission failed. No stock was changed.');
   }finally{setSaving(false)}
  };
 const filteredSkus=skus.filter(s=>[s.code,s.name,s.category].join(' ').toLowerCase().includes(skuFilter.toLowerCase()));
 const fmtRate=(s:typeof skus[number])=>Number(s.tpRate??s.price??s.dpRate??0);
 return <main className="secondary-page" style={{padding:10,fontSize:8,color:'#17212b'}}>
  <style>{'.tp-wrap{display:grid;gap:8px}.tp-head{display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap}.tp-tabs{display:flex;gap:4px;flex-wrap:wrap}.tp-tabs button,.tp-btn{font-size:8px;padding:5px 8px;border:1px solid #cbd5e1;border-radius:4px;background:#fff;color:#1e293b}.tp-tabs button.active,.tp-btn.primary{background:#1769aa;color:#fff;border-color:#1769aa}.tp-grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:6px}.tp-field{display:grid;gap:3px;font-size:8px}.tp-field input,.tp-field select{min-width:0;width:100%;box-sizing:border-box;padding:5px;border:1px solid #cbd5e1;border-radius:4px;font-size:8px}.tp-panel{border:1px solid #dbe3ed;border-radius:6px;padding:8px;background:#fff;display:grid;gap:7px}.tp-table{width:100%;border-collapse:collapse;font-size:8px}.tp-table th,.tp-table td{padding:5px 4px;border-bottom:1px solid #e5eaf0;text-align:left;white-space:nowrap}.tp-table th{background:#f1f5f9}.tp-muted{color:#64748b;font-size:7px}.tp-offer{color:#15803d;font-size:7px}.tp-row{display:grid;grid-template-columns:minmax(0,1fr) 70px;align-items:center;gap:6px;padding:6px 2px;border-bottom:1px solid #e5eaf0}.tp-row input{width:100%;box-sizing:border-box;padding:5px;border:1px solid #cbd5e1;border-radius:4px;font-size:8px}.tp-message{padding:6px;background:#eff6ff;border-radius:4px;font-size:8px}.tp-rate{color:#15803d;font-weight:700}@media(max-width:520px){.tp-grid{grid-template-columns:1fr}.tp-table-wrap{overflow-x:auto}}'}</style>
  <div className="tp-wrap">
   <div className="tp-head"><div><b style={{fontSize:12}}>Stock Challan Entry & Trade Promotion</b><div className="tp-muted">One globally unique challan per stock receipt · Central DB synchronization</div></div><div className="tp-tabs">{(admin?['Trade Offer Setup','Lifting Entry','Promotion History']:['Lifting Entry','Promotion History']).map(t=><button key={t} className={tab===t?'active':''} onClick={()=>setTab(t as typeof tab)}>{t}</button>)}</div></div>
   {tab==='Trade Offer Setup'&&admin&&<section className="tp-panel">
    <b>Admin · Trade Offer Setup</b>
    <div className="tp-grid">
     <label className="tp-field">SKU<select value={form.skuCode} onChange={e=>setForm({...form,skuCode:e.target.value})}><option value="">Select SKU</option>{skus.map(s=><option key={s.code} value={s.code}>{s.code} · {s.name}</option>)}</select></label>
     <label className="tp-field">Buy Quantity (Carton/Bag)<input type="number" min="1" value={form.buyQty} onChange={e=>setForm({...form,buyQty:e.target.value})}/></label>
     <label className="tp-field">Free Quantity (Carton/Bag)<input type="number" min="1" value={form.freeQty} onChange={e=>setForm({...form,freeQty:e.target.value})}/></label>
     <label className="tp-field">Applicable SO ID (blank = all eligible SOs)<input value={form.scopeSoId} onChange={e=>setForm({...form,scopeSoId:e.target.value})} placeholder="Employee ID or blank for all"/></label>
     <label className="tp-field">Start Date<input type="date" value={form.startDate} onChange={e=>setForm({...form,startDate:e.target.value})}/></label>
     <label className="tp-field">End Date<input type="date" value={form.endDate} onChange={e=>setForm({...form,endDate:e.target.value})}/></label>
    </div>
    <button className="tp-btn primary" onClick={createOffer}><Plus size={11}/> Publish Offer</button>
    <div className="tp-table-wrap"><table className="tp-table"><thead><tr><th>SKU</th><th>Offer</th><th>Start</th><th>End</th><th>Scope SO</th><th>Status</th><th>Action</th></tr></thead><tbody>{offers.map(o=><tr key={o.id}><td>{o.skuCode} · {skuMap.get(o.skuCode)?.name}</td><td>Buy {o.buyQty} + Free {o.freeQty}</td><td>{o.startDate}</td><td>{o.endDate||'—'}</td><td>{o.scopeSoId||'All'}</td><td>{o.active?'Active':'Inactive'}</td><td><button className="tp-btn" onClick={()=>toggleOffer(o.id)}>{o.active?'Deactivate':'Activate'}</button></td></tr>)}</tbody></table></div>
   </section>}
   {tab==='Lifting Entry'&&<section className="tp-panel">
    <b>{entryContext?.role==='distributor'?'Distributor · Stock Challan Entry':entryContext?.role==='so'?'Sales Officer · Stock Challan Entry':'Promotion / Lifting Tools'}</b>
    {contextLoading&&<div className="tp-muted">Loading your assigned Distributor Point…</div>}
    <div className="tp-grid">
     <label className="tp-field">Challan Number<input value={challanNumber} onChange={e=>setChallanNumber(e.target.value)} placeholder="Enter company challan number" maxLength={100} required disabled={!entryContext||saving}/></label>
     {entryContext?.role==='distributor'?<label className="tp-field">Sales Officer (Optional)<select value={soId} onChange={e=>{setSoId(e.target.value);setSoName(entryContext.sales_officers.find(x=>x.employee_id===e.target.value)?.name||'')}} disabled={saving}><option value="">No SO Selected</option>{entryContext.sales_officers.map(x=><option key={x.employee_id} value={x.employee_id}>{x.employee_id} · {x.name}</option>)}</select></label>:entryContext?.role==='so'?<label className="tp-field">Sales Officer ID<input value={soId} readOnly placeholder="Assigned by Admin"/></label>:<label className="tp-field">Sales Officer ID<input value={soId} onChange={e=>setSoId(e.target.value)} placeholder="Employee ID"/></label>}
     {entryContext?<label className="tp-field">Sales Officer Name<input value={soName} readOnly placeholder="Assigned by Admin"/></label>:<label className="tp-field">Sales Officer Name<input value={soName} onChange={e=>setSoName(e.target.value)} placeholder="Name"/></label>}
     {entryContext?<label className="tp-field">Distributor Point / DB Code<input value={dbCode?dbCode+' · '+entryContext.db_name:''} readOnly placeholder="Assigned by Admin"/></label>:<label className="tp-field">Distributor Point / DB Code<input value={dbCode} onChange={e=>setDbCode(e.target.value.toUpperCase())} placeholder="DB Code"/></label>}
     <label className="tp-field">Search SKU<input value={skuFilter} onChange={e=>setSkuFilter(e.target.value)} placeholder="SKU code or product name"/></label>
    </div>
    <div className="tp-muted">Challan numbers are globally unique across the entire Self Monitoring System. A duplicate challan is blocked by the central database and shows its original submission date and submitter. Only Admin Active offers appear; activate an offer for this DB Point where applicable.</div>
    <div>{filteredSkus.map((s,i)=>{const offer=eligibleOffers.find(o=>o.skuCode===s.code);const activation=offer?activations.find(a=>a.offerId===offer.id&&a.soId===soId.trim()&&a.dbCode===dbCode.trim().toUpperCase()):undefined;const active=Boolean(activation?.active);const quantity=Number(qty[s.code]||0);const free=active&&offer?Math.floor(quantity/(offer.buyQty+offer.freeQty))*offer.freeQty:0;const paid=quantity-free;const regular=fmtRate(s);const effective=quantity?(paid*regular)/quantity:regular;return <div className="tp-row" key={s.code}><div><b>{String(i+1).padStart(2,'0')}. {s.name}</b><div className={offer?'tp-offer':'tp-muted'}>{offer?'Offer '+offer.buyQty+'+'+offer.freeQty+' Free · TP ৳'+money(regular)+' · '+(active?'ACTIVE':'Not activated'):'Regular Rate · TP ৳'+money(regular)}</div>{active&&<div className="tp-rate">Effective Rate ৳{money(effective)} · Free {showQty(free,s.code)} {displayLabel} · Paid {showQty(paid,s.code)} {displayLabel}</div>}</div><div><input aria-label={s.name+' lifting carton quantity'} type="number" min="0" step="1" placeholder="Carton" value={qty[s.code]||''} onChange={e=>setQty(v=>({...v,[s.code]:e.target.value}))}/>{offer&&<button className="tp-btn" style={{marginTop:3,width:'100%'}} onClick={()=>activate(offer)}>{active?'Deactivate':'Activate'}</button>}</div></div>})}</div>
    <div className="tp-head"><b>Total Lifting Value: ৳{money(filteredSkus.reduce((n,s)=>{const q=Number(qty[s.code]||0),o=activeFor(s.code),r=fmtRate(s),free=o?Math.floor(q/(o.buyQty+o.freeQty))*o.freeQty:0;return n+(q-free)*r},0))}</b><button className="tp-btn primary" onClick={()=>void saveLifting()} disabled={saving||contextLoading||!entryContext||!challanNumber.trim()}><Save size={11}/> {saving?'Submitting…':'Submit Challan'}</button></div>
   </section>}
   {message&&<div className="tp-message" role="status" style={{background:message.startsWith('Successfully!')?'#dcfce7':'#fff1f2',color:message.startsWith('Successfully!')?'#166534':'#9f1239',border:'1px solid '+(message.startsWith('Successfully!')?'#86efac':'#fecdd3'),padding:'10px 12px',fontWeight:700,display:'flex',alignItems:'center',gap:8}}>{message.startsWith('Successfully!')&&<span aria-hidden="true" style={{display:'inline-flex',alignItems:'center',justifyContent:'center',width:22,height:22,borderRadius:'50%',background:'#16a34a',color:'#fff',fontSize:15,fontWeight:900}}>✓</span>}{message}</div>}
   {tab==='Promotion History'&&<section className="tp-panel"><b>Promotion & Lifting History</b><div className="tp-table-wrap"><table className="tp-table"><thead><tr><th>Date</th><th>DB Point</th><th>SO ID</th><th>SKU</th><th>Total {displayLabel}</th><th>Paid {displayLabel}</th><th>Free {displayLabel}</th><th>Effective Rate</th><th>Value</th></tr></thead><tbody>{liftings.map(r=><tr key={r.id}><td>{r.date}</td><td>{r.dbCode}</td><td>{r.soId}</td><td>{r.skuCode}</td><td>{showQty(r.quantity,r.skuCode)}</td><td>{showQty(r.paidQty,r.skuCode)}</td><td>{showQty(r.freeQty,r.skuCode)}</td><td>{money(r.effectiveRate)}</td><td>{money(r.totalValue)}</td></tr>)}</tbody></table>{liftings.length===0&&<div className="tp-muted">No lifting records saved on this device.</div>}</div><b>DB Point Lifting Value History</b><div className="tp-table-wrap"><table className="tp-table"><thead><tr><th>DB Point</th><th>SKU</th><th>Stock {displayLabel}</th><th>IMS Sales Value (BDT)</th><th>Lifting Value (Historical BDT)</th></tr></thead><tbody>{stocks.map(r=><tr key={r.dbCode+'-'+r.skuCode}><td>{r.dbCode}</td><td>{r.skuCode}</td><td>{showQty(r.quantity,r.skuCode)}</td><td>{money(Number(r.salesOutValue||0))}</td><td>{money(Number(r.stockValue||0))}</td></tr>)}</tbody></table></div></section>}
  </div>
 </main>
}
