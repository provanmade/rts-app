// Pictures for buttons (art session). Everything is made in code, nothing is loaded.
//
//   ic(name)  -> '<i class="ic ic-NAME"></i>', a small square picture to put inside a button's HTML.
//
// A unit or station name (any kind in art.mjs: line, siege, foundry ...) gives an emblem made from its own drawing:
// the top-down picture, flattened to four tones with a bright keyline, so it reads at thumbnail size and still
// looks like the thing on the map. Other names (GLYPHS below) are hand-drawn symbols in the same four tones.
// Each picture is made once, the first time it is asked for, and kept as a style rule; the HTML stays tiny.
import { KINDS, drawBody } from './art.mjs';

const TONES = {
  blue: ['#0a1826', '#1f5078', '#3f93c8', '#c4ecff', '#58c4f6'],      // ink, dark, mid, light, keyline
  orange: ['#1c0d08', '#75300f', '#cf6a2c', '#ffd9ae', '#ff8a3c'],
};
const rgb = h => [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16));
const POSE = { siege: { deploy: 1 }, striker: { deploy: 1 }, harrier: { deploy: 1, up: 1 } };

function emblem(kind) {
  const K = KINDS[kind], tone = TONES[K.plates ? 'blue' : 'orange'].map(rgb);
  // 1. the real drawing, big enough that it is drawn in full detail, facing up the screen
  const k = 1.6, R = Math.ceil(K.e * k) + 4, big = document.createElement('canvas'); big.width = big.height = R * 2;
  const bg = big.getContext('2d');
  bg.translate(R, R); bg.scale(k / K.u, k / K.u);
  drawBody(bg, kind, { x: 0, y: 0, f: -Math.PI / 2, px: k / K.u, t: 0, seed: 0, team: K.plates ? 'blue' : 'orange', livery: 'steel', ...POSE[kind] });
  // 2. cropped to what was drawn, brought down to working size
  const src = bg.getImageData(0, 0, R * 2, R * 2).data; let x0 = R * 2, y0 = R * 2, x1 = 0, y1 = 0;
  for (let y = 0; y < R * 2; y++) for (let x = 0; x < R * 2; x++) if (src[(y * R * 2 + x) * 4 + 3] > 40) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
  const N = 192, pad = 14, span = Math.max(x1 - x0, y1 - y0, 1), s = (N - pad * 2) / span;
  const c = document.createElement('canvas'); c.width = c.height = N; const g = c.getContext('2d');
  g.imageSmoothingQuality = 'high';
  // (by way of a half-size copy, which smooths away the scratches and rust so the tones fall in clean patches)
  const half = document.createElement('canvas'); half.width = half.height = N / 2; const hg = half.getContext('2d'); hg.imageSmoothingQuality = 'high';
  hg.drawImage(big, x0, y0, x1 - x0, y1 - y0, (N - (x1 - x0) * s) / 4, (N - (y1 - y0) * s) / 4, (x1 - x0) * s / 2, (y1 - y0) * s / 2);
  g.drawImage(half, 0, 0, N, N);
  // 3. flattened to four tones by how light each point is (stretched so every picture uses the whole range)
  const im = g.getImageData(0, 0, N, N), d = im.data, hist = new Array(256).fill(0); let n = 0;
  const lum = i => 0.3 * d[i] + 0.59 * d[i + 1] + 0.11 * d[i + 2];
  for (let i = 0; i < d.length; i += 4) if (d[i + 3] > 128) { hist[Math.round(lum(i))]++; n++; }
  const at = share => { let a = 0; for (let v = 0; v < 256; v++) { a += hist[v]; if (a >= n * share) return v; } return 255; };
  const cut = [at(0.22), at(0.55), at(0.86)];
  for (let i = 0; i < d.length; i += 4) {
    if (d[i + 3] < 8) continue;
    const L = lum(i), warm = K.plates && d[i] > 150 && d[i] > d[i + 2] * 1.7;      // a mech's lamps and hot parts stay lit
    const t = warm ? rgb('#ffc266') : tone[L < cut[0] ? 0 : L < cut[1] ? 1 : L < cut[2] ? 2 : 3];
    d[i] = t[0]; d[i + 1] = t[1]; d[i + 2] = t[2]; d[i + 3] = d[i + 3] > 128 ? 255 : 0;
  }
  g.putImageData(im, 0, 0);
  // 4. a dark line round it, then a bright one, like a cut-out badge
  const ring = (w, col) => {
    const r = document.createElement('canvas'); r.width = r.height = N; const q = r.getContext('2d');
    for (let i = 0; i < 16; i++) q.drawImage(c, Math.cos(i * Math.PI / 8) * w, Math.sin(i * Math.PI / 8) * w);
    q.globalCompositeOperation = 'source-in'; q.fillStyle = col; q.fillRect(0, 0, N, N);
    return r;
  };
  const key = K.plates ? TONES.blue : TONES.orange, out = document.createElement('canvas'); out.width = out.height = 96;
  const o = out.getContext('2d'); o.imageSmoothingQuality = 'high';
  o.drawImage(ring(9, key[4]), 0, 0, 96, 96); o.drawImage(ring(5, key[0]), 0, 0, 96, 96); o.drawImage(c, 0, 0, 96, 96);
  return out.toDataURL('image/png');
}

// Hand-drawn symbols, 24 x 24. L = light, M = mid, D = dark fill; all get an ink outline.
const GLYPHS = {
  // stations (their own drawings are all pads seen from above, too alike at this size)
  base: '<path class="D" d="M8.5 14 4 21H7.5L10 16ZM15.5 14 20 21H16.5L14 16Z"/><path class="M" d="M12 1.5C15 4.5 16 8 16 11V17H8V11C8 8 9 4.5 12 1.5Z"/><path class="L" d="M12 1.5C15 4.5 16 8 16 11V17H12Z"/><path class="D" d="M10.5 8H13.5V11H10.5Z"/><path class="H" d="M10 17H14L12 22Z"/>',
  pump: '<path class="D" d="M2 20H22V23H2Z"/><path class="H" d="M12 1C7.5 7.5 4.5 11.5 4.5 15.5A7.5 7.5 0 0 0 19.5 15.5C19.5 11.5 16.5 7.5 12 1Z"/><path class="W" d="M8 14.5A4.2 4.2 0 0 0 11.5 19.5 6 6 0 0 1 8 14.5Z"/>',
  foundry: '<path class="S" d="M1.5 22V11L8 15V11L14.5 15V11H22.5V22Z"/><path class="K" d="M15.5 11V3H20.5V11Z"/><path class="K" d="M1.5 19H22.5V22H1.5Z"/><path class="R" d="M4.5 15.5H7.5V18.5H4.5ZM10.5 15.5H13.5V18.5H10.5ZM16.5 14H20V18.5H16.5Z"/><path class="R" d="M15.5 3H20.5V5H15.5Z"/>',
  lab: '<path class="W2" d="M9 1.5H15V4H14V9L20.5 20Q21 22.5 18.5 22.5H5.5Q3 22.5 3.5 20L10 9V4H9Z"/><path class="G" d="M7.8 13.5H16.2L19 19.8Q19.2 21 18.2 21H5.8Q4.8 21 5 19.8Z"/><path class="S" d="M8.5 1.5H15.5V4H8.5Z"/>',
  skyport: '<path class="N" d="M12 2A10 10 0 1 0 12 22 10 10 0 1 0 12 2Z" stroke-dasharray="4 2.500"/><path class="L" d="M12 3 13.800 10 21 14.500V16.500L13.800 14.800 13.400 19 15.500 20.500V21.500H8.500V20.500L10.600 19 10.200 14.800 3 16.500V14.500L10.200 10Z"/><path class="M" d="M12 3 10.200 10V14.800L10.600 19 12 19Z"/>',
  // research
  weapons: '<path class="N" d="M12 4A8 8 0 1 0 12 20 8 8 0 1 0 12 4Z"/><path class="T" d="M12 1V7M12 17V23M1 12H7M17 12H23"/><path class="H" d="M12 9.5A2.5 2.5 0 1 0 12 14.5 2.5 2.5 0 1 0 12 9.5Z"/>',
  shields: '<path class="M" d="M12 2 20 5V11C20 16.5 16.5 20.5 12 22 7.5 20.5 4 16.5 4 11V5Z"/><path class="L" d="M12 2 20 5V11C20 16.5 16.5 20.5 12 22Z"/><path class="D" d="M12 7 15.5 8.5V11.5C15.5 14 14 16 12 17 10 16 8.5 14 8.5 11.5V8.5Z"/>',
  engines: '<path class="M" d="M7 2H17L19 11H5Z"/><path class="L" d="M12 2H17L19 11H12Z"/><path class="D" d="M6 11H18V14H6Z"/><path class="H" d="M8 14H16L12 23Z"/><path class="L" d="M10.5 14H13.5L12 19Z"/>',
  // station works
  quarters: '<path class="M" d="M2 20V13C2 7 6.5 4 12 4S22 7 22 13V20Z"/><path class="L" d="M12 4C17.5 4 22 7 22 13V20H12Z"/><path class="D" d="M9.5 20V14H14.5V20Z"/><path class="D" d="M5 12H8V15H5ZM16 12H19V15H16Z"/>',
  fort: '<path class="M" d="M2 22V12H5V14H8V12H11V14H13V12H16V14H19V12H22V22Z"/><path class="D" d="M2 18H22V22H2Z"/><path class="L" d="M8 12 10 7H14L16 12Z"/><path class="H" d="M11 7V1H13V7Z"/>',
  // orders
  advance: '<path class="M" d="M12 2 19 9H14.5V16H9.5V9H5Z"/><path class="L" d="M12 2 19 9H14.5V16H12Z"/><path class="H" d="M4 18.5H20V21.5H4Z"/>',
  march: '<path class="L" d="M12 2 20 10H15.5L12 6.5 8.5 10H4Z"/><path class="M" d="M12 8.5 20 16.5H15.5L12 13 8.5 16.5H4Z"/><path class="D" d="M12 15 20 23H15.5L12 19.5 8.5 23H4Z"/>',
  stop: '<path class="H" d="M8 2H16L22 8V16L16 22H8L2 16V8Z"/><path class="W" d="M7 10H17V14H7Z"/>',
  dig: '<path class="D" d="M3 22 6 14H18L21 22Z"/><path class="M" d="M7 14 9 9H15L17 14Z"/><path class="L" d="M11 9V1H13V9Z"/><path class="H" d="M2 13 5 15 3 18ZM22 13 19 15 21 18Z"/>',
  deselect: '<path class="N" d="M12 3A9 9 0 1 0 12 21 9 9 0 1 0 12 3Z" stroke-dasharray="3.2 2.4"/><path class="X" d="M8 8 16 16M16 8 8 16"/>',
  cancel: '<path class="N" d="M12 3A9 9 0 1 0 12 21 9 9 0 1 0 12 3Z" style="stroke:#ffc266"/><path class="X" d="M6 18 18 6" style="stroke:#ffc266"/>',
  close: '<path class="X" d="M6 6 18 18M18 6 6 18"/>',
  refit: '<path class="L" d="M21 6.5 17.5 10 14 6.5 17.5 3C15 2 12 3 11 5.5 10.4 7.2 10.6 8.8 11.3 10L2.5 18.8 5.2 21.5 14 12.7C15.2 13.4 16.8 13.6 18.5 13 21 12 22 9 21 6.5Z"/><path class="M" d="M2.5 18.8 5.2 21.5 8 18.7 5.3 16Z"/>',
};
function glyph(name) {
  const t = TONES.blue, css = `.L{fill:${t[3]}}.M{fill:${t[2]}}.D{fill:${t[1]}}.H{fill:#ffc266}.G{fill:#6fdc74}.R{fill:#ff7a3c}.S{fill:#aeb8c4}.K{fill:#59626e}.W2{fill:#eef4f8}.W{fill:#fff3d6;stroke:none}path{stroke:${t[0]};stroke-width:1;stroke-linejoin:round}.N{fill:none;stroke:${t[2]};stroke-width:2}.T{fill:none;stroke:${t[3]};stroke-width:2.4;stroke-linecap:round}.X{fill:none;stroke:${t[3]};stroke-width:3.2;stroke-linecap:round}`;
  return 'data:image/svg+xml,' + encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="-1 -1 26 26"><style>${css}</style>${GLYPHS[name]}</svg>`);
}

// How buttons with a picture are laid out. Written here so the game's page needs no change.
const CSS = `
.ic { display: inline-block; flex: none; width: 28px; height: 28px; background: center / contain no-repeat; vertical-align: middle; }
#bottom button.pic { display: flex; align-items: center; justify-content: center; gap: 4px; text-align: left; padding-left: 3px; padding-right: 3px; min-width: 0; }
#bottom button.pic > span { min-width: 0; overflow: hidden; }
#bottom button.pic b, #bottom button.pic small { display: block; margin: 0; white-space: nowrap; }
#bottom .modes.slim.two button.pic b { font-size: 11.5px; letter-spacing: -0.2px; }
#bottom .modes.slim.two button.pic small { font-size: 11px; letter-spacing: -0.2px; color: #ffe08a; font-weight: 600; }
#bottom .modes.slim.two button.pic .ic { width: 30px; height: 30px; }
/* five buttons in the row (four things to build and Close): no room for names, so picture and price only */
#bottom .modes.slim.two:has(button.pic:nth-child(5)) button.pic b { display: none; }
#bottom .modes.slim.two:has(button.pic:nth-child(5)) button.pic small { font-size: 14px; }
#bottom .modes.slim.two:has(.ic-weapons) button.pic .ic { width: 22px; height: 22px; }
#bottom .modes.slim.works button.pic .ic { width: 24px; height: 24px; }
#bottom .modes.slim.works button.pic b { font-size: 12.5px; }
#bottom .modes.slim.works button.pic small { font-size: 10.5px; }
/* the four order buttons: symbol beside the word, the small words beneath, four across */
#bottom .modes:not(.slim) button.pic { display: block; flex: 1; text-align: center; padding: 3px 0; white-space: nowrap; overflow: hidden; }
#bottom .modes:not(.slim) button.pic > span { display: contents; }
#bottom .modes:not(.slim) button.pic .ic { width: 17px; height: 17px; margin-right: 2px; vertical-align: -3px; }
#bottom .modes:not(.slim) button.pic b { display: inline; font-size: 12.5px; letter-spacing: -0.2px; }
#bottom .modes:not(.slim) button.pic small { font-size: 10.5px; margin-top: 1px; }
#bottom .modes button.pic.only { flex: 0 0 34px; padding: 0; }
#bottom .modes button.pic.only .ic { width: 20px; height: 20px; }
#bottom .modes button.pic.only > span { display: none; }
/* station tiles: the station's name written above its picture */
#bottom .strip { margin-top: 3px; }
#bottom .strip button { width: 64px; min-height: 0; padding: 2px 2px 1px; line-height: 1; }
#bottom .strip button small { font-size: 10px; line-height: 11px; }
#bottom .strip button .ic { width: 22px; height: 22px; }
#bottom .strip button::before { display: block; font-size: 10.5px; line-height: 12px; font-weight: 600; color: #e8ecf1; white-space: nowrap; }
#bottom .strip button:has(.ic-base)::before { content: 'Landing'; color: #9fd8ff; }
#bottom .strip button:has(.ic-pump)::before { content: 'Extractor'; color: #ffd27a; }
#bottom .strip button:has(.ic-foundry)::before { content: 'Foundry'; color: #ffa070; }
#bottom .strip button:has(.ic-skyport)::before { content: 'Skyport'; color: #c4ecff; }
#bottom .strip button:has(.ic-lab)::before { content: 'Lab'; color: #9be89f; }
`;

let sheet = null; const made = new Set();
export function ic(name) {
  if (!made.has(name)) {
    made.add(name);
    if (!sheet) { sheet = document.createElement('style'); sheet.textContent = CSS; document.head.appendChild(sheet); }
    let url = '';
    try { url = GLYPHS[name] ? glyph(name) : KINDS[name] ? emblem(name) : ''; } catch (e) { console.warn('icon', name, e); }
    if (url) sheet.appendChild(document.createTextNode(`.ic-${name}{background-image:url("${url}")}\n`));
  }
  return `<i class="ic ic-${name}"></i>`;
}
export const NAMES = [...Object.keys(KINDS).filter(k => !GLYPHS[k]), ...Object.keys(GLYPHS)];
