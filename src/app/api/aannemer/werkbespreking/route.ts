import { NextResponse } from 'next/server';
import { CONTRACTOR_BRIEFING_INSTRUCTIONS, contractorBriefingReportSchema } from '@/lib/contractor-briefing';
import { resolveUid, noStoreHeaders } from '@/lib/bank-api-auth';
import { ensureDemoTrialActiveByUid } from '@/lib/demo-trial-server';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 300;
const MAX_AUDIO = 3_500_000;
class SpeechServiceError extends Error {}
async function checkResponse(response: Response): Promise<void> {
  if (response.ok) return;
  const result = await response.json().catch(() => ({}));
  if (result.error?.type === 'insufficient_quota' || result.error?.code === 'credit_balance_exhausted') {
    throw new SpeechServiceError('Spraakverwerking heeft geen AI-tegoed meer. Vul het OpenAI API-tegoed aan en probeer opnieuw.');
  }
  if (response.status === 429) throw new SpeechServiceError('Spraakverwerking is tijdelijk bezet. Probeer straks opnieuw.');
  throw new Error('Spraakverwerking mislukt.');
}
export async function POST(request: Request) {
  const uid = await resolveUid(request).catch(() => null);
  if (!uid) return NextResponse.json({ error: 'Log opnieuw in.' }, { status: 401 });
  const blocked = await ensureDemoTrialActiveByUid(uid);
  if (blocked) return blocked;
  let transcript = '';
  try {
    const apiKey = process.env.OPENAI_API_KEY?.trim();
    if (!apiKey) return NextResponse.json({ error: 'AI is niet ingesteld. Voeg de taken handmatig toe.' }, { status: 503 });
    if (Number(request.headers.get('content-length')) > MAX_AUDIO + 100_000) return NextResponse.json({ error: 'Opname te groot. Gebruik kortere opnames of plak tekst.' }, { status: 413 });
    const form = await request.formData();
    transcript = String(form.get('text') || '').trim();
    if (transcript.length > 30000) return NextResponse.json({ error: 'Gebruik maximaal 30.000 tekens.' }, { status: 400 });
    const audio = form.get('audio');
    if (audio && typeof audio !== 'string') {
      if (!audio.size || audio.size > MAX_AUDIO || !/^(audio\/|video\/webm)/i.test(audio.type)) {
        return NextResponse.json({ error: 'Gebruik een ondersteund audiobestand van maximaal 3,5 MB.' }, { status: 400 });
      }
      const input = new FormData();
      input.append('file', audio, audio.name || 'werkbespreking.webm');
      const model = process.env.OPENAI_MEETING_TRANSCRIPTION_MODEL?.trim() || 'gpt-transcribe';
      input.append('model', model);
      input.append('response_format', model === 'gpt-4o-transcribe-diarize' ? 'diarized_json' : 'json');
      if (model === 'gpt-4o-transcribe-diarize') input.append('chunking_strategy', 'auto');
      const transcription = await fetch('https://api.openai.com/v1/audio/transcriptions', {
        method: 'POST', headers: { Authorization: 'Bearer ' + apiKey }, body: input, signal: AbortSignal.timeout(120000),
      });
      await checkResponse(transcription);
      const result = await transcription.json();
      transcript = [transcript, typeof result.text === 'string' ? result.text : ''].filter(Boolean).join('\n');
    }
    if (!transcript.trim() || transcript.length > 30000) return NextResponse.json({ error: 'Geen bruikbare tekst, of tekst te lang. Verdeel het gesprek in kortere fragmenten.' }, { status: 400 });
    const response = await fetch('https://api.openai.com/v1/responses', {
      method: 'POST', headers: { Authorization: 'Bearer ' + apiKey, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        model: process.env.OPENAI_MEETING_ANALYSIS_MODEL?.trim() || process.env.OPENAI_MODEL?.trim() || 'gpt-5.5',
        store: false, max_output_tokens: 3500,
        instructions: CONTRACTOR_BRIEFING_INSTRUCTIONS,
        input: transcript,
        text: { format: { type: 'json_schema', name: 'contractor_checklist', strict: true, schema: {
          type: 'object', additionalProperties: false, required: ['tasks', 'materials'],
          properties: { tasks: { type: 'array', items: { type: 'string' } }, materials: { type: 'array', items: { type: 'string' } } },
        } } },
      }), signal: AbortSignal.timeout(120000),
    });
    await checkResponse(response);
    const result = await response.json();
    if (result.status && result.status !== 'completed') throw new Error('Werklijst is onvolledig.');
    const output = result.output_text || (result.output || []).flatMap((item: { content?: { type: string; text?: string }[] }) => item.content || [])
      .filter((item: { type: string }) => item.type === 'output_text').map((item: { text?: string }) => item.text || '').join('');
    return NextResponse.json(contractorBriefingReportSchema.parse(JSON.parse(output)), { headers: noStoreHeaders() });
  } catch (error) {
    if (error instanceof SpeechServiceError) return NextResponse.json({ error: error.message }, { status: 503, headers: noStoreHeaders() });
    return NextResponse.json({ error: 'De AI-verwerking is mislukt. Probeer opnieuw of voeg de taken handmatig toe.', transcript }, { status: 502, headers: noStoreHeaders() });
  }
}
