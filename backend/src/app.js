
const express = require('express');
const crypto = require('crypto');
const path = require('path');
const { jourDe, normaliserTelephone, probabiliteGarantie, choisirLot } = require('./tirage');

function creerApp({ db, adminKey, random = Math.random, now = () => new Date() }) {
  const app = express();
  app.use(express.json({ limit: '10kb' }));
  app.use(express.static(path.join(__dirname, '..', '..', 'frontend')));

  function exigerAdmin(req, res, next) {
    const cle = req.get('X-Api-Key') || '';
    const ok = adminKey
      && cle.length === adminKey.length
      && crypto.timingSafeEqual(Buffer.from(cle), Buffer.from(adminKey));
    if (!ok) return res.status(401).json({ erreur: 'Non autorisé' });
    next();
  }


  app.post('/api/campaigns', exigerAdmin, (req, res) => {
    const { name, prizes } = req.body || {};
    if (!name || !Array.isArray(prizes) || prizes.length === 0) {
      return res.status(400).json({ erreur: 'name et prizes sont obligatoires' });
    }
    for (const p of prizes) {
      const okStock = Number.isInteger(p.stock) && p.stock >= 0;
      const okProba = typeof p.probability === 'number' && p.probability >= 0 && p.probability <= 1;
      if (!p.name || !okStock || !okProba) {
        return res.status(400).json({ erreur: `Lot invalide : ${p.name}` });
      }
    }
    const somme = prizes.reduce((s, p) => s + p.probability, 0);
    if (somme > 1) return res.status(400).json({ erreur: 'La somme des probabilités dépasse 1' });


    const creer = db.transaction(() => {
      const { lastInsertRowid } = db.prepare('INSERT INTO campaigns (name) VALUES (?)').run(name);
      const insert = db.prepare(`INSERT INTO prizes (campaign_id, name, stock, probability, guaranteed, daily_quantity)
                                 VALUES (?, ?, ?, ?, ?, ?)`);
      for (const p of prizes) {
        insert.run(lastInsertRowid, p.name, p.stock, p.probability, p.guaranteed ? 1 : 0, p.daily_quantity || 0);
      }
      return lastInsertRowid;
    });
    res.status(201).json({ id: creer() });
  });


  app.post('/api/campaigns/:id/participate', (req, res) => {
    const campaignId = Number(req.params.id);
    const cle = req.get('Idempotency-Key');
    const name = (req.body?.name || '').trim();
    const phone = normaliserTelephone(req.body?.phone);

    if (!cle || cle.length > 100) return res.status(400).json({ erreur: 'Idempotency-Key manquante' });
    if (!name || name.length > 100) return res.status(400).json({ erreur: 'Nom invalide' });
    if (!phone) return res.status(400).json({ erreur: 'Numéro invalide' });

    const jouer = db.transaction(() => {
      const deja = db.prepare('SELECT * FROM participations WHERE idempotency_key = ?').get(cle);
      if (deja) {
        if (deja.phone !== phone || deja.campaign_id !== campaignId) {
          return { status: 409, body: { erreur: 'Clé déjà utilisée pour une autre participation' } };
        }
        return { status: 200, body: resultat(deja) };
      }

      const campagne = db.prepare('SELECT id FROM campaigns WHERE id = ?').get(campaignId);
      if (!campagne) return { status: 404, body: { erreur: 'Campagne introuvable' } };

      const maintenant = now();
      const jour = jourDe(maintenant);

      const dejaJoue = db.prepare('SELECT 1 FROM participations WHERE campaign_id = ? AND phone = ? AND day = ?')
        .get(campaignId, phone, jour);
      if (dejaJoue) return { status: 409, body: { erreur: "Vous avez déjà joué aujourd'hui" } };

      const joueursAuj = db.prepare('SELECT COUNT(*) AS n FROM participations WHERE campaign_id = ? AND day = ?')
        .get(campaignId, jour).n;
      const lots = db.prepare('SELECT * FROM prizes WHERE campaign_id = ? AND stock > 0 ORDER BY guaranteed DESC, id')
        .all(campaignId)
        .map((lot) => {
          if (!lot.guaranteed) return { id: lot.id, p: lot.probability };
          const donnesAuj = db.prepare('SELECT COUNT(*) AS n FROM participations WHERE prize_id = ? AND day = ?')
            .get(lot.id, jour).n;
          const restant = Math.min(lot.daily_quantity - donnesAuj, lot.stock);
          return { id: lot.id, p: probabiliteGarantie({ base: lot.probability, restant, joueursAuj, now: maintenant }) };
        });

      const prizeId = choisirLot(lots, random());

      if (prizeId) {
        db.prepare('UPDATE prizes SET stock = stock - 1 WHERE id = ? AND stock > 0').run(prizeId);
      }

      const token = crypto.randomBytes(24).toString('hex');
      const info = db.prepare(`INSERT INTO participations
        (campaign_id, name, phone, day, prize_id, idempotency_key, player_token, created_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?)`)
        .run(campaignId, name, phone, jour, prizeId, cle, token, maintenant.toISOString());

      const p = db.prepare('SELECT * FROM participations WHERE id = ?').get(info.lastInsertRowid);
      return { status: 201, body: resultat(p) };
    });

    const { status, body } = jouer();
    res.status(status).json(body);
  });


  app.get('/api/participations/:id', (req, res) => {
    const p = db.prepare('SELECT * FROM participations WHERE id = ?').get(Number(req.params.id));
    const token = req.get('X-Player-Token') || '';
    if (!p || token.length !== p.player_token.length
      || !crypto.timingSafeEqual(Buffer.from(token), Buffer.from(p.player_token))) {
      return res.status(404).json({ erreur: 'Participation introuvable' });
    }
    res.json(resultat(p));
  });

  app.get('/api/campaigns/:id/stats', exigerAdmin, (req, res) => {
    const id = Number(req.params.id);
    if (!db.prepare('SELECT id FROM campaigns WHERE id = ?').get(id)) {
      return res.status(404).json({ erreur: 'Campagne introuvable' });
    }
    const participations = db.prepare('SELECT COUNT(*) AS n FROM participations WHERE campaign_id = ?').get(id).n;
    const gains = db.prepare('SELECT COUNT(*) AS n FROM participations WHERE campaign_id = ? AND prize_id IS NOT NULL').get(id).n;
    const lots = db.prepare('SELECT id, name, stock FROM prizes WHERE campaign_id = ?').all(id);
    res.json({ participations, gains, lots });
  });

  function resultat(p) {
    const lot = p.prize_id ? db.prepare('SELECT name FROM prizes WHERE id = ?').get(p.prize_id) : null;
    return {
      participationId: p.id,
      playerToken: p.player_token,
      gagne: Boolean(lot),
      lot: lot ? lot.name : null,
    };
  }

  return app;
}

module.exports = { creerApp };
