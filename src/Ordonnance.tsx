import { X } from 'lucide-react'
import { useState } from 'react'
import { appel } from './api'
import { dateFr, ordonnancePdf } from './outils'
import type { Fiche } from './types'
import { Allergies, Champ, Erreur, Formulaire, Modale, useAction, useDonnees, useMoi } from './ui'

export function Ordonnance({ fiche, creer, fermer }: { fiche: Fiche; creer: (type: string, nom: string, b: Blob) => Promise<void>; fermer: () => void }) {
  const { moi } = useMoi()
  const [texte, setTexte] = useState('')
  const [nom, setNom] = useState('')
  const modeles = useDonnees<{ id: string; nom: string; texte: string }[]>('modeles_liste')
  const { occupe, erreur, lancer } = useAction()
  const ajouter = (t: string) => setTexte((x) => (x.trim() ? `${x.trimEnd()}\n\n${t}` : t))
  const derniere = fiche.derniere_ordonnance
  return (
    <Modale titre="Ordonnance" fermer={fermer}>
      <Allergies texte={fiche.alertes?.allergies ?? null} />
      {fiche.alertes?.traitements && <p className="aide">Traitements en cours : {fiche.alertes.traitements}</p>}
      <div className="puces">
        {derniere && <button type="button" onClick={() => ajouter(derniere.texte)}>Dernière ordonnance ({dateFr(derniere.cree_le)})</button>}
        {modeles.data?.map((m) => <span key={m.id}>
          <button type="button" onClick={() => ajouter(m.texte)}>{m.nom}</button>
          <button type="button" className="croix-puce" aria-label={`Supprimer le modèle ${m.nom}`} disabled={occupe}
            onClick={() => confirm(`Supprimer le modèle « ${m.nom} » ?`) && lancer(async () => { await appel('modele_supprimer', { p_id: m.id }); await modeles.charger() })}><X size={16} /></button>
        </span>)}
      </div>
      <Formulaire bouton="Créer l’ordonnance" envoyer={async () => {
        const pdf = await ordonnancePdf(moi, fiche.patient, texte)
        await appel('ordonnance_ajouter', { p_patient: fiche.patient.id, p_texte: texte })
        await creer('ordonnance', 'Ordonnance', pdf)
      }}>
        <Champ nom="Prescription"><textarea rows={8} required value={texte} onChange={(e) => setTexte(e.target.value)} /></Champ>
      </Formulaire>
      {texte.trim() && <div className="enligne">
        <input aria-label="Nom du modèle" placeholder="Nom du modèle, ex. : Angine" value={nom} onChange={(e) => setNom(e.target.value)} />
        <button type="button" disabled={occupe || !nom.trim()} onClick={() => {
          if (modeles.data?.some((m) => m.nom === nom.trim()) && !confirm(`Remplacer le modèle « ${nom.trim()} » ?`)) return
          void lancer(async () => { await appel('modele_enregistrer', { p_nom: nom, p_texte: texte }); setNom(''); await modeles.charger() })
        }}>Garder comme modèle</button>
      </div>}
      <Erreur>{erreur || modeles.erreur}</Erreur>
    </Modale>
  )
}
