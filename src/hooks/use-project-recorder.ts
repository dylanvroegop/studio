'use client';

import { useEffect, useRef, useState } from 'react';

export interface ProjectRecordingState {
  projectId: string;
  phase: 'idle' | 'starting' | 'recording' | 'processing' | 'retry';
}
const IDLE: ProjectRecordingState = { projectId: '', phase: 'idle' };
const MAX_AUDIO = 3_500_000;

export function useProjectRecorder(
  onAudio: (projectId: string, audio: File, signal: AbortSignal) => Promise<void>,
  onError: (message: string) => void,
): { state: ProjectRecordingState; active: boolean; toggle: (projectId: string) => Promise<void> } {
  const [state, setState] = useState<ProjectRecordingState>(IDLE);
  const current = useRef(IDLE);
  const callbacks = useRef({ onAudio, onError });
  callbacks.current = { onAudio, onError };
  const recorder = useRef<MediaRecorder | null>(null);
  const stream = useRef<MediaStream | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const pending = useRef<{ projectId: string; audio: File } | null>(null);
  const abort = useRef<AbortController | null>(null);
  const mounted = useRef(true);

  function update(next: ProjectRecordingState): void {
    current.current = next;
    if (mounted.current) setState(next);
  }
  function release(): void {
    if (timer.current) clearTimeout(timer.current);
    timer.current = null;
    stream.current?.getTracks().forEach(track => track.stop());
    stream.current = null;
  }
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      abort.current?.abort();
      const rec = recorder.current;
      if (rec) {
        rec.onstop = null; rec.onerror = null; rec.ondataavailable = null;
        if (rec.state !== 'inactive') rec.stop();
      }
      release();
    };
  }, []);

  async function process(projectId: string, audio: File): Promise<void> {
    pending.current = { projectId, audio };
    update({ projectId, phase: 'processing' });
    const controller = new AbortController();
    abort.current = controller;
    try {
      await callbacks.current.onAudio(projectId, audio, controller.signal);
      if (!mounted.current) return;
      pending.current = null;
      update(IDLE);
    } catch (error) {
      if (!mounted.current) return;
      update({ projectId, phase: 'retry' });
      callbacks.current.onError((error instanceof Error ? error.message : 'Verwerken mislukt.') + ' Tik op de ronde pijl om dezelfde opname opnieuw te proberen.');
    }
  }

  async function toggle(projectId: string): Promise<void> {
    const phase = current.current.phase;
    if (phase === 'recording' && current.current.projectId === projectId) {
      if (recorder.current?.state === 'recording') recorder.current.stop();
      return;
    }
    if (phase === 'retry' && pending.current) {
      if (pending.current.projectId === projectId) {
        callbacks.current.onError('');
        await process(projectId, pending.current.audio);
      }
      return;
    }
    if (phase !== 'idle') return;
    callbacks.current.onError('');
    if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === 'undefined') {
      callbacks.current.onError('Opnemen wordt niet ondersteund op dit apparaat.'); return;
    }
    update({ projectId, phase: 'starting' });
    try {
      const media = await navigator.mediaDevices.getUserMedia({ audio: true });
      if (!mounted.current) { media.getTracks().forEach(track => track.stop()); return; }
      stream.current = media;
      const mimeType = ['audio/webm;codecs=opus', 'audio/mp4', 'audio/webm'].find(type => MediaRecorder.isTypeSupported(type));
      const rec = new MediaRecorder(media, { ...(mimeType ? { mimeType } : {}), audioBitsPerSecond: 24000 });
      recorder.current = rec;
      const chunks: Blob[] = [];
      let size = 0;
      let failed = false;
      rec.ondataavailable = event => {
        if (!event.data.size) return;
        chunks.push(event.data); size += event.data.size;
        if (size >= MAX_AUDIO - 200000 && rec.state === 'recording') rec.stop();
      };
      rec.onerror = () => {
        failed = true;
        if (rec.state !== 'inactive') rec.stop();
        release(); recorder.current = null; update(IDLE);
        callbacks.current.onError('Opname onderbroken. Probeer opnieuw.');
      };
      rec.onstop = () => {
        if (failed) return;
        release(); recorder.current = null;
        if (!mounted.current) return;
        const type = rec.mimeType || chunks[0]?.type || 'audio/webm';
        const file = new File(chunks, 'project.' + (type.includes('mp4') ? 'm4a' : 'webm'), { type });
        if (!file.size || file.size > MAX_AUDIO) {
          update(IDLE); callbacks.current.onError('Opname leeg of te groot. Probeer een kortere opname.'); return;
        }
        void process(projectId, file);
      };
      rec.start(1000);
      update({ projectId, phase: 'recording' });
      timer.current = setTimeout(() => { if (rec.state === 'recording') rec.stop(); }, 12 * 60_000);
    } catch {
      release(); recorder.current = null; update(IDLE);
      if (mounted.current) callbacks.current.onError('Microfoon niet beschikbaar. Controleer de microfoontoestemming.');
    }
  }

  return { state, active: ['starting', 'recording', 'processing'].includes(state.phase), toggle };
}
