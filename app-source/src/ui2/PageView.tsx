import React from 'react';
import { useApp } from '../context/AppContext';
import { ProjectsView } from '../components/ProjectsView';
import { WellbeingView } from '../components/WellbeingView';
import { useLines } from '../lib/bookLines';
import { COLOR_KINDS, COVER_KINDS, bannerSvg, defaultBanner, setCover, useCovers } from './util';

const shrink = (file: File): Promise<string> =>
  new Promise((res, rej) => {
    const r = new FileReader();
    r.onerror = () => rej(new Error('read'));
    r.onload = () => {
      const img = new Image();
      img.onerror = () => rej(new Error('img'));
      img.onload = () => {
        const w = Math.min(1400, img.width), h = Math.round((img.height * w) / img.width);
        const c = document.createElement('canvas');
        c.width = w; c.height = h;
        c.getContext('2d')!.drawImage(img, 0, 0, w, h);
        res(c.toDataURL('image/jpeg', 0.82));
      };
      img.src = String(r.result);
    };
    r.readAsDataURL(file);
  });

/** Mind: the latest saved book line, big. Click shows the next one. */
const Quote: React.FC = () => {
  const lines = [...useLines()].sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  const [i, setI] = React.useState(0);
  React.useEffect(() => {
    const next = () => setI((x) => x + 1), first = () => setI(0);
    window.addEventListener('tempo-line-another', next);
    window.addEventListener('tempo-line-added', first);
    return () => { window.removeEventListener('tempo-line-another', next); window.removeEventListener('tempo-line-added', first); };
  }, []);
  if (!lines.length) return null;
  const l = lines[i % lines.length];
  return (
    <figure onClick={() => setI((x) => x + 1)} title={lines.length > 1 ? 'Click for the next line' : undefined} className="mt-6 mb-2 cursor-pointer select-text max-w-[1100px]">
      <blockquote className="text-[26px] leading-[1.25] font-bold tracking-tight" style={{ fontFamily: 'Helvetica Neue, Helvetica, Arial, sans-serif' }}>“{l.text}”</blockquote>
      {l.source && <figcaption className="mute text-[13px] mt-2">{l.source}</figcaption>}
    </figure>
  );
};

export const PageView: React.FC<{ mind?: boolean }> = ({ mind }) => {
  const { categories, selectedCategory, openCategoryModal } = useApp();
  const covers = useCovers();
  const [pick, setPick] = React.useState(false);
  const cat = categories.find((c) => c.id === selectedCategory);
  const spec = (cat && covers[cat.id]) || {};
  const kind = spec.kind || (cat ? defaultBanner(cat.id) : 'aurora');
  const tint = cat?.color || '#8E8E93';

  return (
    <div className="h-full overflow-y-auto">
      {cat ? (
        <div className="relative group">
          <div className="h-[170px] overflow-hidden" dangerouslySetInnerHTML={{ __html: spec.img ? `<img src="${spec.img}" alt="" style="width:100%;height:100%;object-fit:cover">` : bannerSvg(kind, tint) }} />
          <div className="absolute right-4 bottom-3 flex gap-2 opacity-0 group-hover:opacity-100 transition">
            <button type="button" onClick={() => setPick((p) => !p)} className="px-2.5 py-1 rounded-md text-[12px] bg-white/80 hover:bg-white text-black cursor-pointer">Change cover</button>
            <button type="button" onClick={() => openCategoryModal(cat)} className="px-2.5 py-1 rounded-md text-[12px] bg-white/80 hover:bg-white text-black cursor-pointer">Edit project</button>
          </div>
          {pick && (
            <div className="absolute right-4 bottom-12 z-10 p-3 rounded-lg bg-white dark:bg-[#2a2a2c] shadow-[0_8px_30px_rgba(0,0,0,.2)] flex items-center gap-2">
              {[...COLOR_KINDS, ...COVER_KINDS].map((k) => (
                <button key={k} type="button" onClick={() => { setCover(cat.id, { kind: k }); setPick(false); }} className="w-16 h-9 rounded overflow-hidden cursor-pointer ring-1 ring-black/10" dangerouslySetInnerHTML={{ __html: bannerSvg(k, tint) }} />
              ))}
              <label className="text-[12px] px-2 py-1 rounded hover:bg-black/5 cursor-pointer">Upload…
                <input type="file" accept="image/*" className="hidden" onChange={async (e) => { const f = e.target.files?.[0]; if (f) { try { setCover(cat.id, { img: await shrink(f) }); setPick(false); } catch { /* ignore */ } } }} />
              </label>
            </div>
          )}
        </div>
      ) : null}
      {mind && (
        <div className="px-10 pt-6">
          <h1 className="text-[34px] font-bold tracking-tight">🧠 Mind</h1>
          <Quote />
        </div>
      )}
      <div className={`px-10 pb-16 min-h-[70%] ${mind ? 'mind-min' : ''}`}>{mind ? <WellbeingView /> : <ProjectsView />}</div>
    </div>
  );
};
