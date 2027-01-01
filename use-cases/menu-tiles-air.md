# Use cases: menu, weather and air quality screens, and tiles that open pages

Date: 2027-01-01. Status: proposed for Roos.

## Household member (at the kitchen tablet, touch)

- **M1 See only Homeframe's own pages in the menu:** I open the menu on my kitchen screen and see only the pages Homeframe has itself, such as Väder and Luftkvalitet. Pages outside Homeframe are not in the menu.
  - Basic flow: I open the menu. Väder and Luftkvalitet are there. I tap Väder and Homeframe's own weather screen opens.
  - Alternative: the air quality feature is switched off. Luftkvalitet is not in the menu.
- **M2 See the days ahead in Homeframe's weather screen:** I open Väder from the menu and see today's weather and the next days.
  - Basic flow: I tap Väder. The screen shows today's weather and the coming days, the way it usually does.
  - Alternative: the forecast for the coming days is missing. The screen shows today's weather and says the rest is missing.
- **M3 Open the air quality screen from the menu:** I tap Luftkvalitet in the menu and see outdoor air, pollen, UV and indoor air in Homeframe's own screen.
  - Basic flow: I tap Luftkvalitet. The screen shows outdoor air, pollen, UV and indoor air with their values and what they mean. I go back and get my screen back.
  - Alternative: a reading is missing right now. The screen shows what it has and says what is missing.
- **M4 Open a Home Assistant page from a tile:** I tap the Väder or Pollen tile on my kitchen screen and the Home Assistant page opens inside Homeframe under the tile's name. No message says the page cannot be shown.
  - Basic flow: the tile shows its mini forecast. I tap it and the page opens. I go back and get my kitchen screen back as I left it, with the mini forecast.
  - Alternative: the page does not load. The page area says it did not load, and I can go back.

## Household admin (Roos in Homeframe admin)

- **A1 Put a Home Assistant page on a tile without a menu item:** I give a tile a name and the page's address, save, and the tile opens the page (M4). The menu does not change.
  - Basic flow: I open the screen editor, pick the tile, give it the name and the address, and save. The tile keeps its icon and mini forecast, and the menu is the same as before.
  - Alternative: the address is missing or badly written. Save says what is wrong.
  - Alternative: the feature is switched off. The choice is not offered.
- **A2 Turn the air quality screen on or off:** I switch Air quality, pollen and UV on or off, and the Luftkvalitet item in the menu follows (M3).
  - Basic flow: I switch it on. Luftkvalitet shows in the menu and opens the screen. I switch it off. Luftkvalitet is gone from the menu.
