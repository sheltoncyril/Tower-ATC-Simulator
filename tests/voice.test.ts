import { describe, expect, it } from 'vitest';
import { encodeWav, whisperPrompt } from '../src/ui/wav';
import { transcribe } from '../src/ui/whisper';

describe('local Whisper voice input', () => {
  it('encodes 16-bit mono PCM WAV with a correct header', () => {
    const wav = encodeWav(new Float32Array([0, 1, -1, 0.5]), 16000);
    const v = new DataView(wav.buffer);
    const tag = (o: number) => String.fromCharCode(...wav.slice(o, o + 4));
    expect(tag(0)).toBe('RIFF');
    expect(tag(8)).toBe('WAVE');
    expect(v.getUint16(22, true)).toBe(1);
    expect(v.getUint32(24, true)).toBe(16000);
    expect(v.getUint32(40, true)).toBe(8);
    expect(v.getInt16(46, true)).toBe(32767);
    expect(v.getInt16(48, true)).toBe(-32768);
  });

  it('builds a prompt with callsigns, runways and phraseology', () => {
    const p = whisperPrompt(['Speedbird 241', 'Shamrock 12'], ['27R', '27L'], ['A', 'B']);
    expect(p).toContain('Speedbird 241');
    expect(p).toContain('Runways 27R, 27L');
    expect(p).toContain('cleared to land');
  });

  it('posts a whisper.cpp request and cleans up the transcript', async () => {
    let seen: FormData | null = null;
    const fake = (async (_url: string, init: RequestInit) => {
      seen = init.body as FormData;
      return new Response(JSON.stringify({ text: ' [BLANK_AUDIO] Speedbird 241, runway 27R, cleared to land. ' }), { status: 200 });
    }) as unknown as typeof fetch;
    const text = await transcribe('http://127.0.0.1:8080/inference', encodeWav(new Float32Array(10), 16000), 'prompt', 'whisper-1', fake);
    expect(text).toBe('Speedbird 241, runway 27R, cleared to land.');
    const form = seen as unknown as FormData;
    expect(form.get('response_format')).toBe('json');
    expect(form.get('prompt')).toBe('prompt');
    expect(form.get('model')).toBeNull();
  });

  it('adds the model field for OpenAI-compatible servers and reports HTTP errors', async () => {
    let seen: FormData | null = null;
    const ok = (async (_u: string, init: RequestInit) => {
      seen = init.body as FormData;
      return new Response('{"text":"hi"}');
    }) as unknown as typeof fetch;
    await transcribe('http://localhost:8000/v1/audio/transcriptions', new Uint8Array(44), '', 'Systran/faster-whisper-small', ok);
    expect((seen as unknown as FormData).get('model')).toBe('Systran/faster-whisper-small');
    const bad = (async () => new Response('nope', { status: 500 })) as unknown as typeof fetch;
    await expect(transcribe('http://x/inference', new Uint8Array(44), '', 'm', bad)).rejects.toThrow('HTTP 500');
  });
});
