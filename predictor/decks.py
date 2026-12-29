"""Load the Kaggle deck files. Author names and avatars are never kept."""
import ast
import csv
import re
from collections import defaultdict
from pathlib import Path

DATA = Path(__file__).resolve().parent.parent / "data" / "kaggle"
csv.field_size_limit(10 ** 9)


def read(name):
    with open(DATA / name, encoding="utf8", newline="") as f:
        yield from csv.DictReader(f)


def load_cards():
    """{card id: (name, cost)} for released cards."""
    return {c["carddefid"]: (c["name"], int(c["cost"])) for c in read("cards.csv") if c["status"] == "released"}


def load_decks(cards, years=(2025, 2026)):
    """[(month, deck, posters)], one row per distinct list per month.

    posters is how many different accounts posted it that month, so one busy account
    can't make a deck look popular.
    """
    posters, dropped = defaultdict(set), 0
    for year in years:
        for row in read(f"decks_{year}.csv"):
            try:
                ids = [re.sub(r"_\d+$", "", c) for c in ast.literal_eval(row["deck"])]   # Zabu_04 is a Zabu variant
            except (ValueError, SyntaxError):
                ids = []
            deck = frozenset(ids)
            if len(ids) != 12 or len(deck) != 12 or not deck <= cards.keys():
                dropped += 1
                continue
            posters[row["date_datetime"][:7], deck].add(row["user"])
    decks = sorted(((month, deck, len(who)) for (month, deck), who in posters.items()),
                   key=lambda d: (d[0], sorted(d[1])))
    return decks, dropped


def load_power():
    """{card id: printed Power}"""
    return {c["carddefid"]: int(c["power"]) for c in read("cards.csv") if c["status"] == "released"}
