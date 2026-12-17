'use strict';

/*
 * Prise de commande en salle, cote telephone.
 *
 * Trois ecrans : on entre, on choisit sa table, on pose les articles. Rien
 * d'autre. Pas d'encaissement, pas de stock, pas de rapport : la caisse reste
 * au comptoir, et un telephone perdu en salle ne donne acces a rien d'autre
 * qu'a la prise de commande.
 *
 * Ce fichier tourne aussi bien dans le navigateur du telephone que dans
 * l'application Android : la seule difference est l'adresse du poste, qui est
 * demandee a la connexion et retenue ensuite.
 */

const Salle = {
  serveur: '',
  jeton: '',
  utilisateur: null,
  catalogue: [],
  note: null,
  recherche: '',

  demarrer() {
    this.serveur = localStorage.getItem('salle.serveur') ?? '';
    this.jeton = localStorage.getItem('salle.jeton') ?? '';
    const champ = document.getElementById('champ-serveur');
    champ.value = this.serveur || this.adresseParDefaut();

    document.getElementById('bouton-connexion').addEventListener('click', () => this.connexion());
    document.getElementById('champ-motdepasse').addEventListener('keydown', (e) => {
      if (e.key === 'Enter') this.connexion();
    });
    document.getElementById('bouton-rafraichir').addEventListener('click', () => this.chargerTables());
    document.getElementById('bouton-retour').addEventListener('click', () => this.montrer('tables'));
    document.getElementById('bouton-envoyer').addEventListener('click', () => this.envoyer());
    document.getElementById('bouton-table-libre').addEventListener('click', () => {
      const nom = document.getElementById('champ-table-libre').value.trim();
      if (!nom) return this.annoncer('Donnez un nom a la table.', 'erreur');
      document.getElementById('champ-table-libre').value = '';
      this.ouvrirTable(nom);
    });
    document.getElementById('champ-recherche').addEventListener('input', (e) => {
      this.recherche = e.target.value.trim().toLowerCase();
      this.afficherCarte();
    });

    // Un jeton encore valide evite de retaper son mot de passe a chaque service.
    if (this.jeton && this.serveur) this.chargerTables().catch(() => this.montrer('connexion'));
  },

  /** Dans un navigateur ouvert depuis le poste, l'adresse est deja la bonne. */
  adresseParDefaut() {
    if (location.protocol.startsWith('http') && location.host) return location.host;
    return '';
  },

  base() {
    const adresse = String(this.serveur).replace(/^https?:\/\//, '').replace(/\/+$/, '');
    return 'http://' + adresse;
  },

  async appeler(chemin, options = {}) {
    const reponse = await fetch(this.base() + chemin, {
      method: options.corps ? 'POST' : 'GET',
      headers: {
        'Content-Type': 'application/json',
        ...(this.jeton ? { Authorization: 'Bearer ' + this.jeton } : {}),
      },
      body: options.corps ? JSON.stringify(options.corps) : undefined,
    });
    const resultat = await reponse.json();
    if (!resultat.ok) throw new Error(resultat.erreur || 'Le poste de caisse a refuse.');
    return resultat.valeur;
  },

  montrer(nom) {
    for (const ecran of document.querySelectorAll('.ecran')) ecran.classList.remove('actif');
    document.getElementById('ecran-' + nom).classList.add('actif');
  },

  annoncer(texte, ton = 'succes') {
    const boite = document.getElementById('annonce');
    boite.textContent = texte;
    boite.className = 'annonce ' + ton;
    boite.hidden = false;
    clearTimeout(this.minuteur);
    this.minuteur = setTimeout(() => { boite.hidden = true; }, 3200);
  },

  formater(montant) {
    return String(Math.round(Number(montant) || 0)).replace(/\B(?=(\d{3})+(?!\d))/g, ' ') + ' F';
  },

  async connexion() {
    const erreur = document.getElementById('erreur-connexion');
    erreur.hidden = true;
    this.serveur = document.getElementById('champ-serveur').value.trim();
    if (!this.serveur) {
      erreur.textContent = 'Indiquez l adresse du poste de caisse.';
      erreur.hidden = false;
      return;
    }
    try {
      const session = await this.appeler('/api/connexion', {
        corps: {
          identifiant: document.getElementById('champ-identifiant').value.trim(),
          motDePasse: document.getElementById('champ-motdepasse').value,
        },
      });
      this.jeton = session.jeton;
      this.utilisateur = session.utilisateur;
      localStorage.setItem('salle.serveur', this.serveur);
      localStorage.setItem('salle.jeton', this.jeton);
      document.getElementById('champ-motdepasse').value = '';
      await this.chargerTables();
    } catch (probleme) {
      erreur.textContent = probleme.message;
      erreur.hidden = false;
    }
  },

  async chargerTables() {
    const etat = await this.appeler('/api/tables');
    if (this.catalogue.length === 0) this.catalogue = await this.appeler('/api/catalogue');

    const grille = document.getElementById('grille-tables');
    grille.textContent = '';
    const places = etat.places.length > 0
      ? etat.places
      : etat.notes.map((n) => ({ libelle: n.libelle, occupee: true, noteId: n.id, total: n.totalTtc, aEnvoyer: n.aEnvoyer }));

    if (places.length === 0) {
      const vide = document.createElement('p');
      vide.className = 'vide';
      vide.textContent = 'Aucune table declaree. Ouvrez-en une par son nom, en bas.';
      grille.append(vide);
    }

    for (const place of places) {
      const tuile = document.createElement('button');
      tuile.type = 'button';
      tuile.className = 'tuile ' + (place.occupee ? 'occupee' : 'libre')
        + (place.aEnvoyer > 0 ? ' en-attente' : '');
      const nom = document.createElement('strong');
      nom.textContent = place.libelle;
      const detail = document.createElement('small');
      detail.textContent = place.occupee
        ? this.formater(place.total) + (place.aEnvoyer > 0 ? ' — ' + place.aEnvoyer + ' a envoyer' : '')
        : 'Libre';
      tuile.append(nom, detail);
      tuile.addEventListener('click', () => (place.occupee
        ? this.ouvrirNote(place.noteId)
        : this.ouvrirTable(place.libelle)));
      grille.append(tuile);
    }

    document.getElementById('titre-tables').textContent = 'Tables — ' + (this.utilisateur?.nom ?? 'salle');
    this.montrer('tables');
  },

  async ouvrirTable(libelle) {
    try {
      const note = await this.appeler('/api/table', { corps: { libelle } });
      this.note = note;
      this.afficherCommande();
    } catch (probleme) {
      this.annoncer(probleme.message, 'erreur');
    }
  },

  async ouvrirNote(id) {
    try {
      this.note = await this.appeler('/api/note/' + id);
      this.afficherCommande();
    } catch (probleme) {
      this.annoncer(probleme.message, 'erreur');
    }
  },

  afficherCommande() {
    document.getElementById('titre-commande').textContent = this.note.libelle;
    document.getElementById('total-commande').textContent = this.formater(this.note.totalTtc);

    const zone = document.getElementById('lignes-commande');
    zone.textContent = '';
    if ((this.note.lignes ?? []).length === 0) {
      const vide = document.createElement('p');
      vide.className = 'vide';
      vide.textContent = 'Rien sur cette table. Choisissez dans la carte ci-dessous.';
      zone.append(vide);
    }
    for (const ligne of this.note.lignes ?? []) {
      const envoyee = (ligne.quantiteEnvoyee ?? 0) >= ligne.quantite;
      const bloc = document.createElement('div');
      bloc.className = 'ligne' + (envoyee ? ' envoyee' : '');
      const nom = document.createElement('div');
      nom.className = 'nom';
      const titre = document.createElement('span');
      titre.textContent = ligne.designation;
      const detail = document.createElement('small');
      detail.textContent = this.formater(ligne.prixUnitaire) + (envoyee ? ' — envoye' : ' — a envoyer');
      nom.append(titre, detail);
      const qte = document.createElement('span');
      qte.className = 'qte';
      qte.textContent = '× ' + ligne.quantite;
      bloc.append(nom, qte);
      zone.append(bloc);
    }

    const bouton = document.getElementById('bouton-envoyer');
    const reste = this.note.aEnvoyer ?? 0;
    bouton.textContent = reste > 0 ? 'Envoyer en cuisine (' + reste + ')' : 'Tout est envoye';
    bouton.disabled = reste === 0;

    this.afficherCarte();
    this.montrer('commande');
  },

  afficherCarte() {
    const grille = document.getElementById('grille-carte');
    grille.textContent = '';
    const liste = this.catalogue.filter((a) => !this.recherche
      || (a.designation + ' ' + a.reference).toLowerCase().includes(this.recherche));

    for (const article of liste.slice(0, 120)) {
      const tuile = document.createElement('button');
      tuile.type = 'button';
      tuile.className = 'tuile';
      const nom = document.createElement('strong');
      nom.textContent = article.designation;
      const prix = document.createElement('small');
      prix.textContent = this.formater(article.prixUnitaire);
      tuile.append(nom, prix);
      tuile.addEventListener('click', () => this.ajouter(article));
      grille.append(tuile);
    }
  },

  async ajouter(article) {
    try {
      this.note = await this.appeler('/api/note/' + this.note.id + '/ligne', {
        corps: { reference: article.reference, quantite: 1, uniteVente: 'piece' },
      });
      this.afficherCommande();
      this.annoncer(article.designation + ' ajoute.');
    } catch (probleme) {
      this.annoncer(probleme.message, 'erreur');
    }
  },

  async envoyer() {
    try {
      const resultat = await this.appeler('/api/note/' + this.note.id + '/envoyer', { corps: {} });
      const postes = (resultat.postes ?? []).map((p) => p.poste + ' (' + p.articles + ')').join(', ');
      this.note = await this.appeler('/api/note/' + this.note.id);
      this.afficherCommande();
      this.annoncer(postes ? 'Parti en ' + postes + '.' : 'Bons imprimes au comptoir.');
    } catch (probleme) {
      this.annoncer(probleme.message, 'erreur');
    }
  },
};

document.addEventListener('DOMContentLoaded', () => Salle.demarrer());
