import { useEffect, useRef } from 'react';
import QRCode from 'qrcode';

export default function QrCode({ text, size = 196 }) {
  const ref = useRef(null);
  useEffect(() => {
    if (!ref.current || !text) return;
    QRCode.toCanvas(ref.current, text, {
      width: size,
      margin: 1,
      errorCorrectionLevel: 'M',
      color: { dark: '#1b2233', light: '#ffffff' },
    }).catch(() => {});
  }, [text, size]);
  return <canvas ref={ref} className="qr" width={size} height={size} aria-label="Mã QR để kết nối" />;
}
