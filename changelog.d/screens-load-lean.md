- **The screens start leaner:** a board's code comes in 11 files instead of
  52 on a cold start (54 in all where there were 231), and its styles in 11
  instead of 18, so a wall, tablet, phone or TV page makes about 50 fewer
  requests as it starts. The Now Playing
  card the board waits for now arrives with the page, so a board shows a little
  sooner. Camera pictures on tiles and the Cameras page are fetched at the size
  they are shown, about a third of the bytes, and none are fetched while the
  page is hidden. The weather's hours and days are read together, the phone's
  cameras share the wall's pictures instead of fetching each twice, and
  countdowns, trash day, air quality and energy are not asked for when the
  house has them switched off.
