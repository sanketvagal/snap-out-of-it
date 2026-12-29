import random
import unittest
from itertools import product

from coach.cards import CARDS, DECK
from coach.engine import (LEFT, ME, MIDDLE, OPP, RIGHT, Chance, Game, Reply, Turn, Unit, capacity, cost, held,
                          leader, outcomes, play_out, resolve)
from coach.locations import ACTIVE, DONE, UNSUPPORTED
from coach.solver import legal_plays, rank

NOTHING = Reply("nothing")


def turn(hand=(), mine=((), (), ()), theirs=((), (), ()), places=("Ruins",) * 3, energy=20, **more):
    board = [[[Unit(*u) for u in loc] for loc in side] for side in (mine, theirs)]
    return Turn(board, list(hand), energy, tuple(places), **more)


def results(t, plays=(), reply=NOTHING):
    return [r for _, r in outcomes(lambda c: play_out(t, plays, reply, c))]


def mine(t, plays=(), reply=NOTHING):
    """Every possible set of my totals."""
    return {tuple(m for m, _ in r) for r in results(t, plays, reply)}


class Cards(unittest.TestCase):
    def after(self, t, name, loc=LEFT):
        """Cards in hand after `name` reveals, for every random outcome."""
        def run(chance):
            game = Game(t, chance)
            game.hands[ME].remove(held(t, name))
            unit = Unit(name, CARDS[name][1])
            game.board[ME][loc].append(unit)
            game.reveal(ME, loc, unit, 1)
            return tuple(name for name, *_ in game.hands[ME])
        return {r for _, r in outcomes(run)}

    def test_blade_discards_the_rightmost(self):
        self.assertEqual(self.after(turn(["Blade", "Hela", "Death"]), "Blade"), {("Hela",)})

    def test_sword_master_discards_highest_power(self):   # what happened on turn 2 of match 4
        t = turn(["Lady Sif", "Hela", "Sword Master", "Dracula", "The Infinaut"])
        self.assertEqual(self.after(t, "Sword Master"), {("Lady Sif", "Hela", "Dracula")})

    def test_lady_sif_discards_highest_cost_and_splits_ties(self):
        t = turn(["Lady Sif", "Hela", "The Infinaut", "Blade"])
        self.assertEqual(self.after(t, "Lady Sif"), {("The Infinaut", "Blade"), ("Hela", "Blade")})

    def test_gambit_destroys_an_enemy_only_if_he_discards(self):
        enemies = ((("A", 5),), (("B", 7),), ())
        found = results(turn(["Gambit", "Blade"], theirs=enemies), [("Gambit", RIGHT)])
        self.assertEqual({tuple(o for _, o in r) for r in found}, {(0, 7, 0), (5, 0, 0)})
        found = results(turn(["Gambit"], theirs=enemies), [("Gambit", RIGHT)])
        self.assertEqual({tuple(o for _, o in r) for r in found}, {(5, 7, 0)})

    def test_ghost_rider_returns_a_discard_here(self):   # turn 4 of match 4
        t = turn(["Ghost Rider"], mine=((), (), (("Hulk", 14),)), discarded=["The Infinaut"])
        self.assertEqual(mine(t, [("Ghost Rider", RIGHT)]), {(0, 0, 42)})

    def test_hela_revives_one_card_per_cost(self):
        t = turn(["Hela"], discarded=["Lady Sif", "Blade", "Black Cat"])
        self.assertEqual({sum(m) for m in mine(t, [("Hela", LEFT)])}, {6 + 6 + 3, 6 + 6 + 4})

    def test_dracula_eats_after_black_cat_leaves(self):
        t = turn(["Dracula", "Black Cat", "Lady Sif"])
        self.assertEqual(mine(t, [("Dracula", LEFT)]), {(8, 0, 0)})

    def test_cosmo_blocks_on_reveals_only_once_revealed(self):
        t = turn(["Cosmo", "Ghost Rider"], discarded=["The Infinaut"])
        self.assertEqual(mine(t, [("Cosmo", LEFT), ("Ghost Rider", LEFT)]), {(9, 0, 0)})
        self.assertEqual(mine(t, [("Ghost Rider", LEFT), ("Cosmo", LEFT)]), {(31, 0, 0)})

    def test_enemy_cosmo_only_blocks_if_they_reveal_first(self):
        reply = Reply("Cosmo", (("Cosmo", 3, LEFT),))
        for enemy, expected in ((0, 28), (50, 6)):        # 50 Power elsewhere puts them ahead
            t = turn(["Ghost Rider"], mine=((), (("me", 1),), ()), theirs=((), (("A", enemy),), ()),
                     discarded=["The Infinaut"])
            self.assertEqual({m[LEFT] for m in mine(t, [("Ghost Rider", LEFT)], reply)}, {expected})

    def test_red_skull_buffs_enemies_here(self):
        t = turn(["Red Skull"], theirs=((("A", 1), ("B", 1)), (), ()))
        self.assertEqual(results(t, [("Red Skull", LEFT)])[0][LEFT], (14, 6))

    def test_infinaut_needs_a_skipped_turn(self):
        self.assertIn((("The Infinaut", LEFT),), set(legal_plays(turn(["The Infinaut"]))))
        self.assertEqual(list(legal_plays(turn(["The Infinaut"], last_turn=(LEFT,)))), [()])

    def test_death_gets_cheaper(self):
        self.assertEqual(cost(turn(destroyed=3), "Death"), 5)


class AnyDeck(unittest.TestCase):
    """The same rules work for cards I play."""

    def test_wong_and_black_panther(self):
        t = turn(["Black Panther"], mine=((("Wong", 2),), (), ()))
        self.assertEqual(mine(t, [("Black Panther", LEFT)]), {(CARDS["Black Panther"][1] * 4 + 2, 0, 0)})

    def test_shang_chi_tries_every_target(self):
        t = turn(["Shang-Chi"], theirs=((("A", 10), ("B", 12), ("C", 9)), (), ()))
        self.assertEqual({r[LEFT][1] for r in results(t, [("Shang-Chi", LEFT)])}, {19, 21})

    def test_my_discards_feed_my_morbius(self):
        t = turn(["M.O.D.O.K.", "Swarm", "Blade"], mine=((("Morbius", 0),), (), ()))
        self.assertEqual({m[LEFT] for m in mine(t, [("M.O.D.O.K.", MIDDLE)])}, {4})

    def test_sera_and_crossbones(self):
        t = turn(["Hela", "Crossbones"], mine=((("Sera", 4),), (), ()), theirs=((), (("A", 1),), ()))
        self.assertEqual(cost(t, "Hela"), CARDS["Hela"][0] - 1)
        self.assertEqual({p[0][1] for p in legal_plays(t) if p and p[0][0] == "Crossbones"}, {LEFT})

    def test_mystique_copies_my_last_card(self):
        t = turn(["Mystique"], mine=((("Iron Man", 0), ("A", 5)), (), ()), last="Iron Man")
        self.assertEqual({m[LEFT] for m in mine(t, [("Mystique", LEFT)])}, {(5 + CARDS["Mystique"][1]) * 4})


class Locations(unittest.TestCase):
    def board(self, place, hand=(), plays=(), **more):
        return mine(turn(hand, places=(place, "Ruins", "Ruins"), **more), plays)

    def test_every_location_is_in_exactly_one_group(self):
        self.assertFalse(ACTIVE & DONE or (ACTIVE | DONE) & set(UNSUPPORTED))

    def test_unsupported_and_misspelled_locations_are_refused(self):
        for name in list(UNSUPPORTED) + ["Xander"]:
            with self.assertRaises(ValueError):
                turn(places=(name, "Ruins", "Ruins"))

    def test_playing_here(self):
        cat, sif, skull = [("Black Cat", LEFT)], [("Lady Sif", LEFT)], [("Red Skull", LEFT)]
        for place, card, expected in [
                ("Death's Domain", cat, {(0, 0, 0)}), ("Vormir", cat, {(0, 0, 0)}),
                ("Danger Room", cat, {(0, 0, 0), (4, 0, 0)}), ("Shuri's Lab", sif, {(12, 0, 0)}),
                ("Quantum Realm", skull, {(2, 0, 0)}), ("Luke's Bar", sif, {(0, 0, 0)}),
                ("Spider Island", cat, {(0, 4, 0), (0, 0, 4)}), ("Bar Sinister", cat, {(16, 0, 0)}),
                ("Aunt May's", cat, {(0, 7, 0), (0, 0, 7)}), ("Castle Zemo", cat, {(0, 0, 0)}),
                ("Sinister London", cat, {(4, 4, 0), (4, 0, 4)}), ("Proscenium", cat, {(6, 0, 0)})]:
            with self.subTest(place):
                self.assertEqual(self.board(place, [card[0][0]], card), expected)

    def test_one_time_effects_can_be_spent(self):
        self.assertEqual(self.board("Vormir", ["Blade"], [("Blade", LEFT)], used=frozenset({(ME, LEFT)})),
                         {(3, 0, 0)})

    def test_kamar_taj_and_knowhere(self):
        two = dict(discarded=["Death", "Red Skull"])
        play = [("Ghost Rider", LEFT)]
        self.assertEqual(self.board("Kamar-Taj", ["Ghost Rider"], play, **two), {(32, 0, 0)})
        self.assertEqual(self.board("Knowhere", ["Ghost Rider"], play, **two), {(6, 0, 0)})

    def test_tokyo_2099_stops_discards(self):
        self.assertEqual(self.board("Tokyo 2099", ["Dracula", "Death"], [("Dracula", LEFT)]), {(2, 0, 0)})

    def test_asteroid_m_pulls_middle_costs(self):
        self.assertEqual(self.board("Asteroid M", ["Lady Sif"], [("Lady Sif", RIGHT)]), {(6, 0, 0)})

    def test_power_and_end_of_turn(self):
        for place, expected in [("Xandar", 5), ("Nidavellir", 9), ("Necrosha", 2), ("Atlantis", 9),
                                ("Lake Hellas", 6), ("Throne Room", 8), ("Monster Metropolis", 7),
                                ("Throne of Doom", 9), ("Muir Island", 5), ("Jotunheim", 3), ("Madripoor", 6)]:
            with self.subTest(place):
                self.assertEqual(self.board(place, mine=((("Black Cat", 4),), (), ())), {(expected, 0, 0)})

    def test_bonuses_at_other_locations(self):
        for place, expected in [("Baxter Building", (4, 4, 4)), ("Crown City", (4, 4, 0)),
                                ("The Nexus", (4, 4, 4)), ("Mojoworld", (104, 0, 0))]:
            with self.subTest(place):
                self.assertEqual(self.board(place, mine=((("A", 4),), (), ())), {expected})

    def test_who_wins(self):
        score = [(5, 1), (3, 2), (0, 9)]
        self.assertEqual(leader(score, ("Ruins",) * 3), 1)
        self.assertEqual(leader(score, ("Bar With No Name", "Ruins", "Ruins")), -1)
        self.assertEqual(leader(score, ("Cancun", "Ruins", "Ruins")), -1)       # 1-1, they have more Power
        self.assertEqual(leader([(1, 1)] * 3, ("Ruins",) * 3), 0)

    def test_ties_go_to_the_safer_play(self):
        t = turn(["Blade", "Lady Sif"], mine=((("A", 9),), (("B", 1),), ()), energy=4)
        chance, plays = rank(t, [(1, NOTHING)])[0]
        self.assertEqual((chance, sorted(plays)), (1, [("Blade", MIDDLE), ("Lady Sif", MIDDLE)]))

    def test_where_cards_can_go(self):
        def spots(place, card, **more):
            return {p[0][1] for p in legal_plays(turn([card], places=(place, "Ruins", "Ruins"), **more)) if p}
        for place, card, more in [("Flooded", "Blade", {}), ("Hellfire Club", "Blade", {}), ("Morag", "Blade", {}),
                                  ("The Big House", "Hela", {}), ("Crimson Cosmos", "Lady Sif", {}),
                                  ("Pit of Exile", "Red Skull", {}), ("Brooklyn Bridge", "Blade", {"last_turn": (LEFT,)})]:
            with self.subTest(place):
                self.assertEqual(spots(place, card, **more), {MIDDLE, RIGHT})
        self.assertEqual(spots("Eternals' Ark", "Blade"), {LEFT})
        self.assertEqual(spots("The Vault", "Blade", number=7), {LEFT, MIDDLE, RIGHT})


D, HULK = CARDS["Deathlok"][1], CARDS["Hulk"][1]


class MoreCards(unittest.TestCase):
    """One test for each way a card can hook into the turn."""

    def totals(self, name, mine=((), (), ()), theirs=((), (), ()), loc=LEFT, hand=(), reply=NOTHING, **more):
        found = results(turn([name, *hand], mine, theirs, **more), [(name, loc)], reply)
        return {tuple((int(m), int(o)) for m, o in r) for r in found}

    def test_wolverine_comes_back_stronger(self):
        found = self.totals("Deathlok", mine=((("Wolverine", 3),), (), ()))
        self.assertEqual(found, {((D + 5, 0), (0, 0), (0, 0)), ((D, 0), (5, 0), (0, 0)), ((D, 0), (0, 0), (5, 0))})

    def test_destroyed_cards(self):
        self.assertEqual(self.totals("Deathlok", mine=((("Bucky Barnes", 2),), (), ())), {((D + 8, 0), (0, 0), (0, 0))})
        self.assertEqual(self.totals("Deathlok", mine=((("Nimrod", 6),), (), ())), {((D, 0), (6, 0), (6, 0))})
        self.assertEqual(self.totals("Deathlok", mine=((("Nova", 1),), (("A", 2),), ())), {((D + 1, 0), (3, 0), (0, 0))})
        found = self.totals("Deathlok", mine=((("Marrow", 3),), (), ()), theirs=((("A", 9),), (("B", 9),), ()))
        self.assertEqual({sum(o for _, o in r) for r in found}, {11})

    def test_deadpool_returns_with_double_power(self):
        game = resolve(turn(["Deathlok"], mine=((("Deadpool", 4),), (), ())), [("Deathlok", LEFT)], NOTHING, Chance())
        self.assertEqual(game.hands[ME], [("Deadpool", 1, 8)])

    def test_moving_cards(self):
        for name, power in {"Vulture": 7, "Human Torch": 6, "Kraven": 3}.items():
            found = self.totals("Heimdall", mine=((), ((name, 3),), ()), loc=RIGHT)
            self.assertEqual({r[LEFT][0] for r in found}, {power}, name)
        found = self.totals("Heimdall", mine=((("Kraven", 3),), (("A", 1), ("Multiple Man", 4)), ()), loc=RIGHT)
        self.assertEqual({(r[LEFT][0], r[MIDDLE][0]) for r in found}, {(3 + 4 + 1 + 4, 4)})

    def test_playing_a_card(self):
        self.assertEqual(self.totals("Hulk", mine=((("Angela", 3), ("Bishop", 2)), (), ())), {((HULK + 4 + 3, 0), (0, 0), (0, 0))})
        full = ((("Elsa Bloodstone", 5), ("A", 0), ("B", 0)), (), ())
        self.assertEqual(self.totals("Hulk", mine=full), {((HULK + 2 + 5, 0), (0, 0), (0, 0))})
        self.assertEqual(self.totals("Hazmat", mine=((), (("Werewolf By Night", 3),), ())),
                         {((CARDS["Hazmat"][1] + 4, 0), (0, 0), (0, 0))})
        self.assertEqual(self.totals("Hulk", mine=((("Silk", 5),), (), ())),
                         {((HULK, 0), (5, 0), (0, 0)), ((HULK, 0), (0, 0), (5, 0))})

    def test_forge_shuri_and_stick_wait_for_the_next_card(self):
        for name, power in {"Forge": HULK + 2, "Stick": HULK + CARDS["Stick"][1], "Shuri": HULK * 2}.items():
            card = [(name, CARDS[name][1])]
            found = results(turn(["Hulk"], mine=(card, (), ()), last=name), [("Hulk", LEFT)])
            self.assertEqual({r[LEFT][0] for r in found}, {power + CARDS[name][1]}, name)
            found = results(turn(["Hulk"], mine=(card, (), ())), [("Hulk", LEFT)])     # not the last card
            self.assertEqual({r[LEFT][0] for r in found}, {HULK + CARDS[name][1]}, name)

    def test_unspent_energy(self):
        self.assertEqual(self.totals("Wasp", mine=((("Sunspot", 0),), (), ()), energy=4), {((5, 0), (0, 0), (0, 0))})
        red = resolve(turn(mine=((("Red Hulk", 10),), (), ())), (), Reply("nothing", unspent=1), Chance())
        self.assertEqual(red.totals()[LEFT][ME], 13)

    def test_ongoing_cards(self):
        def shown(*names, **more):
            return mine(turn(mine=([(n, 5) for n in names], (("A", 9),), ()), **more))
        self.assertEqual(shown("Cerebro"), {(5, 12, 0)})
        self.assertEqual(shown("Typhoid Mary", "A", "B"), {(11, 9, 0)})
        self.assertEqual(shown("Omega Red"), {(5, 12, 3)})
        self.assertEqual(shown("Gorr the God Butcher", "Hazmat", "Medusa"), {(19, 9, 0)})
        self.assertEqual(shown("Darkhawk"), {(11, 9, 0)})

    def test_starbrand_helps_the_other_side(self):
        self.assertEqual(results(turn(mine=((("Starbrand", 10),), (), ())))[0], [(10, 0), (0, 3), (0, 3)])

    def test_professor_x_lets_nothing_in(self):
        t = turn(["Hulk"], mine=((), (("Professor X", 2),), ()))
        self.assertEqual({p[0][1] for p in legal_plays(t) if p}, {LEFT, RIGHT})
        self.assertEqual(self.totals("Squirrel Girl", mine=((), (("Professor X", 2),), ())), {((2, 0), (2, 0), (1, 0))})

    def test_captain_marvel_wins_if_she_can(self):
        t = turn(mine=((("Captain Marvel", 6), ("A", 9)), (), ()), theirs=((("B", 1),), (("C", 2),), (("D", 9),)))
        self.assertEqual(results(t), [[(9, 1), (6, 2), (0, 9)]])

    def test_costs(self):
        def price(name, *board, **more):
            return cost(turn([name], mine=(board, (), ()), **more), name)
        self.assertEqual(price("Sasquatch", last_turn=(0, 1)), 4)
        self.assertEqual(price("Mockingbird", ("Rock", 0), ("Hulk", 9)), 5)
        self.assertEqual(price("Stature", opp_discards=1), 1)
        self.assertEqual(price("Wilson Fisk", ("A", 1)), 3)
        self.assertEqual(cost(turn(["Hulk"], places=("Elysium",) * 3, theirs=((("Mobius M. Mobius", 2),), (), ())), "Hulk"), 6)

    def test_electro_allows_one_card(self):
        plays = list(legal_plays(turn(["Hulk", "Wasp"], mine=((("Electro", 5),), (), ()))))
        self.assertEqual(max(map(len, plays)), 1)

    def test_odin_and_misery_do_not_repeat_forever(self):
        self.totals("Odin", mine=((("Misery", 8), ("Hazmat", 2)), (), ()))

    def test_too_many_outcomes_become_a_sample(self):
        t = turn(["Corvus Glaive", "Hela", "Death", "Blade", "Hulk", "Wasp", "Dracula"], discarded=["Odin", "Venom"])
        found = outcomes(lambda c: play_out(t, [("Corvus Glaive", LEFT), ("Hela", LEFT)], NOTHING, c), 40)
        self.assertEqual(len(found), 40)
        self.assertAlmostEqual(sum(p for p, _ in found), 1)


class RandomBoards(unittest.TestCase):
    def test_nothing_breaks(self):
        rng = random.Random(4)
        places = sorted(ACTIVE)
        for i in range(400):
            trio = [places[i % len(places)]] + rng.sample(places, 2)
            deck = rng.sample(sorted(DECK), 12)
            t = turn(deck[:4], places=trio, energy=6, discarded=deck[4:7], destroyed=rng.randrange(4),
                     mine=[[(c, CARDS[c][1])] for c in deck[7:10]],
                     theirs=[[("X", rng.randrange(12), rng.randrange(1, 7)) for _ in range(rng.randrange(4))]
                             for _ in range(3)])
            if "The Space Throne" in trio:
                t.board = [[loc[:1] for loc in side] for side in t.board]
            reply = Reply("card", (("Y", 5, rng.randrange(3), 4),), 1)
            plays = rng.choice(list(legal_plays(t)))
            found = list(outcomes(lambda c: play_out(t, plays, reply, c)))
            self.assertAlmostEqual(sum(p for p, _ in found), 1)

    def test_locations_never_overfill(self):
        for place in sorted(ACTIVE):
            t = turn(["Ghost Rider", "Blade"], places=(place, "Bar Sinister", "Sinister London"), energy=5,
                     discarded=["Death", "Hela"], mine=((), (("A", 1, 1),), (("B", 1, 1),) * 3))
            for plays in legal_plays(t):
                games = [g for _, g in outcomes(lambda c: resolve(t, plays, NOTHING, c))]
                for game, side, loc in product(games, (ME, OPP), range(3)):
                    self.assertLessEqual(len(game.board[side][loc]), capacity(t, loc))


if __name__ == "__main__":
    unittest.main()
