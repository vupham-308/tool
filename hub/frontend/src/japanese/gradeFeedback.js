const labels = {
  ACCEPTED: 'Chấp nhận cách dùng này',
  CONTEXT_DEPENDENT: 'Cần thêm ngữ cảnh',
  PARTIAL: 'Cần đối chiếu',
  INCORRECT: 'Cần sửa',
  GRAMMAR_MISMATCH: 'Khác mẫu ngữ pháp',
  MEANING_CHANGED: 'Khác ý câu mẫu',
  UNKNOWN: 'Chưa đủ căn cứ để chấm',
  UNANSWERED: 'Chưa trả lời',
};

export const reviewLabel = review => labels[review?.status] ?? '';

export function reviewDetails(review) {
  return review?.status === 'EXACT' ? null : review;
}

export function fieldScore(mark) {
  if (['UNKNOWN', 'PARTIAL', 'CONTEXT_DEPENDENT'].includes(mark?.review?.status)) return null;
  return mark?.right ?? null;
}

export function workbookScore(result, saved) {
  if (!result?.items) return { ok: saved.ok, all: saved.all, pending: 0 };
  let ok = 0, all = 0, pending = 0;
  for (const row of result.items) {
    for (const mark of row ?? []) {
      const right = fieldScore(mark);
      if (right != null) {
        all++;
        if (right) ok++;
      } else if (mark?.review && !mark.advisory) pending++;
    }
  }
  return { ok, all, pending };
}
