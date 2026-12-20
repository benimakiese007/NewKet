#!/usr/bin/env python3
"""
Phoenix Video Clipping Engine (Content Rewards Edition)
-------------------------------------------------------
1. Télécharge une vidéo YouTube/Twitch/Kick (--url) via yt-dlp ou Google Drive en streaming, ou lit un fichier local (--input).
2. En mode --auto : transcrit avec timestamps via Groq Whisper + détecte les meilleurs moments viraux (hook + suspense final) via Gemini.
3. Découpe en Shorts 9:16 (1080x1920), incruste les sous-titres SRT + le logo (PHX ou logo campagne) et envoie sur Telegram.
"""

import argparse
import json
import os
import re
import subprocess
import sys
import urllib.request
import uuid


def load_dotenv() -> None:
    """Charge automatiquement les clés depuis .env s'il existe."""
    for candidate in (".env", os.path.join(os.path.dirname(__file__), ".env")):
        if os.path.exists(candidate):
            with open(candidate, encoding="utf-8") as f:
                for line in f:
                    line = line.strip()
                    if line and not line.startswith("#") and "=" in line:
                        k, v = line.split("=", 1)
                        if k.strip() and v.strip() and k.strip() not in os.environ:
                            os.environ[k.strip()] = v.strip().strip('"').strip("'")


load_dotenv()

TELEGRAM_BOT_TOKEN = os.environ.get(
    "TELEGRAM_BOT_TOKEN",
    "8681234572:AAGS8qkXy2pDKxcdO19T7YPcFVWqZTVsDtk",
)
DEFAULT_CHAT_ID = os.environ.get("TELEGRAM_CHAT_ID", "8373389286")
DEFAULT_CAMPAIGNS_FILE = os.path.join(os.path.dirname(__file__), "campaigns.json")


def load_campaign_profile(name: str, path: str = DEFAULT_CAMPAIGNS_FILE) -> dict:
    if not os.path.exists(path):
        return {}
    with open(path, encoding="utf-8") as f:
        data = json.load(f)
    return data.get(name, {})


def run_cmd(cmd: list[str], label: str) -> str:
    result = subprocess.run(cmd, capture_output=True, text=True)
    if result.returncode != 0:
        raise RuntimeError(f"{label} error: {result.stderr.strip() or result.stdout.strip()}")
    return result.stdout.strip()


def run_ffmpeg(args: list[str]) -> None:
    run_cmd(["ffmpeg", "-y", "-hide_banner", "-loglevel", "error", *args], "FFmpeg")


def download_google_drive(url: str, out_dir: str) -> str:
    """Télécharge une vidéo publique Google Drive en streaming (sans saturation RAM)."""
    m = re.search(r"/file/d/([a-zA-Z0-9_-]+)|[?&]id=([a-zA-Z0-9_-]+)", url)
    if not m:
        raise RuntimeError(f"Lien Google Drive invalide (ID introuvable): {url}")
    fid = m.group(1) or m.group(2)
    os.makedirs(out_dir, exist_ok=True)
    out_path = os.path.join(out_dir, f"drive_{fid}.mp4")
    dl_url = f"https://drive.usercontent.google.com/download?id={fid}&export=download&confirm=t"
    req = urllib.request.Request(dl_url, headers={"User-Agent": "Mozilla/5.0"})
    with urllib.request.urlopen(req, timeout=180) as resp:
        ctype = resp.headers.get("Content-Type", "")
        if "text/html" in ctype.lower():
            raise RuntimeError("Le fichier Google Drive n'est pas partagé publiquement ('Tous les utilisateurs disposant du lien').")
        with open(out_path, "wb") as f:
            while True:
                chunk = resp.read(1024 * 1024)
                if not chunk:
                    break
                f.write(chunk)
    return out_path


def download_video(url: str, out_dir: str) -> str:
    """Télécharge une vidéo en MP4 max 1080p via yt-dlp (ou streaming direct pour Google Drive)."""
    if "drive.google.com" in url or "drive.usercontent.google.com" in url:
        return download_google_drive(url, out_dir)
    os.makedirs(out_dir, exist_ok=True)
    out_tpl = os.path.join(out_dir, "source_%(id)s.%(ext)s")
    cmd = [
        sys.executable, "-m", "yt_dlp",
        "-f", "bv*[height<=1080][ext=mp4]+ba[ext=m4a]/b[ext=mp4]/b",
        "--merge-output-format", "mp4",
        "--print", "after_move:filepath",
        "-o", out_tpl,
        url,
    ]
    filepath = run_cmd(cmd, "yt-dlp").splitlines()[-1].strip()
    if not os.path.exists(filepath):
        raise RuntimeError(f"Vidéo téléchargée introuvable: {filepath}")
    return filepath


def extract_audio(video_path: str, audio_out: str, start: str | None = None, duration: str | None = None) -> None:
    """Extrait l'audio en MP3 léger (mono 16kHz) pour Groq Whisper."""
    args = ["-y"]
    if start:
        args.extend(["-ss", start])
    if duration:
        args.extend(["-t", duration])
    args.extend(["-i", video_path, "-vn", "-ac", "1", "-ar", "16000", "-b:a", "48k", audio_out])
    run_ffmpeg(args)


def groq_transcribe(audio_path: str, groq_api_key: str, language: str = "fr", response_format: str = "srt") -> str:
    """Transcrit l'audio via Groq Whisper (srt ou verbose_json)."""
    boundary = uuid.uuid4().hex
    with open(audio_path, "rb") as f:
        audio_bytes = f.read()

    parts = [
        f"--{boundary}\r\nContent-Disposition: form-data; name=\"model\"\r\n\r\nwhisper-large-v3-turbo\r\n".encode(),
        f"--{boundary}\r\nContent-Disposition: form-data; name=\"response_format\"\r\n\r\n{response_format}\r\n".encode(),
        f"--{boundary}\r\nContent-Disposition: form-data; name=\"language\"\r\n\r\n{language}\r\n".encode(),
        (
            f"--{boundary}\r\nContent-Disposition: form-data; name=\"file\"; filename=\"audio.mp3\"\r\n"
            f"Content-Type: audio/mpeg\r\n\r\n".encode()
            + audio_bytes
            + f"\r\n--{boundary}--\r\n".encode()
        ),
    ]
    req = urllib.request.Request(
        "https://api.groq.com/openai/v1/audio/transcriptions",
        data=b"".join(parts),
        headers={
            "Authorization": f"Bearer {groq_api_key}",
            "Content-Type": f"multipart/form-data; boundary={boundary}",
        },
        method="POST",
    )
    with urllib.request.urlopen(req, timeout=120) as resp:
        return resp.read().decode("utf-8")


def detect_viral_moments(
    segments: list[dict],
    gemini_key: str,
    max_clips: int = 3,
    min_sec: int = 25,
    max_sec: int = 55,
    rules: str = "",
    hashtags: str = "",
) -> list[dict]:
    """Demande à Gemini de repérer les meilleurs moments viraux avec hook + suspense final."""
    compact = [
        {"s": round(seg["start"], 1), "e": round(seg["end"], 1), "t": seg["text"].strip()}
        for seg in segments
        if seg.get("text", "").strip()
    ]
    extra_rules = f"\nRègles spécifiques de la campagne : {rules}" if rules else ""
    extra_tags = f"\nInclus obligatoirement ces hashtags dans caption : {hashtags}" if hashtags else ""

    prompt = (
        f"Tu es un expert TikTok / Reels / Content Rewards. Voici les segments horodatés (en secondes) d'une vidéo :\n"
        f"{json.dumps(compact[:250], ensure_ascii=False)}\n\n"
        f"Sélectionne les {max_clips} meilleurs passages viraux (durée STRICTEMENT entre {min_sec} et {max_sec} secondes chacun) :\n"
        f"1. Hook choc dès les 3 premières secondes pour stopper le scroll.\n"
        f"2. SUSPENSE À LA FIN (cliffhanger) : coupe juste avant la conclusion ou sur une révélation/question ouverte pour donner envie au spectateur de s'abonner et voir la suite.{extra_rules}{extra_tags}\n\n"
        f"Réponds UNIQUEMENT avec un JSON valide (tableau d'objets) sans markdown autour, avec ces clés exactes :\n"
        f'[{{"start": 12.5, "end": 54.0, "title": "Titre court", "hook": "Phrase choc", "caption": "Légende accrocheuse + hashtags"}}]'
    )
    payload = json.dumps({
        "contents": [{"parts": [{"text": prompt}]}],
        "generationConfig": {"temperature": 0.35},
    }).encode("utf-8")

    req = urllib.request.Request(
        f"https://generativelanguage.googleapis.com/v1beta/models/gemini-3.5-flash-lite:generateContent?key={gemini_key}",
        data=payload,
        headers={"Content-Type": "application/json"},
        method="POST",
    )
    with urllib.request.urlopen(req, timeout=60) as resp:
        data = json.loads(resp.read().decode("utf-8"))

    raw_text = data["candidates"][0]["content"]["parts"][0]["text"].strip()
    raw_text = re.sub(r"^```json\s*|\s*```$", "", raw_text, flags=re.MULTILINE).strip()
    clips = json.loads(raw_text)
    return clips[:max_clips]


def render_vertical_clip(
    video_path: str,
    output_path: str,
    start: str,
    duration: str,
    mode: str = "blur",
    srt_path: str | None = None,
    logo_path: str | None = None,
    logo_pos: str = "top-right",
    logo_opacity: float = 0.85,
) -> None:
    """Coupe le segment, convertit en 1080x1920 (9:16), incruste sous-titres + logo watermark."""
    if mode == "crop":
        base_filter = "[0:v]scale=1080:1920:force_original_aspect_ratio=increase,crop=1080:1920[vbase]"
    else:
        base_filter = (
            "[0:v]split[original][copy];"
            "[copy]scale=1080:1920:force_original_aspect_ratio=increase,"
            "crop=1080:1920,boxblur=20:10[bg];"
            "[original]scale=1080:-2:force_original_aspect_ratio=decrease[fg];"
            "[bg][fg]overlay=(W-w)/2:(H-h)/2[vbase]"
        )

    filters = [base_filter]
    last_label = "[vbase]"

    if srt_path and os.path.exists(srt_path):
        escaped_srt = srt_path.replace("\\", "/").replace(":", "\\:")
        sub_filter = (
            f"{last_label}subtitles='{escaped_srt}':force_style="
            "'Fontname=Arial,FontSize=18,PrimaryColour=&H00FFFFFF,"
            "OutlineColour=&H00000000,BorderStyle=1,Outline=2,Alignment=2,MarginV=55'[vsub]"
        )
        filters.append(sub_filter)
        last_label = "[vsub]"

    inputs = ["-ss", start, "-t", duration, "-i", video_path]

    if logo_path and os.path.exists(logo_path):
        inputs.extend(["-i", logo_path])
        pos_map = {
            "top-right": "W-w-45:90",
            "top-left": "45:90",
            "top-center": "(W-w)/2:80",
            "bottom-right": "W-w-45:H-h-180",
        }
        xy = pos_map.get(logo_pos, "W-w-45:90")
        op = max(0.1, min(1.0, float(logo_opacity)))
        filters.append(f"[1:v]scale=170:-1,format=rgba,colorchannelmixer=aa={op}[wm]")
        filters.append(f"{last_label}[wm]overlay={xy}[vout]")
        last_label = "[vout]"

    filter_complex = ";".join(filters)
    run_ffmpeg([
        *inputs,
        "-filter_complex", filter_complex,
        "-map", last_label,
        "-map", "0:a?",
        "-c:v", "libx264", "-preset", "fast", "-crf", "22",
        "-c:a", "aac", "-b:a", "128k",
        "-movflags", "+faststart",
        output_path,
    ])


def send_telegram_video(video_path: str, caption: str, chat_id: str = DEFAULT_CHAT_ID) -> dict:
    """Envoie le clip MP4 directement sur Telegram."""
    boundary = uuid.uuid4().hex
    filename = os.path.basename(video_path)
    with open(video_path, "rb") as f:
        video_bytes = f.read()

    body = (
        f"--{boundary}\r\n"
        f'Content-Disposition: form-data; name="chat_id"\r\n\r\n{chat_id}\r\n'
        f"--{boundary}\r\n"
        f'Content-Disposition: form-data; name="caption"\r\n\r\n{caption[:1000]}\r\n'
        f"--{boundary}\r\n"
        f'Content-Disposition: form-data; name="video"; filename="{filename}"\r\n'
        f"Content-Type: video/mp4\r\n\r\n"
    ).encode() + video_bytes + f"\r\n--{boundary}--\r\n".encode()

    req = urllib.request.Request(
        f"https://api.telegram.org/bot{TELEGRAM_BOT_TOKEN}/sendVideo",
        data=body,
        headers={"Content-Type": f"multipart/form-data; boundary={boundary}"},
        method="POST",
    )
    with urllib.request.urlopen(req, timeout=120) as resp:
        return json.loads(resp.read().decode("utf-8"))


def main() -> None:
    parser = argparse.ArgumentParser(description="Phoenix Video Clipping Engine (yt-dlp + Drive + Whisper + Gemini + Logo + Campagnes)")
    parser.add_argument("--input", help="Chemin d'une vidéo source locale (.mp4, .mov, etc.)")
    parser.add_argument("--url", help="URL YouTube/Twitch/Kick/Google Drive à télécharger")
    parser.add_argument("--campaign", default="default", help="Profil de campagne dans campaigns.json (défaut: default)")
    parser.add_argument("--auto", action="store_true", help="Détection auto des meilleurs moments viraux via Whisper + Gemini")
    parser.add_argument("--clips", type=int, help="Nombre de clips en mode --auto")
    parser.add_argument("--min-sec", type=int, help="Durée min par clip en secondes")
    parser.add_argument("--max-sec", type=int, help="Durée max par clip en secondes")
    parser.add_argument("--rules", help="Règles spécifiques de la campagne pour Gemini")
    parser.add_argument("--hashtags", help="Hashtags obligatoires à inclure dans la légende")
    parser.add_argument("--logo", help="Chemin du logo PNG transparent à incruster (ex: scripts/clipping/assets/phx_logo.png, ou 'none')")
    parser.add_argument("--logo-pos", choices=["top-right", "top-left", "top-center", "bottom-right"], help="Position du logo")
    parser.add_argument("--logo-opacity", type=float, help="Opacité du logo (0.1 à 1.0)")
    parser.add_argument("--start", default="00:00:00", help="Début du clip en mode manuel (ex: 00:01:15)")
    parser.add_argument("--duration", default="45", help="Durée en secondes en mode manuel (ex: 45)")
    parser.add_argument("--mode", choices=["blur", "crop"], help="Style 9:16: blur (fond flou) ou crop (plein écran)")
    parser.add_argument("--lang", help="Langue pour Whisper (fr, en...)")
    parser.add_argument("--groq-key", default=os.environ.get("GROQ_API_KEY", ""), help="Clé API Groq Whisper")
    parser.add_argument("--gemini-key", default=os.environ.get("GEMINI_API_KEY", ""), help="Clé API Gemini")
    parser.add_argument("--out-dir", default="output_clips", help="Dossier de sortie des clips")
    parser.add_argument("--output", default="clip_vertical_9x16.mp4", help="Fichier de sortie en mode manuel")
    parser.add_argument("--send-telegram", action="store_true", help="Envoyer les clips finis sur Telegram")
    args = parser.parse_args()

    if not args.input and not args.url:
        parser.error("Fournis --input <fichier> ou --url <lien vidéo>.")

    prof = load_campaign_profile(args.campaign)
    mode = args.mode or prof.get("mode", "blur")
    lang = args.lang or prof.get("lang", "fr")
    clips_n = args.clips if args.clips is not None else int(prof.get("clips", 3))
    min_sec = args.min_sec if args.min_sec is not None else int(prof.get("min_sec", 25))
    max_sec = args.max_sec if args.max_sec is not None else int(prof.get("max_sec", 55))
    rules = args.rules if args.rules is not None else prof.get("rules", "")
    hashtags = args.hashtags if args.hashtags is not None else prof.get("hashtags", "")
    logo = args.logo if args.logo is not None else prof.get("logo", "")
    if logo and logo.lower() == "none":
        logo = ""
    logo_pos = args.logo_pos or prof.get("logo_pos", "top-right")
    logo_opacity = args.logo_opacity if args.logo_opacity is not None else float(prof.get("logo_opacity", 0.85))

    video_path = args.input
    if args.url:
        print(f"Téléchargement vidéo : {args.url}...")
        video_path = download_video(args.url, args.out_dir)
        print(f"Téléchargé : {video_path}")

    if not os.path.exists(video_path):
        print(f"Erreur: fichier introuvable: {video_path}", file=sys.stderr)
        sys.exit(1)

    if args.auto:
        if not args.groq_key or not args.gemini_key:
            print("Erreur: --auto nécessite GROQ_API_KEY et GEMINI_API_KEY (dans .env ou en argument).", file=sys.stderr)
            sys.exit(1)

        os.makedirs(args.out_dir, exist_ok=True)
        full_mp3 = os.path.join(args.out_dir, "full_audio.tmp.mp3")
        print("Extraction audio complète & transcription Groq Whisper...")
        extract_audio(video_path, full_mp3)
        raw_json = groq_transcribe(full_mp3, args.groq_key, lang, response_format="verbose_json")
        if os.path.exists(full_mp3):
            os.remove(full_mp3)

        segments = json.loads(raw_json).get("segments", [])
        print(f"Analyse virale Gemini ({args.campaign}, {min_sec}-{max_sec}s, suspense fin) sur {len(segments)} segments...")
        moments = detect_viral_moments(segments, args.gemini_key, max_clips=clips_n, min_sec=min_sec, max_sec=max_sec, rules=rules, hashtags=hashtags)

        for idx, m in enumerate(moments, start=1):
            start_s = float(m["start"])
            dur_s = max(15.0, float(m["end"]) - start_s)
            clip_mp4 = os.path.join(args.out_dir, f"clip_{idx}_9x16.mp4")
            clip_mp3 = os.path.join(args.out_dir, f"clip_{idx}.tmp.mp3")
            clip_srt = os.path.join(args.out_dir, f"clip_{idx}.srt")

            extract_audio(video_path, clip_mp3, start=str(start_s), duration=str(dur_s))
            srt_content = groq_transcribe(clip_mp3, args.groq_key, lang, response_format="srt")
            with open(clip_srt, "w", encoding="utf-8") as f:
                f.write(srt_content)
            if os.path.exists(clip_mp3):
                os.remove(clip_mp3)

            print(f"[{idx}/{len(moments)}] Rendu 9:16 ({m.get('title')}) + logo -> {clip_mp4}...")
            render_vertical_clip(video_path, clip_mp4, str(start_s), str(dur_s), mode, clip_srt, logo, logo_pos, logo_opacity)
            if args.send_telegram:
                tg_caption = f"🎬 {m.get('title', 'Clip')}\n\n{m.get('caption', '')}"
                res = send_telegram_video(clip_mp4, tg_caption)
                print(f"Telegram clip {idx} OK:", res.get("ok"))
        return

    srt_file = None
    if args.groq_key:
        tmp_mp3 = f"{args.output}.tmp.mp3"
        srt_file = f"{args.output}.srt"
        print("Extraction audio & transcription Groq Whisper...")
        extract_audio(video_path, tmp_mp3, args.start, args.duration)
        srt_content = groq_transcribe(tmp_mp3, args.groq_key, lang, response_format="srt")
        with open(srt_file, "w", encoding="utf-8") as f:
            f.write(srt_content)
        if os.path.exists(tmp_mp3):
            os.remove(tmp_mp3)

    print(f"Rendu 9:16 ({mode}) + logo -> {args.output}...")
    render_vertical_clip(video_path, args.output, args.start, args.duration, mode, srt_file, logo, logo_pos, logo_opacity)
    print(f"Clip prêt : {args.output}")

    if args.send_telegram:
        print("Envoi sur Telegram...")
        res = send_telegram_video(args.output, f"🎬 Clip prêt ({args.duration}s, mode {mode})")
        print("Telegram OK:", res.get("ok"))


if __name__ == "__main__":
    main()
