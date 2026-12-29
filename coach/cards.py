"""Every released card: (cost, power).

cards.json comes from the Kaggle card file (`python -m coach.export cards`), December 2026. It also
says what kind of text each card has. The text itself lives in engine.py and effects.py as code.
Balance patches change these numbers.
"""
import json
from pathlib import Path

_DATA = json.loads(Path(__file__).with_name("cards.json").read_text(encoding="utf8"))
CARDS = {name: (cost, power) for name, (cost, power, _) in _DATA.items()}
KIND = {name: kind.split() for name, (*_, kind) in _DATA.items()}
"""What kinds of text a card has: "reveal", "ongoing", "activate", "end" (of turn), "other" or "none"."""
ONGOING = {name for name, kinds in KIND.items() if "ongoing" in kinds}
HAS_REVEAL = {name for name, kinds in KIND.items() if "reveal" in kinds}
NO_ABILITY = {name for name, kinds in KIND.items() if "none" in kinds} | {
    "Squirrel", "Rock", "Tiger", "Drone", "Winter Soldier", "Void"}
# My "Hela Big Mistake" deck, also read in-game on 2026-12-28.
DECK = ["Blade", "Black Cat", "Sword Master", "Cosmo", "Gambit", "Lady Sif", "Dracula", "Ghost Rider",
        "Red Skull", "Hela", "The Infinaut", "Death"]
