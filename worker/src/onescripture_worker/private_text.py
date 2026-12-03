"""Paste & Listen jobs: narrate user-supplied text queued through Supabase.

The database wipes the text when a job completes or fails. The MP3 is
deleted by the website once the listener's browser has it, or by the
expiry sweep here after an hour. Never log the text itself.
"""

from __future__ import annotations

import tempfile
import time
from dataclasses import dataclass
from pathlib import Path
from typing import Any, Callable, Protocol

from .config import SUPPORTED_VOICES, WorkerSettings
from .errors import PermanentWorkerError, TransientWorkerError
from .logging import log_event
from .media import encode_and_probe_mp3

PRIVATE_TEXT_PREFIX = "private-text"
SWEEP_INTERVAL_SECONDS = 300.0


@dataclass(frozen=True, slots=True)
class PrivateTextJob:
    job_id: str
    text: str
    voice_id: str


class PrivateTextGateway(Protocol):
    def claim_private_text(self) -> PrivateTextJob | None: ...
    def upload(self, storage_path: str, mp3_path: Path) -> None: ...
    def complete_private_text(self, job_id: str, storage_path: str) -> None: ...
    def fail_private_text(self, job_id: str, error_code: str) -> None: ...
    def sweep_expired_private_text(self) -> int: ...


class Synthesizer(Protocol):
    def synthesize(self, text: str, voice_id: str, wav_path: Path) -> None: ...


class PrivateTextWorker:
    def __init__(
        self,
        settings: WorkerSettings,
        gateway: PrivateTextGateway,
        synthesizer: Synthesizer,
        encoder: Callable[[Path, Path], int] = encode_and_probe_mp3,
        clock: Callable[[], float] = time.monotonic,
    ) -> None:
        self._settings = settings
        self._gateway = gateway
        self._synthesizer = synthesizer
        self._encoder = encoder
        self._clock = clock
        self._last_sweep: float | None = None

    def run_once(self) -> bool:
        """Narrates one pasted-text job. Returns True if a job was handled."""
        self._sweep_if_due()
        job = self._gateway.claim_private_text()
        if job is None:
            return False
        log_event("private_text_job_claimed", job_id=job.job_id)
        try:
            if job.voice_id not in SUPPORTED_VOICES:
                raise PermanentWorkerError("unsupported_voice", "Unsupported voice")
            if not job.text.strip() or len(job.text) > self._settings.max_input_characters:
                raise PermanentWorkerError("invalid_text", "Text is empty or too long")
            storage_path = f"{PRIVATE_TEXT_PREFIX}/{job.job_id}.mp3"
            with tempfile.TemporaryDirectory(
                prefix="private-", dir=self._settings.temp_directory
            ) as directory:
                wav_path = Path(directory) / "audio.wav"
                mp3_path = Path(directory) / "audio.mp3"
                self._synthesizer.synthesize(job.text, job.voice_id, wav_path)
                self._encoder(wav_path, mp3_path)
                self._gateway.upload(storage_path, mp3_path)
            self._gateway.complete_private_text(job.job_id, storage_path)
            log_event("private_text_job_completed", job_id=job.job_id)
        except Exception as error:
            code = getattr(error, "code", "unexpected_error")
            self._gateway.fail_private_text(job.job_id, code)
            log_event("private_text_job_failed", job_id=job.job_id, error_code=code)
        return True

    def _sweep_if_due(self) -> None:
        now = self._clock()
        if self._last_sweep is not None and now - self._last_sweep < SWEEP_INTERVAL_SECONDS:
            return
        self._last_sweep = now
        try:
            removed = self._gateway.sweep_expired_private_text()
        except TransientWorkerError as error:
            log_event("private_text_sweep_failed", error_code=error.code)
            return
        if removed:
            log_event("private_text_sweep_completed", removed=removed)


def private_text_job_from_row(row: dict[str, Any]) -> PrivateTextJob:
    try:
        return PrivateTextJob(
            job_id=str(row["job_id"]),
            text=str(row["text"]),
            voice_id=str(row["voice_id"]),
        )
    except (KeyError, TypeError) as error:
        raise PermanentWorkerError(
            "invalid_claim_payload", "Database returned an invalid private text job"
        ) from error
