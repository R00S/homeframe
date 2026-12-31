# iPhone photos (HEIC)

An iPhone saves its photos as HEIC (also called HEIF). Most screens cannot draw
that kind of picture themselves: Chromium on a Raspberry Pi, the TVs, an older
tablet. So Homeframe turns each one into an ordinary picture on your Homeframe
server, at the size the screen asks for, and keeps it. You don't need to change
anything on the iPhone.

## Where it works

Everywhere a photo comes from:

- **Uploads** in Design → Pictures, and photos sent from a phone.
- **The built-in album's folder** on the server (`/data/tv/bundled`, or
  `HOMEFRAME_TV_BUNDLED`): `.heic` and `.heif` files there show like the others.
- **Albums read from elsewhere**: a Nextcloud folder, a Synology Photos album,
  picture links.
- **Immich** already makes screen-sized copies of every photo itself, so its
  photos show as before.

## What is kept

- **The right way up.** A photo taken with the phone upright shows upright.
- **The date it was taken**, for a photo from the built-in album's folder or
  an album read from elsewhere: the newest photos and a drawing's month go by
  it. An upload goes by the day it was added, as before.
- **Nothing else.** The photo's location (GPS), the phone's make and the rest
  of its details are left behind.

The first time a screen asks for a HEIC photo, the server takes a moment to
convert it. After that, every screen gets the kept copy at once.

## Common problems

- **A HEIC photo does not show at all**: the server cannot read it. That
  happens with a HEIC from a source build without the `pi-heif` package
  (installed with Homeframe, in every image), or a damaged file. Open it on a
  computer to check it.
- **A Live Photo shows as a still picture**: that is by design. Its video part
  is not shown.
