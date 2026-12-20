# 🎬 Blueprint : Système Automatisé de Video Clipping (Content Rewards)

Ce document décrit l'architecture complète pour automatiser une machine de **Video Clipping** rentable (modèle **Content Rewards / Whop / CPM**) en utilisant les outils déjà présents sur ta machine (`FFmpeg 9.0.2`, `Python`, `Groq Whisper`, `Gemini`, `Phoenix / Telegram` et `n8n`).

---

## 1. Comment fonctionne le modèle Content Rewards (la réalité)

- **Le principe :** Des créateurs / marques déposent des campagnes sur **Whop (Content Rewards)** ou équivalent avec un budget (ex: **$1 à $3 pour 1 000 vues**, parfois $500–$5 000 max par campagne).
- **Ce qui fait gagner de l'argent :** Pas la quantité de spam, mais :
  1. **Le Hook (les 3 premières secondes)** : phrase choc + sous-titres dynamiques + bon cadrage.
  2. **La Rétention** : rythme rapide, pas de blancs, format vertical **9:16 (1080×1920)** propre.
  3. **La Conformité aux règles de la campagne** : logo/watermark demandé, lien ou hashtag obligatoire, pas de contenu interdit.
  4. **L'évitement du Shadowban** : poster à la main ou via API officielle avec des métadonnées uniques (pas 50 vidéos identiques à la seconde près).

---

## 2. L'Architecture du Pipeline Automatisé (Semi-Auto = Zéro Shadowban)

```mermaid
flowchart TD
    Source[1. Source Vidéo\nYouTube / Podcast / Twitch / Fichier] -->|yt-dlp / Watch| Audio[2. Extraction Audio\nFFmpeg MP3]
    Audio -->|Groq Whisper API\nGratuit & Ultra Rapide| Transcript[3. Transcription + Timestamps]
    Transcript -->|Gemini AI| Hooks[4. Détection des 3-5 meilleurs moments\nScore viral + Hook + Titre]
    Hooks -->|FFmpeg 9:16 + Sous-titres SRT| Clips[5. Génération des Shorts\n1080x1920 prêts à poster]
    Clips -->|Phoenix Bot Telegram| Beni[6. Validation sur Telegram\nTu reçois les clips + légendes prêtes]
    Beni -->|Tu postes / API officielle| Socials[7. TikTok / Instagram Reels / YT Shorts]
    Socials -->|Soumission lien Whop| Money[8. Tracking Vues & Paiements]
```

---

## 3. Répartition des Rôles (Toi + Ton Associé + Phoenix)

| Étape | Qui s'en occupe ? | Outil |
|---|---|---|
| **Veille campagnes Whop** | Toi / Ton associé | Choisir les campagnes avec meilleur CPM & règles claires |
| **Téléchargement vidéo longue** | **Automatique** | `yt-dlp` (à installer : `pip install yt-dlp`) |
| **Transcription & Détection des clips** | **Automatique** | `Groq Whisper` + `Gemini` |
| **Montage vertical 9:16 + Sous-titres** | **Automatique** | `FFmpeg` (`ffmpeg 9.0.2` déjà installé sur ton PC ✅) |
| **Livraison pour review** | **Automatique** | `Phoenix Bot` sur Telegram (envoi du `.mp4` + description + hashtags) |
| **Publication & Soumission Whop** | **Toi / Ton associé** (ou API) | Poster aux bonnes heures et coller le lien sur Content Rewards |

---

## 4. Outils Déjà Prêts vs À Installer

- ✅ **Python** : déjà installé
- ✅ **FFmpeg 9.0.2 & FFprobe** : déjà installés
- ✅ **Clé Groq Whisper** : déjà disponible dans ton n8n (`whisper-large-v3-turbo`)
- ✅ **Phoenix Bot Telegram** : déjà opérationnel
- ⏳ **`yt-dlp`** (pour télécharger les vidéos YouTube/Twitch/Kick automatiquement) :
  ```bash
  pip install yt-dlp
  ```

---

## 5. Script Moteur Prototype Inclus

Un script moteur prêt à l'emploi a été créé dans :
👉 `scripts/clipping/clip_engine.py`

Il permet déjà :
1. D'extraire l'audio d'une vidéo avec **FFmpeg**.
2. De découper un segment exact (`--start`, `--duration`).
3. De le recadrer automatiquement en **9:16 vertical (1080×1920)** avec fond flouté stylé (idéal podcasts/interviews/gaming) ou crop centré.
4. De générer un fichier `.srt` via Groq Whisper et de l'incruster dans la vidéo.
5. D'envoyer le clip final directement sur ton **Telegram Phoenix**.
