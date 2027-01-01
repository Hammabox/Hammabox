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
  await supabase?.auth.signOut()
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
