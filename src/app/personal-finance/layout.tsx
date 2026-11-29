import type { ReactNode } from 'react';
import PersonalFinance from './PersonalFinance';

export default function FinanceLayout({ children }: { children: ReactNode }) {
  return <>{children}<PersonalFinance /></>;
}
