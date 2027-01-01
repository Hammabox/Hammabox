import { createClient } from '@supabase/supabase-js'
import type { Base } from './demo'

const url = import.meta.env.VITE_SUPABASE_URL as string | undefined
const cle = import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined
const supabase = url && cle ? createClient(url, cle) : null

/** Sans configuration Supabase, l'application tourne sur des données fictives. */
export const DEMO = !supabase

let base: Promise<Base> | undefined
let demoUid: string | null = null
const fichiers = new Map<string, Blob>()
const baseDemo = () => (base ??= import('./demo').then(async (m) => {
  const b = await m.creerBase()
  await m.remplir(b)
  return b
}))

export async function appel<T = void>(fn: string, args: Record<string, unknown> = {}): Promise<T> {
  if (!supabase) return (await (await baseDemo()).appeler(demoUid, fn, args)) as T
  const { data, error } = await supabase.rpc(fn, args)
  if (error) throw new Error(error.message)
  return data as T
}

export async function connecte() {
  return supabase ? !!(await supabase.auth.getSession()).data.session : !!demoUid
}

export async function connexion(email: string, motDePasse: string) {
  if (!supabase) {
    demoUid = await (await baseDemo()).id(email)
    if (!demoUid) throw new Error('Compte de démo inconnu')
    return
  }
  const { error } = await supabase.auth.signInWithPassword({ email, password: motDePasse })
  if (error) throw new Error(error.message === 'Invalid login credentials' ? 'Email ou mot de passe incorrect' : error.message)
}

export async function deconnexion() {
  demoUid = null
  // « local » : ne ferme pas la session ouverte sur un autre appareil.
  await supabase?.auth.signOut({ scope: 'local' })
}

export async function deposerDocument(uid: string, patient: string, type: string, nom: string, fichier: Blob) {
  const chemin = `${uid}/${crypto.randomUUID()}`
  if (supabase) {
    const { error } = await supabase.storage.from('documents').upload(chemin, fichier, { contentType: fichier.type })
    if (error) throw new Error(error.message)
  } else fichiers.set(chemin, fichier)
  return appel<string>('document_ajouter', { p_patient: patient, p_type: type, p_nom: nom, p_chemin: chemin, p_mime: fichier.type })
}

export async function lireDocument(chemin: string): Promise<Blob> {
  if (!supabase) {
    const f = fichiers.get(chemin)
    if (!f) throw new Error('Fichier introuvable')
    return f
  }
  const { data, error } = await supabase.storage.from('documents').download(chemin)
  if (error) throw new Error(error.message)
  return data
}

export async function changerMotDePasse(password: string) {
  const { error } = await supabase!.auth.updateUser({ password })
  if (error) throw new Error(error.message)
}

const ok = <T>({ data, error }: { data: T; error: Error | null }) => { if (error) throw new Error(error.message); return data as NonNullable<T> }

/** Second facteur (application de codes). La base refuse tout accès tant que le code n'est pas donné. */
export const doubleFacteur = {
  async requis() {
    if (!supabase) return false
    const n = ok(await supabase.auth.mfa.getAuthenticatorAssuranceLevel())
    return n.nextLevel === 'aal2' && n.currentLevel !== 'aal2'
  },
  async actif() {
    return ok(await supabase!.auth.mfa.listFactors()).totp[0]?.id ?? null
  },
  async preparer() {
    // Un essai abandonné laisse un facteur non vérifié qui bloquerait le suivant.
    for (const f of ok(await supabase!.auth.mfa.listFactors()).all)
      if (f.status === 'unverified') ok(await supabase!.auth.mfa.unenroll({ factorId: f.id }))
    const f = ok(await supabase!.auth.mfa.enroll({ factorType: 'totp' }))
    return { id: f.id, qr: f.totp.qr_code, secret: f.totp.secret }
  },
  async verifier(code: string, id?: string) {
    const factorId = id ?? (await this.actif())
    if (!factorId) throw new Error('Aucun code de sécurité sur ce compte')
    const { error } = await supabase!.auth.mfa.challengeAndVerify({ factorId, code: code.trim() })
    if (error) throw new Error('Code incorrect ou expiré')
  },
  async desactiver(factorId: string) {
    ok(await supabase!.auth.mfa.unenroll({ factorId }))
    await supabase!.auth.refreshSession()
  },
}
