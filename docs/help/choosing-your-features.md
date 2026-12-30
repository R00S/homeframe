# Choosing your features

Homeframe does a lot, but nothing beyond the core is switched on until you ask for it. The guided setup's **What do you have?** asks about a handful of things (cameras, Plex, Jellyfin or Emby, Music Assistant, calendars, photos, TVs, tablets, wall screens, recipes), with what Home Assistant already shows ticked, and turns on a starter set from your answers. It never turns anything off. Open **Features** in the admin to see every feature, whether it is on, and what it needs.

Homeframe works with Plex, Jellyfin and Emby: see [Plex and Seasons](plex.md) and [Jellyfin and Emby](jellyfin-emby.md).

## What do you want your home to do?

Once your first screen works, Home asks one question at a time: **What do you want your home to do?** There are seven answers: see who's at the door, give the kids their own screen, put the family calendar on the wall, show your photos, play music in any room, see the cameras, and make the TV part of the house. Each says what it needs before you start. **Set it up** turns on what's behind it, walks you through only what's still missing, with the form right there, and ends with something to try. **Features** has all seven too (the button at the top), and **See everything** is the whole list.

Home shows one suggestion at a time. **Not now** puts it away for a week, and **Stop suggesting** ends them in this browser. Features always has everything.

## Beta features

A **Beta** feature is built and tested but hasn't run in real homes for long. Features lists them only after you switch on **Show beta features**, which this browser remembers. A search always finds them, and one that's on always shows.

## The three tiers

- **Core** features are always on and need only Home Assistant: boards, rooms, alerts, photos, notes, night mode, the PIN and backups.
- **Recommended** features are suggested on Home, one at a time, because most households want them and most already have what they need: weather, calendar, the shopping list, the morning brief, rules, alarms, TVs, tablets and Raspberry Pi screens.
- **Optional** features need something extra in your homelab, such as a camera recorder, a music server or a photo library. Turn them on when you have, or want, that piece.

## What each badge means

Every feature lists what it needs, with a state for each:

- **Working**: found, set up and answering.
- **Set up, not working**: Homeframe has the details but the check fails, with the reason.
- **Found, not set up**: it is in Home Assistant or on your network, but Homeframe has not been connected to it.
- **Missing**: you do not have it yet. The help link says what it is and where to get it.

A feature is **ready** when everything it needs is working, **limited** when something that improves it is missing (the badge says what you lose), and **unavailable** when something it needs is missing.

## How to choose

Start from what you want, not from the list of systems. [Install paths](install-paths.md) walks through common goals, such as "music in every room" or "camera popups on my TV", with exactly what each needs.

A few rules of thumb:

- If you already run a system (Frigate, Music Assistant, Plex, Immich, Mealie), turn on its features: Homeframe connects to it in a minute.
- An **MQTT broker** is the piece the most features need: screens in Home Assistant, camera popups, face greetings, room presence sensors. If you run Home Assistant OS, the Mosquitto add-on is a two-minute install. See [MQTT](mqtt.md).
- Turning a feature off hides it everywhere. Its tiles and settings are kept, so turning it back on restores them.
