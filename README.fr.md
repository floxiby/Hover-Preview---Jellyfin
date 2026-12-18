# Hover Preview 1.1.0

Plugin Jellyfin Web de prévisualisation au survol des films, séries et épisodes. Développeur : floxiby. Licence GPL-3.0-only.

## Compilation manuelle

Jellyfin 12.4, SDK .NET 10. Aucun JavaScript Injector nécessaire.

`dotnet restore` puis `dotnet build -c Release`.

Arrêter Jellyfin, sauvegarder l’ancienne version hors du dossier des extensions et copier la DLL compilée, meta.json, icon.png et thumb.png dans le dossier `HoverPreview_1.1.0.0`. Conserver la configuration XML et, après le premier enregistrement de règles, le fichier `HoverPreview.trailers.json` dans le dossier de configurations des extensions. Redémarrer puis Ctrl+F5.

La version publique est disponible via le catalogue Jellyfin ou les releases GitHub.

## Administration

Deux onglets : Configuration de l’interface (les cinq sections précédentes restent disponibles) et Gestion des bandes-annonces.

1. Lancer l’analyse manuelle des films et séries de toutes les bibliothèques. Les épisodes restent pris en charge au survol mais sont exclus de l'audit.
2. Examiner les statistiques, les anomalies ou tous les médias. Filtrer par titre, bibliothèque, type, statut.
3. Ouvrir « Gérer » sur un média pour ajouter, remplacer ou supprimer une URL manuelle, corriger la langue ou bloquer une référence incorrecte pour ce média ou globalement.
4. Actualiser Jellyfin Web après une modification de règle. Le moteur privilégie une source locale, puis une URL manuelle, puis les références distantes de Jellyfin ; à source identique, la priorité des langues s'applique.
5. Les règles sont indépendantes de la configuration d'interface. Elles ne sont pas incluses dans son export JSON et ne modifient pas les métadonnées Jellyfin natives.

## Limites

- Sans clé API, l'état YouTube est indicatif (oEmbed). Une vidéo privée, supprimée ou non intégrable n'est pas nécessairement distinguable. Les réponses incertaines sont classées « Non vérifiable ».
- Les fichiers locaux sont vérifiés sur les chemins déjà indexés par Jellyfin. Un fichier inaccessible et un fichier absent peuvent produire le même résultat. Les références entièrement supprimées de la base ne peuvent pas être contrôlées individuellement.
- Les URL HTTPS publiques de YouTube, Dailymotion, Vimeo et les liens directs MP4/WebM sont acceptés. Les liens privés Vimeo avec hash ne sont pas pris en charge. La lecture externe dépend des règles de la plateforme, du navigateur et de la CSP.
- Limite connue en 1.1.0 : Dailymotion exige désormais un Player ID et son ancien lecteur intégré peut renvoyer HTTP 403. Le lien vers le site source reste disponible. Les erreurs YouTube et navigateur peuvent subsister.
- Aucun accès externe arbitraire depuis le serveur : la vérification réseau ne contacte que le point de terminaison oEmbed YouTube, sans redirection. Les liens directs sont lus dans le navigateur.
- Les résultats d'analyse ne sont conservés que dans la page d'administration ouverte. Les corrections et blocages persistent sur le serveur. Il n'y a pas d'analyse automatique ni de recherche automatique.
- Aucun signalement utilisateur ni API d'intégration dédiée au futur Media Issue Reporter.

## Liste de vérification locale

- Compilation, démarrage, accès aux deux onglets et persistance des réglages existants.
- Analyse et filtres : absence de référence, URL YouTube indisponible, lien inconnu, fichier local inaccessible.
- Ajouter/supprimer une URL manuelle. Vérifier la priorité local > manuel > distant ; vérifier la langue.
- Bloquer pour un média puis débloquer ; bloquer globalement une URL YouTube et vérifier les variantes de lien.
- Vérifier les quatre fournisseurs (si disponibles), les 50 ms de délai, le son, le retour à l’image et le comportement si YouTube est désactivé.
- Avec un compte non administrateur : accès au survol autorisé pour les médias accessibles, impossibilité d'analyser/modifier la configuration et de consulter les références d'un média non accessible.
- Vérifier les plugins installés et les fonctionnalités 1.0.0.

Compilation .NET 10 / Jellyfin 12.4 réalisée, tests automatisés du stockage, des URL et des décorateurs d'autorisation, vérifications de syntaxe JavaScript. Le test Playwright de l'interface et du survol nécessite un navigateur installé (non exécuté dans l'environnement de compilation). La lecture YouTube a été validée localement par le mainteneur ; Dailymotion conserve la limite connue ci-dessus.
