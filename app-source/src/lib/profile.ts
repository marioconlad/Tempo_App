/** Personal details, kept on this Mac only. `name` is the one Tempo uses (greeting on Home). */
export interface Profile {
  emoji: string;
  name: string;
  fullName: string;
  role: string;
  city: string;
  languages: string;
  goals: string;
  about: string;
}
const KEY = 'tempo_profile_v1';
const EMPTY: Profile = { emoji: '', name: '', fullName: '', role: '', city: '', languages: '', goals: '', about: '' };

export const loadProfile = (): Profile => {
  try {
    const p = { ...EMPTY, ...(JSON.parse(localStorage.getItem(KEY) || '{}') as Partial<Profile>) };
    if (!p.name) p.name = localStorage.getItem('tempo_user_name') || '';
    return p;
  } catch {
    return { ...EMPTY };
  }
};
export const saveProfile = (p: Profile) => {
  try {
    localStorage.setItem(KEY, JSON.stringify(p));
    if (p.name.trim()) localStorage.setItem('tempo_user_name', p.name.trim());
    else localStorage.removeItem('tempo_user_name');
    window.dispatchEvent(new CustomEvent('tempo-profile'));
  } catch { /* ignore */ }
};
