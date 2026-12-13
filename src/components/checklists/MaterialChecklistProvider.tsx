'use client';

import { createContext, useContext, useEffect, useRef, useState, type ReactNode } from 'react';
import { usePathname } from 'next/navigation';
import { collection, getDocsFromServer, limit, onSnapshot, query, updateDoc, where } from 'firebase/firestore';
import { useFirestore, useUser } from '@/firebase';
import { CHECKLIST_CONFIG } from '@/lib/checklist-config';
import { createMaterialList, type MaterialList } from '@/lib/material-lists';
import { useChecklistItems } from './useChecklistItems';

const config = CHECKLIST_CONFIG.materials;

interface ListLookup {
  uid: string;
  list: MaterialList | null;
  canInitialize: boolean;
  error?: string;
}

const MaterialChecklistContext = createContext<{
  list: MaterialList | null;
  rows: ReturnType<typeof useChecklistItems>;
  error?: string;
  attempt: number;
  retry: () => void;
} | null>(null);

export function MaterialChecklistProvider({ children }: { children: ReactNode }) {
  const firestore = useFirestore();
  const { user } = useUser();
  const uid = user?.uid;
  const pathname = usePathname();
  const [attempt, setAttempt] = useState(0);
  const [lookup, setLookup] = useState<ListLookup | null>(null);
  const [initializationError, setInitializationError] = useState<{ uid: string; attempt: number } | null>(null);
  const initializing = useRef(new Set<string>());
  const result = uid && lookup?.uid === uid ? lookup : null;
  const list = result?.list ?? null;
  const rows = useChecklistItems('materials', list?.id, uid, attempt);

  useEffect(() => {
    if (!firestore || !uid) return;

    return onSnapshot(
      query(
        collection(firestore, config.lists),
        where('userId', '==', uid),
        where('is_general', '==', true),
        limit(1)
      ),
      { includeMetadataChanges: true },
      (snapshot) => {
        const general = snapshot.docs[0];
        setLookup((previous) => ({
          uid,
          list: general && !general.metadata.hasPendingWrites
            ? { ...(general.data() as MaterialList), id: general.id }
            : previous?.uid === uid && (snapshot.metadata.fromCache || previous.list?.id === general?.id)
              ? previous.list
              : null,
          canInitialize: !snapshot.metadata.fromCache && !snapshot.metadata.hasPendingWrites && !general,
        }));
      },
      () => setLookup({ uid, list: null, canInitialize: false, error: 'Materiaallijst kon niet worden geladen.' })
    );
  }, [firestore, uid, attempt]);

  useEffect(() => {
    if (!firestore || !uid || pathname !== config.route || !result?.canInitialize ||
        initializing.current.has(uid) ||
        (initializationError?.uid === uid && initializationError.attempt === attempt)) return;

    // Openen mag een oude lijst promoveren of een nieuwe aanmaken. Voorladen leest alleen.
    const pending = initializing.current;
    pending.add(uid);
    const initialize = async (): Promise<void> => {
      // De oude indeling zonder is_general controleren we pas als de gebruiker de lijst opent.
      const lists = await getDocsFromServer(
        query(collection(firestore, config.lists), where('userId', '==', uid))
      );
      if (lists.docs.some((entry) => entry.data().is_general === true)) return;

      const legacy = lists.docs.find((entry) => !entry.data().quote_id);
      if (legacy) {
        await updateDoc(legacy.ref, {
          is_general: true,
          title: config.defaultTitle,
          quote_id: null,
          quote_number: null,
          quote_client_name: null,
          status: 'active',
        });
      } else {
        await createMaterialList(firestore, {
          userId: uid,
          title: config.defaultTitle,
          status: 'active',
          isGeneral: true,
          documentId: `general-${uid}`,
        });
      }
    };

    void initialize()
      .catch(() => setInitializationError({ uid, attempt }))
      .finally(() => pending.delete(uid));
  }, [attempt, firestore, initializationError, pathname, result, uid]);

  const error = result?.error ?? (!list && uid && initializationError?.uid === uid && initializationError.attempt === attempt
    ? 'Materiaallijst kon niet worden geopend.'
    : undefined);

  return (
    <MaterialChecklistContext.Provider value={{
      list,
      rows,
      error,
      attempt,
      retry: () => {
        setLookup((current) => current?.error || current?.canInitialize ? null : current);
        setAttempt((current) => current + 1);
      },
    }}>
      {children}
    </MaterialChecklistContext.Provider>
  );
}

export function useMaterialChecklist() {
  return useContext(MaterialChecklistContext);
}
