// Tests des fonctions pures, surtout la formule du lot garanti.
const { test } = require('node:test');
const assert = require('node:assert');
const request = require('supertest');
const { probabiliteGarantie, choisirLot, normaliserTelephone, jourDe } = require('../src/tirage');
const { ouvrirBase } = require('../src/db');
const { creerApp } = require('../src/app');

const a = (h, m = 0) => new Date(2026, 11, 3, h, m);

test('lot garanti : petite probabilité le matin', () => {
  const p = probabiliteGarantie({ base: 0.001, restant: 1, joueursAuj: 0, now: a(8) });
  assert.ok(p < 0.05, `p = ${p}`);
});

test('lot garanti : la probabilité monte quand minuit approche', () => {
  const matin = probabiliteGarantie({ base: 0.001, restant: 1, joueursAuj: 50, now: a(10) });
  const soir = probabiliteGarantie({ base: 0.001, restant: 1, joueursAuj: 50, now: a(22) });
  assert.ok(soir > matin);
});

test('lot garanti : probabilité 1 juste avant minuit', () => {
  assert.strictEqual(probabiliteGarantie({ base: 0.001, restant: 1, joueursAuj: 50, now: a(23, 59) }), 1);
});

test('lot garanti : 0 quand le quota du jour est atteint', () => {
  assert.strictEqual(probabiliteGarantie({ base: 0.5, restant: 0, joueursAuj: 50, now: a(23, 59) }), 0);
});

test('choisirLot empile les probabilités', () => {
  const lots = [{ id: 1, p: 0.2 }, { id: 2, p: 0.3 }];
  assert.strictEqual(choisirLot(lots, 0.1), 1);
  assert.strictEqual(choisirLot(lots, 0.4), 2);
  assert.strictEqual(choisirLot(lots, 0.6), null);
});

test('normaliserTelephone', () => {
  assert.strictEqual(normaliserTelephone('07 01-02.03.04'), '0701020304');
  assert.strictEqual(normaliserTelephone('abc'), null);
});

test('simulation : le lot garanti part chaque jour, jamais plus que le quota', async () => {
  // 30 jours, 40 joueurs par jour répartis de 8h à 23h50, hasard réel.
  const db = ouvrirBase(':memory:');
  const etat = { date: a(8) };
  const app = creerApp({ db, adminKey: 'k', now: () => etat.date });
  const { body } = await request(app).post('/api/campaigns').set('X-Api-Key', 'k').send({
    name: 'Sim', prizes: [{ name: 'TV', stock: 100, probability: 0.001, guaranteed: true, daily_quantity: 1 }],
  });

  for (let jour = 0; jour < 30; jour++) {
    for (let i = 0; i < 40; i++) {
      const minutes = 8 * 60 + Math.floor((i / 40) * (15 * 60 + 50));
      etat.date = new Date(2026, 11, 3 + jour, 0, minutes);
      await request(app).post(`/api/campaigns/${body.id}/participate`)
        .set('Idempotency-Key', `${jour}-${i}`).send({ name: 'X', phone: `07000${String(i).padStart(5, '0')}` });
    }
    const n = db.prepare("SELECT COUNT(*) AS n FROM participations WHERE prize_id IS NOT NULL AND day = ?")
      .get(jourDe(etat.date)).n;
    assert.strictEqual(n, 1, `jour ${jour} : ${n} lot(s)`);
  }
});
