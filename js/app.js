/* Démarrage, navigation, thème, installation. */
(function () {
  "use strict";

  const { h, icon, toast } = UI;
  const TABS = [["accueil", "Accueil", "home"], ["heures", "Heures", "calendar"], ["bilan", "Bilan", "chart"], ["tarifs", "Tarifs", "rate"], ["reglages", "Réglages", "settings"]];
  const main = document.getElementById("main");
  const nav = document.getElementById("nav");
  let quiet = false;
  let installEvent = null;

  const current = () => {
    const name = location.hash.slice(1);
    return TABS.some(([id]) => id === name) ? name : "accueil";
  };

  const App = {
    render() {
      const view = current();
      main.replaceChildren(...[Views[view]()].flat(Infinity).filter(Boolean));
      nav.replaceChildren(...TABS.map(([id, label, name]) =>
        h("a", { href: "#" + id, "aria-current": id === view ? "page" : null }, icon(name), h("span", null, label))));
      document.title = TABS.find(([id]) => id === view)[1] + " | Pointé";
    },

    /** Enregistre sans redessiner l'écran, pour ne pas perdre le champ en cours de saisie. */
    quietly(fn) {
      quiet = true;
      try {
        fn();
      } finally {
        quiet = false;
      }
    },

    applyTheme() {
      const { theme } = Store.state.settings;
      if (theme === "auto") delete document.documentElement.dataset.theme;
      else document.documentElement.dataset.theme = theme;
    },

    canInstall: () => installEvent !== null,
    async install() {
      installEvent.prompt();
      await installEvent.userChoice;
      installEvent = null;
      App.render();
    },
  };
  window.App = App;

  Store.onChange((saved) => {
    if (!saved) toast("Enregistrement impossible : le stockage du navigateur est plein ou bloqué.");
    if (!quiet) App.render();
  });
  window.addEventListener("hashchange", () => {
    App.render();
    window.scrollTo(0, 0);
  });
  window.addEventListener("beforeinstallprompt", (e) => {
    e.preventDefault();
    installEvent = e;
    if (current() === "reglages") App.render();
  });

  // Un changement de jour pendant que l'appli reste ouverte doit se voir au retour.
  let shownDay = UI.today();
  document.addEventListener("visibilitychange", () => {
    if (document.hidden || shownDay === UI.today()) return;
    shownDay = UI.today();
    App.render();
  });

  document.getElementById("add").addEventListener("click", () =>
    Forms.entryForm(current() === "heures" ? { date: Views.selectedDay() } : null));

  App.applyTheme();
  App.render();

  // Demande au navigateur de ne pas effacer les données quand l'espace manque.
  if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {});

  // Hors ligne : inutile en développement local, sauf avec ?sw dans l'adresse.
  const local = ["localhost", "127.0.0.1"].includes(location.hostname);
  if ("serviceWorker" in navigator && location.protocol.startsWith("http") && (!local || location.search.includes("sw"))) {
    navigator.serviceWorker.register("sw.js").catch((err) => console.error("Mode hors ligne indisponible", err));
  }
})();
