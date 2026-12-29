# Twitch Live now

A **Live now** row on the TV home screen with the Twitch channels you follow that are streaming right now: each with the channel's name, the game, the stream's title and picture, and how many are watching. Pick one and it opens in the Twitch app on the TV.

## What it adds

- **A Live now row on the TVs**, under the Live TV row. It only shows while someone you follow is live, and it is gone when nobody is.
- **Open in Twitch**: OK on a channel opens the Twitch app on the TV.

The row is off until you turn it on for each TV.

## Do you need it?

Only if someone in the house watches Twitch on the TV. It needs Home Assistant: the channels come from Home Assistant's Twitch integration, not from Homeframe signing in to Twitch itself.

## What to install, and where

1. In Home Assistant: Settings → Devices & services → Add integration → **Twitch**, and sign in with the Twitch account whose followed channels you want. See [Home Assistant's Twitch page](https://www.home-assistant.io/integrations/twitch/). It makes one sensor per channel, `streaming` or `offline`.
2. In Homeframe, for each TV: Screens → the TV → Home screen → Extras → **Twitch: Live now**.
3. On the TV, install the Twitch app from the Play Store and sign in once.

## How Homeframe finds it

Homeframe looks for the Twitch integration's sensors in Home Assistant and reads them when a TV asks, about every two minutes. Home Assistant itself asks Twitch every five minutes, so a channel can take a few minutes to show up or go away. The pictures come through your Homeframe server, so a TV never needs Home Assistant's address or token.

The row sits in the Live TV row's place in the row order (Screens → the TV → Home screen → Extras → Order of the home screen's rows), just under it.

## Opening a channel on the TV

Home Assistant's sensor knows the channel's display name, not its login. Homeframe opens the channel in the Twitch app with Twitch's `twitch://stream/<name>` link, using the display name in lower case. Twitch's display names are the login with different capitals, except names in other scripts (Japanese, Korean, Arabic and so on): those open the Twitch app on its home screen instead. If the Twitch app on your TV doesn't open the channel from the link, it opens on its home screen.

Without the Twitch app on the TV, the TV says to install it.

## Kids and guests

- In guest mode (when the TV hides personal things), the row is hidden, like the Plex and Live TV rows.
- On a kid's TV with TV time, opening Twitch follows the kid's app rules: when the Twitch app is locked, the TV says so instead of opening it.

## Common problems

- **No row**: nobody you follow is live, or the row is off for that TV. Check the Twitch sensors in Home Assistant: one should say `streaming`.
- **A channel opens the Twitch app but not the channel**: the channel's display name is not its login (renamed in Home Assistant, or in another script), or the TV's Twitch app does not take the link. Find the channel in the app.
- **Old pictures**: Twitch updates a stream's picture every few minutes; the TV shows the newest one Home Assistant has.
