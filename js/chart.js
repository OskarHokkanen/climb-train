// Tiny dependency-free SVG charts with tap/hover tooltips.

import { esc, fmtNum, fmtDate } from './util.js';

function niceTicks(min, max, count = 4) {
  if (min === max) {
    const pad = Math.abs(min) * 0.1 || 1;
    min -= pad;
    max += pad;
  }
  const span = max - min;
  const step0 = span / count;
  const mag = 10 ** Math.floor(Math.log10(step0));
  const norm = step0 / mag;
  const step = (norm >= 5 ? 10 : norm >= 2 ? 5 : norm >= 1 ? 2 : 1) * mag;
  const lo = Math.floor(min / step) * step;
  const hi = Math.ceil(max / step) * step;
  const ticks = [];
  for (let v = lo; v <= hi + step / 2; v += step) ticks.push(+v.toFixed(10));
  return ticks;
}

/**
 * points: [{ date: ISO string, y: number, note?: string }]
 */
export function lineChart(el, points, { unit = '', color = 'var(--accent)', height = 200 } = {}) {
  el.innerHTML = '';
  if (!points.length) {
    el.innerHTML = '<p class="muted center pad">No data yet. Log a session to see your progress here.</p>';
    return;
  }
  const W = Math.max(280, el.clientWidth || 340);
  const H = height;
  const m = { t: 14, r: 14, b: 26, l: 40 };
  const pts = [...points].sort((a, b) => new Date(a.date) - new Date(b.date));
  const xs = pts.map((p) => new Date(p.date).getTime());
  let xMin = Math.min(...xs);
  let xMax = Math.max(...xs);
  if (xMin === xMax) {
    xMin -= 86400000 * 3;
    xMax += 86400000 * 3;
  }
  const ys = pts.map((p) => p.y);
  const ticks = niceTicks(Math.min(...ys), Math.max(...ys));
  const yMin = ticks[0];
  const yMax = ticks[ticks.length - 1];
  const X = (t) => m.l + ((t - xMin) / (xMax - xMin)) * (W - m.l - m.r);
  const Y = (v) => m.t + (1 - (v - yMin) / (yMax - yMin || 1)) * (H - m.t - m.b);

  const grid = ticks
    .map(
      (t) => `<line x1="${m.l}" x2="${W - m.r}" y1="${Y(t)}" y2="${Y(t)}" class="grid"/>
      <text x="${m.l - 6}" y="${Y(t) + 4}" text-anchor="end" class="axis">${fmtNum(t)}</text>`
    )
    .join('');

  const xLabels = [];
  const fmt = (t) => new Date(t).toLocaleDateString(undefined, { day: 'numeric', month: 'short' });
  xLabels.push(`<text x="${m.l}" y="${H - 6}" class="axis">${fmt(xMin)}</text>`);
  xLabels.push(`<text x="${W - m.r}" y="${H - 6}" text-anchor="end" class="axis">${fmt(xMax)}</text>`);

  const path = pts.map((p, i) => `${i ? 'L' : 'M'}${X(xs[i]).toFixed(1)},${Y(p.y).toFixed(1)}`).join(' ');
  const dots = pts
    .map((p, i) => `<circle cx="${X(xs[i])}" cy="${Y(p.y)}" r="4" fill="${color}" class="dot"/>`)
    .join('');

  el.innerHTML = `
    <div class="chart-wrap">
      <svg viewBox="0 0 ${W} ${H}" width="100%" height="${H}" role="img" aria-label="Progress chart">
        ${grid}
        ${xLabels.join('')}
        <path d="${path}" fill="none" stroke="${color}" stroke-width="2" stroke-linejoin="round" stroke-linecap="round"/>
        ${dots}
        <line class="crosshair" x1="0" x2="0" y1="${m.t}" y2="${H - m.b}" style="display:none"/>
        <circle class="hl" r="6" fill="${color}" style="display:none"/>
        <rect x="${m.l}" y="0" width="${W - m.l - m.r}" height="${H}" fill="transparent" class="hit"/>
      </svg>
      <div class="tooltip" style="display:none"></div>
    </div>`;

  const svg = el.querySelector('svg');
  const tip = el.querySelector('.tooltip');
  const cross = el.querySelector('.crosshair');
  const hl = el.querySelector('.hl');
  const show = (evt) => {
    const rect = svg.getBoundingClientRect();
    const cx = ((evt.clientX - rect.left) / rect.width) * W;
    let best = 0;
    let bestD = Infinity;
    xs.forEach((t, i) => {
      const d = Math.abs(X(t) - cx);
      if (d < bestD) {
        bestD = d;
        best = i;
      }
    });
    const p = pts[best];
    const px = X(xs[best]);
    const py = Y(p.y);
    cross.setAttribute('x1', px);
    cross.setAttribute('x2', px);
    cross.style.display = '';
    hl.setAttribute('cx', px);
    hl.setAttribute('cy', py);
    hl.style.display = '';
    tip.innerHTML = `<strong>${fmtNum(p.y)}${unit ? ' ' + esc(unit) : ''}</strong><br>${fmtDate(p.date)}${
      p.note ? `<br><span class="muted">${esc(p.note)}</span>` : ''
    }`;
    tip.style.display = 'block';
    const left = (px / W) * rect.width;
    tip.style.left = `${Math.min(Math.max(left, 60), rect.width - 60)}px`;
    tip.style.top = `${(py / H) * rect.height}px`;
  };
  const hide = () => {
    tip.style.display = 'none';
    cross.style.display = 'none';
    hl.style.display = 'none';
  };
  svg.addEventListener('pointerdown', show);
  svg.addEventListener('pointermove', (e) => {
    if (e.pointerType === 'mouse' || e.buttons) show(e);
  });
  svg.addEventListener('pointerleave', (e) => {
    if (e.pointerType === 'mouse') hide();
  });
}

/** bars: [{ label, value, title }] */
export function barChart(el, bars, { height = 110, color = 'var(--accent)' } = {}) {
  const W = Math.max(280, el.clientWidth || 340);
  const H = height;
  const m = { t: 16, b: 20, l: 4, r: 4 };
  const max = Math.max(1, ...bars.map((b) => b.value));
  const bw = (W - m.l - m.r) / bars.length;
  const inner = Math.max(4, bw - 6);
  const rects = bars
    .map((b, i) => {
      const h = (b.value / max) * (H - m.t - m.b);
      const x = m.l + i * bw + (bw - inner) / 2;
      const y = H - m.b - h;
      return `<g><title>${esc(b.title || '')}</title>
        ${b.value ? `<rect x="${x}" y="${y}" width="${inner}" height="${h}" rx="4" fill="${color}"/>` : `<rect x="${x}" y="${H - m.b - 2}" width="${inner}" height="2" rx="1" class="zero"/>`}
        ${b.value ? `<text x="${x + inner / 2}" y="${y - 4}" text-anchor="middle" class="axis">${b.value}</text>` : ''}
        <text x="${x + inner / 2}" y="${H - 5}" text-anchor="middle" class="axis">${esc(b.label)}</text></g>`;
    })
    .join('');
  el.innerHTML = `<svg viewBox="0 0 ${W} ${H}" width="100%" height="${H}" role="img" aria-label="Sessions per week">${rects}</svg>`;
}
