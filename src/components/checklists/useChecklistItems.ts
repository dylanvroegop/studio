'use client';

import { useEffect, useState } from 'react';
import { collection, onSnapshot, query, where } from 'firebase/firestore';
import { useFirestore } from '@/firebase';
import { CHECKLIST_CONFIG, type ChecklistKind } from '@/lib/checklist-config';
import type { MaterialListItem } from '@/lib/material-lists';

interface ChecklistItems {
  items?: MaterialListItem[];
  error?: string;
}

const pending: ChecklistItems = {};

export function useChecklistItems(
  kind: ChecklistKind,
  id: string | undefined,
  uid: string | undefined,
  attempt: number
): ChecklistItems {
  const firestore = useFirestore();
  const config = CHECKLIST_CONFIG[kind];
  const [result, setResult] = useState<{ key: string; attempt: number; rows: ChecklistItems }>();
  const key = JSON.stringify([kind, id, uid]);

  useEffect(() => {
    if (!firestore || !id || !uid) return;

    let receivedItems = false;
    return onSnapshot(
      query(collection(firestore, config.items), where('material_list_id', '==', id)),
      { includeMetadataChanges: true },
      (snapshot) => {
        // Een lege lokale cache zegt niets over de inhoud van de lijst op de server.
        if (snapshot.empty && snapshot.metadata.fromCache && !receivedItems) return;
        receivedItems = true;
        const items = snapshot.docs.map((entry) => ({ ...(entry.data() as MaterialListItem), id: entry.id }));
        items.sort((a, b) => Number(a.sort_order || 0) - Number(b.sort_order || 0));
        setResult({ key, attempt, rows: { items } });
      },
      () => setResult({ key, attempt, rows: { error: `${config.plural} konden niet worden geladen.` } })
    );
  }, [attempt, config, firestore, id, key, uid]);

  if (result?.key !== key) return pending;
  return result.attempt === attempt || result.rows.items !== undefined ? result.rows : pending;
}
