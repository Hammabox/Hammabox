import { Capacitor } from '@capacitor/core'
import type { Moi, Patient } from './types'

declare global {
  interface Window { cabinet?: { scanner(): Promise<Uint8Array<ArrayBuffer> | null> } }
}

export const mobile = Capacitor.isNativePlatform()
export const argent = (n: number) => `${n.toLocaleString('fr-FR', { minimumFractionDigits: 0, maximumFractionDigits: 3 })} DT`
export const isoJour = (d = new Date()) => d.toLocaleDateString('sv-SE', { timeZone: 'Africa/Tunis' })
/** Les jours « AAAA-MM-JJ » sont manipulés à midi pour ignorer les fuseaux. */
export const versDate = (j: string) => new Date(`${j}T12:00:00Z`)
export const plus = (j: string, n: number) => { const d = versDate(j); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10) }
export const jourFr = (j: string, o: Intl.DateTimeFormatOptions = { weekday: 'long', day: 'numeric', month: 'long' }) =>
  versDate(j).toLocaleDateString('fr-FR', { ...o, timeZone: 'UTC' })
export const dateFr = (t: string) => new Date(t).toLocaleDateString('fr-FR', { timeZone: 'Africa/Tunis' })
export const heureFr = (t: string) => new Date(t).toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit', timeZone: 'Africa/Tunis' })

// ---------------------------------------------------------------- Scan

/** Téléphone : scanner intégré (cadrage automatique, plusieurs pages, PDF). */
export async function scannerTelephone(): Promise<Blob | null> {
  const { DocumentScanner } = await import('@capacitor-mlkit/document-scanner')
  if (!(await DocumentScanner.isGoogleDocumentScannerModuleAvailable()).available) {
    await DocumentScanner.installGoogleDocumentScannerModule()
    throw new Error('Le scanner s’installe sur ce téléphone. Réessayez dans une minute.')
  }
  let r
  try {
    r = await DocumentScanner.scanDocument({ resultFormats: 'PDF', galleryImportAllowed: true, scannerMode: 'FULL' })
  } catch (e) {
    if (/cancel/i.test(String(e))) return null
    throw e
  }
  if (!r.pdf) return null
  const b = await (await fetch(Capacitor.convertFileSrc(r.pdf.uri))).blob()
  return new Blob([b], { type: 'application/pdf' })
}

/** Ordinateur Windows : scanner branché, via l'application .exe. */
export async function scannerBureau(): Promise<Blob | null> {
  const image = await window.cabinet!.scanner()
  return image && new Blob([image], { type: 'image/jpeg' })
}

/** Sur téléphone, un PDF s'ouvre, s'imprime ou se partage via les applications installées. */
export async function partager(nom: string, blob: Blob) {
  const { Filesystem, Directory } = await import('@capacitor/filesystem')
  const { Share } = await import('@capacitor/share')
  const data = await new Promise<string>((ok, ko) => {
    const l = new FileReader()
    l.onload = () => ok((l.result as string).split(',')[1])
    l.onerror = () => ko(l.error)
    l.readAsDataURL(blob)
  })
  const ext = blob.type === 'application/pdf' ? 'pdf' : blob.type.split('/')[1] || 'bin'
  const { uri } = await Filesystem.writeFile({ path: `${nom.replace(/[^\p{L}\p{N} -]/gu, '_')}.${ext}`, data, directory: Directory.Cache })
  try { await Share.share({ title: nom, files: [uri] }) } catch (e) { if (!/cancel/i.test(String(e))) throw e }
}

// ------------------------------------------------------- Notifications

export async function autoriserNotifications() {
  if (mobile) await (await import('@capacitor/local-notifications')).LocalNotifications.requestPermissions()
  else if ('Notification' in window && Notification.permission === 'default') await Notification.requestPermission()
}

export async function notifier(titre: string, corps: string) {
  if (mobile) {
    const { LocalNotifications } = await import('@capacitor/local-notifications')
    await LocalNotifications.schedule({ notifications: [{ id: 1, title: titre, body: corps }] })
  } else if ('Notification' in window && Notification.permission === 'granted') new Notification(titre, { body: corps })
}

// ----------------------------------------------------------------- PDF

async function page(moi: Moi, titre: string) {
  const { jsPDF } = await import('jspdf')
  const pdf = new jsPDF({ format: 'a5' })
  const c = moi.parametres
  const ecrire = (t: string, x: number, y: number, o: { taille?: number; gras?: boolean; align?: 'left' | 'center' | 'right' } = {}) => {
    // Les polices PDF de base ne contiennent que l'alphabet latin.
    if (/[^\u0000-\u00ff\u0152\u0153\u2013\u2014\u2018\u2019\u201c\u201d\u2026\u20ac]/.test(t))
      throw new Error('Le PDF ne gère que les caractères latins : réécrivez le texte sans lettres arabes ni symboles.')
    pdf.setFont('helvetica', o.gras ? 'bold' : 'normal').setFontSize(o.taille ?? 11)
    const lignes = pdf.splitTextToSize(t, 120) as string[]
    for (const l of lignes) {
      if (y > 180) { pdf.addPage(); y = 20 }
      pdf.text(l, x, y, { align: o.align })
      y += (o.taille ?? 11) * 0.55
    }
    return y
  }
  ecrire(c.nom_cabinet, 14, 18, { taille: 14, gras: true })
  ecrire(moi.nom, 14, 25)
  ecrire([c.adresse, c.telephone].filter(Boolean).join(' - '), 14, 31, { taille: 9 })
  pdf.line(14, 36, 134, 36)
  ecrire(titre, 74, 52, { taille: 16, gras: true, align: 'center' })
  return {
    ecrire,
    finir: (y: number) => {
      if (y > 165) { pdf.addPage(); y = 20 }
      ecrire(`Le ${jourFr(isoJour(), { day: '2-digit', month: '2-digit', year: 'numeric' })}`, 134, y + 12, { align: 'right' })
      ecrire('Signature et cachet', 134, y + 19, { align: 'right' })
      return pdf.output('blob')
    },
  }
}

export async function certificatPdf(moi: Moi, p: Patient, jours: number) {
  const f = (j: string) => jourFr(j, { day: '2-digit', month: '2-digit', year: 'numeric' })
  const debut = isoJour(), fin = plus(debut, jours - 1)
  const { ecrire, finir } = await page(moi, 'CERTIFICAT MÉDICAL')
  const y = ecrire(`Je soussigné(e), ${moi.nom}, certifie avoir examiné ce jour ${p.prenom} ${p.nom}`
    + `${p.naissance ? `, né(e) le ${f(p.naissance)}` : ''} (réf. ${p.reference}), et que son état de santé nécessite un repos de `
    + `${jours} jour${jours > 1 ? 's' : ''}, du ${f(debut)} au ${f(fin)} inclus, sauf complications.`, 14, 68)
  return finir(ecrire('Certificat remis à l\'intéressé(e) pour servir et valoir ce que de droit.', 14, y + 6))
}

export async function ordonnancePdf(moi: Moi, p: Patient, texte: string) {
  const { ecrire, finir } = await page(moi, 'ORDONNANCE')
  let y = ecrire(`${p.prenom} ${p.nom} - ${p.reference}`, 14, 66, { gras: true }) + 5
  for (const l of texte.split('\n')) y = l ? ecrire(l, 14, y) + 2 : y + 5
  return finir(y)
}
