export type StockEntryLine = { skuCode:string; cartons:number };
export type StockEntry = { employeeId:string; dbCode?:string; status:string; ims:StockEntryLine[] };
export type ReconciledDBStock = { dbCode:string; skuCode:string; openingQty:number; liftingQty:number; transferInQty?:number; transferOutQty?:number; salesOutQty?:number; quantity:number; [key:string]:unknown };

/** Rebuild DB stock sales-out from approved IMS quantities only. */
export function reconcileDBStock<T extends ReconciledDBStock>(stocks:T[], entries:StockEntry[]):T[]{
 const sold=new Map<string,number>();
 for(const entry of entries){
  if(entry.status!=='Approved'||!entry.dbCode)continue;
  const db=entry.dbCode.trim().toUpperCase();
  for(const line of entry.ims||[]){
   const code=String(line.skuCode||'').trim();
   const qty=Math.max(0,Number(line.cartons)||0);
   if(!code||qty<=0)continue;
   const key=db+'::'+code;
   sold.set(key,(sold.get(key)||0)+qty);
  }
 }
 return stocks.map(stock=>{
  const key=stock.dbCode.trim().toUpperCase()+'::'+stock.skuCode;
  const salesOutQty=sold.get(key)||0;
  const base=Number(stock.openingQty||0)+Number(stock.liftingQty||0)+Number(stock.transferInQty||0)-Number(stock.transferOutQty||0);
  return {...stock,salesOutQty,quantity:base-salesOutQty};
 });
}
