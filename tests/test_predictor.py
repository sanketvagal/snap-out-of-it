import unittest

try:
    import numpy as np
except ImportError:
    raise unittest.SkipTest("the predictor needs numpy")

import random

from predictor.evaluate import measure, shown_by
from predictor.models import Archetypes, DeckMatch, Pairs, Popularity, next_month, one_hot, training
from predictor.neural import Both, Network, Neural

CARDS = [f"c{i:02}" for i in range(40)]
INDEX = {c: i for i, c in enumerate(CARDS)}
RED, BLUE = frozenset(CARDS[:12]), frozenset(CARDS[12:24])
ROWS = [("2026-01", RED, 3), ("2026-01", BLUE, 1), ("2026-01", frozenset(CARDS[24:36]), 1)]


class Predictor(unittest.TestCase):
    def setUp(self):
        self.decks, self.weights = training(ROWS, INDEX, "2026-02", 2)

    def test_chances_cover_a_whole_deck(self):
        shown = one_hot([[], ["c12"], ["c12", "c30"], CARDS[:7]], INDEX)
        for model in (Popularity, Pairs, DeckMatch):
            chance = model(self.decks, self.weights).predict(shown)
            np.testing.assert_allclose(chance.sum(1), 12, atol=0.05)
            self.assertTrue((chance[shown > 0] == 1).all())
        chance = Archetypes(self.decks, self.weights, k=3).predict(shown)
        np.testing.assert_allclose(chance.sum(1), 12, atol=0.05)

    def test_shown_cards_point_to_their_deck(self):
        shown = one_hot([["c12", "c13"]], INDEX)
        chance = DeckMatch(self.decks, self.weights).predict(shown)
        hits, _ = measure(chance, one_hot([BLUE], INDEX), shown)
        self.assertEqual(hits[0], 1)

    def test_network_learns_which_cards_go_together(self):
        network = Neural(self.decks, self.weights, width=32, steps=400, swap=0)
        shown = one_hot([["c12", "c13"], ["c00", "c05", "c07"]], INDEX)
        for model in (network, Both(self.decks, self.weights, network)):
            chance = model.predict(shown)
            np.testing.assert_allclose(chance.sum(1), 12, atol=0.05)
            hits, _ = measure(chance, one_hot([BLUE, RED], INDEX), shown)
            self.assertEqual(hits.tolist(), [1, 1])

    def test_network_gradients(self):
        rng = np.random.default_rng(0)
        net = Network(30, 8, np.full(30, 0.4), rng)
        net.weights = [w.astype(np.float64) + rng.normal(0, 0.1, w.shape) for w in net.weights]
        truth = np.zeros((5, 30))
        for row in truth:
            row[rng.choice(30, 12, replace=False)] = 1
        shown = truth * (rng.random(truth.shape) < 0.4)
        _, slopes = net.gradients(shown, truth)
        for w, slope in zip(net.weights, slopes):
            for _ in range(20):
                i, step = tuple(rng.integers(0, n) for n in w.shape), 1e-5
                w[i] += step
                up = net.gradients(shown, truth)[0]
                w[i] -= 2 * step
                down = net.gradients(shown, truth)[0]
                w[i] += step
                self.assertAlmostEqual(slope[i], (up - down) / (2 * step), places=6)

    def test_training_ignores_later_decks_and_fades_old_ones(self):
        rows = [("2026-01", RED, 1), ("2026-03", RED, 1), ("2026-05", BLUE, 1)]
        decks, weights = training(rows, INDEX, "2026-05", 2)
        self.assertEqual(len(decks), 2)
        np.testing.assert_allclose(weights, [0.25, 0.5])

    def test_next_month(self):
        self.assertEqual([next_month(m) for m in ("2026-09", "2026-11", "2026-12")], ["2026-10", "2026-12", "2027-01"])

    def test_simulated_player_spends_only_their_energy(self):
        cost = {c: 1 + i % 6 for i, c in enumerate(CARDS)}
        for seed in range(50):
            shown = shown_by(RED, cost, 5, random.Random(seed))
            self.assertLessEqual(set(shown), RED)
            self.assertEqual(len(shown), len(set(shown)))
            self.assertLessEqual(sum(cost[c] for c in shown), 1 + 2 + 3 + 4 + 5)


if __name__ == "__main__":
    unittest.main()
