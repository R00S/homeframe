- **The admin asks the server for less:** Settings, System, Chores and Home
  now get their reads in one request instead of 7 to 20 each, settings you
  just saw are reused for a minute (and refreshed after any change, here or in
  another tab), and the house status and Home's alerts come over the admin's
  live connection instead of being asked for again. Moving around 14 pages
  now makes about 45 requests instead of 88, and a first visit 10 instead of
  19. The Features list answers in 30 ms instead of 300 ms. Pages most visits
  never open (a settings tab for one job, Add a screen, the setup guide, the
  design gallery's own pages) and the QR code drawer load when you go there,
  so the first load is 554 KB instead of 646 KB. Flipping a feature's switch
  moves it right away.
