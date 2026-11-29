import { notFound } from 'next/navigation';
import PersonalFinancePage from '../page';
import { personalTabs } from '@/components/PersonalTabs';

export default function FinanceSection({ params }: { params: { onderdeel: string } }) {
  if (!personalTabs.some(([, , href]) => href === '/personal-finance/' + params.onderdeel)) notFound();
  return <PersonalFinancePage />;
}
