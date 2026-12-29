import unittest

from coach.engine import MIDDLE, outcomes, play_out
from coach.match4 import ACTUAL_REPLY, ACTUAL_RESULT, BELIEFS, PLAYED, TURN
from coach.solver import rank, win_chance

ALL_MIDDLE = (("Lady Sif", MIDDLE), ("Black Cat", MIDDLE), ("Blade", MIDDLE))


def results(turn, plays, reply):
    return list(outcomes(lambda c: play_out(turn, plays, reply, c)))


class Match4(unittest.TestCase):
    def test_reproduces_the_real_final_board(self):
        self.assertEqual(results(TURN, PLAYED, ACTUAL_REPLY), [(1.0, ACTUAL_RESULT)])

    def test_middle_would_have_won_the_real_game(self):
        self.assertEqual(win_chance(TURN, PLAYED, ACTUAL_REPLY), 0)
        self.assertEqual(win_chance(TURN, ALL_MIDDLE, ACTUAL_REPLY), 1)
        (_, board), = results(TURN, ALL_MIDDLE, ACTUAL_REPLY)
        self.assertEqual(board[MIDDLE], (14, 11))

    def test_best_play_beats_the_one_we_made(self):
        played = sum(p * win_chance(TURN, PLAYED, r) for p, r in BELIEFS)
        self.assertGreater(rank(TURN, BELIEFS)[0][0], played)


if __name__ == "__main__":
    unittest.main()
