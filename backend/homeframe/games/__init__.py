"""Games on the TV with phones as controllers (#355, feature `party_games`).

A shared screen (a wall, a tablet, or Homeframe for TV's game screen) shows
the game and a QR code; phones join from their browser, with no app and no
account, and become the controllers. Off until a person turns it on.

The pieces:

- `contract.py`: what a game is. A small module: a manifest, server-side
  rules (setup, start, a move, the clock, the scores) and two views made of
  plain data, one for the shared screen and one for each phone. The screens
  draw them with their own words (frontend/src/pages/games/), so a game says
  nothing in English on the server. This is the shape a submitted game will
  take later; for now the built-in games are the only ones.
- The games: `quiz.py` (Kids' quiz: spelling and math at a level),
  `trivia.py` (Household trivia: from the house's own data, the bundled
  general-knowledge set, or both), `sketch.py`
  (Draw it, guess it: one phone draws, the others guess; words in
  `sketch_words.py`) and `photos.py` (Photo flashback: the year and the
  place of the screen's own photos).
- `sessions.py`: the live games, in memory: who hosts, who joined, the
  tokens, the sockets, the clock. A server restart ends every game.
- `payouts.py`: the Kids' quiz's points and TV minutes, through the chores
  ledger and the screen-time ledger, as a grown-up set them up.
- `store.py` / `model.py`: the household's game settings (what a quiz pays,
  each child's level).

Who can do what (docs/help/party-games.md, "Privacy and safety"):

- A shared screen hosts with its own identity (a wall's device token, a
  signed-in person, or a TV's one-use ticket from its socket), exchanged for
  a screen token that only drives games on that screen.
- A phone joins with the session's join secret (in the QR code) or its short
  code (rate limited). It gets a player token that only plays that one game:
  no cookie, no house data, no admin. A phone that sleeps comes back with the
  same token. Everything ends with the game.
- A signed-in Homeframe phone joins as its person (name, face, kid or not);
  any other phone is a guest with a typed name. A game that reads the
  house's data (Household trivia) takes no guests.
"""

FEATURE = "party_games"
