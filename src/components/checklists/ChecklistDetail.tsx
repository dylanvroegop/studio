'use client';

import { useEffect, useMemo, useState } from 'react';
import { useParams, useRouter } from 'next/navigation';
import {
  addDoc,
  collection,
  deleteDoc,
  doc,
  onSnapshot,
  serverTimestamp,
  updateDoc,
} from 'firebase/firestore';
import { Archive, ArchiveRestore, Check, Loader2, Plus, Trash2 } from 'lucide-react';

import { AppNavigation } from '@/components/AppNavigation';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Checkbox } from '@/components/ui/checkbox';
import { Input } from '@/components/ui/input';
import { DashboardHeader } from '@/components/DashboardHeader';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { useFirestore, useUser } from '@/firebase';
import { CHECKLIST_CONFIG, type ChecklistKind } from '@/lib/checklist-config';
import { ChecklistTabs } from '@/components/checklists/ChecklistTabs';
import type { MaterialList, MaterialListItem } from '@/lib/material-lists';
import { cn } from '@/lib/utils';
import { useMaterialChecklist } from './MaterialChecklistProvider';
import { useChecklistItems } from './useChecklistItems';

type ListTab = 'active' | 'archived';

function getRecord(value: unknown): Record<string, unknown> {
  return value && typeof value === 'object' ? value as Record<string, unknown> : {};
}

function getErrorMessage(err: unknown, fallback: string): string {
  const record = getRecord(err);
  return `${typeof record.code === 'string' ? record.code : 'error'}: ${typeof record.message === 'string' ? record.message : fallback}`;
}

function namedItems(items: MaterialListItem[]): MaterialListItem[] {
  return items.filter((item) => item.product_name.trim());
}

function countNamedItems(items: MaterialListItem[]): number {
  return namedItems(items).length;
}

const EMPTY_ITEMS: MaterialListItem[] = [];
const LOAD_TIMEOUT_MS = 8000;

function ChecklistLoadNotice({ error, retry }: { error?: string; retry: () => void }) {
  const [timedOut, setTimedOut] = useState(false);

  useEffect(() => {
    if (error) return;
    const timeout = window.setTimeout(() => setTimedOut(true), LOAD_TIMEOUT_MS);
    return () => window.clearTimeout(timeout);
  }, [error]);

  return (
    <Card>
      <CardContent className="flex flex-col items-center gap-3 py-10 text-center text-sm text-muted-foreground" aria-live="polite">
        {error || timedOut ? (
          <>
            <p>{error || 'Het laden duurt langer dan verwacht.'}</p>
            <Button variant="outline" onClick={retry}>Opnieuw proberen</Button>
          </>
        ) : (
          <>
            <Loader2 className="h-7 w-7 animate-spin text-emerald-400" aria-hidden="true" />
            <p>Lijst laden…</p>
          </>
        )}
      </CardContent>
    </Card>
  );
}

export function ChecklistDetail({ kind, general = false }: { kind: ChecklistKind; general?: boolean }) {
  const config = CHECKLIST_CONFIG[kind];
  const params = useParams<{ id?: string }>();
  const routeId = params.id;
  const router = useRouter();
  const { user, isUserLoading, userError } = useUser();
  const uid = user?.uid;
  const firestore = useFirestore();
  const material = useMaterialChecklist();
  const usePreloadedList = kind === 'materials' && (general || (!!routeId && material?.list?.id === routeId));
  const directId = usePreloadedList ? undefined : routeId;
  const [attempt, setAttempt] = useState(0);
  const [directList, setDirectList] = useState<{
    id: string;
    uid: string;
    attempt: number;
    list?: MaterialList;
    error?: string;
  }>();
  const directRows = useChecklistItems(kind, directId, uid, attempt);
  const result = directId && directList?.id === directId && directList.uid === uid &&
    (directList.attempt === attempt || directList.list) ? directList : null;
  const list = usePreloadedList ? material?.list : result?.list;
  const rows = usePreloadedList ? material?.rows : directRows;
  const items = rows?.items ?? EMPTY_ITEMS;
  const id = list?.id;
  const loadError = (userError ? 'Inloggen kon niet worden gecontroleerd.' : undefined) ??
    (usePreloadedList ? material?.error : result?.error) ?? rows?.error;
  const [tab, setTab] = useState<ListTab>('active');
  const [quickAdd, setQuickAdd] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [isAddDialogOpen, setIsAddDialogOpen] = useState(false);

  useEffect(() => {
    if (!isUserLoading && !user && !userError) router.push('/login');
  }, [isUserLoading, router, user, userError]);

  useEffect(() => {
    if (!uid || !firestore || !directId) return;
    const request = { id: directId, uid, attempt };

    return onSnapshot(
      doc(firestore, config.lists, directId),
      { includeMetadataChanges: true },
      (snapshot) => {
        if (!snapshot.exists()) {
          if (!snapshot.metadata.fromCache) setDirectList({ ...request, error: `${config.title} niet gevonden.` });
          return;
        }
        const data = snapshot.data() as MaterialList;
        setDirectList(data.userId === uid
          ? { ...request, list: { ...data, id: snapshot.id } }
          : { ...request, error: 'Geen toegang tot deze lijst.' });
      },
      () => setDirectList({ ...request, error: `${config.title} kon niet worden geladen.` })
    );
  }, [attempt, config, directId, firestore, uid]);

  const visibleItems = useMemo(
    () => namedItems(items).filter((item) => (tab === 'archived' ? item.checked : !item.checked)),
    [items, tab]
  );
  const activeCount = useMemo(() => namedItems(items).filter((item) => !item.checked).length, [items]);
  const archivedCount = useMemo(() => namedItems(items).filter((item) => item.checked).length, [items]);

  async function touchList(): Promise<void> {
    if (!firestore || !id) return;
    await updateDoc(doc(firestore, config.lists, id), {
      item_count: countNamedItems(items),
      updated_at: serverTimestamp(),
    });
  }

  async function addItem(inputOverride?: string): Promise<boolean> {
    if (!firestore || !id || saving) return false;
    const name = (inputOverride ?? quickAdd).trim().replace(/\s+/g, ' ');
    if (!name) return false;
    setSaving(true);
    setError(null);
    try {
      const duplicate = items.some((item) => !item.checked && item.product_name.trim().toLowerCase() === name.toLowerCase());
      if (!duplicate) {
        await addDoc(collection(firestore, config.items), {
          material_list_id: id,
          product_name: name,
          quantity: 1,
          unit: 'st',
          supplier: '',
          category: '',
          checked: false,
          notes: '',
          sort_order: items.length,
          created_at: serverTimestamp(),
        });
        await touchList();
      }
      setQuickAdd('');
      setTab('active');
      return true;
    } catch (err: unknown) {
      setError(getErrorMessage(err, `${config.itemLabel} kon niet worden toegevoegd.`));
      return false;
    } finally {
      setSaving(false);
    }
  }

  async function toggleItem(item: MaterialListItem): Promise<void> {
    if (!firestore) return;
    try {
      await updateDoc(doc(firestore, config.items, item.id), { checked: !item.checked });
    } catch (err: unknown) {
      setError(getErrorMessage(err, `${config.itemLabel} kon niet worden verplaatst.`));
    }
  }

  async function deleteItem(item: MaterialListItem): Promise<void> {
    if (!firestore) return;
    try {
      await deleteDoc(doc(firestore, config.items, item.id));
      await touchList();
    } catch (err: unknown) {
      setError(getErrorMessage(err, `${config.itemLabel} kon niet worden verwijderd.`));
    }
  }

  async function submitDialog(): Promise<void> {
    const added = await addItem();
    if (added) setIsAddDialogOpen(false);
  }

  if (!user || !list || !rows?.items) {
    return (
      <div className="app-shell min-h-screen bg-background">
        <AppNavigation />
        <DashboardHeader user={user} title={config.title} hideAccountOnMobile />
        <main className="mx-auto w-full max-w-3xl space-y-4 px-4 py-4 md:px-6 md:py-5">
          <ChecklistTabs kind={kind} />
          <ChecklistLoadNotice
            key={usePreloadedList ? material?.attempt : attempt}
            error={loadError}
            retry={userError
              ? () => window.location.reload()
              : usePreloadedList && material ? material.retry : () => setAttempt((current) => current + 1)}
          />
        </main>
      </div>
    );
  }

  return (
    <div className="app-shell min-h-screen bg-background">
      <AppNavigation />
      <DashboardHeader user={user} title={config.title} hideAccountOnMobile />
      <main className="mx-auto w-full max-w-3xl px-4 py-4 pb-24 md:px-6 md:py-5 md:pb-14">
        <div className="space-y-4 md:space-y-5">
          <ChecklistTabs kind={kind} />
          <div className="flex items-center justify-between gap-3">
            <div>
              <h1 className="text-xl font-semibold">{list.title || config.defaultTitle}</h1>
              <p className="text-sm text-muted-foreground">{tab === 'active' ? `${activeCount} te halen` : `${archivedCount} gearchiveerd`}</p>
            </div>
            <Button
              type="button"
              variant={tab === 'archived' ? 'secondary' : 'outline'}
              size="sm"
              className="h-9 shrink-0 gap-1.5 px-3"
              onClick={() => setTab(tab === 'active' ? 'archived' : 'active')}
            >
              <Archive className="h-4 w-4" />
              {tab === 'active' ? 'Archief' : 'Te halen'}
              <span className="rounded-full bg-black/10 px-1.5 py-0.5 text-xs">{tab === 'active' ? archivedCount : activeCount}</span>
            </Button>
          </div>

          {error && <div className="rounded-lg border border-red-500/30 bg-red-500/10 p-3 text-sm text-red-200">{error}</div>}

          <Card className="hidden md:block">
            <CardContent className="p-3 sm:p-4">
              <div className="flex gap-2">
                <Input
                  value={quickAdd}
                  onChange={(event) => setQuickAdd(event.target.value)}
                  onKeyDown={(event) => {
                    if (event.key === 'Enter') {
                      event.preventDefault();
                      void addItem();
                    }
                  }}
                  placeholder={config.placeholder}
                  className="h-12 text-base"
                  aria-label={`${config.itemLabel} toevoegen`}
                />
                <Button className="h-12 w-12 shrink-0 px-0" onClick={() => void addItem()} disabled={saving || !quickAdd.trim()} aria-label={`${config.itemLabel} toevoegen`}>
                  {saving ? <Loader2 className="h-5 w-5 animate-spin" /> : <Plus className="h-5 w-5" />}
                </Button>
              </div>
            </CardContent>
          </Card>

          <div className="space-y-2">
            {visibleItems.length === 0 ? (
              <Card><CardContent className="flex flex-col items-center gap-3 py-12 text-center">
                {tab === 'active' ? <Check className="h-10 w-10 text-emerald-400" /> : <Archive className="h-10 w-10 text-muted-foreground" />}
                <div>
                  <p className="font-medium">{tab === 'active' ? 'Je lijst is leeg' : 'Nog niets in het archief'}</p>
                  <p className="text-sm text-muted-foreground">{tab === 'active' ? `Voeg een ${config.noun} toe met de + knop.` : `Afgevinkte ${config.plural} verschijnen hier.`}</p>
                </div>
              </CardContent></Card>
            ) : visibleItems.map((item) => (
              <Card key={item.id} className={cn('transition-colors', item.checked && 'border-slate-600/70 bg-slate-500/10')}>
                <CardContent className="flex min-h-16 items-center gap-3 p-3 sm:p-4">
                  <Checkbox
                    checked={item.checked}
                    onCheckedChange={() => void toggleItem(item)}
                    className="h-7 w-7 shrink-0"
                    aria-label={item.checked ? `${item.product_name} terugzetten` : `${item.product_name} afvinken`}
                  />
                  <span className={cn('min-w-0 flex-1 text-base font-semibold sm:text-lg', item.checked && 'text-muted-foreground line-through')}>
                    {item.product_name}
                  </span>
                  {item.checked && <ArchiveRestore className="h-4 w-4 shrink-0 text-slate-400" aria-hidden="true" />}
                  <Button variant="ghost" size="icon" className="h-9 w-9 shrink-0 text-red-300" onClick={() => void deleteItem(item)} aria-label={`${item.product_name} verwijderen`}>
                    <Trash2 className="h-4 w-4" />
                  </Button>
                </CardContent>
              </Card>
            ))}
          </div>
        </div>
      </main>

      <Button
        type="button"
        size="icon"
        className="fixed bottom-6 right-5 z-40 h-14 w-14 rounded-full bg-emerald-500 text-white shadow-xl shadow-emerald-950/30 hover:bg-emerald-400 md:hidden"
        onClick={() => setIsAddDialogOpen(true)}
        aria-label={`${config.itemLabel} toevoegen`}
      >
        <Plus className="h-7 w-7" />
      </Button>

      <Dialog open={isAddDialogOpen} onOpenChange={setIsAddDialogOpen}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>{config.itemLabel} toevoegen</DialogTitle>
            <DialogDescription>Voer de naam in van het {config.noun} dat je wilt halen.</DialogDescription>
          </DialogHeader>
          <form
            onSubmit={(event) => {
              event.preventDefault();
              void submitDialog();
            }}
            className="space-y-4"
          >
            <Input
              autoFocus
              value={quickAdd}
              onChange={(event) => setQuickAdd(event.target.value)}
              placeholder={config.placeholder}
              aria-label={config.nameLabel}
            />
            <DialogFooter>
              <Button type="button" variant="ghost" onClick={() => setIsAddDialogOpen(false)}>Annuleren</Button>
              <Button type="submit" disabled={saving || !quickAdd.trim()}>
                {saving ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Plus className="mr-2 h-4 w-4" />}
                Toevoegen
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}
