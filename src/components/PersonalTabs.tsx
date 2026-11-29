import Link from 'next/link';

const tabs = [
  ['finance', 'Maandlasten', '/personal-finance'],
  ['values', 'Waarden', '/personal-finance/waarden'],
  ['vision', 'Vision', '/vision'],
] as const;

export function PersonalTabs({ active }: { active: typeof tabs[number][0] }) {
  return <nav aria-label="Personal" className="mb-4 flex gap-1 rounded-lg border border-white/20 bg-black p-1">
    {tabs.map(([id, label, href]) => <Link key={id} href={href} aria-current={active === id ? 'page' : undefined}
      className={`flex-1 rounded-md px-1 py-2 text-center text-sm font-semibold text-white ${active === id ? 'bg-red-700' : 'hover:bg-white/10'}`}>{label}</Link>)}
  </nav>;
}
