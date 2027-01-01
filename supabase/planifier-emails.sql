-- À lancer une fois dans l'éditeur SQL, après avoir remplacé les deux valeurs en MAJUSCULES.
-- Ne pas enregistrer la vraie valeur de CRON_SECRET dans ce dépôt.
create extension if not exists pg_cron;
create extension if not exists pg_net;
select cron.schedule('envoyer-emails', '*/5 * * * *', $$
  select net.http_post(
    url := 'https://REFERENCE_DU_PROJET.supabase.co/functions/v1/envoyer-emails',
    headers := '{"x-cron-secret": "VALEUR_DE_CRON_SECRET"}'::jsonb)
$$);
