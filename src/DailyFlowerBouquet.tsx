import { useMemo } from 'react';

type Bloom = { x:number; y:number; size:number; petals:number; color:string; center:string; shape:number; rotation:number; stem:number };
type BouquetDesign = { day:number; palette:string[]; blooms:Bloom[]; wrap:string; ribbon:string; greenery:string };

const palettes = [
  ['#e84c78','#f7a8bb','#f8d7df','#a72d5b','#f5c65c'],
  ['#f16b45','#ffb46b','#f7dc91','#c74435','#f4e9c7'],
  ['#8d6ac8','#c4a6ed','#f2dffb','#62469e','#f5d47c'],
  ['#e64f9b','#f3a4ce','#fff0f7','#a83271','#f7d36c'],
  ['#e84c3d','#f18c7b','#ffd1bd','#a72b36','#f4c75e'],
  ['#278c72','#79c8a6','#d8f1df','#17624e','#f5d477'],
  ['#4588d4','#91c5f0','#e1f2ff','#28599f','#f5d16d'],
  ['#d18a2d','#f1c46b','#fff0c5','#9b5b22','#f7e3a0'],
  ['#c94d68','#f08da0','#f8d9e1','#8f2949','#f6d77b'],
  ['#8b9b45','#c4d17a','#eff0c7','#59652e','#f4d27a'],
  ['#cf68b6','#e9a9d8','#f9e4f5','#974a83','#f2cb69'],
  ['#a45b42','#d99a78','#f1d1b7','#75402f','#f4d078'],
  ['#3e9fa4','#8bd1ce','#dff6ed','#267277','#f6d67a'],
  ['#e5a3ad','#f5c6c8','#fff0e8','#b66c7a','#e9bd66'],
  ['#7b8bd0','#b8c4f1','#e9edff','#4f5c9c','#f6d57a']
];

function random(seed:number){let n=seed>>>0;return()=>{n=(n*1664525+1013904223)>>>0;return n/4294967296;};}
function makeDesign(day:number):BouquetDesign{
  const rand=random(0x3652026+day*7919);
  const palette=palettes[day%palettes.length];
  const blooms:Bloom[]=[];
  const count=17+(day%7);
  for(let i=0;i<count;i++){
    const t=i/(count-1);
    const x=150+(rand()-.5)*118;
    const y=112+rand()*112+(t-.5)*15;
    blooms.push({x,y,size:12+rand()*9,petals:5+Math.floor(rand()*5),color:palette[Math.floor(rand()*4)],center:palette[4],shape:Math.floor(rand()*5),rotation:Math.floor(rand()*360),stem:Math.floor(rand()*3)});
  }
  return {day:day+1,palette,blooms,wrap:['#f5d8bd','#e8d6ef','#d7e9df','#f2d6dc','#d9e4f4','#f2e6c6'][day%6],ribbon:palette[(day+3)%4],greenery:['#397b51','#4c8759','#527d43','#3f765f'][day%4]};
}
function Flower({bloom}:{bloom:Bloom}){
  const petals=Array.from({length:bloom.petals},(_,i)=>i);
  return <g transform={`translate(${bloom.x} ${bloom.y}) rotate(${bloom.rotation})`}>
    {bloom.shape===0&&petals.map(i=><ellipse key={i} cx="0" cy={-bloom.size*.57} rx={bloom.size*.25} ry={bloom.size*.58} fill={bloom.color} transform={`rotate(${i*360/bloom.petals})`}/> )}
    {bloom.shape===1&&petals.map(i=><path key={i} d={`M0 0 C ${-bloom.size*.5} ${-bloom.size*.35} ${-bloom.size*.34} ${-bloom.size} 0 ${-bloom.size*.95} C ${bloom.size*.34} ${-bloom.size} ${bloom.size*.5} ${-bloom.size*.35} 0 0Z`} fill={bloom.color} transform={`rotate(${i*360/bloom.petals})`}/> )}
    {bloom.shape===2&&petals.map(i=><path key={i} d={`M0 0 Q ${-bloom.size*.7} ${-bloom.size*.55} 0 ${-bloom.size} Q ${bloom.size*.7} ${-bloom.size*.55} 0 0Z`} fill={bloom.color} transform={`rotate(${i*360/bloom.petals})`}/> )}
    {bloom.shape===3&&petals.map(i=><ellipse key={i} cx="0" cy={-bloom.size*.55} rx={bloom.size*.17} ry={bloom.size*.55} fill={bloom.color} transform={`rotate(${i*360/bloom.petals})`}/> )}
    {bloom.shape===4&&petals.map(i=><circle key={i} cx={Math.cos(i*2*Math.PI/bloom.petals)*bloom.size*.48} cy={Math.sin(i*2*Math.PI/bloom.petals)*bloom.size*.48} r={bloom.size*.42} fill={bloom.color}/> )}
    <circle r={bloom.size*.2} fill={bloom.center}/><circle r={bloom.size*.075} fill="#fff7d7" opacity=".8"/>
  </g>;
}

export function getDailyBouquetDay(date=new Date()):number{
  const start=Date.UTC(date.getFullYear(),0,1);
  const current=Date.UTC(date.getFullYear(),date.getMonth(),date.getDate());
  return Math.floor((current-start)/86400000)%365;
}

export default function DailyFlowerBouquet(){
  const design=useMemo(()=>makeDesign(getDailyBouquetDay()),[]);
  return <svg className="sms-daily-flower-art" viewBox="0 0 300 310" role="img" aria-label={`Original daily flower bouquet design ${design.day} of 365`} data-bouquet-day={design.day}>
    <defs><linearGradient id="sms-wrap-gradient" x1="0" x2="1" y1="0" y2="1"><stop offset="0" stopColor="#fff" stopOpacity=".72"/><stop offset="1" stopColor={design.wrap}/></linearGradient><filter id="sms-bouquet-shadow"><feDropShadow dx="0" dy="5" stdDeviation="5" floodColor="#52384b" floodOpacity=".18"/></filter></defs>
    <ellipse cx="150" cy="277" rx="92" ry="12" fill="#79566b" opacity=".12"/>
    <g filter="url(#sms-bouquet-shadow)">
      {design.blooms.map((b,i)=><g key={i}><path d={`M150 246 Q ${b.x+(i%2?18:-18)} 186 ${b.x} ${b.y+8}`} fill="none" stroke={design.greenery} strokeWidth="2.6" strokeLinecap="round"/><path d={`M${(150+b.x)/2} ${(246+b.y)/2+12} q -19 -17 -29 -2 q 17 17 29 2`} fill={design.greenery} opacity=".85"/></g>)}
      {design.blooms.map((b,i)=><Flower key={i} bloom={b}/>)}
      <path d="M77 205 Q150 229 223 205 L199 278 Q150 300 101 278Z" fill="url(#sms-wrap-gradient)" stroke="#ffffff" strokeWidth="2"/>
      <path d="M77 205 Q150 248 223 205" fill="none" stroke="#ffffff" strokeWidth="2" opacity=".9"/>
      <path d="M150 235 C130 218 117 238 137 250 C143 254 148 248 150 244 C152 248 157 254 163 250 C183 238 170 218 150 235Z" fill={design.ribbon} stroke="#fff" strokeWidth="1.5"/>
      <path d="M139 249 L126 276 L149 263 L151 244Z" fill={design.ribbon} opacity=".9"/><path d="M161 249 L174 276 L151 263 L149 244Z" fill={design.ribbon} opacity=".75"/>
    </g>
    <g fill="none" stroke="#fff" strokeWidth="1.2" opacity=".7"><path d="M91 217l19 51M209 217l-19 51"/><path d="M110 231q40 17 80 0"/></g>
  </svg>;
}
