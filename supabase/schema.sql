-- =============================================================================
--  COLOC — Schéma Supabase complet
--  Tâches ménagères, poubelles, absences, preuves photo, équité pondérée.
--
--  À exécuter dans : Supabase Dashboard > SQL Editor > New query > Run
--  Idempotent autant que possible (peut être relancé sur une base vide).
-- =============================================================================

create extension if not exists "pgcrypto";

-- -----------------------------------------------------------------------------
-- 0. Types énumérés
-- -----------------------------------------------------------------------------
do $$ begin
  create type task_kind as enum ('trash', 'chore');
exception when duplicate_object then null; end $$;

do $$ begin
  create type absence_reason as enum ('vacances', 'week_end', 'deplacement', 'autre');
exception when duplicate_object then null; end $$;

do $$ begin
  -- pending   : à faire
  -- done      : fait (preuve envoyée)
  -- missed    : non fait à temps (pénalité)
  -- skipped   : personne de présent ce jour-là → tâche sautée, aucun point
  -- cancelled : annulée (tâche supprimée, réassignée…)
  create type assignment_status as enum ('pending', 'done', 'missed', 'skipped', 'cancelled');
exception when duplicate_object then null; end $$;

do $$ begin
  create type proof_status as enum ('pending', 'validated', 'rejected');
exception when duplicate_object then null; end $$;

do $$ begin
  create type vote_kind as enum ('approve', 'contest');
exception when duplicate_object then null; end $$;

-- -----------------------------------------------------------------------------
-- 1. Tables
-- -----------------------------------------------------------------------------

-- Colocation
create table if not exists public.households (
  id            uuid primary key default gen_random_uuid(),
  name          text not null check (char_length(name) between 1 and 80),
  -- Code court à 6 caractères (sans 0/O/1/I pour éviter la confusion)
  invite_code   char(6) not null unique,
  -- Jeton long pour le lien d'invitation : https://app/join/<invite_token>
  invite_token  uuid not null unique default gen_random_uuid(),
  timezone      text not null default 'Europe/Paris',
  -- Paramètres de l'algorithme
  bonus_rate          numeric(4,2) not null default 0.20 check (bonus_rate between 0 and 2),
  missed_penalty_rate numeric(4,2) not null default 0.50 check (missed_penalty_rate between 0 and 2),
  created_by    uuid references auth.users(id) on delete set null,
  created_at    timestamptz not null default now()
);

-- Profil = un utilisateur. Un utilisateur appartient à au plus une coloc.
create table if not exists public.profiles (
  id            uuid primary key references auth.users(id) on delete cascade,
  display_name  text not null default 'Coloc' check (char_length(display_name) between 1 and 40),
  avatar_url    text,
  household_id  uuid references public.households(id) on delete set null,
  -- Date d'arrivée dans la coloc (base du calcul des jours de présence)
  joined_at     date,
  -- Date de départ (le colocataire n'est plus éligible après cette date)
  left_at       date,
  created_at    timestamptz not null default now(),
  -- left_at = dernier jour de présence. left_at = joined_at - 1 : arrivé et reparti le jour même.
  constraint profiles_left_after_join check (left_at is null or joined_at is null or left_at >= joined_at - 1)
);
alter table public.profiles drop constraint if exists profiles_left_after_join;
alter table public.profiles add constraint profiles_left_after_join
  check (left_at is null or joined_at is null or left_at >= joined_at - 1);

-- Absences déclarées
create table if not exists public.absences (
  id            uuid primary key default gen_random_uuid(),
  household_id  uuid not null references public.households(id) on delete cascade,
  profile_id    uuid not null references public.profiles(id) on delete cascade,
  start_date    date not null,
  end_date      date not null,
  reason        absence_reason not null default 'autre',
  note          text check (char_length(note) <= 200),
  created_at    timestamptz not null default now(),
  constraint absences_valid_range check (end_date >= start_date),
  constraint absences_max_length  check (end_date - start_date <= 366)
);

-- Définition des tâches (récurrentes ou ponctuelles)
create table if not exists public.tasks (
  id            uuid primary key default gen_random_uuid(),
  household_id  uuid not null references public.households(id) on delete cascade,
  title         text not null check (char_length(title) between 1 and 80),
  kind          task_kind not null default 'chore',
  points        integer not null check (points between 1 and 500),
  -- Couleur de poubelle (ex : 'yellow', 'black', 'green') — null pour les tâches ménagères
  trash_color   text,
  -- Récurrence hebdomadaire : 0 = dimanche … 6 = samedi. Vide + one_off_date = tâche ponctuelle.
  weekdays      smallint[] not null default '{}',
  one_off_date  date,
  -- Heure limite (ex : 21:00 la veille de la collecte)
  due_time      time not null default '21:00',
  -- Nb de jours de tolérance avant de passer en "missed" (0 pour les poubelles)
  grace_days    smallint not null default 0 check (grace_days between 0 and 14),
  active        boolean not null default true,
  created_at    timestamptz not null default now(),
  constraint tasks_schedule check (
    (cardinality(weekdays) > 0 and one_off_date is null)
    or (cardinality(weekdays) = 0 and one_off_date is not null)
  ),
  constraint tasks_weekdays_range check (weekdays <@ array[0,1,2,3,4,5,6]::smallint[])
);

-- Occurrence d'une tâche, attribuée à un colocataire pour une date
create table if not exists public.task_assignments (
  id             uuid primary key default gen_random_uuid(),
  household_id   uuid not null references public.households(id) on delete cascade,
  -- null autorisé pour les tâches "bonus" créées à la volée sans tâche modèle
  task_id        uuid references public.tasks(id) on delete set null,
  title          text not null,                       -- copie dénormalisée (historique stable)
  assignee_id    uuid references public.profiles(id) on delete set null, -- null = personne de présent
  due_date       date not null,
  points         integer not null check (points >= 0),
  status         assignment_status not null default 'pending',
  is_bonus       boolean not null default false,      -- mode "J'ai pris de l'avance"
  penalty_points integer not null default 0 check (penalty_points >= 0),
  completed_by   uuid references public.profiles(id) on delete set null,
  completed_at   timestamptz,
  -- Traçabilité de l'algorithme
  assigned_reason text,                                -- 'lowest_score', 'absence_reassign', …
  previous_assignee_id uuid references public.profiles(id) on delete set null,
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now(),
  constraint assignments_done_consistency check (
    (status = 'done' and completed_at is not null and completed_by is not null)
    or (status <> 'done')
  )
);
-- Une seule occurrence par tâche et par date
create unique index if not exists task_assignments_task_date_uniq
  on public.task_assignments(task_id, due_date) where task_id is not null and status <> 'cancelled';

-- Preuve photo
create table if not exists public.proofs (
  id              uuid primary key default gen_random_uuid(),
  household_id    uuid not null references public.households(id) on delete cascade,
  assignment_id   uuid not null unique references public.task_assignments(id) on delete cascade,
  author_id       uuid not null references public.profiles(id) on delete cascade,
  photo_path      text not null,              -- chemin dans le bucket 'proofs' : <household_id>/<uuid>.jpg
  taken_at        timestamptz not null,       -- horodatage incrusté dans le filigrane
  status          proof_status not null default 'pending',
  review_deadline timestamptz not null default (now() + interval '24 hours'),
  resolved_at     timestamptz,
  created_at      timestamptz not null default now()
);

-- Votes 👍 / 🚩 sur une preuve
create table if not exists public.proof_votes (
  proof_id    uuid not null references public.proofs(id) on delete cascade,
  voter_id    uuid not null references public.profiles(id) on delete cascade,
  vote        vote_kind not null,
  comment     text check (char_length(comment) <= 200),
  -- Contre-photo (contestation uniquement), affichée en duo avec la preuve
  photo_path      text,
  photo_taken_at  timestamptz,
  created_at  timestamptz not null default now(),
  primary key (proof_id, voter_id),
  constraint votes_photo_only_on_contest check (photo_path is null or vote = 'contest')
);
-- Migration pour une base déjà créée
alter table public.proof_votes add column if not exists photo_path text;
alter table public.proof_votes add column if not exists photo_taken_at timestamptz;

-- Notifications in-app (réassignations, contestations…)
create table if not exists public.notifications (
  id            uuid primary key default gen_random_uuid(),
  household_id  uuid not null references public.households(id) on delete cascade,
  profile_id    uuid not null references public.profiles(id) on delete cascade,
  kind          text not null,  -- 'task_reassigned', 'proof_contested', 'proof_rejected', 'task_missed'
  payload       jsonb not null default '{}'::jsonb,
  read_at       timestamptz,
  created_at    timestamptz not null default now()
);

-- -----------------------------------------------------------------------------
-- 2. Index
-- -----------------------------------------------------------------------------
create index if not exists profiles_household_idx       on public.profiles(household_id);
create index if not exists absences_profile_range_idx   on public.absences(profile_id, start_date, end_date);
create index if not exists absences_household_idx       on public.absences(household_id, start_date);
create index if not exists tasks_household_active_idx   on public.tasks(household_id) where active;
create index if not exists assignments_household_due_idx on public.task_assignments(household_id, due_date);
create index if not exists assignments_assignee_due_idx  on public.task_assignments(assignee_id, due_date) where status = 'pending';
create index if not exists assignments_completed_by_idx  on public.task_assignments(completed_by, completed_at desc);
create index if not exists proofs_household_created_idx  on public.proofs(household_id, created_at desc);
create index if not exists proofs_pending_deadline_idx   on public.proofs(review_deadline) where status = 'pending';
create index if not exists notifications_profile_idx     on public.notifications(profile_id, created_at desc) where read_at is null;

-- -----------------------------------------------------------------------------
-- 3. Fonctions utilitaires (SECURITY DEFINER pour éviter la récursion RLS)
-- -----------------------------------------------------------------------------

-- Coloc de l'utilisateur courant (null une fois parti : plus d'écriture possible dans l'ancienne coloc)
create or replace function public.my_household_id()
returns uuid
language sql stable security definer set search_path = public
as $$
  select household_id from public.profiles
   where id = auth.uid() and (left_at is null or left_at >= current_date)
$$;

create or replace function public.is_household_member(hid uuid)
returns boolean
language sql stable security definer set search_path = public
as $$
  select exists (
    select 1 from public.profiles
    where id = auth.uid() and household_id = hid and (left_at is null or left_at >= current_date)
  )
$$;

-- Génère un code d'invitation à 6 caractères unique
create or replace function public.generate_invite_code()
returns char(6)
language plpgsql volatile
as $$
declare
  alphabet constant text := 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; -- pas de 0/O/1/I
  code text;
begin
  loop
    code := '';
    for i in 1..6 loop
      code := code || substr(alphabet, 1 + floor(random() * length(alphabet))::int, 1);
    end loop;
    exit when not exists (select 1 from public.households where invite_code = code);
  end loop;
  return code;
end $$;

-- updated_at automatique
create or replace function public.touch_updated_at()
returns trigger language plpgsql as $$
begin new.updated_at := now(); return new; end $$;

drop trigger if exists task_assignments_touch on public.task_assignments;
create trigger task_assignments_touch before update on public.task_assignments
  for each row execute function public.touch_updated_at();

-- Création automatique du profil à l'inscription
create or replace function public.handle_new_user()
returns trigger language plpgsql security definer set search_path = public
as $$
begin
  insert into public.profiles (id, display_name, avatar_url)
  values (
    new.id,
    coalesce(new.raw_user_meta_data->>'full_name', new.raw_user_meta_data->>'name', split_part(new.email, '@', 1), 'Coloc'),
    new.raw_user_meta_data->>'avatar_url'
  )
  on conflict (id) do nothing;
  return new;
end $$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created after insert on auth.users
  for each row execute function public.handle_new_user();

-- -----------------------------------------------------------------------------
-- 4. RPC : onboarding
-- -----------------------------------------------------------------------------

-- Crée une coloc et y rattache l'utilisateur courant
create or replace function public.create_household(p_name text, p_timezone text default 'Europe/Paris')
returns public.households
language plpgsql security definer set search_path = public
as $$
declare h public.households;
begin
  if auth.uid() is null then raise exception 'not_authenticated'; end if;
  if exists (select 1 from profiles where id = auth.uid() and household_id is not null and left_at is null) then
    raise exception 'already_in_household';
  end if;

  insert into households (name, invite_code, timezone, created_by)
  values (trim(p_name), generate_invite_code(), p_timezone, auth.uid())
  returning * into h;

  update profiles set household_id = h.id, joined_at = current_date, left_at = null where id = auth.uid();
  return h;
end $$;

-- Rejoindre via code (6 car.) OU jeton du lien d'invitation
create or replace function public.join_household(p_code_or_token text)
returns public.households
language plpgsql security definer set search_path = public
as $$
declare h public.households;
begin
  if auth.uid() is null then raise exception 'not_authenticated'; end if;

  select * into h from households
   where invite_code = upper(trim(p_code_or_token))
      or invite_token::text = lower(trim(p_code_or_token))
   limit 1;
  if h.id is null then raise exception 'invalid_invite'; end if;

  if exists (select 1 from profiles where id = auth.uid() and household_id is not null
             and household_id <> h.id and left_at is null) then
    raise exception 'already_in_household';
  end if;

  -- Nouveau colocataire en cours d'année : sa présence démarre AUJOURD'HUI.
  -- Son score d'équité sera initialisé à la moyenne de la coloc (cf. equityEngine.ts).
  update profiles
     set household_id = h.id,
         joined_at = case when household_id = h.id and left_at is null then joined_at else current_date end,
         left_at = null
   where id = auth.uid();
  return h;
end $$;

-- Régénère le code et le lien d'invitation (révocation des anciens)
create or replace function public.rotate_invite(p_household uuid)
returns public.households
language plpgsql security definer set search_path = public
as $$
declare h public.households;
begin
  if not is_household_member(p_household) then raise exception 'forbidden'; end if;
  update households set invite_code = generate_invite_code(), invite_token = gen_random_uuid()
   where id = p_household returning * into h;
  return h;
end $$;

-- -----------------------------------------------------------------------------
-- Algorithme d'équité côté base (miroir de pickAssignee dans equityEngine.ts)
-- Score = (points gagnés + points déjà planifiés) / jours de présence jusqu'à la date.
-- Seuls les points du séjour en cours comptent (retour d'un ancien coloc).
-- 0 jour de présence → moyenne des colocs. Égalité → rien fait depuis le plus longtemps, puis id.
-- -----------------------------------------------------------------------------
create or replace function public.pick_assignee(p_household uuid, p_date date, p_exclude uuid[] default '{}')
returns uuid
language sql volatile security definer set search_path = public
as $$
  with cand as (
    select p.id, p.joined_at, least(coalesce(p.left_at, p_date), p_date) as until_d
      from profiles p
     where p.household_id = p_household
       and p.joined_at is not null and p.joined_at <= p_date
       and (p.left_at is null or p.left_at >= p_date)
  ),
  stats as (
    select c.id,
           greatest(0, (c.until_d - c.joined_at + 1) - coalesce((
             select count(distinct d)::int
               from absences a
               cross join lateral generate_series(greatest(a.start_date, c.joined_at), least(a.end_date, c.until_d), interval '1 day') d
              where a.profile_id = c.id), 0)) as days,
           coalesce((
             select sum(case
                          when t.status = 'pending' and t.due_date >= c.joined_at then t.points
                          when t.status = 'done' and coalesce(pr.status::text, 'validated') <> 'rejected'
                               and coalesce(t.completed_at::date, t.due_date) >= c.joined_at then t.points
                          when t.status = 'missed' and t.due_date >= c.joined_at then -t.penalty_points
                          else 0 end)
               from task_assignments t
               left join proofs pr on pr.assignment_id = t.id
              where t.household_id = p_household
                and (case when t.status = 'done' then coalesce(t.completed_by, t.assignee_id) else t.assignee_id end) = c.id), 0) as pts,
           (select max(coalesce(t.completed_at::date, t.due_date))
              from task_assignments t
              left join proofs pr on pr.assignment_id = t.id
             where t.household_id = p_household and t.status = 'done'
               and coalesce(t.completed_by, t.assignee_id) = c.id
               and coalesce(pr.status::text, 'validated') <> 'rejected'
               and coalesce(t.completed_at::date, t.due_date) >= c.joined_at) as last_done
      from cand c
  ),
  avg_score as (select coalesce(avg(pts::numeric / days), 0) as v from stats where days > 0)
  select s.id
    from stats s, avg_score
   where not (s.id = any(p_exclude))
     and not exists (select 1 from absences a where a.profile_id = s.id and p_date between a.start_date and a.end_date)
   order by case when s.days > 0 then s.pts::numeric / s.days else avg_score.v end,
            s.last_done nulls first,
            s.id
   limit 1
$$;

-- Réattribue les tâches sans responsable (ou dont le responsable est exclu) à partir d'une date,
-- dans l'ordre chronologique puis par points décroissants. Renvoie la liste des changements.
create or replace function public.reassign_open_assignments(p_household uuid, p_from date, p_exclude uuid[] default '{}', p_reason text default 'member_left')
returns jsonb
language plpgsql volatile security definer set search_path = public
as $$
declare
  r record;
  v uuid;
  changes jsonb := '[]'::jsonb;
begin
  for r in
    select id, title, due_date, points, assignee_id, previous_assignee_id
      from task_assignments
     where household_id = p_household
       and status in ('pending', 'skipped')
       and due_date >= p_from
       and (assignee_id is null or assignee_id = any(p_exclude))
     order by due_date, points desc, id
  loop
    -- On libère d'abord la tâche pour qu'elle ne compte pas dans les points planifiés de l'ancien responsable
    update task_assignments set assignee_id = null where id = r.id;
    v := pick_assignee(p_household, r.due_date, p_exclude);
    update task_assignments
       set assignee_id = v,
           status = case when v is null then 'skipped'::assignment_status else 'pending'::assignment_status end,
           previous_assignee_id = coalesce(r.assignee_id, r.previous_assignee_id),
           assigned_reason = case when v is null then 'no_one_present' else p_reason end
     where id = r.id;
    if v is not null then
      insert into notifications (household_id, profile_id, kind, payload)
      values (p_household, v, 'task_reassigned',
              jsonb_build_object('assignment_id', r.id, 'title', r.title, 'due_date', r.due_date, 'from', coalesce(r.assignee_id, r.previous_assignee_id), 'reason', p_reason));
    end if;
    changes := changes || jsonb_build_object('assignment_id', r.id, 'title', r.title, 'due_date', r.due_date, 'points', r.points, 'to', v);
  end loop;
  return changes;
end $$;

-- Quitter la coloc. Tout est fait côté base, en une transaction :
--  1. dernier jour de présence = hier (plus aucune tâche à partir d'aujourd'hui) ;
--  2. ses tâches à venir sont redistribuées avec l'algorithme d'équité ;
--  3. fêtes à venir : ses objets « qui apporte quoi » sont libérés, ses réponses effacées,
--     les fêtes qu'il organisait passent au coloc arrivé le plus tôt ;
--  4. un message prévient la coloc.
-- Renvoie les tâches redistribuées (pour l'écran de confirmation).
create or replace function public.leave_household()
returns jsonb
language plpgsql security definer set search_path = public
as $$
declare
  hid uuid := my_household_id();
  me uuid := auth.uid();
  who text;
  heir uuid;
  changes jsonb;
begin
  if me is null then raise exception 'not_authenticated'; end if;
  if hid is null then raise exception 'not_in_household'; end if;
  select display_name into who from profiles where id = me;

  update profiles set left_at = current_date - 1 where id = me;

  -- Ses tâches à partir d'aujourd'hui
  update task_assignments
     set previous_assignee_id = assignee_id, assignee_id = null
   where household_id = hid and assignee_id = me and status = 'pending' and due_date >= current_date;
  changes := reassign_open_assignments(hid, current_date, array[me], 'member_left');

  -- Fêtes à venir
  update event_items i set claimed_by = null
    from events e
   where i.event_id = e.id and e.household_id = hid and e.event_date >= current_date and i.claimed_by = me;
  delete from event_rsvps r
   using events e
   where r.event_id = e.id and e.household_id = hid and e.event_date >= current_date and r.profile_id = me;
  select id into heir from profiles
   where household_id = hid and id <> me and (left_at is null or left_at >= current_date)
   order by joined_at, id limit 1;
  if heir is not null then
    update events set host_id = heir where household_id = hid and host_id = me and event_date >= current_date;
  end if;

  insert into messages (household_id, author_id, body)
  values (hid, null, coalesce(who, 'Quelqu''un') || ' a quitté la coloc'
                     || case when jsonb_array_length(changes) > 0
                             then ' · ' || jsonb_array_length(changes) || ' tâche(s) redistribuée(s)' else '' end);
  return changes;
end $$;

-- -----------------------------------------------------------------------------
-- 5. Résolution des preuves (majorité de contestations → points annulés)
-- -----------------------------------------------------------------------------
-- Règle : les votants éligibles sont les membres actifs autres que l'auteur.
--   * contestations > éligibles / 2        → 'rejected' immédiatement
--   * approbations  >= éligibles / 2 (et pas de majorité de contestation possible) → 'validated'
--   * à l'échéance (24h) : rejected si contestations > approbations ET contestations >= 1,
--     sinon validated (le silence vaut validation).
--   * Coloc d'une seule personne : validation immédiate.
create or replace function public.resolve_proof(p_proof uuid, p_force boolean default false)
returns proof_status
language plpgsql security definer set search_path = public
as $$
declare
  p public.proofs;
  eligible int;
  approvals int;
  contests int;
  outcome proof_status;
begin
  select * into p from proofs where id = p_proof for update;
  if p.id is null or p.status <> 'pending' then return p.status; end if;

  select count(*) into eligible from profiles
   where household_id = p.household_id and id <> p.author_id and (left_at is null or left_at >= current_date);
  select count(*) filter (where vote = 'approve'), count(*) filter (where vote = 'contest')
    into approvals, contests from proof_votes where proof_id = p_proof;

  if eligible = 0 then
    outcome := 'validated';
  elsif contests * 2 > eligible then
    outcome := 'rejected';
  elsif (eligible - approvals) * 2 <= eligible then
    -- une majorité de contestation n'est plus atteignable
    outcome := 'validated';
  elsif p_force or now() >= p.review_deadline then
    outcome := case when contests > approvals and contests >= 1 then 'rejected' else 'validated' end;
  else
    return 'pending';
  end if;

  update proofs set status = outcome, resolved_at = now() where id = p_proof;

  if outcome = 'rejected' then
    -- La tâche redevient "non faite" : aucun point. Si la date est passée → missed.
    update task_assignments
       set status = case when due_date < current_date then 'missed'::assignment_status else 'pending'::assignment_status end,
           completed_at = null, completed_by = null
     where id = p.assignment_id;
    insert into notifications (household_id, profile_id, kind, payload)
    values (p.household_id, p.author_id, 'proof_rejected', jsonb_build_object('proof_id', p.id, 'assignment_id', p.assignment_id));
  end if;
  return outcome;
end $$;

-- Re-évalue la preuve à chaque vote
create or replace function public.on_proof_vote()
returns trigger language plpgsql security definer set search_path = public
as $$
begin
  if new.vote = 'contest' then
    insert into notifications (household_id, profile_id, kind, payload)
    select p.household_id, p.author_id, 'proof_contested',
           jsonb_build_object('proof_id', p.id, 'by', new.voter_id, 'comment', new.comment, 'has_photo', new.photo_path is not null)
      from proofs p where p.id = new.proof_id;
    -- Message dans la discussion
    insert into messages (household_id, author_id, body, ref_kind, ref_id)
    select p.household_id, null,
           coalesce(pr.display_name, 'Quelqu''un') || ' conteste « ' || coalesce(a.title, 'une tâche') || ' »'
             || case when new.photo_path is not null then ' avec une contre-photo' else '' end,
           'proof', p.id
      from proofs p
      left join profiles pr on pr.id = new.voter_id
      left join task_assignments a on a.id = p.assignment_id
     where p.id = new.proof_id;
  end if;
  perform resolve_proof(new.proof_id);
  return new;
end $$;

drop trigger if exists proof_votes_resolve on public.proof_votes;
create trigger proof_votes_resolve after insert or update on public.proof_votes
  for each row execute function public.on_proof_vote();

-- À appeler périodiquement (pg_cron, Edge Function planifiée…)
create or replace function public.resolve_expired_proofs()
returns integer language plpgsql security definer set search_path = public
as $$
declare r record; n int := 0;
begin
  for r in select id from proofs where status = 'pending' and review_deadline <= now() loop
    perform resolve_proof(r.id, true); n := n + 1;
  end loop;
  return n;
end $$;

-- Marque "missed" les tâches en retard au-delà de la tolérance, avec pénalité.
create or replace function public.mark_overdue_assignments()
returns integer language plpgsql security definer set search_path = public
as $$
declare n int;
begin
  with overdue as (
    select a.id, a.household_id, a.assignee_id, a.points, h.missed_penalty_rate
      from task_assignments a
      join households h on h.id = a.household_id
      left join tasks t on t.id = a.task_id
     where a.status = 'pending'
       and a.assignee_id is not null
       and a.due_date + coalesce(t.grace_days, 0) < (now() at time zone h.timezone)::date
  ), upd as (
    update task_assignments a
       set status = 'missed', penalty_points = round(o.points * o.missed_penalty_rate)
      from overdue o where a.id = o.id
    returning a.id, a.household_id, a.assignee_id
  )
  insert into notifications (household_id, profile_id, kind, payload)
  select household_id, assignee_id, 'task_missed', jsonb_build_object('assignment_id', id) from upd;
  get diagnostics n = row_count;
  return n;
end $$;

-- Planification (si l'extension pg_cron est activée : Database > Extensions > pg_cron)
-- select cron.schedule('resolve-proofs', '*/15 * * * *', $$select public.resolve_expired_proofs()$$);
-- select cron.schedule('mark-overdue',   '5 * * * *',    $$select public.mark_overdue_assignments()$$);

-- -----------------------------------------------------------------------------
-- 6. Vue : statistiques d'équité (points validés / jours de présence)
-- -----------------------------------------------------------------------------
create or replace view public.member_equity
with (security_invoker = true)
as
with members as (
  select p.id, p.household_id, p.display_name, p.joined_at,
         least(coalesce(p.left_at, current_date), current_date) as until_date
    from profiles p where p.household_id is not null and p.joined_at is not null
),
absent_days as (
  -- Jours d'absence distincts (gère les absences qui se chevauchent)
  select m.id, count(distinct d)::int as n
    from members m
    join absences a on a.profile_id = m.id
    cross join lateral generate_series(greatest(a.start_date, m.joined_at), least(a.end_date, m.until_date), interval '1 day') d
   group by m.id
),
pts as (
  -- Seuls les points gagnés dans CETTE coloc et depuis la dernière arrivée comptent
  select m.id,
         sum(case when a.status = 'done' and pr.status = 'validated' then a.points else 0 end)::int as validated_points,
         sum(case when a.status = 'done' and pr.status = 'pending' then a.points else 0 end)::int as pending_points,
         sum(case when a.status = 'missed' then a.penalty_points else 0 end)::int as penalty_points,
         max(a.completed_at) filter (where a.status = 'done') as last_completed_at
    from members m
    join task_assignments a
      on a.household_id = m.household_id
     and coalesce(a.completed_by, a.assignee_id) = m.id
     and coalesce(a.completed_at::date, a.due_date) >= m.joined_at
    left join proofs pr on pr.assignment_id = a.id
   group by m.id
)
select m.id as profile_id, m.household_id, m.display_name,
       greatest(0, (m.until_date - m.joined_at + 1) - coalesce(ad.n, 0)) as presence_days,
       coalesce(pts.validated_points, 0) as validated_points,
       coalesce(pts.pending_points, 0)   as pending_points,
       coalesce(pts.penalty_points, 0)   as penalty_points,
       pts.last_completed_at
  from members m
  left join absent_days ad on ad.id = m.id
  left join pts on pts.id = m.id;

-- -----------------------------------------------------------------------------
-- 7. Row Level Security
-- -----------------------------------------------------------------------------
alter table public.households       enable row level security;
alter table public.profiles         enable row level security;
alter table public.absences         enable row level security;
alter table public.tasks            enable row level security;
alter table public.task_assignments enable row level security;
alter table public.proofs           enable row level security;
alter table public.proof_votes      enable row level security;
alter table public.notifications    enable row level security;

-- households : lecture/maj par les membres. Création/adhésion via RPC uniquement.
drop policy if exists households_select on public.households;
create policy households_select on public.households for select
  using (public.is_household_member(id));
drop policy if exists households_update on public.households;
create policy households_update on public.households for update
  using (public.is_household_member(id)) with check (public.is_household_member(id));

-- profiles : je vois mon profil + ceux de ma coloc ; je ne modifie que le mien,
-- et je ne peux pas changer moi-même household_id / joined_at (→ RPC).
drop policy if exists profiles_select on public.profiles;
create policy profiles_select on public.profiles for select
  using (id = auth.uid() or household_id = public.my_household_id());
drop policy if exists profiles_update_self on public.profiles;
create policy profiles_update_self on public.profiles for update
  using (id = auth.uid())
  with check (id = auth.uid()); -- household_id / joined_at / left_at : protégés par le trigger ci-dessous

create or replace function public.protect_profile_columns()
returns trigger language plpgsql as $$
begin
  -- Les RPC SECURITY DEFINER tournent avec le rôle propriétaire : on n'applique la
  -- protection qu'aux appels directs des clients (rôle 'authenticated').
  if current_user = 'authenticated' then
    new.joined_at := old.joined_at;
    new.left_at := old.left_at;
    new.household_id := old.household_id;
  end if;
  return new;
end $$;
drop trigger if exists profiles_protect on public.profiles;
create trigger profiles_protect before update on public.profiles
  for each row execute function public.protect_profile_columns();

-- absences : tout le monde voit celles de la coloc ; chacun gère les siennes.
drop policy if exists absences_select on public.absences;
create policy absences_select on public.absences for select
  using (public.is_household_member(household_id));
drop policy if exists absences_insert on public.absences;
create policy absences_insert on public.absences for insert
  with check (profile_id = auth.uid() and household_id = public.my_household_id());
drop policy if exists absences_update on public.absences;
create policy absences_update on public.absences for update
  using (profile_id = auth.uid()) with check (profile_id = auth.uid() and household_id = public.my_household_id());
drop policy if exists absences_delete on public.absences;
create policy absences_delete on public.absences for delete
  using (profile_id = auth.uid());

-- tasks : gestion collective par les membres
drop policy if exists tasks_all on public.tasks;
create policy tasks_all on public.tasks for all
  using (public.is_household_member(household_id))
  with check (public.is_household_member(household_id));

-- task_assignments : lecture par les membres ; écriture par les membres
-- (l'algorithme tourne côté client/serveur avec la session de l'utilisateur).
drop policy if exists assignments_select on public.task_assignments;
create policy assignments_select on public.task_assignments for select
  using (public.is_household_member(household_id));
drop policy if exists assignments_insert on public.task_assignments;
create policy assignments_insert on public.task_assignments for insert
  with check (public.is_household_member(household_id)
              and (assignee_id is null or exists (select 1 from profiles where id = assignee_id and household_id = task_assignments.household_id)));
drop policy if exists assignments_update on public.task_assignments;
create policy assignments_update on public.task_assignments for update
  using (public.is_household_member(household_id))
  with check (public.is_household_member(household_id)
              and (completed_by is null or completed_by = auth.uid()
                   or exists (select 1 from proofs where assignment_id = task_assignments.id)));

-- proofs : lecture par les membres ; insertion uniquement par l'auteur pour SA coloc.
-- Pas d'update/delete côté client : le statut est géré par resolve_proof().
drop policy if exists proofs_select on public.proofs;
create policy proofs_select on public.proofs for select
  using (public.is_household_member(household_id));
drop policy if exists proofs_insert on public.proofs;
create policy proofs_insert on public.proofs for insert
  with check (author_id = auth.uid()
              and household_id = public.my_household_id()
              and status = 'pending'
              and photo_path like household_id::text || '/%');

-- proof_votes : un vote par membre, jamais sur sa propre preuve, seulement < 24h.
drop policy if exists votes_select on public.proof_votes;
create policy votes_select on public.proof_votes for select
  using (exists (select 1 from proofs p where p.id = proof_id and public.is_household_member(p.household_id)));
drop policy if exists votes_insert on public.proof_votes;
create policy votes_insert on public.proof_votes for insert
  with check (voter_id = auth.uid() and exists (
    select 1 from proofs p
     where p.id = proof_id and p.author_id <> auth.uid() and p.status = 'pending'
       and now() < p.review_deadline and public.is_household_member(p.household_id)
       -- la contre-photo doit être rangée dans le dossier de la coloc
       -- (colonne qualifiée : proofs a aussi une colonne photo_path)
       and (proof_votes.photo_path is null or proof_votes.photo_path like p.household_id::text || '/%')));
drop policy if exists votes_update on public.proof_votes;
create policy votes_update on public.proof_votes for update
  using (voter_id = auth.uid())
  with check (voter_id = auth.uid() and exists (
    select 1 from proofs p where p.id = proof_id and p.status = 'pending' and now() < p.review_deadline
       and (proof_votes.photo_path is null or proof_votes.photo_path like p.household_id::text || '/%')));

-- notifications : chacun lit/marque les siennes ; les membres peuvent notifier la coloc.
drop policy if exists notif_select on public.notifications;
create policy notif_select on public.notifications for select using (profile_id = auth.uid());
drop policy if exists notif_update on public.notifications;
create policy notif_update on public.notifications for update using (profile_id = auth.uid());
drop policy if exists notif_insert on public.notifications;
create policy notif_insert on public.notifications for insert
  with check (public.is_household_member(household_id)
              and exists (select 1 from profiles where id = profile_id and household_id = notifications.household_id));

-- -----------------------------------------------------------------------------
-- 8. Storage : bucket privé 'proofs' (chemin = <household_id>/<fichier>.jpg)
-- -----------------------------------------------------------------------------
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('proofs', 'proofs', false, 5242880, array['image/jpeg', 'image/webp'])
on conflict (id) do nothing;

drop policy if exists proofs_storage_read on storage.objects;
create policy proofs_storage_read on storage.objects for select
  using (bucket_id = 'proofs' and public.is_household_member(((storage.foldername(name))[1])::uuid));

drop policy if exists proofs_storage_insert on storage.objects;
-- Seul le dossier compte (la colonne `owner` est dépréciée par Supabase Storage)
create policy proofs_storage_insert on storage.objects for insert
  to authenticated
  with check (bucket_id = 'proofs'
              and (storage.foldername(name))[1] = public.my_household_id()::text);

-- -----------------------------------------------------------------------------
-- 8b. Vie de coloc : fêtes et discussion
-- -----------------------------------------------------------------------------
do $$ begin
  create type rsvp_kind as enum ('yes', 'maybe', 'no');
exception when duplicate_object then null; end $$;

create table if not exists public.events (
  id            uuid primary key default gen_random_uuid(),
  household_id  uuid not null references public.households(id) on delete cascade,
  host_id       uuid not null references public.profiles(id) on delete cascade,
  title         text not null check (char_length(title) between 1 and 60),
  event_date    date not null,
  event_time    time not null default '20:00',
  place         text check (char_length(place) <= 60),
  description   text check (char_length(description) <= 300),
  tone          text not null default 'ember' check (tone in ('ember', 'night', 'olive')),
  -- Tâche de rangement du lendemain (répartie par l'algorithme d'équité)
  cleanup_task_id uuid references public.tasks(id) on delete set null,
  created_at    timestamptz not null default now()
);

create table if not exists public.event_rsvps (
  event_id    uuid not null references public.events(id) on delete cascade,
  profile_id  uuid not null references public.profiles(id) on delete cascade,
  answer      rsvp_kind not null,
  updated_at  timestamptz not null default now(),
  primary key (event_id, profile_id)
);

-- « Qui apporte quoi »
create table if not exists public.event_items (
  id          uuid primary key default gen_random_uuid(),
  event_id    uuid not null references public.events(id) on delete cascade,
  label       text not null check (char_length(label) between 1 and 60),
  claimed_by  uuid references public.profiles(id) on delete set null,
  created_at  timestamptz not null default now()
);

-- Discussion de groupe (author_id null = message système de l'app)
create table if not exists public.messages (
  id            uuid primary key default gen_random_uuid(),
  household_id  uuid not null references public.households(id) on delete cascade,
  author_id     uuid references public.profiles(id) on delete set null,
  body          text not null check (char_length(body) between 1 and 1000),
  ref_kind      text check (ref_kind in ('event', 'proof')),
  ref_id        uuid,
  created_at    timestamptz not null default now()
);

create table if not exists public.message_reactions (
  message_id  uuid not null references public.messages(id) on delete cascade,
  profile_id  uuid not null references public.profiles(id) on delete cascade,
  emoji       text not null check (char_length(emoji) <= 8),
  created_at  timestamptz not null default now(),
  primary key (message_id, profile_id, emoji)
);

create index if not exists events_household_date_idx   on public.events(household_id, event_date);
create index if not exists event_items_event_idx        on public.event_items(event_id);
create index if not exists messages_household_created_idx on public.messages(household_id, created_at desc);

alter table public.events            enable row level security;
alter table public.event_rsvps       enable row level security;
alter table public.event_items       enable row level security;
alter table public.messages          enable row level security;
alter table public.message_reactions enable row level security;

-- events : lecture par les membres ; création par un membre pour sa coloc ; modif/suppression par l'hôte
drop policy if exists events_select on public.events;
create policy events_select on public.events for select using (public.is_household_member(household_id));
drop policy if exists events_insert on public.events;
create policy events_insert on public.events for insert
  with check (host_id = auth.uid() and household_id = public.my_household_id());
drop policy if exists events_update on public.events;
create policy events_update on public.events for update
  using (host_id = auth.uid()) with check (host_id = auth.uid() and household_id = public.my_household_id());
drop policy if exists events_delete on public.events;
create policy events_delete on public.events for delete using (host_id = auth.uid());

-- event_rsvps : chacun ne répond que pour soi
drop policy if exists rsvps_select on public.event_rsvps;
create policy rsvps_select on public.event_rsvps for select
  using (exists (select 1 from events e where e.id = event_id and public.is_household_member(e.household_id)));
drop policy if exists rsvps_write on public.event_rsvps;
create policy rsvps_write on public.event_rsvps for all
  using (profile_id = auth.uid())
  with check (profile_id = auth.uid() and exists (select 1 from events e where e.id = event_id and public.is_household_member(e.household_id)));

-- event_items : tout membre ajoute ; on ne peut prendre qu'un item libre (ou se désister du sien)
drop policy if exists items_select on public.event_items;
create policy items_select on public.event_items for select
  using (exists (select 1 from events e where e.id = event_id and public.is_household_member(e.household_id)));
drop policy if exists items_insert on public.event_items;
create policy items_insert on public.event_items for insert
  with check (exists (select 1 from events e where e.id = event_id and public.is_household_member(e.household_id))
              and (claimed_by is null or claimed_by = auth.uid()));
drop policy if exists items_update on public.event_items;
create policy items_update on public.event_items for update
  using ((claimed_by is null or claimed_by = auth.uid())
         and exists (select 1 from events e where e.id = event_id and public.is_household_member(e.household_id)))
  with check (claimed_by is null or claimed_by = auth.uid());
drop policy if exists items_delete on public.event_items;
create policy items_delete on public.event_items for delete
  using (exists (select 1 from events e where e.id = event_id and e.host_id = auth.uid()));

-- messages : lecture par les membres ; chacun écrit en son nom (les messages système passent par des triggers)
drop policy if exists messages_select on public.messages;
create policy messages_select on public.messages for select using (public.is_household_member(household_id));
drop policy if exists messages_insert on public.messages;
create policy messages_insert on public.messages for insert
  with check (author_id = auth.uid() and household_id = public.my_household_id());
drop policy if exists messages_delete on public.messages;
create policy messages_delete on public.messages for delete using (author_id = auth.uid());

drop policy if exists reactions_select on public.message_reactions;
create policy reactions_select on public.message_reactions for select
  using (exists (select 1 from messages m where m.id = message_id and public.is_household_member(m.household_id)));
drop policy if exists reactions_write on public.message_reactions;
create policy reactions_write on public.message_reactions for all
  using (profile_id = auth.uid())
  with check (profile_id = auth.uid() and exists (select 1 from messages m where m.id = message_id and public.is_household_member(m.household_id)));

-- Messages système automatiques (preuve envoyée, absence déclarée, fête créée)
create or replace function public.post_system_message()
returns trigger language plpgsql security definer set search_path = public
as $$
declare who text; msg text; rk text; rid uuid; hid uuid;
begin
  if tg_table_name = 'proofs' then
    select display_name into who from profiles where id = new.author_id;
    select '« ' || title || ' »' into msg from task_assignments where id = new.assignment_id;
    msg := who || ' a validé ' || coalesce(msg, 'une tâche') || ' avec une photo';
    rk := 'proof'; rid := new.id; hid := new.household_id;
  elsif tg_table_name = 'absences' then
    select display_name into who from profiles where id = new.profile_id;
    msg := who || ' sera absent·e du ' || to_char(new.start_date, 'DD/MM') || ' au ' || to_char(new.end_date, 'DD/MM');
    hid := new.household_id;
  elsif tg_table_name = 'events' then
    select display_name into who from profiles where id = new.host_id;
    msg := who || ' a créé l''événement « ' || new.title || ' »';
    rk := 'event'; rid := new.id; hid := new.household_id;
  end if;
  insert into messages (household_id, author_id, body, ref_kind, ref_id) values (hid, null, msg, rk, rid);
  return new;
end $$;

drop trigger if exists proofs_system_message on public.proofs;
create trigger proofs_system_message after insert on public.proofs for each row execute function public.post_system_message();
drop trigger if exists absences_system_message on public.absences;
create trigger absences_system_message after insert on public.absences for each row execute function public.post_system_message();
drop trigger if exists events_system_message on public.events;
create trigger events_system_message after insert on public.events for each row execute function public.post_system_message();

-- Temps réel pour la discussion (Database > Replication, ou :)
-- alter publication supabase_realtime add table public.messages, public.message_reactions;

-- -----------------------------------------------------------------------------
-- 9. Grants des RPC
-- -----------------------------------------------------------------------------
revoke all on function public.resolve_expired_proofs()   from anon, authenticated;
revoke all on function public.mark_overdue_assignments() from anon, authenticated;
grant execute on function public.create_household(text, text) to authenticated;
grant execute on function public.join_household(text)         to authenticated;
grant execute on function public.rotate_invite(uuid)          to authenticated;
grant execute on function public.leave_household()            to authenticated;
revoke all on function public.pick_assignee(uuid, date, uuid[])                   from public, anon, authenticated;
revoke all on function public.reassign_open_assignments(uuid, date, uuid[], text) from public, anon, authenticated;
-- resolve_proof n'est appelé que par les triggers / refresh_household (sinon p_force permettrait
-- de rejeter une preuve avant la fin des 24 h avec une seule contestation)
revoke all on function public.resolve_proof(uuid, boolean) from public, anon, authenticated;


-- =============================================================================
-- 10. Rafraîchissement, planning et absences côté base
--     (l'app fonctionne même sans pg_cron : chaque ouverture appelle refresh_household)
-- =============================================================================

-- Planifie les occurrences manquantes des tâches de la coloc sur [p_from, p_to],
-- avec l'algorithme d'équité (pick_assignee). Idempotent : l'index unique
-- (task_id, due_date) empêche les doublons, même si deux colocs ouvrent l'app en même temps.
create or replace function public.plan_household(p_household uuid, p_from date, p_to date)
returns integer
language plpgsql volatile security definer set search_path = public
as $$
declare
  r record;
  v uuid;
  n int := 0;
begin
  for r in
    select t.id, t.title, t.points, d::date as day
      from tasks t
      cross join generate_series(p_from, p_to, interval '1 day') d
     where t.household_id = p_household and t.active
       and ((cardinality(t.weekdays) > 0 and extract(dow from d)::smallint = any(t.weekdays))
            or t.one_off_date = d::date)
       and not exists (select 1 from task_assignments a
                        where a.task_id = t.id and a.due_date = d::date and a.status <> 'cancelled')
     order by d, t.points desc, t.id
  loop
    v := pick_assignee(p_household, r.day);
    insert into task_assignments (household_id, task_id, title, assignee_id, due_date, points, status, assigned_reason)
    values (p_household, r.id, r.title, v, r.day, r.points,
            case when v is null then 'skipped'::assignment_status else 'pending'::assignment_status end,
            case when v is null then 'no_one_present' else 'lowest_score' end)
    on conflict (task_id, due_date) where task_id is not null and status <> 'cancelled' do nothing;
    if found then n := n + 1; end if;
  end loop;
  return n;
end $$;

-- Appelée à l'ouverture de l'app : votes expirés, tâches en retard, planning 14 jours.
create or replace function public.refresh_household()
returns void
language plpgsql security definer set search_path = public
as $$
declare
  hid uuid := my_household_id();
  r record;
begin
  if hid is null then raise exception 'not_in_household'; end if;
  -- Un seul rafraîchissement à la fois par coloc
  perform pg_advisory_xact_lock(hashtext('refresh:' || hid::text));

  for r in select id from proofs where household_id = hid and status = 'pending' and review_deadline <= now() loop
    perform resolve_proof(r.id, true);
  end loop;

  with overdue as (
    select a.id, a.assignee_id, a.points, h.missed_penalty_rate
      from task_assignments a
      join households h on h.id = a.household_id
      left join tasks t on t.id = a.task_id
     where a.household_id = hid and a.status = 'pending' and a.assignee_id is not null
       and a.due_date + coalesce(t.grace_days, 0) < (now() at time zone h.timezone)::date
  ), upd as (
    update task_assignments a
       set status = 'missed', penalty_points = round(o.points * o.missed_penalty_rate)
      from overdue o where a.id = o.id
    returning a.id, a.assignee_id
  )
  insert into notifications (household_id, profile_id, kind, payload)
  select hid, assignee_id, 'task_missed', jsonb_build_object('assignment_id', id) from upd;

  perform plan_household(hid, current_date, current_date + 14);
end $$;

-- Déclarer une absence : ses tâches sur la période passent aux colocs présents.
create or replace function public.declare_absence(p_start date, p_end date, p_reason absence_reason default 'autre')
returns jsonb
language plpgsql security definer set search_path = public
as $$
declare
  hid uuid := my_household_id();
  me uuid := auth.uid();
begin
  if hid is null then raise exception 'not_in_household'; end if;
  if p_end < p_start then raise exception 'absence_invalid_range'; end if;
  if p_start < current_date then raise exception 'absence_in_past'; end if;
  if exists (select 1 from absences where profile_id = me and start_date <= p_end and end_date >= p_start) then
    raise exception 'absence_overlap';
  end if;

  insert into absences (household_id, profile_id, start_date, end_date, reason)
  values (hid, me, p_start, p_end, p_reason);

  update task_assignments
     set previous_assignee_id = assignee_id, assignee_id = null
   where household_id = hid and assignee_id = me and status = 'pending' and due_date between p_start and p_end;

  return reassign_open_assignments(hid, p_start, '{}', 'absence_reassign');
end $$;

-- Annuler une absence : les tâches restées sans personne sont réattribuées.
create or replace function public.cancel_absence(p_id uuid)
returns jsonb
language plpgsql security definer set search_path = public
as $$
declare
  hid uuid := my_household_id();
  a absences;
begin
  delete from absences where id = p_id and profile_id = auth.uid() returning * into a;
  if a.id is null then raise exception 'forbidden'; end if;
  return reassign_open_assignments(hid, greatest(a.start_date, current_date), '{}', 'absence_cancelled');
end $$;

grant execute on function public.refresh_household()                       to authenticated;
grant execute on function public.declare_absence(date, date, absence_reason) to authenticated;
grant execute on function public.cancel_absence(uuid)                      to authenticated;
revoke all on function public.plan_household(uuid, date, date)             from public, anon, authenticated;

-- =============================================================================
-- 11. Notifications push (Web Push)
-- =============================================================================
create table if not exists public.push_subscriptions (
  id          uuid primary key default gen_random_uuid(),
  profile_id  uuid not null references public.profiles(id) on delete cascade,
  endpoint    text not null unique,
  p256dh      text not null,
  auth        text not null,
  created_at  timestamptz not null default now()
);
create index if not exists push_subscriptions_profile_idx on public.push_subscriptions(profile_id);
alter table public.push_subscriptions enable row level security;
drop policy if exists push_own on public.push_subscriptions;
create policy push_own on public.push_subscriptions for all
  using (profile_id = auth.uid()) with check (profile_id = auth.uid());
grant select, insert, update, delete on public.push_subscriptions to authenticated;

-- =============================================================================
-- 12. Temps réel (Supabase Realtime) : l'app se met à jour sans recharger
-- =============================================================================
do $$
declare t text;
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    foreach t in array array['messages', 'message_reactions', 'events', 'event_rsvps', 'event_items',
                             'task_assignments', 'proofs', 'proof_votes', 'absences', 'notifications', 'profiles']
    loop
      if not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = t) then
        execute format('alter publication supabase_realtime add table public.%I', t);
      end if;
    end loop;
  end if;
end $$;
