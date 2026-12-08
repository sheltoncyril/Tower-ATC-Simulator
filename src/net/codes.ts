/**
 * Invite and reply codes: a WebRTC session description, deflated and base64url-encoded so it can
 * be pasted into any chat app. No signalling server is needed.
 */
export interface SignalBlob {
  v: 1;
  kind: 'offer' | 'answer';
  sdp: string;
}

const PREFIX = 'ATC1.';

export async function encodeSignal(blob: SignalBlob): Promise<string> {
  const bytes = new TextEncoder().encode(JSON.stringify(blob));
  const packed = await pipe(bytes, new CompressionStream('deflate-raw'));
  return PREFIX + toBase64Url(packed);
}

export async function decodeSignal(code: string): Promise<SignalBlob> {
  const trimmed = code.trim().replace(/\s+/g, '');
  if (!trimmed.startsWith(PREFIX)) throw new Error('That does not look like a Tower ATC code.');
  let json: string;
  try {
    const bytes = await pipe(fromBase64Url(trimmed.slice(PREFIX.length)), new DecompressionStream('deflate-raw'));
    json = new TextDecoder().decode(bytes);
  } catch {
    throw new Error('The code is incomplete or damaged. Copy the whole code and try again.');
  }
  const blob = JSON.parse(json) as SignalBlob;
  if (blob.v !== 1 || (blob.kind !== 'offer' && blob.kind !== 'answer') || typeof blob.sdp !== 'string') {
    throw new Error('Unsupported code version.');
  }
  return blob;
}

async function pipe(data: Uint8Array, stream: CompressionStream | DecompressionStream): Promise<Uint8Array> {
  const out = new Blob([data as BlobPart]).stream().pipeThrough(stream);
  return new Uint8Array(await new Response(out).arrayBuffer());
}

function toBase64Url(bytes: Uint8Array): string {
  let s = '';
  for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function fromBase64Url(s: string): Uint8Array {
  const b64 = s.replace(/-/g, '+').replace(/_/g, '/');
  const bin = atob(b64 + '='.repeat((4 - (b64.length % 4)) % 4));
  return Uint8Array.from(bin, (c) => c.charCodeAt(0));
}
