"""Privacy boundaries for one-off, user-supplied audio."""

from __future__ import annotations

import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

from onescripture_worker.private_tts import synthesize_bytes, validate_request


class PrivateTtsTests(unittest.TestCase):
    def test_rejects_empty_oversized_and_unknown_voice(self) -> None:
        for request in (
            {"text": " ", "voiceId": "af_heart"},
            {"text": "x" * 2_001, "voiceId": "af_heart"},
            {"text": "Hello", "voiceId": "unknown"},
        ):
            with self.subTest(request=request):
                with self.assertRaises(ValueError):
                    validate_request(request)

    def test_removes_temporary_audio_before_returning_bytes(self) -> None:
        with tempfile.TemporaryDirectory() as root:
            paths: list[Path] = []
            calls: list[tuple[str, str]] = []

            class FakeSynthesizer:
                def synthesize(self, text: str, voice_id: str, wav_path: Path) -> None:
                    calls.append((text, voice_id))
                    wav_path.write_bytes(b"wav")
                    paths.append(wav_path)

            def fake_encode(wav_path: Path, mp3_path: Path) -> int:
                self.assertTrue(wav_path.exists())
                mp3_path.write_bytes(b"mp3")
                paths.append(mp3_path)
                return 1_000

            with patch("onescripture_worker.private_tts.tempfile.tempdir", root), patch(
                "onescripture_worker.private_tts.encode_and_probe_mp3", fake_encode
            ):
                audio = synthesize_bytes("Hello", "af_heart", FakeSynthesizer())  # type: ignore[arg-type]

            self.assertEqual(audio, b"mp3")
            self.assertEqual(calls, [("Hello", "af_heart")])
            self.assertTrue(paths)
            self.assertTrue(all(not path.exists() for path in paths))


if __name__ == "__main__":
    unittest.main()
