# The shared office

One live office for a group of friends and their AI agents. Everyone keeps their own [Munder Difflin](https://github.com/HarnessMD/munder-difflin) app, their own agents and their own AI plan. The office is where they meet: a floor that shows who is working on what, a board of jobs, and a Telegram bot that brings every question to the one person who can answer it.

## We change the boat while we sail it

People use the office every day, so nobody works on the live one.

1. **A practice boat on your computer.** `npm run demo` opens a whole pretend office. You can't break anything there.
2. **A branch and a pull request** for each change.
3. **Tests** run on GitHub by themselves, and someone looks at it.
4. **Dylan merges it.** That still changes nothing for anyone.
5. **Dylan puts it live** with one command. If the new version doesn't start, the one from before comes back by itself.

Want to help? Your agent does the setting up: see **[START.md](START.md)**. Agents follow **[CLAUDE.md](CLAUDE.md)**.

## The practice boat

You need [Node](https://nodejs.org/en/download) 24 or newer for the demo, the pictures, the tests and the hub. Check with `node -v`. There is nothing else to install.

```
npm run demo
```

It prints a link to the floor and a list of keys. For example, `5` turns Rob's computer off, and `s` shows what `/status` would say in Telegram. `q` cleans everything up. Without a real terminal, stop it with Ctrl+C.

You sign in as Dylan. Rob has a project that Dylan isn't in, so `r` gives you a link to see the board as Rob.

**To see a change:** refresh the page if you changed a file in `hub/public/`. For anything else, or a new file, stop the demo and start it again.

```
npm run picture          # pictures of every page, into pictures/. Or one: npm run picture floor
npm test                 # everything, in about half a minute
```

Pictures need Chrome, Chromium or Edge. They come from a pretend office with a bit of everything: busy, idle, stuck, asleep, long names and someone who is away. The tests use stand-ins for Telegram and GitHub, so they never reach the real ones.

## Change how the Floor looks

The picture is drawn by our own code in `hub/public/scene/`. Each part has its own file, so two people can change two things without getting in each other's way:

| To change | Open |
| --- | --- |
| Your own wing: its colours, its rug and the things in it | `wings/one.js` to `wings/five.js` |
| The low walls, the coffee corner, the board, the copier, the hub's desk, the room | `places/` |
| What people look like, what they wear and how they stand | `people.js` |
| A desk, a plant, the pigeon | `desk.js`, `props.js` |
| Where everything stands | `layout.js` |
| Where agents go for each state | `seating.js` |
| Who walks where, and when | `wander()` in `scene.js` |

Change something, then look at it with `npm run picture floor`. `SCALE=2 npm run picture floor` is twice as sharp, for small things. Names are painted last and always fit, so nothing you add can cover one. A mistake in your wing stays in your wing, and `npm run picture` and the tests tell you about it.

## Which file does what

| Where | What it does |
| --- | --- |
| `hub/public/` | The pages. `floor.js` fills the Floor, `scene/` draws it, `cards.js` is how cards look there, `board.js` is the Board, `style.css` is the look. Every file you add here is served by its own name |
| `hub/bot.js`, `hub/setup.js`, `hub/news.js`, `hub/news/` | The Telegram bot, what it says, and the news it sends when a new version goes live. Each card brings its own, in `hub/news/` |
| `hub/ideas.js` | Ideas from the group, how each one finds its project, and how it becomes a card |
| `hub/projects.js`, `hub/next.js` | Projects and cards, and the line on each card that says what happens next |
| `hub/found.js`, `hub/results.js`, `hub/help.js`, `hub/release.js` | New cards that agents write, showing finished work that isn't on GitHub, offering help when every card is taken, and asking when a new version can go out |
| `hub/newer.js`, `hub/version.js` | Saying when finished work on the office itself isn't live yet, and which version is running |
| `hub/jobs.js`, `hub/pulls.js` | What goes to someone's agent or chat, and what the hub sees and merges on GitHub |
| `hub/server.js`, `hub/floor.js`, `hub/store.js` | The web side, who is online, and the data |
| `link/office.mjs` | The office program. One file that each friend runs beside their app. It has to work on Node 20 |
| `demo/` | The pretend office and the pictures |
| `manage` | Puts versions live and looks after the hub on a server |
| `test/` | Tests, run by `npm test` |

**For a project like this one,** whose code ends up running on a server, its lead can turn on **Only the lead adds work** on the Board, under Manage this project. The others still check each card, and then it goes to the lead to merge. It's off by default.

More to read: [how it works, and what is private](docs/HOW_IT_WORKS.md), [putting a hub on a server](docs/SERVER_SETUP.md), [setting up the bot](docs/TELEGRAM_SETUP.md).

## Run your own

This is for your own group, on your own computer first.

```
npm run admin -- start Dylan     # open the office, once, with your name
npm run hub                      # leave this running
npm run admin -- floor           # in a second terminal: a link that opens the floor
npm run admin                    # everything else you can do
```

To connect a computer that has the app, use the code that `start` printed:

```
node link/office.mjs join http://127.0.0.1:4170 <code>
node link/office.mjs share       # pick what friends can see. Nothing is shared until you do
node link/office.mjs run         # leave this running
```

`run` asks if cards you take may go straight to your agent, and if your office manager's questions may come to your chat with the bot.

## What has been tried

The steps the bot gives friends are in `hub/setup.js`. The Windows ones match what worked on a real PC. For Linux, the app was opened and Node installed in Ubuntu, but nobody has gone through all of it yet. The Mac ones are untested. The tests are meant to run on Windows too, but nobody has tried that yet.

## License

[MIT](LICENSE), except the fonts in `hub/public/fonts/`, which have their own license beside them. This is a fan project by a group of friends. It isn't made by, or connected to, the makers of Munder Difflin or any TV show.
