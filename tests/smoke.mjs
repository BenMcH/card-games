import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { dirname, extname, resolve, sep } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { test, before, after } from 'node:test';
import axe from 'axe-core';

const project = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const playwright = process.env.PLAYWRIGHT_MODULE
  ? pathToFileURL(resolve(process.env.PLAYWRIGHT_MODULE))
  : 'playwright-core';
const { chromium } = await import(playwright);
const games = {
  klondike: 'Solitaire',
  spider: 'Spider Solitaire',
  freecell: 'FreeCell',
  pyramid: 'Pyramid',
  tripeaks: 'TriPeaks',
  'crazy-eights': 'Crazy Eights',
  hearts: 'Hearts',
  gin: 'Gin Rummy',
  trash: 'Trash',
  'rummy-relay': 'Rummy Relay',
  blackjack: 'Blackjack',
  'go-fish': 'Go Fish',
  'old-maid': 'Old Maid',
  war: 'War',
};
const prefix = '/card-games/';
const mime = {
  '.html': 'text/html',
  '.js': 'text/javascript',
  '.css': 'text/css',
  '.svg': 'image/svg+xml',
  '.webmanifest': 'application/manifest+json',
  '.png': 'image/png',
  '.webp': 'image/webp',
  '.woff2': 'font/woff2',
};

let browser;
let server;
let base = process.env.PLAY_URL;

before(async () => {
  if (!base) {
    server = createServer(async (req, res) => {
      try {
        const path = decodeURIComponent(new URL(req.url, 'http://localhost').pathname);
        if (!path.startsWith(prefix)) {
          res.writeHead(404).end();
          return;
        }
        const file = resolve(project, path.slice(prefix.length) || 'index.html');
        if (!file.startsWith(project + sep)) {
          res.writeHead(404).end();
          return;
        }
        const content = await readFile(file);
        res.writeHead(200, { 'Content-Type': mime[extname(file)] ?? 'application/octet-stream' }).end(content);
      } catch {
        res.writeHead(404).end();
      }
    });
    await new Promise((accept) => server.listen(0, '127.0.0.1', accept));
    base = `http://127.0.0.1:${server.address().port}${prefix}`;
  }
  base = new URL(base.endsWith('/') ? base : base + '/').href;
  browser = await chromium.launch({ executablePath: process.env.CHROMIUM_EXECUTABLE });
});

after(async () => {
  await browser?.close();
  await new Promise((done) => server ? server.close(done) : done());
});

async function withPage(viewport, run) {
  const context = await browser.newContext({
    viewport,
    isMobile: viewport.width < 500,
    hasTouch: viewport.width < 500,
  });
  context.setDefaultTimeout(5000);
  const page = await context.newPage();
  const errors = [];
  const external = [];
  context.on('request', (request) => {
    if (new URL(request.url()).origin !== new URL(base).origin) external.push(request.url());
  });
  context.on('weberror', (error) => errors.push(error.error().message));
  context.on('response', (response) => {
    if (!response.ok() && response.status() !== 304) {
      errors.push(`${response.status()} ${response.url()}`);
    }
  });
  context.on('console', (message) => {
    if (message.type() === 'error') errors.push(message.text());
  });
  try {
    await run(page, context);
    assert.deepEqual(errors, [], 'Browser errors');
    assert.deepEqual(external, [], 'Third-party requests');
  } finally {
    await context.close();
  }
}

async function openGame(page, slug) {
  await page.goto(`${base}#/${slug}`);
  await page.getByRole('heading', { level: 1, name: games[slug], exact: true }).waitFor({ timeout: 5000 });
  await page.locator('#game-board .playing-card').first().waitFor({ timeout: 5000 });
}

async function fitsViewport(page, label) {
  const dimensions = await page.evaluate(() => ({
    content: document.documentElement.scrollWidth,
    viewport: document.documentElement.clientWidth,
  }));
  assert.ok(dimensions.content <= dimensions.viewport + 1, `${label} overflows: ${JSON.stringify(dimensions)}`);
}

async function snapshot(page, slug) {
  return page.evaluate((key) => JSON.parse(localStorage.getItem(key))?.snapshot, `card-table:game:${slug}`);
}

const snapshot0 = (page) => snapshot(page, page.url().split('#/')[1]);

async function changedSnapshot(page, slug, before) {
  const key = `card-table:game:${slug}`;
  const saved = await page.waitForFunction(({ key, before }) => {
    const value = JSON.parse(localStorage.getItem(key))?.snapshot;
    return value && JSON.stringify(value) !== JSON.stringify(before) ? value : null;
  }, { key, before }, { timeout: 5000 });
  return saved.jsonValue();
}

async function boardSignature(page) {
  return page.locator('#game-board button').evaluateAll((buttons) => buttons.map((button) => ({
    label: button.getAttribute('aria-label') || button.innerText.trim(),
    disabled: button.disabled,
  })));
}

function makeDeck() {
  return ['S', 'H', 'D', 'C'].flatMap((suit) =>
    Array.from({ length: 13 }, (_, index) => ({ id: `0-${suit}-${index + 1}`, rank: index + 1, suit })));
}

function makePool() {
  const cards = makeDeck();
  return {
    take(suit, rank) {
      const index = cards.findIndex((card) => card.suit === suit && card.rank === rank);
      assert.ok(index >= 0, `Fixture card ${suit}-${rank} is available once`);
      return cards.splice(index, 1)[0];
    },
    rest() {
      return cards.slice();
    },
  };
}

function assertFullDeck(cards, label) {
  assert.equal(cards.length, 52, `${label}: 52 cards`);
  assert.equal(new Set(cards.map((card) => card.id)).size, 52, `${label}: unique ids`);
  assert.equal(new Set(cards.map((card) => `${card.suit}-${card.rank}`)).size, 52, `${label}: unique faces`);
}

function trashFixture({ wins = { player: 0, bot: 0 }, playerSlots, botSlots, stockTop = [], discard = [], restToDiscard = false, active = null, phase = 'draw', turn = 'player', starter = 'player', passes = 0, result = null }) {
  const pool = makePool();
  const layout = (specs) => specs.map((spec) => {
    if (Array.isArray(spec)) return { card: pool.take(spec[0], spec[1]), faceUp: false };
    return { card: pool.take(spec.card[0], spec.card[1]), faceUp: Boolean(spec.faceUp) };
  });
  const playerLayout = layout(playerSlots);
  const botLayout = layout(botSlots);
  const discardCards = discard.map(([suit, rank]) => pool.take(suit, rank));
  const top = stockTop.map(([suit, rank]) => pool.take(suit, rank));
  const rest = pool.rest();
  const stock = restToDiscard ? top : [...rest, ...top];
  const discardPile = restToDiscard ? [...rest, ...discardCards] : discardCards;
  return {
    v: 1,
    game: 'trash',
    round: wins.player + wins.bot + 1,
    starter,
    turn,
    phase,
    wins,
    layouts: { player: playerLayout, bot: botLayout },
    stock,
    discard: discardPile,
    active,
    activeFrom: active ? 'stock' : null,
    passes,
    result,
  };
}

function rummyFixture({ round = 1, starter = 'player', turn = 'player', phase = 'draw', playerCards, botCards, discardCard, stockTop = [], takenId = null, drawnId = null, contracts = {}, tiebreak = false, result = null }) {
  const pool = makePool();
  const playerHand = playerCards.map(([suit, rank]) => pool.take(suit, rank));
  const botHand = botCards.map(([suit, rank]) => pool.take(suit, rank));
  const discard = discardCard ? [pool.take(discardCard[0], discardCard[1])] : [];
  const top = stockTop.map(([suit, rank]) => pool.take(suit, rank));
  const stock = [...pool.rest(), ...top];
  const ids = ['stair', 'pairs', 'triple', 'flush'];
  return {
    v: 1,
    game: 'rummy-relay',
    round,
    starter,
    turn,
    phase,
    playerHand,
    botHand,
    stock,
    discard,
    takenId,
    drawnId,
    contracts: ids.map((id) => ({ id, ownedBy: contracts[id] ?? null })),
    tiebreak,
    result,
  };
}

function blackjackFixture({ bankroll = 180, bet = 20, hand: handSpec, dealer: dealerSpec, drawOrder = [], phase = 'player', outcome = null }) {
  const pool = makePool();
  const hand = handSpec.map(([suit, rank]) => pool.take(suit, rank));
  const dealer = dealerSpec.map(([suit, rank]) => pool.take(suit, rank));
  const top = drawOrder.map(([suit, rank]) => pool.take(suit, rank)).reverse();
  const deck = [...pool.rest(), ...top];
  return {
    v: 1,
    game: 'blackjack',
    phase,
    bankroll,
    bet,
    hand,
    dealer,
    deck,
    outcome,
  };
}

async function seedGame(context, slug, snapshot) {
  await context.addInitScript(({ key, snapshot }) => {
    if (!localStorage.getItem(key)) localStorage.setItem(key, JSON.stringify({ snapshot }));
  }, { key: `card-table:game:${slug}`, snapshot });
}

async function seeRules(page) {
  const help = page.getByRole('button', { name: /how to play/i });
  await help.focus();
  await page.keyboard.press('Enter');
  const dialog = page.getByRole('dialog');
  await dialog.waitFor({ timeout: 3000 });
  assert.ok((await dialog.innerText()).trim().length > 70, 'Rules dialog includes game instructions');
  await page.keyboard.press('Escape');
  await dialog.waitFor({ state: 'hidden', timeout: 3000 });
  const focusReturned = await help.evaluate((button) => document.activeElement === button);
  assert.ok(focusReturned, 'Keyboard focus returns to the How to play button');
}

for (const width of [320, 390, 1280]) {
  test(`catalog and every board fit at ${width}px`, async () => {
    await withPage({ width, height: 840 }, async (page) => {
      await page.goto(base);
      await page.locator('h1').waitFor({ timeout: 5000 });
      await fitsViewport(page, 'Home');
      for (const slug of Object.keys(games)) {
        await openGame(page, slug);
        await fitsViewport(page, slug);
        const unnamed = await page.locator('#game-board button').evaluateAll((buttons) =>
          buttons.filter((button) => !(button.getAttribute('aria-label') || button.getAttribute('aria-labelledby') || button.innerText.trim() || button.title)).length);
        assert.equal(unnamed, 0, `${slug}: unnamed buttons`);
        if (width === 390) await seeRules(page);
      }
    });
  });
}

test('the catalog filters and opens a game with the keyboard', async () => {
  await withPage({ width: 390, height: 844 }, async (page) => {
    await page.goto(base);
    const catalog = page.getByRole('region', { name: 'Choose a game' });
    await catalog.waitFor({ timeout: 5000 });
    const links = catalog.getByRole('link');
    assert.equal(await links.count(), Object.keys(games).length);
    await catalog.getByRole('button', { name: 'Solitaire', exact: true }).press('Enter');
    assert.equal(await links.count(), 5);
    await catalog.getByRole('button', { name: 'Play a bot' }).press('Enter');
    assert.equal(await links.count(), 9);
    await links.filter({ hasText: 'Crazy Eights' }).press('Enter');
    await page.locator('#game-board .playing-card').first().waitFor({ timeout: 5000 });
    assert.equal(new URL(page.url()).hash, '#/crazy-eights');
    await page.getByRole('link', { name: 'All games' }).press('Enter');
    await catalog.waitFor({ timeout: 5000 });
  });
});

test('a new Solitaire deal requires confirmation and saves', async () => {
  await withPage({ width: 390, height: 844 }, async (page) => {
    await openGame(page, 'klondike');
    const initial = await snapshot(page, 'klondike');
    assert.ok(initial, 'The initial deal is saved');
    const newGame = page.getByRole('group', { name: 'Game controls' }).getByRole('button', { name: 'New game' });
    const dialog = page.getByRole('dialog');
    await newGame.tap();
    await dialog.getByRole('button', { name: 'Keep playing' }).tap();
    await dialog.waitFor({ state: 'hidden', timeout: 3000 });
    assert.deepEqual(await snapshot(page, 'klondike'), initial);
    await newGame.tap();
    await dialog.getByRole('button', { name: 'New game' }).tap();
    const fresh = await changedSnapshot(page, 'klondike', initial);
    assert.notDeepEqual(fresh, initial);
    const board = await boardSignature(page);
    await page.reload();
    await page.locator('#game-board .playing-card').first().waitFor({ timeout: 5000 });
    assert.deepEqual(await snapshot(page, 'klondike'), fresh);
    assert.deepEqual(await boardSignature(page), board, 'The restored board shows the saved deal');
    await page.getByRole('link', { name: 'All games' }).tap();
    await page.getByRole('link', { name: 'Resume Solitaire' }).waitFor({ timeout: 3000 });
  });
});

test('Solitaire draw-three and FreeCell parking both undo correctly', async () => {
  await withPage({ width: 390, height: 844 }, async (page) => {
    await openGame(page, 'klondike');
    await page.getByRole('button', { name: 'Draw 3 cards at a time' }).tap();
    const klondike = await snapshot(page, 'klondike');
    assert.equal(klondike.state.drawCount, 3);
    await page.getByRole('button', { name: /^stock, \d+ cards remaining/i }).tap();
    const drawn = await changedSnapshot(page, 'klondike', klondike);
    assert.equal(drawn.state.stock.length, klondike.state.stock.length - 3);
    assert.equal(drawn.state.waste.length, klondike.state.waste.length + 3);
    await page.getByRole('button', { name: /Undo/ }).tap();
    assert.deepEqual((await snapshot(page, 'klondike')).state, klondike.state);

    await openGame(page, 'freecell');
    const freecell = await snapshot(page, 'freecell');
    const card = freecell.state.tableau[0].at(-1);
    await page.getByRole('button', { name: /column 1, top card/i }).tap();
    await page.getByRole('button', { name: /^free cell 1, empty/i }).tap();
    const parked = await changedSnapshot(page, 'freecell', freecell);
    assert.equal(parked.state.freeCells[0].id, card.id);
    assert.equal(parked.state.tableau[0].length, freecell.state.tableau[0].length - 1);
    await page.getByRole('button', { name: /Undo/ }).tap();
    assert.deepEqual((await snapshot(page, 'freecell')).state, freecell.state);
  });
});

for (const [slug, drawCount] of Object.entries({ spider: 10, tripeaks: 1 })) {
  test(`${games[slug]} can deal from stock, resume, and undo`, async () => {
    await withPage({ width: 390, height: 844 }, async (page) => {
      await openGame(page, slug);
      const initial = await snapshot(page, slug);
      await page.getByRole('button', { name: /^stock, \d+ cards remaining/i }).tap();
      const dealt = await changedSnapshot(page, slug, initial);
      assert.equal(dealt.stock.length, initial.stock.length - drawCount);
      const board = await boardSignature(page);
      await page.reload();
      await page.locator('#game-board .playing-card').first().waitFor();
      assert.deepEqual(await boardSignature(page), board);
      await page.getByRole('button', { name: /Undo/ }).tap();
      const restored = await snapshot(page, slug);
      assert.deepEqual(restored.stock, initial.stock);
      assert.deepEqual(restored.tableau ?? restored.rows, initial.tableau ?? initial.rows);
    });
  });
}

test('Pyramid restores an exposed King removal and its undo history', async () => {
  await withPage({ width: 390, height: 844 }, async (page, context) => {
    await context.addInitScript(() => {
      const key = 'card-table:game:pyramid';
      if (localStorage.getItem(key)) return;
      const cards = ['S', 'H', 'D', 'C'].flatMap((suit) => Array.from({ length: 13 }, (_, index) => ({
        id: `fixture-${suit}-${index + 1}`, rank: index + 1, suit,
      })));
      // The 22nd card begins the exposed bottom row.
      [cards[21], cards[12]] = [cards[12], cards[21]];
      const pyramid = Array.from({ length: 7 }, (_, index) => cards.splice(0, index + 1));
      const snapshot = {
        version: 1, game: 'pyramid', pyramid, stock: cards, waste: [], history: [], moves: 0, won: false,
      };
      localStorage.setItem(key, JSON.stringify({ snapshot }));
    });
    await openGame(page, 'pyramid');
    const initial = await snapshot(page, 'pyramid');
    await page.getByRole('button', { name: /king of spades, king, exposed/i }).tap();
    const removed = await changedSnapshot(page, 'pyramid', initial);
    assert.equal(removed.pyramid[6][0], null);
    await page.reload();
    await page.locator('#game-board .playing-card').first().waitFor();
    assert.equal((await snapshot(page, 'pyramid')).pyramid[6][0], null);
    assert.equal(await page.getByRole('button', { name: /king of spades, king, exposed/i }).count(), 0);
    await page.getByRole('button', { name: /Undo/ }).tap();
    assert.deepEqual((await snapshot(page, 'pyramid')).pyramid, initial.pyramid);
  });
});

test('Crazy Eights draws, restores progress, and plays a bot response', async () => {
  await withPage({ width: 390, height: 844 }, async (page) => {
    await openGame(page, 'crazy-eights');
    const before = await snapshot(page, 'crazy-eights');
    await page.getByRole('button', { name: 'Draw a card', exact: true }).tap();
    const drew = await changedSnapshot(page, 'crazy-eights', before);
    assert.equal(drew.hand.length, before.hand.length + 1);
    assert.equal(drew.stock.length, before.stock.length - 1);
    await page.reload();
    await page.getByRole('button', { name: 'Pass', exact: true }).waitFor();
    const restored = await snapshot(page, 'crazy-eights');
    assert.deepEqual(restored.hand, drew.hand);
    assert.deepEqual(restored.stock, drew.stock);
    assert.equal(restored.drewThisTurn, true);
    await page.getByRole('button', { name: 'Pass', exact: true }).tap();
    await page.waitForFunction(() => {
      const state = JSON.parse(localStorage.getItem('card-table:game:crazy-eights'))?.snapshot;
      return state?.turn === 'human' && state.drewThisTurn === false;
    });
    const after = await snapshot(page, 'crazy-eights');
    assert.match(after.log.at(-1), /^Bot /);
    const cards = [...after.hand, ...after.botHand, ...after.stock, ...after.discard];
    assert.equal(cards.length, 52);
    assert.equal(new Set(cards.map((card) => card.id)).size, 52);
  });
});

test('Hearts passes cards, restores a live hand, and scores a complete round', async () => {
  await withPage({ width: 390, height: 844 }, async (page) => {
    await openGame(page, 'hearts');
    const before = await snapshot(page, 'hearts');
    assert.equal(before.phase, 'passing');
    for (let count = 0; count < 3; count += 1) {
      await page.getByRole('button', { name: /tap to select for passing/i }).first().tap();
    }
    await page.getByRole('button', { name: /pass 3 cards left/i }).tap();
    const active = await changedSnapshot(page, 'hearts', before);
    assert.equal(active.phase, 'playing');
    assert.equal(active.hands[0].length, 13);
    assert.notDeepEqual(active.hands[0], before.hands[0]);
    await page.reload();
    const legal = page.getByRole('button', { name: /legal play/i });
    await legal.first().waitFor();
    assert.deepEqual((await snapshot(page, 'hearts')).hands[0], active.hands[0]);
    for (let count = 0; count < 13; count += 1) await legal.first().tap();
    const done = await snapshot(page, 'hearts');
    assert.equal(done.phase, 'handEnd');
    assert.equal(done.hands.flat().length, 0);
    assert.equal(done.handResult.raw.reduce((sum, score) => sum + score, 0), 26);
  });
});

test('Hearts ranks the ace above the king in a trick', async () => {
  await withPage({ width: 390, height: 844 }, async (page, context) => {
    await context.addInitScript(() => {
      const clubs = (rank) => ({ id: `0-C-${rank}`, rank, suit: 'C' });
      const snapshot = {
        version: 1, game: 'hearts', phase: 'playing', round: 1, scores: [0, 0, 0, 0],
        hands: [[clubs(1)], [], [], []], passSelection: [], passDirection: 'left', received: null,
        trick: [13, 4, 10].map((rank, index) => ({ player: index + 1, card: clubs(rank) })),
        lastTrick: null, leader: 1, turn: 0, heartsBroken: true, firstTrick: false,
        handPoints: [0, 0, 26, 0], handResult: null, winner: null, message: '', hint: false,
        log: [], hasActedThisTurn: false, undoStack: [],
      };
      localStorage.setItem('card-table:game:hearts', JSON.stringify({ snapshot }));
    });
    await openGame(page, 'hearts');
    await page.getByRole('button', { name: /ace of clubs, legal play/i }).tap();
    assert.equal((await snapshot(page, 'hearts')).lastTrick.winner, 0);
  });
});

test('Gin Rummy resumes after taking the initial discard and protects that card for the turn', async () => {
  await withPage({ width: 390, height: 844 }, async (page) => {
    await openGame(page, 'gin');
    const initial = await snapshot(page, 'gin');
    const taken = initial.discard.at(-1);
    await page.getByRole('button', { name: /draw from discard pile/i }).tap();
    const afterTake = await changedSnapshot(page, 'gin', initial);
    assert.equal(afterTake.playerHand.length, 11);
    assert.equal(afterTake.discard.length, 0);
    assert.equal(afterTake.takenId, taken.id);
    await page.reload();
    await page.getByRole('button', { name: /must stay this turn/i }).waitFor();
    const saved = await snapshot(page, 'gin');
    assert.deepEqual(saved.playerHand, afterTake.playerHand);
    assert.equal(saved.takenId, taken.id);
    await page.getByRole('button', { name: /must stay this turn/i }).tap();
    assert.equal(await page.getByRole('group', { name: 'Turn actions' }).getByRole('button', { name: /discard/i }).count(), 0);

    const returned = saved.playerHand.find((card) => card.id !== taken.id);
    await page.locator(`#game-board button[data-card-id="${returned.id}"]`).tap();
    const action = page.getByRole('group', { name: 'Turn actions' });
    const discard = action.getByRole('button', { name: /^discard/i });
    if (await discard.count()) {
      await discard.tap();
      await page.waitForFunction(() => {
        const state = JSON.parse(localStorage.getItem('card-table:game:gin'))?.snapshot;
        return state?.phase === 'roundOver' || (state?.phase === 'draw' && state?.turn === 'player');
      });
    } else {
      await action.getByRole('button', { name: /go gin/i }).tap();
    }
    const next = await snapshot(page, 'gin');
    assert.equal(next.playerHand.length, 10);
    const cards = [...next.playerHand, ...next.botHand, ...next.stock, ...next.discard];
    assert.equal(cards.length, 52);
    assert.equal(new Set(cards.map((card) => card.id)).size, 52);
  });
});

test('Gin Rummy keeps a resumed opponent turn running when there is nothing to undo', async () => {
  await withPage({ width: 390, height: 844 }, async (page) => {
    await openGame(page, 'gin');
    const now = Date.now();
    await page.clock.install({ time: now });
    await page.clock.pauseAt(now + 1000);
    await page.evaluate(() => {
      const key = 'card-table:game:gin';
      const record = JSON.parse(localStorage.getItem(key));
      record.snapshot.turn = 'bot';
      localStorage.setItem(key, JSON.stringify(record));
    });
    await page.reload();
    await page.getByRole('button', { name: 'Undo' }).evaluate(button => button.click());
    assert.match(await page.locator('#game-status').innerText(), /nothing to undo/i);
    await page.clock.runFor(2500);
    const resumed = await snapshot(page, 'gin');
    assert.ok(resumed.turn === 'player' || resumed.phase === 'roundOver');
    assert.equal(resumed.botHand.length, 10);
  });
});

test('Gin Rummy scores a gin with a 25-point bonus and no layoffs', async () => {
  await withPage({ width: 390, height: 844 }, async (page, context) => {
    await context.addInitScript(() => {
      const key = 'card-table:game:gin';
      if (localStorage.getItem(key)) return;
      const cards = ['S', 'H', 'D', 'C'].flatMap((suit) => Array.from({ length: 13 }, (_, index) => ({
        id: `fixture-${suit}-${index + 1}`, rank: index + 1, suit,
      })));
      const take = (suit, ranks) => ranks.map((rank) => cards.splice(cards.findIndex((card) => card.rank === rank && card.suit === suit), 1)[0]);
      const playerHand = [...take('C', [1, 2, 3, 4]), ...take('H', [5, 6, 7]), ...take('S', [8, 9, 10]), ...take('D', [13])];
      const botHand = [...take('S', [1, 3, 5, 7, 12]), ...take('H', [1, 3, 9, 11, 13])];
      const discard = [cards.pop()];
      const snapshot = {
        v: 1, round: 1, starter: 'player', target: 100, scores: { player: 0, bot: 0 },
        turn: 'player', phase: 'act', playerHand, botHand, stock: cards, discard, takenId: null,
        drawnId: 'fixture-D-13', botDrawnFrom: null, botTookCard: null, roundResult: null, matchWinner: null,
      };
      localStorage.setItem(key, JSON.stringify({ snapshot }));
    });
    await openGame(page, 'gin');
    await page.getByRole('group', { name: 'Your hand' }).getByRole('button', { name: /king of diamonds/i }).tap();
    await page.getByRole('button', { name: /go gin/i }).tap();
    const scored = await snapshot(page, 'gin');
    assert.equal(scored.phase, 'roundOver');
    assert.equal(scored.roundResult.winner, 'player');
    assert.equal(scored.roundResult.breakdown.player.deadwood, 0);
    assert.equal(scored.roundResult.breakdown.bot.deadwood, 59);
    assert.deepEqual(scored.roundResult.breakdown.bot.layoffs, []);
    assert.deepEqual(scored.scores, { player: 84, bot: 0 });
    await page.reload();
    await page.getByRole('heading', { name: /win the round for 84 points/i }).waitFor();
  });
});

test('Trash chains Ace-to-Ten placements, moves a wild Jack, and resumes a saved turn', async () => {
  await withPage({ width: 390, height: 844 }, async (page, context) => {
    const playerSlots = [
      ['C', 2], ['H', 11], ['C', 12],
      ['C', 4], ['C', 5], ['C', 6], ['C', 7], ['C', 8], ['C', 9], ['C', 10],
    ];
    const botSlots = [[2], [3], [4], [5], [6], [7], [8], [9], [10], [12]].map(([rank]) => ['H', rank]);
    const snapshot = trashFixture({
      playerSlots,
      botSlots,
      stockTop: [['S', 1]],
    });
    const allFixtureCards = [
      ...snapshot.layouts.player.map((slot) => slot.card),
      ...snapshot.layouts.bot.map((slot) => slot.card),
      ...snapshot.stock,
      ...snapshot.discard,
    ];
    assertFullDeck(allFixtureCards, 'Trash fixture');
    await seedGame(context, 'trash', snapshot);
    const now = Date.now();
    await page.clock.install({ time: now });
    await page.clock.pauseAt(now + 1000);
    await openGame(page, 'trash');

    const initial = await snapshot0(page);
    assert.equal(initial.phase, 'draw');
    assert.equal(initial.stock.length, 32);
    await page.locator('#game-board [data-action="draw-stock"]').tap();
    const drawn = await changedSnapshot(page, 'trash', initial);
    assert.equal(drawn.phase, 'active');
    assert.equal(drawn.active.id, '0-S-1');
    assert.equal(drawn.stock.length, 31);

    await page.locator('#game-board [data-action="active-card"]').tap();
    const acePlaced = await changedSnapshot(page, 'trash', drawn);
    assert.equal(acePlaced.layouts.player[0].card.id, '0-S-1');
    assert.equal(acePlaced.layouts.player[0].faceUp, true);
    assert.equal(acePlaced.active.id, '0-C-2');

    await page.locator('#game-board [data-action="active-card"]').tap();
    const twoPlaced = await changedSnapshot(page, 'trash', acePlaced);
    assert.equal(twoPlaced.layouts.player[1].card.id, '0-C-2');
    assert.equal(twoPlaced.layouts.player[1].faceUp, true);
    assert.equal(twoPlaced.active.id, '0-H-11');

    // The displaced Jack is wild and can be dragged onto any face-down slot.
    const jackCard = page.locator('#game-board [data-action="active-card"]');
    const targetSlot = page.locator('#game-board .trash-slot[data-slot="2"] .playing-card');
    await targetSlot.evaluate((element) => element.scrollIntoView({ block: 'center' }));
    const from = await jackCard.boundingBox();
    const to = await targetSlot.boundingBox();
    await page.mouse.move(from.x + from.width / 2, from.y + from.height / 2);
    await page.mouse.down();
    await page.mouse.move(to.x + to.width / 2, to.y + to.height / 2, { steps: 4 });
    await page.locator('.card-drag-ghost').waitFor();
    await page.mouse.up();
    const jackPlaced = await changedSnapshot(page, 'trash', twoPlaced);
    assert.equal(jackPlaced.layouts.player[2].card.id, '0-H-11');
    assert.equal(jackPlaced.layouts.player[2].faceUp, true);
    assert.equal(jackPlaced.active.id, '0-C-12');
    assert.match(await page.locator('#game-status').innerText(), /No legal spot for Q/i);

    await page.reload();
    await page.locator('#game-board [data-action="active-card"]').waitFor({ timeout: 5000 });
    const restored = await snapshot0(page);
    assert.equal(restored.phase, 'active');
    assert.equal(restored.active.id, '0-C-12');
    assert.equal(restored.layouts.player[2].card.id, '0-H-11');
    await page.getByRole('button', { name: /Discard .*Queen of clubs to end your turn/i }).tap();
    const discarded = await changedSnapshot(page, 'trash', restored);
    assert.equal(discarded.phase, 'draw');
    assert.equal(discarded.turn, 'bot');
    assert.equal(discarded.discard.at(-1).id, '0-C-12');
    assert.equal(discarded.active, null);

    // Reloading during a bot turn resumes the opponent's turn.
    await page.reload();
    await page.locator('#game-board .playing-card').first().waitFor({ timeout: 5000 });
    assert.equal((await snapshot0(page)).turn, 'bot');
    await page.clock.runFor(9000);
    await page.waitForFunction(() => {
      const state = JSON.parse(localStorage.getItem('card-table:game:trash'))?.snapshot;
      return state && (state.turn === 'player' || state.phase === 'handOver' || state.phase === 'matchOver');
    });
    const afterBot = await snapshot0(page);
    const cards = [
      ...afterBot.layouts.player.map((slot) => slot.card),
      ...afterBot.layouts.bot.map((slot) => slot.card),
      ...afterBot.stock,
      ...afterBot.discard,
      ...(afterBot.active ? [afterBot.active] : []),
    ];
    assertFullDeck(cards, 'Trash after bot turn');
  });
});

test('Trash shrinks the winner grid and deals the next hand from the new size', async () => {
  await withPage({ width: 390, height: 844 }, async (page, context) => {
    const playerSlots = [1, 2, 3, 4, 5, 6, 7, 8].map((rank) => ({ card: ['S', rank], faceUp: true }));
    playerSlots.push(['C', 13]);
    const botSlots = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map((rank) => ['H', rank]);
    const snapshot = trashFixture({
      wins: { player: 1, bot: 0 },
      playerSlots,
      botSlots,
      stockTop: [['D', 9]],
    });
    await seedGame(context, 'trash', snapshot);
    await openGame(page, 'trash');
    const initial = await snapshot0(page);
    assert.equal(initial.layouts.player.length, 9);
    assert.equal(initial.layouts.bot.length, 10);

    await page.locator('#game-board [data-action="draw-stock"]').tap();
    await changedSnapshot(page, 'trash', initial);
    await page.locator('#game-board [data-action="active-card"]').tap();
    await page.waitForFunction(() => {
      const state = JSON.parse(localStorage.getItem('card-table:game:trash'))?.snapshot;
      return state?.phase === 'handOver';
    });
    const won = await snapshot0(page);
    assert.equal(won.result.kind, 'hand');
    assert.equal(won.result.winner, 'player');
    assert.equal(won.wins.player, 1);
    assert.equal(won.active, null);
    assert.equal(won.discard.at(-1).id, '0-C-13');
    assert.match(won.result.lines.join(' '), /you 8 spots/i);
    assert.match(won.result.lines.join(' '), /Nell 10 spots/i);

    await page.getByRole('button', { name: 'Next hand' }).tap();
    await page.waitForFunction(() => {
      const state = JSON.parse(localStorage.getItem('card-table:game:trash'))?.snapshot;
      return state?.phase === 'draw' && state?.wins.player === 2;
    });
    const next = await snapshot0(page);
    assert.equal(next.round, 3);
    assert.equal(next.layouts.player.length, 8);
    assert.equal(next.layouts.bot.length, 10);
    assert.equal(next.turn, 'player');
    assert.equal(next.starter, 'player');
    assert.equal(next.stock.length, 34);
    assert.equal(next.discard.length, 0);
    assertFullDeck([
      ...next.layouts.player.map((slot) => slot.card),
      ...next.layouts.bot.map((slot) => slot.card),
      ...next.stock,
      ...next.discard,
    ], 'Trash next hand');
  });
});

test('Trash completes the match from a one-spot layout and saves the result', async () => {
  await withPage({ width: 390, height: 844 }, async (page, context) => {
    const snapshot = trashFixture({
      wins: { player: 9, bot: 8 },
      playerSlots: [['C', 13]],
      botSlots: [['H', 2], ['H', 3]],
      stockTop: [['D', 1]],
    });
    await seedGame(context, 'trash', snapshot);
    await openGame(page, 'trash');
    const initial = await snapshot0(page);
    await page.locator('#game-board [data-action="draw-stock"]').tap();
    await changedSnapshot(page, 'trash', initial);
    await page.locator('#game-board [data-action="active-card"]').tap();
    await page.waitForFunction(() => {
      const state = JSON.parse(localStorage.getItem('card-table:game:trash'))?.snapshot;
      return state?.phase === 'matchOver';
    });
    const done = await snapshot0(page);
    assert.equal(done.result.kind, 'match');
    assert.equal(done.result.winner, 'player');
    assert.match(done.result.headline, /You win the match/i);
    assert.equal(await page.evaluate(() => JSON.parse(localStorage.getItem('card-table:game:trash')).won), true);
    await page.reload();
    await page.getByRole('heading', { name: /You win the match/i }).waitFor({ timeout: 5000 });
    await page.getByRole('button', { name: 'New match' }).waitFor();
  });
});

test('Trash reshuffles the discard pile except its top card when the stock is empty', async () => {
  await withPage({ width: 390, height: 844 }, async (page, context) => {
    const playerSlots = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map((rank) => ['C', rank]);
    const botSlots = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map((rank) => ['H', rank]);
    const snapshot = trashFixture({
      playerSlots,
      botSlots,
      stockTop: [],
      discard: [['D', 12], ['D', 13], ['C', 11]],
      restToDiscard: true,
    });
    assert.equal(snapshot.stock.length, 0);
    assert.equal(snapshot.discard.length, 32);
    assert.equal(snapshot.discard.at(-1).id, '0-C-11');
    await seedGame(context, 'trash', snapshot);
    await openGame(page, 'trash');
    const initial = await snapshot0(page);
    await page.locator('#game-board [data-action="draw-stock"]').tap();
    const drawn = await changedSnapshot(page, 'trash', initial);
    assert.equal(drawn.discard.length, 1);
    assert.equal(drawn.discard[0].id, '0-C-11');
    assert.equal(drawn.stock.length, 30);
    assert.ok(drawn.active);
    assert.equal(drawn.phase, 'active');
    assertFullDeck([
      ...drawn.layouts.player.map((slot) => slot.card),
      ...drawn.layouts.bot.map((slot) => slot.card),
      ...drawn.stock,
      ...drawn.discard,
      drawn.active,
    ], 'Trash reshuffled stock');
  });
});

test('Rummy Relay contract matching covers all four contracts and ace rules', async () => {
  await withPage({ width: 390, height: 844 }, async (page) => {
    await page.goto(base);
    await page.locator('h1').waitFor({ timeout: 5000 });
    const matches = await page.evaluate(async () => {
      const mod = await import('./games/rummy-relay.js?v=6');
      const card = (suit, rank) => ({ id: `test-${suit}-${rank}`, rank, suit });
      const hand = (...specs) => specs.map(([suit, rank]) => card(suit, rank));
      return {
        lowStair: Boolean(mod.findContract('stair', hand(['S', 1], ['S', 2], ['S', 3]))),
        highStair: Boolean(mod.findContract('stair', hand(['H', 12], ['H', 13], ['H', 1]))),
        wrapStairRejected: !mod.findContract('stair', hand(['H', 13], ['H', 1], ['H', 2])),
        offSuitStairRejected: !mod.findContract('stair', hand(['S', 1], ['S', 2], ['H', 3])),
        pairs: Boolean(mod.findContract('pairs', hand(['S', 4], ['H', 4], ['C', 9], ['D', 9]))),
        sameRankPairsRejected: !mod.findContract('pairs', hand(['S', 4], ['H', 4], ['C', 4], ['D', 4])),
        triple: Boolean(mod.findContract('triple', hand(['S', 7], ['H', 7], ['D', 7], ['C', 2], ['S', 2]))),
        tripleNeedsPair: !mod.findContract('triple', hand(['S', 7], ['H', 7], ['D', 7], ['C', 2], ['S', 3])),
        flush: Boolean(mod.findContract('flush', hand(['C', 1], ['C', 4], ['C', 8], ['C', 11], ['C', 13]))),
        shortFlushRejected: !mod.findContract('flush', hand(['C', 1], ['C', 4], ['C', 8], ['C', 11])),
      };
    });
    assert.deepEqual(matches, {
      lowStair: true,
      highStair: true,
      wrapStairRejected: true,
      offSuitStairRejected: true,
      pairs: true,
      sameRankPairsRejected: true,
      triple: true,
      tripleNeedsPair: true,
      flush: true,
      shortFlushRejected: true,
    });
  });
});

test('Rummy Relay claims a contract, undoes, saves, and deals again', async () => {
  await withPage({ width: 390, height: 844 }, async (page, context) => {
    const snapshot = rummyFixture({
      playerCards: [['S', 3], ['S', 4], ['S', 5], ['H', 2], ['D', 7], ['C', 9], ['H', 12], ['D', 13]],
      botCards: [['C', 2], ['C', 3], ['C', 4], ['C', 5], ['C', 6], ['C', 7], ['C', 8], ['D', 9]],
      discardCard: ['D', 10],
      stockTop: [['H', 1]],
    });
    await seedGame(context, 'rummy-relay', snapshot);
    const now = Date.now();
    await page.clock.install({ time: now });
    await page.clock.pauseAt(now + 1000);
    await openGame(page, 'rummy-relay');

    const initial = await snapshot0(page);
    await page.locator('#game-board [data-action="draw-stock"]').tap();
    const drawn = await changedSnapshot(page, 'rummy-relay', initial);
    assert.equal(drawn.phase, 'act');
    assert.equal(drawn.playerHand.length, 9);
    assert.equal(drawn.drawnId, '0-H-1');
    await page.getByRole('button', { name: /^Claim Suited Stair/i }).tap();
    const claimed = await changedSnapshot(page, 'rummy-relay', drawn);
    assert.equal(claimed.phase, 'dealOver');
    assert.equal(claimed.result.contractId, 'stair');
    assert.equal(claimed.result.winner, 'player');
    assert.equal(claimed.contracts.find((item) => item.id === 'stair').ownedBy, 'player');
    assert.deepEqual(claimed.result.combo.map((card) => card.id).sort(), ['0-S-3', '0-S-4', '0-S-5']);
    assertFullDeck([...claimed.playerHand, ...claimed.botHand, ...claimed.stock, ...claimed.discard], 'Rummy Relay claimed');

    await page.getByRole('group', { name: 'Game controls' }).getByRole('button', { name: 'Undo' }).tap();
    const undone = await changedSnapshot(page, 'rummy-relay', claimed);
    assert.equal(undone.phase, 'act');
    assert.equal(undone.contracts.find((item) => item.id === 'stair').ownedBy, null);
    await page.getByRole('button', { name: /^Claim Suited Stair/i }).tap();
    const reclaimed = await changedSnapshot(page, 'rummy-relay', undone);
    assert.equal(reclaimed.phase, 'dealOver');

    await page.reload();
    await page.getByRole('heading', { name: /You claim Suited Stair/i }).waitFor({ timeout: 5000 });
    assert.equal((await snapshot0(page)).contracts.find((item) => item.id === 'stair').ownedBy, 'player');
    await page.getByRole('button', { name: 'Next deal' }).tap();
    await page.waitForFunction(() => {
      const state = JSON.parse(localStorage.getItem('card-table:game:rummy-relay'))?.snapshot;
      return state?.round === 2 && state?.phase === 'draw';
    });
    const next = await snapshot0(page);
    assert.equal(next.turn, 'bot');
    assert.equal(next.starter, 'bot');
    assert.equal(next.playerHand.length, 8);
    assert.equal(next.botHand.length, 8);
    assert.equal(next.stock.length, 35);
    assert.equal(next.discard.length, 1);
    assert.equal(next.contracts.find((item) => item.id === 'stair').ownedBy, 'player');
    assertFullDeck([...next.playerHand, ...next.botHand, ...next.stock, ...next.discard], 'Rummy Relay next deal');
    await page.clock.runFor(3000);
    const afterBot = await snapshot0(page);
    assert.ok(afterBot.turn === 'player' || afterBot.phase === 'dealOver' || afterBot.phase === 'matchOver');
  });
});

test('Rummy Relay completes a match when a third contract is claimed', async () => {
  await withPage({ width: 390, height: 844 }, async (page, context) => {
    const snapshot = rummyFixture({
      round: 3,
      playerCards: [['S', 7], ['H', 7], ['D', 7], ['C', 9], ['S', 9], ['H', 2], ['D', 4], ['C', 6]],
      botCards: [['C', 2], ['C', 3], ['C', 4], ['C', 5], ['C', 8], ['D', 8], ['H', 8], ['S', 8]],
      discardCard: ['H', 5],
      stockTop: [['C', 11]],
      contracts: { stair: 'player', pairs: 'player' },
    });
    await seedGame(context, 'rummy-relay', snapshot);
    await openGame(page, 'rummy-relay');
    const initial = await snapshot0(page);
    await page.locator('#game-board [data-action="draw-stock"]').tap();
    await changedSnapshot(page, 'rummy-relay', initial);
    await page.getByRole('button', { name: /^Claim Triple & Pair/i }).tap();
    await page.waitForFunction(() => {
      const state = JSON.parse(localStorage.getItem('card-table:game:rummy-relay'))?.snapshot;
      return state?.phase === 'matchOver';
    });
    const done = await snapshot0(page);
    assert.equal(done.result.matchWinner, 'player');
    assert.equal(done.contracts.find((item) => item.id === 'triple').ownedBy, 'player');
    assert.match(done.result.matchText, /You win the match, 3 contracts to 0/i);
    assert.equal(await page.evaluate(() => JSON.parse(localStorage.getItem('card-table:game:rummy-relay')).won), true);
    await page.reload();
    await page.getByRole('heading', { name: /You claim Triple & Pair/i }).waitFor({ timeout: 5000 });
    await page.locator('.rr-match-banner').getByText(/You win the match, 3 contracts to 0/i).waitFor();
    await page.getByRole('button', { name: 'New match' }).waitFor();
  });
});

test('Rummy Relay reopens contracts for a sudden-death deal and ends on the first claim', async () => {
  await withPage({ width: 390, height: 844 }, async (page, context) => {
    const flushCombo = [2, 3, 4, 5, 6].map((rank) => ({ id: `0-C-${rank}`, rank, suit: 'C' }));
    const tieSnapshot = rummyFixture({
      round: 4,
      playerCards: [['S', 2], ['S', 6], ['H', 4], ['H', 8], ['C', 10], ['D', 7], ['D', 12], ['S', 9]],
      botCards: [['C', 2], ['C', 3], ['C', 4], ['C', 5], ['C', 6], ['H', 10], ['H', 13], ['D', 3], ['D', 8]],
      discardCard: ['C', 12],
      contracts: { stair: 'player', pairs: 'player', triple: 'bot', flush: 'bot' },
      phase: 'dealOver',
      result: {
        winner: 'bot', contractId: 'flush', combo: flushCombo,
        headline: 'Remy claims Suit Five and wins the deal.',
        lines: ['All four contracts are claimed at 2–2. Sudden death is next.'],
        matchWinner: null, matchText: null, tiebreakNext: true,
      },
    });
    await seedGame(context, 'rummy-relay', tieSnapshot);
    const now = Date.now();
    await page.clock.install({ time: now });
    await page.clock.pauseAt(now + 1000);
    await openGame(page, 'rummy-relay');
    await page.getByRole('button', { name: 'Next deal' }).tap();
    await page.waitForFunction(() => {
      const state = JSON.parse(localStorage.getItem('card-table:game:rummy-relay'))?.snapshot;
      return state?.round === 5 && state?.tiebreak === true;
    });
    const sudden = await snapshot0(page);
    assert.ok(sudden.contracts.every((contract) => contract.ownedBy === null));
    assert.equal(sudden.turn, 'bot');
    assert.equal(sudden.result, null);

    await page.evaluate(() => {
      const key = 'card-table:game:rummy-relay';
      const record = JSON.parse(localStorage.getItem(key));
      const playerCards = [['S', 3], ['S', 4], ['S', 5], ['H', 2], ['D', 7], ['C', 9], ['H', 12], ['D', 13]];
      const botCards = [['C', 2], ['C', 3], ['C', 4], ['C', 5], ['C', 6], ['C', 7], ['C', 8], ['D', 9]];
      const pool = [];
      for (const suit of ['S', 'H', 'D', 'C']) {
        for (let rank = 1; rank <= 13; rank++) pool.push({ id: `0-${suit}-${rank}`, rank, suit });
      }
      const take = (item) => {
        const index = pool.findIndex((card) => card.suit === item[0] && card.rank === item[1]);
        return pool.splice(index, 1)[0];
      };
      const playerHand = playerCards.map(take);
      const botHand = botCards.map(take);
      const discard = [take(['D', 10])];
      const top = [take(['H', 1])];
      record.snapshot = {
        v: 1, game: 'rummy-relay', round: 5, starter: 'player', turn: 'player', phase: 'draw',
        playerHand, botHand, stock: [...pool, ...top], discard, takenId: null, drawnId: null,
        contracts: ['stair', 'pairs', 'triple', 'flush'].map((id) => ({ id, ownedBy: null })),
        tiebreak: true, result: null,
      };
      localStorage.setItem(key, JSON.stringify(record));
    });
    await page.reload();
    await page.locator('#game-board .playing-card').first().waitFor({ timeout: 5000 });
    await page.clock.runFor(1500);
    await page.locator('#game-board [data-action="draw-stock"]').tap();
    await page.getByRole('button', { name: /^Claim Suited Stair/i }).tap();
    await page.waitForFunction(() => {
      const state = JSON.parse(localStorage.getItem('card-table:game:rummy-relay'))?.snapshot;
      return state?.phase === 'matchOver';
    });
    const won = await snapshot0(page);
    assert.equal(won.result.matchWinner, 'player');
    assert.match(won.result.matchText, /Sudden death/i);
  });
});

test('Rummy Relay resumes a mid-turn opponent claim and lets the bot claim an open contract', async () => {
  await withPage({ width: 390, height: 844 }, async (page, context) => {
    const snapshot = rummyFixture({
      starter: 'bot',
      turn: 'bot',
      phase: 'act',
      playerCards: [['S', 2], ['S', 6], ['H', 4], ['H', 8], ['C', 3], ['C', 10], ['D', 7], ['D', 12]],
      botCards: [['D', 3], ['D', 4], ['D', 5], ['S', 3], ['S', 9], ['H', 10], ['H', 13], ['C', 7], ['C', 9]],
      discardCard: ['C', 12],
      stockTop: [['S', 1]],
    });
    await seedGame(context, 'rummy-relay', snapshot);
    const now = Date.now();
    await page.clock.install({ time: now });
    await page.clock.pauseAt(now + 1000);
    await openGame(page, 'rummy-relay');
    assert.equal((await snapshot0(page)).turn, 'bot');
    await page.reload();
    await page.locator('#game-board .playing-card').first().waitFor({ timeout: 5000 });
    assert.equal((await snapshot0(page)).phase, 'act');
    await page.clock.runFor(1600);
    await page.waitForFunction(() => {
      const state = JSON.parse(localStorage.getItem('card-table:game:rummy-relay'))?.snapshot;
      return state?.phase === 'dealOver';
    });
    const done = await snapshot0(page);
    assert.equal(done.result.winner, 'bot');
    assert.equal(done.result.contractId, 'stair');
    assert.equal(done.contracts.find((item) => item.id === 'stair').ownedBy, 'bot');
    assertFullDeck([...done.playerHand, ...done.botHand, ...done.stock, ...done.discard], 'Rummy Relay bot claim');
  });
});

test('Blackjack deals a natural, pays 3 to 2, and saves bankroll and bets', async () => {
  await withPage({ width: 390, height: 844 }, async (page, context) => {
    await context.addInitScript(() => { Math.random = () => 0; });
    await openGame(page, 'blackjack');
    const initial = await snapshot(page, 'blackjack');
    assert.equal(initial.phase, 'bet');
    assert.equal(initial.bankroll, 200);
    assert.equal(initial.bet, 20);
    const deal = page.getByRole('button', { name: 'Deal for $20', exact: true });
    await deal.waitFor();
    await page.getByRole('button', { name: 'Increase bet by $10' }).tap();
    const raised = await changedSnapshot(page, 'blackjack', initial);
    assert.equal(raised.bet, 30);
    await page.getByRole('button', { name: 'Decrease bet by $10' }).tap();
    await page.waitForFunction(() => {
      const state = JSON.parse(localStorage.getItem('card-table:game:blackjack'))?.snapshot;
      return state?.bet === 20;
    });
    await page.getByRole('button', { name: 'Deal for $20', exact: true }).tap();
    await page.waitForFunction(() => {
      const state = JSON.parse(localStorage.getItem('card-table:game:blackjack'))?.snapshot;
      return state?.phase === 'roundOver';
    });
    const done = await snapshot(page, 'blackjack');
    assert.equal(done.outcome.result, 'blackjack');
    assert.equal(done.outcome.net, 30);
    assert.equal(done.bankroll, 230);
    assert.equal(done.hand.length, 2);
    assert.equal(done.dealer.length, 2);
    assertFullDeck([...done.hand, ...done.dealer, ...done.deck], 'Blackjack natural');
    await page.reload();
    await page.getByRole('heading', { name: /Blackjack! You win \$30/i }).waitFor({ timeout: 5000 });
    assert.equal((await snapshot(page, 'blackjack')).bankroll, 230);
    await page.getByRole('button', { name: 'Next hand' }).tap();
    await page.waitForFunction(() => {
      const state = JSON.parse(localStorage.getItem('card-table:game:blackjack'))?.snapshot;
      return state?.phase === 'bet';
    });
    const next = await snapshot(page, 'blackjack');
    assert.equal(next.bankroll, 230);
    assert.equal(next.bet, 20);
    assert.equal(next.wager, 0);
    assert.equal(next.hand.length, 0);
    assert.equal(next.deck.length, 0);
    await page.reload();
    await page.locator('#game-board .playing-card').first().waitFor({ timeout: 5000 });
    assert.equal((await snapshot(page, 'blackjack')).phase, 'bet');
  });
});

test('Blackjack hits into a bust, undoes the card, and lets the dealer draw and bust', async () => {
  await withPage({ width: 390, height: 844 }, async (page, context) => {
    const fixture = blackjackFixture({
      hand: [['S', 10], ['H', 8]],
      dealer: [['C', 10], ['D', 6]],
      drawOrder: [['D', 10]],
    });
    assertFullDeck([...fixture.hand, ...fixture.dealer, ...fixture.deck], 'Blackjack fixture');
    await seedGame(context, 'blackjack', fixture);
    await openGame(page, 'blackjack');
    const initial = await snapshot(page, 'blackjack');
    assert.equal(initial.phase, 'player');
    assert.equal(await page.locator('#game-board .bj-dealer-hand .card-back').count(), 1);
    await page.getByRole('button', { name: 'Hit', exact: true }).tap();
    await page.waitForFunction(() => {
      const state = JSON.parse(localStorage.getItem('card-table:game:blackjack'))?.snapshot;
      return state?.phase === 'roundOver';
    });
    const busted = await snapshot(page, 'blackjack');
    assert.equal(busted.hand.length, 3);
    assert.equal(busted.outcome.result, 'loss');
    assert.equal(busted.outcome.net, -20);
    assert.equal(busted.bankroll, 180);
    assert.match(busted.outcome.headline, /Bust/i);
    await page.getByRole('button', { name: /Undo/ }).tap();
    const undone = await changedSnapshot(page, 'blackjack', busted);
    assert.equal(undone.phase, 'player');
    assert.equal(undone.hand.length, 2);
    assert.equal(undone.bankroll, 180);
    await page.getByRole('button', { name: 'Stand', exact: true }).tap();
    await page.waitForFunction(() => {
      const state = JSON.parse(localStorage.getItem('card-table:game:blackjack'))?.snapshot;
      return state?.phase === 'roundOver';
    }, null, { timeout: 5000 });
    const settled = await snapshot(page, 'blackjack');
    assert.equal(settled.dealer.length, 3);
    assert.equal(settled.outcome.result, 'win');
    assert.equal(settled.bankroll, 220);
    assert.match(settled.outcome.headline, /Dealer busts/i);
    await page.reload();
    await page.getByRole('heading', { name: /Dealer busts! You win \$20/i }).waitFor({ timeout: 5000 });
  });
});

test('Blackjack doubles down for a doubled payout and pushes on equal totals', async () => {
  await withPage({ width: 390, height: 844 }, async (page, context) => {
    const fixture = blackjackFixture({
      hand: [['S', 6], ['H', 5]],
      dealer: [['C', 10], ['D', 6]],
      drawOrder: [['S', 10], ['D', 4]],
    });
    await seedGame(context, 'blackjack', fixture);
    await openGame(page, 'blackjack');
    await page.getByRole('button', { name: 'Double down ($20)', exact: true }).tap();
    await page.waitForFunction(() => {
      const state = JSON.parse(localStorage.getItem('card-table:game:blackjack'))?.snapshot;
      return state?.phase === 'roundOver';
    }, null, { timeout: 5000 });
    const doubled = await snapshot(page, 'blackjack');
    assert.equal(doubled.bet, 20);
    assert.equal(doubled.wager, 40);
    assert.equal(doubled.hand.length, 3);
    assert.equal(doubled.dealer.length, 3);
    assert.equal(doubled.outcome.result, 'win');
    assert.equal(doubled.outcome.net, 40);
    assert.equal(doubled.bankroll, 240);
    await page.getByRole('button', { name: 'Next hand' }).tap();
    await page.waitForFunction(() => {
      const state = JSON.parse(localStorage.getItem('card-table:game:blackjack'))?.snapshot;
      return state?.phase === 'bet';
    });
    const afterDouble = await snapshot(page, 'blackjack');
    assert.equal(afterDouble.bet, 20, 'Double down does not change the default bet');
    assert.equal(afterDouble.wager, 0);
    assert.equal(afterDouble.bankroll, 240);

    const pushFixture = blackjackFixture({
      hand: [['S', 10], ['H', 8]],
      dealer: [['C', 9], ['D', 9]],
    });
    await page.evaluate((snapshot) => {
      localStorage.setItem('card-table:game:blackjack', JSON.stringify({ snapshot }));
    }, pushFixture);
    await page.reload();
    await page.locator('#game-board .playing-card').first().waitFor({ timeout: 5000 });
    await page.getByRole('button', { name: 'Stand', exact: true }).tap();
    await page.waitForFunction(() => {
      const state = JSON.parse(localStorage.getItem('card-table:game:blackjack'))?.snapshot;
      return state?.phase === 'roundOver';
    }, null, { timeout: 5000 });
    const pushed = await snapshot(page, 'blackjack');
    assert.equal(pushed.outcome.result, 'push');
    assert.equal(pushed.outcome.net, 0);
    assert.equal(pushed.bankroll, 200);
    assert.match(pushed.outcome.headline, /Push/i);
  });
});

test('Blackjack offers a High Card bonus to earn chips when out of money', async () => {
  await withPage({ width: 390, height: 844 }, async (page, context) => {
    const broke = {
      v: 1,
      game: 'blackjack',
      phase: 'bet',
      bankroll: 5,
      bet: 0,
      wager: 0,
      hand: [],
      dealer: [],
      deck: [],
      outcome: null,
      bonus: null,
    };
    await seedGame(context, 'blackjack', broke);
    await openGame(page, 'blackjack');
    assert.equal((await snapshot(page, 'blackjack')).bankroll, 5);
    await page.getByRole('button', { name: 'Start over', exact: true }).waitFor();
    await page.getByRole('button', { name: 'Play High Card', exact: true }).tap();
    await page.waitForFunction(() => {
      const state = JSON.parse(localStorage.getItem('card-table:game:blackjack'))?.snapshot;
      return state?.phase === 'bonus';
    });
    const entered = await snapshot(page, 'blackjack');
    assert.equal(entered.bankroll, 5);
    assert.equal(entered.bonus.choices.length, 3);
    assert.equal(entered.bonus.picked, null);
    assert.equal(await page.getByRole('button', { name: 'Pick card 1 of 3', exact: true }).count(), 1);

    const rigBonus = (dealerRank, choiceRanks) => page.evaluate(({ dealerRank, choiceRanks }) => {
      const key = 'card-table:game:blackjack';
      const record = JSON.parse(localStorage.getItem(key));
      record.snapshot.bonus = {
        dealer: { id: 'fixture-dealer', rank: dealerRank, suit: 'D' },
        choices: choiceRanks.map((rank, index) => ({ id: `fixture-${index}`, rank, suit: ['S', 'H', 'C'][index] })),
        picked: null,
        outcome: null,
      };
      localStorage.setItem(key, JSON.stringify(record));
    }, { dealerRank, choiceRanks });

    await rigBonus(5, [2, 10, 7]);
    await page.reload();
    await page.locator('#game-board .playing-card').first().waitFor({ timeout: 5000 });
    await page.getByRole('button', { name: 'Pick card 1 of 3', exact: true }).tap();
    const lost = await snapshot(page, 'blackjack');
    assert.equal(lost.bonus.outcome, 'lose');
    assert.equal(lost.bankroll, 5);
    await page.getByRole('button', { name: 'Try again', exact: true }).tap();
    const retried = await changedSnapshot(page, 'blackjack', lost);
    assert.equal(retried.bonus.picked, null);
    assert.equal(retried.bankroll, 5);

    await rigBonus(5, [10, 2, 7]);
    await page.reload();
    await page.locator('#game-board .playing-card').first().waitFor({ timeout: 5000 });
    await page.getByRole('button', { name: 'Pick card 1 of 3', exact: true }).tap();
    const won = await snapshot(page, 'blackjack');
    assert.equal(won.bonus.outcome, 'win');
    assert.equal(won.bankroll, 25);
    await page.reload();
    await page.getByRole('heading', { name: /You won \$20/i }).waitFor({ timeout: 5000 });
    await page.getByRole('button', { name: 'Back to table', exact: true }).tap();
    const back = await snapshot(page, 'blackjack');
    assert.equal(back.phase, 'bet');
    assert.equal(back.bankroll, 25);
    assert.equal(back.bet, 20);
    assert.equal(back.wager, 0);
    assert.equal(back.bonus, null);
    await page.getByRole('button', { name: 'Deal for $20', exact: true }).waitFor();
  });
});

test('Go Fish asks for ranks, makes books, undoes, and resumes a bot turn', async () => {
  await withPage({ width: 390, height: 844 }, async (page, context) => {
    const pool = makePool();
    const take = (suit, rank) => pool.take(suit, rank);
    const playerHand = [take('S', 7), take('H', 7), take('C', 9)];
    const botHand = [take('D', 7), take('C', 7), take('H', 9)];
    const fixture = {
      v: 1,
      game: 'go-fish',
      phase: 'player',
      playerHand,
      botHand,
      stock: pool.rest(),
      books: { player: [], bot: [] },
      result: null,
    };
    assertFullDeck([...playerHand, ...botHand, ...fixture.stock], 'Go Fish fixture');
    await seedGame(context, 'go-fish', fixture);
    const now = Date.now();
    await page.clock.install({ time: now });
    await page.clock.pauseAt(now + 1000);
    await openGame(page, 'go-fish');
    const initial = await snapshot(page, 'go-fish');

    await page.getByRole('button', { name: /ask Nell for 7s/i }).first().tap();
    const booked = await changedSnapshot(page, 'go-fish', initial);
    assert.deepEqual(booked.books.player, [7]);
    assert.equal(booked.playerHand.length, 1);
    assert.equal(booked.botHand.length, 1);
    assert.equal(booked.phase, 'player');

    await page.getByRole('button', { name: /Undo/ }).tap();
    const undone = await changedSnapshot(page, 'go-fish', booked);
    assert.deepEqual(undone.books.player, []);
    assert.equal(undone.playerHand.length, 3);

    await page.getByRole('button', { name: /ask Nell for 7s/i }).first().tap();
    await page.waitForFunction(() => {
      const state = JSON.parse(localStorage.getItem('card-table:game:go-fish'))?.snapshot;
      return state?.books?.player?.length === 1;
    });
    await page.getByRole('button', { name: /ask Nell for 9s/i }).first().tap();
    await page.waitForFunction(() => {
      const state = JSON.parse(localStorage.getItem('card-table:game:go-fish'))?.snapshot;
      return state?.playerHand?.length === 2;
    });
    await page.getByRole('button', { name: /ask Nell for 9s/i }).first().tap();
    await page.waitForFunction(() => {
      const state = JSON.parse(localStorage.getItem('card-table:game:go-fish'))?.snapshot;
      return state?.phase === 'bot';
    });
    const passed = await snapshot(page, 'go-fish');
    assert.equal(passed.stock.length, fixture.stock.length - 1);
    assert.ok(passed.playerHand.some((card) => card.rank === 13), 'Go Fish draw added the top stock card');

    await page.reload();
    await page.locator('#game-board .playing-card').first().waitFor({ timeout: 5000 });
    assert.equal((await snapshot(page, 'go-fish')).phase, 'bot');
    await page.clock.runFor(3000);
    await page.waitForFunction(() => {
      const state = JSON.parse(localStorage.getItem('card-table:game:go-fish'))?.snapshot;
      return state && (state.phase === 'player' || state.phase === 'roundOver');
    }, null, { timeout: 5000 });
    const afterBot = await snapshot(page, 'go-fish');
    assert.equal(afterBot.phase, 'player');
    assert.equal(
      afterBot.playerHand.length + afterBot.botHand.length + afterBot.stock.length +
        (afterBot.books.player.length + afterBot.books.bot.length) * 4,
      52,
      'Go Fish keeps all 52 cards accounted for',
    );
  });
});

test('Old Maid discards drawn pairs, resumes Mia’s turn, and wins with an empty hand', async () => {
  await withPage({ width: 390, height: 844 }, async (page, context) => {
    await context.addInitScript(() => { Math.random = () => 0; });
    const pool = makePool();
    const take = (suit, rank) => pool.take(suit, rank);
    const playerHand = [take('S', 5), take('H', 7), take('C', 9), take('D', 11)];
    const botHand = [take('C', 5), take('D', 7), take('S', 9), take('H', 11), take('D', 12)];
    const fixture = {
      v: 1,
      game: 'old-maid',
      phase: 'player',
      playerHand,
      botHand,
      pairs: { player: 10, bot: 11 },
      result: null,
    };
    await seedGame(context, 'old-maid', fixture);
    const now = Date.now();
    await page.clock.install({ time: now });
    await page.clock.pauseAt(now + 1000);
    await openGame(page, 'old-maid');
    const initial = await snapshot(page, 'old-maid');
    await page.getByRole('button', { name: /Pick card 1 of 5/ }).tap();
    const drawn = await changedSnapshot(page, 'old-maid', initial);
    assert.equal(drawn.pairs.player, 11);
    assert.equal(drawn.playerHand.length, 3);
    assert.equal(drawn.botHand.length, 4);
    assert.equal(drawn.phase, 'bot');

    await page.reload();
    await page.locator('#game-board .playing-card').first().waitFor({ timeout: 5000 });
    assert.equal((await snapshot(page, 'old-maid')).phase, 'bot');
    await page.clock.runFor(2500);
    await page.waitForFunction(() => {
      const state = JSON.parse(localStorage.getItem('card-table:game:old-maid'))?.snapshot;
      return state?.phase === 'player' || state?.phase === 'roundOver';
    }, null, { timeout: 5000 });
    const afterBot = await snapshot(page, 'old-maid');
    assert.equal(afterBot.phase, 'player');
    assert.equal(afterBot.pairs.bot, 12);
    assert.equal(afterBot.playerHand.length, 2);
    assert.equal(afterBot.botHand.length, 3);

    const winPool = makePool();
    const winTake = (suit, rank) => winPool.take(suit, rank);
    const winHands = [winTake('H', 2)];
    const winBot = [winTake('S', 2), winTake('C', 3)];
    const winning = {
      v: 1,
      game: 'old-maid',
      phase: 'player',
      playerHand: winHands,
      botHand: winBot,
      pairs: { player: 12, bot: 12 },
      result: null,
    };
    await page.evaluate((value) => {
      localStorage.setItem('card-table:game:old-maid', JSON.stringify({ snapshot: value }));
    }, winning);
    await page.reload();
    await page.locator('#game-board .playing-card').first().waitFor({ timeout: 5000 });
    await page.getByRole('button', { name: /Pick card 1 of 2/ }).tap();
    await page.waitForFunction(() => {
      const state = JSON.parse(localStorage.getItem('card-table:game:old-maid'))?.snapshot;
      return state?.phase === 'roundOver';
    });
    const won = await snapshot(page, 'old-maid');
    assert.equal(won.result.winner, 'player');
    assert.equal(won.playerHand.length, 0);
    assert.equal(won.botHand.length, 1);
    assert.equal(won.pairs.player, 13);
    assert.match(won.result.headline, /You win/i);
    await page.reload();
    await page.getByRole('heading', { name: /You win/i }).waitFor({ timeout: 5000 });
  });
});

test('War flips cards, resolves ties as war, undoes, and ends when one pile is empty', async () => {
  await withPage({ width: 390, height: 844 }, async (page, context) => {
    const pool = makePool();
    const take = (suit, rank) => pool.take(suit, rank);
    const playerTop = take('S', 10);
    const botTop = take('H', 9);
    const rest = pool.rest();
    const playerDeck = [...rest.slice(0, 25), playerTop];
    const botDeck = [...rest.slice(25), botTop];
    const fixture = {
      v: 1,
      game: 'war',
      phase: 'ready',
      playerDeck,
      botDeck,
      battle: null,
      result: null,
    };
    assertFullDeck([...playerDeck, ...botDeck], 'War fixture');
    await seedGame(context, 'war', fixture);
    await openGame(page, 'war');
    await page.getByRole('button', { name: 'Flip cards', exact: true }).tap();
    await page.waitForFunction(() => {
      const state = JSON.parse(localStorage.getItem('card-table:game:war'))?.snapshot;
      return state?.battle !== null;
    });
    const fought = await snapshot(page, 'war');
    assert.equal(fought.battle.winner, 'player');
    assert.equal(fought.battle.war, false);
    assert.equal(fought.battle.playerCards[0].id, playerTop.id);
    assert.equal(fought.battle.botCards[0].id, botTop.id);
    assert.equal(fought.playerDeck.length, 27);
    assert.equal(fought.botDeck.length, 25);
    assert.equal(fought.phase, 'ready');

    await page.getByRole('button', { name: /Undo/ }).tap();
    const undone = await changedSnapshot(page, 'war', fought);
    assert.equal(undone.battle, null);
    assert.equal(undone.playerDeck.length, 26);
    assert.equal(undone.botDeck.length, 26);

    await page.getByRole('button', { name: 'Flip cards', exact: true }).tap();
    await page.waitForFunction(() => {
      const state = JSON.parse(localStorage.getItem('card-table:game:war'))?.snapshot;
      return state?.battle !== null;
    });
    await page.reload();
    await page.locator('#game-board .playing-card').first().waitFor({ timeout: 5000 });
    assert.equal((await snapshot(page, 'war')).battle.playerCards[0].id, playerTop.id);

    const warPool = makePool();
    const warTake = (suit, rank) => warPool.take(suit, rank);
    const p1 = warTake('S', 10);
    const b1 = warTake('H', 10);
    const p2 = warTake('C', 9);
    const b2 = warTake('D', 8);
    const warRest = warPool.rest();
    const warSnapshot = {
      v: 1,
      game: 'war',
      phase: 'ready',
      playerDeck: [...warRest.slice(0, 24), p2, p1],
      botDeck: [...warRest.slice(24), b2, b1],
      battle: null,
      result: null,
    };
    await page.evaluate((value) => {
      localStorage.setItem('card-table:game:war', JSON.stringify({ snapshot: value }));
    }, warSnapshot);
    await page.reload();
    await page.locator('#game-board .playing-card').first().waitFor({ timeout: 5000 });
    await page.getByRole('button', { name: 'Flip cards', exact: true }).tap();
    await page.waitForFunction(() => {
      const state = JSON.parse(localStorage.getItem('card-table:game:war'))?.snapshot;
      return state?.battle?.war === true;
    });
    const war = await snapshot(page, 'war');
    assert.equal(war.battle.winner, 'player');
    assert.equal(war.battle.playerCards.length, 2);
    assert.equal(war.battle.botCards.length, 2);
    assert.equal(war.playerDeck.length, 28);
    assert.equal(war.botDeck.length, 24);

    const endPool = makePool();
    const endTake = (suit, rank) => endPool.take(suit, rank);
    const lone = endTake('H', 2);
    const ace = endTake('S', 1);
    const endRest = endPool.rest();
    const endSnapshot = {
      v: 1,
      game: 'war',
      phase: 'ready',
      playerDeck: [lone],
      botDeck: [...endRest, ace],
      battle: null,
      result: null,
    };
    await page.evaluate((value) => {
      localStorage.setItem('card-table:game:war', JSON.stringify({ snapshot: value }));
    }, endSnapshot);
    await page.reload();
    await page.locator('#game-board .playing-card').first().waitFor({ timeout: 5000 });
    await page.getByRole('button', { name: 'Flip cards', exact: true }).tap();
    await page.waitForFunction(() => {
      const state = JSON.parse(localStorage.getItem('card-table:game:war'))?.snapshot;
      return state?.phase === 'roundOver';
    });
    const over = await snapshot(page, 'war');
    assert.equal(over.result.winner, 'bot');
    assert.equal(over.playerDeck.length, 0);
    assert.equal(over.botDeck.length, 52);
    assert.match(over.result.headline, /Remy wins the war/i);
    await page.getByRole('button', { name: 'New game', exact: true }).last().waitFor();
  });
});

test('haptics preference defaults on, persists, and gates vibration independently of sound', async () => {
  await withPage({ width: 390, height: 844 }, async (page, context) => {
    await context.addInitScript(() => {
      window.__vibrations = [];
      try {
        Object.defineProperty(navigator, 'vibrate', {
          configurable: true,
          value: (pattern) => { window.__vibrations.push(pattern); return true; },
        });
      } catch { /* unsupported browsers can still test the control state */ }
    });
    await page.goto(base);
    await page.locator('h1').waitFor({ timeout: 5000 });
    const haptics = page.getByRole('button', { name: 'Game haptics' });
    const sound = page.getByRole('button', { name: 'Game sound' });
    assert.equal(await haptics.getAttribute('aria-pressed'), 'true', 'Haptics default on');
    assert.equal(await page.evaluate(() => localStorage.getItem('card-table:haptics')), null, 'No stored override yet');

    await sound.tap();
    assert.equal(await sound.getAttribute('aria-pressed'), 'true');
    assert.ok((await page.evaluate(() => window.__vibrations.length)) > 0, 'Default haptics vibrate');
    const beforeOff = await page.evaluate(() => window.__vibrations.length);
    await haptics.tap();
    assert.equal(await haptics.getAttribute('aria-pressed'), 'false');
    assert.equal(await page.evaluate(() => localStorage.getItem('card-table:haptics')), 'false');
    assert.equal(await page.evaluate(() => window.__vibrations.length), beforeOff, 'Turning haptics off does not vibrate');

    await page.reload();
    await page.locator('h1').waitFor({ timeout: 5000 });
    assert.equal(await page.getByRole('button', { name: 'Game haptics' }).getAttribute('aria-pressed'), 'false');
    assert.equal(await page.getByRole('button', { name: 'Game sound' }).getAttribute('aria-pressed'), 'true');
    assert.equal(await page.evaluate(() => localStorage.getItem('card-table:sound')), 'true');
    await page.evaluate(() => { window.__vibrations = []; });
    await page.getByRole('button', { name: 'Game sound' }).tap();
    assert.equal(await page.getByRole('button', { name: 'Game sound' }).getAttribute('aria-pressed'), 'false');
    assert.equal(await page.evaluate(() => localStorage.getItem('card-table:sound')), 'false');
    assert.deepEqual(await page.evaluate(() => window.__vibrations), [], 'Sound toggle stays independent of haptics');

    await openGame(page, 'trash');
    await page.evaluate(() => { window.__vibrations = []; });
    await page.locator('#game-board [data-action="draw-stock"]').tap();
    await page.locator('#game-board [data-action="active-card"]').tap();
    assert.deepEqual(await page.evaluate(() => window.__vibrations), [], 'Game feedback is silenced when haptics are off');

    await page.evaluate(() => { window.__vibrations = []; });
    await page.getByRole('button', { name: 'Game haptics' }).tap();
    assert.equal(await page.getByRole('button', { name: 'Game haptics' }).getAttribute('aria-pressed'), 'true');
    assert.equal(await page.evaluate(() => localStorage.getItem('card-table:haptics')), 'true');
    assert.ok((await page.evaluate(() => window.__vibrations.length)) > 0, 'Re-enabled haptics vibrate again');
  });
});

test('automated accessibility audit of the catalog and every game', async () => {
  await withPage({ width: 390, height: 844 }, async (page, context) => {
    await context.addInitScript({ content: axe.source });
    const violations = [];
    async function audit(label) {
      const result = await page.evaluate(() => window.axe.run({
        runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'] },
      }));
      violations.push(...result.violations.map(({ id, nodes }) => ({
        screen: label,
        rule: id,
        elements: nodes.map(({ target, failureSummary }) => ({ target, failureSummary })),
      })));
    }
    await page.goto(base);
    await page.locator('h1').waitFor({ timeout: 5000 });
    await audit('Catalog');
    for (const slug of Object.keys(games)) {
      await openGame(page, slug);
      await audit(games[slug]);
    }
    assert.deepEqual(violations, []);
  });
});

test('an older cached stylesheet cannot break dark mode or touch dragging', async () => {
  await withPage({ width: 390, height: 844 }, async (page, context) => {
    await page.route(url => url.pathname.endsWith('/style.css') && !url.search, route => route.fulfill({
      contentType: 'text/css',
      body: ':root { background: #f6f1e6; } button, a { touch-action: manipulation; }',
    }));
    // Keep the deck in suit order so the first tableau card is the Ace of Spades.
    await page.addInitScript(() => { Math.random = () => 0.99999; });
    await openGame(page, 'klondike');
    const theme = page.getByLabel('Color theme');
    const surface = () => page.locator('html').evaluate(element => getComputedStyle(element).backgroundColor);
    await theme.selectOption('light');
    const light = await surface();
    await theme.selectOption('dark');
    assert.notEqual(await surface(), light, 'Dark mode changes the page surface');

    const ace = page.locator('#game-board button[data-zone="tableau"][data-card-id="0-S-1"]');
    const foundation = page.locator('#game-board button[data-zone="foundation"][data-index="0"]');
    assert.equal(await ace.evaluate(element => getComputedStyle(element).touchAction), 'none');
    const from = await ace.boundingBox();
    const to = await foundation.boundingBox();
    const touch = await context.newCDPSession(page);
    const start = { x: from.x + from.width / 2, y: from.y + from.height / 2 };
    const end = { x: to.x + to.width / 2, y: to.y + to.height / 2 };
    await touch.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [start] });
    await touch.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [end] });
    await page.locator('.card-drag-ghost').waitFor();
    await touch.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    const saved = await snapshot(page, 'klondike');
    assert.equal(saved.state.foundations[0][0]?.id, '0-S-1');
    assert.equal(await page.locator('.card-drag-ghost').count(), 0);
  });
});

test('a fresh mobile page can open every board offline after the initial visit', async () => {
  await withPage({ width: 390, height: 844 }, async (page, context) => {
    await page.goto(base);
    await page.waitForFunction(() => navigator.serviceWorker.controller, null, { timeout: 15000 });
    const installation = await page.evaluate(async () => {
      const manifestURL = document.querySelector('link[rel="manifest"]').href;
      const manifest = await (await fetch(manifestURL)).json();
      const icons = await Promise.all(manifest.icons.map(async (icon) => {
        const response = await fetch(new URL(icon.src, manifestURL));
        const image = await createImageBitmap(await response.blob());
        return [image.width, image.height];
      }));
      return { start: new URL(manifest.start_url, manifestURL).href, display: manifest.display, icons };
    });
    assert.equal(installation.start, base);
    assert.equal(installation.display, 'standalone');
    assert.deepEqual(installation.icons, [[192, 192], [512, 512]]);
    await context.setOffline(true);
    const offlinePage = await context.newPage();
    await openGame(offlinePage, 'spider');
    await offlinePage.goto(base);
    await offlinePage.locator('h1').waitFor({ timeout: 5000 });
    await offlinePage.locator('.hero-art').evaluate((photo) => photo.decode());
    for (const slug of Object.keys(games)) {
      await openGame(offlinePage, slug);
    }
  });
});
