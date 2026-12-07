import { BANKS } from './payload.js';

const ICONS = {
  link: 'M10 14a4 4 0 0 0 5.66 0l3-3a4 4 0 0 0-5.66-5.66l-1 1M14 10a4 4 0 0 0-5.66 0l-3 3a4 4 0 0 0 5.66 5.66l1-1',
  bank: 'M3 10h18M5 10v8M9.5 10v8M14.5 10v8M19 10v8M3 20h18M12 3l9 5H3z',
  wifi: 'M2 9a15 15 0 0 1 20 0M5 12.5a10 10 0 0 1 14 0M8.5 16a5 5 0 0 1 7 0M12 19.5h.01',
  card: 'M3 5h18v14H3zM7 10a2 2 0 1 0 4 0a2 2 0 1 0-4 0M6 16c.6-1.6 1.8-2.4 3-2.4s2.4.8 3 2.4M14 9h4M14 13h4',
  mail: 'M3 5h18v14H3zM3 6l9 7l9-7',
  sms: 'M4 4h16v12H8l-4 4zM8 9h8M8 12h5',
  phone: 'M5 3h4l2 5l-2.5 1.5a11 11 0 0 0 6 6L16 13l5 2v4a2 2 0 0 1-2 2A16 16 0 0 1 3 5a2 2 0 0 1 2-2',
  pin: 'M12 21s-7-6.2-7-11.5a7 7 0 0 1 14 0C19 14.8 12 21 12 21zM9.5 9.5a2.5 2.5 0 1 0 5 0a2.5 2.5 0 1 0-5 0',
  calendar: 'M4 5h16v15H4zM4 10h16M8 3v4M16 3v4',
  grid: 'M4 4h6v6H4zM14 4h6v6h-6zM4 14h6v6H4zM14 14h2M14 18h6M18 14h2v2',
  clock: 'M12 7v5l3 2M3 12a9 9 0 1 0 18 0a9 9 0 1 0-18 0',
};

export function Icon({ name, size = 18 }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d={ICONS[name] || ICONS.grid} />
    </svg>
  );
}

/** The form of one kind: fields described in kinds.js. */
export default function Form({ kind, values, set }) {
  const put = (k, v) => set({ ...values, [k]: v });
  return (
    <div className="form">
      {kind.fields.filter((fd) => !fd.hideIf?.(values)).map((fd) => {
        const id = 'f-' + kind.id + '-' + fd.k;
        const v = values[fd.k] ?? '';
        if (fd.type === 'checkbox') {
          return (
            <label key={fd.k} className="check full">
              <input type="checkbox" checked={!!values[fd.k]} onChange={(e) => put(fd.k, e.target.checked)} /> {fd.label}
            </label>
          );
        }
        let input;
        if (fd.type === 'textarea') {
          input = <textarea id={id} rows={fd.rows || 3} value={v} placeholder={fd.placeholder} onChange={(e) => put(fd.k, e.target.value)} />;
        } else if (fd.type === 'select') {
          input = (
            <select id={id} value={v} onChange={(e) => put(fd.k, e.target.value)}>
              {Object.entries(fd.options).map(([o, l]) => <option key={o} value={o}>{l}</option>)}
            </select>
          );
        } else if (fd.type === 'bank') {
          const known = BANKS.some((b) => b.bin === v);
          input = (
            <div className="bank">
              <select id={id} value={known ? v : 'other'} onChange={(e) => put(fd.k, e.target.value === 'other' ? '' : e.target.value)}>
                {BANKS.map((b) => <option key={b.bin} value={b.bin}>{b.short} — {b.name}</option>)}
                <option value="other">Ngân hàng khác (nhập mã BIN)…</option>
              </select>
              {!known && <input type="text" inputMode="numeric" maxLength={6} value={v} placeholder="Mã BIN 6 số" aria-label="Mã BIN ngân hàng"
                onChange={(e) => put(fd.k, e.target.value.replace(/\D/g, ''))} />}
            </div>
          );
        } else if (fd.type === 'money') {
          const digits = String(v).replace(/\D/g, '');
          input = <input id={id} type="text" inputMode="numeric" value={digits ? Number(digits).toLocaleString('vi-VN') : ''} placeholder={fd.placeholder}
            onChange={(e) => put(fd.k, e.target.value.replace(/\D/g, '').slice(0, 13))} />;
        } else {
          input = <input id={id} type={fd.type} value={v} placeholder={fd.placeholder} maxLength={fd.maxLength} inputMode={fd.inputMode}
            autoComplete={fd.type === 'password' ? 'off' : undefined} onChange={(e) => put(fd.k, e.target.value)} />;
        }
        return (
          <div key={fd.k} className={'field' + (fd.half ? ' half' : '')}>
            <label htmlFor={id}>{fd.label}</label>
            {input}
          </div>
        );
      })}
    </div>
  );
}
