import { useMemo, useState } from 'react';
import { Boxes, Package, Plus, Search, Download, ArrowDownToLine, Layers, X, Save, FileSpreadsheet, UploadCloud, CheckCircle2, AlertCircle } from 'lucide-react';
import * as XLSX from 'xlsx';

type SKU = { id:string; code:string; name:string; category:string; unit:string; opening:number; stock:number; reorder:number; price:number; active:boolean };
type Movement = { id:string; date:string; code:string; name:string; type:'Stock In'|'Stock Out'|'Adjustment'; qty:number; balance:number; note:string };
type DBStock = { dbCode:string; skuCode:string; openingQty:number; liftingQty:number; quantity:number; updatedAt:string; source:string };
type ImportRow = { dbCode:string; skuCode:string; quantity:number; movementType:'Opening Stock'|'Existing Opening'; valid:boolean; issue:string };
const STORAGE_KEY='sms-sku-stock-v1';
const DB_STOCK_KEY='sms-db-sku-stock-v1';
const IMPORT_HISTORY_KEY='sms-db-stock-import-history-v1';
const OPENING_LOCK_KEY='sms-db-opening-stock-locked-v1';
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
  const [tab,setTab]=useState<'Products'|'Stock Overview'|'Stock Ledger'|'DB Stock Import'>('Products');
  const [query,setQuery]=useState('');
  const [category,setCategory]=useState('All Categories');
  const [showSku,setShowSku]=useState(false);
  const [showMovement,setShowMovement]=useState(false);
  const [form,setForm]=useState({code:'',name:'',category:'',unit:'Carton',opening:'0',reorder:'0',price:'0'});
  const [movement,setMovement]=useState({code:'',type:'Stock In' as Movement['type'],qty:'',note:''});
  const [error,setError]=useState('');
  const [dbStocks,setDbStocks]=useState<DBStock[]>(()=>{try{return JSON.parse(localStorage.getItem(DB_STOCK_KEY)||'[]')}catch{return []}});
  const [importRows,setImportRows]=useState<ImportRow[]>([]);
  const [importFile,setImportFile]=useState('');
  const [importError,setImportError]=useState('');
  const [importDone,setImportDone]=useState(false);
  const [importBusy,setImportBusy]=useState(false);
  const [replaceExisting,setReplaceExisting]=useState(false);
  const [showLifting,setShowLifting]=useState(false);
  const [liftingForm,setLiftingForm]=useState({dbCode:'',skuCode:'',quantity:'',note:''});
  const [importHistory,setImportHistory]=useState<{id:string;file:string;date:string;rows:number;dbs:number;openingRows:number;liftingRows:number}[]>(()=>{try{return JSON.parse(localStorage.getItem(IMPORT_HISTORY_KEY)||'[]')}catch{return []}});
  const [openingLocked,setOpeningLocked]=useState<string[]>(()=>{try{const saved=JSON.parse(localStorage.getItem(OPENING_LOCK_KEY)||'null');if(Array.isArray(saved))return saved;const old=JSON.parse(localStorage.getItem(DB_STOCK_KEY)||'[]');return Array.from(new Set((Array.isArray(old)?old:[]).map((x:DBStock)=>x.dbCode)));}catch{return []}});
  const save=(next:{skus:SKU[];movements:Movement[]})=>{setData(next);localStorage.setItem(STORAGE_KEY,JSON.stringify(next));};
  const parseStockFile=async(file:File)=>{
    setImportBusy(true);setImportError('');setImportDone(false);setImportRows([]);setImportFile(file.name);
    try{
      const bytes=await file.arrayBuffer();
      const workbook=XLSX.read(bytes,{type:'array'});
      const sheet=workbook.Sheets[workbook.SheetNames[0]];
      if(!sheet)throw new Error('The workbook does not contain a worksheet.');
      const raw=XLSX.utils.sheet_to_json<Record<string,unknown>>(sheet,{defval:''});
      if(!raw.length)throw new Error('No data rows found in the first worksheet.');
      const normalize=(v:unknown)=>String(v??'').trim().toLowerCase().replace(/[^a-z0-9]/g,'');
      const keys=Object.keys(raw[0]);
      const find=(aliases:string[])=>keys.find(k=>aliases.includes(normalize(k)));
      const dbKey=find(['dbcode','dbid','distributorcode','distributorid','dbpointcode']);
      const skuKey=find(['skucode','productcode','itemcode','sku']);
      const qtyKey=find(['openingstockqty','openingstockquantity','openingstock','stockqty','stockquantity','quantity','stock','qty','carton','cartons']);
      if(!dbKey||!skuKey||!qtyKey)throw new Error('Required columns not found. Use headers: DB Code, SKU Code, Stock Qty.');
      const seen=new Set<string>();
      const rows:ImportRow[]=raw.map((r,i)=>{
        const dbCode=String(r[dbKey]??'').trim().toUpperCase();
        const skuCode=String(r[skuKey]??'').trim().toUpperCase();
        const quantity=Number(String(r[qtyKey]??'').replace(/,/g,''));
        const key=dbCode+'|'+skuCode;
        let issue='';
        if(!dbCode)issue='Missing DB Code';
        else if(!skuCode)issue='Missing SKU Code';
        else if(!Number.isFinite(quantity)||quantity<0)issue='Invalid stock quantity';
        else if(!data.skus.some(x=>x.code.toUpperCase()===skuCode))issue='SKU Code not found in SKU Master';
        else if(seen.has(key))issue='Duplicate DB Code + SKU Code row';
        seen.add(key);
        return {dbCode,skuCode,quantity,movementType:openingLocked.includes(dbCode)?'Existing Opening':'Opening Stock',valid:!issue,issue:issue||'Ready'};
      });
      setImportRows(rows);
      if(!rows.some(x=>x.valid))setImportError('No valid rows available. Fix the file and upload again.');
    }catch(e){setImportError(e instanceof Error?e.message:'Unable to read this Excel file.');}
    finally{setImportBusy(false);}
  };
  const applyStockImport=()=>{
    if(importRows.some(r=>!r.valid)){setImportError('Import blocked: fix every invalid row before posting stock.');return;}
    if(!importRows.length){setImportError('Upload a valid Excel file first.');return;}
    const existingDbCodes=Array.from(new Set(importRows.filter(r=>r.movementType==='Existing Opening').map(r=>r.dbCode)));
    if(existingDbCodes.length&&!replaceExisting){setImportError('This file contains DB Parties that already have Opening Stock. Select Replace Existing Opening Stock to correct or replace those balances.');return;}
    const now=new Date().toISOString();const next=[...dbStocks];
    existingDbCodes.forEach(dbCode=>next.forEach((x,i)=>{if(x.dbCode===dbCode)next[i]={...x,openingQty:0,quantity:Number(x.liftingQty??0),updatedAt:now};}));
    importRows.forEach(r=>{const i=next.findIndex(x=>x.dbCode===r.dbCode&&x.skuCode===r.skuCode);const previous=i>=0?next[i]:{dbCode:r.dbCode,skuCode:r.skuCode,openingQty:0,liftingQty:0,quantity:0,updatedAt:now,source:importFile};const oldOpening=Number(previous.openingQty??previous.quantity??0);const liftingQty=Number(previous.liftingQty??0);const openingQty=r.movementType==='Opening Stock'?oldOpening+r.quantity:(replaceExisting&&existingDbCodes.includes(r.dbCode)?r.quantity:oldOpening);const record={...previous,openingQty,liftingQty,quantity:openingQty+liftingQty,updatedAt:now,source:importFile};if(i>=0)next[i]=record;else next.push(record);});
    const locks=Array.from(new Set([...openingLocked,...importRows.map(r=>r.dbCode)]));
    const history=[{id:crypto.randomUUID(),file:importFile,date:now,rows:importRows.length,dbs:new Set(importRows.map(r=>r.dbCode)).size,openingRows:importRows.filter(r=>r.movementType==='Opening Stock').length,liftingRows:0},...importHistory];
    setDbStocks(next);localStorage.setItem(DB_STOCK_KEY,JSON.stringify(next));setOpeningLocked(locks);localStorage.setItem(OPENING_LOCK_KEY,JSON.stringify(locks));setImportHistory(history);localStorage.setItem(IMPORT_HISTORY_KEY,JSON.stringify(history));setImportDone(true);setImportError('');setReplaceExisting(false);
  };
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
    <div className="ss-tabs">{(['Products','Stock Overview','Stock Ledger','DB Stock Import'] as const).map(t=><button key={t} className={tab===t?'active':''} onClick={()=>setTab(t)}>{t}</button>)}</div>
    {tab==='Products'&&<div className="ss-panel"><div className="ss-panel-head"><div><strong>SKU Master</strong><span>Use exact company SKU codes and names. No product names are pre-filled.</span></div><div className="ss-filter"><label><Search size={12}/><input value={query} onChange={e=>setQuery(e.target.value)} placeholder="Search SKU..." /></label><select value={category} onChange={e=>setCategory(e.target.value)}><option>All Categories</option>{categories.map(c=><option key={c}>{c}</option>)}</select></div></div><div className="ss-table-wrap"><table className="ss-table"><thead><tr><th>SKU CODE</th><th>SKU NAME</th><th>CATEGORY</th><th>UNIT</th><th>OPENING</th><th>CURRENT STOCK</th><th>REORDER</th><th>UNIT PRICE</th><th>STATUS</th></tr></thead><tbody>{filtered.map(s=><tr key={s.id}><td><b>{s.code}</b></td><td>{s.name}</td><td>{s.category}</td><td>{s.unit}</td><td>{number(s.opening)}</td><td><b>{number(s.stock)}</b></td><td>{number(s.reorder)}</td><td>{money(s.price)}</td><td><span className={'ss-status '+(s.active?'active':'inactive')}>{s.active?'Active':'Inactive'}</span></td></tr>)}</tbody></table>{filtered.length===0&&<div className="ss-empty"><Package size={25}/><strong>{data.skus.length?'No matching SKU found':'No SKU records yet'}</strong><span>Add your verified company SKU list to begin. Product names and prices are intentionally not guessed.</span><button className="ss-btn" onClick={()=>setShowSku(true)}><Plus size={12}/> Add First SKU</button></div>}</div></div>}
    {tab==='Stock Overview'&&<div className="ss-panel"><div className="ss-panel-head"><div><strong>Stock Overview</strong><span>Current quantity against the configured reorder level.</span></div><button className="ss-btn" onClick={()=>{setError('');setShowMovement(true)}}><Plus size={12}/> Record Movement</button></div><div className="ss-table-wrap"><table className="ss-table"><thead><tr><th>SKU CODE</th><th>SKU NAME</th><th>CURRENT STOCK</th><th>REORDER LEVEL</th><th>STOCK STATUS</th><th>STOCK VALUE</th></tr></thead><tbody>{data.skus.map(s=><tr key={s.id}><td><b>{s.code}</b></td><td>{s.name}</td><td>{number(s.stock)} {s.unit}</td><td>{number(s.reorder)}</td><td>{s.stock<=s.reorder?<span className="ss-status low">Low Stock</span>:<span className="ss-status active">Available</span>}</td><td>{money(s.stock*s.price)}</td></tr>)}</tbody></table>{data.skus.length===0&&<div className="ss-empty"><Layers size={25}/><strong>Stock overview is empty</strong><span>Register SKU records first. Stock will be calculated from opening balance and movements.</span></div>}</div></div>}
    {tab==='DB Stock Import'&&<div className="ss-panel"><div className="ss-panel-head"><div><strong>DB-wise SKU Stock Excel Import</strong><span>Upload one workbook containing multiple DB Codes and SKU Codes. Opening Stock is recorded once per DB Party. Existing Opening Stock can be explicitly replaced; Lifting is entered separately in the app and is never imported from Excel.</span></div><a className="ss-btn ss-outline" href={'data:text/csv;charset=utf-8,'+encodeURIComponent('DB Code,SKU Code,Opening Stock Qty\\nDB-001,SKU-001,120\\nDB-002,SKU-001,85')} download="db-stock-import-template.csv"><FileSpreadsheet size={12}/> Download Template</a></div><div className="db-import-content"><label className="db-upload"><UploadCloud size={22}/><strong>{importBusy?'Reading workbook…':'Select Stock Excel File'}</strong><span>Supported: .xlsx, .xls, .csv · First worksheet · Required columns: DB Code, SKU Code, Opening Stock Qty</span><input type="file" accept=".xlsx,.xls,.csv" disabled={importBusy} onChange={e=>{const file=e.target.files?.[0];if(file)void parseStockFile(file);e.currentTarget.value='';}}/></label>{importError&&<div className="db-import-alert"><AlertCircle size={13}/>{importError}</div>}{importDone&&<div className="db-import-success"><CheckCircle2 size={13}/>Opening Stock saved for {new Set(importRows.map(r=>r.dbCode)).size} DB Parties. Existing Opening Stock was replaced only where you selected the replace option; accumulated Lifting was preserved.</div>}{importRows.length>0&&<><div className="db-import-summary"><strong>{importFile}</strong><span>{importRows.length} rows · {new Set(importRows.map(r=>r.dbCode)).size} DB Points · {importRows.filter(r=>r.valid).length} valid · {importRows.filter(r=>!r.valid).length} errors</span></div><div className="ss-table-wrap"><table className="ss-table"><thead><tr><th>DB CODE</th><th>SKU CODE</th><th>QUANTITY</th><th>ENTRY TYPE</th><th>VALIDATION</th></tr></thead><tbody>{importRows.map((r,i)=><tr key={i}><td><b>{r.dbCode||'—'}</b></td><td>{r.skuCode||'—'}</td><td>{number(r.quantity)}</td><td><span className={'ss-status '+(r.movementType==='Opening Stock'?'adjust':'active')}>{r.movementType}</span></td><td><span className={'ss-status '+(r.valid?'active':'low')}>{r.issue}</span></td></tr>)}</tbody></table></div><div className="db-import-actions"><label className="db-replace-toggle"><input type="checkbox" checked={replaceExisting} onChange={e=>setReplaceExisting(e.target.checked)}/> Replace existing Opening Stock for DB Parties already initialized in this file</label><button className="ss-btn ss-outline" onClick={()=>{setImportRows([]);setImportFile('');setImportDone(false);setImportError('');setReplaceExisting(false);}}>Clear Preview</button><button className="ss-btn" disabled={importBusy||importRows.some(r=>!r.valid)||importDone} onClick={applyStockImport}><CheckCircle2 size={12}/> {replaceExisting?'Apply Opening Stock Update':'Add New Opening Stock'}</button></div></>}</div><div className="ss-table-wrap"><div className="db-import-summary"><strong>DB-wise Stock Balance</strong><span>{dbStocks.length} DB-SKU balances · {openingLocked.length} DB Parties with Opening Stock recorded</span><button className="ss-btn" onClick={()=>setShowLifting(true)}><Plus size={12}/> Record Lifting</button></div><table className="ss-table"><thead><tr><th>DB CODE</th><th>SKU CODE</th><th>SKU NAME</th><th>OPENING STOCK</th><th>LIFTING</th><th>CURRENT BALANCE</th><th>LAST UPDATED</th></tr></thead><tbody>{dbStocks.map((r,i)=><tr key={r.dbCode+'-'+r.skuCode}><td><b>{r.dbCode}</b></td><td>{r.skuCode}</td><td>{data.skus.find(s=>s.code===r.skuCode)?.name||'Unknown SKU'}</td><td>{number(r.openingQty??r.quantity)}</td><td>{number(r.liftingQty??0)}</td><td><b>{number(r.quantity)}</b></td><td>{new Date(r.updatedAt).toLocaleString('en-GB')}</td></tr>)}</tbody></table>{dbStocks.length===0&&<div className="ss-empty"><Package size={22}/><strong>No DB stock imported</strong><span>Upload an Excel file to create DB-wise SKU balances.</span></div>}</div>{importHistory.length>0&&<div className="db-import-history"><strong>Recent Import History</strong>{importHistory.slice(0,5).map(h=><div key={h.id}><span>{h.file}</span><small>{new Date(h.date).toLocaleString('en-GB')} · {h.rows} rows · {h.dbs} DBs</small></div>)}</div>}</div>}
    {tab==='Stock Ledger'&&<div className="ss-panel"><div className="ss-panel-head"><div><strong>Stock Movement Ledger</strong><span>Every stock-in, stock-out and adjustment is listed here.</span></div><button className="ss-btn" onClick={()=>{setError('');setShowMovement(true)}}><Plus size={12}/> New Movement</button></div><div className="ss-table-wrap"><table className="ss-table"><thead><tr><th>DATE &amp; TIME</th><th>SKU CODE</th><th>SKU NAME</th><th>MOVEMENT</th><th>QUANTITY</th><th>BALANCE</th><th>NOTE</th></tr></thead><tbody>{data.movements.map(m=><tr key={m.id}><td>{new Date(m.date).toLocaleString('en-GB')}</td><td><b>{m.code}</b></td><td>{m.name}</td><td><span className={'ss-status '+(m.type==='Stock In'?'active':m.type==='Stock Out'?'low':'adjust')}>{m.type}</span></td><td>{m.qty>0?'+':''}{number(m.qty)}</td><td><b>{number(m.balance)}</b></td><td>{m.note||'—'}</td></tr>)}</tbody></table>{data.movements.length===0&&<div className="ss-empty"><ArrowDownToLine size={25}/><strong>No stock movements recorded</strong><span>Stock movement history will appear here after a transaction.</span></div>}</div></div>}
    <p className="ss-demo-note">Local preview only · Records are saved on this browser/device. Shared database sync, role permissions and server-side audit logging are deferred to the final security phase.</p>
    {showLifting&&<div className="ss-modal-backdrop" onClick={()=>setShowLifting(false)}><div className="ss-modal" onClick={e=>e.stopPropagation()}><div className="ss-modal-head"><div><strong>Record DB Lifting</strong><span>Lifting is entered manually in the app. Excel import is not used.</span></div><button onClick={()=>setShowLifting(false)}><X size={15}/></button></div><div className="ss-form-grid"><label>DB Code *<input value={liftingForm.dbCode} onChange={e=>setLiftingForm({...liftingForm,dbCode:e.target.value.trim().toUpperCase()})} placeholder="Distributor / DB Code"/></label><label>SKU *<select value={liftingForm.skuCode} onChange={e=>setLiftingForm({...liftingForm,skuCode:e.target.value})}><option value="">Select SKU</option>{data.skus.map(x=><option key={x.id} value={x.code}>{x.code} — {x.name}</option>)}</select></label><label>Lifting Quantity (Carton) *<input type="number" min="0.01" step="0.01" value={liftingForm.quantity} onChange={e=>setLiftingForm({...liftingForm,quantity:e.target.value})}/></label><label>Reference / Note<input value={liftingForm.note} onChange={e=>setLiftingForm({...liftingForm,note:e.target.value})} placeholder="Optional reference"/></label></div><div className="ss-modal-actions"><button className="ss-btn ss-outline" onClick={()=>setShowLifting(false)}>Cancel</button><button className="ss-btn" onClick={()=>{const q=Number(liftingForm.quantity);const db=liftingForm.dbCode.trim().toUpperCase();const sku=data.skus.find(x=>x.code===liftingForm.skuCode);if(!db||!sku||!Number.isFinite(q)||q<=0){setImportError('Enter a DB Code, SKU and quantity greater than zero.');return;}const now=new Date().toISOString();const next=[...dbStocks];const i=next.findIndex(x=>x.dbCode===db&&x.skuCode===sku.code);const prev=i>=0?next[i]:{dbCode:db,skuCode:sku.code,openingQty:0,liftingQty:0,quantity:0,updatedAt:now,source:'Manual Lifting'};const openingQty=Number(prev.openingQty??prev.quantity??0);const liftingQty=Number(prev.liftingQty??0)+q;const rec={...prev,openingQty,liftingQty,quantity:openingQty+liftingQty,updatedAt:now,source:'Manual Lifting'};if(i>=0)next[i]=rec;else next.push(rec);setDbStocks(next);localStorage.setItem(DB_STOCK_KEY,JSON.stringify(next));const locks=Array.from(new Set([...openingLocked,db]));setOpeningLocked(locks);localStorage.setItem(OPENING_LOCK_KEY,JSON.stringify(locks));const history=[{id:crypto.randomUUID(),file:'Manual Lifting',date:now,rows:1,dbs:1,openingRows:0,liftingRows:1},...importHistory];setImportHistory(history);localStorage.setItem(IMPORT_HISTORY_KEY,JSON.stringify(history));setLiftingForm({dbCode:'',skuCode:'',quantity:'',note:''});setShowLifting(false);}}><Save size={12}/> Save Lifting</button></div></div></div>}
    {showSku&&<div className="ss-modal-backdrop" onClick={()=>setShowSku(false)}><div className="ss-modal" onClick={e=>e.stopPropagation()}><div className="ss-modal-head"><div><strong>Add SKU</strong><span>Enter verified company product details</span></div><button onClick={()=>setShowSku(false)}><X size={15}/></button></div><div className="ss-form-grid"><label>SKU Code *<input value={form.code} onChange={e=>setForm({...form,code:e.target.value})} placeholder="e.g. SKU-001"/></label><label>SKU Name *<input value={form.name} onChange={e=>setForm({...form,name:e.target.value})} placeholder="Exact company SKU name"/></label><label>Category<input value={form.category} onChange={e=>setForm({...form,category:e.target.value})} placeholder="Category"/></label><label>Unit<select value={form.unit} onChange={e=>setForm({...form,unit:e.target.value})}><option>Carton</option><option>Piece</option><option>Pack</option></select></label><label>Opening Stock<input type="number" min="0" value={form.opening} onChange={e=>setForm({...form,opening:e.target.value})}/></label><label>Reorder Level<input type="number" min="0" value={form.reorder} onChange={e=>setForm({...form,reorder:e.target.value})}/></label><label>Unit Price<input type="number" min="0" step="0.01" value={form.price} onChange={e=>setForm({...form,price:e.target.value})}/></label></div>{error&&<p className="ss-error">{error}</p>}<div className="ss-modal-actions"><button className="ss-btn ss-outline" onClick={()=>setShowSku(false)}>Cancel</button><button className="ss-btn" onClick={addSku}><Save size={12}/> Save SKU</button></div></div></div>}
    {showMovement&&<div className="ss-modal-backdrop" onClick={()=>setShowMovement(false)}><div className="ss-modal" onClick={e=>e.stopPropagation()}><div className="ss-modal-head"><div><strong>Record Stock Movement</strong><span>Update stock with a traceable ledger entry</span></div><button onClick={()=>setShowMovement(false)}><X size={15}/></button></div>{data.skus.length===0?<div className="ss-empty compact"><strong>No SKU available</strong><span>Add a SKU before recording stock movement.</span></div>:<div className="ss-form-grid"><label>SKU *<select value={movement.code} onChange={e=>setMovement({...movement,code:e.target.value})}><option value="">Select SKU</option>{data.skus.map(s=><option key={s.id} value={s.code}>{s.code} — {s.name}</option>)}</select></label><label>Movement Type<select value={movement.type} onChange={e=>setMovement({...movement,type:e.target.value as Movement['type']})}><option>Stock In</option><option>Stock Out</option><option>Adjustment</option></select></label><label>{movement.type==='Adjustment'?'New Stock Balance':'Quantity'} *<input type="number" min="0.01" step="0.01" value={movement.qty} onChange={e=>setMovement({...movement,qty:e.target.value})}/></label><label>Note<input value={movement.note} onChange={e=>setMovement({...movement,note:e.target.value})} placeholder="Reason / reference"/></label></div>}{error&&<p className="ss-error">{error}</p>}<div className="ss-modal-actions"><button className="ss-btn ss-outline" onClick={()=>setShowMovement(false)}>Cancel</button><button className="ss-btn" disabled={!data.skus.length} onClick={addMovement}><Save size={12}/> Save Movement</button></div></div></div>}
  </section>;
}
