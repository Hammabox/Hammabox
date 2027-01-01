import { QrCode } from 'lucide-react'
import { useEffect, useState } from 'react'
import { appel, deposerDocument, lireDocument } from './api'
import { Constantes } from './Constantes'
import { Arrivee, Payer } from './Jour'
import { Ordonnance } from './Ordonnance'
import { argent, cartePdf, certificatPdf, dateFr, heureFr, isoJour, jourFr, mobile, recuPdf, scannerBureau, scannerTelephone } from './outils'
import { ScanQr } from './Qr'
import type { Doc, Fiche, Patient, VisiteBase } from './types'
import { Allergies, Apercu, BoutonPdf, Champ, Erreur, Formulaire, Modale, useAction, useDonnees, useMoi } from './ui'

const types: Record<string, string> = { ordonnance: 'Ordonnance', analyse: 'Analyse', rapport: 'Rapport', bilan: 'Bilan', certificat: 'Certificat', cnam: 'CNAM', assurance: 'Assurance maladie', autre: 'Autre' }

export function FormPatient({ patient, fini, fermer }: { patient?: Patient; fini: (p: Patient) => void; fermer: () => void }) {
  const [doublon, setDoublon] = useState<Patient>()
  return (
    <Modale titre={patient ? 'Modifier la fiche' : 'Nouveau patient'} fermer={fermer}>
      <Formulaire bouton={doublon ? 'Enregistrer quand même' : 'Enregistrer'} envoyer={async (f) => {
        const p = { ...Object.fromEntries(f), id: patient?.id ?? null, accepte_nouveautes: f.has('accepte_nouveautes') }
        const r = await appel<{ doublon?: Patient; patient?: Patient }>('patient_enregistrer', { p, forcer: !!doublon })
        if (r.doublon) setDoublon(r.doublon); else fini(r.patient!)
      }}>
        <div className="deux" onChange={() => setDoublon(undefined)}>
          <Champ nom="Prénom"><input name="prenom" defaultValue={patient?.prenom} required autoFocus /></Champ>
          <Champ nom="Nom"><input name="nom" defaultValue={patient?.nom} required /></Champ>
        </div>
        <div className="deux">
          <Champ nom="Téléphone"><input name="telephone" type="tel" defaultValue={patient?.telephone} /></Champ>
          <Champ nom="Date de naissance"><input name="naissance" type="date" max={isoJour()} defaultValue={patient?.naissance ?? ''} /></Champ>
        </div>
        <Champ nom="Adresse mail"><input name="email" type="email" defaultValue={patient?.email} /></Champ>
        <Champ nom="Maladie"><input name="maladie" defaultValue={patient?.maladie} /></Champ>
        <label className="option"><input name="accepte_nouveautes" type="checkbox" defaultChecked={patient?.accepte_nouveautes} /> Accepte de recevoir les nouveautés du cabinet</label>
        {doublon && <p className="alerte">{doublon.prenom} {doublon.nom} existe déjà ({doublon.reference}, {doublon.telephone || 'sans téléphone'}).{' '}
          <button type="button" className="lien" onClick={() => fini(doublon)}>Ouvrir cette fiche</button></p>}
      </Formulaire>
    </Modale>
  )
}

export function Patients({ ouvrir }: { ouvrir: (id: string) => void }) {
  const [q, setQ] = useState('')
  const [nouveau, setNouveau] = useState(false)
  const [qr, setQr] = useState(false)
  const { data, erreur } = useDonnees<Patient[]>('patients_chercher', { q })
  return (
    <>
      <header className="titre"><h1>Patients</h1><div className="boutons"><button onClick={() => setQr(true)}><QrCode />Scanner une carte</button><button className="principal" onClick={() => setNouveau(true)}>Nouveau patient</button></div></header>
      <input type="search" className="recherche" placeholder="Nom, téléphone, email ou référence" aria-label="Chercher un patient" value={q} onChange={(e) => setQ(e.target.value)} />
      <Erreur>{erreur}</Erreur>
      <ul className="liste">
        {data?.map((p) => <li key={p.id}><button className="ligne" onClick={() => ouvrir(p.id)}>
          <span><b>{p.prenom} {p.nom}</b><small>{p.maladie}</small></span><span className="droite">{p.reference}<small>{p.telephone}</small></span>
        </button></li>)}
      </ul>
      {data?.length === 0 && <p className="vide">Aucun patient trouvé.</p>}
      {data?.length === 100 && <p className="aide">Seuls les 100 premiers résultats sont affichés. Précisez la recherche.</p>}
      {qr && <ScanQr ouvrir={ouvrir} fermer={() => setQr(false)} />}
      {nouveau && <FormPatient fermer={() => setNouveau(false)} fini={(p) => ouvrir(p.id)} />}
    </>
  )
}

function AjoutDocument({ patient, fermer }: { patient: Patient; fermer: () => void }) {
  const { moi } = useMoi()
  const [fichier, setFichier] = useState<Blob | null>(null)
  const { occupe, erreur, lancer } = useAction()
  return (
    <Modale titre="Scanner un document" fermer={fermer}>
      <div className="boutons">
        {mobile && <button type="button" className="principal" disabled={occupe} onClick={() => lancer(async () => setFichier(await scannerTelephone()))}>Scanner avec le téléphone</button>}
        {window.cabinet && <button type="button" className="principal" disabled={occupe} onClick={() => lancer(async () => setFichier(await scannerBureau()))}>{occupe ? 'Scan en cours…' : 'Utiliser le scanner'}</button>}
        <label className="bouton">Choisir un fichier ou une photo
          <input type="file" accept="image/*,application/pdf" onChange={(e) => setFichier(e.target.files?.[0] ?? null)} /></label>
      </div>
      <Erreur>{erreur}</Erreur>
      {fichier && (
        <Formulaire bouton="Ajouter au dossier" envoyer={async (f) => {
          const type = String(f.get('type'))
          await deposerDocument(moi.id, patient.id, type, String(f.get('nom')) || types[type], fichier)
          fermer()
        }}>
          <p>Document prêt ({Math.ceil(fichier.size / 1024)} Ko).</p>
          <Champ nom="Type"><select name="type">{Object.entries(types).map(([k, t]) => <option key={k} value={k}>{t}</option>)}</select></Champ>
          <Champ nom="Nom du document"><input name="nom" placeholder="Ex. : Bilan sanguin" /></Champ>
        </Formulaire>
      )}
    </Modale>
  )
}

function Document({ doc, patient, fermer }: { doc: Doc; patient: Patient; fermer: () => void }) {
  const { moi } = useMoi()
  const [blob, setBlob] = useState<Blob>()
  const [envoye, setEnvoye] = useState(false)
  const { erreur, lancer } = useAction()
  useEffect(() => {
    let fini = false
    void lancer(async () => {
      // Le type vient de la base : le stockage ne le renvoie pas toujours.
      const b = new Blob([await lireDocument(doc.chemin)], { type: doc.mime })
      if (!fini) setBlob(b)
    })
    return () => { fini = true }
  }, [doc.chemin])
  return (
    <Modale titre={doc.nom} fermer={fermer}>
      <Erreur>{erreur}</Erreur>
      {blob && <Apercu nom={doc.nom} blob={blob} />}
      {moi.role !== 'secretaire' && (envoye ? <p className="succes">Email ajouté à la file d’envoi.</p> : patient.email ? (
        <Formulaire bouton={`Envoyer à ${patient.email}`} envoyer={async (f) => { await appel('email_document', { p_document: doc.id, p_message: f.get('message') }); setEnvoye(true) }}>
          <Champ nom="Message au patient"><textarea name="message" rows={4} required defaultValue={`Bonjour ${patient.prenom} ${patient.nom},\n\nVeuillez trouver votre document en pièce jointe.\n\n${moi.nom}`} /></Champ>
        </Formulaire>) : <p className="aide">Ajoutez une adresse mail à la fiche pour envoyer ce document.</p>)}
    </Modale>
  )
}

export function FichePatient({ id, retour }: { id: string; retour: () => void }) {
  const { moi } = useMoi()
  const medecin = moi.role !== 'secretaire'
  const { data, erreur, charger } = useDonnees<Fiche>('patient_fiche', { p_id: id })
  const [modale, setModale] = useState<'modifier' | 'scan' | 'certificat' | 'ordonnance' | 'alertes' | 'arrivee' | Doc | { payer: VisiteBase } | null>(null)
  const fermer = () => { setModale(null); void charger() }
  if (!data) return <><button className="lien" onClick={retour}>Retour</button><Erreur>{erreur}</Erreur></>
  const p = data.patient
  const creer = async (type: string, nom: string, blob: Blob) => {
    const doc = await deposerDocument(moi.id, p.id, type, nom, blob)
    await charger()
    const f = await appel<Fiche>('patient_fiche', { p_id: id })
    setModale(f.documents.find((d) => d.id === doc) ?? null)
  }
  // Une seule chronologie : visites, notes et rendez-vous, du plus récent au plus ancien.
  const histoire = [
    ...data.visites.map((v) => ({ cle: v.id, le: v.arrivee, contenu: <>
      <b>{v.annulee_le ? 'Visite annulée' : v.ausculte_le ? 'Consultation' : 'En attente'}</b> avec {v.medecin} · {argent(v.honoraires)}
      {!v.annulee_le && (v.paye < v.honoraires
        ? <button className="lien petit" onClick={() => setModale({ payer: v })}>encaisser {argent(v.honoraires - v.paye)}</button> : ' · payé')}
      {v.paiements.map((x) => <small key={x.id} className={x.annule_le ? 'barre' : ''}>{argent(x.montant)}
        <BoutonPdf className="lien petit" texte={`reçu n° ${x.numero}`} nom={`Reçu ${x.numero}`} creer={() => recuPdf(moi, `${p.prenom} ${p.nom}`, p.reference, v.medecin, x)} /></small>)}</> })),
    ...(data.notes ?? []).map((n) => ({ cle: `n${n.id}`, le: n.cree_le, contenu: <><b>Note</b> de {n.auteur}<p className="note">{n.texte}</p></> })),
    ...data.rdv.filter((r) => r.statut !== 'arrive').map((r) => ({ cle: r.id, le: r.debut, contenu: <>
      <b>Rendez-vous {{ prevu: 'prévu', annule: 'annulé', absent: 'manqué', arrive: '' }[r.statut]}</b> avec {r.medecin} {r.motif && `· ${r.motif}`}</> })),
  ].sort((a, b) => Date.parse(b.le) - Date.parse(a.le))
  return (
    <>
      <button className="lien" onClick={retour}>Retour</button>
      <header className="titre">
        <div><h1>{p.prenom} {p.nom}</h1><p className="reference">{p.reference}</p></div>
        <button onClick={() => setModale('modifier')}>Modifier</button>
      </header>
      {medecin && <div className="alertes">
        <div><Allergies texte={data.alertes?.allergies ?? null} />
          {data.alertes?.traitements && <p><b>Traitements en cours :</b> {data.alertes.traitements}</p>}</div>
        <button className="lien" onClick={() => setModale('alertes')}>{data.alertes ? 'Modifier' : 'Renseigner'}</button>
      </div>}
      <dl className="infos">
        <div><dt>Téléphone</dt><dd>{p.telephone ? <a href={`tel:${p.telephone}`}>{p.telephone}</a> : '–'}</dd></div>
        <div><dt>Email</dt><dd>{p.email || '–'}</dd></div>
        <div><dt>Naissance</dt><dd>{p.naissance ? jourFr(p.naissance, { dateStyle: 'long' }) : '–'}</dd></div>
        <div><dt>Maladie</dt><dd>{p.maladie || '–'}</dd></div>
      </dl>
      <div className="boutons">
        <button className="principal" onClick={() => setModale('scan')}>Scanner un document</button>
        <button onClick={() => setModale('arrivee')}>Mettre en salle d’attente</button>
        <BoutonPdf texte="Carte QR" nom={`Carte ${p.reference}`} creer={() => cartePdf(moi, p)} />
        {medecin && <><button onClick={() => setModale('certificat')}>Certificat</button><button onClick={() => setModale('ordonnance')}>Ordonnance</button></>}
      </div>
      {data.constantes && <Constantes patient={id} mesures={data.constantes} charger={charger} />}
      <div className="colonnes">
        <section><h2>Documents</h2>
          {!data.documents.length && <p className="vide">{medecin ? 'Aucun document.' : 'Vous n’avez scanné aucun document pour ce patient.'}</p>}
          <ul className="liste">{data.documents.map((d) => <li key={d.id}><button className="ligne" onClick={() => setModale(d)}>
            <span><b>{d.nom}</b><small>{types[d.type]} · {d.auteur}</small></span><span className="droite">{dateFr(d.cree_le)}</span></button></li>)}</ul>
        </section>
        <section><h2>Historique</h2>
          {medecin && <Formulaire key={data.notes?.length} bouton="Ajouter la note" envoyer={async (f) => { await appel('note_ajouter', { p_patient: id, p_texte: f.get('texte') }); await charger() }}>
            <textarea name="texte" rows={2} placeholder="Note privée du médecin" aria-label="Note privée du médecin" required /></Formulaire>}
          <ol className="histoire">{histoire.map((h) => <li key={h.cle}><time>{dateFr(h.le)} {heureFr(h.le)}</time><div>{h.contenu}</div></li>)}</ol>
        </section>
      </div>
      {modale === 'modifier' && <FormPatient patient={p} fermer={fermer} fini={(x) => { if (x.id === id) fermer(); else setModale(null) }} />}
      {modale === 'scan' && <AjoutDocument patient={p} fermer={fermer} />}
      {modale === 'certificat' && <Modale titre="Certificat médical" fermer={fermer}>
        <Formulaire bouton="Créer le certificat" envoyer={async (f) => {
          const n = Number(f.get('jours'))
          await creer('certificat', `Certificat ${n} jour${n > 1 ? 's' : ''}`, await certificatPdf(moi, p, n))
        }}>
          <Champ nom="Durée du repos (jours)"><input name="jours" type="number" min="1" max="365" required autoFocus /></Champ>
          <p className="aide">Tout le reste est rempli automatiquement. Le certificat commence aujourd’hui.</p>
        </Formulaire></Modale>}
      {modale === 'ordonnance' && <Ordonnance fiche={data} creer={creer} fermer={fermer} />}
      {modale === 'arrivee' && <Arrivee patient={p} fermer={fermer} />}
      {modale === 'alertes' && <Modale titre="Allergies et traitements" fermer={fermer}>
        <Formulaire bouton="Enregistrer" envoyer={async (f) => { await appel('alertes_enregistrer', { p_patient: id, p_allergies: f.get('allergies'), p_traitements: f.get('traitements') }); fermer() }}>
          <Champ nom="Allergies"><input name="allergies" defaultValue={data.alertes?.allergies} autoFocus /></Champ>
          <p className="aide">Laisser vide signifie : aucune allergie connue.</p>
          <Champ nom="Traitements en cours"><textarea name="traitements" rows={3} defaultValue={data.alertes?.traitements} /></Champ>
        </Formulaire></Modale>}
      {modale !== null && typeof modale === 'object' && ('payer' in modale
        ? <Payer visite={modale.payer} patient={`${p.prenom} ${p.nom}`} fermer={fermer} />
        : <Document key={modale.id} doc={modale} patient={p} fermer={fermer} />)}
    </>
  )
}
