'use client';

import { useLayoutEffect, useRef, useState } from 'react';
import { ChevronDown, ChevronRight, Loader2, Mic, Pencil, Plus, RotateCcw, Square, Trash2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { cn } from '@/lib/utils';
import type { ContractorProject, ContractorState, ContractorTask } from '@/lib/contractor';
import type { ProjectRecordingState } from '@/hooks/use-project-recorder';

interface ContractorProjectsProps {
  data: ContractorState;
  today: string;
  onChange: (update: (old: ContractorState) => ContractorState) => void;
  recording: ProjectRecordingState;
  recordingDisabled: boolean;
  onRecord: (projectId: string) => Promise<void>;
}

interface ProjectListProps {
  title: string;
  project: string;
  rows: ContractorTask[];
  onAdd: (text: string) => void;
  onEdit: (id: string, patch: Partial<ContractorTask>) => void;
  onRemove: (id: string) => void;
  limitReached: boolean;
}

function RowText({ value, label, done, onChange }: { value: string; label: string; done: boolean; onChange: (value: string) => void }) {
  const ref = useRef<HTMLTextAreaElement>(null);
  useLayoutEffect(() => {
    const element = ref.current;
    if (!element) return;
    const resize = () => { element.style.height = '0px'; element.style.height = `${element.scrollHeight}px`; };
    resize();
    let width = element.clientWidth;
    const observer = new ResizeObserver(() => {
      if (width !== element.clientWidth) { width = element.clientWidth; resize(); }
    });
    observer.observe(element);
    return () => observer.disconnect();
  }, [value]);
  return <textarea ref={ref} rows={1} maxLength={300} aria-label={label} value={value}
    className={cn('min-h-9 w-full min-w-0 resize-none overflow-hidden rounded-sm bg-transparent py-2 text-sm leading-5 outline-none focus:ring-1 focus:ring-ring', done && 'text-muted-foreground line-through')}
    onChange={event => onChange(event.target.value)} />;
}

function ProjectList({ title, project, rows, onAdd, onEdit, onRemove, limitReached }: ProjectListProps) {
  const [draft, setDraft] = useState('');
  const [showDone, setShowDone] = useState(false);
  const completed = rows.filter(row => row.done).length;
  const add = () => {
    if (!draft.trim() || limitReached) return;
    onAdd(draft.trim());
    setDraft('');
  };

  return <section className="min-w-0 px-2 py-1.5 sm:px-3" aria-label={`${title} ${project}`}>
    <div className="mb-1 flex min-h-7 items-center justify-between gap-1 text-xs">
      <h3 className="font-semibold">{title} <span className="font-normal text-muted-foreground">{rows.length - completed || ''}</span></h3>
      {completed > 0 && <button type="button" className="min-h-7 text-muted-foreground underline-offset-2 hover:underline" aria-expanded={showDone}
        onClick={() => setShowDone(!showDone)}>{showDone ? 'Verberg' : `${completed} klaar`}</button>}
    </div>
    {rows.filter(row => showDone || !row.done).map(row => <div key={row.id} className="flex items-start gap-1 border-b border-border/50">
      <label className="flex min-h-9 w-7 shrink-0 cursor-pointer items-center justify-center">
        <input type="checkbox" checked={row.done} aria-label={`${row.done ? 'Heropen' : 'Afvinken'}: ${row.text}`}
          className="h-4 w-4 accent-primary" onChange={event => onEdit(row.id, { done: event.target.checked })} />
      </label>
      <RowText label={`${title === 'Klussen' ? 'Klus' : 'Materiaal'} ${project}`} value={row.text} done={row.done}
        onChange={text => onEdit(row.id, { text })} />
      <button type="button" className="flex h-9 w-7 shrink-0 items-center justify-center text-muted-foreground hover:text-destructive"
        aria-label={`Verwijder: ${row.text}`} onClick={() => onRemove(row.id)}><Trash2 className="h-3.5 w-3.5" /></button>
    </div>)}
    <div className="mt-1 flex items-center gap-1">
      <Input className="h-9 min-w-0 border-0 bg-transparent px-1 text-sm shadow-none" maxLength={300}
        aria-label={`${title === 'Klussen' ? 'Nieuwe klus' : 'Nieuw materiaal'} ${project}`}
        placeholder={title === 'Klussen' ? '+ Klus toevoegen' : '+ Materiaal halen'} value={draft} disabled={limitReached}
        onChange={event => setDraft(event.target.value)} onKeyDown={event => { if (event.key === 'Enter' && !event.nativeEvent.isComposing) { event.preventDefault(); add(); } }} />
      <Button type="button" variant="ghost" size="icon" className="h-9 w-8 shrink-0" disabled={!draft.trim() || limitReached}
        aria-label={`${title === 'Klussen' ? 'Klus' : 'Materiaal'} toevoegen ${project}`} onClick={add}><Plus className="h-4 w-4" /></Button>
    </div>
    {limitReached && <p className="text-xs text-muted-foreground">Maximaal 600 regels. Verwijder eerst oude regels.</p>}
  </section>;
}

export function ContractorProjects({ data, today, onChange, recording, recordingDisabled, onRecord }: ContractorProjectsProps) {
  const [showInactive, setShowInactive] = useState(false);
  const [collapsed, setCollapsed] = useState<Set<string>>(new Set());
  const [editing, setEditing] = useState<ContractorProject | null>(null);
  const [editError, setEditError] = useState('');
  const [removing, setRemoving] = useState<{ list: 'tasks' | 'shopping'; row: ContractorTask } | null>(null);
  const visible = data.projects.filter(project => showInactive || project.active || project.id === recording.projectId);
  const inactive = data.projects.filter(project => !project.active).length;
  const allCollapsed = visible.length > 0 && visible.every(project => collapsed.has(project.id));

  function updateRow(list: 'tasks' | 'shopping', id: string, patch: Partial<ContractorTask>): void {
    onChange(old => ({ ...old, [list]: (old[list] || []).map(row => row.id === id ? { ...row, ...patch } : row) }));
  }
  function addRow(list: 'tasks' | 'shopping', projectId: string, text: string): void {
    onChange(old => ({ ...old, [list]: [...(old[list] || []), { id: crypto.randomUUID(), projectId, text, done: false, date: today }] }));
  }
  function saveProject(): void {
    if (!editing) return;
    if (!editing.address.trim()) { setEditError('Vul het projectadres in.'); return; }
    const project = { ...editing, address: editing.address.trim(), description: editing.description?.trim() || '' };
    onChange(old => ({ ...old, projects: old.projects.some(row => row.id === project.id)
      ? old.projects.map(row => row.id === project.id ? project : row) : [...old.projects, project] }));
    setEditing(null);
  }

  return <div className="space-y-2">
    <div className="flex flex-wrap items-center justify-between gap-1">
      <div className="flex items-center gap-2 text-xs text-muted-foreground">
        <span>{data.projects.length - inactive} actief</span>
        {inactive > 0 && <label className="flex min-h-9 cursor-pointer items-center gap-1.5"><input type="checkbox" checked={showInactive}
          onChange={event => setShowInactive(event.target.checked)} />Inactief ({inactive})</label>}
      </div>
      <div className="flex gap-1">
        {visible.length > 0 && <Button type="button" variant="ghost" size="sm" className="px-2 text-xs"
          onClick={() => setCollapsed(allCollapsed ? new Set() : new Set(visible.map(project => project.id)))}>{allCollapsed ? 'Uitklappen' : 'Inklappen'}</Button>}
        <Button type="button" variant="outline" size="sm" className="px-2 text-xs" disabled={data.projects.length >= 80}
          onClick={() => { setEditError(''); setEditing({ id: crypto.randomUUID(), name: '', address: '', coords: null, active: true }); }}>
          <Plus className="mr-1 h-3.5 w-3.5" />Project</Button>
      </div>
    </div>
    {!visible.length && <p className="py-4 text-sm text-muted-foreground">{inactive ? 'Geen actieve projecten.' : 'Voeg een project toe om klussen en materialen bij te houden.'}</p>}
    {visible.map(project => {
      const title = project.address || project.name || 'Project zonder adres';
      const tasks = data.tasks.filter(row => row.projectId === project.id);
      const shopping = (data.shopping || []).filter(row => row.projectId === project.id);
      const closed = collapsed.has(project.id);
      const phase = recording.projectId === project.id ? recording.phase : 'idle';
      const waiting = phase === 'starting' || phase === 'processing';
      const recordingHere = phase === 'recording';
      const micLabel = recordingHere ? 'Stop opname' : phase === 'retry' ? 'Opname opnieuw verwerken' : waiting ? 'Opname verwerken' : 'Klussen en materialen inspreken';
      return <article key={project.id} className={cn('overflow-hidden rounded-md border', !project.active && 'opacity-60')} aria-label={title}>
        <div className="flex min-h-10 items-center gap-1 bg-muted/40 px-2">
          <button type="button" className="flex min-h-10 min-w-0 flex-1 items-center gap-1.5 text-left text-sm font-semibold" aria-expanded={!closed}
            onClick={() => setCollapsed(old => { const next = new Set(old); if (next.has(project.id)) next.delete(project.id); else next.add(project.id); return next; })}>
            {closed ? <ChevronRight className="h-4 w-4 shrink-0" /> : <ChevronDown className="h-4 w-4 shrink-0" />}
            <span className="break-words">{title}</span>
          </button>
          <Button type="button" variant="ghost" size="icon"
            className={cn('h-9 w-8 shrink-0', recordingHere && 'bg-destructive/10 text-destructive', phase === 'retry' && 'text-amber-500')}
            aria-label={`${micLabel} ${title}`} aria-pressed={recordingHere}
            disabled={waiting || (!recordingHere && recordingDisabled) || (recording.phase !== 'idle' && recording.projectId !== project.id)}
            onClick={() => { void onRecord(project.id); }}>
            {waiting ? <Loader2 className="h-4 w-4 animate-spin" /> : recordingHere ? <Square className="h-3.5 w-3.5 animate-pulse fill-current" />
              : phase === 'retry' ? <RotateCcw className="h-4 w-4" /> : <Mic className="h-4 w-4" />}
          </Button>
          <label className="flex min-h-10 cursor-pointer items-center gap-1.5 px-1 text-xs text-muted-foreground"><input type="checkbox" checked={project.active}
            aria-label={`Actief ${title}`} onChange={event => onChange(old => ({ ...old, projects: old.projects.map(row => row.id === project.id ? { ...row, active: event.target.checked } : row) }))} />Actief</label>
          <Button type="button" variant="ghost" size="icon" className="h-9 w-8 shrink-0" aria-label={`Bewerk ${title}`}
            onClick={() => { setEditError(''); setEditing({ ...project }); }}><Pencil className="h-3.5 w-3.5" /></Button>
        </div>
        {closed ? <p className="px-3 pb-2 pt-1 text-xs text-muted-foreground">{tasks.filter(row => !row.done).length} klussen · {shopping.filter(row => !row.done).length} materialen</p> : <>
          {project.description && <p className="border-t px-3 py-1.5 text-xs text-muted-foreground">{project.description}</p>}
          <div className="grid grid-cols-1 divide-y border-t min-[560px]:grid-cols-2 min-[560px]:divide-x min-[560px]:divide-y-0">
            <ProjectList title="Klussen" project={title} rows={tasks} onAdd={text => addRow('tasks', project.id, text)} limitReached={data.tasks.length >= 600}
              onEdit={(id, patch) => updateRow('tasks', id, patch)} onRemove={id => setRemoving({ list: 'tasks', row: tasks.find(row => row.id === id)! })} />
            <ProjectList title="Materialen" project={title} rows={shopping} onAdd={text => addRow('shopping', project.id, text)} limitReached={(data.shopping || []).length >= 600}
              onEdit={(id, patch) => updateRow('shopping', id, patch)} onRemove={id => setRemoving({ list: 'shopping', row: shopping.find(row => row.id === id)! })} />
          </div>
        </>}
      </article>;
    })}
    <Dialog open={!!editing} onOpenChange={open => { if (!open) setEditing(null); }}>
      <DialogContent className="max-w-md">
        <DialogHeader><DialogTitle>{data.projects.some(project => project.id === editing?.id) ? 'Project bewerken' : 'Project toevoegen'}</DialogTitle>
          <DialogDescription className="sr-only">Adres en korte omschrijving van het project.</DialogDescription></DialogHeader>
        {editing && <form className="space-y-3" onSubmit={event => { event.preventDefault(); saveProject(); }}>
          <label className="block space-y-1 text-sm"><span>Projectadres</span><Input autoFocus required maxLength={300} value={editing.address}
            placeholder="Straat, huisnummer, plaats" onChange={event => setEditing({ ...editing, address: event.target.value, coords: null })} /></label>
          <label className="block space-y-1 text-sm"><span>Korte omschrijving</span><Input maxLength={300} value={editing.description || ''}
            placeholder="Bijv. afbouw bovenverdieping" onChange={event => setEditing({ ...editing, description: event.target.value })} /></label>
          {editError && <p role="alert" className="text-sm text-destructive">{editError}</p>}
          <DialogFooter><Button type="button" variant="ghost" onClick={() => setEditing(null)}>Annuleren</Button><Button type="submit">Toepassen</Button></DialogFooter>
        </form>}
      </DialogContent>
    </Dialog>
    <Dialog open={!!removing} onOpenChange={open => { if (!open) setRemoving(null); }}>
      <DialogContent className="max-w-md">
        <DialogHeader><DialogTitle>Regel verwijderen?</DialogTitle><DialogDescription>{removing?.row.text}</DialogDescription></DialogHeader>
        <DialogFooter><Button variant="ghost" onClick={() => setRemoving(null)}>Annuleren</Button><Button variant="destructive" onClick={() => {
          if (removing) onChange(old => ({ ...old, [removing.list]: (old[removing.list] || []).filter(row => row.id !== removing.row.id) }));
          setRemoving(null);
        }}>Verwijderen</Button></DialogFooter>
      </DialogContent>
    </Dialog>
  </div>;
}
