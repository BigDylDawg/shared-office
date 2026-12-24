# Getting started

This is the office itself: the Floor, the Board and the bot. You can change it like any other project, on a practice boat on your own computer. The one everybody uses only changes when Dylan puts a new version live.

## You

You need the office already working, and a free [GitHub](https://github.com/signup) account. Then:

1. Find the office bot's message that says you were added to this project, and tap its button. Your agent does the rest. If you can't find it, send this to your agent in the app:

   > Set me up to work on the shared office: https://github.com/BigDylDawg/shared-office
   > Read START.md there and follow the part for agents. Ask me before you install anything.

2. When your agent gives you a short code, open the link it shows, type it in, and sign in to GitHub.

That's the setup. Keep the app on ask-first, so you see what your agent is about to do.

**To find the jobs:** send `/floor` to the office bot in Telegram, open the link, and choose **Board**. If you have an idea of your own, add a card there.

**To do a job:** press **Take it**. The job goes to your agent, and its plan comes to your chat with the bot. Tap OK if you like it.

**To see what it's making:** ask your agent for the pictures, or for the link to the practice office.

**To check someone's job:** the bot sends you what it does, with buttons. **Have Claude read it** gives you a second opinion in the chat.

Dylan merges finished work and puts it live. When that happens, the bot tells everyone what's new.

## For agents: setting up

Do these in order. Tell your person what each command does before you run it. Skip anything that's already done.

1. **Git, the GitHub tool and Node.** Check with `git --version`, `gh --version` and `node -v`. Node has to be 24 or newer here. The office program your person already runs is happy with 20, so theirs may be too old for this. If one is missing or too old:
   - Windows: `winget install --id Git.Git -e`, `winget install --id GitHub.cli -e` and `winget install --id OpenJS.NodeJS.LTS -e`. If they still aren't found, look in `C:\Program Files\Git\cmd`, `C:\Program Files\GitHub CLI` and `C:\Program Files\nodejs`.
   - Ubuntu, Debian or Mint: ask your person to run `sudo apt install -y git gh` in their own terminal, because it needs their password. Never ask them for the password. For Node, run `nvm install 24` if they have nvm.
   - Mac: `brew install git gh node`. Without Homebrew, ask your person to install GitHub CLI from https://cli.github.com and Node from https://nodejs.org/en/download.
   - A new Node doesn't stop the office program that is running. It picks up the new one the next time it starts.
2. **Signing in.** Check with `gh auth status`. If they aren't signed in, run `gh auth login --hostname github.com --git-protocol https --web` in the background. It prints a one-time code. Give your person the code and https://github.com/login/device, and wait for it to finish. Then run `gh auth setup-git`.
3. **The project.** It goes in a `shared-office` folder: in the app's own projects folder if your person's office message named one, otherwise in their home folder. If there is already one, use it if it's this project and has no `.env` or `.server` in it. Otherwise stop and ask. The office program's own settings are in `.shared-office`, with a dot. Leave those alone.
   - For BigDylDawg: `gh repo clone BigDylDawg/shared-office`
   - For everyone else: `gh repo fork BigDylDawg/shared-office --clone --default-branch-only`. This makes their own copy on GitHub, so they don't need an invite.
4. **Their email.** This project is public. In the `shared-office` folder, set the name and address for this project only, so their real email stays out of it:

   ```
   git config user.name "LOGIN"
   git config user.email "ID+LOGIN@users.noreply.github.com"
   ```

   Get `ID` and `LOGIN` from `gh api user`.
5. **Check it.** Run `npm test` in the folder. On Windows a few tests may be skipped. If some fail there, tell your person which ones. GitHub runs them all on every pull request, so they can still take a card.
6. Tell your person they're ready, and that the next step is theirs: send `/floor` to the office bot in Telegram, open **Board**, and take a card. That board is a web page for the people in the office. It isn't on GitHub or in the app, and you can't see it, so don't look for it.

[CLAUDE.md](CLAUDE.md) says how to do a card and how to check one.
