// The steps the bot gives someone to connect their computer: one message at a time, for the computer they pick.
// Each function returns { text, entities }. The entities mark the commands, so Telegram shows them in a box that copies with a tap.

export const COMPUTERS = { windows: 'Windows', mac: 'Mac', linux: 'Linux' };

/** Joins plain text and commands. Telegram counts places in a message the way JavaScript counts a string. */
export function message(...parts) {
  let text = '';
  const entities = [];
  for (const part of parts) {
    if (typeof part === 'string') { text += part; continue; }
    entities.push({ type: 'pre', offset: text.length, length: part.run.length });
    text += part.run;
  }
  return { text, entities };
}
export const run = (...lines) => ({ run: lines.join('\n') });

const TERMINAL = {
  windows: 'Open PowerShell from the Start menu',
  mac: 'Open the Terminal app',
  linux: 'Open a terminal',
};

const network = {
  title: 'Join the private network',
  windows: () => ['1. Install Tailscale and sign in. A free account is fine:\nhttps://tailscale.com/download/windows\n\n'],
  mac: () => ['1. Install Tailscale and sign in. A free account is fine:\nhttps://tailscale.com/download/mac\n\n'],
  linux: () => ['1. Open a terminal and install Tailscale. The first line is for Ubuntu, Debian and Mint. On anything else, install curl your usual way:\n',
    run('sudo apt install -y curl', 'curl -fsSL https://tailscale.com/install.sh | sh', 'sudo tailscale up'),
    '\nOpen the link it prints and sign in. A free account is fine.\n\n'],
  after: ({ url, host, share }) => [`2. ${share ? `Open this invite and accept it with that same account. Don't pass it on:\n${share}` : `Open the Tailscale invite that ${host} sent you, and accept it with that same account. If you don't have one, ask ${host}.`}\n\n3. Check it. On that computer, open this page:\n${url}\n\nIf you see "This floor is for members", this part is done. If the page doesn't load, check that Tailscale is on and that you accepted the invite.`],
};

const inTheApp = `When it opens, choose to work on your own, then Claude Code, then the free version. If you don't have Claude Code, the app can install it. It needs a paid Claude plan.

Then do these two things:
- In Settings, under Autonomy & Budgets, choose ask-first. Otherwise your agents can change things on your computer without asking you.
- Say hello to your first agent, so there is someone in your office.`;
const app = {
  title: 'Get the app',
  windows: () => [`1. Download Munder Difflin for Windows and run it:\nhttps://harnessmd.com/download\n\n2. ${inTheApp}`],
  mac: () => [`1. Download Munder Difflin for macOS, open the file, and drag the app into Applications:\nhttps://harnessmd.com/download\n\n2. ${inTheApp}`],
  linux: () => ['1. Download Munder Difflin for Linux. Leave it in your Downloads folder:\nhttps://harnessmd.com/download\n\n2. Install the piece it needs to start. On Ubuntu 22.04, type libfuse2 instead:\n',
    run('sudo apt install -y libfuse2t64'), '\n3. Start it:\n',
    run('chmod +x ~/Downloads/Munder-Difflin-*.AppImage', '~/Downloads/Munder-Difflin-*.AppImage --no-sandbox'),
    `\nUbuntu stops the app from opening without that last option. It turns off one of the app window's own protections.\n\n4. ${inTheApp}`],
};

const node = {
  title: 'Get Node',
  intro: (os) => [`Node runs the small program that connects you. ${TERMINAL[os]} and check if you have it:\n`, run('node -v'), '\nIf it says v20 or higher, skip to the next step.\n\n'],
  windows: () => ['If not, download the Windows Installer (.msi) and run it:\nhttps://nodejs.org/en/download\n\nThen close PowerShell and open it again.'],
  mac: () => ['If not, download the macOS Installer (.pkg) and run it:\nhttps://nodejs.org/en/download\n\nThen close Terminal and open it again.'],
  linux: () => ['If not, run this:\n', run('curl -o- https://raw.githubusercontent.com/nvm-sh/nvm/v0.42.0/install.sh | bash'), '\nClose the terminal, open a new one, and run:\n', run('nvm install 24')],
};

const connect = {
  title: 'Connect to the office',
  any: ({ os, url, code, host }) => [`Keep the app open${url.includes('.ts.net') ? ' and Tailscale on' : ''}. ${TERMINAL[os]}.\n\n1. Connect. The code is only for you. It works once, for a day:\n`,
    run('cd ~', `${os === 'windows' ? 'curl.exe' : 'curl'} -O ${url}/office.mjs`, `node office.mjs join ${url} ${code}`),
    '\n2. Pick which agents your friends can see. They see names, roles and who is working, and in projects you share, how your cards are going:\n', run('node office.mjs share'),
    '\n3. Go live, and leave this window open. The first time, it asks if cards you take can go straight to your agent. I suggest yes:\n', run('node office.mjs run'),
    `\nNow send me /status. You should be on the list. /floor gives you a link to see everyone.\n\nAfter a restart, open the app, then run these:\n`, run('cd ~', 'node office.mjs run'),
    `\nIf something goes wrong, tell ${host} what the window says. If this computer was connected before, run "node office.mjs leave" first. A new computer replaces your old one.`],
};

// ---- work for someone's agent. Each says what to copy, for when it can't go straight there.

/** The commands that put the newest office program on a computer. They are the same on Windows, Mac and Linux. */
export const update = (url) => run('cd ~', `node -e "fetch('${url}/office.mjs').then(r=>r.ok?r.text():Promise.reject(r.status)).then(t=>require('fs').writeFileSync('office.mjs',t))"`, 'node office.mjs run');

/** What is stopping a job going straight to someone's agent, and how to fix it. */
export function whyText(why, url) {
  const then = '\nThen tap the Send button.';
  return message(...({
    old: ['To skip the copying, update the office program on your computer. You only do this once. In the window where it runs, press Ctrl+C, paste this, and answer yes:\n', update(url), then],
    off: ['To skip the copying, open a new terminal on your computer and paste this. You only do this once:\n', run('cd ~', 'node office.mjs jobs on'), then],
    auto: ["To skip the copying, choose ask-first in the app's Settings, under Autonomy & Budgets, then close the app and open it again. I don't pass work on while your app is set to act without asking you."],
    offline: ["Your computer didn't answer. When the app and the office program are both running on it, tap the Send button."],
    closed: ['Munder Difflin is closed on your computer. Open it, wait a minute, then tap the Send button.'],
    noclaude: ["I can't find Claude Code on your computer, so there's nothing there to read it with. If you have it, open a new terminal and check that this works. Then stop the office program with Ctrl+C and start it again:\n", run('claude --version'), then],
    none: ["You haven't connected a computer yet. Send /setup and I'll take you through it."],
    agent: ["I couldn't find an agent of yours that's awake. Wake one up in the app. If it's a new one, open a new terminal and paste this to pick it:\n", run('cd ~', 'node office.mjs share'), then],
  }[why] ?? []));
}
/** One message after another, with the marked commands kept in the right place. */
const joined = (a, b) => ({ text: a.text + b.text, entities: [...a.entities, ...b.entities.map((e) => ({ ...e, offset: e.offset + a.text.length }))] });

/** Sent to someone added to a project. Their agent does the setting up. */
export function addedText({ by, project, repo, everybody = false }) {
  const start = by ? `${by} added you to ${project}.` : everybody ? `You're in ${project} now, like everybody in the office.` : `Getting set up for ${project}.`;
  if (!repo) return message(`${start} Send /board to see it.`);
  return message(`${start}\n\nTo get set up, tap the button. Or copy this to Michael, or whichever agent you use:\n`, run(`Set me up to work on ${project}: ${repo}`, addedText.ask),
    `\nTo see the jobs, send /board. To take one, send /floor and open the Board.`);
}
/** "A, B and C" */
export const listed = (names) => (names.length < 2 ? names[0] ?? '' : `${names.slice(0, -1).join(', ')} and ${names.at(-1)}`);
/** To whoever leads a project that just got the people who weren't in it yet. */
export const everybodyInText = ({ project, names }) => message(`${listed(names)} ${names.length === 1 ? 'is' : 'are'} in ${project} now. Everybody else already was. From now on, people who join the office are added to it by themselves.\n\nTo change that, open the Board and look under Manage this project.`);
/** Once a new friend's computer is connected, for the projects they are in already. */
export const setUpText = (projects) => message(projects.length === 1 ? `Your computer is connected, so you can get set up for ${projects[0]}. Tap the button, and your agent does the rest.` : `Your computer is connected, so you can get set up for the projects you're in: ${listed(projects)}. Tap a button, and your agent does the rest.`);
addedText.ask = 'Read START.md there and follow the part for agents. Ask me before you install anything.';

const TESTS = {
  passed: 'Tests: passed on GitHub.',
  failed: "Tests: failed on GitHub, so it isn't ready. Tap Not yet to send it back.",
  running: 'Tests: still running on GitHub.',
  waiting: "Tests: not run yet. GitHub asks the project's owner first when someone is new. Open the link and press Approve and run.",
  none: "Tests: GitHub hasn't run any on this version.",
  unknown: "Tests: I couldn't see how they went.",
};
const testsLine = (work) => (TESTS[work.tests] ? `${TESTS[work.tests]}\n${work.files.some((f) => f.startsWith('.github/') || f === 'package.json') ? 'Careful: this work changes how the project runs its tests, so a pass says less than usual.\n' : ''}` : '');
/** Why something shouldn't be merged right now, or null. */
export const testsWait = (work) => ({
  failed: 'The tests failed on GitHub.',
  running: 'The tests are still running on GitHub. Try again in a minute.',
  waiting: "The tests haven't run yet. GitHub asks you first when someone is new, so open this, press Approve and run, and try again when they pass.",
  unknown: "I can't see how the tests went right now. Try again in a minute.",
}[work.tests] ?? null);

/** Sent to everyone else in the project when a card is ready to check. `work` is its pull request, if it was found. */
export function checkText({ project, repo, title, owner, work, made = null }) {
  const start = `${owner}'s card is ready to check in ${project}: ${title}\n\n`, end = 'One person checking is enough.';
  if (work?.draft) return message(start, `But ${owner}'s work is still marked as a draft on GitHub, so it isn't finished. There's nothing for you to check yet. Tap Not yet to put the card back, and I'll tell you when it's ready.\n${work.url}`);
  if (!work && made) return message(start, `${made}\n\n`, end);
  if (!work) return message(start, repo ? `I couldn't find its pull request on GitHub, so ask ${owner} to show you. ` : '', end);
  const files = work.files.slice(0, 6).join(', ') + (work.files.length > 6 ? ` and ${work.files.length - 6} more` : '');
  return message(start, `What ${owner} says it does:\n${work.about ? `"${work.about.replace(/"/g, "'").replace(/\s*\n\s*/g, ' ')}"` : 'Nothing was written.'}\n\n${testsLine(work)}Files: ${files || 'none'}\nBy ${work.login} on GitHub: ${work.url}\n\nFor a second opinion, tap Have Claude read it. The answer comes here, and you don't have to open anything. ${end}`);
}
/** Claude's answer. */
checkText.read = ({ owner, title, work, text }) => message(`Claude read ${owner}'s work: ${title}\n\n${text}\n\nClaude only read it. It didn't run anything, and it can be wrong.\n${testsLine(work)}${work.url}`);
checkText.unread = ({ owner, title, work, why }) => message(`${why === 'offline' ? "Your computer didn't answer, so Claude couldn't read" : "Claude couldn't read"} ${owner}'s work this time: ${title}\n\n${why === 'offline' ? 'When the office program is running there, tap the button to try again.' : 'It may be out of use for now or not signed in. Tap the button to try again.'} Or look for yourself:\n${work.url}`);
/** Sent to whoever adds a card's work to the project, when it has been checked. */
export const mergeText = ({ title, work, button = false }) => (button ? `"${title}" is checked. Tap Merge it to add it to the project.\n${testsLine(work)}${work.url}`
  : `"${title}" is checked. To add it to the project, open this and press Merge pull request:\n${work.url}${TESTS[work.tests] ? `\n${TESTS[work.tests]}` : ''}`);

/** Sent when it went straight to their agent. */
export const planText = ({ agent, title, text, first, over = null }) => message(first
  ? `${agent}'s plan for "${title}":\n\n${text}\n\n${over ? `This is a part of card ${over.number}, "${over.title}", and that card is finished now. If nobody needs this part any more, tap Not needed.\n\n` : ''}OK starts it. After that it does the whole card by itself, without asking you about each step, and I tell you when it's ready to check.`
  : `${agent} needs you for "${title}":\n\n${text}`);
export const passedText = ({ agent, title, ok, first }) => (ok ? (first ? `${agent} has your OK for "${title}" and is starting. I'll tell you if it needs you, and when it's ready to check.` : `${agent} has your yes for "${title}".`) : `${agent} has your answer about "${title}".`);
export function notPassedText({ agent, title, ok, text, why, url }) {
  const start = message(`I couldn't get your answer about "${title}" to ${agent}.${ok ? '' : ` You wrote:\n\n${text}`}`);
  return why ? joined(start, whyText(why, url)) : joined(start, message('Try again in a minute.'));
}
export const askWhatText = ({ agent, title }) => `What should I tell ${agent} about "${title}"? Your next message here goes straight to it.`;
/** For office programs from before 0.5.1, which don't tell an agent this when you OK its plan. In the owner's words, to their own agent. */
export const folderHelp = [
  "I don't want to approve folders for temps in the app. This is only about folders. Anything else the app asks me about still waits for me. It goes for every card you have from me, and for later ones too.",
  "If you start a temp, start it in a folder the app already allows, or in one inside the hive's own projects folder (hive/projects/ and the project's name). That one never needs my approval. If the project isn't there yet, put a copy there yourself first, set up the same way as the one you have, with the same name and email for git. Leave the old copy as it is.",
  'Leave permission settings out of the request, because the app refuses them.',
  'If a request of yours is waiting for my approval now, take it back and send a new one with the new folder, so nothing starts twice.',
].join('\n');
/** To an agent whose approved card had to wait for others, once they are finished. In the owner's words. */
export const freedHelp = (cards) => {
  const names = cards.map((c) => `card ${c.number} ("${c.title}")`), list = names.length < 2 ? names[0] : `${names.slice(0, -1).join(', ')} and ${names.at(-1)}`;
  return `This card had to wait for ${list}. ${cards.length > 1 ? 'They are' : 'It is'} finished now, so nothing is in the way any more. I already said OK to your plan. Get the newest version of the project, check that what you need is in it, and start. If you have started already, just go on.`;
};
/** For office programs from before 0.6.0, which don't ask for this when you OK a plan. In the owner's words, to their own agent. */
export const progressHelp = [
  'My friends in this project can see on our office\'s Floor how a card is going. While you work on one, keep one short line about it in the file named below. Start the line with "Now:", like this: Now: testing the login button',
  "Write a new line when the work moves to a new step, or when you're waiting for something, and say what for. Replace what's in the file. Don't check on helpers just for this.",
  'My friends read these lines, so leave out folder names, passwords and anything private.',
  "Don't stop or wait for me after a Now line. If you have a question for me, write it to the same file without Now, as before.",
  'Do the same for later cards from the office, each in its own file.',
].join('\n');
export const folderHelpText = (agent) => `You don't have to approve any folders in Munder Difflin. I told ${agent} to start helpers in the app's own projects folder, which doesn't need your approval. If the app's Inbox still shows a request for a folder, you can ignore it.`;
/** Claude's answer about someone's own card. Only a clear yes about all of it comes with a button to merge. */
export const ownReadText = ({ title, project, work, text, verdict, leads = false, rules = false }) => message(`Claude read your work: ${title}\n\n${text}\n\n${testsLine(work)}${verdict === 'good'
  ? `It's your card, so you can add it to ${project} yourself. Nobody else has to look first.` : `${work.cut ? 'It was too long for Claude to read all of it' : rules ? 'It changes how the project runs its tests' : "Claude didn't clearly approve it"}. ${leads ? 'You lead the project, so you decide: merge it anyway, ask a friend, or tap Not yet to go on with it.' : "So I've asked the others to check this one. Or tap Not yet to go on with it."}`}\n${work.url}`);
/** To their own agent, in their words, when GitHub can't merge its work. */
export const clashHelp = (base) => `GitHub can't merge the work for this card, because it clashes with something that was added since. Get the newest ${base} from GitHub, bring it into this card's branch, and sort out the clash so both pieces keep working. Run the tests, then push to the same pull request and keep it marked ready. Don't merge the pull request yourself.`;
/** To an agent, once: how it can put cards on the Board. */
export const newCardsHelp = [
  'From now on you can put new cards on our office\'s Board, for this card and for later ones. Do it when a card asks for new cards, or when you find a real problem or something else that has to be done and that isn\'t part of your card. Then go on with your own card.',
  "Write them in the file named below, all at once, one under the other. After the first line of each, say what it's about in under 400 letters, in everyday words:",
  'New card: The Run button stays grey after two quick taps\nI tapped Run twice, quickly. It stayed grey and the fight stopped. It should work again after the turn.',
  "Keep all of it under 2500 letters. If there are more, wait for my answer, then write the rest. My answer has their numbers, so don't call a card made before that.",
  "The app's own board is a different one, and my friends can't see it. Leave out what is on our Board already, and anything private.",
].join('\n\n');
/** To an agent that says its new cards are on the Board, when none came. */
/** To an agent whose finished work is only a file on its own computer. It has to stay under 1500 letters, like every answer to an agent. */
export const askResultHelp = ({ number }) => [
  `Card ${number} is finished, but the result is only on this computer. I can't read it on my phone, and my friends can't see it. So write the result itself in the file named below, as something to read in a chat. This is part of the same card, so you don't need a new plan or my OK.`,
  'Start with "Result:" and put the text right after it, like this:',
  'Result: Three ways to stop a wheel from slipping\n\n1. Gloves help the most. They cost about 15 dollars.',
  "Keep all of it under 2800 letters. If the work is longer, keep what my friends want to know most, and say in the last line what you left out. Use everyday words and plain text, without tables. Say in words what a drawing shows. If it's something to use, say what it does and how to try it.",
  "Only write what is in the finished work. My friends read this, so leave out folder names, passwords and anything private.",
  'If there is nothing to read at all, write only this: Result: none',
].join('\n');
export const askCardsHelp = ({ number, done }) => [
  `${done ? `Card ${number} is closed, but` : `You say this card is done, but`} no new cards from it have reached our office's Board. That one is a web page you can't open. The app's own board is a different one, and my friends can't see it.`,
  "So give me the cards here, and the office makes them. Write them in the file named below, all at once, one under the other. After the first line of each, say in under 400 letters what you did, what happened and what should happen:",
  'New card: The Run button stays grey after two quick taps\nI tapped Run twice, quickly. It stayed grey and the fight stopped. It should work again after the turn.',
  "Keep all of it under 2500 letters. If there are more, wait for my answer, then write the rest. Leave out what is fixed by now, and anything private. This is part of the same card, so you don't need a new plan or my OK.",
  "If there is nothing to add, write only this: Now: done, there is nothing to add",
].join('\n\n');
const numbers = (all) => (all.length < 2 ? `card ${all[0]}` : `cards ${all.slice(0, -1).join(', ')} and ${all.at(-1)}`);
/** The answer to that: which numbers they got, in the order they were written. */
export const cardsAddedHelp = ({ fresh, there, lost, full }) => [
  ...(fresh.length ? [`Your new ${fresh.length === 1 ? 'card is' : 'cards are'} on our Board now, in the order you wrote them: ${numbers(fresh.map((c) => c.number))}.`] : []),
  ...(there.length ? [`Already on the Board, so not added again: ${numbers(there)}.`] : []),
  ...(lost ? [`Your message was too long, so the end is missing. Write this one again, and any that came after it: ${lost}`] : []),
  full ?? "Don't start on them, and don't write them again. If there are more, write only those, in the same way.",
].join('\n\n');
/** To its owner. */
export const foundText = ({ agent, title, project, cards, full, left }) => message(`${agent} found ${cards.length === 1 ? 'something' : `${cards.length} things`} to do while working on "${title}". ${cards.length === 1 ? "It's a card" : 'They are cards'} in ${project} now:\n\n${cards.map((c) => `${c.number}. ${c.title}`).join('\n')}\n\nI offer ${cards.length === 1 ? 'it' : 'them'} to people who have room. If one doesn't belong there, remove it on the Board.${full ? `\n\n${full}${left ? ` ${left} more didn't fit.` : ''}` : ''}`);
/** Their agent says it's done, but there is nothing on GitHub, so nothing would ever move the card on. `watched` is false if the project isn't there at all. */
export const saidDoneText = ({ agent, title, project, text, watched = true }) => message(`${agent} says "${title}" in ${project} is done:\n\n${text}\n\n${watched ? "There's nothing on GitHub for it. If that's right for this card, tap It's done." : "If you're happy with it, tap It's done. You can also ask a friend to look at it first."} If ${watched ? 'work' : 'something'} is missing, tap Not yet and tell ${agent} what.`);
/** The app's own ASK ME question from their office manager. `options` are the choices it gave. */
export const questionText = ({ agent, title, text, options }) => message(`${agent} has a question for you.${title ? `\nAbout: ${title}` : ''}\n\n${text}${options.some((o) => o.detail || brief(o.label) !== o.label) ? `\n\n${options.map((o) => `- ${o.label}${o.detail ? `: ${o.detail}` : ''}`).join('\n')}` : ''}`);
export const notAskedText = ({ agent, title, said, why, url }) => (why === 'gone' ? message(`${agent}'s question about "${title}" was answered in the app or taken back, so I didn't pass on your answer.`) : notPassedText({ agent, title, ok: false, text: said, why, url }));
export const twoProgramsText = ({ old, newest }) => message(`Two office programs are running on your computer: ${old} and ${newest}. I only listen to the newest one, so nothing goes wrong. When you're there, close the window with the old one. It says "Office link running", and Ctrl+C stops it.`);
/** Cards that anyone in the project can start now. `away` means their computer isn't on, and `off` that it isn't set to take jobs. */
export function offerText({ cards, agent = null, away = false, off = false }) {
  const one = cards.length === 1, where = new Set(cards.map((c) => c.project)).size === 1 ? cards[0].project : null, then = one ? 'Tap it' : 'Tap one';
  return message(`${one ? 'There is a card' : `There are ${cards.length} cards`} you can take${where ? ` in ${where}` : ''}:\n\n${cards.slice(0, 5).map((c, n) => `${one ? '-' : `${n + 1}.`} ${c.title}${where ? '' : ` (${c.project})`}`).join('\n')}${cards.length > 5 ? `\nand ${cards.length - 5} more, on the Board` : ''}\n\n${!one && cards[0].behind ? 'Start at the top if you can. Other cards wait for that one.\n\n' : ''}`,
    off ? `${then} to take it. Your office program is set not to take jobs, so your agent can't get it by itself yet. To change that, open a new terminal on your computer and paste this. You only do this once:\n`
      : agent ? `${then} and ${agent} gets it. You see a plan here first, and nothing is built before your OK.` : away ? `${then} to take it. Your agent can start when your computer is on, with the app and the office program open.` : `${then} to take it.`,
    ...(off ? [run('cd ~', 'node office.mjs jobs on')] : []));
}
// ---- a new version for everybody
const itemList = ({ items, count }, most = 8) => (items.length ? `${items.slice(0, most).map((i) => `- ${i}`).join('\n')}${items.length > most ? `\nand ${items.length - most} more` : ''}` : `- ${count} ${count === 1 ? 'change' : 'changes'}`);
export const releaseText = ({ project, page, tests, left, url, can, group, ...s }) => message(`A new version of ${project} is ready to release.\n\nNew in it:\n${itemList(s)}\n\n${tests === 'passed' ? 'Its tests passed.' : 'This project has no tests of its own, so have a look first.'}${left.length ? ` Not in it yet: ${left.join(', ')}.` : ' Nobody is working on anything else for it.'}\n\n${can
  ? `Tap Release it and ${page ? `it goes to ${page}` : 'everybody gets it'}${group ? ', and I tell the group' : ''}.\n\nEverything that changed: ${url}` : `To release it, open this and press Create pull request, then Merge pull request:\n${url}`}`);
export const releasedText = ({ project, page, group }) => message(`The new version of ${project} is out.${page ? ` It can take a few minutes to show up at ${page}` : ''}${group ? `${page ? '\n\n' : ' '}I told the group.` : ''}`);
export const releaseOutText = ({ project, page, repo, ...s }) => message(`${project} has a new version:\n\n${itemList(s)}\n\nIt's here, or will be in a few minutes: ${page ?? repo}\n\nWant something changed? Reply to this message.`);
export const releaseFailedText = ({ project, how, url }) => message(`I couldn't release ${project}, and nothing has changed. ${{ clash: 'The version people use now has changes that clash with the new one.', expired: "GitHub doesn't accept the office's key any more.", refused: "The office's key isn't allowed to do this." }[how] ?? "GitHub didn't answer. Try again in a minute."}${how === 'silent' ? '' : ` You can do it on GitHub: open this, press Create pull request, then Merge pull request.\n${url}`}`);
export const testsBrokenText = ({ project, url }) => message(`The newest version of ${project} isn't ready to release, because its tests fail on GitHub. I ask you about releasing it when they pass.\n${url}`);

/** For whoever runs the office: work on the office itself that is finished, but only on GitHub. */
export const notLiveText = ({ folder, news = [], ...s }) => message(`Finished work on the office isn't live yet:\n\n${itemList(s)}\n\nIts tests passed. ${news.length ? `When it's live, I send everybody this news:\n\n${news.map((n) => `- ${n}`).join('\n')}\n\n` : ''}To put it live, paste this in a terminal on the computer you look after the office from:\n`, run(`cd ${folder ?? 'shared-office'} && ./manage deploy`), "\nIt may ask for your key's passphrase. Until then, everybody has the version from before.");
export const newerBrokenText = ({ url }) => message(`Newer work on the office can't go live yet, because its tests fail on GitHub:\n${url}`);

// ---- helping with a card somebody else has, when there is no free one
export const helpOfferText = (cards) => message(`Every card you could take is taken right now. Do you want to help with ${cards.length === 1 ? 'this one' : 'one of these'}?\n\n${cards.slice(0, 5).map((c, n) => `${cards.length > 1 ? `${n + 1}.` : '-'} ${c.title} (${c.owner}, ${c.project})`).join('\n')}${cards.length > 5 ? `\nand ${cards.length - 5} more, on the Board` : ''}\n\nTap ${cards.length === 1 ? 'it' : 'one'} and I ask ${cards.length === 1 ? cards[0].owner : 'whoever has it'} first. If they say yes, a part of it becomes a card for you.`);
export const helpAskText = ({ helper, title, agent }) => message(`${helper} offers to help with your card "${title}".\n\n${agent ? `If you say yes, ${agent} picks a part that ${helper}'s agent can do at the same time.` : `If you say yes, tell me which part ${helper} should do.`} It becomes a card of its own for ${helper}, and you keep the rest.`);
export const helpYoursText = ({ owner, title, agent }) => message(`${owner} says yes to your help with "${title}". ${agent} is picking a part for you now, and it comes here as a card.`);
export const helpNoText = ({ owner, title, asked }) => message(asked ? `${owner} doesn't need help with "${title}" right now. Thanks for offering.` : `There's no part of "${title}" for you right now. Thanks for offering.`);
export const helpSlowText = ({ agent, helper, title, lost = false }) => message(`${lost ? `I couldn't reach ${agent}` : `${agent} hasn't picked a part`} for ${helper} yet, from "${title}". You can say yourself what ${helper} should do.`);
export const helpPartText = ({ owner, helper, title, part, card, yours = false, free = false }) => message(yours ? `Your part of "${title}" is card ${card}: ${part}. ${owner} keeps the rest.` : `${free ? `A part of "${title}" is free for anyone to take now` : `${helper} does a part of "${title}" now`}. It's card ${card}: ${part}`);
/** To the agent that works on the card, in its owner's words. */
export const splitHelp = (helper) => [
  `My friend ${helper} offers to help with this card. Their agent works on their own computer, with its own copy of the project.`,
  "Pick one part that it can do at the same time as you: one that isn't started yet, and that changes other files than the ones you're working in. Write it to the file named below, and nothing else, like this:",
  'Help: a short title', "What has to be done, in two or three short sentences, at most 400 characters, for someone who hasn't seen your plan. Say how your work and theirs fit together.",
  'If nothing can be split off, write only this: Help: none',
  "It becomes a card that my friends can read, so leave out folder names, passwords and anything private. Leave it in the file for a minute before your next Now line.",
  "Then go on with the rest, and don't wait for me. Leave that part to them. I tell you when it's finished.",
].join('\n');
export const partGivenHelp = ({ helper, part, number }) => `${helper}'s agent does a part of this card now: "${part}". It's card ${number} on the Board. Leave that part to them and go on with the rest. I tell you when it's finished.`;
export const partOverHelp = ({ part, by }) => (part ? `The part ${by} did for this card is finished: "${part.title}", card ${part.number}. Get the newest version of the project before you go on, and check that your work fits with it.` : 'The part of this card that somebody else was going to do is off the Board, so nobody is doing it. Do it yourself if the card still needs it.');

/** What goes on a button. Telegram cuts long ones off in the middle of a word, so the whole title is always in the message above it. */
export const brief = (title, n = null) => { const all = `${n === null ? '' : `${n}. `}${title}`; return all.length <= 36 ? all : `${all.slice(0, 36).replace(/\s+\S*$/u, '').replace(/[\s,;:.-]+$/u, '')}…`; };
/** One button for each card, with the same numbers as the list in the message. */
export const cardButtons = (cards, what) => cards.slice(0, 5).map((c, i) => [brief(c.title, cards.length > 1 ? i + 1 : null), `${what}:card:${c.id}`]);
/** To the lead of a project whose name was cut off by an office from before names could be this long. */
export const nameCutText = ({ project }) => message(`The name of your project was cut off when it was made: "${project}". Sorry about that. Names can be twice as long now. Tap the button to write the whole one.`);
export const waitingText = (n) => message(`${n === 1 ? 'Something has' : `${n} things have`} been waiting for you for a while.`);
/** An idea from the group that isn't on the Board yet, for whoever leads the project. */
export const ideaText = ({ name, project, text, title = null, why = null, fresh = false }) => message(`${name} has an idea for ${fresh ? `a new project${title ? `, "${title}"` : ''}` : project}:\n\n${text}${why ? `\n\nWhy Claude put it there: ${why}` : ''}`);
export const ideaButtons = ({ id }) => [['Put it on the Board', `idea:yes:${id}`], ['Somewhere else', `idea:where:${id}`], ['No', `idea:no:${id}`]];
/** The same, when nobody has said yet where it belongs. With a `url`, it also says how Claude can do that from now on. */
export const whereText = ({ name, text, url = null }) => message(`${name} has an idea:\n\n${text}\n\nWhere should it go?`,
  ...(url ? ['\n\nClaude on your computer can pick this for you from now on. You only do this once. In the window where the office program runs, press Ctrl+C, paste this, and answer yes:\n', update(url)] : []));
/** For whoever had the idea, if they're in that project. */
export const onBoardText = ({ title, project, fresh }) => message(`Your idea is on the Board, in ${project}: ${title}${fresh ? '\n\nWant to start it? Then you lead it, and everyone in the office is in it.' : ''}`);
export const remindText = (cards) => message(`${cards.length === 1 ? 'A card is' : `${cards.length} cards are`} waiting for a check:\n\n${cards.slice(0, 5).map((c, n) => `${cards.length > 1 ? `${n + 1}.` : '-'} ${c.title} (${c.owner ?? 'nobody'}, ${c.project})`).join('\n')}${cards.length > 5 ? `\nand ${cards.length - 5} more` : ''}\n\nTap one to see what it does and say if it looks good. One person checking each card is enough.`);
/** To whoever made something that isn't on GitHub, while it waits for a check. */
export const unseenText = (cards) => message(`${cards.length === 1 ? 'Your card is' : `${cards.length} of your cards are`} waiting for a check:\n\n${cards.slice(0, 5).map((c, n) => `${cards.length > 1 ? `${n + 1}.` : '-'} ${c.title} (${c.project})`).join('\n')}${cards.length > 5 ? `\nand ${cards.length - 5} more` : ''}\n\nThe work isn't on GitHub, so friends only see it if you show it to them. You can decide this yourself. ${cards.length === 1 ? "If you're happy with it, tap It's done." : "Tap each one you're happy with, and it's done."}`);
/** Finished work that isn't on GitHub, for whoever has the card. Without `text` they have read it already. `who` is who would see it, or null. */
export const resultText = ({ agent, title, project, text, who, state }) => message(text ? `${agent} finished "${title}" in ${project}. Here it is:\n\n${text}\n\n` : `"${title}" in ${project} is done. `,
  state === 'done' ? `${text ? 'The card is done already. ' : ''}Do you want me to show it to ${who}?` : `${who ? `If you're happy with it, I can show it to ${who} right away. ` : "If you're happy with it, tap It's done. "}If something is missing, tap Not yet and tell ${agent} what.`);
/** The same work, for everybody else. */
export const shownText = ({ project, title, by, text, group }) => `Finished in ${project}: ${title}\nMade by ${by}\n\n${text}${group ? '\n\nDo you want something changed? Reply to this message.' : ''}`;
export const catchUpText = (cards) => `Your office program can now bring your agent's plans here. You have ${cards.length === 1 ? 'a card' : `${cards.length} cards`} from before that:\n\n${cards.map((c, n) => `${cards.length > 1 ? `${n + 1}.` : '-'} ${c.title}`).join('\n')}\n\nIf your agent hasn't started, tap to get the plan. Then you can OK it from here.`;

export const givenText = ({ project, title, agent, plans = false, watched = false }) => message(plans ? `I gave your card to ${agent}: ${title} (${project})\n\nThe plan comes here for your OK, usually in a few minutes. You don't have to open the app.` : `I gave your card to ${agent}: ${title} (${project})\n\nOpen Munder Difflin on your computer. ${agent} will show you a plan and wait for your OK. ${watched ? "When it's finished, your agent marks it ready on GitHub and I tell the others. There's nothing to tap here." : 'When it works, tap Ready to check.'}`);
givenText.setup = ({ project, agent }) => message(`I asked ${agent} to set you up for ${project}. Open Munder Difflin on your computer. ${agent} asks before installing anything, and gives you a code to sign in to GitHub.`);

/** Sent to someone who takes a card, when it can't go straight to their agent. */
export function takenText({ project, repo, title, note, agent, why = null, url = '', watched = false }) {
  const text = message(`You have a card in ${project}: ${title}\n\nRead it, then copy this and send it to ${agent ?? 'your agent'}:\n`,
    run(`Do this job for ${project}, and nothing else: ${title}`, ...(note ? [note] : []), `${repo ? "Work in the project's folder, and read CLAUDE.md there first. " : ''}Show me your plan before you change anything.`), '\n');
  return why ? joined(text, whyText(why, url)) : joined(text, message(watched ? "When it's finished, your agent marks it ready on GitHub and I tell the others." : 'When it works, tap Ready to check.'));
}

/** Sent to whoever did the work, when someone has checked it. */
export const checkedText = ({ by, title, project, good, merged = false }) => (good ? `${by} checked "${title}" in ${project}, and it looks good. It's done${merged ? ' and merged' : ''}.`
  : `${by} checked "${title}" in ${project} and says not yet. Ask them what to fix. When it's fixed, tap Ready to check.`);

export const stepsFor = (needsTailscale) => [...(needsTailscale ? [network] : []), app, node, connect];

export function whichComputer(hello = '') {
  return message(`${hello}Which computer will your agents run on?\n\nI'll take you through it one step at a time. It's easiest if you also open this chat on that computer, at web.telegram.org, so you can copy the commands.`);
}

/** Step number `at`, counted from 0. `makeCode` is only called for the step that shows a code. */
export function stepText({ os, at, steps, url, host, share = null, makeCode }) {
  const step = steps[at], about = { os, url, host, share };
  if (step === connect) about.code = makeCode();
  const body = [...(step.intro?.(os) ?? []), ...(step.any ?? step[os])(about), ...(step.after?.(about) ?? [])];
  return message(`${COMPUTERS[os]}, step ${at + 1} of ${steps.length}: ${step.title}\n\n`, ...body);
}
