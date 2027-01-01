import { CalendarDays, ChartNoAxesColumn, House, LogOut, Mail, Moon, Settings, Stethoscope, Sun, Users, Wallet } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { createRoot } from 'react-dom/client'
import { Accueil } from './Accueil'
import { appel, connecte, connexion, deconnexion, DEMO } from './api'
import { Bilan } from './Bilan'
import { Messages, Reglages } from './Gestion'
import { Jour, MaCaisse } from './Jour'
import { autoriserNotifications, isoJour, notifier } from './outils'
import { FichePatient, Patients } from './Patients'
import { Planning } from './Planning'
import type { Moi, Role, Visite } from './types'
import { Champ, Contexte, Erreur, Formulaire, useAction, useDonnees } from './ui'
import './style.css'

const ecrans = {
  accueil: ['Accueil', House], jour: ['Visites', Stethoscope], patients: ['Patients', Users], planning: ['Planning', CalendarDays],
  bilan: ['Bilan', ChartNoAxesColumn], caisse: ['Caisse', Wallet], messages: ['Messages', Mail], reglages: ['Réglages', Settings],
} as const
type Ecran = keyof typeof ecrans
// Sur téléphone, ces écrans moins fréquents passent dans la barre du haut.
const secondaires: Ecran[] = ['messages', 'reglages']

const themeInitial = () => localStorage.getItem('theme') ?? (matchMedia('(prefers-color-scheme: dark)').matches ? 'sombre' : 'clair')
document.documentElement.dataset.theme = themeInitial()
const menus: Record<Role, Ecran[]> = {
  admin: ['accueil', 'jour', 'patients', 'planning', 'bilan', 'messages', 'reglages'],
  medecin: ['accueil', 'jour', 'patients', 'planning', 'bilan', 'messages'],
  secretaire: ['accueil', 'jour', 'patients', 'planning', 'caisse'],
  moderateur: ['reglages'],
}
const demos = [['docteur@demo.tn', 'Dr X, administrateur'], ['medecin@demo.tn', 'Autre médecin'], ['secretaire@demo.tn', 'Secrétaire'], ['moderateur@demo.tn', 'Modérateur']]

function Connexion({ entrer }: { entrer: () => Promise<void> }) {
  const { occupe, erreur, lancer } = useAction()
  return (
    <main className="connexion">
      <div className="enseigne"><Croix /><h1>Cabinet médical</h1></div>
      <div className="entree">
        {DEMO ? <>
          <h2>Essayer la démo</h2>
          <p>Données fictives, effacées à la fermeture. Choisissez un rôle :</p>
          {demos.map(([e, t]) => <button key={e} disabled={occupe} onClick={() => lancer(async () => { await connexion(e, ''); await entrer() })}>{t}</button>)}
          {occupe && <p>Préparation de la base de démonstration…</p>}
          <Erreur>{erreur}</Erreur>
        </> : <>
          <h2>Connexion</h2>
          <Formulaire bouton="Se connecter" envoyer={async (f) => { await connexion(String(f.get('email')).trim(), String(f.get('mdp'))); await entrer() }}>
            <Champ nom="Adresse mail"><input name="email" type="email" autoComplete="username" required autoFocus /></Champ>
            <Champ nom="Mot de passe"><input name="mdp" type="password" autoComplete="current-password" required /></Champ>
          </Formulaire>
        </>}
      </div>
    </main>
  )
}

const Croix = () => <svg className="croix" viewBox="0 0 24 24" aria-hidden="true"><path d="M8 1h8v7h7v8h-7v7H8v-7H1V8h7z" /></svg>

/** Prévient le médecin, sur tous les écrans, quand la salle d'attente se remplit. */
function AlerteAttente({ moi, voir }: { moi: Moi; voir: () => void }) {
  const { data } = useDonnees<Visite[]>('visites_du_jour', { p_jour: isoJour() }, 20000)
  const n = (data ?? []).filter((v) => !v.rdv_id && !v.ausculte_le && !v.annulee_le).length
  const plein = n >= moi.parametres.seuil_attente
  const prevenu = useRef(false)
  useEffect(() => { void autoriserNotifications().catch(() => {}) }, [])
  useEffect(() => {
    if (plein && !prevenu.current) void notifier('Salle d’attente', `${n} patients attendent sans rendez-vous.`).catch(() => {})
    prevenu.current = plein
  }, [plein])
  return plein ? <button className="bandeau" onClick={voir}>{n} patients attendent sans rendez-vous</button> : null
}

function App() {
  const [moi, setMoi] = useState<Moi | null>()
  const [ecran, setEcran] = useState<Ecran>('accueil')
  const [theme, setTheme] = useState(themeInitial)
  const [patient, setPatient] = useState<string>()
  const { erreur, lancer } = useAction()
  const entrer = async () => {
    if (!(await connecte())) return setMoi(null)
    const m = await appel<Moi>('moi')
    setMoi((avant) => { if (!avant) { setEcran(menus[m.role][0]); setPatient(undefined) } return m })
  }
  const sortir = async () => { await deconnexion(); setMoi(null) }
  useEffect(() => { void lancer(entrer) }, [])
  useEffect(() => { scrollTo(0, 0) }, [ecran, patient])
  if (moi === undefined) return <main className="connexion"><div className="entree"><Erreur>{erreur}</Erreur>{erreur
    ? <><button onClick={() => lancer(entrer)}>Réessayer</button><button onClick={sortir}>Changer de compte</button></> : <p>Chargement…</p>}</div></main>
  if (!moi) return <Connexion entrer={entrer} />
  const aller = (e: Ecran) => { setPatient(undefined); setEcran(e) }
  const basculer = () => {
    const t = theme === 'sombre' ? 'clair' : 'sombre'
    document.documentElement.dataset.theme = t; localStorage.setItem('theme', t); setTheme(t)
  }
  const lien = (e: Ecran) => {
    const [nom, Icone] = ecrans[e]
    return <button key={e} aria-label={nom} aria-current={e === ecran ? 'page' : undefined} onClick={() => aller(e)}><Icone /><span>{nom}</span></button>
  }
  const medecin = moi.role === 'admin' || moi.role === 'medecin'
  return (
    <Contexte.Provider value={{ moi, rafraichir: entrer }}>
      <nav>
        <div className="marque"><Croix />{moi.parametres.nom_cabinet}</div>
        <div className="menu">{menus[moi.role].filter((e) => !secondaires.includes(e)).map(lien)}</div>
        <div className="menu2">
          {menus[moi.role].filter((e) => secondaires.includes(e)).map(lien)}
          <button aria-label={theme === 'sombre' ? 'Mode clair' : 'Mode sombre'} onClick={basculer}>{theme === 'sombre' ? <Sun /> : <Moon />}<span>{theme === 'sombre' ? 'Mode clair' : 'Mode sombre'}</span></button>
          <button aria-label="Quitter" onClick={sortir}><LogOut /><span>Quitter</span></button>
          <p>{moi.nom || moi.email}</p>
        </div>
      </nav>
      <main className="page">
        {DEMO && <p className="demo">Démo : données fictives</p>}
        {medecin && <AlerteAttente moi={moi} voir={() => aller('jour')} />}
        {patient ? <FichePatient key={patient} id={patient} retour={() => setPatient(undefined)} />
          : ecran === 'accueil' ? <Accueil ouvrir={setPatient} voir={aller} />
          : ecran === 'jour' ? <Jour ouvrir={setPatient} />
          : ecran === 'patients' ? <Patients ouvrir={setPatient} />
          : ecran === 'planning' ? <Planning ouvrir={setPatient} />
          : ecran === 'bilan' ? <Bilan />
          : ecran === 'caisse' ? <MaCaisse />
          : ecran === 'messages' ? <Messages /> : <Reglages />}
      </main>
    </Contexte.Provider>
  )
}

createRoot(document.getElementById('root')!).render(<App />)
