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
import android.os.Bundle;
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

  @Override
  protected void onCreate(Bundle etat) {
    super.onCreate(etat);
    setContentView(R.layout.activite_salle);

    vue = findViewById(R.id.vue_salle);
    ecranAdresse = findViewById(R.id.ecran_adresse);
    champAdresse = findViewById(R.id.champ_adresse);
    messageErreur = findViewById(R.id.message_erreur);
    Button ouvrir = findViewById(R.id.bouton_ouvrir);

    preparerVue();
    ouvrir.setOnClickListener(bouton -> ouvrirSalle(champAdresse.getText().toString()));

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
        afficherEcranAdresse(getString(R.string.erreur_adresse));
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
      propre = propre + ":8787";
    }
    return propre;
  }

  private void ouvrirSalle(String saisie) {
    String adresse = adresseComplete(saisie);
    if (adresse.isEmpty()) {
      afficherEcranAdresse(getString(R.string.erreur_adresse));
      return;
    }
    reglages().edit().putString(CLE_ADRESSE, saisie.trim()).apply();
    fermerClavier();
    messageErreur.setVisibility(View.GONE);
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
