import { useEffect, useRef, useState } from 'react'
import { heureFr } from './outils'
import { Erreur, useDonnees, useMoi } from './ui'

interface Attente { attente: number; appels: { ticket: number; medecin: string; le: string }[] }

/** Télé de la salle d'attente : des numéros, jamais de noms. */
export function Ecran({ sortir }: { sortir: () => void }) {
  const { moi } = useMoi()
  const { data, erreur } = useDonnees<Attente>('ecran_attente', {}, 4000)
  const [pret, setPret] = useState(false)
  const audio = useRef<AudioContext>(null)
  const dernier = useRef<string>(undefined)
  const [premier, ...suite] = data?.appels ?? []
  const cle = premier && `${premier.ticket} ${premier.le}`
  useEffect(() => {
    if (!data) return
    const nouveau = dernier.current !== undefined && cle && cle !== dernier.current
    dernier.current = cle ?? ''
    const a = audio.current
    if (!nouveau || !a) return
    for (const [i, hz] of [660, 880].entries()) {
      const o = a.createOscillator(), g = a.createGain(), t = a.currentTime + i * 0.35
      o.frequency.value = hz; g.gain.setValueAtTime(0.3, t); g.gain.exponentialRampToValueAtTime(0.001, t + 0.6)
      o.connect(g).connect(a.destination); o.start(t); o.stop(t + 0.6)
    }
  }, [data, cle])
  const demarrer = () => {
    audio.current = new AudioContext()
    void document.documentElement.requestFullscreen?.().catch(() => {})
    void navigator.wakeLock?.request('screen').catch(() => {})
    setPret(true)
  }
  return (
    <main className="ecran">
      <header><b>{moi.parametres.nom_cabinet}</b>{!pret && <span><button onClick={demarrer}>Plein écran avec son</button><button onClick={sortir}>Quitter</button></span>}</header>
      <Erreur>{erreur && 'Connexion perdue. Nouvel essai en cours…'}</Erreur>
      <div className="appel" key={cle} aria-live="polite">
        {premier ? <><p>Numéro</p><strong>{premier.ticket}</strong><p>{premier.medecin}</p></> : <p>Bienvenue. Votre numéro s’affichera ici.</p>}
      </div>
      <footer><span>{data?.attente ?? 0} en attente</span>{suite.map((a) => <span key={a.ticket}>N° <b>{a.ticket}</b> à {heureFr(a.le)}</span>)}</footer>
    </main>
  )
}
