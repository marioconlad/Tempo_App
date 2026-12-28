import { idbGet, idbPut } from './projectStore';

/**
 * Pictures in notes are kept on this Mac (IndexedDB), not inside the note text, so notes stay small.
 * In the text a picture is <img data-img="img_…">; its address is filled in when the note opens.
 */
const urls = new Map<string, string>();

/** Shrink big pictures (longest side 1800 px) before keeping them. */
const shrink = (file: Blob): Promise<Blob> =>
  new Promise((res) => {
    if (!/^image\/(png|jpe?g|webp|bmp)$/i.test(file.type)) return res(file);
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      const max = 1800;
      const k = Math.min(1, max / Math.max(img.naturalWidth, img.naturalHeight));
      if (k === 1 && file.size < 1.5e6) {
        URL.revokeObjectURL(url);
        return res(file);
      }
      const c = document.createElement('canvas');
      c.width = Math.round(img.naturalWidth * k);
      c.height = Math.round(img.naturalHeight * k);
      c.getContext('2d')!.drawImage(img, 0, 0, c.width, c.height);
      URL.revokeObjectURL(url);
      const png = /png/i.test(file.type);
      c.toBlob((b) => res(b || file), png ? 'image/png' : 'image/jpeg', 0.86);
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      res(file);
    };
    img.src = url;
  });

export async function storeImage(file: Blob): Promise<{ id: string; url: string }> {
  const blob = await shrink(file);
  const id = 'img_' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
  await idbPut(id, { blob, text: '' });
  const url = URL.createObjectURL(blob);
  urls.set(id, url);
  return { id, url };
}

export async function imageUrl(id: string): Promise<string | null> {
  if (urls.has(id)) return urls.get(id)!;
  const v = await idbGet(id).catch(() => undefined);
  if (!v?.blob) return null;
  const url = URL.createObjectURL(v.blob);
  urls.set(id, url);
  return url;
}

/** Fill in the pictures of a note after it is shown. */
export async function hydrateImages(root: HTMLElement) {
  const imgs = Array.from(root.querySelectorAll<HTMLImageElement>('img[data-img]'));
  for (const img of imgs) {
    const u = await imageUrl(img.dataset.img!);
    if (u) img.src = u;
    else img.alt = 'Picture not on this Mac';
  }
}

/** The note text to save: picture addresses are temporary, so they are left out. */
export function htmlForSave(root: HTMLElement): string {
  if (!root.querySelector('img[data-img]')) return root.innerHTML;
  const c = root.cloneNode(true) as HTMLElement;
  c.querySelectorAll<HTMLImageElement>('img[data-img]').forEach((i) => i.removeAttribute('src'));
  return c.innerHTML;
}

/** Pictures written into the page itself (for printing). */
export async function inlineImages(root: HTMLElement) {
  for (const img of Array.from(root.querySelectorAll<HTMLImageElement>('img[data-img]'))) {
    const v = await idbGet(img.dataset.img!).catch(() => undefined);
    if (!v?.blob) continue;
    img.src = await new Promise<string>((res) => {
      const r = new FileReader();
      r.onload = () => res(String(r.result));
      r.readAsDataURL(v.blob);
    });
  }
}
