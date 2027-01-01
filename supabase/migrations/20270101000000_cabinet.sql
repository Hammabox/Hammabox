-- Cabinet médical : schéma, règles d'accès et fonctions.
--
-- Principe : aucune table n'est accessible directement depuis l'application.
-- Tout passe par les fonctions ci-dessous, qui vérifient le rôle de l'appelant.
-- Une application modifiée ou un appel direct à l'API ne contourne donc rien.

-- ------------------------------------------------------------------ Tables

create table utilisateurs (
  id uuid primary key references auth.users (id) on delete restrict,
  email text not null,
  nom text not null default '',
  role text not null default 'secretaire'
    check (role in ('admin', 'moderateur', 'medecin', 'secretaire')),
  actif boolean not null default false,
  tarif numeric(10,3) not null default 0 check (tarif >= 0)
);

create table parametres (
  id boolean primary key default true check (id),
  nom_cabinet text not null default 'Cabinet médical',
  adresse text not null default '',
  telephone text not null default '',
  seuil_attente int not null default 8 check (seuil_attente > 0),
  rappel_jours int not null default 2 check (rappel_jours between 0 and 30)
);
insert into parametres default values;

create sequence patients_numero;
create table patients (
  id uuid primary key default gen_random_uuid(),
  reference text not null unique default 'PAT-' || lpad(nextval('patients_numero')::text, 6, '0'),
  nom text not null check (btrim(nom) <> ''),
  prenom text not null check (btrim(prenom) <> ''),
  telephone text not null default '',
  email text not null default '',
  naissance date,
  maladie text not null default '',
  accepte_nouveautes boolean not null default false,
  cree_le timestamptz not null default now(),
  cree_par uuid references utilisateurs
);

create table rendez_vous (
  id uuid primary key default gen_random_uuid(),
  patient_id uuid not null references patients,
  medecin_id uuid not null references utilisateurs,
  debut timestamptz not null,
  duree_min int not null default 20 check (duree_min between 5 and 240),
  motif text not null default '',
  statut text not null default 'prevu' check (statut in ('prevu', 'arrive', 'annule', 'absent')),
  rappel_le timestamptz,
  cree_par uuid references utilisateurs,
  cree_le timestamptz not null default now()
);
create index on rendez_vous (debut);

create table visites (
  id uuid primary key default gen_random_uuid(),
  patient_id uuid not null references patients,
  medecin_id uuid not null references utilisateurs,
  rdv_id uuid unique references rendez_vous,
  jour date not null default (now() at time zone 'Africa/Tunis')::date,
  arrivee timestamptz not null default now(),
  ausculte_le timestamptz,
  honoraires numeric(10,3) not null check (honoraires >= 0),
  annulee_le timestamptz,
  annulee_par uuid references utilisateurs,
  annulation_motif text,
  check (ausculte_le is null or annulee_le is null)
);
create index on visites (jour);

create table paiements (
  id uuid primary key default gen_random_uuid(),
  visite_id uuid not null references visites,
  montant numeric(10,3) not null check (montant > 0),
  mode text not null check (mode in ('especes', 'cheque', 'carte')),
  jour date not null default (now() at time zone 'Africa/Tunis')::date,
  encaisse_le timestamptz not null default now(),
  encaisse_par uuid not null references utilisateurs,
  annule_le timestamptz,
  annule_par uuid references utilisateurs,
  annulation_motif text
);
create index on paiements (jour);

create table clotures (
  id bigint generated always as identity primary key,
  jour date not null default (now() at time zone 'Africa/Tunis')::date,
  especes numeric(10,3) not null check (especes >= 0),
  remarque text not null default '',
  cree_le timestamptz not null default now(),
  cree_par uuid not null references utilisateurs
);

create table notes (
  id bigint generated always as identity primary key,
  patient_id uuid not null references patients,
  texte text not null check (btrim(texte) <> ''),
  cree_le timestamptz not null default now(),
  cree_par uuid not null references utilisateurs
);

create table documents (
  id uuid primary key default gen_random_uuid(),
  patient_id uuid not null references patients,
  type text not null check (type in
    ('ordonnance', 'analyse', 'rapport', 'bilan', 'certificat', 'cnam', 'assurance', 'autre')),
  nom text not null,
  chemin text not null unique,
  mime text not null,
  cree_le timestamptz not null default now(),
  cree_par uuid not null references utilisateurs
);

create table emails (
  id uuid primary key default gen_random_uuid(),
  patient_id uuid not null references patients,
  destinataire text not null,
  sujet text not null,
  corps text not null,
  document_id uuid references documents,
  statut text not null default 'attente' check (statut in ('attente', 'envoi', 'envoye', 'echec')),
  erreur text,
  cree_le timestamptz not null default now(),
  traite_le timestamptz
);

create table journal (
  id bigint generated always as identity primary key,
  le timestamptz not null default now(),
  utilisateur_id uuid,
  action text not null,
  detail jsonb not null default '{}'
);

-- ------------------------------------------------------------ Verrouillage

do $$
declare t text;
begin
  foreach t in array array['utilisateurs','parametres','patients','rendez_vous','visites',
    'paiements','clotures','notes','documents','emails','journal'] loop
    execute format('alter table %I enable row level security', t);
    execute format('revoke all on %I from anon, authenticated', t);
  end loop;
end $$;
revoke all on sequence patients_numero from anon, authenticated;
alter default privileges in schema public revoke execute on functions from public, anon, authenticated;

-- Le journal, les clôtures et les notes ne se modifient jamais, et rien
-- d'important ne s'efface : même une fonction boguée échouerait ici.
create function interdire() returns trigger language plpgsql as $$
begin
  raise exception 'Opération interdite : % sur %', tg_op, tg_table_name;
end $$;
create trigger fige before update or delete on journal for each row execute function interdire();
create trigger fige before update or delete on clotures for each row execute function interdire();
create trigger fige before update or delete on notes for each row execute function interdire();
create trigger fige before delete on paiements for each row execute function interdire();
create trigger fige before delete on visites for each row execute function interdire();

create function paiement_immuable() returns trigger language plpgsql as $$
begin
  if old.annule_le is not null
    or (new.visite_id, new.montant, new.mode, new.jour, new.encaisse_le, new.encaisse_par)
      is distinct from
       (old.visite_id, old.montant, old.mode, old.jour, old.encaisse_le, old.encaisse_par) then
    raise exception 'Un paiement enregistré ne peut pas être modifié';
  end if;
  return new;
end $$;
create trigger immuable before update on paiements for each row execute function paiement_immuable();

-- --------------------------------------------------------- Outils internes

create function aujourdhui() returns date language sql stable
as $$ select (now() at time zone 'Africa/Tunis')::date $$;

create function exiger(variadic roles text[]) returns utilisateurs
language plpgsql stable security definer set search_path = public as $$
declare u utilisateurs;
begin
  select * into u from utilisateurs where id = auth.uid();
  if u.id is null then raise exception 'Connexion requise'; end if;
  if not u.actif then raise exception 'Compte non activé. Contactez l''administrateur.'; end if;
  if not (u.role = any (roles)) then raise exception 'Accès refusé pour votre rôle'; end if;
  return u;
end $$;

create function tracer(action text, detail jsonb) returns void
language sql security definer set search_path = public
as $$ insert into journal (utilisateur_id, action, detail) values (auth.uid(), action, detail) $$;

create function nom_de(u uuid) returns text
language sql stable security definer set search_path = public
as $$ select coalesce(nullif(nom, ''), email) from utilisateurs where id = u $$;

create function preparer_email(p uuid, sujet text, corps text, doc uuid default null) returns void
language sql security definer set search_path = public as $$
  insert into emails (patient_id, destinataire, sujet, corps, document_id)
  select id, email, $2, $3, $4 from patients where id = p and email <> ''
$$;

-- Chaque compte créé dans Supabase reçoit un profil inactif.
create function nouveau_compte() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  insert into utilisateurs (id, email) values (new.id, coalesce(new.email, ''));
  return new;
end $$;
create trigger nouveau_compte after insert on auth.users
  for each row execute function nouveau_compte();

-- À lancer une seule fois dans l'éditeur SQL de Supabase (voir README).
create function initialiser_admin(p_email text, p_nom text) returns void
language plpgsql security definer set search_path = public as $$
begin
  if exists (select 1 from utilisateurs where role = 'admin') then
    raise exception 'Un administrateur existe déjà';
  end if;
  update utilisateurs set role = 'admin', actif = true, nom = p_nom where email = lower(p_email);
  if not found then raise exception 'Aucun compte avec l''adresse %', p_email; end if;
end $$;

-- ----------------------------------------------------- Comptes et réglages

create function moi() returns jsonb
language sql stable security definer set search_path = public as $$
  select to_jsonb(u) || jsonb_build_object('parametres', (select to_jsonb(p) from parametres p))
  from exiger('admin', 'moderateur', 'medecin', 'secretaire') u
$$;

create function medecins() returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  perform exiger('admin', 'medecin', 'secretaire');
  return (select coalesce(jsonb_agg(jsonb_build_object('id', id, 'nom', nom_de(id), 'tarif', tarif)
    order by role, nom), '[]') from utilisateurs where actif and role in ('admin', 'medecin'));
end $$;

create function utilisateurs_liste() returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  perform exiger('admin', 'moderateur');
  return (select coalesce(jsonb_agg(to_jsonb(u) order by u.role, u.email), '[]') from utilisateurs u);
end $$;

-- Le modérateur gère les comptes secrétaire ; seul l'admin touche aux autres,
-- sinon le modérateur pourrait s'ouvrir un accès aux dossiers médicaux.
create function utilisateur_modifier(p_id uuid, p_nom text, p_role text, p_actif boolean, p_tarif numeric)
returns void language plpgsql security definer set search_path = public as $$
declare u utilisateurs := exiger('admin', 'moderateur'); cible utilisateurs;
begin
  select * into cible from utilisateurs where id = p_id for update;
  if cible.id is null then raise exception 'Compte introuvable'; end if;
  if u.role = 'moderateur' and (cible.role <> 'secretaire' or p_role <> 'secretaire') then
    raise exception 'Seul l''administrateur peut modifier ce compte';
  end if;
  if cible.id = u.id and (p_role <> u.role or not p_actif) then
    raise exception 'Vous ne pouvez pas retirer vos propres droits';
  end if;
  update utilisateurs set nom = btrim(p_nom), role = p_role, actif = p_actif, tarif = p_tarif where id = p_id;
  perform tracer('compte_modifie', jsonb_build_object('compte', cible.email, 'role', p_role,
    'actif', p_actif, 'tarif', p_tarif));
end $$;

create function parametres_modifier(p jsonb) returns void
language plpgsql security definer set search_path = public as $$
begin
  perform exiger('admin', 'moderateur');
  update parametres set nom_cabinet = p->>'nom_cabinet', adresse = p->>'adresse',
    telephone = p->>'telephone', seuil_attente = (p->>'seuil_attente')::int,
    rappel_jours = (p->>'rappel_jours')::int;
  perform tracer('parametres_modifies', p);
end $$;

-- ---------------------------------------------------------------- Patients

create function patients_chercher(q text) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare mots text[] := regexp_split_to_array(lower(btrim(q)), '\s+');
begin
  perform exiger('admin', 'medecin', 'secretaire');
  return (select coalesce(jsonb_agg(to_jsonb(x)), '[]') from (
    select p.* from patients p
    where (select bool_and(strpos(lower(concat_ws(' ', p.reference, p.nom, p.prenom, p.telephone, p.email)), m) > 0)
           from unnest(mots) m)
    order by p.nom, p.prenom limit 100) x);
end $$;

create function patient_enregistrer(p jsonb, forcer boolean default false) returns jsonb
language plpgsql security definer set search_path = public as $$
declare u utilisateurs := exiger('admin', 'medecin', 'secretaire'); r patients; d patients; cabinet text;
begin
  if not forcer then
    select * into d from patients x
    where x.id is distinct from (p->>'id')::uuid
      and lower(x.nom) = lower(btrim(p->>'nom')) and lower(x.prenom) = lower(btrim(p->>'prenom'))
    limit 1;
    if d.id is not null then return jsonb_build_object('doublon', to_jsonb(d)); end if;
  end if;
  if p->>'id' is null then
    insert into patients (nom, prenom, telephone, email, naissance, maladie, accepte_nouveautes, cree_par)
    values (btrim(p->>'nom'), btrim(p->>'prenom'), coalesce(btrim(p->>'telephone'), ''),
      coalesce(lower(btrim(p->>'email')), ''), nullif(p->>'naissance', '')::date,
      coalesce(p->>'maladie', ''), coalesce((p->>'accepte_nouveautes')::boolean, false), u.id)
    returning * into r;
    select nom_cabinet into cabinet from parametres;
    perform preparer_email(r.id, 'Votre référence patient : ' || r.reference,
      format(E'Bonjour %s %s,\n\nVotre référence patient est %s.\nMerci de la présenter à chaque visite.\n\n%s',
        r.prenom, r.nom, r.reference, cabinet));
  else
    update patients set nom = btrim(p->>'nom'), prenom = btrim(p->>'prenom'),
      telephone = coalesce(btrim(p->>'telephone'), ''), email = coalesce(lower(btrim(p->>'email')), ''),
      naissance = nullif(p->>'naissance', '')::date, maladie = coalesce(p->>'maladie', ''),
      accepte_nouveautes = coalesce((p->>'accepte_nouveautes')::boolean, false)
    where id = (p->>'id')::uuid returning * into r;
    if r.id is null then raise exception 'Patient introuvable'; end if;
    perform tracer('patient_modifie', jsonb_build_object('patient', r.reference));
  end if;
  return jsonb_build_object('patient', to_jsonb(r));
end $$;

-- Un secrétariat ne voit que les documents qu'il a lui-même scannés.
create function document_visible(d documents, u utilisateurs) returns boolean
language sql immutable as $$ select u.role in ('admin', 'medecin') or d.cree_par = u.id $$;

create function patient_fiche(p_id uuid) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare u utilisateurs := exiger('admin', 'medecin', 'secretaire'); medical boolean := u.role <> 'secretaire';
begin
  return jsonb_build_object(
    'patient', (select to_jsonb(p) from patients p where id = p_id),
    'visites', (select coalesce(jsonb_agg(to_jsonb(v) || jsonb_build_object('medecin', nom_de(v.medecin_id),
      'paye', (select coalesce(sum(montant), 0) from paiements where visite_id = v.id and annule_le is null))
      order by v.arrivee desc), '[]') from visites v where patient_id = p_id),
    'rdv', (select coalesce(jsonb_agg(to_jsonb(r) || jsonb_build_object('medecin', nom_de(r.medecin_id))
      order by r.debut desc), '[]') from rendez_vous r where patient_id = p_id),
    'documents', (select coalesce(jsonb_agg(to_jsonb(d) || jsonb_build_object('auteur', nom_de(d.cree_par))
      order by d.cree_le desc), '[]') from documents d where patient_id = p_id and document_visible(d, u)),
    'notes', case when medical then (select coalesce(jsonb_agg(to_jsonb(n) ||
      jsonb_build_object('auteur', nom_de(n.cree_par)) order by n.cree_le desc), '[]')
      from notes n where patient_id = p_id) end);
end $$;

create function note_ajouter(p_patient uuid, p_texte text) returns void
language plpgsql security definer set search_path = public as $$
declare u utilisateurs := exiger('admin', 'medecin');
begin
  insert into notes (patient_id, texte, cree_par) values (p_patient, btrim(p_texte), u.id);
end $$;

create function document_ajouter(p_patient uuid, p_type text, p_nom text, p_chemin text, p_mime text)
returns uuid language plpgsql security definer set search_path = public as $$
declare u utilisateurs := exiger('admin', 'medecin', 'secretaire'); r uuid;
begin
  if split_part(p_chemin, '/', 1) <> u.id::text then raise exception 'Chemin de document invalide'; end if;
  insert into documents (patient_id, type, nom, chemin, mime, cree_par)
  values (p_patient, p_type, p_nom, p_chemin, p_mime, u.id) returning id into r;
  return r;
end $$;

-- ------------------------------------------------------------- Rendez-vous

create function rdv_liste(du date, au date) returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  perform exiger('admin', 'medecin', 'secretaire');
  return (select coalesce(jsonb_agg(to_jsonb(r) || jsonb_build_object(
      'jour', (r.debut at time zone 'Africa/Tunis')::date,
      'heure', to_char(r.debut at time zone 'Africa/Tunis', 'HH24:MI'),
      'patient', p.prenom || ' ' || p.nom, 'reference', p.reference, 'medecin', nom_de(r.medecin_id))
      order by r.debut), '[]')
    from rendez_vous r join patients p on p.id = r.patient_id
    where (r.debut at time zone 'Africa/Tunis')::date between du and au);
end $$;

create function rdv_creer(p_patient uuid, p_medecin uuid, p_jour date, p_heure time, p_duree int, p_motif text)
returns uuid language plpgsql security definer set search_path = public as $$
declare u utilisateurs := exiger('admin', 'medecin', 'secretaire'); r uuid;
  d timestamptz := (p_jour + p_heure) at time zone 'Africa/Tunis';
begin
  if d < now() then raise exception 'Cette date est déjà passée'; end if;
  perform 1 from utilisateurs where id = p_medecin and actif and role in ('admin', 'medecin') for update;
  if not found then raise exception 'Médecin introuvable'; end if;
  if exists (select 1 from rendez_vous where medecin_id = p_medecin and statut in ('prevu', 'arrive')
      and debut < d + make_interval(mins => p_duree) and debut + make_interval(mins => duree_min) > d) then
    raise exception 'Ce créneau est déjà pris';
  end if;
  insert into rendez_vous (patient_id, medecin_id, debut, duree_min, motif, cree_par)
  values (p_patient, p_medecin, d, p_duree, coalesce(p_motif, ''), u.id) returning id into r;
  return r;
end $$;

create function rdv_statut(p_id uuid, p_statut text) returns void
language plpgsql security definer set search_path = public as $$
begin
  perform exiger('admin', 'medecin', 'secretaire');
  if p_statut not in ('annule', 'absent') then raise exception 'Statut invalide'; end if;
  update rendez_vous set statut = p_statut where id = p_id and statut = 'prevu';
  if not found then raise exception 'Ce rendez-vous n''est plus modifiable'; end if;
  perform tracer('rdv_' || p_statut, jsonb_build_object('rdv', p_id));
end $$;

-- ------------------------------------------------------- Visites et caisse

create function visites_du_jour(p_jour date) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare u utilisateurs := exiger('admin', 'medecin', 'secretaire');
begin
  return (select coalesce(jsonb_agg(to_jsonb(v) || jsonb_build_object(
      'patient', p.prenom || ' ' || p.nom, 'reference', p.reference, 'telephone', p.telephone,
      'maladie', p.maladie, 'medecin', nom_de(v.medecin_id),
      'paye', (select coalesce(sum(montant), 0) from paiements where visite_id = v.id and annule_le is null),
      'paiements', (select coalesce(jsonb_agg(to_jsonb(x) || jsonb_build_object('par', nom_de(x.encaisse_par))
        order by x.encaisse_le), '[]') from paiements x where x.visite_id = v.id))
      order by v.arrivee), '[]')
    from visites v join patients p on p.id = v.patient_id
    where v.jour = p_jour and (u.role <> 'medecin' or v.medecin_id = u.id));
end $$;

create function visite_creer(p_patient uuid, p_medecin uuid, p_rdv uuid default null) returns uuid
language plpgsql security definer set search_path = public as $$
declare u utilisateurs := exiger('admin', 'medecin', 'secretaire'); r uuid; t numeric;
begin
  if p_rdv is not null then
    update rendez_vous set statut = 'arrive'
    where id = p_rdv and statut = 'prevu' and (debut at time zone 'Africa/Tunis')::date = aujourdhui()
    returning patient_id, medecin_id into p_patient, p_medecin;
    if not found then raise exception 'Ce rendez-vous n''est pas à accueillir aujourd''hui'; end if;
  end if;
  select tarif into t from utilisateurs
    where id = p_medecin and actif and role in ('admin', 'medecin') for update;
  if t is null then raise exception 'Médecin introuvable'; end if;
  if exists (select 1 from visites where patient_id = p_patient and medecin_id = p_medecin
      and jour = aujourdhui() and ausculte_le is null and annulee_le is null) then
    raise exception 'Ce patient est déjà en salle d''attente';
  end if;
  insert into visites (patient_id, medecin_id, rdv_id, honoraires)
  values (p_patient, p_medecin, p_rdv, t) returning id into r;
  return r;
end $$;

-- Réservé au médecin : c'est cette case qui fixe ce que la caisse doit contenir.
create function visite_ausculter(p_id uuid, p_ausculte boolean, p_honoraires numeric) returns void
language plpgsql security definer set search_path = public as $$
declare u utilisateurs := exiger('admin', 'medecin'); v visites;
begin
  update visites set honoraires = p_honoraires,
    ausculte_le = case when p_ausculte then coalesce(ausculte_le, now()) end
  where id = p_id and annulee_le is null and (u.role = 'admin' or medecin_id = u.id) returning * into v;
  if v.id is null then raise exception 'Visite introuvable'; end if;
  perform tracer(case when p_ausculte then 'visite_auscultee' else 'auscultation_retiree' end,
    jsonb_build_object('visite', p_id, 'honoraires', p_honoraires));
end $$;

create function visite_annuler(p_id uuid, p_motif text) returns void
language plpgsql security definer set search_path = public as $$
declare u utilisateurs := exiger('admin', 'medecin', 'secretaire');
begin
  if btrim(coalesce(p_motif, '')) = '' then raise exception 'Un motif est obligatoire'; end if;
  perform 1 from visites where id = p_id for update;
  if exists (select 1 from paiements where visite_id = p_id and annule_le is null) then
    raise exception 'Cette visite est payée : le médecin doit d''abord annuler le paiement';
  end if;
  update visites set annulee_le = now(), annulee_par = u.id, annulation_motif = btrim(p_motif)
  where id = p_id and annulee_le is null and ausculte_le is null
    and (u.role <> 'medecin' or medecin_id = u.id);
  if not found then raise exception 'Cette visite ne peut pas être annulée'; end if;
  perform tracer('visite_annulee', jsonb_build_object('visite', p_id, 'motif', p_motif));
end $$;

create function paiement_ajouter(p_visite uuid, p_montant numeric, p_mode text) returns void
language plpgsql security definer set search_path = public as $$
declare u utilisateurs := exiger('admin', 'medecin', 'secretaire'); v visites; deja numeric;
begin
  select * into v from visites where id = p_visite for update;
  if v.id is null or v.annulee_le is not null or (u.role = 'medecin' and v.medecin_id <> u.id) then
    raise exception 'Visite introuvable';
  end if;
  select coalesce(sum(montant), 0) into deja from paiements where visite_id = p_visite and annule_le is null;
  if deja + p_montant > v.honoraires then
    raise exception 'Montant supérieur au reste à payer (% DT)', v.honoraires - deja;
  end if;
  insert into paiements (visite_id, montant, mode, encaisse_par) values (p_visite, p_montant, p_mode, u.id);
  perform tracer('paiement', jsonb_build_object('visite', p_visite, 'montant', p_montant, 'mode', p_mode));
end $$;

create function paiement_annuler(p_id uuid, p_motif text) returns void
language plpgsql security definer set search_path = public as $$
declare u utilisateurs := exiger('admin', 'medecin');
begin
  if btrim(coalesce(p_motif, '')) = '' then raise exception 'Un motif est obligatoire'; end if;
  update paiements set annule_le = now(), annule_par = u.id, annulation_motif = btrim(p_motif)
  where id = p_id and annule_le is null and (u.role = 'admin' or exists
    (select 1 from visites v where v.id = visite_id and v.medecin_id = u.id));
  if not found then raise exception 'Paiement introuvable'; end if;
  perform tracer('paiement_annule', jsonb_build_object('paiement', p_id, 'motif', p_motif));
end $$;

-- Ce que le secrétariat doit avoir en main, tous médecins confondus.
create function caisse_du_jour() returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  perform exiger('admin', 'medecin', 'secretaire');
  return (select jsonb_build_object(
      'total', coalesce(sum(montant), 0),
      'especes', coalesce(sum(montant) filter (where mode = 'especes'), 0),
      'cheque', coalesce(sum(montant) filter (where mode = 'cheque'), 0),
      'carte', coalesce(sum(montant) filter (where mode = 'carte'), 0),
      'clotures', (select coalesce(jsonb_agg(to_jsonb(c) || jsonb_build_object('par', nom_de(c.cree_par))
        order by c.id desc), '[]') from clotures c where jour = aujourdhui()))
    from paiements where jour = aujourdhui() and annule_le is null);
end $$;

create function caisse_cloturer(p_especes numeric, p_remarque text) returns void
language plpgsql security definer set search_path = public as $$
declare u utilisateurs := exiger('admin', 'medecin', 'secretaire');
begin
  insert into clotures (especes, remarque, cree_par) values (p_especes, coalesce(p_remarque, ''), u.id);
  perform tracer('cloture', jsonb_build_object('especes', p_especes));
end $$;

-- Bilan du médecin. « attendu » vient de ses propres cases cochées, « encaisse »
-- de la saisie du secrétariat : la comparaison des deux révèle tout écart.
-- Les paiements sont rattachés au jour où l'argent est reçu, d'où « encaisse »
-- (caisse du jour) distinct de « regle » (ce que les visites du jour ont payé).
create function bilan(p_du date, p_au date) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare u utilisateurs := exiger('admin', 'medecin');
begin
  return (
    with v as (
      select x.*, p.prenom || ' ' || p.nom as patient, p.reference,
        (select coalesce(sum(montant), 0) from paiements where visite_id = x.id and annule_le is null) as paye
      from visites x join patients p on p.id = x.patient_id
      where x.jour between p_du and p_au and (u.role = 'admin' or x.medecin_id = u.id)),
    a as (
      select y.*, p.prenom || ' ' || p.nom as patient from paiements y
      join visites x on x.id = y.visite_id join patients p on p.id = x.patient_id
      where y.jour between p_du and p_au and (u.role = 'admin' or x.medecin_id = u.id)),
    ok as (select * from a where annule_le is null)
    select jsonb_build_object(
      'auscultes', (select count(*) from v where ausculte_le is not null),
      'attendu', (select coalesce(sum(honoraires), 0) from v where ausculte_le is not null),
      'regle', (select coalesce(sum(paye), 0) from v where ausculte_le is not null),
      'encaisse', (select coalesce(sum(montant), 0) from ok),
      'especes', (select coalesce(sum(montant), 0) from ok where mode = 'especes'),
      'cheque', (select coalesce(sum(montant), 0) from ok where mode = 'cheque'),
      'carte', (select coalesce(sum(montant), 0) from ok where mode = 'carte'),
      'impayes', (select coalesce(jsonb_agg(jsonb_build_object('id', id, 'patient', patient, 'reference', reference,
        'jour', jour, 'reste', honoraires - paye) order by arrivee), '[]')
        from v where ausculte_le is not null and paye < honoraires),
      'payes_non_auscultes', (select coalesce(jsonb_agg(jsonb_build_object('id', id, 'patient', patient,
        'reference', reference, 'jour', jour, 'paye', paye) order by arrivee), '[]')
        from v where ausculte_le is null and paye > 0),
      'visites_annulees', (select coalesce(jsonb_agg(jsonb_build_object('id', id, 'patient', patient, 'jour', jour,
        'motif', annulation_motif, 'par', nom_de(annulee_par)) order by annulee_le), '[]')
        from v where annulee_le is not null),
      'paiements_annules', (select coalesce(jsonb_agg(jsonb_build_object('id', id, 'patient', patient, 'jour', jour,
        'montant', montant, 'motif', annulation_motif, 'par', nom_de(annule_par)) order by annule_le), '[]')
        from a where annule_le is not null),
      -- La caisse est commune au cabinet : l'écart se calcule sur tous les médecins.
      'clotures', case when u.role = 'admin' then (select coalesce(jsonb_agg(jsonb_build_object('id', c.id,
        'jour', c.jour, 'le', c.cree_le, 'par', nom_de(c.cree_par), 'especes', c.especes, 'remarque', c.remarque,
        'enregistre', e.total, 'ecart', c.especes - e.total) order by c.id desc), '[]')
        from clotures c cross join lateral (select coalesce(sum(montant), 0) as total from paiements
          where jour = c.jour and mode = 'especes' and annule_le is null and encaisse_le <= c.cree_le) e
        where c.jour between p_du and p_au) end));
end $$;

-- ------------------------------------------------------------------ Emails

create function email_document(p_document uuid, p_message text) returns void
language plpgsql security definer set search_path = public as $$
declare d documents; p patients;
begin
  perform exiger('admin', 'medecin');
  select * into d from documents where id = p_document;
  select * into p from patients where id = d.patient_id;
  if p.id is null then raise exception 'Document introuvable'; end if;
  if p.email = '' then raise exception 'Ce patient n''a pas d''adresse email'; end if;
  perform preparer_email(p.id, d.nom, p_message, d.id);
  perform tracer('document_envoye', jsonb_build_object('document', d.id, 'patient', p.reference));
end $$;

create function nouveaute_diffuser(p_sujet text, p_corps text) returns int
language plpgsql security definer set search_path = public as $$
declare n int;
begin
  perform exiger('admin', 'medecin');
  if btrim(p_sujet) = '' or btrim(p_corps) = '' then raise exception 'Sujet et message obligatoires'; end if;
  insert into emails (patient_id, destinataire, sujet, corps)
  select id, email, p_sujet, p_corps from patients where email <> '' and accepte_nouveautes;
  get diagnostics n = row_count;
  perform tracer('nouveaute', jsonb_build_object('sujet', p_sujet, 'destinataires', n));
  return n;
end $$;

create function emails_liste() returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  perform exiger('admin', 'medecin');
  return (select coalesce(jsonb_agg(to_jsonb(x)), '[]') from (
    select id, destinataire, sujet, statut, erreur, cree_le from emails order by cree_le desc limit 100) x);
end $$;

create function journal_liste() returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  perform exiger('admin');
  return (select coalesce(jsonb_agg(to_jsonb(x)), '[]') from (
    select id, le, action, detail, coalesce(nom_de(utilisateur_id), 'système') as par
    from journal order by id desc limit 200) x);
end $$;

-- Réservées à la tâche serveur (service_role).
create function rappels_preparer() returns int
language plpgsql security definer set search_path = public as $$
declare r record; n int := 0; s parametres;
begin
  select * into s from parametres;
  for r in
    update rendez_vous x set rappel_le = now() from patients p
    where p.id = x.patient_id and p.email <> '' and x.statut = 'prevu' and x.rappel_le is null
      and x.debut > now() and (x.debut at time zone 'Africa/Tunis')::date <= aujourdhui() + s.rappel_jours
    returning x.patient_id, x.debut, x.medecin_id, p.prenom, p.nom
  loop
    perform preparer_email(r.patient_id, 'Rappel de votre rendez-vous',
      format(E'Bonjour %s %s,\n\nNous vous rappelons votre rendez-vous le %s à %s avec %s.\nEn cas d''empêchement, merci de nous prévenir%s.\n\n%s',
        r.prenom, r.nom, to_char(r.debut at time zone 'Africa/Tunis', 'DD/MM/YYYY'),
        to_char(r.debut at time zone 'Africa/Tunis', 'HH24:MI'), nom_de(r.medecin_id),
        case when s.telephone <> '' then ' au ' || s.telephone else '' end, s.nom_cabinet));
    n := n + 1;
  end loop;
  return n;
end $$;

-- Chaque email est réservé avant l'envoi : deux tâches simultanées n'envoient pas deux fois.
create function emails_reserver(nombre int default 20) returns jsonb
language sql security definer set search_path = public as $$
  with pris as (
    update emails set statut = 'envoi', traite_le = now()
    where id in (select id from emails where statut = 'attente' order by cree_le limit nombre for update skip locked)
    returning *)
  select coalesce(jsonb_agg(to_jsonb(p) || jsonb_build_object('chemin', d.chemin, 'fichier', d.nom, 'mime', d.mime)), '[]')
  from pris p left join documents d on d.id = p.document_id
$$;

create function email_resultat(p_id uuid, p_erreur text) returns void
language sql security definer set search_path = public as $$
  update emails set statut = case when p_erreur is null then 'envoye' else 'echec' end,
    erreur = p_erreur, traite_le = now() where id = p_id
$$;

-- ------------------------------------------------- Fichiers scannés (privés)

insert into storage.buckets (id, name, public) values ('documents', 'documents', false);

create function fichier_deposable(chemin text) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from utilisateurs where id = auth.uid() and actif and role <> 'moderateur'
    and split_part(chemin, '/', 1) = id::text)
$$;
create function fichier_lisible(p_chemin text) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from documents d, utilisateurs u
    where d.chemin = p_chemin and u.id = auth.uid() and u.actif and u.role <> 'moderateur'
      and document_visible(d, u))
$$;
create policy "dépôt de documents" on storage.objects for insert to authenticated
  with check (bucket_id = 'documents' and fichier_deposable(name));
create policy "lecture de documents" on storage.objects for select to authenticated
  using (bucket_id = 'documents' and fichier_lisible(name));

-- ------------------------------------------------------------------ Droits

revoke execute on all functions in schema public from public, anon, authenticated;
grant execute on function
  moi(), medecins(), utilisateurs_liste(), utilisateur_modifier(uuid, text, text, boolean, numeric),
  parametres_modifier(jsonb), patients_chercher(text), patient_enregistrer(jsonb, boolean),
  patient_fiche(uuid), note_ajouter(uuid, text), document_ajouter(uuid, text, text, text, text),
  rdv_liste(date, date), rdv_creer(uuid, uuid, date, time, int, text), rdv_statut(uuid, text),
  visites_du_jour(date), visite_creer(uuid, uuid, uuid), visite_ausculter(uuid, boolean, numeric),
  visite_annuler(uuid, text), paiement_ajouter(uuid, numeric, text), paiement_annuler(uuid, text),
  caisse_du_jour(), caisse_cloturer(numeric, text), bilan(date, date), email_document(uuid, text),
  nouveaute_diffuser(text, text), emails_liste(), journal_liste(),
  fichier_deposable(text), fichier_lisible(text)
to authenticated;
grant execute on function rappels_preparer(), emails_reserver(int), email_resultat(uuid, text) to service_role;
