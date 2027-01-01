'use strict';

/**
 * Les deux claviers a l'ecran, appelables depuis n'importe quel onglet.
 *
 * Deux petits boutons restent poses en bas a droite, par-dessus tous les
 * ecrans : « 123 » ouvre le pave des chiffres, « ABC » celui des lettres.
 * Ils ne sont pas dans les onglets mais au-dessus, pour deux raisons : ils
 * suivent le caissier partout sans qu'on ait a les recopier dans quinze
 * ecrans, et ils restent accessibles jusque dans les boites de saisie.
 *
 * Regle de fond : le clavier ne vole jamais le focus du champ. Chaque touche
 * annule le comportement par defaut du doigt pose dessus, sinon le champ
 * perdrait le curseur et la frappe partirait dans le vide.
 */

/* Ou le clavier a ete pose la derniere fois, et a quelle taille. La caisse
   est un ecran tactile pose sur un comptoir : selon la caissiere, le pave
   doit tomber a gauche ou a droite, et les touches doivent etre lisibles
   d'un coup d'oeil. On retient donc les deux reglages. */
const CLE_POSITION = 'clavier.position';
const CLE_TAILLE = 'clavier.taille';
const TAILLES = ['moyen', 'grand', 'geant'];

const ClavierEcran = {
  cible: null,
  pave: null,
  dock: null,
  mode: null,
  taille: null,
  position: null,

  /** Taille des touches, retenue d'une fois sur l'autre. */
  lireTaille() {
    if (this.taille) return this.taille;
    let retenue = null;
    try {
      retenue = localStorage.getItem(CLE_TAILLE);
    } catch (_erreur) {
      retenue = null;
    }
    this.taille = TAILLES.includes(retenue) ? retenue : 'grand';
    return this.taille;
  },

  changerTaille() {
    const suivante = TAILLES[(TAILLES.indexOf(this.lireTaille()) + 1) % TAILLES.length];
    this.taille = suivante;
    try {
      localStorage.setItem(CLE_TAILLE, suivante);
    } catch (_erreur) {
      // Mode prive ou stockage plein : le reglage vaut pour cette session.
    }
    this.appliquerTaille();
  },

  appliquerTaille() {
    if (!this.pave) return;
    for (const t of TAILLES) this.pave.classList.toggle('taille-' + t, t === this.lireTaille());
    // Un pave agrandi peut depasser du bord : on le ramene dans l'ecran.
    const place = this.position;
    if (place) this.deplacerA(place.x, place.y);
  },

  /** Position retenue, en pixels depuis le haut et la gauche. */
  lirePosition() {
    if (this.position) return this.position;
    try {
      const brut = JSON.parse(localStorage.getItem(CLE_POSITION) || 'null');
      if (brut && Number.isFinite(brut.x) && Number.isFinite(brut.y)) this.position = brut;
    } catch (_erreur) {
      this.position = null;
    }
    return this.position;
  },

  /**
   * Pose le pave a l'endroit demande, sans jamais le laisser sortir de
   * l'ecran : un clavier a moitie dehors ne se rattrape plus au doigt.
   */
  deplacerA(x, y) {
    if (!this.pave) return;
    const cadre = this.pave.getBoundingClientRect();
    const marge = 4;
    const gauche = Math.min(Math.max(marge, x), Math.max(marge, window.innerWidth - cadre.width - marge));
    const haut = Math.min(Math.max(marge, y), Math.max(marge, window.innerHeight - cadre.height - marge));
    this.position = { x: gauche, y: haut };
    this.pave.style.left = gauche + 'px';
    this.pave.style.top = haut + 'px';
    this.pave.style.right = 'auto';
    this.pave.style.bottom = 'auto';
    this.pave.style.transform = 'none';
    try {
      localStorage.setItem(CLE_POSITION, JSON.stringify(this.position));
    } catch (_erreur) {
      // Sans stockage, le clavier revient a sa place par defaut demain.
    }
  },

  /** Rend l'en-tete du pave saisissable au doigt pour le promener a l'ecran. */
  rendreDeplacable(poignee) {
    let depart = null;
    const bouger = (evenement) => {
      if (!depart) return;
      evenement.preventDefault();
      this.deplacerA(evenement.clientX - depart.dx, evenement.clientY - depart.dy);
    };
    const lacher = () => {
      depart = null;
      window.removeEventListener('pointermove', bouger);
      window.removeEventListener('pointerup', lacher);
      this.pave?.classList.remove('en-deplacement');
    };
    poignee.addEventListener('pointerdown', (evenement) => {
      // Les boutons de l'en-tete gardent leur role : on ne traine que le cadre.
      if (evenement.target.closest('button')) return;
      const cadre = this.pave.getBoundingClientRect();
      depart = { dx: evenement.clientX - cadre.left, dy: evenement.clientY - cadre.top };
      this.pave.classList.add('en-deplacement');
      window.addEventListener('pointermove', bouger);
      window.addEventListener('pointerup', lacher);
      evenement.preventDefault();
    });
  },

  /**
   * Retient le dernier champ touche. C'est lui qui recevra la frappe, meme
   * apres que le doigt a quitte le champ pour aller sur le clavier.
   */
  suivreFocus() {
    document.addEventListener('focusin', (evenement) => {
      const element = evenement.target;
      if (!this.estSaisissable(element)) return;
      this.cible = element;
      if (this.pave) this.dessinerTouches();
    });
  },

  estSaisissable(element) {
    if (!element || !element.tagName) return false;
    return ClavierSaisie.accepteLaFrappe({
      balise: element.tagName,
      type: element.type,
      lectureSeule: element.readOnly,
      desactive: element.disabled,
    });
  },

  /** Les deux boutons d'appel, poses une fois pour toutes. */
  installer() {
    if (this.dock) return this.dock;
    this.suivreFocus();

    this.dock = creer('div', { classe: 'dock-clavier', attributs: { id: 'dock-clavier' } }, [
      creer('button', {
        classe: 'appel-clavier chiffres',
        texte: '123',
        attributs: {
          type: 'button',
          title: 'Clavier des chiffres (0 a 9) avec effacement',
          'aria-label': 'Ouvrir le clavier des chiffres',
        },
        sur: { click: () => this.basculer('chiffres') },
      }),
      creer('button', {
        classe: 'appel-clavier lettres',
        texte: 'ABC',
        attributs: {
          type: 'button',
          title: 'Clavier des lettres (A a Z)',
          'aria-label': 'Ouvrir le clavier des lettres',
        },
        sur: { click: () => this.basculer('lettres') },
      }),
    ]);
    document.body.append(this.dock);
    return this.dock;
  },

  basculer(mode) {
    if (this.pave && this.mode === mode) return this.fermer();
    return this.ouvrir(mode);
  },

  ouvrir(mode) {
    this.mode = mode;
    if (!this.pave) {
      this.pave = creer('div', {
        classe: 'pave-clavier',
        attributs: { id: 'pave-clavier', role: 'group', 'aria-label': 'Clavier a l ecran' },
      });
      // Poser le doigt sur le cadre ne doit pas sortir du champ en cours.
      this.pave.addEventListener('mousedown', (e) => e.preventDefault());
      document.body.append(this.pave);
    }
    this.appliquerTaille();
    this.dessinerTouches();
    // La place retenue est reappliquee apres le dessin : la hauteur du pave
    // depend des touches, donc du mode.
    const place = this.lirePosition();
    if (place) this.deplacerA(place.x, place.y);
    for (const bouton of $$('.appel-clavier')) {
      bouton.classList.toggle('actif', bouton.classList.contains(mode));
    }
    // Le champ vise ne doit pas rester cache derriere le pave.
    if (this.cible?.scrollIntoView) {
      this.cible.scrollIntoView({ block: 'nearest' });
    }
  },

  fermer() {
    if (this.pave) this.pave.remove();
    this.pave = null;
    this.mode = null;
    for (const bouton of $$('.appel-clavier')) bouton.classList.remove('actif');
  },

  dessinerTouches() {
    if (!this.pave) return;
    vider(this.pave);

    const rangees = this.mode === 'lettres'
      ? ClavierSaisie.TOUCHES_LETTRES
      : ClavierSaisie.TOUCHES_CHIFFRES;

    const entete = creer('div', { classe: 'entete-pave' }, [
      creer('span', {
        classe: 'poignee-pave',
        texte: '\u2630',
        attributs: { title: 'Glissez pour deplacer le clavier ou vous voulez', 'aria-hidden': 'true' },
      }),
      creer('span', {
        classe: 'cible-pave',
        texte: this.cible
          ? 'Vous ecrivez dans : ' + this.nomDuChamp(this.cible)
          : 'Touchez d abord la case a remplir.',
      }),
      creer('button', {
        classe: 'fermer-pave taille-pave',
        texte: 'A+',
        attributs: { type: 'button', title: 'Changer la taille des touches' },
        sur: { click: () => this.changerTaille() },
      }),
      creer('button', {
        classe: 'fermer-pave',
        texte: 'Fermer',
        attributs: { type: 'button' },
        sur: { click: () => this.fermer() },
      }),
    ]);
    this.rendreDeplacable(entete);
    this.pave.append(entete);

    const grille = creer('div', { classe: 'touches-pave ' + this.mode });
    for (const rangee of rangees) {
      const ligne = creer('div', { classe: 'rangee-pave' });
      for (const touche of rangee) ligne.append(this.bouton(touche));
      grille.append(ligne);
    }
    this.pave.append(grille);
  },

  /** Le nom lisible du champ vise, pour qu'on sache ou l'on tape. */
  nomDuChamp(champ) {
    const etiquette = champ.closest?.('label')?.textContent?.trim();
    const nom = etiquette || champ.getAttribute('placeholder')
      || champ.getAttribute('aria-label') || champ.name || 'cette case';
    return nom.length > 40 ? nom.slice(0, 40) + '...' : nom;
  },

  bouton(touche) {
    const effacement = touche === ClavierSaisie.EFFACER;
    const classes = ['touche-pave'];
    if (effacement) classes.push('effacer');
    if (touche === 'Espace') classes.push('espace');

    const bouton = creer('button', {
      classe: classes.join(' '),
      texte: effacement ? '\u232b' : touche,
      attributs: {
        type: 'button',
        ...(effacement ? { 'aria-label': 'Effacer un caractere' } : {}),
      },
      sur: { click: () => this.frapper(touche) },
    });
    // Empeche la perte du curseur : c'est ce qui fait qu'on peut enchainer
    // les touches sans retoucher le champ entre chaque.
    bouton.addEventListener('mousedown', (e) => e.preventDefault());
    return bouton;
  },

  /** Ecrit la touche dans le champ vise, et previent l'application. */
  frapper(touche) {
    const champ = this.cible;
    if (!champ || !document.body.contains(champ) || !this.estSaisissable(champ)) {
      this.cible = null;
      this.dessinerTouches();
      return annoncer('Touchez d abord la case a remplir, puis tapez.', 'avertissement');
    }
    if (!ClavierSaisie.toucheAutorisee(touche, { type: champ.type })) {
      return annoncer('Cette case n accepte que des chiffres.', 'avertissement');
    }

    // Un champ nombre ne rend pas toujours sa selection : on ecrit a la fin.
    let debut = null;
    let fin = null;
    try {
      debut = champ.selectionStart;
      fin = champ.selectionEnd;
    } catch (_erreur) {
      debut = null;
      fin = null;
    }

    const resultat = ClavierSaisie.appliquer(champ.value, touche, { debut, fin });
    champ.value = resultat.valeur;
    try {
      champ.setSelectionRange(resultat.curseur, resultat.curseur);
    } catch (_erreur) {
      // Les champs nombre refusent la selection : sans importance.
    }
    champ.focus();
    // Les ecrans ecoutent « input » (recherche, totaux, monnaie rendue) : sans
    // cet evenement, le texte apparaitrait sans que rien ne se recalcule.
    champ.dispatchEvent(new Event('input', { bubbles: true }));
    champ.dispatchEvent(new Event('change', { bubbles: true }));
  },
};

if (typeof globalThis !== 'undefined') globalThis.ClavierEcran = ClavierEcran;
