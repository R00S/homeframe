# Live TV for TV apps

What a Homeframe TV app reads for its Live TV row and guide, and the command
that puts a channel on. Two sources feed it: the **antenna** (an HDHomeRun
tuner, [help](help/hdhomerun.md)) and the house's own channels (**Tunarr**,
[help](help/tunarr.md)). Either works on its own. The server reads each source
once for the whole house; a TV never talks to SiliconDust's guide or to
Tunarr's API, only to their streams (and, for Tunarr's channels, to this
server's copy of them: see "Sound conversion").

## GET /api/tv/live

With the TV's `X-Device-Token`. The top-level fields are Tunarr's alone, as
since #310, so an app from before the antenna keeps working. A new app reads
`groups`.

```json
{
  "configured": true,
  "channels": [ "Tunarr's channels, as before" ],
  "read_at": 1798164751.6,
  "error": "",
  "now": 1798164751624,
  "groups": [
    {
      "id": "antenna",
      "configured": true,
      "read_at": 1798164751.6,
      "guide_at": 1798164751.6,
      "error": "",
      "guide_error": "",
      "now": 1798164751624,
      "channels": [
        {
          "id": "antenna:7.1",
          "source": "antenna",
          "number": "7.1",
          "name": "KCCC",
          "affiliate": "CBS",
          "hd": true,
          "video": "MPEG2",
          "audio": "AC3",
          "stream": "http://<tuner>:5004/auto/v7.1",
          "now":  {"kind": "content", "title": "Evening News", "subtitle": "", "start": 1798164000000, "stop": 1798167600000},
          "next": {"kind": "content", "title": "The Quiz Wall", "subtitle": "Winter Bulbs", "start": 1798167600000, "stop": 1798169400000, "season": 44, "episode": 74}
        }
      ]
    },
    {
      "id": "tunarr",
      "configured": true,
      "read_at": 1798164751.6,
      "error": "",
      "now": 1798164751624,
      "channels": [
        {"id": "<tunarr id>", "source": "tunarr", "number": 1, "name": "Harbor Lights", "group": "",
         "stream": "http://<server>:8520/api/tv/live/sound/<id>.m3u8?t=<device token>",
         "now": {}, "next": {}}
      ]
    }
  ]
}
```

- **Order**: `groups` is in the order to show them, the antenna first. A source
  that is not connected has no group. No groups: no Live TV row.
- **Ids** are unique across both groups. An antenna channel's is
  `antenna:<number>`; a Tunarr channel's is Tunarr's own.
- **`number`** is a string for the antenna (`"7.1"`, sorted as numbers: 7.1,
  7.2, 13.1) and a number for Tunarr.
- **`now` / `next`** may be `null`: always for an antenna channel when its
  `guide_error` is set or the guide is turned off. Show the name and
  `affiliate` then, not "Nothing on". Times are epoch milliseconds; work out
  progress on the TV's clock against the group's `now`.
- **`stream`** for the antenna is the tuner's own address: an MPEG-2 or H.264
  transport stream over plain HTTP (`video/mpeg`). Play it directly with
  Media3/ExoPlayer's progressive source (`DefaultExtractorsFactory` reads
  MPEG-TS); the server never relays it. Each playing TV takes one of the
  tuner's tuners until it stops: release the player when leaving the
  channel, and expect a 503 from the tuner when every tuner is busy.
- **`stream`** for Tunarr is an HLS playlist: this server's (below) while sound
  conversion is on, the default, else Tunarr's own
  (`http://<tunarr>/stream/channels/<id>.m3u8`). Play either with Media3's HLS
  source; the app never needs to tell them apart. The top-level `channels` and
  `GET /api/tv/live/guide` carry the same address.
- **`video` / `audio`**: `MPEG2`/`H264` with `AC3` plays on most Android TVs
  with hardware MPEG-2 decoding. `HEVC` with `AC4` (ATSC 3.0) does not on
  most: an app may dim or skip those. Encrypted (DRM) channels are never
  listed.
- **Read again**: about once a minute is plenty. The antenna's channels and
  guide change on the server about every 15 minutes.

## Sound conversion

Tunarr's direct mode passes each movie's own sound on: TrueHD, DTS, DTS-HD or
E-AC-3, changing from program to program on one channel. Media3 can't read
TrueHD out of an MPEG-TS stream at all, and most TVs have no DTS decoder. So
with **Convert channel sound so every TV can play it** on (Settings →
Settings → Connections → Tunarr; on unless turned off, and only where the server has
ffmpeg), a Tunarr channel's `stream` is this server's:

- `GET /api/tv/live/sound/<id>.m3u8?t=<device token>`: Tunarr's playlist with
  every segment pointing back here, `#EXT-X-DISCONTINUITY` and the rest as
  Tunarr wrote them. The token is in the address because a player sends no
  headers; the app takes the address as it is.
- `GET /api/tv/live/sound/<id>/segment.ts?src=<Tunarr's path>&t=<token>`: one
  program (a direct-mode segment is a whole program), read from Tunarr by one
  ffmpeg for this TV: picture copied, sound AC-3 at 640 kb/s (5.1 stays 5.1,
  7.1 folds down to 5.1, stereo and mono stay as they are), `video/mp2t` with
  no length. `src` is only ever a path on Tunarr's own address.

Every program comes out AC-3, whatever it went in as, so the player sees one
steady sound codec. The ffmpeg ends as soon as the TV closes the connection.
At most 4 run at once; past that, and whenever conversion is off, both
addresses answer `307` to Tunarr's own playlist or segment (sound as it is), so
a TV that read the channels before the setting changed still plays. A segment
that Tunarr can't start answers `502`.

The antenna's channels are never converted: their AC-3 plays everywhere, and
ATSC 3.0's AC-4 is not a codec ffmpeg can decode.

## The `play_live` command

A screen's On TV now tile (`POST /api/live-tv/watch`) sends the TV, over its
hub socket:

```json
{"type": "command", "id": "…", "action": "play_live",
 "data": {"channel": "antenna:7.1", "name": "KCCC", "source": "antenna",
          "number": "7.1", "stream": "http://<tuner>:5004/auto/v7.1"}}
```

`channel` and `name` are as since #310. `source`, `number` and `stream` are
new: with `stream`, the app can play the channel at once without finding it in
its last read. For a Tunarr channel `stream` is Tunarr's own address, never the
converted one (a command carries no device token); an app that wants converted
sound plays the channel's `stream` from its last `GET /api/tv/live`, as the
Homeframe TV app does. A command from the older `POST /api/tunarr/watch` has only
`channel` and `name`.

## For the guide grid

`GET /api/tv/live/guide?hours=8` (the TV's `X-Device-Token`): every channel's
programs from the start of this half hour for `hours`, up to what the server
has read (Tunarr's guide is read twelve hours ahead; SiliconDust's covers a few
hours, often more for the evening).

```json
{
  "configured": true,
  "start": 1798164000000,
  "end": 1798192800000,
  "now": 1798164751624,
  "channels": [
    {"id": "antenna:7.1", "source": "antenna", "number": "7.1", "name": "KCCC",
     "affiliate": "CBS", "logo": "https://img.hdhomerun.com/channels/US00000.png",
     "stream": "http://<tuner>:5004/auto/v7.1",
     "programs": [
       {"kind": "content", "title": "Evening News", "subtitle": "", "start": 1798164000000,
        "stop": 1798167600000, "summary": "…", "art": "https://img.hdhomerun.com/titles/C1.jpg",
        "genre": "News"}
     ]},
    {"id": "<tunarr id>", "source": "tunarr", "number": 1, "name": "Harbor Lights", "group": "TV",
     "stream": "…", "programs": [
       {"kind": "content", "type": "episode", "title": "The Lighthouse Keepers",
        "subtitle": "The Long Tide", "season": 2, "episode": 3, "start": 1798164000000,
        "stop": 1798165800000, "summary": "…", "art": "/plex/image/5922/art"}
     ]}
  ]
}
```

- **Order**: the antenna's stations first, then Tunarr's, as in `groups`.
- **`logo`**: the station's logo from SiliconDust's guide, or Tunarr's own icon
  for a channel that has one. Absent otherwise: draw a mark of your own.
- **`summary`**: up to about 320 characters, cut at a word.
- **`art`**: a full address (SiliconDust's) or a path on this server
  (`/plex/image/<key>/art`, Plex's backdrop for a program Tunarr took from
  Plex: the show's for an episode); send the device token with the latter.
- **`genre`**: the antenna guide's first category, when it has one.
- A program in `GET /api/tv/live`'s `now` and `next` carries the same fields.
