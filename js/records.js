/* Calendar Check: the shape of the records, with no screen or network code (tests/ runs this file on its own).

   In the app:  {meds:[...], days:{'YYYY-MM-DD':{doses,prn,bp,bpx,cnt,note}}}
     doses['medId|AM'] = {at, held?, why?, p?}      prn[id] = {med, at, why?, p?}
     cnt[medId] = {c, p}  (total is c + p; p came from the old phone app)
     bp[slot] = the reading shown, {sys, dia, pulse, time, id, u, p?, ig?}
     bpx[slot] = every reading in that slot, only when devices entered more than one at the same time
   In the cloud:  one document per medicine and one per day. In a day document each dose, count and reading is
     its own field, so two devices can change the same day, even offline, without undoing each other.
     Readings are stored as bp.<slot>.<reading id>: if two devices fill one slot, both are kept until someone picks. */
export const BPS=[['morning','Morning','08:00'],['midday','Midday','14:00'],['evening','Evening','20:00']];
export const isDate=s=>typeof s==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(s);
export const clone=x=>JSON.parse(JSON.stringify(x));
export const emptyRecords=()=>({meds:[],days:{}});
const newId=()=>Math.random().toString(36).slice(2,9)+Date.now().toString(36).slice(-5);

/* ---------- backup files (same format as Version 12) ---------- */
export function valid(d){return d&&d.v===1&&Array.isArray(d.meds)&&d.days&&typeof d.days==='object'}
export const lim=x=>x!=null&&x!==''&&Number.isFinite(+x)&&+x>0&&+x<400?Math.round(+x):null;
export function norm(d){
  const meds=d.meds.filter(m=>m&&typeof m.id==='string'&&Array.isArray(m.versions)&&m.versions.length).map(m=>({id:m.id,name:String(m.name||''),purpose:String(m.purpose||''),...(m.cat==='supp'?{cat:'supp'}:{}),versions:m.versions.filter(v=>v&&isDate(v.from)).map(v=>v.off?{from:v.from,off:true}:{from:v.from,strength:String(v.strength||''),am:!!v.am,amQty:String(v.amQty||''),pm:!!(v.pm||v.bed),pmQty:String(v.pmQty||(v.pm?'':v.bedQty)||''),mid:!!v.mid,midQty:String(v.midQty||''),prn:!!v.prn,prnQty:String(v.prnQty||''),holdSys:lim(v.holdSys),holdDia:lim(v.holdDia),holdPulse:lim(v.holdPulse),days:Array.isArray(v.days)?v.days.filter(n=>Number.isInteger(n)&&n>=0&&n<7):[],notes:String(v.notes||''),...(v.cnt?{cnt:true}:{})}).sort((a,b)=>a.from<b.from?-1:1)})).filter(m=>m.versions.length);
  const days={};
  for(const [k,v] of Object.entries(d.days)){ if(!isDate(k)||!v||typeof v!=='object')continue;
    const o={};
    if(v.doses&&typeof v.doses==='object'){o.doses={};for(let [dk,dv] of Object.entries(v.doses)){if(dk.endsWith('|BED')){dk=dk.slice(0,-4)+'|PM';if(v.doses[dk])continue}if(dv&&typeof dv==='object'){o.doses[dk]={at:typeof dv.at==='string'?dv.at:null};if(dv.held)o.doses[dk].held=true;if(typeof dv.why==='string'&&dv.why)o.doses[dk].why=dv.why;if(dv.p)o.doses[dk].p=1}}}
    if(v.bp&&typeof v.bp==='object'){o.bp={};for(const [sk] of BPS){const r=v.bp[sk];if(r&&Number.isFinite(+r.sys)&&Number.isFinite(+r.dia)){o.bp[sk]={sys:+r.sys,dia:+r.dia,pulse:Number.isFinite(+r.pulse)&&r.pulse!==null&&r.pulse!==''?+r.pulse:null,time:typeof r.time==='string'?r.time:''};if(r.p)o.bp[sk].p=1;if(typeof r.ig==='string')o.bp[sk].ig=r.ig}}}
    if(v.prn&&typeof v.prn==='object'){o.prn={};for(const [ek,ev] of Object.entries(v.prn)){if(ev&&typeof ev==='object'&&typeof ev.med==='string'){o.prn[ek]={med:ev.med,at:typeof ev.at==='string'?ev.at:null};if(typeof ev.why==='string'&&ev.why)o.prn[ek].why=ev.why;if(ev.p)o.prn[ek].p=1}}}
    if(v.cnt&&typeof v.cnt==='object'){o.cnt={};for(const [mk,mv] of Object.entries(v.cnt))if(mv&&typeof mv==='object'){const c=Math.trunc(+mv.c)||0,p=Math.max(0,Math.trunc(+mv.p)||0);if(c||p)o.cnt[mk]={c,p}}if(!Object.keys(o.cnt).length)delete o.cnt}
    if(typeof v.note==='string'&&v.note)o.note=v.note;
    days[k]=o;}
  return {meds,days};
}
export function exportRecords(S,date){return {v:1,...norm(S),lastBackup:date,schedHash:null}}
/* A backup has no reading ids; save() gives each one an id. */
export const toShared=nd=>({meds:nd.meds,days:nd.days});

/* Adds what is in the file but not here. What is already here always wins. */
export function mergeRecords(S,file){
  const next=clone(S),added={meds:0,matched:0,entries:0,days:0},map={},key=s=>s.trim().toLowerCase();
  const ids=new Set(next.meds.map(m=>m.id)),names=new Map(S.meds.map(m=>[key(m.name),m.id])),fileIds=new Set(file.meds.map(m=>m.id));
  for(const m of file.meds){const same=names.get(key(m.name));
    if(ids.has(m.id))map[m.id]=m.id;
    else if(same&&!fileIds.has(same)){map[m.id]=same;added.matched++}
    else{map[m.id]=m.id;next.meds.push(clone(m));ids.add(m.id);added.meds++}}
  const to=id=>map[id]||id;
  for(const [date,d] of Object.entries(file.days)){const o=next.days[date]||{};let n=0;
    const put=(part,k,v)=>{const q=o[part]||(o[part]={});if(q[k]===undefined){q[k]=clone(v);n++}};
    for(const [k,v] of Object.entries(d.doses||{})){const [id,slot]=k.split('|');put('doses',to(id)+'|'+slot,v)}
    for(const [k,v] of Object.entries(d.prn||{}))put('prn',k,{...v,med:to(v.med)});
    for(const [k,v] of Object.entries(d.cnt||{}))put('cnt',to(k),v);
    for(const [k,v] of Object.entries(d.bp||{}))put('bp',k,v);
    if(d.note&&!o.note){o.note=d.note;n++}
    if(n){next.days[date]=o;added.entries+=n;added.days++}}
  return {next,added};
}

/* ---------- readings ---------- */
export function bpEntries(day,slot){return day.bpx?.[slot]||(day.bp?.[slot]?[day.bp[slot]]:[])}
const bpSame=(a,b)=>a.sys===b.sys&&a.dia===b.dia&&(a.pulse??null)===(b.pulse??null)&&a.time===b.time;
/* Readings from different devices that disagree, or null */
export function bpClash(day,slot){const l=bpEntries(day,slot);return l.length>1&&l.some(x=>!bpSame(x,l[0]))?l:null}

/* ---------- cloud documents <-> app ---------- */
export function fromCloud(medDocs,dayDocs){
  const plain={v:1,meds:medDocs,days:{}},lists={};
  for(const [date,d] of Object.entries(dayDocs)){const bp={};
    for(const [slot] of BPS){const l=Object.entries(d.bp?.[slot]||{}).filter(([,r])=>r&&typeof r==='object').map(([id,r])=>({...r,id})).sort((a,b)=>(a.u||0)-(b.u||0)||(a.id<b.id?-1:1));
      if(l.length){bp[slot]=l[l.length-1];(lists[date]=lists[date]||{})[slot]=l}}
    plain.days[date]={...d,bp}}
  const S=norm(plain);
  for(const [date,d] of Object.entries(S.days)){
    for(const [slot,l] of Object.entries(lists[date]||{})){if(!d.bp?.[slot])continue;const last=l[l.length-1];Object.assign(d.bp[slot],{id:last.id,u:last.u||0});
      if(l.length>1)(d.bpx=d.bpx||{})[slot]=l.map(r=>r===last?d.bp[slot]:r)}
    for(const k of ['doses','prn','bp','cnt'])if(d[k]&&!Object.keys(d[k]).length)delete d[k];
    if(!Object.keys(d).length)delete S.days[date]}
  S.meds.sort((a,b)=>a.id<b.id?-1:1);
  return sortKeys(S);
}
function sortKeys(x){if(Array.isArray(x))return x.map(sortKeys);if(x&&typeof x==='object')return Object.fromEntries(Object.keys(x).sort().map(k=>[k,sortKeys(x[k])]));return x}
export const eq=(a,b)=>JSON.stringify(sortKeys(a))===JSON.stringify(sortKeys(b));

/* What changed between two copies, as small writes:
   {doc:'meds', id, set:{...}} | {doc:'meds', id, del:true} | {doc:'days', id, fields:[{path:[...], set|del|add}]}
   New readings in next get their id and time stamp here. */
export function diffRecords(base,next){
  const ops=[],was=new Map(base.meds.map(m=>[m.id,m])),now=new Set(next.meds.map(m=>m.id));
  for(const m of next.meds)if(!was.has(m.id)||!eq(was.get(m.id),m))ops.push({doc:'meds',id:m.id,set:clone(m)});
  for(const id of was.keys())if(!now.has(id))ops.push({doc:'meds',id,del:true});
  for(const date of new Set([...Object.keys(base.days),...Object.keys(next.days)])){
    const a=base.days[date]||{},b=next.days[date]||{},fields=[];if(a!==b&&JSON.stringify(a)===JSON.stringify(b)&&!needsIds(b))continue;
    for(const part of ['doses','prn'])for(const k of new Set([...Object.keys(a[part]||{}),...Object.keys(b[part]||{})])){const x=a[part]?.[k],y=b[part]?.[k];
      if(!y)fields.push({path:[part,k],del:true});else if(!x||!eq(x,y))fields.push({path:[part,k],set:clone(y)})}
    for(const k of new Set([...Object.keys(a.cnt||{}),...Object.keys(b.cnt||{})])){const x=a.cnt?.[k]||{c:0,p:0},y=b.cnt?.[k]||{c:0,p:0};
      if(y.c!==x.c)fields.push({path:['cnt',k,'c'],add:y.c-x.c});if(y.p!==x.p)fields.push({path:['cnt',k,'p'],set:y.p})}
    for(const [slot] of BPS){const x=new Map(bpEntries(a,slot).map(r=>[r.id,r])),y=bpEntries(b,slot),keep=new Set();
      for(const r of y){if(!r.id){r.id=newId();r.u=Date.now()}keep.add(r.id);const {id,...v}=r;if(!x.has(id)||!eq(x.get(id),r))fields.push({path:['bp',slot,id],set:clone(v)})}
      for(const id of x.keys())if(!keep.has(id))fields.push({path:['bp',slot,id],del:true})}
    if((a.note||'')!==(b.note||''))fields.push(b.note?{path:['note'],set:b.note}:{path:['note'],del:true});
    if(fields.length)ops.push({doc:'days',id:date,fields});
  }
  return ops;
}
const needsIds=d=>Object.values(d.bp||{}).some(r=>!r.id);
