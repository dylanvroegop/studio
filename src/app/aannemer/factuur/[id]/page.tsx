'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { doc, onSnapshot, runTransaction, serverTimestamp } from 'firebase/firestore';
import { jsPDF } from 'jspdf';
import { AppNavigation } from '@/components/AppNavigation';
import { DashboardHeader } from '@/components/DashboardHeader';
import { useFirestore, useUser } from '@/firebase';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { InvoiceStatusBadge } from '@/components/invoice/InvoiceStatusBadge';
import { Download, ArrowLeft } from 'lucide-react';
import { dayKm, materialLineTotal, type ContractorInvoice } from '@/lib/contractor';
import { contractorLocationHours } from '@/lib/contractor-location-hours';
import type { Invoice } from '@/lib/types';

type Row = { id: string; invoiceNumberLabel: string; status: Invoice['status']; contractorInvoice: ContractorInvoice; paymentSummary?: { openAmount?: number; paidAmount?: number } };
const euro = (n: number) => new Intl.NumberFormat('nl-NL', { style: 'currency', currency: 'EUR' }).format(n);
const fmt = (n: number) => new Intl.NumberFormat('nl-NL', { maximumFractionDigits: 2 }).format(n);
const date = (d: string) => d.split('-').reverse().join('-');
const qty = (n: number) => new Intl.NumberFormat('nl-NL', { maximumFractionDigits: 3 }).format(n);
const materialRows = (invoice: ContractorInvoice) => invoice.days.flatMap(day => (day.materials || []).map(row => ({ ...row, date: day.date, projectName: invoice.materialProjectNames?.[row.projectId] || '' })));

function exportPDF(row: Row) {
  const i = row.contractorInvoice;
  const pdf = new jsPDF();
  const x = 20, right = 190;
  pdf.setFont('helvetica', 'bold'); pdf.setFontSize(22); pdf.text('FACTUUR', x, 24);
  pdf.setFontSize(12); pdf.text(row.invoiceNumberLabel, right, 24, { align: 'right' });
  pdf.setFont('helvetica', 'normal'); pdf.setFontSize(10);
  pdf.text('Factuurdatum: ' + date(i.issueDate), right, 32, { align: 'right' });
  pdf.text('Vervaldatum: ' + date(i.dueDate), right, 38, { align: 'right' });
  const blocks = [
    { x, label: 'Van', lines: [i.issuer.name, i.issuer.address, i.issuer.postcode + ' ' + i.issuer.city,
      'KvK: ' + i.issuer.kvk, 'Btw-id: ' + i.issuer.vatNumber, i.issuer.email] },
    { x: 110, label: 'Aan', lines: [i.profile.name, i.profile.address, i.profile.postcode + ' ' + i.profile.city,
      i.profile.kvk ? 'KvK: ' + i.profile.kvk : '', i.profile.vatNumber ? 'Btw-id: ' + i.profile.vatNumber : '', i.profile.email] },
  ];
  let blockEnd = 52;
  for (const b of blocks) {
    let y = 52;
    pdf.setFont('helvetica', 'bold'); pdf.text(b.label, b.x, y); y += 6;
    pdf.setFont('helvetica', 'normal');
    for (const line of b.lines.filter(Boolean)) {
      const wrap = pdf.splitTextToSize(line, 79) as string[];
      pdf.text(wrap, b.x, y); y += wrap.length * 5;
    }
    blockEnd = Math.max(blockEnd, y);
  }
  let y = blockEnd + 12;
  const ensure = (height: number) => { if (y + height > 275) { pdf.addPage(); y = 22; } };
  ensure(75);
  pdf.setFont('helvetica', 'bold'); pdf.setFontSize(12);
  pdf.text('Timmerwerk ' + date(i.week) + ' t/m ' + date(i.end), x, y); y += 10;
  pdf.setFontSize(10); pdf.setFillColor(237, 241, 245); pdf.rect(x, y - 5, 170, 8, 'F');
  pdf.text('Omschrijving', x + 2, y); pdf.text('Aantal', 115, y, { align: 'right' });
  pdf.text('Tarief', 150, y, { align: 'right' }); pdf.text('Bedrag', right - 2, y, { align: 'right' }); y += 11;
  pdf.setFont('helvetica', 'normal');
  for (const line of [
    { label: 'Timmerwerk / arbeidsuren', count: fmt(i.hours) + ' uur', rate: i.profile.rate, total: i.labor },
    { label: 'Kilometervergoeding', count: fmt(i.km) + ' km', rate: i.profile.kmRate, total: i.travel },
  ]) {
    pdf.text(line.label, x + 2, y); pdf.text(line.count, 115, y, { align: 'right' });
    pdf.text(euro(line.rate), 150, y, { align: 'right' }); pdf.text(euro(line.total), right - 2, y, { align: 'right' }); y += 8;
  }
  for (const row of materialRows(i)) {
    const labels = pdf.splitTextToSize(row.name, 64) as string[];
    const description = row.description ? pdf.splitTextToSize('Gebruik: ' + row.description, 64) as string[] : [];
    const detail = pdf.splitTextToSize([date(row.date), row.projectName, row.charge ? '' : 'Niet doorberekend'].filter(Boolean).join(' · '), 64) as string[];
    const count = pdf.splitTextToSize(row.quantity === null ? 'Onbekend' : qty(row.quantity) + ' ' + row.unit, 26) as string[];
    const height = Math.max(labels.length + description.length + detail.length, count.length) * 4.5 + 6;
    ensure(height);
    pdf.setFont('helvetica', 'bold'); pdf.text(labels, x + 2, y);
    pdf.setFont('helvetica', 'normal');
    if (description.length) pdf.text(description, x + 2, y + labels.length * 4.5);
    pdf.text(detail, x + 2, y + (labels.length + description.length) * 4.5);
    pdf.text(count, 115, y, { align: 'right' });
    pdf.text(row.charge && row.priceExcl !== null ? euro(row.priceExcl) : '-', 150, y, { align: 'right' });
    pdf.text(row.charge ? euro(materialLineTotal(row)) : '-', right - 2, y, { align: 'right' });
    y += height;
  }
  ensure(38);
  pdf.line(x, y - 3, right, y - 3); y += 6;
  for (const line of [{ label: 'Subtotaal excl. btw', total: i.subtotal }, { label: i.profile.vatMode === 'reverse' ? 'Btw verlegd' : 'Btw 21%', total: i.vat }, { label: 'Te betalen', total: i.total }]) {
    if (line.label === 'Te betalen') pdf.setFont('helvetica', 'bold');
    pdf.text(line.label, 130, y, { align: 'right' }); pdf.text(euro(line.total), right, y, { align: 'right' }); y += 8;
  }
  y += 5; ensure(28); pdf.setFont('helvetica', 'normal');
  if (i.profile.vatMode === 'reverse') { pdf.text('Btw verlegd naar de afnemer.', x, y); y += 7; }
  pdf.text('IBAN: ' + i.issuer.iban, x, y); y += 6;
  const paymentText = pdf.splitTextToSize('Vermeld bij betaling factuurnummer ' + row.invoiceNumberLabel + '.', 170) as string[];
  pdf.text(paymentText, x, y);
  pdf.addPage(); y = 24;
  pdf.setFont('helvetica', 'bold'); pdf.setFontSize(15);
  pdf.text('Uren per locatie', x, y); y += 8;
  pdf.setFont('helvetica', 'normal'); pdf.setFontSize(10);
  pdf.text('Factuur ' + row.invoiceNumberLabel, x, y); y += 12;
  for (const day of i.days) {
    ensure(24);
    pdf.setFont('helvetica', 'bold');
    pdf.text(date(day.date) + ' | ' + day.start + ' - ' + day.end, x, y);
    pdf.text(fmt(day.hours) + ' uur | ' + fmt(dayKm(day)) + ' km', right, y, { align: 'right' }); y += 7;
    pdf.setFont('helvetica', 'normal');
    for (const location of contractorLocationHours(day, i.projectDetails)) {
      const lines = pdf.splitTextToSize(location.address + ' (' + location.name + ')', 130) as string[];
      const height = lines.length * 5 + 3;
      ensure(height);
      pdf.text(lines, x, y);
      pdf.text(location.hours === null ? 'Niet verdeeld' : fmt(location.hours) + ' uur', right, y, { align: 'right' });
      y += height;
    }
    y += 5;
  }
  ensure(35);
  pdf.setFont('helvetica', 'bold');
  pdf.text('Totaal: ' + fmt(i.hours) + ' uur | ' + fmt(i.km) + ' km', x, y); y += 10;
  pdf.setFont('helvetica', 'normal');
  for (const text of ['Uren per locatie zijn inclusief toegerekende zakelijke tussenritten.',
    'Kilometervergoeding: heen- en terugrit van/naar ' + i.issuer.city + ', plus tussenritten. Tarief: ' + euro(i.profile.kmRate) + ' per km.']) {
    const lines = pdf.splitTextToSize(text, 170) as string[];
    ensure(lines.length * 5 + 4); pdf.text(lines, x, y); y += lines.length * 5 + 4;
  }
  pdf.save('Factuur-' + row.invoiceNumberLabel.replace(/[^a-zA-Z0-9_-]/g, '-') + '.pdf');
}

export default function AannemerFactuurPage({ params }: { params: { id: string } }) {
  const { user, isUserLoading } = useUser();
  const firestore = useFirestore();
  const router = useRouter();
  const [row, setRow] = useState<Row | null>(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  useEffect(() => { if (!isUserLoading && !user) router.replace('/login'); }, [user, isUserLoading, router]);
  useEffect(() => {
    if (!user || !firestore) return;
    setLoading(true); setRow(null); setError('');
    if (!/^contractor_[a-f0-9]{64}$/.test(params.id)) { setError('Ongeldige factuur.'); setLoading(false); return; }
    return onSnapshot(doc(firestore, 'invoices', params.id), snap => {
      const d = snap.data();
      if (!d || d.userId !== user.uid || !d.contractorInvoice) { setError('Factuur niet gevonden.'); setRow(null); }
      else { setRow({ id: snap.id, invoiceNumberLabel: d.invoiceNumberLabel, status: d.status, contractorInvoice: d.contractorInvoice, paymentSummary: d.paymentSummary }); setError(''); }
      setLoading(false);
    }, () => { setError('Factuur kon niet worden geladen.'); setLoading(false); });
  }, [user, firestore, params.id]);
  async function markSent() {
    if (!user || !firestore || !row || row.status !== 'concept' || busy) return;
    if (!window.confirm('Markeer de factuur als verzonden nadat je deze zelf hebt verstuurd. Doorgaan?')) return;
    setBusy(true); setError('');
    try {
      await runTransaction(firestore, async tx => {
        const ref = doc(firestore, 'invoices', row.id);
        const snap = await tx.get(ref);
        if (!snap.exists() || snap.data()?.userId !== user.uid || !snap.data()?.contractorInvoice || snap.data()?.status !== 'concept') throw new Error('De factuurstatus is gewijzigd.');
        tx.update(ref, { status: 'verzonden', updatedAt: serverTimestamp() });
      });
    } catch (e) { setError(e instanceof Error ? e.message : 'Bijwerken mislukt.'); }
    finally { setBusy(false); }
  }
  const i = row?.contractorInvoice;
  return <div className="app-shell min-h-screen bg-background">
    <AppNavigation /><DashboardHeader user={user} title="Weekfactuur" />
    <main className="mx-auto max-w-3xl space-y-4 p-4 pb-12">
      <Button variant="ghost" asChild><Link href="/aannemer"><ArrowLeft className="mr-2 h-4 w-4" />Aannemer</Link></Button>
      {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
      {loading ? <p>Laden…</p> : row && i ? <Card><CardContent className="space-y-5 p-5">
        <div className="flex items-center justify-between gap-3"><div><h1 className="text-xl font-semibold">Factuur {row.invoiceNumberLabel}</h1><p className="text-sm text-muted-foreground">{date(i.week)} – {date(i.end)}</p></div><InvoiceStatusBadge status={row.status} /></div>
        <p className="font-medium">{i.profile.name}</p>
        <div className="space-y-3 text-sm">
          <div className="flex justify-between gap-3"><span>{fmt(i.hours)} uur × {euro(i.profile.rate)}</span><strong>{euro(i.labor)}</strong></div>
          <div className="flex justify-between gap-3"><span>{fmt(i.km)} km × {euro(i.profile.kmRate)}</span><strong>{euro(i.travel)}</strong></div>
          {materialRows(i).length > 0 && <div className="space-y-2 border-t pt-2">
            <div className="flex justify-between gap-3 font-medium"><span>Materialen</span><span>{euro(i.materials ?? 0)}</span></div>
            {materialRows(i).map(row => <div key={row.date + ':' + row.id} className="rounded-md border p-2">
              <div className="flex justify-between gap-2"><strong className="min-w-0 break-words">{row.name}</strong><span className="shrink-0">{row.charge ? euro(materialLineTotal(row)) : 'Niet doorberekend'}</span></div>
              {row.description && <p className="whitespace-pre-wrap break-words text-muted-foreground">Gebruik: {row.description}</p>}
              <p className="text-xs text-muted-foreground">{date(row.date)}{row.projectName ? ' · ' + row.projectName : ''} · {row.quantity === null ? 'Aantal onbekend' : qty(row.quantity) + ' ' + row.unit}{row.charge && row.priceExcl !== null ? ' × ' + euro(row.priceExcl) : ''}</p>
            </div>)}
          </div>}
          <div className="flex justify-between gap-3 border-t pt-2"><span>Subtotaal</span><span>{euro(i.subtotal)}</span></div>
          <div className="flex justify-between gap-3"><span>{i.profile.vatMode === 'reverse' ? 'Btw verlegd' : '21% btw'}</span><span>{euro(i.vat)}</span></div>
          <div className="flex justify-between gap-3 text-xl font-semibold"><span>Totaal</span><span>{euro(i.total)}</span></div>
          <div className="flex justify-between text-muted-foreground"><span>Openstaand</span><span>{euro(row.paymentSummary?.openAmount ?? i.total)}</span></div>
        </div>
        <div className="rounded-md border p-3 text-sm">
          <p>Factuurdatum: {date(i.issueDate)}</p><p>Vervaldatum: {date(i.dueDate)}</p>
        </div>
        <section className="space-y-3 text-sm" aria-label="Uren per locatie">
          <h2 className="font-semibold">Uren per locatie</h2>
          {i.days.map(day => <div key={day.date} className="rounded-md border p-3">
            <div className="mb-2 flex flex-wrap justify-between gap-2 font-medium"><span>{date(day.date)} · {day.start}–{day.end}</span><span>{fmt(day.hours)} uur · {fmt(dayKm(day))} km</span></div>
            {contractorLocationHours(day, i.projectDetails).map(location => <div key={location.projectId} className="flex justify-between gap-3 border-t py-2">
              <span className="min-w-0 break-words">{location.address}<span className="block text-xs text-muted-foreground">{location.name}</span></span>
              <span className="shrink-0 tabular-nums">{location.hours === null ? 'Niet verdeeld' : fmt(location.hours) + ' uur'}</span>
            </div>)}
          </div>)}
          <p className="text-xs text-muted-foreground">Inclusief toegerekende zakelijke tussenritten.</p>
        </section>
        <Button className="w-full" onClick={() => { try { exportPDF(row); } catch { setError('PDF genereren mislukt.'); } }}><Download className="mr-2 h-4 w-4" />Download PDF</Button>
        {row.status === 'concept' && <Button className="w-full" variant="outline" disabled={busy} onClick={markSent}>Markeer als verzonden</Button>}
        <Button variant="ghost" className="w-full" asChild><Link href="/facturen">Naar alle facturen</Link></Button>
      </CardContent></Card> : null}
    </main>
  </div>;
}
