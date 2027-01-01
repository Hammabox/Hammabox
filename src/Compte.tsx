import { Monitor, Moon, Sun } from 'lucide-react'
import { useEffect, useState } from 'react'
import { changerMotDePasse, DEMO, doubleFacteur } from './api'
import { choisirTheme, useTheme } from './theme'
import { Champ, Erreur, Formulaire, useAction, useMoi } from './ui'

export function ChoixTheme() {
  const { choix } = useTheme()
  return <div className="onglets" role="group" aria-label="Affichage">
    {([['clair', 'Mode normal', Sun], ['sombre', 'Mode sombre', Moon], ['auto', 'Automatique', Monitor]] as const).map(([t, nom, I]) =>
      <button key={t} type="button" aria-pressed={choix === t} onClick={() => choisirTheme(t)}><I />{nom}</button>)}
  </div>
}

export function Compte({ sortir }: { sortir: () => void }) {
  const { moi } = useMoi()
  return (
    <>
      <header className="titre"><div><h1>Mon compte</h1><p>{moi.nom} · {moi.email}</p></div><button onClick={sortir}>Quitter</button></header>
      <section><h2>Affichage</h2><ChoixTheme /></section>
      {DEMO ? <section><h2>Sécurité</h2><p className="vide">Le mot de passe et le code de sécurité seront disponibles une fois Supabase relié.</p></section>
        : <><DoubleFacteur /><MotDePasse /></>}
    </>
  )
}

function MotDePasse() {
  const [fait, setFait] = useState(0)
  return (
    <section className="etroit"><h2>Changer le mot de passe</h2>
      <Formulaire key={fait} bouton="Changer le mot de passe" envoyer={async (f) => {
        if (f.get('mdp') !== f.get('mdp2')) throw new Error('Les deux mots de passe sont différents')
        await changerMotDePasse(String(f.get('mdp'))); setFait((n) => n + 1)
      }}>
        <Champ nom="Nouveau mot de passe (12 caractères minimum)"><input name="mdp" type="password" autoComplete="new-password" minLength={12} required /></Champ>
        <Champ nom="Encore une fois"><input name="mdp2" type="password" autoComplete="new-password" required /></Champ>
      </Formulaire>
      {fait > 0 && <p className="succes">Mot de passe changé.</p>}
    </section>
  )
}

function DoubleFacteur() {
  const [actif, setActif] = useState<string | null>()
  const [essai, setEssai] = useState<{ id: string; qr: string; secret: string }>()
  const { occupe, erreur, lancer } = useAction()
  const charger = async () => setActif(await doubleFacteur.actif())
  useEffect(() => { void lancer(charger) }, [])
  return (
    <section className="etroit"><h2>Code de sécurité à la connexion</h2>
      <p>Même si quelqu’un vole votre mot de passe, il ne peut pas entrer sans le code affiché sur votre téléphone.</p>
      <Erreur>{erreur}</Erreur>
      {actif && <><p className="succes">Activé sur ce compte.</p>
        <button disabled={occupe} onClick={() => confirm('Désactiver le code de sécurité ? Votre compte sera moins protégé.') && lancer(async () => { await doubleFacteur.desactiver(actif); await charger() })}>Désactiver</button></>}
      {actif === null && !essai && <button className="principal" disabled={occupe} onClick={() => lancer(async () => setEssai(await doubleFacteur.preparer()))}>Activer</button>}
      {essai && <Formulaire bouton="Confirmer" envoyer={async (f) => { await doubleFacteur.verifier(String(f.get('code')), essai.id); setEssai(undefined); await charger() }}>
        <p>Scannez ce code avec une application comme Google Authenticator, puis tapez les 6 chiffres affichés.</p>
        <img className="qr" src={essai.qr} alt="QR code à scanner" /><p className="aide">Ou tapez cette clé : {essai.secret}</p>
        <Champ nom="Code à 6 chiffres"><input name="code" inputMode="numeric" autoComplete="one-time-code" pattern="[0-9]{6}" required /></Champ>
      </Formulaire>}
    </section>
  )
}
