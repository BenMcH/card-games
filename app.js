import { initSoundControl, initHapticsControl, initThemeControl } from './games/feedback.js?v=9';

const classics = () => import('./games/classics.js?v=9');
const patience = () => import('./games/patience.js?v=9');
const bots = () => import('./games/bots.js?v=9');
const trash = () => import('./games/trash.js?v=9');
const rummyRelay = () => import('./games/rummy-relay.js?v=9');
const blackjack = () => import('./games/blackjack.js?v=9');
const family = () => import('./games/family.js?v=9');

const games = [
  { id: 'klondike', name: 'Solitaire', style: 'fern', symbol: '♠', rank: 'K', tag: 'Klondike',
    description: 'The familiar seven columns. Build each suit from ace to king.', module: classics, mount: 'mountKlondike', rules: 'klondikeRules' },
  { id: 'spider', name: 'Spider Solitaire', style: 'plum', symbol: '♣', rank: 'Q',
    description: 'Build complete runs from king to ace across ten columns.', module: patience, mount: 'mountSpider', rules: 'spiderRules' },
  { id: 'freecell', name: 'FreeCell', style: 'ink', symbol: '♦', rank: 'A',
    description: 'See every card and use four open cells to untangle the deal.', module: classics, mount: 'mountFreeCell', rules: 'freecellRules' },
  { id: 'pyramid', name: 'Pyramid', style: 'clay', symbol: '♦', rank: '7',
    description: 'Pair cards that add to 13 to take down the pyramid.', module: patience, mount: 'mountPyramid', rules: 'pyramidRules' },
  { id: 'tripeaks', name: 'TriPeaks', style: 'fern', symbol: '♠', rank: 'J',
    description: 'Clear three peaks by stepping one rank up or down.', module: patience, mount: 'mountTripeaks', rules: 'tripeaksRules' },
  { id: 'crazy-eights', name: 'Crazy Eights', style: 'clay', symbol: '♣', rank: '8', tag: '1 computer opponent', bot: true,
    description: 'Match rank or suit, play wild eights, and empty your hand first.', module: bots, mount: 'mountCrazyEights', rules: 'crazyEightsRules' },
  { id: 'hearts', name: 'Hearts', style: 'plum', symbol: '♥', rank: 'Q', tag: '3 computer opponents', bot: true,
    description: 'Keep your score low and watch out for the queen of spades.', module: bots, mount: 'mountHearts', rules: 'heartsRules' },
  { id: 'gin', name: 'Gin Rummy', style: 'ink', symbol: '♣', rank: 'J', tag: '1 computer opponent', bot: true,
    description: 'Make sets and runs, then knock before your opponent.', module: () => import('./games/gin.js?v=9'), mount: 'mountGin', rules: 'ginRules' },
  { id: 'trash', name: 'Trash', style: 'fern', symbol: '♠', rank: 'A', tag: '1 computer opponent', bot: true,
    description: 'Fill your Ace-to-Ten layout, then shrink it hand by hand.', module: trash, mount: 'mountTrash', rules: 'trashRules' },
  { id: 'rummy-relay', name: 'Rummy Relay', style: 'plum', symbol: '♦', rank: '8', tag: '1 computer opponent', bot: true,
    description: 'Draw, claim an open contract, and race to three.', module: rummyRelay, mount: 'mountRummyRelay', rules: 'rummyRelayRules' },
  { id: 'blackjack', name: 'Blackjack', style: 'clay', symbol: '♥', rank: 'A', tag: '1 computer dealer', bot: true,
    description: 'Build the closest hand to 21 without going bust.', module: blackjack, mount: 'mountBlackjack', rules: 'blackjackRules' },
  { id: 'go-fish', name: 'Go Fish', style: 'ink', symbol: '♠', rank: '7', tag: '1 computer opponent', bot: true,
    description: 'Ask for ranks, collect books, and finish with the most.', module: family, mount: 'mountGoFish', rules: 'goFishRules' },
  { id: 'old-maid', name: 'Old Maid', style: 'clay', symbol: '♥', rank: 'Q', tag: '1 computer opponent', bot: true,
    description: 'Draw cards, discard pairs, and avoid the last queen.', module: family, mount: 'mountOldMaid', rules: 'oldMaidRules' },
  { id: 'war', name: 'War', style: 'plum', symbol: '♣', rank: 'A', tag: '1 computer opponent', bot: true,
    description: 'Flip cards, win battles, and take the whole deck.', module: family, mount: 'mountWar', rules: 'warRules' },
];

const main = document.querySelector('#main');
const dialog = document.querySelector('#dialog');
const dialogTitle = document.querySelector('#dialog-title');
const dialogBody = document.querySelector('#dialog-body');
const installButton = document.querySelector('#install');
initSoundControl(document.querySelector('#sound-toggle'));
initHapticsControl(document.querySelector('#haptics-toggle'));
initThemeControl(document.querySelector('#theme-select'));
let installPrompt;
let filter = 'all';
let cleanup;
let navigation = 0;
let storageError = false;

function read(id) {
  try {
    return JSON.parse(localStorage.getItem(`card-table:game:${id}`)) ?? {};
  } catch {
    return {};
  }
}

function save(id, value) {
  try {
    localStorage.setItem(`card-table:game:${id}`, JSON.stringify(value));
  } catch {
    storageError = true;
  }
}

function showDialog(title, content) {
  dialogTitle.textContent = title;
  dialogBody.replaceChildren(content);
  if (!dialog.open) dialog.showModal();
}

function paragraphs(lines) {
  const content = document.createDocumentFragment();
  for (const line of lines) {
    const paragraph = document.createElement('p');
    paragraph.textContent = line;
    content.append(paragraph);
  }
  return content;
}

function confirmNew(callback, won) {
  if (won) {
    callback();
    return;
  }
  const content = paragraphs(['Starting a new game replaces your current deal.']);
  const actions = document.createElement('form');
  actions.method = 'dialog';
  actions.className = 'dialog-actions';
  actions.innerHTML = '<button class="secondary" value="cancel" autofocus>Keep playing</button><button class="primary" value="new">New game</button>';
  const onClose = () => { if (dialog.returnValue === 'new') callback(); };
  dialog.returnValue = '';
  dialog.addEventListener('close', onClose, { once: true });
  content.append(actions);
  showDialog('Start a fresh deal?', content);
}

function tile(game) {
  const saved = read(game.id);
  const inProgress = saved.snapshot && !saved.won;
  const detail = inProgress
    ? '<span class="tile-resume">In progress</span>'
    : game.tag ? `<span class="tile-tag">${game.tag}</span>` : '';
  return `<a class="game-tile ${game.style}" href="#/${game.id}">
    <span class="tile-top">
      <span class="tile-art" aria-hidden="true">
        <span class="tile-back"></span><span class="tile-face"><b>${game.rank}</b><span>${game.symbol}</span></span>
      </span>
      <span class="tile-arrow" aria-hidden="true">→</span>
    </span>
    <strong class="tile-title">${game.name}</strong>
    <span class="tile-description">${game.description}</span>
    ${detail}
  </a>`;
}

function lobby() {
  document.title = 'Card Table · Classic card games';
  const recent = games.filter(game => {
    const record = read(game.id);
    return record.snapshot && !record.won;
  }).sort((a, b) => read(b.id).updated - read(a.id).updated)[0];

  main.innerHTML = `
    <section class="hero" aria-labelledby="home-heading">
      <div class="hero-copy">
        <h1 id="home-heading">Pull up a chair.</h1>
        <p>Fourteen card games to play on your own or against the computer.</p>
        <a class="primary hero-button" href="#/${recent?.id ?? 'klondike'}">${recent ? `Resume ${recent.name}` : 'Play Solitaire'} <span aria-hidden="true">→</span></a>
      </div>
      <img class="hero-art" src="./assets/card-table.webp" alt="" width="1140" height="760" fetchpriority="high">
    </section>
    <section class="catalog" aria-labelledby="catalog-heading">
      <div class="catalog-head">
        <h2 id="catalog-heading">Choose a game</h2>
        <div class="filters" role="group" aria-label="Filter games">
          <button type="button" data-filter="all">All games</button>
          <button type="button" data-filter="solo">Solitaire</button>
          <button type="button" data-filter="bot">Play a bot</button>
        </div>
      </div>
      <div class="game-grid"></div>
    </section>`;

  const filters = [...main.querySelectorAll('[data-filter]')];
  const grid = main.querySelector('.game-grid');
  function updateGrid() {
    grid.innerHTML = games.filter(game => filter === 'all' || Boolean(game.bot) === (filter === 'bot')).map(tile).join('');
    for (const button of filters) button.setAttribute('aria-pressed', String(button.dataset.filter === filter));
  }
  for (const button of filters) button.addEventListener('click', () => {
    filter = button.dataset.filter;
    updateGrid();
  });
  updateGrid();
}

async function openGame(game, token) {
  document.title = `${game.name} · Card Table`;
  main.innerHTML = `
    <section class="game-view" aria-labelledby="game-heading">
      <a href="#/" class="back"><span aria-hidden="true">‹</span> All games</a>
      <div class="game-head">
        <h1 id="game-heading">${game.name}</h1>
        <button type="button" class="secondary rules-button">How to play</button>
      </div>
      <div class="game-table">
        <div class="game-toolbar" role="group" aria-label="Game controls">
          <button type="button" data-action="undo" hidden><span aria-hidden="true">↶</span> <span>Undo</span></button>
          <button type="button" data-action="hint" hidden><span>Hint</span></button>
          <button type="button" data-action="new" hidden><span>New game</span></button>
        </div>
        <div id="game-status" role="status" aria-atomic="true"></div>
        <div id="game-board" aria-label="${game.name} board"></div>
      </div>
      <p class="save-note" hidden>Your browser couldn’t save this game on this device.</p>
    </section>`;

  const host = main.querySelector('#game-board');
  const status = main.querySelector('#game-status');
  const note = main.querySelector('.save-note');
  const rulesButton = main.querySelector('.rules-button');
  rulesButton.disabled = true;
  let record = read(game.id);
  const paintStatus = message => {
    if (token !== navigation) return;
    status.textContent = message;
    note.hidden = !storageError;
  };

  try {
    const module = await game.module();
    if (token !== navigation) return;
    rulesButton.disabled = false;
    rulesButton.addEventListener('click', () => showDialog(`How to play ${game.name}`, paragraphs(module[game.rules])));
    cleanup = module[game.mount](host, {
      load: () => record.snapshot ?? null,
      begin: () => {
        if (token === navigation) record = { ...record, won: false };
      },
      save: snapshot => {
        if (token !== navigation) return;
        record = { ...record, snapshot, updated: Date.now() };
        save(game.id, record);
        note.hidden = !storageError;
      },
      announce: message => paintStatus(message),
      win: message => {
        if (token !== navigation) return;
        record = { ...record, won: true };
        save(game.id, record);
        paintStatus(message || 'You win!');
      },
      on: (action, callback) => {
        const button = main.querySelector(`[data-action="${action}"]`);
        button.hidden = false;
        button.onclick = () => {
          if (action !== 'new') {
            callback();
            if (action === 'undo' && record.won) {
              record = { ...record, won: false };
              save(game.id, record);
            }
            return;
          }
          confirmNew(() => {
            record = { ...record, won: false };
            paintStatus('');
            callback();
          }, record.won);
        };
      },
    });
  } catch (error) {
    console.error(error);
    paintStatus('This game couldn’t load. Try reloading the page.');
  }
}

function route(focus = true) {
  if (dialog.open) {
    dialog.returnValue = '';
    dialog.close();
  }
  if (typeof cleanup === 'function') cleanup();
  cleanup = undefined;
  const token = ++navigation;
  const id = location.hash.startsWith('#/') ? location.hash.slice(2) : '';
  const game = games.find(item => item.id === id);
  if (game) openGame(game, token);
  else lobby();
  if (focus) main.focus();
  window.scrollTo(0, 0);
}

window.addEventListener('hashchange', () => route());
document.querySelector('.skip').addEventListener('click', event => {
  event.preventDefault();
  main.focus();
});
window.addEventListener('beforeinstallprompt', event => {
  event.preventDefault();
  installPrompt = event;
});
installButton.addEventListener('click', async () => {
  if (installPrompt) {
    const prompt = installPrompt;
    installPrompt = undefined;
    await prompt.prompt();
    return;
  }
  showDialog('Add Card Table to your home screen', paragraphs([
    'On iPhone or iPad, open Card Table in Safari. Tap Share, then Add to Home Screen.',
    'On Android, open the Chrome menu and choose Add to Home screen or Install app.',
    'On a computer, look for Install in your browser’s address bar or menu.',
  ]));
});
route(false);

if ('serviceWorker' in navigator) {
  navigator.serviceWorker.register('./sw.js').catch(error => console.warn('Offline setup failed', error));
}
