# Jellyfin and Emby

[Jellyfin](https://jellyfin.org/) and [Emby](https://emby.media/) serve your own films and shows, like Plex. Homeframe reads either one for rows on the TVs, the TV's search, Watch on TV, and the seasonal rows.

## What it adds

- **Rows on the TVs**: New, Continue watching, Next up and Favorites, and Coming soon when Jellyseerr or Overseerr is connected. OK on a poster opens the title in the Jellyfin or Emby app on the TV.
- **Search**: the TV's search finds your films and shows in Jellyfin or Emby too.
- **Mark watched**: hold OK (or press Menu) on a poster to mark it watched or unwatched.
- **Watch on TV**: pick a film on a tablet; the room's TV opens it in the Jellyfin or Emby app.
- **Seasons**: "For Halloween" and "Christmas films" rows, read from Jellyfin or Emby when Plex is not set up. A collection or tag with the season's name counts, the same as a Plex collection or label.
- With Home Assistant's [Jellyfin](https://www.home-assistant.io/integrations/jellyfin/) or [Emby](https://www.home-assistant.io/integrations/emby/) integration: the media center tile browses your library.

All of it is off until you set it up, and each TV's rows are off until you turn them on for that TV.

## Do you need it?

Only if your films and shows are in Jellyfin or Emby. With Plex as well, Homeframe keeps Plex's rows and its seasons, and adds the Jellyfin or Emby rows beside them.

## What to install, and where

1. Your server's address, for example `http://jellyfin.local:8096`. Jellyfin 10.9 or later, or Emby 4.7 or later.
2. An API key:
   - **Jellyfin**: Dashboard → API Keys → New API key.
   - **Emby**: Settings → Advanced → API Keys → New API Key.
3. In Homeframe: Settings → Connections → Jellyfin (or Emby). Paste the address and the key. Optionally, name the user whose Continue watching, Next up and Favorites the TVs show; left empty, it is the server's first administrator.
4. For each TV: Screens → the TV → Home screen → Extras → **Jellyfin and Emby rows**.
5. On each TV, install the Jellyfin or Emby app from the Play Store and sign in to your server once.

## How Homeframe finds it

Homeframe asks the server for its name and finds the user when you save, and saves only then. It reads the rows every 10 minutes, and again right after you mark something watched. The API key is kept encrypted on your Homeframe server: it never reaches a TV or this admin again. Posters come through Homeframe, so a TV never talks to your media server for them.

## Opening a title on the TV

- **Jellyfin**: Homeframe opens the title's page in the Jellyfin app (the same way the app's own home-screen rows open it). Press OK there to play.
- **Emby**: Homeframe opens the title in the Emby app with Emby's `embyatv://` link, which opens its page. Press OK there to play. If the link does not open the title, the Emby app opens on its home screen.
- Without the app on the TV, the TV says to install it.

Neither app has a documented way to start playing from another app, so Homeframe opens the page, one press from playing.

## Common problems

- **"Jellyfin refused the API key"**: make a new key on the server and paste it again.
- **"Jellyfin has no user by that name"**: type the user name as you sign in to the server, or leave it empty.
- **The rows are empty**: turn on Jellyfin and Emby rows for that TV under Screens → the TV → Home screen → Extras.
- **A title opens the app but not the title**: sign in to the server in the app on the TV first.
