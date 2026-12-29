import random
import unittest

from coach.engine import LEFT, MIDDLE, OPP, RIGHT, Turn, Unit
from coach.opponent import beliefs, modok_discards, respond

BIG, SMALL, HUGE = ("Big", 6, 12), ("Small", 2, 3), ("Huge", 7, 20)


def turn(theirs=((), (), ()), places=("Ruins",) * 3):
    return Turn([[[], [], []], [[Unit(*u) for u in loc] for loc in theirs]], [], 0, places)


class Opponent(unittest.TestCase):
    def replies(self, t, hand):
        return [respond(t, hand, 6, random.Random(seed)) for seed in range(40)]

    def test_spends_the_most_energy_they_can(self):
        self.assertEqual({r.name for r in self.replies(turn(), [SMALL, BIG, HUGE])}, {"Big"})
        self.assertEqual({r.name for r in self.replies(turn(), [HUGE])}, {"nothing"})

    def test_respects_locations_and_open_spots(self):
        full = turn(theirs=((("A", 1),) * 4, (), ()), places=("Ruins", "Flooded", "Ruins"))
        self.assertEqual({r.cards[0][2] for r in self.replies(full, [BIG])}, {RIGHT})

    def test_modok_discards_the_hand(self):
        hand = [("M.O.D.O.K.", 5, 7), HUGE, ("Swarm", 2, 3)]
        self.assertEqual({r.discards for r in self.replies(turn(), hand)}, {2})

    def test_wong_repeats_modok_and_swarm_multiplies(self):
        t = turn(theirs=((), (("Wong", 2),), ()))
        self.assertEqual(modok_discards(t, [HUGE, ("Swarm", 2, 3)], MIDDLE), 2 + 2)
        self.assertEqual(modok_discards(t, [HUGE, ("Swarm", 2, 3)], LEFT), 2)

    def test_beliefs_add_up_to_one(self):
        found = beliefs(turn(), [[BIG], [SMALL], [HUGE]] * 10, 6, random.Random(0))
        self.assertAlmostEqual(sum(p for p, _ in found), 1)


if __name__ == "__main__":
    unittest.main()
