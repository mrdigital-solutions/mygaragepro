import fs from 'node:fs';
import vm from 'node:vm';
import assert from 'node:assert/strict';
import test from 'node:test';

function partie(f,a,b) {
  const s=fs.readFileSync(new URL('../'+f,import.meta.url),'utf8');
  const i=s.indexOf(a), j=s.indexOf(b,i);
  assert.ok(i>=0 && j>i,a);
  return s.slice(i,j)+'\n';
}
test('5 000 clients et 1 000 véhicules : listes, pagination, recherche et suggestions',()=>{
  const clients = Array.from({length:5000},(_,i)=>({id:'c'+i,nom:'Client'+String(i).padStart(4,'0'),prenom:'Exemple',type:'acheteur',vehicule:'Peugeot '+(200+i%12),prix:14000}));
  const stock = Array.from({length:1000},(_,i)=>({id:'v'+i,statut:'en-vente',marque:'Peugeot',modele:String(200+i%12),prixAchat:7000,prixVente:10500,immat:'TEST'+i,dateAchat:'2026-01-02',vendeurId:'c'+i}));
  const noeud=()=>({dataset:{},children:[],value:'',append(...elements){this.children=elements;},scrollIntoView(){},querySelector(){}});
  const dom={}, $=id=>dom[id] ||= noeud();
  const code=partie('app.js','const aujourdhui =','function toast')+
    partie('app.js','const prixFr =','/* ---------- Fiche client')+
    partie('vehicules.js','const CLE_V =','/* ---------- Fiche véhicule')+
    ';({rendre,rendreVehicules,acheteursInteresses,profilsAcheteurs})';
  const api=vm.runInNewContext(code,{clients,depenses:[],filtre:'tous',MODE_TEST:true,ic:()=>'',COFFRE:{droit:()=>true},
    localStorage:{getItem:()=>JSON.stringify(stock)},document:{createElement:noeud},$});
  const mesurer=(libelle,fn)=>{
    const t=performance.now();fn();console.log(libelle,Math.round(performance.now()-t),'ms (calcul et HTML, hors affichage navigateur)');
  };
  mesurer('Clients',api.rendre);
  assert.equal(($('#liste').innerHTML.match(/data-id=/g)||[]).length,50);
  $('#liste').children[0].children[2].onclick();
  assert.match($('#liste').innerHTML,/data-id="c50"/);
  $('#recherche').value='Client4999';
  api.rendre();
  assert.match($('#liste').innerHTML,/data-id="c4999"/);
  $('#recherche').value='';
  mesurer('Stock',api.rendreVehicules);
  assert.equal(($('#listeV').innerHTML.match(/data-id=/g)||[]).length,24);
  const nombre=api.acheteursInteresses(stock[0],api.profilsAcheteurs(),true);
  assert.equal(nombre,417);
  assert.equal(api.acheteursInteresses(stock[0]).length,nombre);
  $('#recherche').value='TEST999';
  mesurer('Recherche véhicule',api.rendreVehicules);
  assert.match($('#listeV').innerHTML,/data-id="v999"/);
});