export type Role = 'admin' | 'moderateur' | 'medecin' | 'secretaire' | 'ecran'
export type Mode = 'especes' | 'cheque' | 'carte'
export interface Parametres { nom_cabinet: string; adresse: string; telephone: string; seuil_attente: number; rappel_jours: number; verrou_min: number }
export interface Utilisateur { id: string; email: string; nom: string; role: Role; actif: boolean; tarif: number }
export interface Moi extends Utilisateur { parametres: Parametres }
export interface Medecin { id: string; nom: string; tarif: number }
export interface Patient {
  id: string; reference: string; nom: string; prenom: string; telephone: string; email: string
  naissance: string | null; maladie: string; accepte_nouveautes: boolean
}
export interface Rdv {
  id: string; patient_id: string; patient: string; reference: string; medecin: string; debut: string
  jour: string; heure: string; duree_min: number; motif: string; telephone: string; whatsapp_le: string | null; statut: 'prevu' | 'arrive' | 'annule' | 'absent'
}
export interface Paiement { id: string; numero: number; montant: number; mode: Mode; encaisse_le: string; annule_le: string | null; par: string }
export interface VisiteBase {
  id: string; patient_id: string; rdv_id: string | null; jour: string; arrivee: string; ausculte_le: string | null
  honoraires: number; annulee_le: string | null; annulation_motif: string | null; ticket: number; appelee_le: string | null; medecin: string; medecin_id: string; paye: number; paiements: Paiement[]
}
export interface Visite extends VisiteBase {
  patient: string; reference: string; telephone: string; maladie: string; allergies: string | null
}
export interface Doc { id: string; type: string; nom: string; chemin: string; mime: string; cree_le: string; auteur: string }
export interface Note { id: number; texte: string; cree_le: string; auteur: string }
export interface Fiche {
  patient: Patient; visites: VisiteBase[]; documents: Doc[]; notes: Note[] | null
  alertes: { allergies: string; traitements: string; maj_le: string; par: string } | null
  constantes: Constante[] | null
  derniere_ordonnance: { texte: string; cree_le: string } | null
  rdv: Omit<Rdv, 'jour' | 'heure' | 'patient' | 'reference' | 'telephone'>[]
}
export interface Cloture { id: number; jour: string; le: string; par: string; especes: number; remarque: string; enregistre: number; ecart: number }
interface Ligne { id: string; patient: string; jour: string }
export interface Bilan {
  auscultes: number; attendu: number; regle: number; encaisse: number; especes: number; cheque: number; carte: number
  impayes: (Ligne & { reste: number; reference: string })[]
  payes_non_auscultes: (Ligne & { paye: number; reference: string })[]
  visites_annulees: (Ligne & { motif: string; par: string })[]
  paiements_annules: (Ligne & { montant: number; motif: string; par: string })[]
  clotures: Cloture[] | null
}
export interface Caisse {
  total: number; especes: number; cheque: number; carte: number
  clotures: { id: number; cree_le: string; especes: number; remarque: string; par: string }[]
}
export interface Constante { id: number; mesure_le: string; systolique: number | null; diastolique: number | null; poids: number | null; glycemie: number | null; par: string }
export interface Depense { id: string; jour: string; categorie: string; libelle: string; montant: number; annulee_le: string | null; annulation_motif: string | null }
export interface Stats {
  mois: { mois: string; auscultes: number; travail: number; encaisse: number; absents: number; rdv: number; depenses: number | null }[]
  heures: { heure: number; arrivees: number }[]
}
