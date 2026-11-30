/**
 * Explanation and theory of a question, shown after answering (both optional).
 * Explanation is shown directly; theory (often longer) is folded, opened with a click.
 */
export default function Extras({ card }) {
  const explain = String(card?.explain || '').trim();
  const theory = String(card?.theory || '').trim();
  if (!explain && !theory) return null;
  return (
    <div className="extras">
      {explain && (
        <p className="extras-explain"><b>Giải thích</b><span>{explain}</span></p>
      )}
      {theory && (
        <details className="extras-theory">
          <summary>Xem lý thuyết</summary>
          <div>{theory}</div>
        </details>
      )}
    </div>
  );
}
