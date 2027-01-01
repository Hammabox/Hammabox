-- Lot 1 : allergies et traitements, ordonnances rapides, reçus numérotés, rappels WhatsApp.

-- Table séparée de « patients » : le secrétariat lit les fiches patients,
-- mais ne doit pas voir ces informations médicales.
create table alertes_medicales (
  patient_id uuid primary key references patients,
  allergies text not null default '',
  traitements text not null default '',
  maj_le timestamptz not null default now(),
  maj_par uuid not null references utilisateurs
);

create table modeles_ordonnance (
  id uuid primary key default gen_random_uuid(),
  medecin_id uuid not null references utilisateurs,
  nom text not null check (btrim(nom) <> ''),
  texte text not null check (btrim(texte) <> ''),
  unique (medecin_id, nom)
);

create table ordonnances (
  id bigint generated always as identity primary key,
  patient_id uuid not null references patients,
  texte text not null check (btrim(texte) <> ''),
  cree_le timestamptz not null default now(),
  cree_par uuid not null references utilisateurs
);
create index on ordonnances (patient_id);
create trigger fige before update or delete on ordonnances for each row execute function interdire();

do $$
declare t text;
begin
  foreach t in array array['alertes_medicales', 'modeles_ordonnance', 'ordonnances'] loop
    execute format('alter table %I enable row level security', t);
    execute format('revoke all on %I from anon, authenticated', t);
  end loop;
end $$;

alter table rendez_vous add column whatsapp_le timestamptz;

-- ------------------------------------------------------------------ Reçus
-- Numérotation continue, sans trou : un numéro manquant est donc toujours
-- suspect. Une séquence PostgreSQL ne le garantit pas, d'où le verrou.

alter table paiements add column numero int;
alter table paiements disable trigger immuable;
update paiements p set numero = x.n
  from (select id, row_number() over (order by encaisse_le, id) as n from paiements) x where x.id = p.id;
alter table paiements enable trigger immuable;
alter table paiements alter column numero set not null, add unique (numero);

create function numeroter_recu() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  perform pg_advisory_xact_lock(hashtext('paiements.numero'));
  select coalesce(max(numero), 0) + 1 into new.numero from paiements;
  return new;
end $$;
create trigger numeroter before insert on paiements for each row execute function numeroter_recu();

create or replace function paiement_immuable() returns trigger language plpgsql as $$
begin
  if old.annule_le is not null
    or (new.numero, new.visite_id, new.montant, new.mode, new.jour, new.encaisse_le, new.encaisse_par)
      is distinct from
       (old.numero, old.visite_id, old.montant, old.mode, old.jour, old.encaisse_le, old.encaisse_par) then
    raise exception 'Un paiement enregistré ne peut pas être modifié';
  end if;
  return new;
end $$;

create function paiements_de(v uuid) returns jsonb
language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_agg(to_jsonb(x) || jsonb_build_object('par', nom_de(x.encaisse_par))
    order by x.encaisse_le), '[]') from paiements x where x.visite_id = v
$$;

-- --------------------------------------------------- Allergies, ordonnances

create function alertes_enregistrer(p_patient uuid, p_allergies text, p_traitements text) returns void
language plpgsql security definer set search_path = public as $$
declare u utilisateurs := exiger('admin', 'medecin'); avant alertes_medicales;
begin
  select * into avant from alertes_medicales where patient_id = p_patient;
  insert into alertes_medicales (patient_id, allergies, traitements, maj_par)
  values (p_patient, btrim(p_allergies), btrim(p_traitements), u.id)
  on conflict (patient_id) do update set allergies = excluded.allergies,
    traitements = excluded.traitements, maj_le = now(), maj_par = u.id;
  perform tracer('alertes_medicales', jsonb_build_object('patient', (select reference from patients where id = p_patient),
    'allergies_avant', avant.allergies, 'allergies', btrim(p_allergies),
    'traitements_avant', avant.traitements, 'traitements', btrim(p_traitements)));
end $$;

create function modeles_liste() returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare u utilisateurs := exiger('admin', 'medecin');
begin
  return (select coalesce(jsonb_agg(to_jsonb(m) order by m.nom), '[]') from modeles_ordonnance m where medecin_id = u.id);
end $$;

create function modele_enregistrer(p_nom text, p_texte text) returns void
language plpgsql security definer set search_path = public as $$
declare u utilisateurs := exiger('admin', 'medecin');
begin
  insert into modeles_ordonnance (medecin_id, nom, texte) values (u.id, btrim(p_nom), btrim(p_texte))
  on conflict (medecin_id, nom) do update set texte = excluded.texte;
end $$;

create function modele_supprimer(p_id uuid) returns void
language plpgsql security definer set search_path = public as $$
declare u utilisateurs := exiger('admin', 'medecin');
begin
  delete from modeles_ordonnance where id = p_id and medecin_id = u.id;
end $$;

create function ordonnance_ajouter(p_patient uuid, p_texte text) returns void
language plpgsql security definer set search_path = public as $$
declare u utilisateurs := exiger('admin', 'medecin');
begin
  insert into ordonnances (patient_id, texte, cree_par) values (p_patient, btrim(p_texte), u.id);
end $$;

create or replace function patient_fiche(p_id uuid) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare u utilisateurs := exiger('admin', 'medecin', 'secretaire'); medical boolean := u.role <> 'secretaire';
begin
  return jsonb_build_object(
    'patient', (select to_jsonb(p) from patients p where id = p_id),
    'visites', (select coalesce(jsonb_agg(to_jsonb(v) || jsonb_build_object('medecin', nom_de(v.medecin_id),
      'paye', (select coalesce(sum(montant), 0) from paiements where visite_id = v.id and annule_le is null),
      'paiements', paiements_de(v.id))
      order by v.arrivee desc), '[]') from visites v where patient_id = p_id),
    'rdv', (select coalesce(jsonb_agg(to_jsonb(r) || jsonb_build_object('medecin', nom_de(r.medecin_id))
      order by r.debut desc), '[]') from rendez_vous r where patient_id = p_id),
    'documents', (select coalesce(jsonb_agg(to_jsonb(d) || jsonb_build_object('auteur', nom_de(d.cree_par))
      order by d.cree_le desc), '[]') from documents d where patient_id = p_id and document_visible(d, u)),
    'notes', case when medical then (select coalesce(jsonb_agg(to_jsonb(n) ||
      jsonb_build_object('auteur', nom_de(n.cree_par)) order by n.cree_le desc), '[]')
      from notes n where patient_id = p_id) end,
    'alertes', case when medical then (select to_jsonb(a) || jsonb_build_object('par', nom_de(a.maj_par))
      from alertes_medicales a where patient_id = p_id) end,
    'derniere_ordonnance', case when medical then (select to_jsonb(o)
      from ordonnances o where patient_id = p_id order by id desc limit 1) end);
end $$;

-- ------------------------------------------- Visites, rendez-vous, WhatsApp

create or replace function visites_du_jour(p_jour date) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare u utilisateurs := exiger('admin', 'medecin', 'secretaire');
begin
  return (select coalesce(jsonb_agg(to_jsonb(v) || jsonb_build_object(
      'patient', p.prenom || ' ' || p.nom, 'reference', p.reference, 'telephone', p.telephone,
      'maladie', p.maladie, 'medecin', nom_de(v.medecin_id),
      'allergies', case when u.role <> 'secretaire' then
        (select allergies from alertes_medicales where patient_id = p.id) end,
      'paye', (select coalesce(sum(montant), 0) from paiements where visite_id = v.id and annule_le is null),
      'paiements', paiements_de(v.id))
      order by v.arrivee), '[]')
    from visites v join patients p on p.id = v.patient_id
    where v.jour = p_jour and (u.role <> 'medecin' or v.medecin_id = u.id));
end $$;

-- Un patient ajouté « sans rendez-vous » alors qu'il en a un aujourd'hui avec
-- ce médecin (cas du QR code) est rattaché à son rendez-vous.
create or replace function visite_creer(p_patient uuid, p_medecin uuid, p_rdv uuid default null) returns uuid
language plpgsql security definer set search_path = public as $$
declare u utilisateurs := exiger('admin', 'medecin', 'secretaire'); r uuid; t numeric;
begin
  if p_rdv is null then
    select id into p_rdv from rendez_vous where patient_id = p_patient and medecin_id = p_medecin
      and statut = 'prevu' and (debut at time zone 'Africa/Tunis')::date = aujourdhui() order by debut limit 1;
  end if;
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

create or replace function rdv_liste(du date, au date) returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  perform exiger('admin', 'medecin', 'secretaire');
  return (select coalesce(jsonb_agg(to_jsonb(r) || jsonb_build_object(
      'jour', (r.debut at time zone 'Africa/Tunis')::date,
      'heure', to_char(r.debut at time zone 'Africa/Tunis', 'HH24:MI'),
      'patient', p.prenom || ' ' || p.nom, 'reference', p.reference, 'telephone', p.telephone,
      'medecin', nom_de(r.medecin_id))
      order by r.debut), '[]')
    from rendez_vous r join patients p on p.id = r.patient_id
    where (r.debut at time zone 'Africa/Tunis')::date between du and au);
end $$;

-- Note seulement que WhatsApp a été ouvert : l'envoi se fait dans WhatsApp.
create function rdv_whatsapp(p_id uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  perform exiger('admin', 'medecin', 'secretaire');
  update rendez_vous set whatsapp_le = now() where id = p_id;
end $$;

-- ------------------------------------------------------------------ Droits

revoke execute on all functions in schema public from public, anon;
revoke execute on function numeroter_recu(), paiements_de(uuid) from authenticated;
grant execute on function alertes_enregistrer(uuid, text, text), modeles_liste(), modele_enregistrer(text, text),
  modele_supprimer(uuid), ordonnance_ajouter(uuid, text), rdv_whatsapp(uuid) to authenticated;
