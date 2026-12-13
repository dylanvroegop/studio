'use client';
import { useEffect, useState } from 'react';
import type { User } from 'firebase/auth';
import { PersonalTabs } from '@/components/PersonalTabs';
import { AppNavigation } from '@/components/AppNavigation';
import { DashboardHeader } from '@/components/DashboardHeader';
import { Button } from '@/components/ui/button';
import { today } from '@/lib/vision/model';
import { useVision, download } from '@/components/vision/useVision';
import { Panel, Text } from '@/components/vision/Fields';
import { NoteArchive } from '@/components/vision/Notes';
import { Insights } from '@/components/vision/Insights';
import { Backup } from '@/components/vision/Backup';

type Tab = 'relationships' | 'mastery';

export function VisionDashboard({ user }: { user: User }) {
  const { w, change, flush, status, error, conflict, load } = useVision(user);
  const [tab, setTab] = useState<Tab>('mastery');
  const [focus, setFocus] = useState('');
  useEffect(() => {
    const read = () => {
      const target = location.hash.slice(1);
      // Oude Vision-links blijven bruikbaar zonder de verwijderde tabs te tonen.
      setTab(target === 'relationships' ? 'relationships' : 'mastery');
    };
    read();
    window.addEventListener('hashchange', read);
    return () => window.removeEventListener('hashchange', read);
  }, []);
  return (
    <div className="app-shell min-h-screen bg-background">
      <AppNavigation />
      <DashboardHeader user={user} title="Personal" />
      <main className="mx-auto w-full min-w-0 max-w-6xl space-y-4 px-3 pb-16 pt-3 sm:px-6">
        <PersonalTabs active={tab} />
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h1 className="text-2xl font-semibold tracking-tight">{tab === 'relationships' ? 'Relationships' : 'Mastery & Purposes'}</h1>
          <span className="text-xs text-muted-foreground" role="status">
            {status}
          </span>
        </div>
        {error && (
          <div role="alert" className="space-y-2 rounded-lg border border-amber-500 p-3 text-sm">
            <p>{error}</p>
            {conflict && w ? (
              <div className="flex flex-wrap gap-2">
                <Button
                  variant="outline"
                  onClick={() =>
                    download(
                      'vision-lokaal-' + today() + '.json',
                      JSON.stringify(w, null, 2),
                      'application/json',
                    )
                  }
                >
                  Lokale kopie downloaden
                </Button>
                <Button onClick={() => void load(true)}>Serverversie laden</Button>
              </div>
            ) : (
              <Button variant="outline" onClick={() => (w ? void flush() : void load())}>
                Opnieuw proberen
              </Button>
            )}
          </div>
        )}
        {w && (
          <div className="space-y-4">
            {tab === 'relationships' && (
              <>
                <Panel title="Verbinding en compatibiliteit">
                  {(
                    [
                      ['vision', 'De verbinding die ik zoek'],
                      ['values', 'Waarden en eigenschappen'],
                      ['boundaries', 'Mijn grenzen en afwegingen'],
                      ['places', 'Waar ik mensen kan ontmoeten'],
                    ] as const
                  ).map(([k, label]) => (
                    <Text
                      area
                      key={k}
                      label={label}
                      value={w.relationships[k]}
                      onChange={(v) =>
                        change((o) => ({ ...o, relationships: { ...o.relationships, [k]: v } }))
                      }
                    />
                  ))}
                </Panel>
                <NoteArchive w={w} change={change} relationship focus={focus} onFocus={setFocus} />
              </>
            )}
            {tab === 'mastery' && (
              <>
                <NoteArchive w={w} change={change} focus={focus} onFocus={setFocus} />
                <section aria-labelledby="personal-insights-title" className="space-y-4">
                  <h2 id="personal-insights-title" className="text-xl font-semibold">Insights &amp; AI</h2>
                  <Insights user={user} w={w} change={change} flush={flush} />
                </section>
              </>
            )}
            <Backup w={w} change={change} />
          </div>
        )}
      </main>
    </div>
  );
}
