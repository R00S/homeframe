# A house with many screens

Tools for a house with a lot of screens and rooms: find one fast, change many at once, see where a device is used, and look at a board's past versions before you put one back.

## Find, filter and order the long lists

Screens, Rooms and Boards each get a **Find** box, a **Show** filter and an **Order by** choice once they hold more than six. Find matches every word you type, in any order, against the name, the room, the board and the id. The count beside them says how many are shown.

- **Screens:** show the ones that need a look, walls and tablets, TVs, small screens, or screens not in a room. Order by name, room, or the ones that need a look first.
- **Rooms:** show rooms with a board, rooms without one yet, or rooms with no screens. Order by name, floor or most screens.
- **Boards:** show the published ones, the ones with changes not published yet, the ones never published, or the ones on no screen. Order by name, last changed or most screens.

## Change several screens at once

With more than six walls and tablets, each one in Screens has a tick box. Tick the ones you want (or **Tick all**), pick what to change, and press **Change**:

- **Night hours:** when night starts and ends, and what the screen does then.
- **Theme:** one of your themes, or back to following the room and the house.
- **Text size**
- **Who uses it:** the profile for a person at the screen. A guest's time limit is kept.

Each screen saves on its own, so if one changed somewhere else in the meantime, the rest still change and the message names the one that didn't. Design → Night has the same tick boxes for night hours.

## Where a device is used

Open **Jump to** (Ctrl K, or ⌘K on a Mac) and type a kind of device, like `camera` or `light`, to list them all, or an exact id like `light.kitchen_lamp` to find that one. Each one says how many boards, rules, alerts and screens use it. Pick one to see each place, with a link to it: the tile on a board, a rule's trigger, condition or action, an alert that names it or matches its kind, and a screen whose night, brightness or wake-up it sets.

The device picker on every page says the same thing beside each device, so you can tell which motion sensor is already in use before you pick it.

## Swap a tile's device

When you replace a device and Home Assistant gives it a new id, the tile doesn't need to be rebuilt. Design → Boards → open the board → **Arrange tiles** → **Change device** on the tile, then type the new id. It has to be the same kind of device (a light for a light), Home Assistant has to have it, and the board can't already have a tile for it. The tile keeps its place, size, pin, rule and copies on every screen shape. Save and publish as usual. Undo takes it back.

## A board's history

Design → Boards → open a board → **History** lists each published version, newest first: when, who published it, and what changed from the version before ("added Front door; moved Lights"). A version that put an older one back says so. Settings → Activity names the board for each publish and roll back.

**Look at it** shows that version in the device frame, here only, and says what rolling back would change on the screens now. Nothing is saved or sent to a screen until you press **Roll back**.

## Duplicate a board

Design → Boards → **More…** on a board → **Duplicate** makes an unpublished copy, its tiles, settings and arrangement included, and opens it. Change it and publish it when it's ready.

## Keyboard shortcuts

Press **?** on any page, outside a text field, for the list:

| Keys | What it does |
| --- | --- |
| Ctrl K (⌘K) | Jump to a page, a board, a screen or a device |
| Ctrl S (⌘S) | Save the page you are on |
| Ctrl Z (⌘Z) | Undo the last change |
| Ctrl Shift Z (⌘⇧Z) | Redo, in the board editor |
| ? | The list of shortcuts |
| Esc | Close a dialog or Jump to |

When Jump to closes without going anywhere, the cursor goes back where it was.

## Names or ids

The admin shows names everywhere. If you'd rather see ids too, like the ones you use in Home Assistant, turn on **Show ids** in Account, or in the shortcuts list. Each board, screen, room and device then shows its id beside its name. The choice is kept in this browser.

## Related

- [Arranging a board](arranging-boards.md)
- [Back up and restore](../BACKUP-AND-RESTORE.md)
- [Automation API and webhooks](../AUTOMATION-API.md)
