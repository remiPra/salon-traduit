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
