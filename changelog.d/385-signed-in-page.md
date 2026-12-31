- **No raw JSON for a new person (#385):** someone signed in without a board
  gets a page saying so, with their account, instead of
  `{"detail":"A panel device token is required"}`, and it opens their board by
  itself once one is picked. `/` and `/admin` give a person who doesn't run the
  house a page too (JSON only to programs). A new Account page lets anyone
  change their password or sign out, and Add a person says what happens when
  no board is picked.
