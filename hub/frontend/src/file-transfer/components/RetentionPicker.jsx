import { useState } from 'react';
import { fmtMinutes } from '../format.js';

const PRESETS = [5, 60, 1440, 7 * 1440, 30 * 1440, 90 * 1440];
const UNITS = [
  { key: 'm', label: 'phút', min: 1 },
  { key: 'h', label: 'giờ', min: 60 },
  { key: 'd', label: 'ngày', min: 1440 },
];

/** Picks a retention time: quick options or a custom value (at most maxMinutes). onChange(minutes | null). */
export default function RetentionPicker({ value, onChange, maxMinutes }) {
  const [amount, setAmount] = useState('');
  const [unit, setUnit] = useState('d');
  const presets = PRESETS.filter((p) => p <= maxMinutes);
  const custom = value != null && !presets.includes(value);

  const applyCustom = (a, u) => {
    const n = Number(a);
    const minutes = Math.round(n * UNITS.find((x) => x.key === u).min);
    onChange(Number.isFinite(n) && n > 0 && minutes >= 1 && minutes <= maxMinutes ? minutes : null);
  };

  return (
    <div className="retention">
      <div className="chips" role="radiogroup" aria-label="Thời gian lưu">
        {presets.map((p) => (
          <button key={p} type="button" role="radio" aria-checked={value === p}
            className={'chip' + (value === p ? ' on' : '')} onClick={() => { setAmount(''); onChange(p); }}>
            {fmtMinutes(p)}
          </button>
        ))}
      </div>
      <div className="custom">
        <span>hoặc</span>
        <input type="number" min="1" step="any" inputMode="decimal" placeholder="Số" aria-label="Thời gian lưu tuỳ chọn"
          className={custom ? 'on' : ''} value={amount}
          onChange={(e) => { setAmount(e.target.value); applyCustom(e.target.value, unit); }} />
        <select value={unit} aria-label="Đơn vị" onChange={(e) => { setUnit(e.target.value); applyCustom(amount, e.target.value); }}>
          {UNITS.map((u) => <option key={u.key} value={u.key}>{u.label}</option>)}
        </select>
        <span className="muted">tối đa {fmtMinutes(maxMinutes)}</span>
      </div>
      {amount && value == null && <p className="err">Thời gian lưu phải từ 1 phút đến {fmtMinutes(maxMinutes)}.</p>}
    </div>
  );
}
