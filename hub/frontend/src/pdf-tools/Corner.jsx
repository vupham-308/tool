/**
 * Where on the page: a small page with spots (top / middle / bottom × left / centre / right).
 * f.options: [[value, label, spot?]], spot (or the value) one of tl tc tr ml mc mr bl bc br.
 */
export default function Corner({ f, value, onChange }) {
  const label = f.options.find(([v]) => v === value)?.[1];
  return (
    <fieldset className="opt">
      <legend>{f.label}</legend>
      <div className="corner">
        <div className="corner-page" role="radiogroup" aria-label={f.label}>
          {f.options.map(([v, t, spot]) => (
            <label key={v} className={'corner-spot ' + (spot || v) + (v === value ? ' on' : '')} title={t}>
              <input type="radio" name={'opt-' + f.key} value={v} checked={v === value} onChange={() => onChange(v)} aria-label={t} />
            </label>
          ))}
          <span className="corner-lines" aria-hidden="true" />
        </div>
        <span className="corner-txt">{label}</span>
      </div>
    </fieldset>
  );
}
