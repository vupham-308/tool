// Same formula as the backend (AnswerSheetService) so the preview matches the real file.
export const MM = 72 / 25.4;
export const DEFAULTS = { gap: 9.5, margin: 15, inset: 8 };
export const LIMITS = {
  gap: { min: 6, max: 14, step: 0.5 },
  margin: { min: 5, max: 30, step: 1 },
  inset: { min: 0, max: 20, step: 1 },
};
// Sample page size: same as the original textbook (487.32 x 723.48 pt)
export const SAMPLE = { w: 487.32, h: 723.48 };

export function countLines(s, H) {
  const usable = H - 2 * s.margin * MM;
  return usable < 0 ? 0 : Math.floor(usable / (s.gap * MM) + 1e-6) + 1;
}

const css = (n) => getComputedStyle(document.documentElement).getPropertyValue(n).trim();

/** Draws the result page: image of the original page (or a placeholder sketch) + divider + ruled lines. */
export function drawPreview(cv, s, size, image) {
  if (!cv) return;
  const ctx = cv.getContext('2d');
  const W = size.w, H = size.h;
  const k = image ? image.width / W : Math.min(900 / (W * 1.5), 620 / H);
  cv.width = Math.round(W * 1.5 * k);
  cv.height = Math.round(H * k);

  ctx.fillStyle = css('--pv-page');
  ctx.fillRect(0, 0, cv.width, cv.height);
  if (image) ctx.drawImage(image, 0, 0);
  else drawFakeContent(ctx, W, k);
  drawRules(ctx, s, W, H, k);
}

function drawFakeContent(ctx, W, k) {
  ctx.fillStyle = css('--pv-text');
  const lm = 50 * k;
  let y = 60 * k;
  ctx.fillRect(lm, y, 60 * k, 12 * k);
  y += 34 * k;
  const rows = [0.8, 0.5, 0.55, 0.5, 0.6, 0, 0.85, 0.75, 0.55, 0.5, 0.6, 0.55, 0, 0.7, 0.5, 0.6, 0.55, 0.65, 0.6, 0, 0.6, 0.5];
  for (const r of rows) {
    if (r) ctx.fillRect(lm + (r < 0.7 ? 24 * k : 0), y, (W - 120) * r * k, 6 * k);
    y += 18 * k;
  }
  ctx.strokeStyle = css('--pv-text');
  ctx.lineWidth = 1;
  const bw = (W - 100) / 6;
  for (let i = 0; i < 6; i++) ctx.strokeRect(lm + i * bw * k, y + 6 * k, bw * k, 80 * k);
}

function drawRules(ctx, s, W, H, k) {
  ctx.strokeStyle = css('--pv-div');
  ctx.lineWidth = Math.max(1, 0.6 * k);
  ctx.beginPath();
  ctx.moveTo(W * k + 0.5, 0);
  ctx.lineTo(W * k + 0.5, H * k);
  ctx.stroke();

  const x0 = (W + s.inset * MM) * k;
  const x1 = (W * 1.5 - s.margin * MM) * k;
  if (x1 <= x0) return;
  ctx.strokeStyle = css('--pv-line');
  ctx.lineWidth = Math.max(1, 0.5 * k);
  ctx.beginPath();
  for (let y = s.margin * MM; y <= H - s.margin * MM + 0.01; y += s.gap * MM) {
    const yy = Math.round(y * k) + 0.5;
    ctx.moveTo(x0, yy);
    ctx.lineTo(x1, yy);
  }
  ctx.stroke();
}
