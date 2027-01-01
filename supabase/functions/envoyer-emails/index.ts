// Prépare les rappels de rendez-vous puis envoie les emails en attente.
// Appelée toutes les 5 minutes par supabase/planifier-emails.sql.
import { createClient } from 'npm:@supabase/supabase-js@2'
import { encodeBase64 } from 'jsr:@std/encoding@1/base64'

interface Email {
  id: string; destinataire: string; sujet: string; corps: string
  chemin: string | null; fichier: string | null; mime: string | null
}

const env = (nom: string) => {
  const v = Deno.env.get(nom)
  if (!v) throw new Error(`Variable ${nom} manquante`)
  return v
}

Deno.serve(async (req) => {
  if (req.headers.get('x-cron-secret') !== env('CRON_SECRET')) return new Response('Interdit', { status: 403 })
  const cle = env('RESEND_API_KEY'), expediteur = env('EMAIL_EXPEDITEUR')
  const db = createClient(env('SUPABASE_URL'), env('SUPABASE_SERVICE_ROLE_KEY'))

  const rappels = await db.rpc('rappels_preparer')
  if (rappels.error) throw rappels.error
  const { data, error } = await db.rpc('emails_reserver')
  if (error) throw error

  let envoyes = 0
  for (const e of data as Email[]) {
    let erreur: string | null = null
    try {
      const attachments = []
      if (e.chemin) {
        const f = await db.storage.from('documents').download(e.chemin)
        if (f.error) throw f.error
        const ext = e.mime === 'application/pdf' ? 'pdf' : e.mime?.split('/')[1] ?? 'bin'
        attachments.push({ filename: `${e.fichier}.${ext}`, content: encodeBase64(await f.data.arrayBuffer()) })
      }
      const r = await fetch('https://api.resend.com/emails', {
        method: 'POST',
        headers: { Authorization: `Bearer ${cle}`, 'Content-Type': 'application/json', 'Idempotency-Key': e.id },
        body: JSON.stringify({ from: expediteur, to: [e.destinataire], subject: e.sujet, text: e.corps, attachments }),
      })
      if (!r.ok) throw new Error(`Resend ${r.status} : ${await r.text()}`)
      envoyes++
    } catch (x) {
      erreur = x instanceof Error ? x.message : String(x)
    }
    const fin = await db.rpc('email_resultat', { p_id: e.id, p_erreur: erreur })
    if (fin.error) throw fin.error
    await new Promise((ok) => setTimeout(ok, 600)) // limite de débit du service d'envoi
  }
  return Response.json({ rappels: rappels.data, envoyes, echecs: (data as Email[]).length - envoyes })
})
