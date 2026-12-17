const fs=require('fs'),os=require('os'),path=require('path');
const R=require('node:path').join(__dirname,'..','src','donnees')+require('node:path').sep;
const {ouvrir,boutique,ecrireParametres}=require(R+'base');
const utilisateurs=require(R+'utilisateurs'),articles=require(R+'articles'),caisse=require(R+'caisse'),ventes=require(R+'ventes');
const d=fs.mkdtempSync(path.join(os.tmpdir(),'maj-')),c=path.join(d,'donnees','caisse.db');
let ok=0,ko=0;const v=(t,b,i='')=>{console.log((b?'  OK   ':'  ECHEC ')+t+(i?'  -> '+i:''));b?ok++:ko++;};

// --- Boutique deja en service sur une ancienne version ---
let bd=ouvrir(c);
ecrireParametres(bd,{'boutique.nom':'Alimentation Yao','boutique.telephone':'0707070707'});
const u=utilisateurs.authentifier(bd,'CIV','CIV');
utilisateurs.changerMotDePasse(bd,u.id,'MonCode2026');
const a=articles.creer(bd,{reference:'SUC1',designation:'Sucre 1 kg',prixUnitaire:900,prixAchatPiece:700,stock:40,seuilAlerte:5,tauxTva:18});
caisse.ouvrir(bd,{fondOuverture:5000,utilisateurId:u.id});
ventes.enregistrer(bd,{lignes:[{reference:a.reference,uniteVente:'piece',quantite:3}],paiement:{mode:'especes',montantRecu:3000},utilisateurId:u.id});
bd.pragma('user_version = 13');       // la base est restee sur un ancien palier
bd.close();
const avant=fs.statSync(c).size;

// --- L'utilisateur installe la mise a jour par-dessus : meme fichier, nouveau code ---
bd=ouvrir(c);
v('la base existante est reutilisee telle quelle',fs.statSync(c).size>0&&avant>0);
v('mot de passe personnalise toujours valide',Boolean(utilisateurs.authentifier(bd,'CIV','MonCode2026')));
v("aucun changement de mot de passe redemande",utilisateurs.authentifier(bd,'CIV','MonCode2026').doitChangerMotDePasse!==1);
v('identite boutique conservee',boutique(bd).nom==='Alimentation Yao',boutique(bd).nom);
v('article conserve avec son stock',articles.lireParId(bd,a.id).stock===37,String(articles.lireParId(bd,a.id).stock));
v('vente conservee dans l historique',ventes.journal(bd,new Date().toISOString().slice(0,10)).length===1);
v('caisse toujours ouverte',Boolean(caisse.ouverte(bd)));
v('schema amene a jour',bd.pragma('user_version',{simple:true})>=14);
const sauv=path.join(path.dirname(c),'sauvegardes-auto');
v('sauvegarde automatique creee avant migration',fs.existsSync(sauv)&&fs.readdirSync(sauv).length>0,fs.existsSync(sauv)?fs.readdirSync(sauv).join(', '):'aucune');
bd.close();
console.log('\n'+(ko?ko+' ECHEC(S)':'MISE A JOUR SANS PERTE : '+ok+' controles, 0 echec'));
