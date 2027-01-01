// Mode démo : la vraie base (même fichier SQL que Supabase) tourne en mémoire.
// Sert aussi aux tests automatiques, qui vérifient donc les vraies règles.
import { PGlite } from '@electric-sql/pglite'
import cabinet from '../supabase/migrations/20270101000000_cabinet.sql?raw'
import lot1 from '../supabase/migrations/20270102000000_lot1.sql?raw'

// Le strict minimum de ce que Supabase fournit d'origine.
const socle = `
  create role anon; create role authenticated; create role service_role;
  create schema auth; create schema storage;
  create table auth.users (id uuid primary key default gen_random_uuid(), email text);
  create function auth.uid() returns uuid language sql stable
    as $$ select nullif(current_setting('app.uid', true), '')::uuid $$;
  create table storage.buckets (id text, name text, public boolean);
  create table storage.objects (bucket_id text, name text);
  alter table storage.objects enable row level security;
  grant usage on schema auth, storage, public to anon, authenticated, service_role;
  grant select, insert on storage.objects to authenticated;
`

export const comptes = [
  { email: 'docteur@demo.tn', nom: 'Dr Salma Trabelsi', role: 'admin', tarif: 50 },
  { email: 'medecin@demo.tn', nom: 'Dr Karim Jaziri', role: 'medecin', tarif: 40 },
  { email: 'secretaire@demo.tn', nom: 'Ines (secrétariat)', role: 'secretaire', tarif: 0 },
  { email: 'moderateur@demo.tn', nom: 'Black AX', role: 'moderateur', tarif: 0 },
]

export async function creerBase() {
  const db = await PGlite.create()
  await db.exec(socle)
  await db.exec(cabinet)
  await db.exec(lot1)
  for (const c of comptes) {
    await db.query('insert into auth.users (email) values ($1)', [c.email])
    await db.query('update utilisateurs set nom = $2, role = $3, tarif = $4, actif = true where email = $1',
      [c.email, c.nom, c.role, c.tarif])
  }
  return lier(db)
}

export function lier(db: PGlite) {
  // Appelle une fonction exactement comme le ferait Supabase : rôle
  // « authenticated » et identité de la personne connectée.
  async function appeler(uid: string | null, fn: string, args: Record<string, unknown> = {}) {
    const noms = Object.keys(args)
    if (![fn, ...noms].every((n) => /^[a-z_]+$/.test(n))) throw new Error('Nom invalide')
    return db.transaction(async (tx) => {
      await tx.query("select set_config('app.uid', $1, true)", [uid ?? ''])
      await tx.exec(`set local role ${uid ? 'authenticated' : 'anon'}`)
      const r = await tx.query<{ r: unknown }>(
        `select ${fn}(${noms.map((n, i) => `${n} => $${i + 1}`).join(', ')}) as r`, Object.values(args))
      return r.rows[0]?.r
    })
  }
  const id = async (email: string) =>
    (await db.query<{ id: string }>('select id from utilisateurs where email = $1', [email])).rows[0]?.id ?? null

  return { db, appeler, id }
}
export type Base = ReturnType<typeof lier>

export async function remplir({ db, appeler, id }: Base) {
  const doc = (await id('docteur@demo.tn'))!, autre = (await id('medecin@demo.tn'))!, sec = (await id('secretaire@demo.tn'))!
  const gens: [string, string, string, string][] = [
    ['Ben Salah', 'Amira', '1988-04-12', 'Hypertension'], ['Gharbi', 'Youssef', '1975-09-30', 'Diabète type 2'],
    ['Mansouri', 'Leïla', '1992-01-21', 'Migraine'], ['Chebbi', 'Nabil', '1960-06-03', 'Arthrose'],
    ['Ayari', 'Rim', '2001-11-17', 'Asthme'], ['Khelifi', 'Omar', '1983-02-08', 'Lombalgie'],
    ['Dridi', 'Sonia', '1979-07-25', 'Suivi thyroïde'], ['Bouazizi', 'Hedi', '1955-12-02', 'Hypertension'],
    ['Jebali', 'Mouna', '1996-05-14', 'Angine'], ['Hamdi', 'Walid', '1987-08-19', 'Gastrite'],
    ['Zouari', 'Faten', '1990-10-06', 'Allergie saisonnière'], ['Sassi', 'Anis', '1971-03-28', 'Contrôle annuel'],
  ]
  const ids: string[] = []
  for (const [i, [nom, prenom, naissance, maladie]] of gens.entries()) {
    const r = await appeler(sec, 'patient_enregistrer', { p: {
      nom, prenom, naissance, maladie, telephone: `55 555 ${100 + i}`,
      email: `${prenom.normalize('NFD').replace(/[^a-zA-Z]/g, '').toLowerCase()}@example.com`, accepte_nouveautes: i % 2 === 0,
    } }) as { patient: { id: string } }
    ids.push(r.patient.id)
  }
  const visites: string[] = []
  for (const p of ids.slice(0, 11))
    visites.push(await appeler(sec, 'visite_creer', { p_patient: p, p_medecin: doc }) as string)
  await appeler(sec, 'visite_creer', { p_patient: ids[11], p_medecin: autre })
  for (const v of visites.slice(0, 3))
    await appeler(doc, 'visite_ausculter', { p_id: v, p_ausculte: true, p_honoraires: 50 })
  await appeler(sec, 'paiement_ajouter', { p_visite: visites[0], p_montant: 50, p_mode: 'especes' })
  await appeler(sec, 'paiement_ajouter', { p_visite: visites[1], p_montant: 50, p_mode: 'carte' })
  await appeler(doc, 'note_ajouter', { p_patient: ids[0], p_texte: 'Tension 14/9. Poursuivre le traitement, contrôle dans un mois.' })
  await appeler(doc, 'alertes_enregistrer', { p_patient: ids[0], p_allergies: 'Pénicilline', p_traitements: 'Amlodipine 5 mg' })
  await appeler(doc, 'alertes_enregistrer', { p_patient: ids[3], p_allergies: 'Aspirine', p_traitements: '' })
  await appeler(doc, 'ordonnance_ajouter', { p_patient: ids[0], p_texte: 'Amlodipine 5 mg\n1 comprimé le matin, 30 jours' })
  await appeler(doc, 'modele_enregistrer', { p_nom: 'Fièvre adulte', p_texte: 'Paracétamol 1 g\n1 comprimé toutes les 6 heures si besoin, 5 jours' })
  await appeler(doc, 'modele_enregistrer', { p_nom: 'Bilan sanguin', p_texte: 'NFS, glycémie à jeun, créatinine, bilan lipidique' })
  const jours = [1, 1, 2, 2, 3, 5, 6, 8]
  for (const [i, j] of jours.entries()) {
    const { rows } = await db.query<{ j: string }>("select (aujourdhui() + $1::int)::text as j", [j])
    await appeler(sec, 'rdv_creer', { p_patient: ids[i], p_medecin: i % 3 === 2 ? autre : doc, p_jour: rows[0].j,
      p_heure: `${9 + i}:${i % 2 ? '30' : '00'}`, p_duree: 20, p_motif: 'Contrôle' })
  }
  await db.exec('select rappels_preparer()')
}
