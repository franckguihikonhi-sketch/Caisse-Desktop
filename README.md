# Ivoire-Gestion

Logiciel de caisse hors ligne pour boutique, restaurant et bar.
**Concu et developpe par Franck KONHI** - Specialiste systeme de gestion, consultant SAGE.

Logiciel de caisse de boutique, pour poste de vente. Application de bureau
Electron : **tout fonctionne sans Internet**. Par defaut les donnees vivent dans
un fichier SQLite local, la ou Windows range les donnees d'application de
l'utilisateur. En mode reseau local, plusieurs postes Windows peuvent aussi
pointer vers le meme fichier `caisse.db` place dans un dossier partage/NAS de la
boutique.

Les montants sont en francs CFA, entiers : la monnaie n'a pas de subdivision.

## Ce que la caisse sait faire

| Ecran | Ce qu'on y fait |
| --- | --- |
| **Tableau de bord** | Suivre l'etat de la caisse, le chiffre d'affaires et la marge du jour/mois, les encaissements, les creances clients, les dettes fournisseurs, la valeur du stock et les alertes de stock |
| **Vente** | Scanner ou chercher un article, remplir le panier, remise par ligne ou globale, encaisser en especes / mobile money / carte, vendre a credit a un client, rendre la monnaie, imprimer le ticket thermique et exporter une facture A4 PDF |
| **Achats** | Receptionner les achats de marchandise fournisseur, saisir pieces ou cartons, facture/bon, paiement comptant ou credit, mettre le stock a jour automatiquement, creer la dette fournisseur et gerer les retours chez fournisseur |
| **Benefices** | Choisir une facture d'achat dans un menu deroulant et mettre en evidence, facture par facture, le benefice obtenu sur chaque article uniquement lorsque cet article a ete vendu |
| **Exports** | Depuis Reglages, exporter des fichiers Excel/CSV : articles/stock, ventes du jour, mouvements de stock, creances clients, dettes fournisseurs et benefices par facture |
| **Stock** | Visualiser le stock restant de chaque article, en pieces et en cartons, voir les ruptures, les alertes de seuil, les mouvements par article et valider un inventaire physique correcteur |
| **Articles** | Tenir le catalogue : reference, codes-barres piece/carton, designation, prix d'achat, prix de vente piece et carton, taux de TVA, stock en pieces, seuil d'alerte ; enregistrer des entrees/sorties/corrections de stock tracees ; imprimer les etiquettes |
| **Clients & credits** | Tenir le fichier client, fixer un plafond de credit, enregistrer une creance anterieure, suivre les creances ouvertes et encaisser les reglements |
| **Fournisseurs** | Tenir le fichier fournisseur, saisir les dettes anterieures, suivre les soldes a payer et enregistrer les reglements fournisseur |
| **Roles & permissions** | Creer des comptes Administrateur, Gerant, Caissier, Stock/Achats ou Comptable ; chaque ecran et chaque action critique sont verifies cote processus principal |
| **Audit** | Consulter l'historique horodate des connexions, ventes, annulations, retours, achats, stock, reglements, exports, sauvegardes et changements de comptes |
| **Caisse** | Ouvrir la caisse avec un fond, bloquer les ventes si elle est fermee, voir le journal du jour, gerer les retours clients, annuler une vente avec motif obligatoire, fermer avec calcul theorique et ecart |
| **Reglages** | Identite de la boutique, comptes utilisateurs, changement des mots de passe, sauvegarde automatique/manuelle, restauration de sauvegarde, choix de la base locale ou partagee en reseau local |
| **Aide** | Guide utilisateur integre : premiers pas, vente, achats/stock, credits, benefices, audit, sauvegarde et reseau local |

Le tableau de bord est pense pour le proprietaire : il separe les ventes du jour
et du mois, montre le benefice reel calcule sur les prix d'achat, la valeur du
stock au cout d'achat et au prix de vente, la marge potentielle encore en rayon,
les credits clients, les dettes fournisseurs et le net a encaisser/a payer.

L'interface suit une charte Ivoire-Gestion harmonisee orange-blanc-vert : barre
laterale sombre, cartes nettes, formulaires lisibles, boutons arrondis,
indicateurs colores, focus visible et tableaux homogènes sur tous les onglets.

L'onglet **Aide** reste accessible a tous les utilisateurs connectes. Il contient
un guide simple avec recherche, raccourcis par theme, procedures et points de
vigilance. Il peut aussi etre imprime ou enregistre en PDF depuis le bouton
**Imprimer / PDF**.

Deux roles. Le **caissier** vend, consulte le catalogue et le journal.
L'**administrateur** fait tout cela, plus le catalogue, les annulations, les
comptes et les reglages. Le partage est tenu par le processus principal :
l'ecran masque les boutons inutiles, mais c'est le coeur qui refuse.

## Demarrer

```sh
npm install
npm start
```

Aucune compilation native n'est necessaire : la base SQLite passe par
`node:sqlite`, fourni par Node et Electron. Il n'y a donc ni node-gyp, ni
Visual Studio Build Tools a installer sous Windows.

A la premiere ouverture, connectez-vous avec l'acces standard :

```text
Nom d'utilisateur : CIV
Mot de passe      : CIV
```

Cet acces est un compte administrateur technique de depart. Chaque entreprise
doit ensuite changer ce mot de passe dans l'application, puis creer ses propres
utilisateurs si necessaire. Les mots de passe ne sont jamais stockes en clair.

## Roles et permissions

Ivoire-Gestion verifie les permissions dans le processus principal : masquer un
bouton ne suffit jamais, l'action est aussi refusee cote application. Les profils
disponibles sont :

| Role | Usage |
| --- | --- |
| **Administrateur** | Acces total : utilisateurs, base, sauvegardes, reseau, reglages et toutes les operations |
| **Gerant** | Ventes, annulations/retours, caisse, achats, stock, clients, fournisseurs, benefices et exports, sans gestion des comptes ni de la base systeme |
| **Caissier** | Encaissement, ouverture/fermeture de caisse, journal, clients et reglements clients ; pas d'annulation critique ni d'achat |
| **Stock / achats** | Articles, achats, fournisseurs, mouvements de stock et retours fournisseur ; pas d'encaissement client |
| **Comptable** | Journal, creances, dettes, reglements, benefices et exports ; pas de vente ni de modification du stock |

## Audit et historique

L'onglet **Audit** est reserve aux profils autorises. Il trace les connexions,
les refus de connexion, les ventes, retours et annulations, les achats, les
mouvements de stock, les creations/modifications de tiers et articles, les
reglements, les exports, les sauvegardes/restaurations et les changements de
comptes. Chaque ligne garde la date, l'utilisateur, son role, l'action, l'entite
concernee et un resume lisible.

## Actions critiques securisees

Les annulations de ventes, achats, retours clients/fournisseurs, les corrections
directes de stock et les restaurations de sauvegarde exigent un motif non vide.
Le motif est conserve dans la ligne metier concernee et/ou dans le journal audit,
afin que le proprietaire puisse comprendre qui a fait quoi, quand et pourquoi.

## Inventaire physique

Depuis l'onglet **Stock**, les profils autorises peuvent lancer **Inventaire
physique**. L'ecran affiche le stock theorique de chaque article ; l'utilisateur
saisit le stock reel compte en pieces. A la validation, Ivoire-Gestion cree un
document `INV-...`, enregistre chaque ligne comptee, applique automatiquement les
ecarts par mouvements de stock de type ajustement et laisse une trace dans
l'audit.

## Creer un executable Windows installable

Depuis un poste Windows de developpement connecte a Internet, double-cliquez sur
`scripts\\build-windows.cmd`, ou creez l'installateur et la version portable avec :

```sh
npm install
npm run electron:install
npm run dist:windows
```

Les fichiers sortent dans le dossier `release/` sous les noms
`Ivoire-Gestion-Setup-...exe` et `Ivoire-Gestion-Portable-...exe`, avec l'icone
Ivoire-Gestion. Un workflow GitHub Actions **Build Windows** fabrique aussi ces
executables automatiquement sur la branche Arena et les publie en artefacts.
Une fois installee sur Windows, l'application n'a pas besoin d'Internet pour
vendre, acheter, imprimer ou travailler sur sa base. L'executable n'embarque
aucune base commerciale : aucun article, client, fournisseur, vente, achat,
stock ou dette n'est precharge.

Le dossier technique des donnees reste volontairement `caisse-desktop` afin de
conserver les bases deja installees, meme si le nom visible de l'application est
`Ivoire-Gestion`.

### Quand l'application ne demarre pas

Chaque lancement s'ecrit dans :

```text
%APPDATA%\\caisse-desktop\\journal-demarrage.txt
```

On y trouve la date, la version, le chemin de l'executable, s'il s'agit d'un
lancement portable, et surtout la pile de toute erreur qui tue l'application
avant l'ouverture de la fenetre. Si rien ne se passe au double-clic, ce fichier
est la premiere chose a lire. S'il est vide ou inexistant, l'executable n'a
meme pas demarre : antivirus, blocage de l'auto-extraction, ou fichier
incomplet au telechargement.

### Trois facons de livrer, dont deux sans installation

| Fichier | Ce que c'est | Quand le prendre |
|---|---|---|
| `Ivoire-Gestion-Setup-...exe` | Installateur classique, raccourci bureau | Poste de travail definitif |
| `Ivoire-Gestion-Portable-Dossier-x64.zip` | **Le dossier de l'application, tel quel** : on decompresse, on double-clique sur `Ivoire-Gestion.exe` | Cle USB, poste sans droits d'installation, antivirus strict |
| `Ivoire-Gestion-Portable-...exe` | Auto-extracteur en un seul fichier | Depannage rapide, quand il n'est pas bloque |

Le `.exe` portable est pratique mais fragile : c'est une archive qui se
redeploie dans `%TEMP%` a chaque lancement, et beaucoup d'antivirus refusent ce
procede sans rien dire. **Le zip du dossier n'a pas ce defaut** : les fichiers
sont deja la, rien ne s'extrait, rien ne s'installe. Les donnees restent dans
`%APPDATA%\\caisse-desktop` dans les trois cas, donc on peut passer de l'un a
l'autre sans rien perdre.

## Installation dans plusieurs entreprises

L'installateur ne contient pas une base commune et ne se connecte a aucun serveur
central. Par defaut, chaque installation utilise sa propre base locale sur le
poste Windows ou l'application est installee :

```text
%APPDATA%\\caisse-desktop\\donnees\\caisse.db
```

Donc deux entreprises differentes n'ont aucun conflit de donnees : chacune garde
ses articles, ventes, clients, stocks, achats, dettes et reglages sur ses propres
postes. La base n'est partagee que si l'administrateur choisit volontairement un
dossier reseau dans les reglages.

## Sauvegarder les donnees

Ivoire-Gestion cree automatiquement une sauvegarde de la base une fois par jour
au demarrage et conserve les sauvegardes automatiques les plus recentes dans
`Documents\\Ivoire-Gestion\\sauvegardes-automatiques`.

Dans **Reglages > Base de donnees et reseau local**, le bouton **Sauvegarder la
base** cree aussi une copie complete du fichier `caisse.db` dans le dossier choisi
(par defaut `Documents\\Ivoire-Gestion\\sauvegardes`). Le bouton **Restaurer une
sauvegarde** permet de choisir un fichier `.db` : l'application sauvegarde d'abord
la base actuelle, remplace la base active, puis redemarre. Faites une sauvegarde
manuelle avant une mise a jour, un changement de poste ou le passage en base
partagee.

## Exporter pour Excel et les archives PDF

Dans **Reglages > Base de donnees et reseau local**, le bouton **Exporter
Excel/CSV** cree un dossier horodate dans `Documents\\Ivoire-Gestion\\exports`.
Les fichiers `.csv` s'ouvrent directement dans Excel sur Windows et couvrent les
articles/stock, ventes du jour, mouvements de stock, creances clients, dettes
fournisseurs et benefices par facture. Les ventes peuvent aussi sortir en
**Ticket PDF** ou en **Facture A4 PDF** depuis la confirmation de vente ou le
journal.

## Travailler en reseau local, sans Internet

Pour partager la meme base entre plusieurs postes :

1. Creer un dossier partage sur un poste principal ou un NAS, par exemple
   `\\SERVEUR\\Ivoire-Gestion`.
2. Donner aux postes de caisse le droit de lecture/ecriture sur ce dossier.
3. Dans Ivoire-Gestion, ouvrir **Reglages > Base de donnees et reseau local**.
4. Cliquer **Utiliser un dossier partage**, choisir le dossier, puis redemarrer
   l'application.
5. Refaire l'operation sur chaque poste : tous utiliseront le meme fichier
   `caisse.db`.

Si `caisse.db` n'existe pas encore dans le dossier partage, la base actuelle du
poste est copiee automatiquement. Si le fichier existe deja, le poste se branche
sur cette base existante. Avant de configurer le partage, Ivoire-Gestion teste
l'ecriture/lecture dans le dossier choisi. Le bouton **Tester acces reseau**
relance aussi ce controle et verifie l'integrite SQLite.

En mode reseau local, le journal SQLite passe en mode classique, la
synchronisation disque est forcee en mode sur, le verrouillage reste normal et un
delai d'attente de verrou est applique pour que deux caisses qui ecrivent en meme
temps patientent au lieu de corrompre les donnees.

Ce mode n'utilise pas Internet. Il exige seulement que les postes voient le meme
partage Windows local ; si le reseau local ou le poste qui partage le dossier est
eteint, les autres postes ne peuvent pas acceder a cette base partagee.

## Ce que porte le ticket

Le ticket thermique 58 mm (32 caracteres) tient en une colonne : l'entete de
la boutique, le numero, la date et le caissier, les lignes achetees, le total,
puis le reglement :

```
TOTAL                    32 000 F
--------------------------------
Regle en                 Especes
Montant remis            50 000 F
Monnaie rendue           18 000 F
```

Ces trois lignes ne sont pas decoratives : sans elles, le client ne peut pas
verifier sa monnaie et le caissier n'a aucune preuve de ce qu'il a rendu.
C'est la premiere source de dispute au comptoir.

La monnaie est **recalculee au moment d'imprimer** a partir du montant remis et
du total du : un ticket qui recopierait l'ecran pourrait mentir. Un reglement
par carte, mobile money ou a credit affiche seulement son mode, sans ligne de
monnaie. Le detail des taxes, lui, reste hors du ticket : la facture A4 est la
pour ca, et elle porte desormais le meme couple remis/rendu.

## Verifier

```sh
npm test        # tests : monnaie, panier, ticket, codes-barres, etiquettes, migrations, base
npm run verifier # lance l'application, se connecte, encaisse une vente, capture l'ecran
```

Les deux tournent aussi a chaque poussee et sur chaque demande de fusion
(`.github/workflows/verification.yml`), et les captures y sont conservees en
piece jointe.

`npm test` couvre le calcul et la base, sans Electron. `npm run verifier` demarre
l'application pour de vrai sur une base jetable et verifie qu'elle se lance,
que le pont vers le rendu existe, que la connexion aboutit, qu'une lecture de
douchette remplit le panier la ou une frappe humaine lente ne le fait pas, que
le total et la monnaie s'affichent juste, que l'encaissement ecrit la vente et
decompte le stock, et qu'une planche d'etiquettes sort bien en PDF.

Il ecrit `verification-caisse.png`, `verification-ticket.png` et
`verification-etiquettes.png`.

### Audit de A a Z

Deux tests passent le logiciel entier en revue, plutot que brique par brique :

| Test | Ce qu'il verifie |
| --- | --- |
| `tests/tous-les-onglets.test.js` | Chaque onglet de la barre mene a un ecran qui existe, charge par la page, dont le module sait s'activer ; chaque permission d'onglet est une vraie permission ; **chaque appel `window.caisse.*` des ecrans aboutit a un canal reellement enregistre** cote processus principal. C'est ce qui attrape le bouton qui appelle une fonction morte. |
| `tests/parcours-complet.test.js` | Une soiree entiere sur une base jetable : reglages, comptes, carte, facture du brasseur, ouverture de caisse, deux tables, bons de cuisine et de bar, addition separee, encaissement especes/mobile/credit, reglement de la creance, depenses de marche, casse et inventaire, tableau de bord, benefices, journal, cloture, verrou souple force avec motif, reouverture, audit, fermeture de caisse a zero d'ecart. |

## Comment c'est bati

```
src/
  metier/     calcul pur, sans Electron ni base : monnaie, panier, ticket,
              codes-barres et leur trace, planches d'etiquettes, dates
  donnees/    schema SQLite, migrations et acces : articles, ventes, utilisateurs
  principal/  processus principal Electron : fenetre, canaux, impression, pont
  rendu/      l'interface, une page et les ecrans metier
tests/        node:test, sans dependance
```

Trois regles tiennent l'ensemble :

**Le calcul est separe de tout le reste.** `src/metier/` ne connait ni Electron
ni SQLite. C'est ce qui rend l'arrondi verifiable : la somme des lignes d'un
ticket fait exactement son total, et base HT + TVA fait exactement le TTC, sans
franc perdu. Les tests le prouvent taux par taux.

**L'ecran ne fait pas foi.** Le panier envoye a l'enregistrement ne porte que
des references et des quantites. Prix, taux de TVA, stock et total sont relus
et recalcules dans le processus principal. Une vente s'ecrit dans une seule
transaction : elle est entiere ou elle n'existe pas.

**La base se met a jour toute seule, avec sauvegarde de securite.** Le schema
evolue par migrations numerotees (`src/donnees/migrations.js`), et la base
retient dans `PRAGMA user_version` celle qu'elle a atteinte. Une caisse deja
installee chez un commerçant rattrape les etapes qui lui manquent a l'ouverture,
sans perdre ses ventes. Avant de migrer une base existante, Ivoire-Gestion cree
automatiquement une copie coherente dans `sauvegardes-auto`, puis controle
l'integrite SQLite. Une migration publiee ne se modifie plus : un changement de
schema est une migration de plus.

**La caisse est stricte.** Une vente lancee depuis l'interface exige une session
de caisse ouverte. Les ventes a credit creent automatiquement une creance client
et respectent le plafond de credit. Les achats de marchandise creent une dette
fournisseur ; s'ils sont payes comptant, la caisse doit etre ouverte et le
reglement fournisseur sort de la caisse. Les creances ou dettes qui existaient
avant l'application se saisissent separement pour demarrer avec des soldes
justes. Chaque entree, sortie, retour ou correction de stock passe par le
journal des mouvements : le stock ne peut jamais devenir negatif. Le stock est
tenu dans l'unite minimale, la **piece**. Un article peut aussi se vendre ou
s'acheter en **carton** (1 carton = N pieces, prix et code-barres carton
possibles) : vendre 2 cartons de 50 pieces retire exactement 100 pieces,
acheter 2 cartons en ajoute exactement 100, retourner de la marchandise chez le
fournisseur retire exactement les pieces du stock et diminue la dette ouverte ;
si l'achat etait deja paye, le montant reste trace comme avoir fournisseur.
Un retour client fait l'inverse d'une vente : les pieces reviennent en stock,
la creance client est diminuee si la vente etait a credit, sinon le retour est
trace en avoir client ou en remboursement. Annuler une vente, un achat ou un
retour fait le mouvement inverse, et toute sortie carton est refusee s'il ne
reste pas assez de pieces.

**Le rendu n'a pas les cles.** `contextIsolation` est actif, `nodeIntegration`
ne l'est pas : la page n'a ni `require`, ni acces au disque, ni `ipcRenderer`.
Elle ne voit que les fonctions listees dans `src/principal/passerelle.js`.
La session est tenue cote principal, une page ne peut pas se declarer
administrateur.

## La douchette

Une douchette USB se presente au systeme comme un clavier : elle tape les
chiffres du code puis appuie sur Entree. Rien ne la distingue d'un humain, sauf
la vitesse — quelques millisecondes entre deux touches, la ou une main met des
dixiemes de seconde. C'est ce seul critere qui separe une lecture d'une saisie.

Il n'y a donc rien a installer ni a configurer : branchez la douchette, ouvrez
l'ecran de vente, scannez. L'article part au panier sans que le curseur soit
dans un champ, et une annonce confirme ce qui vient d'etre ajoute — le caissier
regarde ses articles, pas l'ecran.

Un code inconnu s'affiche tel quel. Si c'est l'administrateur qui scanne, la
caisse propose de creer l'article, code-barres deja rempli : c'est le geste de
la reception d'une livraison.

**Les cles de controle sont verifiees.** EAN-13, EAN-8 et UPC-A portent un
dernier chiffre calcule a partir des autres ; un code de cette longueur dont la
cle est fausse est refuse, avec le chiffre attendu. C'est ce qui attrape la
faute de frappe le jour ou la douchette est en panne et ou l'on saisit a la
main. Elle attrape toute inversion de deux chiffres voisins, a une exception
pres, qui tient au calcul : quand les deux chiffres different exactement de 5,
la somme ponderee ne bouge pas et la cle ne voit rien. Un test le verifie
plutot que de l'affirmer.
Les codes libres, sans longueur normalisee, sont acceptes tels quels — personne
ne peut en verifier la cle. Pour ce que la boutique etiquette elle-meme, mieux
vaut un code d'usage interne : voir plus bas.

Le code-barres reste facultatif : tout ce qu'une boutique vend n'en porte pas.

## Les etiquettes

Choisissez des articles dans le catalogue, et la caisse en imprime les
etiquettes : nom de la boutique, designation, code-barres et prix. Trois
formats, ceux qu'on trouve en papeterie, avec leurs marges reelles — une
etiquette se decolle d'une planche, et si la grille ne tombe pas juste, tout
est decale.

| Format | Grille |
| --- | --- |
| A4, 65 etiquettes | 38,1 x 21,2 mm, 5 colonnes sur 13 lignes |
| A4, 24 etiquettes | 63,5 x 33,9 mm, 3 colonnes sur 8 lignes |
| Rouleau | 40 x 30 mm, une par page |

**Les barres sont dessinees ici**, sans bibliotheque : l'application est hors
ligne et sa politique de securite du contenu interdit tout script exterieur.
Un chiffre occupe sept modules, encadres par des marques de garde ; en EAN-13,
le premier chiffre n'est pas dessine, il se lit dans l'alternance de parite des
six suivants — c'est ce qui fait tenir treize chiffres dans la place de douze.

Le code ne garde que la table L. La table R en est le complement, la table G le
miroir de R : deux tables recopiees de moins, donc deux occasions de faute en
moins. Un test compare les tables derivees a celles de la norme, un autre relit
les barres avec un decodeur ecrit separement et verifie qu'il retrouve le code
de depart sur des codes reellement imprimes sur des produits.

### Ce que la boutique etiquette elle-meme

Les beignets du matin, le riz vendu au kilo, la marchandise sans emballage : il
n'existe pour eux aucun code de fabricant. La norme reserve a ce cas les EAN-13
commençant par **2**, dits d'usage interne. Le bouton *Attribuer un code
interne*, dans la fiche d'un article, en pose un : la caisse tient un compteur
et saute les numeros deja pris, y compris ceux d'un catalogue repris d'ailleurs.

Un code ainsi attribue est un EAN-13 complet, cle comprise. Il s'imprime comme
les autres et se lit avec n'importe quelle douchette, sans jamais rencontrer le
code d'un fabricant.

### Codes libres

Une suite de chiffres sans longueur normalisee — relevee a la main, heritee
d'un ancien logiciel — est acceptee pour la douchette, mais **ne se dessine
pas** : aucune norme ne dit comment la tracer. Un tel article est ecarte de la
planche et signale, plutot que d'imprimer une etiquette illisible. La fiche
propose alors d'attribuer un code interne.

## Durcissement technique

L'application est verrouillee a la construction, pas seulement a l'usage.

| Mesure | Ce qu'elle empeche |
| --- | --- |
| `RunAsNode` eteint | Relancer `Ivoire-Gestion.exe` comme un interpreteur Node sur le poste du client |
| `EnableNodeOptionsEnvironmentVariable` eteint | Injecter du code au demarrage via `NODE_OPTIONS` |
| `EnableNodeCliInspectArguments` eteint | Attacher un debogueur avec `--inspect` pour lire la memoire |
| `OnlyLoadAppFromAsar` allume | Faire charger un code remplace a cote de l'archive `app.asar` |
| `EnableCookieEncryption` allume | Lire en clair les cookies du moteur de rendu |

Ces interrupteurs, les « fuses » Electron, sont graves dans le binaire par
`scripts/apres-empaquetage.js` apres chaque empaquetage : ils ne se rallument
pas en ligne de commande.

La chaine de construction verifie aussi ce qui entre :

- `npm run audit` echoue des qu'une faille de niveau eleve touche une
  dependance **livree** ; l'application n'en a aucune, l'audit doit donc
  toujours rester vide.
- **Dependabot** surveille npm chaque lundi et les actions GitHub chaque mois.
- **CodeQL** analyse le code a chaque poussee et chaque semaine, avec le jeu de
  regles `security-and-quality`.
- `tests/securite-electron.test.js` fige les invariants : isolation du contexte,
  absence de `require` et de `eval` dans le rendu, politique de securite de
  contenu sans `unsafe-inline`, aucune ressource distante, fuses declares.

## Mise a jour sans perte de donnees

Une mise a jour s'installe par-dessus l'installation existante. Les donnees ne
sont jamais touchees par l'installateur : elles vivent dans
`%APPDATA%\caisse-desktop\donnees\caisse.db`, un dossier technique dont le nom
reste stable meme si le nom commercial du logiciel evolue. La desinstallation ne
supprime pas ce dossier non plus.

A chaque ouverture, si la base est sur un palier de schema plus ancien, une copie
coherente est deposee dans `donnees\sauvegardes-auto` avant toute migration, puis
les colonnes manquantes sont restaurees. Un mot de passe deja personnalise n'est
jamais redemande.

Le scenario `npm run scenario:maj` rejoue ce parcours complet : boutique en
service sur un ancien palier, installation de la nouvelle version, puis controle
que le mot de passe, l'identite de la boutique, le stock, l'historique des ventes
et la session de caisse sont intacts.

## Reparation automatique du schema

Une base peut arriver d'un autre poste, d'une sauvegarde, ou d'une variante du
logiciel dont le numero de palier est plus avance que celui attendu ici. Dans ce
cas aucune migration ne rejoue, et une colonne attendue par le code peut
manquer : la connexion echouait alors sur un message technique
(`no such column: ...`).

A chaque ouverture, apres les migrations, `reparerSchema()` verifie les colonnes
indispensables et remet en place celles qui manquent, sans toucher aux donnees.
Le mot de passe deja choisi par l'entreprise reste valable : le changement
obligatoire n'est reclame que si le compte `CIV` porte encore le mot de passe
livre, ce qui est verifie en recalculant son empreinte.

## Comptes et securite des sessions

Le logiciel est livre avec l'acces standard `CIV` / `CIV`, mais ce mot de passe
ne survit pas a la premiere connexion.

| Regle | Comportement |
| --- | --- |
| Longueur minimale | 8 caracteres, avec au moins une lettre et un chiffre |
| Mots de passe refuses | `CIV`, `password`, `motdepasse`, `12345678`, suites et repetitions |
| Lien avec le compte | Le mot de passe ne peut contenir ni l'identifiant ni le nom du compte |
| Compte livre | Marque « a changer » : a la premiere connexion, une boite impossible a fermer impose un nouveau mot de passe |
| Blocage reel | Tant que le changement n'est pas fait, le processus principal refuse toutes les operations sauf le changement lui-meme : on ne peut pas encaisser avec `CIV`/`CIV` |
| Verrouillage automatique | Apres le delai regle (10 minutes par defaut), la session se ferme et le mot de passe est redemande ; l'evenement part au journal d'audit |

Le delai se regle dans `Reglages > Securite des sessions`, de 5 minutes a
1 heure, ou `Jamais`. Le compte a rebours repart au moindre clic, frappe ou
defilement.

Pendant la saisie, une jauge indique si le mot de passe est faible, moyen ou
fort, et le motif exact du refus s'affiche sous le champ.

## Menu principal repliable

Le bouton en haut de la colonne de gauche, ou `Ctrl+M`, reduit le menu a une
colonne d'icones : la liste des articles et le panier gagnent toute la largeur
liberee. Le choix est retenu d'une session a l'autre sur le poste.

## Type d'activite : boutique ou restaurant

Reglages > Identite de la boutique > **Type d'activite**. Ce choix est un simple
parametre range dans la base : il ne transforme, ne supprime et ne deplace
aucune donnee, et revenir en arriere remet l'ecran comme avant.

| | Boutique | Restaurant, bar ou maquis |
| --- | --- | --- |
| Vocabulaire | Articles, Vente | Carte, Prise de commande |
| Nouveau produit | stock suivi par defaut | sans stock par defaut |
| Douchette, codes-barres, etiquettes | disponibles | masques |
| Familles de la carte | facultatives | onglets au poste de vente |

**Article suivi ou non.** La fiche porte une case *Suivre le stock*. Une biere
la garde cochee : son rayon se decompte et une rupture bloque la vente. Un
attieke-poisson la decoche : il se vend a la demande, sans stock, sans jamais
etre epuise, et le prix d'achat saisi sert de cout de revient pour la marge.
Aucun mouvement de stock n'est ecrit pour ces articles.

**Familles.** Chaque article peut porter une famille (Bieres, Sucreries,
Grillades, Plats du jour). Le poste de vente affiche alors des onglets pour
retrouver un produit sans rien scanner.

## Notes de table (restaurant, bar)

En mode restaurant, le poste de vente affiche un bandeau de tables au-dessus du
panier : **Comptoir**, les tables ouvertes avec leur total, et **+ Table**.

Une note est une ardoise, pas une vente. Tant qu'elle n'est pas encaissee, la
caisse ne bouge pas, le stock ne sort pas et le chiffre d'affaires ne compte
rien. Chaque ajout est ecrit en base aussitot : si le poste s'eteint, la table
est intacte, et un autre poste du reseau voit la meme commande.

| Geste | Effet |
| --- | --- |
| **+ Table** | Ouvre une note (Table 4, Terrasse 2, A emporter). Une table deja occupee ne peut pas etre ouverte deux fois. |
| Toucher un article | L'ajoute a la table choisie ; deux tournees du meme article se regroupent. |
| **Changer de table** | Deplace la commande, totaux conserves. |
| **Separer l addition** | Les quantites choisies partent sur une nouvelle note, encaissee a part ; le reste demeure. |
| **Abandonner** | Exige un motif ; la note reste a l'historique, rien n'a ete vendu. |
| **Encaisser** | C'est ici et seulement ici que la vente existe, que le stock sort et que la caisse encaisse. |

Le controle de stock a lieu a l'encaissement, comme pour une vente directe : on
peut prendre la commande meme si le rayon doit encore etre rempli, mais une
rupture refuse le paiement sans fermer la table.

**Comptoir** reste disponible a tout moment pour une vente payee immediatement :
les deux fonctionnent cote a cote.

## Plan de salle : voir les tables libres

Un bandeau qui n'affiche que les tables prises ne dit rien de la salle. Le plan
de salle renverse la vue : **toutes** les tables sont a l'ecran, en vert quand
elles sont libres, en rouge avec le montant de l'ardoise quand elles sont
occupees.

Les tables ne sont pas une donnee de la base, seulement un reglage ecrit une
fois pour toutes dans *Reglages > Tables de la salle* :

```
Table 1-12, Terrasse 1-4, Bar
```

`Table 1-12` vaut douze tables : on n'ecrit pas douze fois le meme mot. Laisser
le champ vide supprime le plan et rend les anciens onglets, pour qui prefere
ouvrir chaque table en tapant son nom.

| Ce qu'on voit | Ce que ca veut dire |
| --- | --- |
| Table verte, « Libre » | Personne. Un clic ouvre la table, sans rien demander : son nom est deja connu. |
| Table rouge avec un montant | Occupee. Un clic rouvre son addition. |
| Pastille orange | Ce qui attend encore de partir en cuisine ou au bar. |
| Cadre en pointilles | Une note ouverte a un nom absent du plan (« A emporter ») : elle reste visible, jamais perdue. |

**Liberer une table, c'est l'encaisser.** Il n'existe pas de bouton « liberer » :
on ne doit pas pouvoir rendre une table disponible sans que l'argent soit passe
en caisse. Au moment du paiement, la vente est creee, le stock sort, la caisse
encaisse, et la table repasse au vert dans le meme geste, avec un message qui le
dit. Si les clients sont partis sans payer, **Abandonner** libere la table
contre un motif obligatoire, sans rien vendre.

Tant qu'une table est occupee, son nom est refuse a une seconde note : deux
additions sur la meme table seraient introuvables au moment de payer.

## Essayer sans installer : l'apercu navigateur

```
npm run apercu
```

Ouvre l'interface complete sur `http://localhost:4173`, sans Electron et sans
base de donnees. Les donnees sont **simulees en memoire** et repartent a zero a
chaque rechargement : c'est fait pour montrer et verifier les ecrans, pas pour
tenir une caisse.

L'apercu simule les tables (ouvrir, changer de table, separer, envoyer en
cuisine, encaisser), les comptes avec leurs portraits, la carte d'un maquis et
la repartition par serveur. Trois actions sont volontairement refusees avec un
message clair, parce qu'elles touchent de vrais fichiers : creer une base,
ouvrir une base, changer de base.

## Depenses de marche (mode restaurant)

Un maquis n'achete pas ce qu'il revend : le matin on remet de l'argent pour le
marche, et la matiere part en cuisine sans jamais entrer en stock. L'onglet
**Depenses**, visible uniquement en mode restaurant, enregistre cette sortie
sous forme de fiche de marche.

La saisie tient en quinze secondes : un montant, deux mots sur ce qui a ete
achete, et la repartition se fait seule. Trois niveaux, du plus sur au plus
approximatif :

1. le libelle parle (« tomates », « gombo ») : tout va sur le poste reconnu ;
2. sinon, la repartition moyenne des 30 derniers jours s'applique ;
3. a defaut, tout part en vivres frais, a corriger d'un geste.

Une correction est retenue : deplacez « glacons » vers Gaz et charbon une fois,
le logiciel ne se trompera plus.

Neuf postes sont livres, chacun avec son compte SYSCOHADA : vivres frais
(6022), viande et poisson (6021), condiments (6023), boissons (6011), gaz,
charbon et eau (6052), emballages (6081), transport (6141), entretien (6054),
divers (6058). L'export CSV sort deja ventile par compte, pret pour le
comptable.

Une depense en especes sort de la caisse du jour, comme un reglement
fournisseur : le fond compte le soir tombe juste. Elle ne s'efface jamais, elle
s'annule avec un motif.

Le **ratio matiere** — matiere achetee rapportee aux ventes — est affiche en
tete d'ecran, en couleur : vert jusqu'a 38 %, orange jusqu'a 45 %, rouge
au-dela. C'est la mesure qui dit si la maison gagne de l'argent.

## Boissons d'un cote, marche de l'autre

En mode restaurant, l'onglet **Achats** devient **Boissons** et ne propose plus
que les articles des familles de bar (reglables dans *Reglages*, champ
*Familles servies au bar* : Bieres, Sucreries, Boissons, Eaux, Vins, Alcools).

| | Onglet **Boissons** | Onglet **Depenses** |
|---|---|---|
| Quoi | Bieres, sucreries, eaux : tout ce qui se revend tel quel | Vivres, viande, condiments, gaz, emballages, transport |
| Stock | Oui, bouteille par bouteille | Non, charge directe |
| Fournisseur | Nomme, avec dette et retours | Le marche |
| Prix d'achat | Connu a l'unite | Connu en bloc, ventile par poste |

Garder le stock des boissons est ce qui permet de voir, a la fermeture, qu'il
manque huit bouteilles dans le frigo.

### Creer une boisson : une seule porte, deja reglee

Deux boutons menent a la meme fiche, mais ils ne la remplissent pas pareil.

Depuis **Boissons > Nouvelle boisson**, la fiche s'ouvre **reglee pour le
stock** : le titre dit « Nouvelle boisson », le champ s'appelle « Famille de
bar » et ne propose que les familles reglees comme telles, et la case
« Suivre le stock » est cochee d'office — une boisson a toujours un rayon.
Si la famille saisie n'en est pas une, le logiciel le dit aussitot :
*« Flag n'apparaitra pas dans Boissons »*, avec un bouton **Corriger la
famille**. Avant, la boisson partait dans la Carte et restait introuvable au
moment de la livraison, sans un mot.

Depuis **Carte > Nouveau produit**, la fiche reste generale : c'est la qu'on
cree les plats, avec le suivi de stock decoche.

## Le resultat reel, pas la marge des plats

La marge classique compare le prix de vente au prix d'achat de l'article. Elle
ne vaut que pour le stock : une biere achetee 650 et vendue 1 000 laisse 350.
Un plat, lui, n'a pas de prix d'achat a l'unite — la cuisine achete des vivres
en vrac. Compter 2 500 F de benefice sur un attieke poisson serait faux.

Le tableau de bord du maquis remplace donc les cartes *Marge du jour* et
*Benefice du mois* par **Resultat du jour** et **Resultat du mois**, et ajoute
un panneau detaille :

```
Chiffre d'affaires                 135 000
Achat des boissons vendues        - 38 500
Depenses de marche                - 52 000
   dont matiere                     39 000
   dont fonctionnement              13 000
Resultat                            44 500
```

C'est ce chiffre, et non la marge article, qui dit ce qui reste a la maison.
Une journee negative affiche un avertissement.

### Ce que l'onglet Benefices couvre, et ce qu'il ne couvre pas

L'onglet **Benefices** raisonne par facture d'achat : il oppose le cout d'une
facture a ce que les articles de cette facture ont rapporte une fois vendus.
Au maquis, cela ne concerne donc **que les boissons** : un plat n'entre jamais
par une facture d'achat, il sort des depenses de marche. Un bandeau orange le
dit en toutes lettres en haut de l'ecran, avec un bouton qui ouvre **Cloture**,
seul endroit ou le resultat complet se lit.

Le filtre de dates porte sur la **date des factures d'achat**, pas sur la date
des ventes : c'est ecrit « Facturees du … au … », parce que « Achats du » se
lisait comme une periode de vente et faisait croire a un ecran vide.

## Cloture de periode

Tant qu'une periode n'est pas arretee, le benefice par facture d'achat se
recalcule a chaque affichage : une facture saisie en retard fait bouger un mois
deja annonce au patron. L'onglet **Cloture** y met fin.

On choisit un **debut** et une **fin** (periode libre : un mois, une semaine,
du 12 au 27), on regarde le compte propose, puis on arrete :

1. chaque quantite vendue est rattachee au **lot d'achat** qui l'a fournie,
   selon le **premier entre, premier sorti** (FIFO), et ce rattachement est
   **ecrit en base** — il ne se recalcule plus jamais ;
2. les totaux sont figes : ventes, cout d'achat des marchandises vendues,
   depenses de marche (matiere / fonctionnement), resultat ;
3. les dates de la periode sont **verrouillees**.

Le verrou est **souple** : un administrateur peut forcer une ecriture, mais il
doit donner un **motif**, et le passage en force part dans le journal d'audit.
Rouvrir une periode exige aussi un motif ; les rattachements figes sont alors
effaces et tout redevient modifiable.

Les ventes qui ne trouvent aucune facture d'achat (stock d'ouverture, reception
jamais saisie) sont **signalees** au lieu d'etre comptees comme du benefice pur.

Permissions : `cloture:gerer` pour arreter une periode (administrateur et
gerant), `cloture:rouvrir` pour la rouvrir ou forcer une ecriture
(administrateur seul).

## Vocabulaire du mode restaurant

Quand **Type d'activite** est regle sur *Restaurant*, le mot **piece** devient
**plat** partout a l'ecran : prix (`1 500 F / plat`), stock (`8 plats`),
fiche article (`Prix de vente TTC plat`, `Plats par carton`,
`Seuil d'alerte en plats`), inventaire, achats et tableau de bord.

Ce qui ne change pas :

- **les donnees** : l'unite stockee en base reste `piece`. Rien n'est converti,
  rien n'est migre, et repasser en mode boutique remet le vocabulaire d'avant ;
- **les cartons** : une caisse de bieres reste un carton, pas un plat. Un stock
  de 13 unites par 6 s'affiche `2 cartons + 1 plat`.

Au maquis, l'onglet **Vente** s'appelle **Commande** : on ne vend pas un
article, on prend une commande a une table. Le titre de l'ecran devient
« Prise de commande », **Articles** devient **Carte** et **Achats** devient
**Boissons**. Aucun onglet n'est supprime : seuls les mots changent, et
revenir en mode boutique remet les anciens.

## Onglet Utilisateurs

La gestion des comptes a son propre onglet, **Utilisateurs**, dans le menu de
gauche. Il n'apparait que pour un **administrateur** : c'est le seul role qui
porte la permission `utilisateurs:gerer`. Un gerant, un caissier, un
magasinier ou un comptable ne voient pas cet onglet et ne peuvent pas
l'atteindre, meme en connaissant le canal.

L'ecran separe les comptes en deux listes, **Acces autorise** et **Acces
interdit**, avec pour chacun son portrait, sa fonction et son identifiant.

| Action | Effet |
| --- | --- |
| **Nouveau compte** | Nom, identifiant, mot de passe, fonction. La description du role s'affiche pendant le choix. |
| **Interdire l acces** | Le compte ne peut plus se connecter ni apparaitre a la connexion. **Ses ventes restent au journal** : rien n'est efface. |
| **Redonner l acces** | Le compte retrouve son mot de passe habituel. |
| **Changer la fonction** | Passe un caissier gerant, un gerant administrateur, etc. |
| **Mot de passe** / **Portrait** | Reinitialiser l'un, choisir l'autre. |

Quatre garde-fous :

- on ne s'interdit pas **son propre** acces, et on ne change pas sa propre
  fonction : il faut un autre administrateur ;
- il doit toujours rester **au moins un administrateur actif** ; la base refuse
  le dernier verrou, sinon plus personne ne pourrait creer de compte ;
- chaque creation, blocage et changement de fonction est **inscrit au journal
  d'audit** avec son auteur et sa date ;
- un compte bloque garde son historique : interdire un acces n'est pas
  supprimer une personne.

## Connexion par portraits

L'ecran de connexion presente les comptes de la base : un portrait, le prenom
et la fonction (Administrateur, Gerant, Caissier, Magasinier, Comptable). On
clique sur son visage, on tape son mot de passe, on entre.

Ce qu'il faut bien comprendre : **le portrait ne donne aucun acces**. Il ne
fait que remplir l'identifiant. Le mot de passe reste exige et reste seul
juge ; il est toujours verifie par empreinte scrypt dans le processus
principal.

Les portraits sont **dessines par le logiciel** (SVG genere a la volee) : rien
n'est telecharge, aucune photo n'est stockee, la base ne grossit pas. Seize
modeles sont proposes, varies en teint, coiffure et tenue.

- Chacun choisit le sien dans **Reglages > Comptes > Portrait**.
- Un compte qui n'a rien choisi en recoit un d'office, toujours le meme.
- Un compte desactive n'apparait pas sur l'ecran de connexion.
- Le bouton **Autre compte** reste disponible pour saisir un identifiant a la
  main.

## Plusieurs bases de donnees : le menu Fichier

On y accede de deux facons : l'onglet **Fichier** dans le menu de gauche du
logiciel, et le menu **Fichier** de la barre de fenetre.

Une seule installation peut tenir autant de bases que necessaire : un magasin
et son depot, deux points de vente, un exercice archive, une base d'essai pour
former un nouveau caissier. Chaque base est un fichier independant.

| Menu | Effet |
| --- | --- |
| **Fichier > Nouvelle base...** (Ctrl+N) | Cree un fichier vide, deja migre. Au redemarrage, vous y creez son compte administrateur. |
| **Fichier > Ouvrir une base...** (Ctrl+O) | Travaille dans une base existante, ou qu'elle soit (disque local, cle USB, dossier reseau). |
| **Fichier > Bases recentes** | Les douze dernieres bases utilisees. Celle en cours est marquee d'une etoile. |
| **Fichier > Ouvrir le dossier de la base** | Ouvre l'explorateur sur le fichier, pour le copier ou le sauvegarder. |

Les bases que vous creez vont par defaut dans
`Documents\Ivoire-Gestion\bases`. Changer de base **redemarre** le logiciel :
c'est voulu, c'est ce qui garantit que rien d'une base ne se melange a l'autre.

Trois garde-fous :

- une base ouverte est **verifiee avant** le redemarrage ; un fichier qui n'est
  pas une base exploitable est refuse avec un message clair, jamais par un
  plantage au demarrage suivant ;
- **retirer une base de la liste ne supprime pas son fichier** ; la liste n'est
  qu'un raccourci ;
- le changement de base exige la permission `base:gerer` et laisse une trace
  dans le journal d'audit.

## Bons de cuisine, bons de bar et addition

Quand une table est ouverte, trois boutons s'ajoutent aux actions de la note.

**Envoyer en cuisine (n)** imprime un bon par poste : les familles declarees
comme servies au bar partent sur un *bon de bar*, tout le reste sur un *bon de
cuisine*. Les bons ne portent aucun prix, ce n'est pas le sujet du cuisinier.
Seul ce qui n'est pas encore parti est imprime : une deuxieme tournee n'envoie
que la tournee, jamais toute la table. Les quantites deja servies suivent
l'assiette quand on separe une addition.

Les familles servies au bar se reglent dans Reglages > Identite de la boutique
(`Bieres, Sucreries, Boissons, Eaux, Vins, Alcools` par defaut).

**Imprimer l'addition** pose sur la table le detail et le total. Le papier
porte en toutes lettres *Addition provisoire - ne fait pas office de recu* :
rien n'est encaisse, et on ne le confond pas avec le ticket de caisse.

## Qui a encaisse quoi

L'ecran Caisse et journal affiche, sous la cloture du jour, la repartition
**par caissier / serveur** : nombre de ventes, total encaisse et part vendue a
credit. C'est le controle de caisse en boutique, et la base de la commission
dans un maquis.

## Sorties qui ne sont pas des ventes

Le mouvement de stock propose des motifs tout prets : *Offert au client*,
*Casse*, *Consommation personnel*, *Perte ou peremption*, *Transfert vers le
bar*. Nommer ces sorties est le seul moyen de les compter : l'historique de
l'article et le journal d'audit les gardent toutes.

## Photo des articles

La fiche d'un article accepte une photo (PNG, JPEG ou WEBP). Elle est reduite a
240 pixels et reencodee en JPEG par l'application avant d'etre rangee dans la
base : une photo de telephone de plusieurs mega-octets devient une vignette de
quelques kilo-octets. Rien n'est stocke a cote de la base, donc une sauvegarde
emporte aussi les photos. Le poste de caisse affiche la photo a la place des
initiales, et la liste des articles en montre une miniature.

## Habillage visuel

L'interface n'utilise aucune ressource en ligne : tout est embarque dans
l'application, pour un rendu identique sur chaque poste meme sans Internet.

| Element | Origine | Poids |
| --- | --- | --- |
| Police **Inter** (400 / 600 / 700) | `assets/polices/`, licence SIL Open Font | 72 Ko |
| Icones **Lucide** du menu | SVG recopies directement dans `index.html`, licence ISC | 0 |
| Graphiques du tableau de bord | `src/metier/graphiques.js`, SVG dessine par l'application | 0 |

La regle `font-src 'self'` a ete ajoutee a la politique de securite de contenu :
la police embarquee est autorisee, un chargement depuis un site exterieur reste
interdit.

Les graphiques sont calcules par une fonction pure qui rend des coordonnees, pas
du HTML : les echelles, les bornes et les cas limites (aucune vente, une seule
journee, que des zeros) sont verifies par les tests, sans ouvrir de fenetre. Le
tableau de bord affiche la courbe des ventes des 14 derniers jours, journees
creuses comprises, et le palmares des articles du jour en barres.

Tous les montants utilisent des chiffres a largeur fixe : les colonnes de
totaux ne bougent plus d'une ligne a l'autre.

## Le ticket

Format 58 mm, 32 caracteres, texte a chasse fixe. L'apercu affiche a l'ecran
est produit par la fonction qui alimente l'imprimante : les deux ne peuvent pas
diverger. Pour une vente a credit, le pied du ticket ajoute automatiquement la
liste des factures credit encore ouvertes du client et le total restant du.

### Si le ticket sort blanc

Un ticket blanc vient presque toujours du pilote Windows, pas du contenu.
`Reglages > Impression du ticket` regle les quatre causes connues :

| Reglage | A quoi il sert |
| --- | --- |
| Largeur du rouleau (58 / 80 mm) | La page est envoyee au pilote avec un format explicite, en microns. Sans format, beaucoup de pilotes thermiques rendent une feuille vide. |
| Taille du texte (9 a 20 px) | Un texte trop grand deborde de la laize et peut sortir hors zone imprimable. |
| Mode Texte / Image | En mode Image, le ticket est rendu puis envoye comme une image : les pilotes qui ignorent le texte vectoriel l'impriment quand meme. |
| Impression directe | Imprime sans ouvrir la boite de dialogue Windows. |

Le bouton **Imprimer un ticket de test** envoie un ticket fictif : on regle
l'imprimante sans devoir encaisser une vraie vente. Avant l'envoi, la page est
rendue dans une fenetre dimensionnee au ticket, polices chargees et deux images
peintes ; si le pilote refuse le format sur mesure, l'envoi est rejoue sans
format plutot que de sortir une feuille blanche.

```
          MA BOUTIQUE
================================
Ticket           V-20260828-0001
28/08/2026 20:56        Awa Kone
--------------------------------
Savon de Marseille
  2 x 325 F                650 F
Pain
  1 x 200 F                200 F
--------------------------------
TOTAL                      850 F

       Merci de votre visite
            A bientot
```

## Raccourcis

| Touche | Effet |
| --- | --- |
| *(scanner)* | Ajouter l'article lu au panier, ou qu'en soit le curseur |
| `F3` | Revenir au champ de recherche |
| `Entree` | Ajouter le premier article trouve |
| `F2` | Encaisser |
| `Echap` | Fermer la boite ouverte |
| `Ctrl+M` | Masquer ou afficher le menu principal |

## Concepteur

Ivoire-Gestion est **concu et developpe par Franck KONHI**, specialiste systeme
de gestion et consultant SAGE.

La mention apparait a l'ecran de connexion et dans la rubrique *A propos* du
guide integre, avec le numero de version.

## Origine

Ce depot reprend le prototype [DiamondArt/caisse_gestion_desktop](https://github.com/DiamondArt/caisse_gestion_desktop),
conserve tel quel dans le premier commit. Le prototype ne demarrait pas :
il n'avait pas de `package.json`, son `app.on('ready')` etait en commentaire,
il ouvrait trois fenetres a la fois et s'appuyait sur `electron.remote`, retire
d'Electron depuis la version 14. Les maquettes d'origine sont dans `maquette/`.
