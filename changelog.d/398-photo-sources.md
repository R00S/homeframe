- **iPhone photos (HEIC) on every screen (#398):** a HEIC or HEIF photo from
  an upload, the built-in album's folder, a Nextcloud folder or a picture link
  is decoded on the server and served as an upright WebP at the screen's size,
  made once and kept, with its date and without its GPS position. Photos read
  from elsewhere are now turned by their EXIF orientation too.
- **Photos from Synology Photos (#398, beta, opt-in):** connect a NAS under
  Settings → Connections → Synology Photos, then add an album, or every photo
  in the Personal or Shared Space, under Design → Pictures → An album from a
  link. Tested against recorded answers, not yet against a real NAS.
- **Google Photos (#398):** Google no longer lets an app read your library, so
  there is no Google Photos album; the new help page says what works instead
  (Google Takeout into an album or the picture folder).
