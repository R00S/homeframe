- **Smaller feature list for the admin (#383):** the admin's feature list now
  sends each connection once instead of once for every feature that needs it.
  On the demo house that's 142 KB instead of 224 KB (31 KB instead of 42 KB
  compressed). Anything else that reads `/api/features` gets the same answer
  as before; the short form is only sent when asked for with `?slim=true`.
