import { Capacitor } from '@capacitor/core'
import type { Moi, Paiement, Patient } from './types'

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

/** Numéro au format international sans « + ». Huit chiffres : numéro tunisien. */
export function numeroWhatsApp(t: string) {
  const n = t.replace(/\D/g, '').replace(/^00/, '')
  if (n.length === 8) return `216${n}`
  return n.length >= 10 && n.length <= 15 && /^\s*(\+|00|216)/.test(t) ? n : null
}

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

/** Efface les copies laissées par un partage : elles contiennent des données de patients. */
export async function effacerPartages() {
  if (!mobile) return
  const { Filesystem, Directory } = await import('@capacitor/filesystem')
  await Filesystem.rmdir({ path: 'partage', directory: Directory.Cache, recursive: true }).catch(() => {})
}

/** Sur téléphone, un fichier s'ouvre, s'imprime ou se partage via les applications installées. */
export async function partager(nom: string, blob: Blob, ext = blob.type === 'application/pdf' ? 'pdf' : blob.type.split('/')[1] || 'bin') {
  const { Filesystem, Directory } = await import('@capacitor/filesystem')
  const { Share } = await import('@capacitor/share')
  const data = await new Promise<string>((ok, ko) => {
    const l = new FileReader()
    l.onload = () => ok((l.result as string).split(',')[1])
    l.onerror = () => ko(l.error)
    l.readAsDataURL(blob)
  })
  await effacerPartages()
  const { uri } = await Filesystem.writeFile({ path: `partage/${nom.replace(/[^\p{L}\p{N} -]/gu, '_')}.${ext}`, data, directory: Directory.Cache, recursive: true })
  try { await Share.share({ title: nom, files: [uri] }) } catch (e) { if (!/cancel/i.test(String(e))) throw e }
}

export async function enregistrer(nom: string, ext: string, blob: Blob) {
  if (mobile) return partager(nom, blob, ext)
  const a = document.createElement('a')
  a.href = URL.createObjectURL(blob); a.download = `${nom}.${ext}`; a.click()
  setTimeout(() => URL.revokeObjectURL(a.href), 60000)
}

interface Export {
  paiements: { numero: number; jour: string; reference: string; patient: string; medecin: string; mode: Paiement['mode']; montant: number; par: string; annule: boolean; motif: string | null }[]
  patients: { reference: string; nom: string; prenom: string; telephone: string; email: string }[]
  depenses: { jour: string; categorie: string; libelle: string; montant: number }[]
}
export async function exporterExcel(d: Export, categories: Record<string, string>): Promise<Blob> {
  const { default: ecrire } = await import('write-excel-file/browser')
  // Type « String » imposé : un nom commençant par « = » ne devient jamais une formule.
  const t = (value: string) => ({ value, type: String })
  const n = (value: number) => ({ value, type: Number, format: '#,##0.000' })
  const j = (x: string) => ({ value: versDate(x), type: Date, format: 'dd/mm/yyyy' })
  const feuille = (sheet: string, titres: string[], lignes: object[][], largeurs: number[]) =>
    ({ sheet, data: [titres.map((value) => ({ value, type: String, fontWeight: 'bold' as const })), ...lignes], columns: largeurs.map((width) => ({ width })), stickyRowsCount: 1 })
  return ecrire([
    feuille('Paiements', ['Reçu', 'Date', 'Référence', 'Patient', 'Médecin', 'Mode', 'Montant (DT)', 'Montant annulé (DT)', 'Reçu par', 'Motif d’annulation'],
      d.paiements.map((p) => [{ value: p.numero, type: Number }, j(p.jour), t(p.reference), t(p.patient), t(p.medecin), t(modes[p.mode]), n(p.annule ? 0 : p.montant), n(p.annule ? p.montant : 0), t(p.par), t(p.motif ?? '')]),
      [8, 12, 13, 26, 24, 11, 14, 20, 22, 26]),
    feuille('Dépenses', ['Date', 'Catégorie', 'Détail', 'Montant (DT)'], d.depenses.map((x) => [j(x.jour), t(categories[x.categorie]), t(x.libelle), n(x.montant)]), [12, 22, 30, 14]),
    feuille('Patients', ['Référence', 'Nom', 'Prénom', 'Téléphone', 'Email'], d.patients.map((p) => [t(p.reference), t(p.nom), t(p.prenom), t(p.telephone), t(p.email)]), [13, 22, 22, 16, 30]),
  ] as Parameters<typeof ecrire>[0]).toBlob()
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

async function page(moi: Moi, titre: string, auteur = moi.nom) {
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
  ecrire(auteur, 14, 25)
  ecrire([c.adresse, c.telephone].filter(Boolean).join(' - '), 14, 31, { taille: 9 })
  pdf.line(14, 36, 134, 36)
  ecrire(titre, 74, 52, { taille: 16, gras: true, align: 'center' })
  const qr = async (ref: string, x: number, y: number, taille: number) =>
    pdf.addImage(await (await import('qrcode')).toDataURL(ref, { margin: 1, width: 400 }), 'PNG', x, y, taille, taille)
  return {
    ecrire, qr, pdf,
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

const modes = { especes: 'espèces', cheque: 'chèque', carte: 'carte' }

export async function recuPdf(moi: Moi, patient: string, reference: string, medecin: string, p: Paiement) {
  const { ecrire, qr, pdf } = await page(moi, `REÇU N° ${String(p.numero).padStart(6, '0')}`, medecin)
  let y = 70
  for (const l of [`Patient : ${patient} (${reference})`, `Date : ${dateFr(p.encaisse_le)} à ${heureFr(p.encaisse_le)}`,
    `Mode de paiement : ${modes[p.mode]}`, `Reçu par : ${p.par}`]) y = ecrire(l, 14, y) + 2
  ecrire(`Montant : ${argent(p.montant).replace(/[\u202f\u00a0]/g, ' ')}`, 14, y + 6, { taille: 16, gras: true })
  if (p.annule_le) ecrire(`PAIEMENT ANNULÉ LE ${dateFr(p.annule_le)}`, 14, y + 18, { gras: true })
  await qr(reference, 104, 112, 30)
  ecrire('À présenter à la prochaine visite', 134, 146, { taille: 8, align: 'right' })
  return pdf.output('blob')
}

export async function cartePdf(moi: Moi, p: Patient) {
  const { ecrire, qr, pdf } = await page(moi, 'CARTE PATIENT', '')
  await qr(p.reference, 44, 60, 60)
  ecrire(`${p.prenom} ${p.nom}`, 74, 130, { taille: 16, gras: true, align: 'center' })
  ecrire(p.reference, 74, 139, { taille: 14, align: 'center' })
  ecrire('Présentez ce code à chaque visite.', 74, 149, { align: 'center' })
  return pdf.output('blob')
}
