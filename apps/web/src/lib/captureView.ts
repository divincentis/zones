/**
 * The 3D viewport's dimension labels are DOM elements (drei's `Html`)
 * layered over the WebGL canvas via CSS, not pixels drawn into the canvas
 * itself — only the tick-mark lines are real WebGL geometry. So a raw
 * `canvas.toDataURL()` silently drops every dimension's text. Read the
 * labels currently on screen back out of the DOM and paint them onto the
 * flattened canvas at their projected position, matching their live styles
 * so this stays in sync with any future style change to the labels.
 */
function drawDimensionLabels(ctx: CanvasRenderingContext2D, canvas: HTMLCanvasElement): void {
  const canvasRect = canvas.getBoundingClientRect();
  if (canvasRect.width === 0 || canvasRect.height === 0) return;
  const scaleX = canvas.width / canvasRect.width;
  const scaleY = canvas.height / canvasRect.height;

  const labels = document.querySelectorAll<HTMLElement>('[data-pdf-dim-label]');
  labels.forEach((el) => {
    const r = el.getBoundingClientRect();
    // Zero-size labels are hidden/not currently laid out — nothing to draw.
    if (r.width === 0 || r.height === 0) return;

    const style = getComputedStyle(el);
    const x = (r.left - canvasRect.left) * scaleX;
    const y = (r.top - canvasRect.top) * scaleY;
    const w = r.width * scaleX;
    const h = r.height * scaleY;
    const radius = Math.min(3 * scaleX, w / 2, h / 2);

    ctx.save();
    ctx.beginPath();
    ctx.moveTo(x + radius, y);
    ctx.arcTo(x + w, y, x + w, y + h, radius);
    ctx.arcTo(x + w, y + h, x, y + h, radius);
    ctx.arcTo(x, y + h, x, y, radius);
    ctx.arcTo(x, y, x + w, y, radius);
    ctx.closePath();
    ctx.fillStyle = style.backgroundColor || 'rgba(12,12,16,0.92)';
    ctx.fill();
    ctx.clip();

    const borderWidth = (parseFloat(style.borderLeftWidth) || 3) * scaleX;
    ctx.fillStyle = style.borderLeftColor || '#333333';
    ctx.fillRect(x, y, borderWidth, h);

    const fontSize = (parseFloat(style.fontSize) || 12) * scaleY;
    ctx.fillStyle = style.color || '#ffffff';
    ctx.font = `600 ${fontSize}px system-ui, sans-serif`;
    ctx.textBaseline = 'middle';
    ctx.textAlign = 'left';
    const paddingLeft = (parseFloat(style.paddingLeft) || 7) * scaleX;
    ctx.fillText(el.textContent ?? '', x + borderWidth + paddingLeft, y + h / 2 + 1);
    ctx.restore();
  });
}

/** The 3D viewport as the user framed it, flattened to an image a PDF can hold. */
export interface CapturedView {
  dataUrl: string;
  /** Height over width. */
  aspect: number;
}

export function captureView(canvas: HTMLCanvasElement): CapturedView {
  // The 3D viewport's WebGL canvas has a transparent background; JPEG has no
  // alpha channel, so encoding it directly turns the transparent areas black.
  // Flatten onto a white backing canvas first so the PDF page reads as white.
  const flattened = document.createElement('canvas');
  flattened.width = canvas.width;
  flattened.height = canvas.height;
  const ctx = flattened.getContext('2d')!;
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, flattened.width, flattened.height);
  ctx.drawImage(canvas, 0, 0);
  drawDimensionLabels(ctx, canvas);
  return { dataUrl: flattened.toDataURL('image/jpeg', 0.85), aspect: canvas.height / canvas.width };
}
