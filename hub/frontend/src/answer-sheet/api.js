// Calls the Spring Boot backend to build the PDF with the writing frame.
export async function buildAnswerSheet(file, s) {
  const fd = new FormData();
  fd.append('file', file);
  fd.append('gap', String(s.gap));
  fd.append('margin', String(s.margin));
  fd.append('inset', String(s.inset));

  let resp;
  try {
    // Relative path so it also works when the app lives under a sub-path
    resp = await fetch('api/answer-sheet', { method: 'POST', body: fd });
  } catch {
    throw new Error('Không kết nối được máy chủ. Kiểm tra mạng rồi thử lại.');
  }

  if (!resp.ok) {
    let message = null;
    try { message = (await resp.json()).message; } catch { /* nginx may return HTML */ }
    if (!message && resp.status === 413) message = 'File quá lớn so với giới hạn của máy chủ.';
    throw new Error(message || `Máy chủ báo lỗi (${resp.status}).`);
  }

  const blob = await resp.blob();
  return {
    blob,
    pages: Number(resp.headers.get('X-Page-Count')) || 0,
    width: Number(resp.headers.get('X-Page-Width')) || 0,
    height: Number(resp.headers.get('X-Page-Height')) || 0,
  };
}

export function downloadBlob(blob, filename) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}
