- **The admin loads and moves like a normal page:** a page no longer opens
  blank for half a second while its words load. Each language's admin words
  are one file now, loaded with the admin, so a first visit makes about 25
  requests instead of 186 and is done in about 1.2 seconds instead of 4.5 on a
  remote link. A page whose code isn't loaded yet keeps the last page on screen
  until it is ready (no blank, no placeholder rows), and its code is fetched
  when you point at or focus its link instead of all at start. Device pickers
  read only the names of the devices they show until you open one, instead of
  the whole device list on every page. Lists the admin just read (rooms,
  people, screens, boards and more) are reused for a minute and refreshed after
  any change, and Rooms, Groups and People show what they showed last at once.
  Word-only files no longer ship an empty source map, which Firefox reported as
  an error for every one.
