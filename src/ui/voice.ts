/**
 * Speech input. The game only needs a transcript string: everything goes through the same
 * phraseology parser as typed commands. Today this uses the browser's Web Speech API where
 * available; a local Whisper model (e.g. whisper.cpp via WebAssembly, or a local server) can be
 * plugged in later by implementing `SpeechInput`.
 */
export interface SpeechInput {
  readonly name: string;
  available(): boolean;
  /** Start listening; calls back once with the final transcript (or an error). */
  listen(onText: (text: string) => void, onError: (msg: string) => void, onEnd: () => void): void;
  stop(): void;
}

type RecognitionCtor = new () => {
  lang: string;
  interimResults: boolean;
  maxAlternatives: number;
  onresult: ((e: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void) | null;
  onerror: ((e: { error: string }) => void) | null;
  onend: (() => void) | null;
  start(): void;
  stop(): void;
};

export class BrowserSpeechInput implements SpeechInput {
  readonly name = 'Browser speech recognition';
  private rec: InstanceType<RecognitionCtor> | null = null;

  private ctor(): RecognitionCtor | null {
    const w = window as unknown as { SpeechRecognition?: RecognitionCtor; webkitSpeechRecognition?: RecognitionCtor };
    return w.SpeechRecognition ?? w.webkitSpeechRecognition ?? null;
  }

  available(): boolean {
    return !!this.ctor();
  }

  listen(onText: (text: string) => void, onError: (msg: string) => void, onEnd: () => void): void {
    const C = this.ctor();
    if (!C) return onError('Speech recognition is not supported in this browser.');
    const rec = new C();
    rec.lang = 'en-US';
    rec.interimResults = false;
    rec.maxAlternatives = 1;
    rec.onresult = (e) => onText(e.results[0][0].transcript);
    rec.onerror = (e) => onError(`Speech recognition error: ${e.error}`);
    rec.onend = () => {
      this.rec = null;
      onEnd();
    };
    this.rec = rec;
    rec.start();
  }

  stop(): void {
    this.rec?.stop();
  }
}
