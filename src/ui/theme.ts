/**
 * Display styles. "modern" is the default tower-equipment look; "pixel" is an
 * optional 8-bit style built on the same tokens (src/styles/pixel.css): pixel
 * fonts, square hard-shadowed controls and a map drawn at low resolution and
 * scaled up without smoothing, so aircraft and runways become chunky sprites.
 */
export type DisplayStyle = 'modern' | 'pixel';

export const DISPLAY_STYLES: Record<DisplayStyle, string> = { modern: 'Modern', pixel: '8-bit' };

export const isDisplayStyle = (v: unknown): v is DisplayStyle => v === 'modern' || v === 'pixel';

const PIXEL_FONTS = 'https://fonts.googleapis.com/css2?family=Pixelify+Sans:wght@400;600;700&family=VT323&display=swap';

/** Canvas backing pixels per CSS pixel: the 8-bit style renders at half resolution. */
export function canvasRatio(style: DisplayStyle, devicePixelRatio: number): number {
  return style === 'pixel' ? 0.5 : devicePixelRatio || 1;
}

export function applyDisplayStyle(style: DisplayStyle, doc: Document = document): void {
  doc.documentElement.dataset.style = style;
  if (style === 'pixel' && !doc.getElementById('pixel-fonts')) {
    // Loaded only when chosen; without a network the style falls back to monospace.
    const link = doc.createElement('link');
    link.id = 'pixel-fonts';
    link.rel = 'stylesheet';
    link.href = PIXEL_FONTS;
    doc.head.appendChild(link);
  }
}
