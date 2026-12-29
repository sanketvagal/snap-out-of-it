# Snap Out of It

A solver for the last turn of a Marvel Snap match. You give it the board and your hand. It
tries every legal play and ranks them by win chance.

I was playing with an AI chatbot as my coach. On turn 6 it told me to give up the middle, and I
lost that location 11-4 and the match with it. The same cards played in the middle would have
won it 14-11. That turn is saved in `coach/match4.py`. The solver finds the winning play when
M.O.D.O.K. is on its list of possible replies.

## Run it

You need Python 3.9 or newer. The solver has nothing to install.

```
python3 -m coach                       # solve the turn I lost
python3 -m unittest discover -s tests  # run the tests
```

To try another turn, copy `coach/match4.py` and change the board.

## How it works

`coach/engine.py` has the rules. It plays a turn from start to finish and follows every random
outcome, so if Gambit could hit five different cards, it plays out all five.

`coach/solver.py` lists the legal plays and runs each one against a list of things the opponent
might do.

`coach/locations.py` has all 195 released locations. 71 of them can still change the last turn,
and the engine has rules for those. Another 99 are over by turn 6. The other 25 raise an error,
mostly because they add random cards or depend on something the solver can't see.

## Guessing the opponent's deck

`predictor/` looks at the cards an opponent has shown and guesses the rest of their deck. It
needs numpy and three files from this [Kaggle dataset](https://www.kaggle.com/datasets/jeanmidev/marvel-snap-decks-and-cards)
by Jean-Michel D.: `cards.csv`, `decks_2025.csv` and `decks_2026.csv`. Put them in `data/kaggle/`.
They aren't in this repo because the dataset doesn't say what its license is.

```
pip install numpy
python3 -m predictor Wong Mystique Morbius
python3 -m predictor.evaluate
```

It assumes the opponent copied a known deck and swapped a few cards. Known decks that explain
the shown cards count for more, and so do recent ones.

I trained it on decks from before September 2026 and tested it on 2,530 decks from September
and October. A simple simulated player played each deck up to turn 5, which shows about 5 cards.
Then each method guessed the other 7.

| Method | Hidden cards guessed |
|---|---|
| Most popular cards | 6.9% |
| [SnapCompanion](https://github.com/dogo/SnapCompanion)'s scoring rule, on archetypes I made with k-means | 41.5% |
| Naive Bayes on card pairs | 45.2% |
| Matching known decks | 50.9% |

It depends a lot on the deck. When a known deck shares 11 of the 12 cards, it guesses 72.7% of
the hidden ones. When no known deck shares more than 7, it guesses 19.6%, and naive Bayes does
better with 22.7%.

People chose to publish these decks, so they aren't a fair sample of who you meet on the ladder.

## Using the guesses in the solver

```
python3 -m coach --predict
python3 -m coach.evaluate
```

`coach/opponent.py` deals 300 hands the opponent could have and works out what a simple player
would do with each one: spend the most Energy, usually in the spot that helps most. The solver
then looks for the play that beats the most of them.

I tested this on 900 simulated games against decks from September and October. The solver chose
turn 6, and the opponent's real hand decided who won.

| What the solver assumed | Won |
|---|---|
| The opponent does nothing | 76.6% |
| They have any recent deck | 86.5% |
| They have the deck the predictor guessed | 87.1% |
| It knows their exact play | 89.1% |

So planning for a reply helps a lot. Knowing which deck they have added 0.6 points, and with
900 games that could be luck (the 95% range is -0.3 to +1.5).

It also doesn't fix the turn I lost. With `--predict`, the solver ranks my losing play first and
gives it 100%. It counts the opponent's cards at their printed Power, so it has no idea what
Odin or a doubled M.O.D.O.K. can do.

## What's missing

The biggest gap is the opponent's card text. Until the solver knows more of it, the win chances
are too high.

It only knows the 12 cards in my Hela deck, and it only works on turn 6 or later. For the
opponent's cards, it knows what Cosmo, Red Skull and Morbius do, and a little about M.O.D.O.K.
Everything else is just a number on the board. It doesn't say when to Snap or retreat.

I also had to guess a few rules that the card text doesn't explain:

- Death still gets her discount in the discard pile.
- Hela brings cards back in order of cost, cheapest first.
- Gambit can target a card that can't be destroyed, and then nothing happens.
- Locations with an end of turn effect go before Black Cat discards herself.
- Warrior Falls needs at least two cards to do anything.
- "The next card you play here" counts separately for each player.

If you know one of these is wrong, please open an issue.

## Card data

I checked the cards and locations against [snap.fan](https://snap.fan) on December 28, 2026.
Balance patches will make some of the numbers wrong.

This is a fan project. It has no connection to Marvel, Second Dinner or Nuverse. It doesn't
touch the game or play for you.
