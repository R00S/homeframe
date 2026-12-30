- **The screens start with far fewer requests:** a wall's cold start makes
  about 36 requests instead of 130, and a reload about 9 instead of 58. The
  board's small reads (alerts, notes, forecast, calendar, brief and the rest)
  now go to the server together, a few requests where there were about 30. The
  pages built behind the board (Recipes, Music, Watch, Cameras) wait to fetch
  their pictures until somebody touches the screen, so an untouched wall no
  longer downloads about 2 MB of covers and posters, and the camera stills
  behind the Cameras page are kept fresh only while the screen is in use. A
  phone builds none of them until a page is opened, and nothing is built while
  the page is hidden. The first board drawn is the final one: the house's
  states and messages arrive with the screen's first answer from the server,
  and the theme's typeface is asked for with the page instead of a second
  later.
