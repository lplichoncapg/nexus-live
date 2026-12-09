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
- Presser un fichier le cite dans la question (`@"chemin"`).
- « + Partagé » explique comment ajouter un dossier partagé (un raccourci depuis OneDrive sur le Web : le mod ne peut pas partager lui-même) et permet d'épingler n'importe quel dossier du poste.

Les mêmes actions en commande :

```
/nexus-dossiers                    déplie le bandeau
/nexus-dossiers ajouter <chemin>   épingle un dossier
/nexus-dossiers retirer <chemin>   le retire du bandeau
/nexus-dossiers nouveau <nom>      crée un sous-dossier dans le dossier sélectionné
```

Option « Adresse de OneDrive sur le Web » (`oneDriveUrl`) : le lien « Ouvrir OneDrive », par exemple `https://<organisation>-my.sharepoint.com`.

`examples/processus/demande-de-modification.bpmn` est un processus fictif (demande de modification ECR → ECO, 3 couloirs) pour essayer le bandeau sur un dossier partagé.

## Vérifier

```
claude plugin validate .
```

```
claude plugin test .
```

`fields.json` est une copie du catalogue `nexus/fields.json` du projet, utilisée quand la session n'est pas ouverte dans le projet : la recopier après chaque changement du catalogue.
