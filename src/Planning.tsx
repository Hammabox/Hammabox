import { useState } from 'react'
import { appel } from './api'
import { isoJour, jourFr, plus, versDate } from './outils'
import type { Patient, Rdv } from './types'
import { Champ, ChoixMedecin, ChoixPatient, Erreur, Formulaire, Modale, useAction, useDonnees, WhatsApp } from './ui'

const lundi = (j: string) => plus(j, -((versDate(j).getUTCDay() + 6) % 7))

export function NouveauRdv({ jour, fermer }: { jour: string; fermer: () => void }) {
  const [p, setP] = useState<Patient>()
  return (
    <Modale titre="Nouveau rendez-vous" fermer={fermer}>
      {!p ? <ChoixPatient choisir={setP} /> : (
        <Formulaire bouton="Enregistrer le rendez-vous" envoyer={async (f) => {
          await appel('rdv_creer', { p_patient: p.id, p_medecin: f.get('medecin'), p_jour: f.get('jour'), p_heure: f.get('heure'), p_duree: Number(f.get('duree')), p_motif: f.get('motif') })
          fermer()
        }}>
          <p><b>{p.prenom} {p.nom}</b> · {p.reference}</p>
          <ChoixMedecin />
          <div className="deux">
            <Champ nom="Jour"><input name="jour" type="date" min={isoJour()} defaultValue={jour} required /></Champ>
            <Champ nom="Heure"><input name="heure" type="time" defaultValue="09:00" required /></Champ>
          </div>
          <Champ nom="Durée (minutes)"><input name="duree" type="number" min="5" max="240" defaultValue="20" required /></Champ>
          <Champ nom="Motif"><input name="motif" /></Champ>
          {!p.email && <p className="aide">Ce patient n’a pas d’adresse mail : il ne recevra pas de rappel.</p>}
        </Formulaire>
      )}
    </Modale>
  )
}

export function Planning({ ouvrir }: { ouvrir: (id: string) => void }) {
  const auj = isoJour()
  const [vue, setVue] = useState<'semaine' | 'mois'>('semaine')
  const [jour, setJour] = useState(auj)
  const [nouveau, setNouveau] = useState<string | null>(null)
  const { occupe, erreur, lancer } = useAction()
  const premier = `${jour.slice(0, 7)}-01`
  const du = vue === 'semaine' ? lundi(jour) : lundi(premier)
  const moisSuivant = `${plus(premier, 32).slice(0, 7)}-01`
  const n = vue === 'semaine' ? 7 : Math.round((+versDate(plus(lundi(plus(moisSuivant, -1)), 7)) - +versDate(du)) / 864e5)
  const jours = Array.from({ length: n }, (_, i) => plus(du, i))
  const rdv = useDonnees<Rdv[]>('rdv_liste', { du, au: jours[n - 1] }, 30000)
  const visibles = (rdv.data ?? []).filter((r) => r.statut !== 'annule')
  const bouger = (s: number) => setJour(vue === 'semaine' ? plus(jour, 7 * s) : s > 0 ? moisSuivant : `${plus(premier, -1).slice(0, 7)}-01`)
  return (
    <>
      <header className="titre">
        <h1>{vue === 'semaine' ? `Semaine du ${jourFr(du, { day: 'numeric', month: 'long' })}` : jourFr(premier, { month: 'long', year: 'numeric' })}</h1>
        <button className="principal" onClick={() => setNouveau(jour < auj ? auj : jour)}>Nouveau rendez-vous</button>
      </header>
      <div className="barre-outils">
        <div className="onglets">{(['semaine', 'mois'] as const).map((v) => <button key={v} aria-pressed={vue === v} onClick={() => setVue(v)}>{v === 'semaine' ? 'Semaine' : 'Mois'}</button>)}</div>
        <div className="onglets"><button onClick={() => bouger(-1)}>Précédent</button><button onClick={() => setJour(auj)}>Aujourd’hui</button><button onClick={() => bouger(1)}>Suivant</button></div>
      </div>
      <Erreur>{rdv.erreur || erreur}</Erreur>
      <div className={vue}>
        {jours.map((j) => {
          const liste = visibles.filter((r) => r.jour === j)
          const classe = `jour ${j === auj ? 'auj' : ''} ${vue === 'mois' && j.slice(0, 7) !== jour.slice(0, 7) ? 'hors' : ''}`
          if (vue === 'mois') return (
            <button key={j} className={classe} aria-label={`${jourFr(j)}, ${liste.length} rendez-vous`} onClick={() => { setJour(j); setVue('semaine') }}>
              <span>{Number(j.slice(8))}</span>{liste.length > 0 && <b>{liste.length}</b>}
            </button>)
          return (
            <section key={j} className={classe}>
              <h2>{jourFr(j, { weekday: 'short', day: 'numeric' })}</h2>
              {!liste.length && <p className="vide">Libre</p>}
              {liste.map((r) => (
                <div key={r.id} className={`rdv ${r.statut}`}>
                  <b>{r.heure}</b><button className="lien" onClick={() => ouvrir(r.patient_id)}>{r.patient}</button>
                  <small>{r.medecin}{r.motif && ` · ${r.motif}`}</small>
                  {r.statut === 'prevu' && r.jour >= auj && <WhatsApp rdv={r} />}
                  {r.statut === 'prevu' && <button className="lien petit" disabled={occupe} onClick={() => confirm(`Annuler le rendez-vous de ${r.patient} ?`) && lancer(async () => { await appel('rdv_statut', { p_id: r.id, p_statut: 'annule' }); await rdv.charger() })}>annuler</button>}
                  {r.statut === 'absent' && <small>Absent</small>}
                </div>
              ))}
            </section>)
        })}
      </div>
      {nouveau && <NouveauRdv jour={nouveau} fermer={() => { setNouveau(null); void rdv.charger() }} />}
    </>
  )
}
