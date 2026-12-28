# Setting up the Telegram bot

About 10 minutes. You need Telegram on your phone or computer, and a terminal on the computer that runs the hub.

**Is the hub on a server?** Do this there. Type `./manage` wherever this says `npm run admin --`, and `./manage up` instead of `npm run hub`.

**Keep the bot's token secret.** Anyone who has it controls the bot. Never paste it into a chat, including one with an AI.

## 1. Make the bot

1. In Telegram, open **@BotFather**. Check for the verified tick, because there are fakes.
2. Send `/newbot`.
3. Give it a name. This is what people see, such as "The office".
4. Give it a username. It has to end in `bot`.
5. BotFather replies with a token. Leave that message open for the next step.

Make a new bot even if you already run others. Two programs can't read messages for the same bot.

Leave BotFather's other settings alone. **Privacy mode** is already on, so the bot only sees commands and replies to it in your group, not every message.

## 2. Give the token to the hub

In a terminal, in this project's folder:

```
cp .env.example .env
chmod 600 .env
nano .env
```

Paste the token after `TELEGRAM_BOT_TOKEN=`. You can change `OFFICE_NAME` here too. Save with Ctrl+O, Enter, then Ctrl+X.

## 3. Open the office and start the hub

```
npm run admin -- start Dylan
npm run hub
```

You should see `The bot is listening as @your_bot`. Leave it running.

## 4. Connect your own Telegram

In a second terminal, in the same folder:

```
npm run admin -- telegram
```

Open the link it prints and press **Start**. The bot should say hello by name. The link works once, for a day.

## 5. Check it

- Send the bot `/status`. It should answer.
- Send `/board`. It should say you have no projects yet, show one, or ask which one with a button for each.
- Ask someone who isn't in the office to send it `/status`. They should get **no answer at all**.

## 6. Make the group

1. Make a new Telegram group for the five of you.
2. Add the bot to it **yourself**, after step 4. It leaves any group that you didn't add it to.
3. It should say hello, with a **Get my invite** button. Don't make it a group admin, because admins see every message.

Anyone in this group can ask to join, so only add people you know. Nobody gets in until you say yes.

## 7. Invite your friends (after the hub is on the server)

Until then, the hub's address only works on this computer, so a friend couldn't connect or open the floor.

Once, before the first friend: save a Tailscale invite that the bot can hand out.

1. In Tailscale, open **Machines**, then the menu beside `office`, then **Share**. Pick **Copy invite link**, turn on **Reusable link**, and copy it.
2. In your private chat with the bot, send `/tailscale` and the link. The bot only shows it to people you've let in. It stops working after 30 days without use.

Then each friend does this themselves:

1. In the group, they send `/join` (pick it from the bot's menu) and tap **Get my invite**. The **Get my invite** button on the bot's hello message does the same.
2. Their private chat with the bot opens, and they press **Start**. The bot asks what name to show, and they tap their Telegram name or type another.
3. You get a message with their Telegram name and ID number. Tap **Let them in** or **No**.
4. The bot asks which computer they have, then gives them the steps one at a time. `/setup` shows them again.

They can change their name later with `/name Riley`. For someone who isn't in the group, send the bot `/invite Riley` in your private chat and pass on the link. Someone you said no to, or removed, can only come back that way.

When an update adds something your friends will notice, the bot tells everyone in the office, once, and tells you who got it. Work on a card brings its own news, such as `hub/news/card-3.txt`, and the rest is in `hub/news.js`. Whoever has an older office program than the one the hub offers also gets the steps to update it, with what they get for it, and one reminder after three days.

To take away someone's access, send `/remove Riley`. Their Telegram access and their computer's key stop together. Then stop sharing the server with them in Tailscale, delete the old invite link there, and save a new one with `/tailscale`.

## If something goes wrong

| What you see | What to do |
| --- | --- |
| "Telegram does not accept this bot token" | Copy the token again from BotFather, with no spaces, and restart the hub. |
| "Another program is already reading messages for this bot" | The hub is running twice, or another program uses this token. Stop one of them. |
| You press **Start** and nothing happens | You may be on the `t.me` web page, which only hands over to a Telegram app. In an app that works, open a chat with the bot and send `/start`, a space, then the part of the link after `?start=`. |
| `/join` isn't in the group's command list | It's only listed in the group, not in private chats. Run `./manage up` on the server to set the list again, then close and reopen Telegram. You can always type `/join@` and the bot's username. |
| The bot leaves your group at once | Do step 4 first. If it already has a group, take it out of that one first. |
| The token got out | Send `/revoke` to BotFather, put the new token in `.env`, and restart the hub. |
