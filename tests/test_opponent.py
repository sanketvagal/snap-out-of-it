import random
import unittest

from coach.engine import LEFT, MIDDLE, OPP, RIGHT, Chance, Reply, Turn, Unit, resolve
from coach.opponent import beliefs, respond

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

    def test_spends_all_or_one_less(self):
        self.assertEqual({r.name for r in self.replies(turn(), [("Five", 5, 9), SMALL])}, {"Five"})

    def test_beliefs_add_up_to_one(self):
        found = beliefs(turn(), [[BIG], [SMALL], [HUGE]] * 10, 6, random.Random(0))
        self.assertAlmostEqual(sum(p for p, _ in found), 1)


class Effects(unittest.TestCase):
    def after(self, *cards, theirs=((), (), ()), mine=((), (), ()), hand=(), seed=0, **more):
        t = turn(theirs)
        t.board[0] = [[Unit(*u) for u in loc] for loc in mine]
        for key, value in more.items():
            setattr(t, key, value)
        return resolve(t, (), Reply("", cards, 0, tuple(hand), seed), Chance())

    def theirs(self, *cards, **more):
        return tuple(o for _, o in self.after(*cards, **more).totals())

    def test_modok_feeds_morbius(self):
        morbius = ((("Morbius", 0),), (), ())
        hand = [HUGE, ("Swarm", 1, 3)]
        self.assertEqual(self.theirs(("M.O.D.O.K.", 7, MIDDLE), theirs=morbius, hand=hand), (4, 7, 0))

    def test_wong_repeats_and_swarm_multiplies(self):
        board = ((("Morbius", 0),), (("Wong", 2),), ())
        hand = [HUGE, ("Swarm", 1, 3)]
        self.assertEqual(self.theirs(("M.O.D.O.K.", 7, MIDDLE), theirs=board, hand=hand), (8, 9, 0))

    def test_panther_wong_and_odin(self):
        play = ("Black Panther", 5, LEFT)
        self.assertEqual(self.theirs(play), (10, 0, 0))
        self.assertEqual(self.theirs(play, theirs=((("Wong", 2),), (), ())), (22, 0, 0))
        self.assertEqual(self.theirs(("Odin", 10, LEFT), theirs=((("Black Panther", 10),), (), ())), (30, 0, 0))

    def test_cosmo_and_enchantress(self):
        self.assertEqual(self.theirs(("Black Panther", 5, LEFT), mine=((("Cosmo", 3),), (), ())), (5, 0, 0))
        plays = [("Enchantress", 8, LEFT)]
        self.assertEqual(self.theirs(*plays, theirs=((("Iron Man", 0), ("A", 4)), (), ())), (12, 0, 0))

    def test_shang_chi_hits_ten_or_more(self):
        mine = ((("Death", 12), ("Blade", 3)), (("Hela", 12),), ())
        end = self.after(("Shang-Chi", 3, LEFT), mine=mine).totals()
        self.assertEqual([m for m, _ in end], [3, 12, 0])

    def test_adding_and_copying(self):
        self.assertEqual(self.theirs(("Doctor Doom", 5, LEFT)), (5, 5, 5))
        self.assertEqual(self.theirs(("Ultron", 8, LEFT)), (8, 8, 8))
        self.assertEqual(self.theirs(("Arnim Zola", 0, LEFT), theirs=((("A", 9),), (), ())), (0, 9, 9))
        self.assertEqual(self.theirs(("Anti-Polar Magneto", 6, LEFT), hand=[("B", 3, 5), HUGE]).count(5), 1)

    def test_mystique_copies_the_last_ongoing(self):
        end = self.after(("Wong", 2, LEFT, 4), ("Mystique", 1, LEFT, 3), ("Black Panther", 5, LEFT, 5))
        self.assertEqual(end.totals()[LEFT][1], 2 + 1 + 5 * 2 ** 3)

    def test_ongoing(self):
        for cards, expected in [
                ([("Iron Man", 0, LEFT), ("A", 4, LEFT)], (8, 0, 0)),
                ([("Blue Marvel", 4, LEFT), ("A", 4, MIDDLE)], (4, 5, 0)),
                ([("Klaw", 3, LEFT)], (3, 6, 0)), ([("Mister Fantastic", 1, MIDDLE)], (3, 1, 3)),
                ([("Namor", 6, LEFT)], (12, 0, 0)), ([("The Living Tribunal", 9, LEFT)], (3, 3, 3)),
                ([("Iron Man", 0, LEFT), ("A", 4, LEFT), ("Onslaught", 9, LEFT)], (52, 0, 0))]:
            with self.subTest(cards[0][0]):
                self.assertEqual(self.theirs(*cards), expected)
        self.assertEqual(self.theirs(("Knull", 0, LEFT), destroyed_power=30), (30, 0, 0))

    def test_an_attuma_can_destroy_another(self):
        game = resolve(turn(([("Attuma", 7), ("Attuma", 10)], (), ())), (), Reply("nothing"), Chance())
        self.assertEqual([u.power for u in game.board[OPP][LEFT]], [10])

    def test_galactus_needs_to_win_alone(self):
        mine = ((("A", 3),), (("B", 20),), (("C", 20),))
        self.assertEqual(self.after(("Galactus", 6, LEFT), mine=mine).totals(), [(3, 6), (0, 0), (0, 0)])
        mine = ((("A", 9),), (("B", 20),), ())
        self.assertEqual(self.after(("Galactus", 6, LEFT), mine=mine).totals(), [(9, 6), (20, 0), (0, 0)])


if __name__ == "__main__":
    unittest.main()
