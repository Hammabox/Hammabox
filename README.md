# Cabinet médical

Application de gestion de cabinet : secrétariat, médecin, scan de documents et contrôle de la caisse.
Une seule application, trois formes : **Windows (.exe)**, **Android (.apk)** et **web (https)**. Les écrans dépendent du compte connecté.

## Qui voit quoi

| | Dr X (admin) | Autre médecin | Secrétaire | Modérateur (Black AX) |
|---|---|---|---|---|
| Patients, rendez-vous, salle d'attente | oui | oui, ses visites | oui | non |
| Cocher « Ausculté », fixer les honoraires | oui | ses visites | non | non |
| Encaisser | oui | ses visites | oui | non |
| Annuler un paiement | oui | ses visites | non | non |
| Notes, allergies, traitements, ordonnances | oui | oui | non | non |
| Documents | tous | tous | ceux qu'elle a scannés | non |
| Bilan | tout le cabinet | le sien | total de la caisse du jour | non |
| Clôtures de caisse et écarts | oui | non | envoie la clôture | non |
| Comptes et réglages | tous | non | non | comptes secrétaire, réglages |

## Comment la caisse est contrôlée

1. Le médecin coche « Ausculté » : cela fixe le montant **attendu**.
2. Le secrétariat enregistre chaque paiement : c'est le montant **payé**.
3. Le soir, le secrétariat déclare les espèces comptées.
4. Le bilan du médecin affiche les auscultés non payés, les payés non cochés, les annulations avec leur motif, et l'écart entre espèces comptées et enregistrées.

Un paiement ne se modifie pas et ne s'efface pas. Chaque reçu porte un numéro, sans trou dans la suite. Ces règles sont dans la base de données, pas seulement à l'écran.

**Limite :** si un patient paie sans être enregistré et que le médecin ne le remarque pas, l'application ne peut pas le savoir. Le médecin doit cocher chaque patient lui-même et ajouter ceux qui manquent.

## Au quotidien

- **Carte QR** : depuis la fiche du patient, à imprimer ou partager. Le code figure aussi sur chaque reçu. Il ne contient que la référence. On le lit avec la caméra ou un lecteur USB.
- **Rappel WhatsApp** : le bouton ouvre WhatsApp avec le message prêt ; il reste à appuyer sur Envoyer. « Ouvert le » ne prouve pas que le message est parti.
- **Ordonnances** : chaque médecin a ses propres modèles. L'application affiche les allergies mais ne vérifie pas les médicaments : le contrôle reste au médecin.

## Essayer la démo

Il faut [Node.js](https://nodejs.org) 24 ou plus récent.

```bash
npm install
```
```bash
npm run dev
```

Sans configuration Supabase, l'application utilise des patients fictifs, effacés à la fermeture.

## Mise en service

1. Créer un projet sur [supabase.com](https://supabase.com).
2. **SQL Editor** : coller et lancer, dans cet ordre, chaque fichier de `supabase/migrations/` : `20270101000000_cabinet.sql`, puis `20270102000000_lot1.sql`.
3. **Authentication** : désactiver l'inscription libre, puis créer les comptes avec *Add user*.
4. **SQL Editor** : désigner le Dr X, une seule fois :
   ```sql
   select initialiser_admin('adresse-du-docteur@exemple.tn', 'Dr X');
   ```
5. Dr X se connecte, puis dans **Réglages** active les autres comptes, choisit leur rôle et les tarifs.
6. Dans GitHub, **Settings > Secrets and variables > Actions > Variables**, ajouter `VITE_SUPABASE_URL` et `VITE_SUPABASE_ANON_KEY` (clé publique, jamais `service_role`).
7. Onglet **Actions** : relancer « Applications », puis télécharger `Cabinet-Windows` et `Cabinet-Android`.

### Emails automatiques

Il faut un compte [Resend](https://resend.com) et un nom de domaine vérifié.

```bash
npx supabase link --project-ref REFERENCE_DU_PROJET
```
```bash
npx supabase secrets set RESEND_API_KEY=... EMAIL_EXPEDITEUR="Cabinet <contact@votre-domaine.tn>" CRON_SECRET=...
```
```bash
npx supabase functions deploy envoyer-emails
```

Lancer ensuite `supabase/planifier-emails.sql` dans l'éditeur SQL, après avoir remplacé les deux valeurs.

## Avant de l'utiliser avec de vrais patients

- **Données de santé** : vérifier avec l'INPDP (Tunisie) les autorisations nécessaires, y compris pour un hébergement à l'étranger et l'envoi de documents médicaux par email.
- **Accès Supabase** : toute personne ayant accès au projet Supabase peut contourner les règles de l'application. Le compte propriétaire doit appartenir au Dr X seul.
- **Sauvegardes** : choisir une offre Supabase qui inclut des sauvegardes de la base, et sauvegarder aussi les fichiers scannés.
- **Signature** : l'APK produit est une version de test. Chaque nouvelle version demande de désinstaller la précédente tant qu'une clé de signature définitive n'est pas en place. Windows affichera un avertissement pour le `.exe` non signé.

## Pas encore fait

- **Med.tn** : il faut d'abord leur accord et un accès technique de leur part.
- **Notification téléphone éteint** : l'alerte de salle d'attente fonctionne quand l'application est ouverte. Application fermée, il faut ajouter Firebase.
- **PDF en arabe** : certificats et ordonnances n'acceptent que les caractères latins.
- **Hors connexion** : internet est nécessaire.

## Vérifier le code

```bash
npm test
```

Les tests exécutent le vrai fichier SQL dans un moteur PostgreSQL embarqué.
