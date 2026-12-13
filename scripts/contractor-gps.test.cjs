const { test } = require('node:test');
const assert = require('node:assert/strict');
const ts = require('typescript');
const fs = require('node:fs');
const path = require('node:path');
function loader(stubs = {}) {
  const cache = new Map();
  function load(file) {
    file = path.resolve(file);
    if (cache.has(file)) return cache.get(file).exports;
    const module = { exports: {} }; cache.set(file, module);
    const code = ts.transpileModule(fs.readFileSync(file, 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: true } }).outputText;
    const req = name => stubs[name] || (name.startsWith('.') ? load(path.resolve(path.dirname(file), name + '.ts')) : require(name));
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
 assert.equal(s.outboundStartUncertain,true);
});
test('eerste rit telt bij eerste project; nachtelijke stilstand en laatste hotelrit tellen niet mee', () => {
 const driving=(clock,lat)=>({...point(clock,lat),speed_kmh:30});
 const s=gps.calculateContractorGps([
  point('00:00',52.8),point('06:00',52.8),point('06:10',52.8),
  driving('06:11',52.79),driving('06:12',52.78),
  point('06:17'),point('06:27'),point('16:46',52.4),point('16:56',52.4),
  driving('17:00',52.6),point('17:20',52.8),point('17:30',52.8),
 ],projects,{lat:52.8,lng:5});
 assert.equal(s.start,'07:10'); assert.equal(s.firstArrival,'07:17'); assert.equal(s.end,'17:56');
 assert.equal(s.hours,10.77); assert.equal(s.projectHours[a],.28);
 assert.equal(c.projectHoursTotal(s.projectHours),10.77); assert.equal(s.outboundStartUncertain,false);
});
test('tracker begint al onderweg: beschikbare heenrit telt, ontbrekend vertrek blijft expliciet onzeker', () => {
 const s=gps.calculateContractorGps([
  {...point('06:01',52.7),speed_kmh:25}, {...point('06:02',52.69),speed_kmh:25},
  point('06:17'),point('06:27'),point('16:46',52.4),point('16:56',52.4),
 ],projects,null);
 assert.equal(s.start,'07:01'); assert.equal(s.hours,10.92); assert.equal(s.outboundStartUncertain,true);
 assert.ok(s.warnings.some(w=>w.includes('eerdere reistijd kan ontbreken')));
});
test('losse snelheidsruis voor de eerste rit vervroegt de werkdag niet', () => {
 const s=gps.calculateContractorGps([
  {...point('00:01',52.7),speed_kmh:25}, point('00:02',52.7),
  point('06:17'),point('06:27'),
 ],projects,null);
 assert.equal(s.start,'07:17'); assert.equal(s.hours,.17); assert.equal(s.outboundStartUncertain,true);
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
 const s = {...suggestion,hours:10.63,start:'07:17',end:'17:55'};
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
