import type { ProjectCostCategory, ProjectCostRow } from './project-costs';
export type ExpenseKind = 'operational'|'asset'|'debt'|'private'|'tax'|'vatPayment'|'internal'|'unknown'|'nonDeductible';
export type ExpenseRule = {kind?:ExpenseKind; deductibleVat?:number};
export type Rules = Record<string, ExpenseRule>;
export type CostKey = 'vehicle'|'fuel'|'storage'|'insurance'|'phone'|'software'|'accountant'|'tools'|'leads'|'materials'|'other';
export interface Scenario {id:string;name:string;rate:number;billableHours:number;extraHours:number;daysPerMonth:number;weekdays:number[];months:number;start:string;end:string;outage:number;extraRevenue:number;materialSales:number;taxRate:number;costs:Record<CostKey,number|null>;privateMonthly:number|null;housingMonthly:number;housingBusiness:boolean;investments:number;expensedInvestment:number;depreciationMonthly:number;debt:number}
export interface Projection {months:number;nominalDays:number;workedDays:number;billable:number;totalHours:number;dayRevenue:number;weekRevenue:number;revenue:number;monthRevenue:number;operating:number|null;depreciation:number;preTax:number|null;tax:number|null;afterTax:number|null;cash:number|null;privateSpend:number|null;free:number|null;effectiveHour:number|null;effectiveDay:number|null;freePerHour:number|null;breakEven:number|null;breakEvenRate:number|null}
export interface ExpensePart {id:string;date:string;name:string;gross:number;kind:ExpenseKind;operating:number;vat:number;vatUnknown:number;unknown:number}
export interface ExpenseGroup {category:ProjectCostCategory;gross:number;count:number;external:number;internal:number;operating:number;unknown:number;vat:number;vatUnknown:number;asset:number;debt:number;private:number;tax:number;vatPaid:number;nonDeductible:number;parts:ExpensePart[]}
export interface ExpenseSummary {groups:Record<ProjectCostCategory,ExpenseGroup>;gross:number;external:number;internal:number;categorySum:number;delta:number;duplicates:number;invalid:number;allocationIssues:number;operatingKnown:number;operating:number|null;unknown:number;vatKnown:number;vatUnknown:number;asset:number;debt:number;privateOut:number;privateIn:number;privateNet:number;tax:number;vatPaid:number;nonDeductible:number;complete:boolean}
export interface InvoiceRecord {id:string;issued:boolean;date:string|null;gross:number|null;net:number|null;vat:number|null;open:number|null;paymentsComplete:boolean;payments:Array<{date:string|null;amount:number|null;vat:number|null}>}
export interface InvoiceSummary {gross:number|null;revenue:number|null;vatBilled:number|null;received:number|null;receivedVat:number|null;open:number|null;count:number;unknownDates:boolean;unknownPayments:boolean}
export const categories:ProjectCostCategory[];
export const costKeys:CostKey[];
export const defaultKinds:Record<ProjectCostCategory,ExpenseKind>;
export function money(n:number):number;
export function known(n:unknown):n is number;
export function sumKnown(xs:Array<number|null|undefined>):number|null;
export function ratio(n:number|null|undefined,d:number|null|undefined):number|null;
export function reserve(profit:number|null,rate:number):number|null;
export function validDate(s:unknown):s is string;
export function dayCounts(start:string,end:string,weekdays?:number[]):{days:number;available:number}|null;
export function monthFraction(start:string,end:string):number|null;
export function makeScenario(id:string,name:string):Scenario;
export function simulate(s:Scenario):Projection|null;
export function summarizeExpenses(rows:ProjectCostRow[],credits:ProjectCostRow[],rules?:Rules):ExpenseSummary;
export function optimize(summary:ExpenseSummary,reductions:Partial<Record<ProjectCostCategory,number|'all'>>):{saved:number;profitSaved:number|null;vatSaved:number|null;unresolved:number;materialWarning:boolean};
export function splitVat(gross:number,rate:0|9|21|'reverse'|'none',deductible?:number):{net:number;vat:number;deductible:number}|null;
export function summarizeInvoices(invoices:InvoiceRecord[],start:string,end:string):InvoiceSummary;

export interface DashboardDay {onsite:number|null;supplier:number|null;drive:number|null;manual:number;unsplit:number|null;total:number|null;overlap:boolean;gpsRows:number;manualRows:number}
export interface DashboardTime {days:Record<string,DashboardDay>;excluded:number}
export function dashboardTime(rows:Record<string,unknown>[]):DashboardTime;
