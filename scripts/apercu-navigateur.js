'use strict';
const fs = require('node:fs');
const http = require('node:http');
const path = require('node:path');
// Apercu de l'interface dans un navigateur, sans Electron et sans base.
// Sert a montrer et a verifier les ecrans ; les donnees sont simulees en
// memoire et repartent a zero a chaque rechargement.
const racine = path.resolve(__dirname, '..');
const rendu = path.join(racine, 'src', 'rendu');
const assets = path.join(racine, 'assets');
const metier = path.join(racine, 'src', 'metier');
const port = Number(process.env.PORT || 4173);

const mime = (f) => f.endsWith('.html') ? 'text/html; charset=utf-8'
  : f.endsWith('.js') ? 'text/javascript; charset=utf-8'
  : f.endsWith('.css') ? 'text/css; charset=utf-8'
  : f.endsWith('.woff2') ? 'font/woff2'
  : f.endsWith('.svg') ? 'image/svg+xml'
  : f.endsWith('.png') ? 'image/png' : 'application/octet-stream';

const graphiquesSrc = fs.readFileSync(path.join(racine, 'src', 'metier', 'graphiques.js'), 'utf8');
const politiqueSrc = fs.readFileSync(path.join(racine, 'src', 'metier', 'mot-de-passe.js'), 'utf8');
const shimPolitique = '(function(){var module={exports:{}};var exports=module.exports;'
  + politiqueSrc.replace("'use strict';", '') + ';window.__politique=module.exports;})();';
const avatarsSrc = fs.readFileSync(path.join(racine, 'src', 'metier', 'avatars.js'), 'utf8');
const shimAvatars = '(function(){var module={exports:{}};var exports=module.exports;var require=function(){return {};};'
  + avatarsSrc.replace("'use strict';", '') + ';window.__avatars=module.exports;})();';
const shimGraphiques = '(function(){var module={exports:{}};var exports=module.exports;'
  + graphiquesSrc.replace("'use strict';", '') + ';window.__graphiques=module.exports;})();';
const ventilationSrc = fs.readFileSync(path.join(racine, 'src', 'metier', 'ventilation.js'), 'utf8');
const shimVentilation = '(function(){var module={exports:{}};var exports=module.exports;'
  + ventilationSrc.replace("'use strict';", '') + ';window.__ventilation=module.exports;})();';

const serie = (() => {
  const out = []; const base = new Date('2026-09-21T12:00:00Z');
  const montants = [0, 42000, 58000, 31000, 0, 76000, 91000, 64000, 23000, 88000, 102000, 47000, 69000, 135000];
  for (let i = 13; i >= 0; i--) {
    out.push({ date: new Date(base.getTime() - i * 86400000).toISOString().slice(0, 10), total: montants[13 - i], tickets: Math.round(montants[13 - i] / 7000) });
  }
  return out;
})();

const bridge = `(() => {
const G = window.__graphiques;
const ok = (v) => Promise.resolve({ ok: true, valeur: v });
const u = { id:1, nom:'Administrateur CIV', identifiant:'CIV', role:'administrateur', roleLibelle:'Administrateur',
  permissions:['dashboard:lire','vente:encaisser','vente:annuler','vente:retour','achats:lire','achats:gerer','rapports:benefices','rapports:exports','audit:lire','stock:lire','stock:mouvement','inventaire:gerer','articles:lire','articles:gerer','clients:lire','clients:gerer','fournisseurs:lire','fournisseurs:gerer','caisse:journal','caisse:gerer','parametres:gerer','utilisateurs:gerer','base:gerer'] };
const parametres = { 'boutique.nom':'KS-MARKET','boutique.adresse':'Abidjan','boutique.telephone':'+225 00 00 00 00','boutique.numeroContribuable':'DEMO','tva.taux_par_defaut':'18','impression.largeur_mm':'58','impression.taille_police':'12','impression.mode':'texte','impression.silencieuse':'non','securite.verrouillage_minutes':'10',
  'activite.mode':'restaurant','restaurant.familles_bar':'Bieres, Sucreries, Boissons, Eaux, Vins, Alcools',
  'restaurant.tables':'Table 1-12' };
const articles = [
 {id:1,reference:'RIZ-25',designation:'Riz parfume sac 25 kg',prixUnitaire:15000,tauxTva:18,stock:30,seuilAlerte:5,codeBarres:'6180000000012',piecesParCarton:1,prixAchatPiece:12000,ventePiece:true,venteCarton:false,actif:true,stockLibelle:'30 pieces',conditionnement:'Piece'},
 {id:2,reference:'EAU-50',designation:'Eau minerale 50 cl',prixUnitaire:250,tauxTva:18,stock:126,seuilAlerte:24,codeBarres:'6180000000029',piecesParCarton:12,prixCarton:2800,prixAchatPiece:175,prixAchatCarton:2100,ventePiece:true,venteCarton:true,actif:true,stockLibelle:'10 cartons + 6 pieces',conditionnement:'Carton de 12'},
 {id:3,reference:'HUILE-1L',designation:'Huile vegetale 1 L',prixUnitaire:1200,tauxTva:18,stock:8,seuilAlerte:10,codeBarres:'6180000000036',piecesParCarton:12,prixCarton:13500,prixAchatPiece:900,prixAchatCarton:10800,ventePiece:true,venteCarton:true,actif:true,stockLibelle:'8 pieces',conditionnement:'Carton de 12'}];
articles.push(
 {id:4,reference:'BRO-MER',designation:'Brochette de merou',prixUnitaire:4000,tauxTva:18,stock:0,seuilAlerte:0,piecesParCarton:1,ventePiece:true,venteCarton:false,actif:true,suiviStock:false,categorie:'Brouchette',stockLibelle:'a la demande',conditionnement:'Piece'},
 {id:5,reference:'KED-POU',designation:'Kedjenou de poulet',prixUnitaire:6000,tauxTva:18,stock:0,seuilAlerte:0,piecesParCarton:1,ventePiece:true,venteCarton:false,actif:true,suiviStock:false,categorie:'Kedjenou & Braise',stockLibelle:'a la demande',conditionnement:'Piece'},
 {id:6,reference:'ESC-BRA',designation:'Escargot braise',prixUnitaire:6000,tauxTva:18,stock:0,seuilAlerte:0,piecesParCarton:1,ventePiece:true,venteCarton:false,actif:true,suiviStock:false,categorie:'Kedjenou & Braise',stockLibelle:'a la demande',conditionnement:'Piece'},
 {id:7,reference:'BIE-33',designation:'Biere 33 Export 65 cl',prixUnitaire:1500,tauxTva:18,stock:96,seuilAlerte:24,piecesParCarton:12,prixCarton:17000,prixAchatPiece:1100,ventePiece:true,venteCarton:true,actif:true,categorie:'Bieres',stockLibelle:'8 cartons',conditionnement:'Carton de 12'},
 {id:8,reference:'SUC-COC',designation:'Sucrerie cola 50 cl',prixUnitaire:700,tauxTva:18,stock:60,seuilAlerte:12,piecesParCarton:12,prixAchatPiece:450,ventePiece:true,venteCarton:false,actif:true,categorie:'Sucreries',stockLibelle:'60 pieces',conditionnement:'Piece'});

const dash = { date:'2026-09-21',
 caisse:{ouverte:true,session:{fondOuverture:50000},resume:{totalTheorique:185000}},
 ventes:{total:135000,nombre:18,credit:25000,encaisse:110000,parMode:[{mode:'especes',nombre:9,total:65000},{mode:'mobile',nombre:5,total:33000},{mode:'carte',nombre:2,total:12000},{mode:'credit',nombre:2,total:25000}]},
 rentabilite:{margeNette:36500,tauxMarge:27},
 resultat:{du:'2026-09-21',au:'2026-09-21',chiffreAffaires:135000,coutMarchandises:38500,ventesSansCoutAchat:62000,
  depenses:{total:52000,matiere:39000,fonctionnement:13000,lignes:[]},resultat:44500,taux:33}, clients:{solde:25000,nombre:1}, fournisseurs:{solde:80000,nombre:1}, achats:{total:92000,nombre:2},
 stock:{alertes:[articles[2]],rupture:0,valorisation:{valeurAchat:524000,valeurVente:719500,unitesStock:164,margePotentielle:195500}},
 proprietaire:{mois:{ventes:2750000,tickets:385,encaisse:2510000,credit:240000,margeNette:742000,tauxMarge:27},
  resultatMois:{du:'2026-09-01',au:'2026-09-21',chiffreAffaires:2750000,coutMarchandises:812000,ventesSansCoutAchat:1230000,
   depenses:{total:1045000,matiere:792000,fonctionnement:253000,lignes:[]},resultat:893000,taux:32.5},stock:{valeurAchat:524000,valeurVente:719500,unitesStock:164,margePotentielle:195500},netCredits:-55000},
 topArticles:[{designation:'Riz parfume sac 25 kg',quantite:5,total:75000},{designation:'Eau minerale 50 cl',quantite:42,total:10500},{designation:'Huile vegetale 1 L',quantite:8,total:9600},{designation:'Savon de Marseille',quantite:14,total:4550},{designation:'Pain',quantite:20,total:4000}],
 serieVentes: ${JSON.stringify(serie)} };
const rolesDemo = [
 {code:'administrateur',libelle:'Administrateur',description:'Acces total : donnees, comptes, base, reglages.'},
 {code:'gerant',libelle:'Gerant',description:'Pilote la boutique au quotidien, sans comptes ni base systeme.'},
 {code:'caissier',libelle:'Caissier',description:'Encaisse et consulte ses ventes.'},
 {code:'stock',libelle:'Magasinier',description:'Stock, inventaires et receptions.'},
 {code:'comptable',libelle:'Comptable',description:'Rapports, exports et suivi des reglements.'}];

const comptesDemo = [
 {id:1,identifiant:'civ',nom:'Administrateur CIV',role:'administrateur',roleLibelle:'Administrateur',actif:true,avatar:'av-01',initiales:'AC',doitChangerMotDePasse:false},
 {id:2,identifiant:'awa',nom:'Awa Kone',role:'caissier',roleLibelle:'Caissier',actif:true,avatar:'av-12',initiales:'AK',doitChangerMotDePasse:false},
 {id:3,identifiant:'kouassi',nom:'Kouassi Yao',role:'gerant',roleLibelle:'Gerant',actif:true,avatar:'av-09',initiales:'KY',doitChangerMotDePasse:false},
 {id:4,identifiant:'mariam',nom:'Mariam Traore',role:'stock',roleLibelle:'Magasinier',actif:false,avatar:'av-15',initiales:'MT',doitChangerMotDePasse:false}];

const fmt = (m) => new Intl.NumberFormat('fr-FR').format(Math.round(Number(m)||0)) + ' F';
const panier = (lignes, o={}) => { const c=(lignes||[]).map(l=>{const q=+l.quantite||0,pu=+(l.prixUnitaire||0),r=+(l.remisePourcent||0);const t=Math.round(pu*q*(1-r/100));return {...l,totalTtc:t,totalHt:Math.round(t/1.18),totalTva:t-Math.round(t/1.18)};});
 const brut=c.reduce((s,l)=>s+(+l.prixUnitaire||0)*(+l.quantite||0),0); const rg=Math.round(brut*((+o.remiseGlobalePourcent||0)/100));
 const ttc=Math.max(0,c.reduce((s,l)=>s+l.totalTtc,0)-rg); return {lignes:c,totalBrut:brut,remise:rg,totalTtc:ttc,totalHt:Math.round(ttc/1.18),totalTva:ttc-Math.round(ttc/1.18)};};
const vente = {id:1,numero:'V-DEMO-0001',dateVente:'2026-09-21T10:00:00Z',utilisateurNom:'Administrateur CIV',totalBrut:17800,remise:0,totalTtc:17800,totalHt:15085,totalTva:2715,modePaiement:'especes',montantRecu:20000,monnaieRendue:2200,annulee:false,
 lignes:[{id:1,articleId:2,reference:'EAU-50',designation:'Eau minerale 50 cl',prixUnitaire:2800,quantite:1,uniteVente:'carton',facteurStock:12,tauxTva:18,remisePourcent:0,totalTtc:2800},{id:2,articleId:1,reference:'RIZ-25',designation:'Riz parfume sac 25 kg',prixUnitaire:15000,quantite:1,uniteVente:'piece',facteurStock:1,tauxTva:18,remisePourcent:0,totalTtc:15000}]};

/* --- Tables ouvertes ------------------------------------------------------
   Etat reel tenu en memoire : ouvrir, renommer (changer de table), ajouter,
   separer, envoyer en cuisine, encaisser. C'est ce qui manquait a l'apercu :
   sans lui, le bouton « Changer de table » ne pouvait rien faire. */
const Salle = {
  suite: 0,
  notes: [],
  BAR: ['bieres','sucreries','boissons','eaux','vins','alcools'],
  article(ref) { return articles.find((a) => a.reference === ref || a.id === ref); },
  totaux(note) {
    const ttc = note.lignes.reduce((s, l) => s + l.prixUnitaire * l.quantite, 0);
    note.totalTtc = ttc;
    note.totalHt = Math.round(ttc / 1.18);
    note.totalTva = ttc - note.totalHt;
    note.nombreArticles = note.lignes.reduce((s, l) => s + l.quantite, 0);
    note.aEnvoyer = note.lignes.reduce((s, l) => s + Math.max(0, l.quantite - (l.quantiteEnvoyee || 0)), 0);
    return note;
  },
  trouver(id) {
    const note = this.notes.find((n) => n.id === Number(id));
    if (!note) throw new Error('Note introuvable.');
    return note;
  },
  libelleLibre(nom, saufId) {
    const propre = String(nom || '').trim();
    if (!propre) throw new Error('Donnez un nom a la note.');
    const pris = this.notes.some((n) => n.statut === 'ouverte' && n.id !== saufId
      && n.libelle.toLowerCase() === propre.toLowerCase());
    if (pris) throw new Error('Une table porte deja ce nom.');
    return propre;
  },
  ouvrir(libelle, table) {
    const nom = this.libelleLibre(libelle);
    this.suite += 1;
    const note = { id: this.suite, numero: 'T-' + String(this.suite).padStart(4, '0'), libelle: nom,
      table: String(table || nom).trim(), statut: 'ouverte', ouverteLe: new Date().toISOString(),
      ouverteParNom: u.nom, lignes: [] };
    this.notes.push(note);
    return this.totaux(note);
  },
  // Plusieurs clients sur la meme table : le deuxieme groupe recoit un nom
  // d'addition distinct, sans qu'on ait rien a saisir.
  ouvrirSurTable(table, libelle) {
    const place = String(table || '').trim();
    if (!place) throw new Error('Donnez un nom a la table.');
    const assis = this.notes.filter((n) => n.statut === 'ouverte'
      && String(n.table || n.libelle).toLowerCase() === place.toLowerCase());
    const nom = String(libelle || '').trim()
      || (assis.length === 0 ? place : place + ' - Client ' + (assis.length + 1));
    return this.ouvrir(nom, place);
  },
};

const repondre = (traitement) => { try { return ok(traitement()); } catch (e) { return Promise.resolve({ ok: false, erreur: e.message }); } };

window.caisse = {
 notes:{
  lister:({statut}={})=>ok(Salle.notes.filter(n=>!statut||n.statut===statut).map(n=>Salle.totaux(n))),
  lire:({id})=>repondre(()=>Salle.totaux(Salle.trouver(id))),
  ouvrir:({libelle,table})=>repondre(()=>Salle.ouvrir(libelle,table)),
  ouvrirSurTable:({table,libelle})=>repondre(()=>Salle.ouvrirSurTable(table,libelle)),
  renommer:({id,libelle})=>repondre(()=>{const n=Salle.trouver(id);n.libelle=Salle.libelleLibre(libelle,n.id);return Salle.totaux(n);}),
  ajouterLigne:({id,reference,quantite,uniteVente})=>repondre(()=>{
    const n=Salle.trouver(id); const a=Salle.article(reference);
    if(!a) throw new Error('Article introuvable.');
    const prix = uniteVente==='carton' ? (a.prixCarton||a.prixUnitaire*(a.piecesParCarton||1)) : a.prixUnitaire;
    const existante = n.lignes.find(l=>l.reference===a.reference && (l.uniteVente||'piece')===(uniteVente||'piece'));
    if(existante) existante.quantite += Number(quantite)||1;
    else n.lignes.push({id:Date.now()+n.lignes.length,articleId:a.id,reference:a.reference,designation:a.designation,
      prixUnitaire:prix,quantite:Number(quantite)||1,uniteVente:uniteVente||'piece',facteurStock:uniteVente==='carton'?(a.piecesParCarton||1):1,
      tauxTva:a.tauxTva,remisePourcent:0,categorie:a.categorie,quantiteEnvoyee:0});
    return Salle.totaux(n);}),
  changerQuantite:({id,ligneId,quantite})=>repondre(()=>{const n=Salle.trouver(id);
    const i=n.lignes.findIndex(l=>l.id===ligneId);
    if(i>=0){ if(Number(quantite)<=0) n.lignes.splice(i,1); else n.lignes[i].quantite=Number(quantite); }
    return Salle.totaux(n);}),
  retirerLigne:({id,ligneId})=>repondre(()=>{const n=Salle.trouver(id);
    n.lignes=n.lignes.filter(l=>l.id!==ligneId);return Salle.totaux(n);}),
  scinder:({id,libelle,parts})=>repondre(()=>{
    const source=Salle.trouver(id); const cible=Salle.ouvrir(libelle);
    for(const part of (parts||[])){ const l=source.lignes.find(x=>x.id===part.ligneId); if(!l) continue;
      const q=Math.min(l.quantite,Number(part.quantite)||0); if(q<=0) continue;
      l.quantite-=q; cible.lignes.push({...l,id:Date.now()+cible.lignes.length,quantite:q}); }
    source.lignes=source.lignes.filter(l=>l.quantite>0);
    Salle.totaux(source); return Salle.totaux(cible);}),
  addition:({id})=>repondre(()=>{Salle.trouver(id);return {imprime:true,mode:'texte'};}),
  envoyer:({id})=>repondre(()=>{const n=Salle.trouver(id);
    const postes=[]; let bar=0,cuisine=0;
    for(const l of n.lignes){ const reste=l.quantite-(l.quantiteEnvoyee||0); if(reste<=0) continue;
      if(Salle.BAR.includes(String(l.categorie||'').toLowerCase())) bar+=reste; else cuisine+=reste;
      l.quantiteEnvoyee=l.quantite; }
    if(cuisine>0) postes.push({poste:'cuisine',articles:cuisine});
    if(bar>0) postes.push({poste:'bar',articles:bar});
    Salle.totaux(n); return {postes};}),
  encaisser:({id})=>repondre(()=>{const n=Salle.trouver(id);n.statut='encaissee';n.fermeeLe=new Date().toISOString();
    return {note:n,vente:{...vente,totalTtc:n.totalTtc}};}),
  annuler:({id})=>repondre(()=>{const n=Salle.trouver(id);n.statut='annulee';return n;}),
  enCours:()=>ok(Salle.notes.filter(n=>n.statut==='ouverte').length)},
 bases:{
  lister:()=>ok({active:{chemin:'demo/caisse.db',dossier:'demo',fichier:'caisse.db',mode:'local',reseau:false,source:'locale'},
    dossier:'Documents/Ivoire-Gestion/bases',
    bases:[{nom:'caisse',chemin:'demo/caisse.db',existe:true,active:true},
           {nom:'maquis essai',chemin:'demo/maquis-essai.db',existe:true,active:false}]}),
  nouvelle:()=>Promise.resolve({ok:false,erreur:"L'apercu navigateur ne cree pas de fichier : utilisez le logiciel installe."}),
  ouvrir:()=>Promise.resolve({ok:false,erreur:"L'apercu navigateur n'ouvre pas de fichier : utilisez le logiciel installe."}),
  basculer:()=>Promise.resolve({ok:false,erreur:"Changer de base demande un redemarrage : utilisez le logiciel installe."}),
  oublier:()=>ok({bases:[]})},
 session:{etat:()=>ok({premiereOuverture:false,utilisateur:null,boutique:{nom:parametres['boutique.nom'],adresse:parametres['boutique.adresse'],telephone:parametres['boutique.telephone'],numeroContribuable:parametres['boutique.numeroContribuable']},roles:rolesDemo,
    logiciel:{nom:'Ivoire-Gestion',version:'0.1.0',concepteur:'Franck KONHI',titreConcepteur:'Specialiste systeme de gestion, consultant SAGE'}}),
  creerAdministrateur:()=>ok(u),
  connexion:({identifiant,motDePasse}={})=>(String(identifiant).toUpperCase()==='CIV'&&String(motDePasse).toUpperCase()==='CIV')?ok(u):Promise.resolve({ok:false,erreur:'Utilisez CIV / CIV.'}),
  deconnexion:()=>ok(true),
  verrouillage:()=>ok({minutes:10}),
  verrouiller:()=>ok(true),
  comptes:()=>ok({comptes:comptesDemo.filter(c=>c.actif).map(c=>({identifiant:c.identifiant,nom:c.nom,
      prenom:window.__avatars.prenom(c.nom),initiales:window.__avatars.initiales(c.nom),
      avatar:c.avatar,role:c.role,roleLibelle:c.roleLibelle})),
    portraits:window.__avatars.catalogue()})},
 motDePasse:{problemes:(v,c)=>window.__politique.problemes(v,c),force:(v,c)=>window.__politique.force(v,c),longueurMin:window.__politique.LONGUEUR_MIN},
 parametres:{lire:()=>ok(parametres),ecrire:(v)=>{Object.assign(parametres,v||{});return ok(parametres);}},
 tableauDeBord:{lire:()=>ok(dash)},
 clotures:(() => {
  // Demonstration : une periode deja arretee, et de quoi en arreter d'autres.
  const totauxDemo=(du,au)=>({ventesPeriode:1850000,chiffreAffairesStocke:720000,coutMarchandises:468000,
    margeStock:252000,ventesSansAchatConnu:0,
    depenses:{total:690000,matiere:521000,fonctionnement:169000,lignes:[]},
    resultat:1850000-468000-690000,taux:37.4,affectations:42});
  const affectationsDemo=[
   {venteNumero:'V-0184',dateVente:'2026-08-14',achatNumero:'ACH-20260801-0001',dateAchat:'2026-08-01',reference:'FLAG',designation:'Flag 60 cl',quantiteStock:24,coutUnitaire:650,cout:15600,chiffreAffaires:24000,benefice:8400},
   {venteNumero:'V-0191',dateVente:'2026-08-16',achatNumero:'ACH-20260801-0001',dateAchat:'2026-08-01',reference:'FLAG',designation:'Flag 60 cl',quantiteStock:12,coutUnitaire:650,cout:7800,chiffreAffaires:12000,benefice:4200},
   {venteNumero:'V-0203',dateVente:'2026-08-21',achatNumero:'ACH-20260810-0002',dateAchat:'2026-08-10',reference:'EAU50',designation:'Eau minerale 50 cl',quantiteStock:48,coutUnitaire:150,cout:7200,chiffreAffaires:12000,benefice:4800}];
  const parAchatDemo=[
   {achatNumero:'ACH-20260801-0001',dateAchat:'2026-08-01',quantiteStock:36,cout:23400,chiffreAffaires:36000,benefice:12600,ventes:2},
   {achatNumero:'ACH-20260810-0002',dateAchat:'2026-08-10',quantiteStock:48,cout:7200,chiffreAffaires:12000,benefice:4800,ventes:1}];
  let suite=2;
  const periodes=[{id:1,numero:'CLO-202608-001',du:'2026-08-01',au:'2026-08-31',statut:'fermee',methode:'fifo',
    clotureLe:'2026-09-01T08:15:00',note:'Mois d aout',totaux:totauxDemo('2026-08-01','2026-08-31')}];
  const detail=(p)=>({...p,affectations:p.statut==='fermee'?affectationsDemo:[],parAchat:p.statut==='fermee'?parAchatDemo:[]});
  return {
   lister:()=>ok(periodes.slice().sort((a,b)=>b.du.localeCompare(a.du))),
   lire:({id})=>ok(detail(periodes.find(p=>p.id===id)||periodes[0])),
   periodeDe:({date})=>ok(periodes.find(p=>p.statut==='fermee'&&date>=p.du&&date<=p.au)||null),
   apercu:({du,au})=>repondre(()=>{
     const debut=String(du||dash.date).slice(0,10), fin=String(au||debut).slice(0,10);
     if(fin<debut) throw new Error('La date de fin doit suivre la date de debut.');
     const conflit=periodes.find(p=>p.statut==='fermee'&&p.du<=fin&&p.au>=debut);
     const t=totauxDemo(debut,fin);
     return {du:debut,au:fin,methode:'fifo',
       conflit:conflit?{numero:conflit.numero,du:conflit.du,au:conflit.au}:null,
       affectations:affectationsDemo,nombreAffectations:affectationsDemo.length,
       ventesPeriode:t.ventesPeriode,chiffreAffairesStocke:t.chiffreAffairesStocke,
       coutMarchandises:t.coutMarchandises,margeStock:t.margeStock,
       ventesSansAchatConnu:0,lignesSansAchatConnu:0,depenses:t.depenses,resultat:t.resultat,taux:t.taux};}),
   cloturer:({du,au,note})=>repondre(()=>{
     const debut=String(du||dash.date).slice(0,10), fin=String(au||debut).slice(0,10);
     if(periodes.some(p=>p.statut==='fermee'&&p.du<=fin&&p.au>=debut)) throw new Error('La periode chevauche une cloture existante.');
     const p={id:++suite,numero:'CLO-'+debut.slice(0,7).replace('-','')+'-00'+suite,du:debut,au:fin,statut:'fermee',
       methode:'fifo',clotureLe:new Date().toISOString().slice(0,19),note:note||null,totaux:totauxDemo(debut,fin)};
     periodes.push(p); return detail(p);}),
   rouvrir:({id,motif})=>repondre(()=>{
     const p=periodes.find(x=>x.id===id); if(!p) throw new Error('Cloture introuvable.');
     if(!String(motif||'').trim()) throw new Error('Rouvrir une periode cloturee exige un motif obligatoire pour l historique.');
     p.statut='rouverte'; p.rouverteLe=new Date().toISOString().slice(0,19); p.motifReouverture=motif;
     return detail(p);}),
  };})(),
 depenses:(() => {
  const postesDemo=[{code:'vivres',libelle:'Vivres frais',compte:'6022',matiere:true,ordre:1},
   {code:'viande',libelle:'Viande et poisson',compte:'6021',matiere:true,ordre:2},
   {code:'condiments',libelle:'Condiments et epicerie',compte:'6023',matiere:true,ordre:3},
   {code:'boissons',libelle:'Boissons',compte:'6011',matiere:true,ordre:4},
   {code:'energie',libelle:'Gaz, charbon et eau',compte:'6052',matiere:false,ordre:5},
   {code:'emballages',libelle:'Emballages et vaisselle jetable',compte:'6081',matiere:false,ordre:6},
   {code:'transport',libelle:'Transport et manutention',compte:'6141',matiere:false,ordre:7},
   {code:'entretien',libelle:'Entretien et hygiene',compte:'6054',matiere:false,ordre:8},
   {code:'divers',libelle:'Divers',compte:'6058',matiere:false,ordre:9}];
  const V=window.__ventilation;
  const ficheDemo=(numero,libelle,qui,montant,repartition,date)=>({id:numero,numero:numero,dateDepense:date||dash.date,
    libelle:libelle,beneficiaire:qui,modeReglement:'especes',montant:montant,statut:'validee',annulee:false,
    lignes:repartition.map((r,i)=>{const p=postesDemo.find(x=>x.code===r.poste)||postesDemo[8];
      return {id:i+1,poste:p.code,posteLibelle:p.libelle,compte:p.compte,matiere:p.matiere,libelle:libelle,montant:r.montant,automatique:true};})});
  const fiches=[ficheDemo('DEP-0001','tomates gombo piment aubergine','Awa',14000,[{poste:'vivres',montant:14000}]),
   ficheDemo('DEP-0002','poulet et poisson capitaine','Kouassi',22000,[{poste:'viande',montant:22000}]),
   ficheDemo('DEP-0003','bouteille de gaz','Mariam',9500,[{poste:'energie',montant:9500}]),
   ficheDemo('DEP-0004','huile cube maggi sel','Awa',6500,[{poste:'condiments',montant:6500}]),
   ficheDemo('DEP-0005','marche du jour','Awa',18000,[{poste:'vivres',montant:9000},{poste:'viande',montant:6000},{poste:'condiments',montant:3000}])];
  let suite=6;
  const resumer=()=>{const parPoste=new Map();
    for(const f of fiches){if(f.statut!=='validee')continue;
      for(const l of f.lignes){const e=parPoste.get(l.poste)||{code:l.poste,libelle:l.posteLibelle,compte:l.compte,matiere:l.matiere,fiches:0,total:0};
        e.total+=l.montant;e.fiches+=1;parPoste.set(l.poste,e);}}
    const lignes=[...parPoste.values()].sort((a,b)=>b.total-a.total);
    const total=lignes.reduce((s,l)=>s+l.total,0);
    const matiere=lignes.filter(l=>l.matiere).reduce((s,l)=>s+l.total,0);
    return {du:dash.date,au:dash.date,total:total,matiere:matiere,autres:total-matiere,
      lignes:lignes.map(l=>({...l,part:total>0?Math.round(l.total/total*1000)/10:0}))};};
  return {
   postes:()=>ok(postesDemo),
   lister:()=>ok(fiches.slice().reverse()),
   lire:({id})=>ok(fiches.find(f=>f.id===id)||fiches[0]),
   parPoste:()=>ok(resumer()),
   proposer:({montant,libelle})=>repondre(()=>{
     const total=Number(montant)||0;
     if(total<=0) throw new Error('Le montant de la depense doit etre un montant entier superieur a zero.');
     const poste=V.posteDuTexte(libelle||'');
     if(poste) return {origine:'libelle',montant:total,lignes:[{poste:poste,montant:total,libelle:libelle||null,automatique:true}]};
     const resume=resumer();
     if(resume.total>0){const cle=resume.lignes.map(l=>({poste:l.code,part:l.total}));
       return {origine:'habitudes',montant:total,lignes:V.repartir(total,cle).map(l=>({...l,libelle:libelle||null,automatique:true}))};}
     return {origine:'defaut',montant:total,lignes:[{poste:'vivres',montant:total,libelle:libelle||null,automatique:true}]};}),
   ratio:()=>{const r=resumer();const ca=dash.ventes.total;
     const ratio=(ca>0&&r.total>0)?Math.round(r.matiere/ca*1000)/10:null;
     return ok({du:r.du,au:r.au,chiffreAffaires:ca,matiere:r.matiere,autresCharges:r.autres,totalDepenses:r.total,ratio:ratio,
       appreciation:r.total===0?'Aucune depense saisie sur la periode':ratio===null?'Pas encore de vente sur la periode':ratio<=38?'Bon : la matiere reste maitrisee':ratio<=45?'A surveiller : la matiere pese lourd':'Alerte : achats trop chers, portions trop larges ou fuite'});},
   enregistrer:(d)=>repondre(()=>{
     const total=Number(d&&d.montant)||0;
     if(total<=0) throw new Error('Le montant de la depense doit etre un montant entier superieur a zero.');
     const lignes=(d.lignes&&d.lignes.length?d.lignes:[{poste:'vivres',montant:total}]);
     const somme=lignes.reduce((s,l)=>s+(Number(l.montant)||0),0);
     if(somme!==total) throw new Error('La ventilation ne tombe pas juste : '+somme+' F repartis pour '+total+' F payes.');
     const numero='DEP-'+String(suite++).padStart(4,'0');
     const fiche=ficheDemo(numero,d.libelle||'Depense',d.beneficiaire||'',total,lignes.map(l=>({poste:l.poste,montant:Number(l.montant)})));
     fiches.push(fiche);return fiche;}),
   annuler:({id,motif})=>repondre(()=>{
     if(!motif||!String(motif).trim()) throw new Error("L'annulation de la depense exige un motif obligatoire pour l'historique.");
     const f=fiches.find(x=>x.id===id);if(!f) throw new Error('Depense introuvable.');
     f.statut='annulee';f.annulee=true;f.motifAnnulation=String(motif);return f;})};
 })(),
 articles:{lister:()=>ok(articles),chercher:({texte}={})=>ok(articles.filter(a=>!texte||(a.reference+' '+a.designation).toLowerCase().includes(String(texte).toLowerCase()))),parCodeBarres:({code}={})=>ok(articles.find(a=>a.codeBarres===String(code))||null),creer:(a)=>ok({id:9,...a}),modifier:({article})=>ok(article),retirer:()=>ok(true),attribuerCodeInterne:()=>ok('2000000000015'),sousLeSeuil:()=>ok([articles[2]]),categories:()=>ok([...new Set(articles.map(a=>a.categorie).filter(Boolean))].sort())},
 ventes:{enregistrer:({lignes})=>ok({...vente,...panier(lignes||[])}),journal:()=>ok([vente]),parServeur:()=>ok([{utilisateurId:1,nom:'Administrateur CIV',nombre:12,total:92000,credit:25000},
   {utilisateurId:2,nom:'Awa Kone',nombre:6,total:43000,credit:0}]),
  cloture:()=>ok({date:dash.date,totalVentes:135000,nombreVentes:18,totalTheorique:185000,parPaiement:dash.ventes.parMode,ventesAnnulees:0}),lire:()=>ok(vente),retourner:()=>ok({id:1,numero:'RC-1',totalTtc:2500,lignes:[]}),retours:()=>ok([]),annulerRetour:()=>ok({id:1,numero:'RC-1',statut:'annule'}),annuler:()=>ok({...vente,annulee:true})},
 caisseJournee:{etat:()=>ok(dash.caisse),ouvrir:()=>ok(dash.caisse),fermer:()=>ok({fermee:true}),sessions:()=>ok([])},
 clients:{lister:()=>ok([{id:1,nom:'Client Comptoir',telephone:'0700000000',plafondCredit:100000,solde:25000,actif:true}]),creer:(c)=>ok({id:2,...c}),modifier:({client})=>ok(client),retirer:()=>ok(true),creances:()=>ok([{id:1,clientId:1,clientNom:'Client Comptoir',date:dash.date,libelle:'Vente credit',montantInitial:25000,solde:25000,statut:'ouverte'}]),creance:()=>ok({id:1,lignes:[],reglements:[]}),creanceAnterieure:()=>ok({id:2}),regler:()=>ok({id:1,solde:0,statut:'reglee'})},
 fournisseurs:{lister:()=>ok([{id:1,nom:'Grossiste Abidjan',telephone:'0100000000',solde:80000,actif:true}]),creer:(f)=>ok({id:2,...f}),modifier:({fournisseur})=>ok(fournisseur),retirer:()=>ok(true),dettes:()=>ok([{id:1,fournisseurId:1,fournisseurNom:'Grossiste Abidjan',date:dash.date,libelle:'Achat ACH-1',montantInitial:80000,solde:80000,statut:'ouverte'}]),detteAnterieure:()=>ok({id:2}),regler:()=>ok({id:1,solde:0,statut:'reglee'})},
 achats:{lister:()=>ok([{id:1,numero:'ACH-0001',dateAchat:dash.date,fournisseurNom:'Grossiste Abidjan',totalTtc:92000,statut:'valide',modeReglement:'credit',lignes:[]}]),lire:()=>ok({id:1,numero:'ACH-0001',dateAchat:dash.date,fournisseurNom:'Grossiste Abidjan',fournisseurId:1,totalTtc:92000,statut:'valide',modeReglement:'credit',lignes:[{id:1,articleId:2,reference:'EAU-50',designation:'Eau minerale 50 cl',uniteAchat:'carton',quantite:10,prixAchatUnitaire:2100,totalTtc:21000,quantiteRetourable:10}],retours:[]}),enregistrer:()=>ok({id:2,numero:'ACH-0002'}),retourner:()=>ok({id:1,numero:'RF-1'}),retours:()=>ok([]),annulerRetour:()=>ok({id:1,numero:'RF-1',statut:'annule'}),annuler:()=>ok({id:1,statut:'annule'})},
 stock:{lister:()=>ok([{id:1,date:'2026-09-21T09:00:00Z',articleId:2,articleReference:'EAU-50',articleDesignation:'Eau minerale 50 cl',type:'entree',quantite:120,quantiteLibelle:'10 cartons',stockAvant:6,stockApres:126,motif:'Achat ACH-0001',reference:'FAC-1'}]),mouvement:()=>ok({id:1})},
 inventaires:{preparer:()=>ok(articles),enregistrer:()=>ok({id:1,numero:'INV-0001',lignes:[]}),lister:()=>ok([])},
 benefices:{lister:()=>ok({selection:{},facturesDisponibles:[{id:1,numero:'ACH-0001',dateAchat:dash.date,fournisseurNom:'Grossiste Abidjan'}],resume:{factures:1,lignes:2,chiffreAffaires:85000,coutAchat:62000,benefice:23000,margePourcent:27.1},factures:[{achatId:1,numero:'ACH-0001',dateAchat:dash.date,fournisseurNom:'Grossiste Abidjan',lignes:[{reference:'EAU-50',designation:'Eau minerale 50 cl',quantiteStockVendue:42,chiffreAffaires:10500,coutAchat:7350,benefice:3150}]}]})},
 audit:{lister:()=>ok({lignes:[{id:1,dateAction:'2026-09-21T08:00:00Z',utilisateurNom:'Administrateur CIV',action:'connexion',entite:'session',resume:'Connexion'}],total:1,resume:[]})},
 utilisateurs:{roles:()=>ok(rolesDemo),lister:()=>ok(comptesDemo),
  creer:(c)=>{const n={id:comptesDemo.length+1,...c,actif:true,roleLibelle:(rolesDemo.find(r=>r.code===c.role)||{}).libelle||c.role,
    avatar:window.__avatars.avatarParDefaut(c.identifiant||c.nom),initiales:window.__avatars.initiales(c.nom)};
    comptesDemo.push(n);return ok(n);},
  motDePasse:()=>ok(true),
  activer:({id,actif})=>{const c=comptesDemo.find(x=>x.id===id);if(c)c.actif=!!actif;return ok(true);},
  avatar:({id,avatar})=>{const c=comptesDemo.find(x=>x.id===id);if(c)c.avatar=avatar;return ok({id,avatar});},
  role:({id,role})=>{const c=comptesDemo.find(x=>x.id===id);
    if(c){c.role=role;c.roleLibelle=(rolesDemo.find(r=>r.code===role)||{}).libelle||role;}return ok({id,role});}},
 base:{infos:()=>ok({mode:'local',fichier:'caisse.db',chemin:'demo/caisse.db',dossier:'demo',reseau:false}),sauvegardes:()=>ok([{nom:'caisse-2026-09-21.db',date:'2026-09-21T07:00:00Z',chemin:'demo'}]),testerReseau:()=>ok({ok:true,latenceMs:3,integrite:'ok',journal:'delete'}),choisirDossier:()=>ok({annule:true}),retablirLocale:()=>ok({mode:'local'}),sauvegarder:()=>ok({chemin:'demo.db'}),restaurerSauvegarde:()=>ok({annule:true}),redemarrer:()=>ok(true)},
 exports:{csv:()=>ok({dossier:'demo-export',nombreFichiers:6,fichiers:[]})},
 salle:{infos:()=>ok({actif:false,port:0,adresses:[]}),appliquer:()=>ok({actif:false,port:0,adresses:[]})},
 // Ecran client : l'apercu navigateur n'a qu'un seul ecran.
 // Cuisine : le magasin des matieres. L'apercu montre un marche credible -
 // poissons, pondeuses, cabri - pour qu'on juge l'ecran sur du vrai.
 cuisine:(()=>{
  const unites=[{code:'piece',libelle:'Piece',court:'',entiere:true},{code:'kg',libelle:'Kilogramme',court:'kg',entiere:false},{code:'g',libelle:'Gramme',court:'g',entiere:true},{code:'litre',libelle:'Litre',court:'L',entiere:false},{code:'tas',libelle:'Tas',court:'tas',entiere:true},{code:'sac',libelle:'Sac',court:'sac',entiere:true},{code:'carton',libelle:'Carton',court:'carton',entiere:true},{code:'botte',libelle:'Botte',court:'botte',entiere:true}];
  const mat=(id,nom,unite,stock,seuil,prix,etat,etatLibelle,stockLibelle)=>({id,nom,unite,uniteLibelle:(unites.find(u=>u.code===unite)||{}).libelle,stock,stockLibelle,seuilAlerte:seuil,seuilLibelle:String(seuil),prixUnitaire:prix,actif:true,etat,etatLibelle,valeurStock:Math.round(Math.max(0,stock)*prix)});
  const matieres=[
   mat(1,'Poisson','piece',14,5,1200,'assez','En reserve','14'),
   mat(2,'Pondeuse','piece',3,4,2500,'bientot','Bientot fini','3'),
   mat(3,'Escargot','tas',6,2,1500,'assez','En reserve','6 tas'),
   mat(4,'Cabri','kg',4.5,2,3800,'assez','En reserve','4,5 kg'),
   mat(5,'Attieke','kg',0,3,600,'epuise','Fini','0 kg'),
  ];
  const plats=[
   {id:101,reference:'POI-BRA',designation:'Poisson braise',categorie:'Extra',prixVente:3000,coutMatiere:1350,sansFiche:false,portionsPossibles:14,
    marge:{prixVente:3000,coutMatiere:1350,gain:1650,taux:55,perte:false},
    fiche:[{matiereId:1,matiere:'Poisson',unite:'piece',quantite:1,quantiteLibelle:'1',prixUnitaire:1200,cout:1200,stock:14},
           {matiereId:5,matiere:'Attieke',unite:'kg',quantite:0.25,quantiteLibelle:'0,25 kg',prixUnitaire:600,cout:150,stock:0}]},
   {id:102,reference:'CAB-BRA',designation:'Cabri braise',categorie:'Extra',prixVente:5000,coutMatiere:1900,sansFiche:false,portionsPossibles:9,
    marge:{prixVente:5000,coutMatiere:1900,gain:3100,taux:62,perte:false},
    fiche:[{matiereId:4,matiere:'Cabri',unite:'kg',quantite:0.5,quantiteLibelle:'0,5 kg',prixUnitaire:3800,cout:1900,stock:4.5}]},
   {id:103,reference:'ESC-SAU',designation:'Escargot sauce',categorie:'Extra',prixVente:2500,coutMatiere:0,sansFiche:true,portionsPossibles:null,
    marge:{prixVente:2500,coutMatiere:0,gain:2500,taux:null,perte:false},fiche:[]},
  ];
  const mouvements=[
   {id:9,date:'2026-09-21T12:40:00Z',matiereId:1,matiere:'Poisson',unite:'piece',type:'sortie',quantite:-3,quantiteLibelle:'-3',stockApres:14,stockApresLibelle:'14',prixUnitaire:null,cout:null,motif:'Vente V-0007',reference:null,venteId:7,utilisateur:'Awa',annulable:false,annule:false,annuleLe:null,motifAnnulation:null},
   {id:8,date:'2026-09-21T07:10:00Z',matiereId:4,matiere:'Cabri',unite:'kg',type:'entree',quantite:4.5,quantiteLibelle:'+4,5 kg',stockApres:4.5,stockApresLibelle:'4,5 kg',prixUnitaire:3800,cout:17100,motif:'Marche du jour',reference:null,venteId:null,utilisateur:'Patron',annulable:true,annule:false,annuleLe:null,motifAnnulation:null},
   {id:7,date:'2026-09-21T07:05:00Z',matiereId:1,matiere:'Poisson',unite:'piece',type:'entree',quantite:17,quantiteLibelle:'+17',stockApres:17,stockApresLibelle:'17',prixUnitaire:1200,cout:20400,motif:'Marche du jour',reference:null,venteId:null,utilisateur:'Patron',annulable:true,annule:false,annuleLe:null,motifAnnulation:null},
  ];
  const resume=()=>({total:matieres.length,epuisees:1,bientot:1,manquantes:0,valeurStock:matieres.reduce((t,m)=>t+m.valeurStock,0),plats:plats.length,platsSansFiche:1});
  return {tableau:()=>ok({matieres,plats,unites,resume:resume()}),matieres:()=>ok(matieres),plats:()=>ok({plats,sansFiche:1}),
   mouvements:()=>ok(mouvements),creerMatiere:()=>ok(matieres[0]),modifierMatiere:()=>ok(matieres[0]),archiverMatiere:()=>ok(matieres[0]),
   approvisionner:()=>ok({id:10,matiere:matieres[0]}),perte:()=>ok({id:11,matiere:matieres[0]}),corriger:()=>ok({id:12,matiere:matieres[0]}),
   fiche:({articleId})=>ok((plats.find(p=>p.id===articleId)||{fiche:[]}).fiche),enregistrerFiche:()=>ok([]),annuler:()=>ok(mouvements[1]),
   // La brochette de l'apercu se fait au cabri, au poulet ou au poisson :
   // c'est le cas interessant a montrer.
   choixPourPlat:({articleId})=>ok(articleId===104
    ?{articleId,designation:'Brochette',obligatoire:true,
      fixes:[{matiere:'Attieke',quantiteLibelle:'0,2 kg'}],
      options:[{matiereId:4,matiere:'Cabri',quantite:0.3,quantiteLibelle:'0,3 kg',stock:4.5,stockLibelle:'4,5 kg',epuisee:false,portionsPossibles:15},
               {matiereId:2,matiere:'Pondeuse',quantite:1,quantiteLibelle:'1',stock:3,stockLibelle:'3',epuisee:false,portionsPossibles:3},
               {matiereId:1,matiere:'Poisson',quantite:1,quantiteLibelle:'1',stock:14,stockLibelle:'14',epuisee:false,portionsPossibles:14}]}
    :{articleId,designation:'',obligatoire:false,fixes:[],options:[]})};
 })(),
 ecranClient:{etat:()=>ok({ouvert:false,ecrans:1,deuxiemeEcran:false,actif:false}),appliquer:()=>ok({ouvert:false,ecrans:1,deuxiemeEcran:false,actif:false}),afficher:()=>ok(false)},
 ticket:{imprimer:()=>ok({imprime:true,mode:'texte'}),test:()=>ok({imprime:true,mode:'texte'}),pdf:()=>ok({chemin:'t.pdf'}),factureImprimer:()=>ok({imprime:true}),facturePdf:()=>ok({chemin:'f.pdf'})},
 etiquettes:{formats:()=>[{id:'a4-3x8',nom:'Planche A4'}],imprimer:()=>ok({chemin:'e.pdf'}),pdf:()=>ok({chemin:'e.pdf'})},
 calcul:{formater:fmt,panier:panier,arrondirEspeces:(m)=>Math.round(+m/5)*5,rendreMonnaie:(d,r)=>({montantRecu:+r,rendu:Math.max(0,+r-+d)}),
  ticket:({boutique,vente})=>[(boutique&&boutique.nom)||'KS-MARKET','Ticket '+((vente&&vente.numero)||'DEMO'),'TOTAL '+fmt((vente&&vente.totalTtc)||0)],
  verifierCodeBarres:(c)=>({valide:/^[0-9]{8,14}$/.test(String(c||'')),code:String(c||''),motif:'Code'}),
  codeBarresDessinable:(c)=>/^[0-9]{8,14}$/.test(String(c||'')),codeBarresUsageInterne:(c)=>String(c||'').startsWith('20'),
  codeBarresEnSvg:()=>'<svg xmlns="http://www.w3.org/2000/svg" width="180" height="60"><rect width="180" height="60" fill="white"/><rect x="20" y="8" width="4" height="42"/><rect x="32" y="8" width="8" height="42"/></svg>',
  courbe:(p,o)=>G.courbe(p,o),barres:(p,o)=>G.barres(p,o),jourCourt:(d)=>G.jourCourt(d)}};

// Filet de securite, comme dans le vrai logiciel : une saisie inattendue doit
// revenir a l'ecran en message lisible, jamais en page figee.
for (const famille of Object.keys(window.caisse)) {
  if (famille === 'calcul' || famille === 'motDePasse') continue;
  const canaux = window.caisse[famille];
  for (const nom of Object.keys(canaux)) {
    const origine = canaux[nom];
    if (typeof origine !== 'function') continue;
    canaux[nom] = function () {
      try {
        const reponse = origine.apply(null, arguments);
        if (reponse && typeof reponse.then === 'function') {
          return reponse.catch((e) => ({ ok: false, erreur: String((e && e.message) || e) }));
        }
        return reponse;
      } catch (e) {
        return Promise.resolve({ ok: false, erreur: String((e && e.message) || e) });
      }
    };
  }
}
})();`;

const serveur = http.createServer((req, res) => {
  try {
    const url = decodeURIComponent((req.url || '/').split('?')[0]).replace(/^\/+/, '');
    if (url === 'preview-politique.js') { res.writeHead(200, {'Content-Type':'text/javascript; charset=utf-8'}); return res.end(shimPolitique); }
    if (url === 'preview-avatars.js') { res.writeHead(200, {'Content-Type':'text/javascript; charset=utf-8'}); return res.end(shimAvatars); }
    if (url === 'preview-graphiques.js') { res.writeHead(200, {'Content-Type':'text/javascript; charset=utf-8'}); return res.end(shimGraphiques); }
    if (url === 'preview-ventilation.js') { res.writeHead(200, {'Content-Type':'text/javascript; charset=utf-8'}); return res.end(shimVentilation); }
    if (url === 'preview-bridge.js') { res.writeHead(200, {'Content-Type':'text/javascript; charset=utf-8'}); return res.end(bridge); }
    let f = !url || url === 'index.html' ? path.join(rendu, 'index.html')
      : url.startsWith('assets/') ? path.join(assets, url.slice(7))
      : url.startsWith('../../assets/') ? path.join(assets, url.slice(13))
      : url.startsWith('../metier/') ? path.join(metier, url.slice(10))
      : url.startsWith('metier/') ? path.join(metier, url.slice(7))
      : path.join(rendu, url);
    f = path.resolve(f);
    if (!f.startsWith(rendu) && !f.startsWith(assets) && !f.startsWith(metier)) { res.writeHead(403); return res.end('non'); }
    if (!fs.existsSync(f) || !fs.statSync(f).isFile()) { res.writeHead(404); return res.end('introuvable'); }
    let corps = fs.readFileSync(f);
    if (f.endsWith(path.join('src','rendu','index.html'))) {
      corps = Buffer.from(String(corps)
        .replace(/<meta http-equiv="Content-Security-Policy"[\s\S]*?>/, '')
        .replace('<script src="commun.js"></script>',
          '<script src="/preview-ventilation.js"></script>\n<script src="/preview-avatars.js"></script>\n<script src="/preview-graphiques.js"></script>\n<script src="/preview-politique.js"></script>\n<script src="/preview-bridge.js"></script>\n<script src="commun.js"></script>'));
    }
    res.writeHead(200, {'Content-Type': mime(f), 'Cache-Control':'no-store'});
    res.end(corps);
  } catch (e) { res.writeHead(500); res.end(String(e.stack || e)); }
});

// Requis comme module (par les tests), on ne demarre rien : on rend seulement
// le pont simule, pour pouvoir le comparer a la vraie passerelle.
if (require.main === module) {
  serveur.listen(port, '0.0.0.0', () => console.log('Apercu local sur le port ' + port));
} else {
  module.exports = { pont: bridge, serveur };
}
