- **An honest health check:** a new `/readyz` address answers 503 while Home
  Assistant is down or setup isn't finished, and lists every screen's status
  by id, for an uptime monitor. `/healthz` still answers 200 while the server
  runs, so Docker's health check keeps passing, and now also says `ready` and
  `problems`. It also lists browser screens, which were missing. See
  docs/MONITORING.md.
