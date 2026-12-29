"""Every released card: (cost, power).

cards.json comes from the Kaggle card file (`python -m coach.export cards`), December 2026. It also
says what kind of text each card has. The text itself lives in engine.py and effects.py as code.
Balance patches change these numbers.
"""
import json
from pathlib import Path

_DATA = json.loads(Path(__file__).with_name("cards.json").read_text(encoding="utf8"))
CARDS = {name: (cost, power) for name, (cost, power, _) in _DATA.items()}
KIND = {name: kind for name, (*_, kind) in _DATA.items()}      # "reveal", "ongoing", "other" or "none"
ONGOING = {name for name, kind in KIND.items() if kind == "ongoing"}
NO_ABILITY = {name for name, kind in KIND.items() if kind == "none"} | {"Squirrel", "Rock", "Tiger", "Drone"}
# My "Hela Big Mistake" deck, also read in-game on 2026-12-28.
DECK = ["Blade", "Black Cat", "Sword Master", "Cosmo", "Gambit", "Lady Sif", "Dracula", "Ghost Rider",
        "Red Skull", "Hela", "The Infinaut", "Death"]
