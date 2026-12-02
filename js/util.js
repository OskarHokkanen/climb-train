// Small shared helpers

export const uid = () =>
  Date.now().toString(36) + Math.random().toString(36).slice(2, 8);

export const esc = (s) =>
  String(s ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');

export const $ = (sel, root = document) => root.querySelector(sel);
export const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];

export const clone = (o) => JSON.parse(JSON.stringify(o));

export const num = (v, fallback = 0) => {
  if (v === '' || v === null || v === undefined) return fallback;
  const n = parseFloat(String(v).replace(',', '.'));
  return Number.isFinite(n) ? n : fallback;
};

export const fmtNum = (n, digits = 1) => {
  if (n === null || n === undefined || !Number.isFinite(n)) return '–';
  const r = Math.round(n * 10 ** digits) / 10 ** digits;
  return String(r);
};

export const fmtKg = (w) => {
  const n = num(w, 0);
  if (n > 0) return `+${fmtNum(n)} kg`;
  if (n < 0) return `${fmtNum(n)} kg`;
  return 'BW';
};

export const fmtSecs = (s) => {
  s = Math.max(0, Math.round(s));
  const m = Math.floor(s / 60);
  const r = s % 60;
  return m ? `${m}:${String(r).padStart(2, '0')}` : `${r}s`;
};

export const fmtClock = (s) => {
  s = Math.max(0, Math.ceil(s));
  const m = Math.floor(s / 60);
  const r = s % 60;
  return `${m}:${String(r).padStart(2, '0')}`;
};

export const fmtDuration = (sec) => {
  sec = Math.round(sec || 0);
  const h = Math.floor(sec / 3600);
  const m = Math.floor((sec % 3600) / 60);
  return h ? `${h} h ${m} min` : `${m} min`;
};

export const fmtDate = (iso, opts = { day: 'numeric', month: 'short', year: 'numeric' }) =>
  new Date(iso).toLocaleDateString(undefined, opts);

export const fmtDateShort = (iso) =>
  new Date(iso).toLocaleDateString(undefined, { day: 'numeric', month: 'short' });

export const todayISO = () => {
  const d = new Date();
  d.setMinutes(d.getMinutes() - d.getTimezoneOffset());
  return d.toISOString().slice(0, 10);
};

export const daysBetween = (a, b) =>
  Math.round((new Date(b) - new Date(a)) / 86400000);

// Start of ISO week (Monday) for a date
export const weekStart = (date) => {
  const d = new Date(date);
  d.setHours(0, 0, 0, 0);
  const day = (d.getDay() + 6) % 7;
  d.setDate(d.getDate() - day);
  return d;
};

// ---- YouTube ----
export function parseYouTube(url) {
  if (!url) return null;
  try {
    const u = new URL(url.trim());
    let id = null;
    const host = u.hostname.replace(/^www\.|^m\./, '');
    if (host === 'youtu.be') id = u.pathname.slice(1).split('/')[0];
    else if (host.endsWith('youtube.com') || host.endsWith('youtube-nocookie.com')) {
      if (u.pathname === '/watch') id = u.searchParams.get('v');
      else {
        const m = u.pathname.match(/^\/(embed|shorts|live|v)\/([^/?#]+)/);
        if (m) id = m[2];
      }
    }
    if (!id || !/^[\w-]{6,}$/.test(id)) return null;
    let start = 0;
    const t = u.searchParams.get('t') || u.searchParams.get('start');
    if (t) {
      if (/^\d+$/.test(t)) start = parseInt(t, 10);
      else {
        const mm = t.match(/(?:(\d+)h)?(?:(\d+)m)?(?:(\d+)s)?/);
        if (mm) start = (+mm[1] || 0) * 3600 + (+mm[2] || 0) * 60 + (+mm[3] || 0);
      }
    }
    return { id, start };
  } catch {
    return null;
  }
}

export function videoEmbed(url) {
  const yt = parseYouTube(url);
  if (yt) {
    const src = `https://www.youtube-nocookie.com/embed/${yt.id}?playsinline=1&rel=0${
      yt.start ? `&start=${yt.start}` : ''
    }`;
    return `<div class="video"><iframe src="${src}" title="Video" loading="lazy"
      referrerpolicy="strict-origin-when-cross-origin"
      allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
      allowfullscreen></iframe></div>
      <a class="small-link" href="${esc(url)}" target="_blank" rel="noopener">Open in YouTube ↗</a>`;
  }
  if (url) {
    return `<a class="btn ghost full" href="${esc(url)}" target="_blank" rel="noopener">Open video link ↗</a>`;
  }
  return '';
}

// ---- Images: resize uploaded photos so storage stays small ----
export function resizeImage(file, max = 900, quality = 0.82) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = reject;
    reader.onload = () => {
      const img = new Image();
      img.onerror = reject;
      img.onload = () => {
        // Keep animated GIFs as-is (canvas would freeze them) if they are small enough
        if (file.type === 'image/gif' && file.size < 1.5 * 1024 * 1024) {
          resolve(reader.result);
          return;
        }
        const scale = Math.min(1, max / Math.max(img.width, img.height));
        const c = document.createElement('canvas');
        c.width = Math.round(img.width * scale);
        c.height = Math.round(img.height * scale);
        const ctx = c.getContext('2d');
        ctx.fillStyle = '#fff';
        ctx.fillRect(0, 0, c.width, c.height);
        ctx.drawImage(img, 0, 0, c.width, c.height);
        resolve(c.toDataURL('image/jpeg', quality));
      };
      img.src = reader.result;
    };
    reader.readAsDataURL(file);
  });
}

// ---- Files: share (iOS) or download ----
export async function saveFile(filename, text, mime) {
  const blob = new Blob([text], { type: mime });
  try {
    const file = new File([blob], filename, { type: mime });
    if (navigator.canShare && navigator.canShare({ files: [file] })) {
      await navigator.share({ files: [file], title: filename });
      return true;
    }
  } catch (e) {
    if (e && e.name === 'AbortError') return false;
  }
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 5000);
  return true;
}
