"use client";

import { useEffect, useMemo, useState } from "react";
import {
  doc,
  onSnapshot,
  runTransaction,
  setDoc,
  writeBatch,
  type Firestore,
} from "firebase/firestore";
import type { User } from "firebase/auth";
import { Button } from "@/components/ui/button";
import {
  resolveLink,
  catalog,
  choices,
  defaults,
  groceries,
  newDay,
  patterns,
  recipes,
  repeat,
  slots,
  type Day,
  type Prefs,
  type Store,
} from "@/lib/voeding/planner";
import { Winkelzoeker } from "./Winkelzoeker";

const money = (c: number) =>
  new Intl.NumberFormat("nl-NL", { style: "currency", currency: "EUR" }).format(
    c / 100,
  );
function dateKey(offset: number) {
  const d = new Date();
  d.setDate(d.getDate() + offset);
  return [
    d.getFullYear(),
    String(d.getMonth() + 1).padStart(2, "0"),
    String(d.getDate()).padStart(2, "0"),
  ].join("-");
}
const panel = "space-y-3 rounded-lg border border-white/20 p-3";
const field = "w-full rounded border border-white/30 bg-black p-2 text-white";
export function Voeding({ db, user }: { db: Firestore; user: User }) {
  const [offset, setOffset] = useState(0);
  const [settings, setSettings] = useState(false),
    [list, setList] = useState(false);
  const [message, say] = useState(""),
    [busy, setBusy] = useState(false),
    [paid, setPaid] = useState(false);
  const [prefs, setPrefs] = useState<Prefs | null>(null),
    [favorite, setFavorite] = useState<Day | null>(null);
  const [loaded, setLoaded] = useState<{ key: string; day: Day | null } | null>(
    null,
  );
  const key = dateKey(offset);
  const base = useMemo(
    () => doc(db, "users", user.uid, "voeding", "voorkeuren"),
    [db, user.uid],
  );
  const daily = useMemo(
    () => doc(db, "users", user.uid, "voeding", key),
    [db, user.uid, key],
  );
  const fail = () => say("Opslaan of laden mislukt. Controleer je verbinding.");
  useEffect(
    () =>
      onSnapshot(
        base,
        (s) => {
          setPrefs({ ...defaults, ...s.data()?.prefs });
          setFavorite(s.data()?.favorite ?? null);
        },
        fail,
      ),
    [base],
  );
  useEffect(
    () =>
      onSnapshot(
        daily,
        (s) => setLoaded({ key, day: s.exists() ? (s.data() as Day) : null }),
        fail,
      ),
    [daily, key],
  );
  useEffect(() => {
    fetch("/api/voeding/pepesto")
      .then((r) => r.json())
      .then((r) => setPaid(r.paid === true))
      .catch(() => {});
  }, []);
  useEffect(() => {
    if (!prefs || loaded?.key !== key || loaded.day) return;
    void runTransaction(db, async (tx) => {
      if (!(await tx.get(daily)).exists()) tx.set(daily, newDay(prefs));
    }).catch(fail);
  }, [db, daily, key, loaded, prefs]);
  if (!prefs || loaded?.key !== key)
    return <p role="status">{message || "Dagplan laden…"}</p>;
  const day = loaded.day ?? newDay(prefs);
  const rows = groceries(day, prefs.people).map((row) => {
    const override = prefs.links[day.store + "-" + row.id];
    const unknown = !!override && override !== row.url && !day.owned[row.id];
    return { ...row, unknown, cents: unknown ? 0 : row.cents };
  });
  const remaining = rows.filter((r) => !day.checked[r.id] && !day.owned[r.id]);
  const lines = remaining.map(
    (r) => r.packs + " × " + r.name + " (" + r.label + ")",
  );
  const total = rows.reduce((s, r) => s + r.cents, 0);
  function save(d: Day) {
    setLoaded({ key, day: d });
    void setDoc(daily, d).catch(fail);
  }
  function preference(p: Partial<Prefs>) {
    void setDoc(base, { prefs: p }, { merge: true }).catch(fail);
  }
  function template(p: Partial<Prefs>, d: Day) {
    const batch = writeBatch(db);
    batch.set(base, { prefs: p }, { merge: true });
    batch.set(daily, d);
    void batch.commit().catch(fail);
  }
  function changeMeal(i: number, delta: number, portion = false) {
    const next = { ...day, meals: [...day.meals], portions: [...day.portions] };
    if (portion)
      next.portions[i] = Math.min(5, Math.max(1, next.portions[i] + delta));
    else {
      const options = choices(i, day.pattern, prefs!.minutes);
      next.meals[i] =
        options[(options.indexOf(day.meals[i]) + 1) % options.length];
    }
    const nextRows = groceries(next, prefs!.people);
    for (const flag of ["checked", "owned"] as const)
      next[flag] = Object.fromEntries(
        nextRows
          .filter((r) =>
            rows.some((old) => old.id === r.id && old.packs === r.packs),
          )
          .map((r) => [r.id, !!day[flag][r.id]]),
      );
    save(next);
  }
  async function transfer(charge: boolean) {
    if (busy || !lines.length) return;
    setBusy(true);
    say("");
    try {
      const res = await fetch("/api/voeding/pepesto", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          ...(charge
            ? { Authorization: "Bearer " + (await user.getIdToken()) }
            : {}),
        },
        body: JSON.stringify({ paid: charge, store: day.store, items: lines }),
      });
      const data = await res.json();
      if (!res.ok) throw Error(data.error);
      location.assign(data.url);
    } catch (e) {
      say(e instanceof Error ? e.message : "Overdracht mislukt.");
    } finally {
      setBusy(false);
    }
  }
  return (
    <section className="min-w-0 space-y-3">
      <div className="flex flex-wrap gap-2">
        {["Vandaag", "Morgen"].map((s, i) => (
          <Button
            key={s}
            variant={offset === i ? "default" : "outline"}
            onClick={() => {
              setOffset(i);
              setList(false);
              say("");
            }}
          >
            {s}
          </Button>
        ))}
        <Button
          variant="outline"
          aria-expanded={settings}
          onClick={() => setSettings(!settings)}
        >
          Instellingen
        </Button>
      </div>
      <div className={panel}>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h1 className="text-xl font-semibold">Voeding</h1>
          <select
            aria-label="Supermarkt"
            className="rounded border bg-black p-2"
            value={day.store}
            onChange={(e) => {
              const store = e.target.value as Store;
              template({ store }, { ...repeat(day), store });
            }}
          >
            <option>AH</option>
            <option>Jumbo</option>
          </select>
        </div>
        <p>
          {day.pattern} · {prefs.people} pers.
        </p>
        <p>
          <strong>
            {money(total)}
            {rows.some((r) => r.unknown) ? " + onbekende prijzen" : ""}
          </strong>{" "}
          geschatte kassaprijs · budget {money(prefs.budget * 100)}
        </p>
        <p>
          {Math.round(rows.reduce((s, r) => s + r.kcal, 0) / prefs.people)} /{" "}
          {prefs.kcal} kcal ·{" "}
          {Math.round(rows.reduce((s, r) => s + r.protein, 0) / prefs.people)} /{" "}
          {prefs.protein} g eiwit per persoon (schatting)
        </p>
        <Button
          className="w-full bg-red-700 text-white"
          onClick={() => setList(!list)}
        >
          {list ? "Sluit boodschappenlijst" : "Open boodschappenlijst"}
        </Button>
      </div>
      {message && <p role="status">{message}</p>}
      {settings && (
        <div className={panel}>
          <h2>Instellingen</h2>
          <label>
            Winkelmoment
            <select
              className={field}
              value={day.pattern}
              onChange={(e) => {
                const pattern = e.target.value as Day["pattern"];
                template(
                  { pattern },
                  newDay({ ...prefs, store: day.store, pattern }),
                );
              }}
            >
              {patterns.map((p) => (
                <option key={p}>{p}</option>
              ))}
            </select>
          </label>
          <div className="grid grid-cols-2 gap-2">
            {(
              [
                ["people", "Personen", 1, 8],
                ["budget", "Dagbudget (€)", 1, 500],
                ["minutes", "Minuten per maaltijd", 3, 60],
                ["kcal", "Doel kcal", 1, 10000],
                ["protein", "Doel eiwit (g)", 1, 500],
              ] as const
            ).map(([k, label, min, max]) => (
              <label key={k}>
                {label}
                <input
                  type="number"
                  className={field}
                  min={min}
                  max={max}
                  key={prefs[k]}
                  defaultValue={prefs[k]}
                  onBlur={(e) => {
                    const n = e.target.valueAsNumber;
                    if (!Number.isInteger(n) || n < min || n > max) {
                      e.target.value = String(prefs[k]);
                      return;
                    }
                    if (n === prefs[k]) return;
                    if (k === "minutes") {
                      template(
                        { minutes: n },
                        newDay({
                          ...prefs,
                          minutes: n,
                          store: day.store,
                          pattern: day.pattern,
                        }),
                      );
                    } else if (k === "people") {
                      template({ people: n }, repeat(day));
                    } else preference({ [k]: n });
                  }}
                />
              </label>
            ))}
          </div>
          <details>
            <summary>Productlinks aanpassen</summary>
            <p className="text-sm">
              Gebruik dezelfde inhoud en portiegrootte. Een eigen link krijgt
              een onbekende prijs.
            </p>
            {Object.entries(catalog[day.store]).map(([id, p]) => {
              const k = day.store + "-" + id;
              return (
                <label className="block" key={k}>
                  {p.name}
                  <input
                    className={field}
                    type="url"
                    defaultValue={prefs.links[k] || p.url}
                    onBlur={(e) => {
                      try {
                        const result = resolveLink(
                          day.store,
                          id as keyof typeof catalog.AH,
                          e.target.value || p.url,
                        );
                        preference({ links: { [k]: result.url } });
                        e.target.value = result.url;
                        if (result.replaced)
                          say(
                            "Deze melk is uit assortiment. De verkrijgbare Jumbo 6 × 200 ml is geselecteerd.",
                          );
                      } catch {
                        say("Gebruik een productlink van de gekozen winkel.");
                        e.target.value = prefs.links[k] || p.url;
                      }
                    }}
                  />
                </label>
              );
            })}
          </details>
        </div>
      )}
      {list ? (
        <div className={panel}>
          <h2 className="font-semibold">Boodschappenlijst · {day.store}</h2>
          <p className="text-sm">
            Gecontroleerd op 29 november 2026. Voorraad verschilt per filiaal.
          </p>
          {rows.map((r, i) => (
            <div key={r.id}>
              {rows[i - 1]?.dept !== r.dept && (
                <h3 className="mt-4 border-b pb-1 font-semibold">{r.dept}</h3>
              )}
              <div className="space-y-1 py-2">
                <label className="flex items-start gap-2">
                  <input
                    type="checkbox"
                    checked={!!day.checked[r.id]}
                    onChange={(e) =>
                      save({
                        ...day,
                        checked: { ...day.checked, [r.id]: e.target.checked },
                      })
                    }
                  />
                  <span>
                    {r.packs} × {r.name} · {r.label}
                  </span>
                </label>
                <div className="flex flex-wrap gap-3 text-sm">
                  <span>{r.unknown ? "Prijs onbekend" : money(r.cents)}</span>
                  <label>
                    <input
                      type="checkbox"
                      checked={!!day.owned[r.id]}
                      onChange={(e) =>
                        save({
                          ...day,
                          owned: { ...day.owned, [r.id]: e.target.checked },
                        })
                      }
                    />{" "}
                    Heb ik al
                  </label>
                  <a
                    className="underline"
                    href={prefs.links[day.store + "-" + r.id] || r.url}
                    target="_blank"
                    rel="noreferrer"
                  >
                    Open bij {day.store}
                  </a>
                </div>
              </div>
            </div>
          ))}
          <Winkelzoeker
            store={day.store}
            place={prefs.place}
            savePlace={(place) => preference({ place })}
          />
          {total < 2500 && (
            <p>
              Onder €25. Gebruik de checklist in de winkel en controleer het
              afhaalminimum bij je filiaal.
            </p>
          )}
          <div className="flex flex-wrap gap-2">
            <Button
              variant="outline"
              disabled={!lines.length}
              onClick={async () => {
                try {
                  await navigator.clipboard.writeText(lines.join("\n"));
                  say("Lijst gekopieerd.");
                } catch {
                  say(lines.join(" · "));
                }
              }}
            >
              Kopiëren
            </Button>
            <Button
              variant="outline"
              disabled={busy || !lines.length}
              onClick={() => transfer(false)}
            >
              Open lijst in Pepesto
            </Button>
          </div>
          <p className="text-sm">
            Pepesto matcht de producten na openen en rekent kosten als je
            doorgaat naar checkout.
          </p>
          {paid && (
            <Button
              disabled={busy || !lines.length}
              onClick={() => transfer(true)}
            >
              Vul {day.store}-mandje · betaald
            </Button>
          )}
        </div>
      ) : (
        <>
          <div className="grid gap-2 md:grid-cols-2">
            {day.meals.map((id, i) => (
              <article className={panel} key={slots[i]}>
                <p className="text-sm">{slots[i]}</p>
                <h2 className="font-semibold">
                  {id === "vers"
                    ? catalog[day.store].fresh.name
                    : recipes[id].name}
                </h2>
                <details>
                  <summary>Porties en bereiding</summary>
                  {id === "pap" && (
                    <p>Vul de melk aan met 50 ml water per 40 g havermout.</p>
                  )}
                  {Object.entries(recipes[id].parts).map(([k, n]) => {
                    const p = catalog[day.store][k as keyof typeof catalog.AH];
                    return (
                      <p key={k} className="my-2 text-sm">
                        {n * day.portions[i] * prefs.people} {p.unit} {p.name}.{" "}
                        {p.prep} {p.storage}
                      </p>
                    );
                  })}
                </details>
                <div className="flex flex-wrap items-center gap-2">
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => changeMeal(i, 1)}
                  >
                    Wisselen
                  </Button>
                  <Button
                    aria-label={slots[i] + " kleinere portie"}
                    size="sm"
                    variant="outline"
                    disabled={day.portions[i] === 1}
                    onClick={() => changeMeal(i, -1, true)}
                  >
                    −
                  </Button>
                  {day.portions[i]}×
                  <Button
                    aria-label={slots[i] + " grotere portie"}
                    size="sm"
                    variant="outline"
                    disabled={day.portions[i] >= 5}
                    onClick={() => changeMeal(i, 1, true)}
                  >
                    +
                  </Button>
                </div>
              </article>
            ))}
          </div>
          <div className="flex flex-wrap gap-2">
            <Button
              variant="outline"
              onClick={() => {
                void setDoc(
                  base,
                  { favorite: repeat(day) },
                  { mergeFields: ["favorite"] },
                )
                  .then(() => say("Dag als favoriet bewaard."))
                  .catch(fail);
              }}
            >
              Bewaar favoriet
            </Button>
            {favorite && (
              <Button
                variant="outline"
                onClick={() => {
                  const next = repeat({
                    ...favorite,
                    pattern: day.pattern,
                    store: day.store,
                  });
                  next.meals = next.meals.map((r, i) =>
                    choices(i, day.pattern, prefs.minutes).includes(r)
                      ? r
                      : choices(i, day.pattern, prefs.minutes)[0],
                  );
                  save(next);
                }}
              >
                Gebruik favoriet
              </Button>
            )}
            {!offset && (
              <Button
                variant="outline"
                onClick={() => {
                  void setDoc(
                    doc(db, "users", user.uid, "voeding", dateKey(1)),
                    repeat(day),
                  )
                    .then(() => {
                      setOffset(1);
                      say("Morgen heeft een nieuwe afvinklijst.");
                    })
                    .catch(fail);
                }}
              >
                Herhaal voor morgen
              </Button>
            )}
          </div>
        </>
      )}
    </section>
  );
}
