# For power users

Homeframe works without any of this. This page is for when you want to go
further: draw a tile of your own, make the screens react to your house, drive
them from a script, or let an AI assistant run them. Each part has one example
that works as written, and a link to the full guide.

The examples use `homeframe.local:8080` for Homeframe's address. Use yours.

## Your own tiles

A custom tile is a small package (a manifest and one script) that you add from
a file and place on a board like any other tile. It runs walled off: it sees
only the devices you give it and can do only what you tick, and it can never
reach a lock, a garage door or the alarm.

**Example: one sensor's reading, as big as the tile.** It comes with Homeframe,
in [`examples/custom-tiles/big-number`](../examples/custom-tiles/big-number).
The whole drawing is this:

```js
function draw() {
  var entity = homeframe.entity('value');
  homeframe.render({
    type: 'column', justify: 'center',
    children: [
      { type: 'text', text: entity ? entity.state + ' ' + entity.unit : '–', size: 'hero', weight: 'bold' },
      { type: 'text', text: entity ? entity.name : '', size: 's', tone: 'muted' }
    ]
  });
}
homeframe.ready(draw);
homeframe.onChange(draw);
```

1. Turn on **Features → Custom tiles**.
2. Pack it: `python3 scripts/pack-tile.py examples/custom-tiles/big-number`
   writes `big-number-2.1.0.hftile`.
3. **Design → Custom tiles → Add a tile from a file…**, and choose it.
4. **Design → Boards → a board → Arrange tiles → Custom tiles → Add a custom
   tile**, pick a sensor (the outdoor temperature, say), and publish. The
   reading fills the tile on every screen with that board.

Full guide: [Custom tiles](CUSTOM-TILES.md) (the manifest, every node you can
draw, testing, and the threat model), and the short version in
[help/custom-tiles.md](help/custom-tiles.md).

## Rules

A rule makes the screens react to something in your house, with no Home
Assistant automation to write.

**Example: the washer is done, and every screen says so.**

1. **Automations → Rules → Add a rule**, and pick **Appliance finished → note
   on every screen**.
2. Under **Fires when it**, choose the washer's power sensor or its state.
3. Under **Note**, write `The washer is done`, and save.
4. Press **Test** on the rule's row: the note is on the screens at once.

Rules can also show a camera where people are, switch a screen's board when
someone comes home, wake a screen on motion, or raise an alert after dark. See
[What Homeframe does on its own](MOMENTS.md) for what is already on without a
rule.

## The API

Anything that can send a web request can put something on the screens: a
script, Node-RED, a cron job, another service's webhook.

1. **Settings → Advanced → API and assistants → New key**. Name it, keep the
   ticks it starts with, and copy the key (it is shown once).
2. Send a message to the kitchen's screens for two minutes:

```bash
HF=http://homeframe.local:8080
KEY=hfm_...   # the key you copied

curl -s -X POST -H "Authorization: Bearer $KEY" -H "Content-Type: application/json" \
  -d '{"message": "Dinner in 5 minutes", "rooms": ["kitchen"], "seconds": 120}' \
  $HF/api/automation/v1/actions/show_message
```

The same key can start a timer, add to the shopping list, send a screen to
another board for an hour, raise an alert and clear it, or move a Frame to its
next photo. Full guide, with every action and its inputs:
[Automation API and webhooks](AUTOMATION-API.md). Home Assistant users can do
the same from an automation with the Homeframe integration
([help/homeframe-integration.md](help/homeframe-integration.md)) or a script
of their own ([help/your-own-scripts.md](help/your-own-scripts.md)).

## Assistants

An AI assistant that speaks MCP (the Model Context Protocol), such as Claude or
ChatGPT, can see your screens, rooms, boards and lists and act on them, as far
as you allow.

1. Turn on **Features → AI assistants**.
2. **Settings → Advanced → API and assistants → Copy the address**. It ends in
   `/api/mcp`.
3. Add it to the assistant as a remote MCP server. In Claude Code:

```bash
claude mcp add --transport http homeframe http://homeframe.local:8080/api/mcp
```

4. The assistant opens Homeframe in your browser. Check who is asking, choose
   what it may do, and press **Connect**.

**Example:** ask it *"Start a 10-minute pasta timer, and add milk to the
shopping list."* The timer starts on the screens and milk is on the list, each
step in the admin's Activity. An assistant can also
suggest changes to a board; a suggestion waits in the board editor until a
person accepts it.

Full guide: [AI assistants and the automation API](help/ai-assistants.md).
