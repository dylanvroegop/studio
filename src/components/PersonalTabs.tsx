import Link from 'next/link';

export const personalTabs = [
  ['finance', 'Overzicht', '/personal-finance'],
  ['expenses', 'Maandlasten', '/personal-finance/maandlasten'],
  ['scenarios', "Scenario's", '/personal-finance/scenarios'],
  ['year', 'Jaarplanning', '/personal-finance/jaarplanning'],
  ['investments', 'Investeringen', '/personal-finance/investeringen'],
  ['values', 'Waarden', '/personal-finance/waarden'],
  ['relationships', 'Relationships', '/vision#relationships'],
  ['mastery', 'Mastery & Purposes', '/vision#mastery'],
  ['widgets', 'Widgets', '/personal-finance/widgets'],
] as const;

export function PersonalTabs({ active }: { active: typeof personalTabs[number][0] }) {
  return <nav aria-label="Personal" className="mb-4 grid grid-cols-2 min-[420px]:grid-cols-3 md:grid-cols-4 gap-1 rounded-lg border border-white/20 bg-black p-1">
    {personalTabs.map(([id, label, href]) => {
      // Native hashlinks sturen de bestaande Vision-secties via hashchange aan.
      const TabLink = href.startsWith('/vision#') ? 'a' : Link;
      return <TabLink key={id} href={href} aria-current={active === id ? 'page' : undefined}
        className={`flex-1 rounded-md px-1 py-2 text-center text-sm font-semibold text-white ${active === id ? 'bg-red-700' : 'hover:bg-white/10'}`}>{label}</TabLink>;
    })}
  </nav>;
}
