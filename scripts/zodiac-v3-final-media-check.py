"""Check revised V3 sample media without approving release."""
from pathlib import Path
import hashlib
import json

import av


ROOT = Path(__file__).resolve().parents[1]
RUN = ROOT / "output/zodiac-review/v3/implementation-20261229-201229"
REVISED = RUN / "deliverables/revised"


def digest(path):
    h = hashlib.sha256()
    with path.open("rb") as stream:
        for chunk in iter(lambda: stream.read(1 << 20), b""):
            h.update(chunk)
    return h.hexdigest()


def timestamp(value):
    hour, minute, rest = value.split(":")
    second, millisecond = rest.split(",")
    return int(hour) * 3600 + int(minute) * 60 + int(second) + int(millisecond) / 1000


def inspect(name):
    folder = REVISED / name
    timeline = json.loads((folder / "timeline.json").read_text(encoding="utf8"))
    edition = json.loads((folder / "edition.json").read_text(encoding="utf8"))
    points = []
    with av.open(str(folder / "preview.mp4")) as container:
        video = container.streams.video[0]
        frames = 0
        for frame in container.decode(video):
            frames += 1
            if frame.time is not None:
                points.append(float(frame.time))
    with av.open(str(folder / "preview.mp4")) as container:
        video = container.streams.video[0]
        audio = container.streams.audio[0] if container.streams.audio else None
        audio_samples = sum(frame.samples for frame in container.decode(audio)) if audio else 0
        audio_codec = audio.codec_context.name if audio else None
        video_codec = video.codec_context.name
        dimensions = [video.width, video.height]
        fps = round(float(video.average_rate), 3)
    blocks = (folder / "subtitles.srt").read_text(encoding="utf8").strip().split("\n\n")
    srt_error = 0.0
    for block, cue in zip(blocks, timeline["cues"]):
        start, end = block.splitlines()[1].split(" --> ")
        srt_error = max(
            srt_error,
            abs(timestamp(start) - cue["start"] / timeline["fps"]),
            abs(timestamp(end) - cue["end"] / timeline["fps"]),
        )
    question = [item for item in timeline["items"] if item["kind"] == "question"]
    hunter = [item for item in timeline["items"] if item["kind"] == "hunter-result"]
    winner = [item for item in timeline["items"] if item["kind"] == "winner"]
    checks = {
        "decoded": frames > 0,
        "dimensions": dimensions == [1080, 1920],
        "h264": video_codec == "h264",
        "fps": fps == 24,
        "ptsMonotonic": all(a < b for a, b in zip(points, points[1:])),
        "srtErrorLe1ms": srt_error <= 0.001,
        "questionDoesNotRevealLastWolf": not any("最后一狼" in item["text"] for item in question),
        "winnerAfterHunter": not hunter or bool(winner and winner[0]["start"] >= hunter[-1]["end"]),
        "audioStreamPresent": bool(audio),
        "releaseReady": False,
        "humanReviewed": False,
    }
    return {
        "name": name,
        "folder": str(folder),
        "durationSec": timeline["duration"],
        "frames": frames,
        "audioCodec": audio_codec,
        "audioSamples": audio_samples,
        "srtErrorMs": srt_error * 1000,
        "checks": checks,
        "hashes": {
            name: digest(folder / name)
            for name in ("preview.mp4", "subtitles.srt", "timeline.json", "edition.json")
        },
        "releaseReady": False,
        "editionReleaseReady": edition.get("releaseReady", False),
    }


def main():
    report = {"samples": [inspect("M6"), inspect("M3")], "releaseReady": False}
    target = REVISED / "final-media-check.json"
    target.write_text(json.dumps(report, ensure_ascii=False, indent=2), encoding="utf8")
    print(json.dumps(report, ensure_ascii=False, indent=2))


if __name__ == "__main__":
    main()
