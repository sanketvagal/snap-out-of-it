"""The 12 cards of the "Hela Big Mistake" deck: (cost, power).

Read in-game and cross-checked against snap.fan on 2026-12-28. Card text lives in
engine.py as code. Balance patches change these numbers, so re-check after one.
"""
CARDS = {
    "Blade": (1, 3), "Black Cat": (1, 4), "Sword Master": (2, 5),
    "Cosmo": (3, 3), "Gambit": (3, 3), "Lady Sif": (3, 6),
    "Dracula": (4, 2), "Ghost Rider": (4, 6), "Red Skull": (5, 14),
    "Hela": (6, 6), "The Infinaut": (6, 22), "Death": (8, 12),
}
ONGOING = {"Cosmo", "Red Skull", "Wong", "Morbius"}
NO_ABILITY = {"Squirrel", "Hulk", "Rock"}
