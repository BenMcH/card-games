import { deck, cardButton } from './cards.js';
import { feedback, installDrag } from './feedback.js?v=5';

const SUITS = Object.freeze(['S', 'H', 'D', 'C']);
const SUIT_NAMES = Object.freeze({ S: 'spades', H: 'hearts', D: 'diamonds', C: 'clubs' });
const SUIT_TITLES = Object.freeze({ S: 'Spades', H: 'Hearts', D: 'Diamonds', C: 'Clubs' });
const SUIT_SYMBOLS = Object.freeze({ S: '♠', H: '♥', D: '♦', C: '♣' });
const RANK_WORDS = Object.freeze({ 1: 'Ace', 11: 'Jack', 12: 'Queen', 13: 'King' });
const HISTORY_LIMIT = 300;
const WIN_KLONDIKE = 'You won Klondike! All 52 cards are on the foundations.';
const WIN_FREECELL = 'You won FreeCell! All 52 cards are on the foundations.';
const WON_NUDGE = 'Game complete. Undo a move or start a new game.';
const unchangedRules = value => Object.freeze(value);

export const klondikeRules = unchangedRules([
  'Goal: build all four foundations, one suit each, from Ace to King.',
  'Tap a face-up card in a column to select it and every face-up card above it, then tap a column or foundation to move it.',
  'Tableau columns build downward by alternating colors. Only a King can move to an empty column.',
  'Tap the stock to deal. Draw 1 turns one card; Draw 3 turns three cards (or as many as remain). Tap Draw 1 or Draw 3 at the top of the table to switch modes for future draws and new deals.',
  'When the stock is empty, tap the recycle space to turn the waste pile back over.',
  'A move that exposes a face-down card turns it face up automatically. Tap an exposed face-down card to turn it over yourself.',
  'Aces start foundations. You can tap a foundation card and move it back to a tableau column if you need to rearrange.',
  'Auto moves an available card to a foundation, Hint highlights a useful source and destination, and Undo steps back. New game starts a fresh deal and keeps your draw mode.',
  'Win by moving all 52 cards to the foundations.',
]);

export const freecellRules = unchangedRules([
  'Goal: build all four foundations, one suit each, from Ace to King.',
  'Every card is face up. Tableau columns build downward by alternating colors.',
  'Tap a card to select it and any valid descending, alternating run above it, then tap a destination column, free cell, or foundation.',
  'Four free cells each hold one card. Use them as temporary parking spaces for single cards.',
  'A run can move as a group only when there is room: (empty free cells + 1) x 2^(other empty columns). Moving to an empty column uses one empty column, so the count is (empty free cells + 1) x 2^(empty columns - 1).',
  'Aces start foundations. You can tap a foundation card and move it back to a tableau column when it fits.',
  'Auto moves an available card to a foundation, Hint highlights a useful source and destination, and Undo steps back. New game starts a fresh deal.',
  'Win by moving all 52 cards to the foundations.',
]);

const el = (tag, className, text) => {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
};
const clone = value => JSON.parse(JSON.stringify(value));
const last = array => (array && array.length ? array[array.length - 1] : null);
const isRed = suit => suit === 'H' || suit === 'D';
const rankWord = rank => RANK_WORDS[rank] ?? String(rank);
const cardLabel = card => `${rankWord(card.rank)} of ${SUIT_TITLES[card.suit]}`;
const cardKey = id => `classic-card-${id}`;
const slotKey = (zone, index) => `classic-slot-${zone}-${index}`;
const plural = (count, word) => `${count} ${word}${count === 1 ? '' : 's'}`;
const cardsText = (count, singular, pluralForm) => `${count} ${count === 1 ? singular : pluralForm}`;

function isDescendingAlternating(cards) {
  for (let i = 1; i < cards.length; i++) {
    const below = cards[i - 1];
    const above = cards[i];
    if (above.rank !== below.rank - 1 || isRed(above.suit) === isRed(below.suit)) return false;
  }
  return true;
}

function foundationTotal(state) {
  return state.foundations.reduce((total, pile) => total + pile.length, 0);
}

function canPlaceOnFoundation(card, index, state) {
  if (!Number.isInteger(index) || index < 0 || index > 3) return false;
  if (card.suit !== SUITS[index]) return false;
  const top = last(state.foundations[index]);
  return top ? top.rank === card.rank - 1 : card.rank === 1;
}

function foundationError(card, index, state) {
  if (card.suit !== SUITS[index]) {
    return `The ${cardLabel(card)} belongs on the ${SUIT_TITLES[card.suit]} foundation.`;
  }
  const pile = state.foundations[index];
  if (pile.length === 0) return `Only an Ace can start the ${SUIT_TITLES[card.suit]} foundation.`;
  const top = last(pile);
  const nextRank = top.rank + 1;
  if (nextRank > 13) return `The ${SUIT_TITLES[card.suit]} foundation is already complete.`;
  return `The ${SUIT_TITLES[card.suit]} foundation needs the ${rankWord(nextRank)} of ${SUIT_TITLES[card.suit]} next.`;
}

/* ---------- Persistence and deck helpers ---------- */

function normalizeCard(raw, faceUpMode) {
  if (!raw || typeof raw !== 'object') return null;
  const { id, rank, suit } = raw;
  if (typeof id !== 'string' || id.length === 0 || id.length > 80) return null;
  if (!Number.isInteger(rank) || rank < 1 || rank > 13) return null;
  if (!SUITS.includes(suit)) return null;
  let faceUp;
  if (faceUpMode === 'stored') {
    if (typeof raw.faceUp !== 'boolean') return null;
    faceUp = raw.faceUp;
  } else {
    faceUp = faceUpMode;
  }
  return { id, rank, suit, faceUp };
}

function parsePlainPile(raw, faceUpMode) {
  if (!Array.isArray(raw)) return null;
  const pile = [];
  for (const item of raw) {
    const card = normalizeCard(item, faceUpMode);
    if (!card) return null;
    pile.push(card);
  }
  return pile;
}

function parseFoundations(raw) {
  if (!Array.isArray(raw) || raw.length !== 4) return null;
  const foundations = [];
  for (let index = 0; index < 4; index++) {
    const pile = parsePlainPile(raw[index], true);
    if (!pile) return null;
    for (let i = 0; i < pile.length; i++) {
      if (pile[i].suit !== SUITS[index] || pile[i].rank !== i + 1) return null;
    }
    foundations.push(pile);
  }
  return foundations;
}

function completeDeck(cards) {
  if (cards.length !== 52) return false;
  const ids = new Set();
  const faces = new Set();
  for (const card of cards) {
    const face = `${card.suit}-${card.rank}`;
    if (ids.has(card.id) || faces.has(face)) return false;
    ids.add(card.id);
    faces.add(face);
  }
  return true;
}

function parseKlondikeTableau(raw) {
  if (!Array.isArray(raw) || raw.length !== 7) return null;
  const tableau = [];
  for (const rawColumn of raw) {
    if (!Array.isArray(rawColumn)) return null;
    const column = [];
    let faceUpSeen = false;
    for (const item of rawColumn) {
      const card = normalizeCard(item, 'stored');
      if (!card) return null;
      if (card.faceUp) faceUpSeen = true;
      else if (faceUpSeen) return null;
      column.push(card);
    }
    tableau.push(column);
  }
  return tableau;
}

function parseKlondikeState(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const drawCount = raw.drawCount === 3 ? 3 : raw.drawCount === 1 ? 1 : null;
  if (!drawCount) return null;
  const stock = parsePlainPile(raw.stock, false);
  const waste = parsePlainPile(raw.waste, true);
  const foundations = parseFoundations(raw.foundations);
  const tableau = parseKlondikeTableau(raw.tableau);
  if (!stock || !waste || !foundations || !tableau) return null;
  const all = [...stock, ...waste, ...foundations.flat(), ...tableau.flat()];
  if (!completeDeck(all)) return null;
  return { drawCount, stock, waste, foundations, tableau };
}

function parseFreeCellState(raw) {
  if (!raw || typeof raw !== 'object') return null;
  if (!Array.isArray(raw.freeCells) || raw.freeCells.length !== 4) return null;
  const freeCells = [];
  for (const entry of raw.freeCells) {
    if (entry === null || entry === undefined) {
      freeCells.push(null);
      continue;
    }
    const card = normalizeCard(entry, true);
    if (!card) return null;
    freeCells.push(card);
  }
  const foundations = parseFoundations(raw.foundations);
  if (!foundations || !Array.isArray(raw.tableau) || raw.tableau.length !== 8) return null;
  const tableau = [];
  for (const rawColumn of raw.tableau) {
    const column = parsePlainPile(rawColumn, true);
    if (!column) return null;
    tableau.push(column);
  }
  const all = [...foundations.flat(), ...freeCells.filter(Boolean), ...tableau.flat()];
  if (!completeDeck(all)) return null;
  return { freeCells, foundations, tableau };
}

function restoreSnapshot(raw, gameId, parseState) {
  if (!raw || typeof raw !== 'object' || raw.game !== gameId || raw.version !== 1) return null;
  const state = parseState(raw.state);
  if (!state) return null;
  const history = [];
  if (Array.isArray(raw.history)) {
    for (const entry of raw.history.slice(-HISTORY_LIMIT)) {
      const oldState = parseState(entry);
      if (oldState) history.push(oldState);
    }
  }
  return { state, history };
}

function freshCards() {
  return deck(1).map(card => ({ id: card.id, rank: card.rank, suit: card.suit, faceUp: false }));
}

function freshKlondike(previous) {
  const drawCount = previous && previous.drawCount === 3 ? 3 : 1;
  const cards = freshCards();
  validateDeck(cards);
  const tableau = Array.from({ length: 7 }, () => []);
  let at = 0;
  for (let column = 0; column < 7; column++) {
    for (let row = 0; row <= column; row++) {
      const card = cards[at++];
      card.faceUp = row === column;
      tableau[column].push(card);
    }
  }
  const stock = cards.slice(at).map(card => ({ ...card, faceUp: false }));
  return { drawCount, stock, waste: [], foundations: [[], [], [], []], tableau };
}

function freshFreeCell() {
  const cards = freshCards();
  validateDeck(cards);
  const tableau = Array.from({ length: 8 }, () => []);
  for (let i = 0; i < cards.length; i++) {
    cards[i].faceUp = true;
    tableau[i % 8].push(cards[i]);
  }
  return { freeCells: [null, null, null, null], foundations: [[], [], [], []], tableau };
}

function validateDeck(cards) {
  if (!Array.isArray(cards) || cards.length !== 52) throw new Error('A 52-card deck is required.');
}

/* ---------- Klondike rules ---------- */

function klondikeIsWon(state) {
  return state.foundations.every(pile => pile.length === 13);
}

function canKlondikeTableau(card, destPile) {
  if (destPile.length === 0) return card.rank === 13;
  const top = last(destPile);
  return top.faceUp && top.rank === card.rank + 1 && isRed(top.suit) !== isRed(card.suit);
}

function klondikeTableauError(card, destPile) {
  if (destPile.length === 0) return 'Only a King can move to an empty column.';
  const top = last(destPile);
  if (!top.faceUp) return 'Turn the destination card face up first.';
  if (top.rank !== card.rank + 1) return `The ${cardLabel(card)} cannot go on the ${cardLabel(top)}. Build down by one rank and alternate colors.`;
  return `The ${cardLabel(card)} and the ${cardLabel(top)} are the same color. Alternate colors in a column.`;
}

function extractKlondikeRun(state, selected) {
  if (!selected) return null;
  if (selected.zone === 'waste') {
    const top = last(state.waste);
    if (!top || top.id !== selected.cardId) return null;
    return { start: state.waste.length - 1, cards: [top] };
  }
  if (selected.zone === 'foundation') {
    const pile = state.foundations[selected.index];
    if (!pile) return null;
    const top = last(pile);
    if (!top || top.id !== selected.cardId) return null;
    return { start: pile.length - 1, cards: [top] };
  }
  if (selected.zone === 'tableau') {
    const pile = state.tableau[selected.index];
    if (!pile) return null;
    const start = pile.findIndex(card => card.id === selected.cardId);
    if (start < 0) return null;
    const run = pile.slice(start);
    if (!run.every(card => card.faceUp) || !isDescendingAlternating(run)) return null;
    return { start, cards: run };
  }
  return null;
}

function removeKlondikeRun(state, selected, start, count) {
  if (selected.zone === 'waste') state.waste.splice(start, count);
  else if (selected.zone === 'foundation') state.foundations[selected.index].splice(start, count);
  else if (selected.zone === 'tableau') state.tableau[selected.index].splice(start, count);
}
function autoFlipKlondike(state, sourceZone, sourceIndex) {
  if (sourceZone !== 'tableau') return null;
  const pile = state.tableau[sourceIndex];
  const top = last(pile);
  if (top && !top.faceUp) {
    top.faceUp = true;
    return top;
  }
  return null;
}

function klondikeSelect(state, zone, index, cardId) {
  if (zone === 'waste') {
    const top = last(state.waste);
    if (!top || top.id !== cardId) return { error: 'Only the top waste card can be selected.' };
    return { selected: { zone, index: 0, cardId: top.id }, label: cardLabel(top) };
  }
  if (zone === 'foundation') {
    const pile = state.foundations[index];
    if (!pile) return { error: 'That foundation pile is not available.' };
    const top = last(pile);
    if (!top || top.id !== cardId) return { error: 'Only the top foundation card can be selected.' };
    return { selected: { zone, index, cardId: top.id }, label: cardLabel(top) };
  }
  if (zone === 'tableau') {
    const pile = state.tableau[index];
    if (!pile) return { error: 'That column is not available.' };
    const start = pile.findIndex(card => card.id === cardId);
    if (start < 0) return { error: 'That card is not in this column.' };
    const run = pile.slice(start);
    if (!run.every(card => card.faceUp)) return { error: 'Turn that card face up before selecting it.' };
    if (!isDescendingAlternating(run)) return { error: 'That card is blocked. Select a card that starts a descending, alternating run.' };
    const label = run.length > 1 ? `${run.length}-card run starting with the ${cardLabel(run[0])}` : cardLabel(run[0]);
    return { selected: { zone, index, cardId }, label };
  }
  return { error: 'That card cannot be selected.' };
}

function klondikeFlip(state, zone, index, cardId) {
  if (zone !== 'tableau') return { error: 'Only a face-down tableau card can be turned over.' };
  const pile = state.tableau[index];
  const top = last(pile);
  if (!top || top.id !== cardId || top.faceUp) return { error: 'Only an exposed face-down card can be turned over.' };
  const next = clone(state);
  next.tableau[index][next.tableau[index].length - 1].faceUp = true;
  return { next, message: `Flipped the ${cardLabel(top)} face up.`, focusKey: cardKey(cardId) };
}

function klondikeMove(state, selected, destZone, destIndex) {
  const extracted = extractKlondikeRun(state, selected);
  if (!extracted) return { error: 'That card can no longer be moved.' };
  const { start, cards } = extracted;
  const first = cards[0];
  const topMoved = last(cards);

  if (destZone === 'foundation') {
    if (!Number.isInteger(destIndex) || destIndex < 0 || destIndex > 3) return { error: 'That foundation pile is not available.' };
    if (cards.length !== 1) return { error: 'Only one card at a time can move to a foundation.' };
    if (!canPlaceOnFoundation(first, destIndex, state)) return { error: foundationError(first, destIndex, state) };
    const next = clone(state);
    removeKlondikeRun(next, selected, start, 1);
    next.foundations[destIndex].push({ ...first, faceUp: true });
    const flipped = autoFlipKlondike(next, selected.zone, selected.index);
    let message = `Moved the ${cardLabel(first)} to the ${SUIT_TITLES[first.suit]} foundation.`;
    if (flipped) message += ` Flipped the ${cardLabel(flipped)} face up.`;
    return { next, message, focusKey: cardKey(first.id) };
  }

  if (destZone === 'tableau') {
    const destPile = state.tableau[destIndex];
    if (!destPile) return { error: 'That column is not available.' };
    if (selected.zone === 'tableau' && selected.index === destIndex) return { error: 'Choose a different column for that run.' };
    if (!canKlondikeTableau(first, destPile)) return { error: klondikeTableauError(first, destPile) };
    const next = clone(state);
    removeKlondikeRun(next, selected, start, cards.length);
    next.tableau[destIndex].push(...cards.map(card => ({ ...card, faceUp: true })));
    const flipped = autoFlipKlondike(next, selected.zone, selected.index);
    let message;
    if (cards.length === 1) message = `Moved the ${cardLabel(first)} to column ${destIndex + 1}.`;
    else message = `Moved the ${cards.length}-card run starting with the ${cardLabel(first)} to column ${destIndex + 1}.`;
    if (flipped) message += ` Flipped the ${cardLabel(flipped)} face up.`;
    return { next, message, focusKey: cardKey(topMoved.id) };
  }

  return { error: 'That pile cannot accept a card.' };
}

function klondikeStock(state) {
  if (state.stock.length > 0) {
    const next = clone(state);
    const draw = Math.min(next.drawCount, next.stock.length);
    const drawn = [];
    for (let i = 0; i < draw; i++) {
      const card = next.stock.pop();
      card.faceUp = true;
      next.waste.push(card);
      drawn.push(card);
    }
    const top = last(next.waste);
    const message = draw === 1
      ? `Drew the ${cardLabel(top)}.`
      : `Drew ${plural(draw, 'card')}. The top card is the ${cardLabel(top)}.`;
    return { next, message, focusKey: 'classic-stock' };
  }
  if (state.waste.length > 0) {
    const next = clone(state);
    const count = next.waste.length;
    next.stock = next.waste.reverse().map(card => ({ ...card, faceUp: false }));
    next.waste = [];
    return {
      next,
      message: `Recycled ${plural(count, 'waste card')} back into the stock.`,
      focusKey: 'classic-stock',
    };
  }
  return { error: 'The stock and waste pile are both empty.' };
}

function klondikeAuto(state) {
  const sources = [];
  const wasteTop = last(state.waste);
  if (wasteTop) sources.push({ zone: 'waste', index: 0, card: wasteTop });
  for (let column = 0; column < 7; column++) {
    const top = last(state.tableau[column]);
    if (top && top.faceUp) sources.push({ zone: 'tableau', index: column, card: top });
  }
  for (const source of sources) {
    const foundationIndex = SUITS.indexOf(source.card.suit);
    if (canPlaceOnFoundation(source.card, foundationIndex, state)) {
      return klondikeMove(state, { zone: source.zone, index: source.index, cardId: source.card.id }, 'foundation', foundationIndex);
    }
  }
  return { error: 'No card can move to a foundation right now.' };
}

function klondikeHint(state) {
  if (klondikeIsWon(state)) return null;
  const candidates = [];
  let order = 0;
  const add = (priority, message, source, target, focusKey) => {
    candidates.push({ priority, order: order++, message, source, target, focusKey });
  };

  const wasteTop = last(state.waste);
  if (wasteTop) {
    const foundationIndex = SUITS.indexOf(wasteTop.suit);
    if (canPlaceOnFoundation(wasteTop, foundationIndex, state)) {
      add(
        0,
        `Move the ${cardLabel(wasteTop)} from the waste pile to the ${SUIT_TITLES[wasteTop.suit]} foundation.`,
        { zone: 'waste', index: 0, cardId: wasteTop.id },
        { zone: 'foundation', index: foundationIndex },
        cardKey(wasteTop.id),
      );
    }
  }

  for (let column = 0; column < 7; column++) {
    const pile = state.tableau[column];
    const top = last(pile);
    if (top && top.faceUp) {
      const foundationIndex = SUITS.indexOf(top.suit);
      if (canPlaceOnFoundation(top, foundationIndex, state)) {
        add(
          0,
          `Move the ${cardLabel(top)} from column ${column + 1} to the ${SUIT_TITLES[top.suit]} foundation.`,
          { zone: 'tableau', index: column, cardId: top.id },
          { zone: 'foundation', index: foundationIndex },
          cardKey(top.id),
        );
      }
    }
  }

  for (let column = 0; column < 7; column++) {
    const pile = state.tableau[column];
    for (let start = 0; start < pile.length; start++) {
      const run = pile.slice(start);
      if (!run.every(card => card.faceUp) || !isDescendingAlternating(run)) continue;
      const first = run[0];
      for (let dest = 0; dest < 7; dest++) {
        if (dest === column) continue;
        const destPile = state.tableau[dest];
        if (!canKlondikeTableau(first, destPile)) continue;
        if (destPile.length === 0 && start === 0) continue;
        const reveals = start > 0 && pile[start - 1] && !pile[start - 1].faceUp;
        const priority = reveals ? 1 : destPile.length === 0 ? 6 : 4;
        const subject = run.length === 1
          ? `the ${cardLabel(first)}`
          : `the ${run.length}-card run starting with the ${cardLabel(first)}`;
        const destination = destPile.length === 0
          ? `empty column ${dest + 1}`
          : `the ${cardLabel(last(destPile))} in column ${dest + 1}`;
        const verb = run.length === 1 ? 'Move' : 'Move';
        add(
          priority,
          `${verb} ${subject} onto ${destination}.`,
          { zone: 'tableau', index: column, cardId: first.id },
          { zone: 'tableau', index: dest },
          cardKey(first.id),
        );
      }
    }
    const top = last(pile);
    if (top && !top.faceUp) {
      add(
        1,
        `Tap the face-down card in column ${column + 1} to turn it face up.`,
        { zone: 'tableau', index: column, cardId: top.id },
        null,
        cardKey(top.id),
      );
    }
  }

  if (wasteTop) {
    for (let dest = 0; dest < 7; dest++) {
      const destPile = state.tableau[dest];
      if (!canKlondikeTableau(wasteTop, destPile)) continue;
      const destination = destPile.length === 0
        ? `empty column ${dest + 1}`
        : `the ${cardLabel(last(destPile))} in column ${dest + 1}`;
      add(
        destPile.length === 0 ? 6 : 2,
        `Move the ${cardLabel(wasteTop)} from the waste pile onto ${destination}.`,
        { zone: 'waste', index: 0, cardId: wasteTop.id },
        { zone: 'tableau', index: dest },
        cardKey(wasteTop.id),
      );
    }
  }

  if (state.stock.length > 0) {
    const draw = Math.min(state.drawCount, state.stock.length);
    add(
      8,
      `Tap the stock to deal ${cardsText(draw, 'card', 'cards')}.`,
      { zone: 'stock', index: 0 },
      null,
      'classic-stock',
    );
  } else if (state.waste.length > 0) {
    add(
      8,
      `Tap the stock space to recycle ${plural(state.waste.length, 'waste card')}.`,
      { zone: 'stock', index: 0 },
      null,
      'classic-stock',
    );
  }

  candidates.sort((a, b) => a.priority - b.priority || a.order - b.order);
  return candidates[0] ?? null;
}

/* ---------- FreeCell rules ---------- */

function freecellIsWon(state) {
  return state.foundations.every(pile => pile.length === 13);
}

function canFreeCellTableau(card, destPile) {
  if (destPile.length === 0) return true;
  const top = last(destPile);
  return top.rank === card.rank + 1 && isRed(top.suit) !== isRed(card.suit);
}

function freecellTableauError(card, destPile) {
  const top = last(destPile);
  if (!top) return '';
  if (top.rank !== card.rank + 1) return `The ${cardLabel(card)} cannot go on the ${cardLabel(top)}. Build down by one rank and alternate colors.`;
  return `The ${cardLabel(card)} and the ${cardLabel(top)} are the same color. Alternate colors in a column.`;
}

function freeCellCapacity(state, destIndex) {
  const free = state.freeCells.filter(cell => cell === null).length;
  const emptyColumns = state.tableau.filter(column => column.length === 0).length;
  const destIsEmpty = state.tableau[destIndex].length === 0;
  const usableEmpty = destIsEmpty ? Math.max(0, emptyColumns - 1) : emptyColumns;
  return (free + 1) * (2 ** usableEmpty);
}

function extractFreeCellRun(state, selected) {
  if (!selected) return null;
  if (selected.zone === 'tableau') {
    const pile = state.tableau[selected.index];
    if (!pile) return null;
    const start = pile.findIndex(card => card.id === selected.cardId);
    if (start < 0) return null;
    const run = pile.slice(start);
    if (!isDescendingAlternating(run)) return null;
    return { start, cards: run };
  }
  if (selected.zone === 'freecell') {
    const card = state.freeCells[selected.index];
    if (!card || card.id !== selected.cardId) return null;
    return { start: selected.index, cards: [card] };
  }
  if (selected.zone === 'foundation') {
    const pile = state.foundations[selected.index];
    if (!pile) return null;
    const top = last(pile);
    if (!top || top.id !== selected.cardId) return null;
    return { start: pile.length - 1, cards: [top] };
  }
  return null;
}

function removeFreeCellRun(state, selected, start, count) {
  if (selected.zone === 'tableau') state.tableau[selected.index].splice(start, count);
  else if (selected.zone === 'freecell') state.freeCells[selected.index] = null;
  else if (selected.zone === 'foundation') state.foundations[selected.index].splice(start, count);
}

function freecellSelect(state, zone, index, cardId) {
  if (zone === 'tableau') {
    const pile = state.tableau[index];
    if (!pile) return { error: 'That column is not available.' };
    const start = pile.findIndex(card => card.id === cardId);
    if (start < 0) return { error: 'That card is not in this column.' };
    const run = pile.slice(start);
    if (!isDescendingAlternating(run)) return { error: 'That card is blocked. Select a card that starts a descending, alternating run.' };
    const label = run.length > 1 ? `${run.length}-card run starting with the ${cardLabel(run[0])}` : cardLabel(run[0]);
    return { selected: { zone, index, cardId }, label };
  }
  if (zone === 'freecell') {
    const card = state.freeCells[index];
    if (!card || card.id !== cardId) return { error: 'That free cell is empty or holds a different card.' };
    return { selected: { zone, index, cardId: card.id }, label: `${cardLabel(card)}, in free cell ${index + 1}` };
  }
  if (zone === 'foundation') {
    const pile = state.foundations[index];
    if (!pile) return { error: 'That foundation pile is not available.' };
    const top = last(pile);
    if (!top || top.id !== cardId) return { error: 'Only the top foundation card can be selected.' };
    return { selected: { zone, index, cardId: top.id }, label: cardLabel(top) };
  }
  return { error: 'That card cannot be selected.' };
}

function freecellMove(state, selected, destZone, destIndex) {
  const extracted = extractFreeCellRun(state, selected);
  if (!extracted) return { error: 'That card can no longer be moved.' };
  const { start, cards } = extracted;
  const first = cards[0];
  const topMoved = last(cards);

  if (destZone === 'foundation') {
    if (!Number.isInteger(destIndex) || destIndex < 0 || destIndex > 3) return { error: 'That foundation pile is not available.' };
    if (selected.zone === 'foundation') return { error: 'Foundation cards can move back to a tableau column, not to another foundation.' };
    if (cards.length !== 1) return { error: 'Only one card at a time can move to a foundation.' };
    if (!canPlaceOnFoundation(first, destIndex, state)) return { error: foundationError(first, destIndex, state) };
    const next = clone(state);
    removeFreeCellRun(next, selected, start, 1);
    next.foundations[destIndex].push({ ...first, faceUp: true });
    return {
      next,
      message: `Moved the ${cardLabel(first)} to the ${SUIT_TITLES[first.suit]} foundation.`,
      focusKey: cardKey(first.id),
    };
  }

  if (destZone === 'freecell') {
    if (!Number.isInteger(destIndex) || destIndex < 0 || destIndex > 3) return { error: 'That free cell is not available.' };
    if (state.freeCells[destIndex] !== null) return { error: `Free cell ${destIndex + 1} is already occupied.` };
    if (selected.zone !== 'tableau') return { error: 'Only a tableau card can move into a free cell.' };
    if (cards.length !== 1) return { error: 'A free cell holds only one card. Move cards one at a time.' };
    const next = clone(state);
    removeFreeCellRun(next, selected, start, 1);
    next.freeCells[destIndex] = { ...first, faceUp: true };
    return {
      next,
      message: `Moved the ${cardLabel(first)} to free cell ${destIndex + 1}.`,
      focusKey: cardKey(first.id),
    };
  }

  if (destZone === 'tableau') {
    const destPile = state.tableau[destIndex];
    if (!destPile) return { error: 'That column is not available.' };
    if (selected.zone === 'tableau' && selected.index === destIndex) return { error: 'Choose a different column for that run.' };
    if (!canFreeCellTableau(first, destPile)) return { error: freecellTableauError(first, destPile) };
    const capacity = freeCellCapacity(state, destIndex);
    if (cards.length > capacity) {
      return {
        error: `Not enough room to move ${cards.length} cards together. You can move up to ${cardsText(capacity, 'card', 'cards')} to that ${destPile.length === 0 ? 'empty column' : 'column'} right now.`,
      };
    }
    const next = clone(state);
    removeFreeCellRun(next, selected, start, cards.length);
    next.tableau[destIndex].push(...cards.map(card => ({ ...card, faceUp: true })));
    const destination = destPile.length === 0 ? `empty column ${destIndex + 1}` : `the ${cardLabel(last(destPile))} in column ${destIndex + 1}`;
    const subject = cards.length === 1
      ? `the ${cardLabel(first)}`
      : `the ${cards.length}-card run starting with the ${cardLabel(first)}`;
    return {
      next,
      message: `Moved ${subject} to ${destination}.`,
      focusKey: cardKey(topMoved.id),
    };
  }

  return { error: 'That pile cannot accept a card.' };
}

function freecellAuto(state) {
  for (let foundationIndex = 0; foundationIndex < 4; foundationIndex++) {
    for (let cell = 0; cell < 4; cell++) {
      const card = state.freeCells[cell];
      if (card && canPlaceOnFoundation(card, foundationIndex, state)) {
        return freecellMove(state, { zone: 'freecell', index: cell, cardId: card.id }, 'foundation', foundationIndex);
      }
    }
    for (let column = 0; column < 8; column++) {
      const card = last(state.tableau[column]);
      if (card && canPlaceOnFoundation(card, foundationIndex, state)) {
        return freecellMove(state, { zone: 'tableau', index: column, cardId: card.id }, 'foundation', foundationIndex);
      }
    }
  }
  return { error: 'No card can move to a foundation right now.' };
}

function freecellHint(state) {
  if (freecellIsWon(state)) return null;
  const candidates = [];
  let order = 0;
  const add = (priority, message, source, target, focusKey) => {
    candidates.push({ priority, order: order++, message, source, target, focusKey });
  };

  for (let cell = 0; cell < 4; cell++) {
    const card = state.freeCells[cell];
    if (!card) continue;
    const foundationIndex = SUITS.indexOf(card.suit);
    if (canPlaceOnFoundation(card, foundationIndex, state)) {
      add(
        0,
        `Move the ${cardLabel(card)} from free cell ${cell + 1} to the ${SUIT_TITLES[card.suit]} foundation.`,
        { zone: 'freecell', index: cell, cardId: card.id },
        { zone: 'foundation', index: foundationIndex },
        cardKey(card.id),
      );
    }
  }
  for (let column = 0; column < 8; column++) {
    const top = last(state.tableau[column]);
    if (!top) continue;
    const foundationIndex = SUITS.indexOf(top.suit);
    if (canPlaceOnFoundation(top, foundationIndex, state)) {
      add(
        0,
        `Move the ${cardLabel(top)} from column ${column + 1} to the ${SUIT_TITLES[top.suit]} foundation.`,
        { zone: 'tableau', index: column, cardId: top.id },
        { zone: 'foundation', index: foundationIndex },
        cardKey(top.id),
      );
    }
  }

  for (let column = 0; column < 8; column++) {
    const pile = state.tableau[column];
    for (let start = 0; start < pile.length; start++) {
      const run = pile.slice(start);
      if (!isDescendingAlternating(run)) continue;
      const first = run[0];
      for (let dest = 0; dest < 8; dest++) {
        if (dest === column) continue;
        const destPile = state.tableau[dest];
        if (!canFreeCellTableau(first, destPile)) continue;
        if (destPile.length === 0 && start === 0) continue;
        if (run.length > freeCellCapacity(state, dest)) continue;
        const priority = destPile.length > 0 && start === 0 ? 1
          : destPile.length > 0 ? 2
          : 5;
        const subject = run.length === 1
          ? `the ${cardLabel(first)}`
          : `the ${run.length}-card run starting with the ${cardLabel(first)}`;
        const destination = destPile.length === 0
          ? `empty column ${dest + 1}`
          : `the ${cardLabel(last(destPile))} in column ${dest + 1}`;
        add(
          priority,
          `Move ${subject} to ${destination}.`,
          { zone: 'tableau', index: column, cardId: first.id },
          { zone: 'tableau', index: dest },
          cardKey(first.id),
        );
      }
    }
  }

  for (let cell = 0; cell < 4; cell++) {
    const card = state.freeCells[cell];
    if (!card) continue;
    for (let dest = 0; dest < 8; dest++) {
      const destPile = state.tableau[dest];
      if (!canFreeCellTableau(card, destPile)) continue;
      const destination = destPile.length === 0
        ? `empty column ${dest + 1}`
        : `the ${cardLabel(last(destPile))} in column ${dest + 1}`;
      add(
        2,
        `Move the ${cardLabel(card)} from free cell ${cell + 1} to ${destination}.`,
        { zone: 'freecell', index: cell, cardId: card.id },
        { zone: 'tableau', index: dest },
        cardKey(card.id),
      );
    }
  }

  for (let column = 0; column < 8; column++) {
    const top = last(state.tableau[column]);
    if (!top) continue;
    for (let cell = 0; cell < 4; cell++) {
      if (state.freeCells[cell] !== null) continue;
      add(
        8,
        `Park the ${cardLabel(top)} from column ${column + 1} in free cell ${cell + 1}.`,
        { zone: 'tableau', index: column, cardId: top.id },
        { zone: 'freecell', index: cell },
        cardKey(top.id),
      );
    }
  }

  for (let foundationIndex = 0; foundationIndex < 4; foundationIndex++) {
    const top = last(state.foundations[foundationIndex]);
    if (!top) continue;
    for (let dest = 0; dest < 8; dest++) {
      const destPile = state.tableau[dest];
      if (!canFreeCellTableau(top, destPile)) continue;
      const destination = destPile.length === 0
        ? `empty column ${dest + 1}`
        : `the ${cardLabel(last(destPile))} in column ${dest + 1}`;
      add(
        9,
        `Move the ${cardLabel(top)} from the ${SUIT_TITLES[top.suit]} foundation back to ${destination}.`,
        { zone: 'foundation', index: foundationIndex, cardId: top.id },
        { zone: 'tableau', index: dest },
        cardKey(top.id),
      );
    }
  }

  candidates.sort((a, b) => a.priority - b.priority || a.order - b.order);
  return candidates[0] ?? null;
}

/* ---------- Table adapters ---------- */

const klondikeAdapter = {
  id: 'klondike',
  rootLabel: 'Klondike Solitaire table',
  winMessage: WIN_KLONDIKE,
  wonNudge: WON_NUDGE,
  noHintMessage: 'No useful move found. Undo a move or start a new game.',
  fresh: previous => freshKlondike(previous),
  freshMessage: state => `New Klondike deal. ${state.drawCount === 3 ? 'Draw 3 cards at a time.' : 'Draw 1 card at a time.'}`,
  restore: raw => restoreSnapshot(raw, 'klondike', parseKlondikeState),
  isWon: klondikeIsWon,
  select: klondikeSelect,
  flip: klondikeFlip,
  move: klondikeMove,
  stock: klondikeStock,
  auto: klondikeAuto,
  hint: klondikeHint,
  buildControls: buildKlondikeControls,
  buildBoard: buildKlondikeBoard,
};

const freecellAdapter = {
  id: 'freecell',
  rootLabel: 'FreeCell table',
  winMessage: WIN_FREECELL,
  wonNudge: WON_NUDGE,
  noHintMessage: 'No useful move found. Try undoing a move or starting a new deal.',
  fresh: () => freshFreeCell(),
  freshMessage: () => 'New FreeCell deal.',
  restore: raw => restoreSnapshot(raw, 'freecell', parseFreeCellState),
  isWon: freecellIsWon,
  select: freecellSelect,
  flip: null,
  move: freecellMove,
  stock: null,
  auto: freecellAuto,
  hint: freecellHint,
  buildControls: buildFreeCellControls,
  buildBoard: buildFreeCellBoard,
};

/* ---------- DOM builders for the tables ---------- */

const chip = (label, ariaLabel, active) => {
  const button = el('button', `classics-chip${active ? ' is-active' : ''}`, label);
  button.type = 'button';
  button.setAttribute('aria-pressed', String(active));
  button.setAttribute('aria-label', ariaLabel);
  return button;
};

const autoButton = () => {
  const button = el('button', 'classics-auto', 'Auto ↑');
  button.type = 'button';
  button.dataset.cgAction = 'auto';
  button.dataset.focusKey = 'classic-auto';
  button.setAttribute('aria-label', 'Auto: move an available card to the foundation');
  return button;
};

function buildKlondikeControls(state, ui) {
  const controls = el('div', 'classics-controls');
  const segment = el('div', 'classics-segment');
  segment.setAttribute('role', 'group');
  segment.setAttribute('aria-label', 'Stock draw mode');
  for (const mode of [1, 3]) {
    const button = chip(`Draw ${mode}`, mode === 3 ? 'Draw 3 cards at a time' : 'Draw 1 card at a time', state.drawCount === mode);
    button.dataset.cgAction = 'draw';
    button.dataset.value = String(mode);
    button.dataset.focusKey = `classic-draw-${mode}`;
    segment.append(button);
  }
  controls.append(segment);
  const stats = el('div', 'classics-stats', `Stock ${state.stock.length} · ${foundationTotal(state)}/52`);
  controls.append(stats);
  controls.append(autoButton());
  return controls;
}

function buildFreeCellControls(state, ui) {
  const controls = el('div', 'classics-controls');
  const openCells = state.freeCells.filter(cell => cell === null).length;
  const stats = el('div', 'classics-stats', `Cells ${openCells}/4 · ${foundationTotal(state)}/52`);
  controls.append(stats);
  controls.append(autoButton());
  return controls;
}

function pileWrap(zone, index, child, badge) {
  const wrap = el('div', `classic-pile classic-pile-${zone}`);
  wrap.dataset.zone = zone;
  wrap.dataset.index = String(index);
  wrap.append(child);
  if (badge !== null && badge !== undefined) {
    const mark = el('span', 'classics-badge', String(badge));
    mark.setAttribute('aria-hidden', 'true');
    wrap.append(mark);
  }
  return wrap;
}

function tableauHolder(button, faceUp, isTop) {
  const holder = el('div', 'card-holder');
  holder.classList.add(faceUp ? 'is-face-up' : 'is-face-down');
  if (isTop) holder.classList.add('is-top');
  holder.append(button);
  return holder;
}

function buildKlondikeBoard(state, ui) {
  const board = el('div', 'classics-board klondike-board');
  const top = el('div', 'classics-top klondike-top');

  const stockTop = last(state.stock);
  let stockButton;
  if (stockTop) {
    const draw = Math.min(state.drawCount, state.stock.length);
    stockButton = ui.makeCard(stockTop, {
      faceDown: true,
      zone: 'stock',
      index: 0,
      pos: 0,
      isTop: false,
      action: 'stock',
      focusKey: 'classic-stock',
      label: `Stock, ${plural(state.stock.length, 'card')} remaining. Draw ${cardsText(draw, 'card', 'cards')}.`,
    });
  } else if (state.waste.length > 0) {
    stockButton = ui.makeSlot({
      zone: 'stock',
      index: 0,
      glyph: '↻',
      label: `Stock empty. Recycle ${plural(state.waste.length, 'waste card')}.`,
      action: 'stock',
      focusKey: 'classic-stock',
      extraClass: 'stock-slot',
    });
  } else {
    stockButton = ui.makeSlot({
      zone: 'stock',
      index: 0,
      glyph: '↻',
      label: 'Stock and waste pile are empty.',
      disabled: true,
      focusKey: 'classic-stock',
      extraClass: 'stock-slot',
    });
  }
  top.append(pileWrap('stock', 0, stockButton, state.stock.length > 0 ? state.stock.length : null));

  const wasteTop = last(state.waste);
  if (wasteTop) {
    const wasteButton = ui.makeCard(wasteTop, {
      zone: 'waste',
      index: 0,
      pos: 0,
      isTop: true,
      label: `${cardLabel(wasteTop)}, waste pile top. ${plural(state.waste.length, 'card')} in the waste.`,
    });
    top.append(pileWrap('waste', 0, wasteButton, state.waste.length));
  } else {
    const emptyWaste = ui.makeSlot({
      zone: 'waste',
      index: 0,
      glyph: '·',
      label: 'Waste pile is empty.',
      disabled: true,
      extraClass: 'waste-slot',
    });
    top.append(pileWrap('waste', 0, emptyWaste, null));
  }

  const spacer = el('div', 'classics-spacer');
  spacer.setAttribute('aria-hidden', 'true');
  top.append(spacer);

  for (let index = 0; index < 4; index++) {
    const pile = state.foundations[index];
    const topCard = last(pile);
    const suit = SUITS[index];
    let foundationButton;
    if (topCard) {
      foundationButton = ui.makeCard(topCard, {
        zone: 'foundation',
        index,
        pos: pile.length - 1,
        isTop: true,
        label: `${cardLabel(topCard)}, ${SUIT_TITLES[suit]} foundation, ${pile.length} of 13.`,
      });
    } else {
      foundationButton = ui.makeSlot({
        zone: 'foundation',
        index,
        glyph: SUIT_SYMBOLS[suit],
        label: `${SUIT_TITLES[suit]} foundation, empty. ${ui.hasSelection() ? 'Tap to place the selected card.' : 'Select an Ace, then tap here.'}`,
        extraClass: `foundation-slot suit-${suit}`,
      });
    }
    const wrap = pileWrap('foundation', index, foundationButton, null);
    wrap.classList.add('foundation-pile');
    top.append(wrap);
  }

  board.append(top);
  const tableau = el('div', 'classics-tableau klondike-tableau');
  for (let column = 0; column < 7; column++) {
    const col = el('div', 'classic-col');
    col.dataset.column = String(column);
    col.dataset.zone = 'tableau';
    col.dataset.index = String(column);
    const pile = state.tableau[column];
    if (pile.length === 0) {
      col.append(ui.makeSlot({
        zone: 'tableau',
        index: column,
        glyph: 'K',
        label: `Empty column ${column + 1}. ${ui.hasSelection() ? 'Tap to move the selected card here.' : 'Only a King can move here.'}`,
        extraClass: 'tableau-slot',
      }));
    } else {
      for (let position = 0; position < pile.length; position++) {
        const card = pile[position];
        const isTop = position === pile.length - 1;
        let button;
        if (card.faceUp) {
          button = ui.makeCard(card, {
            zone: 'tableau',
            index: column,
            pos: position,
            isTop,
            label: `${cardLabel(card)}, column ${column + 1}${isTop ? ', top card' : `, card ${position + 1} of ${pile.length}`}.`,
          });
        } else if (isTop) {
          button = ui.makeCard(card, {
            faceDown: true,
            zone: 'tableau',
            index: column,
            pos: position,
            isTop: true,
            label: `Face-down card in column ${column + 1}. Tap to turn it face up.`,
          });
        } else {
          button = ui.makeCard(card, {
            faceDown: true,
            zone: 'tableau',
            index: column,
            pos: position,
            isTop: false,
            interactive: false,
            label: 'Face-down card',
          });
        }
        col.append(tableauHolder(button, card.faceUp, isTop));
      }
    }
    tableau.append(col);
  }
  board.append(tableau);
  return board;
}

function buildFreeCellBoard(state, ui) {
  const board = el('div', 'classics-board freecell-board');
  const top = el('div', 'classics-top freecell-top');

  for (let index = 0; index < 4; index++) {
    const card = state.freeCells[index];
    let cellButton;
    if (card) {
      cellButton = ui.makeCard(card, {
        zone: 'freecell',
        index,
        pos: 0,
        isTop: true,
        label: `${cardLabel(card)}, free cell ${index + 1}.`,
      });
    } else {
      cellButton = ui.makeSlot({
        zone: 'freecell',
        index,
        glyph: '○',
        label: `Free cell ${index + 1}, empty. ${ui.hasSelection() ? 'Tap to park the selected card here.' : 'Select a tableau card, then tap here.'}`,
        extraClass: 'freecell-slot',
      });
    }
    const wrap = pileWrap('freecell', index, cellButton, null);
    wrap.classList.add('freecell-pile');
    top.append(wrap);
  }

  for (let index = 0; index < 4; index++) {
    const pile = state.foundations[index];
    const topCard = last(pile);
    const suit = SUITS[index];
    let foundationButton;
    if (topCard) {
      foundationButton = ui.makeCard(topCard, {
        zone: 'foundation',
        index,
        pos: pile.length - 1,
        isTop: true,
        label: `${cardLabel(topCard)}, ${SUIT_TITLES[suit]} foundation, ${pile.length} of 13.`,
      });
    } else {
      foundationButton = ui.makeSlot({
        zone: 'foundation',
        index,
        glyph: SUIT_SYMBOLS[suit],
        label: `${SUIT_TITLES[suit]} foundation, empty. ${ui.hasSelection() ? 'Tap to place the selected card.' : 'Select an Ace, then tap here.'}`,
        extraClass: `foundation-slot suit-${suit}`,
      });
    }
    const wrap = pileWrap('foundation', index, foundationButton, null);
    wrap.classList.add('foundation-pile');
    top.append(wrap);
  }

  board.append(top);
  const tableau = el('div', 'classics-tableau freecell-tableau');
  for (let column = 0; column < 8; column++) {
    const col = el('div', 'classic-col');
    col.dataset.column = String(column);
    col.dataset.zone = 'tableau';
    col.dataset.index = String(column);
    const pile = state.tableau[column];
    if (pile.length === 0) {
      col.append(ui.makeSlot({
        zone: 'tableau',
        index: column,
        glyph: '·',
        label: `Empty column ${column + 1}. ${ui.hasSelection() ? 'Tap to move the selected card or run here.' : 'Any card or valid run can move here.'}`,
        extraClass: 'tableau-slot',
      }));
    } else {
      for (let position = 0; position < pile.length; position++) {
        const card = pile[position];
        const isTop = position === pile.length - 1;
        const button = ui.makeCard(card, {
          zone: 'tableau',
          index: column,
          pos: position,
          isTop,
          label: `${cardLabel(card)}, column ${column + 1}${isTop ? ', top card' : `, card ${position + 1} of ${pile.length}`}.`,
        });
        col.append(tableauHolder(button, true, isTop));
      }
    }
    tableau.append(col);
  }
  board.append(tableau);
  return board;
}

/* ---------- Shared mount engine ---------- */

const activeMounts = new WeakMap();

function mountClassic(host, api, adapter) {
  if (!host || typeof host.appendChild !== 'function') throw new TypeError('A host element is required.');

  const previous = activeMounts.get(host);
  if (previous) {
    try { previous(); } catch { /* ignore stale cleanup */ }
  }

  api = api || {};
  let disposed = false;
  let state;
  let history = [];
  let selected = null;
  let hint = null;

  const root = el('section', `classics-game classics-${adapter.id}`);
  root.tabIndex = -1;
  root.dataset.focusKey = 'classic-root';
  root.setAttribute('role', 'group');
  root.setAttribute('aria-label', adapter.rootLabel);

  const announce = message => {
    if (!message) return;
    try { api.announce?.(message); } catch { /* the table stays playable if the host status fails */ }
  };
  const announceWin = message => {
    try { api.win?.(message); } catch { /* the game is already won and saved */ }
  };
  const save = () => {
    if (typeof api.save !== 'function') return;
    try {
      api.save({
        version: 1,
        game: adapter.id,
        state: clone(state),
        history: history.map(entry => clone(entry)),
      });
    } catch { /* storage may be unavailable; play continues */ }
  };
  const load = () => {
    if (typeof api.load !== 'function') return null;
    try {
      let raw = api.load();
      if (typeof raw === 'string') raw = JSON.parse(raw);
      return raw ?? null;
    } catch {
      return null;
    }
  };

  const isCardSelected = (zone, index, position, cardId) => {
    if (!selected) return false;
    if (zone === 'tableau') {
      if (selected.zone !== 'tableau' || selected.index !== index) return false;
      const pile = state.tableau[index] || [];
      const start = pile.findIndex(card => card.id === selected.cardId);
      return start >= 0 && position >= start;
    }
    return selected.zone === zone && selected.index === index && selected.cardId === cardId;
  };

  const isHintSource = (zone, index, position, cardId) => {
    if (!hint || !hint.source) return false;
    const source = hint.source;
    if (zone === 'stock') return source.zone === 'stock';
    if (zone === 'tableau') {
      return source.zone === 'tableau' && source.index === index && source.cardId === cardId;
    }
    return source.zone === zone && source.index === index && (!source.cardId || source.cardId === cardId);
  };

  const isHintDestination = (zone, index, position, isTop) => {
    if (!hint || !hint.target) return false;
    const target = hint.target;
    if (target.zone !== zone || target.index !== index) return false;
    if (zone === 'tableau' || zone === 'foundation') return Boolean(isTop);
    return true;
  };

  const ui = {
    get state() { return state; },
    get selected() { return selected; },
    get hint() { return hint; },
    hasSelection: () => Boolean(selected),
    cardKey,
    slotKey,
    makeCard(card, options = {}) {
      const {
        faceDown = false,
        zone = '',
        index = 0,
        pos = 0,
        isTop = true,
        label,
        interactive = true,
        action = 'card',
        focusKey,
        extraClass = '',
      } = options;
      const selectedNow = interactive && !faceDown && action === 'card' && isCardSelected(zone, index, pos, card.id);
      const button = cardButton(card, { faceDown, selected: selectedNow, label });
      if (extraClass) button.classList.add(...extraClass.split(/\s+/).filter(Boolean));
      if (!interactive) {
        button.classList.add('is-static');
        button.disabled = true;
        button.tabIndex = -1;
        button.setAttribute('aria-hidden', 'true');
        return button;
      }
      button.dataset.cgAction = action;
      if (action === 'card') {
        button.dataset.zone = zone;
        button.dataset.index = String(index);
        button.dataset.cardId = card.id;
        if (faceDown) button.dataset.faceDown = '1';
      }
      button.dataset.focusKey = focusKey || cardKey(card.id);
      if (isHintSource(zone, index, pos, card.id)) button.classList.add('hint-source');
      if (isHintDestination(zone, index, pos, isTop)) button.classList.add('hint-destination');
      return button;
    },
    makeSlot(options = {}) {
      const {
        zone,
        index,
        glyph,
        label,
        action = 'slot',
        disabled = false,
        extraClass = '',
        focusKey,
      } = options;
      const button = el('button', 'classics-slot');
      button.type = 'button';
      if (extraClass) button.classList.add(...extraClass.split(/\s+/).filter(Boolean));
      const mark = el('span', 'classics-slot-glyph', glyph);
      mark.setAttribute('aria-hidden', 'true');
      button.append(mark);
      button.setAttribute('aria-label', label);
      button.dataset.focusKey = focusKey || slotKey(zone, index);
      if (disabled) {
        button.disabled = true;
        button.classList.add('is-disabled');
        return button;
      }
      button.dataset.cgAction = action;
      if (action === 'slot') {
        button.dataset.zone = zone;
        button.dataset.index = String(index);
      }
      if (isHintSource(zone, index, 0, '')) button.classList.add('hint-source');
      if (isHintDestination(zone, index, 0, true)) button.classList.add('hint-destination');
      return button;
    },
  };

  function findFocus(key) {
    if (!key) return null;
    if (root.dataset.focusKey === key) return root;
    const nodes = root.querySelectorAll('[data-focus-key]');
    for (const node of nodes) {
      if (node.dataset.focusKey === key) return node;
    }
    return null;
  }

  function render(focusKey = null) {
    if (disposed) return;
    const controls = adapter.buildControls(state, ui);
    const board = adapter.buildBoard(state, ui);
    root.replaceChildren(controls, board);
    if (root.parentNode !== host) host.replaceChildren(root);
    if (focusKey) {
      const target = findFocus(focusKey);
      if (target && typeof target.focus === 'function') {
        try { target.focus({ preventScroll: true }); } catch { target.focus(); }
      }
    }
  }

  function renderAfter(preferredFocus) {
    const active = document.activeElement;
    const inside = Boolean(active && host.contains(active));
    render(inside ? preferredFocus : null);
  }

  function commit(result, preferredFocus) {
    if (!result || !result.next) return;
    const wasWon = adapter.isWon(state);
    const next = result.next;
    const isWonNow = adapter.isWon(next);
    history.push(clone(state));
    if (history.length > HISTORY_LIMIT) history.splice(0, history.length - HISTORY_LIMIT);
    state = next;
    selected = null;
    hint = null;
    const newlyWon = !wasWon && isWonNow;
    const message = newlyWon ? adapter.winMessage : result.message;
    feedback(newlyWon ? 'win' : 'move');
    save();
    announce(message);
    renderAfter(preferredFocus || result.focusKey);
    if (newlyWon) announceWin(message);
  }

  function selectCard(zone, index, cardId) {
    hint = null;
    const result = adapter.select(state, zone, index, cardId);
    if (result.error) {
      selected = null;
      feedback('invalid');
      announce(result.error);
      renderAfter(cardKey(cardId));
      return;
    }
    selected = result.selected;
    feedback('select');
    announce(`Selected the ${result.label}. Tap a destination.`);
    renderAfter(cardKey(cardId));
  }

  function attemptMove(zone, index, fallbackFocus) {
    const result = adapter.move(state, selected, zone, index);
    if (result.error) {
      selected = null;
      feedback('invalid');
      announce(result.error);
      renderAfter(fallbackFocus);
      return;
    }
    commit(result);
  }

  function handleStock() {
    if (adapter.isWon(state)) {
      feedback('invalid');
      announce(adapter.wonNudge);
      renderAfter('classic-stock');
      return;
    }
    if (!adapter.stock) return;
    hint = null;
    const result = adapter.stock(state);
    if (result.error) {
      feedback('invalid');
      announce(result.error);
      renderAfter('classic-stock');
      return;
    }
    commit(result, 'classic-stock');
  }

  function handleCardClick(zone, index, cardId, faceDown) {
    if (adapter.isWon(state)) {
      feedback('invalid');
      announce(adapter.wonNudge);
      renderAfter(cardKey(cardId));
      return;
    }
    hint = null;
    if (faceDown) {
      if (!adapter.flip) {
        selected = null;
        feedback('invalid');
        announce('That card cannot be turned over.');
        renderAfter(cardKey(cardId));
        return;
      }
      selected = null;
      const result = adapter.flip(state, zone, index, cardId);
      if (result.error) {
        feedback('invalid');
        announce(result.error);
        renderAfter(cardKey(cardId));
        return;
      }
      commit(result, cardKey(cardId));
      return;
    }
    if (selected) {
      const sameCard = selected.zone === zone && selected.index === index && selected.cardId === cardId;
      if (sameCard) {
        selected = null;
        feedback('select');
        announce('Selection cleared.');
        renderAfter(cardKey(cardId));
        return;
      }
      if (selected.zone === zone && selected.index === index) {
        selectCard(zone, index, cardId);
        return;
      }
      const treatAsDestination = zone === 'tableau' || (zone === 'foundation' && selected.zone !== 'foundation');
      if (treatAsDestination) {
        attemptMove(zone, index, cardKey(cardId));
        return;
      }
      selectCard(zone, index, cardId);
      return;
    }
    selectCard(zone, index, cardId);
  }

  function handleSlotClick(zone, index) {
    if (adapter.isWon(state)) {
      feedback('invalid');
      announce(adapter.wonNudge);
      renderAfter(slotKey(zone, index));
      return;
    }
    hint = null;
    const key = slotKey(zone, index);
    if (!selected) {
      feedback('invalid');
      announce('Select a card first, then tap a destination.');
      renderAfter(key);
      return;
    }
    attemptMove(zone, index, key);
  }

  function setDrawMode(mode, focusKey) {
    if (adapter.id !== 'klondike' || (mode !== 1 && mode !== 3)) return;
    if (state.drawCount !== mode) {
      state.drawCount = mode;
      for (const entry of history) {
        if (entry && (entry.drawCount === 1 || entry.drawCount === 3)) entry.drawCount = mode;
      }
      hint = null;
      save();
      announce(`Draw ${mode} mode. New deals will use it too.`);
    }
    renderAfter(focusKey);
  }

  function handleAuto() {
    if (adapter.isWon(state)) {
      feedback('invalid');
      announce(adapter.wonNudge);
      renderAfter('classic-auto');
      return;
    }
    hint = null;
    const result = adapter.auto(state);
    if (result.error) {
      feedback('invalid');
      announce(result.error);
      renderAfter('classic-auto');
      return;
    }
    commit(result, 'classic-auto');
  }

  function startNew() {
    if (disposed) return;
    state = adapter.fresh(state);
    history = [];
    selected = null;
    hint = null;
    save();
    announce(adapter.freshMessage(state));
    renderAfter('classic-root');
  }

  function undo() {
    if (disposed) return;
    selected = null;
    hint = null;
    if (history.length === 0) {
      announce('Nothing to undo.');
      renderAfter('classic-root');
      return;
    }
    state = history.pop();
    save();
    announce('Undid the last move.');
    renderAfter('classic-root');
  }

  function showHint() {
    if (disposed) return;
    hint = null;
    if (adapter.isWon(state)) {
      selected = null;
      announce(adapter.wonNudge);
      renderAfter('classic-root');
      return;
    }
    const nextHint = adapter.hint(state);
    if (!nextHint) {
      selected = null;
      announce(adapter.noHintMessage);
      renderAfter('classic-root');
      return;
    }
    hint = nextHint;
    if (nextHint.source && nextHint.source.zone !== 'stock') {
      const picked = adapter.select(state, nextHint.source.zone, nextHint.source.index, nextHint.source.cardId);
      selected = picked.error ? null : picked.selected;
    } else {
      selected = null;
    }
    announce(nextHint.message);
    renderAfter(nextHint.focusKey || 'classic-root');
  }

  function onClick(event) {
    if (disposed) return;
    const target = event.target && typeof event.target.closest === 'function'
      ? event.target.closest('[data-cg-action]')
      : null;
    if (!target || !host.contains(target)) return;
    const action = target.dataset.cgAction;
    if (action === 'stock') {
      handleStock();
    } else if (action === 'card') {
      handleCardClick(target.dataset.zone, Number(target.dataset.index), target.dataset.cardId, target.dataset.faceDown === '1');
    } else if (action === 'slot') {
      handleSlotClick(target.dataset.zone, Number(target.dataset.index));
    } else if (action === 'draw') {
      setDrawMode(Number(target.dataset.value), target.dataset.focusKey || 'classic-root');
    } else if (action === 'auto') {
      handleAuto();
    }
  }

  function onKeyDown(event) {
    if (disposed || event.key !== 'Escape') return;
    if (!selected && !hint) return;
    event.preventDefault();
    const active = document.activeElement;
    const activeKey = active && host.contains(active) && active.dataset ? active.dataset.focusKey : null;
    const hadSelection = Boolean(selected);
    selected = null;
    hint = null;
    if (hadSelection) announce('Selection cleared.');
    renderAfter(activeKey || 'classic-root');
  }

  const restored = adapter.restore(load());
  if (restored) {
    state = restored.state;
    history = restored.history;
  } else {
    state = adapter.fresh(null);
    history = [];
  }
  selected = null;
  hint = null;

  host.replaceChildren(root);
  host.addEventListener('click', onClick);
  host.addEventListener('keydown', onKeyDown);
  render(null);
  save();

  const offs = [];
  const actions = [['new', startNew], ['undo', undo], ['hint', showHint]];
  for (const [action, callback] of actions) {
    try {
      const off = api.on?.(action, callback);
      if (typeof off === 'function') offs.push(off);
    } catch { /* an unavailable toolbar action does not stop play */ }
  }

  const removeDrag = installDrag(root, {
    cardSelector: '.playing-card',
    canStart(card) {
      if (adapter.isWon(state)) return false;
      return card.dataset.cgAction === 'card'
        && Boolean(card.dataset.zone)
        && Boolean(card.dataset.cardId)
        && card.dataset.faceDown !== '1';
    },
    resolveTarget(hit) {
      return hit.closest?.('[data-zone][data-index]') ?? null;
    },
    onDrop(card, target) {
      if (!card.isConnected || !target || target === card) return;
      const zone = card.dataset.zone;
      const index = Number(card.dataset.index);
      const cardId = card.dataset.cardId;
      const destZone = target.dataset.zone;
      const destIndex = Number(target.dataset.index);
      if (!zone || !cardId || !destZone || !Number.isInteger(destIndex)) return;
      if (destZone === zone && destIndex === index) return;
      if (adapter.isWon(state)) {
        feedback('invalid');
        announce(adapter.wonNudge);
        renderAfter(cardKey(cardId));
        return;
      }
      hint = null;
      const picked = adapter.select(state, zone, index, cardId);
      if (picked.error) {
        selected = null;
        feedback('invalid');
        announce(picked.error);
        renderAfter(cardKey(cardId));
        return;
      }
      selected = picked.selected;
      attemptMove(destZone, destIndex, cardKey(cardId));
    },
  });

  function cleanup() {
    if (disposed) return;
    disposed = true;
    removeDrag();
    host.removeEventListener('click', onClick);
    host.removeEventListener('keydown', onKeyDown);
    for (const off of offs) {
      try { off(); } catch { /* ignore */ }
    }
    if (host.contains(root)) {
      try { host.replaceChildren(); } catch { /* host may already be detached */ }
    }
    if (activeMounts.get(host) === cleanup) activeMounts.delete(host);
  }

  activeMounts.set(host, cleanup);
  return cleanup;
}

export function mountKlondike(host, api) {
  return mountClassic(host, api, klondikeAdapter);
}

export function mountFreeCell(host, api) {
  return mountClassic(host, api, freecellAdapter);
}
