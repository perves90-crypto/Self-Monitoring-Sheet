import { useMemo, useState } from 'react';
import { Boxes, Package, Plus, Search, Download, ArrowDownToLine, ArrowUpFromLine, AlertTriangle, Layers, X, Save } from 'lucide-react';

type SKU = { id:string; code:string; name:string; category:string; unit:string; opening:number; stock:number; reorder:number; price:number; active:boolean };
type Movement = { id:string; date:string; code:string; name:string; type:'Stock In'|'Stock Out'|'Adjustment'; qty:number; balance:number; note:string };
const STORAGE_KEY='sms-sku-stock-v1';
function readData():{skus:SKU[]; movements:Movement[]} {
  try { const v=JSON.parse(localStorage.getItem(STORAGE_KEY)||'{}'); return {skus:Array.isArray(v.skus)?v.skus:[],movements:Array.isArray(v.movements)?v.movements:[]}; } catch { return {skus:[],movements:[]}; }
}
const money=(n:number)=>n.toLocaleString('en-US',{minimumFractionDigits:2,maximumFractionDigits:2});
const number=(n:number)=>n.toLocaleString('en-US',{maximumFractionDigits:2});
function csvDownload(name:string, rows:string[][]){
  const csv=rows.map(r=>r.map(v=>'"'+String(v??'').replace(/"/g,'""')+'"').join(',')).join('\r\n');
  const url=URL.createObjectURL(new Blob(['\ufeff'+csv],{type:'text/csv;charset=utf-8'}));
  const a=document.createElement('a');a.href=url;a.download=name;a.click();URL.revokeObjectURL(url);
}
export default function SKUStock(){
  const [data,setData]=useState(readData);
  const [tab,setTab]=useState<'Products'|'Stock Overview'|'Stock Ledger'>('Products');
  const [query,setQuery]=useState('');
  const [category,setCategory]=useState('All Categories');
  const [showSku,setShowSku]=useState(false);
  const [showMovement,setShowMovement]=useState(false);
  const [form,setForm]=useState({code:'',name:'',category:'',unit:'Carton',opening:'0',reorder:'0',price:'0'});
  const [movement,setMovement]=useState({code:'',type:'Stock In' as Movement['type'],qty:'',note:''});
  const [error,setError]=useState('');
  const save=(next:{skus:SKU[];movements:Movement[]})=>{setData(next);localStorage.setItem(STORAGE_KEY,JSON.stringify(next));};
  const categories=useMemo(()=>Array.from(new Set(data.skus.map(s=>s.category).filter(Boolean))),[data.skus]);
  const filtered=useMemo(()=>data.skus.filter(s=>(category==='All Categories'||s.category===category)&&[s.code,s.name,s.category].join(' ').toLowerCase().includes(query.toLowerCase())),[data.skus,category,query]);
  const totalStock=data.skus.reduce((n,s)=>n+s.stock,0);
  const lowStock=data.skus.filter(s=>s.active&&s.stock<=s.reorder).length;
  const stockValue=data.skus.reduce((n,s)=>n+s.stock*s.price,0);
  const addSku=()=>{
    const code=form.code.trim().toUpperCase();
    if(!code||!form.name.trim()){setError('SKU Code and SKU Name are required.');return;}
    if(data.skus.some(s=>s.code.toLowerCase()===code.toLowerCase())){setError('This SKU Code already exists.');return;}
    const opening=Math.max(0,Number(form.opening)||0);
    const sku:SKU={id:crypto.randomUUID(),code,name:form.name.trim(),category:form.category.trim()||'Uncategorized',unit:form.unit,opening,stock:opening,reorder:Math.max(0,Number(form.reorder)||0),price:Math.max(0,Number(form.price)||0),active:true};
    save({...data,skus:[sku,...data.skus]});
    setForm({code:'',name:'',category:'',unit:'Carton',opening:'0',reorder:'0',price:'0'});setError('');setShowSku(false);
  };
  const addMovement=()=>{
    const sku=data.skus.find(s=>s.code===movement.code);
    const qty=Number(movement.qty);
    if(!sku||!Number.isFinite(qty)||qty<=0){setError('Select a SKU and enter a quantity greater than zero.');return;}
    const nextStock=movement.type==='Stock In'?sku.stock+qty:movement.type==='Stock Out'?sku.stock-qty:qty;
    if(nextStock<0){setError('Insufficient stock. Stock cannot become negative.');return;}
    const entry:Movement={id:crypto.randomUUID(),date:new Date().toISOString(),code:sku.code,name:sku.name,type:movement.type,qty:movement.type==='Adjustment'?qty-sku.stock:qty,balance:nextStock,note:movement.note.trim()};
    save({skus:data.skus.map(s=>s.id===sku.id?{...s,stock:nextStock}:s),movements:[entry,...data.movements]});
    setMovement({code:'',type:'Stock In',qty:'',note:''});setError('');setShowMovement(false);
  };
  const exportProducts=()=>csvDownload('sku-stock-master.csv',[['SKU Code','SKU Name','Category','Unit','Opening Stock','Current Stock','Reorder Level','Unit Price','Status'],...filtered.map(s=>[s.code,s.name,s.category,s.unit,String(s.opening),String(s.stock),String(s.reorder),String(s.price),s.active?'Active':'Inactive'])]);
  const exportLedger=()=>csvDownload('stock-ledger.csv',[['Date & Time','SKU Code','SKU Name','Movement','Quantity','Balance','Note'],...data.movements.map(m=>[new Date(m.date).toLocaleString('en-GB'),m.code,m.name,m.type,String(m.qty),String(m.balance),m.note])]);
  return <section className="sku-stock-page">
    <div className="ss-head"><div><div className="ss-eyebrow"><Boxes size={13}/> INVENTORY CONTROL</div><h2>SKU &amp; Stock</h2><p>Manage the verified SKU master, stock balance and movement history.</p></div><div className="ss-head-actions"><button className="ss-btn ss-outline" onClick={tab==='Stock Ledger'?exportLedger:exportProducts}><Download size={12}/> Export Excel</button><button className="ss-btn" onClick={()=>{setError('');tab==='Stock Ledger'?setShowMovement(true):setShowSku(true)}}><Plus size={13}/>{tab==='Stock Ledger'?'Stock Movement':'Add SKU'}</button></div></div>
    <div className="ss-stats">
      <article><span>ACTIVE SKUs</span><strong>{data.skus.filter(s=>s.active).length}</strong><small>Registered product codes</small></article>
      <article><span>TOTAL STOCK (CTN)</span><strong>{number(totalStock)}</strong><small>Across all registered SKUs</small></article>
      <article className={lowStock?'ss-warning':''}><span>LOW STOCK ITEMS</span><strong>{lowStock}</strong><small>At or below reorder level</small></article>
      <article><span>ESTIMATED STOCK VALUE</span><strong>{money(stockValue)}</strong><small>Based on configured unit price</small></article>
    </div>
    <div className="ss-tabs">{(['Products','Stock Overview','Stock Ledger'] as const).map(t=><button key={t} className={tab===t?'active':''} onClick={()=>setTab(t)}>{t}</button>)}</div>
    {tab==='Products'&&<div className="ss-panel"><div className="ss-panel-head"><div><strong>SKU Master</strong><span>Use exact company SKU codes and names. No product names are pre-filled.</span></div><div className="ss-filter"><label><Search size={12}/><input value={query} onChange={e=>setQuery(e.target.value)} placeholder="Search SKU..." /></label><select value={category} onChange={e=>setCategory(e.target.value)}><option>All Categories</option>{categories.map(c=><option key={c}>{c}</option>)}</select></div></div><div className="ss-table-wrap"><table className="ss-table"><thead><tr><th>SKU CODE</th><th>SKU NAME</th><th>CATEGORY</th><th>UNIT</th><th>OPENING</th><th>CURRENT STOCK</th><th>REORDER</th><th>UNIT PRICE</th><th>STATUS</th></tr></thead><tbody>{filtered.map(s=><tr key={s.id}><td><b>{s.code}</b></td><td>{s.name}</td><td>{s.category}</td><td>{s.unit}</td><td>{number(s.opening)}</td><td><b>{number(s.stock)}</b></td><td>{number(s.reorder)}</td><td>{money(s.price)}</td><td><span className={'ss-status '+(s.active?'active':'inactive')}>{s.active?'Active':'Inactive'}</span></td></tr>)}</tbody></table>{filtered.length===0&&<div className="ss-empty"><Package size={25}/><strong>{data.skus.length?'No matching SKU found':'No SKU records yet'}</strong><span>Add your verified company SKU list to begin. Product names and prices are intentionally not guessed.</span><button className="ss-btn" onClick={()=>setShowSku(true)}><Plus size={12}/> Add First SKU</button></div>}</div></div>}
    {tab==='Stock Overview'&&<div className="ss-panel"><div className="ss-panel-head"><div><strong>Stock Overview</strong><span>Current quantity against the configured reorder level.</span></div><button className="ss-btn" onClick={()=>{setError('');setShowMovement(true)}}><Plus size={12}/> Record Movement</button></div><div className="ss-table-wrap"><table className="ss-table"><thead><tr><th>SKU CODE</th><th>SKU NAME</th><th>CURRENT STOCK</th><th>REORDER LEVEL</th><th>STOCK STATUS</th><th>STOCK VALUE</th></tr></thead><tbody>{data.skus.map(s=><tr key={s.id}><td><b>{s.code}</b></td><td>{s.name}</td><td>{number(s.stock)} {s.unit}</td><td>{number(s.reorder)}</td><td>{s.stock<=s.reorder?<span className="ss-status low">Low Stock</span>:<span className="ss-status active">Available</span>}</td><td>{money(s.stock*s.price)}</td></tr>)}</tbody></table>{data.skus.length===0&&<div className="ss-empty"><Layers size={25}/><strong>Stock overview is empty</strong><span>Register SKU records first. Stock will be calculated from opening balance and movements.</span></div>}</div></div>}
    {tab==='Stock Ledger'&&<div className="ss-panel"><div className="ss-panel-head"><div><strong>Stock Movement Ledger</strong><span>Every stock-in, stock-out and adjustment is listed here.</span></div><button className="ss-btn" onClick={()=>{setError('');setShowMovement(true)}}><Plus size={12}/> New Movement</button></div><div className="ss-table-wrap"><table className="ss-table"><thead><tr><th>DATE &amp; TIME</th><th>SKU CODE</th><th>SKU NAME</th><th>MOVEMENT</th><th>QUANTITY</th><th>BALANCE</th><th>NOTE</th></tr></thead><tbody>{data.movements.map(m=><tr key={m.id}><td>{new Date(m.date).toLocaleString('en-GB')}</td><td><b>{m.code}</b></td><td>{m.name}</td><td><span className={'ss-status '+(m.type==='Stock In'?'active':m.type==='Stock Out'?'low':'adjust')}>{m.type}</span></td><td>{m.qty>0?'+':''}{number(m.qty)}</td><td><b>{number(m.balance)}</b></td><td>{m.note||'—'}</td></tr>)}</tbody></table>{data.movements.length===0&&<div className="ss-empty"><ArrowDownToLine size={25}/><strong>No stock movements recorded</strong><span>Stock movement history will appear here after a transaction.</span></div>}</div></div>}
    <p className="ss-demo-note">Local preview only · Records are saved on this browser/device. Shared database sync, role permissions and server-side audit logging are deferred to the final security phase.</p>
    {showSku&&<div className="ss-modal-backdrop" onClick={()=>setShowSku(false)}><div className="ss-modal" onClick={e=>e.stopPropagation()}><div className="ss-modal-head"><div><strong>Add SKU</strong><span>Enter verified company product details</span></div><button onClick={()=>setShowSku(false)}><X size={15}/></button></div><div className="ss-form-grid"><label>SKU Code *<input value={form.code} onChange={e=>setForm({...form,code:e.target.value})} placeholder="e.g. SKU-001"/></label><label>SKU Name *<input value={form.name} onChange={e=>setForm({...form,name:e.target.value})} placeholder="Exact company SKU name"/></label><label>Category<input value={form.category} onChange={e=>setForm({...form,category:e.target.value})} placeholder="Category"/></label><label>Unit<select value={form.unit} onChange={e=>setForm({...form,unit:e.target.value})}><option>Carton</option><option>Piece</option><option>Pack</option></select></label><label>Opening Stock<input type="number" min="0" value={form.opening} onChange={e=>setForm({...form,opening:e.target.value})}/></label><label>Reorder Level<input type="number" min="0" value={form.reorder} onChange={e=>setForm({...form,reorder:e.target.value})}/></label><label>Unit Price<input type="number" min="0" step="0.01" value={form.price} onChange={e=>setForm({...form,price:e.target.value})}/></label></div>{error&&<p className="ss-error">{error}</p>}<div className="ss-modal-actions"><button className="ss-btn ss-outline" onClick={()=>setShowSku(false)}>Cancel</button><button className="ss-btn" onClick={addSku}><Save size={12}/> Save SKU</button></div></div></div>}
    {showMovement&&<div className="ss-modal-backdrop" onClick={()=>setShowMovement(false)}><div className="ss-modal" onClick={e=>e.stopPropagation()}><div className="ss-modal-head"><div><strong>Record Stock Movement</strong><span>Update stock with a traceable ledger entry</span></div><button onClick={()=>setShowMovement(false)}><X size={15}/></button></div>{data.skus.length===0?<div className="ss-empty compact"><strong>No SKU available</strong><span>Add a SKU before recording stock movement.</span></div>:<div className="ss-form-grid"><label>SKU *<select value={movement.code} onChange={e=>setMovement({...movement,code:e.target.value})}><option value="">Select SKU</option>{data.skus.map(s=><option key={s.id} value={s.code}>{s.code} — {s.name}</option>)}</select></label><label>Movement Type<select value={movement.type} onChange={e=>setMovement({...movement,type:e.target.value as Movement['type']})}><option>Stock In</option><option>Stock Out</option><option>Adjustment</option></select></label><label>{movement.type==='Adjustment'?'New Stock Balance':'Quantity'} *<input type="number" min="0.01" step="0.01" value={movement.qty} onChange={e=>setMovement({...movement,qty:e.target.value})}/></label><label>Note<input value={movement.note} onChange={e=>setMovement({...movement,note:e.target.value})} placeholder="Reason / reference"/></label></div>}{error&&<p className="ss-error">{error}</p>}<div className="ss-modal-actions"><button className="ss-btn ss-outline" onClick={()=>setShowMovement(false)}>Cancel</button><button className="ss-btn" disabled={!data.skus.length} onClick={addMovement}><Save size={12}/> Save Movement</button></div></div></div>}
  </section>;
}
