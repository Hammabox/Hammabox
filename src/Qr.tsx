import { useEffect, useRef, useState } from 'react'
import { appel } from './api'
import type { Patient } from './types'
import { Champ, Erreur, Modale } from './ui'

async function trouver(reference: string) {
  const r = (await appel<Patient[]>('patients_chercher', { q: reference })).find((p) => p.reference === reference)
  if (!r) throw new Error(`Aucun patient avec la référence ${reference}`)
  return r.id
}

/** Lit le QR code avec la caméra (téléphone ou webcam) ou un lecteur USB, qui tape la référence comme un clavier. */
export function ScanQr({ ouvrir, fermer }: { ouvrir: (id: string) => void; fermer: () => void }) {
  const video = useRef<HTMLVideoElement>(null)
  const [camera, setCamera] = useState('')
  const [erreur, setErreur] = useState('')
  const suite = useRef(ouvrir)
  suite.current = ouvrir
  const ouvrirRef = async (texte: string) => {
    const ref = texte.trim().toUpperCase()
    if (!/^PAT-\d{6,}$/.test(ref)) throw new Error('Ce code n’est pas une carte patient du cabinet.')
    suite.current(await trouver(ref))
  }
  useEffect(() => {
    let flux: MediaStream | undefined, minuterie: ReturnType<typeof setTimeout>, fini = false, dernier = ''
    const toile = document.createElement('canvas')
    const ctx = toile.getContext('2d', { willReadFrequently: true })!
    void (async () => {
      try {
        const [{ default: jsQR }, f] = await Promise.all([import('jsqr'), navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' } })])
        flux = f
        if (fini) return f.getTracks().forEach((t) => t.stop())
        const v = video.current!
        v.srcObject = f
        await v.play()
        const lire = async () => {
          if (fini) return
          if (v.videoWidth) {
            const e = Math.min(1, 640 / v.videoWidth)
            toile.width = v.videoWidth * e; toile.height = v.videoHeight * e
            ctx.drawImage(v, 0, 0, toile.width, toile.height)
            const code = jsQR(ctx.getImageData(0, 0, toile.width, toile.height).data, toile.width, toile.height)?.data
            if (code && code !== dernier) {
              dernier = code
              try { await ouvrirRef(code); return } catch (x) { if (!fini) setErreur((x as Error).message) }
            }
          }
          minuterie = setTimeout(lire, 200)
        }
        void lire()
      } catch (x) {
        if (!fini) setCamera((x as Error).name === 'NotAllowedError' ? 'Accès à la caméra refusé. Autorisez-la dans les réglages de l’appareil.' : 'Aucune caméra disponible.')
      }
    })()
    return () => { fini = true; clearTimeout(minuterie); flux?.getTracks().forEach((t) => t.stop()) }
  }, [])
  return (
    <Modale titre="Scanner la carte du patient" fermer={fermer}>
      {camera ? <p className="alerte">{camera}</p> : <video ref={video} className="camera" muted playsInline />}
      <form onSubmit={(e) => { e.preventDefault(); setErreur(''); ouvrirRef(String(new FormData(e.currentTarget).get('ref'))).catch((x) => setErreur(x.message)) }}>
        <Champ nom="Ou tapez la référence (lecteur USB accepté)"><input name="ref" placeholder="PAT-000001" required autoFocus /></Champ>
        <Erreur>{erreur}</Erreur>
        <button>Ouvrir la fiche</button>
      </form>
    </Modale>
  )
}
