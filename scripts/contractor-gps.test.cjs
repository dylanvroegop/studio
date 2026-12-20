const { test } = require('node:test');
const assert = require('node:assert/strict');
const ts = require('typescript');
const fs = require('node:fs');
const path = require('node:path');
function loader(stubs = {}) {
  stubs = {'./contractor-context-server':{loadContractorOwnContext:async()=>({sites:[],visits:{},pending:false,warnings:[],signature:'test'})},'./contractor-travel-server':{calculateContractorTravel:async()=>undefined},...stubs};
  const cache = new Map();
  function load(file) {
    file = path.resolve(file);
    if (cache.has(file)) return cache.get(file).exports;
    const module = { exports: {} }; cache.set(file, module);
    const code = ts.transpileModule(fs.readFileSync(file, 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: true } }).outputText;
    const req = name => stubs[name] || (name.startsWith('@/') ? load('src/'+name.slice(2)+'.ts') : name.startsWith('.') ? load(path.resolve(path.dirname(file), name + '.ts')) : require(name));
    new Function('require', 'module', 'exports', code)(req, module, module.exports);
    return module.exports;
  }
  return load;
}
const load = loader();
const c = load('src/lib/contractor.ts'), gps = load('src/lib/contractor-gps.ts');
const a = '10000000-0000-4000-8000-000000000001', b = '10000000-0000-4000-8000-000000000002';
const projects = [{ id: a, name: 'A', address: 'Straat 1 Amsterdam', coords: { lat: 52.2, lng: 5 }, active: true },
 { id: b, name: 'B', address: 'Straat 2 Amsterdam', coords: { lat: 52.4, lng: 5 }, active: true }];
const point = (clock, lat = 52.2, date = '2026-12-07') => ({ latitude: lat, longitude: 5, speed_kmh: 0, recorded_at: `${date}T${clock}:00Z` });
const points = [point('07:00'), point('07:10'), point('07:20'), point('07:30'), point('08:00',52.4), point('08:10',52.4), point('08:20',52.4)];
const suggestion = gps.calculateContractorGps(points, projects, null);
const observation = { date: '2026-12-07', checkedAt: '2026-12-13T10:00:00Z', fingerprint: 'x', pointCount: points.length, suggestion, warnings: [] };

test('zelfde bezoekherkenning als klanten, alleen projecttijd en tussenritten', () => {
 assert.equal(suggestion.start, '08:00'); assert.equal(suggestion.end, '09:20');
 assert.equal(suggestion.hours, 1.33);
 assert.deepEqual(suggestion.projectHours, { [a]: .5, [b]: .83 });
 assert.equal(c.projectHoursTotal(suggestion.projectHours), suggestion.hours);
});
test('materiaalrit of GPS-gat op hetzelfde project telt volledig mee', () => {
 const s = gps.calculateContractorGps([point('07:00'), point('07:10'), point('12:00'), point('12:10')], projects, null);
 assert.equal(s.hours, 5.17); assert.equal(s.projectHours[a], 5.17);
 assert.ok(!s.warnings.some(w => w.includes('niet als werktijd')));
});
test('07:17–17:56 telt 10,65 uur bij ontbrekende heenrit; alle tussentijd telt, terugrit niet', () => {
 const s = gps.calculateContractorGps([
  point('05:30',52.8), point('05:40',52.8), // hotel voor de eerste aankomst
  point('06:17'), point('06:27'), point('07:45'), point('07:55'), // 78 minuten materiaal/GPS-gat
  point('16:46',52.4), point('16:56',52.4), // laatste project; ook lange tussenrit telt
  point('17:10',52.8), point('17:20',52.8), // hotel na het laatste vertrek
 ], projects, {lat:52.8,lng:5});
 assert.equal(s.start,'07:17'); assert.equal(s.end,'17:56'); assert.equal(s.hours,10.65);
 assert.equal(c.projectHoursTotal(s.projectHours),10.65);
 assert.equal(gps.contractorGpsHours(s,30),10.15);
 assert.equal(gps.contractorGpsHours(s,0),10.65);
 assert.equal(s.outboundStartUncertain,false);
});
test('eerste rit, nachtelijke stilstand en laatste hotelrit tellen niet mee als arbeid', () => {
 const driving=(clock,lat)=>({...point(clock,lat),speed_kmh:30});
 const s=gps.calculateContractorGps([
  point('00:00',52.8),point('06:00',52.8),point('06:10',52.8),
  driving('06:11',52.79),driving('06:12',52.78),
  point('06:17'),point('06:27'),point('16:46',52.4),point('16:56',52.4),
  driving('17:00',52.6),point('17:20',52.8),point('17:30',52.8),
 ],projects,{lat:52.8,lng:5});
 assert.equal(s.start,'07:17'); assert.equal(s.firstArrival,'07:17'); assert.equal(s.end,'17:56');
 assert.equal(s.hours,10.65); assert.equal(s.projectHours[a],.17);
 assert.equal(c.projectHoursTotal(s.projectHours),10.65); assert.equal(s.outboundStartUncertain,false);
});
test('tracker begint al onderweg: alleen aankomst start de arbeidsuren', () => {
 const s=gps.calculateContractorGps([
  {...point('06:01',52.7),speed_kmh:25}, {...point('06:02',52.69),speed_kmh:25},
  point('06:17'),point('06:27'),point('16:46',52.4),point('16:56',52.4),
 ],projects,null);
 assert.equal(s.start,'07:17'); assert.equal(s.hours,10.65); assert.equal(s.outboundStartUncertain,false);
 assert.ok(!s.warnings.some(w=>w.includes('eerdere reistijd kan ontbreken')));
});
test('losse snelheidsruis voor de eerste rit vervroegt de werkdag niet', () => {
 const s=gps.calculateContractorGps([
  {...point('00:01',52.7),speed_kmh:25}, point('00:02',52.7),
  point('06:17'),point('06:27'),
 ],projects,null);
 assert.equal(s.start,'07:17'); assert.equal(s.hours,.17); assert.equal(s.outboundStartUncertain,false);
});
test('passeren, ruis en dubbele adressen leveren geen automatische werkuren op', () => {
 assert.equal(gps.calculateContractorGps([point('07:00'), point('07:05')], projects, null), null);
 assert.equal(gps.calculateContractorGps(points.map(p => ({ ...p, accuracy_m: 999 })), projects, null), null);
 assert.equal(gps.calculateContractorGps([point('07:00'), point('07:10')], [projects[0], { ...projects[1], coords: projects[0].coords }], null), null);
 assert.equal(gps.calculateContractorGps([point('07:00'), point('07:10')], [{ ...projects[0], active:false }], null), null);
});
test('lege dag automatisch ingevuld zonder materialen of notitie kwijt te raken', () => {
 const day = { ...c.emptyDay(observation.date), note: 'Bestaande notitie', materials: [] };
 const result = gps.mergeContractorGpsDay(day, observation, false);
 assert.equal(result.source, 'gps_auto'); assert.equal(result.note, day.note);
 assert.deepEqual(result.materials, []); assert.equal(c.contractorDaySchema.safeParse(result).success, true);
 assert.deepEqual(gps.mergeContractorGpsDay(result, observation, false), result);
});
test('handmatige 10 uur, nulcorrectie en bestaande GPS-bevestiging blijven exact behouden', () => {
 for (const day of [{...c.emptyDay(observation.date), hours:10, projectIds:[a]}, {...c.emptyDay(observation.date), gpsManual:true}, {...c.emptyDay(observation.date), source:'gps', hours:2}]) {
  assert.deepEqual(gps.mergeContractorGpsDay(day, observation, false), day);
 }
});
test('gefactureerde week is onveranderlijk, ook bij nieuwe adresherkenning', () => {
 const data = { ...c.emptyContractor(), projects, days:[{...c.emptyDay(observation.date), source:'gps_auto', hours:10, projectIds:[a]}] };
 assert.deepEqual(gps.applyContractorGpsObservations(data, [observation], {'2026-12-07':{id:'invoice'}}),data);
});
test('weggevallen match wist alleen afgeleide uren; geen GPS-data behoudt oude uren', () => {
 const day = gps.mergeContractorGpsDay(undefined, observation, false);
 assert.deepEqual(gps.mergeContractorGpsDay(day, {...observation, suggestion:null, pointCount:0},false),day);
 const empty = gps.mergeContractorGpsDay(day, {...observation,suggestion:null},false);
 assert.equal(empty.hours,0); assert.equal(c.contractorDaySchema.safeParse(empty).success,true);
});
test('alleen expliciete pauze wordt afgetrokken, vóór afronding naar decimale uren', () => {
 const s = {...suggestion,workMinutes:638,hours:10.63,start:'07:17',end:'17:55'};
 assert.equal(gps.contractorGpsHours(s,1),10.62);
 assert.equal(gps.contractorGpsHours(s,30),10.13);
 assert.equal(gps.contractorGpsHours(s,1440),0);
});

// Integratietest: echte synchronisatiefunctie met een transactionele documentstub
// en vaste antwoorden van GPS/geocoding; geen echte data schrijven.
function database(initial) {
 const values = new Map([['users/owner/contractor/private', structuredClone(initial)]]);
 const doc = key => ({ path:key, get:async()=>snap(key), collection:name=>({doc:id=>doc(key+'/'+name+'/'+id)}) });
 const snap = key => ({exists:values.has(key), data:()=>structuredClone(values.get(key))});
 return {values, doc, getAll:async(...refs)=>refs.map(r=>snap(r.path)),runTransaction:async callback=> {
  const writes=[];
  const result=await callback({get:async r=>snap(r.path),set:(r,v,o)=>writes.push(()=>values.set(r.path,o?.merge?{...values.get(r.path),...structuredClone(v)}:structuredClone(v))), update:(r,v)=>writes.push(()=>values.set(r.path,{...values.get(r.path),...structuredClone(v)}))});
  writes.forEach(w=>w()); return result;
 }};
}

test('server koppelt later adres, herkent eerdere dag en bewaart handmatige invoer', async () => {
 const today = c.todayAmsterdam(); const earlier = c.addDays(today,-10); let geocoded=0, fetched=0;
 const data = {...c.emptyContractor(), projects:[{...projects[0],address:'',coords:null}], days:[{...c.emptyDay(earlier),hours:10,projectIds:[a]}]};
 const db = database({rev:1,data,invoiceWeeks:{}}); const key='users/owner/contractor/private';
 const oldEnv = { ...process.env }; const oldFetch = global.fetch;
 process.env.CALVORA_USER_ID='owner'; process.env.TRACCAR_API_TOKEN='test';process.env.TRACCAR_SERVER_URL='https://tracker.test';process.env.TRACCAR_DEVICE_IDENTIFIER='device';
 global.fetch=async url=> {
  if(String(url).includes('/api/devices')) return {ok:true,json:async()=>[{id:1,uniqueId:'device'}]};
  fetched++;
  const date=new URL(url).searchParams.get('from'); const localDate=new Intl.DateTimeFormat('sv-SE',{timeZone:'Europe/Amsterdam'}).format(new Date(date));
  return {ok:true,json:async()=>localDate===earlier?[point('07:00',52.2,earlier),point('07:10',52.2,earlier)].map(p=>({...p,deviceTime:p.recorded_at,speed:0})):[]};
 };
 try {
  const server=loader({'firebase-admin/firestore':{FieldValue:{serverTimestamp:()=> 'timestamp'}},'./supabase-admin':{supabaseAdmin:{from:()=>({select:()=>({eq:()=>({maybeSingle:async()=>({data:{enabled_from:'2026-08-26'}})})})})}},'./contractor-geocode':{geocodeContractorAddress:async()=>{geocoded++; return {coords:projects[0].coords};}}})('src/lib/contractor-gps-server.ts');
  await server.syncContractorGps(db,'owner',c.mondayOf(earlier)); assert.equal(fetched,0);
  db.values.get(key).data.projects[0].address='Straat 1 Amsterdam';
  await server.syncContractorGps(db,'owner',c.mondayOf(earlier));
  assert.equal(geocoded,1); assert.equal(db.values.get(key).data.days[0].hours,10);
  assert.equal(db.values.get('users/owner/contractor/gpsSync').from,'2026-08-26');
  const proof=db.values.get(key+'/gpsDays/'+earlier); assert.equal(proof.suggestion.hours,.17);
  const rev=db.values.get(key).rev;
  await server.syncContractorGps(db,'owner',c.mondayOf(earlier)); assert.equal(db.values.get(key).rev,rev);
  assert.equal(geocoded,1);
  const before=JSON.stringify([...db.values]); await server.syncContractorGps(db,'another-user'); assert.equal(JSON.stringify([...db.values]),before);
 } finally {global.fetch=oldFetch; process.env=oldEnv;}
});

const {mergeContractorSave}=load('src/lib/contractor-save.ts');
test('projectboodschappen en omschrijving blijven behouden bij GPS bijwerken',()=>{
 const base={...c.emptyContractor(),projects,days:[]};
 const row={id:'10000000-0000-4000-8000-000000000003',projectId:a,text:'Buitendeur',done:false,date:'2026-12-20'};
 const edited={...base,shopping:[row],projects:projects.map(p=>({...p,description:'Afbouw'}))};
 const latest=gps.applyContractorGpsObservations(base,[observation],{});
 const merged=mergeContractorSave(base,edited,latest);
 assert.deepEqual(merged.shopping,[row]);assert.equal(merged.projects[0].description,'Afbouw');
 assert.equal(merged.days[0].hours,suggestion.hours);
});
test('eerste boodschappen op twee apparaten worden per regel samengevoegd',()=>{
 const base={...c.emptyContractor(),projects,days:[]};
 const first={id:'10000000-0000-4000-8000-000000000003',projectId:a,text:'Buitendeur',done:false,date:'2026-12-20'};
 const second={...first,id:'10000000-0000-4000-8000-000000000004',projectId:b,text:'Binnendeur'};
 const merged=mergeContractorSave(base,{...base,shopping:[first]},{...base,shopping:[second]});
 assert.deepEqual(new Set(merged.shopping.map(row=>row.text)),new Set(['Buitendeur','Binnendeur']));
 const saved={...base,shopping:[first]};
 assert.throws(()=>mergeContractorSave(saved,{...saved,shopping:[{...first,text:'Deur A'}]},{...saved,shopping:[{...first,text:'Deur B'}]}),/elders handmatig/);
});
test('nieuwe rekenregel herberekent gecachte automatische dagen en herstart de historische scan',async()=>{
 const today=c.todayAmsterdam(), date=c.addDays(today,-2), from=c.addDays(today,-30);
 const oldDay={...c.emptyDay(date),source:'gps_auto',start:'07:17',end:'17:56',hours:9.35,projectIds:[a],projectHours:{[a]:9.35}};
 const data={...c.emptyContractor(),projects:[projects[0]],days:[oldDay]};
 const db=database({rev:1,data,invoiceWeeks:{}}), key='users/owner/contractor/private';
 const legacy=require('node:crypto').createHash('sha256').update(gps.contractorLocationKey(data)).digest('hex');
 db.values.set('users/owner/contractor/gpsSync',{fingerprint:legacy,from,trackingFrom:from,cursor:c.addDays(today,1)});
 db.values.set(key+'/gpsDays/'+date,{...observation,date,checkedAt:new Date().toISOString(),fingerprint:legacy,suggestion:{...suggestion,start:oldDay.start,end:oldDay.end,hours:9.35}});
 const oldEnv={...process.env}, oldFetch=global.fetch; let reread=0;
 process.env.CALVORA_USER_ID='owner';process.env.TRACCAR_API_TOKEN='test';process.env.TRACCAR_SERVER_URL='https://tracker.test';process.env.TRACCAR_DEVICE_IDENTIFIER='device';
 global.fetch=async url=>{
  if(String(url).includes('/api/devices'))return{ok:true,json:async()=>[{id:1,uniqueId:'device'}]};
  const d=new Intl.DateTimeFormat('sv-SE',{timeZone:'Europe/Amsterdam'}).format(new Date(new URL(url).searchParams.get('from')));
  if(d===date)reread++;
  return{ok:true,json:async()=>d===date?['06:17','06:27','16:46','16:56'].map(t=>({...point(t,52.2,date),deviceTime:point(t,52.2,date).recorded_at,speed:0})):[]};
 };
 try{
  const server=loader({'firebase-admin/firestore':{FieldValue:{serverTimestamp:()=> 'timestamp'}},'./supabase-admin':{supabaseAdmin:{}}})('src/lib/contractor-gps-server.ts');
  await server.syncContractorGps(db,'owner',c.mondayOf(date));
  const updated=db.values.get(key).data.days.find(d=>d.date===date);
  assert.equal(updated.hours,10.65);assert.equal(updated.projectHours[a],10.65);assert.equal(updated.source,'gps_auto');
  assert.equal(db.values.get('users/owner/contractor/gpsSync').cursor,c.addDays(from,3));
  assert.notEqual(db.values.get(key+'/gpsDays/'+date).fingerprint,legacy);assert.equal(reread,1);
  await server.syncContractorGps(db,'owner',c.mondayOf(date));assert.equal(reread,1);
 }finally{global.fetch=oldFetch;process.env=oldEnv;}
});

test('Opslaan voegt nieuwe achtergronduren samen met persoonlijke edits zonder verlies',()=>{
 const base={...c.emptyContractor(),projects,days:[]};
 const edited=structuredClone(base); edited.profile.name='Nieuwe naam';
 const latest=gps.applyContractorGpsObservations(base,[observation],{});
 const merged=mergeContractorSave(base,edited,latest);
 assert.equal(merged.profile.name,'Nieuwe naam'); assert.equal(merged.days[0].hours,suggestion.hours);
});
test('handmatige uren die tijdens een GPS-import worden ingevuld winnen van automatische uren',()=>{
 const base={...c.emptyContractor(),projects,days:[]};
 const edited={...base,days:[{...c.emptyDay(observation.date),hours:10,projectIds:[a],gpsManual:true}]};
 const latest=gps.applyContractorGpsObservations(base,[observation],{});
 assert.equal(mergeContractorSave(base,edited,latest).days[0].hours,10);
});
test('gelijktijdige handmatige uurcorrecties worden nooit stil overschreven',()=>{
 const base={...c.emptyContractor(),projects,days:[{...c.emptyDay(observation.date),hours:10,projectIds:[a]}]};
 const edited=structuredClone(base);edited.days[0].hours=11;
 const latest=structuredClone(base);latest.days[0].hours=12;
 assert.throws(()=>mergeContractorSave(base,edited,latest),/elders handmatig/);
});
test('later gewijzigd adres krijgt nooit oude automatisch gevonden coördinaten terug',()=>{
 const base={...c.emptyContractor(),projects:[{...projects[0],coords:null}]};
 const edited=structuredClone(base); edited.projects[0].address='Nieuwe straat 5';
 const latest=structuredClone(base); latest.projects[0].coords=projects[0].coords;
 const merged=mergeContractorSave(base,edited,latest);
 assert.equal(merged.projects[0].address,'Nieuwe straat 5'); assert.equal(merged.projects[0].coords,null);
});


test('eerst eigen klant: start pas bij aannemer; eigen klant na werk verlengt niets',()=>{
 const s=gps.calculateContractorGps([{...point('06:01',52.7),speed_kmh:25},{...point('06:02',52.69),speed_kmh:25},...points],projects,null,{ownVisits:[{name:'Peter',startAt:'2026-12-07T06:14:00Z',endAt:'2026-12-07T06:22:00Z'},{name:'Avond',startAt:'2026-12-07T17:00:00Z',endAt:'2026-12-07T18:00:00Z'}]});
 assert.equal(s.start,'08:00');assert.equal(s.end,'09:20');assert.equal(s.hours,1.33);assert.equal(s.outboundStartUncertain,false);
});
test('eigen klant tussendoor sluit gehele wisselperiode uit, zonder dubbeltelling',()=>{
 const visit={name:'Peter',startAt:'2026-12-07T07:40:00Z',endAt:'2026-12-07T07:50:00Z'};
 const s=gps.calculateContractorGps(points,projects,null,{ownVisits:[visit,visit]});
 assert.equal(s.hours,.83);assert.equal(s.ownClientMinutes,30);assert.equal(c.projectHoursTotal(s.projectHours),.83);assert.equal(gps.contractorGpsHours(s,10),.67);
});
test('expliciet bevestigde betaalde bespreking mag eerder beginnen dan de eerste klus',()=>{
 const s=gps.calculateContractorGps(points,projects,null,{startKind:'contractor',startTime:'07:30'});
 assert.equal(s.start,'07:30');assert.equal(s.hours,1.83);assert.equal(s.outboundStartUncertain,false);
 const own=gps.calculateContractorGps(points,projects,null,{startKind:'own',startTime:'07:30'});
 assert.equal(own.start,'08:00');
});
test('vaste km worden berekend ondanks handmatige uren, eigen km en facturen blijven behouden',()=>{
 const travel={origin:'Lelystad',kmOut:60,kmDay:10,kmBack:65,complete:true,legs:[],warnings:[]};
 const original={...c.emptyDay(observation.date),hours:10,gpsManual:true};
 const updated=gps.mergeContractorGpsDay(original,{...observation,travel},false);
 assert.equal(updated.hours,10);assert.equal(updated.kmOut,60);assert.equal(updated.kmBack,65);
 assert.deepEqual(gps.mergeContractorGpsDay({...original,kmManual:true},{...observation,travel},false),{...original,kmManual:true});
 assert.deepEqual(gps.mergeContractorGpsDay(original,{...observation,travel},true),original);
 const failed=gps.mergeContractorGpsDay({...original,kmOut:55},{...observation,travel:{...travel,complete:false}},false);
 assert.equal(failed.kmOut,55);
});
const review=load('src/lib/contractor-review.ts');
test('dagcontrole vervalt alleen bij nieuwe inhoud; bevestigde waarden blijven beschermd',()=>{
 const profile=c.emptyContractor().profile;
 const day=gps.mergeContractorGpsDay(undefined,observation,false);
 Object.assign(day,{reviewedAt:'today',reviewedDayKey:review.contractorDayReviewKey(day,profile),reviewedGpsKey:review.contractorEvidenceKey(observation),gpsManual:true,kmManual:true});
 assert.equal(review.contractorDayConfirmed(day,profile,{...observation,checkedAt:'later'}),true);
 assert.equal(review.contractorDayConfirmed({...day,hours:5},profile,observation),false);
 assert.equal(review.contractorDayConfirmed(day,profile,{...observation,suggestion:{...suggestion,hours:2}}),false);
 assert.deepEqual(gps.mergeContractorGpsDay(day,{...observation,suggestion:{...suggestion,hours:2}},false),day);
});
test('meldingen ma-za in Amsterdam, ook zomer-/wintertijd en beperkte inhaalperiode',()=>{
 assert.equal(review.contractorNotificationSlot(new Date('2026-12-14T06:30:00Z')),'start');
 assert.equal(review.contractorNotificationSlot(new Date('2026-12-19T17:00:00Z')),'review');
 assert.equal(review.contractorNotificationSlot(new Date('2026-12-20T17:00:00Z')),null);
 assert.equal(review.contractorNotificationSlot(new Date('2026-07-06T05:30:00Z')),'start');
 assert.equal(review.contractorNotificationSlot(new Date('2026-07-06T16:00:00Z')),'review');
 assert.equal(review.contractorNotificationSlot(new Date('2026-12-14T06:29:00Z')),null);
 assert.equal(review.contractorNotificationSlot(new Date('2026-12-14T20:01:00Z')),null);
});

test('routevergoeding gebruikt vaste opslag in plaats van hotel en telt leverancier tussen projecten mee',async()=>{
 const calls=[];
 const routeLoader=loader({'./driving-distance-server':{getDrivingDistance:async v=>{calls.push(v);return {distanceKmOneWay:v.originAddress==='Minervaweg 5'?60:v.destinationAddress==='Minervaweg 5'?65:5};}}});
 const calculate=routeLoader('src/lib/contractor-travel-server.ts').calculateContractorTravel;
 const values=new Map();const db={doc:key=>({get:async()=>({data:()=>values.get(key)}),set:async v=>values.set(key,v)})};
 const data={...c.emptyContractor(),profile:{...c.emptyContractor().profile,fixedTravel:true,originAddress:'Minervaweg 5'},projects,days:[]};
 const routePoints=[point('06:00',52.8),point('06:10',52.8),point('07:00'),point('07:10'),point('07:30',52.3),point('07:40',52.3),point('08:00',52.4),point('08:10',52.4),point('09:00',52.8),point('09:10',52.8)];
 const s=gps.calculateContractorGps(routePoints,projects,null);
 const t=await calculate(db,'owner',data,observation.date,routePoints,s);
 assert.equal(t.kmOut,60);assert.equal(t.kmBack,65);assert.equal(t.kmDay,10);assert.equal(t.legs.length,4);
 assert.equal(calls[0].originAddress,'Minervaweg 5');assert.equal(calls.at(-1).destinationAddress,'Minervaweg 5');
 assert.ok(!calls.some(v=>v.originAddress.includes('52.80000')||v.destinationAddress.includes('52.80000')));
 await calculate(db,'owner',data,observation.date,routePoints,s);assert.equal(calls.length,4,'roads cached');
 const manual=await calculate(db,'owner',{...data,days:[{...c.emptyDay(observation.date),hours:10,projectIds:[a,b]}]},observation.date,[],null);
 assert.equal(manual.kmOut,60);assert.equal(manual.kmDay,5);assert.equal(manual.kmBack,65);
 const empty=await calculate(db,'owner',{...data,days:[{...c.emptyDay(observation.date),projectIds:[a,b]}]},observation.date,[],null);
 assert.equal(empty.kmOut+empty.kmDay+empty.kmBack,0,'selectie zonder werk veroorzaakt geen vergoeding');
});
test('alleen kilometercorrectie tijdens import blokkeert geen automatische uren',()=>{
 const base={...c.emptyContractor(),projects,days:[{...c.emptyDay(observation.date),source:'gps_auto',hours:1,projectIds:[a]}]};
 const edited=structuredClone(base);edited.days[0].kmOut=60;edited.days[0].kmManual=true;
 const latest=structuredClone(base);latest.days[0].hours=2;
 const result=mergeContractorSave(base,edited,latest);
 assert.equal(result.days[0].hours,2);assert.equal(result.days[0].kmOut,60);assert.equal(result.days[0].gpsManual,undefined);
});


test('dagbevestiging schrijft atomair, weigert verouderde revisie/GPS en factuurweek',async()=>{
 const data={...c.emptyContractor(),projects,days:[gps.mergeContractorGpsDay(undefined,observation,false)]};
 const db=database({rev:1,data,invoiceWeeks:{}}),key='users/owner/contractor/private';db.values.set(key+'/gpsDays/'+observation.date,observation);
 const api=loader({'@/firebase/admin':{initFirebaseAdmin:()=>({firestore:db})},'@/lib/bank-api-auth':{resolveUid:async r=>r.headers.get('authorization')==='Bearer valid'?'owner':null,noStoreHeaders:()=>({'Cache-Control':'no-store'})}})('src/app/api/aannemer/controle/route.ts');
 const request=(rev=1,evidenceKey=review.contractorEvidenceKey(observation),token='valid')=>new Request('http://localhost/api/aannemer/controle',{method:'POST',headers:{authorization:'Bearer '+token,'Content-Type':'application/json'},body:JSON.stringify({date:observation.date,rev,action:'confirm',evidenceKey})});
 assert.equal((await api.POST(request(1,undefined,'bad'))).status,401);
 assert.equal((await api.POST(request(0))).status,409);
 assert.equal((await api.POST(request(1,'old'))).status,409);
 assert.equal(db.values.get(key).rev,1);
 assert.equal((await api.POST(request())).status,200);
 const saved=db.values.get(key);assert.equal(saved.rev,2);assert.equal(saved.data.days[0].gpsManual,true);assert.equal(saved.data.days[0].kmManual,true);
 assert.equal(review.contractorDayConfirmed(saved.data.days[0],data.profile,observation),true);
 const free=await api.POST(new Request('http://localhost/api/aannemer/controle',{method:'POST',headers:{authorization:'Bearer valid','Content-Type':'application/json'},body:JSON.stringify({date:observation.date,rev:2,action:'start',kind:'off'})}));
 assert.equal(free.status,200);assert.equal(db.values.get(key).data.days[0].hours,0);
 const freeDay=db.values.get(key).data.days[0];assert.equal(freeDay.gpsManual,true);assert.equal(freeDay.kmManual,true);
 db.values.get(key).invoiceWeeks={'2026-12-07':{id:'invoice'}};
 assert.equal((await api.POST(request(3))).status,409);
});


test('4 december: 06:55 rijden en 09:00 koffie geven pas vanaf 10:18 projecturen',()=>{
 const p=(time,lat,speed=0)=>({...point(time,lat,'2026-12-04'),speed_kmh:speed});
 const route=[p('05:55',52.8,30),p('05:56',52.79,30),p('08:00',52.7),p('08:45',52.7),p('09:18',52.2),p('09:28',52.2),p('10:19',52.2),p('10:29',52.2),p('11:30',52.4),p('11:40',52.4),p('14:57',52.4),p('15:07',52.4),p('15:30',52.8)];
 const result=gps.calculateContractorGps(route,projects,null);
 assert.equal(result.start,'10:18');assert.equal(result.end,'16:07');assert.equal(result.hours,5.82);assert.equal(c.projectHoursTotal(result.projectHours),5.82);
 const paidMeeting=gps.calculateContractorGps(route,projects,null,{startKind:'contractor',startTime:'09:00'});
 assert.equal(paidMeeting.start,'09:00');assert.equal(paidMeeting.hours,7.12);
});

test('korte opmeetstop blijft zichtbaar en telt pas mee na expliciete bevestiging', () => {
 const p=[point('15:00'),point('15:06'),point('15:10'),point('16:47',52.4),point('16:49',52.4),point('16:52',52.4)];
 const short=gps.contractorShortVisits(p,projects);
 assert.equal(short.length,1);
 assert.equal(short[0].onsiteMinutes,5);
 const warnings=gps.contractorShortVisitWarnings(p,projects);
 assert.match(warnings[0],/Straat 2 Amsterdam, 17:47–17:52/);
 const before=gps.calculateContractorGps(p,projects,null);
 assert.equal(before.end,'16:10'); assert.ok(!before.projectIds.includes(b));
 const context={confirmedShortVisits:[{projectId:b,startAt:short[0].startAt,endAt:short[0].endAt}]};
 const after=gps.calculateContractorGps(p,projects,null,context);
 assert.equal(after.end,'17:52'); assert.equal(after.hours,1.87);
 assert.deepEqual(after.projectHours,{[a]:.17,[b]:1.7});
 assert.deepEqual(gps.contractorShortVisitWarnings(p,projects,context),[]);
 assert.ok(gps.contractorShortVisitWarnings(p.slice(3),projects).length);
 assert.equal(gps.calculateContractorGps(p.slice(3),projects,null),null);
 assert.equal(gps.calculateContractorGps(p.slice(3),projects,null,context).hours,.08);
 assert.deepEqual(gps.contractorShortVisits([point('16:47',52.4),point('16:52',52.4)],projects),[]);
 assert.deepEqual(gps.contractorShortVisits(p.map(x=>({...x,speed_kmh:40})),projects),[]);
 assert.deepEqual(gps.contractorShortVisits(p.map(x=>({...x,accuracy_m:999})),projects),[]);
});

test('2–4 minuten met drie metingen zijn controleerbaar maar nooit automatisch arbeid', () => {
  const stop = [point('06:30'),point('06:31'),point('06:32')];
  assert.equal(gps.calculateContractorGps(stop, projects, null),null);
  assert.equal(gps.contractorShortVisits(stop.slice(1),projects).length,0);
  const [visit] = gps.contractorShortVisits(stop,projects);
  assert.equal(visit.onsiteMinutes,2);
  const confirmedShortVisits = [{projectId:a,startAt:visit.startAt,endAt:visit.endAt}];
  assert.equal(gps.calculateContractorGps(stop,projects,null,{confirmedShortVisits}).workMinutes,2);
});

test('16 december: twee projecten, tussenrit eenmaal, meetgat zichtbaar, vertrek volgt laatste stilstand',()=>{
  const p = (t,lat) => point(t,lat,'2026-12-16');
  const route = [p('06:30'),p('06:40'),p('10:20'),p('10:30'),p('11:00',52.4),
    p('11:10',52.4),p('16:38',52.4),p('16:48',52.4),p('16:51',52.7)];
  const s = gps.calculateContractorGps([...route.reverse(),p('10:30')],projects,null);
  assert.deepEqual([s.start,s.end,s.workMinutes],['07:30','17:48',618]);
  assert.deepEqual(s.projectHours,{[a]:4,[b]:6.3});
  assert.ok(s.warnings.some(w=>w.includes('20 minuten')));
  assert.ok(!s.warnings.some(w=>w.includes('voorlopig')));
});

test('17 december: zakelijke klantbespreking blijft apart, correctie blijft staan bij herimport',()=>{
  const date='2026-12-17', p=(t,lat)=>point(t,lat,date);
  const route=[p('06:25'),p('06:35'),p('08:48'),p('08:58'),p('10:28',52.4),
    p('10:38',52.4),p('16:20',52.4),p('16:30',52.4)];
  const ownVisits=[{name:'Bespreking',startAt:p('08:58').recorded_at,endAt:p('10:28').recorded_at}];
  const s=gps.calculateContractorGps(route,projects,null,{ownVisits});
  assert.deepEqual([s.start,s.end,s.workMinutes,s.ownClientMinutes],['07:25','17:30',515,90]);
  assert.equal(s.workMinutes+s.ownClientMinutes,605);
  const day={...c.emptyDay(date),source:'manual',gpsManual:true,start:'07:25',end:'17:30',
    projectIds:[a,b],projectHours:{[a]:2.55,[b]:6.03},hours:8.58};
  const data={...c.emptyContractor(),projects,days:[day]};
  const update={...observation,date,suggestion:gps.calculateContractorGps(route,projects,null)};
  const merged=gps.applyContractorGpsObservations(data,[update,update],{});
  assert.deepEqual(merged.days,[day]);
  assert.ok(c.contractorStateSchema.safeParse(merged).success);
});

test('Amsterdamse kalenderdag duurt 23 of 25 uur bij de klokwissel',()=>{
  for(const [date,hours] of [['2026-03-29',23],['2026-10-25',25],['2026-12-16',24]]){
    const {from,to}=c.amsterdamDayRange(date);
    assert.equal(Date.parse(to)-Date.parse(from),hours*3600000);
  }
});

test('Traccar gebruikt meettijd, bewaart eerdere meting bij gedeeltelijke levering en meldt ontbrekende configuratie',async t=>{
  const date=c.addDays(c.todayAmsterdam(),-3), key='users/owner/contractor/private';
  const db=database({rev:1,data:{...c.emptyContractor(),projects},invoiceWeeks:{}});
  const oldEnv={...process.env}, oldFetch=global.fetch;
  t.after(()=>{process.env=oldEnv;global.fetch=oldFetch;});
  Object.assign(process.env,{CALVORA_USER_ID:'owner',TRACCAR_API_TOKEN:'test',TRACCAR_DEVICE_IDENTIFIER:'device'});
  delete process.env.TRACCAR_SERVER_URL;
  const server=loader({'firebase-admin/firestore':{FieldValue:{serverTimestamp:()=> 'timestamp'}},
    './supabase-admin':{supabaseAdmin:{}},'./contractor-geocode':{}})('src/lib/contractor-gps-server.ts');
  const sync=()=>server.syncContractorGps(db,'owner');
  await assert.rejects(sync(),{reason:'tracker_config'});
  assert.equal(db.values.get('users/owner/contractor/gpsSync').leaseUntil,0);
  process.env.TRACCAR_SERVER_URL='https://tracker.test';
  const fixes=['07:00','07:10','07:20'].map(clock=>({...point(clock,52.2,date),
    fixTime:point(clock,52.2,date).recorded_at,deviceTime:point(clock,52.2,c.addDays(date,1)).recorded_at}));
  global.fetch=async url=>({ok:true,json:async()=>url.includes('/api/devices')?[{id:1,uniqueId:'device'}]:fixes});
  await sync();
  const proof=db.values.get(key+'/gpsDays/'+date);
  assert.equal(proof.suggestion.workMinutes,20);
  proof.checkedAt='2020-01-01T00:00:00Z';
  fixes.splice(1);
  assert.ok((await sync()).warnings.some(w=>w.includes('minder GPS-punten')));
  assert.equal(db.values.get(key+'/gpsDays/'+date).pointCount,3);
  assert.equal(db.values.get(key).data.days.find(d=>d.date===date).hours,.33);
});

test('eigen klanturen met seconden en zomertijd gebruiken de lokale offset van het bezoek',()=>{
  const {amsterdamVisitTime}=loader({'./supabase-admin':{},'./contractor-geocode':{},'./maps':{}})('src/lib/contractor-context-server.ts');
  assert.equal(amsterdamVisitTime('2026-03-29','09:58:30'),'2026-03-29T07:58:30.000Z');
  assert.equal(amsterdamVisitTime('2026-10-25','11:28'),'2026-10-25T10:28:00.000Z');
  assert.equal(amsterdamVisitTime('2026-12-17','09:58:00'),'2026-12-17T08:58:00.000Z');
});

test('GPS-controle en uren delen apparaat, herstellen van tijdelijke uitval en melden geweigerde toegang',async t=>{
  const oldEnv={...process.env}, oldFetch=global.fetch;
  t.after(()=>{process.env=oldEnv;global.fetch=oldFetch;});
  Object.assign(process.env,{TRACCAR_SERVER_URL:'https://tracker.test/api/',TRACCAR_API_TOKEN:'dummy',TRACCAR_DEVICE_IDENTIFIER:'device'});
  const health=load('src/lib/gps-health-server.ts');
  let calls=0;
  global.fetch=async url=>{
    calls++;
    assert.ok(!url.includes('/api/api/'));
    if(calls===1)return {ok:false,status:503};
    return {ok:true,json:async()=>url.includes('/devices')?[{id:1,uniqueId:'device',positionId:2}]:
      [{deviceId:1,fixTime:new Date().toISOString()}]};
  };
  assert.equal((await health.readGpsHealth()).state,'ok');
  assert.equal(calls,3);
  global.fetch=async()=>({ok:false,status:401});
  await assert.rejects(health.readGpsHealth(),{reason:'tracker_http_401'});
});

test('IPv4 herstelt netwerkfouten op dezelfde host, certificaatfouten blijven geblokkeerd', async t=>{
  const {EventEmitter}=require('node:events');
  const oldEnv={...process.env}, oldFetch=global.fetch;
  t.after(()=>{process.env=oldEnv;global.fetch=oldFetch;});
  Object.assign(process.env,{TRACCAR_SERVER_URL:'https://tracker.test',TRACCAR_API_TOKEN:'dummy'});
  let calls=0;
  const client=loader({'node:https':{get(url,opts,cb){
    calls++;
    assert.equal(opts.family,4);assert.equal(url.hostname,'tracker.test');
    assert.notEqual(opts.rejectUnauthorized,false);
    const res=new EventEmitter();res.statusCode=200;cb(res);
    res.emit('data',Buffer.from('[{"id":7}]'));res.emit('end');
    return new EventEmitter();
  }}})('src/lib/traccar-client-server.ts');
  global.fetch=async()=>{throw new TypeError('fetch failed',{cause:{code:'ENETUNREACH'}})};
  assert.deepEqual(await client.traccarList('/api/devices'),[{id:7}]);
  global.fetch=async()=>{throw new TypeError('private',{cause:{code:'CERT_HAS_EXPIRED'}})};
  await assert.rejects(client.traccarList('/api/devices'),{reason:'tracker_cert_has_expired'});
  assert.equal(calls,1);
});
