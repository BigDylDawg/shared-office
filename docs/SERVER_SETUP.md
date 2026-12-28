# Putting the hub on a server

The hub runs on a small rented server so the office stays open when your own computer is off. Nothing about it is on the public internet. You and your friends reach it through Tailscale, a private network app that also gives it a proper https address.

You need:

- **A small Linux server.** Pick one with 2 GB of memory or more, 20 GB of disk and its own IPv4 address. The hub needs very little, but 1 GB is the bare minimum for Ubuntu itself.
- **A Tailscale account.** Free for personal use.
- This folder, on the computer you set things up from ("your computer" below). If you tested the hub there first, use that same computer.

This guide writes `ubuntu@203.0.113.7` for the server. Use your own server's address, and the user name in the company's welcome email. It is often `ubuntu` or `root`. Every command here works with either.

## 1. Rent the server

Choose **Ubuntu 26.04** (24.04 works too), with no control panel or extra apps. Pay by the month until you're sure.

Any small Linux server works. Look for:

- at least 1 GB of memory (2 GB or more is comfortable) and 10 GB of disk
- a place near most of your group
- a price you can stop paying after any month

Many companies offer this for a few dollars a month. Compare a couple, because prices and stock change often.

The welcome email has the server's address, the user name and a password, or a link to one.

## 2. Make signing in safe

On your computer, in this folder. If `ls ~/.ssh/id_ed25519.pub` finds nothing, make a key first, pressing Enter at each question:

```
ssh-keygen -t ed25519
```

Sign in once with the password from the email:

```
ssh ubuntu@203.0.113.7
```

Type `yes` when it asks about a new host. It may make you choose a new password and then close the connection. That is normal. Use a long one and keep it, because it also works in the company's web console if you ever get locked out.

If you're still connected, type `exit`. Then give the server your key, using the password one last time:

```
ssh-copy-id ubuntu@203.0.113.7
ssh ubuntu@203.0.113.7
```

**That last sign-in must not ask for the server's password.** If it does, stop here and fix that before going on. Do the same from any other computer you want to sign in from, because it needs a password too. Then turn passwords off, on the server:

```
echo "PasswordAuthentication no" | sudo tee /etc/ssh/sshd_config.d/00-keys-only.conf
sudo sshd -t && sudo systemctl reload ssh
```

Keep that window open, and check from a second one that `ssh ubuntu@203.0.113.7` still works.

**From Windows,** there is no `ssh-copy-id`. In PowerShell, make a key with `ssh-keygen -t ed25519`, then run this in its place:

```
type $env:USERPROFILE\.ssh\id_ed25519.pub | ssh ubuntu@203.0.113.7 "mkdir -p -m 700 ~/.ssh && tr -d '\r' >> ~/.ssh/authorized_keys && chmod 600 ~/.ssh/authorized_keys"
```

## 3. Get the server ready

On the server:

```
sudo apt update && sudo apt upgrade -y
sudo apt install -y docker.io docker-buildx docker-compose-v2 curl nano ufw
sudo usermod -aG docker "$USER"
curl -fsSL https://tailscale.com/install.sh | sh
sudo tailscale up --hostname=office
```

If a pink or purple screen asks which services to restart, press Enter. The last command prints a link. Open it and sign in with your Tailscale account.

Then close everything except SSH and Tailscale, and restart:

```
sudo ufw allow OpenSSH
sudo ufw allow in on tailscale0
sudo ufw --force enable
sudo reboot
```

Wait a minute before you sign in again.

## 4. Three settings in Tailscale

At [login.tailscale.com](https://login.tailscale.com):

1. **Machines:** open the menu beside `office` and choose **Disable key expiry**. Otherwise the server drops off the network after about six months.
2. **DNS:** turn on **MagicDNS**, then **HTTPS Certificates**. The server's name goes on a public list of certificates. Only the name is public, not the hub.
3. **Access controls:** find the part that starts with `"grants"` (`"acls"` in older accounts) and replace that part with this. Put the server's own Tailscale address in place of `100.x.y.z` (run `tailscale ip -4` on the server). Your own devices can reach the server, and people you share with can open the hub's page and nothing else. Nothing can reach your own devices, not even the server.

```
"grants": [
  { "src": ["autogroup:member"], "dst": ["100.x.y.z"], "ip": ["tcp:22", "tcp:443"] },
  { "src": ["autogroup:shared"], "dst": ["100.x.y.z"], "ip": ["tcp:443"] }
],
```

If you have already set up your own rules there, add these two lines to them, and check that no rule has `"src": ["*"]`.

## 5. Send the code and start the hub

On your computer, in this folder:

```
./manage send ubuntu@203.0.113.7
```

**If you tested the hub on your computer first,** stop it and send its settings too. They hold the bot's token, so this goes straight to the server and nowhere else. Two hubs can't share one bot, so the old one has to stay off.

```
./manage down
scp .env ubuntu@203.0.113.7:shared-office/.env
```

On the server:

```
cd shared-office
[ -f .env ] || cp .env.example .env
chmod 600 .env
sudo tailscale serve --bg 4170
```

The last command may first give you a link for turning on https. It then prints the hub's address, such as `https://office.tail1234.ts.net`. Put it in `.env` after `PUBLIC_URL=`, in place of anything that is there. You can set `OFFICE_NAME` there too.

```
nano .env
./manage up
./manage check
```

`check` goes through everything and says what to do about any line marked **FIX**. The first https visit can take a few seconds while Tailscale gets the certificate, so run it again if only that line fails.

## 6. Open the office and connect yourself

On the server:

```
./manage start Dylan
```

It prints a code for your computer. The office starts empty, even if you tested one before.

**Your computer with the app:** install Tailscale from [tailscale.com/download](https://tailscale.com/download) and sign in to the same account. If it ran the link for a test hub, stop that and close its `ssh` window. Then, with your own address and code (on Mac or Linux, type `curl` instead of `curl.exe`):

```
curl.exe -O https://office.tail1234.ts.net/office.mjs
node office.mjs join https://office.tail1234.ts.net YOUR-CODE
node office.mjs share
node office.mjs run
```

**The live floor:** run `./manage floor` on the server, and open the link on any device that has Tailscale on, signed in to the same account.

**Telegram:** if `.env` came with a bot token, run `./manage telegram` on the server and open that link. If you haven't made a bot yet, follow [TELEGRAM_SETUP.md](TELEGRAM_SETUP.md) on the server, with two differences:

- Type `./manage` wherever it says `npm run admin --`.
- Run `./manage up` instead of `npm run hub`. It also picks up changes to `.env`.

## 7. Invite a friend

They need to get into the network and into the office, because those are separate locks. The bot can handle both from your Telegram group, and you still approve each person. See steps 6 and 7 in [TELEGRAM_SETUP.md](TELEGRAM_SETUP.md).

In Tailscale, your friend makes their own free account. They see this one server and none of your other devices, and you see none of theirs.

To take someone out, send `/remove Riley`. That ends their access to the office at once. Then stop sharing the server with them in Tailscale, delete the old invite link there, and save a new one with `/tailscale`.

## Copies of the office

The hub saves a copy of its data every day and keeps the last 14. They are on the same server, so they don't help if the server itself is lost. Now and then, run this on your computer:

```
./manage fetch ubuntu@203.0.113.7
```

It saves a copy in `data/from-server/`. **Treat copies as private.** They hold everything the hub knows, including projects you aren't in. They hold no AI logins, no bot token, and nothing that can sign anyone in.

To go back to an earlier copy, on the server:

```
./manage backups
./manage restore office-2027-01-31.db
```

It saves what was there first, so you can undo it. Copies leave out the Tailscale invite, so send the bot `/tailscale` with the link again. **Read what it prints:** anyone you removed after that copy was made is back in, and it names them.

Before each update the server also saves `data/before-update.db`, in the `shared-office` folder there. If an update did something to the office's data, put it back with `./manage restore data/before-update.db`.

## Everyday things

| To do this | Run |
| --- | --- |
| Update to new code | `./manage deploy` on your computer. The bot tells you when there is something new, with the whole command. It sends the code, restarts the hub and checks it. The first time, add `ubuntu@` and the server's address. In a git clone it sends the newest version on GitHub's `main`, and only if its tests passed there. It asks with GitHub's own tool, `gh`. What is in your folder doesn't matter |
| Go back to the version from before | `./manage deploy back` on your computer. If a new version doesn't start at all, the server goes back by itself |
| Not type your key's passphrase on every update | `./manage unlock` on your computer. It keeps the key in memory for 8 hours, for this server only. Until then, anything running under your account there can use it. `./manage lock` ends it early |
| Get Node and system fixes, about once a month | `sudo apt update && sudo apt upgrade -y`, then `./manage up` |
| See what the hub has been saying | `./manage logs` |
| Stop it, without deleting anything | `./manage down` |

The hub starts again by itself after a crash or a reboot. **Never run `docker compose down -v`.** The `-v` deletes the office and its copies.

## Merging from Telegram

Without this, the bot sends you a link when a card's work is ready to merge. With it, one button calls the card good and merges it.

1. On GitHub, make a **fine-grained** key: Settings, Developer settings, Personal access tokens, Fine-grained tokens. Give it **Only select repositories** with just the project, and **Contents: Read and write**. Nothing else.
2. On the server, run `./manage github` and paste the key. It is kept in `.env`, like the bot's token, and never shown.

- It only works in projects that an admin of the office leads. The lead can merge any card there. Others can only merge their own card, and only the version that Claude or a friend approved. To keep merging to yourself, turn on **Only the lead adds work** for that project on the Board, under Manage this project.
- It also puts a finished version from a branch such as `test` into `main`, in projects that work that way. Only the lead gets that button.
- The button is for the exact version you were shown. If the work changes after that, nothing is merged and you're shown the new one.
- Anyone who got into the server could use the key to change that one project on GitHub, so keep it to one project and let it run out. The bot tells you when it stops working.
- `./manage github off` takes the key away. Delete it on GitHub too.

## Moving to a new server

1. Run `./manage fetch` to get a fresh copy, then `./manage down` on the old server.
2. In Tailscale, remove the old `office` machine. The new one has to get the same name, because your friends' links remember the address.
3. Do steps 1 to 5 again.
4. From your computer: `scp data/from-server/<copy>.db ubuntu@<new address>:shared-office/`
5. On the new server: `./manage restore <copy>.db`, then delete that file.
6. Share the new machine with each friend again. Their computers reconnect without a new code.

## If something goes wrong

| What you see | What to do |
| --- | --- |
| `check` can't reach the https address | Run `tailscale serve status`. The address there has to match `PUBLIC_URL` exactly. If it shows nothing, run `tailscale serve --bg 4170` again. |
| A friend can't open the page | Is Tailscale on, on that device? Did they accept the share? Are they using the full address? |
| `docker` says "permission denied" | Sign out of the server and back in. Being allowed to use Docker starts with your next sign-in. |
| "wrong-address" | `PUBLIC_URL` doesn't match the address in the browser. Fix `.env`, then run `./manage up`. |
| "The hub is already running with this data" | Something else has the office open. Run `./manage down`, then try again. |
| The bot says it couldn't save today's copy | The disk may be full. Check with `df -h`. |
