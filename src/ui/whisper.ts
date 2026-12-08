import type { SpeechInput } from './voice';
import { encodeWav } from './wav';

/**
 * Speech input through a Whisper server running on the player's own machine, e.g. whisper.cpp
 * (`whisper-server -m ggml-base.en.bin --port 8080`, endpoint /inference) or any OpenAI-compatible
 * transcription server (/v1/audio/transcriptions). Audio never leaves the computer.
 *
 * Push to talk: listen() starts recording, stop() ends it and sends the clip.
 */
export class WhisperServerSpeechInput implements SpeechInput {
  readonly name = 'Local Whisper server';
  private rec: MediaRecorder | null = null;
  private stream: MediaStream | null = null;

  constructor(
    private readonly url: string,
    private readonly prompt: () => string = () => '',
    private readonly model = 'whisper-1',
  ) {}

  available(): boolean {
    return typeof MediaRecorder !== 'undefined' && !!navigator.mediaDevices?.getUserMedia && !!this.url;
  }

  listen(onText: (text: string) => void, onError: (msg: string) => void, onEnd: () => void): void {
    void (async () => {
      try {
        this.stream = await navigator.mediaDevices.getUserMedia({ audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true } });
      } catch {
        onError('Microphone permission was denied.');
        onEnd();
        return;
      }
      const chunks: Blob[] = [];
      const rec = new MediaRecorder(this.stream);
      this.rec = rec;
      rec.ondataavailable = (e) => chunks.push(e.data);
      rec.onstop = async () => {
        this.stream?.getTracks().forEach((t) => t.stop());
        this.stream = null;
        this.rec = null;
        try {
          const wav = await toWav16k(new Blob(chunks, { type: rec.mimeType }));
          const text = await transcribe(this.url, wav, this.prompt(), this.model);
          if (text.trim()) onText(text.trim());
          else onError('Whisper heard nothing. Hold the mic a little longer and speak clearly.');
        } catch (err) {
          onError(`Whisper server: ${(err as Error).message}`);
        } finally {
          onEnd();
        }
      };
      rec.start();
    })();
  }

  stop(): void {
    if (this.rec?.state === 'recording') this.rec.stop();
  }
}

/** POST a WAV clip to a whisper.cpp or OpenAI-compatible endpoint and return the transcript. */
export async function transcribe(url: string, wav: Uint8Array, prompt: string, model = 'whisper-1', fetchFn: typeof fetch = fetch): Promise<string> {
  const form = new FormData();
  form.append('file', new Blob([wav as BlobPart], { type: 'audio/wav' }), 'speech.wav');
  form.append('response_format', 'json');
  form.append('temperature', '0');
  form.append('language', 'en');
  if (prompt) form.append('prompt', prompt);
  if (/\/v1\/audio\/transcriptions/.test(url)) form.append('model', model);
  const res = await fetchFn(url, { method: 'POST', body: form });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const data = (await res.json()) as { text?: string };
  return (data.text ?? '').replace(/\[[^\]]*\]/g, '').trim();
}

async function toWav16k(blob: Blob): Promise<Uint8Array> {
  const ctx = new AudioContext();
  try {
    const audio = await ctx.decodeAudioData(await blob.arrayBuffer());
    const rate = 16000;
    const off = new OfflineAudioContext(1, Math.max(1, Math.ceil(audio.duration * rate)), rate);
    const src = off.createBufferSource();
    src.buffer = audio;
    src.connect(off.destination);
    src.start();
    const out = await off.startRendering();
    return encodeWav(out.getChannelData(0), rate);
  } finally {
    void ctx.close();
  }
}
