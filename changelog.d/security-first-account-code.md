- **Security: the first account on a new server needs its setup code from
  outside the home network.** Until the first account exists, the server
  prints a one-time setup code in its log (`docker logs homeframe`). From a
  home-network address, or through Home Assistant, the first-account form
  works as before; from anywhere else it asks for the code. The install
  guides now say to make the account right after starting, and not to open the
  port to the internet before then.
