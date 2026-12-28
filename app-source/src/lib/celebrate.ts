/** A ✅ in the middle and 🎉 popping out around it. Used when a project is archived. */
export function celebrate(emojis = ['🎉', '🎉', '🎊', '✨']) {
  if (typeof document === 'undefined') return;
  const reduce = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
  const check = document.createElement('div');
  check.className = 'tempo-check';
  check.textContent = '✅';
  document.body.appendChild(check);
  window.setTimeout(() => check.remove(), 1600);
  if (reduce) return;
  const cx = window.innerWidth / 2;
  const cy = window.innerHeight * 0.45;
  for (let i = 0; i < 18; i++) {
    const el = document.createElement('div');
    el.className = 'tempo-pop';
    el.textContent = emojis[i % emojis.length];
    const a = (Math.PI * 2 * i) / 18 + Math.random() * 0.4;
    const r = 160 + Math.random() * 220;
    el.style.left = cx - 15 + 'px';
    el.style.top = cy - 15 + 'px';
    el.style.setProperty('--dx', `${Math.cos(a) * r}px`);
    el.style.setProperty('--dy', `${Math.sin(a) * r - 60}px`);
    el.style.setProperty('--rot', `${Math.round(Math.random() * 120 - 60)}deg`);
    el.style.animationDelay = `${Math.random() * 120}ms`;
    el.style.fontSize = `${22 + Math.round(Math.random() * 16)}px`;
    document.body.appendChild(el);
    window.setTimeout(() => el.remove(), 1900);
  }
}
