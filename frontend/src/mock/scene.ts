// Illustrated street scene used as the mock "photo". 1200×800 so finding boxes
// (expressed as ratios) line up exactly with the drawn objects.
export const W = 1200;
export const H = 800;

export const REGIONS = {
  sign: { x: 70, y: 80, w: 290, h: 92 },
  face: { x: 364, y: 236, w: 112, h: 128 },
  plate: { x: 728, y: 488, w: 164, h: 62 },
  pass: { x: 84, y: 612, w: 392, h: 156 },
  email: { x: 826, y: 636, w: 268, h: 90 },
} as const;

export const ratio = (r: { x: number; y: number; w: number; h: number }) => ({
  left: r.x / W, top: r.y / H, width: r.w / W, height: r.h / H,
});

function mosaic(r: { x: number; y: number; w: number; h: number }, seed: number) {
  const cell = 14;
  let out = '';
  let s = seed;
  for (let y = r.y; y < r.y + r.h; y += cell) {
    for (let x = r.x; x < r.x + r.w; x += cell) {
      s = (s * 9301 + 49297) % 233280;
      const g = 70 + Math.floor((s / 233280) * 70);
      out += `<rect x="${x}" y="${y}" width="${Math.min(cell, r.x + r.w - x)}" height="${Math.min(cell, r.y + r.h - y)}" fill="rgb(${g},${g + 6},${g + 12})"/>`;
    }
  }
  return `<g filter="url(#soft)">${out}</g>`;
}

export function sceneSvg(safe: boolean): string {
  const R = REGIONS;
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}">
<defs>
<linearGradient id="sky" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#f6b87a"/><stop offset="0.55" stop-color="#f3d7a4"/><stop offset="1" stop-color="#e9e1c9"/></linearGradient>
<linearGradient id="road" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#6b6f75"/><stop offset="1" stop-color="#3f4248"/></linearGradient>
<linearGradient id="car" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#f4f6f8"/><stop offset="1" stop-color="#b9c0c8"/></linearGradient>
<linearGradient id="table" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#8a5a3a"/><stop offset="1" stop-color="#5b3a25"/></linearGradient>
<filter id="soft"><feGaussianBlur stdDeviation="5"/></filter>
</defs>
<rect width="1200" height="800" fill="url(#sky)"/>
<circle cx="1020" cy="120" r="56" fill="#fff1cf" opacity="0.9"/>
<!-- skyline -->
<g fill="#c99a76"><rect x="0" y="190" width="160" height="260"/><rect x="150" y="140" width="130" height="310"/><rect x="560" y="120" width="190" height="330"/><rect x="740" y="200" width="140" height="250"/><rect x="870" y="160" width="180" height="290"/><rect x="1040" y="230" width="160" height="220"/></g>
<g fill="#a8775a"><rect x="270" y="210" width="300" height="240"/></g>
<g fill="#f7e3c0" opacity="0.85">${Array.from({ length: 30 }, (_, i) => { const cols = [20, 60, 100, 170, 210, 250, 590, 640, 690, 900, 950, 1000]; const x = cols[i % cols.length]; const y = 220 + Math.floor(i / cols.length) * 70; return `<rect x="${x}" y="${y}" width="26" height="34"/>`; }).join('')}</g>
<!-- minaret -->
<rect x="470" y="70" width="34" height="380" fill="#b98a67"/><polygon points="466,70 487,20 508,70" fill="#b98a67"/>
<!-- sidewalk & road -->
<rect y="450" width="1200" height="40" fill="#cdbfa6"/>
<rect y="490" width="1200" height="130" fill="url(#road)"/>
<g fill="#f2efe6">${Array.from({ length: 8 }, (_, i) => `<rect x="${i * 160 + 20}" y="552" width="90" height="8"/>`).join('')}</g>
<!-- street sign -->
<rect x="200" y="150" width="10" height="300" fill="#4a4f55"/>
<rect x="${R.sign.x}" y="${R.sign.y}" width="${R.sign.w}" height="${R.sign.h}" rx="8" fill="#1f6f4a" stroke="#f3f3f3" stroke-width="5"/>
<text x="${R.sign.x + R.sign.w / 2}" y="${R.sign.y + 42}" text-anchor="middle" font-family="Arial, Helvetica, sans-serif" font-weight="700" font-size="30" fill="#fff">EL-NOZHA ST</text>
<text x="${R.sign.x + R.sign.w / 2}" y="${R.sign.y + 74}" text-anchor="middle" font-family="Arial, Helvetica, sans-serif" font-size="20" fill="#d6f5e4">Block 12 · Heliopolis</text>
<!-- person -->
<path d="M352 470 C352 400 380 372 420 372 C460 372 488 400 488 470 Z" fill="#2f5d8a"/>
<rect x="404" y="350" width="32" height="28" fill="#c98f6b"/>
<ellipse cx="420" cy="300" rx="46" ry="54" fill="#d9a07a"/>
<path d="M372 292 C372 240 470 236 468 292 C460 262 384 262 372 292 Z" fill="#2b1d16"/>
<circle cx="403" cy="302" r="5" fill="#2b1d16"/><circle cx="437" cy="302" r="5" fill="#2b1d16"/>
<path d="M404 328 Q420 340 436 328" stroke="#8d4a3a" stroke-width="4" fill="none"/>
<!-- car -->
<path d="M560 520 L585 430 Q600 395 640 392 L880 392 Q925 395 950 430 L1030 470 Q1045 480 1045 500 L1045 540 L560 540 Z" fill="url(#car)" stroke="#8a929b" stroke-width="3"/>
<path d="M610 435 L630 405 L770 405 L770 455 L605 455 Z" fill="#5c7894"/>
<path d="M790 405 L880 405 L930 455 L790 455 Z" fill="#5c7894"/>
<circle cx="650" cy="545" r="42" fill="#202226"/><circle cx="650" cy="545" r="18" fill="#9aa1aa"/>
<circle cx="950" cy="545" r="42" fill="#202226"/><circle cx="950" cy="545" r="18" fill="#9aa1aa"/>
<rect x="${R.plate.x + 8}" y="${R.plate.y + 8}" width="${R.plate.w - 16}" height="${R.plate.h - 16}" rx="4" fill="#f8f8f4" stroke="#1d4f8f" stroke-width="4"/>
<rect x="${R.plate.x + 8}" y="${R.plate.y + 8}" width="${R.plate.w - 16}" height="12" fill="#1d4f8f"/>
<text x="${R.plate.x + R.plate.w / 2}" y="${R.plate.y + 46}" text-anchor="middle" font-family="Arial, Helvetica, sans-serif" font-weight="700" font-size="24" fill="#111">ق ص ر 4721</text>
<!-- table -->
<rect y="600" width="1200" height="200" fill="url(#table)"/>
<rect y="600" width="1200" height="6" fill="#a8734d"/>
<!-- boarding pass -->
<rect x="${R.pass.x}" y="${R.pass.y}" width="${R.pass.w}" height="${R.pass.h}" rx="10" fill="#fbfbf7"/>
<rect x="${R.pass.x}" y="${R.pass.y}" width="${R.pass.w}" height="34" rx="10" fill="#c8102e"/>
<rect x="${R.pass.x}" y="${R.pass.y + 24}" width="${R.pass.w}" height="10" fill="#c8102e"/>
<text x="${R.pass.x + 16}" y="${R.pass.y + 24}" font-family="Arial, Helvetica, sans-serif" font-weight="700" font-size="17" fill="#fff">BOARDING PASS</text>
<text x="${R.pass.x + 16}" y="${R.pass.y + 66}" font-family="Courier New, monospace" font-weight="700" font-size="22" fill="#111">ADEL/NOUR MS</text>
<text x="${R.pass.x + 16}" y="${R.pass.y + 98}" font-family="Courier New, monospace" font-size="20" fill="#111">CAI → IST  TK691</text>
<text x="${R.pass.x + 16}" y="${R.pass.y + 126}" font-family="Courier New, monospace" font-size="18" fill="#333">14MAR  GATE B22  SEAT 14A</text>
<g fill="#111">${Array.from({ length: 22 }, (_, i) => `<rect x="${R.pass.x + 300 + (i % 11) * 7}" y="${R.pass.y + 50 + Math.floor(i / 11) * 44}" width="${(i * 7) % 3 + 2}" height="38"/>`).join('')}</g>
<!-- phone with email -->
<rect x="${R.email.x - 14}" y="${R.email.y - 26}" width="${R.email.w + 28}" height="${R.email.h + 52}" rx="18" fill="#17191d"/>
<rect x="${R.email.x}" y="${R.email.y}" width="${R.email.w}" height="${R.email.h}" rx="6" fill="#eef3fb"/>
<text x="${R.email.x + 14}" y="${R.email.y + 28}" font-family="Arial, Helvetica, sans-serif" font-size="16" fill="#5b6675">From: Booking confirmation</text>
<text x="${R.email.x + 14}" y="${R.email.y + 58}" font-family="Arial, Helvetica, sans-serif" font-weight="700" font-size="18" fill="#1a2a44">nour.adel88@mailbox.test</text>
<text x="${R.email.x + 14}" y="${R.email.y + 80}" font-family="Arial, Helvetica, sans-serif" font-size="14" fill="#5b6675">Ref Q7XK2P · 2 nights</text>
<!-- coffee cup -->
<ellipse cx="640" cy="700" rx="60" ry="16" fill="#3a2518"/>
<path d="M590 640 L690 640 L680 700 L600 700 Z" fill="#f1ece4"/>
<ellipse cx="640" cy="640" rx="50" ry="10" fill="#6b4226"/>
${safe ? [mosaic(R.sign, 3), mosaic(R.face, 7), mosaic(R.plate, 11), mosaic(R.pass, 17), mosaic(R.email, 23)].join('') : ''}
</svg>`;
  return 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg);
}
