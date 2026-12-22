import { deck, cardButton } from './cards.js';
import { feedback, installDrag } from './feedback.js?v=7';

// ---------------------------------------------------------------------------
// Shared helpers
// ---------------------------------------------------------------------------

const SUITS = ['S', 'H', 'D', 'C'];
const SUIT_NAMES = Object.freeze({ S: 'Spades', H: 'Hearts', D: 'Diamonds', C: 'Clubs' });
const RANK_NAMES = Object.freeze({
  1: 'Ace', 2: '2', 3: '3', 4: '4', 5: '5', 6: '6', 7: '7',
  8: '8', 9: '9', 10: '10', 11: 'Jack', 12: 'Queen', 13: 'King',
});

const mountedCleanups = new WeakMap();

function rankName(rank) {
  return RANK_NAMES[rank] || String(rank);
}

function cardName(card) {
  return `${rankName(card.rank)} of ${SUIT_NAMES[card.suit] || card.suit}`;
}

function clone(value) {
  return JSON.parse(JSON.stringify(value));
}

function make(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined && text !== null) node.textContent = text;
  return node;
}

function isPlainCard(card) {
  return Boolean(
    card && typeof card === 'object' &&
    typeof card.id === 'string' && card.id.length > 0 &&
    Number.isInteger(card.rank) && card.rank >= 1 && card.rank <= 13 &&
    SUITS.includes(card.suit)
  );
}

function isSpiderCard(card) {
  return isPlainCard(card) && typeof card.faceUp === 'boolean';
}

function allIdsUnique(cards) {
  const seen = new Set();
  for (const card of cards) {
    if (seen.has(card.id)) return false;
    seen.add(card.id);
  }
  return true;
}

function makeCardButton(card, options = {}) {
  const {
    faceDown = false, selected = false, label, focusKey,
    hint = false, extraClass = '', pressed, covered = false,
  } = options;
  const button = cardButton(card, { faceDown, selected, label });
  button.classList.add('patience-card');
  if (extraClass) button.classList.add(...extraClass.split(/\s+/).filter(Boolean));
  if (hint) button.classList.add('patience-hint');
  if (focusKey) button.dataset.focus = focusKey;
  if (typeof pressed === 'boolean') button.setAttribute('aria-pressed', pressed ? 'true' : 'false');
  if (covered) button.setAttribute('aria-disabled', 'true');
  if (button.getAttribute('type') !== 'button') button.type = 'button';
  // Keep every card inside the cell this game gives it, whatever the card CSS defaults are.
  button.style.width = '100%';
  button.style.height = 'auto';
  button.style.aspectRatio = '5 / 7';
  button.style.minWidth = '0';
  return button;
}

function currentFocusKey(root) {
  if (typeof document === 'undefined') return null;
  const active = document.activeElement;
  if (!active || !root.contains(active)) return null;
  const key = active.dataset ? active.dataset.focus : null;
  return key || null;
}

function findFocus(board, key) {
  if (!key) return null;
  for (const node of board.querySelectorAll('[data-focus]')) {
    if (node.dataset.focus === key && !node.disabled) return node;
  }
  return null;
}

function restoreBoardFocus(board, activeKey, fallbackKey, preferredKey) {
  if (!activeKey) return;
  let target = findFocus(board, activeKey) || findFocus(board, fallbackKey) || findFocus(board, preferredKey);
  if (!target) {
    for (const node of board.querySelectorAll('[data-focus]')) {
      if (!node.disabled) { target = node; break; }
    }
  }
  if (target && typeof target.focus === 'function') {
    try { target.focus({ preventScroll: true }); } catch { try { target.focus(); } catch { /* ignore */ } }
  }
}

function readSnapshot(api) {
  try {
    if (!api || typeof api.load !== 'function') return null;
    const raw = api.load();
    if (raw === null || raw === undefined) return null;
    return typeof raw === 'string' ? JSON.parse(raw) : raw;
  } catch {
    return null;
  }
}

function writeSnapshot(api, snapshot) {
  try {
    if (api && typeof api.save === 'function') api.save(snapshot);
  } catch { /* the host reports storage failures */ }
}

function announceTo(api, message) {
  try {
    if (api && typeof api.announce === 'function') api.announce(message);
  } catch { /* ignore */ }
}

function winTo(api, message) {
  try {
    if (api && typeof api.win === 'function') api.win(message);
  } catch { /* ignore */ }
}

function wireApi(api, handlers, isActive) {
  const offs = [];
  if (api && typeof api.on === 'function') {
    for (const action of Object.keys(handlers)) {
      try {
        const off = api.on(action, (...args) => {
          if (isActive()) handlers[action](...args);
        });
        if (typeof off === 'function') offs.push(off);
      } catch { /* ignore an action the host does not support */ }
    }
  }
  return () => {
    for (const off of offs) {
      try { off(); } catch { /* ignore */ }
    }
  };
}

function prepareHost(host) {
  const previous = mountedCleanups.get(host);
  if (typeof previous === 'function') {
    try { previous(); } catch { /* ignore */ }
  }
}

function createShell({ game, title }) {
  const root = make('section', 'patience');
  root.dataset.game = game;
  root.setAttribute('aria-label', `${title} game`);

  const top = make('div', 'patience-top');
  const meta = make('p', 'patience-meta', '');
  top.append(meta);

  const banner = make('div', 'patience-banner');
  banner.hidden = true;

  const board = make('div', `patience-board patience-board-${game}`);
  board.setAttribute('role', 'group');
  board.setAttribute('aria-label', `${title} board`);

  root.append(top, banner, board);
  return { root, top, meta, banner, board };
}

function showBanner(ui, kind, text) {
  if (!text) {
    ui.banner.hidden = true;
    ui.banner.textContent = '';
    ui.banner.className = 'patience-banner';
    return;
  }
  ui.banner.hidden = false;
  ui.banner.textContent = text;
  ui.banner.className = `patience-banner is-${kind}`;
}

function pluralMoves(count) {
  return `${count} move${count === 1 ? '' : 's'}`;
}

// ---------------------------------------------------------------------------
// Rules (exported as plain strings for the host's rules dialog)
// ---------------------------------------------------------------------------

export const spiderRules = [
  'Goal: remove all 104 cards by building eight complete King-to-Ace sequences of the same suit.',
  'Tableau columns build downward. A card may be placed on any face-up card that is one rank higher, regardless of suit.',
  'Only a run of face-up cards in descending order and the same suit can be moved together. Any single face-up card can move.',
  'Click or tap a face-up card to select its run, then click a destination card or an empty column. Click the selected card again to cancel.',
  'Any card or run can move into an empty column. You cannot deal from the stock while any column is empty.',
  'Stock: each deal adds one face-up card to every column. There are five deals of ten cards.',
  'A complete King-to-Ace same-suit run is cleared to the foundation automatically. Clear all eight foundations to win.',
  'Options: 1 suit (easiest), 2 suits, or 4 suits. Changing the suit count starts a new game.',
  'Undo reverses one move or deal, even after a win. Hint highlights a legal move, or the stock when a deal is the only move.',
];

export const pyramidRules = [
  'Goal: remove every card from the seven-row pyramid. Cards left in the stock or waste do not prevent a win.',
  'Pair two exposed cards whose ranks add up to 13: Ace (1) with Queen (12), 2 with Jack (11), 3 with 10, 4 with 9, 5 with 8, and 6 with 7. Kings are worth 13 and are removed on their own.',
  'A card is exposed when both cards directly below and touching it have been removed. All seven bottom-row cards are exposed from the start.',
  'The top card of the waste pile is also available. It can be paired with an exposed pyramid card, or removed alone if it is a King.',
  'Click or tap an exposed card to select it, then click its partner. Click a King to remove it immediately. Click the selected card again to cancel.',
  'Turn over one stock card at a time by clicking the stock. There is no redeal, so plan the order carefully.',
  'Undo reverses one removal or stock flip, even after a win. Hint highlights a legal removal, or the stock when no removal is available.',
];

export const tripeaksRules = [
  'Goal: clear all 28 tableau cards from the three peaks and the bottom row. Cards left in the stock or waste do not prevent a win.',
  'Turn over the top stock card to start the waste pile.',
  'Play an exposed tableau card onto the waste if its rank is one higher or one lower than the waste top. Suits do not matter.',
  'Aces wrap around: a 2 or a King can be played on an Ace, and a Queen or an Ace can be played on a King.',
  'A tableau card is exposed when every card covering it has been removed. Bottom-row cards are exposed from the start, and clearing a card can free up to two cards above it.',
  'Only the top waste card is available. Playing a tableau card places it on the waste as the new top card.',
  'There is no redeal. If the stock is empty and no exposed card matches the waste, the game is over; use Undo or start a new game.',
  'Undo reverses one play or stock flip, even after a win. Hint highlights a legal card to play, or the stock when no card matches.',
];

// ---------------------------------------------------------------------------
// Spider Solitaire
// ---------------------------------------------------------------------------

const SPIDER_HISTORY_LIMIT = 80;

function spiderSuitFor(suit, suits) {
  if (suits === 1) return 'S';
  if (suits === 2) return suit === 'S' || suit === 'D' ? 'S' : 'H';
  return suit;
}

export function mountSpider(host, api = {}) {
  if (!host) throw new Error('mountSpider requires a host element');
  prepareHost(host);

  const ui = createShell({ game: 'spider', title: 'Spider Solitaire' });
  let state = null;
  let selected = null;
  let hint = null;
  let hintMoves = null;
  let hintIndex = 0;
  let destroyed = false;
  let stopApi = null;
  const suitButtons = [];

  // ------------------------------------------------------------------ state

  function freshSpiderState(suits) {
    const raw = Array.from(deck(2));
    const cards = [];
    for (let i = 0; i < 104; i++) {
      const source = raw[i] || { rank: (i % 13) + 1, suit: SUITS[Math.floor(i / 13) % 4] };
      cards.push({
        id: `s${i}`,
        rank: source.rank,
        suit: spiderSuitFor(source.suit, suits),
        faceUp: false,
      });
    }
    const tableau = Array.from({ length: 10 }, () => []);
    for (let i = 0; i < 54; i++) {
      const card = cards[i];
      card.faceUp = i >= 44;
      tableau[i % 10].push(card);
    }
    const stock = cards.slice(54);
    return { suits, tableau, stock, foundations: [], history: [], moves: 0, won: false };
  }

  function captureSpiderCore() {
    return clone({
      tableau: state.tableau,
      stock: state.stock,
      foundations: state.foundations,
      moves: state.moves,
    });
  }

  function restoreSpiderCore(core) {
    state.tableau = clone(core.tableau);
    state.stock = clone(core.stock);
    state.foundations = clone(core.foundations);
    state.moves = core.moves;
  }

  function pushSpiderHistory() {
    state.history.push(captureSpiderCore());
    if (state.history.length > SPIDER_HISTORY_LIMIT) {
      state.history.splice(0, state.history.length - SPIDER_HISTORY_LIMIT);
    }
  }

  function spiderSnapshot() {
    return clone({
      version: 1,
      game: 'spider',
      suits: state.suits,
      tableau: state.tableau,
      stock: state.stock,
      foundations: state.foundations,
      history: state.history,
      moves: state.moves,
      won: state.won,
    });
  }

  function persistSpider() {
    writeSnapshot(api, spiderSnapshot());
  }

  function readSpiderCore(raw) {
    if (!raw || typeof raw !== 'object') return null;
    const { tableau, stock, foundations } = raw;
    if (!Array.isArray(tableau) || tableau.length !== 10 || !tableau.every(Array.isArray)) return null;
    if (!Array.isArray(stock) || stock.length % 10 !== 0) return null;
    if (!Array.isArray(foundations) || foundations.length > 8) return null;
    if (!foundations.every(run => Array.isArray(run) && run.length === 13)) return null;
    const cards = [];
    for (const col of tableau) {
      for (const card of col) {
        if (!isSpiderCard(card)) return null;
        cards.push(card);
      }
    }
    for (const card of stock) {
      if (!isSpiderCard(card)) return null;
      cards.push(card);
    }
    for (const run of foundations) {
      for (const card of run) {
        if (!isSpiderCard(card)) return null;
        cards.push(card);
      }
    }
    if (cards.length !== 104 || !allIdsUnique(cards)) return null;
    const moves = Number.isInteger(raw.moves) && raw.moves >= 0 ? raw.moves : 0;
    const result = {
      tableau: clone(tableau),
      stock: clone(stock),
      foundations: clone(foundations),
      moves,
    };
    // A saved tableau always has face-up tops; repair gracefully if needed.
    for (const col of result.tableau) {
      if (col.length && !col[col.length - 1].faceUp) col[col.length - 1].faceUp = true;
    }
    return result;
  }

  function readSpiderSnapshot(raw) {
    if (!raw || typeof raw !== 'object' || raw.game !== 'spider' || raw.version !== 1) return null;
    if (![1, 2, 4].includes(raw.suits)) return null;
    const core = readSpiderCore(raw);
    if (!core) return null;
    const history = [];
    if (Array.isArray(raw.history)) {
      for (const entry of raw.history.slice(-SPIDER_HISTORY_LIMIT)) {
        const parsed = readSpiderCore(entry);
        if (parsed) history.push(parsed);
      }
    }
    return {
      suits: raw.suits,
      tableau: core.tableau,
      stock: core.stock,
      foundations: core.foundations,
      history,
      moves: core.moves,
      won: core.foundations.length === 8,
    };
  }

  // ------------------------------------------------------------------ rules

  function resetHint() {
    hint = null;
    hintMoves = null;
    hintIndex = 0;
  }

  function spiderRunStart(col) {
    const n = col.length;
    if (!n || !col[n - 1].faceUp) return -1;
    let i = n - 1;
    while (i > 0) {
      const prev = col[i - 1];
      const cur = col[i];
      if (prev.faceUp && prev.suit === cur.suit && prev.rank === cur.rank + 1) i--;
      else break;
    }
    return i;
  }

  function canSpiderMoveTo(from, startIdx, to) {
    if (from === to) return false;
    const col = state.tableau[from];
    if (!col || !col[startIdx]) return false;
    const runStart = spiderRunStart(col);
    if (runStart < 0 || startIdx < runStart) return false;
    const moving = col[startIdx];
    const dest = state.tableau[to];
    if (!dest) return false;
    if (!dest.length) return true;
    const top = dest[dest.length - 1];
    return top.faceUp && top.rank === moving.rank + 1;
  }

  function spiderSettle() {
    let changed = true;
    while (changed) {
      changed = false;
      for (let c = 0; c < 10; c++) {
        const col = state.tableau[c];
        const top = col[col.length - 1];
        if (top && !top.faceUp) {
          top.faceUp = true;
          changed = true;
        }
        if (col.length >= 13) {
          const run = col.slice(-13);
          const complete = run[0].rank === 13 && run.every((card, i) => (
            card.faceUp && card.suit === run[0].suit && card.rank === 13 - i
          ));
          if (complete) {
            col.splice(-13);
            state.foundations.push(run);
            changed = true;
          }
        }
      }
    }
  }

  function spiderHints() {
    const moves = [];
    for (let from = 0; from < 10; from++) {
      const col = state.tableau[from];
      if (!col.length) continue;
      const runStart = spiderRunStart(col);
      if (runStart < 0) continue;
      for (let start = runStart; start < col.length; start++) {
        const moving = col[start];
        const exposes = start > 0 && !col[start - 1].faceUp;
        let best = null;
        for (let to = 0; to < 10; to++) {
          if (to === from) continue;
          const dest = state.tableau[to];
          let empty = false;
          let sameSuit = false;
          if (!dest.length) {
            if (start === 0) continue; // relocating a whole column to an empty one is never useful
            empty = true;
          } else {
            const top = dest[dest.length - 1];
            if (!top.faceUp || top.rank !== moving.rank + 1) continue;
            sameSuit = top.suit === moving.suit;
          }
          let score = col.length - start;
          if (exposes) score += 120;
          if (!empty) score += 25;
          if (sameSuit) score += 45;
          if (empty && !exposes) score -= 40;
          if (!best || score > best.score) best = { to, score };
        }
        if (best) moves.push({ from, start, to: best.to, score: best.score });
      }
    }
    moves.sort((a, b) => (
      b.score - a.score || a.from - b.from || a.start - b.start || a.to - b.to
    ));
    return moves;
  }

  function spiderStuck() {
    return !state.won && state.stock.length === 0 && spiderHints().length === 0;
  }

  function spiderRunLabel(col, start) {
    const first = col[start];
    const last = col[col.length - 1];
    if (start === col.length - 1) return cardName(first);
    return `${cardName(first)} down to ${cardName(last)}`;
  }

  function describeSpiderHint(move) {
    if (move.kind === 'deal') return 'Deal a new row of 10 cards from the stock.';
    const col = state.tableau[move.from];
    const dest = state.tableau[move.to];
    const runText = spiderRunLabel(col, move.start);
    if (!dest.length) return `Move the ${runText} to empty column ${move.to + 1}.`;
    const top = dest[dest.length - 1];
    return `Move the ${runText} onto the ${cardName(top)} in column ${move.to + 1}.`;
  }

  function spiderWinMessage() {
    return `You win Spider Solitaire in ${pluralMoves(state.moves)}! All eight foundations are complete.`;
  }

  // --------------------------------------------------------------- controls

  function finishSpiderWin() {
    winTo(api, spiderWinMessage());
  }

  function newSpiderGame(suits) {
    const nextSuits = [1, 2, 4].includes(suits) ? suits : 1;
    state = freshSpiderState(nextSuits);
    selected = null;
    resetHint();
    api.begin?.();
    persistSpider();
    renderSpiderAll();
    announceTo(api, `New ${nextSuits}-suit Spider game started.`);
  }

  function undoSpider() {
    if (state.won) {
      // Undo is allowed after a win; the stored position is the pre-win move.
    }
    if (!state.history.length) {
      announceTo(api, 'Nothing to undo.');
      return;
    }
    const core = state.history.pop();
    restoreSpiderCore(core);
    state.won = state.foundations.length === 8;
    selected = null;
    resetHint();
    persistSpider();
    renderSpiderAll();
    announceTo(api, 'Undid the last move.');
  }

  function hintSpider() {
    if (state.won) {
      announceTo(api, 'Game complete. Tap Undo or New game in the toolbar.');
      return;
    }
    selected = null;
    const moves = spiderHints();
    if (moves.length) {
      if (hintMoves && hintMoves.length === moves.length) {
        hintIndex = (hintIndex + 1) % moves.length;
      } else {
        hintIndex = 0;
      }
      hintMoves = moves;
      const move = moves[hintIndex];
      hint = { kind: 'move', from: move.from, start: move.start, to: move.to };
      renderSpiderAll();
      announceTo(api, `Hint: ${describeSpiderHint(hint)}`);
      return;
    }
    if (state.stock.length > 0) {
      if (state.tableau.some(col => col.length === 0)) {
        resetHint();
        renderSpiderAll();
        announceTo(api, 'No card moves found. Fill the empty column before dealing from the stock.');
        return;
      }
      hintMoves = [{ kind: 'deal' }];
      hintIndex = 0;
      hint = { kind: 'deal' };
      renderSpiderAll();
      announceTo(api, 'Hint: Deal a new row of 10 cards from the stock.');
      return;
    }
    resetHint();
    renderSpiderAll();
    announceTo(api, 'No moves left. Undo a move or tap New game in the toolbar.');
  }

  function spiderMove(from, startIdx, to) {
    const sourceBefore = state.tableau[from];
    const destBefore = state.tableau[to];
    const moving = sourceBefore.slice(startIdx);
    if (!moving.length) return;
    const destTopBefore = destBefore.length ? destBefore[destBefore.length - 1] : null;
    const firstId = moving[0].id;
    const wasWon = state.won;

    pushSpiderHistory();
    selected = null;
    resetHint();
    state.tableau[from] = sourceBefore.slice(0, startIdx);
    state.tableau[to] = destBefore.concat(moving);
    const foundationsBefore = state.foundations.length;
    spiderSettle();
    state.moves += 1;
    if (state.foundations.length === 8) state.won = true;
    const wonNow = state.won && !wasWon;
    const completed = state.foundations.length - foundationsBefore;

    feedback(wonNow ? 'win' : 'move');
    persistSpider();
    renderSpiderAll(`card:${firstId}`);
    if (wonNow) {
      finishSpiderWin();
      return;
    }
    const what = moving.length === 1
      ? `the ${cardName(moving[0])}`
      : `the ${moving.length}-card run (${cardName(moving[0])} down to ${cardName(moving[moving.length - 1])})`;
    let message = destTopBefore
      ? `Moved ${what} onto the ${cardName(destTopBefore)} in column ${to + 1}.`
      : `Moved ${what} to empty column ${to + 1}.`;
    if (completed > 0) {
      message += ` Completed ${completed === 1 ? 'a full sequence' : `${completed} full sequences`}!`;
    }
    announceTo(api, message);
  }

  function onSpiderStock() {
    if (state.won) {
      feedback('invalid');
      announceTo(api, 'Game complete. Tap Undo or New game in the toolbar.');
      return;
    }
    if (!state.stock.length) {
      feedback('invalid');
      announceTo(api, 'The stock is empty.');
      return;
    }
    if (state.tableau.some(col => col.length === 0)) {
      feedback('invalid');
      announceTo(api, 'Fill the empty column before dealing from the stock.');
      return;
    }
    const wasWon = state.won;
    pushSpiderHistory();
    selected = null;
    resetHint();
    const foundationsBefore = state.foundations.length;
    for (let c = 0; c < 10; c++) {
      const card = state.stock.pop();
      if (!card) break;
      card.faceUp = true;
      state.tableau[c].push(card);
    }
    spiderSettle();
    state.moves += 1;
    if (state.foundations.length === 8) state.won = true;
    const wonNow = state.won && !wasWon;
    const completed = state.foundations.length - foundationsBefore;

    feedback(wonNow ? 'win' : 'move');
    persistSpider();
    renderSpiderAll();
    if (wonNow) {
      finishSpiderWin();
      return;
    }
    let message = 'Dealt a new row of 10 cards.';
    if (completed > 0) {
      message += ` Completed ${completed === 1 ? 'a full sequence' : `${completed} full sequences`}!`;
    }
    announceTo(api, message);
  }

  function selectSpiderSource(colIdx, idx, card) {
    selected = { col: colIdx, index: idx };
    resetHint();
    feedback('select');
    renderSpiderAll();
    announceTo(api, `Selected ${cardName(card)}.`);
  }

  function spiderMoveRuleText(colIdx, idx) {
    const card = state.tableau[colIdx][idx];
    const needed = card.rank + 1;
    if (needed > 13) return 'A King can only move to an empty column.';
    return `Place it on a ${rankName(needed)} or in an empty column.`;
  }

  function onSpiderCardClick(colIdx, idx) {
    if (state.won) {
      feedback('invalid');
      announceTo(api, 'Game complete. Tap Undo or New game in the toolbar.');
      return;
    }
    const col = state.tableau[colIdx];
    const card = col[idx];
    if (!card) return;
    const runStart = spiderRunStart(col);
    const movableStart = card.faceUp && idx >= runStart;

    if (selected) {
      if (selected.col === colIdx) {
        if (selected.index === idx) {
          selected = null;
          resetHint();
          feedback('select');
          renderSpiderAll();
          announceTo(api, 'Selection cleared.');
          return;
        }
        if (movableStart) {
          selectSpiderSource(colIdx, idx, card);
          return;
        }
        selected = null;
        resetHint();
        feedback('invalid');
        renderSpiderAll();
        announceTo(api, card.faceUp
          ? 'That card cannot move. Only a same-suit descending run can move.'
          : 'That card is face down.');
        return;
      }
      if (canSpiderMoveTo(selected.col, selected.index, colIdx)) {
        spiderMove(selected.col, selected.index, colIdx);
        return;
      }
      if (movableStart) {
        selectSpiderSource(colIdx, idx, card);
        return;
      }
      const rule = spiderMoveRuleText(selected.col, selected.index);
      selected = null;
      resetHint();
      feedback('invalid');
      renderSpiderAll();
      announceTo(api, card.faceUp
        ? `Can't move there. ${rule}`
        : 'That card is face down.');
      return;
    }

    if (!card.faceUp) {
      feedback('invalid');
      announceTo(api, 'That card is face down. Only face-up cards can move.');
      return;
    }
    if (idx < runStart) {
      feedback('invalid');
      announceTo(api, 'That card cannot move. Only a same-suit descending run can move.');
      return;
    }
    selectSpiderSource(colIdx, idx, card);
  }

  function onSpiderEmptyClick(colIdx) {
    if (state.won) {
      feedback('invalid');
      announceTo(api, 'Game complete. Tap Undo or New game in the toolbar.');
      return;
    }
    if (!selected) {
      feedback('invalid');
      announceTo(api, `Empty column ${colIdx + 1}. Select a card to move here.`);
      return;
    }
    if (canSpiderMoveTo(selected.col, selected.index, colIdx)) {
      spiderMove(selected.col, selected.index, colIdx);
      return;
    }
    selected = null;
    resetHint();
    feedback('invalid');
    renderSpiderAll();
    announceTo(api, 'Select a card first.');
  }

  // ---------------------------------------------------------------- render

  function renderSpiderBoard(fallbackKey) {
    const activeKey = currentFocusKey(ui.root);
    const frag = document.createDocumentFragment();
    let preferredKey = null;

    const topRow = make('div', 'patience-spider-top');
    const stockWrap = make('div', 'patience-stock-wrap');
    if (state.stock.length > 0) {
      const stockTop = state.stock[state.stock.length - 1];
      const isHint = Boolean(hint && hint.kind === 'deal');
      const label = `Stock, ${state.stock.length} cards remaining. Deal a new row of 10 cards.`;
      const stockBtn = makeCardButton(stockTop, {
        faceDown: true,
        label,
        focusKey: 'stock',
        hint: isHint,
      });
      stockBtn.addEventListener('click', onSpiderStock);
      stockWrap.append(stockBtn);
      const badge = make('span', 'patience-count', String(state.stock.length));
      badge.setAttribute('aria-hidden', 'true');
      stockWrap.append(badge);
    } else {
      const emptyStock = make('button', 'patience-slot', 'Empty');
      emptyStock.type = 'button';
      emptyStock.disabled = true;
      emptyStock.setAttribute('aria-label', 'Stock empty');
      stockWrap.append(emptyStock);
    }

    const foundations = make('div', 'patience-foundations');
    foundations.setAttribute('role', 'img');
    foundations.setAttribute('aria-label', `Foundations: ${state.foundations.length} of 8 complete`);
    for (let i = 0; i < 8; i++) {
      const filled = i < state.foundations.length;
      const dot = make('span', `patience-found${filled ? ' is-filled' : ''}`, filled ? '✓' : '');
      dot.setAttribute('aria-hidden', 'true');
      foundations.append(dot);
    }
    topRow.append(stockWrap, foundations);
    frag.append(topRow);

    const tableau = make('div', 'patience-tableau patience-tableau-spider');
    for (let c = 0; c < 10; c++) {
      const pile = make('div', 'patience-pile patience-pile-spider');
      pile.dataset.col = String(c);
      const col = state.tableau[c];
      if (!col.length) {
        const empty = make('button', 'patience-slot', '');
        empty.type = 'button';
        empty.dataset.focus = `empty:${c}`;
        empty.setAttribute('aria-label', `Empty column ${c + 1}. Select a card and move it here.`);
        if (hint && hint.kind === 'move' && hint.to === c) empty.classList.add('patience-hint');
        empty.addEventListener('click', () => onSpiderEmptyClick(c));
        pile.append(empty);
      } else {
        const runStart = spiderRunStart(col);
        for (let i = 0; i < col.length; i++) {
          const card = col[i];
          const faceDown = !card.faceUp;
          const isSel = Boolean(selected && selected.col === c && selected.index === i);
          const isHintSource = Boolean(hint && hint.kind === 'move' && hint.from === c && i >= hint.start);
          const isHintTarget = Boolean(hint && hint.kind === 'move' && hint.to === c && i === col.length - 1);
          const selectable = !faceDown && i >= runStart;
          const inSelectedRun = Boolean(selected && selected.col === c && !faceDown && i >= selected.index);
          let label;
          if (faceDown) {
            label = `Face-down card, column ${c + 1}, row ${i + 1} of ${col.length}.`;
          } else {
            label = `${cardName(card)}, column ${c + 1}, row ${i + 1} of ${col.length}${inSelectedRun ? ', selected' : ''}${isHintSource || isHintTarget ? ', hint' : ''}.`;
          }
          const btn = makeCardButton(card, {
            faceDown,
            selected: isSel,
            label,
            focusKey: `card:${card.id}`,
            hint: isHintSource || isHintTarget,
            pressed: selectable ? inSelectedRun : undefined,
            extraClass: inSelectedRun ? 'patience-run-selected' : '',
          });
          if (inSelectedRun) btn.classList.add('patience-run-selected');
          btn.dataset.col = String(c);
          btn.dataset.row = String(i);
          btn.dataset.cardId = card.id;
          if (!preferredKey && !faceDown) preferredKey = `card:${card.id}`;
          if (i > 0) {
            const prev = col[i - 1];
            // Cards overlap by percentage of their width: height is 1.4 x width.
            const strip = prev.faceUp ? 0.38 : 0.18;
            btn.style.marginTop = `${(-(1 - strip) * 140).toFixed(1)}%`;
          }
          btn.addEventListener('click', () => onSpiderCardClick(c, i));
          pile.append(btn);
        }
      }
      tableau.append(pile);
    }
    frag.append(tableau);

    ui.board.replaceChildren(frag);
    restoreBoardFocus(ui.board, activeKey, fallbackKey, preferredKey);
  }

  function renderSpiderAll(fallbackKey) {
    for (const btn of suitButtons) {
      btn.setAttribute('aria-pressed', btn.dataset.suits === String(state.suits) ? 'true' : 'false');
    }
    ui.meta.textContent = `Moves ${state.moves} · Foundations ${state.foundations.length}/8`;
    if (state.won) {
      showBanner(ui, 'win', `You win! ${pluralMoves(state.moves)} · all eight foundations complete. Tap New game in the toolbar to play again.`);
    } else if (spiderStuck()) {
      showBanner(ui, 'warn', 'No moves left. Undo a move or tap New game in the toolbar.');
    } else {
      showBanner(ui, '');
    }
    renderSpiderBoard(fallbackKey);
  }

  // ---------------------------------------------------------------- startup

  const options = make('div', 'patience-options');
  options.setAttribute('role', 'group');
  options.setAttribute('aria-label', 'Number of suits');
  const optionsLabel = make('span', 'patience-options-label', 'Suits');
  optionsLabel.setAttribute('aria-hidden', 'true');
  options.append(optionsLabel);
  for (const count of [1, 2, 4]) {
    const btn = make('button', 'patience-chip', count === 1 ? '1 suit' : `${count} suits`);
    btn.type = 'button';
    btn.dataset.suits = String(count);
    btn.setAttribute('aria-pressed', 'false');
    btn.addEventListener('click', () => {
      if (!state) return;
      if (state.suits === count) {
        announceTo(api, `Already playing with ${count} suit${count === 1 ? '' : 's'}.`);
        return;
      }
      if (state.won) {
        announceTo(api, 'Game complete. Tap New game in the toolbar, then choose the suit count.');
        return;
      }
      newSpiderGame(count);
    });
    suitButtons.push(btn);
    options.append(btn);
  }
  ui.top.append(options);

  const loaded = readSpiderSnapshot(readSnapshot(api));
  if (loaded) {
    state = loaded;
  } else {
    state = freshSpiderState(1);
    persistSpider();
  }

  host.replaceChildren(ui.root);
  stopApi = wireApi(api, {
    new: () => newSpiderGame(state.suits),
    undo: undoSpider,
    hint: hintSpider,
  }, () => !destroyed);

  renderSpiderAll();
  if (state.won) announceTo(api, `Game complete in ${pluralMoves(state.moves)}. Tap New game in the toolbar to play again.`);
  else if (loaded) announceTo(api, `Game restored. Moves ${state.moves}.`);
  else announceTo(api, `New ${state.suits}-suit Spider game. Select a face-up card, then choose where to move it.`);

  const stopDrag = installDrag(ui.root, {
    cardSelector: '.patience-card',
    canStart(card) {
      if (!card.dataset.col || card.dataset.row === undefined) return false;
      const colIdx = Number(card.dataset.col);
      const idx = Number(card.dataset.row);
      const col = state.tableau[colIdx];
      return Boolean(col && col[idx] && col[idx].faceUp);
    },
    resolveTarget(hit) {
      return hit.closest?.('.patience-pile-spider') ?? null;
    },
    onDrop(card, target) {
      if (!card.isConnected || !target) return;
      const from = Number(card.dataset.col);
      const idx = Number(card.dataset.row);
      const to = Number(target.dataset.col);
      if (!Number.isInteger(from) || !Number.isInteger(idx) || !Number.isInteger(to)) return;
      if (to === from) return;
      if (state.won) {
        feedback('invalid');
        announceTo(api, 'Game complete. Tap Undo or New game in the toolbar.');
        return;
      }
      const col = state.tableau[from];
      const moving = col && col[idx];
      if (!moving) return;
      const runStart = spiderRunStart(col);
      const movable = moving.faceUp && idx >= runStart;
      hint = null;
      if (!movable) {
        selected = null;
        resetHint();
        feedback('invalid');
        renderSpiderAll();
        announceTo(api, moving.faceUp
          ? 'That card cannot move. Only a same-suit descending run can move.'
          : 'That card is face down.');
        return;
      }
      if (!canSpiderMoveTo(from, idx, to)) {
        const rule = spiderMoveRuleText(from, idx);
        selected = null;
        resetHint();
        feedback('invalid');
        renderSpiderAll();
        announceTo(api, `Can't move there. ${rule}`);
        return;
      }
      selected = { col: from, index: idx };
      spiderMove(from, idx, to);
    },
  });

  const destroy = () => {
    if (destroyed) return;
    destroyed = true;
    stopDrag();
    if (stopApi) stopApi();
    if (ui.root.parentNode) ui.root.parentNode.removeChild(ui.root);
    if (mountedCleanups.get(host) === destroy) mountedCleanups.delete(host);
  };
  mountedCleanups.set(host, destroy);
  return destroy;
}

// ---------------------------------------------------------------------------
// Pyramid Solitaire
// ---------------------------------------------------------------------------

const PYRAMID_HISTORY_LIMIT = 100;

export function mountPyramid(host, api = {}) {
  if (!host) throw new Error('mountPyramid requires a host element');
  prepareHost(host);

  const ui = createShell({ game: 'pyramid', title: 'Pyramid' });
  let state = null;
  let selected = null;
  let hint = null;
  let hintMoves = null;
  let hintIndex = 0;
  let destroyed = false;
  let stopApi = null;

  // ------------------------------------------------------------------ state

  function freshPyramidState() {
    const raw = Array.from(deck(1));
    const cards = [];
    for (let i = 0; i < 52; i++) {
      const source = raw[i] || { rank: (i % 13) + 1, suit: SUITS[Math.floor(i / 13) % 4] };
      cards.push({ id: `p${i}`, rank: source.rank, suit: source.suit });
    }
    const pyramid = [];
    let next = 0;
    for (let r = 0; r < 7; r++) {
      const row = [];
      for (let i = 0; i <= r; i++) row.push(cards[next++]);
      pyramid.push(row);
    }
    const stock = cards.slice(next);
    return { pyramid, stock, waste: [], history: [], moves: 0, won: false };
  }

  function pyramidCount(tableau) {
    let count = 0;
    for (const row of tableau) for (const cell of row) if (cell) count += 1;
    return count;
  }

  function pyramidIsWon(tableau) {
    return pyramidCount(tableau) === 0;
  }

  function capturePyramidCore() {
    return clone({
      pyramid: state.pyramid,
      stock: state.stock,
      waste: state.waste,
      moves: state.moves,
    });
  }

  function restorePyramidCore(core) {
    state.pyramid = clone(core.pyramid);
    state.stock = clone(core.stock);
    state.waste = clone(core.waste);
    state.moves = core.moves;
  }

  function pushPyramidHistory() {
    state.history.push(capturePyramidCore());
    if (state.history.length > PYRAMID_HISTORY_LIMIT) {
      state.history.splice(0, state.history.length - PYRAMID_HISTORY_LIMIT);
    }
  }

  function pyramidSnapshot() {
    return clone({
      version: 1,
      game: 'pyramid',
      pyramid: state.pyramid,
      stock: state.stock,
      waste: state.waste,
      history: state.history,
      moves: state.moves,
      won: state.won,
    });
  }

  function persistPyramid() {
    writeSnapshot(api, pyramidSnapshot());
  }

  function readPyramidCore(raw) {
    if (!raw || typeof raw !== 'object') return null;
    const { pyramid, stock, waste } = raw;
    if (!Array.isArray(pyramid) || pyramid.length !== 7) return null;
    for (let r = 0; r < 7; r++) {
      if (!Array.isArray(pyramid[r]) || pyramid[r].length !== r + 1) return null;
    }
    if (!Array.isArray(stock) || !Array.isArray(waste)) return null;
    const cards = [];
    for (const row of pyramid) {
      for (const cell of row) {
        if (cell === null) continue;
        if (!isPlainCard(cell)) return null;
        cards.push(cell);
      }
    }
    for (const card of stock) {
      if (!isPlainCard(card)) return null;
      cards.push(card);
    }
    for (const card of waste) {
      if (!isPlainCard(card)) return null;
      cards.push(card);
    }
    // Cleared pairs and kings leave the saved board entirely.
    if (cards.length > 52 || !allIdsUnique(cards)) return null;
    const moves = Number.isInteger(raw.moves) && raw.moves >= 0 ? raw.moves : 0;
    return {
      pyramid: clone(pyramid),
      stock: clone(stock),
      waste: clone(waste),
      moves,
    };
  }

  function readPyramidSnapshot(raw) {
    if (!raw || typeof raw !== 'object' || raw.game !== 'pyramid' || raw.version !== 1) return null;
    const core = readPyramidCore(raw);
    if (!core) return null;
    const history = [];
    if (Array.isArray(raw.history)) {
      for (const entry of raw.history.slice(-PYRAMID_HISTORY_LIMIT)) {
        const parsed = readPyramidCore(entry);
        if (parsed) history.push(parsed);
      }
    }
    return {
      pyramid: core.pyramid,
      stock: core.stock,
      waste: core.waste,
      history,
      moves: core.moves,
      won: pyramidIsWon(core.pyramid),
    };
  }

  // ------------------------------------------------------------------ rules

  function resetHint() {
    hint = null;
    hintMoves = null;
    hintIndex = 0;
  }

  function isExposed(pyramid, r, i) {
    const cell = pyramid[r] && pyramid[r][i];
    if (!cell) return false;
    if (r === 6) return true;
    return pyramid[r + 1][i] === null && pyramid[r + 1][i + 1] === null;
  }

  function pyramidHints() {
    const exposed = [];
    for (let r = 0; r < 7; r++) {
      for (let i = 0; i < state.pyramid[r].length; i++) {
        if (isExposed(state.pyramid, r, i)) exposed.push({ r, i, card: state.pyramid[r][i] });
      }
    }
    const moves = [];
    for (const cell of exposed) {
      if (cell.card.rank === 13) moves.push({ kind: 'king', r: cell.r, i: cell.i });
    }
    for (let a = 0; a < exposed.length; a++) {
      for (let b = a + 1; b < exposed.length; b++) {
        if (exposed[a].card.rank + exposed[b].card.rank === 13) {
          moves.push({
            kind: 'pair',
            a: { r: exposed[a].r, i: exposed[a].i },
            b: { r: exposed[b].r, i: exposed[b].i },
          });
        }
      }
    }
    const wasteTop = state.waste[state.waste.length - 1];
    if (wasteTop) {
      for (const cell of exposed) {
        if (cell.card.rank + wasteTop.rank === 13) {
          moves.push({ kind: 'waste-pair', r: cell.r, i: cell.i });
        }
      }
      if (wasteTop.rank === 13) moves.push({ kind: 'waste-king' });
    }
    return moves;
  }

  function pyramidStuck() {
    return !state.won && state.stock.length === 0 && pyramidHints().length === 0;
  }

  function describePyramidHint(move) {
    switch (move.kind) {
      case 'stock':
        return 'Turn over the next stock card.';
      case 'king':
        return `Remove the ${cardName(state.pyramid[move.r][move.i])} from the pyramid.`;
      case 'pair': {
        const a = state.pyramid[move.a.r][move.a.i];
        const b = state.pyramid[move.b.r][move.b.i];
        return `Pair the ${cardName(a)} with the ${cardName(b)} to make 13.`;
      }
      case 'waste-king':
        return `Remove the ${cardName(state.waste[state.waste.length - 1])} from the waste.`;
      case 'waste-pair': {
        const w = state.waste[state.waste.length - 1];
        const p = state.pyramid[move.r][move.i];
        return `Pair the ${cardName(w)} from the waste with the ${cardName(p)} in the pyramid to make 13.`;
      }
      default:
        return '';
    }
  }

  function pyramidWinMessage() {
    return `Pyramid cleared in ${pluralMoves(state.moves)}!`;
  }

  // --------------------------------------------------------------- controls

  function finishPyramidWin() {
    winTo(api, pyramidWinMessage());
  }

  function newPyramidGame() {
    state = freshPyramidState();
    selected = null;
    resetHint();
    persistPyramid();
    renderPyramidAll();
    announceTo(api, 'New Pyramid game started.');
  }

  function undoPyramid() {
    if (!state.history.length) {
      announceTo(api, 'Nothing to undo.');
      return;
    }
    const core = state.history.pop();
    restorePyramidCore(core);
    state.won = pyramidIsWon(state.pyramid);
    selected = null;
    resetHint();
    persistPyramid();
    renderPyramidAll();
    announceTo(api, 'Undid the last move.');
  }

  function hintPyramid() {
    if (state.won) {
      announceTo(api, 'The pyramid is already cleared! Tap Undo or New game in the toolbar.');
      return;
    }
    selected = null;
    let list = pyramidHints();
    if (!list.length && state.stock.length > 0) list = [{ kind: 'stock' }];
    if (!list.length) {
      resetHint();
      renderPyramidAll();
      announceTo(api, 'No moves left. Undo a move or tap New game in the toolbar.');
      return;
    }
    if (hintMoves && hintMoves.length === list.length) {
      hintIndex = (hintIndex + 1) % list.length;
    } else {
      hintIndex = 0;
    }
    hintMoves = list;
    hint = list[hintIndex];
    renderPyramidAll();
    announceTo(api, `Hint: ${describePyramidHint(hint)}`);
  }

  function selectPyramidCell(r, i) {
    const card = state.pyramid[r][i];
    selected = { r, i };
    resetHint();
    feedback('select');
    renderPyramidAll();
    announceTo(api, `Selected ${cardName(card)}.`);
  }

  function removePyramidKing(r, i) {
    const card = state.pyramid[r][i];
    if (!card) return;
    pushPyramidHistory();
    selected = null;
    resetHint();
    state.pyramid[r][i] = null;
    state.moves += 1;
    const wonNow = pyramidIsWon(state.pyramid);
    state.won = wonNow;
    feedback(wonNow ? 'win' : 'move');
    persistPyramid();
    renderPyramidAll();
    if (wonNow) {
      finishPyramidWin();
      return;
    }
    announceTo(api, `Removed the ${cardName(card)} from the pyramid.`);
  }

  function removePyramidPair(a, b) {
    const aCell = state.pyramid[a.r] ? state.pyramid[a.r][a.i] : null;
    const bCell = state.pyramid[b.r] ? state.pyramid[b.r][b.i] : null;
    if (!aCell || !bCell) {
      selected = null;
      resetHint();
      feedback('invalid');
      renderPyramidAll();
      return;
    }
    pushPyramidHistory();
    selected = null;
    resetHint();
    state.pyramid[a.r][a.i] = null;
    state.pyramid[b.r][b.i] = null;
    state.moves += 1;
    const wonNow = pyramidIsWon(state.pyramid);
    state.won = wonNow;
    feedback(wonNow ? 'win' : 'move');
    persistPyramid();
    renderPyramidAll();
    if (wonNow) {
      finishPyramidWin();
      return;
    }
    announceTo(api, `Removed the ${cardName(aCell)} and the ${cardName(bCell)} — they add up to 13.`);
  }

  function removeWastePair(r, i) {
    const wasteTop = state.waste[state.waste.length - 1];
    const cell = state.pyramid[r] ? state.pyramid[r][i] : null;
    if (!wasteTop || !cell) {
      selected = null;
      resetHint();
      feedback('invalid');
      renderPyramidAll();
      return;
    }
    pushPyramidHistory();
    selected = null;
    resetHint();
    state.waste.pop();
    state.pyramid[r][i] = null;
    state.moves += 1;
    const wonNow = pyramidIsWon(state.pyramid);
    state.won = wonNow;
    feedback(wonNow ? 'win' : 'move');
    persistPyramid();
    renderPyramidAll();
    if (wonNow) {
      finishPyramidWin();
      return;
    }
    announceTo(api, `Paired the ${cardName(wasteTop)} from the waste with the ${cardName(cell)} — 13!`);
  }

  function removeWasteKing(keepSelection) {
    const wasteTop = state.waste[state.waste.length - 1];
    if (!wasteTop || wasteTop.rank !== 13) return;
    const keepKey = keepSelection && selected
      ? `card:${state.pyramid[selected.r] && state.pyramid[selected.r][selected.i] ? state.pyramid[selected.r][selected.i].id : ''}`
      : 'waste';
    pushPyramidHistory();
    resetHint();
    state.waste.pop();
    state.moves += 1;
    if (!keepSelection) selected = null;
    feedback('move');
    persistPyramid();
    renderPyramidAll(keepKey);
    announceTo(api, `Removed the ${cardName(wasteTop)} from the waste.`);
  }

  function onPyramidCardClick(r, i) {
    if (state.won) {
      feedback('invalid');
      announceTo(api, 'Pyramid cleared! Tap Undo or New game in the toolbar.');
      return;
    }
    const card = state.pyramid[r][i];
    if (!card) return;
    if (!isExposed(state.pyramid, r, i)) {
      selected = null;
      resetHint();
      feedback('invalid');
      renderPyramidAll();
      announceTo(api, 'That card is covered. Remove the cards below it first.');
      return;
    }
    if (card.rank === 13) {
      removePyramidKing(r, i);
      return;
    }
    if (!selected) {
      selectPyramidCell(r, i);
      return;
    }
    if (selected.r === r && selected.i === i) {
      selected = null;
      resetHint();
      feedback('select');
      renderPyramidAll();
      announceTo(api, 'Selection cleared.');
      return;
    }
    const first = state.pyramid[selected.r] ? state.pyramid[selected.r][selected.i] : null;
    if (!first || !isExposed(state.pyramid, selected.r, selected.i)) {
      selectPyramidCell(r, i);
      return;
    }
    if (first.rank + card.rank === 13) {
      removePyramidPair(selected, { r, i });
      return;
    }
    selected = { r, i };
    resetHint();
    feedback('invalid');
    renderPyramidAll();
    announceTo(api, `Selected ${cardName(card)}. The ${cardName(first)} and the ${cardName(card)} add up to ${first.rank + card.rank}, not 13.`);
  }

  function onPyramidWasteClick() {
    if (state.won) {
      feedback('invalid');
      announceTo(api, 'Pyramid cleared! Tap Undo or New game in the toolbar.');
      return;
    }
    if (!state.waste.length) return;
    const wasteTop = state.waste[state.waste.length - 1];
    if (selected) {
      const picked = state.pyramid[selected.r] ? state.pyramid[selected.r][selected.i] : null;
      if (picked && isExposed(state.pyramid, selected.r, selected.i)) {
        if (wasteTop.rank === 13) {
          removeWasteKing(true);
          return;
        }
        if (picked.rank + wasteTop.rank === 13) {
          removeWastePair(selected.r, selected.i);
          return;
        }
        selected = null;
        resetHint();
        feedback('invalid');
        renderPyramidAll();
        announceTo(api, `The ${cardName(wasteTop)} and the ${cardName(picked)} add up to ${picked.rank + wasteTop.rank}, not 13.`);
        return;
      }
      selected = null;
    }
    if (wasteTop.rank === 13) {
      removeWasteKing(false);
      return;
    }
    const needed = 13 - wasteTop.rank;
    feedback('invalid');
    announceTo(api, `The ${cardName(wasteTop)} needs a ${rankName(needed)} (worth ${needed}) to make 13.`);
  }

  function onPyramidStockClick() {
    if (state.won) {
      feedback('invalid');
      announceTo(api, 'Pyramid cleared! Tap Undo or New game in the toolbar.');
      return;
    }
    if (!state.stock.length) {
      feedback('invalid');
      announceTo(api, 'The stock is empty.');
      return;
    }
    const keepKey = selected && state.pyramid[selected.r] && state.pyramid[selected.r][selected.i]
      ? `card:${state.pyramid[selected.r][selected.i].id}`
      : 'waste';
    pushPyramidHistory();
    resetHint();
    const card = state.stock.pop();
    state.waste.push(card);
    state.moves += 1;
    feedback('move');
    persistPyramid();
    renderPyramidAll(keepKey);
    announceTo(api, `Turned over the ${cardName(card)}.`);
  }

  // ---------------------------------------------------------------- render

  function renderPyramidBoard(fallbackKey) {
    const activeKey = currentFocusKey(ui.root);
    const frag = document.createDocumentFragment();
    let preferredKey = null;

    const pyramidEl = make('div', 'patience-pyramid');
    for (let r = 0; r < 7; r++) {
      const rowEl = make('div', 'patience-pyramid-row');
      for (let i = 0; i < state.pyramid[r].length; i++) {
        const card = state.pyramid[r][i];
        if (!card) {
          const gap = make('span', 'patience-pyramid-item patience-pyramid-gap');
          gap.setAttribute('aria-hidden', 'true');
          rowEl.append(gap);
          continue;
        }
        const exposed = isExposed(state.pyramid, r, i);
        const isSel = Boolean(selected && selected.r === r && selected.i === i);
        let hintClass = false;
        if (hint) {
          if (hint.kind === 'king' && hint.r === r && hint.i === i) hintClass = true;
          if (hint.kind === 'pair' && ((hint.a.r === r && hint.a.i === i) || (hint.b.r === r && hint.b.i === i))) hintClass = true;
          if (hint.kind === 'waste-pair' && hint.r === r && hint.i === i) hintClass = true;
        }
        let label;
        if (!exposed) {
          label = `${cardName(card)}, covered. Remove the cards below it first.`;
        } else if (card.rank === 13) {
          label = `${cardName(card)}, King, exposed. Remove alone${hintClass ? ', hint' : ''}.`;
        } else {
          label = `${cardName(card)}, exposed, needs a ${rankName(13 - card.rank)} to make 13${isSel ? ', selected' : ''}${hintClass ? ', hint' : ''}.`;
        }
        const selectable = exposed && card.rank !== 13;
        const btn = makeCardButton(card, {
          faceDown: false,
          selected: isSel,
          label,
          focusKey: `card:${card.id}`,
          hint: hintClass,
          covered: !exposed,
          pressed: selectable ? isSel : undefined,
          extraClass: 'patience-pyramid-item',
        });
        btn.dataset.r = String(r);
        btn.dataset.i = String(i);
        btn.dataset.cardId = card.id;
        if (exposed && !preferredKey) preferredKey = `card:${card.id}`;
        btn.addEventListener('click', () => onPyramidCardClick(r, i));
        rowEl.append(btn);
      }
      pyramidEl.append(rowEl);
    }
    frag.append(pyramidEl);

    const wells = make('div', 'patience-wells');
    // Stock well
    const stockWell = make('div', 'patience-well');
    const stockWrap = make('div', 'patience-stock-wrap');
    if (state.stock.length > 0) {
      const stockTop = state.stock[state.stock.length - 1];
      const isHintStock = Boolean(hint && hint.kind === 'stock');
      const stockBtn = makeCardButton(stockTop, {
        faceDown: true,
        label: `Stock, ${state.stock.length} cards remaining. Turn over the top card.`,
        focusKey: 'stock',
        hint: isHintStock,
      });
      stockBtn.addEventListener('click', onPyramidStockClick);
      stockWrap.append(stockBtn);
      const badge = make('span', 'patience-count', String(state.stock.length));
      badge.setAttribute('aria-hidden', 'true');
      stockWrap.append(badge);
    } else {
      const emptyStock = make('button', 'patience-slot', 'Empty');
      emptyStock.type = 'button';
      emptyStock.disabled = true;
      emptyStock.setAttribute('aria-label', 'Stock empty');
      stockWrap.append(emptyStock);
    }
    stockWell.append(stockWrap, make('span', 'patience-pile-label', 'Stock'));
    wells.append(stockWell);

    // Waste well
    const wasteWell = make('div', 'patience-well');
    wasteWell.dataset.drop = 'waste';
    const wasteWrap = make('div', 'patience-stock-wrap');
    if (state.waste.length > 0) {
      const wasteTop = state.waste[state.waste.length - 1];
      const isHintWaste = Boolean(hint && (hint.kind === 'waste-king' || hint.kind === 'waste-pair'));
      const needs = wasteTop.rank === 13 ? 'King, remove alone' : `needs a ${rankName(13 - wasteTop.rank)} to make 13`;
      const wasteBtn = makeCardButton(wasteTop, {
        faceDown: false,
        label: `Waste top: ${cardName(wasteTop)}, ${needs}${isHintWaste ? ', hint' : ''}.`,
        focusKey: 'waste',
        hint: isHintWaste,
      });
      wasteBtn.addEventListener('click', onPyramidWasteClick);
      wasteWrap.append(wasteBtn);
    } else {
      const emptyWaste = make('div', 'patience-slot');
      emptyWaste.setAttribute('aria-hidden', 'true');
      emptyWaste.textContent = 'Empty';
      wasteWrap.append(emptyWaste);
    }
    wasteWell.append(wasteWrap, make('span', 'patience-pile-label', 'Waste'));
    wells.append(wasteWell);

    frag.append(wells);
    ui.board.replaceChildren(frag);
    restoreBoardFocus(ui.board, activeKey, fallbackKey, preferredKey);
  }

  function renderPyramidAll(fallbackKey) {
    const left = pyramidCount(state.pyramid);
    ui.meta.textContent = `Moves ${state.moves} · Pyramid cards left ${left}`;
    if (state.won) {
      showBanner(ui, 'win', `Pyramid cleared! ${pluralMoves(state.moves)}. Tap New game in the toolbar to play again.`);
    } else if (pyramidStuck()) {
      showBanner(ui, 'warn', 'No moves left. Undo a move or tap New game in the toolbar.');
    } else {
      showBanner(ui, '');
    }
    renderPyramidBoard(fallbackKey);
  }

  // ---------------------------------------------------------------- startup

  const loaded = readPyramidSnapshot(readSnapshot(api));
  if (loaded) {
    state = loaded;
  } else {
    state = freshPyramidState();
    persistPyramid();
  }

  host.replaceChildren(ui.root);
  stopApi = wireApi(api, {
    new: newPyramidGame,
    undo: undoPyramid,
    hint: hintPyramid,
  }, () => !destroyed);

  renderPyramidAll();
  if (state.won) announceTo(api, `Pyramid cleared in ${pluralMoves(state.moves)}. Tap New game in the toolbar to play again.`);
  else if (loaded) announceTo(api, `Game restored. Moves ${state.moves}.`);
  else announceTo(api, 'New Pyramid game. Remove Kings alone and pair exposed cards that add up to 13.');

  const stopDrag = installDrag(ui.root, {
    cardSelector: '.patience-card',
    canStart(card) {
      if (card.dataset.r === undefined || card.dataset.i === undefined) return false;
      const r = Number(card.dataset.r);
      const i = Number(card.dataset.i);
      const value = state.pyramid[r]?.[i];
      return Boolean(value && value.rank !== 13 && isExposed(state.pyramid, r, i));
    },
    resolveTarget(hit) {
      const waste = hit.closest?.('[data-drop="waste"]');
      if (waste) return waste;
      const cell = hit.closest?.('.patience-card[data-r][data-i]');
      if (cell) return cell;
      return hit.closest?.('.patience-board') ?? null;
    },
    onDrop(card, target) {
      if (!card.isConnected || !target || target === card) return;
      const r = Number(card.dataset.r);
      const i = Number(card.dataset.i);
      const source = state.pyramid[r]?.[i];
      if (!source) return;
      if (state.won) {
        feedback('invalid');
        announceTo(api, 'Pyramid cleared! Tap Undo or New game in the toolbar.');
        return;
      }
      hint = null;
      if (!isExposed(state.pyramid, r, i)) {
        selected = null;
        resetHint();
        feedback('invalid');
        renderPyramidAll();
        announceTo(api, 'That card is covered. Remove the cards below it first.');
        return;
      }
      if (target.dataset.r !== undefined && target.dataset.i !== undefined) {
        const tr = Number(target.dataset.r);
        const ti = Number(target.dataset.i);
        if (tr === r && ti === i) return;
        const dest = state.pyramid[tr]?.[ti];
        if (!dest) return;
        if (!isExposed(state.pyramid, tr, ti)) {
          selected = null;
          resetHint();
          feedback('invalid');
          renderPyramidAll();
          announceTo(api, 'That card is covered. Remove the cards below it first.');
          return;
        }
        if (source.rank + dest.rank === 13) {
          removePyramidPair({ r, i }, { r: tr, i: ti });
          return;
        }
        const total = source.rank + dest.rank;
        selected = null;
        resetHint();
        feedback('invalid');
        renderPyramidAll();
        announceTo(api, `The ${cardName(source)} and the ${cardName(dest)} add up to ${total}, not 13.`);
        return;
      }
      if (target.dataset.drop === 'waste') {
        const wasteTop = state.waste[state.waste.length - 1];
        if (!wasteTop) {
          selected = null;
          resetHint();
          feedback('invalid');
          renderPyramidAll();
          announceTo(api, 'The waste pile is empty.');
          return;
        }
        if (wasteTop.rank === 13) {
          selected = null;
          resetHint();
          feedback('invalid');
          renderPyramidAll();
          announceTo(api, `The ${cardName(wasteTop)} in the waste can be removed on its own by tapping it.`);
          return;
        }
        if (source.rank + wasteTop.rank === 13) {
          removeWastePair(r, i);
          return;
        }
        const total = source.rank + wasteTop.rank;
        selected = null;
        resetHint();
        feedback('invalid');
        renderPyramidAll();
        announceTo(api, `The ${cardName(wasteTop)} and the ${cardName(source)} add up to ${total}, not 13.`);
        return;
      }
      selected = null;
      resetHint();
      feedback('invalid');
      renderPyramidAll();
      announceTo(api, 'Drop a card on an exposed partner or the waste pile.');
    },
  });

  const destroy = () => {
    if (destroyed) return;
    destroyed = true;
    stopDrag();
    if (stopApi) stopApi();
    if (ui.root.parentNode) ui.root.parentNode.removeChild(ui.root);
    if (mountedCleanups.get(host) === destroy) mountedCleanups.delete(host);
  };
  mountedCleanups.set(host, destroy);
  return destroy;
}

// ---------------------------------------------------------------------------
// TriPeaks Solitaire
// ---------------------------------------------------------------------------

const TRIPEAKS_HISTORY_LIMIT = 150;
const TRIPEAKS_ROW_SIZES = [3, 6, 9, 10];
// Each row sits on a 20-column half-step grid. A card spans two columns.
const TRIPEAKS_GRID_COLUMNS = [
  [4, 10, 16],
  [3, 5, 9, 11, 15, 17],
  [2, 4, 6, 8, 10, 12, 14, 16, 18],
  [1, 3, 5, 7, 9, 11, 13, 15, 17, 19],
];

export function mountTripeaks(host, api = {}) {
  if (!host) throw new Error('mountTripeaks requires a host element');
  prepareHost(host);

  const ui = createShell({ game: 'tripeaks', title: 'TriPeaks' });
  let state = null;
  let hint = null;
  let hintMoves = null;
  let hintIndex = 0;
  let destroyed = false;
  let stopApi = null;

  // ------------------------------------------------------------------ state

  function freshTripeaksState() {
    const raw = Array.from(deck(1));
    const cards = [];
    for (let i = 0; i < 52; i++) {
      const source = raw[i] || { rank: (i % 13) + 1, suit: SUITS[Math.floor(i / 13) % 4] };
      cards.push({ id: `t${i}`, rank: source.rank, suit: source.suit });
    }
    const rows = [];
    let next = 0;
    for (const size of TRIPEAKS_ROW_SIZES) {
      const row = [];
      for (let i = 0; i < size; i++) row.push(cards[next++]);
      rows.push(row);
    }
    const stock = cards.slice(next);
    return { rows, stock, waste: [], history: [], moves: 0, won: false };
  }

  function tripeaksCount(rows) {
    let count = 0;
    for (const row of rows) for (const cell of row) if (cell) count += 1;
    return count;
  }

  function tripeaksIsWon(rows) {
    return tripeaksCount(rows) === 0;
  }

  function captureTripeaksCore() {
    return clone({ rows: state.rows, stock: state.stock, waste: state.waste, moves: state.moves });
  }

  function restoreTripeaksCore(core) {
    state.rows = clone(core.rows);
    state.stock = clone(core.stock);
    state.waste = clone(core.waste);
    state.moves = core.moves;
  }

  function pushTripeaksHistory() {
    state.history.push(captureTripeaksCore());
    if (state.history.length > TRIPEAKS_HISTORY_LIMIT) {
      state.history.splice(0, state.history.length - TRIPEAKS_HISTORY_LIMIT);
    }
  }

  function tripeaksSnapshot() {
    return clone({
      version: 1,
      game: 'tripeaks',
      rows: state.rows,
      stock: state.stock,
      waste: state.waste,
      history: state.history,
      moves: state.moves,
      won: state.won,
    });
  }

  function persistTripeaks() {
    writeSnapshot(api, tripeaksSnapshot());
  }

  function readTripeaksCore(raw) {
    if (!raw || typeof raw !== 'object') return null;
    const { rows, stock, waste } = raw;
    if (!Array.isArray(rows) || rows.length !== 4) return null;
    for (let r = 0; r < 4; r++) {
      if (!Array.isArray(rows[r]) || rows[r].length !== TRIPEAKS_ROW_SIZES[r]) return null;
    }
    if (!Array.isArray(stock) || !Array.isArray(waste)) return null;
    const cards = [];
    for (const row of rows) {
      for (const cell of row) {
        if (cell === null) continue;
        if (!isPlainCard(cell)) return null;
        cards.push(cell);
      }
    }
    for (const card of stock) {
      if (!isPlainCard(card)) return null;
      cards.push(card);
    }
    for (const card of waste) {
      if (!isPlainCard(card)) return null;
      cards.push(card);
    }
    if (cards.length !== 52 || !allIdsUnique(cards)) return null;
    const moves = Number.isInteger(raw.moves) && raw.moves >= 0 ? raw.moves : 0;
    return { rows: clone(rows), stock: clone(stock), waste: clone(waste), moves };
  }

  function readTripeaksSnapshot(raw) {
    if (!raw || typeof raw !== 'object' || raw.game !== 'tripeaks' || raw.version !== 1) return null;
    const core = readTripeaksCore(raw);
    if (!core) return null;
    const history = [];
    if (Array.isArray(raw.history)) {
      for (const entry of raw.history.slice(-TRIPEAKS_HISTORY_LIMIT)) {
        const parsed = readTripeaksCore(entry);
        if (parsed) history.push(parsed);
      }
    }
    return {
      rows: core.rows,
      stock: core.stock,
      waste: core.waste,
      history,
      moves: core.moves,
      won: tripeaksIsWon(core.rows),
    };
  }

  // ------------------------------------------------------------------ rules

  function resetHint() {
    hint = null;
    hintMoves = null;
    hintIndex = 0;
  }

  function isTriExposed(rows, r, c) {
    const card = rows[r] && rows[r][c];
    if (!card) return false;
    if (r === 3) return true;
    if (r === 2) return rows[3][c] === null && rows[3][c + 1] === null;
    if (r === 1) {
      const peak = Math.floor(c / 2);
      const k = 3 * peak + (c % 2);
      return rows[2][k] === null && rows[2][k + 1] === null;
    }
    return rows[1][2 * c] === null && rows[1][2 * c + 1] === null;
  }

  function triMatches(cardRank, wasteRank) {
    const diff = Math.abs(cardRank - wasteRank);
    return diff === 1 || diff === 12;
  }

  function triPlayableRanks(rank) {
    if (rank === 1) return [2, 13];
    if (rank === 13) return [12, 1];
    return [rank - 1, rank + 1];
  }

  function tripeaksHints() {
    const wasteTop = state.waste[state.waste.length - 1];
    if (!wasteTop) return [];
    const moves = [];
    for (let r = 0; r < 4; r++) {
      for (let c = 0; c < state.rows[r].length; c++) {
        const card = state.rows[r][c];
        if (!card) continue;
        if (!isTriExposed(state.rows, r, c)) continue;
        if (triMatches(card.rank, wasteTop.rank)) moves.push({ kind: 'play', r, c });
      }
    }
    return moves;
  }

  function tripeaksStuck() {
    return !state.won && state.stock.length === 0 && tripeaksHints().length === 0;
  }

  function describeTripeaksHint(move) {
    if (move.kind === 'stock') return 'Turn over the next stock card.';
    const card = state.rows[move.r][move.c];
    const wasteTop = state.waste[state.waste.length - 1];
    if (!card || !wasteTop) return 'Turn over the next stock card.';
    return `Play the ${cardName(card)} on the ${cardName(wasteTop)}.`;
  }

  function tripeaksWinMessage() {
    return `TriPeaks cleared in ${pluralMoves(state.moves)}! All 28 tableau cards are gone.`;
  }

  // --------------------------------------------------------------- controls

  function finishTripeaksWin() {
    winTo(api, tripeaksWinMessage());
  }

  function newTripeaksGame() {
    state = freshTripeaksState();
    resetHint();
    persistTripeaks();
    renderTripeaksAll();
    announceTo(api, 'New TriPeaks game started.');
  }

  function undoTripeaks() {
    if (!state.history.length) {
      announceTo(api, 'Nothing to undo.');
      return;
    }
    const core = state.history.pop();
    restoreTripeaksCore(core);
    state.won = tripeaksIsWon(state.rows);
    resetHint();
    persistTripeaks();
    renderTripeaksAll();
    announceTo(api, 'Undid the last move.');
  }

  function hintTripeaks() {
    if (state.won) {
      announceTo(api, 'Game complete! Tap Undo or New game in the toolbar.');
      return;
    }
    let list = tripeaksHints();
    if (!list.length && state.stock.length > 0) list = [{ kind: 'stock' }];
    if (!list.length) {
      resetHint();
      renderTripeaksAll();
      announceTo(api, 'No moves left. Undo a move or tap New game in the toolbar.');
      return;
    }
    if (hintMoves && hintMoves.length === list.length) {
      hintIndex = (hintIndex + 1) % list.length;
    } else {
      hintIndex = 0;
    }
    hintMoves = list;
    hint = list[hintIndex];
    renderTripeaksAll();
    announceTo(api, `Hint: ${describeTripeaksHint(hint)}`);
  }

  function playTriCard(r, c) {
    const card = state.rows[r][c];
    if (!card) return;
    const previousWaste = state.waste[state.waste.length - 1];
    pushTripeaksHistory();
    resetHint();
    state.rows[r][c] = null;
    state.waste.push(card);
    state.moves += 1;
    const wonNow = tripeaksIsWon(state.rows);
    state.won = wonNow;
    feedback(wonNow ? 'win' : 'move');
    persistTripeaks();
    renderTripeaksAll('waste');
    if (wonNow) {
      finishTripeaksWin();
      return;
    }
    announceTo(api, `Played the ${cardName(card)} on the ${cardName(previousWaste)}.`);
  }

  function onTriCardClick(r, c) {
    if (state.won) {
      feedback('invalid');
      announceTo(api, 'Game complete! Tap Undo or New game in the toolbar.');
      return;
    }
    const card = state.rows[r][c];
    if (!card) return;
    if (!isTriExposed(state.rows, r, c)) {
      feedback('invalid');
      announceTo(api, 'That card is covered. Clear the cards below it first.');
      return;
    }
    if (!state.waste.length) {
      feedback('invalid');
      announceTo(api, 'Turn over a card from the stock first.');
      return;
    }
    const wasteTop = state.waste[state.waste.length - 1];
    if (!triMatches(card.rank, wasteTop.rank)) {
      const options = triPlayableRanks(wasteTop.rank);
      feedback('invalid');
      announceTo(api, `${cardName(card)} can't be played on ${cardName(wasteTop)}. Play a ${rankName(options[0])} or a ${rankName(options[1])}.`);
      return;
    }
    playTriCard(r, c);
  }

  function onTriStockClick() {
    if (state.won) {
      feedback('invalid');
      announceTo(api, 'Game complete! Tap Undo or New game in the toolbar.');
      return;
    }
    if (!state.stock.length) {
      feedback('invalid');
      announceTo(api, 'The stock is empty.');
      return;
    }
    pushTripeaksHistory();
    resetHint();
    const card = state.stock.pop();
    state.waste.push(card);
    state.moves += 1;
    feedback('move');
    persistTripeaks();
    renderTripeaksAll('waste');
    announceTo(api, `Turned over the ${cardName(card)}.`);
  }

  function onTriWasteClick() {
    if (state.won) {
      feedback('invalid');
      announceTo(api, 'Game complete! Tap Undo or New game in the toolbar.');
      return;
    }
    const wasteTop = state.waste[state.waste.length - 1];
    if (!wasteTop) return;
    const options = triPlayableRanks(wasteTop.rank);
    feedback('select');
    announceTo(api, `Waste top: ${cardName(wasteTop)}. Play a ${rankName(options[0])} or a ${rankName(options[1])} from the tableau.`);
  }

  // ---------------------------------------------------------------- render

  function renderTripeaksBoard(fallbackKey) {
    const activeKey = currentFocusKey(ui.root);
    const frag = document.createDocumentFragment();
    let preferredKey = null;

    const peaks = make('div', 'patience-tri-peaks');
    for (let r = 0; r < 4; r++) {
      const rowEl = make('div', 'patience-tri-row');
      rowEl.dataset.row = String(r);
      for (let c = 0; c < state.rows[r].length; c++) {
        const startCol = TRIPEAKS_GRID_COLUMNS[r][c];
        const card = state.rows[r][c];
        if (!card) {
          const gap = make('span', 'patience-tri-cell patience-tri-gap');
          gap.style.gridColumn = `${startCol} / span 2`;
          gap.setAttribute('aria-hidden', 'true');
          rowEl.append(gap);
          continue;
        }
        const exposed = isTriExposed(state.rows, r, c);
        const isHint = Boolean(hint && hint.kind === 'play' && hint.r === r && hint.c === c);
        const label = exposed
          ? `${cardName(card)}, exposed${isHint ? ', hint' : ''}.`
          : `${cardName(card)}, covered. Clear the cards below it first.`;
        const btn = makeCardButton(card, {
          faceDown: false,
          selected: false,
          label,
          focusKey: `card:${card.id}`,
          hint: isHint,
          covered: !exposed,
          extraClass: 'patience-tri-cell',
        });
        btn.style.gridColumn = `${startCol} / span 2`;
        btn.dataset.r = String(r);
        btn.dataset.c = String(c);
        btn.dataset.cardId = card.id;
        if (exposed && !preferredKey) preferredKey = `card:${card.id}`;
        btn.addEventListener('click', () => onTriCardClick(r, c));
        rowEl.append(btn);
      }
      peaks.append(rowEl);
    }
    frag.append(peaks);

    const wells = make('div', 'patience-wells');
    // Stock well
    const stockWell = make('div', 'patience-well');
    const stockWrap = make('div', 'patience-stock-wrap');
    if (state.stock.length > 0) {
      const stockTop = state.stock[state.stock.length - 1];
      const isHintStock = Boolean(hint && hint.kind === 'stock');
      const stockBtn = makeCardButton(stockTop, {
        faceDown: true,
        label: `Stock, ${state.stock.length} cards remaining. Turn over the top card.`,
        focusKey: 'stock',
        hint: isHintStock,
      });
      stockBtn.addEventListener('click', onTriStockClick);
      stockWrap.append(stockBtn);
      const badge = make('span', 'patience-count', String(state.stock.length));
      badge.setAttribute('aria-hidden', 'true');
      stockWrap.append(badge);
    } else {
      const emptyStock = make('button', 'patience-slot', 'Empty');
      emptyStock.type = 'button';
      emptyStock.disabled = true;
      emptyStock.setAttribute('aria-label', 'Stock empty');
      stockWrap.append(emptyStock);
    }
    stockWell.append(stockWrap, make('span', 'patience-pile-label', 'Stock'));
    wells.append(stockWell);

    // Waste well
    const wasteWell = make('div', 'patience-well');
    wasteWell.dataset.drop = 'waste';
    const wasteWrap = make('div', 'patience-stock-wrap');
    if (state.waste.length > 0) {
      const wasteTop = state.waste[state.waste.length - 1];
      const isHintWaste = Boolean(hint && hint.kind === 'play');
      const wasteBtn = makeCardButton(wasteTop, {
        faceDown: false,
        selected: false,
        label: `Waste top: ${cardName(wasteTop)}. Play a ${rankName(triPlayableRanks(wasteTop.rank)[0])} or a ${rankName(triPlayableRanks(wasteTop.rank)[1])} from the tableau.`,
        focusKey: 'waste',
      });
      if (isHintWaste) wasteBtn.classList.add('patience-hint');
      wasteBtn.addEventListener('click', onTriWasteClick);
      wasteWrap.append(wasteBtn);
    } else {
      const emptyWaste = make('div', 'patience-slot');
      emptyWaste.setAttribute('aria-hidden', 'true');
      emptyWaste.textContent = 'Empty';
      wasteWrap.append(emptyWaste);
    }
    wasteWell.append(wasteWrap, make('span', 'patience-pile-label', 'Waste'));
    wells.append(wasteWell);

    frag.append(wells);
    ui.board.replaceChildren(frag);
    restoreBoardFocus(ui.board, activeKey, fallbackKey, preferredKey);
  }

  function renderTripeaksAll(fallbackKey) {
    const left = tripeaksCount(state.rows);
    ui.meta.textContent = `Moves ${state.moves} · Tableau cards left ${left}`;
    if (state.won) {
      showBanner(ui, 'win', `All 28 tableau cards cleared in ${pluralMoves(state.moves)}! Tap New game in the toolbar to play again.`);
    } else if (tripeaksStuck()) {
      showBanner(ui, 'warn', 'No moves left. Undo a move or tap New game in the toolbar.');
    } else {
      showBanner(ui, '');
    }
    renderTripeaksBoard(fallbackKey);
  }

  // ---------------------------------------------------------------- startup

  const loaded = readTripeaksSnapshot(readSnapshot(api));
  if (loaded) {
    state = loaded;
  } else {
    state = freshTripeaksState();
    persistTripeaks();
  }

  host.replaceChildren(ui.root);
  stopApi = wireApi(api, {
    new: newTripeaksGame,
    undo: undoTripeaks,
    hint: hintTripeaks,
  }, () => !destroyed);

  renderTripeaksAll();
  if (state.won) announceTo(api, `Game complete in ${pluralMoves(state.moves)}. Tap New game in the toolbar to play again.`);
  else if (loaded) announceTo(api, `Game restored. Moves ${state.moves}.`);
  else announceTo(api, 'New TriPeaks game. Turn over a stock card, then play a card one rank higher or lower.');

  const stopDrag = installDrag(ui.root, {
    cardSelector: '.patience-card',
    canStart(card) {
      if (card.dataset.r === undefined || card.dataset.c === undefined) return false;
      const r = Number(card.dataset.r);
      const c = Number(card.dataset.c);
      const value = state.rows[r]?.[c];
      return Boolean(value && isTriExposed(state.rows, r, c));
    },
    resolveTarget(hit) {
      const waste = hit.closest?.('[data-drop="waste"]');
      if (waste) return waste;
      const cell = hit.closest?.('.patience-card[data-r][data-c]');
      if (cell) return cell;
      return hit.closest?.('.patience-board') ?? null;
    },
    onDrop(card, target) {
      if (!card.isConnected || !target || target === card) return;
      const r = Number(card.dataset.r);
      const c = Number(card.dataset.c);
      if (!Number.isInteger(r) || !Number.isInteger(c)) return;
      if (target.dataset.drop === 'waste') {
        onTriCardClick(r, c);
        return;
      }
      if (state.won) {
        feedback('invalid');
        announceTo(api, 'Game complete! Tap Undo or New game in the toolbar.');
        return;
      }
      resetHint();
      feedback('invalid');
      renderTripeaksAll();
      announceTo(api, 'Play a tableau card by dropping it on the waste pile.');
    },
  });

  const destroy = () => {
    if (destroyed) return;
    destroyed = true;
    stopDrag();
    if (stopApi) stopApi();
    if (ui.root.parentNode) ui.root.parentNode.removeChild(ui.root);
    if (mountedCleanups.get(host) === destroy) mountedCleanups.delete(host);
  };
  mountedCleanups.set(host, destroy);
  return destroy;
}
