import { useState } from 'react'
import { appel } from './api'
import { Barres } from './Graphiques'
import { Motif } from './Jour'
import { argent, enregistrer, exporterExcel, isoJour, jourFr } from './outils'
import type { Depense, Stats } from './types'
import { Champ, Erreur, Formulaire, useDonnees, useMoi } from './ui'

const categories: Record<string, string> = { loyer: 'Loyer', salaires: 'Salaires', materiel: 'Matériel', factures: 'Factures', impots: 'Impôts et cotisations', autre: 'Autre' }

export function Finances() {
  const { moi } = useMoi()
  const admin = moi.role === 'admin'
  const { data: s, erreur, charger } = useDonnees<Stats>('statistiques')
  const mois = (m: string, o: Intl.DateTimeFormatOptions = { month: 'long', year: 'numeric' }) => jourFr(m, o)
  const points = (f: (m: Stats['mois'][number]) => number) => s!.mois.map((m) => ({ cle: m.mois, nom: mois(m.mois), court: mois(m.mois, { month: 'narrow' }), valeur: f(m) }))
  const cur = s?.mois.at(-1)
  const somme = (f: (m: Stats['mois'][number]) => number) => s!.mois.reduce((t, m) => t + f(m), 0)
  const heures = s && s.heures.length ? Array.from({ length: s.heures.at(-1)!.heure - s.heures[0].heure + 1 }, (_, i) => {
    const h = s.heures[0].heure + i
    return { cle: String(h), nom: `${h} h à ${h + 1} h`, court: `${h}h`, valeur: s.heures.find((x) => x.heure === h)?.arrivees ?? 0 }
  }) : []
  const rdv = s ? somme((m) => m.rdv) : 0
  return (
    <>
      <header className="titre"><div><h1>Statistiques</h1><p>{admin ? 'Tout le cabinet' : 'Votre activité'}, 12 derniers mois</p></div></header>
      <Erreur>{erreur}</Erreur>
      {s && cur && <>
        <div className="chiffres">
          <div><span>Encaissé ce mois</span><strong>{argent(cur.encaisse)}</strong></div>
          {admin && <div><span>Dépenses ce mois</span><strong>{argent(cur.depenses!)}</strong></div>}
          {admin ? <div className="fort"><span>Résultat ce mois</span><strong>{argent(cur.encaisse - cur.depenses!)}</strong></div>
            : <div className="fort"><span>Auscultés ce mois</span><strong>{cur.auscultes}</strong></div>}
          <div><span>Absences sur 12 mois</span><strong>{rdv ? `${Math.round((somme((m) => m.absents) / rdv) * 100)} %` : '–'}</strong></div>
        </div>
        <div className="colonnes">
          <Barres titre="Argent encaissé par mois" points={points((m) => m.encaisse)} format={argent} />
          <Barres titre="Patients auscultés par mois" points={points((m) => m.auscultes)} format={String} />
          {heures.length > 0 && <Barres titre="Arrivées par heure" points={heures} format={String} />}
          {admin && <section><h2>Résultat par mois</h2><div className="defile"><table>
            <thead><tr><th>Mois</th><th>Encaissé</th><th>Dépenses</th><th>Résultat</th></tr></thead>
            <tbody>{s.mois.toReversed().map((m) => <tr key={m.mois}><th scope="row">{mois(m.mois, { month: 'short', year: '2-digit' })}</th><td>{argent(m.encaisse)}</td><td>{argent(m.depenses!)}</td>
              <td className={m.encaisse < m.depenses! ? 'rouge' : ''}><b>{argent(m.encaisse - m.depenses!)}</b></td></tr>)}</tbody></table></div></section>}
        </div>
      </>}
      {admin && <Depenses change={charger} />}
      {admin && <Export />}
    </>
  )
}

function Depenses({ change }: { change: () => Promise<void> }) {
  const auj = isoJour()
  const [mois, setMois] = useState(auj.slice(0, 7))
  const [annuler, setAnnuler] = useState<Depense>()
  const fin = new Date(Date.UTC(Number(mois.slice(0, 4)), Number(mois.slice(5)), 0)).toISOString().slice(0, 10)
  const { data, erreur, charger } = useDonnees<Depense[]>('depenses_liste', { p_du: `${mois}-01`, p_au: fin })
  const maj = async () => { await Promise.all([charger(), change()]) }
  return (
    <section><h2>Dépenses du cabinet</h2>
      <div className="colonnes">
        <Formulaire key={data?.length} bouton="Ajouter la dépense" envoyer={async (f) => {
          await appel('depense_ajouter', { p_jour: f.get('jour'), p_categorie: f.get('categorie'), p_libelle: f.get('libelle'), p_montant: Number(f.get('montant')) })
          setMois(String(f.get('jour')).slice(0, 7)); await maj()
        }}>
          <div className="deux">
            <Champ nom="Date"><input name="jour" type="date" max={auj} defaultValue={auj} required /></Champ>
            <Champ nom="Montant (DT)"><input name="montant" type="number" inputMode="decimal" min="0.001" step="0.001" required /></Champ>
          </div>
          <Champ nom="Catégorie"><select name="categorie">{Object.entries(categories).map(([k, n]) => <option key={k} value={k}>{n}</option>)}</select></Champ>
          <Champ nom="Détail"><input name="libelle" /></Champ>
        </Formulaire>
        <div>
          <Champ nom="Mois affiché"><input type="month" value={mois} max={auj.slice(0, 7)} onChange={(e) => e.target.value && setMois(e.target.value)} /></Champ>
          <Erreur>{erreur}</Erreur>
          {data?.length === 0 && <p className="vide">Aucune dépense ce mois-ci.</p>}
          <ul className="liste espace">{data?.map((d) => <li key={d.id} className="ligne">
            <span className={d.annulee_le ? 'barre' : ''}><b>{categories[d.categorie]}</b><small>{jourFr(d.jour, { day: 'numeric', month: 'short' })}{d.libelle && ` · ${d.libelle}`}</small></span>
            <span className="droite">{argent(d.montant)}{d.annulee_le ? <small>annulée : {d.annulation_motif}</small> : <button className="lien petit" onClick={() => setAnnuler(d)}>annuler</button>}</span></li>)}</ul>
        </div>
      </div>
      <p className="aide">Une dépense payée avec l’argent de la caisse n’est pas déduite de l’écart de caisse du secrétariat.</p>
      {annuler && <Motif titre="Annuler cette dépense" aide="Elle reste visible, barrée." fermer={() => { setAnnuler(undefined); void maj() }}
        envoyer={(m) => appel('depense_annuler', { p_id: annuler.id, p_motif: m })} />}
    </section>
  )
}

function Export() {
  const auj = isoJour()
  return (
    <section className="etroit"><h2>Export Excel pour le comptable</h2>
      <p>Paiements, dépenses et coordonnées des patients, sans information médicale.</p>
      <Formulaire bouton="Télécharger le fichier Excel" envoyer={async (f) => {
        const du = String(f.get('du')), au = String(f.get('au'))
        await enregistrer(`Cabinet ${du} au ${au}`, 'xlsx', await exporterExcel(await appel('export_donnees', { p_du: du, p_au: au }), categories))
      }}>
        <div className="deux">
          <Champ nom="Du"><input name="du" type="date" defaultValue={`${auj.slice(0, 7)}-01`} max={auj} required /></Champ>
          <Champ nom="Au"><input name="au" type="date" defaultValue={auj} max={auj} required /></Champ>
        </div>
        <p className="aide">Le fichier n’est plus protégé par l’application : ne le partagez qu’avec votre comptable.</p>
      </Formulaire>
    </section>
  )
}
