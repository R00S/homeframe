---
keywords: [monitoring, monitor, uptime, uptime kuma, healthcheck, healthz, readyz, readiness, liveness, alert]
---

# Monitoring Homeframe

Homeframe has two addresses a monitor can check without signing in. Neither
one shows a hostname, an address, a token or a person's name.

| Address | Answers | Use it for |
| --- | --- | --- |
| `/healthz` | **200** whenever the server is running | Docker's own health check, a restart policy, "is the process up" |
| `/readyz` | **200** when Homeframe can do its job, **503** when it can't | An uptime monitor, an alert when Home Assistant or a screen goes away |

## `/healthz`: is it running

`/healthz` answers 200 as long as the server can serve pages, even while Home
Assistant is down. That's on purpose: the screens still show their last
boards while Home Assistant is away, so restarting the container wouldn't
help. The container's health check (`docker compose ps` says "healthy") uses
this address.

`"status": "ok"` here only means the server is running. To find out whether
it's ready, read `ready` and `problems` in the same answer, or check `/readyz`.

```json
{
  "status": "ok",
  "version": "…",
  "build": "…",
  "setup_complete": true,
  "ha": {"configured": true, "connected": false},
  "ready": false,
  "problems": ["ha_disconnected"],
  "tvs": {"living-room": 12},
  "panels": {"kitchen": 8, "hall-browser": 21},
  "degraded": ["immich"]
}
```

`tvs` and `panels` give the seconds since each TV and screen last checked in.
A screen with no agent (a browser, or a tablet's own browser) counts from its
page's last check-in.

## `/readyz`: is it working

`/readyz` answers **503** while any of these is true, and **200** otherwise:

| Problem | Meaning |
| --- | --- |
| `setup_incomplete` | Nobody has finished the first-run setup in the admin. |
| `ha_not_configured` | Home Assistant isn't set up yet, and the house didn't answer No to it ([Without Home Assistant](STANDALONE.md)). |
| `ha_disconnected` | Home Assistant is set up but not answering. |

It also lists every screen in the house (wall screens, tablets, phones,
browsers, TVs, e-ink displays and small touchscreens), each with the same
verdict as **Device health** in the admin: `working`, `asleep`, `offline`,
`attention` or `setup`. Screens appear by id and kind, never by name.

```json
{
  "status": "not_ready",
  "ready": false,
  "problems": ["ha_disconnected"],
  "version": "…",
  "ha": {"configured": true, "connected": false, "standalone": false},
  "degraded": [],
  "screens": {
    "counts": {"total": 3, "working": 2, "attention": 1, "setup": 0},
    "items": [
      {"id": "kitchen", "source": "panel", "kind": "wall", "state": "working", "seen": "2026-12-30T17:02:11+00:00"},
      {"id": "hall-browser", "source": "panel", "kind": "browser", "state": "working", "seen": "2026-12-30T17:02:20+00:00"},
      {"id": "living-room", "source": "tv", "kind": "tv", "state": "offline", "seen": "2026-12-30T09:40:00+00:00"}
    ]
  }
}
```

`counts.attention` counts the screens that are offline or need attention. A
screen being set up is counted apart in `setup`, not as a fault. A screen
that is offline doesn't make `/readyz` answer 503: alert on `counts.attention`
if you want to hear about one.

`degraded` names the optional services that are set up but failing now
(`immich`, `frigate`). Why they fail is on **Settings → Connections → Integrations**
([Integrations and their health](INTEGRATIONS.md)).

## Examples

**Uptime Kuma:** add an **HTTP(s)** monitor for `http://<server>:8080/readyz`.
It alerts on the 503. For screens, add an **HTTP(s) - Json Query** monitor on
the same address with the query `screens.counts.attention` and the expected
value `0`.

**curl in a script:**

```bash
curl -fsS http://<server>:8080/readyz > /dev/null || echo "Homeframe isn't ready"
curl -s http://<server>:8080/readyz | jq '.problems, .screens.counts'
```

Keep Docker's health check on `/healthz`. If it pointed at `/readyz`, Docker
would mark the container unhealthy, and some setups would restart it, every
time Home Assistant restarts.
