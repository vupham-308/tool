/** Parse 1-based page numbers in the current visible document order. */
export function parsePageSelection(text, pageCount) {
  if (!text.trim()) throw new Error('Nhập số trang cần chọn, ví dụ: 7,8 hoặc 7-10.');
  const selected = new Set();
  for (const part of text.split(',')) {
    const match = part.trim().match(/^(\d+)(?:\s*[-–]\s*(\d+))?$/);
    if (!match) throw new Error('Sai định dạng. Nhập như 7,8 hoặc 7-10; có thể kết hợp: 1,3,7-10.');
    const start = Number(match[1]);
    const end = Number(match[2] ?? match[1]);
    if (!Number.isSafeInteger(start) || !Number.isSafeInteger(end) || start < 1 || end > pageCount || start > pageCount || end < 1) {
      throw new Error(`Chỉ được nhập số trang từ 1 đến ${pageCount}.`);
    }
    if (start > end) throw new Error(`Khoảng trang ${part.trim()} không hợp lệ. Số đầu phải nhỏ hơn hoặc bằng số cuối.`);
    for (let n = start; n <= end; n++) selected.add(n);
  }
  return [...selected].sort((a, b) => a - b);
}
