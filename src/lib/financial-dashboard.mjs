// Centrale financiële rekenfuncties. Bedragen in euro, reconciliatie in centen.
const categories=["materiaal","autokosten","boetes","schulden","afval","brandstof","gereedschap","eigen_verbruik","hotel","telefoon","leadkosten","storage","huur","boekhoudkosten","profit","overig"];
const costKeys=["vehicle","fuel","storage","insurance","phone","software","accountant","tools","leads","materials","other"];
const defaultKinds={"materiaal":"operational","autokosten":"operational","boetes":"unknown","schulden":"debt","afval":"operational","brandstof":"operational","gereedschap":"unknown","eigen_verbruik":"private","hotel":"unknown","telefoon":"operational","leadkosten":"operational","storage":"operational","huur":"unknown","boekhoudkosten":"operational","profit":"unknown","overig":"unknown"};
function cents(n){return Math.round(n*100);}

function money(n){return cents(n)/100;}

function known(n){return typeof n==='number'&&Number.isFinite(n);}

function nonnegative(n){return known(n)&&n>=0;}

function sumKnown(xs){return xs.every(known)?money(xs.reduce((a,b)=>a+b,0)):null;}

function ratio(n,d){return known(n)&&known(d)&&d>0?n/d:null;}

function reserve(profit,rate){return known(profit)&&nonnegative(rate)&&rate<=100?money(Math.max(0,profit)*rate/100):null;}

function validDate(s){if(typeof s!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(s))return false;const d=new Date(s+'T00:00:00Z');return Number.isFinite(d.getTime())&&d.toISOString().slice(0,10)===s;}

function dayCounts(start,end,weekdays=[1,2,3,4,5,6]){
  if(!validDate(start)||!validDate(end)||start>end)return null;
  const from=Date.parse(start),to=Date.parse(end);const days=(to-from)/86400000+1;
  if(days>36600)return null;
  const selected=new Set(weekdays.filter(d=>Number.isInteger(d)&&d>=0&&d<=6));
  const weeks=Math.floor(days/7);let available=weeks*selected.size;
  for(let i=weeks*7;i<days;i++)if(selected.has(new Date(from+i*86400000).getUTCDay()))available++;
  return {days,available};
}

function monthFraction(start,end){
  if(!dayCounts(start,end))return null;
  let cursor=new Date(start+'T00:00:00Z'),last=new Date(end+'T00:00:00Z'),months=0;
  while(cursor<=last){const first=new Date(Date.UTC(cursor.getUTCFullYear(),cursor.getUTCMonth(),1));const next=new Date(Date.UTC(cursor.getUTCFullYear(),cursor.getUTCMonth()+1,1));const until=Math.min(last.getTime()+86400000,next.getTime());months+=(until-cursor.getTime())/(next.getTime()-first.getTime());cursor=next;}
  return months;
}

function makeScenario(id,name){
  return {id,name,rate:60,billableHours:10,extraHours:0,daysPerMonth:24,weekdays:[1,2,3,4,5,6],months:1,start:'',end:'',outage:0,extraRevenue:0,materialSales:0,taxRate:30,costs:Object.fromEntries(costKeys.map(k=>[k,id==='B'&&(k==='materials'||k==='leads')?0:null])),privateMonthly:null,housingMonthly:0,housingBusiness:false,investments:0,expensedInvestment:0,depreciationMonthly:0,debt:0};
}

function simulate(s){
  const values=[s.rate,s.billableHours,s.extraHours,s.daysPerMonth,s.months,s.outage,s.extraRevenue,s.materialSales,s.taxRate,s.housingMonthly,s.investments,s.expensedInvestment,s.depreciationMonthly,s.debt];
  const exact=Boolean(s.start||s.end);
  const dc=exact?dayCounts(s.start,s.end,s.weekdays):null;
  const months=exact?monthFraction(s.start,s.end):s.months;
  if(!values.every(nonnegative)||s.daysPerMonth>31||s.billableHours+s.extraHours>24||s.outage>100||s.taxRate>100||!known(months)||months<=0||(exact&&!dc)||!Array.isArray(s.weekdays)||!s.weekdays.length||s.weekdays.some(x=>!Number.isInteger(x)||x<0||x>6))return null;
  const nominalDays=exact?dc.available:s.daysPerMonth*months;
  const workedDays=nominalDays*(1-s.outage/100), billable=workedDays*s.billableHours, totalHours=workedDays*(s.billableHours+s.extraHours);
  const dayRevenue=money(s.rate*s.billableHours);
  const weekRevenue=money(dayRevenue*new Set(s.weekdays).size*(1-s.outage/100)+(s.extraRevenue+s.materialSales)*12/52);
  const revenue=money(billable*s.rate+(s.extraRevenue+s.materialSales)*months);
  const monthlyCosts=sumKnown(costKeys.map(k=>nonnegative(s.costs[k])?s.costs[k]:null));
  const operating=monthlyCosts===null?null:money((monthlyCosts+(s.housingBusiness?s.housingMonthly:0))*months);
  const depreciation=money(s.depreciationMonthly*months);
  const preTax=operating===null?null:money(revenue-operating-depreciation-s.expensedInvestment);
  const tax=reserve(preTax,s.taxRate);
  const afterTax=preTax===null||tax===null?null:money(preTax-tax);
  const cash=afterTax===null?null:money(afterTax+depreciation-s.investments-s.debt);
  const privateSpend=nonnegative(s.privateMonthly)?money((s.privateMonthly+(s.housingBusiness?0:s.housingMonthly))*months):null;
  const free=cash===null||privateSpend===null?null:money(cash-privateSpend);
  const breakEven=operating===null?null:money((operating+depreciation+s.expensedInvestment)/months);
  return {months,nominalDays,workedDays,billable,totalHours,dayRevenue,weekRevenue,revenue,monthRevenue:money(revenue/months),operating,depreciation,preTax,tax,afterTax,cash,privateSpend,free,effectiveHour:ratio(afterTax,totalHours),effectiveDay:ratio(afterTax,workedDays),freePerHour:ratio(free,totalHours),breakEven,breakEvenRate:breakEven===null?null:ratio(Math.max(0,breakEven*months-(s.extraRevenue+s.materialSales)*months),billable)};
}

function summarizeExpenses(rows,credits,rules={}){
  const groups=Object.fromEntries(categories.map(category=>[category,{category,gross:0,count:0,external:0,internal:0,operating:0,unknown:0,vat:0,vatUnknown:0,asset:0,debt:0,private:0,tax:0,vatPaid:0,nonDeductible:0,parts:[]}]));
  const seen=new Map(),creditSeen=new Set();let duplicates=0,invalid=0,allocationIssues=0,gross=0,external=0,operating=0,unknown=0,vat=0,vatUnknown=0,asset=0,debt=0,privateOut=0,tax=0,vatPaid=0,nonDeductible=0,privateIn=0;
  for(const row of rows){
    if(!row||!row.id||!nonnegative(row.amount_incl_btw)){invalid++;continue;}
    const id=row.paid_bank_transaction_id||row.id;
    if(seen.has(id)){duplicates++;if(seen.get(id)!==cents(row.amount_incl_btw))invalid++;continue;}
    seen.set(id,cents(row.amount_incl_btw));gross+=cents(row.amount_incl_btw);
    let parts=Array.isArray(row.category_allocations)&&row.category_allocations.length?row.category_allocations:[row];
    if(parts.some(p=>!nonnegative(p.amount_incl_btw))||parts.reduce((s,p)=>s+cents(p.amount_incl_btw),0)!==cents(row.amount_incl_btw)){allocationIssues++;parts=[{...row,category:'overig',vat_known:false}];}
    const counted=new Set();
    for(const p of parts){
      const category=row.is_internal_transfer===true?'profit':categories.includes(p.category)?p.category:'overig';
      const g=groups[category],amount=cents(p.amount_incl_btw);g.gross+=amount;
      if(!counted.has(category)){g.count++;counted.add(category);}
      const rule=rules[row.id]||rules[category]||{};
      const kind=row.is_internal_transfer===true?'internal':category==='eigen_verbruik'?'private':category==='schulden'?'debt':rule.kind||defaultKinds[category];
      let op=0,knownVat=0,missingVat=0,unclassified=0;
      if(kind==='internal'){g.internal+=amount;}
      else{
        g.external+=amount;external+=amount;
        if(kind==='private'){g.private+=amount;privateOut+=amount;}
        else if(kind==='debt'){g.debt+=amount;debt+=amount;}
        else if(kind==='tax'||kind==='vatPayment'){g.tax+=amount;tax+=amount;if(kind==='vatPayment'){g.vatPaid+=amount;vatPaid+=amount;}}
        else if(kind==='unknown'){g.unknown+=amount;unknown+=amount;unclassified=amount;}
        else if(kind==='operational'||kind==='asset'||kind==='nonDeductible'){
          const pct=rule.deductibleVat;
          const documented=p.vat_known===true&&nonnegative(p.btw_amount)&&nonnegative(p.amount_excl_btw)&&cents(p.btw_amount)+cents(p.amount_excl_btw)===amount;
          if(pct===0||(documented&&p.btw_amount===0))knownVat=0;
          else if(documented&&nonnegative(pct)&&pct<=100)knownVat=Math.round(cents(p.btw_amount)*pct/100);
          else missingVat=amount;
          g.vat+=knownVat;vat+=knownVat;g.vatUnknown+=missingVat;vatUnknown+=missingVat;
          if(kind==='operational'){op=amount-knownVat;g.operating+=op;operating+=op;}
          else if(kind==='asset'){g.asset+=amount;asset+=amount;}
          else{op=amount-knownVat;g.operating+=op;operating+=op;g.nonDeductible+=op;nonDeductible+=op;}
        }else{g.unknown+=amount;unknown+=amount;unclassified=amount;}
      }
      g.parts.push({id:row.id,date:row.date,name:row.supplier_name||'',gross:amount/100,kind,operating:op/100,vat:knownVat/100,vatUnknown:missingVat/100,unknown:unclassified/100});
    }
  }
  for(const row of credits){
    if(!row||row.category!=='eigen_verbruik'||!row.id||!nonnegative(row.amount_incl_btw))continue;
    const id=row.paid_bank_transaction_id||row.id;if(creditSeen.has(id))continue;creditSeen.add(id);privateIn+=cents(row.amount_incl_btw);
  }
  const categorySum=Object.values(groups).reduce((a,g)=>a+g.gross,0);
  for(const g of Object.values(groups))for(const k of ['gross','external','internal','operating','unknown','vat','vatUnknown','asset','debt','private','tax','vatPaid','nonDeductible'])g[k]/=100;
  const complete=!invalid&&!allocationIssues&&!unknown&&!vatUnknown;
  return {groups,gross:gross/100,external:external/100,internal:(gross-external)/100,categorySum:categorySum/100,delta:(gross-categorySum)/100,duplicates,invalid,allocationIssues,operatingKnown:operating/100,operating:complete?operating/100:null,unknown:unknown/100,vatKnown:vat/100,vatUnknown:vatUnknown/100,asset:asset/100,debt:debt/100,privateOut:privateOut/100,privateIn:privateIn/100,privateNet:(privateOut-privateIn)/100,tax:tax/100,vatPaid:vatPaid/100,nonDeductible:nonDeductible/100,complete};
}

function optimize(summary,reductions){
  let saved=0,profitSaved=0,vatSaved=0,unresolved=0,materialWarning=false;
  for(const [category,g] of Object.entries(summary.groups)){
    const requested=reductions[category];const base=g.external;
    const amount=requested==='all'?base:nonnegative(requested)?Math.min(base,requested):0;
    if(!amount||!base)continue;
    const f=amount/base;saved+=amount;
    profitSaved+=g.operating*f;vatSaved+=g.vat*f;
    if(g.unknown||g.vatUnknown)unresolved+=amount;
    if(category==='materiaal')materialWarning=true;
  }
  return {saved:money(saved),profitSaved:unresolved?null:money(profitSaved),vatSaved:unresolved?null:money(vatSaved),unresolved:money(unresolved),materialWarning};
}

function splitVat(gross,rate,deductible=100){
  if(!known(gross)||!nonnegative(deductible)||deductible>100)return null;
  if(rate==='reverse'||rate==='none'||rate===0)return {net:money(gross),vat:0,deductible:0};
  if(rate!==9&&rate!==21)return null;
  const net=money(gross/(1+rate/100)),vat=money(gross-net);
  return {net,vat,deductible:money(vat*deductible/100)};
}

function summarizeInvoices(invoices,start,end){
  const issued=invoices.filter(i=>i.issued&&i.date&&i.date>=start&&i.date<=end);
  const unknownDates=invoices.some(i=>i.issued&&!i.date);
  const sumField=(field)=>unknownDates?null:sumKnown(issued.map(i=>i[field]));
  const allIssued=invoices.filter(i=>i.issued);
  const payments=allIssued.flatMap(i=>i.payments||[]);
  const unknownPayments=allIssued.some(i=>i.paymentsComplete!==true)||payments.some(p=>!p.date||!known(p.amount));
  const selectedPayments=payments.filter(p=>p.date&&p.date>=start&&p.date<=end);
  const received=unknownPayments?null:sumKnown(selectedPayments.map(p=>p.amount));
  const receivedVat=unknownPayments?null:sumKnown(selectedPayments.map(p=>p.vat));
  return {gross:sumField('gross'),revenue:sumField('net'),vatBilled:sumField('vat'),received,receivedVat,open:sumKnown(allIssued.map(i=>i.open)),count:issued.length,unknownDates,unknownPayments};
}
function dashboardTime(rows){
  const result={days:{},excluded:0};
  const seen=new Set(),byDate=new Map();
  for(const row of rows){
    if(!row||!validDate(row.work_date)){result.excluded++;continue;}
    const source=String(row.source||'');
    if(source!=='manual'&&!source.startsWith('gps_tracking_')){result.excluded++;continue;}
    const key=row.gps_work_session_id||row.id;
    if(key&&seen.has(key))continue;if(key)seen.add(key);
    const list=byDate.get(row.work_date)||[];list.push(row);byDate.set(row.work_date,list);
  }
  const time=(v)=>typeof v==='string'&&/^\d\d:\d\d(?::\d\d)?$/.test(v)?Number(v.slice(0,2))*60+Number(v.slice(3,5)):null;
  const n=(v)=>typeof v==='number'&&Number.isFinite(v)&&v>=0?v:typeof v==='string'&&v.trim()&&Number.isFinite(Number(v))&&Number(v)>=0?Number(v):0;
  for(const [date,list] of byDate){
    let onsite=0,supplier=0,drive=0,manual=0,unsplit=0,overlap=false,gpsRows=0,manualRows=0;
    const intervals=[];
    for(const row of list){
      const recorded=row.exact_minutes==null?n(row.worked_hours)*60:n(row.exact_minutes);
      const start=time(row.start_time),end=time(row.end_time);
      if(list.length>1&&(start===null||end===null||end<=start))overlap=true;
      if(start!==null&&end!==null&&end>start){
        if(intervals.some(([a,b])=>start<b&&end>a))overlap=true;
        intervals.push([start,end]);
      }
      if(row.source==='manual'){manual+=recorded;manualRows++;continue;}
      gpsRows++;
      const work=n(row.onsite_minutes),stop=n(row.supplier_stop_minutes),travel=['outbound_travel_minutes','return_travel_minutes','client_transfer_minutes','supplier_travel_minutes'].reduce((s,k)=>s+n(row[k]),0);
      onsite+=work;supplier+=stop;drive+=travel;unsplit+=Math.max(0,recorded-work-stop-travel);
    }
    result.days[date]={onsite:overlap?null:onsite,supplier:overlap||!gpsRows?null:supplier,drive:overlap||!gpsRows?null:drive,manual,unsplit:overlap?null:unsplit,total:overlap?null:onsite+supplier+drive+manual+unsplit,overlap,gpsRows,manualRows};
  }
  return result;
}

export { dashboardTime, money, known, sumKnown, ratio, reserve, validDate, dayCounts, monthFraction, makeScenario, simulate, summarizeExpenses, optimize, splitVat, summarizeInvoices, categories, costKeys, defaultKinds };
