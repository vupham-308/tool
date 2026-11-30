/** Empty screen while the set has no cards / questions yet: add them in the list tab. */
export default function EmptyState({ message, onTab }) {
  return (
    <div className="panel empty">
      <h2 style={{ fontSize: 20 }}>{message}</h2>
      <button className="btn primary" type="button" onClick={() => onTab('cards')}>Thêm vào bộ này</button>
    </div>
  );
}
