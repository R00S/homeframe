# Photos from Synology Photos

The photos you keep in Synology Photos on a Synology NAS, on the screens' photo
frame, the resting screens and the TVs, like any other album. iPhone photos
(HEIC) show too.

**Beta.** This was tested against answers recorded from Synology's API
references, not yet against a real NAS. If something does not work, tell us in
an issue on GitHub, with your DSM and Synology Photos versions.

## Do you need it?

Only if your family's photos are in Synology Photos. Photos in Immich work
through [Immich](immich.md); a folder in Nextcloud through
[Photos from Nextcloud](nextcloud-photos.md).

## What you need

- A Synology NAS with DSM 7 and the Synology Photos package.
- A DSM account that can see the photos: your own, or better, one made for
  Homeframe that can only read them. Homeframe signs in with a user name and
  password, so the account must **not** use 2-step verification. In DSM,
  Control Panel → User & Group → Create, then in Synology Photos share the
  albums with that account, or give it access to the Shared Space.
- Homeframe must reach the NAS on your home network: its address with the
  port, such as `http://nas.local:5000`, or `https://nas.local:5001` when the
  NAS has a certificate Homeframe trusts (one from Let's Encrypt, set up in
  DSM). The NAS's own self-signed certificate is not trusted; use the `http`
  address on your home network instead.

## In Homeframe

1. Settings → Connections → **Synology Photos**. Type the NAS's address, the
   account and its password, and press **Save**. Homeframe signs in and says
   how many albums it found.
2. Design → **Pictures** → **An album from a link**. In **From**, choose
   **Synology Photos** (it is only offered once the NAS is connected).
3. In **Album or space**, pick one of your albums, or **Every photo in the
   Personal Space**, or **Every photo in the Shared Space**. Name the album
   and press **Add album**.
4. Choose the album where the photos should show: a screen's Frame, a
   screensaver, a board's background, a TV.

## What it shows

- Photos and Live Photos (as a still picture), up to 500 per album, in the
  order Synology Photos lists them. Videos are left out.
- Homeframe looks at the album again every half hour. A new photo shows up
  then; a photo you edit in Synology Photos is fetched again.
- Each photo is downloaded once at full size, made screen-sized, turned the
  right way up and kept on your Homeframe server. When the original cannot be
  read (a RAW file), Synology's own preview is used. If the NAS is off, the
  photos already kept go on showing, and the album says why on the Pictures
  page and on Integrations.

## Privacy

The password is kept encrypted on your Homeframe server and is only ever sent
to your NAS, inside the sign-in request (never in an address). It is never
shown again: the form says one is stored. Nothing in Synology Photos is
changed. A photo's GPS position and other details stay behind; only the date
it was taken goes with the screen-sized copy. **Forget** removes the password,
and the albums stop reading anything new.

## Common problems

- **"Synology refused the account name or password"**: check both. The user
  name is the DSM account's, not its email address.
- **"That Synology account asks for a 2-step verification code"**: Homeframe
  cannot type a code. Use an account without 2-step verification.
- **"Synology blocked this server's address"**: DSM blocks an address after
  too many failed sign-ins. In DSM, Control Panel → Security → Protection →
  Allow/Block List, remove Homeframe's address, then save again with the right
  password.
- **"Could not reach Synology"**: the address or the port is wrong, or the NAS
  is off. Try the address in a browser on the same network.
- **An album is empty**: the account cannot see it. Share it with the account
  in Synology Photos.
