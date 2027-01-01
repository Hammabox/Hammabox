import { CalendarPlus, MessageCircle, QrCode, UserCheck, UserPlus } from 'lucide-react'
import { useState } from 'react'
import { Arrivee } from './Jour'
import { argent, heureFr, isoJour, jourFr, plus } from './outils'
import { FormPatient } from './Patients'
import { NouveauRdv } from './Planning'
import { ScanQr } from './Qr'
import type { Caisse, Rdv, Visite } from './types'
import { Allergies, Erreur, useDonnees, useMoi, WhatsApp } from './ui'

export function Accueil({ ouvrir, voir }: { ouvrir: (id: string) => void; voir: (e: 'jour' | 'planning' | 'bilan' | 'caisse') => void }) {
  const { moi } = useMoi()
  const medecin = moi.role !== 'secretaire'
  const j = isoJour(), demain = plus(j, 1)
  const visites = useDonnees<Visite[]>('visites_du_jour', { p_jour: j }, 15000)
  const rdv = useDonnees<Rdv[]>('rdv_liste', { du: j, au: plus(j, Math.max(1, moi.parametres.rappel_jours)) }, 30000)
  const caisse = useDonnees<Caisse>('caisse_du_jour', {}, 15000)
  const [modale, setModale] = useState<'arrivee' | 'patient' | 'rdv' | 'qr' | null>(null)
  const fermer = () => setModale(null)
  const v = visites.data ?? []
  const attente = v.filter((x) => !x.ausculte_le && !x.annulee_le)
  const faites = v.filter((x) => x.ausculte_le)
  // Un admin voit tout le cabinet, mais « son » prochain patient reste le sien.
  const prochain = medecin ? attente.find((x) => x.medecin_id === moi.id) : attente[0]
  const prevus = (rdv.data ?? []).filter((r) => r.statut === 'prevu')
  const aujourdhui = prevus.filter((r) => r.jour === j)
  const rappels = prevus.filter((r) => r.jour >= demain)
  const attendu = faites.reduce((s, x) => s + x.honoraires, 0)
  return (
    <>
      <header className="titre"><div><h1>Bonjour, {moi.nom || moi.email}</h1><p>{jourFr(j)}</p></div></header>
      <Erreur>{visites.erreur || rdv.erreur || caisse.erreur}</Erreur>
      <div className="actions">
        <button onClick={() => setModale('qr')}><QrCode />Scanner une carte</button>
        <button onClick={() => setModale('arrivee')}><UserCheck />Arrivée d’un patient</button>
        <button onClick={() => setModale('rdv')}><CalendarPlus />Nouveau rendez-vous</button>
        <button onClick={() => setModale('patient')}><UserPlus />Nouveau patient</button>
      </div>
      <div className="chiffres">
        <button onClick={() => voir('jour')}><span>En attente</span><strong>{attente.length}</strong></button>
        <button onClick={() => voir('jour')}><span>Auscultés</span><strong>{faites.length}</strong></button>
        <button onClick={() => voir('planning')}><span>Rendez-vous à venir aujourd’hui</span><strong>{aujourdhui.length}</strong></button>
        {medecin
          ? <button className="fort" onClick={() => voir('bilan')}><span>Travail du jour</span><strong>{argent(attendu)}</strong></button>
          : <button className="fort" onClick={() => voir('caisse')}><span>Encaissé aujourd’hui</span><strong>{argent(caisse.data?.total ?? 0)}</strong></button>}
      </div>
      <div className="colonnes">
        <section><h2>Prochain patient</h2>
          {prochain ? <div className="carte">
            <h3>{prochain.patient}</h3>
            <p>Arrivé à {heureFr(prochain.arrivee)}, {prochain.rdv_id ? 'avec' : 'sans'} rendez-vous{!medecin && ` · ${prochain.medecin}`}</p>
            {prochain.maladie && <p>{prochain.maladie}</p>}
            <Allergies texte={prochain.allergies} />
            <div className="boutons"><button className="principal" onClick={() => ouvrir(prochain.patient_id)}>Ouvrir la fiche</button>
              <button onClick={() => voir('jour')}>Salle d’attente</button></div>
          </div> : <p className="vide">Personne en salle d’attente.</p>}
        </section>
        <section><h2><MessageCircle /> Rappels à envoyer</h2>
          {rdv.data && !rappels.length && <p className="vide">Aucun rendez-vous dans les prochains jours.</p>}
          <ul className="liste">{rappels.map((r) => <li key={r.id} className="ligne">
            <span><b>{r.patient}</b><small>{jourFr(r.jour, { weekday: 'long', day: 'numeric' })} à {r.heure} · {r.medecin}</small></span>
            <WhatsApp rdv={r} /></li>)}</ul>
        </section>
      </div>
      {modale === 'qr' && <ScanQr fermer={fermer} ouvrir={ouvrir} />}
      {modale === 'arrivee' && <Arrivee fermer={fermer} />}
      {modale === 'rdv' && <NouveauRdv jour={j} fermer={fermer} />}
      {modale === 'patient' && <FormPatient fermer={fermer} fini={(p) => ouvrir(p.id)} />}
    </>
  )
}
