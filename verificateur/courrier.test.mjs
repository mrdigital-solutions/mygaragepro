// Envoi depuis contact@ : faux serveur OVH sur ce PC, faux script Google. Rien ne sort.
import test from 'node:test';
import assert from 'node:assert/strict';
import net from 'node:net';
import { Duplex } from 'node:stream';
import { DatabaseSync } from 'node:sqlite';
import { composer, envoyerBienvenue, envoyerCode, envoyerSmtp } from './courrier.js';

const recus = [], google = [];
let refus = '';
const serveur = net.createServer((s) => {
  let t = '', donnees = false, dest = '';
  s.on('error', () => {});
  s.write('220-bienvenue\r\n'); setTimeout(() => s.write('220 essai\r\n'), 5); // réponse coupée en deux
  s.on('data', (d) => {
    t += d;
    for (;;) {
      const fin = donnees ? '\r\n.\r\n' : '\r\n', i = t.indexOf(fin);
      if (i < 0) return;
      const l = t.slice(0, i); t = t.slice(i + fin.length);
      if (donnees) { donnees = false; recus.push({ dest, brut: l + '\r\n' }); s.write('250 pris\r\n'); continue; }
      const mot = l.split(' ')[0];
      if (mot === refus) { s.write('535 non\r\n'); continue; }
      if (mot === 'EHLO') s.write('250-essai\r\n250-SIZE 1000\r\n250 AUTH PLAIN\r\n');
      else if (mot === 'AUTH') { assert.equal(Buffer.from(l.slice(11), 'base64').toString(), '\0contact@mrdigitalsolutions.fr\0mot-é-test'); s.write('235 ok\r\n'); }
      else if (mot === 'RCPT') { dest = l.slice(8); s.write('250 ok\r\n'); }
      else if (mot === 'DATA') { donnees = true; s.write('354 va\r\n'); }
      else if (mot === 'QUIT') s.end('221 fin\r\n');
      else s.write('250 ok\r\n');
    }
  });
});
await new Promise((r) => serveur.listen(0, '127.0.0.1', r));
test.after(() => serveur.close());
const CONNECTER = (ou, options) => {
  assert.deepEqual([ou.hostname, ou.port, options.secureTransport], ['ssl0.ovh.net', 465, 'on']); // toujours chiffré
  const s = net.connect(serveur.address().port, '127.0.0.1');
  s.on('error', () => {});
  return { ...Duplex.toWeb(s), close: async () => s.destroy() };
};
const db = new DatabaseSync(':memory:');
db.exec('CREATE TABLE envois (cle TEXT PRIMARY KEY, cree INTEGER NOT NULL)');
const prep = (sql, a = []) => ({ bind: (...x) => prep(sql, x), first: async () => db.prepare(sql).get(...a) ?? null, run: async () => db.prepare(sql).run(...a) });
const env = { DB: { prepare: prep }, SMTP_MDP: 'mot-é-test\n', MAIL_URL: 'https://mail.invalid/', MAIL_SECRET: 's', CONNECTER };
globalThis.fetch = async (url, o) => { assert.equal(String(url), env.MAIL_URL); google.push(JSON.parse(o.body)); return Response.json({ ok: true }); };
const muet = (t) => t.mock.method(console, 'error', () => {});
const decoder = (brut) => [...brut.matchAll(/base64\r\n\r\n([\s\S]*?)(?:\r\n--|\r\n$|$)/g)].map((m) => Buffer.from(m[1], 'base64').toString()).join('\n');

test('code : part de contact@, pas de Google', async () => {
  await envoyerCode(env, { email: 'garage@example.test', code: '123456', motif: 'activation' });
  const m = recus.at(-1);
  assert.equal(m.dest, '<garage@example.test>');
  assert.match(m.brut, /^From: =\?UTF-8\?B\?TXlHYXJhZ2UgUHJv\?= <contact@mrdigitalsolutions\.fr>/);
  assert.match(decoder(m.brut), /123456[\s\S]*activer MyGarage Pro/);
  assert.ok(m.brut.split('\r\n').every((l) => l.length <= 200));
  assert.equal(google.length, 0);
});
test('OVH refuse ou est injoignable : le script Google prend le relais', async (t) => {
  muet(t);
  refus = 'AUTH'; await envoyerCode(env, { email: 'a@example.test', code: '222222', motif: '' }); refus = '';
  await envoyerCode({ ...env, CONNECTER: () => { throw new Error('coupé'); } }, { email: 'a@example.test', code: '333333', motif: '' });
  await envoyerCode({ ...env, SMTP_MDP: undefined }, { email: 'a@example.test', code: '444444', motif: '' });
  assert.deepEqual(google.map((g) => [g.type, g.code, g.secret]), [['code', '222222', 's'], ['code', '333333', 's'], ['code', '444444', 's']]);
});
test('bienvenue : une seule fois, avec la copie ; aucun en-tête ajouté par un nom piégé', async () => {
  const n = recus.length, d = { email: 'b@example.test', nom: 'Zoé', entreprise: 'Garage\r\nBcc: pirate@example.test', formule: 'mensuelle', finEssai: '2027-01-20T23:30:00.000Z', test: false };
  await envoyerBienvenue(env, d); await envoyerBienvenue(env, d);
  assert.equal(recus.length, n + 2);
  assert.match(decoder(recus[n].brut), /21\/01\/2027/);
  assert.equal(recus[n + 1].dest, '<contact@mrdigitalsolutions.fr>');
  assert.ok(!/^Bcc/mi.test(recus[n + 1].brut));
});
test('bienvenue : un échec OVH passe par Google et n’est pas noté comme envoyé', async (t) => {
  muet(t);
  const avant = google.length;
  refus = 'DATA'; await envoyerBienvenue(env, { email: 'c@example.test', finEssai: '' }); refus = '';
  assert.equal(google.length, avant + 1);
  assert.equal(db.prepare('SELECT count(*) n FROM envois').get().n, 1);
});
test('adresse piégée refusée, texte accentué intact', async () => {
  await assert.rejects(envoyerSmtp('x', { a: 'a@b.fr>\r\nRCPT', sujet: '', texte: '' }, CONNECTER));
  assert.equal(decoder(composer({ a: 'a@b.fr', sujet: 'é', texte: 'Où ça ? 29 €' })), 'Où ça ? 29 €');
});
