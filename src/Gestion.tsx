import { useState } from 'react'
import { appel } from './api'
import { dateFr, heureFr } from './outils'
import type { Utilisateur } from './types'
import { Champ, Erreur, Formulaire, Modale, useDonnees, useMoi } from './ui'

const roles = { admin: 'Administrateur (médecin)', moderateur: 'Modérateur', medecin: 'Médecin', secretaire: 'Secrétaire', ecran: 'Écran de salle d’attente' }
const statuts: Record<string, string> = { attente: 'En attente', envoi: 'Envoi en cours', envoye: 'Envoyé', echec: 'Échec' }

export function Messages() {
  const { data, erreur, charger } = useDonnees<{ id: string; destinataire: string; sujet: string; statut: string; erreur: string | null; cree_le: string }[]>('emails_liste', {}, 20000)
  const [n, setN] = useState<number>()
  return (
    <>
      <header className="titre"><h1>Messages</h1></header>
      <section className="etroit"><h2>Annoncer une nouveauté</h2>
        <p>Envoyée aux patients qui ont accepté de recevoir les nouveautés.</p>
        <Formulaire key={n} bouton="Envoyer aux patients" envoyer={async (f) => { setN(await appel<number>('nouveaute_diffuser', { p_sujet: f.get('sujet'), p_corps: f.get('corps') })); await charger() }}>
          <Champ nom="Sujet"><input name="sujet" required /></Champ>
          <Champ nom="Message"><textarea name="corps" rows={4} required /></Champ>
        </Formulaire>
        {n !== undefined && <p className="succes">{n} email{n > 1 ? 's' : ''} ajouté{n > 1 ? 's' : ''} à la file d’envoi.</p>}
      </section>
      <section><h2>Derniers emails</h2><Erreur>{erreur}</Erreur>
        <ul className="liste">{data?.map((e) => <li key={e.id} className="ligne"><span><b>{e.sujet}</b><small>{e.destinataire} · {dateFr(e.cree_le)} {heureFr(e.cree_le)}</small>{e.erreur && <small className="rouge">{e.erreur}</small>}</span>
          <span className="droite">{statuts[e.statut]}</span></li>)}</ul></section>
    </>
  )
}

export function Reglages() {
  const { moi, rafraichir } = useMoi()
  const comptes = useDonnees<Utilisateur[]>('utilisateurs_liste')
  const [compte, setCompte] = useState<Utilisateur>()
  const p = moi.parametres
  return (
    <>
      <header className="titre"><h1>Réglages</h1></header>
      <section><h2>Comptes</h2><Erreur>{comptes.erreur}</Erreur>
        <ul className="liste">{comptes.data?.map((u) => <li key={u.id}><button className="ligne" disabled={moi.role !== 'admin' && u.role !== 'secretaire'} onClick={() => setCompte(u)}>
          <span><b>{u.nom || u.email}</b><small>{u.email}</small></span><span className="droite">{roles[u.role]}<small>{u.actif ? 'Actif' : 'Désactivé'}</small></span></button></li>)}</ul>
        <p className="aide">Un nouveau compte se crée dans Supabase (Authentication, Add user), puis s’active ici.</p>
      </section>
      <section className="etroit"><h2>Cabinet</h2>
        <Formulaire bouton="Enregistrer" envoyer={async (f) => { await appel('parametres_modifier', { p: Object.fromEntries(f) }); await rafraichir() }}>
          <Champ nom="Nom du cabinet"><input name="nom_cabinet" defaultValue={p.nom_cabinet} required /></Champ>
          <Champ nom="Adresse"><input name="adresse" defaultValue={p.adresse} /></Champ>
          <Champ nom="Téléphone"><input name="telephone" defaultValue={p.telephone} /></Champ>
          <div className="deux">
            <Champ nom="Alerte à partir de (patients sans rendez-vous)"><input name="seuil_attente" type="number" min="1" defaultValue={p.seuil_attente} required /></Champ>
            <Champ nom="Rappel par email (jours avant)"><input name="rappel_jours" type="number" min="0" max="30" defaultValue={p.rappel_jours} required /></Champ>
          </div>
          <Champ nom="Fermer la session après (minutes sans activité)"><input name="verrou_min" type="number" min="2" max="120" defaultValue={p.verrou_min} required /></Champ>
        </Formulaire></section>
      {moi.role === 'admin' && <Journal />}
      {compte && <Modale titre={compte.email} fermer={() => setCompte(undefined)}>
        <Formulaire bouton="Enregistrer" envoyer={async (f) => {
          await appel('utilisateur_modifier', { p_id: compte.id, p_nom: f.get('nom'), p_role: f.get('role'), p_actif: f.has('actif'), p_tarif: Number(f.get('tarif')) })
          setCompte(undefined)
          await Promise.all([comptes.charger(), rafraichir()])
        }}>
          <Champ nom="Nom affiché"><input name="nom" defaultValue={compte.nom} required /></Champ>
          <Champ nom="Rôle"><select name="role" defaultValue={compte.role}>{Object.entries(roles).filter(([r]) => moi.role === 'admin' || r === 'secretaire').map(([r, t]) => <option key={r} value={r}>{t}</option>)}</select></Champ>
          <Champ nom="Tarif de consultation (DT, médecins)"><input name="tarif" type="number" min="0" step="0.001" defaultValue={compte.tarif} required /></Champ>
          <label className="option"><input type="checkbox" name="actif" defaultChecked={compte.actif} /> Compte actif</label>
        </Formulaire></Modale>}
    </>
  )
}

function Journal() {
  const [dossiers, setDossiers] = useState(false)
  const { data, erreur } = useDonnees<{ id: number; le: string; action: string; detail: Record<string, unknown>; par: string }[]>('journal_liste', { p_dossiers: dossiers })
  return (
    <section><h2>Journal des actions</h2><p className="aide">Personne ne peut modifier ni effacer ce journal depuis l’application.</p>
      <div className="onglets"><button aria-pressed={!dossiers} onClick={() => setDossiers(false)}>Actions</button><button aria-pressed={dossiers} onClick={() => setDossiers(true)}>Dossiers ouverts</button></div><Erreur>{erreur}</Erreur>
      <ul className="liste journal espace">{data?.map((l) => <li key={l.id}><b>{l.action.replaceAll('_', ' ')}</b> · {l.par} · {dateFr(l.le)} {heureFr(l.le)}
        <small>{Object.entries(l.detail).map(([k, v]) => `${k} : ${v}`).join(' · ')}</small></li>)}</ul></section>
  )
}
