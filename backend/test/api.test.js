// Tests de l'API. 
const { test } = require('node:test');
const assert = require('node:assert');
const request = require('supertest');
const { ouvrirBase } = require('../src/db');
const { creerApp } = require('../src/app');

const CLE_ADMIN = 'secret-test';


function preparer({ hasard = 0.5, date = new Date(2026, 11, 3, 12, 0) } = {}) {
  const db = ouvrirBase(':memory:');
  const etat = { hasard, date };
  const app = creerApp({ db, adminKey: CLE_ADMIN, random: () => etat.hasard, now: () => etat.date });
  return { app, db, etat };
}

async function creerCampagne(app, prizes) {
  const rep = await request(app).post('/api/campaigns').set('X-Api-Key', CLE_ADMIN)
    .send({ name: 'Test', prizes });
  return rep.body.id;
}

function jouer(app, id, phone, cle, name = 'Awa') {
  return request(app).post(`/api/campaigns/${id}/participate`)
    .set('Idempotency-Key', cle).send({ name, phone });
}


test('un joueur gagne quand le hasard tombe dans la probabilité du lot', async () => {
  const { app } = preparer({ hasard: 0.1 });
  const id = await creerCampagne(app, [{ name: 'T-shirt', stock: 5, probability: 0.5 }]);
  const rep = await jouer(app, id, '0701020304', 'k1');
  assert.strictEqual(rep.status, 201);
  assert.strictEqual(rep.body.gagne, true);
  assert.strictEqual(rep.body.lot, 'T-shirt');
});

test('un joueur perd quand le hasard est au-dessus', async () => {
  const { app } = preparer({ hasard: 0.9 });
  const id = await creerCampagne(app, [{ name: 'T-shirt', stock: 5, probability: 0.5 }]);
  const rep = await jouer(app, id, '0701020304', 'k1');
  assert.strictEqual(rep.body.gagne, false);
});

test('un numéro ne joue qu une fois par jour, puis peut rejouer le lendemain', async () => {
  const { app, etat } = preparer();
  const id = await creerCampagne(app, [{ name: 'T-shirt', stock: 5, probability: 0.5 }]);
  assert.strictEqual((await jouer(app, id, '0701020304', 'k1')).status, 201);
  // même numéro écrit autrement : toujours refusé
  assert.strictEqual((await jouer(app, id, '07 01 02 03 04', 'k2')).status, 409);
  etat.date = new Date(2026, 11, 4, 9, 0);
  assert.strictEqual((await jouer(app, id, '0701020304', 'k3')).status, 201);
});

test('le stock ne devient jamais négatif', async () => {
  const { app } = preparer({ hasard: 0 });
  const id = await creerCampagne(app, [{ name: 'TV', stock: 1, probability: 1 }]);
  assert.strictEqual((await jouer(app, id, '0700000001', 'a')).body.gagne, true);
  assert.strictEqual((await jouer(app, id, '0700000002', 'b')).body.gagne, false);
  const stats = await request(app).get(`/api/campaigns/${id}/stats`).set('X-Api-Key', CLE_ADMIN);
  assert.strictEqual(stats.body.lots[0].stock, 0);
});

test('les stats comptent participations, gains et stock', async () => {
  const { app, etat } = preparer({ hasard: 0.1 });
  const id = await creerCampagne(app, [{ name: 'T-shirt', stock: 10, probability: 0.5 }]);
  await jouer(app, id, '0700000001', 'a');
  etat.hasard = 0.9;
  await jouer(app, id, '0700000002', 'b');
  const stats = await request(app).get(`/api/campaigns/${id}/stats`).set('X-Api-Key', CLE_ADMIN);
  assert.deepStrictEqual(
    { p: stats.body.participations, g: stats.body.gains, s: stats.body.lots[0].stock },
    { p: 2, g: 1, s: 9 },
  );
});

test('refuse une campagne dont les probabilités dépassent 1', async () => {
  const { app } = preparer();
  const rep = await request(app).post('/api/campaigns').set('X-Api-Key', CLE_ADMIN).send({
    name: 'X', prizes: [{ name: 'A', stock: 1, probability: 0.7 }, { name: 'B', stock: 1, probability: 0.5 }],
  });
  assert.strictEqual(rep.status, 400);
});

// ---------- Extension A ----------
test('même clé envoyée deux fois : même résultat, stock retiré une seule fois', async () => {
  const { app, etat } = preparer({ hasard: 0.1 });
  const id = await creerCampagne(app, [{ name: 'T-shirt', stock: 5, probability: 0.5 }]);
  const r1 = await jouer(app, id, '0701020304', 'meme-cle');
  etat.hasard = 0.99;
  const r2 = await jouer(app, id, '0701020304', 'meme-cle');
  assert.strictEqual(r2.status, 200);
  assert.deepStrictEqual(r2.body, r1.body);
  const stats = await request(app).get(`/api/campaigns/${id}/stats`).set('X-Api-Key', CLE_ADMIN);
  assert.strictEqual(stats.body.lots[0].stock, 4);
  assert.strictEqual(stats.body.participations, 1);
});

test('une clé réutilisée pour un autre numéro est refusée', async () => {
  const { app } = preparer();
  const id = await creerCampagne(app, [{ name: 'T-shirt', stock: 5, probability: 0.5 }]);
  await jouer(app, id, '0701020304', 'cle');
  assert.strictEqual((await jouer(app, id, '0799999999', 'cle')).status, 409);
});


test('routes admin refusées sans clé ou avec une mauvaise clé', async () => {
  const { app } = preparer();
  assert.strictEqual((await request(app).post('/api/campaigns').send({})).status, 401);
  assert.strictEqual((await request(app).get('/api/campaigns/1/stats').set('X-Api-Key', 'faux')).status, 401);
});

test('un joueur voit sa participation mais pas celle d un autre', async () => {
  const { app } = preparer();
  const id = await creerCampagne(app, [{ name: 'T-shirt', stock: 5, probability: 0.5 }]);
  const moi = (await jouer(app, id, '0700000001', 'a')).body;
  const autre = (await jouer(app, id, '0700000002', 'b')).body;

  const ok = await request(app).get(`/api/participations/${moi.participationId}`)
    .set('X-Player-Token', moi.playerToken);
  assert.strictEqual(ok.status, 200);

  const vol = await request(app).get(`/api/participations/${autre.participationId}`)
    .set('X-Player-Token', moi.playerToken);
  assert.strictEqual(vol.status, 404);
});
