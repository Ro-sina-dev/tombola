
function jourDe(date) {
  const a = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const j = String(date.getDate()).padStart(2, '0');
  return `${a}-${m}-${j}`;
}

function normaliserTelephone(tel) {
  if (typeof tel !== 'string') return null;
  const propre = tel.replace(/[\s.-]/g, '');
  return /^\+?\d{8,15}$/.test(propre) ? propre : null;
}



function probabiliteGarantie({ base, restant, joueursAuj, now, estimation = 100 }) {
  if (restant <= 0) return 0;

  const minuit = new Date(now);
  minuit.setHours(24, 0, 0, 0);
  const debut = new Date(now);
  debut.setHours(0, 0, 0, 0);

  const secondesEcoulees = Math.max(1, (now - debut) / 1000);
  const secondesRestantes = Math.max(0, (minuit - now) / 1000);

  const rythme = joueursAuj >= 10
    ? joueursAuj / secondesEcoulees
    : estimation / 86400;

  const joueursAttendus = rythme * secondesRestantes;

  if (joueursAttendus <= restant) return 1;

  return Math.min(1, Math.max(base, restant / joueursAttendus));
}

function choisirLot(lots, random) {
  let cumul = 0;
  for (const lot of lots) {
    cumul += lot.p;
    if (random < cumul) return lot.id;
  }
  return null;
}

module.exports = { jourDe, normaliserTelephone, probabiliteGarantie, choisirLot };
