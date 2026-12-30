- **The admin no longer blinks when you change pages (#332):** opening a page
  for the first time hid the whole admin, menu and all, until that page's
  words arrived, so it looked like it reloaded on every click. Now only the
  page waits, the menu stays put, and every page's words are fetched a few at
  a time right after the admin opens instead of one by one over its first
  minute. The admin's scripts and styles now leave the server compressed
  (about 1.8 MB down to roughly a quarter) and the browser keeps them, so
  moving around never asks for them again. Two parts of a page asking for the
  same list at once send one request.
