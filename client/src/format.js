export const fmtPrice = (n) => `$${Number(n).toFixed(2).replace(/\.00$/, '')}`;

export const fmtPhone = (raw) => {
  const d = String(raw).replace(/\D/g, '');
  if (d.length === 10) return `(${d.slice(0, 3)}) ${d.slice(3, 6)}-${d.slice(6)}`;
  if (d.length === 11) return `+${d[0]} (${d.slice(1, 4)}) ${d.slice(4, 7)}-${d.slice(7)}`;
  return String(raw);
};
