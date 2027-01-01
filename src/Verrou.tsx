import { useEffect, useRef, useState } from 'react'

const CLE = 'expire'
/** Vrai si l'application a été laissée ouverte ou fermée plus longtemps que le délai. */
export const expire = () => { const t = Number(localStorage.getItem(CLE)); return t > 0 && Date.now() > t }
export const oublier = () => localStorage.removeItem(CLE)

/** Ferme la session après un temps sans activité, avec un avertissement une minute avant. */
export function Verrou({ minutes, sortir }: { minutes: number; sortir: () => void }) {
  const [alerte, setAlerte] = useState(false)
  const fin = useRef(sortir)
  fin.current = sortir
  useEffect(() => {
    let ecrit = 0
    const actif = () => {
      if (expire()) return fin.current()
      if (Date.now() - ecrit < 2000) return
      ecrit = Date.now()
      localStorage.setItem(CLE, String(ecrit + minutes * 60000))
      setAlerte(false)
    }
    const verifier = () => {
      if (expire()) fin.current()
      else setAlerte(Number(localStorage.getItem(CLE)) - Date.now() < 60000)
    }
    oublier(); actif()
    const t = setInterval(verifier, 5000)
    for (const e of ['pointerdown', 'keydown', 'wheel']) addEventListener(e, actif, { passive: true })
    document.addEventListener('visibilitychange', verifier)
    return () => {
      clearInterval(t)
      for (const e of ['pointerdown', 'keydown', 'wheel']) removeEventListener(e, actif)
      document.removeEventListener('visibilitychange', verifier)
    }
  }, [minutes])
  return alerte ? <p className="alerte verrou" role="alert">Fermeture de la session dans moins d’une minute. Touchez l’écran pour continuer.</p> : null
}
