import { useState, type ReactNode } from 'react'
import { argent, dateFr, heureFr, isoJour, jourFr, plus } from './outils'
import type { Bilan as TBilan } from './types'
import { Champ, Erreur, useDonnees } from './ui'

const Liste = ({ titre, lignes }: { titre: string; lignes: { id: string; gauche: ReactNode; droite: ReactNode }[] }) => lignes.length ? (
  <section><h2>{titre}</h2><ul className="liste">{lignes.map((l) => <li key={l.id} className="ligne"><span>{l.gauche}</span><span className="droite">{l.droite}</span></li>)}</ul></section>
) : null

export function Bilan() {
  const auj = isoJour()
  const [du, setDu] = useState(auj)
  const [au, setAu] = useState(auj)
  const { data: b, erreur } = useDonnees<TBilan>('bilan', { p_du: du, p_au: au }, 20000)
  const periode = (d: string, a = auj) => { setDu(d); setAu(a) }
  const reste = b ? b.attendu - b.regle : 0
  const ok = b && reste === 0 && !b.payes_non_auscultes.length
  return (
    <>
      <header className="titre"><div><h1>Mon bilan</h1><p>{du === au ? jourFr(du) : `Du ${jourFr(du)} au ${jourFr(au)}`}</p></div></header>
      <div className="barre-outils">
        <div className="onglets">
          <button aria-pressed={du === auj && au === auj} onClick={() => periode(auj)}>Aujourd’hui</button>
          <button aria-pressed={du === plus(auj, -1) && au === du} onClick={() => periode(plus(auj, -1), plus(auj, -1))}>Hier</button>
          <button aria-pressed={du === `${auj.slice(0, 7)}-01` && au === auj && du !== au} onClick={() => periode(`${auj.slice(0, 7)}-01`)}>Ce mois</button>
        </div>
        <div className="deux">
          <Champ nom="Du"><input type="date" value={du} max={au} onChange={(e) => e.target.value && setDu(e.target.value)} /></Champ>
          <Champ nom="Au"><input type="date" value={au} min={du} onChange={(e) => e.target.value && setAu(e.target.value)} /></Champ>
        </div>
      </div>
      <Erreur>{erreur}</Erreur>
      {b && <>
        <div className="chiffres">
          <div className="fort"><span>Mon travail ({b.auscultes} ausculté{b.auscultes > 1 ? 's' : ''})</span><strong>{argent(b.attendu)}</strong></div>
          <div><span>Payé sur ces visites</span><strong>{argent(b.regle)}</strong></div>
          <div className={reste ? 'mal' : ''}><span>Reste à encaisser</span><strong>{argent(reste)}</strong></div>
        </div>
        <p className={ok ? 'succes' : 'alerte'}>{ok ? 'Tout correspond : chaque patient ausculté a été payé.' : 'Des montants sont à vérifier ci-dessous.'}</p>
        <section><h2>Argent reçu sur la période : {argent(b.encaisse)}</h2>
          <p>{argent(b.especes)} en espèces · {argent(b.cheque)} en chèques · {argent(b.carte)} par carte</p>
          <p className="aide">Peut différer du montant payé ci-dessus si un patient règle une visite d’un autre jour.</p></section>
        <div className="colonnes">
          <Liste titre="Auscultés mais pas payés" lignes={b.impayes.map((x) => ({ id: x.id, gauche: <><b>{x.patient}</b><small>{x.reference} · {jourFr(x.jour, { day: 'numeric', month: 'short' })}</small></>, droite: <b className="rouge">{argent(x.reste)}</b> }))} />
          <Liste titre="Payés mais pas cochés ausculté" lignes={b.payes_non_auscultes.map((x) => ({ id: x.id, gauche: <><b>{x.patient}</b><small>{x.reference} · {jourFr(x.jour, { day: 'numeric', month: 'short' })}</small></>, droite: argent(x.paye) }))} />
          <Liste titre="Visites annulées" lignes={b.visites_annulees.map((x) => ({ id: x.id, gauche: <><b>{x.patient}</b><small>{x.motif}</small></>, droite: x.par }))} />
          <Liste titre="Paiements annulés" lignes={b.paiements_annules.map((x) => ({ id: x.id, gauche: <><b>{x.patient}</b><small>{x.motif} · {x.par}</small></>, droite: argent(x.montant) }))} />
        </div>
        {b.clotures && <section><h2>Clôtures de caisse du secrétariat</h2>
          {!b.clotures.length && <p className="vide">Aucune clôture envoyée.</p>}
          <ul className="liste">{b.clotures.map((c) => <li key={c.id} className="ligne">
            <span><b>{argent(c.especes)} comptés</b><small>{dateFr(c.le)} {heureFr(c.le)} · {c.par} · {argent(c.enregistre)} enregistrés {c.remarque && `· ${c.remarque}`}</small></span>
            <span className="droite"><b className={c.ecart ? 'rouge' : ''}>{c.ecart ? `Écart ${c.ecart > 0 ? '+' : ''}${argent(c.ecart)}` : 'Exact'}</b></span></li>)}</ul></section>}
      </>}
    </>
  )
}
