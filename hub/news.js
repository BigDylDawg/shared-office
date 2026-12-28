// What's new, for people who are already in the office. When the hub starts with news nobody has been told about,
// the bot sends it to everyone, once.
//
// Work on a card brings its own news, in a file with the card's number: news/card-3.txt, a line for each thing. So two cards never clash.
//
// The numbered list is for everything else, and for news with steps to follow. Put a new entry at the end with the next number.
// An entry there can also have `then`: text, and UPDATE for the commands that update the office program.
// Either way, keep it to things people will notice.
import { readFileSync, readdirSync } from 'node:fs';
import { olderThan } from './jobs.js';
import { message, update } from './setup.js';
import { cleanText } from './store.js';

const UPDATE = Symbol('update');

export const NEWS = [
  { id: 1, items: [
    'Added to a project? I\'ll send you one message to pass to Michael, and he sets everything up for you.',
    'Taking a card on the board? I\'ll send you the job, ready to hand to your agent.',
    'Want a different name in the office? Send me /name and the new one.',
  ] },
  { id: 2, items: [
    'Cards you take on the board can go straight to your agent. No more copying. You still see a plan first.',
    'The Board is easier to read. What\'s being worked on is at the top, and long details fold up.',
  ], then: [
    'To turn on the first one, find the window on your computer where the office program is running. Press Ctrl+C there, then paste this:\n',
    UPDATE,
    '\nIt asks you one question. Answer yes.',
  ] },
  { id: 3, items: ['When someone\'s card is ready to check, I\'ll tell everyone else in the project, with a message for your agent.'] },
  { id: 4, items: [
    'Nothing to copy any more. My messages have a button that sends the job to your agent, and if something is in the way, I tell you how to fix it.',
    'You can press Ready to check, Looks good and Not yet right here in this chat.',
    'When your agent marks its work ready on GitHub, I move your card for you. The first time, I ask if it\'s yours.',
    'When Michael gives work to a temp, the temp shows up in your wing, so you don\'t look idle.',
  ], then: [
    'For the temps, and to stop copying jobs, update the office program, even if you did it earlier today. In the window where it runs, press Ctrl+C, then paste this. If it asks a question, answer yes:\n',
    UPDATE,
  ] },
  { id: 5, items: [
    'Checking a friend\'s card? I now tell you what it does, right here. Tap Have Claude read it for a second opinion, and the answer comes back to this chat. You don\'t have to open the app.',
    'It uses Claude Code on your computer, on your own plan, with no way to run or change anything.',
  ], then: [
    'For that button, update the office program once more. Press Ctrl+C in every window where it runs, then paste this in one of them. If it asks a question, answer yes:\n',
    UPDATE,
  ] },
  { id: 6, items: [
    'Bird War now tests your work by itself. Each time your agent sends work to GitHub, the tests run there.',
    'If they fail, I tell you before anyone else has to look. When a card is ready to check, I say if its tests passed.',
    "There's nothing to install or update for this.",
  ] },
  { id: 7, items: [
    "Your agent's plan for a card now comes to this chat. Tap OK and it starts. You don't have to open the app.",
    'After your OK it does the whole card by itself. If it gets stuck, it asks you here.',
    'Ready to check is gone from the Board for projects on GitHub, because I move those cards by myself.',
  ], then: [
    'For the plans, update the office program. Press Ctrl+C in every window where it runs, then paste this in one of them:\n',
    UPDATE,
  ] },
  { id: 8, items: [
    'Every card on the Board now says what happens next and whose turn it is. If it\'s yours, that line stands out.',
    "Checking is now called Waiting for a friend's check. When a friend finishes a card, I ask you here, and one of you taps Looks good or Not yet.",
    'If cards wait for a check for more than a few hours, I remind you, once a day at most.',
    'Whoever hosts the office can now merge their own cards in projects they lead without waiting for a friend. The tests have to pass and Claude has to approve the work first.',
    "There's nothing to install or update for this.",
  ] },
  { id: 9, items: [
    'The Floor now says what each office is working on. Tap a wing for the details: how far each card is, the latest from the agent, and a link to the work. /floor gets you there.',
    "You only see cards from projects you're in. While an agent builds a card, it writes the short lines itself, for the friends in that project. If you'd rather not have that, tell your agent to stop writing them.",
    "There's nothing to install or update for this.",
  ] },
  { id: 10, items: [
    'You now decide about your own cards. When your agent has finished one and its tests passed, Claude on your computer reads it, and you get a button here to add it to the project. If Claude has doubts, I ask the others.',
    'When a card had to wait for another one, its agent now starts by itself as soon as that one is finished.',
    "Send /waiting to see everything that's waiting for you, with buttons.",
    "There's nothing to install or update for this.",
  ] },
  { id: 11, items: [
    'Your office manager\'s own questions (ASK ME in the app) can come to this chat now, with its choices as buttons. Only you see them.',
  ], then: [
    'If you want that, update the office program. Press Ctrl+C in every window where it runs, paste this in one of them, and answer yes:\n',
    UPDATE,
  ] },
  { id: 12, items: [
    'The office has moved into one big room, the look the group voted for. Send /floor to see it.',
    'Where someone is tells you what they do: at the desk is working, by the coffee is idle, in line at the hub is stuck. A red mark on a wing\'s sign means an agent there needs its owner.',
    "There's nothing to install or update for this.",
  ] },
  { id: 13, items: [
    'You can ask the group for ideas for a project you lead: send me /ideas. People answer by replying to my message, and what they suggest becomes cards on the Board.',
  ] },
  { id: 14, items: [
    'When you suggest something in the group, Claude now finds the right project for it. It can also say it\'s something new.',
    'Ideas for something new are on their own board, "New projects". Everyone in the office sees it. Tap Make it a project on one, and you lead it.',
    'The Board shows how many cards are open in each project, and opens on the newest one. A card in the wrong place can be moved.',
    "There's nothing to install or update for this.",
  ] },
  { id: 15, items: [
    'To change something or suggest something, reply to any of my messages in the group. It finds its way to the right project, and Claude leaves out what is just chat.',
    'When your office program is too old for something new, I send you the steps to update it here.',
  ] },
  { id: 16, items: [
    "You don't have to look at the Board for work any more. When there are cards you can take, I send them here, and one tap gives a card to your agent.",
    'Cards are now in the order to take them, here and on the Board. What other cards wait for is at the top.',
    'I ask whoever has no card at the moment, and whoever has done the most so far comes last. Send /waiting to see the free cards yourself.',
    "There's nothing to install or update for this.",
  ] },
  { id: 17, items: [
    'When every card is taken, you can offer to help with one. I ask whoever has it first. If they say yes, their agent picks a part, and it becomes a card for you.',
    "I send that offer here when you have nothing to do. It's also on the Board and in /waiting.",
    "Someone with more temps than desks now borrows a wing nobody uses. The sign says whose temps they are.",
    "There's nothing to install or update for this.",
  ] },
  { id: 18, items: [
    'When a new version of a project is ready for everybody, I ask whoever leads it. One tap releases it, and then I tell the group what is new and where to find it.',
    "There's nothing to install or update for this.",
  ] },
  { id: 19, items: [
    'Long titles are no longer cut off. That goes for project names, the notes on the Floor and my messages here. Thanks for telling us.',
    'You can rename a project you lead: on the Board, under Manage this project.',
  ] },
  { id: 20, items: [
    'When an agent finds a problem or more work, it can put that on the Board as a new card. I offer those to whoever has room, so there is more to pick from.',
    "When an agent says its card is done, I ask whoever has the card if that's right. Now I also do that in projects that aren't on GitHub.",
    "There's nothing to install or update for this.",
  ] },
  { id: 21, items: [
    'I now offer free cards to everybody who can do them, also when you already have a card in Doing. Take as many as you like.',
    'A project that has everybody in it now adds people who join the office by itself. Whoever leads a project can change that on the Board, under Manage this project.',
  ] },
  { id: 22, items: ['/board now gives you a button for each of your projects. Tap one to see its cards, with no name to type.'] },
  { id: 23, items: ["On the Floor, click the board in the picture to see your projects' cards right there. Click a card to see how far it is. The full Board is still where you add and move cards."] },
  { id: 24, items: ['Cards get stuck less. When work is merged on GitHub, its card goes to Done by itself.', "If a project isn't on GitHub, whoever made the work can say it's done. The bot asks you, with a button.", 'The daily reminder now shows what is waiting, with its buttons, when it is only a few things.'] },
  { id: 25, items: ["You can now read finished work that isn't on GitHub, such as a write-up. The bot sends it to whoever has the card first. One tap says it's done and shows it to the group."] },
];

/** What each version of the office program added, for people who have an older one. Only what they'll notice. */
export const PROGRAM = [
  { version: '0.5.0', text: "Your agent's plans come to this chat, and your OK here starts the work. You don't have to open the app." },
  { version: '0.7.0', text: "Your office manager's own questions can come to this chat too, with the choices as buttons. Only you see them." },
  { version: '0.8.0', text: 'When you ask the group for ideas with /ideas, Claude on your computer finds the right project for each one.' },
];
/** For someone whose office program is older than the newest one. */
export function outdatedMessage({ has, newest, url, again = false }) {
  const gets = PROGRAM.filter((p) => olderThan(has, p.version)).map((p) => `- ${p.text}`);
  return message(`${again ? 'Your office program is still an old one' : 'There is a newer office program for your computer'}. You have ${has}, and the newest is ${newest}.${gets.length ? ` With it:\n\n${gets.join('\n')}` : ''}\n\nPress Ctrl+C in every window where it runs, then paste this in one of them. If it asks a question, yes turns the new part on:\n`, update(url), again ? "\nI won't remind you about this one again." : '');
}

const CARD = /^card-(\d{1,4})(?:-[a-z\d-]{1,60})?\.txt$/;
export const NEWS_FOLDER = new URL('./news/', import.meta.url), LINES = 3, LETTERS = 250; // what a card's news may be. The tests hold every file to it
/** Whether this file, by its name, is a card's news. */
export const isCardNews = (file) => CARD.test(file);
export const newsLines = (text) => text.split('\n').map((l) => cleanText(l.replace(/^\s*[-*]\s+/, ''), LETTERS)).filter(Boolean).slice(0, LINES);
/** The news that came with cards, by the cards' numbers: [{ file, items }]. */
export function cardNews(folder = NEWS_FOLDER) {
  let files; try { files = readdirSync(folder).filter(isCardNews); } catch { return []; } // no card has brought any yet
  const number = (file) => Number(CARD.exec(file)[1]);
  return files.sort((a, b) => number(a) - number(b) || (a < b ? -1 : 1)).map((file) => ({ file, items: newsLines(readFileSync(new URL(file, folder), 'utf8')) })).filter((e) => e.items.length);
}

const FITS = 2800; // letters. Telegram takes 4096, and the steps to update and who got it have to fit too
/** A message ready to send. `lead` goes in front of it. An office that is far behind hears the newest, as much as fits. */
export function newsMessage(entries, url = '', lead = '') {
  const last = entries.findLast((e) => e.then), then = last ? ['\n\n', ...last.then.map((part) => (part === UPDATE ? update(url) : part))] : []; // two sets of the same steps would only confuse
  const all = entries.flatMap((e) => e.items).map((i) => `- ${i}`), from = all.findLastIndex((_, i) => all.slice(i).join('\n').length > FITS) + 1;
  return message(`${lead}New in the office:\n\n${all.slice(from).join('\n')}`, ...then);
}
