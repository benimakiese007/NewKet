# 🦅 Guide des Automatisations Phoenix & NewKet

Ce guide récapitule l'ensemble des systèmes créés, testés et opérationnels pour votre assistant Phoenix et vos réseaux sociaux NewKet.

---

## 1. 🔔 Système de Rappels Autonome (Supabase + pg_cron)

Le système de rappels fonctionne de manière 100% indépendante et résiliente, sans surcharger la mémoire de Render.

* **Base de données :** Supabase `kuygjocnnlvjtoaquicq` (NewKet)
* **Table :** `phoenix_tasks`
* **Cron de vérification :** `phoenix-check-due-tasks` (s'exécute chaque minute `* * * * *`)
* **Fonction d'envoi :** `process_due_phoenix_tasks()` (envoie directement le message Telegram via `net.http_post`)

### Comment programmer un rappel depuis SQL ou un script :
```sql
SELECT public.phoenix_create_reminder(
  'Titre du rappel',
  'Instruction ou détail',
  10 -- délai en minutes
);
```

---

## 2. 🎙️ Synthèse Vocale Audio (TTS ➔ Telegram Voice)

Un moteur de génération audio autonome convertit les réponses textuelles en vraies **notes vocales Telegram (.ogg)**.

* **Script :** `scripts/social/phoenix_tts.cjs`
* **Exécution en ligne de commande :**
```bash
node scripts/social/phoenix_tts.cjs "Ton texte à prononcer" "8373389286"
```
* **Statut :** Testé en réel — note vocale reçue sur Telegram avec succès !

---

## 3. 🛍️ Marketing Automatisé & Réseaux Sociaux NewKet

Un bot marketing autonome sélectionne les meilleurs produits de la marketplace NewKet, génère un copywriting percutant avec emojis, prix et liens directs, et publie sur vos canaux.

* **Script :** `scripts/social/auto_publish_featured_product.cjs`
* **Table de file d'attente :** `social_broadcast_queue`
* **Cron automatique :** `phoenix-process-social-broadcasts` (toutes les 5 minutes `*/5 * * * *`)
* **Exécution manuelle :**
```bash
node scripts/social/auto_publish_featured_product.cjs
```
* **Statut :** Testé en réel — post produit publié avec photo et prix sur Telegram !

---

## 4. 📊 Rapport Quotidien NewKet (Tous les soirs à 20h00)

Un bilan complet des ventes, nouveaux utilisateurs, commandes et catalogue est généré et envoyé à Beni chaque jour à 20h.

* **Cron :** `newket-daily-report-20h` (`0 19 * * *` UTC)
* **Fonction :** `send_newket_daily_report()`
