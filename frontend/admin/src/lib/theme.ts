import { create } from 'zustand';

type Theme = 'dark' | 'light';
const initial = (): Theme => {
  try {
    const t = localStorage.getItem('sw.theme');
    if (t === 'dark' || t === 'light') return t;
  } catch { /* ignore */ }
  return matchMedia('(prefers-color-scheme: light)').matches ? 'light' : 'dark';
};
const apply = (t: Theme) => document.documentElement.setAttribute('data-theme', t);

export const useTheme = create<{ theme: Theme; toggle: () => void }>((set, get) => ({
  theme: initial(),
  toggle: () => {
    const t: Theme = get().theme === 'dark' ? 'light' : 'dark';
    apply(t);
    try { localStorage.setItem('sw.theme', t); } catch { /* ignore */ }
    set({ theme: t });
  },
}));
apply(useTheme.getState().theme);
