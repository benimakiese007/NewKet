# 🦅 Phoenix Autonomous Engine — Documentation Complète des Capacités

Ce document récapitule l'ensemble des moteurs autonomes mis en place et opérationnels pour Phoenix (Telegram Bot) et NewKet Marketplace.

---

## 1. Vue d'Ensemble de l'Architecture

```mermaid
flowchart TD
    User([Beni sur Telegram]) --> n8n[n8n sur Render\nphoenix-agent-cloud]
    n8n --> Agent[AI Agent Gemini]
    
    Agent --> ToolSQL[Execute a SQL query in Postgres]
    
    ToolSQL --> Dispatcher[public.phoenix_dispatcher]
    
    Dispatcher -->|action = reminder| TableTasks[(phoenix_tasks)]
    TableTasks --> CronMin[Cron Supabase chaque minute]
    CronMin --> TG_Reminder[Telegram Bot : Rappels automatiques]
    
    Dispatcher -->|action = voice| EdgeFn[Edge Function : phoenix-actions]
    Dispatcher -->|action = pdf| EdgeFn
    Dispatcher -->|action = document| EdgeFn
    Dispatcher -->|action = social| EdgeFn
    
    EdgeFn -->|TTS Google/Audio| TG_Voice[Telegram sendVoice 🎙️]
    EdgeFn -->|Générateur PDF-1.4| TG_PDF[Telegram sendDocument 📄]
    EdgeFn -->|Téléchargement Drive| TG_Doc[Telegram sendDocument 📁]
    EdgeFn -->|Catalogue NewKet| TG_Promo[Telegram sendPhoto / Annonce 🛒]
```

---

## 2. Les 4 Super-Pouvoirs Opérationnels

### 🎙️ 1. Réponses Vocales (Audio TTS)
- **Fonction SQL :** `public.phoenix_send_voice_note(p_text text)`
- **Fonctionnement :** Convertit le texte en flux audio et l'envoie via l'API Telegram `sendVoice`.
- **Résultat :** Une vraie note vocale Telegram jouable directement dans le chat.

### 📄 2. Génération et Envoi de Documents PDF
- **Fonction SQL :** `public.phoenix_generate_pdf(p_title text, p_content text)`
- **Fonctionnement :** Génère un buffer PDF-1.4 standard sans dépendance, formaté avec en-tête, date, tirets et pied de page, et l'expédie via `sendDocument`.
- **Résultat :** Un fichier `.pdf` téléchargeable dans Telegram.

### 📁 3. Téléchargement et Envoi de Fichiers Drive
- **Fonction SQL :** `public.phoenix_send_drive_document(p_file_url text, p_filename text)`
- **Fonctionnement :** Télécharge le fichier depuis son URL/Drive et le transmet en pièce jointe directe sur Telegram (`sendDocument`), sans forcer l'utilisateur à cliquer sur un lien externe.

### 🛒 4. Diffusion Réseaux Sociaux & Marketing NewKet
- **Fonction SQL :** `public.phoenix_trigger_social_broadcast()`
- **Cron automatique :** Tous les jours à 10h et 18h (`0 9,17 * * *`)
- **Fonctionnement :** Sélectionne les meilleurs produits disponibles en stock, rédige une annonce marketing avec prix en FCFA, note, avantages et lien direct, puis la publie automatiquement.

---

## 3. Configuration dans n8n

Dans le nœud **`Execute a SQL query in Postgres`** de l'AI Agent :

### Description :
```text
À appeler OBLIGATOIREMENT pour toute action concrète demandée par l'utilisateur :
1. Rappel / Alarme / Message futur : action='reminder'
2. Note vocale / Message audio : action='voice' (ex: "dis en vocal", "réponds en audio")
3. Générer ou envoyer un document PDF : action='pdf' (ex: "fais un pdf", "donne le rapport en pdf")
4. Envoyer un fichier/document Drive existant : action='document' (télécharge et envoie le vrai fichier)
5. Publier ou diffuser un produit NewKet sur les réseaux : action='social'
Interdiction formelle de prétendre avoir fait une de ces actions sans appeler cet outil.
```

### Query :
```sql
SELECT public.phoenix_dispatcher(
  '{{ $fromAI("action_type", "Type exact parmi: reminder, voice, pdf, document, social") }}'::text,
  $TXT${{ $fromAI("param1", "Pour reminder: titre. Pour voice: texte complet a vocaliser. Pour pdf: titre du document. Pour document: URL ou lien du fichier. Pour social: vide.") }}$TXT$::text,
  $TXT${{ $fromAI("param2", "Pour reminder: detail/lyrics/message a envoyer. Pour pdf: contenu ou points cles du document. Pour document: nom du fichier. Pour voice ou social: vide.") }}$TXT$::text,
  {{ $fromAI("delai_minutes", "Nombre entier de minutes (pour reminder uniquement, mettre 0 pour les autres)") }}::integer
);
```

---

## 4. Statut des Serveurs et Bases

- **Supabase NewKet (`kuygjocnnlvjtoaquicq`) :** Crons actifs, Edge Function `phoenix-actions` active.
- **Supabase Phoenix Brain (`zzvtjcdftxwffevfgtvt`) :** `phoenix_tasks`, `phoenix_memories`, `phoenix_dispatcher` synchronisés.
- **Render (`phoenix-agent-cloud`) :** Mémoire blindée (`--max-old-space-size=380`), keep-alive actif toutes les 3 min.
