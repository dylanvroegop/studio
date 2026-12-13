import { supabaseAdmin } from '@/lib/supabase-admin';
import { dashboardTime } from '@/lib/financial-dashboard.mjs';
import { summarizeTimeEntries } from '@/lib/time-entry-totals';
import { isReportTimeEntry } from '@/lib/kosten-report-period';
export async function readHourTotals(uid: string, startDate: string, today: string) {
    const rows: Record<string, unknown>[] = [];
    const dashboardRows: Record<string, unknown>[] = [];
    for (let offset = 0; ; offset += 1000) {
      const { data, error } = await supabaseAdmin.from('time_entries').select('*')
        .eq('user_id', uid).gte('work_date', startDate).lte('work_date', today).order('id').range(offset, offset + 999);
      if (error) throw error;
      dashboardRows.push(...(data || []));
      rows.push(...(data || []).filter((row) => isReportTimeEntry(row, today, startDate) || (row.source === 'manual' && Number(row.worked_hours) > 0)));
      if (!data || data.length < 1000) break;
    }
    const { data: adjustments, error: adjustmentError } = await supabaseAdmin.from('time_period_adjustments').select('start_date,end_date,minutes,worked_days').eq('user_id', uid).lte('start_date', today).gte('end_date', startDate);
    if (adjustmentError) throw adjustmentError;
    const months = [...new Set(rows.map((row) => String(row.work_date || '').slice(0, 7)))].filter(Boolean);
    return { ok: true, adjustments, dashboard: dashboardTime(dashboardRows), gpsDates: [...new Set(rows.filter((row) => isReportTimeEntry(row, today, startDate)).map((row) => String(row.work_date)))], dates: [...new Set(rows.map((row) => String(row.work_date || '')))].filter((date) => /^\d{4}-\d{2}-\d{2}$/.test(date)).sort(), all: summarizeTimeEntries(rows), months: Object.fromEntries(months.map((month) => [month, summarizeTimeEntries(rows.filter((row) => String(row.work_date).startsWith(month)))])) };
}
