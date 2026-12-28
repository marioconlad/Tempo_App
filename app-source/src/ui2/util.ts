import { useEffect, useState } from 'react';

export const pad = (n: number) => String(n).padStart(2, '0');
export const iso = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
export const addDays = (date: string, n: number) => {
  const d = new Date(date + 'T12:00:00');
  d.setDate(d.getDate() + n);
  return iso(d);
};
export const mondayOf = (date: string) => {
  const d = new Date(date + 'T12:00:00');
  const w = (d.getDay() + 6) % 7;
  d.setDate(d.getDate() - w);
  return iso(d);
};

export const COVER_KINDS = ['mountain', 'sea', 'city', 'city2', 'forest', 'dusk'];
/** New banners: drawn from the project's own colour. */
export const COLOR_KINDS = ['aurora', 'waves', 'dunes', 'rings', 'stripes'];

const hex3 = (h: string) => { const m = /^#?([0-9a-f]{6})$/i.exec(h || ''); const v = m ? m[1] : '8E8E93'; return [0, 2, 4].map((i) => parseInt(v.slice(i, i + 2), 16)); };
/** Mix a colour with white (t = 0..1 toward white) or black (t < 0). */
const mixHex = (h: string, t: number) => {
  const c = hex3(h);
  const to = t >= 0 ? 255 : 0; const a = Math.abs(t);
  return '#' + c.map((v) => Math.round(v + (to - v) * a).toString(16).padStart(2, '0')).join('');
};
const hash = (str: string) => Math.abs([...str].reduce((n, ch) => (n * 31 + ch.charCodeAt(0)) | 0, 7));

/** Banner drawn in the project colour (Things / Notion feel: soft, flat, a little depth). */
export function colorCoverSvg(kind: string, color: string): string {
  const id = 'c' + hash(kind + color);
  const c0 = mixHex(color, 0.82), c1 = mixHex(color, 0.55), c2 = mixHex(color, 0.25), c3 = color, c4 = mixHex(color, -0.25);
  const bgGrad = `<defs><linearGradient id="${id}" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="${mixHex(color, 0.7)}"/><stop offset="1" stop-color="${mixHex(color, 0.9)}"/></linearGradient><filter id="${id}b" x="-20%" y="-60%" width="140%" height="220%"><feGaussianBlur stdDeviation="38"/></filter></defs>`;
  let art = '';
  if (kind === 'aurora') {
    const alt = mixHex(color, 0.1);
    art = `<rect width="1200" height="210" fill="url(#${id})"/><g filter="url(#${id}b)"><ellipse cx="200" cy="60" rx="260" ry="90" fill="${c3}" opacity=".75"/><ellipse cx="620" cy="170" rx="300" ry="80" fill="${c1}"/><ellipse cx="1000" cy="40" rx="260" ry="90" fill="${alt}" opacity=".7"/><ellipse cx="860" cy="190" rx="200" ry="60" fill="${c4}" opacity=".45"/></g>`;
  } else if (kind === 'waves') {
    art = `<rect width="1200" height="210" fill="url(#${id})"/><path d="M0 90 C150 40 300 140 450 90 S750 40 900 90 S1100 130 1200 80 V210 H0z" fill="${c1}" opacity=".7"/><path d="M0 120 C150 80 300 170 450 125 S750 80 900 125 S1100 160 1200 115 V210 H0z" fill="${c2}" opacity=".85"/><path d="M0 155 C150 125 300 190 450 160 S750 125 900 160 S1100 185 1200 150 V210 H0z" fill="${c3}"/>`;
  } else if (kind === 'dunes') {
    art = `<rect width="1200" height="210" fill="url(#${id})"/><circle cx="930" cy="62" r="34" fill="#fff" opacity=".75"/><path d="M0 140 Q200 70 420 130 T800 110 T1200 120 V210 H0z" fill="${c1}"/><path d="M0 170 Q260 110 520 165 T1000 150 T1200 160 V210 H0z" fill="${c2}"/><path d="M0 195 Q300 150 620 190 T1200 185 V210 H0z" fill="${c3}"/>`;
  } else if (kind === 'rings') {
    art = `<rect width="1200" height="210" fill="url(#${id})"/><g fill="none" stroke="${c3}" stroke-width="2"><circle cx="980" cy="105" r="40" opacity=".9"/><circle cx="980" cy="105" r="80" opacity=".65"/><circle cx="980" cy="105" r="125" opacity=".45"/><circle cx="980" cy="105" r="175" opacity=".3"/><circle cx="980" cy="105" r="230" opacity=".2"/></g><circle cx="980" cy="105" r="22" fill="${c3}"/><circle cx="250" cy="150" r="60" fill="${c1}" opacity=".6"/><circle cx="330" cy="70" r="26" fill="${c2}" opacity=".8"/>`;
  } else {
    const bars = Array.from({ length: 14 }, (_, i) => { const x = 60 + i * 84; const h = 60 + ((i * 47) % 110); return `<rect x="${x}" y="${210 - h}" width="48" height="${h}" rx="6" fill="${[c1, c2, c3][i % 3]}" opacity="${0.55 + (i % 4) * 0.12}"/>`; }).join('');
    art = `<rect width="1200" height="210" fill="url(#${id})"/>${bars}`;
  }
  return `<svg viewBox="0 0 1200 210" preserveAspectRatio="xMidYMid slice" aria-hidden="true">${bgGrad}${art}</svg>`;
}
export const bannerSvg = (kind: string, color: string) => (COLOR_KINDS.includes(kind) ? colorCoverSvg(kind, color) : coverSvg(kind));
/** Without a choice from Dario, each project gets a banner in its own colour. */
export const defaultBanner = (id: string) => COLOR_KINDS[hash(id) % COLOR_KINDS.length];

export function coverSvg(kind: string): string {
  const sky = ({mountain:['#F6C9A0','#F2E3C6'],sea:['#BFE3F2','#EAF6FA'],city:['#F4D7A8','#F8EBD0'],city2:['#B9CCEB','#E8EEF9'],forest:['#CFE8DC','#F0F7F2'],dusk:['#C9B8EA','#F1E8F8']} as Record<string,string[]>)[kind] || ['#E5E5EA','#F5F5F7'];
 const g=`<defs><linearGradient id="sk${kind}" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${sky[0]}"/><stop offset="1" stop-color="${sky[1]}"/></linearGradient></defs><rect width="1200" height="210" fill="url(#sk${kind})"/><circle cx="900" cy="60" r="26" fill="#fff" opacity=".7"/>`;
 const art = ({
  mountain:`<polygon points="0,210 0,150 180,90 300,140 520,40 700,130 860,80 1020,140 1200,100 1200,210" fill="#9C5B4C" opacity=".55"/><polygon points="0,210 0,180 220,120 400,170 620,70 820,170 1000,120 1200,170 1200,210" fill="#B23A2E"/><polygon points="540,40 620,70 520,95" fill="#fff" opacity=".85"/><path d="M0 195 q60-18 120 0 t120 0 t120 0 t120 0 t120 0 t120 0 t120 0 t120 0 t120 0 t120 0 V210 H0z" fill="#9CC7D8"/>`,
  sea:`<path d="M0 120 q100-30 200 0 t200 0 t200 0 t200 0 t200 0 t200 0 V210 H0z" fill="#6FB6D6"/><path d="M0 150 q100-26 200 0 t200 0 t200 0 t200 0 t200 0 t200 0 V210 H0z" fill="#3F93BE"/><path d="M0 180 q100-22 200 0 t200 0 t200 0 t200 0 t200 0 t200 0 V210 H0z" fill="#2B77A3"/>`,
  city:`<g fill="#B88A5B" opacity=".9"><rect x="40" y="100" width="80" height="110"/><rect x="130" y="60" width="60" height="150"/><rect x="200" y="120" width="110" height="90"/><rect x="330" y="40" width="70" height="170"/><rect x="410" y="90" width="90" height="120"/><rect x="520" y="130" width="120" height="80"/><rect x="660" y="70" width="70" height="140"/><rect x="750" y="110" width="100" height="100"/><rect x="870" y="50" width="60" height="160"/><rect x="950" y="120" width="120" height="90"/><rect x="1090" y="90" width="80" height="120"/></g><g fill="#F7E6C4" opacity=".8">${Array.from({length:40},(_: unknown, i: number)=>`<rect x="${50+(i*29)%1120}" y="${70+(i*37)%110}" width="6" height="8"/>`).join('')}</g>`,
  city2:`<g fill="#5F78A8" opacity=".85"><rect x="60" y="80" width="70" height="130"/><rect x="150" y="30" width="50" height="180"/><rect x="220" y="100" width="100" height="110"/><rect x="340" y="60" width="60" height="150"/><rect x="420" y="120" width="120" height="90"/><rect x="560" y="20" width="56" height="190"/><rect x="640" y="90" width="100" height="120"/><rect x="760" y="50" width="70" height="160"/><rect x="850" y="110" width="110" height="100"/><rect x="980" y="70" width="60" height="140"/><rect x="1060" y="120" width="100" height="90"/></g>`,
  forest:`<g fill="#5BA37C">${Array.from({length:18},(_: unknown, i: number)=>{const x=30+i*66,h=70+(i*53)%70;return `<polygon points="${x},210 ${x+30},${210-h} ${x+60},210"/>`}).join('')}</g><g fill="#3E8760">${Array.from({length:14},(_: unknown, i: number)=>{const x=10+i*86,h=50+(i*41)%60;return `<polygon points="${x},210 ${x+32},${210-h} ${x+64},210"/>`}).join('')}</g>`,
  dusk:`<polygon points="0,210 0,170 200,140 420,175 640,125 880,170 1200,140 1200,210" fill="#7E67B5"/><polygon points="0,210 0,190 260,170 520,195 800,165 1200,195 1200,210" fill="#5A4A92"/>`} as Record<string,string>)[kind] || '';
 return `<svg viewBox="0 0 1200 210" preserveAspectRatio="xMidYMid slice" aria-hidden="true">${g}${art}</svg>`;
}

export interface CoverSpec { kind?: string; img?: string }
const KEY = 'tempo_covers_v1';
const EVT = 'tempo-covers';
export const loadCovers = (): Record<string, CoverSpec> => {
  try { return JSON.parse(localStorage.getItem(KEY) || '{}') || {}; } catch { return {}; }
};
export const setCover = (catId: string, spec: CoverSpec) => {
  const all = loadCovers();
  all[catId] = spec;
  try { localStorage.setItem(KEY, JSON.stringify(all)); } catch { /* storage full */ }
  window.dispatchEvent(new Event(EVT));
};
export function useCovers() {
  const [c, setC] = useState(loadCovers);
  useEffect(() => {
    const h = () => setC(loadCovers());
    window.addEventListener(EVT, h);
    return () => window.removeEventListener(EVT, h);
  }, []);
  return c;
}
export const defaultKind = (id: string) => COVER_KINDS[Math.abs([...id].reduce((n, ch) => n * 31 + ch.charCodeAt(0), 7)) % COVER_KINDS.length];
