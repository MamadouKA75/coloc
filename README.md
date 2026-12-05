# Coloc — tâches & poubelles équitables (PWA)

PWA mobile-first : répartition **équitable** des tâches ménagères et des poubelles,
preuve photo horodatée anti-triche, gestion intelligente des absences.

**Stack :** Next.js 15 (App Router) · TypeScript · Tailwind v4 · composants shadcn/ui · Lucide · Framer Motion · Supabase.

## Démarrer (mode démo, aucune config)

```bash
npm install
npm run dev
```

Ouvre http://localhost:3000. Sans Supabase, l'app tourne avec **4 mois d'historique fictif**
généré par le vrai moteur d'équité (stockage local du navigateur).
Touche ton avatar en haut à gauche pour « voir l'app en tant que » un autre coloc (pratique pour tester les votes).

Tests du moteur :

```bash
npm test
```

## Brancher Supabase

1. Crée un projet sur https://supabase.com.
2. **SQL Editor** → colle et exécute [`supabase/schema.sql`](supabase/schema.sql) (tables, index, RLS, RPC, bucket Storage).
3. Copie `.env.example` en `.env.local` et renseigne l'URL et la clé `anon` (Project Settings → API).
4. **Authentication → URL Configuration** : ajoute `http://localhost:3000/**` (et ton domaine de prod) aux Redirect URLs.
5. (Optionnel) **Authentication → Providers → Google** pour la connexion Google.
6. (Facultatif) Active `pg_cron` et décommente les 2 lignes `cron.schedule` de `schema.sql`.
   Sans cron, l'app appelle `refresh_household()` à chaque ouverture : votes expirés, tâches en retard
   et planning des 14 prochains jours sont mis à jour à ce moment-là.

### Mode live

Dès que `.env.local` contient l'URL et la clé, **tout l'écran principal passe sur Supabase** :
tâches, preuves, absences, fêtes, discussion, notifications.
- **Temps réel** : `schema.sql` ajoute les tables à la publication `supabase_realtime`, donc les écrans se mettent à jour sans recharger.
- **Côté base, avec le même algorithme que l'app** : planning (`plan_household`), absences (`declare_absence`, `cancel_absence`) et départ (`leave_household`).
- **Hors ligne** : chaque action est d'abord enregistrée sur le téléphone (IndexedDB, photos comprises),
  puis envoyée dans l'ordre au retour du réseau. L'en-tête affiche « N actions en attente d'envoi » et les messages en attente montrent « envoi… ».
  Quitter la coloc demande le réseau.

### Installer l'app sur le téléphone

Une carte **« Installe l'app sur ton téléphone »** s'affiche sur l'accueil, uniquement dans le navigateur, jamais une fois l'app installée :
- **Android / Chrome** : le bouton ouvre la vraie boîte d'installation.
- **iPhone / iPad** : les 2 étapes dans Safari (Partager → Sur l'écran d'accueil). Depuis un autre navigateur, l'app indique de passer par Safari.
- **« Plus tard »** masque la carte pendant 14 jours.

Sur Android, la boîte d'installation n'apparaît qu'en production, en HTTPS, quand le service worker est actif.

### Notifications push

1. `npx web-push generate-vapid-keys`, puis renseigne les clés VAPID, `SUPABASE_SERVICE_ROLE_KEY` et `PUSH_WEBHOOK_SECRET` dans `.env.local`
   (et chez ton hébergeur). La clé service reste côté serveur.
2. Supabase → **Database → Webhooks** : crée 3 webhooks, un par table (`notifications`, `messages`, `events`) :
   - événement **INSERT** ;
   - type HTTP, `POST https://<ton-domaine>/api/push` ;
   - en-tête `x-webhook-secret: <PUSH_WEBHOOK_SECRET>`.
3. Dans l'app : cloche → « Notifications sur ce téléphone ».
   - Sur iPhone, il faut d'abord ajouter l'app à l'écran d'accueil.
   - Le push ne marche qu'en production (`npm run build && npm start`), car le service worker est désactivé en dev.

Qui reçoit quoi :
- **Notification personnelle** (tâche réattribuée ou manquée, preuve contestée ou refusée) : le coloc concerné.
- **Message de discussion** : les autres colocs. Les messages automatiques ne sonnent pas.
- **Nouvelle fête** : les invités.

Les abonnements expirés sont supprimés automatiquement.

### Sécurité

- **Content-Security-Policy stricte** (`src/middleware.ts`) :
  - un nonce par requête pour les scripts ;
  - réseau limité à l'app et au projet Supabase de `NEXT_PUBLIC_SUPABASE_URL` ;
  - aucune intégration dans une iframe.
- **En-têtes** : `nosniff`, `X-Frame-Options`, `Referrer-Policy`, `Permissions-Policy` (caméra limitée à l'app).

Parcours : `/login` (Magic Link ou Google) → `/onboarding` (créer une coloc + jours de collecte, ou entrer un code)
→ lien d'invitation `/join/<code>`.

## Structure

| Fichier | Rôle |
| --- | --- |
| `supabase/schema.sql` | Schéma complet : `households`, `profiles`, `absences`, `tasks`, `task_assignments`, `proofs`, `proof_votes`, `notifications`, RLS, RPC, Storage |
| `src/lib/equityEngine.ts` | Moteur d'équité pur (attribution, absences, retards, bonus, votes) |
| `src/lib/equityEngine.test.ts` | 28 tests des cas limites |
| `src/lib/watermark.ts` | Anti-galerie, redimensionnement, filigrane Canvas, compression |
| `src/components/ProofCamera.tsx` | Caméra arrière (`capture="environment"`) → aperçu → upload |
| `src/lib/supabase/proofs.ts` | Upload Storage + ligne `proofs` + votes |
| `src/components/dashboard/*` | Dashboard : action immédiate, jauge d'équité, planning, preuves, fêtes, discussion, absences, bonus |
| `src/lib/social.ts` | Fêtes (RSVP, « qui apporte quoi », rangement du lendemain) et messages |
| `src/lib/store.tsx` / `mockData.ts` | État de la démo (branché sur le moteur) |
| `src/app/manifest.ts`, `public/sw.js` | PWA (installation écran d'accueil, cache hors-ligne) |

## L'algorithme

`S_i = points gagnés / jours de présence depuis l'arrivée`

- On ne garde que les colocs **présents** à la date de la tâche, on prend le **S le plus bas**,
  égalité → celui qui n'a rien fait depuis le plus longtemps, puis ordre stable.
- Pour l'attribution, les tâches déjà planifiées comptent (sinon planifier une semaine donnerait tout à la même personne).
- **0 jour de présence** (nouvel arrivant le 1er jour) → score = moyenne de la coloc.
- **Tout le monde absent** → la tâche est « sautée », personne ne perd de points ; si une absence est annulée, elle est réattribuée.
- **Tâche non faite** → `missed` + pénalité (50 % des points). Le ménage est recréé et confié à un autre ; la poubelle non (collecte passée).
- **Preuve contestée** par la majorité des autres colocs → 0 point. Sans réaction en 24h → validée.
- **Bonus « J'ai pris de l'avance »** → +20 % de points.
- **Fête** → option « rangement le lendemain » : une vraie tâche de 40 pts, attribuée par le même algorithme.

## Départ et retour d'un coloc

- **Quitter la coloc** (menu des colocs → « Quitter la coloc ») : écran de bilan avant de confirmer
  (« Tu pars à 97 % : pile ta part »), avec la liste des tâches à venir et à qui elles iront.
  Moins de 7 jours de présence → « séjour trop court pour un bilan ».
- **Côté base**, `leave_household()` fait tout en une transaction : dernier jour de présence = hier,
  tâches à venir redistribuées par `pick_assignee` (le même algorithme, en SQL), notifications,
  objets « qui apporte quoi » libérés et réponses effacées sur les fêtes à venir, fêtes organisées
  transmises au coloc le plus ancien, message dans la discussion. Une fois parti, plus aucun accès aux données de la coloc.
- **Retour** (`join_household` avec le code) : nouvelle date d'arrivée, **seuls les points gagnés depuis le retour comptent**.
  Il repart de la moyenne. Dans l'app, le planning à venir est re-réparti (`replanFrom`) pour qu'il reprenne sa part dès le lendemain.

## Vie de coloc

- **Fêtes** : affiche, RSVP (j'y serai / peut-être / pas dispo), liste « qui apporte quoi » où chacun coche ce qu'il prend.
- **Discussion** : chat de groupe avec réactions ; l'app y poste automatiquement les preuves, absences et nouvelles fêtes
  (triggers SQL `post_system_message`). Pour le temps réel, active la réplication sur `messages`.

## Tester sur téléphone

La caméra nécessite HTTPS (sauf `localhost`). Le plus simple :

```bash
npx next dev --experimental-https -H 0.0.0.0
```

puis ouvre `https://<ip-de-ton-pc>:3000` sur le téléphone (même Wi-Fi), ou déploie sur Vercel.
