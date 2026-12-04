// db.js 
const Database = require('better-sqlite3');

function ouvrirBase(fichier = 'tombola.db') {
  const db = new Database(fichier);

  db.exec(`
    CREATE TABLE IF NOT EXISTS campaigns (
      id   INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS prizes (
      id             INTEGER PRIMARY KEY AUTOINCREMENT,
      campaign_id    INTEGER NOT NULL REFERENCES campaigns(id),
      name           TEXT    NOT NULL,
      stock          INTEGER NOT NULL CHECK (stock >= 0),       -- jamais négatif
      probability    REAL    NOT NULL CHECK (probability BETWEEN 0 AND 1),
      guaranteed     INTEGER NOT NULL DEFAULT 0,                -- 0 = non, 1 = oui (extension B)
      daily_quantity INTEGER NOT NULL DEFAULT 0                 -- combien par jour si garanti
    );

    CREATE TABLE IF NOT EXISTS participations (
      id              INTEGER PRIMARY KEY AUTOINCREMENT,
      campaign_id     INTEGER NOT NULL REFERENCES campaigns(id),
      name            TEXT    NOT NULL,
      phone           TEXT    NOT NULL,
      day             TEXT    NOT NULL,          -- '2026-12-03'
      prize_id        INTEGER REFERENCES prizes(id), -- NULL = perdu
      idempotency_key TEXT    NOT NULL UNIQUE,   -- extension A
      player_token    TEXT    NOT NULL,          -- extension C
      created_at      TEXT    NOT NULL,
      UNIQUE (campaign_id, phone, day)           -- 1 participation / jour / numéro
    );
  `);

  return db;
}

module.exports = { ouvrirBase };
