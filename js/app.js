/* Calendar Check: the screens. Records come from js/cloud.js; their shape is in js/records.js. */
import {BPS,emptyRecords,clone,valid,norm,toShared,exportRecords,mergeRecords,diffRecords,bpEntries,bpClash,eq,isDate,lim} from './records.js';
import {Cloud} from './cloud.js';
const SECKEY='calcheck-collapsed';
const SLOTS=[['AM','Morning'],['MID','Midday'],['PM','Evening']];
const SLOTN={AM:'Morning',MID:'Midday',PM:'Evening',PRN:'As needed'};
const WD=['Sun','Mon','Tue','Wed','Thu','Fri','Sat'];
const DAY=864e5;
const $=id=>document.getElementById(id);
const pad=n=>String(n).padStart(2,'0');
const ymd=d=>d.getFullYear()+'-'+pad(d.getMonth()+1)+'-'+pad(d.getDate());
const parse=s=>{const [y,m,d]=s.split('-').map(Number);return new Date(y,m-1,d)};
const addDays=(s,n)=>{const d=parse(s);d.setDate(d.getDate()+n);return ymd(d)};
const today=()=>ymd(new Date());
const fmt=(s,o)=>parse(s).toLocaleDateString(undefined,o);
const fmtLong=s=>fmt(s,{weekday:'long',month:'long',day:'numeric'});
const fmtMed=s=>fmt(s,{month:'short',day:'numeric',year:'numeric'});
const fmtShort=s=>fmt(s,{month:'short',day:'numeric'});
const fmtTime=hm=>{if(!hm)return'';const [h,m]=hm.split(':').map(Number);return new Date(2000,0,1,h,m).toLocaleTimeString(undefined,{hour:'numeric',minute:'2-digit'})};
const nowHM=()=>{const d=new Date();return pad(d.getHours())+':'+pad(d.getMinutes())};
const uid=()=>Math.random().toString(36).slice(2,9)+Date.now().toString(36).slice(-5);
const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));

/* ---------- records (shared by every device through js/cloud.js) ----------
   S is what the screen shows. base is the copy S was built from, so save() sends only what this
   screen changed. Changes from other devices wait in incoming until nothing is being typed or chosen. */
let S=emptyRecords(),base=emptyRecords(),incoming=null,loaded=false,sync={state:'connecting',pending:false,error:''};
function dayObj(date){return S.days[date]||(S.days[date]={})}
function tidy(date){const d=S.days[date];if(!d)return;if(d.doses&&!Object.keys(d.doses).length)delete d.doses;if(d.bpx)for(const k of Object.keys(d.bpx))if(!d.bp||!d.bp[k])delete d.bpx[k];if(d.bpx&&!Object.keys(d.bpx).length)delete d.bpx;if(d.bp&&!Object.keys(d.bp).length)delete d.bp;if(d.prn&&!Object.keys(d.prn).length)delete d.prn;if(d.cnt){for(const k of Object.keys(d.cnt))if(!d.cnt[k].c&&!d.cnt[k].p)delete d.cnt[k];if(!Object.keys(d.cnt).length)delete d.cnt}if(!d.note)delete d.note;if(!Object.keys(d).length)delete S.days[date]}
function save(){const ops=diffRecords(base,S);base=clone(S);if(ops.length)Cloud.commit(ops);renderBanner()}
function uiBusy(){return !!(document.querySelector('dialog[open]')||editBP||!$('report').hidden||notePending)}
function applyIncoming(){if(!incoming||(loaded&&uiBusy()))return;const next=incoming;incoming=null;
  const same=loaded&&eq(next,base);loaded=true;if(same)return;
  S=next;base=clone(S);renderBanner();
  const f=document.activeElement,id=f&&f.id,at=id==='dayNote'?[f.selectionStart,f.selectionEnd]:null;
  renderView();if(id&&document.activeElement!==$(id)&&$(id)){$(id).focus({preventScroll:true});if(at)$(id).setSelectionRange(at[0],at[1])}}

/* ---------- schedule logic ---------- */
function versionOn(m,date){let v=null;for(const x of m.versions){if(x.from<=date)v=x;else break}return v}
function scheduled(date){
  const wd=parse(date).getDay(),out=[];
  for(const m of sortedMeds()){const v=versionOn(m,date);if(!v||v.off)continue;if(v.days.length&&!v.days.includes(wd))continue;
    if(v.am)out.push({m,v,slot:'AM'});if(v.mid)out.push({m,v,slot:'MID'});if(v.pm)out.push({m,v,slot:'PM'})}
  return out;
}
const HOLD_MIN=60;
const isSup=m=>m.cat==='supp';
// Doses logged on a past day get no time instead of the current clock time
const stampFor=day=>day===today()?nowHM():null;
const logMsg=(verb,at)=>at?verb+' at '+fmtTime(at):verb+'. Tap “Add time” if you know when.';
const SECS=['AM','MID','PM','PRN'];
let shut=new Set();try{const a=JSON.parse(localStorage.getItem(SECKEY)||'[]');if(Array.isArray(a))shut=new Set(a.filter(x=>SECS.includes(x)))}catch(e){}
function saveShut(){try{localStorage.setItem(SECKEY,JSON.stringify([...shut]))}catch(e){}}
function secHead(id,label,cnt,cls,btns){const open=!shut.has(id);return '<div class="slotHead"><h3><button type="button" class="secBtn" data-sec="'+id+'" aria-expanded="'+open+'"><span class="chev" aria-hidden="true">▾</span><span>'+label+'</span>'+(cnt?'<span class="cnt '+cls+'">'+cnt+'</span>':'')+'</button></h3>'+(open?btns:'')+'</div>'}
function secAllBtn(ids){if(ids.length<2)return'';const any=ids.some(i=>!shut.has(i));return '<div class="secAll"><button class="btn sm" type="button" data-secall="'+(any?'shut':'open')+'">'+(any?'Collapse all':'Expand all')+'</button></div>'}
function secClick(b,redraw){let q;if(b.dataset.sec){const i=b.dataset.sec;shut.has(i)?shut.delete(i):shut.add(i);q='[data-sec="'+i+'"]'}else if(b.dataset.secall){shut=new Set(b.dataset.secall==='shut'?SECS:[]);q='[data-secall]'}else return false;saveShut();redraw();const el=document.querySelector(q);el&&el.focus({preventScroll:true});return true}
function secItems(sch,id){const l=sch.filter(s=>s.slot===id);return l.filter(s=>!isSup(s.m)).concat(l.filter(s=>isSup(s.m)))}
function pickReading(sk,old,rec,use){const label=BPS.find(x=>x[0]===sk)[1].toLowerCase();$('bdTitle').textContent='There’s already '+(label==='evening'?'an ':'a ')+label+' reading';
  const card=(t,r)=>'<small>'+t+'</small><b>'+esc(r.sys+'/'+r.dia)+'</b><small>'+(r.pulse!=null?'Pulse '+esc(r.pulse)+' · ':'')+esc(fmtTime(r.time))+'</small>';
  $('bdOld').innerHTML=card('Keep the one already entered',old);$('bdNew').innerHTML=card('Replace it with the new one',rec);
  $('bdNote').textContent='Hold limits are checked against the reading you choose, and it has to be from the last '+HOLD_MIN+' minutes.';
  $('bdOld').onclick=()=>{$('bpDlg').close();use(false)};$('bdNew').onclick=()=>{$('bpDlg').close();use(true)};$('bpDlg').showModal()}
$('bdBack').onclick=()=>$('bpDlg').close();
function limitsOf(v){return v&&(v.holdSys||v.holdDia||v.holdPulse)?{sys:v.holdSys,dia:v.holdDia,pulse:v.holdPulse}:null}
function limText(L){const p=[];if(L.sys)p.push('systolic below '+L.sys);if(L.dia)p.push('diastolic below '+L.dia);if(L.pulse)p.push('pulse below '+L.pulse);return 'Hold if '+p.join(' or ')}
function bpList(day){const out=[];for(const d of [addDays(day,-1),day]){for(const [sk,label,def] of BPS)for(const r of bpEntries(S.days[d]||{},sk)){const [hh,mm]=(r.time||def).split(':').map(Number),dt=parse(d);dt.setHours(hh,mm);out.push(Object.assign({},r,{t:+dt,date:d,slot:label}))}}return out.sort((a,b)=>a.t-b.t)}
function readTxt(r){return r.sys+'/'+r.dia+(r.pulse!=null?', pulse '+r.pulse:'')+' at '+fmtTime(r.time)}
function checkFor(v,day){const L=limitsOf(v);if(!L)return null;
  if(day!==today())return {kind:'past',L};
  const now=Date.now(),rs=bpList(day).filter(r=>r.t>=now-HOLD_MIN*6e4&&r.t<=now+5*6e4),r=rs[rs.length-1];
  if(!r)return {kind:'none',L};
  if(L.pulse&&r.pulse==null)return {kind:'nopulse',L,r};
  const why=[];if(L.sys&&r.sys<L.sys)why.push('Systolic '+r.sys+' is below '+L.sys);if(L.dia&&r.dia<L.dia)why.push('Diastolic '+r.dia+' is below '+L.dia);if(L.pulse&&r.pulse<L.pulse)why.push('Pulse '+r.pulse+' is below '+L.pulse);
  return {kind:why.length?'hold':'ok',L,r,why}}
function chkLine(c){if(!c)return'';
  if(c.kind==='ok')return '<span class="hchk ok">✓ OK to give: '+esc(readTxt(c.r))+'</span>';
  if(c.kind==='hold')return '<span class="hchk hold">Hold suggested: '+esc(c.why.join('; '))+'</span>';
  if(c.kind==='none')return '<span class="hchk need">Take BP and pulse first (none in the last '+HOLD_MIN+' min)</span>';
  if(c.kind==='nopulse')return '<span class="hchk need">Latest reading has no pulse</span>';
  return '<span class="hchk info">'+esc(limText(c.L))+'</span>'}
function slotNow(){const h=new Date().getHours();return h<11?'morning':h<17?'midday':'evening'}
let holdCtx=null,bpFresh=null;
function openHold(ctx){holdCtx=ctx;const c=ctx.c;
  $('hdTitle').textContent=ctx.name;$('hdLimit').textContent=limText(c.L)+'.';
  const st=$('hdState');st.className='hstate '+({ok:'ok',hold:'hold',none:'need',nopulse:'need',past:'info'}[c.kind]);
  st.textContent=c.kind==='hold'?c.why.join('. ')+'. Reading: '+readTxt(c.r)+'.':c.kind==='none'?'No blood pressure reading in the last '+HOLD_MIN+' minutes. Take one before giving this dose.':c.kind==='nopulse'?'The latest reading ('+c.r.sys+'/'+c.r.dia+' at '+fmtTime(c.r.time)+') has no pulse. Add the pulse before giving this dose.':'This is a past day, so there is no live check. Record what happened.';
  const B=(id,label,pri)=>'<button class="btn'+(pri?' pri':'')+'" type="button" data-h="'+id+'">'+label+'</button>';
  $('hdActs').innerHTML=c.kind==='hold'?B('cancel','Cancel')+B('give','Give anyway')+B('hold','Hold dose',1):c.kind==='past'?B('cancel','Cancel')+B('hold','Mark held')+B('give','Mark taken',1):B('cancel','Cancel')+B('hold','Hold dose')+B('give','Give anyway')+(ctx.canAdd?B('add','Add reading now',1):'');
  $('holdDlg').showModal()}
$('hdActs').addEventListener('click',e=>{const b=e.target.closest('[data-h]');if(!b)return;const a=b.dataset.h,ctx=holdCtx;holdCtx=null;$('holdDlg').close();if(!ctx)return;
  const c=ctx.c,why=c.kind==='hold'?c.why.join('; '):c.kind==='none'?'No reading in the last '+HOLD_MIN+' min':c.kind==='nopulse'?'No pulse in latest reading':'';
  if(a==='give')ctx.record({at:stampFor(ctx.day),...(c.kind==='past'?{}:{why:'Given despite: '+why})});
  else if(a==='hold')ctx.record({at:stampFor(ctx.day),held:true,why:why||'Held'});
  else if(a==='add'){editBP=slotNow();bpFresh=editBP;bpErr={};renderDay();const f=$('bs-'+editBP);f&&f.scrollIntoView({block:'center'})}});
// Tablet counters: c is counted in this app, p came from the old phone app
const tabs=n=>n===1?'tablet':'tablets';
function cntRow(m,v,n,extra,fut){return '<div class="prn"><div class="grow"><span class="nm">'+esc(m.name)+(m.purpose?' <span class="rsn">('+esc(m.purpose)+')</span>':'')+'</span><span class="dt">'+['Supplement',v.strength,v.notes,extra].filter(Boolean).map(esc).join(' · ')+'</span></div>'+(fut?'':'<div class="cntCtl"><button type="button" data-cnt="-1" data-mid="'+esc(m.id)+'" aria-label="One fewer '+esc(m.name)+'"'+(n?'':' disabled')+'>−</button><div class="cntN" aria-live="polite">'+n+'<small>'+tabs(n)+'</small></div><button type="button" class="plus" data-cnt="1" data-mid="'+esc(m.id)+'" aria-label="One more '+esc(m.name)+'">+</button></div>')+'</div>'}
function cntFocus(mid,s){const f=[...document.querySelectorAll('[data-cnt="'+s+'"]')].find(x=>x.dataset.mid===mid);if(f&&!f.disabled)f.focus({preventScroll:true})}
function cntMeds(date){return sortedMeds().map(m=>({m,v:versionOn(m,date)})).filter(x=>x.v&&!x.v.off&&x.v.cnt)}
function cntOf(date,id){const e=S.days[date]?.cnt?.[id];return e?Math.max(0,(e.c||0)+(e.p||0)):0}
function cntSum(id,start,end){let n=0;for(const d of Object.keys(S.days))if(d>=start&&d<=end)n+=cntOf(d,id);return n}
function cntHTML(fut){return cntMeds(sel).map(({m,v})=>{const w=cntSum(m.id,addDays(sel,-6),sel);return cntRow(m,v,cntOf(sel,m.id),fut?'Counted when taken':(sel===today()?'Last 7 days: ':'7 days to this date: ')+w+' '+tabs(w),fut)}).join('')}
function prnMeds(date){const out=[];for(const m of sortedMeds()){const v=versionOn(m,date);if(v&&!v.off&&v.prn)out.push({m,v})}return out}
function prnOf(date){return S.days[date]?.prn||{}}
function sortedMeds(){return S.meds.slice().sort((a,b)=>a.name.localeCompare(b.name))}
function taken(date,m,slot){return S.days[date]?.doses?.[m.id+'|'+slot]}
function heldN(date,sch){return sch.filter(x=>taken(date,x.m,x.slot)?.held).length}
function dayStats(date){const sch=scheduled(date);let t=0;for(const s of sch)if(taken(date,s.m,s.slot))t++;return {n:sch.length,t}}
function trackStart(){let s=null;for(const m of S.meds){const f=m.versions[0].from;if(!s||f<s)s=f}return s}
function status(date){const t=today();if(date>t)return'future';const {n,t:k}=dayStats(date);if(!n)return'none';if(k===n)return'all';if(k===0)return date===t?'pending':'missed';return'part'}
function doseText(v,slot){const q={AM:v.amQty,MID:v.midQty,PM:v.pmQty,PRN:v.prnQty}[slot];return [v.strength,q].filter(Boolean).join(' · ')}
function daysText(v){return v.days.length&&v.days.length<7?v.days.slice().sort().map(d=>WD[d]).join(', '):'Every day'}
function bpOf(date){return S.days[date]?.bp||{}}

/* ---------- UI state ---------- */
let bpAll=false,tab='log', sel=today(), calMonth=sel.slice(0,7), bpN=7, compN=7, editBP=null, bpErr={};

/* ---------- banner ---------- */
function renderBanner(){
  const b=$('banner'),show=(cls,html)=>{b.className=cls;b.hidden=false;b.innerHTML='<div class="wrap">'+html+'</div>'};
  if(sync.error)return show('err','<span style="flex:1">'+esc(sync.error)+'</span>');
  if(sync.state==='offline')return show('warn','<span style="flex:1">Not connected. Entries are kept on this device and sync when the connection returns. <b>Doses logged on another device may not show here yet.</b></span>');
  if(abNeed&&AB.on){show('warn','<span style="flex:1">'+(abFail?'Today\u2019s backup couldn\u2019t be saved. Choose the backup file again.':'Today\u2019s backup hasn\u2019t been saved yet. Click to let the browser save it to \u201c'+esc(AB.name)+'\u201d.')+'</span><button class="btn sm pri" type="button" id="bannerAB">'+(abFail?'Fix backup':'Save today\u2019s backup')+'</button>');$('bannerAB').onclick=()=>abFail?openBackup():runAuto(true);return}
  b.hidden=true;
}
function renderSync(){const c=$('syncChip'),s=sync.error?'err':sync.state==='offline'?'off':sync.state==='connecting'?'wait':sync.pending?'wait':'ok';
  c.className='sync '+s;c.textContent={err:'Not saving',off:'Offline',wait:sync.state==='connecting'?'Updating\u2026':'Saving\u2026',ok:'\u2713 Synced'}[s]}

/* ---------- tabs ---------- */
function show(t){tab=t;for(const btn of document.querySelectorAll('#tabs button'))btn.setAttribute('aria-selected',btn.dataset.tab===t);for(const v of document.querySelectorAll('.view'))v.hidden=v.id!=='v-'+t;renderView();scrollTo(0,0)}
document.querySelectorAll('#tabs button').forEach(b=>b.addEventListener('click',()=>show(b.dataset.tab)));
function renderView(){if(tab==='log'){renderCal();renderDay()}else if(tab==='meds')renderMeds();else if(tab==='bp')renderBP();else renderComp()}

/* ---------- calendar ---------- */
function renderCal(){
  const [y,m]=calMonth.split('-').map(Number);
  const first=new Date(y,m-1,1),n=new Date(y,m,0).getDate(),t=today();
  $('calTitle').textContent=first.toLocaleDateString(undefined,{month:'long',year:'numeric'});
  let h='';for(let i=0;i<first.getDay();i++)h+='<div></div>';
  for(let d=1;d<=n;d++){const ds=calMonth+'-'+pad(d),st=status(ds),{n:sn,t:tk}=dayStats(ds),bpc=Object.keys(bpOf(ds)).length;
    const ic={all:'✓',part:'½',missed:'✕'}[st]||'';
    const lab=fmtLong(ds)+(sn&&st!=='future'?', '+tk+' of '+sn+' doses taken or held':'')+(bpc?', '+bpc+' blood pressure reading'+(bpc>1?'s':''):'');
    h+='<button type="button" class="cell '+st+(ds===t?' today':'')+(ds===sel?' sel':'')+'" data-d="'+ds+'" aria-label="'+esc(lab)+'"'+(ds===sel?' aria-current="date"':'')+'>'+(bpc?'<i class="bpdot"></i>':'')+d+'<span class="ic">'+ic+'</span></button>'}
  $('calGrid').innerHTML=h;
}
$('calGrid').addEventListener('click',e=>{const c=e.target.closest('.cell');if(!c)return;sel=c.dataset.d;editBP=null;bpErr={};renderCal();renderDay();if(innerWidth<900)$('dayPanel').scrollIntoView({behavior:'smooth',block:'start'})});
$('calPrev').onclick=()=>{calMonth=ymd(new Date(+calMonth.slice(0,4),+calMonth.slice(5)-2,1)).slice(0,7);renderCal()};
$('calNext').onclick=()=>{calMonth=ymd(new Date(+calMonth.slice(0,4),+calMonth.slice(5),1)).slice(0,7);renderCal()};
function goDay(d){sel=d;calMonth=d.slice(0,7);editBP=null;bpErr={};if(tab!=='log')show('log');else{renderCal();renderDay()}}

/* ---------- day panel ---------- */
let noteTimer=null,notePending=null;
function flushNote(){if(!notePending)return;clearTimeout(noteTimer);const [d,v]=notePending;notePending=null;dayObj(d).note=v;tidy(d);save()}
function renderDay(){
  flushNote();
  const t=today(),fut=sel>t,sch=scheduled(sel),{n,t:k}=dayStats(sel);
  let h='<div class="card"><div class="dayHead"><h2>'+esc(fmtLong(sel))+'</h2><button class="icon" type="button" id="dPrev" aria-label="Previous day">‹</button><button class="icon" type="button" id="dNext" aria-label="Next day">›</button>'+(sel!==t?'<button class="btn sm" type="button" id="dToday">Today</button>':'<span class="chip">Today</span>')+'</div>';
  if(!S.meds.length){h+='<div class="empty" style="margin-top:16px"><p style="margin-top:0"><b>No medications yet.</b> Add each medicine with its dose and when it\u2019s taken.</p><button class="btn pri" type="button" id="dAdd">+ Add medication</button></div>'}
  else if(!n&&!cntMeds(sel).length){h+=prnMeds(sel).length?prnHTML(fut):'<p class="prog muted">No doses scheduled on this day.</p>'}
  else{const cl=cntMeds(sel);
    if(n)h+='<div class="prog">'+(fut?'Scheduled: '+n+' dose'+(n>1?'s':'')+' (you can log doses once the day arrives)':k+' of '+n+' doses '+(heldN(sel,sch)?'done ('+heldN(sel,sch)+' held)':'taken'))+(fut?'':'<div class="bar"><i style="width:'+Math.round(k/n*100)+'%"></i></div>')+'</div>';
    h+=secAllBtn(SECS.filter(i=>i==='PRN'?prnMeds(sel).length:secItems(sch,i).length||(i==='PM'&&cl.length)));
    for(const [id,label] of [['AM','Morning (AM)'],['MID','Midday'],['PM','Evening (PM)']]){const items=secItems(sch,id),hc=id==='PM'&&cl.length;if(!items.length&&!hc)continue;
      const todo=items.filter(s=>!taken(sel,s.m,s.slot)).length;let btns='';
      if(!fut)for(const [sl,sn] of SLOTS){if(sl!==id)continue;const left=items.filter(s=>s.slot===sl&&!taken(sel,s.m,s.slot)&&(!limitsOf(s.v)||(checkFor(s.v,sel)||{}).kind==='ok')).length;
        if(left>1)btns+='<button class="btn sm" type="button" data-all="'+sl+'">Mark all taken</button>'}
      const ct=hc?cl.reduce((a,x)=>a+cntOf(sel,x.m.id),0):0;h+=secHead(id,label,!items.length?(ct?ct+' '+tabs(ct):''):fut?items.length+' dose'+(items.length>1?'s':''):todo?todo+' left':'✓ Done',fut||!items.length?'info':todo?'':'done',btns);
      if(shut.has(id))continue;
      const cx=hc?cntHTML(fut):'';
      for(const s of items){const slot=s.slot,tk=taken(sel,s.m,slot),key=s.m.id+'|'+slot;
        const c=tk||fut?null:checkFor(s.v,sel),hl=tk&&tk.held;
        h+='<div class="doseRow"><button type="button" class="dose'+(hl?' held':'')+'" data-dose="'+esc(key)+'" aria-pressed="'+!!tk+'"'+(fut?' disabled':'')+'><span class="ck" aria-hidden="true">'+(hl?'–':'✓')+'</span><span><span class="nm">'+esc(s.m.name)+(s.m.purpose?' <span class="rsn">('+esc(s.m.purpose)+')</span>':'')+'</span><span class="dt">'+esc([isSup(s.m)?'Supplement':'',doseText(s.v,slot)].filter(Boolean).join(' · '))+(s.v.notes?' · '+esc(s.v.notes):'')+'</span>'+(tk&&tk.why?'<span class="hchk '+(hl?'hold':'info')+'">'+esc(hl&&tk.why!=='Held'?'Held: '+tk.why:tk.why)+'</span>':chkLine(c))+'</span>'+(tk||fut?'':'<span class="st">Tap when taken</span>')+'</button>'+(tk?'<button type="button" class="tbtn'+(hl?' held':'')+'" data-time="'+esc('d:'+key)+'" aria-label="'+(hl?'Held':'Taken')+'. Change time for '+esc(s.m.name)+'"><small>'+(hl?'Held':'Taken')+'</small>'+(tk.at?esc(fmtTime(tk.at))+'<small>Change</small>':'Add time')+'</button>':'')+'</div>'}
      h+=cx}
    h+=prnHTML(fut)}
  h+='</div>';
  // blood pressure
  const bp=bpOf(sel);
  h+='<div class="card" style="margin-top:16px"><h3 style="font-size:20px;margin-bottom:10px">Blood pressure</h3>';
  if(fut)h+='<p class="muted" style="margin:0">Readings can be added once the day arrives.</p>';
  else{h+='<div class="bpGrid">';
    for(const [sk,label,def] of BPS){const r=bp[sk];
      h+='<div class="bpBox"><h4>'+label+'</h4>';
      const two=bpClash(S.days[sel]||{},sk);
      if(editBP!==sk&&two){h+='<p class="already">Two readings were entered on different devices. Which one is right?</p>'+two.map(x=>'<button class="pick" type="button" style="margin-top:8px" data-bpkeep="'+esc(sk+':'+x.id)+'"><small>Keep</small><b>'+esc(x.sys+'/'+x.dia)+'</b><small>'+(x.pulse!=null?'Pulse '+esc(x.pulse)+' · ':'')+esc(fmtTime(x.time))+'</small></button>').join('')}
      else if(editBP===sk){
        const fresh=bpFresh===sk,v=r&&!fresh?r:{};const tm=r&&!fresh?r.time:(sel===t?nowHM():def);
        h+='<form class="bpForm" data-bpf="'+sk+'" novalidate>'+(fresh&&r?'<p class="already full">Already entered: <b>'+esc(readTxt(r))+'</b>. After you save, you can keep it or replace it.</p>':'')+'<div><label for="bs-'+sk+'">Systolic</label><input type="number" inputmode="numeric" id="bs-'+sk+'" value="'+esc(v.sys??'')+'" placeholder="top"></div><div><label for="bd-'+sk+'">Diastolic</label><input type="number" inputmode="numeric" id="bd-'+sk+'" value="'+esc(v.dia??'')+'" placeholder="bottom"></div><div><label for="bp-'+sk+'">Pulse</label><input type="number" inputmode="numeric" id="bp-'+sk+'" value="'+esc(v.pulse??'')+'"></div><div><label for="bt-'+sk+'">Time</label><input type="time" id="bt-'+sk+'" value="'+esc(tm)+'"></div>'+'<p class="err full" style="margin:0" id="be-'+sk+'" hidden></p>'+'<div class="row full"><button class="btn pri sm" type="submit">Save</button><button class="btn sm" type="button" data-bpcancel="1">Cancel</button></div></form>';
      }else if(r){h+='<div class="bpVal">'+r.sys+'/'+r.dia+' <small>mmHg</small></div><div class="muted" style="font-size:14px">'+(r.pulse!=null?'Pulse '+r.pulse+' · ':'')+esc(fmtTime(r.time))+'</div><div class="row" style="margin-top:8px"><button class="btn sm" type="button" data-bpedit="'+sk+'">Edit</button><button class="btn sm danger" type="button" data-bpdel="'+sk+'">Delete</button></div>'}
      else h+='<button class="btn" type="button" style="width:100%" data-bpedit="'+sk+'">+ Add reading</button>';
      h+='</div>'}
    h+='</div>'}
  h+='</div>';
  // note
  h+='<div class="card" style="margin-top:16px"><label for="dayNote">Notes for this day <span class="muted">(optional)</span></label><textarea id="dayNote" rows="2" style="margin-top:6px" placeholder="e.g. evening dose taken late">'+esc(S.days[sel]?.note||'')+'</textarea></div>';
  $('dayPanel').innerHTML=h;
  $('dPrev').onclick=()=>goDay(addDays(sel,-1));$('dNext').onclick=()=>goDay(addDays(sel,1));
  if($('dToday'))$('dToday').onclick=()=>goDay(today());
  if($('dAdd'))$('dAdd').onclick=()=>openMed('add');
  if(editBP){const f=$('bs-'+editBP);if(f&&!bpErr[editBP])f.focus()}
}
function prnHTML(fut){const list=prnMeds(sel);if(!list.length)return'';const log=Object.entries(prnOf(sel)).filter(([,e])=>list.some(x=>x.m.id===e.med)).sort((a,b)=>(a[1].at||'')<(b[1].at||'')?-1:1);
  let h=secHead('PRN','As needed',log.length?log.length+' taken':'','info','');if(shut.has('PRN'))return h;
  for(const {m,v} of list){const mine=log.filter(([,e])=>e.med===m.id);
    h+='<div class="prn"><div class="grow"><span class="nm">'+esc(m.name)+(m.purpose?' <span class="rsn">('+esc(m.purpose)+')</span>':'')+'</span><span class="dt">'+esc(doseText(v,'PRN'))+(v.notes?' · '+esc(v.notes):'')+(mine.length?' · taken '+mine.length+'×':'')+'</span>'+(fut?'':chkLine(checkFor(v,sel)))+'</div>'+(fut?'':'<button class="btn sm pri" type="button" data-prnadd="'+esc(m.id)+'">'+(sel===today()?'+ Taken now':'+ Add dose')+'</button>');
    if(mine.length)h+='<div class="prnLog">'+mine.map(([id,e])=>'<span><button type="button" data-time="'+esc('p:'+id)+'" aria-label="Change time">'+(e.at?esc(fmtTime(e.at)):'Add time')+'</button><button type="button" class="x" data-prndel="'+esc(id)+'" aria-label="Remove this dose">×</button></span>').join('')+'</div>'+mine.filter(([,e])=>e.why).map(([,e])=>'<span class="hchk info" style="width:100%;margin:0">'+esc((e.at?fmtTime(e.at)+': ':'')+e.why)+'</span>').join('');
    h+='</div>'}
  return h}
let timeTarget=null;
function openTime(t){const [kind,...rest]=t.split(':'),id=rest.join(':'),day=sel;let e,name;
  if(kind==='d'){e=S.days[day]?.doses?.[id];const m=S.meds.find(x=>x.id===id.split('|')[0]);name=(m?m.name:'Dose')+' · '+SLOTN[id.split('|')[1]]}
  else{e=S.days[day]?.prn?.[id];const m=e&&S.meds.find(x=>x.id===e.med);name=(m?m.name:'Dose')+' · as needed'}
  if(!e)return;timeTarget={kind,id,day};$('tdSub').textContent=name+' · '+fmtLong(day);$('tdTime').value=e.at||stampFor(day)||'';$('timeDlg').showModal()}
$('tdCancel').onclick=()=>$('timeDlg').close();
$('timeForm').addEventListener('submit',ev=>{ev.preventDefault();const t=timeTarget,v=$('tdTime').value;if(!t||!/^\d{2}:\d{2}$/.test(v))return;
  const e=t.kind==='d'?S.days[t.day]?.doses?.[t.id]:S.days[t.day]?.prn?.[t.id];if(e){e.at=v;delete e.p}
  $('timeDlg').close();save();renderDay();toast('Time changed to '+fmtTime(v))});
$('dayPanel').addEventListener('focusout',e=>{if(e.target.id==='dayNote')flushNote()});
$('dayPanel').addEventListener('input',e=>{if(e.target.id!=='dayNote')return;notePending=[sel,e.target.value];clearTimeout(noteTimer);noteTimer=setTimeout(flushNote,400)});
$('dayPanel').addEventListener('click',e=>{
  const b=e.target.closest('button');if(!b)return;
  if(secClick(b,renderDay))return;
  if(b.dataset.dose){toggleDose(b.dataset.dose);return}
  if(b.dataset.time){openTime(b.dataset.time);return}
  if(b.dataset.cnt){const k=+b.dataset.cnt,mid=b.dataset.mid,n=cntOf(sel,mid);if(sel>today()||(k<0&&!n)||n+k>999)return;const o=dayObj(sel);o.cnt=o.cnt||{};const e=o.cnt[mid]=o.cnt[mid]||{c:0,p:0};if(k>0&&e.c+e.p<0)e.c=-e.p;e.c+=k;tidy(sel);save();renderDay();cntFocus(mid,b.dataset.cnt);return}
  if(b.dataset.prnadd){const day=sel,mid=b.dataset.prnadd,m=S.meds.find(x=>x.id===mid),v=m&&versionOn(m,day);
    const record=rec=>{if(rec.held){toast('Not given: '+(rec.why||'held'));return}const id=uid(),o=dayObj(day);o.prn=o.prn||{};o.prn[id]={med:mid,at:rec.at,...(rec.why?{why:rec.why}:{})};save();renderDay();toast(logMsg('Dose logged',rec.at),()=>{const q=S.days[day];if(q&&q.prn)delete q.prn[id];tidy(day);save();renderDay()})};
    const c=v?checkFor(v,day):null;if(!c||c.kind==='ok')record({at:stampFor(day)});else openHold({c,day,name:m.name+' · as needed',record,canAdd:day===today()});return}
  if(b.dataset.prndel){const day=sel,id=b.dataset.prndel,prev=S.days[day]?.prn?.[id];if(!prev)return;delete S.days[day].prn[id];tidy(day);save();renderDay();toast('Dose removed',()=>{const o=dayObj(day);o.prn=o.prn||{};o.prn[id]=prev;save();renderDay()});return}
  if(b.dataset.all){const slot=b.dataset.all,sup=!!b.dataset.sup,d=dayObj(sel),added=[];d.doses=d.doses||{};const at=stampFor(sel);let skip=0;for(const s of scheduled(sel))if(s.slot===slot&&!d.doses[s.m.id+'|'+slot]){if(limitsOf(s.v)&&(checkFor(s.v,sel)||{}).kind!=='ok'){skip++;continue}d.doses[s.m.id+'|'+slot]={at};added.push(s.m.id+'|'+slot)}const day=sel;save();renderCal();renderDay();toast(skip?SLOTN[slot]+(sup?' supplements':' doses')+' marked taken, except '+skip+' with hold limits to check':'All '+SLOTN[slot].toLowerCase()+(sup?' supplements':' doses')+' marked taken',()=>{const q=dayObj(day);for(const k of added)if(q.doses)delete q.doses[k];tidy(day);save();renderCal();renderDay()});return}
  if(b.dataset.bpkeep){const [sk,id]=b.dataset.bpkeep.split(':'),o=S.days[sel],r=o&&bpEntries(o,sk).find(x=>x.id===id);if(!r)return;o.bp[sk]=r;if(o.bpx)delete o.bpx[sk];tidy(sel);save();renderCal();renderDay();toast('Kept '+r.sys+'/'+r.dia);return}
  if(b.dataset.bpedit){editBP=b.dataset.bpedit;bpFresh=null;bpErr={};renderDay();return}
  if(b.dataset.bpcancel){editBP=null;bpFresh=null;bpErr={};renderDay();return}
  if(b.dataset.bpdel){const sk=b.dataset.bpdel,day=sel,r=bpOf(day)[sk];confirmBox('Delete this reading?',(BPS.find(x=>x[0]===sk)[1])+' reading '+r.sys+'/'+r.dia+' on '+fmtLong(day)+' will be removed.','Delete',()=>{delete dayObj(day).bp[sk];tidy(day);save();renderCal();renderDay();toast('Reading deleted',()=>{const o=dayObj(day);o.bp=o.bp||{};o.bp[sk]=r;save();renderCal();renderDay()})})}
});
$('dayPanel').addEventListener('submit',e=>{
  const f=e.target.closest('form[data-bpf]');if(!f)return;e.preventDefault();
  const sk=f.dataset.bpf,sys=$('bs-'+sk).value.trim(),dia=$('bd-'+sk).value.trim(),pu=$('bp-'+sk).value.trim(),tm=$('bt-'+sk).value;
  const s=+sys,d=+dia,p=+pu;let err='';
  if(!sys||!dia)err='Enter both blood pressure numbers.';else if(!pu)err='Enter the pulse too.';else if(!(s>=50&&s<=300))err='Systolic should be between 50 and 300.';else if(!(d>=20&&d<=200))err='Diastolic should be between 20 and 200.';else if(d>=s)err='Systolic (top number) should be higher than diastolic.';else if(pu&&!(p>=20&&p<=250))err='Pulse should be between 20 and 250, or left blank.';
  if(err){const el=$('be-'+sk);if(el){el.textContent=err;el.hidden=false}return;renderDay();return}
  const day=sel,old=bpFresh===sk?bpOf(day)[sk]:null,rec={sys:Math.round(s),dia:Math.round(d),pulse:pu?Math.round(p):null,time:tm||BPS.find(x=>x[0]===sk)[2]};
  const put=r=>{const o=dayObj(day);o.bp=o.bp||{};o.bp[sk]=r;if(o.bpx)delete o.bpx[sk];tidy(day);save()},done=(msg,undo)=>{editBP=null;bpFresh=null;bpErr={};renderCal();renderDay();toast(msg,undo)};
  if(old)pickReading(sk,old,rec,useNew=>{if(!useNew){done('Kept the earlier reading');return}put(rec);done('Reading replaced',()=>{put(old);renderCal();renderDay()})});
  else{put(rec);done('Reading saved')}
});
function toggleDose(key){
  const day=sel;if(day>today())return;const d=dayObj(day);d.doses=d.doses||{};
  if(d.doses[key]){const prev=d.doses[key];delete d.doses[key];tidy(day);save();renderCal();renderDay();toast('Marked not taken',()=>{const o=dayObj(day);o.doses=o.doses||{};o.doses[key]=prev;save();renderCal();renderDay()})}
  else{const [mid,slot]=key.split('|'),s=scheduled(day).find(x=>x.m.id===mid&&x.slot===slot);
    const record=rec=>{const o=dayObj(day);o.doses=o.doses||{};o.doses[key]=rec;save();renderCal();renderDay();toast(logMsg(rec.held?'Dose held':'Marked taken',rec.at),()=>{const q=dayObj(day);if(q.doses)delete q.doses[key];tidy(day);save();renderCal();renderDay()})};
    const c=s?checkFor(s.v,day):null;
    if(!c||c.kind==='ok')record({at:stampFor(day)});else openHold({c,day,name:s.m.name+' · '+SLOTN[slot],record,canAdd:day===today()})}
}

/* ---------- medications ---------- */
function medState(m){const t=today(),v=versionOn(m,t);if(!v)return'upcoming';return v.off?'stopped':'active'}
function verText(v){if(v.off)return'Stopped';const p=[];if(v.strength)p.push(v.strength);if(v.am)p.push('AM'+(v.amQty?': '+v.amQty:''));if(v.mid)p.push('Midday'+(v.midQty?': '+v.midQty:''));if(v.pm)p.push('PM'+(v.pmQty?': '+v.pmQty:''));if(v.prn)p.push('As needed'+(v.prnQty?': '+v.prnQty:''));if(v.cnt)p.push('Tablet counter');if(v.am||v.mid||v.pm)p.push(daysText(v));if(limitsOf(v))p.push(limText(limitsOf(v)));if(v.notes)p.push(v.notes);return p.join(' · ')}
function medCard(m){
  const st=medState(m),t=today(),cur=st==='upcoming'?m.versions[0]:versionOn(m,t);
  const live=cur.off?[...m.versions].reverse().find(v=>!v.off&&v.from<=t)||m.versions.find(v=>!v.off):cur;
  const next=m.versions.find(v=>v.from>t);
  let h='<div class="card med"><h3>'+esc(m.name)+'</h3>'+(m.purpose?'<div class="muted" style="font-size:14px">For '+esc(m.purpose)+'</div>':'');
  if(live){h+='<div class="chips">'+(isSup(m)?'<span class="chip" style="background:var(--goodT);border-color:transparent;color:var(--good)">Supplement</span>':'')+(live.strength?'<span class="chip">'+esc(live.strength)+'</span>':'')+(live.am?'<span class="chip am">AM'+(live.amQty?': '+esc(live.amQty):'')+'</span>':'')+(live.mid?'<span class="chip am">Midday'+(live.midQty?': '+esc(live.midQty):'')+'</span>':'')+(live.pm?'<span class="chip am">PM'+(live.pmQty?': '+esc(live.pmQty):'')+'</span>':'')+(live.prn?'<span class="chip">As needed'+(live.prnQty?': '+esc(live.prnQty):'')+'</span>':'')+(live.cnt?'<span class="chip">Tablet counter</span>':'')+(live.am||live.mid||live.pm?'<span class="chip">'+esc(daysText(live))+'</span>':'')+'</div>'+(limitsOf(live)?'<div class="note" style="background:var(--warnT)">'+esc(limText(limitsOf(live)))+'</div>':'')+(live.notes?'<div style="font-size:14px">'+esc(live.notes)+'</div>':'')}
  if(st==='upcoming')h+='<div class="note">Starts '+esc(fmtMed(m.versions[0].from))+'</div>';
  else if(st==='stopped')h+='<div class="note">Stopped since '+esc(fmtMed(cur.from))+'</div>';
  else h+='<div class="muted" style="font-size:14px;margin-top:6px">Current schedule since '+esc(fmtMed(cur.from))+'</div>';
  if(next)h+='<div class="note">'+(next.off?'Stops':'Changes')+' on '+esc(fmtMed(next.from))+(next.off?'':': '+esc(verText(next)))+'</div>';
  h+='<div class="row" style="margin-top:12px">';
  if(st==='stopped')h+='<button class="btn sm pri" type="button" data-mact="restart" data-id="'+esc(m.id)+'">Restart</button><button class="btn sm danger" type="button" data-mact="del" data-id="'+esc(m.id)+'">Delete</button>';
  else h+='<button class="btn sm pri" type="button" data-mact="change" data-id="'+esc(m.id)+'">Change dose or schedule</button><button class="btn sm" type="button" data-mact="fix" data-id="'+esc(m.id)+'">Fix a typo</button><button class="btn sm" type="button" data-mact="stop" data-id="'+esc(m.id)+'">Stop</button>';
  h+='</div>';
  if(m.versions.length>1||st!=='active')h+='<details><summary>History ('+m.versions.length+' entr'+(m.versions.length>1?'ies':'y')+')</summary><ol>'+m.versions.map(v=>'<li>From '+esc(fmtMed(v.from))+': '+esc(verText(v))+'</li>').join('')+'</ol>'+(st!=='stopped'?'<button class="btn sm danger" type="button" data-mact="del" data-id="'+esc(m.id)+'" style="margin-top:8px">Delete medicine entirely</button>':'')+'</details>';
  return h+'</div>';
}
function renderMeds(){
  const ms=sortedMeds(),cur=ms.filter(m=>medState(m)!=='stopped'),act=cur.filter(m=>!isSup(m)),sup=cur.filter(isSup),stp=ms.filter(m=>medState(m)==='stopped');
  $('medActive').innerHTML=act.length?act.map(medCard).join(''):sup.length?'':'<div class="empty">No current medications. Tap <b>Add medication</b> to start.</div>';
  $('medOther').innerHTML=(sup.length?'<h2 class="sub"'+(act.length?'':' style="margin-top:0"')+'>Supplements</h2><div class="medList">'+sup.map(medCard).join('')+'</div>':'')+(stp.length?'<h2 class="sub">Stopped</h2><div class="medList">'+stp.map(medCard).join('')+'</div>':'');
}
$('addMed').onclick=()=>openMed('add');
document.getElementById('v-meds').addEventListener('click',e=>{const b=e.target.closest('[data-mact]');if(!b)return;const m=S.meds.find(x=>x.id===b.dataset.id);if(!m)return;const a=b.dataset.mact;
  if(a==='stop'){stopId=m.id;$('sdTitle').textContent='Stop '+m.name;$('sFrom').value=today();$('stopDlg').showModal()}
  else if(a==='del')confirmBox('Delete '+m.name+'?','This removes the medicine and all its logged doses from every day. This can\u2019t be undone. To keep the history, use Stop instead.','Delete',()=>{S.meds=S.meds.filter(x=>x.id!==m.id);for(const [d,o] of Object.entries(S.days)){if(o.doses)for(const k of Object.keys(o.doses))if(k.startsWith(m.id+'|'))delete o.doses[k];if(o.cnt)delete o.cnt[m.id];tidy(d)}save();renderMeds()});
  else openMed(a,m);
});

/* med dialog */
let mdMode='add',mdId=null,stopId=null;
$('fDays').innerHTML=WD.map((d,i)=>'<label><input type="checkbox" id="fD'+i+'" value="'+i+'">'+d+'</label>').join('');
$('fEvery').onchange=()=>{for(let i=0;i<7;i++)$('fD'+i).checked=$('fEvery').checked};
$('fDays').addEventListener('change',()=>{let n=0;for(let i=0;i<7;i++)n+=$('fD'+i).checked;$('fEvery').checked=n===7});
function openMed(mode,m){
  mdMode=mode;mdId=m?m.id:null;const t=today();
  let v=null;
  if(m){v=mode==='fix'?(versionOn(m,t)&&!versionOn(m,t).off?versionOn(m,t):m.versions.find(x=>!x.off)):[...m.versions].reverse().find(x=>!x.off)}
  $('mdTitle').textContent={add:'Add medication',change:'Change dose or schedule',fix:'Fix a typo',restart:'Restart medication'}[mode];
  $('mdHint').textContent={add:'',change:'The new schedule applies from the date below. Days before it keep the old schedule.',fix:'Corrects the current entry without starting a new one. Use this only for mistakes.',restart:'Starts the medicine again from the date below.'}[mode];
  $('mdHint').hidden=mode==='add';
  $('fName').value=m?m.name:'';$(m&&isSup(m)?'fCatSup':'fCatMed').checked=true;$('fPurpose').value=m?m.purpose:'';
  $('fStrength').value=v?v.strength:'';$('fAm').checked=v?v.am:true;$('fAmQty').value=v?v.amQty:'';$('fPm').checked=v?v.pm:false;$('fPmQty').value=v?v.pmQty:'';$('fMid').checked=v?v.mid:false;$('fMidQty').value=v?v.midQty:'';$('fPrn').checked=v?v.prn:false;$('fPrnQty').value=v?v.prnQty:'';
  const ds=v?v.days:[],all=!ds.length||ds.length===7;$('fEvery').checked=all;for(let i=0;i<7;i++)$('fD'+i).checked=all||ds.includes(i);
  $('fNotes').value=v?v.notes:'';$('fHoldSys').value=v&&v.holdSys?v.holdSys:'';$('fHoldDia').value=v&&v.holdDia?v.holdDia:'';$('fHoldPulse').value=v&&v.holdPulse?v.holdPulse:'';
  $('fFromWrap').hidden=mode==='fix';$('fFromLbl').textContent=mode==='add'?'Starts on':mode==='change'?'New schedule starts on':'Restarts on';$('fFrom').value=t;
  $('fCnt').checked=!!(v&&v.cnt);cntForm();$('mdErr').hidden=true;$('medDlg').showModal();
}
function cntForm(){const sup=$('fCatSup').checked,on=sup&&$('fCnt').checked;$('fCntWrap').hidden=!sup;$('fTimes').hidden=on;$('fHold').hidden=on;return on}
$('mdCancel').onclick=()=>$('medDlg').close();
$('medForm').addEventListener('change',()=>{$('mdErr').hidden=true;cntForm()});
$('medForm').addEventListener('submit',e=>{
  e.preventDefault();
  const cnt=cntForm(),name=$('fName').value.trim(),am=!cnt&&$('fAm').checked,pm=!cnt&&$('fPm').checked,mid=!cnt&&$('fMid').checked,prn=!cnt&&$('fPrn').checked,every=$('fEvery').checked,days=WD.map((_,i)=>i).filter(i=>$('fD'+i).checked),from=$('fFrom').value;
  let err='';if(!name)err='Enter the medicine name.';else if(!cnt&&!am&&!mid&&!pm&&!prn)err='Choose at least one: morning, midday, evening or as needed.';else if((am||mid||pm)&&!days.length)err='Pick at least one day of the week.';else if(mdMode!=='fix'&&!isDate(from))err='Pick a start date.';
  const hv=['fHoldSys','fHoldDia','fHoldPulse'].map(i=>cnt?'':$(i).value.trim());if(!err&&hv.some(x=>x&&!(+x>=20&&+x<=250)))err='Hold limits should be numbers between 20 and 250, or left blank.';
  if(err){$('mdErr').textContent=err;$('mdErr').hidden=false;return}
  const v={holdSys:lim(hv[0]),holdDia:lim(hv[1]),holdPulse:lim(hv[2]),from,strength:$('fStrength').value.trim(),am,amQty:am?$('fAmQty').value.trim():'',mid,midQty:mid?$('fMidQty').value.trim():'',pm,pmQty:pm?$('fPmQty').value.trim():'',prn,prnQty:prn?$('fPrnQty').value.trim():'',days:cnt||days.length===7||!days.length?[]:days,notes:$('fNotes').value.trim(),...(cnt?{cnt:true}:{})};
  if(mdMode==='add'){S.meds.push({id:uid(),name,purpose:$('fPurpose').value.trim(),...($('fCatSup').checked?{cat:'supp'}:{}),versions:[v]})}
  else{const m=S.meds.find(x=>x.id===mdId);if(!m)return;m.name=name;m.purpose=$('fPurpose').value.trim();if($('fCatSup').checked)m.cat='supp';else delete m.cat;
    if(mdMode==='fix'){const t=today();let cur=versionOn(m,t);if(!cur||cur.off)cur=m.versions.find(x=>!x.off);delete cur.cnt;Object.assign(cur,v,{from:cur.from})}
    else addVersion(m,v)}
  $('medDlg').close();save();renderMeds();toast(mdMode==='add'?name+' added':'Saved');
});
function addVersion(m,v){m.versions=m.versions.filter(x=>x.from!==v.from);m.versions.push(v);m.versions.sort((a,b)=>a.from<b.from?-1:1)}
$('sdCancel').onclick=()=>$('stopDlg').close();
$('stopForm').addEventListener('submit',e=>{e.preventDefault();const m=S.meds.find(x=>x.id===stopId),f=$('sFrom').value;if(!m||!isDate(f))return;addVersion(m,{from:f,off:true});$('stopDlg').close();save();renderMeds();toast(m.name+' stopped')});

/* ---------- confirm + toast ---------- */
let cdFn=null;
function confirmBox(title,body,ok,fn){$('cdTitle').textContent=title;$('cdBody').textContent=body;$('cdYes').textContent=ok;cdFn=fn;$('confirmDlg').showModal()}
$('cdNo').onclick=()=>$('confirmDlg').close();
$('cdYes').onclick=()=>{$('confirmDlg').close();const f=cdFn;cdFn=null;f&&f()};
let toastT=null,undoFn=null;
function toast(msg,undo){$('toastMsg').textContent=msg;undoFn=undo||null;$('toastUndo').hidden=!undo;$('toast').hidden=false;clearTimeout(toastT);toastT=setTimeout(()=>{$('toast').hidden=true;undoFn=null},5000)}
$('toastUndo').onclick=()=>{const f=undoFn;undoFn=null;$('toast').hidden=true;f&&f()};

/* ---------- blood pressure ---------- */
function readings(start,end){const out=[];for(let d=start;d<=end;d=addDays(d,1)){const bp=S.days[d]?.bp;if(!bp)continue;for(const [sk,label,def] of BPS){const r=bp[sk];if(!r)continue;const [hh,mm]=(r.time||def).split(':').map(Number);const dt=parse(d);dt.setHours(hh,mm);out.push({date:d,slot:label,time:r.time||def,t:+dt,sys:r.sys,dia:r.dia,pulse:r.pulse})}}return out.sort((a,b)=>a.t-b.t)}
function avg(a){return a.reduce((s,x)=>s+x,0)/a.length}
function dailyAvg(rs){const g={};for(const r of rs)(g[r.date]=g[r.date]||[]).push(r);return Object.keys(g).sort().map(d=>{const dt=parse(d);dt.setHours(12);return {date:d,t:+dt,sys:Math.round(avg(g[d].map(r=>r.sys))),dia:Math.round(avg(g[d].map(r=>r.dia))),n:g[d].length}})}
function renderBP(){
  const end=today(),start=addDays(end,-(bpN-1)),rs=readings(start,end),da=dailyAvg(rs);
  for(const b of document.querySelectorAll('#bpRange button'))b.setAttribute('aria-pressed',+b.dataset.n===bpN);
  const per=fmtShort(start)+' – '+fmtShort(end);
  $('bpSub1').textContent=per+' · '+rs.length+' reading'+(rs.length===1?'':'s');
  $('bpSub2').textContent=per+' · '+da.length+' day'+(da.length===1?'':'s')+' with readings';
  if(rs.length){const hi=rs.reduce((a,b)=>b.sys>a.sys?b:a),lo=rs.reduce((a,b)=>b.sys<a.sys?b:a);
    $('bpStats').innerHTML=[['Average',Math.round(avg(rs.map(r=>r.sys)))+'/'+Math.round(avg(rs.map(r=>r.dia)))],['Highest',hi.sys+'/'+hi.dia],['Lowest',lo.sys+'/'+lo.dia],['Readings',rs.length]].map(([a,b])=>'<div class="stat"><span>'+a+'</span><b>'+b+'</b></div>').join('')}
  else $('bpStats').innerHTML='<div class="stat" style="grid-column:1/-1"><span>No readings in this period yet</span>Add them under each day in the Daily log tab.</div>';
  // shared domain
  const x0=+parse(start),x1=+parse(addDays(end,1));
  let y0=60,y1=160;
  if(rs.length){y0=Math.floor((Math.min(...rs.map(r=>r.dia))-10)/10)*10;y1=Math.ceil((Math.max(...rs.map(r=>r.sys))+10)/10)*10;if(y1-y0<60){const mid=(y0+y1)/2;y0=Math.floor((mid-30)/10)*10;y1=y0+60}}
  const dom={x0,x1,y0,y1,ys:(y1-y0)>100?20:10,start,n:bpN};
  charts.bp1={el:$('bpChart1'),data:rs,dom,kind:'ind'};charts.bp2={el:$('bpChart2'),data:da,dom,kind:'avg'};
  drawLine(charts.bp1);drawLine(charts.bp2);
  // table
  const all=rs.slice().reverse(),rows=bpAll?all:all.slice(0,20);
  $('bpTable').innerHTML=rows.length?'<thead><tr><th>Date</th><th>Time</th><th>Reading</th><th>Pulse</th><th></th></tr></thead><tbody>'+rows.map(r=>'<tr><td>'+esc(fmt(r.date,{weekday:'short',month:'short',day:'numeric'}))+'</td><td>'+esc(fmtTime(r.time))+' <span class="muted">'+r.slot+'</span></td><td><b>'+r.sys+'/'+r.dia+'</b></td><td>'+(r.pulse??'—')+'</td><td><button class="btn sm" type="button" data-go="'+r.date+'">Open day</button></td></tr>').join('')+'</tbody>'+(all.length>20?'<tfoot><tr><td colspan="5"><button class="btn sm" type="button" id="bpMore">'+(bpAll?'Show fewer':'Show all '+all.length+' readings')+'</button></td></tr></tfoot>':''):'<tbody><tr><td class="muted">No readings in this period.</td></tr></tbody>';
  if($('bpMore'))$('bpMore').onclick=()=>{bpAll=!bpAll;renderBP()};
}
$('bpRange').addEventListener('click',e=>{const b=e.target.closest('button');if(!b)return;bpN=+b.dataset.n;bpAll=false;renderBP()});
$('bpTable').addEventListener('click',e=>{const b=e.target.closest('[data-go]');if(b)goDay(b.dataset.go)});

const charts={};
function xTicks(dom,pw){const steps=[1,2,3,7,14,30];const per=pw/dom.n;const step=steps.find(s=>per*s>=58)||30;const out=[];for(let i=dom.n-1;i>=0;i-=step){const d=addDays(dom.start,i),dt=parse(d);dt.setHours(12);out.push({t:+dt,l:fmtShort(d)})}return out}
function drawLine(c){
  const el=c.el,W=el.clientWidth;if(!W)return;
  const H=W<480?230:270,m={l:38,r:34,t:14,b:30},pw=W-m.l-m.r,ph=H-m.t-m.b,{dom,data,kind}=c;
  const X=t=>m.l+(t-dom.x0)/(dom.x1-dom.x0)*pw,Y=v=>m.t+(1-(v-dom.y0)/(dom.y1-dom.y0))*ph;
  const r=data.length>60?2.5:4,gap=1.5*DAY;
  let s='<svg width="'+W+'" height="'+H+'" viewBox="0 0 '+W+' '+H+'" tabindex="0" role="img" aria-label="'+(kind==='ind'?'Every blood pressure reading':'Daily average blood pressure')+', '+data.length+' points. Use arrow keys to read values.">';
  for(let v=dom.y0;v<=dom.y1;v+=dom.ys)s+='<line class="g" x1="'+m.l+'" x2="'+(W-m.r)+'" y1="'+Y(v)+'" y2="'+Y(v)+'"/><text x="'+(m.l-6)+'" y="'+(Y(v)+4)+'" text-anchor="end">'+v+'</text>';
  for(const tk of xTicks(dom,pw)){const x=X(tk.t);s+='<line class="a" x1="'+x+'" x2="'+x+'" y1="'+(H-m.b)+'" y2="'+(H-m.b+4)+'"/><text x="'+x+'" y="'+(H-m.b+18)+'" text-anchor="'+(x<m.l+24?'start':x>W-m.r-10?'end':'middle')+'">'+esc(tk.l)+'</text>'}
  s+='<line class="a" x1="'+m.l+'" x2="'+(W-m.r)+'" y1="'+(H-m.b)+'" y2="'+(H-m.b)+'"/>';
  for(const [k,cls] of [['sys','s1'],['dia','s2']]){let d='',prev=null,pd='';for(const p of data){d+=(prev===null||p.t-prev>gap||(kind==='ind'&&p.date!==pd)?'M':'L')+X(p.t).toFixed(1)+','+Y(p[k]).toFixed(1);prev=p.t;pd=p.date}
    if(d)s+='<path class="ln '+cls+'" d="'+d+'"/>';for(const p of data)s+='<circle class="pt '+cls+'" cx="'+X(p.t).toFixed(1)+'" cy="'+Y(p[k]).toFixed(1)+'" r="'+r+'"/>'}
  if(data.length){const L=data[data.length-1];let ys=Y(L.sys),yd=Y(L.dia);if(yd-ys<14){const mid=(ys+yd)/2;ys=mid-7;yd=mid+7}const lx=Math.min(X(L.t)+6,W-m.r+4);s+='<text class="lbl" x="'+lx+'" y="'+(ys+4)+'" style="fill:var(--sys)">Sys</text><text class="lbl" x="'+lx+'" y="'+(yd+4)+'" style="fill:var(--dia)">Dia</text>'}
  else s+='<text x="'+(m.l+pw/2)+'" y="'+(m.t+ph/2)+'" text-anchor="middle">No readings in this period</text>';
  s+='<g class="hov" style="display:none"><line class="xh" y1="'+m.t+'" y2="'+(H-m.b)+'"/><circle class="s1" r="6" style="fill:none;stroke-width:2"/><circle class="s2" r="6" style="fill:none;stroke-width:2"/></g><rect x="'+m.l+'" y="0" width="'+pw+'" height="'+H+'" fill="transparent"/></svg><div class="tip" hidden></div>';
  el.innerHTML=s;
  const svg=el.querySelector('svg'),hov=svg.querySelector('.hov'),tip=el.querySelector('.tip');let idx=-1;
  const showI=i=>{if(!data.length)return;idx=Math.max(0,Math.min(data.length-1,i));const p=data[idx],x=X(p.t);hov.style.display='';hov.children[0].setAttribute('x1',x);hov.children[0].setAttribute('x2',x);hov.children[1].setAttribute('cx',x);hov.children[1].setAttribute('cy',Y(p.sys));hov.children[2].setAttribute('cx',x);hov.children[2].setAttribute('cy',Y(p.dia));
    tip.replaceChildren();const hd=document.createElement('div');hd.className='muted';hd.textContent=kind==='ind'?fmt(p.date,{weekday:'short',month:'short',day:'numeric'})+', '+fmtTime(p.time)+' · '+p.slot:fmt(p.date,{weekday:'short',month:'short',day:'numeric'})+' · '+p.n+' reading'+(p.n>1?'s':'');tip.append(hd);
    for(const [k,lab,col] of [['sys',kind==='ind'?'systolic':'avg systolic','var(--sys)'],['dia',kind==='ind'?'diastolic':'avg diastolic','var(--dia)']]){const row=document.createElement('div');const i2=document.createElement('i');i2.style.background=col;const b=document.createElement('b');b.textContent=p[k];row.append(i2,b,' '+lab);tip.append(row)}
    if(kind==='ind'&&p.pulse!=null){const row=document.createElement('div');row.className='muted';row.textContent='Pulse '+p.pulse;tip.append(row)}
    tip.hidden=false;const tw=tip.offsetWidth;tip.style.left=Math.max(0,Math.min(W-tw,x+(x>W/2?-tw-12:12)))+'px';tip.style.top=Math.max(0,Y(p.sys)-10)+'px'};
  const hide=()=>{hov.style.display='none';tip.hidden=true};
  const near=e=>{if(!data.length)return;const bx=svg.getBoundingClientRect(),px=(e.clientX-bx.left)*W/bx.width;let bi=0,bd=1e9;data.forEach((p,i)=>{const d=Math.abs(X(p.t)-px);if(d<bd){bd=d;bi=i}});showI(bi)};svg.addEventListener('pointermove',near);svg.addEventListener('pointerdown',near);
  svg.addEventListener('pointerleave',e=>{if(e.pointerType==='mouse')hide()});svg.addEventListener('blur',hide);
  svg.addEventListener('keydown',e=>{if(e.key==='ArrowRight'||e.key==='ArrowLeft'){e.preventDefault();showI(idx<0?data.length-1:idx+(e.key==='ArrowRight'?1:-1))}else if(e.key==='Escape')hide()});
}

/* ---------- compliance ---------- */
function compRange(n){const end=addDays(today(),-1),ts=trackStart();let start=addDays(end,-(n-1));if(ts&&ts>start)start=ts;return {start,end}}
function compData(n){const {start,end}=compRange(n);const days=[];let N=0,T=0;const per={},missed=[],held=[];
  if(start<=end)for(let d=start;d<=end;d=addDays(d,1)){const sch=scheduled(d);let t=0;for(const s of sch){const k=s.m.id;per[k]=per[k]||{m:s.m,AM:[0,0],MID:[0,0],PM:[0,0],prn:0,held:0};per[k][s.slot][1]++;const r=taken(d,s.m,s.slot);if(r){t++;per[k][s.slot][0]++;if(r.held){per[k].held++;held.push({d,s,r})}}else missed.push({d,s})}N+=sch.length;T+=t;days.push({d,n:sch.length,t})}
  if(start<=end)for(let d=start;d<=end;d=addDays(d,1))for(const e of Object.values(prnOf(d))){const m=S.meds.find(x=>x.id===e.med);if(!m)continue;per[m.id]=per[m.id]||{m,AM:[0,0],MID:[0,0],PM:[0,0],prn:0,held:0};per[m.id].prn++}
  return {start,end,days,N,T,per,missed,held}}
const pct=(t,n)=>n?Math.round(t/n*100)+'%':'—';
function renderComp(){
  $('compTiles').innerHTML=[[7,'Last 7 days'],[30,'Last 30 days'],[90,'Last 90 days']].map(([n,l])=>{const c=compData(n);return '<button type="button" class="tile" data-n="'+n+'" aria-pressed="'+(n===compN)+'"><span>'+l+'</span><b>'+pct(c.T,c.N)+'</b><small>'+(c.N?c.T+' of '+c.N+' doses':'No full days yet')+'</small></button>'}).join('');
  const t=today(),{n,t:k}=dayStats(t);$('compToday').textContent=n?'Today so far: '+k+' of '+n+' doses taken.':'';
  const c=compData(compN);
  $('compSub').textContent=c.days.length?fmtShort(c.start)+' – '+fmtShort(c.end)+' · bar height is the share of that day\u2019s doses taken':'Compliance appears here after the first full day of tracking.';
  charts.comp={el:$('compChart'),c};drawBars(charts.comp);
  const per=Object.values(c.per).sort((a,b)=>a.m.name.localeCompare(b.m.name));
  const cell=a=>a[1]?a[0]+'/'+a[1]+' <span class="muted">('+pct(a[0],a[1])+')</span>':'<span class="muted">—</span>';
  const hasMid=per.some(p=>p.MID[1]),hasPrn=per.some(p=>p.prn),hasHeld=per.some(p=>p.held);
  $('compMeds').innerHTML=per.length?'<thead><tr><th>Medication</th><th>Morning</th>'+(hasMid?'<th>Midday</th>':'')+'<th>Evening</th><th>Missed</th>'+(hasHeld?'<th>Held</th>':'')+(hasPrn?'<th>As needed</th>':'')+'</tr></thead><tbody>'+per.map(p=>'<tr><td><b>'+esc(p.m.name)+'</b>'+(p.m.purpose?' <span class="muted">('+esc(p.m.purpose)+')</span>':'')+'</td><td>'+cell(p.AM)+'</td>'+(hasMid?'<td>'+cell(p.MID)+'</td>':'')+'<td>'+cell(p.PM)+'</td><td>'+((p.AM[1]-p.AM[0])+(p.MID[1]-p.MID[0])+(p.PM[1]-p.PM[0]))+'</td>'+(hasHeld?'<td>'+(p.held||'<span class="muted">—</span>')+'</td>':'')+(hasPrn?'<td>'+(p.prn?p.prn+'×':'<span class="muted">—</span>')+'</td>':'')+'</tr>').join('')+'</tbody>':'<tbody><tr><td class="muted">Nothing to show for this period yet.</td></tr></tbody>';
  const cm=sortedMeds().filter(m=>m.versions.some(v=>v.cnt)),t0=today();
  $('compCnt').hidden=!cm.length;$('compCnt').innerHTML=cm.length?'<h2 class="sub">Tablet counts</h2><div class="scroll"><table class="tbl"><thead><tr><th>Supplement</th><th>Today</th><th>Last 7 days</th><th>Last 30 days</th><th>All time</th></tr></thead><tbody>'+cm.map(m=>'<tr><td><b>'+esc(m.name)+'</b></td><td>'+cntOf(t0,m.id)+'</td><td>'+cntSum(m.id,addDays(t0,-6),t0)+'</td><td>'+cntSum(m.id,addDays(t0,-29),t0)+'</td><td><b>'+cntSum(m.id,'0000-00-00',t0)+'</b></td></tr>').join('')+'</tbody></table></div><p class="muted" style="font-size:14px">Tablets, including today. These don\u2019t count toward compliance.</p>':'';
  const ms=c.missed.slice().reverse();
  $('compMissed').innerHTML=ms.length?'<div class="scroll"><table class="tbl"><thead><tr><th>Date</th><th>Time</th><th>Medication</th><th></th></tr></thead><tbody>'+ms.slice(0,60).map(x=>'<tr><td>'+esc(fmt(x.d,{weekday:'short',month:'short',day:'numeric'}))+'</td><td>'+SLOTN[x.s.slot]+'</td><td>'+esc(x.s.m.name)+' <span class="muted">'+esc(doseText(x.s.v,x.s.slot))+'</span></td><td><button class="btn sm" type="button" data-go="'+x.d+'">Open day</button></td></tr>').join('')+'</tbody></table></div>'+(ms.length>60?'<p class="muted">Showing the 60 most recent of '+ms.length+'.</p>':''):'<p class="muted">'+(c.N?'None in this period.':'Nothing to show yet.')+'</p>';
  const hs=c.held.slice().reverse();
  $('compHeld').innerHTML=hs.length?'<div class="scroll"><table class="tbl"><thead><tr><th>Date</th><th>Time</th><th>Medication</th><th>Reason</th></tr></thead><tbody>'+hs.map(x=>'<tr><td>'+esc(fmt(x.d,{weekday:'short',month:'short',day:'numeric'}))+'</td><td>'+SLOTN[x.s.slot]+(x.r.at?' <span class="muted">'+esc(fmtTime(x.r.at))+'</span>':'')+'</td><td>'+esc(x.s.m.name)+'</td><td>'+esc(x.r.why||'Held')+'</td></tr>').join('')+'</tbody></table></div>':'<p class="muted">None in this period.</p>';
}
$('compTiles').addEventListener('click',e=>{const b=e.target.closest('.tile');if(!b)return;compN=+b.dataset.n;renderComp()});
$('compMissed').addEventListener('click',e=>{const b=e.target.closest('[data-go]');if(b)goDay(b.dataset.go)});
function drawBars(ch){
  const el=ch.el,W=el.clientWidth,c=ch.c;if(!W)return;
  const H=200,m={l:44,r:10,t:10,b:30},pw=W-m.l-m.r,ph=H-m.t-m.b,n=Math.max(c.days.length,1),bw=pw/n;
  const Y=v=>m.t+(1-v)*ph;
  let s='<svg width="'+W+'" height="'+H+'" viewBox="0 0 '+W+' '+H+'" tabindex="0" role="img" aria-label="Share of doses taken each day. Use arrow keys to read values.">';
  for(const v of [0,.5,1])s+='<line class="'+(v?'g':'a')+'" x1="'+m.l+'" x2="'+(W-m.r)+'" y1="'+Y(v)+'" y2="'+Y(v)+'"/><text x="'+(m.l-6)+'" y="'+(Y(v)+4)+'" text-anchor="end">'+(v*100)+'%</text>';
  c.days.forEach((d,i)=>{if(!d.n)return;const v=d.t/d.n,x=m.l+i*bw+Math.min(1,bw*.15),w=Math.max(1,bw-2*Math.min(1,bw*.15)),h=Math.max(v*ph,v?0:0);
    s+=v?'<rect class="bar0" x="'+x.toFixed(1)+'" y="'+Y(v).toFixed(1)+'" width="'+w.toFixed(1)+'" height="'+h.toFixed(1)+'" rx="'+Math.min(3,w/2)+'"/>':'<rect x="'+x.toFixed(1)+'" y="'+(Y(0)-3)+'" width="'+w.toFixed(1)+'" height="3" style="fill:var(--bad)"/>'});
  const step=[1,2,3,7,14,30].find(st=>bw*st>=58)||30;
  for(let i=c.days.length-1;i>=0;i-=step){const x=m.l+i*bw+bw/2;s+='<text x="'+x+'" y="'+(H-m.b+18)+'" text-anchor="'+(x<m.l+24?'start':x>W-m.r-24?'end':'middle')+'">'+esc(fmtShort(c.days[i].d))+'</text>'}
  if(!c.days.length)s+='<text x="'+(m.l+pw/2)+'" y="'+(m.t+ph/2)+'" text-anchor="middle">No full days yet</text>';
  s+='<rect class="hl" x="0" y="'+m.t+'" width="0" height="'+ph+'" style="fill:var(--ink);opacity:.08;display:none"/><rect x="'+m.l+'" y="0" width="'+pw+'" height="'+H+'" fill="transparent"/></svg><div class="tip" hidden></div>';
  el.innerHTML=s;
  const svg=el.querySelector('svg'),hl=svg.querySelector('.hl'),tip=el.querySelector('.tip');let idx=-1;
  const showI=i=>{if(!c.days.length)return;idx=Math.max(0,Math.min(c.days.length-1,i));const d=c.days[idx],x=m.l+idx*bw;hl.style.display='';hl.setAttribute('x',x);hl.setAttribute('width',Math.max(bw,2));
    tip.replaceChildren();const a=document.createElement('div');a.className='muted';a.textContent=fmt(d.d,{weekday:'short',month:'short',day:'numeric'});const b=document.createElement('div');const bb=document.createElement('b');bb.textContent=d.n?pct(d.t,d.n):'—';b.append(bb,d.n?' '+d.t+' of '+d.n+' doses':' nothing scheduled');tip.append(a,b);tip.hidden=false;const tw=tip.offsetWidth;tip.style.left=Math.max(0,Math.min(W-tw,x+bw/2-tw/2))+'px';tip.style.top='0px'};
  const hide=()=>{hl.style.display='none';tip.hidden=true};
  const pick=e=>{const bx=svg.getBoundingClientRect(),px=(e.clientX-bx.left)*W/bx.width;showI(Math.floor((px-m.l)/bw))};svg.addEventListener('pointermove',pick);svg.addEventListener('pointerdown',pick);
  svg.addEventListener('pointerleave',e=>{if(e.pointerType==='mouse')hide()});svg.addEventListener('blur',hide);
  svg.addEventListener('keydown',e=>{if(e.key==='ArrowRight'||e.key==='ArrowLeft'){e.preventDefault();showI(idx<0?c.days.length-1:idx+(e.key==='ArrowRight'?1:-1))}else if(e.key==='Escape')hide()});
}
const ro=new ResizeObserver(()=>{if(tab==='bp'){charts.bp1&&drawLine(charts.bp1);charts.bp2&&drawLine(charts.bp2)}if(tab==='comp'&&charts.comp)drawBars(charts.comp)});
ro.observe(document.querySelector('main'));

/* ---------- backup ---------- */
function download(name,text,type){const a=document.createElement('a');const url=URL.createObjectURL(new Blob([text],{type}));a.href=url;a.download=name;document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),4000)}
const LBKEY='calcheck-lastbackup';let lastBackup=null;try{const x=localStorage.getItem(LBKEY);if(isDate(x))lastBackup=x}catch(e){}
function markBackup(){lastBackup=today();try{localStorage.setItem(LBKEY,lastBackup)}catch(e){}}
const backupText=()=>JSON.stringify(exportRecords(S,today()),null,1);
function saveBackupFile(tag){markBackup();download('calendar-check-backup-'+today()+(tag||'')+'.json',backupText(),'application/json')}
function openBackup(){flushNote();abNote();$('bkLast').textContent=lastBackup?'Last backup on this device: '+fmtMed(lastBackup)+'.':'No backup saved on this device yet.';$('bkErr').hidden=true;$('acctWho').textContent=Cloud.email||'';$('backupDlg').showModal()}
$('backupBtn').onclick=openBackup;$('bkClose').onclick=()=>$('backupDlg').close();
$('backupDlg').addEventListener('cancel',e=>{if(e.target!==$('backupDlg'))e.stopPropagation()});
$('bkSave').onclick=()=>{saveBackupFile();$('bkLast').textContent='Last backup on this device: '+fmtMed(today())+'.'};
const daysN=n=>n+' day'+(n===1?'':'s'),medsN=n=>n+' medicine'+(n===1?'':'s');
async function readFile(e){const f=e.target.files[0];e.target.value='';if(!f)return null;try{return JSON.parse(await f.text())}catch(x){return {}}}
const bkBad=t=>{$('bkErr').textContent=t;$('bkErr').hidden=false;$('bkErr').scrollIntoView({block:'nearest'})};
const online=()=>{if(sync.state==='online')return true;bkBad('Connect to the internet first, so this reaches every device.');return false};
/* Adds records from the old apps. Nothing already here is changed, so the same file can be used twice. */
$('oldFile').addEventListener('change',async e=>{const P=await readFile(e);if(!P)return;$('bkErr').hidden=true;if(!online())return;
  if(P.type==='calcheck-pocket'&&P.v===1&&P.days&&typeof P.days==='object'){if(!S.meds.length)return bkBad('Bring in the computer\u2019s backup file first, so the phone\u2019s doses have medicines to match.');openImport(planImport(P),P);return}
  if(!valid(P))return bkBad('That isn\u2019t a backup file or a phone file from Calendar Check.');
  const {next,added}=mergeRecords(S,norm(P));$('backupDlg').close();
  if(!added.meds&&!added.entries){confirmBox('Nothing new in this file','Everything in this backup is already here.','OK',()=>{});return}
  confirmBox('Bring in these records?','This adds '+[added.meds?medsN(added.meds):'',added.entries?added.entries+' entr'+(added.entries===1?'y':'ies')+' across '+daysN(added.days):''].filter(Boolean).join(' and ')+' to every device.'+(added.matched?' '+medsN(added.matched)+' already here under the same name will be matched, not added twice.':'')+' Anything already here stays as it is.','Bring in',()=>{S=mergeRecords(S,norm(P)).next;save();renderView();toast('Records added')})});
$('bkFile').addEventListener('change',async e=>{const d=await readFile(e);if(!d)return;$('bkErr').hidden=true;if(!online())return;
  if(!valid(d))return bkBad('That isn\u2019t a backup file from Calendar Check.');
  const nd=norm(d);$('backupDlg').close();
  confirmBox('Replace everything with this backup?','The backup has '+medsN(nd.meds.length)+' and '+daysN(Object.keys(nd.days).length)+' of entries. It replaces what is there now on every device. A copy of the current records is saved to Downloads first.','Replace everywhere',()=>{if(hasData())saveBackupFile('-before-restore');S=toShared(nd);save();renderView();toast('Backup restored on every device')})});
const csvq=v=>{v=String(v??'');return /[",\n]/.test(v)?'"'+v.replace(/"/g,'""')+'"':v};
$('bkCsv').onclick=()=>{
  const t=today(),ts=trackStart();let a=[['Date','Time of day','Medication','Strength','Amount','Taken','Time','Note']];
  if(ts)for(let d=ts;d<=t;d=addDays(d,1))for(const s of scheduled(d)){const k=taken(d,s.m,s.slot);a.push([d,SLOTN[s.slot],s.m.name,s.v.strength,{AM:s.v.amQty,MID:s.v.midQty,PM:s.v.pmQty}[s.slot],k?(k.held?'Held':'Yes'):(d===t?'Not yet':'No'),k&&k.at?k.at:'',k&&k.why?k.why:''])}
  for(const d of Object.keys(S.days).sort())for(const e of Object.values(prnOf(d))){const m=S.meds.find(x=>x.id===e.med);if(!m)continue;const v=versionOn(m,d)||m.versions[0];a.push([d,'As needed',m.name,v.strength||'',v.prnQty||'','Yes',e.at||'',e.why||''])}
  for(const d of Object.keys(S.days).sort())for(const id of Object.keys(S.days[d].cnt||{})){const m=S.meds.find(x=>x.id===id),n=cntOf(d,id);if(!m||!n)continue;const v=versionOn(m,d)||m.versions[0];a.push([d,'Counted',m.name,v.strength||'',n+' '+tabs(n),'Yes','',''])}
  download('medication-log-'+t+'.csv',a.map(r=>r.map(csvq).join(',')).join('\r\n'),'text/csv');
  const days=Object.keys(S.days).sort();const b=[['Date','Reading','Time','Systolic','Diastolic','Pulse']];
  for(const d of days){const bp=S.days[d].bp;if(!bp)continue;for(const [sk,l] of BPS){const r=bp[sk];if(r)b.push([d,l,r.time,r.sys,r.dia,r.pulse??''])}}
  setTimeout(()=>download('blood-pressure-'+t+'.csv',b.map(r=>r.map(csvq).join(',')).join('\r\n'),'text/csv'),600);
};
$('bkWipe').onclick=()=>{if(!online())return;$('backupDlg').close();confirmBox('Erase all records on every device?','Every medicine, dose and reading will be deleted from the desktop, the tablet, the phone and the cloud. A backup file is saved to Downloads first.','Erase everything',()=>{if(hasData())saveBackupFile('-before-erase');S=emptyRecords();save();sel=today();calMonth=sel.slice(0,7);renderView();toast('All records erased')})};

/* ---------- bring in records from Version 12 ---------- */
const okNum=(v,a,b)=>v!==null&&v!==''&&Number.isFinite(+v)&&+v>=a&&+v<=b;
const okTime=t=>typeof t==='string'&&/^\d{2}:\d{2}$/.test(t);
let impPlan=null;
function planImport(P){
  const plan={adds:[],rems:[],times:[],prnAdds:[],prnRems:[],prnTimes:[],bpAdds:[],bpUpd:[],bpRems:[],cnts:[],conf:[],same:0,skipped:0};
  const ids=new Set(S.meds.map(m=>m.id)),t=today();
  for(const [date,d] of Object.entries(P.days||{})){
    if(!isDate(date)||!d||typeof d!=='object'||date>t)continue;
    for(let [key,e] of Object.entries(d.doses&&typeof d.doses==='object'?d.doses:{})){
      if(key.endsWith('|BED'))key=key.slice(0,-4)+'|PM';
      const [mid,slot]=key.split('|');if(!ids.has(mid)||!['AM','MID','PM'].includes(slot)||!e||typeof e!=='object'){plan.skipped++;continue}
      const cur=S.days[date]?.doses?.[key];
      if(e.removed){if(cur&&cur.p)plan.rems.push({date,key});else plan.same++}
      else{const rec={at:okTime(e.at)?e.at:null};if(e.held)rec.held=true;if(typeof e.why==='string'&&e.why)rec.why=e.why.slice(0,200);
        if(!cur)plan.adds.push({date,key,rec});else if(cur.p&&(cur.at!==rec.at||!!cur.held!==!!rec.held||(cur.why||'')!==(rec.why||'')))plan.times.push({date,key,rec});else plan.same++}
    }
    for(const [eid,e] of Object.entries(d.prn&&typeof d.prn==='object'?d.prn:{})){
      if(!e||typeof e!=='object'||!/^[A-Za-z0-9_-]{1,40}$/.test(eid)){plan.skipped++;continue}
      const cur=S.days[date]?.prn?.[eid];
      if(e.removed){if(cur&&cur.p)plan.prnRems.push({date,eid});else plan.same++;continue}
      if(!ids.has(e.med)){plan.skipped++;continue}
      if(!cur)plan.prnAdds.push({date,eid,med:e.med,at:okTime(e.at)?e.at:null,...(typeof e.why==='string'&&e.why?{why:e.why.slice(0,200)}:{})});else if(cur.p&&okTime(e.at)&&cur.at!==e.at)plan.prnTimes.push({date,eid,at:e.at});else plan.same++;
    }
    for(const [mid,e] of Object.entries(d.cnt&&typeof d.cnt==='object'?d.cnt:{})){
      if(!ids.has(mid)||!e||!Number.isInteger(e.n)||e.n<0||e.n>999){plan.skipped++;continue}
      if((S.days[date]?.cnt?.[mid]?.p||0)===e.n)plan.same++;else plan.cnts.push({date,mid,n:e.n})}
    for(const [sk,e] of Object.entries(d.bp&&typeof d.bp==='object'?d.bp:{})){
      if(!BPS.some(x=>x[0]===sk)||!e||typeof e!=='object'){plan.skipped++;continue}
      const cur=S.days[date]?.bp?.[sk];
      if(e.removed){if(cur&&cur.p)plan.bpRems.push({date,sk});else plan.same++;continue}
      if(!okNum(e.sys,50,300)||!okNum(e.dia,20,200)||(e.pulse!=null&&!okNum(e.pulse,20,250))){plan.skipped++;continue}
      const r={sys:Math.round(+e.sys),dia:Math.round(+e.dia),pulse:e.pulse==null?null:Math.round(+e.pulse),time:okTime(e.time)?e.time:BPS.find(x=>x[0]===sk)[2],p:1};
      if(!cur)plan.bpAdds.push({date,sk,r});
      else if(cur.sys===r.sys&&cur.dia===r.dia&&(cur.pulse??null)===r.pulse)plan.same++;
      else if(cur.ig===r.sys+'/'+r.dia+'/'+r.pulse)plan.same++;
      else if(cur.p)plan.bpUpd.push({date,sk,r});
      else plan.conf.push({date,sk,r,cur});
    }
  }
  return plan;
}
function impParts(p){const ch=p.rems.length+p.bpRems.length+p.prnRems.length,tc=p.times.length+p.prnTimes.length,n=p.adds.length+p.prnAdds.length+p.bpAdds.length+p.bpUpd.length+ch+tc+p.cnts.length;
  const parts=[];{const hn=p.adds.filter(x=>x.rec.held).length,tn=p.adds.length-hn;if(tn)parts.push(tn+' dose'+(tn>1?'s':'')+' taken');if(hn)parts.push(hn+' dose'+(hn>1?'s':'')+' held');}if(p.prnAdds.length)parts.push(p.prnAdds.length+' as-needed dose'+(p.prnAdds.length>1?'s':''));if(p.cnts.length)parts.push(p.cnts.length+' tablet count'+(p.cnts.length>1?'s':''));if(tc)parts.push(tc+' updated entr'+(tc>1?'ies':'y'));if(p.bpAdds.length)parts.push(p.bpAdds.length+' blood pressure reading'+(p.bpAdds.length>1?'s':''));if(p.bpUpd.length)parts.push(p.bpUpd.length+' corrected reading'+(p.bpUpd.length>1?'s':''));if(ch)parts.push(ch+' entr'+(ch>1?'ies':'y')+' undone on the phone');
  return {n,parts}}
function openImport(plan){impPlan=plan;const p=plan,{n,parts}=impParts(p);
  $('impSum').textContent=(n?'This adds '+parts.join(', ')+'.':'Nothing new: everything in this file is already here.')+(p.same?' '+p.same+' already here.':'')+(p.skipped?' '+p.skipped+' skipped (medicine not in the list, or unreadable).':'');
  $('impConf').innerHTML=p.conf.length?'<p style="margin:12px 0 0;font-weight:600">'+p.conf.length+' reading'+(p.conf.length>1?'s differ':' differs')+' between the phone file and the records here. Choose which to keep:</p>'+p.conf.map((c,i)=>'<div class="conf"><div>'+esc(fmt(c.date,{weekday:'short',month:'short',day:'numeric'}))+' · '+BPS.find(x=>x[0]===c.sk)[1]+'</div><div class="row"><label><input type="radio" name="cf'+i+'" value="pc" checked> Here '+c.cur.sys+'/'+c.cur.dia+'</label><label><input type="radio" name="cf'+i+'" value="ph"> Phone '+c.r.sys+'/'+c.r.dia+'</label></div></div>').join(''):'';
  $('impNo').hidden=!(n||p.conf.length);$('impYes').textContent=n||p.conf.length?'Import':'Close';$('backupDlg').close();$('impDlg').showModal();
}
$('impNo').onclick=()=>$('impDlg').close();
$('impDlg').addEventListener('close',()=>{impPlan=null});
$('impYes').onclick=()=>{const p=impPlan;$('impDlg').close();if(!p)return;applyImport(p);renderView();toast(impParts(p).n||p.conf.length?'Phone entries added':'Nothing new to add')};
function applyImport(p){
  const touched=new Set();
  for(const a of p.adds){const o=dayObj(a.date);o.doses=o.doses||{};o.doses[a.key]=Object.assign({},a.rec,{p:1});touched.add(a.date)}
  for(const a of p.rems){const o=S.days[a.date];if(o&&o.doses)delete o.doses[a.key];touched.add(a.date)}
  for(const a of p.times){const o=S.days[a.date];if(o&&o.doses&&o.doses[a.key])o.doses[a.key]=Object.assign({},a.rec,{p:1})}
  for(const a of p.prnAdds){const o=dayObj(a.date);o.prn=o.prn||{};o.prn[a.eid]={med:a.med,at:a.at,...(a.why?{why:a.why}:{}),p:1};touched.add(a.date)}
  for(const a of p.prnRems){const o=S.days[a.date];if(o&&o.prn)delete o.prn[a.eid];touched.add(a.date)}
  for(const a of p.prnTimes){const e=S.days[a.date]?.prn?.[a.eid];if(e)e.at=a.at}
  for(const a of p.cnts){const o=dayObj(a.date);o.cnt=o.cnt||{};const e=o.cnt[a.mid]=o.cnt[a.mid]||{c:0,p:0};e.p=a.n;if(e.c+e.p<0)e.c=-e.p;touched.add(a.date)}
  for(const a of p.bpAdds.concat(p.bpUpd)){const o=dayObj(a.date);o.bp=o.bp||{};o.bp[a.sk]=a.r;if(o.bpx)delete o.bpx[a.sk];touched.add(a.date)}
  for(const a of p.bpRems){const o=S.days[a.date];if(o&&o.bp)delete o.bp[a.sk];touched.add(a.date)}
  p.conf.forEach((c,i)=>{const ch=document.querySelector('input[name=cf'+i+']:checked');if(ch&&ch.value==='ph'){const o=dayObj(c.date);o.bp=o.bp||{};o.bp[c.sk]=c.r;if(o.bpx)delete o.bpx[c.sk]}else{const k=S.days[c.date]?.bp?.[c.sk];if(k)k.ig=c.r.sys+'/'+c.r.dia+'/'+c.r.pulse}touched.add(c.date)});
  touched.forEach(tidy);save()}
/* ---------- doctor report ---------- */
const RKEY='calcheck-report-prefs';
let RP={sched:true,bp:true,comp:true,read:true,readN:30};
try{const r=JSON.parse(localStorage.getItem(RKEY)||'null');if(r&&typeof r==='object')RP=Object.assign(RP,{sched:r.sched!==false,bp:r.bp!==false,comp:r.comp!==false,read:r.read!==false,readN:[7,30,90].includes(r.readN)?r.readN:30})}catch(e){}
function bpDomain(n){const end=today(),start=addDays(end,-(n-1)),rs=readings(start,end),da=dailyAvg(rs);let y0=60,y1=160;
  if(rs.length){y0=Math.floor((Math.min(...rs.map(r=>r.dia))-10)/10)*10;y1=Math.ceil((Math.max(...rs.map(r=>r.sys))+10)/10)*10;if(y1-y0<60){const mid=(y0+y1)/2;y0=Math.floor((mid-30)/10)*10;y1=y0+60}}
  return {start,end,rs,da,dom:{x0:+parse(start),x1:+parse(addDays(end,1)),y0,y1,ys:(y1-y0)>100?20:10,start,n}}}
function whenText(v){const p=[];if(v.am)p.push('Morning'+(v.amQty?': '+v.amQty:''));if(v.mid)p.push('Midday'+(v.midQty?': '+v.midQty:''));if(v.pm)p.push('Evening'+(v.pmQty?': '+v.pmQty:''));if(v.prn)p.push('As needed'+(v.prnQty?': '+v.prnQty:''));if(v.cnt)p.push('When wanted, tablets counted');return p}
function openReport(){for(const k of ['sched','bp','comp','read'])$('rp-'+k).checked=RP[k];$('rp-readN').value=String(RP.readN);document.body.classList.add('reporting');$('report').hidden=false;scrollTo(0,0);renderReport()}
function closeReport(){$('report').hidden=true;document.body.classList.remove('reporting');renderView()}
function renderReport(){
  const t=today(),parts=[],printed=new Date().toLocaleDateString(undefined,{month:'long',day:'numeric',year:'numeric'});
  $('rpDate').textContent='Printed '+printed+'. Full days counted through '+fmtMed(addDays(t,-1))+'.';
  if(RP.sched){
    const meds=sortedMeds().filter(m=>{const v=versionOn(m,t);return v?!v.off:!m.versions[0].off});
    let h='<section class="rsec"><h2>Medication schedule</h2>';
    h+=meds.length?'<table class="rtbl"><thead><tr><th>Medication</th><th>Strength</th><th>When and amount</th><th>Days</th><th>Hold limits</th><th>Since</th></tr></thead><tbody>'+meds.map(m=>{const v=versionOn(m,t)||m.versions[0],L=limitsOf(v);return '<tr><td><b>'+esc(m.name)+'</b>'+(m.purpose?'<br><span class="rmut">'+esc(m.purpose)+'</span>':'')+(v.notes?'<br><span class="rmut">'+esc(v.notes)+'</span>':'')+'</td><td>'+esc(v.strength||'—')+'</td><td>'+whenText(v).map(esc).join('<br>')+'</td><td>'+(v.am||v.mid||v.pm?esc(daysText(v)):'—')+'</td><td>'+(L?esc(limText(L).replace('Hold if ','')):'—')+'</td><td>'+esc(v.from>t?'Starts '+fmtMed(v.from):fmtMed(v.from))+'</td></tr>'}).join('')+'</tbody></table>':'<p class="rmut">No current medications.</p>';
    const since=addDays(t,-89),ch=[];
    for(const m of S.meds)m.versions.forEach((v,i)=>{if(v.from>=since)ch.push({d:v.from,m,v,first:i===0})});
    ch.sort((a,b)=>a.d<b.d?1:-1);
    h+='<h3>Changes in the last 90 days</h3>'+(ch.length?'<table class="rtbl"><thead><tr><th>Date</th><th>Medication</th><th>Change</th></tr></thead><tbody>'+ch.map(c=>'<tr><td>'+esc(fmtMed(c.d))+'</td><td>'+esc(c.m.name)+'</td><td>'+(c.v.off?'Stopped':(c.first?'Started: ':'Changed to: ')+esc(verText(c.v)))+'</td></tr>').join('')+'</tbody></table>':'<p class="rmut">No changes.</p>');
    parts.push(h+'</section>')}
  const charts=[];
  if(RP.bp){
    const P=[[7,'Last 7 days'],[30,'Last 30 days'],[90,'Last 3 months']].map(([n,l])=>({n,l,...bpDomain(n)}));
    let h='<section class="rsec"><h2>Blood pressure</h2><table class="rtbl"><thead><tr><th>Period</th><th>Readings</th><th>Average</th><th>Highest</th><th>Lowest</th><th>Avg pulse</th></tr></thead><tbody>'+P.map(p=>{const rs=p.rs;if(!rs.length)return '<tr><td>'+p.l+'</td><td>0</td><td>—</td><td>—</td><td>—</td><td>—</td></tr>';const hi=rs.reduce((a,b)=>b.sys>a.sys?b:a),lo=rs.reduce((a,b)=>b.sys<a.sys?b:a),pl=rs.filter(r=>r.pulse!=null);return '<tr><td>'+p.l+'</td><td>'+rs.length+'</td><td>'+Math.round(avg(rs.map(r=>r.sys)))+'/'+Math.round(avg(rs.map(r=>r.dia)))+'</td><td>'+hi.sys+'/'+hi.dia+'</td><td>'+lo.sys+'/'+lo.dia+'</td><td>'+(pl.length?Math.round(avg(pl.map(r=>r.pulse))):'—')+'</td></tr>'}).join('')+'</tbody></table><p class="rmut">mmHg. Each pair of charts below shares the same dates and scale. Systolic is the upper line, diastolic the lower.</p></section>';
    parts.push(h);
    P.forEach((p,i)=>{parts.push('<section class="rsec rpair"><h3>'+p.l+' ('+esc(fmtShort(p.start))+' – '+esc(fmtShort(p.end))+')</h3><div class="rcharts"><div><h4>Every reading</h4><div class="cw" id="rc'+i+'a"></div></div><div><h4>Daily average</h4><div class="cw" id="rc'+i+'b"></div></div></div></section>');
      charts.push({id:'rc'+i+'a',data:p.rs,dom:p.dom,kind:'ind'},{id:'rc'+i+'b',data:p.da,dom:p.dom,kind:'avg'})})}
  if(RP.comp){
    const C=[[7,'Last 7 days'],[30,'Last 30 days'],[90,'Last 90 days']].map(([n,l])=>({l,...compData(n)}));
    let h='<section class="rsec"><h2>Compliance</h2><p class="rmut">Held doses were skipped because a reading was below the medicine\u2019s hold limit. They count as following instructions.</p><table class="rtbl"><thead><tr><th>Period</th><th>Scheduled</th><th>Taken</th><th>Held</th><th>Missed</th><th>Taken or held</th></tr></thead><tbody>'+C.map(c=>{const hd=c.held.length;return '<tr><td>'+c.l+'</td><td>'+c.N+'</td><td>'+(c.T-hd)+'</td><td>'+hd+'</td><td>'+(c.N-c.T)+'</td><td><b>'+pct(c.T,c.N)+'</b></td></tr>'}).join('')+'</tbody></table>';
    const c30=C[1],per=Object.values(c30.per).sort((a,b)=>a.m.name.localeCompare(b.m.name));
    if(per.length)h+='<h3>By medication, last 30 days</h3><table class="rtbl"><thead><tr><th>Medication</th><th>Scheduled</th><th>Taken or held</th><th>Held</th><th>Missed</th><th>As needed</th></tr></thead><tbody>'+per.map(p=>{const s=p.AM[1]+p.MID[1]+p.PM[1],d=p.AM[0]+p.MID[0]+p.PM[0];return '<tr><td>'+esc(p.m.name)+'</td><td>'+s+'</td><td>'+(s?d+' ('+pct(d,s)+')':'—')+'</td><td>'+(p.held||'—')+'</td><td>'+(s-d)+'</td><td>'+(p.prn?p.prn+'×':'—')+'</td></tr>'}).join('')+'</tbody></table>';
    const hs=C[2].held.slice().reverse();
    h+='<h3>Held doses, last 90 days</h3>'+(hs.length?'<table class="rtbl"><thead><tr><th>Date</th><th>Time</th><th>Medication</th><th>Reason</th></tr></thead><tbody>'+hs.map(x=>'<tr><td>'+esc(fmtMed(x.d))+'</td><td>'+SLOTN[x.s.slot]+(x.r.at?', '+esc(fmtTime(x.r.at)):'')+'</td><td>'+esc(x.s.m.name)+'</td><td>'+esc(x.r.why||'Held')+'</td></tr>').join('')+'</tbody></table>':'<p class="rmut">None.</p>');
    parts.push(h+'</section>')}
  if(RP.read){
    const rs=readings(addDays(t,-(RP.readN-1)),t).reverse();
    parts.push('<section class="rsec"><h2>Blood pressure readings, last '+RP.readN+' days</h2>'+(rs.length?'<table class="rtbl rnum"><thead><tr><th>Date</th><th>Reading</th><th>Time</th><th>Systolic</th><th>Diastolic</th><th>Pulse</th></tr></thead><tbody>'+rs.map(r=>'<tr><td>'+esc(fmt(r.date,{weekday:'short',month:'short',day:'numeric',year:'numeric'}))+'</td><td>'+r.slot+'</td><td>'+esc(fmtTime(r.time))+'</td><td>'+r.sys+'</td><td>'+r.dia+'</td><td>'+(r.pulse??'—')+'</td></tr>').join('')+'</tbody></table>':'<p class="rmut">No readings in this period.</p>')+'</section>')}
  $('rpBody').innerHTML=parts.length?parts.join(''):'<p class="rmut" style="padding:24px 0">Tick at least one section to include.</p>';
  $('rpPrint').disabled=!parts.length;
  for(const c of charts){const el=$(c.id);if(el)drawLine({el,data:c.data,dom:c.dom,kind:c.kind})}
}
$('reportBtn').onclick=openReport;
$('rpClose').onclick=closeReport;
$('rpOpts').addEventListener('change',()=>{RP={sched:$('rp-sched').checked,bp:$('rp-bp').checked,comp:$('rp-comp').checked,read:$('rp-read').checked,readN:+$('rp-readN').value};try{localStorage.setItem(RKEY,JSON.stringify(RP))}catch(e){}renderReport()});
$('rpPrint').onclick=()=>{try{window.print()}catch(e){toast('Printing isn\u2019t available here. Press Ctrl+P instead.')}};
addEventListener('keydown',e=>{if(e.key==='Escape'&&!$('report').hidden&&!document.querySelector('dialog[open]'))closeReport()});

/* ---------- automatic daily backup ---------- */
const ABKEY='calcheck-autobackup';
let AB={on:false,name:'',date:null,at:null,eod:null},abNeed=false,abBusy=false,abFail=false,nag='',nagLater=0,dayAsked=null;const EOD_HOUR=17;
function abLoad(){try{const r=JSON.parse(localStorage.getItem(ABKEY)||'null');if(r&&typeof r==='object')AB={on:!!r.on,name:String(r.name||''),date:isDate(r.date)?r.date:null,at:+r.at||null,eod:isDate(r.eod)?r.eod:null}}catch(e){}}
abLoad();
const abSupported=typeof window.showSaveFilePicker==='function'&&typeof indexedDB!=='undefined';
function abSave(){try{localStorage.setItem(ABKEY,JSON.stringify(AB))}catch(e){}}
function idb(){return new Promise((res,rej)=>{const r=indexedDB.open('calcheck',1);r.onupgradeneeded=()=>r.result.createObjectStore('kv');r.onsuccess=()=>res(r.result);r.onerror=()=>rej(r.error)})}
async function kv(op,k,v){const db=await idb();return new Promise((res,rej)=>{const st=db.transaction('kv',op==='get'?'readonly':'readwrite').objectStore('kv'),q=op==='get'?st.get(k):op==='set'?st.put(v,k):st.delete(k);q.onsuccess=()=>res(q.result);q.onerror=()=>rej(q.error)})}
function hasData(){return S.meds.length>0||Object.keys(S.days).length>0}
async function abWrite(h){const w=await h.createWritable();await w.write(backupText());await w.close()}
async function runAuto(fromClick){
  if(!abSupported||abBusy||!loaded)return;abLoad();if(!AB.on)return;
  if(!fromClick&&AB.date===today()){if(abNeed&&!abFail){abNeed=false;renderBanner()}return}
  abBusy=true;abFail=false;
  try{
    const h=await kv('get','bkHandle');
    if(!h){AB.on=false;abSave();abNeed=false;renderBanner();return}
    let perm=await h.queryPermission({mode:'readwrite'});
    if(perm!=='granted'){
      if(!fromClick){abNeed=true;renderBanner();return}
      perm=await h.requestPermission({mode:'readwrite'});
      if(perm!=='granted'){abNeed=true;renderBanner();toast('Backup not saved: permission wasn\u2019t given');return}
    }
    if(!hasData()){abNeed=false;renderBanner();return}
    await abWrite(h);
    AB.date=today();AB.at=Date.now();AB.name=h.name;if(fromClick&&new Date().getHours()>=EOD_HOUR)AB.eod=today();abSave();abNeed=false;markBackup();abNote();
    toast('Backup saved to '+h.name);
  }catch(e){console.warn('Backup:',e);abNeed=true;abFail=true;renderBanner();if(fromClick)toast('Couldn\u2019t save the backup. Try choosing the backup file again.')}
  finally{abBusy=false;if($('backupDlg').open)abNote()}
}
async function chooseAuto(){
  if(!abSupported){$('abErr').textContent='This browser can\u2019t save to a chosen file. Use Chrome or Edge.';$('abErr').hidden=false;return}
  try{
    const h=await window.showSaveFilePicker({suggestedName:'Calendar Check backup.json',types:[{description:'Calendar Check backup',accept:{'application/json':['.json']}}]});
    await kv('set','bkHandle',h);AB={on:true,name:h.name,date:null,at:null,eod:AB.eod};abSave();abFail=false;
    if(hasData()){await abWrite(h);AB.date=today();AB.at=Date.now();if(new Date().getHours()>=EOD_HOUR)AB.eod=today();abSave();markBackup()}
    abNeed=false;abNote();renderBanner();toast('Automatic daily backup is on');
  }catch(e){if(e&&e.name!=='AbortError'){$('abErr').textContent='Couldn\u2019t use that file. Choose a folder you can save to, such as one in Documents (not Program Files).';$('abErr').hidden=false}}
}
async function offAuto(){AB={on:false,name:'',date:null,at:null,eod:AB.eod};abSave();abFail=false;abNeed=false;abNote();renderBanner();toast('Automatic daily backup is off');try{await kv('del','bkHandle')}catch(e){}}
function abNote(){if(!$('abNote'))return;
  $('abNote').textContent=!abSupported?'Not available in this browser. Use Chrome or Edge.':AB.on?'On. Saves to \u201c'+AB.name+'\u201d'+(AB.date?', last saved '+fmtMed(AB.date)+(AB.at?' at '+new Date(AB.at).toLocaleTimeString(undefined,{hour:'numeric',minute:'2-digit'}):''):'')+'.'+(AB.date!==today()&&hasData()?(abFail?' Today\u2019s backup couldn\u2019t be saved to that file. Choose the backup file again.':' Today\u2019s backup hasn\u2019t been saved yet. Click \u201cBack up now\u201d.'):' The same file is replaced each time.'):'Off. Choose a backup file to turn it on.';
  $('abChoose').textContent=AB.on?'Change backup file':'Choose backup file';$('abOff').hidden=!AB.on;$('abNow').hidden=!AB.on;$('abErr').hidden=true}
$('abChoose').onclick=chooseAuto;$('abOff').onclick=offAuto;$('abNow').onclick=()=>runAuto(true);
/* Backup pop-ups: 'day' when the browser needs a click before today's backup, 'eod' after 5 PM */
function nagCheck(){
  if(!loaded||!hasData()||$('nagDlg').open||uiBusy()||abBusy)return;abLoad();if(!AB.on)return;const t=today();
  if(AB.on&&abNeed&&AB.date!==t&&dayAsked!==t){dayAsked=t;openNag('day');return}
  if(new Date().getHours()>=EOD_HOUR&&AB.eod!==t&&Date.now()>=nagLater)openNag('eod')}
function openNag(k){nag=k;const day=k==='day';
  $('ngTitle').textContent=day?'Today\u2019s backup hasn\u2019t been saved yet':'Do you want to create an end-of-day backup?';
  $('ngBody').textContent=day?(abFail?'The app couldn\u2019t save to \u201c'+AB.name+'\u201d. The file may have been moved, or its folder isn\u2019t available. Choose where to save it.':'The browser needs your OK before it can save to \u201c'+AB.name+'\u201d. If it offers \u201cAllow on every visit\u201d, choose that and daily backups will save on their own.'):(AB.on?'This saves everything entered so far today to \u201c'+AB.name+'\u201d.':'This saves a backup file to your Downloads folder.');
  $('ngYes').textContent=day?(abFail?'Choose backup file':'Save today\u2019s backup'):'Create backup';$('ngSkip').textContent=day?'Not now':'Skip today';$('ngLater').hidden=day;$('nagDlg').showModal();$('ngYes').focus()}
$('ngYes').onclick=()=>{const k=nag;$('nagDlg').close();if(k==='day'&&abFail){chooseAuto();return}if(AB.on){runAuto(true).then(()=>{if(AB.eod!==today())nagLater=Date.now()+36e5});return}$('bkSave').click();AB.eod=today();abSave();toast('Backup saved to Downloads')};
$('ngSkip').onclick=()=>{$('nagDlg').close();if(nag==='eod'){abLoad();AB.eod=today();abSave()}};
$('ngLater').onclick=()=>{$('nagDlg').close();nagLater=Date.now()+36e5};
$('nagDlg').addEventListener('cancel',()=>{if(nag==='eod')nagLater=Date.now()+36e5});
setTimeout(nagCheck,4000);setInterval(nagCheck,20000);
/* ---------- start ---------- */
let lastDay=today();
setInterval(()=>{if(loaded&&tab==='log'&&sel===today()&&!uiBusy()&&!/INPUT|TEXTAREA/.test(document.activeElement?.tagName||''))renderDay()},60000);
function dayCheck(){const t=today();if(t!==lastDay){if(sel===lastDay){sel=t;calMonth=t.slice(0,7)}lastDay=t;if(loaded&&!uiBusy()){renderBanner();renderView()}runAuto(false)}}
setInterval(dayCheck,60000);
document.addEventListener('visibilitychange',()=>{if(document.hidden)flushNote();else dayCheck()});
addEventListener('pagehide',flushNote);
setInterval(applyIncoming,1000);

/* ---------- sign-in screen and sync status ---------- */
function gate(msg,{signIn=false,signOut=false}={}){$('gate').hidden=false;document.body.classList.add('gated');$('gateMsg').textContent=msg;$('gateIn').hidden=!signIn;$('gateOut').hidden=!signOut}
$('gateIn').onclick=()=>Cloud.signIn();
$('gateOut').onclick=()=>Cloud.signOut();
$('acctOut').onclick=async()=>{flushNote();$('backupDlg').close();
  if(await Cloud.allSaved())confirmBox('Sign out on this device?','The records are removed from this device. They stay in the cloud and on the other devices.','Sign out',()=>Cloud.signOut());
  else confirmBox('Some entries haven\u2019t synced yet','This device has entries that haven\u2019t reached the cloud. Signing out now loses them. Connect to the internet and wait for \u201cSynced\u201d first.','Sign out and lose them',()=>Cloud.signOut())};
Cloud.start({
  gate,
  records(next){incoming=next;const first=!loaded;applyIncoming();if(first){$('gate').hidden=true;document.body.classList.remove('gated');renderBanner();renderView();runAuto(false)}},
  status(s){sync=s;renderSync();renderBanner()},
});
if('serviceWorker'in navigator)navigator.serviceWorker.register('sw.js').catch(()=>{});
