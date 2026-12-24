import { useEffect, useMemo, useState } from 'react';
import type { ReactNode } from 'react';
import {
  AlertTriangle, BarChart3, BrainCircuit, CalendarDays, CheckCircle2,
  ChevronDown, ChevronUp, CircleDot, Database, Lightbulb,
  Package, RefreshCw, ShieldCheck, Sparkles, Target, TrendingUp, Users,
  FileSpreadsheet, FileText, Printer
} from 'lucide-react';
import * as XLSX from 'xlsx';
import type { LocalOrderImsEntry } from './domain/dashboardLocal';
import type { MonthlyTargetRow } from './domain/monthlyTargets';
import type { CentralSkuRecord } from './domain/skuMaster';
import './ai-business-intelligence.css';
import './ai-ai-insights.css';
import { supabase } from './lib/supabase';

type DirectoryRow = {
  employeeId: string; employeeName: string; designation: string; zone: string;
  division: string; region: string; area: string; dbPoint?: string;
};
type Props = {
  entries: LocalOrderImsEntry[]; targets: MonthlyTargetRow[]; skus: CentralSkuRecord[];
  directory: DirectoryRow[]; role: string; accountName: string;
};
type ReportCategory = {
  id: string; title: string; subtitle: string; icon: typeof BrainCircuit; color: string;
};
const categories: ReportCategory[] = [
  { id:'overview', title:'AI Overview', subtitle:'Complete business intelligence', icon:BrainCircuit, color:'violet' },
  { id:'daily', title:'AI Daily Performance Analysis', subtitle:'Daily sales, order and IMS', icon:CalendarDays, color:'blue' },
  { id:'sku', title:'AI SKU Intelligence', subtitle:'SKU target, achievement and risk', icon:Package, color:'teal' },
  { id:'team', title:'AI Team Performance', subtitle:'People and productivity insights', icon:Users, color:'orange' },
  { id:'area', title:'AI Area Performance', subtitle:'Zone to DB Point comparisons', icon:BarChart3, color:'indigo' },
  { id:'distributor', title:'AI Distributor Analysis', subtitle:'DB Point and distribution signals', icon:Database, color:'cyan' },
  { id:'forecast', title:'AI Achievement Forecast', subtitle:'Evidence-based landing projection', icon:TrendingUp, color:'green' },
  { id:'risk', title:'AI Risk Detection', subtitle:'Exceptions, gaps and warning signs', icon:AlertTriangle, color:'red' },
  { id:'actions', title:'AI Action Recommendations', subtitle:'Prioritized management actions', icon:Lightbulb, color:'gold' },
];
const approved = (status: string) => ['Approved','Approved by RSM','Approved by ASM'].includes(status);
const num = (value: unknown) => Math.max(0, Number(value) || 0);
const pct = (value: number) => (value * 100).toFixed(1) + '%';
const fmt = (value: number) => value.toLocaleString('en-US',{maximumFractionDigits:1});
const unique = (values: string[]) => [...new Set(values.map(v=>String(v||'').trim()).filter(Boolean))].sort((a,b)=>a.localeCompare(b));
const monthOf = (date: string) => date.slice(0,7);
const achievementTone = (value: number | null) => value === null ? 'neutral' : value >= 1 ? 'positive' : value >= .8 ? 'medium' : 'negative';

export default function AIBusinessIntelligence({ entries, targets, skus, directory, role, accountName }: Props) {
  const today = new Date().toLocaleDateString('en-CA');
  const month = monthOf(today);
  const normalizedRole = role.toLowerCase().replace(/[ -]/g,'_');
  const isAdmin = ['admin','national_admin','development_admin_preview','mis'].includes(normalizedRole);
  const [fromDate,setFromDate] = useState(month+'-01');
  const [toDate,setToDate] = useState(today);
  const [periodPreset,setPeriodPreset] = useState('month');
  const [national,setNational] = useState('Bangladesh');
  const [zone,setZone] = useState('');
  const [division,setDivision] = useState('');
  const [region,setRegion] = useState('');
  const [area,setArea] = useState('');
  const [dbPoint,setDbPoint] = useState('');
  const [category,setCategory] = useState('overview');
  const [audience,setAudience] = useState(isAdmin?'Management':'My Role');
  const [depth,setDepth] = useState('Comprehensive');
  const [customInstruction,setCustomInstruction] = useState('');
  const [confirmed,setConfirmed] = useState(false);
  const [filterOpen,setFilterOpen] = useState(true);
  const [aiLoading,setAiLoading] = useState(false);
  const [aiError,setAiError] = useState('');
  const [aiReport,setAiReport] = useState('');
  const [aiReports,setAiReports] = useState<Partial<Record<'en'|'bn',string>>>({});
  const [reportLanguage,setReportLanguage] = useState<'en'|'bn'>('en');
  const [reportReady,setReportReady] = useState(false);
  const [rangeTargets,setRangeTargets] = useState<MonthlyTargetRow[]>(targets);
  const [targetLoading,setTargetLoading] = useState(Boolean(supabase));
  const [chartCategory,setChartCategory] = useState('');
  const [chartSubcategory,setChartSubcategory] = useState('');
  const [chartSku,setChartSku] = useState('');
  const [salesDialogOpen,setSalesDialogOpen] = useState(false);

  useEffect(()=>{
    let alive=true;
    const loadTargets=async()=>{
      const client=supabase;
      if(!client){setRangeTargets(targets);setTargetLoading(false);return;}
      setTargetLoading(true);
      try{
        const months:string[]=[];
        for(let cursor=new Date(fromDate+'T00:00:00Z');cursor<=new Date(toDate+'T00:00:00Z');cursor=new Date(cursor.getTime()+86400000)){
          const key=cursor.toISOString().slice(0,7);if(!months.includes(key))months.push(key);
        }
        const results=await Promise.all(months.map(async key=>{
          const end=new Date(Number(key.slice(0,4)),Number(key.slice(5,7)),0).toLocaleDateString('en-CA');
          const reportDate=toDate.slice(0,7)===key?toDate:end;
          return client.rpc('target_achievement_report',{p_target_month:key+'-01',p_report_date:reportDate});
        }));
        if(!alive)return;
        if(results.some(result=>result.error)){setRangeTargets([]);return;}
        const rows=results.flatMap((result,index)=>(result.data||[]).map((row:any)=>({
          id:String(row.target_id||row.so_employee_id+'-'+row.sku_code+'-'+months[index]),
          month:months[index],soId:String(row.so_employee_id||''),soName:String(row.so_name||row.so_employee_id||''),
          skuCode:String(row.sku_code||''),skuName:String(row.sku_name||''),targetCartons:num(row.target_qty)
        })));
        setRangeTargets(rows);
      }catch{
        if(alive)setRangeTargets([]);
      }finally{if(alive)setTargetLoading(false);}
    };
    void loadTargets();
    return ()=>{alive=false;};
  },[fromDate,toDate]);

  const visibleIds = useMemo(()=>new Set([...entries.map(e=>String(e.employeeId)),...rangeTargets.map(t=>String(t.soId))]),[entries,rangeTargets]);
  const visibleDirectory = useMemo(()=>directory.filter(p=>visibleIds.has(String(p.employeeId))),[directory,visibleIds]);
  const zoneOptions = useMemo(()=>unique(visibleDirectory.map(p=>p.zone)),[visibleDirectory]);
  const divisionOptions = useMemo(()=>unique(visibleDirectory.filter(p=>!zone||p.zone===zone).map(p=>p.division)),[visibleDirectory,zone]);
  const regionOptions = useMemo(()=>unique(visibleDirectory.filter(p=>(!zone||p.zone===zone)&&(!division||p.division===division)).map(p=>p.region)),[visibleDirectory,zone,division]);
  const areaOptions = useMemo(()=>unique(visibleDirectory.filter(p=>(!zone||p.zone===zone)&&(!division||p.division===division)&&(!region||p.region===region)).map(p=>p.area)),[visibleDirectory,zone,division,region]);
  const dbOptions = useMemo(()=>unique(visibleDirectory.filter(p=>(!zone||p.zone===zone)&&(!division||p.division===division)&&(!region||p.region===region)&&(!area||p.area===area)).map(p=>p.dbPoint||'')),[visibleDirectory,zone,division,region,area]);

  const scopedDirectory = useMemo(()=>visibleDirectory.filter(p=>
    (!zone||p.zone===zone)&&(!division||p.division===division)&&(!region||p.region===region)&&(!area||p.area===area)&&(!dbPoint||(p.dbPoint||'')===dbPoint)
  ),[visibleDirectory,zone,division,region,area,dbPoint]);
  const scopedIds = useMemo(()=>new Set(scopedDirectory.map(p=>String(p.employeeId))),[scopedDirectory]);
  const scopedEntries = useMemo(()=>entries.filter(e=>approved(e.status)&&e.date>=fromDate&&e.date<=toDate&&scopedIds.has(String(e.employeeId))),[entries,fromDate,toDate,scopedIds]);
  const scopedTargets = useMemo(()=>rangeTargets.filter(t=>scopedIds.has(String(t.soId))&&t.month>=monthOf(fromDate)&&t.month<=monthOf(toDate)),[rangeTargets,scopedIds,fromDate,toDate]);
  const skuByCode = useMemo(()=>new Map(skus.map(s=>[s.code,s])),[skus]);

  const reportData = useMemo(()=>{
    const skuTotals = new Map<string,{order:number;ims:number;orderValue:number;imsValue:number}>();
    const people = new Map<string,{order:number;ims:number;reports:number}>();
    const daily = new Map<string,{order:number;ims:number}>();
    const dbTotals = new Map<string,{order:number;ims:number;people:Set<string>}>();
    let order=0,ims=0,orderValue=0,imsValue=0;
    for(const entry of scopedEntries){
      const person=people.get(entry.employeeId)||{order:0,ims:0,reports:0}; person.reports++;
      const day=daily.get(entry.date)||{order:0,ims:0};
      for(const line of entry.order||[]){
        const ppc=Math.max(1,num(skuByCode.get(line.skuCode)?.piecesPerCarton));
        const qty=num(line.cartons)+num(line.pieces)/ppc;
        order+=qty;orderValue+=num(line.value);person.order+=qty;day.order+=qty;
        const s=skuTotals.get(line.skuCode)||{order:0,ims:0,orderValue:0,imsValue:0};s.order+=qty;s.orderValue+=num(line.value);skuTotals.set(line.skuCode,s);
      }
      for(const line of entry.ims||[]){
        const ppc=Math.max(1,num(skuByCode.get(line.skuCode)?.piecesPerCarton));
        const qty=num(line.cartons)+num(line.pieces)/ppc;
        ims+=qty;imsValue+=num(line.value);person.ims+=qty;day.ims+=qty;
        const s=skuTotals.get(line.skuCode)||{order:0,ims:0,orderValue:0,imsValue:0};s.ims+=qty;s.imsValue+=num(line.value);skuTotals.set(line.skuCode,s);
      }
      daily.set(entry.date,day);people.set(entry.employeeId,person);
      const personRow=visibleDirectory.find(p=>String(p.employeeId)===String(entry.employeeId));
      const dbName=personRow?.dbPoint||'Unassigned DB Point';
      const db=dbTotals.get(dbName)||{order:0,ims:0,people:new Set<string>()};
      db.order+=(entry.order||[]).reduce((sum,line)=>sum+num(line.cartons)+num(line.pieces)/Math.max(1,num(skuByCode.get(line.skuCode)?.piecesPerCarton)),0);
      db.ims+=(entry.ims||[]).reduce((sum,line)=>sum+num(line.cartons)+num(line.pieces)/Math.max(1,num(skuByCode.get(line.skuCode)?.piecesPerCarton)),0);
      db.people.add(entry.employeeId);dbTotals.set(dbName,db);
    }
    const targetBySku=new Map<string,number>(),targetByPerson=new Map<string,number>();
    for(const t of scopedTargets){targetBySku.set(t.skuCode,(targetBySku.get(t.skuCode)||0)+num(t.targetCartons));targetByPerson.set(t.soId,(targetByPerson.get(t.soId)||0)+num(t.targetCartons));}
    const target=scopedTargets.reduce((s,t)=>s+num(t.targetCartons),0);
    const days=Math.max(1,Math.floor((new Date(toDate+'T00:00:00').getTime()-new Date(fromDate+'T00:00:00').getTime())/86400000)+1);
    const dailyAverage=ims/days;
    const targetComparable=fromDate.slice(0,7)===toDate.slice(0,7)&&fromDate.endsWith('-01');
    const skuRows=skus.filter(s=>s.active).map(s=>{
      const totals=skuTotals.get(s.code);const t=targetBySku.get(s.code)||0,a=totals?.ims||0;const orderQty=totals?.order||0;
      const contribution=imsValue>0?(totals?.imsValue||0)/imsValue:(ims>0?a/ims:0);const achievement=t&&targetComparable?a/t:null;
      return {code:s.code,name:s.name,category:s.category||'Uncategorized',subcategory:s.subcategory||'Uncategorized',target:t,order:orderQty,ims:a,orderValue:totals?.orderValue||0,imsValue:totals?.imsValue||0,contribution,achievement,status:achievementTone(achievement)};
    }).sort((a,b)=>(a.achievement??-1)-(b.achievement??-1));
    const teamRows=[...people.entries()].map(([id,v])=>{
      const p=visibleDirectory.find(x=>String(x.employeeId)===String(id));
      const t=targetByPerson.get(id)||0;
      return {id,name:p?.employeeName||id,designation:p?.designation||'',area:p?.area||'—',region:p?.region||'—',dbPoint:p?.dbPoint||'—',order:v.order,ims:v.ims,target:t,achievement:t&&targetComparable?v.ims/t:null,reports:v.reports};
    }).sort((a,b)=>(a.achievement??-1)-(b.achievement??-1));
    const areaRows=[...new Set(scopedDirectory.map(p=>p.area).filter(Boolean))].map(name=>{
      const ids=new Set(scopedDirectory.filter(p=>p.area===name).map(p=>p.employeeId));
      const members=teamRows.filter(p=>ids.has(p.id));
      const t=scopedTargets.filter(x=>ids.has(x.soId)).reduce((s,x)=>s+num(x.targetCartons),0);
      const a=members.reduce((s,x)=>s+x.ims,0);
      return {name,target:t,ims:a,achievement:t&&targetComparable?a/t:null,team:members.length};
    }).sort((a,b)=>(a.achievement??-1)-(b.achievement??-1));
    const distributorRows=[...dbTotals.entries()].map(([name,v])=>({name,order:v.order,ims:v.ims,team:v.people.size})).sort((a,b)=>a.ims-b.ims);
    const dailyRows=[...daily.entries()].sort(([a],[b])=>a.localeCompare(b)).map(([date,v])=>({date,...v,gap:Math.max(0,v.order-v.ims)}));
    const achievement=target&&targetComparable?ims/target:null;
    const elapsed=Math.max(1,Number(toDate.slice(8,10)));
    const monthDays=new Date(Number(toDate.slice(0,4)),Number(toDate.slice(5,7)),0).getDate();
    const landing=toDate.slice(0,7)===month?ims/elapsed*monthDays:dailyAverage*monthDays;
    return {order,ims,orderValue,imsValue,target,achievement,targetComparable,dailyAverage,days,landing,landingPct:target&&targetComparable?landing/target:null,skuRows,teamRows,areaRows,distributorRows,dailyRows};
  },[scopedEntries,scopedTargets,skus,skuByCode,visibleDirectory,scopedDirectory,fromDate,toDate,month]);

  const selectedCategory=categories.find(c=>c.id===category)||categories[0];
  const chartCategoryOptions=useMemo(()=>unique(skus.filter(s=>s.active).map(s=>s.category||'Uncategorized')),[skus]);
  const chartSubcategoryOptions=useMemo(()=>unique(skus.filter(s=>s.active&&(!chartCategory||s.category===chartCategory)).map(s=>s.subcategory||'Uncategorized')),[skus,chartCategory]);
  const chartSkuOptions=useMemo(()=>skus.filter(s=>s.active&&(!chartCategory||s.category===chartCategory)&&(!chartSubcategory||(s.subcategory||'Uncategorized')===chartSubcategory)),[skus,chartCategory,chartSubcategory]);
  const filteredSkuRows=useMemo(()=>reportData.skuRows.filter(row=>{const sku=skuByCode.get(row.code);return (!chartCategory||(sku?.category||'Uncategorized')===chartCategory)&&(!chartSubcategory||(sku?.subcategory||'Uncategorized')===chartSubcategory)&&(!chartSku||row.code===chartSku);}),[reportData.skuRows,skuByCode,chartCategory,chartSubcategory,chartSku]);
  const exportExcel=()=>{const wb=XLSX.utils.book_new();const summary=[['AI BUSINESS INTELLIGENCE REPORT'],['Account',accountName],['Period',fromDate+' to '+toDate],['Scope',[zone,division,region,area,dbPoint].filter(Boolean).join(' / ')||'National'],['Order Carton',reportData.order],['IMS Carton',reportData.ims],['Order Value',reportData.orderValue],['IMS Value',reportData.imsValue],['Target Carton',reportData.target],['Achievement',reportData.achievement===null?'Not comparable':reportData.achievement]];const sh=XLSX.utils.aoa_to_sheet(summary);sh['!cols']=[{wch:28},{wch:34}];XLSX.utils.book_append_sheet(wb,sh,'Summary');
    const rows=[['SKU Code','SKU Name','Category','Sub Category','Target Carton','Order Carton','Order Value','IMS Carton','IMS Value','IMS Contribution','Achievement','Status'],...filteredSkuRows.map(x=>[x.code,x.name,x.category,x.subcategory,x.target,x.order,x.orderValue,x.ims,x.imsValue,x.contribution,x.achievement===null?'Not comparable':x.achievement,x.status])];const sku=XLSX.utils.aoa_to_sheet(rows);sku['!cols']=[{wch:13},{wch:30},{wch:18},{wch:22},{wch:15},{wch:15},{wch:16},{wch:15},{wch:16},{wch:18},{wch:15},{wch:14}];sku['!autofilter']={ref:sku['!ref']||'A1:L1'};XLSX.utils.book_append_sheet(wb,sku,'SKU Assessment');
    const daily=XLSX.utils.aoa_to_sheet([['Date','Order Carton','IMS Carton','Order-IMS Gap'],...reportData.dailyRows.map(x=>[x.date,x.order,x.ims,x.gap])]);daily['!cols']=[{wch:16},{wch:18},{wch:18},{wch:20}];XLSX.utils.book_append_sheet(wb,daily,'Daily Order IMS');
    const team=XLSX.utils.aoa_to_sheet([['Employee','Designation','Area','DB Point','Order Carton','IMS Carton','Target Carton','Achievement'],...reportData.teamRows.map(x=>[x.name,x.designation,x.area,x.dbPoint,x.order,x.ims,x.target,x.achievement===null?'Not comparable':x.achievement])]);team['!cols']=[{wch:26},{wch:20},{wch:18},{wch:22},{wch:16},{wch:16},{wch:16},{wch:16}];XLSX.utils.book_append_sheet(wb,team,'Team Performance');XLSX.writeFile(wb,'AI-Business-Intelligence-'+fromDate+'-to-'+toDate+'.xlsx');};
  const printReport=()=>{if(typeof window!=='undefined')window.print();};
  const openReportSection=(id:string)=>{setSalesDialogOpen(false);document.getElementById(id)?.scrollIntoView({behavior:'smooth',block:'start'});};
  const tr=(english:string,bengali:string)=>reportLanguage==='bn'?bengali:english;
  const categoryTitle=reportLanguage==='bn'?({overview:'এআই সার্বিক ব্যবসা বিশ্লেষণ',daily:'দৈনিক বিক্রয় পারফরম্যান্স বিশ্লেষণ',sku:'এসকেইউ ইন্টেলিজেন্স',team:'টিম পারফরম্যান্স',area:'এলাকা পারফরম্যান্স',distributor:'ডিস্ট্রিবিউটর বিশ্লেষণ',forecast:'অর্জনের পূর্বাভাস',risk:'ঝুঁকি শনাক্তকরণ',actions:'করণীয় সুপারিশ'} as Record<string,string>)[category]:selectedCategory.title;
  const availableCategories = categories.filter(c => isAdmin || (['sales_officer','so'].includes(normalizedRole) ? !['team','area','distributor'].includes(c.id) : true));
  const dataCompleteness = scopedEntries.length>0 && scopedTargets.length>0 ? 'Sales and target records available' : scopedEntries.length>0 ? 'Sales records available; target data incomplete' : 'No approved sales records in the selected scope and period';
  const resetScope=(level:string)=>{
    if(level==='zone'){setZone('');setDivision('');setRegion('');setArea('');setDbPoint('');}
    if(level==='division'){setDivision('');setRegion('');setArea('');setDbPoint('');}
    if(level==='region'){setRegion('');setArea('');setDbPoint('');}
    if(level==='area'){setArea('');setDbPoint('');}
  };
  const changePeriod=(value:string)=>{
    setPeriodPreset(value);
    const end=new Date();
    const start=new Date(end);
    if(value==='today') start.setDate(end.getDate());
    else if(value==='7days') start.setDate(end.getDate()-6);
    else if(value==='30days') start.setDate(end.getDate()-29);
    else if(value==='month') start.setDate(1);
    else if(value==='lastmonth'){start.setDate(1);start.setMonth(start.getMonth()-1);end.setDate(0);}
    else return;
    setFromDate(start.toLocaleDateString('en-CA'));setToDate(end.toLocaleDateString('en-CA'));
    setConfirmed(false);setReportReady(false);
  };
  const generate = async (language: 'en'|'bn'=reportLanguage)=>{
    if(aiLoading)return;
    const cachedReport=aiReports[language];
    if(cachedReport){
      setReportLanguage(language);setAiReport(cachedReport);setAiError('');setReportReady(true);
      return;
    }
    if(!supabase){setAiError('Secure Gemini connection is not configured.');return;}
    if(!confirmed){setAiError('Please confirm the report filters before generating.');return;}
    if(!scopedEntries.length){setAiError('No approved records are available for this selection. The system will not invent a report.');return;}
    setAiLoading(true);setAiError('');
    try{
      const {data,error}=await supabase.functions.invoke('ai-business-insights',{body:{
        fromDate,toDate,period:fromDate+' to '+toDate,category:selectedCategory.title,language,
        audience,depth,customInstruction:customInstruction.slice(0,1000),
        reportingScope:{national,zone,division,region,area,dbPoint},
        metrics:{
          approvedReportCount:scopedEntries.length,reportingDays:reportData.dailyRows.length,
          targetCartons:Number(reportData.target.toFixed(2)),orderCartons:Number(reportData.order.toFixed(2)),
          imsCartons:Number(reportData.ims.toFixed(2)),achievementPercent:reportData.achievement===null?null:Number((reportData.achievement*100).toFixed(2)),
          projectedMonthEndImsCartons:Number(reportData.landing.toFixed(2)),projectedAchievementPercent:reportData.landingPct===null?null:Number((reportData.landingPct*100).toFixed(2)),
          activeSkuCount:reportData.skuRows.length,teamMemberCount:reportData.teamRows.length,areaCount:reportData.areaRows.length,
          dbPointCount:reportData.distributorRows.length
        },
        skuSummary:reportData.skuRows.slice(0,10).map(x=>({sku:x.name,target:x.target,order:x.order,ims:x.ims,achievementPercent:x.achievement===null?null:Number((x.achievement*100).toFixed(2))})),
        areaSummary:reportData.areaRows.slice(0,10).map(x=>({area:x.name,target:x.target,ims:x.ims,achievementPercent:x.achievement===null?null:Number((x.achievement*100).toFixed(2))})),
        dbPointSummary:reportData.distributorRows.slice(0,10).map(x=>({dbPoint:x.name,order:x.order,ims:x.ims})),
        dailySummary:reportData.dailyRows.slice(-14).map(x=>({date:x.date,order:x.order,ims:x.ims,gap:x.gap}))
      }});
      if(error)throw error;
      if(!data?.analysis)throw new Error(data?.error||'Gemini returned an empty report.');
      const generatedReport=String(data.analysis);
      setAiReports(previous=>({...previous,[language]:generatedReport}));
      setReportLanguage(language);setAiReport(generatedReport);setReportReady(true);
    }catch(error){setAiError(error instanceof Error?error.message:'AI report generation failed.');}
    finally{setAiLoading(false);}
  };

  const sectionTitle = (n:string,title:string,subtitle:string,icon:typeof BrainCircuit,children:ReactNode) => {
    const Icon=icon;
    const bnTitles=['নির্বাহী সারসংক্ষেপ','মূল কার্যসম্পাদন সূচক','বিক্রয় পারফরম্যান্স বিশ্লেষণ','এসকেইউ ইন্টেলিজেন্স','টিম পারফরম্যান্স','এলাকা পারফরম্যান্স','ডিস্ট্রিবিউটর ও ডিবি পয়েন্ট বিশ্লেষণ','অর্জনের পূর্বাভাস','ঝুঁকি শনাক্তকরণ','সমস্যার মূল কারণ বিশ্লেষণ','ব্যবসায়িক সুযোগ ও প্রবৃদ্ধি','এআই করণীয় সুপারিশ','তথ্যের সত্যতা ও উৎস'];
    const bnSubtitles=['ব্যবসার অবস্থা ও প্রধান ফলাফল','অনুমোদিত রেকর্ড থেকে যাচাইকৃত পরিসংখ্যান','নির্বাচিত সময়ের অর্ডার ও আইএমএস','এসকেইউ অনুযায়ী টার্গেট, অর্ডার ও আইএমএস','অনুমোদিত ডেটার আওতায় কর্মীদের ফলাফল','নির্বাচিত সাংগঠনিক এলাকার তুলনা','উপলভ্য ডিবি পয়েন্টের বিতরণ চিত্র','পর্যবেক্ষিত গতির ভিত্তিতে সম্ভাব্য পূর্বাভাস','প্রমাণভিত্তিক ব্যতিক্রম ও ডেটার সীমাবদ্ধতা','পর্যবেক্ষিত তথ্য ও অজানা বিষয় আলাদা করা','উন্নয়নের সম্ভাব্য ক্ষেত্র','প্রমাণের ভিত্তিতে অগ্রাধিকারভিত্তিক করণীয়','তথ্যের উৎস, পরিধি ও সম্পূর্ণতার বিবরণ'];
    const index=Number(n)-1;
    return <section id={'ai-bi-section-'+n} className="ai-master-section"><header><div className="ai-master-section-number">{n}</div><div className="ai-master-section-heading"><h3>{reportLanguage==='bn'?bnTitles[index]:title}</h3><p>{reportLanguage==='bn'?bnSubtitles[index]:subtitle}</p></div><Icon size={21}/>{n==='03'&&<div className="ai-master-chevron-menu" aria-label="Sales analysis options">{[0,1,2].map(i=><button key={i} type="button" aria-label="Open sales analysis options" onClick={()=>setSalesDialogOpen(true)}><ChevronDown size={19}/></button>)}</div>}</header><div className="ai-master-section-body">{children}</div></section>;
  };
  const selectField=(label:string,value:string,options:string[],onChange:(v:string)=>void,disabled=false)=> <label className="ai-master-field"><span>{label}</span><select value={value} disabled={disabled} onChange={e=>onChange(e.target.value)}><option value="">All {label}</option>{options.map(v=><option key={v} value={v}>{v}</option>)}</select></label>;

  return <div className="ai-bi-page ai-master-page">
    <header className="ai-master-hero">
      <div className="ai-master-brand"><span className="ai-master-brand-icon"><BrainCircuit size={26}/></span><div><h1>AI BUSINESS INTELLIGENCE</h1><p>{'INTELLIGENT SALES MONITORING'.split(' ').map((word,index)=><span key={word} style={{animationDelay:(index*1)+'s'}}>{word}</span>)}</p></div></div>
      <div className={'ai-master-engine '+(aiLoading?'is-active':'')}><span className="ai-master-engine-led"/><strong>{aiLoading?'ANALYSIS ENGINE ACTIVE':'ANALYSIS ENGINE READY'}</strong><div className="ai-master-engine-dots"><i/><i/><i/><i/><i/></div></div>
    </header>

    <section className={'ai-master-filter '+(!filterOpen?'is-collapsed':'')}>
      <button type="button" className="ai-master-filter-toggle" onClick={()=>setFilterOpen(v=>!v)}><span>{filterOpen?tr('REPORT FILTER CONFIGURATION','রিপোর্ট ফিল্টার কনফিগারেশন'):confirmed?tr('REPORT FILTER APPLIED','রিপোর্ট ফিল্টার প্রয়োগ করা হয়েছে'):tr('REPORT FILTER NOT CONFIRMED','রিপোর্ট ফিল্টার নিশ্চিত করা হয়নি')}</span>{!filterOpen&&<small>{fromDate} — {toDate} · {[zone,division,region,area,dbPoint].filter(Boolean).join(' / ')||'National'} · {selectedCategory.title}</small>}{filterOpen?<ChevronUp size={18}/>:<ChevronDown size={18}/>}</button>
      {filterOpen&&<div className="ai-master-filter-content">
        <div className="ai-master-filter-title"><CalendarDays size={18}/><div><h2>REPORT DATE & ORGANIZATION SCOPE</h2><p>Select the exact reporting period and organizational level.</p></div></div>
        <div className="ai-master-date-grid">
          <label className="ai-master-field"><span>REPORT PERIOD</span><select value={periodPreset} onChange={e=>changePeriod(e.target.value)}><option value="month">This Month</option><option value="today">Today</option><option value="7days">Last 7 Days</option><option value="30days">Last 30 Days</option><option value="lastmonth">Last Month</option><option value="custom">Custom Date Range</option></select></label>
          <label className="ai-master-field"><span>FROM DATE</span><input type="date" value={fromDate} max={toDate} onChange={e=>{setFromDate(e.target.value);setPeriodPreset('custom');setConfirmed(false);}}/></label>
          <label className="ai-master-field"><span>TO DATE</span><input type="date" value={toDate} min={fromDate} max={today} onChange={e=>{setToDate(e.target.value);setPeriodPreset('custom');setConfirmed(false);}}/></label>
        </div>
        <div className="ai-master-scope-grid">
          {selectField('NATIONAL',national,['Bangladesh'],v=>{setNational(v);resetScope('zone');setConfirmed(false);})}
          {selectField('ZONE',zone,zoneOptions,v=>{setZone(v);resetScope('division');setConfirmed(false);})}
          {selectField('DIVISION',division,divisionOptions,v=>{setDivision(v);resetScope('region');setConfirmed(false);},!zone&&zoneOptions.length>0)}
          {selectField('REGION',region,regionOptions,v=>{setRegion(v);resetScope('area');setConfirmed(false);},!division&&divisionOptions.length>0)}
          {selectField('AREA',area,areaOptions,v=>{setArea(v);resetScope('area');setConfirmed(false);},!region&&regionOptions.length>0)}
          {selectField('DB POINT',dbPoint,dbOptions,v=>{setDbPoint(v);setConfirmed(false);},!area&&areaOptions.length>0)}
        </div>
        <div className="ai-master-filter-selectors">
          <label className="ai-master-field"><span>REPORT AUDIENCE</span><select value={audience} onChange={e=>{setAudience(e.target.value);setConfirmed(false);}}>{(isAdmin?['Management','Field Team','Executive Summary']:['My Role','Field Team']).map(x=><option key={x}>{x}</option>)}</select></label>
          <label className="ai-master-field"><span>ANALYSIS DEPTH</span><select value={depth} onChange={e=>{setDepth(e.target.value);setConfirmed(false);}}><option>Comprehensive</option><option>Detailed</option><option>Executive</option></select></label>
        </div>
        <label className="ai-master-field ai-master-instruction"><span>ADDITIONAL INSTRUCTION (OPTIONAL)</span><textarea value={customInstruction} onChange={e=>{setCustomInstruction(e.target.value);setConfirmed(false);}} placeholder="Add a specific business question or analysis instruction…"/></label>
        <div className="ai-master-confirm-row"><span>{targetLoading?'Loading target data…':scopedEntries.length+' approved reports · '+scopedTargets.length+' target rows · '+scopedDirectory.length+' visible team members'}</span><button type="button" disabled={targetLoading} onClick={()=>{setConfirmed(true);setFilterOpen(false);setReportReady(false);setAiReport('');setAiReports({});setAiError('');}}><CheckCircle2 size={17}/> CONFIRM FILTERS</button></div>
      </div>}
    </section>

    <section className="ai-master-category-block"><div className="ai-master-block-heading"><div><Sparkles size={19}/><div><h2>SELECT INTELLIGENCE REPORT</h2><p>Choose the primary focus. The master report keeps all relevant analysis sections together.</p></div></div><span>9 REPORT TYPES</span></div>
      <div className="ai-master-category-grid">{availableCategories.map(item=>{const Icon=item.icon;return <button type="button" key={item.id} className={'ai-master-category-card tone-'+item.color+(category===item.id?' selected':'')} onClick={()=>{setCategory(item.id);setConfirmed(false);setFilterOpen(true);setReportReady(false);setAiReports({});setAiReport('');}}><span className="ai-master-card-icon"><Icon size={21}/></span><span className="ai-master-card-copy"><strong>{item.title}</strong><small>{item.subtitle}</small></span><CircleDot size={16} className="ai-master-card-select"/></button>;})}</div>
    </section>

    <div className="ai-master-generate-row"><button type="button" className="ai-master-generate" disabled={!confirmed||aiLoading} onClick={()=>void generate()}>{aiLoading?<RefreshCw className="ai-master-spin" size={19}/>:<Sparkles size={19}/>} {aiLoading?'GENERATING INTELLIGENT REPORT':'GENERATE INTELLIGENT REPORT'}<span className="ai-master-warp">✦</span></button></div>
    {aiError&&<div className="ai-master-error" role="alert"><AlertTriangle size={17}/>{aiError}</div>}

    {reportReady&&<div className="ai-master-report">
      <header className="ai-master-report-header"><div><span>{tr('MASTER BUSINESS INTELLIGENCE REPORT','মাস্টার বিজনেস ইন্টেলিজেন্স রিপোর্ট')}</span><h2>{categoryTitle}</h2><p>{fromDate} — {toDate} · {accountName} · {audience}</p></div><div className="ai-master-report-tools"><div className="ai-master-language"><button disabled={aiLoading} className={reportLanguage==='bn'?'active':''} onClick={()=>void generate('bn')}>বাংলা</button><button disabled={aiLoading} className={reportLanguage==='en'?'active':''} onClick={()=>void generate('en')}>English</button></div><div className="ai-master-export-actions"><button type="button" onClick={printReport}><Printer size={15}/> Print</button><button type="button" onClick={printReport}><FileText size={15}/> PDF</button><button type="button" onClick={exportExcel}><FileSpreadsheet size={15}/> Excel</button></div></div></header>
      <div className="ai-master-report-body">
        {sectionTitle('01','EXECUTIVE SUMMARY','Business position and key outcomes',BrainCircuit,<div className="ai-master-ai-narrative">{aiReport}</div>)}
        {sectionTitle('02','KEY PERFORMANCE INDICATORS','Verified figures from approved records',Target,<div className="ai-master-kpi-grid">{[[tr('ORDER','অর্ডার'),fmt(reportData.order)],[tr('IMS ACHIEVED','আইএমএস অর্জন'),fmt(reportData.ims)],[tr('TARGET','টার্গেট'),scopedTargets.length?fmt(reportData.target):tr('No target data','টার্গেট ডেটা নেই')],[tr('ACHIEVEMENT','অর্জন'),reportData.achievement===null?tr('Not comparable','তুলনাযোগ্য নয়'):pct(reportData.achievement)],[tr('ORDER–IMS GAP','অর্ডার–আইএমএস ব্যবধান'),fmt(Math.max(0,reportData.order-reportData.ims))],[tr('IMS VALUE','আইএমএস মূল্য'),fmt(reportData.imsValue)]].map(x=><article key={x[0]}><small>{x[0]}</small><strong>{x[1]}</strong><span>{tr('Carton equivalent where applicable','প্রযোজ্য ক্ষেত্রে কার্টন-সমতুল্য')}</span></article>)}</div>)}
        {sectionTitle('03','SALES PERFORMANCE ANALYSIS','Order and IMS movement over the selected period',BarChart3,<><div className="ai-master-sku-filter"><strong>SKU PERFORMANCE CHART FILTER</strong><label><span>CATEGORY</span><select value={chartCategory} onChange={e=>{setChartCategory(e.target.value);setChartSubcategory('');setChartSku('');}}><option value="">All Categories</option>{chartCategoryOptions.map(x=><option key={x}>{x}</option>)}</select></label><label><span>SUB CATEGORY</span><select value={chartSubcategory} onChange={e=>{setChartSubcategory(e.target.value);setChartSku('');}}><option value="">All Sub Categories</option>{chartSubcategoryOptions.map(x=><option key={x}>{x}</option>)}</select></label><label><span>SKU / PRODUCT</span><select value={chartSku} onChange={e=>setChartSku(e.target.value)}><option value="">All SKUs</option>{chartSkuOptions.map(x=><option key={x.code} value={x.code}>{x.name}</option>)}</select></label></div><div className="ai-master-sku-chart">{filteredSkuRows.length?filteredSkuRows.slice(0,12).map(x=><div className="ai-master-sku-chart-row" key={x.code}><div className="ai-master-sku-chart-name"><strong>{x.name}</strong><small>{x.category} · {x.subcategory}</small></div><div className="ai-master-sku-chart-bars"><span className="target" style={{width:(x.target/Math.max(...filteredSkuRows.map(y=>y.target),1)*100)+'%'}}/><span className="order" style={{width:(x.order/Math.max(...filteredSkuRows.map(y=>y.order),1)*100)+'%'}}/><span className="ims" style={{width:(x.ims/Math.max(...filteredSkuRows.map(y=>y.ims),1)*100)+'%'}}/></div><div className="ai-master-sku-chart-metrics"><span>IMS: {fmt(x.ims)}</span><span>Contribution: {pct(x.contribution)}</span><span className={'ai-master-status '+x.status}>{x.achievement===null?tr('Not comparable','তুলনাযোগ্য নয়'):pct(x.achievement)}</span></div></div>):<p className="ai-master-empty">No SKU rows match the selected chart filters.</p>}</div><div className="ai-master-chart-legend"><span><i className="target"/>Target</span><span><i className="order"/>Order</span><span><i className="ims"/>IMS</span></div><div className="ai-master-chart">{reportData.dailyRows.slice(-14).map(row=><div key={row.date} className="ai-master-chart-col"><div className="ai-master-chart-bars"><i style={{height:(reportData.order?Math.max(3,row.order/Math.max(...reportData.dailyRows.map(x=>x.order),1)*100):3)+'%'}}/><b style={{height:(reportData.ims?Math.max(3,row.ims/Math.max(...reportData.dailyRows.map(x=>x.ims),1)*100):3)+'%'}}/></div><small>{row.date.slice(5)}</small></div>)}</div></>)}
        {sectionTitle('04','SKU INTELLIGENCE','SKU-level target, order, IMS and achievement',Package,<div className="ai-master-table-wrap"><table><thead><tr><th>SKU</th><th>Target Carton</th><th>Order Carton</th><th>Order Value</th><th>IMS Carton</th><th>IMS Value</th><th>Contribution</th><th>Achievement</th><th>Status</th></tr></thead><tbody>{filteredSkuRows.map(x=><tr key={x.code}><td>{x.name}<small>{x.category} · {x.subcategory}</small></td><td>{fmt(x.target)}</td><td>{fmt(x.order)}</td><td>{fmt(x.orderValue)}</td><td>{fmt(x.ims)}</td><td>{fmt(x.imsValue)}</td><td>{pct(x.contribution)}</td><td>{!x.target?'No target':x.achievement===null?'Not comparable':pct(x.achievement ?? 0)}</td><td><span className={'ai-master-status '+x.status}>{x.status==='positive'?'GREEN':x.status==='medium'?'ORANGE':x.status==='negative'?'RED':'N/A'}</span></td></tr>)}</tbody></table></div>)}
        {sectionTitle('05','TEAM PERFORMANCE','Performance by employee within the authorized data scope',Users,<div className="ai-master-table-wrap"><table><thead><tr><th>{tr('EMPLOYEE','কর্মী')}</th><th>{tr('AREA','এলাকা')}</th><th>DB POINT</th><th>IMS</th><th>{tr('TARGET','টার্গেট')}</th><th>{tr('ACHIEVEMENT','অর্জন')}</th></tr></thead><tbody>{reportData.teamRows.map(x=><tr key={x.id}><td>{x.name}<small>{x.designation}</small></td><td>{x.area}</td><td>{x.dbPoint}</td><td>{fmt(x.ims)}</td><td>{fmt(x.target)}</td><td>{!x.target?'No target':x.achievement===null?'Not comparable':pct(x.achievement ?? 0)}</td></tr>)}</tbody></table>{!reportData.teamRows.length&&<p className="ai-master-empty">{tr('Insufficient approved team data for this period.','এই সময়ের জন্য পর্যাপ্ত অনুমোদিত টিম ডেটা নেই।')}</p>}</div>)}
        {sectionTitle('06','AREA PERFORMANCE','Comparison of selected organizational areas',BarChart3,<div className="ai-master-table-wrap"><table><thead><tr><th>{tr('AREA','এলাকা')}</th><th>{tr('TEAM','টিম')}</th><th>{tr('TARGET','টার্গেট')}</th><th>IMS</th><th>{tr('ACHIEVEMENT','অর্জন')}</th></tr></thead><tbody>{reportData.areaRows.map(x=><tr key={x.name}><td>{x.name}</td><td>{x.team}</td><td>{fmt(x.target)}</td><td>{fmt(x.ims)}</td><td>{!x.target?tr('No target','টার্গেট নেই'):x.achievement===null?tr('Not comparable','তুলনাযোগ্য নয়'):pct(x.achievement ?? 0)}</td></tr>)}</tbody></table>{!reportData.areaRows.length&&<p className="ai-master-empty">{tr('Insufficient area-level data.','এলাকাভিত্তিক পর্যাপ্ত তথ্য নেই।')}</p>}</div>)}
        {sectionTitle('07','DISTRIBUTOR & DB POINT ANALYSIS','Distribution signals from available DB Point records',Database,<div className="ai-master-table-wrap"><table><thead><tr><th>DB POINT</th><th>{tr('ORDER','অর্ডার')}</th><th>IMS</th><th>{tr('TEAM','টিম')}</th></tr></thead><tbody>{reportData.distributorRows.map(x=><tr key={x.name}><td>{x.name}</td><td>{fmt(x.order)}</td><td>{fmt(x.ims)}</td><td>{x.team}</td></tr>)}</tbody></table>{!reportData.distributorRows.length&&<p className="ai-master-empty">{tr('DB Point details are unavailable in the selected data.','নির্বাচিত ডেটায় ডিবি পয়েন্টের বিস্তারিত তথ্য নেই।')}</p>}</div>)}
        {sectionTitle('08','ACHIEVEMENT FORECAST','Projection based on observed pace; not a guaranteed result',TrendingUp,<div className="ai-master-forecast-grid"><article><small>{tr('PROJECTED IMS','সম্ভাব্য আইএমএস')}</small><strong>{fmt(reportData.landing)}</strong></article><article><small>{tr('PROJECTED ACHIEVEMENT','সম্ভাব্য অর্জন')}</small><strong>{reportData.landingPct===null?'Not comparable':pct(reportData.landingPct)}</strong></article><article><small>{tr('AVERAGE DAILY IMS','দৈনিক গড় আইএমএস')}</small><strong>{fmt(reportData.dailyAverage)}</strong></article></div>)}
        {sectionTitle('09','RISK DETECTION','Evidence-based exceptions and data limitations',AlertTriangle,<div className="ai-master-risk-list">{!reportData.target&&<p>{tr('Target data is unavailable. Achievement and forecast conclusions cannot be validated.','টার্গেট ডেটা পাওয়া যায়নি। অর্জন ও পূর্বাভাসের সিদ্ধান্ত যাচাই করা সম্ভব নয়।')}</p>}{reportData.order>reportData.ims&&<p>{reportLanguage==='bn'?'নির্বাচিত সময়ে অর্ডার আইএমএসের চেয়ে '+fmt(reportData.order-reportData.ims)+' কার্টন-সমতুল্য বেশি। এটি ব্যবধানের সংকেত, সরবরাহ ব্যর্থতার প্রমাণ নয়।':'Order exceeds IMS by '+fmt(reportData.order-reportData.ims)+' carton-equivalent units in the selected period. This is a gap indicator, not proof of a supply failure.'}</p>}{reportData.skuRows.filter(x=>x.target>0&&x.achievement!==null&&x.achievement<0.8).slice(0,8).map(x=><p key={x.code}>{reportLanguage==='bn'?x.name+' : অর্জন '+pct(x.achievement ?? 0)+'।':' '+x.name+': achievement is '+pct(x.achievement ?? 0)+' against its available target.'}</p>)}{!scopedEntries.length&&<p>{tr('No approved sales data was found.','অনুমোদিত বিক্রয় তথ্য পাওয়া যায়নি।')}</p>}</div>)}
        {sectionTitle('10','ROOT CAUSE ANALYSIS','AI interpretation must cite observed evidence',Lightbulb,<div className="ai-master-risk-list"><p>{tr('Aggregate sales and IMS totals alone cannot prove why a gap occurred. Outlet availability, order fulfilment, stock and field execution evidence must be reviewed before assigning a root cause.','শুধু বিক্রয় ও আইএমএসের মোট হিসাব দিয়ে ব্যবধানের কারণ নিশ্চিত করা যায় না। মূল কারণ নির্ধারণের আগে আউটলেটের পণ্যপ্রাপ্যতা, অর্ডার পূরণ, স্টক ও মাঠপর্যায়ের কার্যক্রম যাচাই করতে হবে.')}</p><p>{reportData.target?tr('Target and achievement figures are available for the selected scope.','নির্বাচিত পরিধির টার্গেট ও অর্জনের তথ্য পাওয়া গেছে।'):tr('Target records are missing or incomplete; achievement conclusions are limited.','টার্গেট রেকর্ড অনুপস্থিত বা অসম্পূর্ণ; অর্জনসংক্রান্ত সিদ্ধান্ত সীমিত।')}</p></div>)}
        {sectionTitle('11','OPPORTUNITY & GROWTH','Potential improvement areas grounded in the selected data',TrendingUp,<div className="ai-master-ai-narrative">{reportData.skuRows.filter(x=>x.target>0&&x.achievement!==null&&x.achievement>=1).length} {tr('SKU records currently meet or exceed their available target. Compare these with lower-performing SKU and area records to identify transferable practices.','টি এসকেইউ নির্ধারিত টার্গেট পূরণ বা অতিক্রম করেছে। কম অর্জনকারী এসকেইউ ও এলাকার সঙ্গে তুলনা করে উন্নয়নের সুযোগ শনাক্ত করুন।')}</div>)}
        {sectionTitle('12','AI ACTION RECOMMENDATIONS','Prioritized actions based on available evidence',Lightbulb,<div className="ai-master-risk-list">{reportData.target&&reportData.achievement!==null&&reportData.achievement<1&&<p>{tr('High priority: review the target gap and daily required IMS pace using the current approved target.','উচ্চ অগ্রাধিকার: অনুমোদিত টার্গেট অনুযায়ী ঘাটতি ও দৈনিক প্রয়োজনীয় আইএমএস পর্যালোচনা করুন।')}</p>}{reportData.skuRows.filter(x=>x.target>0&&x.achievement!==null&&x.achievement<0.8).slice(0,5).map(x=><p key={x.code}>{reportLanguage==='bn'?x.name+' : অর্জন '+pct(x.achievement ?? 0)+'। সংশোধনী পদক্ষেপ নেওয়ার আগে পণ্যপ্রাপ্যতা ও বাজার কভারেজ যাচাই করুন।':'Review '+x.name+': current achievement is '+pct(x.achievement ?? 0)+'. Validate availability and coverage before setting a corrective action.'}</p>)}{reportData.order>reportData.ims&&<p>{tr('Reconcile order-to-IMS differences with approved supply and delivery records before concluding the cause.','কারণ নির্ধারণের আগে অনুমোদিত সরবরাহ ও ডেলিভারি রেকর্ডের সঙ্গে অর্ডার-আইএমএস ব্যবধান মিলিয়ে দেখুন।')}</p>}{!reportData.target&&<p>{tr('First complete target data before making achievement-based decisions.','অর্জনভিত্তিক সিদ্ধান্ত নেওয়ার আগে টার্গেট ডেটা সম্পূর্ণ করুন।')}</p>}</div>)}
        {salesDialogOpen&&<div className="ai-master-dialog-backdrop" onClick={()=>setSalesDialogOpen(false)}><div className="ai-master-dialog" role="dialog" aria-modal="true" aria-labelledby="ai-sales-dialog-title" onClick={e=>e.stopPropagation()}><div className="ai-master-dialog-head"><strong id="ai-sales-dialog-title">SALES PERFORMANCE ANALYSIS</strong><button type="button" onClick={()=>setSalesDialogOpen(false)} aria-label="Close">×</button></div><button type="button" onClick={()=>openReportSection('ai-bi-section-03')}>Selected Period Order & IMS</button><button type="button" onClick={()=>openReportSection('ai-bi-section-04')}>SKU-wise Performance Assessment</button><button type="button" onClick={()=>openReportSection('ai-bi-section-03')}>SKU Contribution & Achievement Trend</button></div></div>}
        {sectionTitle('13','DATA AUTHENTICITY & SOURCE','Scope, source and completeness declaration',ShieldCheck,<div className="ai-master-source"><p><Database size={15}/> {tr('Source: authenticated Self Monitoring System data returned by Supabase.','উৎস: Supabase থেকে পাওয়া প্রমাণীকৃত Self Monitoring System ডেটা।')}</p><p><ShieldCheck size={15}/> {tr('Status: approved sales records only.','অবস্থা: শুধু অনুমোদিত বিক্রয় রেকর্ড।')}</p><p><CalendarDays size={15}/> {tr('Period:','সময়কাল:')} {fromDate} — {toDate}.</p><p><Users size={15}/> {tr('Scope:','পরিধি:')} {[zone,division,region,area,dbPoint].filter(Boolean).join(' / ')||tr('National / all visible scope','জাতীয় / অনুমোদিত দৃশ্যমান পরিধি')}.</p><p><CircleDot size={15}/> {tr('Completeness:','তথ্যের সম্পূর্ণতা:')} {dataCompleteness}.</p></div>)}
      </div>
      <footer className="ai-master-report-footer"><span>{tr('AI-generated interpretation is separate from verified source figures. Forecasts are estimates.','এআই বিশ্লেষণ যাচাইকৃত মূল পরিসংখ্যান থেকে আলাদা। পূর্বাভাস কেবল অনুমানভিত্তিক।')}</span><span>SELF MONITORING SYSTEM · AI BUSINESS INTELLIGENCE</span></footer>
    </div>}
  </div>;
}
