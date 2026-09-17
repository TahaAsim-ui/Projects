"""
Long-running voice pipeline for Jarvis.

Continuously listens to the microphone for the "hey jarvis" wake word
(openWakeWord). Once triggered, records until it detects silence (webrtcvad),
transcribes the recording locally (faster-whisper), and reports the text back
to the Electron main process — which treats it exactly like typed input.

While Jarvis is speaking (or thinking), the main process switches this
worker into a narrower "watching" mode instead of pausing it outright: it
listens only for the interrupt word ("wait") using short VAD-bounded clips
through the same Whisper model, rather than running full wake-word
detection. This is what lets you cut a response off mid-sentence without the
mic being fully deaf during playback.

After Jarvis finishes responding, the main process can also request a brief
"grace" window: for a few seconds, any real speech (not just "hey jarvis")
is treated as a direct follow-up, so a back-and-forth conversation doesn't
need the wake word repeated every turn.

The main process can also drive recording directly via a push-to-talk
hotkey: "ptt_start" begins recording immediately (no wake word or VAD needed
to start) and pre-empts whatever state the worker was in, "ptt_stop" ends it
and transcribes exactly what was captured. This is the same recording path
as a wake-word trigger from the caller's perspective — it produces the same
speech_end/transcript/no_speech events.

Protocol (all newline-delimited JSON):
  stdout events -> {"type": "ready" | "wake" | "speech_end" | "transcript" | "no_speech" | "interrupt" | "error", ...}
  stdin commands -> {"cmd": "trigger" | "watch_interrupt" | "stop_watch" | "grace_listen" | "ptt_start" | "ptt_stop"}
"""

import json
import queue
import sys
import threading
import time
from collections import deque

import numpy as np
import sounddevice as sd
import webrtcvad
from faster_whisper import WhisperModel
from openwakeword.model import Model as WakeWordModel

SAMPLE_RATE = 16000
FRAME_SAMPLES = 480  # 30ms at 16kHz — matches webrtcvad's frame requirement exactly
WAKE_THRESHOLD = 0.5
MAX_RECORDING_SECONDS = 20
SILENCE_FRAMES_TO_STOP = 25  # ~750ms of silence ends the recording
MIN_SPEECH_FRAMES_BEFORE_STOP = 6  # ignore silence until some speech has been heard

INTERRUPT_WORD = "wait"
# Deliberately short: while Jarvis's own TTS audio is playing (and bleeding
# into the mic through the speakers), a short word like "wait" gets diluted
# or drowned out inside a long mixed-audio clip. Checking in small windows
# keeps each transcription attempt closer to just the word itself.
WATCH_MAX_CLIP_SECONDS = 1.2
WATCH_SILENCE_FRAMES_TO_CHECK = 8  # ~240ms of silence ends a watched clip early
WATCH_MIN_SPEECH_FRAMES = 3  # ignore stray noise blips while watching

GRACE_PERIOD_SECONDS = 8.0
GRACE_MIN_SPEECH_FRAMES = 3  # consecutive speech frames required to count as a real follow-up
GRACE_BUFFER_MAX_FRAMES = 20  # ~600ms of lookback so the start of the utterance isn't clipped

STATE_IDLE = "idle"
STATE_RECORDING = "recording"
STATE_WATCHING = "watching"
STATE_GRACE = "grace"
STATE_PTT = "ptt"


def emit(event: dict) -> None:
    sys.stdout.write(json.dumps(event) + "\n")
    sys.stdout.flush()


class StdinCommands:
    """Reads {"cmd": ...} lines from stdin on a background thread."""

    def __init__(self) -> None:
        self.manual_trigger = False
        self.watch_requested = False
        self.stop_watch_requested = False
        self.grace_requested = False
        self.ptt_start_requested = False
        self.ptt_stop_requested = False
        thread = threading.Thread(target=self._read_loop, daemon=True)
        thread.start()

    def _read_loop(self) -> None:
        for line in sys.stdin:
            line = line.strip()
            if not line:
                continue
            try:
                data = json.loads(line)
            except json.JSONDecodeError:
                continue
            cmd = data.get("cmd")
            if cmd == "trigger":
                self.manual_trigger = True
            elif cmd == "watch_interrupt":
                self.watch_requested = True
            elif cmd == "stop_watch":
                self.stop_watch_requested = True
            elif cmd == "grace_listen":
                self.grace_requested = True
            elif cmd == "ptt_start":
                self.ptt_start_requested = True
            elif cmd == "ptt_stop":
                self.ptt_stop_requested = True


def main() -> None:
    commands = StdinCommands()

    wake_model = WakeWordModel(wakeword_models=["hey_jarvis"])
    whisper_model = WhisperModel("base.en", device="cpu", compute_type="int8")
    vad = webrtcvad.Vad(2)  # 0-3, higher = more aggressive about filtering non-speech

    audio_queue: "queue.Queue[np.ndarray]" = queue.Queue()

    def audio_callback(indata, frames, time_info, status) -> None:  # noqa: ANN001
        audio_queue.put(indata[:, 0].copy())

    stream = sd.InputStream(
        samplerate=SAMPLE_RATE,
        channels=1,
        dtype="int16",
        blocksize=FRAME_SAMPLES,
        callback=audio_callback,
    )
    stream.start()

    emit({"type": "ready"})

    state = STATE_IDLE
    recording_chunks: list[np.ndarray] = []
    silence_run = 0
    speech_frames_seen = 0
    recording_started_at = 0.0
    grace_buffer: "deque[np.ndarray]" = deque(maxlen=GRACE_BUFFER_MAX_FRAMES)
    pending_speech_chunks: list[np.ndarray] = []

    def is_speech_frame(chunk: np.ndarray) -> bool:
        try:
            return vad.is_speech(chunk.tobytes(), SAMPLE_RATE)
        except Exception:  # noqa: BLE001
            return True  # fail open — don't cut off real speech

    while True:
        try:
            chunk = audio_queue.get(timeout=1.0)
        except queue.Empty:
            continue

        # Push-to-talk pre-empts whatever state the worker was in (idle,
        # watching, grace, even mid wake-word recording) — pressing the
        # hotkey should always start listening immediately.
        if commands.ptt_start_requested:
            commands.ptt_start_requested = False
            commands.ptt_stop_requested = False  # discard any stale stop from a previous press
            state = STATE_PTT
            recording_chunks = []
            recording_started_at = time.time()
            emit({"type": "wake"})
            continue

        if state == STATE_IDLE:
            if commands.grace_requested:
                commands.grace_requested = False
                state = STATE_GRACE
                grace_buffer.clear()
                pending_speech_chunks = []
                speech_frames_seen = 0
                recording_started_at = time.time()
                continue

            if commands.watch_requested:
                commands.watch_requested = False
                state = STATE_WATCHING
                recording_chunks = []
                silence_run = 0
                speech_frames_seen = 0
                recording_started_at = time.time()
                continue

            if commands.manual_trigger:
                commands.manual_trigger = False
                state = STATE_RECORDING
                recording_chunks = []
                silence_run = 0
                speech_frames_seen = 0
                recording_started_at = time.time()
                emit({"type": "wake"})
                continue

            try:
                predictions = wake_model.predict(chunk)
                score = predictions.get("hey_jarvis", 0.0)
            except Exception as exc:  # noqa: BLE001
                emit({"type": "error", "message": f"wake model error: {exc}"})
                continue

            if score > WAKE_THRESHOLD:
                state = STATE_RECORDING
                recording_chunks = []
                silence_run = 0
                speech_frames_seen = 0
                recording_started_at = time.time()
                emit({"type": "wake"})

        elif state == STATE_RECORDING:
            recording_chunks.append(chunk)
            is_speech = is_speech_frame(chunk)

            if is_speech:
                speech_frames_seen += 1
                silence_run = 0
            else:
                silence_run += 1

            elapsed = time.time() - recording_started_at
            should_stop = (
                elapsed >= MAX_RECORDING_SECONDS
                or (speech_frames_seen >= MIN_SPEECH_FRAMES_BEFORE_STOP and silence_run >= SILENCE_FRAMES_TO_STOP)
            )

            if should_stop:
                emit({"type": "speech_end"})
                audio = np.concatenate(recording_chunks).astype(np.float32) / 32768.0

                try:
                    segments, _ = whisper_model.transcribe(audio, language="en")
                    text = "".join(seg.text for seg in segments).strip()
                except Exception as exc:  # noqa: BLE001
                    emit({"type": "error", "message": f"transcription error: {exc}"})
                    text = ""

                if text:
                    emit({"type": "transcript", "text": text})
                else:
                    # Recording happened (wake word or grace follow-up) but
                    # nothing intelligible came out of it — e.g. background
                    # noise tripped the VAD. Without this, the app has no way
                    # to know the turn never really started and gets stuck
                    # showing "thinking" forever.
                    emit({"type": "no_speech"})

                # Reset the wake model's internal buffers so leftover audio
                # from this utterance doesn't bleed into the next detection.
                wake_model.reset()
                state = STATE_IDLE

        elif state == STATE_WATCHING:
            if commands.stop_watch_requested:
                commands.stop_watch_requested = False
                state = STATE_IDLE
                continue

            recording_chunks.append(chunk)
            is_speech = is_speech_frame(chunk)

            if is_speech:
                speech_frames_seen += 1
                silence_run = 0
            else:
                silence_run += 1

            elapsed = time.time() - recording_started_at
            clip_ready = (
                speech_frames_seen >= WATCH_MIN_SPEECH_FRAMES and silence_run >= WATCH_SILENCE_FRAMES_TO_CHECK
            ) or elapsed >= WATCH_MAX_CLIP_SECONDS

            if clip_ready:
                if speech_frames_seen >= WATCH_MIN_SPEECH_FRAMES:
                    audio = np.concatenate(recording_chunks).astype(np.float32) / 32768.0
                    try:
                        segments, _ = whisper_model.transcribe(audio, language="en")
                        text = "".join(seg.text for seg in segments).strip().lower()
                    except Exception:  # noqa: BLE001
                        text = ""

                    if INTERRUPT_WORD in text:
                        emit({"type": "interrupt"})
                        state = STATE_IDLE
                        continue

                # No match (or just silence/noise) — keep watching for the
                # rest of the response.
                recording_chunks = []
                silence_run = 0
                speech_frames_seen = 0
                recording_started_at = time.time()

        elif state == STATE_GRACE:
            elapsed = time.time() - recording_started_at
            if elapsed >= GRACE_PERIOD_SECONDS:
                # Silent timeout — no follow-up came, go back to waiting for
                # the wake word. No event needed, same as STATE_WATCHING's
                # implicit continuation.
                state = STATE_IDLE
                continue

            is_speech = is_speech_frame(chunk)

            if is_speech:
                speech_frames_seen += 1
                pending_speech_chunks.append(chunk)
            else:
                speech_frames_seen = 0
                pending_speech_chunks.clear()
                grace_buffer.append(chunk)

            if speech_frames_seen >= GRACE_MIN_SPEECH_FRAMES:
                # Real follow-up speech detected — jump straight into a
                # normal recording, prepending the buffered lookback plus the
                # speech frames already seen so nothing is lost.
                state = STATE_RECORDING
                recording_chunks = list(grace_buffer) + pending_speech_chunks
                silence_run = 0
                speech_frames_seen = len(recording_chunks)
                recording_started_at = time.time()
                emit({"type": "wake"})

        elif state == STATE_PTT:
            if commands.ptt_stop_requested:
                commands.ptt_stop_requested = False
                emit({"type": "speech_end"})

                text = ""
                if recording_chunks:
                    audio = np.concatenate(recording_chunks).astype(np.float32) / 32768.0
                    try:
                        segments, _ = whisper_model.transcribe(audio, language="en")
                        text = "".join(seg.text for seg in segments).strip()
                    except Exception as exc:  # noqa: BLE001
                        emit({"type": "error", "message": f"transcription error: {exc}"})

                if text:
                    emit({"type": "transcript", "text": text})
                else:
                    emit({"type": "no_speech"})

                wake_model.reset()
                state = STATE_IDLE
                continue

            recording_chunks.append(chunk)

            # Safety cap in case a keyup is ever missed (e.g. the app lost
            # focus mid-press) so this can't get stuck recording forever.
            if time.time() - recording_started_at >= MAX_RECORDING_SECONDS:
                commands.ptt_stop_requested = True


if __name__ == "__main__":
    main()
