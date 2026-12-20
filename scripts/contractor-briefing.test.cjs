const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const ts = require('typescript');

function loader(stubs = {}, globals = {}) {
  const cache = new Map();
  function load(file) {
    file = path.resolve(file);
    if (cache.has(file)) return cache.get(file).exports;
    const module = { exports: {} }; cache.set(file, module);
    const code = ts.transpileModule(fs.readFileSync(file, 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: true } }).outputText;
    const req = name => stubs[name] || (name.startsWith('@/') ? load('src/' + name.slice(2) + '.ts') : name.startsWith('.') ? load(path.resolve(path.dirname(file), name + '.ts')) : require(name));
    new Function('require', 'module', 'exports', ...Object.keys(globals), code)(req, module, module.exports, ...Object.values(globals));
    return module.exports;
  }
  return load;
}
const load = loader();
const { addContractorBriefing, materialName } = load('src/lib/contractor-briefing.ts');
const { emptyContractor, emptyDay, contractorStateSchema } = load('src/lib/contractor.ts');
const a = '10000000-0000-4000-8000-000000000001', b = '10000000-0000-4000-8000-000000000002';
const projects = [a, b].map(id => ({ id, name: '', address: id === a ? 'Rijksstraatweg 47' : 'Zuideinde 343', coords: null, active: true }));
const base = { ...emptyContractor(), projects, days: [{ ...emptyDay('2026-12-20'), projectIds: [a], hours: 8 }] };

test('korte klussen en kale materiaalnamen belanden alleen bij het gekozen project', () => {
  const result = addContractorBriefing(base, b, { tasks: ['Fermacell leggen', 'Keuken plaatsen', 'Meterkast ombouwen'], materials: ['Buitendeur kopen', 'Beslag halen', 'Binnendeur', 'Fermacell halen'] }, '2026-12-20');
  assert.deepEqual(result.tasks.map(row => row.text), ['Fermacell leggen', 'Keuken plaatsen', 'Meterkast ombouwen']);
  assert.deepEqual(result.shopping.map(row => row.text), ['Buitendeur', 'Beslag', 'Binnendeur', 'Fermacell']);
  assert.ok([...result.tasks, ...result.shopping].every(row => row.projectId === b && !row.done));
  assert.deepEqual(result.days, base.days);
  assert.equal(base.tasks.length, 0);
  assert.ok(contractorStateSchema.safeParse(result).success);
});
test('herhaalde verwerking maakt geen dubbele regels en behoudt afgevinkte regels', () => {
  const report = { tasks: ['Keuken plaatsen'], materials: ['Buitendeur kopen', 'Buitendeur'] };
  const first = addContractorBriefing(base, a, report, '2026-12-20');
  first.tasks[0].done = true;
  const second = addContractorBriefing(first, a, { tasks: [' keuken   plaatsen. '], materials: ['buitendeur halen'] }, '2026-12-20');
  assert.equal(second.tasks.length, 1); assert.equal(second.tasks[0].done, true);
  assert.equal(second.shopping.length, 1);
  const other = addContractorBriefing(second, b, report, '2026-12-20');
  assert.equal(other.tasks.length, 2); assert.equal(other.shopping.length, 2);
});
test('materiaalnamen behouden expliciete maten en aantallen', () => {
  assert.equal(materialName('Halen: 4 platen Fermacell 12,5 mm.'), '4 platen Fermacell 12,5 mm');
  assert.equal(materialName('Binnendeur 2315 × 930 kopen'), 'Binnendeur 2315 × 930');
});
test('volle lijst of verdwenen project bewaart de bestaande gegevens', () => {
  const full = { ...base, tasks: Array.from({ length: 600 }, (_, i) => ({ id: String(i), projectId: a, text: String(i), done: true, date: '2026-12-20' })) };
  assert.throws(() => addContractorBriefing(full, a, { tasks: ['Keuken plaatsen'], materials: ['Deur'] }, '2026-12-20'), /vol/);
  assert.equal(full.shopping, undefined);
  assert.throws(() => addContractorBriefing(base, 'missing', { tasks: [], materials: [] }, '2026-12-20'), /bestaat niet/);
});

const tick = () => new Promise(resolve => setImmediate(resolve));
function recorderHarness({ onAudio = async () => {}, getMedia } = {}) {
  const slots = [], cleanups = [], errors = [], timers = [], instances = [];
  let index = 0, permissions = 0, stopped = 0;
  const media = { getTracks: () => [{ stop: () => stopped++ }] };
  const react = {
    useRef(value) { const i = index++; return slots[i] ||= { current: value }; },
    useState(value) { const i = index++; if (!(i in slots)) slots[i] = value; return [slots[i], value => { slots[i] = value; }]; },
    useEffect(effect) { const i = index++; if (!(i in slots)) { slots[i] = true; cleanups.push(effect()); } },
  };
  class Recorder {
    static isTypeSupported(type) { return type.startsWith('audio/webm'); }
    constructor() { this.mimeType = 'audio/webm'; this.state = 'inactive'; instances.push(this); }
    start() { this.state = 'recording'; }
    emit(text) { this.ondataavailable?.({ data: new Blob([text], { type: this.mimeType }) }); }
    stop() { this.state = 'inactive'; this.onstop?.(); }
  }
  const { useProjectRecorder } = loader({ react }, {
    navigator: { mediaDevices: { getUserMedia: () => { permissions++; return getMedia ? getMedia(media) : Promise.resolve(media); } } },
    MediaRecorder: Recorder, setTimeout: fn => { timers.push(fn); return fn; }, clearTimeout: () => {},
  })('src/hooks/use-project-recorder.ts');
  return {
    render(callback = onAudio) { index = 0; return useProjectRecorder(callback, message => errors.push(message)); },
    unmount() { cleanups.forEach(cleanup => cleanup?.()); }, errors, instances, timers,
    get stopped() { return stopped; }, get permissions() { return permissions; },
  };
}
test('één klik start; stoppen verwerkt de opname met het juiste project en sluit de microfoon', async () => {
  const calls = [];
  const h = recorderHarness({ onAudio: async (id, file) => calls.push({ id, text: await file.text() }) });
  await h.render().toggle(a);
  assert.equal(h.render().state.phase, 'recording');
  h.instances[0].emit('Keuken plaatsen');
  await h.render().toggle(a); await tick();
  assert.deepEqual(calls, [{ id: a, text: 'Keuken plaatsen' }]);
  assert.equal(h.stopped, 1); assert.equal(h.render().state.phase, 'idle');
});
test('verwerkingsfout houdt dezelfde audio voor opnieuw proberen, zonder nieuwe microfoontoegang', async () => {
  let attempts = 0; const files = [];
  const h = recorderHarness({ onAudio: async (_, file) => { files.push(file); if (++attempts === 1) throw new Error('Offline'); } });
  await h.render().toggle(a); h.instances[0].emit('Beslag halen');
  await h.render().toggle(a); await tick();
  assert.equal(h.render().state.phase, 'retry');
  await h.render().toggle(b); assert.equal(attempts, 1);
  await h.render().toggle(a);
  assert.equal(h.permissions, 1); assert.equal(files[0], files[1]); assert.equal(h.render().state.phase, 'idle');
});
test('nieuwe invoer tijdens opnemen gebruikt de nieuwste verwerkingscallback', async () => {
  const calls = [];
  const h = recorderHarness({ onAudio: async () => calls.push('old') });
  await h.render().toggle(a); h.instances[0].emit('Fermacell');
  await h.render(async id => calls.push(id)).toggle(a); await tick();
  assert.deepEqual(calls, [a]);
});
test('pagina sluiten tijdens microfoontoestemming start geen opname en sluit de stream', async () => {
  let allow; const calls = [];
  const h = recorderHarness({ getMedia: media => new Promise(resolve => { allow = () => resolve(media); }), onAudio: async () => calls.push(1) });
  const start = h.render().toggle(a);
  await h.render().toggle(a); assert.equal(h.permissions, 1);
  h.unmount(); allow(); await start;
  assert.equal(h.stopped, 1); assert.equal(h.instances.length, 0); assert.equal(calls.length, 0);
});
test('lege opname wordt niet verstuurd; tijdslimiet stopt en verwerkt vanzelf', async () => {
  const calls = [];
  const h = recorderHarness({ onAudio: async id => calls.push(id) });
  await h.render().toggle(a); await h.render().toggle(a); await tick();
  assert.equal(calls.length, 0); assert.match(h.errors.at(-1), /leeg/);
  await h.render().toggle(b); h.instances[1].emit('Deur'); h.timers.at(-1)(); await tick();
  assert.deepEqual(calls, [b]);
});
test('een laat stop-event na een fout sluit geen nieuwe opname af', async () => {
  const h = recorderHarness();
  await h.render().toggle(a);
  const old = h.instances[0]; old.stop = () => { old.state = 'inactive'; };
  old.onerror();
  await h.render().toggle(b);
  old.onstop();
  assert.equal(h.stopped, 1); assert.equal(h.render().state.phase, 'recording');
  assert.equal(h.render().state.projectId, b);
  h.unmount();
});

test('API geeft aparte materiaalregels terug en weigert anonieme aanvragen', async () => {
  let calls = 0;
  const globals = { process: { env: { OPENAI_API_KEY: 'test' } }, fetch: async (_, options) => {
    calls++;
    const body = JSON.parse(options.body);
    assert.deepEqual(body.text.format.schema.required, ['tasks', 'materials']);
    assert.equal(body.store, false);
    return Response.json({ status: 'completed', output_text: JSON.stringify({ tasks: ['Keuken plaatsen'], materials: ['Buitendeur'] }) });
  } };
  const stubs = { '@/lib/bank-api-auth': { resolveUid: async () => 'owner', noStoreHeaders: () => ({ 'Cache-Control': 'no-store' }) }, '@/lib/demo-trial-server': { ensureDemoTrialActiveByUid: async () => null } };
  const route = loader(stubs, globals)('src/app/api/aannemer/werkbespreking/route.ts');
  const form = new FormData(); form.append('text', 'Keuken plaatsen en een buitendeur kopen.');
  const response = await route.POST(new Request('http://localhost/api/aannemer/werkbespreking', { method: 'POST', body: form }));
  assert.equal(response.status, 200); assert.deepEqual(await response.json(), { tasks: ['Keuken plaatsen'], materials: ['Buitendeur'] });
  const denied = loader({ ...stubs, '@/lib/bank-api-auth': { resolveUid: async () => null } }, globals)('src/app/api/aannemer/werkbespreking/route.ts');
  assert.equal((await denied.POST(new Request('http://localhost'))).status, 401); assert.equal(calls, 1);
});

test('geen API-tegoed geeft een bruikbare fout; onvolledige AI-uitvoer wordt niet toegepast', async () => {
  const stubs = { '@/lib/bank-api-auth': { resolveUid: async () => 'owner', noStoreHeaders: () => ({}) }, '@/lib/demo-trial-server': { ensureDemoTrialActiveByUid: async () => null } };
  for (const [result, upstreamStatus, expectedStatus, error] of [
    [{ error: { type: 'insufficient_quota', code: 'credit_balance_exhausted' } }, 429, 503, /AI-tegoed/],
    [{ status: 'incomplete', output_text: '{"tasks":["Deur hangen"]}' }, 200, 502, /mislukt/],
    [{ status: 'completed', output_text: '{"tasks":["Deur hangen"]}' }, 200, 502, /mislukt/],
  ]) {
    const route = loader(stubs, { process: { env: { OPENAI_API_KEY: 'test' } }, fetch: async () => Response.json(result, { status: upstreamStatus }) })('src/app/api/aannemer/werkbespreking/route.ts');
    const form = new FormData(); form.append('text', 'Een deur hangen');
    const response = await route.POST(new Request('http://localhost', { method: 'POST', body: form }));
    assert.equal(response.status, expectedStatus); assert.match((await response.json()).error, error);
  }
});
