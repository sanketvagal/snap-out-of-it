"""The last turn of a match I lost on 2026-12-28."""
from .engine import LEFT, MIDDLE, RIGHT, Reply, Turn, Unit

TURN = Turn(
    board=[
        [[Unit("Squirrel", 1), Unit("Sword Master", 5), Unit("Red Skull", 14)],
         [Unit("Squirrel", 1)],
         [Unit("Hulk", 14), Unit("Ghost Rider", 6), Unit("The Infinaut", 22)]],
        [[Unit("Morbius", 0), Unit("Squirrel", 1)],
         [Unit("Wong", 2), Unit("Squirrel", 1), Unit("Mystique", 1, text="Wong")],
         [Unit("Hulk", 14), Unit("Hulk", 14)]],
    ],
    hand=["Lady Sif", "Hela", "Dracula", "Blade", "Black Cat"],
    energy=6,
    locations=("Monster Metropolis", "Central Park", "Gamma Lab"),
    last_turn=(LEFT,),
    opp_last="Morbius",
)

PLAYED = (("Lady Sif", LEFT), ("Black Cat", RIGHT), ("Blade", MIDDLE))
# I worked out the 13 discards from the final board. Morbius had 31 = 13 * 2 + 2 (Red Skull) + 3.
ACTUAL_REPLY = Reply("M.O.D.O.K., 13 discards", (("M.O.D.O.K.", 7, MIDDLE),), 13)
ACTUAL_RESULT = [(26, 34), (4, 11), (46, 28)]

# They drew 9 cards and had played 4. I didn't note the one Gamma Lab turned into Hulk.
SHOWN, HAND_SIZE = ["Wong", "Mystique", "Morbius"], 5

# My guesses at what they could have played, and how likely each one was.
BELIEFS = [
    (0.20, ACTUAL_REPLY),
    (0.25, Reply("M.O.D.O.K., 5 discards", (("M.O.D.O.K.", 7, MIDDLE),), 5)),
    (0.15, Reply("10 Power left", (("big card", 10, LEFT),))),
    (0.15, Reply("10 Power middle", (("big card", 10, MIDDLE),))),
    (0.15, Reply("10 Power right", (("big card", 10, RIGHT),))),
    (0.10, Reply("nothing")),
]
