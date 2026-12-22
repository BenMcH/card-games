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
    assert.equal(await links.count(), 3);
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
