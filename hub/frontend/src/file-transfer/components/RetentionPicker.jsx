import { useEffect, useState } from 'react';
import { fmtMinutes } from '../format.js';

const UNITS = [
  { key: 'm', label: 'phút', min: 1 },
  { key: 'h', label: 'giờ', min: 60 },
  { key: 'd', label: 'ngày', min: 1440 },
];

/** Value in minutes shown as "number + biggest unit that divides it" (e.g. 5 phút, 2 giờ, 7 ngày). */
const split = (minutes) => {
  const u = [...UNITS].reverse().find((x) => minutes % x.min === 0) || UNITS[0];
  return { amount: String(minutes / u.min), unit: u.key };
};

/** Picks a retention time: a number + a unit (at most maxMinutes). onChange(minutes | null). */
export default function RetentionPicker({ value, onChange, maxMinutes }) {
  const [amount, setAmount] = useState(() => (value ? split(value).amount : ''));
  const [unit, setUnit] = useState(() => (value ? split(value).unit : 'm'));

  const toMinutes = (a, u) => {
    const n = Number(a);
    const minutes = Math.round(n * UNITS.find((x) => x.key === u).min);
    return Number.isFinite(n) && n > 0 && minutes >= 1 && minutes <= maxMinutes ? minutes : null;
  };

  // The value was set from outside (e.g. reset to 5 minutes after saving): show it
  useEffect(() => {
    if (value && value !== toMinutes(amount, unit)) {
      const s = split(value);
      setAmount(s.amount);
      setUnit(s.unit);
    }
  }, [value]); // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <div className="retention">
      <div className="custom">
        <input type="number" min="1" step="any" inputMode="decimal" placeholder="Số" aria-label="Thời gian lưu"
          className="on" value={amount}
          onChange={(e) => { setAmount(e.target.value); onChange(toMinutes(e.target.value, unit)); }} />
        <select value={unit} aria-label="Đơn vị" onChange={(e) => { setUnit(e.target.value); onChange(toMinutes(amount, e.target.value)); }}>
          {UNITS.map((u) => <option key={u.key} value={u.key}>{u.label}</option>)}
        </select>
        <span className="muted">tối đa {fmtMinutes(maxMinutes)}</span>
      </div>
      {value == null && <p className="err">Thời gian lưu phải từ 1 phút đến {fmtMinutes(maxMinutes)}.</p>}
    </div>
  );
}
