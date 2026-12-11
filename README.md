# Secret Santa 🎁

A Secret Santa draw for the office. Everyone is matched with a random coworker,
and each person gets a private link that shows only their own match. The full
who-got-who record stays hidden until the organizer chooses to open it, so they can join in too.

**Live:** https://stephaniekwilliams.github.io/secret-santa/

## How it works

1. Open the app and enter the event name, budget, date, and participants (one per line).
2. Optionally add **exclusions**: people on the same line won't draw each other
   (e.g. `Amina, Brian` for a couple, or `Chen, Dalia, Eli` for a team).
3. Click **Draw names**. You get one link per person.
4. Send each person their link by Slack, Teams, WhatsApp or email. They open it,
   tap the gift, and see who they're buying for.

The draw guarantees:
- nobody gets themselves
- everyone gives exactly one gift and receives exactly one
- exclusions are respected
- every valid draw is equally likely (it uses `crypto.getRandomValues`)

**Who got who:** the organizer's page keeps a record of the draw, hidden until you click
**Show who got who**, with a **Download record (.csv)** button for Excel or Google Sheets.

Your inputs and the generated links are saved in the browser's localStorage, so
you can come back and resend a link if someone loses theirs.

## Run locally

It's a static site with no build step or dependencies:

```sh
npm start        # serves on http://localhost:8080
npm test         # runs the draw logic tests (Node 18+)
```

## Share it with your team

The app is hosted on GitHub Pages and redeploys automatically on every push to `main`.
Always run the draw from the live address above: links point to whatever address the page was
opened from, so links made on `localhost` only work on your own machine.

## Privacy note

There's no server and no database. Each person's match is stored inside their link,
scrambled so names aren't readable at a glance. This isn't encryption, though: someone who
is determined could decode a link. That's fine for a friendly office gift swap, but
don't use it for anything that really needs to stay secret.

## Project layout

```
index.html          organizer page + participant reveal page (picked by URL hash)
js/draw.js          draw algorithm, input parsing, link encoding (pure, tested)
js/app.js           UI
css/style.css       styles (light + dark mode)
test/draw.test.mjs  tests
```
