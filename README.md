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

## Vérifier

```
claude plugin validate .
```

```
claude plugin test .
```

`fields.json` est une copie du catalogue `nexus/fields.json` du projet, utilisée quand la session n'est pas ouverte dans le projet : la recopier après chaque changement du catalogue.
