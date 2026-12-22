# Salon traduit (local, rien en ligne)

Lancer : `npm start` dans ce dossier (lit les clés : coffre Bitwarden pour Deepgram/Cartesia, DPAPI pour OpenRouter ; coffre verrouillé = arrêt clair).
Essai gratuit : `npm run simulation` puis `node test/e2e.mjs` (deux onglets, faux micro).
Page : http://127.0.0.1:8760/ . Pour l'autre personne : `tailscale serve --bg --https=8760 http://127.0.0.1:8760` (le micro exige https).
Créer un salon donne un lien hôte (?hote=...) : seul l'hôte peut utiliser la voix clonée de Rémi. L'invité entend une voix du catalogue Cartesia.
Fichiers : server.mjs (pages, salons, jeton Deepgram 30 s serveur EU, traduction OpenRouter, voix Cartesia, signalisation WebRTC), public/app.js.

## Deux moteurs au choix (à la création du salon)

| | Deepgram + DeepSeek + Cartesia (« chaîne ») | OpenAI direct (gpt-realtime-translate) |
|---|---|---|
| Délai mesuré le 16/12/2026 (phrase test de 3,2 s, 6 phrases) | fin de phrase -> voix traduite : environ 3,0 s (2,2 à 3,5 s) ; début de phrase -> voix : environ 6,1 s | la voix traduite démarre PENDANT la phrase : début de phrase -> voix environ 1,5 à 4,4 s (médiane ~2,7-3,3 s) |
| Comment | on attend la fin de la phrase, puis traduction et voix | traduction en continu, mot à mot |
| Coût / minute de parole | Deepgram nova-3 ~0,008 $ + DeepSeek quelques millièmes + Cartesia ~0,03 à 0,05 $ (selon longueur du texte) : de l'ordre de 0,04 à 0,06 $ | 0,034 $ par minute d'audio et par auditeur (chaque personne ouvre sa propre session) |
| Serveurs | écoute Deepgram en UE (api.eu.deepgram.com) ; OpenRouter/DeepSeek et Cartesia : pas UE garanti | OpenAI : États-Unis, pas d'option UE ici |
| Voix | voix clonée de Rémi possible (hôte) | voix d'OpenAI seulement |
| Sous-titres | phrase originale + traduite | traduit au fil de l'eau ; texte d'origine pas reçu (aucun événement input_transcript dans nos essais) |

Mode OpenAI : chaque navigateur reçoit la voix d'origine de l'autre (WebRTC, jamais jouée) et la fait traduire vers SA langue par une session WebRTC OpenAI ouverte avec un jeton éphémère (`/api/jeton-openai`, la clé reste au serveur). Clé lue dans le coffre (entrée OPENAI) ; facultative pour le mode chaîne.

Mesure : chaque page repère sa propre parole (niveau du micro) et l'envoie à l'autre, qui note le début de la voix traduite. Juste sur une même machine (même horloge), indicatif entre deux appareils.
Test réel : `node test/mesure.mjs chaine 45` ou `node test/mesure.mjs openai 45` (faux micro = `test/audio/phrase-fr.wav`, fabriqué par `test/fabriquer-audio.mjs`).

## Réseau faible et même pièce (22/12/2026)

Retour d'essai réel : très lent sur téléphone quand la connexion est mauvaise, et les deux voix en même temps.
- Accueil : question « Où est l'autre personne ? ». « Dans la même pièce » = toujours chacun son tour (mode `main`), sans vidéo ni liaison directe entre appareils.
- Détection : si les deux micros se déclenchent au même instant plusieurs fois (ils entendent la même voix), un bandeau propose de passer en chacun son tour (`changer-mode`, les deux pages repassent par « Entrer »).
- Vidéo décochée par défaut, petite image (320 x 240, 15 i/s, 250 kb/s au plus), coupée toute seule si la connexion devient faible.
- Indicateur « Connexion : bonne / moyenne / faible » (aller-retour jusqu'au serveur toutes les 4 s + pertes de la liaison directe). En mode OpenAI, connexion faible ou liaison directe impossible = bandeau qui propose le mode léger.
- Son plus léger : micro vers Deepgram à 24 kb/s, voix Cartesia en MP3 64 kb/s (32 kb/s si celui qui écoute a un réseau faible) au lieu de 128 kb/s.
- Pages compressées (gzip), police Google qui ne bloque plus l'affichage.
- `ICE_SERVERS` (facultatif, JSON) : pour ajouter un relais TURN. Sans lui, la liaison directe (vidéo, et voix du mode OpenAI) échoue sur certains réseaux mobiles.

Tests : `PORT=8769 node server.mjs --simulation` puis `BASE=http://127.0.0.1:8769 node test/e2e.mjs` ; réseau faible : relancer le serveur avec `SIMU_LATENCE=1500` puis `node test/e2e.mjs faible`.
Pas encore essayé avec de vraies voix ni les vraies clés (Cartesia 64 kb/s, détection même pièce).

## Même pièce, mains libres (branche mains-libres, 22/12/2026, pas en ligne)

Accueil : « Même pièce, mains libres ». Micros toujours ouverts, rien à toucher.
- Le serveur compare 350 ms de niveaux des deux appareils (dB au-dessus du bruit de chacun) et donne la main au plus fort ; l'autre micro est coupé.
- Fin de phrase au silence (0,9 s), puis traduction et voix chez l'autre ; les deux micros restent fermés pendant la lecture.
- « Sans son » (choix par appareil) : texte en très gros, aucune synthèse vocale, micros rouverts aussitôt.
- Chaque état a une date limite côté serveur (parole, silence radio, traduction, lecture) ; reconnexion automatique après une coupure.
- Réglages : seuil de parole (10 dB), silence de fin, favoriser ce micro, remesurer le bruit, traitement d'appel du micro.
- Gain automatique et réduction de bruit coupés (sinon les niveaux ne se comparent pas).
- Fichiers : public/mains.js, public/capture.js (son en PCM 16 kHz), public/son.js (bip d'essai et bouton « activer le son »), section « Mains libres » de server.mjs.

Tests : `MAINS_DELAI_TRAD=3000 MAINS_DELAI_SILENCE=2500 MAINS_MARGE_LECTURE=2000 PORT=8769 node server.mjs --simulation` puis `node test/mains.mjs`.

Après les essais réels (téléphone Android avec oreillettes + iPad) :
- Fin de phrase jugée sur le son ET sur les mots reconnus (un micro qui garde du bruit ne bloque plus) ; un tour fermé par un délai envoie quand même le texte reconnu.
- Repli : toucher le grand cadre donne la parole (même si l'autre l'a), la fin reste automatique.
- À l'écran : appareils connectés, niveau du micro avec le seuil (10 dB par défaut), dernier événement ou erreur.
- Micro muet (son endormi sur iPad) : message, et un toucher relance tout le montage.
- Trace du serveur (sortie standard) : codes et chiffres seulement, jamais le contenu des phrases. Pas de MediaRecorder dans ce mode (son en PCM).

Corrigé au passage, pour tous les modes : la traduction DeepSeek revenait parfois vide (la « réflexion » du modèle mangeait les 400 jetons), donc ni texte ni voix chez l'autre. Réflexion coupée.

## Un seul téléphone (public/seul.html, 22/12/2026)

Lien depuis l'accueil. Le téléphone posé entre deux personnes : deux langues au choix (français, chinois, anglais, espagnol ; français et chinois par défaut), la sienne en bas, celle d'en face retournée en haut, retenues sur le téléphone. Micro toujours ouvert, texte seulement, ni salon ni QR code.
- Début à la voix, fin au silence et aux mots (écoute en direct Deepgram « multi »).
- Langue : POST /api/seul?paire=fr,en fait trois écoutes Deepgram en différé (multi et une par langue). Chinois si « multi » rend des caractères chinois ; sinon la langue annoncée par « multi » ; sinon l'écoute la plus sûre. Aucune clé nouvelle. « Non » et « No » seuls restent ambigus.
- Essais sur voix de synthèse : 26 sur 28 avant l'écoute chinoise ; « 什么？» reste raté. Bouton « Mauvaise langue » : relit la même phrase dans l'autre langue.
- Protection : mot de passe du salon (SALON_HASH), 40 phrases par minute et par adresse, 120 au total, 34 s de son au plus.
- Tests : `PORT=8769 node server.mjs --simulation` puis `node test/seul.mjs` ; avec `SALON_HASH` = sha256 de « essai » : `node test/seul.mjs mdp`.

Corrigé pour tous les modes : le contexte envoyé au traducteur était parfois traduit à la place de la phrase. Il est maintenant dans la consigne.
