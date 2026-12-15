# Hover Preview 1.0.0
Plugin Jellyfin Web de prévisualisation au survol des films, séries et épisodes. Développeur : floxiby. Licence GPL-3.0-only.

## Installation
Jellyfin 12.4. Aucun JavaScript Injector nécessaire. Après publication, ajouter le dépôt `https://raw.githubusercontent.com/floxiby/Hover-Preview---Jellyfin/main/manifest.json` dans Tableau de bord > Extensions > Dépôts. Installer Hover Preview et redémarrer.

## Compilation manuelle
Avec le SDK .NET 10 : `dotnet restore` puis `dotnet build -c Release`. Arrêter Jellyfin, sauvegarder l’ancienne version hors du dossier des extensions et copier la DLL compilée, meta.json, icon.png et thumb.png dans le dossier HoverPreview_1.0.0.0. Conserver la configuration XML. Redémarrer puis Ctrl+F5.

## Configuration
Les cinq onglets permettent de régler les délais, l’apparence, les métadonnées, les bandes-annonces et l’import/export JSON. Les bandes-annonces locales sont prioritaires. YouTube est facultatif. Les réglages sont globaux.

## Limites
Les requêtes API natives peuvent se terminer après fermeture du survol. Les URL locales natives peuvent contenir un jeton. Les avertissements YouTube et navigateur peuvent subsister. Aucune certification de sécurité.
