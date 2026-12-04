# Utilisation de l'IA

## Outil
- Claude (Anthropic), en conversation.

## Demandes principales
- Proposer une structure de projet simple : Node.js + Express + SQLite + une page HTML sans framework.
- Écrire une première version des routes, de la formule du lot garanti et des tests.


## Ce que j'ai gardé
- Le tirage dans une seule transaction (pas de double gain si deux joueurs jouent en même temps).
- Les contraintes dans la base (UNIQUE, CHECK) en plus des vérifications dans le code.
- L'injection de `random` et `now` dans l'application pour pouvoir tester le hasard et l'heure.



## Erreurs de l'outil
- Le script de test `node --test test/` ne fonctionnait pas ; remplacé par `node --test test/*.test.js`.
- L'outil avait choisi `better-sqlite3`, qui ne compilait pas sous Node 26 sur mon Mac. Je suis passé au SQLite intégré à Node (`node:sqlite`), ce qui supprime une dépendance native.
