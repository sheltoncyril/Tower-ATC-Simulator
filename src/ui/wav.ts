/** Mono 16-bit PCM WAV, the input format whisper.cpp's server expects. */
export function encodeWav(samples: Float32Array, sampleRate: number): Uint8Array {
  const n = samples.length;
  const buf = new ArrayBuffer(44 + n * 2);
  const v = new DataView(buf);
  const str = (o: number, s: string) => {
    for (let i = 0; i < s.length; i++) v.setUint8(o + i, s.charCodeAt(i));
  };
  str(0, 'RIFF');
  v.setUint32(4, 36 + n * 2, true);
  str(8, 'WAVE');
  str(12, 'fmt ');
  v.setUint32(16, 16, true); // PCM chunk size
  v.setUint16(20, 1, true); // PCM
  v.setUint16(22, 1, true); // mono
  v.setUint32(24, sampleRate, true);
  v.setUint32(28, sampleRate * 2, true); // byte rate
  v.setUint16(32, 2, true); // block align
  v.setUint16(34, 16, true); // bits per sample
  str(36, 'data');
  v.setUint32(40, n * 2, true);
  for (let i = 0; i < n; i++) {
    const x = Math.max(-1, Math.min(1, samples[i]));
    v.setInt16(44 + i * 2, x < 0 ? x * 0x8000 : x * 0x7fff, true);
  }
  return new Uint8Array(buf);
}

/**
 * Whisper's "initial prompt" biases recognition towards the words it contains. Feeding it the
 * callsigns on frequency, the runways and standard phraseology makes ATC transcripts far more
 * accurate ("Speedbird two four one" rather than "speed bird to for one").
 */
export function whisperPrompt(callsigns: string[], runways: string[], taxiways: string[]): string {
  return [
    'Air traffic control tower transmissions.',
    callsigns.length ? `Callsigns: ${callsigns.join(', ')}.` : '',
    runways.length ? `Runways ${runways.join(', ')}.` : '',
    taxiways.length ? `Taxiways ${taxiways.join(', ')}.` : '',
    'Runway two seven, cleared to land. Line up and wait. Cleared for takeoff. Taxi via Bravo, hold short of runway two two. Cross runway. Hold position. Go around. Negative.',
  ]
    .filter(Boolean)
    .join(' ');
}
