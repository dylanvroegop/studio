'use client';

import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { MaterialSelectionModal, type ExistingMaterial } from '@/components/MaterialSelectionModal';
import { materialLineTotal, type ContractorMaterial, type ContractorProject } from '@/lib/contractor';
import { Camera, List, Plus, Trash2 } from 'lucide-react';

type Props = {
  rows: ContractorMaterial[];
  projects: ContractorProject[];
  dayProjectIds: string[];
  locked: boolean;
  busy: boolean;
  request: (path: string, options?: RequestInit) => Promise<any>;
  run: (label: string, action: () => Promise<void>) => Promise<void>;
  onChange: (rows: ContractorMaterial[]) => void;
};
const euro = (n: number) => new Intl.NumberFormat('nl-NL', { style: 'currency', currency: 'EUR' }).format(n);
const fieldClass = 'w-full rounded-md border border-input bg-background px-2 py-2 text-sm';
const str = (v: unknown, limit: number) => typeof v === 'string' ? v.trim().slice(0, limit) : '';
function num(value: unknown): number | null {
  if (value == null || (typeof value !== 'number' && typeof value !== 'string') || String(value).trim() === '') return null;
  const parsed = Number(String(value).trim().replace(',', '.'));
  return Number.isFinite(parsed) && parsed >= 0 && parsed <= 100000 ? parsed : null;
}
function quantity(value: unknown): number | null {
  const n = num(value);
  const rounded = n === null ? 0 : Math.round(n * 1000) / 1000;
  return rounded > 0 ? rounded : null;
}
function price(value: unknown): number | null {
  const n = num(value);
  return n === null ? null : Math.round((n + Number.EPSILON) * 100) / 100;
}

export function ContractorMaterials({ rows, projects, dayProjectIds, locked, busy, request, run, onChange }: Props) {
  const [target, setTarget] = useState('');
  const [catalog, setCatalog] = useState<ExistingMaterial[]>([]);
  const [catalogOpen, setCatalogOpen] = useState(false);
  const [catalogLoaded, setCatalogLoaded] = useState(false);
  const [text, setText] = useState('');
  const [textOpen, setTextOpen] = useState(false);
  const projectOptions = projects.filter(p => p.active || dayProjectIds.includes(p.id) || rows.some(row => row.projectId === p.id));
  const projectId = projectOptions.some(p => p.id === target) ? target : dayProjectIds.find(id => projectOptions.some(p => p.id === id)) || projectOptions[0]?.id || '';
  const projectName = (id: string) => projects.find(p => p.id === id)?.name || projects.find(p => p.id === id)?.address || 'Project';
  const unavailable = locked || busy || !projectId || rows.length >= 100;
  const total = rows.reduce((n, row) => n + materialLineTotal(row), 0);
  const makeRow = (patch: Partial<ContractorMaterial> = {}): ContractorMaterial => ({
    id: crypto.randomUUID(), projectId, name: '', description: '', supplier: '', unit: 'stuk',
    quantity: 1, priceExcl: null, charge: false, ...patch,
  });
  const append = (newRows: ContractorMaterial[]) => {
    if (!locked && projectId && newRows.length) onChange([...rows, ...newRows].slice(0, 100));
  };
  const update = (id: string, patch: Partial<ContractorMaterial>) => {
    if (!locked && !busy) onChange(rows.map(row => row.id === id ? { ...row, ...patch } : row));
  };
  const catalogMaterial = (material: ExistingMaterial) => {
    const name = str(material.materiaalnaam, 200);
    if (!name) return;
    append([makeRow({ name, supplier: str(material.leverancier, 120), unit: str(material.eenheid, 24) || 'stuk', priceExcl: price(material.prijs_excl_btw ?? material.prijs) })]);
    setCatalogOpen(false);
  };
  async function openCatalog() {
    if (unavailable) return;
    if (catalogLoaded) { setCatalogOpen(true); return; }
    await run('Materialen ophalen', async () => {
      const result = await request('/api/materialen/get');
      setCatalog(Array.isArray(result.data) ? result.data : []);
      setCatalogLoaded(true);
      setCatalogOpen(true);
    });
  }
  async function importText() {
    if (unavailable || !text.trim()) return;
    await run('Materiaallijst verwerken', async () => {
      const result = await request('/api/material-lists/parse', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ input: text.trim() }) });
      const items = Array.isArray(result.items) ? result.items as Record<string, unknown>[] : [];
      const next = items.filter(item => str(item.product_name, 200)).map(item => makeRow({
        name: str(item.product_name, 200), unit: str(item.unit, 24) || 'stuk', quantity: quantity(item.quantity),
        supplier: str(item.supplier, 120), description: str(item.notes, 300),
      }));
      if (!next.length) throw new Error('Geen materiaalregels gevonden. Voeg ze handmatig toe.');
      if (rows.length + next.length > 100) throw new Error('Maximaal 100 materiaalregels per dag. Verklein de lijst.');
      append(next); setText(''); setTextOpen(false);
    });
  }
  async function importImage(file: File) {
    if (unavailable) return;
    await run('Screenshot uitlezen', async () => {
      if (file.size > 3_500_000) throw new Error('Afbeelding te groot. Gebruik een screenshot van maximaal 3,5 MB.');
      const form = new FormData();
      form.append('file', file);
      form.append('suppliers', JSON.stringify([...new Set(['Bouwmaat', 'Hornbach', 'Gamma', 'Praxis', 'Karwei', 'Toolstation', 'BMN', 'PontMeyer', 'Jongeneel', 'Stiho', ...catalog.map(m => str(m.leverancier, 120)).filter(Boolean)])].slice(0, 200)));
      const result = await request('/api/materialen/extract-cart-from-image', { method: 'POST', body: form });
      const items = Array.isArray(result.materials) ? result.materials as Record<string, unknown>[] : [];
      const next = items.filter(item => str(item.materiaalnaam, 200)).map(item => makeRow({
        name: str(item.materiaalnaam, 200), unit: str(item.eenheid, 24) || 'stuk', quantity: quantity(item.quantity),
        supplier: str(item.leverancier, 120), priceExcl: price(item.prijs_excl_btw),
      }));
      if (!next.length) throw new Error('Geen materialen gevonden. Voeg ze handmatig toe.');
      if (rows.length + next.length > 100) throw new Error('Maximaal 100 materiaalregels per dag. Verklein de lijst.');
      append(next);
    });
  }

  return <section className="space-y-3 rounded-md border p-3" aria-label="Materialen per werkdag">
    <div className="flex flex-wrap items-center justify-between gap-2">
      <h3 className="text-sm font-semibold">Materialen</h3>
      <span className="text-sm font-semibold text-emerald-500">{euro(total)} doorberekend</span>
    </div>
    {!locked && <>
      {projectOptions.length ? <label className="block space-y-1 text-xs text-muted-foreground">
        Project voor nieuwe materialen
        <select className={fieldClass + ' text-foreground'} value={projectId} disabled={busy} onChange={e => setTarget(e.target.value)}>
          {projectOptions.map(p => <option key={p.id} value={p.id}>{projectName(p.id)}</option>)}
        </select>
      </label> : <p className="text-xs text-muted-foreground">Voeg eerst een project toe bij Projecten.</p>}
      <div className="grid grid-cols-2 gap-2">
        <Button type="button" size="sm" variant="outline" disabled={unavailable} onClick={openCatalog}><List className="mr-1 h-4 w-4" />Uit lijst</Button>
        <Button type="button" size="sm" variant="outline" disabled={unavailable} onClick={() => document.getElementById('contractor-material-image')?.click()}><Camera className="mr-1 h-4 w-4" />Screenshot</Button>
        <input id="contractor-material-image" className="hidden" type="file" accept="image/jpeg,image/png,image/webp,image/heic,image/heif" disabled={unavailable} onChange={e => { const file = e.target.files?.[0]; e.target.value = ''; if (file) void importImage(file); }} />
        <Button type="button" size="sm" variant="outline" disabled={unavailable} onClick={() => append([makeRow()])}><Plus className="mr-1 h-4 w-4" />Handmatig</Button>
        <Button type="button" size="sm" variant="outline" disabled={unavailable} onClick={() => setTextOpen(v => !v)}>Lijst plakken</Button>
      </div>
      {textOpen && <div className="space-y-2">
        <textarea className={fieldClass} value={text} onChange={e => setText(e.target.value)} rows={3} maxLength={4000} placeholder="Bijv. 4 gipsplaten, 2 kokers montagekit, 10 m vuren balk" />
        <Button type="button" size="sm" disabled={unavailable || !text.trim()} onClick={importText}>Verwerk lijst</Button>
      </div>}
      <p className="text-xs text-muted-foreground">Controleer de uitgelezen aantallen en prijzen. Vul zelf in waarvoor het materiaal diende. Alleen aangevinkte materialen worden in rekening gebracht.</p>
      <MaterialSelectionModal open={catalogOpen} onOpenChange={setCatalogOpen} existingMaterials={catalog}
        onSelectExisting={catalogMaterial} onMaterialAdded={material => { catalogMaterial(material as ExistingMaterial); setCatalogLoaded(false); }} showFavorites={false} />
    </>}
    {rows.length === 0 && <p className="text-xs text-muted-foreground">Nog geen materialen geregistreerd.</p>}
    {rows.map(row => <div key={row.id} className="space-y-2 rounded-md border p-2">
      <div className="flex items-center justify-between gap-2">
        <select aria-label="Project van materiaal" className={fieldClass} disabled={locked || busy} value={row.projectId} onChange={e => update(row.id, { projectId: e.target.value })}>
          {projectOptions.map(p => <option key={p.id} value={p.id}>{projectName(p.id)}</option>)}
        </select>
        {!locked && <Button type="button" size="icon" variant="ghost" aria-label="Verwijder materiaal" disabled={busy} onClick={() => onChange(rows.filter(item => item.id !== row.id))}><Trash2 className="h-4 w-4" /></Button>}
      </div>
      <label className="block space-y-1 text-xs text-muted-foreground">Materiaalnaam
        <Input disabled={locked || busy} maxLength={200} value={row.name} onChange={e => update(row.id, { name: e.target.value })} placeholder="Bijv. Multiplex 18 mm" />
      </label>
      <label className="block space-y-1 text-xs text-muted-foreground">Waarvoor diende het? (op factuur)
        <textarea className={fieldClass + ' text-foreground'} disabled={locked || busy} maxLength={300} rows={2} value={row.description}
          onChange={e => update(row.id, { description: e.target.value })} placeholder="Bijv. Aftimmering rond de badkamerdeur" />
      </label>
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
        <label className="block space-y-1 text-xs text-muted-foreground">Aantal
          <Input type="number" inputMode="decimal" min="0.001" max="100000" step="any" disabled={locked || busy} value={row.quantity ?? ''} onChange={e => update(row.id, { quantity: quantity(e.target.value) })} placeholder="Onbekend" />
        </label>
        <label className="block space-y-1 text-xs text-muted-foreground">Eenheid
          <Input maxLength={24} disabled={locked || busy} value={row.unit} onChange={e => update(row.id, { unit: e.target.value })} />
        </label>
        <label className="block space-y-1 text-xs text-muted-foreground">Prijs per eenheid excl. btw
          <Input type="number" inputMode="decimal" min="0" max="100000" step="0.01" disabled={locked || busy} value={row.priceExcl ?? ''} onChange={e => update(row.id, { priceExcl: price(e.target.value) })} placeholder="Onbekend" />
        </label>
        <label className="block space-y-1 text-xs text-muted-foreground">Leverancier
          <Input maxLength={120} disabled={locked || busy} value={row.supplier} onChange={e => update(row.id, { supplier: e.target.value })} />
        </label>
      </div>
      <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
        <label className="flex items-center gap-2"><input type="checkbox" className="h-4 w-4" disabled={locked || busy} checked={row.charge} onChange={e => update(row.id, { charge: e.target.checked })} />Doorberekenen op factuur</label>
        <strong>{row.charge ? euro(materialLineTotal(row)) : 'Alleen vermelden'}</strong>
      </div>
      {row.charge && (row.quantity === null || row.priceExcl === null) && <p className="text-xs text-destructive">Vul het aantal en de prijs in voordat je opslaat.</p>}
    </div>)}
    {rows.length > 0 && <p className="text-xs text-muted-foreground">De materiaalnaam en gebruiksomschrijving worden op de weekfactuur vermeld, ook als het materiaal niet wordt doorberekend.</p>}
  </section>;
}
