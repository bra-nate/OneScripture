from __future__ import annotations

import sys
import tempfile
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).parents[1] / "src"))

from onescripture_worker.config import WorkerSettings  # noqa: E402
from onescripture_worker.errors import TransientWorkerError  # noqa: E402
from onescripture_worker.private_text import (  # noqa: E402
    PrivateTextJob,
    PrivateTextWorker,
)


class FakePrivateGateway:
    def __init__(self, job: PrivateTextJob | None) -> None:
        self.job = job
        self.uploaded: tuple[str, bytes] | None = None
        self.completed: tuple[str, str] | None = None
        self.failed: tuple[str, str] | None = None
        self.sweeps = 0

    def claim_private_text(self) -> PrivateTextJob | None:
        job, self.job = self.job, None
        return job

    def upload(self, storage_path: str, mp3_path: Path) -> None:
        self.uploaded = (storage_path, mp3_path.read_bytes())

    def complete_private_text(self, job_id: str, storage_path: str) -> None:
        self.completed = (job_id, storage_path)

    def fail_private_text(self, job_id: str, error_code: str) -> None:
        self.failed = (job_id, error_code)

    def sweep_expired_private_text(self) -> int:
        self.sweeps += 1
        return 0


class FakeSynthesizer:
    def __init__(self, error: Exception | None = None) -> None:
        self.error = error
        self.calls: list[tuple[str, str]] = []

    def synthesize(self, text: str, voice_id: str, wav_path: Path) -> None:
        self.calls.append((text, voice_id))
        if self.error:
            raise self.error
        wav_path.write_bytes(b"wav")


def encode(wav_path: Path, mp3_path: Path) -> int:
    mp3_path.write_bytes(b"mp3")
    return 1000


JOB = PrivateTextJob(job_id="job-1", text="Be still, and know.", voice_id="af_heart")


class PrivateTextWorkerTests(unittest.TestCase):
    def setUp(self) -> None:
        self.temporary_directory = tempfile.TemporaryDirectory()
        self.settings = WorkerSettings(
            supabase_url="https://example.supabase.co",
            service_role_key="test-key",
            worker_id="worker-test",
            poll_seconds=0.25,
            lock_timeout_seconds=900,
            max_input_characters=2000,
            temp_directory=Path(self.temporary_directory.name),
        )

    def tearDown(self) -> None:
        self.temporary_directory.cleanup()

    def test_narrates_uploads_and_completes_then_removes_temporary_files(self) -> None:
        gateway = FakePrivateGateway(JOB)
        synthesizer = FakeSynthesizer()
        worker = PrivateTextWorker(self.settings, gateway, synthesizer, encode)

        self.assertTrue(worker.run_once())
        self.assertEqual(synthesizer.calls, [("Be still, and know.", "af_heart")])
        self.assertEqual(gateway.uploaded, ("private-text/job-1.mp3", b"mp3"))
        self.assertEqual(gateway.completed, ("job-1", "private-text/job-1.mp3"))
        self.assertIsNone(gateway.failed)
        self.assertEqual(list(self.settings.temp_directory.iterdir()), [])

    def test_reports_failure_without_uploading(self) -> None:
        gateway = FakePrivateGateway(JOB)
        worker = PrivateTextWorker(
            self.settings,
            gateway,
            FakeSynthesizer(TransientWorkerError("synthesis_failed", "boom")),
            encode,
        )

        self.assertTrue(worker.run_once())
        self.assertEqual(gateway.failed, ("job-1", "synthesis_failed"))
        self.assertIsNone(gateway.uploaded)
        self.assertIsNone(gateway.completed)

    def test_rejects_unsupported_voice(self) -> None:
        gateway = FakePrivateGateway(
            PrivateTextJob(job_id="job-2", text="Hello.", voice_id="someone_else")
        )
        synthesizer = FakeSynthesizer()
        worker = PrivateTextWorker(self.settings, gateway, synthesizer, encode)

        worker.run_once()
        self.assertEqual(gateway.failed, ("job-2", "unsupported_voice"))
        self.assertEqual(synthesizer.calls, [])

    def test_idle_poll_returns_false_and_sweeps_at_most_every_five_minutes(self) -> None:
        now = [0.0]
        gateway = FakePrivateGateway(None)
        worker = PrivateTextWorker(
            self.settings, gateway, FakeSynthesizer(), encode, clock=lambda: now[0]
        )

        self.assertFalse(worker.run_once())
        now[0] = 299.0
        worker.run_once()
        self.assertEqual(gateway.sweeps, 1)
        now[0] = 301.0
        worker.run_once()
        self.assertEqual(gateway.sweeps, 2)


if __name__ == "__main__":
    unittest.main()
