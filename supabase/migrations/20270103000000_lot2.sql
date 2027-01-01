-- Lot 2 : constantes, statistiques, dépenses, export, écran de salle d'attente.
-- Sécurité : double facteur, trace des dossiers ouverts, verrouillage automatique.

-- ------------------------------------------------------------- Sécurité

-- Le compte « ecran » pilote la télé de la salle d'attente. Il n'est cité que
-- dans moi() et ecran_attente() : tout le reste lui est refusé.
alter table utilisateurs drop constraint utilisateurs_role_check;
alter table utilisateurs add constraint utilisateurs_role_check
  check (role in ('admin', 'moderateur', 'medecin', 'secretaire', 'ecran'));

alter table parametres add column verrou_min int not null default 15 check (verrou_min between 2 and 120);

-- Si la personne a activé le double facteur, le mot de passe seul ne suffit plus,
-- y compris pour un appel direct à l'API.
create function double_facteur_ok() returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce(auth.jwt() ->> 'aal', 'aal1') = 'aal2'
    or not exists (select 1 from auth.mfa_factors where user_id = auth.uid() and status = 'verified')
$$;

create or replace function exiger(variadic roles text[]) returns utilisateurs
language plpgsql stable security definer set search_path = public as $$
declare u utilisateurs;
begin
  select * into u from utilisateurs where id = auth.uid();
  if u.id is null then raise exception 'Connexion requise'; end if;
  if not u.actif then raise exception 'Compte non activé. Contactez l''administrateur.'; end if;
  if not double_facteur_ok() then raise exception 'Code de sécurité requis'; end if;
  if not (u.role = any (roles)) then raise exception 'Accès refusé pour votre rôle'; end if;
  return u;
end $$;

create or replace function fichier_deposable(chemin text) returns boolean
language sql stable security definer set search_path = public as $$
  select double_facteur_ok() and exists (select 1 from utilisateurs where id = auth.uid() and actif
    and role in ('admin', 'medecin', 'secretaire') and split_part(chemin, '/', 1) = id::text)
$$;
create or replace function fichier_lisible(p_chemin text) returns boolean
language sql stable security definer set search_path = public as $$
  select double_facteur_ok() and exists (select 1 from documents d, utilisateurs u
    where d.chemin = p_chemin and u.id = auth.uid() and u.actif
      and u.role in ('admin', 'medecin', 'secretaire') and document_visible(d, u))
$$;

create or replace function moi() returns jsonb
language sql stable security definer set search_path = public as $$
  select to_jsonb(u) || jsonb_build_object('parametres', (select to_jsonb(p) from parametres p))
  from exiger('admin', 'moderateur', 'medecin', 'secretaire', 'ecran') u
$$;

create or replace function parametres_modifier(p jsonb) returns void
language plpgsql security definer set search_path = public as $$
begin
  perform exiger('admin', 'moderateur');
  update parametres set nom_cabinet = p->>'nom_cabinet', adresse = p->>'adresse',
    telephone = p->>'telephone', seuil_attente = (p->>'seuil_attente')::int,
    rappel_jours = (p->>'rappel_jours')::int, verrou_min = coalesce((p->>'verrou_min')::int, verrou_min);
  perform tracer('parametres_modifies', p);
end $$;

drop function journal_liste();
create function journal_liste(p_dossiers boolean) returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  perform exiger('admin');
  return (select coalesce(jsonb_agg(to_jsonb(x)), '[]') from (
    select id, le, action, detail, coalesce(nom_de(utilisateur_id), 'système') as par
    from journal where (action = 'dossier_ouvert') = p_dossiers order by id desc limit 200) x);
end $$;
create index on journal (utilisateur_id, le);

-- ------------------------------------------------------------ Constantes

create table constantes (
  id bigint generated always as identity primary key,
  patient_id uuid not null references patients,
  mesure_le timestamptz not null default now(),
  systolique int check (systolique between 40 and 300),
  diastolique int check (diastolique between 20 and 200),
  poids numeric(5,1) check (poids between 0.3 and 500),
  glycemie numeric(4,2) check (glycemie between 0.1 and 15),
  cree_par uuid not null references utilisateurs,
  check ((systolique is null) = (diastolique is null)),
  check (diastolique < systolique),
  check (num_nonnulls(systolique, poids, glycemie) > 0)
);
create index on constantes (patient_id);

create function constantes_ajouter(p_patient uuid, p_systolique int, p_diastolique int, p_poids numeric, p_glycemie numeric)
returns void language plpgsql security definer set search_path = public as $$
declare u utilisateurs := exiger('admin', 'medecin');
begin
  if num_nonnulls(p_systolique, p_diastolique, p_poids, p_glycemie) = 0 then raise exception 'Entrez au moins une mesure'; end if;
  if (p_systolique is null) <> (p_diastolique is null) then raise exception 'La tension demande deux valeurs'; end if;
  if p_diastolique >= p_systolique then raise exception 'La tension est inversée : la première valeur doit être la plus grande'; end if;
  insert into constantes (patient_id, systolique, diastolique, poids, glycemie, cree_par)
  values (p_patient, p_systolique, p_diastolique, p_poids, p_glycemie, u.id);
end $$;

create function constante_supprimer(p_id bigint) returns void
language plpgsql security definer set search_path = public as $$
declare u utilisateurs := exiger('admin', 'medecin'); c constantes;
begin
  delete from constantes where id = p_id and (u.role = 'admin' or cree_par = u.id) returning * into c;
  if c.id is null then raise exception 'Seul l''auteur peut supprimer cette mesure'; end if;
  perform tracer('mesure_supprimee', to_jsonb(c));
end $$;

-- N'est plus « stable » : chaque ouverture de dossier est tracée (une fois par
-- période de 10 minutes, par personne et par patient).
create or replace function patient_fiche(p_id uuid) returns jsonb
language plpgsql volatile security definer set search_path = public as $$
declare u utilisateurs := exiger('admin', 'medecin', 'secretaire'); medical boolean := u.role <> 'secretaire'; ref text;
begin
  select reference into ref from patients where id = p_id;
  if ref is null then raise exception 'Patient introuvable'; end if;
  if not exists (select 1 from journal where utilisateur_id = u.id and le > now() - interval '10 minutes'
      and action = 'dossier_ouvert' and detail->>'patient' = ref) then
    perform tracer('dossier_ouvert', jsonb_build_object('patient', ref));
  end if;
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
      from ordonnances o where patient_id = p_id order by id desc limit 1) end,
    'constantes', case when medical then (select coalesce(jsonb_agg(to_jsonb(c) || jsonb_build_object('par', nom_de(c.cree_par))
      order by c.mesure_le, c.id), '[]') from constantes c where patient_id = p_id) end);
end $$;

-- ------------------------------------------ Tickets et écran de salle d'attente

alter table visites add column ticket int, add column appelee_le timestamptz;
update visites v set ticket = x.n
  from (select id, row_number() over (partition by jour order by arrivee, id) as n from visites) x where x.id = v.id;
alter table visites alter column ticket set not null, add unique (jour, ticket);

create function numeroter_ticket() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  perform pg_advisory_xact_lock(hashtext('visites.ticket'));
  select coalesce(max(ticket), 0) + 1 into new.ticket from visites where jour = new.jour;
  return new;
end $$;
create trigger numeroter before insert on visites for each row execute function numeroter_ticket();

create function visite_appeler(p_id uuid) returns void
language plpgsql security definer set search_path = public as $$
declare u utilisateurs := exiger('admin', 'medecin', 'secretaire');
begin
  update visites set appelee_le = now() where id = p_id and jour = aujourdhui()
    and annulee_le is null and ausculte_le is null and (u.role <> 'medecin' or medecin_id = u.id);
  if not found then raise exception 'Cette visite ne peut pas être appelée'; end if;
end $$;

-- Aucun nom de patient : l'écran est visible de toute la salle.
create function ecran_attente() returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  perform exiger('ecran', 'admin', 'medecin', 'secretaire');
  return jsonb_build_object(
    'attente', (select count(*) from visites where jour = aujourdhui() and annulee_le is null
      and ausculte_le is null and appelee_le is null),
    'appels', (select coalesce(jsonb_agg(jsonb_build_object('ticket', ticket, 'medecin', nom_de(medecin_id),
      'le', appelee_le) order by appelee_le desc), '[]')
      from (select * from visites where jour = aujourdhui() and annulee_le is null and appelee_le is not null
        order by appelee_le desc limit 5) x));
end $$;

-- -------------------------------------------- Dépenses, statistiques, export

create table depenses (
  id uuid primary key default gen_random_uuid(),
  jour date not null,
  categorie text not null check (categorie in ('loyer', 'salaires', 'materiel', 'factures', 'impots', 'autre')),
  libelle text not null default '',
  montant numeric(10,3) not null check (montant > 0),
  cree_le timestamptz not null default now(),
  cree_par uuid not null references utilisateurs,
  annulee_le timestamptz,
  annulation_motif text
);
create index on depenses (jour);
create trigger fige before delete on depenses for each row execute function interdire();

create function depenses_liste(p_du date, p_au date) returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  perform exiger('admin');
  return (select coalesce(jsonb_agg(to_jsonb(d) order by d.jour desc, d.cree_le desc), '[]')
    from depenses d where jour between p_du and p_au);
end $$;

create function depense_ajouter(p_jour date, p_categorie text, p_libelle text, p_montant numeric) returns void
language plpgsql security definer set search_path = public as $$
declare u utilisateurs := exiger('admin');
begin
  insert into depenses (jour, categorie, libelle, montant, cree_par)
  values (p_jour, p_categorie, btrim(coalesce(p_libelle, '')), p_montant, u.id);
  perform tracer('depense', jsonb_build_object('jour', p_jour, 'categorie', p_categorie, 'montant', p_montant));
end $$;

create function depense_annuler(p_id uuid, p_motif text) returns void
language plpgsql security definer set search_path = public as $$
begin
  perform exiger('admin');
  if btrim(coalesce(p_motif, '')) = '' then raise exception 'Un motif est obligatoire'; end if;
  update depenses set annulee_le = now(), annulation_motif = btrim(p_motif) where id = p_id and annulee_le is null;
  if not found then raise exception 'Dépense introuvable'; end if;
  perform tracer('depense_annulee', jsonb_build_object('depense', p_id, 'motif', p_motif));
end $$;

-- Douze derniers mois. L'admin voit le cabinet, un autre médecin ses chiffres sans les dépenses.
create function statistiques() returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare u utilisateurs := exiger('admin', 'medecin');
  m0 date := (date_trunc('month', aujourdhui()) - interval '11 months')::date;
begin
  return jsonb_build_object(
    'mois', (select jsonb_agg(jsonb_build_object('mois', m::date,
        'auscultes', (select count(*) from visites v where v.ausculte_le is not null
          and v.jour >= m and v.jour < m + interval '1 month' and (u.role = 'admin' or v.medecin_id = u.id)),
        'travail', (select coalesce(sum(honoraires), 0) from visites v where v.ausculte_le is not null
          and v.jour >= m and v.jour < m + interval '1 month' and (u.role = 'admin' or v.medecin_id = u.id)),
        'encaisse', (select coalesce(sum(p.montant), 0) from paiements p join visites v on v.id = p.visite_id
          where p.annule_le is null and p.jour >= m and p.jour < m + interval '1 month'
            and (u.role = 'admin' or v.medecin_id = u.id)),
        'absents', (select count(*) from rendez_vous r where r.statut = 'absent'
          and (r.debut at time zone 'Africa/Tunis') >= m and (r.debut at time zone 'Africa/Tunis') < m + interval '1 month'
          and (u.role = 'admin' or r.medecin_id = u.id)),
        'rdv', (select count(*) from rendez_vous r where r.statut in ('absent', 'arrive')
          and (r.debut at time zone 'Africa/Tunis') >= m and (r.debut at time zone 'Africa/Tunis') < m + interval '1 month'
          and (u.role = 'admin' or r.medecin_id = u.id)),
        'depenses', case when u.role = 'admin' then (select coalesce(sum(montant), 0) from depenses d
          where d.annulee_le is null and d.jour >= m and d.jour < m + interval '1 month') end) order by m)
      from generate_series(m0::timestamp, m0 + interval '11 months', interval '1 month') m),
    'heures', (select coalesce(jsonb_agg(jsonb_build_object('heure', h, 'arrivees', n) order by h), '[]') from (
      select extract(hour from arrivee at time zone 'Africa/Tunis')::int as h, count(*) as n from visites v
      where annulee_le is null and jour >= m0 and (u.role = 'admin' or v.medecin_id = u.id) group by 1) x));
end $$;

-- Pour le comptable : aucune donnée médicale. Chaque export est tracé.
create function export_donnees(p_du date, p_au date) returns jsonb
language plpgsql volatile security definer set search_path = public as $$
begin
  perform exiger('admin');
  perform tracer('export_excel', jsonb_build_object('du', p_du, 'au', p_au));
  return jsonb_build_object(
    'paiements', (select coalesce(jsonb_agg(jsonb_build_object('numero', p.numero, 'jour', p.jour,
        'reference', x.reference, 'patient', x.prenom || ' ' || x.nom, 'medecin', nom_de(v.medecin_id),
        'mode', p.mode, 'montant', p.montant, 'par', nom_de(p.encaisse_par), 'annule', p.annule_le is not null,
        'motif', p.annulation_motif) order by p.numero), '[]')
      from paiements p join visites v on v.id = p.visite_id join patients x on x.id = v.patient_id
      where p.jour between p_du and p_au),
    'patients', (select coalesce(jsonb_agg(jsonb_build_object('reference', reference, 'nom', nom, 'prenom', prenom,
        'telephone', telephone, 'email', email) order by reference), '[]') from patients),
    'depenses', (select coalesce(jsonb_agg(to_jsonb(d) order by d.jour), '[]') from depenses d
      where jour between p_du and p_au and annulee_le is null));
end $$;

-- ------------------------------------------------------------------ Droits

do $$
declare t text;
begin
  foreach t in array array['constantes', 'depenses'] loop
    execute format('alter table %I enable row level security', t);
    execute format('revoke all on %I from anon, authenticated', t);
  end loop;
end $$;
revoke execute on all functions in schema public from public, anon;
revoke execute on function numeroter_ticket(), double_facteur_ok() from authenticated;
grant execute on function journal_liste(boolean), constantes_ajouter(uuid, int, int, numeric, numeric),
  constante_supprimer(bigint), visite_appeler(uuid), ecran_attente(), depenses_liste(date, date),
  depense_ajouter(date, text, text, numeric), depense_annuler(uuid, text), statistiques(),
  export_donnees(date, date) to authenticated;
