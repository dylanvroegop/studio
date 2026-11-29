require("ts-node").register({
  transpileOnly: true,
  compilerOptions: { module: "commonjs", moduleResolution: "node" },
});
const { test } = require("node:test");
const assert = require("node:assert/strict");
const {
  defaults,
  patterns,
  newDay,
  choices,
  groceries,
  repeat,
  resolveLink,
  catalog,
} = require("./planner.ts");

test("beide winkels hebben voor elk winkelmoment vier veilige maaltijden", () => {
  for (const store of ["AH", "Jumbo"])
    for (const pattern of patterns) {
      const day = newDay({ ...defaults, store, pattern });
      assert.equal(day.meals.length, 4);
      day.meals.forEach((meal, i) => {
        assert(choices(i, pattern, 10).includes(meal));
        assert.equal(
          choices(i, pattern, 10).includes("vers"),
          i > 0 && i < 3 && patterns[i] === pattern,
        );
      });
    }
});
test("twee cups worden één verpakking, eigen voorraad verandert alleen de kassa", () => {
  const day = newDay(defaults);
  day.meals[2] = "kip";
  const row = () => groceries(day, 1).find((p) => p.id === "rice");
  assert.equal(row().amount, 250);
  assert.equal(row().packs, 1);
  assert.equal(row().kcal, 410);
  assert.equal(row().cents, 199);
  day.owned.rice = true;
  day.checked.tikka = true;
  assert.equal(row().cents, 0);
  assert.equal(row().kcal, 410);
  assert.deepEqual(repeat(day).checked, {});
  assert.deepEqual(repeat(day).owned, {});
  assert(day.checked.tikka);
});
test("winkelwissel rekent met lokale verpakking en prijs", () => {
  const day = newDay(defaults);
  const ah = groceries(day, 1).find((p) => p.id === "oats");
  day.store = "Jumbo";
  const jumbo = groceries(day, 1).find((p) => p.id === "oats");
  assert.equal(ah.pack, 1000);
  assert.equal(jumbo.pack, 500);
  assert.notEqual(ah.cents, jumbo.cents);
});
test("vervallen Jumbo melk wordt vervangen door dezelfde portieverpakking", () => {
  const result = resolveLink(
    "Jumbo",
    "milk",
    "https://www.jumbo.com/producten/jumbo-houdbare-halfvolle-melk-6-x-200ml-664952PAK",
  );
  assert(result.replaced);
  assert.equal(result.url, catalog.Jumbo.milk.url);
  assert.equal(catalog.Jumbo.milk.label, "6 × 200 ml");
});
