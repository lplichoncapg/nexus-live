# nexus-live

Mod Claude Code : le panneau « Ton espace, en direct » affiche un espace de mission PLM Nexus à côté de la conversation, dans Claude Code Desktop. Il lit `current.json` puis `<espace>/workspace.json` dans le dossier des espaces, se met à jour après chaque appel à `nexus/store.py` et toutes les 2 s, et n'écrit jamais rien. Données de démonstration entièrement fictives.

Le bloc « Fichiers partagés » liste les fichiers du dossier `<espace>/fichiers/` (par exemple le planning Excel), avec leur date de mise à jour.

Le panneau s'ouvre au démarrage de la session. « Masquer » le ferme ; « Afficher l'espace Nexus », au-dessus de la zone de saisie, le rouvre, comme la commande `/nexus-live`.

## Installer

Le dépôt est privé : il faut un compte GitHub invité sur le dépôt, et GitHub configuré sur le poste (`gh auth login`, puis `gh auth setup-git`).

Dans Claude Code Desktop : cliquer sur + à côté de la zone de saisie, puis Plugins, Add marketplace avec `lplichoncapg/nexus-live`, puis Add plugin.

À l'invite d'une session dans un terminal :

```
/plugin install nexus-live --marketplace lplichoncapg/nexus-live
```

Depuis un shell :

```
claude plugin install nexus-live --marketplace lplichoncapg/nexus-live
```

Répondre `y` pour ajouter la marketplace, puis choisir une portée. Le panneau s'ouvre à chaque session de cette portée : préférer la portée projet, sur un dossier dédié à Nexus.

## Lire un espace partagé

Option « Dossier des espaces » (`workspacesDir`) : le dossier qui contient `current.json`. Pour un espace partagé par OneDrive, ajouter le dossier partagé « Nexus-partage » à son OneDrive (« Ajouter un raccourci à Mes fichiers »), puis indiquer son chemin local, par exemple :

```
C:\Users\<toi>\OneDrive - <organisation>\Nexus-partage\workspaces
```

Laissé à `workspaces`, le mod lit le dossier `workspaces` du projet ouvert.

## Dossiers partagés

Le bandeau « Dossiers partagés » est la colonne de droite du panneau « Ton espace » : il liste les dossiers OneDrive et SharePoint synchronisés sur le poste, avec leurs fichiers. Quand le panneau est trop étroit, il passe sous l'espace. Il se relit toutes les 5 s quand il est affiché. « Masquer » le replie, y compris pour les sessions suivantes ; « Dossiers partagés », en haut du panneau, ou `/nexus-dossiers` le déplie.

- Sur macOS, il trouve les raccourcis vers les dossiers partagés (« Fichiers de <propriétaire> - <dossier> », ouverts d'office) et les bibliothèques SharePoint, dans `~/Library/CloudStorage`. Sous Windows, il montre le dossier OneDrive professionnel (`%OneDriveCommercial%`).
- Presser un dossier l'ouvre ou le ferme et le sélectionne ; « + Dossier » y crée un dossier (les caractères que SharePoint refuse sont refusés), « Finder » l'ouvre.
- Presser un fichier le cite dans la question (`@"chemin"`) ; un fichier `.bpmn` s'ouvre en aperçu dans « Ton espace » (voir plus bas).
- « + Partagé » explique comment ajouter un dossier partagé (un raccourci depuis OneDrive sur le Web : le mod ne peut pas partager lui-même) et permet d'épingler n'importe quel dossier du poste.

Les mêmes actions en commande :

```
/nexus-dossiers                    déplie le bandeau
/nexus-dossiers ajouter <chemin>   épingle un dossier
/nexus-dossiers retirer <chemin>   le retire du bandeau
/nexus-dossiers nouveau <nom>      crée un sous-dossier dans le dossier sélectionné
```

Option « Adresse de OneDrive sur le Web » (`oneDriveUrl`) : le lien « Ouvrir OneDrive », par exemple `https://<organisation>-my.sharepoint.com`.

## Aperçu BPMN

Un fichier BPMN 2.0 (`.bpmn`) s'affiche en schéma dans « Ton espace » : dans la colonne de gauche quand la place le permet (**Aperçu | Espace | Dossiers partagés**), sinon en bas du panneau, sur toute sa largeur. Dans le terminal, il est dessiné en caractères (couloirs, tâches, passerelles, flux et libellés) ; dans Claude Code Desktop, en image, aux couleurs de PLM Nexus, avec le détail de chaque élément au survol. Le mod lit la mise en page enregistrée dans le fichier (DI, comme l'écrivent bpmn.io, Camunda Modeler ou Signavio) ; un fichier qui n'en a pas est disposé automatiquement. L'aperçu se relit à chaque modification du fichier, y compris quand Claude l'édite, et une version qui ne se lit pas laisse la précédente affichée avec l'erreur. Rien n'est jamais écrit.

Pour l'ouvrir :

- presser le fichier dans le bandeau « Dossiers partagés » ;
- `/nexus-apercu <chemin>`, ou `/nexus-apercu` seul pour rouvrir le dernier ;
- « Voir l'aperçu BPMN », proposé au-dessus de la zone de saisie quand Claude vient de lire ou d'écrire un `.bpmn`.

À l'ouverture, le panneau demande plus de largeur. Les panneaux du mod se rangent à droite de la conversation, et Claude Code leur laisse au plus 45 % de la largeur du terminal, même redimensionnés à la main. Quand la place manque pour trois colonnes (c'est le cas sur un terminal d'environ 200 caractères), l'aperçu s'ouvre en bas du panneau, sur toute sa largeur, sous l'espace et les dossiers, et le panneau défile jusqu'à lui. Le schéma garde toute sa taille : < et > le font défiler de gauche à droite. Pour le voir en entier, « Agrandir » donne tout l'écran à l'aperçu ; Échap revient au panneau. « Fermer l'aperçu » le retire du panneau.

Dans l'aperçu (touches du terminal) :

```
e      Étapes / Schéma : le processus en texte, couloir par couloir, avec où mène chaque flux
z      Plus petit / Plus grand
< >    déplace la vue quand le schéma est plus large que la colonne
c      cite le fichier dans la question
```

Les flèches font défiler le panneau de haut en bas. Là où l'image ne peut pas s'afficher, l'aperçu montre les étapes.

`examples/processus/demande-de-modification.bpmn` est un processus fictif (demande de modification ECR → ECO, 3 couloirs) pour essayer le bandeau et l'aperçu sur un dossier partagé.

## Vérifier

```
claude plugin validate .
```

```
claude plugin test .
```

`fields.json` est une copie du catalogue `nexus/fields.json` du projet, utilisée quand la session n'est pas ouverte dans le projet : la recopier après chaque changement du catalogue.
