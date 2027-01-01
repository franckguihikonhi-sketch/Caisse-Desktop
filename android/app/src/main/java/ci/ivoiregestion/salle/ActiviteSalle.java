package ci.ivoiregestion.salle;

/*
 * Ivoire-Gestion Salle.
 *
 * Le telephone du serveur de salle n'est pas une caisse : il n'a ni base de
 * donnees, ni imprimante, ni argent. Il affiche l'ecran de salle servi par le
 * poste de caisse, sur le Wi-Fi du maquis. Tout le travail reste sur le poste :
 * c'est lui qui garde les tables, imprime les bons et encaisse.
 *
 * L'application ne fait donc que trois choses : demander l'adresse du poste une
 * seule fois, la retenir, et ouvrir cet ecran en plein ecran.
 */

import android.app.Activity;
import android.content.Context;
import android.content.SharedPreferences;
import android.graphics.Bitmap;
import android.net.ConnectivityManager;
import android.net.Network;
import android.net.NetworkCapabilities;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.view.KeyEvent;
import android.view.View;
import android.view.inputmethod.InputMethodManager;
import android.webkit.WebResourceError;
import android.webkit.WebResourceRequest;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.Button;
import android.widget.EditText;
import android.widget.TextView;

import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.Inet4Address;
import java.net.InetAddress;
import java.net.NetworkInterface;
import java.net.URL;
import java.util.Collections;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.atomic.AtomicBoolean;

public class ActiviteSalle extends Activity {

  /** On retient l'adresse du poste : on ne la retape pas a chaque service. */
  private static final String REGLAGES = "ivoire-gestion-salle";
  private static final String CLE_ADRESSE = "adresse_poste";

  private WebView vue;
  private View ecranAdresse;
  private EditText champAdresse;
  private TextView messageErreur;

  /** Vrai tant que la page de salle n'a pas pu s'afficher. */
  private boolean chargementRate;

  /** Derniere adresse essayee : elle est rappelee dans le message d'erreur. */
  private String derniereAdresse = "";

  private Button boutonChercher;

  /** Port d'ecoute propose par defaut dans les reglages du poste de caisse. */
  static final int PORT_PAR_DEFAUT = 8787;

  @Override
  protected void onCreate(Bundle etat) {
    super.onCreate(etat);
    setContentView(R.layout.activite_salle);

    vue = findViewById(R.id.vue_salle);
    ecranAdresse = findViewById(R.id.ecran_adresse);
    champAdresse = findViewById(R.id.champ_adresse);
    messageErreur = findViewById(R.id.message_erreur);
    Button ouvrir = findViewById(R.id.bouton_ouvrir);
    boutonChercher = findViewById(R.id.bouton_chercher);

    preparerVue();
    ouvrir.setOnClickListener(bouton -> ouvrirSalle(champAdresse.getText().toString()));
    boutonChercher.setOnClickListener(bouton -> chercherLaCaisse());

    String connue = reglages().getString(CLE_ADRESSE, "");
    champAdresse.setText(connue);
    if (!connue.isEmpty()) {
      ouvrirSalle(connue);
    }
  }

  private SharedPreferences reglages() {
    return getSharedPreferences(REGLAGES, Context.MODE_PRIVATE);
  }

  private void preparerVue() {
    WebSettings options = vue.getSettings();
    options.setJavaScriptEnabled(true);
    // L'ecran de salle garde l'adresse et le jeton du serveur d'un service a
    // l'autre : sans stockage local, il faudrait se reconnecter sans arret.
    options.setDomStorageEnabled(true);
    options.setUseWideViewPort(false);
    options.setBuiltInZoomControls(false);
    // Rien d'autre que le poste de caisse ne doit etre joignable depuis ici.
    options.setAllowFileAccess(false);
    options.setAllowContentAccess(false);

    vue.setWebViewClient(new WebViewClient() {
      @Override
      public void onPageStarted(WebView vueChargee, String adresse, Bitmap icone) {
        chargementRate = false;
      }

      @Override
      public void onPageFinished(WebView vueChargee, String adresse) {
        if (!chargementRate) {
          ecranAdresse.setVisibility(View.GONE);
          vue.setVisibility(View.VISIBLE);
        }
      }

      @Override
      public void onReceivedError(WebView vueChargee, WebResourceRequest demande,
                                  WebResourceError erreur) {
        if (demande != null && !demande.isForMainFrame()) {
          return;
        }
        chargementRate = true;
        afficherEcranAdresse(surWifi()
            ? getString(R.string.erreur_adresse, derniereAdresse)
            : getString(R.string.erreur_wifi));
      }
    });
  }

  /** Transforme ce que le serveur a tape en adresse utilisable. */
  static String adresseComplete(String saisie) {
    String propre = saisie == null ? "" : saisie.trim();
    if (propre.isEmpty()) {
      return "";
    }
    if (!propre.startsWith("http://") && !propre.startsWith("https://")) {
      propre = "http://" + propre;
    }
    // Sans port, on prend celui propose par defaut dans les reglages du poste.
    String sansSchema = propre.substring(propre.indexOf("://") + 3);
    if (!sansSchema.contains(":") && !sansSchema.contains("/")) {
      propre = propre + ":" + PORT_PAR_DEFAUT;
    }
    return propre;
  }

  /**
   * Le telephone est-il sur un Wi-Fi ? En 4G, le poste de caisse du maquis
   * n'est pas joignable : autant le dire clairement plutot que de laisser le
   * serveur chercher une faute dans l'adresse.
   */
  private boolean surWifi() {
    ConnectivityManager reseaux =
        (ConnectivityManager) getSystemService(Context.CONNECTIVITY_SERVICE);
    if (reseaux == null) {
      return true;
    }
    Network actif = reseaux.getActiveNetwork();
    if (actif == null) {
      return false;
    }
    NetworkCapabilities capacites = reseaux.getNetworkCapabilities(actif);
    if (capacites == null) {
      return true;
    }
    // Un cable ou un partage de connexion filaire fait aussi l'affaire.
    return capacites.hasTransport(NetworkCapabilities.TRANSPORT_WIFI)
        || capacites.hasTransport(NetworkCapabilities.TRANSPORT_ETHERNET);
  }

  private void ouvrirSalle(String saisie) {
    String adresse = adresseComplete(saisie);
    if (adresse.isEmpty()) {
      afficherEcranAdresse(getString(R.string.erreur_vide));
      return;
    }
    if (!surWifi()) {
      afficherEcranAdresse(getString(R.string.erreur_wifi));
      return;
    }
    reglages().edit().putString(CLE_ADRESSE, saisie.trim()).apply();
    fermerClavier();
    messageErreur.setVisibility(View.GONE);
    derniereAdresse = adresse;
    vue.loadUrl(adresse);
  }

  private void afficherEcranAdresse(String erreur) {
    vue.setVisibility(View.GONE);
    ecranAdresse.setVisibility(View.VISIBLE);
    if (erreur == null) {
      messageErreur.setVisibility(View.GONE);
      return;
    }
    messageErreur.setText(erreur);
    messageErreur.setVisibility(View.VISIBLE);
  }

  private void fermerClavier() {
    InputMethodManager clavier =
        (InputMethodManager) getSystemService(Context.INPUT_METHOD_SERVICE);
    if (clavier != null) {
      clavier.hideSoftInputFromWindow(champAdresse.getWindowToken(), 0);
    }
  }

  /**
   * Trouve le poste de caisse sans qu'on tape une adresse.
   *
   * Un maquis n'a pas d'informaticien : demander une adresse IP au serveur de
   * salle, c'est demander l'impossible. Le telephone interroge donc lui-meme
   * les machines de son propre reseau Wi-Fi, et reconnait la caisse a sa carte
   * d'identite.
   */
  private void chercherLaCaisse() {
    if (!surWifi()) {
      afficherEcranAdresse(getString(R.string.erreur_wifi));
      return;
    }
    String base = prefixeReseau();
    if (base == null) {
      afficherEcranAdresse(getString(R.string.erreur_reseau_inconnu));
      return;
    }

    boutonChercher.setEnabled(false);
    boutonChercher.setText(R.string.bouton_recherche_en_cours);
    messageErreur.setVisibility(View.GONE);

    final Handler principal = new Handler(Looper.getMainLooper());
    final AtomicBoolean trouve = new AtomicBoolean(false);
    final ExecutorService equipe = Executors.newFixedThreadPool(24);

    for (int dernier = 1; dernier <= 254; dernier++) {
      final String candidat = base + dernier;
      equipe.execute(() -> {
        if (trouve.get() || !estLaCaisse(candidat)) {
          return;
        }
        if (trouve.compareAndSet(false, true)) {
          principal.post(() -> {
            finRecherche(equipe);
            champAdresse.setText(candidat + ":" + PORT_PAR_DEFAUT);
            ouvrirSalle(candidat + ":" + PORT_PAR_DEFAUT);
          });
        }
      });
    }

    equipe.shutdown();
    // Au-dela de vingt secondes, le reseau a repondu ou ne repondra pas.
    principal.postDelayed(() -> {
      if (!trouve.get()) {
        finRecherche(equipe);
        afficherEcranAdresse(getString(R.string.erreur_recherche));
      }
    }, 20000);
  }

  private void finRecherche(ExecutorService equipe) {
    equipe.shutdownNow();
    boutonChercher.setEnabled(true);
    boutonChercher.setText(R.string.bouton_chercher);
  }

  /** L'adresse du telephone donne le voisinage ou chercher : 192.168.1. par exemple. */
  private String prefixeReseau() {
    try {
      for (NetworkInterface carte : Collections.list(NetworkInterface.getNetworkInterfaces())) {
        if (!carte.isUp() || carte.isLoopback()) {
          continue;
        }
        for (InetAddress adresse : Collections.list(carte.getInetAddresses())) {
          if (adresse instanceof Inet4Address && !adresse.isLoopbackAddress()) {
            String complete = adresse.getHostAddress();
            return complete.substring(0, complete.lastIndexOf('.') + 1);
          }
        }
      }
    } catch (Exception panne) {
      return null;
    }
    return null;
  }

  /** Cette machine est-elle un poste Ivoire-Gestion avec la salle ouverte ? */
  private boolean estLaCaisse(String adresse) {
    HttpURLConnection lien = null;
    try {
      URL cible = new URL("http://" + adresse + ":" + PORT_PAR_DEFAUT + "/api/sante");
      lien = (HttpURLConnection) cible.openConnection();
      lien.setConnectTimeout(1200);
      lien.setReadTimeout(1200);
      lien.setRequestMethod("GET");
      if (lien.getResponseCode() != 200) {
        return false;
      }
      StringBuilder recu = new StringBuilder();
      try (InputStream flux = lien.getInputStream()) {
        byte[] morceau = new byte[256];
        int lus;
        while ((lus = flux.read(morceau)) > 0 && recu.length() < 2048) {
          recu.append(new String(morceau, 0, lus, "UTF-8"));
        }
      }
      return recu.toString().contains("ivoire-gestion-salle");
    } catch (Exception horsService) {
      return false;
    } finally {
      if (lien != null) {
        lien.disconnect();
      }
    }
  }

  /**
   * Le bouton retour recule dans l'ecran de salle, par exemple d'une table vers
   * la liste. Quand il n'y a plus ou reculer, il ramene au choix de l'adresse
   * plutot que de fermer l'application en plein service.
   */
  @Override
  public boolean onKeyDown(int touche, KeyEvent evenement) {
    if (touche == KeyEvent.KEYCODE_BACK && vue.getVisibility() == View.VISIBLE) {
      if (vue.canGoBack()) {
        vue.goBack();
      } else {
        afficherEcranAdresse(null);
      }
      return true;
    }
    return super.onKeyDown(touche, evenement);
  }
}
