// Dépose les 10 PDF dans un n8n jetable, compare le tableau aux valeurs attendues
// et écrit docs/resultats.txt, erreurs comprises. Un second n8n jetable simule une panne d'Ollama.
// Les deux sont supprimés à la fin : le vrai tableau de suivi n'est jamais touché.
import { execFile } from 'node:child_process';
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';

const racine = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const { documents, date_reference } = JSON.parse(readFileSync(join(racine, 'factures/donnees.json'), 'utf8'));
const workflow = JSON.parse(readFileSync(join(racine, 'workflows/factures.json'), 'utf8'));
const executer = promisify(execFile);
const pause = (ms) => new Promise((r) => setTimeout(r, ms));
const EN_ATTENTE = 'en attente de lecture';
const CHAMPS = { fournisseur: 'fournisseur', numero: 'numero', date: 'date_facture', echeance: 'echeance', ht: 'ht', tva: 'tva', ttc: 'ttc' };

async function attendre(verifier, secondes, quoi) {
  const fin = Date.now() + secondes * 1000;
  while (Date.now() < fin) {
    const resultat = await verifier().catch(() => null);
    if (resultat) return resultat;
    await pause(500);
  }
  throw new Error(`délai dépassé (${secondes} s) : ${quoi}`);
}

// Un n8n neuf et isolé : son projet Docker, son port, son dossier de dépôts.
async function n8nJetable(nom, port) {
  const depots = mkdtempSync(join(tmpdir(), `${nom}-`));
  const adresse = `http://localhost:${port}`;
  const compose = (args, hote = 'host-gateway') => executer('docker', ['compose', '-p', nom, ...args], {
    cwd: racine, env: { ...process.env, N8N_PORT_LOCAL: String(port), DOSSIER_DEPOTS: depots, OLLAMA_HOTE: hote },
  });
  const tableau = async () => (await (await fetch(`${adresse}/webhook/suivi?format=json&date=${date_reference}`)).json()).lignes;
  return {
    depots, tableau,
    async demarrer(hote) {
      await compose(['up', '-d', '--wait'], hote);
      await compose(['exec', '-T', 'n8n', 'n8n', 'import:workflow', '--input=/workflows/factures.json'], hote);
      await compose(['exec', '-T', 'n8n', 'n8n', 'publish:workflow', `--id=${workflow.id}`], hote);
      await this.pret();
    },
    redemarrer: (hote) => compose(['up', '-d', '--wait'], hote),
    pret: () => attendre(async () => (await fetch(`${adresse}/form/depot-facture`)).ok && (await tableau()), 60, 'publication du workflow'),
    async deposer(fichier) {
      const formulaire = new FormData();
      formulaire.append('field-0', new Blob([readFileSync(join(racine, 'factures', fichier))], { type: 'application/pdf' }), fichier);
      const reponse = await fetch(`${adresse}/form/depot-facture`, { method: 'POST', body: formulaire });
      if (!reponse.ok) throw new Error(`dépôt refusé : HTTP ${reponse.status}`);
      return attendre(async () => (await tableau()).find((l) => l.fichier === fichier
        && (l.statut !== EN_ATTENTE || l.motif.startsWith('modèle indisponible'))), 260, `lecture de ${fichier}`);
    },
    async supprimer() {
      await compose(['down', '-v']).catch((e) => console.error(e.message));
      rmSync(depots, { recursive: true, force: true });
    },
  };
}

function comparer(doc, ligne) {
  const { attendu } = doc;
  const ecarts = [];
  const verifier = (quoi, voulu, obtenu) => {
    if ((voulu ?? null) !== (obtenu ?? null)) ecarts.push(`${quoi} : attendu ${JSON.stringify(voulu ?? null)}, obtenu ${JSON.stringify(obtenu ?? null)}`);
  };
  verifier('statut', attendu.statut, ligne.statut);
  const motifs = ligne.motif ? ligne.motif.split(' ; ') : [];
  if (attendu.motif ? !(motifs.length === 1 && motifs[0].startsWith(attendu.motif)) : motifs.length) {
    ecarts.push(`motif : attendu « ${attendu.motif ?? 'aucun'} » seul, obtenu « ${ligne.motif || 'aucun'} »`);
  }
  verifier('alerte', attendu.alerte, ligne.alerte);
  const avant = ecarts.length;
  for (const [cle, colonne] of Object.entries(CHAMPS)) verifier(cle, attendu.champs?.[cle], ligne[colonne]);
  return { ecarts, champsJustes: Object.keys(CHAMPS).length - (ecarts.length - avant) };
}

async function testerLecture() {
  const texte = [];
  let conformes = 0, champs = 0;
  const n8n = await n8nJetable('demo-factures-test', 5679);
  try {
    await n8n.demarrer();
    // Un par un : le doublon doit arriver après l'original, et les durées restent comparables.
    for (const doc of documents) {
      const debut = Date.now();
      let ecarts, ligne;
      try {
        ligne = await n8n.deposer(doc.fichier);
        const r = comparer(doc, ligne);
        ecarts = r.ecarts; champs += r.champsJustes;
      } catch (e) { ecarts = [`erreur : ${e.message}`]; }
      if (!ecarts.length) conformes++;
      const duree = ((Date.now() - debut) / 1000).toFixed(1);
      texte.push(`${ecarts.length ? 'ÉCART ' : 'OK    '} ${doc.fichier} (${duree} s)`, `       cas    : ${doc.cas}`,
        `       obtenu : ${ligne ? ligne.statut + (ligne.motif ? `, ${ligne.motif}` : '') : 'rien'}${ligne?.alerte ? ' [ALERTE échéance]' : ''}`,
        ...ecarts.map((x) => `       >> ${x}`));
      console.log(texte.slice(-3 - ecarts.length).join('\n'));
    }
  } catch (e) { texte.push(`ERREUR : ${e.message}`); } finally { await n8n.supprimer(); }
  const total = documents.length;
  return { reussi: conformes === total, resume: [`Documents conformes : ${conformes} sur ${total}`, `Champs exacts : ${champs} sur ${total * Object.keys(CHAMPS).length} (un champ absent du PDF, ou d'un document refusé, doit rester vide)`], texte };
}

async function testerPanne() {
  const texte = [];
  const fichier = '02-electricite-fauxbourg.pdf';
  let reussi = false;
  const n8n = await n8nJetable('demo-factures-panne', 5680);
  try {
    await n8n.demarrer('127.0.0.1'); // Ollama est introuvable depuis ce n8n
    const pendant = await n8n.deposer(fichier);
    const copies = readdirSync(n8n.depots).filter((f) => f.endsWith('.pdf')).length;
    texte.push(`Pendant la panne : ${pendant.statut}, ${pendant.motif}`, `PDF conservés sur le disque : ${copies} sur 1`);
    await n8n.redemarrer(); // Ollama redevient joignable, le tableau est gardé
    const debut = Date.now();
    const apres = await attendre(async () => (await n8n.tableau()).find((l) => l.fichier === fichier && l.statut !== EN_ATTENTE), 170, 'reprise automatique');
    const { ecarts } = comparer(documents.find((d) => d.fichier === fichier), apres);
    texte.push(`Après la panne : ${apres.statut}, relue sans intervention en ${((Date.now() - debut) / 1000).toFixed(0)} s`, ...ecarts.map((x) => `>> ${x}`));
    reussi = pendant.statut === EN_ATTENTE && copies === 1 && !ecarts.length;
  } catch (e) { texte.push(`ERREUR : ${e.message}`); } finally { await n8n.supprimer(); }
  return { reussi, texte };
}

// Le modèle peut se tromper : on donne au nœud de contrôle de fausses lectures et on vérifie qu'il les refuse.
function testerGardeFous() {
  const code = workflow.nodes.find((n) => n.name === 'Contrôler la lecture').parameters.jsCode;
  const texte = 'Société Test\nFACTURE\nNuméro : T-1\nDate : 18/12/2026\nTotal HT 512,00 €\nTVA 20 % 102,40 €\nTotal TTC 614,40 €';
  const avecEcheance = `${texte}\nÉchéance : 17/01/2027`;
  const juste = { type_document: 'facture', fournisseur: 'Société Test', numero: 'T-1', date: '18/12/2026', echeance: '17/01/2027', total_ht: '512,00 €', total_tva: '102,40 €', total_ttc: '614,40 €' };
  const controler = (lu, contenu) => {
    const noeuds = { 'Facture à lire': { id: 1 }, 'Extraire le texte': { text: contenu } };
    const reponse = { message: { content: typeof lu === 'string' ? lu : JSON.stringify(lu) } };
    return new Function('$', '$input', code)((nom) => ({ first: () => ({ json: noeuds[nom] }) }), { first: () => ({ json: reponse }) })[0].json;
  };
  const refuse = (cle) => (r) => r.statut === 'à vérifier' && (!cle || r[cle] === null);
  const cas = [
    ['lecture juste : acceptée', juste, avecEcheance, (r) => r.statut === 'à valider' && r.ttc === 614.4],
    ['échéance inventée : écartée', juste, texte, refuse('echeance')],
    ["date de facture recopiée comme échéance : écartée", { ...juste, echeance: '18/12/2026' }, texte, refuse('echeance')],
    ['total « corrigé » par le modèle : écarté', juste, avecEcheance.replace('614,40', '641,40'), refuse('ttc')],
    ['HT et TVA inversés : à vérifier', { ...juste, total_ht: '102,40 €', total_tva: '512,00 €' }, avecEcheance, refuse()],
    ['devis pris pour une facture : refusé', juste, avecEcheance.replace('FACTURE', 'DEVIS'), refuse('ttc')],
    ['réponse qui n\'est pas du JSON : à vérifier', 'Voici la facture', avecEcheance, refuse('ttc')],
  ].map(([nom, lu, contenu, attendu]) => {
    try { const r = controler(lu, contenu); return [attendu(r), nom, r.motif]; } catch (e) { return [false, nom, `erreur : ${e.message}`]; }
  });
  return { reussi: cas.every(([ok]) => ok), resume: `Garde-fous : ${cas.filter(([ok]) => ok).length} sur ${cas.length}`,
    texte: cas.map(([ok, nom, motif]) => `${ok ? 'OK    ' : 'ÉCART '} ${nom}${motif ? ` (${motif})` : ''}`) };
}

const modele = JSON.stringify(workflow).match(/ministral[\w.:-]*/)?.[0] ?? 'inconnu';
const ollama = await fetch('http://localhost:11434/api/version').then((r) => r.json()).then((r) => r.version).catch(() => 'injoignable');
const n8nVersion = readFileSync(join(racine, 'docker-compose.yml'), 'utf8').match(/n8n:([\d.]+)/)[1];
const gardeFous = testerGardeFous();
const debut = Date.now();
const [lecture, panne] = await Promise.all([testerLecture(), testerPanne()]);
const rapport = ['RÉSULTATS DES TESTS', 'Fichier écrit par « npm run test ». Ne pas modifier à la main.', '',
  `Exécuté le ${new Date().toLocaleString('fr-FR', { timeZone: 'Europe/Paris' })}, en ${Math.round((Date.now() - debut) / 1000)} s`,
  `n8n ${n8nVersion}, Ollama ${ollama}, modèle ${modele}`, `Date simulée pour les alertes : ${date_reference}`, '',
  ...lecture.resume, gardeFous.resume, `Panne d'Ollama : ${panne.reussi ? 'OK' : 'ÉCHEC'}`, '',
  '--- LES 10 DOCUMENTS ---', ...lecture.texte, '', "--- PANNE D'OLLAMA ---", ...panne.texte, '',
  '--- GARDE-FOUS (fausses réponses du modèle, sans appel à Ollama) ---', ...gardeFous.texte, ''].join('\n');
mkdirSync(join(racine, 'docs'), { recursive: true });
writeFileSync(join(racine, 'docs/resultats.txt'), rapport);
console.log(`\n${[...lecture.resume, gardeFous.resume, ...gardeFous.texte, ...panne.texte].join('\n')}\n\nÉcrit dans docs/resultats.txt`);
process.exitCode = lecture.reussi && panne.reussi && gardeFous.reussi ? 0 : 1;
