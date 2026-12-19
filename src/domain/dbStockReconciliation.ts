export type StockEntryLine = { skuCode:string; cartons:number; rate?:number; value?:number };
export type StockEntry = { employeeId:string; dbCode?:string; status:string; ims:StockEntryLine[]; imsOrderSnapshot?:StockEntryLine[] };
export type ReconciledDBStock = { dbCode:string; skuCode:string; openingQty:number; liftingQty:number; transferInQty?:number; transferOutQty?:number; salesOutQty?:number; salesOutValue?:number; salesOutUnvaluedQty?:number; quantity:number; [key:string]:unknown };

/** Rebuild DB stock sales-out from approved IMS quantities only. */
export function reconcileDBStock<T extends ReconciledDBStock>(stocks:T[], entries:StockEntry[]):T[]{
 const sold=new Map<string,{quantity:number;value:number;unvaluedQuantity:number}>();
 for(const entry of entries){
  if(entry.status!=='Approved'||!entry.dbCode)continue;
  const db=entry.dbCode.trim().toUpperCase();
  for(const line of entry.ims||[]){
   const code=String(line.skuCode||'').trim();
   const qty=Math.max(0,Number(line.cartons)||0);
   if(!code||qty<=0)continue;
   const key=db+'::'+code;
   const current=sold.get(key)||{quantity:0,value:0,unvaluedQuantity:0};
   current.quantity+=qty;
   const snapshot=entry.imsOrderSnapshot?.find(x=>x.skuCode===code);
   const lineValue=Number(line.value);const lineRate=Number(line.rate);
   const snapshotValue=Number(snapshot?.value);const snapshotRate=Number(snapshot?.rate);
   if(line.value!==undefined&&Number.isFinite(lineValue))current.value+=lineValue;
   else if(line.rate!==undefined&&Number.isFinite(lineRate))current.value+=qty*lineRate;
   else if(snapshot?.rate!==undefined&&Number.isFinite(snapshotRate))current.value+=qty*snapshotRate;
   else if(snapshot?.value!==undefined&&Number.isFinite(snapshotValue)&&Number(snapshot.cartons)===qty)current.value+=snapshotValue;
   else current.unvaluedQuantity+=qty;
   sold.set(key,current);
  }
 }
 return stocks.map(stock=>{
  const key=stock.dbCode.trim().toUpperCase()+'::'+stock.skuCode;
  const sales=sold.get(key)||{quantity:0,value:0,unvaluedQuantity:0};
  const salesOutQty=sales.quantity;
  const base=Number(stock.openingQty||0)+Number(stock.liftingQty||0)+Number(stock.transferInQty||0)-Number(stock.transferOutQty||0);
  return {...stock,salesOutQty,salesOutValue:sales.value,salesOutUnvaluedQty:sales.unvaluedQuantity,quantity:base-salesOutQty};
 });
}
