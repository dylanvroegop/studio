import catalog from "./catalog.json";

export type Store = keyof typeof catalog;
type Ingredient = keyof typeof catalog.AH;
export const slots = ["Ontbijt", "Lunch", "Avondeten", "Tussendoor"] as const;
export const patterns = [
  "Alles houdbaar",
  "Lunch direct na aankoop",
  "Avondeten direct na aankoop",
] as const;
export type Pattern = (typeof patterns)[number];
export const defaults = {
  store: "AH" as Store,
  pattern: patterns[0] as Pattern,
  people: 1,
  budget: 20,
  minutes: 10,
  kcal: 2400,
  protein: 100,
  place: "Lelystad",
  links: {} as Record<string, string>,
};
export type Prefs = typeof defaults;
export const recipes = {
  pap: {
    name: "Havermout met banaan",
    parts: { oats: 40, milk: 200, banana: 1 },
    minutes: 6,
  },
  muesli: {
    name: "Havervlokken met melk en noten",
    parts: { oats: 60, milk: 200, nuts: 30 },
    minutes: 2,
  },
  kip: {
    name: "Chicken tikka met zilvervliesrijst",
    parts: { tikka: 280, rice: 125 },
    minutes: 4,
  },
  rund: {
    name: "Spaghetti bolognese met paprika",
    parts: { pasta: 280, pepper: 1 },
    minutes: 4,
  },
  snel: { name: "Spaghetti bolognese", parts: { pasta: 280 }, minutes: 3 },
  vers: { name: "Koelverse kipmaaltijd", parts: { fresh: 450 }, minutes: 10 },
  noten: {
    name: "Banaan, melk en ongezouten noten",
    parts: { banana: 1, milk: 200, nuts: 50 },
    minutes: 1,
  },
  snack: { name: "Noten met melk", parts: { nuts: 40, milk: 200 }, minutes: 1 },
};
export type Recipe = keyof typeof recipes;
export type Day = {
  store: Store;
  pattern: Pattern;
  meals: Recipe[];
  portions: number[];
  checked: Record<string, boolean>;
  owned: Record<string, boolean>;
};
export function choices(
  slot: number,
  pattern: Pattern,
  minutes: number,
): Recipe[] {
  const options: Recipe[] =
    slot === 0
      ? ["pap", "muesli"]
      : slot === 3
        ? ["noten", "snack"]
        : ["kip", "rund", "snel"];
  if (slot > 0 && slot < 3 && patterns[slot] === pattern)
    options.unshift("vers");
  return options.filter((id) => recipes[id].minutes <= minutes);
}
export function newDay(p: Prefs): Day {
  const meals = slots.map((_, i) => {
    const options = choices(i, p.pattern, p.minutes);
    return i === 2 && options[0] === "kip" && options.includes("rund")
      ? "rund"
      : options[0];
  });
  return {
    store: p.store,
    pattern: p.pattern,
    meals,
    portions: [1, 1, 1, 2],
    checked: {},
    owned: {},
  };
}
export function repeat(day: Day): Day {
  return { ...day, checked: {}, owned: {} };
}
export function groceries(day: Day, people: number) {
  const amounts = new Map<Ingredient, number>();
  day.meals.forEach((recipe, i) =>
    Object.entries(recipes[recipe].parts).forEach(([key, n]) => {
      const id = key as Ingredient;
      amounts.set(id, (amounts.get(id) ?? 0) + n * day.portions[i] * people);
    }),
  );
  return Array.from(amounts, ([id, amount]) => {
    const product = catalog[day.store][id];
    const grams =
      product.unit === "stuk" ? amount * (id === "banana" ? 120 : 150) : amount;
    // Voor een tros met wisselende inhoud rekenen we met vier bruikbare bananen.
    const pack = id === "banana" && day.store === "AH" ? 4 : product.pack;
    const packs = Math.ceil(amount / pack);
    return {
      id,
      ...product,
      amount,
      packs,
      cents: day.owned[id] ? 0 : packs * product.price,
      kcal: (grams * product.kcal) / 100,
      protein: (grams * product.protein) / 100,
    };
  }).sort((a, b) => a.dept.localeCompare(b.dept, "nl"));
}
export { catalog };

const oldMilk = "664952PAK";
export function resolveLink(store: Store, id: Ingredient, input: string) {
  const url = new URL(input);
  if (
    url.protocol !== "https:" ||
    url.hostname !== (store === "AH" ? "www.ah.nl" : "www.jumbo.com") ||
    !url.pathname.startsWith("/producten/")
  )
    throw Error();
  if (store === "Jumbo" && id === "milk" && url.pathname.endsWith(oldMilk))
    return { url: catalog.Jumbo.milk.url, replaced: true };
  return { url: url.href, replaced: false };
}
