# nexus-live

Mod Claude Code : l'onglet « Dashboard » affiche un espace de mission PLM Nexus à côté de la conversation, dans le terminal et dans Claude Code Desktop. Il lit `current.json` puis `<espace>/workspace.json` dans le dossier des espaces, se met à jour après chaque appel à `nexus/store.py` et toutes les 2 s, et n'écrit jamais rien. Données de démonstration entièrement fictives.

Le bloc « Fichiers partagés » liste les fichiers du dossier `<espace>/fichiers/` (par exemple le planning Excel), avec leur date de mise à jour.

L'onglet s'ouvre au démarrage de la session. « Masquer » le ferme ; « Afficher l'espace Nexus », au-dessus de la zone de saisie, le rouvre, comme la commande `/nexus-live`. Chaque fichier ouvert a son propre onglet à côté (voir « Aperçu des fichiers »).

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

## Vue programme

En haut de « Dashboard », la vue programme lit le plan de l'espace (dates, jalons, WP, livrables) à la date du jour :

- la semaine du programme (« Semaine 8 sur 49 », ou « Avant le lancement · J-28 ») ;
- quatre cartes : météo, avancement prévu à date, livrables (prévus, échus, prochain), jalons (passés, frise des gates, prochain jalon) ;
- dans Desktop, la courbe du prévu avec les jalons et le repère « Aujourd'hui » ; une barre par WP ;
- les points d'attention : désaccords entre documents, échéances passées, prochain jalon à moins de 21 jours, champs à confirmer, équipe en attente ;
- les échéances des livrables.

Le prévu suit le calendrier, du lancement à la clôture ; un WP finit avec son dernier livrable. L'espace ne contient pas encore de suivi : la météo, l'avancement réel et le statut des livrables s'affichent « à renseigner ». Le cadrage (checklist, blocs avec leurs sources, documents) suit, sous « Cadrage de l'espace ».

## Dossiers partagés

Le bandeau « Dossiers partagés » est la colonne de droite de chaque onglet du mod, « Dashboard » comme les onglets de documents : il liste les dossiers OneDrive et SharePoint synchronisés sur le poste, avec leurs fichiers. Quand le panneau est trop étroit, il passe dessous. Il se relit toutes les 5 s quand il est affiché. « Masquer » le replie dans tous les onglets, y compris pour les sessions suivantes ; « Dossiers partagés », en haut de l'onglet, ou `/nexus-dossiers` le déplie.

- Sur macOS, il trouve les raccourcis vers les dossiers partagés (« Fichiers de <propriétaire> - <dossier> », ouverts d'office) et les bibliothèques SharePoint, dans `~/Library/CloudStorage`. Sous Windows, il montre le dossier OneDrive professionnel (`%OneDriveCommercial%`).
- Presser un dossier l'ouvre ou le ferme et le sélectionne ; « + Dossier » y crée un dossier (les caractères que SharePoint refuse sont refusés), « Finder » l'ouvre.
- Presser un fichier l'ouvre dans son propre onglet (voir plus bas) ; « Citer » l'y cite dans la question (`@"chemin"`).
- « + Partagé » explique comment ajouter un dossier partagé (un raccourci depuis OneDrive sur le Web : le mod ne peut pas partager lui-même) et permet d'épingler n'importe quel dossier du poste.

Les mêmes actions en commande :

```
/nexus-dossiers                    déplie le bandeau
/nexus-dossiers ajouter <chemin>   épingle un dossier
/nexus-dossiers retirer <chemin>   le retire du bandeau
/nexus-dossiers nouveau <nom>      crée un sous-dossier dans le dossier sélectionné
```

Option « Adresse de OneDrive sur le Web » (`oneDriveUrl`) : le lien « Ouvrir OneDrive », par exemple `https://<organisation>-my.sharepoint.com`.

## Aperçu des fichiers

Chaque fichier ouvert s'affiche dans son propre onglet, à côté de « Dashboard », avec les dossiers partagés à droite. Ce que l'onglet montre dépend du fichier :

| Fichier | Dans l'onglet |
| --- | --- |
| `.bpmn` | le processus en schéma (voir plus bas) |
| Markdown (`.md`) | le texte mis en forme, comme une réponse de Claude |
| Texte et code (`.txt`, `.csv`, `.json`, `.xml`, `.yaml`, `.py`, `.step`…) | le texte, coloré et numéroté ; un CSV enregistré par Excel (Windows-1252) se lit aussi |
| Image PNG | l'image, à la largeur de l'onglet, dans Claude Code Desktop et dans les terminaux qui affichent les images (Kitty, Ghostty, iTerm2 en plein écran) |
| Word, Excel, PowerPoint, PDF, Visio, CAO, archives… | une fiche : type, taille, date, dossier |

Un fichier inconnu est lu : il s'affiche comme du texte s'il en est, en fiche sinon. D'un long fichier texte, l'onglet montre le début (40 000 caractères). Dans chaque onglet, « Ouvrir » montre le fichier dans son application (Word, Excel, Aperçu…), « Citer » le cite dans la question. L'onglet se relit à chaque modification du fichier, y compris quand Claude l'édite, et une version qui ne se lit pas laisse la précédente affichée avec l'erreur. Rien n'est jamais écrit.

Pour l'ouvrir :

- presser le fichier dans le bandeau « Dossiers partagés » ;
- `/nexus-apercu <chemin>`, ou `/nexus-apercu` seul pour rouvrir le dernier ;
- « Voir l'aperçu BPMN », proposé au-dessus de la zone de saisie quand Claude vient de lire ou d'écrire un `.bpmn`.

Un même fichier rouvert retrouve son onglet. On passe d'un onglet à l'autre en le choisissant dans la barre d'onglets ; « Fermer » ou ctrl+x x le referment. Les onglets se rangent à droite de la conversation, et Claude Code leur laisse au plus 45 % de la largeur du terminal, même redimensionnés à la main. Pour voir un fichier en entier, « Agrandir » donne tout l'écran à l'onglet ; Échap revient aux onglets. Les flèches font défiler l'onglet de haut en bas.

### Processus BPMN

Un fichier BPMN 2.0 s'affiche en schéma. Dans le terminal, il est dessiné en caractères (couloirs, tâches, passerelles, flux et libellés) ; dans Claude Code Desktop, en image, aux couleurs de PLM Nexus, avec le détail de chaque élément au survol. Le mod lit la mise en page enregistrée dans le fichier (DI, comme l'écrivent bpmn.io, Camunda Modeler ou Signavio) ; un fichier qui n'en a pas est disposé automatiquement. Le schéma garde toute sa taille : < et > le font défiler de gauche à droite. Là où l'image ne peut pas s'afficher, l'onglet montre les étapes.

Touches du terminal, dans un onglet :

```
o      Ouvrir : le fichier dans son application
c      Citer : le fichier dans la question
e      Étapes / Schéma (BPMN) : le processus en texte, couloir par couloir, avec où mène chaque flux
z      Plus petit / Plus grand (BPMN)
< >    déplace la vue quand le schéma est plus large que la colonne (BPMN)
```

`examples/processus/demande-de-modification.bpmn` est un processus fictif (demande de modification ECR → ECO, 3 couloirs) pour essayer le bandeau et l'aperçu sur un dossier partagé.

## Vérifier

```
claude plugin validate .
```

```
claude plugin test .
```

`fields.json` est une copie du catalogue `nexus/fields.json` du projet, utilisée quand la session n'est pas ouverte dans le projet : la recopier après chaque changement du catalogue.
