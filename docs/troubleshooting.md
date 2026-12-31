# Troubleshooting

The common problems from every help article, in one place, grouped as in the
menu. Each heading opens the full article.

Start with these three: they explain most problems.

- **Settings → Connections** in the admin shows whether Home Assistant and each
  optional service answer. A red connection explains most empty boards and
  missing cameras.
- **Screens** shows each screen's health. A screen's page has its history
  and what it last reported.
- **Features** lists what each feature needs and what is missing in your home.

If you are still stuck, open an issue on GitHub with what you expected, what
happened, and the version from the admin's footer.

## The server won't start

Read its log first. The reason is in the last lines.

- **Docker:** `docker compose ps` says whether the server is running,
  restarting or unhealthy, and `docker compose logs --tail 50 server` shows
  why.
- **The Home Assistant app:** the app's **Log** tab in Home Assistant.

A server that started says so early in the log with an `open_admin` line:
the address to open in a browser, for example
`http://192.0.2.20:8080/admin`. No such line means it stopped before that.
What the last lines say:

- **`port_in_use`**: another program already has the port. The line names the
  port and the setting that changes it. Stop that program, or set
  `HOMEFRAME_PORT` (or `HOMEFRAME_TV_PORT`) in `.env` beside `compose.yml` to a
  free port and run `docker compose up -d` again. (The Home Assistant app
  moves to a free port by itself and says which on the admin's home page.)
- **Permission denied on `/data`**: the server runs as user 10001 inside the
  container. The compose files use a Docker volume, which is set up for that
  user. If you replaced it with a folder of your own, give that user the
  folder: `sudo chown -R 10001:10001 <folder>`.
- **It starts, but boards or screens are missing** after going back a
  version: the log has `record_load_failed` lines saying the data is newer
  than this version supports. Restore the volume copy taken before the update
  ([Back up and restore](BACKUP-AND-RESTORE.md)), or go forward again.
- **It keeps restarting with no clear line**: start it in the foreground to
  see everything, `docker compose up server`, and press Ctrl+C to stop. Set
  `HOMEFRAME_LOG_LEVEL=debug` in `.env` for more detail.

Still stuck: open an issue with those last log lines. The log leaves out
passwords and tokens; check it for any address you'd rather not share.

<!-- troubleshooting -->
