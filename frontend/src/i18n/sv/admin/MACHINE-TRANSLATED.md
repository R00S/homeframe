# Swedish admin: machine-drafted translation

The admin catalogs in this folder were drafted by machine (informal "du").
No native speaker has read them yet, so some will read stiffly or wrongly.
Native review is welcome: change the string in the matching JSON file (keep
the {placeholders} and the ICU structure) and open a pull request, or open an
issue naming the id. See docs/TRANSLATING.md, "Machine-translated languages".

The screens and word tables one folder up are native Swedish. The language
picker does not mark Swedish "machine-translated": that marker is read only
at the root of the language folder (frontend/tools/i18n-languages.js), which
would mark the native screens too. Delete this file once a native speaker has
reviewed the admin catalogs.
