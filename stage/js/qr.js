// stage/js/qr.js
// QR codes as inline SVG (one path, crisp edges) from the vendored qrcode-generator.

import qrcode from '../vendor/qrcode.mjs';

export function qrSvg(text, { ecc = 'M', color = '#000000' } = {}) {
  const qr = qrcode(0, ecc);
  qr.addData(String(text));
  qr.make();
  const n = qr.getModuleCount();
  let d = '';
  for (let r = 0; r < n; r += 1) {
    for (let c = 0; c < n; c += 1) if (qr.isDark(r, c)) d += `M${c},${r}h1v1h-1z`;
  }
  return `<svg viewBox="0 0 ${n} ${n}" shape-rendering="crispEdges" aria-hidden="true"><path d="${d}" fill="${color}"/></svg>`;
}
