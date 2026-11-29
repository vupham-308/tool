/** Empty screen while the set has no cards yet. */
export default function EmptyState({ message, onTab }) {
  return (
    <div className="panel empty">
      <h2 style={{ fontSize: 20 }}>{message}</h2>
      <p className="muted" style={{ margin: 0 }}>Dán nội dung dạng “Key - Đáp án” hoặc lấy từ Quizlet để tạo bộ thẻ.</p>
      <button className="btn primary" type="button" onClick={() => onTab('import')}>Nhập dữ liệu</button>
    </div>
  );
}
