import fs from 'node:fs';
import vm from 'node:vm';
import test from 'node:test';
import assert from 'node:assert/strict';
const source = f=>fs.readFileSync(new URL('../'+f,import.meta.url),'utf8');
const journal = vm.runInNewContext(source('interface.js')+'; HistoriqueGarage');
const pdf = vm.runInNewContext(source('pdf.js')+'; ({pointsDeCoupe,decouper,assemblerPdf,jpegDepuisCanvas})',{TextEncoder,Blob});

test('journal : auteur, changement métier et absence de données financières',()=>{
  const avant=JSON.stringify([{id:'v1',marque:'Auto',prixAchat:7000}]);
  const apres=JSON.stringify([{id:'v1',marque:'Auto',prixAchat:7500,notes:'confidentiel'}]);
  const lignes=journal.comparer('eas-vehicules-v1',avant,apres,'Sam');
  assert.equal(lignes[0].auteur,'Sam');
  assert.equal(lignes[0].action,'Modification');
  assert.doesNotMatch(JSON.stringify(lignes),/7000|7500|confidentiel/);
  assert.equal(journal.comparer('eas-vehicules-v1',avant,'[]','Propriétaire')[0].action,'Suppression');
  assert.equal(journal.comparer('eas-vehicules-v1',avant,avant,'Sam').length,0);
});
test('journal : une entrée synthétique pour un import volumineux',()=>{
  const donnees=Array.from({length:5000},(_,i)=>({id:String(i),nom:'Test'}));
  const result=journal.comparer('eas-clients-v1','[]',JSON.stringify(donnees),'Restauration');
  assert.equal(result.length,1);
  assert.equal(result[0].nom,'5000 fiches');
});
test('PDF : titre, première ligne et total restent groupés',()=>{
  const element=top=>({getBoundingClientRect:()=>({top})});
  const titre=element(950),table=element(985),premier=element(986),total=element(1030);
  titre.nextElementSibling=table;table.querySelector=()=>premier;total.previousElementSibling=premier;
  const zone={...element(0),scrollHeight:1080,querySelectorAll:s=>s==='h1,h2'?[titre]:s==='tr.total'?[total]:[titre,table,premier,total]};
  const pages=pdf.decouper(pdf.pointsDeCoupe(zone),1000,1080);
  assert.equal(pages.length,2);
  assert.equal(pages[0][1],950);
  assert.equal(pages[1][0],950);
});
test('PDF : assemblage A4 portrait et paysage, références et fin du document',async()=>{
  const img={largeur:1654,hauteur:2339,jpeg:fs.readFileSync(new URL('../cerfa15776-1.jpg',import.meta.url))};
  for (const [w,h] of [[210,297],[297,210]]) {
    const blob=pdf.assemblerPdf([img,img],w*72/25.4,h*72/25.4);
    const texte=Buffer.from(await blob.arrayBuffer()).toString('latin1');
    assert.ok(texte.startsWith('%PDF-1.4'));
    assert.ok(texte.includes('/Count 2'));
    assert.ok(texte.includes('/MediaBox [0 0 '+(w*72/25.4).toFixed(2)+' '+(h*72/25.4).toFixed(2)+']'));
    const off=Number(texte.match(/startxref\s+(\d+)\s+%%EOF/)[1]);
    assert.equal(texte.slice(off,off+4),'xref');
  }
});
test('PDF : une conversion impossible rend la main au lieu de bloquer',async()=>{
  await assert.rejects(pdf.jpegDepuisCanvas({toBlob:fn=>fn(null)}),/memoire/);
});
test('cache hors connexion : chaque script de démarrage existe et est déclaré',()=>{
  const app=source('coffre.js').match(/const SCRIPTS = (\[.*?\])/)[1];
  const cache=source('sw.js');
  for(const nom of ['interface.js','coffre.js',...vm.runInNewContext(app)]) {
    assert.ok(cache.includes("'"+nom+"'"),nom);
    assert.ok(source(nom).length>0);
  }
});

test('journal chiffré : consultation propriétaire et conservation au retrait du profil',async()=>{
  const code=source('coffre.js');
  const bloc=(a,b)=>code.slice(code.indexOf(a),code.indexOf(b,code.indexOf(a)));
  const base={};
  const exercice='(async()=>{'+bloc('const hasard =','async function enfermer')+
    bloc('let cleJournal, journal','function rangerBientot')+
    "const p=await importerCle(hasard(32)),brute=hasard(32);"+
    "const e={id:'a',nom:'Sam',parProprio:await chiffrer(p,brute,'emp-a')};"+
    "let coffre={employes:[e]},cles={p},moi={id:'a',nom:'Sam'},modeTest=false;"+
    "const proprio=()=>moi.id==='proprio';"+
    "tracer('eas-clients-v1','[]',JSON.stringify([{id:'c',nom:'Client'}]));"+
    "await ranger({'journal:a':await chiffrerTexte(await importerCle(brute),JSON.stringify(journal),'journal:a')});"+
    "journal=[]; const restreint=await historique();moi={id:'proprio'};const avant=await historique();"+
    "await sauverProfil({employes:[]},e,'Suppression','Sam');return [restreint,avant,await historique()];})()";
  const [restreint,avant,apres]=await vm.runInNewContext(exercice,{crypto,TextEncoder,TextDecoder,HistoriqueGarage:journal,lire:async n=>base[n],ranger:async lot=>Object.assign(base,lot)});
  assert.equal(restreint.length,0);
  assert.equal(avant[0].auteur,'Sam');
  assert.equal(apres.length,2);
  assert.ok(apres.some(x=>x.type==='Accès'));
  assert.ok(apres.some(x=>x.auteur==='Sam'));
  assert.ok(!base['journal:a']);
  assert.ok(base['journal:proprio'].ct);
});
test('facture : une vente ne suffit pas à confirmer le paiement',()=>{
  const s=source('documents.js');
  const code=s.slice(s.indexOf('function contenuFacture'),s.indexOf('/* Cerfa 15776'))+';docFacture';
  const vide=()=>'';
  const rendre=vm.runInNewContext(code,{societe:{},client:vide,enteteSociete:vide,esc:String,dateFr:String,blocPersonne:vide,tableauVehicule:vide,nombre:Number,piedSociete:vide,val:String,prixDoc:String});
  const v={statut:'vendu',prixVendu:12000};
  assert.doesNotMatch(rendre(v),/Payée/);
  assert.match(rendre({...v,chkFacture:true}),/Payée/);
});
