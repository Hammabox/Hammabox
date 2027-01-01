import { useEffect, useState } from 'react'
import { appel } from './api'
import { argent, heureFr, isoJour, jourFr, recuPdf } from './outils'
import type { Caisse, Patient, Rdv, Visite, VisiteBase } from './types'
import { Allergies, BoutonPdf, Champ, ChoixMedecin, ChoixPatient, Erreur, Formulaire, Modale, useAction, useDonnees, useMoi } from './ui'

export function Payer({ visite, patient, fermer }: { visite: VisiteBase; patient: string; fermer: () => void }) {
  const reste = visite.honoraires - visite.paye
  return (
    <Modale titre={`Encaisser ${patient}`} fermer={fermer}>
      <p>Reste à payer : <b>{argent(reste)}</b></p>
      <Formulaire bouton="Enregistrer le paiement" envoyer={async (f) => {
        await appel('paiement_ajouter', { p_visite: visite.id, p_montant: Number(f.get('montant')), p_mode: f.get('mode') })
        fermer()
      }}>
        <Champ nom="Montant reçu (DT)"><input name="montant" type="number" inputMode="decimal" step="0.001" min="0.001" max={reste} defaultValue={reste} required /></Champ>
        <Champ nom="Mode de paiement">
          <select name="mode"><option value="especes">Espèces</option><option value="cheque">Chèque</option><option value="carte">Carte</option></select>
        </Champ>
        <p className="aide">Un paiement enregistré ne peut être annulé que par le médecin.</p>
      </Formulaire>
    </Modale>
  )
}

export function Motif({ titre, aide, envoyer, fermer }: { titre: string; aide: string; envoyer: (motif: string) => Promise<unknown>; fermer: () => void }) {
  return (
    <Modale titre={titre} fermer={fermer}>
      <Formulaire bouton="Confirmer" envoyer={async (f) => { await envoyer(String(f.get('motif'))); fermer() }}>
        <Champ nom="Motif"><input name="motif" required autoFocus /></Champ>
        <p className="aide">{aide}</p>
      </Formulaire>
    </Modale>
  )
}

function LigneVisite({ v, charger, ouvrir }: { v: Visite; charger: () => Promise<void>; ouvrir: (id: string) => void }) {
  const { moi } = useMoi()
  const medecin = moi.role !== 'secretaire'
  const [modale, setModale] = useState<'payer' | 'annuler' | { paiement: string } | null>(null)
  const [montant, setMontant] = useState(String(v.honoraires))
  useEffect(() => setMontant(String(v.honoraires)), [v.honoraires])
  const { occupe, erreur, lancer } = useAction()
  const reste = v.honoraires - v.paye
  const fermer = () => { setModale(null); void charger() }
  const ausculter = (ok: boolean) => lancer(async () => {
    if (montant.trim() === '' || !(Number(montant) >= 0)) throw new Error('Montant invalide')
    await appel('visite_ausculter', { p_id: v.id, p_ausculte: ok, p_honoraires: Number(montant) })
    await charger()
  })
  if (v.annulee_le) return <li className="visite annulee"><span>{v.patient}</span><small>Visite annulée : {v.annulation_motif}</small></li>
  return (
    <li className={`visite ${v.ausculte_le ? 'faite' : ''}`}>
      {medecin
        ? <label className="cocher"><input type="checkbox" checked={!!v.ausculte_le} disabled={occupe} onChange={(e) => ausculter(e.target.checked)} /><span>Ausculté</span></label>
        : <span className={`etat ${v.ausculte_le ? 'ok' : ''}`}>{v.ausculte_le ? 'Ausculté' : 'En attente'}</span>}
      <div className="qui">
        <button className="lien" onClick={() => ouvrir(v.patient_id)}>{v.patient}</button>
        <small><b>N° {v.ticket}</b> · {heureFr(v.arrivee)} · {v.rdv_id ? 'avec rendez-vous' : 'sans rendez-vous'} · {v.medecin}</small>
        {v.maladie && <small>{v.maladie}</small>}
        {v.allergies && <Allergies texte={v.allergies} />}
        {v.paiements.map((p) => (
          <small key={p.id} className={p.annule_le ? 'barre' : ''}>
            {argent(p.montant)} reçu par {p.par}
            <BoutonPdf className="lien petit" texte={`reçu n° ${p.numero}`} nom={`Reçu ${p.numero}`} creer={() => recuPdf(moi, v.patient, v.reference, v.medecin, p)} />
            {medecin && !p.annule_le && <button className="lien petit" onClick={() => setModale({ paiement: p.id })}>annuler</button>}
          </small>
        ))}
      </div>
      <div className="sous">
        {medecin
          ? <label className="tarif"><input type="number" inputMode="decimal" min="0" step="0.001" value={montant} aria-label={`Honoraires de ${v.patient}`}
              onChange={(e) => setMontant(e.target.value)}
              onBlur={() => v.ausculte_le && Number(montant) !== v.honoraires && ausculter(true)} /> DT</label>
          : <b>{argent(v.honoraires)}</b>}
        {!v.ausculte_le && <button disabled={occupe} onClick={() => lancer(async () => { await appel('visite_appeler', { p_id: v.id }); await charger() })}>{v.appelee_le ? 'Rappeler' : 'Appeler'}</button>}
        {reste > 0
          ? <button onClick={() => setModale('payer')}>{v.paye ? `Reste ${argent(reste)}` : 'Encaisser'}</button>
          : <span className="etat ok">Payé</span>}
        {!v.ausculte_le && !v.paye && <button className="lien petit" onClick={() => setModale('annuler')}>annuler la visite</button>}
      </div>
      <Erreur>{erreur}</Erreur>
      {modale === 'payer' && <Payer visite={v} patient={v.patient} fermer={fermer} />}
      {modale === 'annuler' && <Motif titre={`Annuler la visite de ${v.patient}`} aide="Le médecin verra cette annulation dans son bilan." fermer={fermer}
        envoyer={(m) => appel('visite_annuler', { p_id: v.id, p_motif: m })} />}
      {modale !== null && typeof modale === 'object' && <Motif titre="Annuler ce paiement" aide="Le paiement reste visible, barré, dans l’historique." fermer={fermer}
        envoyer={(m) => appel('paiement_annuler', { p_id: modale.paiement, p_motif: m })} />}
    </li>
  )
}

export function Arrivee({ patient, fermer }: { patient?: Patient; fermer: () => void }) {
  const [p, setP] = useState(patient)
  return (
    <Modale titre="Arrivée d’un patient" fermer={fermer}>
      {!p ? <ChoixPatient choisir={setP} /> : (
        <Formulaire bouton="Mettre en salle d’attente" envoyer={async (f) => {
          await appel('visite_creer', { p_patient: p.id, p_medecin: f.get('medecin') })
          fermer()
        }}>
          <p><b>{p.prenom} {p.nom}</b> · {p.reference}</p>
          <ChoixMedecin />
        </Formulaire>
      )}
    </Modale>
  )
}

export function Jour({ ouvrir }: { ouvrir: (id: string) => void }) {
  const j = isoJour()
  const visites = useDonnees<Visite[]>('visites_du_jour', { p_jour: j }, 15000)
  const rdv = useDonnees<Rdv[]>('rdv_liste', { du: j, au: j }, 15000)
  const [arrivee, setArrivee] = useState(false)
  const { occupe, erreur, lancer } = useAction()
  const charger = async () => { await Promise.all([visites.charger(), rdv.charger()]) }
  const v = visites.data ?? []
  const attente = v.filter((x) => !x.ausculte_le && !x.annulee_le)
  const faites = v.filter((x) => x.ausculte_le)
  const annulees = v.filter((x) => x.annulee_le)
  const attendus = (rdv.data ?? []).filter((r) => r.statut === 'prevu')
  const ligne = (x: Visite) => <LigneVisite key={x.id} v={x} charger={charger} ouvrir={ouvrir} />
  return (
    <>
      <header className="titre">
        <div><h1>{jourFr(j)}</h1><p>{attente.length} en attente · {faites.length} ausculté{faites.length > 1 ? 's' : ''}</p></div>
        <button className="principal" onClick={() => setArrivee(true)}>Ajouter un patient</button>
      </header>
      <Erreur>{visites.erreur || rdv.erreur || erreur}</Erreur>
      {attendus.length > 0 && (
        <section><h2>Rendez-vous attendus</h2><ul className="liste">
          {attendus.map((r) => (
            <li key={r.id} className="visite">
              <b className="heure">{r.heure}</b>
              <div className="qui"><button className="lien" onClick={() => ouvrir(r.patient_id)}>{r.patient}</button><small>{r.motif || 'Sans motif'} · {r.medecin}</small></div>
              <div className="sous">
                <button disabled={occupe} onClick={() => lancer(async () => { await appel('visite_creer', { p_patient: null, p_medecin: null, p_rdv: r.id }); await charger() })}>Arrivé</button>
                <button className="lien petit" disabled={occupe} onClick={() => lancer(async () => { await appel('rdv_statut', { p_id: r.id, p_statut: 'absent' }); await charger() })}>absent</button>
              </div>
            </li>
          ))}
        </ul></section>
      )}
      <section><h2>Salle d’attente</h2>
        {visites.data && !attente.length && <p className="vide">Personne en salle d’attente.</p>}
        <ul className="liste">{attente.map(ligne)}</ul></section>
      {faites.length > 0 && <section><h2>Auscultés</h2><ul className="liste">{faites.map(ligne)}</ul></section>}
      {annulees.length > 0 && <section><h2>Annulées</h2><ul className="liste">{annulees.map(ligne)}</ul></section>}
      {arrivee && <Arrivee fermer={() => { setArrivee(false); void charger() }} />}
    </>
  )
}

export function MaCaisse() {
  const { data, erreur, charger } = useDonnees<Caisse>('caisse_du_jour', {}, 15000)
  return (
    <>
      <header className="titre"><div><h1>Caisse du jour</h1><p>{jourFr(isoJour())}</p></div></header>
      <Erreur>{erreur}</Erreur>
      {data && <>
        <div className="chiffres">
          <div className="fort"><span>Total encaissé</span><strong>{argent(data.total)}</strong></div>
          <div><span>Espèces</span><strong>{argent(data.especes)}</strong></div>
          <div><span>Chèques</span><strong>{argent(data.cheque)}</strong></div>
          <div><span>Carte</span><strong>{argent(data.carte)}</strong></div>
        </div>
        <section className="etroit"><h2>Clôturer la caisse</h2>
          <p>Comptez les espèces reçues aujourd’hui, sans le fond de caisse. Le médecin voit aussitôt le résultat.</p>
          <Formulaire key={data.clotures.length} bouton="Envoyer la clôture" envoyer={async (f) => {
            await appel('caisse_cloturer', { p_especes: Number(f.get('especes')), p_remarque: f.get('remarque') })
            await charger()
          }}>
            <Champ nom="Espèces comptées (DT)"><input name="especes" type="number" inputMode="decimal" min="0" step="0.001" required /></Champ>
            <Champ nom="Remarque"><input name="remarque" /></Champ>
          </Formulaire>
          <ul className="liste">{data.clotures.map((c) => <li key={c.id}>{heureFr(c.cree_le)} · {c.par} a déclaré <b>{argent(c.especes)}</b> {c.remarque}</li>)}</ul>
        </section>
      </>}
    </>
  )
}
