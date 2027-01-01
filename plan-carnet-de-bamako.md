# Bamako Drive : mode « Carnet de Bamako », version simple et libre

Plan simplifié le 01/01/2027, d'après le code de la branche `test-mobile`. Rien n'a été codé.

## Le principe
Le joueur roule librement dans Bamako, avec n'importe quel véhicule et sans mission obligatoire. Les monuments apparaissent sur la carte sous forme de **points « ? »**. Quand il passe à côté d'un monument, il le découvre :

1. **Il s'approche** à moins de 40 m environ et ralentit ou s'arrête.
2. **Le monument est découvert** : un petit son, un message « Nouveau monument : Monument de la Paix », et le « ? » de la carte devient une icône.
3. **Une fiche courte s'affiche** avec le nom, une image, 2 ou 3 phrases et la version bambara. Le joueur la ferme d'un bouton et continue à rouler.
4. **Son carnet se remplit**, par exemple « 4 / 7 monuments découverts ». On l'ouvre depuis le menu pause pour relire les fiches.

Il n'y a pas d'énigme, pas de question, pas de chrono, pas de défi du jour et pas de nouvelle touche. Pour une découverte, **+500 F** s'ajoutent au compteur habituel, c'est la seule récompense.

## Dans le code (le minimum)
- **`data/monuments.json`** : une liste avec, pour chaque monument, le nom, la position x/z, le texte, le texte bambara, l'image, la source et le statut de validation.
- **`js/decouverte.js`** :
  - vérifie 4 fois par seconde la distance au monument le plus proche ;
  - ouvre la fiche ;
  - sauvegarde le carnet dans `localStorage` (`bd_carnet`) ;
  - dessine les points sur la mini-carte.
- **`main.js`** : quelques lignes pour créer le module au départ, l'appeler dans la boucle, afficher les points sur la carte et ajouter un bouton « Carnet » au menu pause.
- **Les missions, `LANDMARKS` et les points de départ restent intacts.**

## Première version
- **7 monuments déjà en 3D** : Indépendance, Paix, Mémorial Modibo Keïta, Musée national, Place de la Liberté, Al Qoods, Monuments aux Martyrs.
- **Les textes** viennent du document Notion, relus et corrigés. Tant qu'ils ne sont pas validés, ils s'affichent seulement en mode test (`?brouillon`).

**Vérification** :
- on roule jusqu'au Monument de la Paix, la fiche s'ouvre ;
- après rechargement de la page, le carnet garde la découverte ;
- ça marche au clavier, à la manette et au toucher ;
- pas d'erreur dans la console.

## Plus tard (si on veut)
- Les autres monuments de la carte, avec une stèle simple quand il n'y a pas de modèle 3D.
- La voix bambara pour lire la fiche.
- Une page « Au-delà de la carte » pour la Tour de l'Afrique, la Place Sogolon, etc.
