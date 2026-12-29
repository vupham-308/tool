export function routeFor(hash) {
  const m = /^#work-(2[6-9]|[34]\d|50|r[1-4])(?:-(\d+))?$/.exec(hash);
  return { id: m?.[1] || '26', no: Number(m?.[2]) || 1 };
}

export function snapshotOf(lesson, saved, only) {
  const pages = new Map();
  for (const section of lesson.sections) {
    if (only && section.no !== only) continue;
    for (const block of section.blocks) {
      const entries = pages.get(block.page) || [];
      for (const item of block.items) {
        const row = saved[section.no]?.picks?.[item.label];
        const text = Array.from({ length: item.fields || 1 }, (_, i) => row?.[i]?.trim() || '');
        if (!text.some(Boolean)) continue;
        if (item.slots) {
          item.slots.forEach((slot, f) => {
            if (text[f]) entries.push({ ...slot, section: section.no, item: item.label,
              text: text[f], mode: 'overlay', align: 'center', fallbackY: item.cut / 415.25,
              fallbackLabel: section.no + '.' + item.label + (text.length > 1 ? ' [' + (f + 1) + ']' : '') });
          });
          continue;
        }
        entries.push({ y: item.cut / 415.25, x: .08, width: .78, section: section.no, item: item.label,
          text: text.map((s) => s || '＿').join(' ／ '), prefix: section.no + '.' + item.label + '   ' });
      }
      if (entries.length) pages.set(block.page, entries);
    }
  }
  return { course: 'bunkei', lesson: lesson.id, pages: [...pages].map(([n, entries]) => ({ image: 'p' + n + '.jpg', entries })) };
}
