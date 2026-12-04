# ## Mini Tombola ##

Petite tombola digitale : un joueur saisit son nom et son numéro, le serveur fait le tirage et répond gagné ou perdu.

- **Backend** : Node.js, Express, SQLite (better-sqlite3) — dossier `backend/`
- **Frontend** : une seule page HTML + JavaScript, sans framework — dossier `frontend/`

## Lancer le projet

```bash
cd backend
npm install
ADMIN_API_KEY=une-cle-secrete npm start
# ouvrir http://localhost:3000/?campagne=1
```

Une campagne de démo (id 1) est créée au premier lancement.

Tests : `cd backend && npm test`

## API

| Méthode | Route | Accès | Rôle |
|---|---|---|---|
| POST | `/api/campaigns` | admin (`X-Api-Key`) | Crée une campagne et ses lots |
| POST | `/api/campaigns/:id/participate` | public (`Idempotency-Key`) | Joue |
| GET | `/api/participations/:id` | joueur (`X-Player-Token`) | Voir sa propre participation |
| GET | `/api/campaigns/:id/stats` | admin (`X-Api-Key`) | Participations, gains, stock par lot |

Exemple de création :

```bash
curl -X POST localhost:3000/api/campaigns -H "X-Api-Key: une-cle-secrete" -H "Content-Type: application/json" \
  -d '{"name":"Noël","prizes":[{"name":"TV","stock":10,"probability":0.001,"guaranteed":true,"daily_quantity":1},{"name":"T-shirt","stock":100,"probability":0.2}]}'
```

## Choix faits (le sujet laissait ces points ouverts)

- **Un seul tirage par participation** : on tire un nombre entre 0 et 1, et on « empile » les probabilités des lots. Ex. TV 0.1, T-shirt 0.2 : [0 ; 0.1[ = TV, [0.1 ; 0.3[ = T-shirt, le reste = perdu. La somme des probabilités doit donc être ≤ 1 (vérifié à la création).


- **Lot en rupture** : il est retiré du tirage ; sa part devient « perdu ». On ne redistribue pas sa probabilité aux autres lots (sinon le budget du client changerait sans qu'il le sache).

- **« Une fois par jour »** = jour calendaire du serveur (minuit à minuit, heure locale du serveur). Le numéro est normalisé (espaces, points, tirets retirés) pour que `07 88064451` et `0788064451` soient le même joueur.

- **Une fois par jour et par campagne** : un numéro peut jouer à deux campagnes différentes le même jour.

- **Atomicité** : le contrôle « déjà joué », le choix du lot, la baisse du stock et l'enregistrement se font dans une seule transaction SQLite. En plus, la base refuse les doublons (`UNIQUE(campaign_id, phone, day)`, `UNIQUE(idempotency_key)`) et un stock négatif (`CHECK (stock >= 0)`).
- **Testabilité** : `random` et `now` sont injectés dans l'app ; les tests fixent le hasard et l'heure.

## Extension A — relances sans doublon

- Le client envoie un en-tête `Idempotency-Key` (un UUID par partie).
- Si la clé existe déjà en base, le serveur renvoie le résultat enregistré (HTTP 200) sans nouveau tirage ni baisse de stock.
- Si la clé est réutilisée avec un autre numéro ou une autre campagne : 409.
- Le frontend relance jusqu'à 4 fois (attente 1 s, 2 s, 3 s) sur erreur réseau ou 5xx, **avec la même clé**. Si tout échoue, il garde la clé : quand le joueur reclique, il récupère son résultat au lieu de voir « déjà joué ».

## Extension B — lot garanti : la formule

Pour un lot garanti avec une quantité par jour :

```
restant          = min(quantité_par_jour − déjà_donnés_aujourd'hui, stock)
rythme           = joueurs_aujourd'hui / secondes_écoulées     (si ≥ 10 joueurs observés)
                 = estimation_joueurs_par_jour / 86400          (sinon ; 100 par défaut)
joueurs_attendus = rythme × secondes_restantes_avant_minuit

p = 0                                   si restant = 0
p = 1                                   si joueurs_attendus ≤ restant
p = max(proba_de_base, restant / joueurs_attendus)   sinon (plafonné à 1)
```

L'idée : on répartit les lots restants sur les joueurs qu'on s'attend encore à voir. Le matin, beaucoup de joueurs sont attendus, donc p est petit et le lot ne part pas au premier joueur. Le soir, il en reste peu, p monte. Dans les dernières minutes, p = 1.

Les lots garantis sont placés en premier dans le tirage, pour qu'un p = 1 soit bien appliqué.

**Si personne ne joue** : le lot ne peut pas être distribué (il faut un joueur pour gagner). Le quota du jour **n'est pas reporté** au lendemain : choix volontaire pour ne pas donner deux gros lots le jour suivant. Le lot reste en stock. Le client le voit dans les statistiques.

**Limites** : si le flux de joueurs est très irrégulier (pic le soir), la formule peut donner un peu tôt ou un peu tard. Le pire cas est le dernier joueur de la journée qui gagne à coup sûr. Un test simule 30 jours de 40 joueurs et vérifie qu'exactement 1 lot part chaque jour.

## Extension C — sécurité

**Protégé :**
- Routes admin (création, stats) : clé d'API dans `X-Api-Key`, définie par variable d'environnement (jamais dans le code). Comparaison en temps constant (`timingSafeEqual`).
- Consultation d'une participation : il faut le `playerToken` aléatoire (24 octets) reçu en jouant. Sans le bon jeton → 404, on ne révèle même pas que la participation existe. Deviner les ids (1, 2, 3…) ne sert à rien.
- Validation des entrées (nom, téléphone, probabilités, stock) ; requêtes SQL paramétrées (pas d'injection SQL) ; corps de requête limité à 10 ko.
- Le frontend affiche avec `textContent` (pas d'injection HTML/XSS).
- Rejouer une requête capturée : sans effet grâce à la clé d'idempotence.

**Laissé de côté (avec plus de temps) :**
- Pas de vérification du numéro (SMS/OTP) : quelqu'un peut jouer avec plusieurs numéros inventés.
- Pas de limitation de débit (rate limiting) par IP : un robot peut jouer beaucoup.
- Une seule clé admin partagée, pas de comptes ni de rotation de clé.
- Pas de HTTPS dans le projet (à mettre devant, via un reverse proxy).
- Le hasard utilise `Math.random` (suffisant ici ; `crypto.randomInt` serait plus sûr).

## Avec plus de temps

- OTP par SMS et rate limiting.
- Dates de début et de fin de campagne, fuseau horaire par campagne.
- Page admin pour créer les campagnes et voir les stats.
- Postgres pour plusieurs serveurs en parallèle.
