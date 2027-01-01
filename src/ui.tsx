import { TriangleAlert } from 'lucide-react'
import { createContext, useCallback, useContext, useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react'
import { appel } from './api'
import { dateFr, jourFr, mobile, numeroWhatsApp, partager } from './outils'
import type { Medecin, Moi, Patient, Rdv } from './types'

export const Contexte = createContext<{ moi: Moi; rafraichir: () => Promise<void> }>(null!)
export const useMoi = () => useContext(Contexte)

/** Charge des données, les recharge à la demande et, si demandé, à intervalle régulier. */
export function useDonnees<T>(fn: string, args: Record<string, unknown> = {}, periode = 0) {
  const cle = JSON.stringify([fn, args])
  const [etat, setEtat] = useState<{ cle: string; data?: T; erreur?: string }>({ cle })
  const numero = useRef(0)
  const charger = useCallback(async () => {
    const n = ++numero.current
    const [f, a] = JSON.parse(cle)
    try {
      const data = await appel<T>(f, a)
      if (n === numero.current) setEtat({ cle, data })
    } catch (e) {
      if (n === numero.current) setEtat((s) => ({ cle, data: s.cle === cle ? s.data : undefined, erreur: (e as Error).message }))
    }
  }, [cle])
  useEffect(() => {
    void charger()
    if (!periode) return
    const t = setInterval(charger, periode)
    addEventListener('maj', charger)
    return () => { clearInterval(t); removeEventListener('maj', charger) }
  }, [charger, periode])
  return { data: etat.cle === cle ? etat.data : undefined, erreur: etat.cle === cle ? etat.erreur : undefined, charger }
}

/** Exécute une action en bloquant les doubles clics et en affichant l'erreur éventuelle. */
export function useAction() {
  const [occupe, setOccupe] = useState(false)
  const [erreur, setErreur] = useState('')
  const verrou = useRef(false)
  const lancer = async (f: () => Promise<unknown>) => {
    if (verrou.current) return
    verrou.current = true
    setOccupe(true); setErreur('')
    try { await f(); dispatchEvent(new Event('maj')) } catch (e) { setErreur((e as Error).message || String(e)) }
    verrou.current = false
    setOccupe(false)
  }
  return { occupe, erreur, lancer }
}

export const Erreur = ({ children }: { children?: ReactNode }) => children ? <p className="erreur" role="alert">{children}</p> : null

export function Modale({ titre, fermer, children }: { titre: string; fermer: () => void; children: ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null)
  useEffect(() => { const d = ref.current!; d.showModal(); return () => d.close() }, [])
  return (
    <dialog ref={ref} aria-label={titre} onCancel={(e) => { e.preventDefault(); fermer() }}>
      <header><h2>{titre}</h2><button type="button" className="discret" onClick={fermer}>Fermer</button></header>
      {children}
    </dialog>
  )
}

export function Formulaire({ bouton, envoyer, children }: { bouton: string; envoyer: (f: FormData) => Promise<unknown>; children: ReactNode }) {
  const { occupe, erreur, lancer } = useAction()
  const soumettre = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault()
    const f = new FormData(e.currentTarget)
    void lancer(() => envoyer(f))
  }
  return (
    <form onSubmit={soumettre}>
      {children}
      <Erreur>{erreur}</Erreur>
      <button className="principal" disabled={occupe}>{occupe ? 'Un instant…' : bouton}</button>
    </form>
  )
}

export const Champ = ({ nom, children }: { nom: string; children: ReactNode }) => <label className="champ"><span>{nom}</span>{children}</label>

export function ChoixMedecin() {
  const { moi } = useMoi()
  const { data, erreur } = useDonnees<Medecin[]>('medecins')
  if (!data) return <Erreur>{erreur}</Erreur>
  return (
    <Champ nom="Médecin">
      <select name="medecin" defaultValue={data.some((m) => m.id === moi.id) ? moi.id : data[0]?.id} required>
        {data.map((m) => <option key={m.id} value={m.id}>{m.nom}</option>)}
      </select>
    </Champ>
  )
}

export function ChoixPatient({ choisir }: { choisir: (p: Patient) => void }) {
  const [q, setQ] = useState('')
  const { data, erreur } = useDonnees<Patient[]>('patients_chercher', { q })
  return (
    <div>
      <Champ nom="Patient (nom, téléphone ou référence)">
        <input type="search" value={q} onChange={(e) => setQ(e.target.value)} autoFocus />
      </Champ>
      <Erreur>{erreur}</Erreur>
      <ul className="liste courte">
        {data?.map((p) => (
          <li key={p.id}><button type="button" className="ligne" onClick={() => choisir(p)}>
            <b>{p.prenom} {p.nom}</b><small>{p.reference} · {p.telephone || 'sans téléphone'}</small>
          </button></li>
        ))}
      </ul>
      {data?.length === 0 && <p className="vide">Aucun patient trouvé. Créez sa fiche dans Patients.</p>}
    </div>
  )
}

/** `null` : jamais renseigné. Texte vide : le médecin a noté qu'il n'y en a pas. La nuance compte. */
export function Allergies({ texte }: { texte: string | null }) {
  const { moi } = useMoi()
  if (moi.role === 'secretaire') return null
  if (texte === null) return <p className="aide">Allergies non renseignées.</p>
  return texte ? <p className="danger"><TriangleAlert />Allergies : {texte}</p> : <p className="aide">Aucune allergie connue.</p>
}

export function WhatsApp({ rdv }: { rdv: Rdv }) {
  const { moi } = useMoi()
  const { erreur, lancer } = useAction()
  const n = numeroWhatsApp(rdv.telephone)
  if (!n) return <small>Numéro invalide</small>
  const message = `Bonjour ${rdv.patient},\nNous vous rappelons votre rendez-vous le ${jourFr(rdv.jour)} à ${rdv.heure} avec ${rdv.medecin}.\n`
    + `En cas d’empêchement, merci de nous prévenir.\n${moi.parametres.nom_cabinet}`
  return <span className="droite">
    <a className="bouton" href={`https://wa.me/${n}?text=${encodeURIComponent(message)}`} target="_blank" rel="noreferrer"
      aria-label={`Rappeler ${rdv.patient} par WhatsApp`} onClick={() => lancer(() => appel('rdv_whatsapp', { p_id: rdv.id }))}>WhatsApp</a>
    {rdv.whatsapp_le && <small>ouvert le {dateFr(rdv.whatsapp_le)}</small>}
    <Erreur>{erreur}</Erreur>
  </span>
}

export function Apercu({ nom, blob }: { nom: string; blob: Blob }) {
  const [url, setUrl] = useState('')
  const { erreur, lancer } = useAction()
  useEffect(() => { const u = URL.createObjectURL(blob); setUrl(u); return () => URL.revokeObjectURL(u) }, [blob])
  const pdf = blob.type === 'application/pdf'
  if (!url) return null
  return <>
    {!pdf ? <img className="apercu" src={url} alt={nom} /> : !mobile && <iframe className="apercu" src={url} title={nom} />}
    <div className="boutons">{mobile
      ? <button type="button" className="principal" onClick={() => lancer(() => partager(nom, blob))}>Ouvrir, imprimer ou partager</button>
      : <a className="bouton" href={url} download={`${nom}.${pdf ? 'pdf' : blob.type.split('/')[1]}`}>Télécharger</a>}</div>
    <Erreur>{erreur}</Erreur>
  </>
}

/** Bouton qui fabrique un PDF puis l'affiche. */
export function BoutonPdf({ nom, texte, className, creer }: { nom: string; texte: string; className?: string; creer: () => Promise<Blob> }) {
  const [blob, setBlob] = useState<Blob>()
  const { occupe, erreur, lancer } = useAction()
  return <>
    <button type="button" className={className} disabled={occupe} onClick={() => lancer(async () => setBlob(await creer()))}>{texte}</button>
    <Erreur>{erreur}</Erreur>
    {blob && <Modale titre={nom} fermer={() => setBlob(undefined)}><Apercu nom={nom} blob={blob} /></Modale>}
  </>
}
