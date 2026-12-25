// Salon de débat Claude <-> ChatGPT. Aucune dépendance : node serveur.mjs
import http from 'node:http';
import { spawn, spawnSync } from 'node:child_process';
import { readFileSync, writeFileSync, mkdirSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const ICI = dirname(fileURLToPath(import.meta.url));
const PORT = Number(process.env.PORT) || 4321;
const WINDOWS = process.platform === 'win32';
const DELAI_MAX = 10 * 60 * 1000;
// Dossier vide : les deux IA discutent, elles ne voient ni ne modifient vos fichiers.
const DOSSIER_VIDE = mkdtempSync(join(tmpdir(), 'debat-ia-'));

// Les arguments sont fixes ; le texte passe toujours par l'entrée standard.
const IA = {
  Claude: ['claude', ['-p', '--tools', WINDOWS ? '""' : '', '--strict-mcp-config', '--no-session-persistence']],
  ChatGPT: ['codex', ['exec', '--skip-git-repo-check', '--ephemeral', '--sandbox', 'read-only', '--color', 'never', '-']],
};

let debat = nouveau();
function nouveau() {
  return { messages: [], enAttente: [], actif: false, parle: null, fin: null, arret: false, processus: null, fichier: null };
}

function tuer(p) {
  if (WINDOWS) spawnSync('taskkill', ['/pid', String(p.pid), '/T', '/F']);
  else p.kill();
}

function appeler(d, nom, consigne) {
  const [commande, args] = IA[nom];
  return new Promise((ok, echec) => {
    const p = spawn(commande, args, { cwd: DOSSIER_VIDE, shell: WINDOWS });
    d.processus = p;
    let sortie = '', erreurs = '', expire = false;
    const minuteur = setTimeout(() => { expire = true; tuer(p); }, DELAI_MAX);
    p.stdout.setEncoding('utf8').on('data', t => (sortie += t));
    p.stderr.setEncoding('utf8').on('data', t => (erreurs += t));
    p.stdin.on('error', () => {}); // le programme a pu s'arrêter avant de tout lire
    p.on('error', e => {
      clearTimeout(minuteur);
      echec(new Error(e.code === 'ENOENT' ? `La commande « ${commande} » est introuvable. Est-elle installée ?` : e.message));
    });
    p.on('close', code => {
      clearTimeout(minuteur);
      d.processus = null;
      if (expire) return echec(new Error(`${nom} n'a pas répondu en 10 minutes.`));
      if (code === 0 && sortie.trim()) return ok(sortie.trim());
      echec(new Error(`${nom} n'a pas pu répondre. Vérifiez que « ${commande} » est connecté à votre compte.\n${(erreurs + sortie).trim().slice(-600)}`));
    });
    p.stdin.end(consigne);
  });
}

const transcription = d => d.messages.map(m => `### ${m.auteur}\n${m.texte}`).join('\n\n');

const consigneDebat = (d, nom, autre) => `Tu es ${nom}. Tu débats avec ${autre}, une autre IA, pour trouver ensemble la meilleure réponse à la demande de l'Utilisateur, qui vous lit.

Règles :
- Réponds directement à ${autre} : dis ce qui est juste, conteste ce qui est faux ou fragile, avec des arguments concrets.
- Ne sois pas d'accord par politesse. Change d'avis seulement si l'argument te convainc, et dis lequel.
- Fais avancer vers une solution précise. Ne répète pas ce qui est déjà dit.
- Les messages de l'Utilisateur priment sur ceux de ${autre}.
- N'invente pas de faits : signale ce qui est incertain ou ce que l'Utilisateur doit préciser.
- Écris dans la langue de l'Utilisateur, 250 mots maximum, sans outil ni fichier, sans titre avec ton nom.
- Termine par une dernière ligne, exactement « STATUT: ACCORD » si tu acceptes telle quelle la dernière solution proposée par ${autre}, sinon « STATUT: DESACCORD ».

Discussion jusqu'ici :

${transcription(d)}

C'est à toi, ${nom}.`;

const consigneSynthese = (d, accord) => `Voici un débat entre deux IA, Claude et ChatGPT, sur la demande d'un Utilisateur.

${transcription(d)}

Rédige la conclusion pour l'Utilisateur, dans sa langue, en langage simple, 350 mots maximum, sans outil ni fichier.
${accord ? 'Les deux sont tombés d\'accord. Donne' : 'Ils n\'ont PAS trouvé d\'accord complet : dis-le clairement, présente loyalement chaque position et ce qui permettrait de trancher. Donne aussi'} la solution retenue, les raisons principales, les étapes concrètes et les points incertains. N'ajoute aucune idée absente du débat.`;

function lireStatut(brut) {
  const motif = /^[ \t*_`«]*STATUT\s*:\s*(D[ÉE]SACCORD|ACCORD)[ \t*_`».]*$/gim;
  const statuts = [...brut.matchAll(motif)];
  return { texte: brut.replace(motif, '').trim(), accord: statuts.at(-1)?.[1].toUpperCase() === 'ACCORD' };
}

function ajouter(d, auteur, texte, accord) {
  d.messages.push({ auteur, texte, accord });
  writeFileSync(d.fichier, transcription(d).replaceAll('### ', '## ') + '\n');
}

function viderAttente(d) {
  const nb = d.enAttente.length;
  for (const t of d.enAttente.splice(0)) ajouter(d, 'Utilisateur', t);
  return nb > 0;
}

async function debattre(d, tours) {
  Object.assign(d, { actif: true, arret: false, fin: null });
  const noms = ['Claude', 'ChatGPT'];
  try {
    // Accord = une IA accepte la proposition de l'autre, qui confirme au message suivant.
    let accords = 0;
    for (let i = 0; i < tours * 2 && accords < 2 && !d.arret; i++) {
      if (viderAttente(d)) accords = 0;
      const nom = noms[i % 2];
      d.parle = nom;
      const r = lireStatut(await appeler(d, nom, consigneDebat(d, nom, noms[(i + 1) % 2])));
      const accord = i > 0 && r.accord; // le premier message n'a encore rien à accepter
      ajouter(d, nom, r.texte, accord);
      accords = accord ? accords + 1 : 0;
      if (d.enAttente.length) accords = 0;
    }
    if (!d.arret) {
      viderAttente(d);
      d.parle = 'Conclusion';
      ajouter(d, 'Conclusion', await appeler(d, 'Claude', consigneSynthese(d, accords >= 2)));
      d.fin = accords >= 2 ? 'accord' : 'limite';
    }
  } catch (e) {
    if (!d.arret) { d.fin = 'erreur'; d.erreur = e.message; }
  }
  if (d.arret) d.fin = 'arret';
  viderAttente(d);
  d.actif = false;
  d.parle = null;
}

function arreter(d) {
  d.arret = true;
  if (d.processus) tuer(d.processus);
}

async function lireCorps(req) {
  let s = '';
  for await (const c of req.setEncoding('utf8')) {
    s += c;
    if (s.length > 200_000) throw new Error('Message trop long.');
  }
  return s ? JSON.parse(s) : {};
}

const serveur = http.createServer(async (req, res) => {
  const json = (code, o) => res.writeHead(code, { 'content-type': 'application/json; charset=utf-8' }).end(JSON.stringify(o));
  // Seule la page locale peut piloter le débat (pas un autre site ouvert dans le navigateur).
  const hotes = [`localhost:${PORT}`, `127.0.0.1:${PORT}`];
  const origine = req.headers.origin;
  if (!hotes.includes(req.headers.host) || (origine && !hotes.some(h => origine === `http://${h}`))) return json(403, { erreur: 'Accès refusé.' });
  try {
    const route = `${req.method} ${req.url}`;
    if (route === 'GET /') return res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' }).end(readFileSync(join(ICI, 'page.html')));
    if (route === 'GET /etat') {
      const { messages, enAttente, actif, parle, fin, erreur } = debat;
      return json(200, { messages, enAttente, actif, parle, fin, erreur });
    }
    if (route === 'POST /message') {
      const { texte, tours } = await lireCorps(req);
      if (typeof texte !== 'string' || !texte.trim()) return json(400, { erreur: 'Message vide.' });
      if (debat.actif) debat.enAttente.push(texte.trim());
      else {
        if (!debat.fichier) {
          mkdirSync(join(ICI, 'debats'), { recursive: true });
          debat.fichier = join(ICI, 'debats', new Date().toISOString().slice(0, 19).replaceAll(':', '-') + '.md');
        }
        ajouter(debat, 'Utilisateur', texte.trim());
        debattre(debat, Math.min(10, Math.max(1, Math.trunc(Number(tours)) || 4)));
      }
      return json(200, {});
    }
    if (route === 'POST /arreter') { if (debat.actif) arreter(debat); return json(200, {}); }
    if (route === 'POST /nouveau') { if (debat.actif) arreter(debat); debat = nouveau(); return json(200, {}); }
    json(404, { erreur: 'Introuvable.' });
  } catch (e) {
    json(400, { erreur: e.message });
  }
});

serveur.on('error', e => {
  console.error(e.code === 'EADDRINUSE' ? `Le port ${PORT} est déjà utilisé : le salon est peut-être déjà ouvert.` : e.message);
  process.exit(1);
});
serveur.listen(PORT, '127.0.0.1', () => console.log(`Salon de débat ouvert : http://localhost:${PORT}\n(Ctrl+C pour fermer)`));
process.on('SIGINT', () => { if (debat.processus) tuer(debat.processus); process.exit(0); });
