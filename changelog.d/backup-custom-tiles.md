- **The backup file keeps your custom tiles (#394):** "Everything as one file"
  now carries each installed custom tile's code, so a board with one comes back
  whole on a new server. A tile is installed again only if its code still
  matches the fingerprint its boards approved, and a gallery tile counts as
  reviewed only if its signature still checks out. If a board's tile still
  isn't installed after a restore, the result names the tile and its board.
