// Preserve original page content and insert answer space only where needed.
const FAMILY = '"Noto Sans JP", "Yu Gothic UI", Meiryo, Arial, sans-serif';
const font = (ctx, size) => { ctx.font = `${size}px ${FAMILY}`; };
const singleLine = (text) => String(text).replace(/\r\n|[\n\r]/g, ' ／ ');
const addsLine = (entry) => entry.mode !== 'overlay' && !entry.choice && !(entry.choiceAreas && !entry.text);
const valueFor = (entry) => entry.text ? `${entry.prefix || ''}${singleLine(entry.text)}`.trim() : '';
const insetFor = (entry, width) => entry.align === 'center' ? 2 : Math.min(8, width * .08);
const answerFontSize = (width) => Math.round(width * .019);

function answerLines(value, available, measure) {
  if (!measure || measure(value) <= available) return [value];
  const lines = [];
  let line = '';
  for (const character of value) {
    if (line && measure(line + character) > available) {
      lines.push(line.trimEnd());
      line = '';
    }
    if (line || character.trim()) line += character;
  }
  if (line) lines.push(line.trimEnd());
  return lines;
}

export function bookPageGeometry(width, height, entries, measure) {
  const margin = Math.round(width * .025);
  const lineHeight = Math.round(width * .031);
  const fontSize = answerFontSize(width);
  const compactSize = Math.round(width * .0165);
  const overflows = new Map();
  const fitted = [];
  for (const entry of entries) {
    const slotWidth = entry.width * width;
    const available = slotWidth - insetFor(entry, slotWidth) * 2;
    const value = valueFor(entry);
    if (measure && entry.mode === 'overlay' && !entry.choice && value && measure(value, fontSize) > available) {
      if (measure(value, compactSize) <= available) {
        fitted.push({ ...entry, fontSize: compactSize });
        continue;
      }
      const key = `${entry.course || 'honsatsu'}:${entry.section}:${entry.item}`;
      const y = entry.fallbackY ?? entry.y;
      const group = overflows.get(key) ?? { y, answers: [] };
      group.y = Math.max(group.y, y);
      group.answers.push(entry.fallbackLabel ? `${entry.fallbackLabel} ${value}` : value);
      overflows.set(key, group);
    } else fitted.push(entry);
  }
  for (const group of overflows.values()) {
    fitted.push({ y: group.y, x: .19, width: .73, text: group.answers.join(' ／ ') });
  }
  const sorted = fitted.map((entry, order) => {
    const end = entry.choice ? Math.min(1, entry.choice[1] + entry.choice[3] + .002) : entry.y;
    const slotWidth = entry.width * width;
    const available = slotWidth - insetFor(entry, slotWidth) * 2;
    const lines = addsLine(entry) ? answerLines(valueFor(entry), available, measure && ((value) => measure(value, fontSize))) : [];
    return { ...entry, order, cut: Math.round(end * height), lines };
  })
    .sort((a, b) => a.cut - b.cut || a.order - b.order);
  if (sorted.some((e) => !Number.isFinite(e.cut) || !Number.isFinite(e.x) || !Number.isFinite(e.width) || e.cut < 0 || e.cut > height || e.x < 0 || e.width <= 0 || e.x + e.width > 1.001))
    throw new Error('Vị trí câu trả lời trên trang sách chưa hợp lệ.');
  const extraHeight = sorted.reduce((height, entry) => height + entry.lines.length * lineHeight, 0);
  return { width: width + margin * 2, height: height + extraHeight + margin * 2,
    margin, lineHeight, fontSize, entries: sorted };
}

export async function renderWorkbook(snapshot, urls, { signal } = {}) {
  if (!snapshot.pages.length) throw new Error('Bài này chưa có trang sách gốc để xuất.');
  await document.fonts.ready;
  const pages = [];
  for (const page of snapshot.pages) {
    signal?.throwIfAborted();
    const response = await fetch(urls[`${snapshot.course || 'honsatsu'}/${snapshot.lesson}/${page.image}`], { signal });
    if (!response.ok) throw new Error(`Chưa tải được trang sách gốc. Hãy cập nhật dữ liệu bài ${snapshot.lesson} rồi thử lại.`);
    const source = await createImageBitmap(await response.blob());
    const canvas = document.createElement('canvas');
    try {
      const ctx = canvas.getContext('2d');
      const measure = (value, size) => {
        font(ctx, size);
        return ctx.measureText(value).width;
      };
      const geometry = bookPageGeometry(source.width, source.height, page.entries, measure);
      canvas.width = geometry.width; canvas.height = geometry.height;
      ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, canvas.width, canvas.height);
      let previous = 0, added = 0;
      const text = (entry, value, baseline) => {
        const x = geometry.margin + entry.x * source.width, width = entry.width * source.width;
        font(ctx, entry.fontSize ?? geometry.fontSize);
        ctx.fillStyle = '#174d75'; ctx.textBaseline = 'alphabetic';
        const offset = entry.align === 'center' ? (width - ctx.measureText(value).width) / 2 : insetFor(entry, width);
        ctx.fillText(value, x + offset, baseline);
      };
      for (const entry of geometry.entries) {
        signal?.throwIfAborted();
        if (entry.cut > previous) {
          ctx.drawImage(source, 0, previous, source.width, entry.cut - previous,
            geometry.margin, geometry.margin + previous + added, source.width, entry.cut - previous);
          previous = entry.cut;
        }
        if (entry.choice) {
          const [x, y, w, h] = entry.choice;
          ctx.beginPath();
          ctx.ellipse(geometry.margin + (x + w / 2) * source.width,
            geometry.margin + (y + h / 2) * source.height + added,
            w * source.width / 2, h * source.height / 2, 0, 0, 2 * Math.PI);
          ctx.strokeStyle = '#174d75';
          ctx.lineWidth = Math.max(1, source.width * .0012);
          ctx.stroke();
        } else if (entry.mode === 'overlay') {
          text(entry, valueFor(entry), geometry.margin + entry.cut + added - 5);
        } else if (entry.lines.length) {
          const y = geometry.margin + entry.cut + added;
          const x = geometry.margin + entry.x * source.width, width = entry.width * source.width;
          const boxHeight = geometry.lineHeight * entry.lines.length;
          ctx.strokeStyle = '#a5afb7'; ctx.lineWidth = .8;
          ctx.strokeRect(x, y + 3, width, boxHeight - 6);
          entry.lines.forEach((line, index) => text(entry, line, y + (index + 1) * geometry.lineHeight - 10));
          added += boxHeight;
        }
      }
      if (previous < source.height) ctx.drawImage(source, 0, previous, source.width, source.height - previous,
        geometry.margin, geometry.margin + previous + added, source.width, source.height - previous);
      const blob = await new Promise((resolve) => canvas.toBlob(resolve, 'image/png'));
      if (!blob) throw new Error('Không tạo được ảnh trang sách. Hãy thử lại.');
      pages.push(blob);
    } finally { source.close(); canvas.width = 1; canvas.height = 1; }
  }
  return pages;
}

export async function workbookPdf(pages, title) {
  const { PDFDocument } = await import('pdf-lib');
  const pdf = await PDFDocument.create();
  pdf.setTitle(title); pdf.setCreator('Hộp đồ nghề · Tiếng Nhật');
  for (const blob of pages) {
    const image = await pdf.embedPng(await blob.arrayBuffer());
    const width = 620, height = width * image.height / image.width;
    const page = pdf.addPage([width, height]);
    page.drawImage(image, { x: 0, y: 0, width, height });
  }
  return new Blob([await pdf.save()], { type: 'application/pdf' });
}

export async function workbookImages(pages, name) {
  if (pages.length === 1) return { blob: pages[0], extension: 'png' };
  const { writeZip } = await import('../study-quiz/flashcards/zip.js');
  const entries = await Promise.all(pages.map(async (blob, i) => ({ name: `${name}-${String(i + 1).padStart(2, '0')}.png`, data: new Uint8Array(await blob.arrayBuffer()) })));
  return { blob: writeZip(entries), extension: 'zip' };
}
