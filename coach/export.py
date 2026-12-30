"""Write the files the website uses.

    python -m coach.export cards           card list for both engines (needs the Kaggle files)
    python -m coach.export rules           card and location lists
    python -m coach.export text            what each card says (needs the Kaggle files)
    python -m coach.export decks           the deck predictor (needs the Kaggle files)
    python -m coach.export match           the lost turn (needs numpy and the Kaggle files)
    python -m coach.export check [cases]   random turns to compare the two engines on
"""
import csv
import gzip
import html
import json
import random
import re
import sys
from collections import defaultdict
from pathlib import Path

from . import locations, match4
from .cards import CARDS, KIND, NO_ABILITY
from .effects import ACTIVATE, KNOWN, MOVABLE
from .engine import ME, OPP, Reply, Turn, Unit, capacity, outcomes, play_out
from .luck import Luck
from .opponent import respond
from .solver import legal_plays

LIMIT = 40             # random outcomes to follow per test case
WEB = Path(__file__).resolve().parent.parent / "web"


def write(path, data):
    path = WEB / path
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(data, separators=(",", ":"), ensure_ascii=False) + "\n", encoding="utf8")
    print(f"{path.relative_to(WEB.parent)}: {path.stat().st_size / 1000:.0f} KB")


def unit(u):
    return {"name": u.name, "power": u.power, "cost": u.cost, "text": u.text, "base": u.base, "created": u.created}


def turn_json(t):
    return {"board": [[[unit(u) for u in loc] for loc in side] for side in t.board], "hand": t.hand,
            "energy": t.energy, "locations": t.locations, "discarded": t.discarded, "destroyed": t.destroyed,
            "destroyedPower": t.destroyed_power, "discards": t.discards, "oppDiscards": t.opp_discards,
            "oppDiscarded": t.opp_discarded, "last": t.last, "oppLast": t.opp_last, "lastTurn": t.last_turn,
            "oppPlayed": t.opp_played, "used": sorted(t.used), "handCost": t.hand_cost, "handPower": t.hand_power, "number": t.number}


def reply_json(r):
    return {"name": r.name, "cards": r.cards, "discards": r.discards, "hand": r.hand, "seed": r.seed,
            "unspent": r.unspent}


def rules():
    write("src/data/rules.json", {
        "cards": {n: [*c, " ".join(KIND[n])] for n, c in CARDS.items()}, "known": sorted(KNOWN),
        "movable": sorted(MOVABLE), "activate": sorted(ACTIVATE), "tokens": sorted(NO_ABILITY - set(CARDS)),
        "active": sorted(locations.ACTIVE), "done": sorted(locations.DONE), "unsupported": locations.UNSUPPORTED})


def text():
    csv.field_size_limit(10 ** 9)
    with open(WEB.parent / "data" / "kaggle" / "cards.csv", encoding="utf8", newline="") as file:
        says = {row["name"]: " ".join(html.unescape(re.sub(r"<[^>]+>", "", row["ability"])).split())
                for row in csv.DictReader(file)}
    write("src/data/text.json", {name: says[name] for name in sorted(CARDS) if says.get(name)})


def match(hands=1000):
    from .opponent import Predictor, beliefs
    found = beliefs(match4.TURN, Predictor().hands(match4.SHOWN, match4.HAND_SIZE, hands), 6)
    write("src/data/match4.json", {
        "turn": turn_json(match4.TURN), "played": match4.PLAYED, "reply": reply_json(match4.ACTUAL_REPLY),
        "beliefs": [[p, reply_json(r)] for p, r in found]})


def random_case(rng):
    """A turn with random cards and locations. It doesn't have to be likely, only legal."""
    texts = sorted(KNOWN)
    places = sorted(locations.ACTIVE)
    trio = [rng.choice(places) if rng.random() < 0.6 else "Ruins" for _ in range(3)]
    deck = rng.sample([n for n in texts if n in CARDS], 12)

    def held(count):
        return [(rng.choice(texts), rng.randint(1, 6), rng.randint(0, 12)) for _ in range(count)]

    t = Turn([[[], [], []], [[], [], []]], deck[:rng.randint(0, 4)], rng.randint(3, 7), tuple(trio),
             discarded=deck[4:4 + rng.randint(0, 3)], destroyed=rng.randint(0, 5), destroyed_power=rng.randint(0, 30),
             discards=rng.randint(0, 4), opp_discards=rng.randint(0, 4), opp_discarded=held(rng.randint(0, 3)),
             opp_played=rng.randint(0, 3), last_turn=tuple(rng.sample(range(3), rng.randint(0, 2))),
             used=frozenset((s, l) for s in (ME, OPP) for l in range(3) if rng.random() < 0.2),
             hand_power={deck[0]: 2} if rng.random() < 0.2 else {}, number=rng.choice([6, 6, 7]))
    for name in deck[7:7 + rng.randint(0, 5)]:
        loc = rng.randrange(3)
        if len(t.board[ME][loc]) < capacity(t, loc):
            t.board[ME][loc].append(Unit(name, CARDS[name][1] + rng.choice([0, 0, 3])))
            t.last = name if rng.random() < 0.5 else t.last
    for name, price, power in held(rng.randint(0, 7)):
        loc = rng.randrange(3)
        if len(t.board[OPP][loc]) < capacity(t, loc):
            t.board[OPP][loc].append(Unit(name, power, price))
            t.opp_last = name if rng.random() < 0.5 else t.opp_last
    cards = tuple((name, power, rng.randrange(3), price) for name, price, power in held(rng.randint(0, 3)))
    reply = Reply("check", cards, rng.choice([0, 0, 2]), tuple(held(rng.randint(0, 5))), rng.randrange(2 ** 32),
                  rng.choice([0, 0, 1, 3]))
    return t, rng.choice(list(legal_plays(t))), reply


def cards():
    from predictor.decks import read
    kinds = {"On Reveal:": "reveal", "Ongoing:": "ongoing", "Activate:": "activate", "End of Turn:": "end"}
    plain = lambda text: re.sub("[^a-z0-9]", "", text.lower())
    lines, ids = [], {}
    for c in sorted(read("cards.csv"), key=lambda c: c["name"]):
        if c["status"] == "released":
            text = re.sub("<[^>]*>", "", c["ability"]).strip()
            # nine cards have no text in the file, so only the tag can say "no ability"
            found = [k for label, k in kinds.items() if label in text]
            kind = " ".join(found) or ("none" if "no-ability" in c["tags"] and not text else "other")
            lines.append(f'{json.dumps(c["name"], ensure_ascii=False)}: {json.dumps([int(c["cost"]), int(c["power"]), kind])}')
            if plain(c["carddefid"]) != plain(c["name"]):   # deck codes from the game use these
                ids[c["carddefid"]] = c["name"]
    path = Path(__file__).with_name("cards.json")
    path.write_text("{\n" + ",\n".join(lines) + "\n}\n", encoding="utf8")
    print(f"{path.name}: {len(lines)} cards")
    write("src/data/ids.json", ids)


def check(cases=300):
    rng, out = random.Random(cases), []
    while len(out) < cases:
        t, plays, reply = random_case(rng)
        ends = outcomes(lambda c: play_out(t, plays, reply, c), LIMIT)
        out.append({"turn": turn_json(t), "plays": plays, "reply": reply_json(reply), "ends": ends,
                    "legal": sum(1 for _ in legal_plays(t))})
    replies = []
    for case in range(cases):
        t, _, _ = random_case(rng)
        names = rng.sample(sorted(CARDS), rng.randint(0, 5))
        hand, energy = [(n, *CARDS[n]) for n in names], rng.randint(4, 8)
        replies.append({"turn": turn_json(t), "hand": hand, "energy": energy, "seed": case,
                        "reply": reply_json(respond(t, hand, energy, Luck(case)))})
    write("tests/cases.json", {"turns": out, "replies": replies})


def decks():
    """Known decks for the website: see web/src/engine/predictor.ts for the layout."""
    import numpy as np
    from predictor.decks import load_cards, load_decks
    from predictor.models import DeckMatch, next_month, training
    names = {c: name for c, (name, _) in load_cards().items()}
    number = {name: i for i, name in enumerate(CARDS)}
    rows, _ = load_decks(names)
    index = {c: number[name] for c, name in names.items()}
    full, weights = training(rows, index, next_month(max(m for m, *_ in rows)), 2)
    total = defaultdict(float)             # the same deck in several months becomes one
    for (_, deck, _), weight in zip(rows, weights):
        total[tuple(sorted(index[c] for c in deck))] += float(weight)
    found = sorted(total)
    halvings = -np.log2(np.array([total[d] for d in found]) / max(total.values()))
    data = (np.uint32(len(found)).tobytes() + np.array(found, dtype="<u2").T.tobytes()
            + np.clip(np.round(halvings * 10), 0, 255).astype(np.uint8).tobytes())
    path = WEB / "public" / "decks.bin"
    path.parent.mkdir(exist_ok=True)
    path.write_bytes(gzip.compress(data, 9, mtime=0))
    print(f"{path.relative_to(WEB.parent)}: {len(found)} decks, {path.stat().st_size / 1000:.0f} KB")
    model, rng, queries = DeckMatch(full, weights), random.Random(0), []
    for _, deck, _ in rng.sample(rows[-3000:], 30):
        shown = [names[c] for c in rng.sample(sorted(deck), rng.randint(0, 7))]
        row = np.zeros((1, len(number)), dtype=np.float32)
        row[0, [number[n] for n in shown]] = 1
        with np.errstate(all="ignore"):
            chance = model.predict(row)[0]
        top = [i for i in np.argsort(-chance) if not row[0, i]][:12]
        queries.append({"shown": shown, "top": {n: round(float(chance[i]), 5) for n, i in number.items() if i in top}})
    write("tests/predictor.json", queries)


if __name__ == "__main__":
    job, *count = sys.argv[1:] or ["help"]
    if job not in ("cards", "rules", "text", "match", "check", "decks"):
        sys.exit(__doc__)
    {"cards": cards, "rules": rules, "text": text, "match": match, "check": check, "decks": decks}[job](*map(int, count))
