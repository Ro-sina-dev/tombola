// server.js : démarre le serveur.
const { ouvrirBase } = require('./db');
const { creerApp } = require('./app');

const PORT = process.env.PORT || 3000;
const ADMIN_API_KEY = process.env.ADMIN_API_KEY;

if (!ADMIN_API_KEY) {
  console.error('Définissez ADMIN_API_KEY avant de lancer le serveur.');
  process.exit(1);
}

const db = ouvrirBase(process.env.DB_FILE || 'tombola.db');


if (db.prepare('SELECT COUNT(*) AS n FROM campaigns').get().n === 0) {
  const { lastInsertRowid } = db.prepare("INSERT INTO campaigns (name) VALUES ('Démo')").run();
  const ins = db.prepare('INSERT INTO prizes (campaign_id, name, stock, probability, guaranteed, daily_quantity) VALUES (?, ?, ?, ?, ?, ?)');
  ins.run(lastInsertRowid, 'Téléviseur', 10, 0.001, 1, 1);
  ins.run(lastInsertRowid, 'T-shirt', 100, 0.2, 0, 0);
  ins.run(lastInsertRowid, 'Bon de 1000 FCFA', 200, 0.3, 0, 0);
}

creerApp({ db, adminKey: ADMIN_API_KEY }).listen(PORT, () => {
  console.log(`Tombola sur http://localhost:${PORT}/?campagne=1`);
});
