import { useEffect, useState } from 'react';
import { formatLocalDate } from './streak';

/** Today's local date, re-evaluated every 30s so a window left open past midnight rolls over. */
export function useToday(): string {
  const [d, setD] = useState(() => formatLocalDate(new Date()));
  useEffect(() => {
    const id = window.setInterval(() => {
      const n = formatLocalDate(new Date());
      setD((cur) => (cur === n ? cur : n));
    }, 30000);
    const onFocus = () => setD(formatLocalDate(new Date()));
    window.addEventListener('focus', onFocus);
    document.addEventListener('visibilitychange', onFocus);
    return () => {
      window.clearInterval(id);
      window.removeEventListener('focus', onFocus);
      document.removeEventListener('visibilitychange', onFocus);
    };
  }, []);
  return d;
}
