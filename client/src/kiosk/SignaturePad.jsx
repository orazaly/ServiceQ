import { useEffect, useRef } from 'react';
import { useI18n } from '../i18n.jsx';

export default function SignaturePad({ onChange }) {
  const { t } = useI18n();
  const canvasRef = useRef(null);
  const drawing = useRef(false);

  useEffect(() => {
    const canvas = canvasRef.current;
    const ctx = canvas.getContext('2d');
    ctx.lineWidth = 2.5; ctx.lineCap = 'round'; ctx.strokeStyle = '#111';
    const pos = (e) => {
      const r = canvas.getBoundingClientRect();
      const pt = e.touches ? e.touches[0] : e;
      // Scale from rendered CSS size to the canvas's internal pixel buffer so
      // strokes land under the finger/cursor even when the pad renders narrower
      // than 600px (portrait/narrow tablets) — a signature must be accurate.
      const scaleX = canvas.width / r.width;
      const scaleY = canvas.height / r.height;
      return { x: (pt.clientX - r.left) * scaleX, y: (pt.clientY - r.top) * scaleY };
    };
    const start = (e) => { drawing.current = true; const p = pos(e); ctx.beginPath(); ctx.moveTo(p.x, p.y); e.preventDefault(); };
    const move = (e) => { if (!drawing.current) return; const p = pos(e); ctx.lineTo(p.x, p.y); ctx.stroke(); e.preventDefault(); };
    const end = () => { if (!drawing.current) return; drawing.current = false; canvas.toBlob((b) => onChange(b), 'image/png'); };
    canvas.addEventListener('mousedown', start);
    canvas.addEventListener('mousemove', move);
    window.addEventListener('mouseup', end);
    canvas.addEventListener('touchstart', start, { passive: false });
    canvas.addEventListener('touchmove', move, { passive: false });
    canvas.addEventListener('touchend', end);
    return () => {
      canvas.removeEventListener('mousedown', start);
      canvas.removeEventListener('mousemove', move);
      window.removeEventListener('mouseup', end);
      canvas.removeEventListener('touchstart', start);
      canvas.removeEventListener('touchmove', move);
      canvas.removeEventListener('touchend', end);
    };
  }, [onChange]);

  const clear = () => {
    const c = canvasRef.current;
    c.getContext('2d').clearRect(0, 0, c.width, c.height);
    onChange(null);
  };

  return (
    <div className="sig-wrap">
      <p className="sub">{t('kiosk.signHere')}</p>
      <canvas ref={canvasRef} width="600" height="200" className="sig-pad" />
      <button className="btn" onClick={clear}>{t('kiosk.clearSignature')}</button>
    </div>
  );
}
