import { useSyncExternalStore } from 'react'

export type Theme = 'auto' | 'clair' | 'sombre'
const systeme = matchMedia('(prefers-color-scheme: dark)')
const lire = () => (localStorage.getItem('theme') ?? 'auto') as Theme
const effectif = () => { const t = lire(); return t === 'auto' ? (systeme.matches ? 'sombre' : 'clair') : t }
const abonnes = new Set<() => void>()

function appliquer() {
  document.documentElement.dataset.theme = effectif()
  abonnes.forEach((f) => f())
}
systeme.addEventListener('change', appliquer)
appliquer()

export function choisirTheme(t: Theme) { localStorage.setItem('theme', t); appliquer() }
const abonner = (f: () => void) => { abonnes.add(f); return () => { abonnes.delete(f) } }
export const useTheme = () => ({ choix: useSyncExternalStore(abonner, lire), sombre: useSyncExternalStore(abonner, effectif) === 'sombre' })
