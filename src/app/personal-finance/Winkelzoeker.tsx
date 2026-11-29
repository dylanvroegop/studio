"use client";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import type { Store } from "@/lib/voeding/planner";

export function Winkelzoeker({
  store,
  place,
  savePlace,
}: {
  store: Store;
  place: string;
  savePlace: (s: string) => void;
}) {
  return (
    <Search key={store} store={store} place={place} savePlace={savePlace} />
  );
}
function Search({
  store,
  place,
  savePlace,
}: {
  store: Store;
  place: string;
  savePlace: (s: string) => void;
}) {
  const [term, setTerm] = useState(place),
    [message, setMessage] = useState(""),
    [busy, setBusy] = useState(false);
  const [shop, setShop] = useState<{
    name: string;
    address: string;
    lat: number;
    lon: number;
    km: number;
  } | null>(null);
  async function find(gps: boolean) {
    setBusy(true);
    setShop(null);
    setMessage("");
    try {
      const coords = gps
        ? await new Promise<number[]>((resolve, reject) =>
            navigator.geolocation.getCurrentPosition(
              (p) => resolve([p.coords.latitude, p.coords.longitude]),
              reject,
              { timeout: 8000 },
            ),
          )
        : undefined;
      if (!gps) savePlace(term.trim());
      const r = await fetch("/api/voeding/winkels", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ store, place: term.trim() || place, coords }),
      });
      const d = await r.json();
      if (!d.shop) throw Error();
      setShop(d.shop);
    } catch {
      setMessage(
        "Locatie of winkelgegevens niet beschikbaar. Zoek op de kaart.",
      );
    } finally {
      setBusy(false);
    }
  }
  return (
    <details className="border-t pt-3">
      <summary>Winkel en route</summary>
      <div className="mt-2 space-y-2">
        <input
          aria-label="Plaats of postcode"
          value={term}
          className="w-full rounded border bg-black p-2"
          onChange={(e) => {
            setTerm(e.target.value);
            setShop(null);
          }}
        />
        <div className="flex flex-wrap gap-2">
          <Button
            variant="outline"
            disabled={busy || !term.trim()}
            onClick={() => find(false)}
          >
            Zoek winkel
          </Button>
          <Button variant="outline" disabled={busy} onClick={() => find(true)}>
            Huidige locatie
          </Button>
        </div>
        {busy && <p>Winkels zoeken…</p>}
        {message && <p>{message}</p>}
        {shop ? (
          <p>
            {shop.name} · {shop.address || "Straatadres ontbreekt"} ·{" "}
            {shop.km.toFixed(1)} km hemelsbreed ·{" "}
            <a
              href={
                "https://www.google.com/maps/dir/?api=1&destination=" +
                shop.lat +
                "," +
                shop.lon
              }
              target="_blank"
              rel="noreferrer"
            >
              Route
            </a>
          </p>
        ) : (
          <a
            className="underline"
            href={
              "https://www.google.com/maps/search/?api=1&query=" +
              encodeURIComponent(
                (store === "AH" ? "Albert Heijn" : store) +
                  " supermarkt " +
                  term,
              )
            }
            target="_blank"
            rel="noreferrer"
          >
            Bekijk winkels op kaart
          </a>
        )}
        <p className="text-sm">
          Deze zoekfunctie toont gewone supermarkten. Controleer online afhalen
          en het tijdslot bij de keten.
        </p>
        <a
          className="underline"
          href={
            store === "AH"
              ? "https://www.ah.nl/informatie/online-bestellen/pick-up-points"
              : "https://www.jumbo.com/boodschappen-bestellen/pick-up-points/"
          }
          target="_blank"
          rel="noreferrer"
        >
          Bekijk officiële Pick Up Points
        </a>
        {store === "Jumbo" && /lelystad|dronten/i.test(term) && (
          <p className="text-sm">
            Bevestigd Pick Up Point in de regio:{" "}
            <a
              className="underline"
              href="https://www.jumbo.com/winkel/dronten/jumbo-dronten-de-binnenloop"
              target="_blank"
              rel="noreferrer"
            >
              Jumbo Dronten, De Binnenloop 10
            </a>
            . Kies je tijdslot bij Jumbo.
          </p>
        )}
      </div>
    </details>
  );
}
