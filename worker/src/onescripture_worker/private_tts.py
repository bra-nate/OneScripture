"""Private, one-request-at-a-time synthesis endpoint for user-supplied text.

The request and output stay in memory or a temporary directory. Nothing is
written to Supabase or object storage, and temporary files are removed before
the response is sent.
"""

from __future__ import annotations

import hmac
import json
import os
import tempfile
from http.server import BaseHTTPRequestHandler, HTTPServer
from pathlib import Path

from .config import SUPPORTED_VOICES
from .media import KokoroSynthesizer, encode_and_probe_mp3

MAX_TEXT_CHARACTERS = 2_000
MAX_REQUEST_BYTES = 8_192


def validate_request(value: object) -> tuple[str, str]:
    if not isinstance(value, dict):
        raise ValueError("Expected a JSON object")
    text = value.get("text")
    voice_id = value.get("voiceId")
    if not isinstance(text, str) or not text.strip() or len(text.strip()) > MAX_TEXT_CHARACTERS:
        raise ValueError(f"Text must contain 1 to {MAX_TEXT_CHARACTERS} characters")
    if not isinstance(voice_id, str) or voice_id not in SUPPORTED_VOICES:
        raise ValueError("Unsupported voice")
    return text.strip(), voice_id


def synthesize_bytes(text: str, voice_id: str, synthesizer: KokoroSynthesizer) -> bytes:
    with tempfile.TemporaryDirectory(prefix="onescripture-private-") as directory:
        wav_path = Path(directory) / "audio.wav"
        mp3_path = Path(directory) / "audio.mp3"
        synthesizer.synthesize(text, voice_id, wav_path)
        encode_and_probe_mp3(wav_path, mp3_path)
        return mp3_path.read_bytes()


class PrivateTtsHandler(BaseHTTPRequestHandler):
    token: str
    synthesizer: KokoroSynthesizer

    def do_POST(self) -> None:
        if self.path != "/synthesize":
            self.send_error(404)
            return
        authorization = self.headers.get("Authorization", "")
        if not hmac.compare_digest(authorization, f"Bearer {self.token}"):
            self.send_error(401)
            return
        try:
            size = int(self.headers.get("Content-Length", "0"))
            if size < 1 or size > MAX_REQUEST_BYTES:
                raise ValueError("Request body is too large or empty")
            raw = self.rfile.read(size)
            text, voice_id = validate_request(json.loads(raw))
        except (ValueError, UnicodeDecodeError, json.JSONDecodeError):
            self.send_error(400, "Invalid synthesis request")
            return

        try:
            audio = synthesize_bytes(text, voice_id, self.synthesizer)
        except Exception:
            self.send_error(503, "Audio generation failed")
            return
        self.send_response(200)
        self.send_header("Content-Type", "audio/mpeg")
        self.send_header("Content-Length", str(len(audio)))
        self.send_header("Cache-Control", "private, no-store")
        self.send_header("X-Content-Type-Options", "nosniff")
        self.end_headers()
        self.wfile.write(audio)

    def log_message(self, format: str, *args: object) -> None:
        # Never log user-supplied text, paths, or authorization headers.
        return


def main() -> None:
    token = os.environ.get("ONESCRIPTURE_PRIVATE_TTS_TOKEN", "")
    if len(token) < 32:
        raise ValueError("ONESCRIPTURE_PRIVATE_TTS_TOKEN must be at least 32 characters")
    port = int(os.environ.get("ONESCRIPTURE_PRIVATE_TTS_PORT", "8788"))
    if not 1 <= port <= 65535:
        raise ValueError("ONESCRIPTURE_PRIVATE_TTS_PORT is invalid")
    PrivateTtsHandler.token = token
    PrivateTtsHandler.synthesizer = KokoroSynthesizer()
    server = HTTPServer(("0.0.0.0", port), PrivateTtsHandler)
    server.serve_forever()


if __name__ == "__main__":
    main()
