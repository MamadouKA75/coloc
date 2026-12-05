# Audit de l'application — 5 décembre 2026

L'audit couvre les points suivants :
- les 5 écrans, parcourus sur mobile (375 × 812) ;
- la relecture du code des composants, des formulaires et de la configuration ;
- un calcul du contraste des couleurs ;
- les tests : 36/36 passent, tsc et eslint sont propres.

Légende : ✅ corrigé · ⚠️ reste à faire

## 1. Prise en main (le plus important)

| Problème | Impact | Statut |
|---|---|---|
| Aucune explication au premier lancement : on ne comprend ni l'attribution automatique, ni la preuve photo, ni les absences | Un nouveau coloc est perdu | ✅ Guide en 3 écrans à la 1re visite, rouvrable via le bouton **?** en haut |
| Barre de navigation en icônes seules (le libellé n'apparaît que sur l'onglet actif) | On doit deviner ce que fait chaque icône | ✅ Libellé visible sous chaque icône |
| Les pastilles de la barre n'indiquent pas le nombre d'éléments en attente | On ne sait pas combien de votes ou de messages attendent | ✅ Pastilles chiffrées (1, 2… 9+) |
| Absences : rien n'indique qu'il faut toucher des dates dans le calendrier | La fonctionnalité semble absente | ✅ Consigne « Touche ton 1er jour d'absence, puis le dernier », bouton Annuler, rappel « sans pénalité » |
| Inviter : le bouton affichait « Lien copié » même quand la copie échouait | Le lien n'était pas copié, sans que l'utilisateur le sache | ✅ Partage natif sur téléphone, copie sinon, message honnête en cas d'échec |

## 2. Actions destructrices

| Problème | Statut |
|---|---|
| « Réinitialiser la démo » effaçait tout en un seul toucher | ✅ Confirmation « Tout effacer / Annuler » |
| La corbeille d'une absence la supprimait sans confirmation | ✅ Confirmation en ligne « Garder / Supprimer » |
| Quitter la coloc | ✅ Déjà en deux étapes, avec un bilan |

## 3. Messages d'erreur

| Problème | Statut |
|---|---|
| Les erreurs Supabase s'affichaient brutes, en anglais (`invalid_invite`, `JWT expired`…) | ✅ `friendlyError()` les traduit en français clair (code invalide, session expirée, réseau, trop de tentatives…) |
| La photo illisible affichait le message technique du navigateur | ✅ Message simple, avec une action à faire |
| Aucun signal hors ligne | ✅ Bandeau « Hors ligne » |

## 4. Accessibilité

| Problème | Statut |
|---|---|
| Texte secondaire à 4,0:1 de contraste, alors que la norme AA demande 4,5:1 | ✅ Couleur `--muted` foncée, 4,9:1 |
| Zones tactiles trop petites : avatar 28 px, cloche 34 px, « Comment ? » 18 px de haut (minimum recommandé : 44 px) | ✅ Toutes à 44 px |
| Le focus clavier était invisible sur la plupart des boutons | ✅ Contour orange `:focus-visible` partout |
| Pas de prise en compte du réglage « réduire les animations » | ✅ Framer Motion et CSS le respectent |
| Jours du calendrier et de la semaine lus « 17 » ou « AUJ. 5 » par les lecteurs d'écran | ✅ Libellés complets : « jeudi 17 décembre : 2 tâches, dont 1 pour toi », plus l'état sélectionné |
| Les notifications toast n'étaient pas annoncées aux lecteurs d'écran | ✅ `role="status"` |

## 5. Sécurité

- ✅ Sécurité de la base (déjà en place) :
  - les règles d'accès Supabase isolent chaque coloc ;
  - le bucket photos est privé ;
  - les fonctions sensibles ne sont pas exposées ;
  - une personne qui a quitté la coloc n'a plus accès aux données.
- ✅ En-têtes HTTP ajoutés :
  - `X-Content-Type-Options` ;
  - `X-Frame-Options: DENY` (anti-clickjacking) ;
  - `Referrer-Policy` ;
  - `Permissions-Policy` (caméra limitée à l'app) ;
  - suppression de `X-Powered-By`.
- ✅ Content-Security-Policy stricte :
  - un nonce par requête pour les scripts ;
  - Supabase lu depuis `.env` ;
  - aucune intégration dans une iframe.
- ✅ Faille corrigée : `resolve_proof(id, force)` était appelable par n'importe quel membre. Une seule contestation suffisait alors à rejeter une preuve avant la fin des 24 h. L'appel direct est maintenant interdit.

## 6. Deuxième passe (5 décembre 2026)

- ✅ **Tout l'écran principal est branché sur Supabase**, pas seulement Fêtes et Discussion :
  - tâches, preuves, absences, fêtes, discussion, notifications ;
  - mise à jour en temps réel ;
  - planning, absences et départs calculés côté base.
- ✅ **Notifications push** :
  - abonnement par appareil ;
  - envoi par `/api/push` (webhook Supabase protégé par un secret) ;
  - ouverture directe du bon onglet ;
  - nettoyage des abonnements expirés.
- ✅ **File hors ligne** :
  - actions et photos gardées dans IndexedDB, puis renvoyées dans l'ordre au retour du réseau ;
  - aucun doublon en cas de renvoi ;
  - compteur « N actions en attente d'envoi » dans l'en-tête.
- ✅ **Nom de la coloc** : il tient sur 2 lignes, avec la date en dessous.
- ⚠️ La date limite de 21 h est fixe. On pourrait la rendre réglable par coloc.
- ⚠️ Le mode live n'a pas pu être testé de bout en bout faute de projet Supabase :
  - les fonctions SQL ont été testées sur PostgreSQL ;
  - la conversion des données et la file hors ligne ont des tests unitaires ;
  - le branchement a été vérifié jusqu'à la page de connexion.
