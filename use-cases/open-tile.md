# Use cases: open tile on an outside page

Date: 2027-01-01. Status: agreed.

## Household member (at the kitchen tablet)

- **M1 Open an outside page from a tile:** I tap a tile on my kitchen screen and the page it stands for shows inside Homeframe, under the tile's name.
  - Basic flow: I am on my kitchen screen and see the tile with its name. I tap the tile. The page loads inside Homeframe. I go back (M1.1) and return to my kitchen screen.
  - Alternative: the page is not allowed. The tile tells me the page cannot be opened here, and I stay on my screen.
  - Alternative: the page does not load. The page area tells me it did not load, and I can go back.
  - Alternative: the tile has no outside page. It behaves as today and opens its normal view.
- **M1.1 Go back to my screen:** I leave the page and get my screen back as I left it.
  - Basic flow: I tap back. My kitchen screen shows again, in the same place.
  - Alternative: I am already back, so nothing changes.
- **M2 Keep the tile's mini forecast:** I see a tile's live mini forecast, such as the weather icon and temperature, instead of the word "Öppna" on my kitchen screen.
  - Basic flow: I open my kitchen screen and the Väder tile shows a weather icon and the temperature. I tap it and the page opens (M1). I go back (M1.1) and the mini forecast is still there.
  - Alternative: the live value has no data right now. The tile shows its normal text, and the forecast returns when data comes back.

## Household admin (Roos in Homeframe admin)

- **A1 Make a tile open an outside page:** I make a tile open an address I choose, name it, and see it open on the kitchen tablet (M1).
  - Basic flow: I open the screen editor and pick the screen and tile. I choose that the tile opens an outside page. I give it a name and an address, and save. The kitchen tablet shows the tile, and a tap opens the page (M1).
  - Alternative: the address is missing or badly written. Save tells me what is wrong.
  - Alternative: the address is not allowed (A2). The tile stays on the screen and refuses when tapped.
  - Alternative: the feature is switched off. The choice is not offered.
  - Alternative: the tile already has a live mini forecast (M2). Saving keeps its icon and live value, and the open tile keeps showing its mini forecast.
- **A2 Choose which addresses tiles may open:** I list the addresses an open tile may show, or block one.
  - Basic flow: I open the address settings, add or remove an address, and save. Tiles then open or refuse (M1).
  - Alternative: the list is empty, so every outside page is refused.
  - Alternative: I remove an address in use, and that tile is blocked.

## Homeframe upstream devs

- **U1 Review a fix to the tile code they accepted:** as an upstream developer I get one PR that fixes the tile code we already accepted, built on that code, after the problem is solved on our side.
  - Basic flow: we solve and test the problem on the fork first. Then we open the PR. It changes the accepted tile code in place, the smallest change that fixes the failure. I review that diff.
  - Alternative: the problem is not solved yet, so no PR is opened.
