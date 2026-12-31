# Photos from Google Photos

Homeframe cannot follow a Google Photos album the way it follows an Immich,
Synology Photos or Nextcloud one. This page says why, and what works instead.

## Why there is no Google Photos album

Since March 31, 2025, Google's Photos Library API only lets an app read the
photos and albums **that app uploaded itself**. It can no longer read your
library or your albums ([Google's announcement](https://developers.google.com/photos/support/updates)).

What Google offers instead does not fit a photo frame that keeps going on its
own:

- The **Picker API** asks a person to pick photos in Google's own page each
  time, and the addresses of what was picked stop working after an hour. A new
  photo in an album never reaches the screens until somebody picks again.
- The **Ambient API**, made for photo frames and TVs, is only open to
  companies accepted into Google's partner program, after Google reviews the
  app. A self-hosted project that every household runs on its own server
  cannot get that.

So Homeframe does not pretend: there is no Google Photos source that would
stop working, or work for an hour.

## What works

### Copy the photos out once, with Google Takeout

1. Go to [takeout.google.com](https://takeout.google.com), choose **Deselect
   all**, then only **Google Photos**. Under **All photo albums included**,
   pick the albums you want. Export, and download the archive Google emails
   you.
2. Unpack it on a computer. Each album is a folder of photos (and a `.json`
   file beside each one, which Homeframe doesn't need).
3. Put the photos on the screens, one of these ways:
   - **Upload** them: Design → Pictures, make an album, and drop the folder's
     photos on it. iPhone photos (HEIC) are fine ([iPhone photos](iphone-photos.md)).
   - **The built-in album's folder**: copy them into the server's picture
     folder (`/data/tv/bundled`, or `HOMEFRAME_TV_BUNDLED`), and the built-in
     album shows them.
   - **Immich**: its `immich-go` tool imports a Takeout archive with its dates
     and albums; then link the album in Homeframe ([Immich](immich.md)).

New photos in Google Photos don't follow on their own: repeat the export now
and then, or keep the family's new photos somewhere Homeframe can follow.

### Keep new photos somewhere Homeframe follows

- **An iCloud shared album** from an iPhone, with no account at all
  (Design → Pictures → An album from a link).
- **[Immich](immich.md)**, **[Synology Photos](synology-photos.md)** or a
  **[Nextcloud folder](nextcloud-photos.md)**, each of which can back up a
  phone's photos automatically with its own app.
- **[Send a photo from your phone](send-a-photo.md)** for the odd picture.
