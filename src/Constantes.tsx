import { appel } from './api'
import { Courbe, type Serie } from './Graphiques'
import { dateFr, heureFr } from './outils'
import type { Constante } from './types'
import { Champ, Erreur, Formulaire, useAction } from './ui'

export function Constantes({ patient, mesures, charger }: { patient: string; mesures: Constante[]; charger: () => Promise<void> }) {
  const { occupe, erreur, lancer } = useAction()
  const courbe = (titre: string, unite: string, cles: { nom: string; cle: 'systolique' | 'diastolique' | 'poids' | 'glycemie' }[]) => {
    const m = mesures.filter((x) => x[cles[0].cle] !== null)
    if (!m.length) return null
    const series: Serie[] = cles.map((c) => ({ nom: c.nom, valeurs: m.map((x) => x[c.cle]) }))
    return <Courbe titre={titre} unite={unite} dates={m.map((x) => x.mesure_le)} series={series} />
  }
  return (
    <section><h2>Constantes</h2>
      <Formulaire key={mesures.length} bouton="Ajouter les mesures" envoyer={async (f) => {
        const n = (k: string) => (f.get(k) ? Number(f.get(k)) : null)
        await appel('constantes_ajouter', { p_patient: patient, p_systolique: n('sys'), p_diastolique: n('dia'), p_poids: n('poids'), p_glycemie: n('glycemie') })
        await charger()
      }}>
        <div className="quatre">
          <Champ nom="Tension haute (mmHg)"><input name="sys" type="number" inputMode="numeric" min="40" max="300" placeholder="120" /></Champ>
          <Champ nom="Tension basse (mmHg)"><input name="dia" type="number" inputMode="numeric" min="20" max="200" placeholder="80" /></Champ>
          <Champ nom="Poids (kg)"><input name="poids" type="number" inputMode="decimal" min="0.3" max="500" step="0.1" /></Champ>
          <Champ nom="Glycémie (g/L)"><input name="glycemie" type="number" inputMode="decimal" min="0.1" max="15" step="0.01" /></Champ>
        </div>
      </Formulaire>
      {mesures.length > 0 && <>
        <div className="trois">
          {courbe('Tension', 'mmHg', [{ nom: 'Haute', cle: 'systolique' }, { nom: 'Basse', cle: 'diastolique' }])}
          {courbe('Poids', 'kg', [{ nom: 'Poids', cle: 'poids' }])}
          {courbe('Glycémie', 'g/L', [{ nom: 'Glycémie', cle: 'glycemie' }])}
        </div>
        <Erreur>{erreur}</Erreur>
        <details><summary>Toutes les mesures ({mesures.length})</summary><ul className="liste">{mesures.toReversed().map((m) => <li key={m.id} className="ligne">
          <span>{[m.systolique && `${m.systolique}/${m.diastolique} mmHg`, m.poids && `${m.poids} kg`, m.glycemie && `${m.glycemie} g/L`].filter(Boolean).join(' · ')}
            <small>{dateFr(m.mesure_le)} {heureFr(m.mesure_le)} · {m.par}</small></span>
          <button className="lien petit" disabled={occupe} onClick={() => confirm('Supprimer cette mesure ? La suppression sera notée dans le journal.') && lancer(async () => { await appel('constante_supprimer', { p_id: m.id }); await charger() })}>supprimer</button></li>)}</ul></details>
      </>}
    </section>
  )
}
