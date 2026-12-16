# Salon traduit (local, rien en ligne)

Lancer : `npm start` dans ce dossier (lit les clés : coffre Bitwarden pour Deepgram/Cartesia, DPAPI pour OpenRouter ; coffre verrouillé = arrêt clair).
Essai gratuit : `npm run simulation` puis `node test/e2e.mjs` (deux onglets, faux micro).
Page : http://127.0.0.1:8760/ . Pour l'autre personne : `tailscale serve --bg --https=8760 http://127.0.0.1:8760` (le micro exige https).
Créer un salon donne un lien hôte (?hote=...) : seul l'hôte peut utiliser la voix clonée de Rémi. L'invité entend une voix du catalogue Cartesia.
Fichiers : server.mjs (pages, salons, jeton Deepgram 30 s serveur EU, traduction OpenRouter, voix Cartesia, signalisation WebRTC), public/app.js.
