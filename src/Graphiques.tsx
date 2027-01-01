import { useEffect, useRef, useState } from 'react'

/** Colonnes d'une seule série. Détail au survol, au toucher et au clavier ; valeurs aussi en tableau. */
export function Barres({ titre, points, format }: { titre: string; points: { cle: string; nom: string; court: string; valeur: number }[]; format: (n: number) => string }) {
  const [actif, setActif] = useState<number | null>(null)
  const max = Math.max(...points.map((p) => p.valeur), 0)
  const sommet = points.findIndex((p) => p.valeur === max)
  return (
    <figure className="graphique">
      <figcaption><h3>{titre}</h3><output>{actif !== null && <>{points[actif].nom} : <b>{format(points[actif].valeur)}</b></>}</output></figcaption>
      <div className="barres" onPointerLeave={() => setActif(null)}>
        {points.map((p, i) => (
          <div key={p.cle} className="barre-case" tabIndex={0} role="img" aria-label={`${p.nom} : ${format(p.valeur)}`}
            onPointerEnter={() => setActif(i)} onPointerDown={() => setActif(i)} onFocus={() => setActif(i)} onBlur={() => setActif(null)}>
            <div className="barre-zone">{i === sommet && max > 0 && <span>{format(p.valeur)}</span>}
              <i style={{ height: `${max ? (p.valeur / max) * 82 : 0}%` }} /></div>
            <small>{p.court}</small>
          </div>))}
      </div>
      <details><summary>Voir les chiffres</summary><table><tbody>{points.map((p) => <tr key={p.cle}><th scope="row">{p.nom}</th><td>{format(p.valeur)}</td></tr>)}</tbody></table></details>
    </figure>
  )
}

export interface Serie { nom: string; valeurs: (number | null)[] }

/** Courbe dans le temps, une ou deux séries de même unité. */
export function Courbe({ titre, unite, dates, series }: { titre: string; unite: string; dates: string[]; series: Serie[] }) {
  const ref = useRef<SVGSVGElement>(null)
  const [l, setL] = useState(320)
  const [actif, setActif] = useState<number | null>(null)
  useEffect(() => {
    const o = new ResizeObserver(([e]) => setL(e.contentRect.width))
    o.observe(ref.current!)
    return () => o.disconnect()
  }, [])
  const H = 170, g = 40, d = 48, haut = 12, bas = 26
  const t = dates.map((x) => Date.parse(x)), t0 = t[0], t1 = t.at(-1)!
  const v = series.flatMap((s) => s.valeurs).filter((x) => x !== null)
  const marge = (Math.max(...v) - Math.min(...v)) * 0.15 || Math.max(...v) * 0.05
  const mn = Math.min(...v) - marge, mx = Math.max(...v) + marge
  const X = (i: number) => (t1 === t0 ? g + (l - g - d) / 2 : g + ((t[i] - t0) / (t1 - t0)) * (l - g - d))
  const Y = (n: number) => haut + (1 - (n - mn) / (mx - mn)) * (H - haut - bas)
  const nombre = (n: number) => n.toLocaleString('fr-FR', { maximumFractionDigits: 2 })
  const jour = (i: number) => new Date(t[i]).toLocaleDateString('fr-FR', { day: 'numeric', month: 'short', timeZone: 'Africa/Tunis' })
  const viser = (x: number) => setActif(t.reduce((a, _, i) => (Math.abs(X(i) - x) < Math.abs(X(a) - x) ? i : a), 0))
  return (
    <figure className="graphique">
      <figcaption><h3>{titre} <small>{unite}</small></h3>
        <output>{actif !== null && <>{jour(actif)} : <b>{series.map((s) => (s.valeurs[actif] === null ? '–' : nombre(s.valeurs[actif]!))).join(' / ')}</b></>}</output></figcaption>
      {series.length > 1 && <p className="legende">{series.map((s, k) => <span key={s.nom}><i className={`s${k}`} />{s.nom}</span>)}</p>}
      <svg ref={ref} height={H} role="img" aria-label={`${titre}, ${dates.length} mesures`}
        onPointerMove={(e) => viser(e.clientX - e.currentTarget.getBoundingClientRect().left)}
        onPointerDown={(e) => viser(e.clientX - e.currentTarget.getBoundingClientRect().left)} onPointerLeave={() => setActif(null)}>
        {[mn + marge, mx - marge].filter((n, i, a) => a.indexOf(n) === i).map((n) => <g key={n}>
          <line className="grille" x1={g} x2={l - d} y1={Y(n)} y2={Y(n)} /><text x={g - 6} y={Y(n) + 4} textAnchor="end">{nombre(n)}</text></g>)}
        <text x={X(0)} y={H - 6} textAnchor={t1 === t0 ? 'middle' : 'start'}>{jour(0)}</text>
        {t1 !== t0 && <text x={X(t.length - 1)} y={H - 6} textAnchor="end">{jour(t.length - 1)}</text>}
        {actif !== null && <line className="viseur" x1={X(actif)} x2={X(actif)} y1={haut} y2={H - bas} />}
        {series.map((s, k) => {
          const p = s.valeurs.flatMap((n, i) => (n === null ? [] : [{ x: X(i), y: Y(n), n, i }]))
          const fin = p.at(-1)
          return <g key={s.nom} className={`s${k}`}>
            <polyline points={p.map((q) => `${q.x},${q.y}`).join(' ')} />
            {p.filter((q) => q === fin || q.i === actif).map((q) => <circle key={q.i} cx={q.x} cy={q.y} r="5" />)}
            {fin && <text className="fin" x={fin.x + 9} y={fin.y + 4}>{nombre(fin.n)}</text>}
          </g>
        })}
      </svg>
    </figure>
  )
}
