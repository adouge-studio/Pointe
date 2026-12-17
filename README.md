# Pointé

Application pour les intérimaires : notez vos heures chaque jour et obtenez une estimation de votre paie, majorations comprises.

Elle fonctionne sur téléphone et sur ordinateur, sans compte, et même sans connexion une fois installée.

![Accueil, calendrier et bilan sur téléphone](docs/apercu.png)

## Fonctionnalités

**Saisie des heures**
- Heure de début, heure de fin et pause, y compris pour les postes qui passent minuit
- Tarif à l'heure ou à la journée, avec demi-journée possible
- Pointeuse avec pause, qui remplit la journée à votre place
- Répétition d'une journée sur plusieurs jours, duplication, calendrier avec les jours fériés français

**Majorations**
- Nuit, samedi, dimanche, jours fériés ou toute autre plage : vous fixez les heures, les jours et le taux, en % ou en €/h
- Cumul des majorations ou application de la plus avantageuse
- Période de validité, pour garder l'historique quand un taux change
- Heures supplémentaires hebdomadaires à deux paliers (25 % puis 50 % par défaut)

**Paie**
- IFM, congés payés, panier repas, transport et primes
- Estimation du net après cotisations et impôt à la source
- Bilan par semaine, par mois et par année, comparaison avec la fiche de paie, suivi des acomptes

**Le reste**
- Plusieurs missions et agences, rappel de fin de contrat, objectif mensuel
- Alertes au-delà de 10 h par jour ou de 48 h par semaine, ou en dessous de 11 h de repos
- Partage du relevé d'heures, impression ou PDF, export pour tableur
- Sauvegarde et restauration, thème clair ou sombre

## Utiliser l'application

Ouvrez `index.html` dans un navigateur récent. Il n'y a rien à installer ni à compiler.

Le mode hors ligne et l'installation sur téléphone demandent une adresse en `https://`, par exemple avec GitHub Pages.

### Mettre en ligne avec GitHub Pages

1. Envoyez le projet dans un dépôt GitHub.
2. Dans le dépôt, ouvrez **Settings**, puis **Pages**.
3. Sous **Build and deployment**, choisissez **Deploy from a branch**, la branche `main` et le dossier `/ (root)`.
4. L'application est en ligne quelques minutes plus tard à l'adresse `https://<votre-pseudo>.github.io/<nom-du-depot>/`.

Sur téléphone, ouvrez cette adresse puis choisissez « Ajouter à l'écran d'accueil ».

## Vos données

Tout est enregistré dans le navigateur de l'appareil. Rien n'est envoyé sur internet, et deux appareils ne se synchronisent pas. Effacer les données du navigateur efface aussi vos heures : téléchargez régulièrement une sauvegarde depuis les réglages.

## Comment la paie est calculée

- **Majorations** : chaque minute est comparée aux plages définies. Une plage qui passe minuit appartient au jour où elle commence.
- **Pause** : non payée. Sans heure précise, elle est placée au milieu du poste.
- **Heures supplémentaires** : comptées du lundi au dimanche, mission par mission, et ajoutées aux autres majorations. Les journées au forfait n'en génèrent pas.
- **Forfait journée** : pour les majorations, la valeur d'une heure est le forfait divisé par la durée d'une journée complète.
- **IFM** : 10 % du salaire brut. **Congés payés** : 10 % du salaire brut et de l'IFM.
- **Net** : total brut moins les cotisations (22 % par défaut) et l'impôt. Panier et transport sont ajoutés sans cotisations.

Tous ces taux se modifient dans les réglages. Le résultat reste une estimation : seule la fiche de paie fait foi.

## Développement

JavaScript, HTML et CSS, sans dépendance.

| Fichier | Rôle |
| --- | --- |
| `js/calc.js` | Calcul de la paie, sans lien avec l'interface |
| `js/store.js` | Enregistrement, sauvegarde, restauration |
| `js/ui.js` | Éléments d'interface communs |
| `js/forms.js` | Formulaires de journée, mission et majoration |
| `js/views.js` | Les cinq écrans |
| `js/app.js` | Démarrage et navigation |
| `sw.js` | Mode hors ligne |

Pour lancer un serveur local : `python -m http.server 8123`. Ajoutez `?sw` à l'adresse pour tester le mode hors ligne.

Les tests du calcul s'exécutent en ouvrant `tests/index.html`. Si vous ajoutez un fichier, inscrivez-le dans la liste de `sw.js`.
