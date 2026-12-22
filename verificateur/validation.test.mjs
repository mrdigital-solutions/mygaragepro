import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import { DatabaseSync } from 'node:sqlite';
import { createHash } from 'node:crypto';
import { routeSync } from './sync.js';

const db = new DatabaseSync(':memory:');
const schema = new URL('./schema/',import.meta.url);
for (const f of fs.readdirSync(schema).sort()) db.exec(fs.readFileSync(new URL(f,schema),'utf8'));
const prep = (sql,args=[]) => ({
  bind:(...a)=>prep(sql,a),
  first:async ()=>db.prepare(sql).get(...args),
  all:()=>({results:db.prepare(sql).all(...args)}),
  run:()=>db.prepare(sql).run(...args)
});
const env = { DB:{prepare:prep,batch:l=>l.map(x=>x.run())} };
const token = 'a'.repeat(64), compte = 'garage@example.test';
db.prepare('INSERT INTO appareils(empreinte,email,cree,vu) VALUES(?,?,?,?)').run(createHash('sha256').update(token).digest('hex'),compte,1,1);
db.prepare('INSERT INTO abonnes VALUES(?,?,?)').run(compte,1,Date.now());
async function appel(body) {
  const req = new Request('http://localhost/sync',{method:'POST',headers:{Authorization:'Bearer '+token},body:JSON.stringify(body)});
  return (await routeSync(req,env,'/sync')).json();
}
const vente = (id,prixVendu=100) => appel({action:'facturer',id,minimum:41,contenu:{vehicule:{id,prixVendu},acheteur:{nom:'Test'},societe:{nom:'Garage'}}});
test('deux ventes, deux numéros, même compteur initial',async()=>{
  const resultats = await Promise.all(['a','b'].map(id=>vente(id)));
  assert.deepEqual(resultats.map(x=>x.factureNo.slice(-4)).sort(),['0042','0043']);
});
test('une nouvelle tentative conserve le prix et le numéro',async()=>{
  const f = await vente('c');
  assert.ok(f.factureNo);
  assert.deepEqual(await vente('c',200),f);
});
test('une modification concurrente reste en attente et la version précédente est archivée',async()=>{
  const envoi = (base,nom)=>appel({depuis:base,changements:[{cle:'clients',id:'1',data:{id:'1',nom},base}]});
  const a = await envoi(0,'A');
  assert.ok(a.ok);
  const b = await envoi(a.seq,'B');
  assert.ok(b.ok);
  assert.ok((await envoi(a.seq,'B')).ok);
  const c = await envoi(a.seq,'C');
  assert.equal(c.erreur,'conflit');
  assert.equal(c.distant.data.nom,'B');
  assert.ok((await envoi(c.distant.seq,'C')).ok);
  assert.equal(db.prepare('SELECT count(*) AS n FROM historique').get().n,2);
});
const source = fs.readFileSync(new URL('../app.js',import.meta.url),'utf8');
const fusion = vm.runInNewContext(source.slice(source.indexOf('function preparerRestauration'),source.indexOf('let restaurationEnCours'))+';preparerRestauration');
const avant = {clients:[{id:'recent'}],vehicules:[{id:'v',factureNo:'F1'}],depenses:[],societe:{},compteurs:{n:41}};
test('fusion sans suppression ni recul du compteur',()=>{
  const {resultat} = fusion(avant,{clients:[{id:'ancien'}],compteurs:{n:2}},true);
  assert.equal(resultat.clients.length,2);
  assert.equal(resultat.compteurs.n,41);
});
test('doublons et remplacement de vente facturée refusés',()=>{
  assert.throws(()=>fusion(avant,{clients:[{id:'a'},{id:'a'}]},true));
  assert.throws(()=>fusion(avant,{clients:[],vehicules:[]},false),/facture/);
});

import { verifierAbonnement, verifierAcces } from './verifier.js';
import { PRODUITS } from './bienvenue.js';
test('Stripe simulé : formule active, résiliation, produit différent, accès offert',async t=>{
  let etat = 'active', produit = PRODUITS[0];
  const simul = t.mock.method(globalThis,'fetch',async url=>Response.json({data:url.includes('/customers?') ?
    [{id:'client'}] : [{status:etat,items:{data:[{price:{product:produit,recurring:{interval:'year'}}}]}}]}));
  const actif = await verifierAbonnement(compte,'test');
  assert.equal(actif.formule,'annuelle');
  assert.ok(actif.ok);
  etat = 'canceled';
  assert.equal((await verifierAbonnement(compte,'test')).ok,false);
  etat = 'active'; produit = 'autre';
  assert.equal((await verifierAbonnement(compte,'test')).ok,false);
  db.prepare('INSERT INTO offerts(email,cree) VALUES(?,0)').run(compte);
  assert.equal((await verifierAcces(env,compte)).statut,'offert');
  assert.equal(simul.mock.callCount(),8);
});

function extrait(f,debut,fin) {
  const s = fs.readFileSync(new URL('../'+f,import.meta.url),'utf8');
  assert.ok(s.indexOf(debut)>=0 && s.indexOf(fin,s.indexOf(debut))>s.indexOf(debut));
  return s.slice(s.indexOf(debut),s.indexOf(fin,s.indexOf(debut)));
}
test('réimpression stable après changement du prix, de la société et du client',()=>{
  const societe = {nom:'Garage initial',siret:'001',adresse:'Lyon',iban:'FR1'};
  const clients = [{id:'1',nom:'Martin',adresse:'84 rue du Parc'}];
  const v = {id:'v',acheteurId:'1',prixVendu:19900,marque:'Exemple',factureNo:'F2026-0042',factureDate:'2026-12-01',paiementVente:'Virement'};
  const code = extrait('documents.js','const val =','/* ---------- Les documents') +
    extrait('documents.js','function contenuFacture','/* Cerfa 15776') + ' ;({contenuFacture,docFacture})';
  const {contenuFacture,docFacture} = vm.runInNewContext(code,{clients,societe,nombre:Number,esc:String,dateFr:String,titreVehicule:x=>x.marque});
  v.archiveFacture = contenuFacture(v);
  const premier = docFacture(v);
  assert.match(premier,/MARTIN/);
  assert.match(premier,/Garage initial/);
  societe.nom = 'Nouveau'; societe.iban='FR2'; clients[0].nom='Autre'; v.prixVendu=1;
  assert.equal(docFacture(v),premier);
});
test('bilan du mois : ventes, marge avec frais liés et dépenses',()=>{
  const depenses = [{date:'2026-12-04',montant:100,vehiculeId:'1'}];
  const code = extrait('vehicules.js','const nombre =','const kmFr') +
    extrait('vehicules.js','const prixFinalV =','const resteAPayer') +
    extrait('aujourdhui.js','function indicateursGarage','function rendreAujourdhui') + ';indicateursGarage';
  const bilan = vm.runInNewContext(code,{depenses,prixFr:Number});
  const v = {id:'1',statut:'vendu',prixVendu:9000,prixAchat:7000,dateVente:'2026-12-06',frais:[{montant:200}]};
  const res = bilan([v,{...v,dateVente:'2026-11-01'}],[],depenses,'2026-12-16');
  assert.equal(res[0][1],1);
  assert.equal(res[1][1],9000);
  assert.equal(Math.round(res[2][1]*100),136667); // 9000 − 7000 − 300 de frais − 333,33 de TVA sur la marge
  assert.equal(res[3][1],100);
});

test('un appareil en retard ne peut pas retirer une facture archivée',async()=>{
  const data = {id:'vehicule',factureNo:'F2026-01',factureDate:'2026-01-02',archiveFacture:{prix:200}};
  const push = (depuis,ch) => appel({depuis,changements:[{cle:'vehicules',id:data.id,...ch}]});
  const a = await push(0,{data});
  assert.ok(a.ok);
  assert.equal((await push(a.seq,{supprime:true})).erreur,'conflit');
  assert.equal((await push(a.seq,{data:{id:data.id}})).erreur,'conflit');
  assert.ok((await push(a.seq,{data:{...data,notes:'Taxe réglée'}})).ok);
});
test('historique borné aux 20 versions précédentes de chaque fiche',async()=>{
  let depuis=0;
  for(let n=0;n<25;n++){
    const rep = await appel({depuis,changements:[{cle:'clients',id:'historique',data:{id:'historique',n}}]});
    assert.ok(rep.ok);
    depuis=rep.seq;
  }
  assert.equal(db.prepare("SELECT COUNT(*) AS n FROM historique WHERE id='historique'").get().n,20);
});

test('reconnexion : une suppression distante ne détruit pas la fiche restaurée',()=>{
  const stock = {clients:[{id:'recent',nom:'Local'}],attente:{},photo:{}};
  const ecrire = (k,v) => {stock[k]=JSON.parse(v);};
  const contexte = {
    SYNC:{clePhoto:'photo',cleAttente:'attente'},SYNC_CLES:{clients:'clients'},SYNC_OBJETS:[],
    syncLire:k=>stock[k],syncComparer:()=>{},syncApplique:false,
    localStorage:{setItem:ecrire},setItemOrigine:ecrire
  };
  const appliquer = vm.runInNewContext(extrait('sync.js','function syncAppliquer','function syncRafraichirAppli')+';syncAppliquer',contexte);
  appliquer([{cle:'clients',id:'recent',supprime:true}],true);
  assert.equal(stock.clients[0].nom,'Local');
  assert.equal(stock.attente['clients|recent'].base,0);
});

function coffreEnMemoire() {
  const etat = {};
  const code = extrait('coffre.js','const hasard =','async function enfermer') +
    extrait('coffre.js',"const V = 'eas-vehicules-v1'",'/* ---------- Données en mémoire') +
    ' let cles,coffre; ({V,CLIENTS,hasard,importerCle,chiffrer,chiffrerTexte,dechiffrerTexte,lireDonnee,chiffrerDonnee,' +
    'migrer: async(c,k)=>{coffre=c;cles=k;await migrerVentes();return cles;}})';
  const contexte = {crypto,TextEncoder,TextDecoder,lire:async n=>etat[n],ranger:async lot=>Object.assign(etat,lot)};
  return {...vm.runInNewContext(code,contexte),etat};
}

test('prix chiffrés : un préparateur peut modifier la fiche sans voir ni perdre les montants',async()=>{
  const z = coffreEnMemoire();
  const cle = () => z.importerCle(z.hasard(32));
  const k = {c:await cle(),a:await cle(),v:await cle()};
  const fiche = {id:'v',km:1,prixVendu:15000,prixVente:15500,prixAchat:11000,acompte:600,repriseMontant:800,archiveFacture:{prix:15000},frais:[{montant:100}]};
  Object.assign(z.etat,await z.chiffrerDonnee(z.V,JSON.stringify([fiche]),k));
  const limite = {c:k.c};
  const vue = JSON.parse(await z.lireDonnee(z.V,limite));
  assert.deepEqual(vue,[{id:'v',km:1}]);
  vue[0].km = 2;
  Object.assign(z.etat,await z.chiffrerDonnee(z.V,JSON.stringify(vue),limite));
  assert.deepEqual(JSON.parse(await z.lireDonnee(z.V,k)),[{...fiche,km:2}]);
  const commercial = JSON.parse(await z.lireDonnee(z.V,{c:k.c,v:k.v}))[0];
  assert.equal(commercial.prixVendu,15000);
  assert.equal(commercial.prixAchat,undefined);
  assert.equal(commercial.frais,undefined);
});
test('migration du coffre : budgets clients et ventes séparés sans perte',async()=>{
  const z = coffreEnMemoire();
  const cle = () => z.importerCle(z.hasard(32));
  const k = {c:await cle(),p:await cle(),a:await cle()};
  const brute = z.hasard(32), emp = await z.importerCle(brute);
  const e = {id:'test',parProprio:await z.chiffrer(k.p,brute,'emp-test'),
    bloc:await z.chiffrerTexte(emp,JSON.stringify({droits:['vehicules']}),'bloc-test')};
  for (const [n,fiche] of [[z.CLIENTS,{id:'c',prix:9000}],[z.V,{id:'v',prixVente:10000}]])
    z.etat['d:'+n] = await z.chiffrerTexte(k.c,JSON.stringify([fiche]),n);
  const nouvelles = await z.migrer({zones:{},employes:[e]},k);
  assert.deepEqual(JSON.parse(await z.lireDonnee(z.CLIENTS,{c:k.c})),[{id:'c'}]);
  assert.deepEqual(JSON.parse(await z.lireDonnee(z.V,{c:k.c})),[{id:'v'}]);
  assert.equal(JSON.parse(await z.lireDonnee(z.CLIENTS,nouvelles))[0].prix,9000);
  assert.equal(JSON.parse(await z.lireDonnee(z.V,nouvelles))[0].prixVente,10000);
  assert.equal(JSON.parse(await z.dechiffrerTexte(emp,z.etat.coffre.employes[0].bloc,'bloc-test')).v,undefined);
});

test('démo sans prix : les modifications de Sam conservent les montants du propriétaire',()=>{
  const vt = 'eas-vehicules-test';
  const base = new Map([[vt,JSON.stringify([{id:'v',prixVente:6500,prixAchat:5000,acompte:600}])]]);
  class Storage {
    getItem(k){return base.get(k) ?? null;}
    setItem(k,v){base.set(k,v);}
  }
  const localStorage = new Storage();
  const code = extrait('coffre.js',"const V = 'eas-vehicules-v1'",'async function chiffrerDonnee') +
    extrait('coffre.js','const TEST_EMPLOYES =','const DROITS =')+'; preparerTest();';
  vm.runInNewContext(code,{Storage,localStorage,lireLS:Storage.prototype.getItem,ecrireLS:Storage.prototype.setItem,
    sessionStorage:{getItem:()=> 'sam'},ls:{lire:()=>null},moi:null,droit:()=>false,
    document:{body:{classList:{add(){},toggle(){}}}},el:()=>({addEventListener(){}})});
  assert.deepEqual(JSON.parse(localStorage.getItem(vt)),[{id:'v'}]);
  localStorage.setItem(vt,JSON.stringify([{id:'v',km:42,prixVente:''}]));
  assert.deepEqual(JSON.parse(base.get(vt)),[{id:'v',km:42,prixVente:6500,prixAchat:5000,acompte:600}]);
});

test('démarrage de la démo : ouverture du coffre et initialisation du menu employés',async()=>{
  const elements = new Map(), erreurs = [];
  class Storage {getItem(){return null;} setItem(){} removeItem(){}}
  const element = () => ({addEventListener(){},querySelector:element,querySelectorAll:()=>[],
    classList:{toggle(){},remove(){},add(){},contains:()=>false},showModal(){},focus(){}});
  const document = {documentElement:element(),body:{append:s=>s.onload()},createElement:element,
    getElementById(id){if(!elements.has(id))elements.set(id,element());return elements.get(id);}};
  const code = fs.readFileSync(new URL('../coffre.js',import.meta.url),'utf8');
  vm.runInNewContext(code,{document,window:{addEventListener(){},dispatchEvent(){}},
    Event,URLSearchParams,location:{search:'?test',hostname:''},Storage,localStorage:new Storage(),
    sessionStorage:new Storage(),console:{error:e=>erreurs.push(e.message)},setTimeout});
  await new Promise(resolve=>setImmediate(resolve));
  assert.deepEqual(erreurs,[]);
  assert.equal(document.getElementById('mEmployes').hidden,false);
  assert.match(document.getElementById('mEmployesTexte').textContent,/employé/);
});

test('avoir total : facture authentifiée, numéro unique et reprise après déconnexion',async()=>{
  const credit=(id,factureNo,motif='Retour')=>appel({action:'avoir',id,motif,factureNo});
  const f=await vente('retour-1',12100);
  const g=await vente('retour-2',14200);
  assert.equal((await credit('retour-1',g.factureNo)).erreur,'facture');
  assert.equal((await credit('retour-1',f.factureNo,' ')).erreur,'motif');
  const [un,deux]=await Promise.all([credit('retour-1',f.factureNo),credit('retour-2',g.factureNo)]);
  assert.equal(un.avoir.montant,12100);
  assert.notEqual(un.avoir.numero,deux.avoir.numero);
  assert.deepEqual(await credit('retour-1',f.factureNo,'Après coup'),un);
  assert.deepEqual(await vente('retour-1',42),f);
});

import { traiterEvenement } from './bienvenue.js';
test('inscription et fin d’abonnement simulées, sans courriel ni paiement extérieur',async t=>{
  const courriers=[];
  let statut='active';
  const abonnement=()=>({status:statut,items:{data:[{price:{product:PRODUITS[0],recurring:{interval:'month'}}}]}});
  t.mock.method(globalThis,'fetch',async (url,options)=>{
    const u=new URL(url);
    if(u.hostname==='mail.invalid'){courriers.push(JSON.parse(options.body));return Response.json({ok:true});}
    assert.equal(u.hostname,'api.stripe.com');
    if(u.pathname.endsWith('/customers'))return Response.json({data:[{id:'essai'}]});
    return Response.json(u.pathname.endsWith('/subscriptions')?{data:[abonnement()]}:abonnement());
  });
  const evt={type:'checkout.session.completed',livemode:false,data:{object:{mode:'subscription',subscription:'exemple',customer_email:'exemple@example.test'}}};
  assert.equal(await traiterEvenement(evt,{MAIL_URL:'https://mail.invalid/',STRIPE_CLE:'simulation'}),'envoye');
  assert.equal(courriers.length,1);
  assert.ok(courriers[0].test);
  assert.equal((await verifierAbonnement('exemple@example.test','simulation')).ok,true);
  statut='canceled';
  assert.equal((await verifierAbonnement('exemple@example.test','simulation')).ok,false);
});

test('comptabilité : un avoir émis le mois suivant est imputé à sa propre période',()=>{
  const vehicules=[{id:'v',statut:'vendu',prixAchat:8000,prixVendu:17000,dateVente:'2026-03-10',
    archiveFacture:{vehicule:{prixVendu:12000,dateVente:'2026-03-10',regimeTVA:'normal'}},
    avoir:{numero:'A1',date:'2026-04-04',montant:12000}}];
  const code=extrait('vehicules.js','function tvaVente','// Marge après TVA et frais')+extrait('compta.js','function intervalle','function piecesManquantes')+';donneesCompta';
  const calcul=vm.runInNewContext(code,{vehicules,depenses:[],nombre:v=>Number(v)||0,coutRevient:v=>v.prixAchat});
  assert.equal(calcul('2026-03').ca,12000);
  assert.equal(calcul('2026-04').ca,-12000);
  assert.equal(calcul('2026').ca,0);
  assert.equal(calcul('2026').tva,0);
  assert.equal(calcul('2026').margeBrute,0);
});
