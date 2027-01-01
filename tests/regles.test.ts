import type { PGlite } from '@electric-sql/pglite'
import { afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { creerBase, lier, remplir, type Base } from '../src/demo'
import type { Bilan, Caisse, Fiche, Stats, Visite } from '../src/types'

let b: Base, doc: string, med: string, sec: string, mod: string, patient: string
const appel = <T = unknown>(u: string | null, fn: string, a?: Record<string, unknown>) => b.appeler(u, fn, a) as Promise<T>
const jour = async () => (await b.db.query<{ j: string }>('select aujourdhui()::text as j')).rows[0].j
const bilan = async (u: string) => { const j = await jour(); return appel<Bilan>(u, 'bilan', { p_du: j, p_au: j }) }
const visite = (p = patient, m = doc) => appel<string>(sec, 'visite_creer', { p_patient: p, p_medecin: m })
const nouveau = async (nom: string, extra = {}) => (await appel<{ patient: { id: string; reference: string } }>(
  sec, 'patient_enregistrer', { p: { nom, prenom: 'Test', email: `${nom}@example.com`, ...extra } })).patient

let modele: Base
beforeAll(async () => { modele = await creerBase() }, 30000)
afterEach(() => b.db.close())
beforeEach(async () => {
  b = lier(await modele.db.clone() as PGlite);
  [doc, med, sec, mod] = (await Promise.all(['docteur', 'medecin', 'secretaire', 'moderateur'].map((n) => b.id(`${n}@demo.tn`)))) as string[]
  patient = (await nouveau('a')).id
}, 30000)

describe('contrôle de la caisse', () => {
  it('compare ce que le médecin a fait et ce que le secrétariat a encaissé', async () => {
    const v1 = await visite(), v2 = await visite((await nouveau('b')).id), v3 = await visite((await nouveau('c')).id)
    for (const v of [v1, v2]) await appel(doc, 'visite_ausculter', { p_id: v, p_ausculte: true, p_honoraires: 50 })
    await appel(sec, 'paiement_ajouter', { p_visite: v1, p_montant: 50, p_mode: 'especes' })
    await appel(sec, 'paiement_ajouter', { p_visite: v2, p_montant: 20, p_mode: 'especes' })
    await appel(sec, 'paiement_ajouter', { p_visite: v3, p_montant: 50, p_mode: 'carte' })
    await appel(sec, 'caisse_cloturer', { p_especes: 60, p_remarque: '' })
    const r = await bilan(doc)
    expect(r).toMatchObject({ auscultes: 2, attendu: 100, regle: 70, encaisse: 120, especes: 70, carte: 50 })
    expect(r.impayes).toMatchObject([{ id: v2, reste: 30 }])
    expect(r.payes_non_auscultes).toMatchObject([{ id: v3, paye: 50 }])
    expect(r.clotures).toMatchObject([{ especes: 60, enregistre: 70, ecart: -10 }])
    expect(await appel<Caisse>(sec, 'caisse_du_jour')).toMatchObject({ total: 120, especes: 70 })
  })

  it('interdit au secrétariat de fausser les comptes', async () => {
    const v = await visite()
    await expect(appel(sec, 'visite_ausculter', { p_id: v, p_ausculte: true, p_honoraires: 10 })).rejects.toThrow('Accès refusé')
    await appel(sec, 'paiement_ajouter', { p_visite: v, p_montant: 50, p_mode: 'especes' })
    const [x] = await appel<Visite[]>(sec, 'visites_du_jour', { p_jour: await jour() })
    await expect(appel(sec, 'paiement_annuler', { p_id: x.paiements[0].id, p_motif: 'x' })).rejects.toThrow('Accès refusé')
    await expect(appel(sec, 'visite_annuler', { p_id: v, p_motif: 'x' })).rejects.toThrow('payée')
    await expect(bilan(sec)).rejects.toThrow('Accès refusé')
    await expect(appel(sec, 'paiement_ajouter', { p_visite: v, p_montant: 1, p_mode: 'especes' })).rejects.toThrow('reste à payer')
  })

  it('montre au médecin toute visite ou tout paiement annulé', async () => {
    const v = await visite()
    await expect(appel(sec, 'visite_annuler', { p_id: v, p_motif: ' ' })).rejects.toThrow('motif')
    await appel(sec, 'visite_annuler', { p_id: v, p_motif: 'parti' })
    expect((await bilan(doc)).visites_annulees).toMatchObject([{ motif: 'parti' }])
    const w = await visite()
    await appel(doc, 'visite_ausculter', { p_id: w, p_ausculte: true, p_honoraires: 50 })
    await expect(appel(sec, 'visite_annuler', { p_id: w, p_motif: 'x' })).rejects.toThrow('ne peut pas')
  })

  it('ne laisse ni modifier ni effacer, même avec un accès direct à la base', async () => {
    const v = await visite()
    await appel(sec, 'paiement_ajouter', { p_visite: v, p_montant: 50, p_mode: 'especes' })
    for (const q of ['delete from paiements', 'update paiements set montant = 1', 'delete from visites', 'delete from journal'])
      await expect(b.db.exec(q)).rejects.toThrow()
  })

  it('limite chaque médecin à ses propres chiffres', async () => {
    const v = await visite()
    await expect(appel(med, 'visite_ausculter', { p_id: v, p_ausculte: true, p_honoraires: 5 })).rejects.toThrow('introuvable')
    await appel(doc, 'visite_ausculter', { p_id: v, p_ausculte: true, p_honoraires: 50 })
    expect((await bilan(med)).auscultes).toBe(0)
  })
})

describe('accès', () => {
  it('bloque les tables, les anonymes, les comptes inactifs et les fonctions internes', async () => {
    const tables = (await b.db.query<{ t: string }>("select tablename as t from pg_tables where schemaname = 'public'")).rows
    expect(tables.length).toBe(16)
    for (const { t } of tables) for (const r of ['anon', 'authenticated'])
      await expect(b.db.transaction(async (tx) => { await tx.exec(`set local role ${r}`); await tx.exec(`select * from ${t}`) }), t).rejects.toThrow('permission denied')
    await expect(appel(null, 'moi')).rejects.toThrow('permission denied')
    for (const f of ['rappels_preparer', 'emails_reserver']) await expect(appel(sec, f)).rejects.toThrow('permission denied')
    await expect(appel(sec, 'initialiser_admin', { p_email: 'x', p_nom: 'x' })).rejects.toThrow('permission denied')
    await b.db.query("insert into auth.users (email) values ('neuf@demo.tn')")
    await expect(appel(await b.id('neuf@demo.tn'), 'patients_chercher', { q: '' })).rejects.toThrow('non activé')
  })

  it('cache le contenu médical au secrétariat et au modérateur', async () => {
    await appel(doc, 'note_ajouter', { p_patient: patient, p_texte: 'confidentiel' })
    await appel(doc, 'document_ajouter', { p_patient: patient, p_type: 'analyse', p_nom: 'a', p_chemin: `${doc}/a`, p_mime: 'image/png' })
    const f = await appel<Fiche>(sec, 'patient_fiche', { p_id: patient })
    expect(f.notes).toBeNull(); expect(f.documents).toEqual([])
    expect(await appel(sec, 'fichier_lisible', { p_chemin: `${doc}/a` })).toBe(false)
    expect(await appel(med, 'fichier_lisible', { p_chemin: `${doc}/a` })).toBe(true)
    await expect(appel(mod, 'patients_chercher', { q: '' })).rejects.toThrow('Accès refusé')
    await expect(appel(sec, 'document_ajouter', { p_patient: patient, p_type: 'autre', p_nom: 'a', p_chemin: `${doc}/b`, p_mime: 'x' })).rejects.toThrow('invalide')
  })

  it('empêche le modérateur de créer un médecin ou de toucher à l’admin', async () => {
    const m = (p_id: string, p_role: string) => appel(mod, 'utilisateur_modifier', { p_id, p_nom: 'x', p_role, p_actif: true, p_tarif: 0 })
    await expect(m(sec, 'medecin')).rejects.toThrow('administrateur')
    await expect(m(doc, 'secretaire')).rejects.toThrow('administrateur')
    await m(sec, 'secretaire')
  })
})

describe('lot 1', () => {
  it('numérote les reçus sans trou, même après un refus, et fige le numéro', async () => {
    const payer = (v: string, m: number) => appel(sec, 'paiement_ajouter', { p_visite: v, p_montant: m, p_mode: 'especes' })
    const v = await visite()
    await payer(v, 10)
    await expect(payer(v, 999)).rejects.toThrow()
    await expect(payer(v, -1)).rejects.toThrow()
    await payer(v, 10)
    const [x] = await appel<Visite[]>(sec, 'visites_du_jour', { p_jour: await jour() })
    expect(x.paiements.map((p) => p.numero)).toEqual([1, 2])
    await expect(b.db.exec('update paiements set numero = 9 where numero = 1')).rejects.toThrow('modifié')
  })

  it('réserve allergies et ordonnances aux médecins', async () => {
    await visite()
    await appel(doc, 'alertes_enregistrer', { p_patient: patient, p_allergies: 'Pénicilline', p_traitements: 'x' })
    await appel(doc, 'ordonnance_ajouter', { p_patient: patient, p_texte: 'un' })
    await appel(med, 'ordonnance_ajouter', { p_patient: patient, p_texte: 'deux' })
    expect(await appel(med, 'patient_fiche', { p_id: patient })).toMatchObject({ alertes: { allergies: 'Pénicilline' }, derniere_ordonnance: { texte: 'deux' } })
    const vu = JSON.stringify([await appel(sec, 'patient_fiche', { p_id: patient }), await appel(sec, 'visites_du_jour', { p_jour: await jour() }), await appel(sec, 'patients_chercher', { q: '' })])
    expect(vu).not.toContain('Pénicilline'); expect(vu).not.toContain('deux')
    for (const [f, a] of [['alertes_enregistrer', { p_patient: patient, p_allergies: '', p_traitements: '' }], ['modeles_liste', {}], ['ordonnance_ajouter', { p_patient: patient, p_texte: 'x' }]] as const)
      await expect(appel(sec, f, a)).rejects.toThrow('Accès refusé')
  })

  it('garde les modèles propres à chaque médecin', async () => {
    await appel(doc, 'modele_enregistrer', { p_nom: 'a', p_texte: '1' })
    await appel(doc, 'modele_enregistrer', { p_nom: 'a', p_texte: '2' })
    const m = await appel<{ id: string; texte: string }[]>(doc, 'modeles_liste')
    expect(m).toMatchObject([{ texte: '2' }])
    await appel(med, 'modele_supprimer', { p_id: m[0].id })
    expect(await appel(med, 'modeles_liste')).toEqual([])
    expect(await appel(doc, 'modeles_liste')).toHaveLength(1)
  })

  it('rattache le patient scanné à son rendez-vous du jour', async () => {
    await b.db.query("insert into rendez_vous (patient_id, medecin_id, debut) values ($1, $2, now())", [patient, doc])
    await visite()
    const [v] = await appel<Visite[]>(sec, 'visites_du_jour', { p_jour: await jour() })
    expect(v.rdv_id).not.toBeNull()
  })

  it('n’ouvre aucune fonction aux anonymes ni les fonctions internes aux comptes', async () => {
    const ouvertes = async (r: string) => (await b.db.query<{ f: string }>(
      `select proname as f from pg_proc where pronamespace = 'public'::regnamespace and has_function_privilege('${r}', oid, 'execute')`)).rows.map((x) => x.f)
    expect(await ouvertes('anon')).toEqual([])
    const a = await ouvertes('authenticated')
    for (const f of ['numeroter_recu', 'paiements_de', 'tracer', 'preparer_email', 'initialiser_admin']) expect(a).not.toContain(f)
  })
})

describe('lot 2 et sécurité', () => {
  it('bloque tout, fichiers compris, sans le second facteur une fois activé', async () => {
    await appel(doc, 'document_ajouter', { p_patient: patient, p_type: 'analyse', p_nom: 'a', p_chemin: `${doc}/a`, p_mime: 'x' })
    await b.db.query("insert into auth.mfa_factors values ($1, 'verified')", [doc])
    await expect(appel(doc, 'patients_chercher', { q: '' })).rejects.toThrow('Code de sécurité')
    await expect(appel(doc, 'moi')).rejects.toThrow('Code de sécurité')
    expect(await appel(doc, 'fichier_lisible', { p_chemin: `${doc}/a` })).toBe(false)
    expect(await appel(doc, 'fichier_deposable', { chemin: `${doc}/b` })).toBe(false)
    await b.db.exec("set app.aal = 'aal2'")
    await appel(doc, 'moi')
    expect(await appel(doc, 'fichier_lisible', { p_chemin: `${doc}/a` })).toBe(true)
  })

  it('ne donne au compte écran que les numéros appelés', async () => {
    const ecran = (await b.id('ecran@demo.tn'))!
    const v = await visite()
    await appel(doc, 'visite_appeler', { p_id: v })
    const vu = await appel(ecran, 'ecran_attente')
    expect(vu).toMatchObject({ attente: 0, appels: [{ ticket: 1, medecin: 'Dr Salma Trabelsi' }] })
    expect(JSON.stringify(vu)).not.toContain('Test')
    const j = await jour()
    for (const [f, a] of [['patients_chercher', { q: '' }], ['patient_fiche', { p_id: patient }], ['visites_du_jour', { p_jour: j }], ['rdv_liste', { du: j, au: j }], ['caisse_du_jour', {}], ['statistiques', {}]] as const)
      await expect(appel(ecran, f, a), f).rejects.toThrow('Accès refusé')
    expect(await appel(ecran, 'fichier_deposable', { chemin: `${ecran}/x` })).toBe(false)
  })

  it('trace qui ouvre quel dossier, et chaque export', async () => {
    await appel(sec, 'patient_fiche', { p_id: patient }); await appel(sec, 'patient_fiche', { p_id: patient })
    expect(await appel(doc, 'journal_liste', { p_dossiers: true })).toMatchObject([{ action: 'dossier_ouvert', par: 'Ines (secrétariat)' }])
    const j = await jour()
    await appel(doc, 'export_donnees', { p_du: j, p_au: j })
    expect(await appel(doc, 'journal_liste', { p_dossiers: false })).toContainEqual(expect.objectContaining({ action: 'export_excel' }))
    for (const u of [med, sec, mod]) await expect(appel(u, 'export_donnees', { p_du: j, p_au: j })).rejects.toThrow('Accès refusé')
  })

  it('calcule le résultat du mois et cache les dépenses aux autres', async () => {
    const v = await visite()
    await appel(doc, 'visite_ausculter', { p_id: v, p_ausculte: true, p_honoraires: 50 })
    await appel(sec, 'paiement_ajouter', { p_visite: v, p_montant: 50, p_mode: 'especes' })
    await appel(doc, 'depense_ajouter', { p_jour: await jour(), p_categorie: 'loyer', p_libelle: '', p_montant: 20 })
    const s = await appel<Stats>(doc, 'statistiques')
    expect(s.mois).toHaveLength(12)
    expect(s.mois[11]).toMatchObject({ auscultes: 1, travail: 50, encaisse: 50, depenses: 20 })
    expect((await appel<Stats>(med, 'statistiques')).mois[11]).toMatchObject({ travail: 0, depenses: null })
    for (const u of [med, sec, mod]) await expect(appel(u, 'depenses_liste', { p_du: await jour(), p_au: await jour() })).rejects.toThrow('Accès refusé')
  })

  it('refuse les mesures incohérentes et les cache au secrétariat', async () => {
    const m = (s: number | null, d: number | null, p: number | null = null) => appel(doc, 'constantes_ajouter', { p_patient: patient, p_systolique: s, p_diastolique: d, p_poids: p, p_glycemie: null })
    await expect(m(null, null)).rejects.toThrow('au moins'); await expect(m(120, null)).rejects.toThrow('deux valeurs'); await expect(m(80, 120)).rejects.toThrow('inversée')
    await m(120, 80, 70.5)
    const f = await appel<Fiche>(doc, 'patient_fiche', { p_id: patient })
    expect(f.constantes).toMatchObject([{ systolique: 120, poids: 70.5 }])
    expect((await appel<Fiche>(sec, 'patient_fiche', { p_id: patient })).constantes).toBeNull()
    await expect(appel(med, 'constante_supprimer', { p_id: f.constantes![0].id })).rejects.toThrow('auteur')
  })
})

describe('patients, rendez-vous et emails', () => {
  it('donne une référence unique, l’envoie et signale les doublons', async () => {
    const p = await nouveau('Unique')
    expect(p.reference).toMatch(/^PAT-\d{6}$/)
    const { rows } = await b.db.query<{ corps: string }>('select corps from emails where patient_id = $1', [p.id])
    expect(rows[0].corps).toContain(p.reference)
    expect(await appel(sec, 'patient_enregistrer', { p: { nom: 'unique', prenom: 'TEST' } })).toHaveProperty('doublon.id', p.id)
    expect(await appel(sec, 'patients_chercher', { q: p.reference.toLowerCase() })).toHaveLength(1)
  })

  it('refuse deux rendez-vous sur le même créneau et rappelle une seule fois à J-2', async () => {
    await b.db.exec('delete from emails')
    const dans = async (n: number) => (await b.db.query<{ j: string }>('select (aujourdhui() + $1::int)::text as j', [n])).rows[0].j
    const rdv = async (n: number, h: string) => appel<string>(sec, 'rdv_creer', { p_patient: patient, p_medecin: doc, p_jour: await dans(n), p_heure: h, p_duree: 20, p_motif: '' })
    await rdv(2, '09:00'); await rdv(3, '09:00')
    await expect(rdv(2, '09:10')).rejects.toThrow('déjà pris')
    await rdv(2, '09:20').then((id) => appel(sec, 'rdv_statut', { p_id: id, p_statut: 'annule' }))
    await b.db.exec('select rappels_preparer(); select rappels_preparer();')
    const { rows } = await b.db.query<{ corps: string }>('select corps from emails')
    expect(rows).toHaveLength(1); expect(rows[0].corps).toContain('09:00')
    const prendre = async () => (await b.db.query<{ r: unknown[] }>('select emails_reserver() as r')).rows[0].r
    expect(await prendre()).toHaveLength(1); expect(await prendre()).toHaveLength(0)
  })

  it('remplit la démo sans erreur', async () => {
    await remplir(b)
    expect((await bilan(doc))).toMatchObject({ auscultes: 3, attendu: 150, encaisse: 100 })
  })
})
