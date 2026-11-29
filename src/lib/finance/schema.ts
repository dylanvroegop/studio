import { z } from 'zod';
import {
  states,
  vehicleDefaults,
  moneyDefaults,
  investmentDefaults,
  overlap,
} from './planner';
const value = z.number().finite().nonnegative(),
  name = z.string().trim().min(1).max(240),
  id = z.string().min(1).max(120);
const date = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/)
  .refine((d) => {
    const t = Date.parse(d);
    return Number.isFinite(t) && new Date(t).toISOString().slice(0, 10) === d;
  });
const optionalDate = z.union([z.literal(''), date]);
const profile = z.object({
  id,
  name,
  work: z.boolean(),
  state: z.enum(states),
  stay: z.enum(['Appartement', 'Bus', 'Overig']),
});
const expense = z
  .object({
    id,
    name,
    category: z.string(),
    amount: value,
    frequency: z.enum(['Maand', 'Week', 'Kwartaal', 'Jaar']),
    active: z.boolean(),
    profiles: z.array(id),
    overrides: z.record(value),
    start: optionalDate,
    end: optionalDate,
    kind: z.enum(['Vast', 'Variabel']),
    business: z.boolean(),
    stay: z.enum(['', 'Appartement', 'Bus', 'Overig']),
    state: z.union([z.literal(''), z.enum(states)]),
  })
  .refine((e) => !e.start || !e.end || e.start <= e.end);
function numbers<T extends Record<string, number>>(defaults: T) {
  return z.object(
    Object.fromEntries(Object.keys(defaults).map((k) => [k, value])) as Record<
      keyof T,
      typeof value
    >,
  );
}
const variant = z.object({
  income: value,
  maintenance: value,
  unexpected: value,
});
export const scenarioSchema = z
  .object({
    name,
    year: z.number().int().min(1900).max(2200),
    profiles: z.array(profile).min(1),
    costs: z.array(expense),
    periods: z.array(profile.extend({ profile: id, start: date, end: date })),
    base: id,
    workProfile: id,
    comparison: z
      .object({ work: value, europe: value })
      .refine((c) => c.work + c.europe <= 12),
    vehicle: numbers(vehicleDefaults).extend({
      years: value.int().min(1).max(100),
    }),
    money: numbers(moneyDefaults).extend({
      days: value.int().max(7),
      tax: value.max(100),
    }),
    investment: numbers(investmentDefaults).extend({
      years: value.int().min(1).max(100),
      growth: z.number().min(-99),
      tax: value.max(100),
      yield: value.max(100),
    }),
    variants: z.object({
      Realistisch: variant,
      Optimistisch: variant,
      Pessimistisch: variant,
    }),
    variant: z.enum(['Realistisch', 'Optimistisch', 'Pessimistisch']),
    model: z.enum(['Uurtarief', 'Vaste dagomzet', 'Maandomzet']),
    protect: z.boolean(),
    buy: z.boolean(),
    includePurchase: z.boolean(),
  })
  .refine((s) => {
    const ids = new Set(s.profiles.map((p) => p.id));
    return (
      ids.size === s.profiles.length &&
      ids.has(s.base) &&
      ids.has(s.workProfile) &&
      new Set(s.costs.map((e) => e.id)).size === s.costs.length &&
      s.costs.every((e) => e.profiles.every((id) => ids.has(id))) &&
      s.periods.every(
        (p, i) =>
          ids.has(p.profile) &&
          p.start.startsWith(String(s.year) + '-') &&
          p.end.startsWith(String(s.year) + '-') &&
          p.start <= p.end &&
          !s.periods.slice(i + 1).some((q) => overlap(p, q)),
      )
    );
  });
