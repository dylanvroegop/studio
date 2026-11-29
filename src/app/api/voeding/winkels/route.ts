import { NextResponse } from "next/server";
import { z } from "zod";

import localShops from "@/lib/voeding/lelystad.json";

const query = z.object({
  store: z.enum(["AH", "Jumbo"]),
  place: z.string().trim().min(1).max(100),
  coords: z
    .tuple([z.number().min(-90).max(90), z.number().min(-180).max(180)])
    .optional(),
});
export async function POST(request: Request) {
  const input = query.safeParse(await request.json().catch(() => null));
  if (!input.success)
    return NextResponse.json({ error: "Ongeldige locatie." }, { status: 400 });
  const { place, store } = input.data;
  try {
    let coords = input.data.coords;
    if (!coords && place.toLowerCase() === "lelystad")
      coords = [52.5085, 5.475];
    if (!coords) {
      const u = new URL(
        "https://api.pdok.nl/bzk/locatieserver/search/v3_1/free",
      );
      u.search = new URLSearchParams({
        q: place,
        rows: "1",
        fl: "centroide_ll",
      }).toString();
      const r = await fetch(u, { signal: AbortSignal.timeout(6000) });
      const data = await r.json();
      const point = data.response?.docs?.[0]?.centroide_ll?.match(
        /^POINT\(([\d.-]+) ([\d.-]+)\)$/,
      );
      if (!point) throw Error();
      coords = [Number(point[2]), Number(point[1])];
    }
    const [lat, lon] = coords;
    const distance = (x: number, y: number) =>
      111 * Math.hypot(x - lat, (y - lon) * Math.cos((lat * Math.PI) / 180));
    const nearby = localShops
      .filter((s) => s.store === store)
      .map((s) => ({ ...s, km: distance(s.lat, s.lon) }))
      .sort((a, b) => a.km - b.km)[0];
    if (nearby.km < 6) return NextResponse.json({ shop: nearby });
    const brand = store === "AH" ? "Albert Heijn" : "Jumbo";
    const q =
      '[out:json][timeout:10];nwr["shop"="supermarket"]["name"~"' +
      brand +
      '",i](around:20000,' +
      lat +
      "," +
      lon +
      ");out center tags;";
    const r = await fetch(
      "https://overpass-api.de/api/interpreter?data=" + encodeURIComponent(q),
      { signal: AbortSignal.timeout(14000) },
    );
    type Shop = {
      lat?: number;
      lon?: number;
      center?: { lat: number; lon: number };
      tags: Record<string, string>;
    };
    const data = (await r.json()) as { elements: Shop[] };
    const shops = data.elements
      .map((s) => {
        const x = s.center?.lat ?? s.lat!,
          y = s.center?.lon ?? s.lon!,
          t = s.tags;
        return {
          name: t.name,
          address: [t["addr:street"], t["addr:housenumber"], t["addr:city"]]
            .filter(Boolean)
            .join(" "),
          lat: x,
          lon: y,
          km:
            111 *
            Math.hypot(x - lat, (y - lon) * Math.cos((lat * Math.PI) / 180)),
        };
      })
      .filter((s) => Number.isFinite(s.km))
      .sort((a, b) => a.km - b.km);
    return NextResponse.json({ shop: shops[0] ?? null });
  } catch {
    return NextResponse.json(
      { error: "Winkelgegevens tijdelijk niet bereikbaar." },
      { status: 503 },
    );
  }
}
