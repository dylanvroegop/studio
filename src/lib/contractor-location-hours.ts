import { projectHoursIssue, type ContractorDay, type ContractorInvoice } from './contractor';

export interface ContractorLocationHours {
  projectId: string;
  name: string;
  address: string;
  hours: number | null;
}

// App en PDF gebruiken de opgeslagen verdeling; ontbrekende uren nooit raden.
export function contractorLocationHours(day: ContractorDay, projects: ContractorInvoice['projectDetails']): ContractorLocationHours[] {
  const valid = day.projectHours !== undefined && !projectHoursIssue(day);
  return day.projectIds.map(projectId => ({
    projectId,
    name: projects?.[projectId]?.name || 'Project',
    address: projects?.[projectId]?.address || 'Adres niet vastgelegd',
    hours: day.projectIds.length === 1 ? day.hours : valid ? day.projectHours![projectId] : null,
  }));
}
