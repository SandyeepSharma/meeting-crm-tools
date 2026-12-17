"""Writes src/components/atomic-crm/wispr/demo/demo-seed.json: a fully invented demo dataset.
Every person, company, town, meeting, transcript and amount below is made up for this demo.
Nothing is derived from a real call. Run: python3 scripts/seed/make-invented-seed.py
"""
import hashlib
import json
import sys
import uuid
from datetime import date, timedelta

sys.path.insert(0, "scripts/seed")
from invented_content import CLIENTS, PROMISES, EVENTS, PEOPLE, EDGES, EXTRA, SCORECARDS, FOLDERS  # noqa: E402
from invented_meetings import MEETINGS  # noqa: E402

TODAY = date(2026, 12, 10)


def uid(key):
    return str(uuid.UUID(hashlib.md5(("meeting-crm-demo-" + key).encode()).hexdigest()))


def build_segments(dialogue, minutes):
    """Turns [(speaker, text)] into timed transcript segments that span most of the call."""
    raw, t = [], 0.0
    for sp, text in dialogue:
        dur = max(3.0, len(text.split()) / 2.6)
        raw.append((sp, text, t, t + dur))
        t += dur + 1.2
    scale = (minutes * 60 * 0.96) / t
    return [
        {"speaker": sp, "start_sec": int(a * scale), "end_sec": int(b * scale), "text": text}
        for sp, text, a, b in raw
    ]


def find_hit(segments, quote):
    """Case-insensitive search. Returns (start_sec, quote as written in the transcript)."""
    for s in segments:
        i = s["text"].lower().find(quote.lower())
        if i >= 0:
            return s["start_sec"], s["text"][i : i + len(quote)]
    raise SystemExit(f"quote not found in transcript: {quote!r}")


meetings = []
by_key = {}
for m in sorted(MEETINGS, key=lambda x: (x["d"], x["h"]), reverse=True):
    row = {
        "id": uid(m["key"]),
        "key": m["key"],
        "t": m["t"],
        "d": m["d"],
        "h": m["h"],
        "min": m["min"],
        "c": m["c"],
        "link": None,
        "s": m.get("s", ""),
    }
    if m.get("private"):
        row["private"] = m["private"]
    else:
        segs = build_segments(m["talk"], m["min"])
        row["segments"] = segs
        if m.get("topics"):
            row["topics"] = [
                {"title": t, "ts_sec": find_hit(segs, q)[0], "bullets": b} for t, q, b in m["topics"]
            ]
        if m.get("dec"):
            row["dec"] = [
                {"text": t, "q": find_hit(segs, q)[1], "ts": find_hit(segs, q)[0]} for t, q in m["dec"]
            ]
        if m.get("recap"):
            row["recap"] = m["recap"]
    meetings.append(row)
    by_key[m["key"]] = row

promises = []
for p in PROMISES:
    mt = by_key[p["m"]]
    row = {"c": p["c"], "m": mt["id"], "t": p["t"], "due": p["due"], "who": p["who"]}
    if p.get("q"):
        row["ts"], row["q"] = find_hit(mt["segments"], p["q"])
    if p.get("done"):
        row["done"] = True
    promises.append(row)

scorecards = []
for sc in SCORECARDS:
    mt = by_key[sc["m"]]
    scorecards.append({**sc, "m": mt["id"], "c": mt["c"], "min": mt["min"]})

seed = {
    "today": TODAY.isoformat(),
    "meetings": meetings,
    "clients": CLIENTS,
    "promises": promises,
    "events": EVENTS,
    "people": PEOPLE,
    "edges": EDGES,
    "scorecards": scorecards,
    "owner": {"first_name": "Rahul", "last_name": "Deshmukh", "email": "rahul@demo.local", "wispr_account_name": "Rahul"},
    "extraPeople": EXTRA,
    "folders": FOLDERS,
}
json.dump(seed, open("src/components/atomic-crm/wispr/demo/demo-seed.json", "w"), ensure_ascii=False, indent=1)
print("meetings", len(meetings), "promises", len(promises), "clients", len(CLIENTS))
