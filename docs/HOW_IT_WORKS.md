# How the office works

The details behind the [README](../README.md): what leaves a friend's computer, what comes in, how projects and cards move, and what keeps it safe.

## What leaves a friend's computer

The names, roles and state of the agents they picked, their office manager's temps if they picked the manager (as "Temp", without the temp's own name), whether the app is open, and the link's version. While an agent builds a card, also the short lines it writes about it for the friends in that project, like "Now: testing the login button". Those are for the Floor, and the hub takes out anything that looks like a folder, an address or a long code. Folder paths, files, agent memory, usage, costs and AI logins are never sent, and neither are agents they didn't pick. The hub drops anything else too, in case a link sends it.

## What comes in to a friend's computer

Nothing, until they turn it on with `jobs on`. Then, when they take a card on the board, the link puts it in the inbox folder of the agent they picked (`hive/agents/<id>/inbox/` in the app's folder), and the app types it in when that agent is free.

- **Only what they choose.** A card they take goes by itself. Setting up a project goes only when they press the button. Nobody can send work to someone else's agent. But a friend may have written the card, so the message says who did.
- **Only if the app asks first.** The link reads the app's own setting. If the app acts without asking, or the link can't tell, nothing is passed on.
- **Plan first.** The link writes that rule itself, so neither the hub nor a card's text can leave it out. The agent saves its plan in one file in its own folder (`office/<job>.txt`), the link sends that text to the hub, and it comes to its owner's private chat with an OK button. The OK is only for the text they were shown. It is an instruction to the agent, not a lock.
- **After the OK, it works by itself.** The link tells an office manager to start its temps in Claude Code's auto mode, which runs a safety check on each step instead of asking for clicks. If the agent needs its owner, it writes a question to the same file.
- **Helpers start without a question from the app.** Munder Difflin asks its person before a helper may start in a new folder, but not for a folder inside its own `hive/projects`. So the office tells an agent to keep its copy of a project there, unless the app already allows the one it has. For office programs from before 0.5.1, the hub says it once by itself.
- **An agent that is already running keeps the way it was started.** If the app was set to act without asking when an agent started, that agent still doesn't ask after the setting changes, until the app is closed and opened again. The link can't see that.
- **Reading a friend's work.** When a card is ready, the bot shows what its author says it does. If you press **Have Claude read it**, the link gets the changes and gives them to Claude Code on your computer, on your own plan. It runs with no tools, no MCP servers and none of your settings, so a trick hidden in the changes can't make it do anything. The worst it can do is get a bad answer, so the bot always says that Claude only read it. The answer goes to the hub and into your chat.
- **Sorting ideas.** If you ask the group for ideas, Claude Code on your computer says which project each one belongs in, or that it's just chat, on your own plan. Whoever runs the office gets this for replies to the bot's other messages. It gets what was written, the start of the message it answers, the names of the projects you're in and the titles of their newest cards, and runs the same way as above, with no tools. Only an answer that names one of those projects, or a new one, counts.
- **Nothing gets lost.** If the job can't go, or isn't picked up within 20 seconds, the bot sends it to copy instead and says what is in the way.
- **The office can't change the link.** `office update` fetches a new one, and only when its owner runs it. It tries the new one first, and keeps the one you had as `office.old.mjs`.

## Projects and cards

- **Private to its members.** Nobody else can see a project or its cards, not even the person who runs the office. To them it doesn't exist. This is a rule the hub follows, not a lock on the data: someone with access to the hub's own files or copies could read every project there.
- **Whoever starts a project leads it.** The lead adds people, takes them out, and can close it. If the lead leaves the office, any member of the project can pick it up.
- **One person has a card at a time.** If two people take it at once, one of them is told it's gone.
- **Whoever has a card decides about it.** When its tests passed on GitHub, Claude Code on their own computer reads the work, with no tools. If it approves, the bot gives them a button that merges exactly that version. If it doesn't, if their computer can't read it, if no tests ran, or if the work changes how the project tests itself, everyone else in the project is asked to check it. The lead can also merge their own work when Claude has doubts. On the Board you can't mark your own card done, unless you're the only one in the project.
- **Nothing waits without a button.** Plans, checks, merges, cards that can start, and agents that say they're done without any work on GitHub all come to the one person they need, in their private chat with the bot. `/waiting` shows everything that's waiting for you.
- **When every card is taken, people can offer to help.** The bot shows whoever has nothing to do which cards are being worked on, at most once a day. Whoever has the card is asked first. If they say yes, their agent picks a part that can be done at the same time, or they say it in their own words. It becomes a card of its own, and the helper's agent gets it like any other card, with a plan first. A no counts until somebody else has the card.
- **The bot asks when a new version can go out.** Some projects keep finished work on a branch such as `test`, and what people use on `main` or `master`. When nobody has a card in progress there, no card that builds on the new work is left, and the tests passed, the bot asks whoever leads the project, with what is new and a Release it button. If things have been still for a day, it asks anyway and says what is left. The tap releases exactly that version, and nothing goes out without it. Then the bot tells the group, if everybody in the office is in that project. It needs the same GitHub key as merging. Without it, the bot sends a link.
- **The office manager's own questions can come along.** If someone says yes to that in the office program, the app's open ASK ME questions go to their private chat, with the choices as buttons. The answer goes back as a letter, and the manager writes it down in the app. Questions from agents they don't share stay on their computer, and the hub forgets the text once a question is answered.
- **When someone leaves,** their unfinished cards go back to To do.
- **The Floor says what each office is working on.** Each wing shows its liveliest card, and a tap opens the details: how far it is, the latest lines from the agent, what the card asks for, and the work on GitHub. It only ever shows cards from projects you're in. The plan was written for its owner, so only they see it there. If an agent is busy with something that isn't on the Board, the Floor only says that it's working. When an office has more people than desks, its temps borrow a wing nobody has, or one whose owner never connected a computer. They leave as soon as somebody moves in.
- **Cards can wait for each other.** Write "After: 1 and 5" in a card's details. An agent whose plan is approved is told as soon as those cards are finished, so it starts by itself.
- **The group can suggest things.** Anyone in the group can reply to any message from the bot, also people who aren't in the office. Whoever leads a project can ask the group for ideas with `/ideas`, and whoever runs the office can also ask what to build next. Everyone in the group sees that project's name.
- **Most replies are just chat, and Claude leaves those out.** It reads each reply on the computer of whoever asked, or of whoever runs the office, together with the start of the message it answers. When it's chat, the hub wipes what was written and by whom. While that computer is off, a reply waits. After 12 hours the person gets it with buttons instead.
- **Claude finds the right project for an idea.** Claude Code on the computer of whoever asked picks one of the projects they're in, or says it's something new. If it can't, that person picks with buttons. An idea from someone in that project then goes on its Board at once. Anyone else's goes to its lead first, with a button, because a card's text can end up with someone's agent. The hub keeps the idea, the name the person uses in Telegram and their Telegram ID number.
- **Free cards come to you.** When there are cards you can take, the bot sends them to you, in the order to take them: what other cards wait for is at the top. One tap gives a card to your agent, and you still see the plan first. It only asks people who have no card in Doing. Whoever has taken the most in that project hears a day later, or when everybody else is busy.
- **Ideas for something new have their own board,** "New projects". Everyone in the office sees it, and no agent can take a card there. Whoever taps **Make it a project** leads it, and everyone in the office is in it. A card nobody has started can also be moved there, or to another project, by its lead or whoever made it.
- In Telegram, `/board` shows your projects in a private chat with the bot. It never shows them in the group.

A project can hold a link to its repo. If it's a public one on GitHub, the hub reads its list of pull requests every two minutes while there is work going on, with no account. If the project runs its own tests on GitHub, the hub reads how they went too: it waits for them to finish, tells the card's owner first if they failed, shows the result to whoever checks, and won't merge work that failed. When work for a card (a branch like `card-3-fight`) stops being a draft, the hub moves the card on and asks the others to check it. Every card on the Board says what happens next and whose turn it is. Cards that wait for a check for more than four hours bring each person who could check them one reminder a day. For these projects the chat won't call a card finished, or good, while its work is missing or still a draft. The Board holds to that too. Only the project's lead can still press Done anyway there, after a warning, in case the hub has it wrong or the card has nothing to put on GitHub.

If whoever runs the office gives the hub a GitHub key, work can be merged with one button in Telegram, in projects they lead. They can merge anyone's card there. Everyone else can only merge their own card, in the version that Claude or a friend approved. Claude's answer comes from the owner's own computer, so this trusts the people in the project. For a project where that isn't enough, its lead can turn on **Only the lead adds work** on the Board, under Manage this project. Then the others check each card, and it goes to the lead to merge. Use that for projects like this one, whose code ends up running somewhere that matters. The key is used only for that, only in projects they lead, and only for the exact version they were shown. See [Merging from Telegram](SERVER_SETUP.md#merging-from-telegram).

Anyone can open a pull request on a public repo, so it only counts for the person who has the card. The first time, the bot asks them if it's theirs, and then remembers their GitHub name. After that, nobody is asked about work from an account it doesn't know, and it never shows up as theirs.

## How it knows what an agent is doing

The app saves a list of agents every few seconds while they work, and about once a minute when nothing changes, but its "status" field stays at idle. The link uses better clues:

- **Working:** the agent used its AI in the last minute. So it can say "working" for up to a minute after an agent stops, and "idle" during one very long step.
- **Stuck:** the app's own loop detector stepped in.
- **Here:** the app has no activity record for this agent. It only keeps one for Claude Code agents.

Going online or offline shows within about 10 seconds, and closing the app within about 80.

## Safety

- The hub only answers the machine it runs on. On a server, Tailscale passes friends through to it over https, and nothing is open to the internet.
- Each computer signs its messages with a key that never leaves it. The hub refuses copied, old or altered messages.
- Codes and floor links work once. The hub stores only hashes of them.
- The bot knows people by Telegram ID number, never by username. It never answers strangers, except to let people in the office's own group ask to join, or when they reply to one of its messages in that group. Nobody gets in until the person who runs the office says yes.
- `.env` and `data/` stay on this computer. Don't share them.
- The hub saves a copy of its data each day in `data/backups/` and keeps 14. Copies leave out sign-ins, codes and the Tailscale invite. To put one back, stop the hub and run `npm run admin -- restore <copy>`.
- Only one hub can use the same data at a time.
