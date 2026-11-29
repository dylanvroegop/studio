import { NextResponse } from "next/server";
import { z } from "zod";
import { initFirebaseAdmin } from "@/firebase/admin";

const enabled = () =>
  process.env.PEPESTO_PAID_MODE === "true" &&
  Boolean(process.env.PEPESTO_API_KEY);
export function GET() {
  return NextResponse.json(
    { paid: enabled() },
    { headers: { "Cache-Control": "no-store" } },
  );
}
export const dynamic = "force-dynamic";
const schema = z.object({
  paid: z.boolean(),
  store: z.enum(["AH", "Jumbo"]),
  items: z.array(z.string().trim().min(1).max(200)).min(1).max(10),
});
export async function POST(request: Request) {
  const result = schema.safeParse(await request.json().catch(() => null));
  if (!result.success)
    return NextResponse.json({ error: "Ongeldige lijst." }, { status: 400 });
  const { paid, store, items } = result.data;
  if (paid && !enabled())
    return NextResponse.json(
      { error: "Betaalde modus of API-key ontbreekt." },
      { status: 503 },
    );
  try {
    if (paid) {
      const token = request.headers
        .get("authorization")
        ?.match(/^Bearer (.+)$/)?.[1];
      if (
        !token ||
        !(await initFirebaseAdmin()
          .auth.verifyIdToken(token)
          .catch(() => null))
      )
        return NextResponse.json({ error: "Log opnieuw in." }, { status: 401 });
    }
    const response = await fetch(
      "https://s.pepesto.com/api/" + (paid ? "mcheckout" : "predirect"),
      {
        method: "POST",
        signal: AbortSignal.timeout(15000),
        cache: "no-store",
        headers: {
          "Content-Type": "application/json",
          ...(paid
            ? { Authorization: "Bearer " + process.env.PEPESTO_API_KEY }
            : {}),
        },
        body: JSON.stringify(
          paid
            ? {
                supermarket_domain: store === "AH" ? "ah.nl" : "jumbo.com",
                user_locale: "nl-NL",
                unresolved_items: items,
                disallow_substitutions: true,
              }
            : { shopping_list: items.join("\n"), locale: "nl-NL" },
        ),
      },
    );
    if (!response.ok) throw Error();
    const body = await response.json();
    const url = new URL(paid ? body.mobile_hosted_url : body.redirect_url);
    if (url.origin !== "https://s.pepesto.com") throw Error();
    return NextResponse.json({ url: url.href });
  } catch {
    return NextResponse.json(
      { error: "Overdracht mislukt. Je boodschappenlijst blijft beschikbaar." },
      { status: 502 },
    );
  }
}
