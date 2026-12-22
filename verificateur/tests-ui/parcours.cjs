const {JSDOM}=require('jsdom'),fs=require('fs'),vm=require('vm'),assert=require('node:assert/strict');
const path=__dirname+'/../../';
const read=f=>fs.readFileSync(path+f,'utf8');
const errors=[];
async function init(emp,source={},transport) {
 const dom=new JSDOM(read('index.html'),{url:transport?'https://garage.invalid/':'https://demo.invalid/?test',runScripts:'outside-only',pretendToBeVisual:true});
 const w=dom.window,d=w.document,ctx=dom.getInternalVMContext(),$=q=>d.querySelector(q);
 Object.assign(w,{indexedDB:require("fake-indexeddb").indexedDB,TextEncoder,TextDecoder,matchMedia:()=>({matches:false,addEventListener(){}}),fetch:()=>Promise.reject(Error('offline'))});
 w.scrollTo=w.HTMLElement.prototype.scrollIntoView=()=>{};
 w.HTMLDialogElement.prototype.showModal=function(){this.open=true;};
 w.HTMLDialogElement.prototype.close=function(v){if(!this.open)return;this.open=false;this.returnValue=v;setTimeout(()=>this.dispatchEvent(new w.Event('close')),0);};
 w.console.error=(...args)=>{console.error(...args);errors.push(String(args[0]))};
 for(const [k,v] of Object.entries(source))w.localStorage.setItem(k,v);
 if(emp)w.sessionStorage.setItem('mgp-test-vue',emp);
 if(transport){
   Object.defineProperty(w,'crypto',{value:require('node:crypto').webcrypto});
   w.indexedDB=new (require('fake-indexeddb').IDBFactory)();
   w.fetch=transport;
 }
 const run=f=>vm.runInContext(read(f),ctx,{filename:f});
 const append=d.body.append.bind(d.body);
 d.body.append=(...items)=>{append(...items);for(const n of items)if(n.tagName==='SCRIPT')queueMicrotask(()=>{try{run(n.getAttribute('src'));n.onload()}catch(e){console.error(e);errors.push(e.message);n.onerror()}})};
 run('interface.js');run('coffre.js');
 await wait();
 if(transport){
   $('#cofCreerMdp').value=$('#cofCreerMdp2').value='Test-fictif-2026';
   $('#cofCreer').dispatchEvent(new w.Event('submit',{cancelable:true}));
   for(let i=0;i<60 && d.documentElement.classList.contains('verrouille');i++)await wait();
 }
 assert.equal(d.documentElement.classList.contains('verrouille'),false);
 assert.equal(errors.length,0);
 return {w,d,$,eval:s=>vm.runInContext(s,ctx),click:q=>{assert.ok($(q),q);$(q).click()},snapshot:()=>({...w.localStorage})};
}
const wait=()=>new Promise(r=>setTimeout(r,100));
(async()=>{
 let {w,$,click,snapshot}=await init();
 console.log('Démarrage démo OK');
 const css=[...w.document.styleSheets[0].cssRules];
 for(const largeur of [320,375,640,768,1024,1440]){
   const regles=css.flatMap(r=>{
     if(!r.media)return [r];
     const t=r.media.mediaText;
     if(t.includes('print'))return [];
     const max=t.match(/max-width:\s*(\d+)px/);
     return max&&+max[1]>=largeur?[...r.cssRules]:[];
   });
   const valeur=(selecteur,nom)=>regles.filter(r=>r.selectorText?.split(',').map(s=>s.trim()).includes(selecteur)&&r.style.getPropertyValue(nom)).at(-1)?.style.getPropertyValue(nom);
   assert.equal(valeur('.doc .deux','grid-template-columns'),'1fr 1fr');
   if(largeur<=640)assert.equal(valeur('.grille.g3','grid-template-columns'),'1fr');
   if(largeur<=960)assert.equal(valeur('.btn','min-height'),'44px');
   console.log('CSS',largeur,'OK');
 }
 for(const onglet of ['clients','vehicules','documents','compta','aujourdhui']){click('[data-vue="'+onglet+'"]');console.log(onglet,'OK')}
 click('#mGuide');assert.equal($('#guideDepart').hidden,false);assert.equal($('#guideDepart').querySelectorAll('.mgp-etapes button').length,4);
 click('#mHistorique');await wait();assert.ok($('.mgp-dialogue[open]'));click('.mgp-bas button');await wait();
 click('[data-vue="clients"]');click('#liste [data-action="ouvrir"]');click('#btnSupprimer');assert.ok($('.mgp-dialogue[open]'));click('.mgp-bas button');await wait();assert.ok($('#dlgClient').open);$('#dlgClient').close('annuler');await wait();
 click('[data-vue="documents"]');
 const choix=$('#docVehicule');choix.selectedIndex=1;choix.dispatchEvent(new w.Event('change'));
 click('[data-doc="brouillon"]');assert.match($('#feuille').textContent,/BROUILLON/);
 $('#dlgApercu').close();await wait();
 // Le moteur de rendu canvas n'existe pas dans jsdom. Seul le stockage est testé ici.
 w.creerPdf=async html=>new w.Blob(['%PDF-1.4 ',html],{type:'application/pdf'});
 click('[data-doc="facture"]');await wait();
 assert.match($('.mgp-dialogue[open]').textContent,/Valider la facture/);
 click('.mgp-bas .primaire');await wait();
 assert.match($('#feuille').textContent,/TEST-F/);assert.ok($('#dlgApercu').open);
 $('#dlgApercu').close();await wait();
 console.log('Brouillon et validation de facture test OK');
 click('#creerAvoir');await wait();
 $('.mgp-dialogue[open] input').value='Retour du véhicule';
 click('.mgp-bas .mgp-danger');await wait();
 assert.match($('#feuille').textContent,/Avoir intégral/);
 assert.match($('#feuille').textContent,/TEST-F/);
 $('#dlgApercu').close();await wait();
 click('#piecesDocuments');await wait();
 assert.equal($('.pieces-liste').children.length,2);
 const ajout=$('.mgp-contenu input[multiple]');
 const image=new w.File([fs.readFileSync(path+'icon-192.png')],'photo.png',{type:'image/png'});
 Object.defineProperty(ajout,'files',{value:[image]});
 await ajout.onchange();await wait();
 assert.equal($('.pieces-liste').children.length,3);
 click('.mgp-bas button');await wait();
 click('[data-vue="compta"]');
 assert.match($('#comptaVentes').textContent,/TEST-A/);
 console.log('Avoir et stockage local des trois pièces OK');
 const base=snapshot();
 click('#mTestReset');await wait();click('.mgp-bas .mgp-danger');await wait();
 assert.equal(JSON.parse(w.localStorage.getItem('eas-vehicules-test')).some(v=>v.avoir),false);
 w.close();
 for(const id of ['karim','nadia']){
   const e=await init(id,base);
   assert.equal(e.$('.bilan-jour'),null);
   assert.equal(e.$('[data-vue="compta"]').hidden,id==='karim');
   e.click('[data-vue="vehicules"]');e.click('#listeV [data-action="ouvrirV"]');
   assert.ok(e.$('#formVehicule').elements.prixVente.value);
   assert.equal(!!e.$('#formVehicule').elements.prixAchat.value,id==='nadia');
   console.log(id,'OK');e.w.close();
 }
 const sam=await init('sam',base);
 sam.click('[data-vue="vehicules"]');sam.click('#listeV [data-action="ouvrirV"]');
 const form=sam.$('#formVehicule');
 assert.equal(form.elements.prixVente.value,'');assert.equal(form.elements.prixAchat.value,'');
 form.elements.km.value='12345';sam.$('#dlgVehicule').close('ok');await wait();
 const maj=sam.snapshot();sam.w.close();
 const proprio=await init(null,maj);proprio.click('#mHistorique');await wait();
 console.log('Journal du propriétaire chargé');
 assert.match(proprio.$('.mgp-journal').textContent,/Sam/);
 proprio.w.close();
 assert.equal(errors.length,0);
 await verifierReprise();assert.equal(errors.length,0);
 console.log('Parcours OK');process.exit(0);
})().catch(e=>{console.error(e);process.exit(1)})
// Deux navigateurs simulés, chacun avec son propre stockage. Tous les services sont simulés en mémoire.
async function verifierReprise(){
 const {DatabaseSync}=require('node:sqlite');
 const db=new DatabaseSync(':memory:');
 for(const f of fs.readdirSync(path+'verificateur/schema').sort())db.exec(read('verificateur/schema/'+f));
 const prepare=(sql,args=[])=>({
  bind:(...values)=>prepare(sql,values), first:async()=>db.prepare(sql).get(...args),
  run:async()=>db.prepare(sql).run(...args),all:async()=>({results:db.prepare(sql).all(...args)})
 });
 const env={DB:{prepare,batch:async l=>Promise.all(l.map(x=>x.run()))},MAIL_URL:'https://mail.invalid/'};
 const worker=(await import('../worker.js')).default;
 const email='garage@example.test';
 db.prepare('INSERT INTO offerts(email,cree) VALUES(?,0)').run(email);
 let courrier;
 global.fetch=async (url,options)=>{
   assert.equal(url,env.MAIL_URL);courrier=JSON.parse(options.body);return Response.json({ok:true});
 };
 const transport=(url,options)=>worker.fetch(new Request(url,options),env);
 const poster=async(chemin,corps)=>(await transport('https://garage.invalid'+chemin,{method:'POST',body:JSON.stringify(corps)})).json();
 assert.ok((await poster('/licence/code',{email})).ok);
 const licence=await poster('/licence/activer',{email,code:courrier.code});
 assert.ok(licence.preuve);
 assert.ok(licence.ok);
 const vierge=()=>init(null,{'mgp-licence':JSON.stringify({...licence,email,verifieLe:new Date().toISOString()}),'mgp-bienvenue':'1'},transport);
 async function connecter(app) {
  app.$('#syncEmail').value=email;app.click('#syncEnvoyer');await wait();
  assert.ok(courrier.code);app.$('#syncCode').value=courrier.code;app.click('#syncValider');await wait();
  assert.ok(app.eval('syncConnecte()'));
 }
 const a=await vierge(),b=await vierge();
 a.click('#mGuide');assert.ok(a.$('#dlgSociete').open);
 const f=a.$('#formSociete').elements;
 f.nom.value='Garage fictif';f.adresse.value='1 rue de Test';f.siret.value='00000000000000';
 a.$('#dlgSociete').close('ok');await wait();
 assert.ok(a.$('#guideDepart .mgp-etapes button').classList.contains('fait'));
 await connecter(a);
 a.eval("clients.push({id:'c101',nom:'Client fictif',tel:'',historique:[]});enregistrer()");
 await a.eval('syncMaintenant()');
 await connecter(b);
 assert.equal(b.eval("clients[0].nom"),'Client fictif');
 b.eval("clients[0].ville='Lyon';enregistrer()");
 await b.eval('syncMaintenant()');
 await a.eval('syncMaintenant()');
 assert.equal(a.eval('clients[0].ville'),'Lyon');
 console.log('Synchronisation aller-retour OK');
 const copie=await a.eval('COFFRE.protegerSauvegarde(contenuSauvegarde())');
 assert.ok(!copie.includes('Client fictif'));
 const c=await vierge();
 c.w.copie=copie;
 let securite=false;
 c.w.telecharger=(nom,contenu)=>{securite=nom.startsWith('avant-restauration-') && JSON.parse(contenu).protegee;};
 const saisie=c.$('#fichierRestaurer');
 Object.defineProperty(saisie,'files',{value:[{text:async()=>copie}]});
 saisie.dispatchEvent(new c.w.Event('change'));
 await wait();
 c.$('#cofFichierMdp').value='Test-fictif-2026';
 c.$('#cofFichier').dispatchEvent(new c.w.Event('submit',{cancelable:true}));
 for(let n=0;n<40&&!c.$('.mgp-choix button');n++)await wait();
 c.click('.mgp-choix button');await wait();
 c.click('.mgp-dialogue[open] .mgp-bas .primaire');
 for(let n=0;n<40&&c.eval('restaurationEnCours');n++)await wait();
 assert.ok(securite);
 assert.equal(c.eval('clients[0].ville'),'Lyon');
 assert.ok(await c.eval('COFFRE.toutRange()'));
 console.log('Restauration complète sur appareil vierge et copie de sécurité OK');
 const piece={id:'fic1',nom:'Piece fictive',type:'application/pdf',url:'data:application/pdf;base64,JVBERi0xLjQ='};
 c.w.piece=piece;
 await c.eval("COFFRE.modifierDossier('v1',()=>[window.piece])");
 assert.equal((await c.eval("COFFRE.lireDossier('v1')"))[0].nom,piece.nom);
 console.log('Lecture dossier chiffré OK');
 for(const x of [a,b,c])x.w.close();
 db.close();
}
