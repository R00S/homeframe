- **The admin loads less on a big house (#383):** a house with thousands of
  Home Assistant devices fills the device picker in a few reads instead of one
  per kind of device (7 instead of 47 on a house of 3,000). The feature list
  and the device lists leave the server compressed, to about a fifth. The
  scripts and styles of the admin and the screens are compressed once when
  Homeframe is built (gzip and Brotli) instead of on every request, and the
  screens' scripts are kept by the browser like the admin's. The tab icon is
  no longer fetched again on every page.
