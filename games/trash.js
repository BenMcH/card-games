import { deck, shuffle, cardButton, suits, rankLabel, cardName } from './cards.js';
import { feedback, installDrag } from './feedback.js?v=8';

const BOT_NAME = 'Nell';
const GRID_MAX = 10;
const HISTORY_LIMIT = 60;
const SUIT_KEYS = ['S', 'H', 'D', 'C'];

export const trashRules = [
  'Trash is a two-player race to fill a numbered card layout. You play against Nell, a computer opponent, using one standard 52-card deck. Each player starts with ten face-down spots for Ace through 10. The winner of a hand gives up one spot for the next hand, and the first player to complete a one-spot layout (just the Ace spot) wins the match.',
  'Aces count as 1, number cards match their printed number, and 2 through 10 each belong in the spot with the same number. Jacks are wild and may be placed in any face-down spot. Queens and kings can never be placed anywhere.',
  'Each player’s spots begin face down and stay hidden from both players until uncovered. The remaining deck becomes the face-down stock, and a face-up discard pile grows beside it.',
  'On your turn, first draw either the top card of the stock or the top card of the discard pile when that discard can be placed in your layout. A discard that cannot be placed is not available to draw.',
  'Place the drawn card in its matching spot, or place a Jack in any face-down spot you choose. The card that was face down in that spot turns face up and becomes the next card to place. Keep chaining until you are holding a card that cannot be placed: a queen or king, or a number whose spot is already face up with that number. Discard that unplayable card to end your turn.',
  'If a number lands on a spot holding a face-up Jack, the Jack is pushed out and becomes the card you must place next. Choose any face-down spot for that Jack, then continue the chain from the card uncovered there.',
  'When the stock is empty and you draw from it, shuffle the discard pile except for its top card to make a new stock; the top discard stays face up where it is. If neither pile gives you a legal draw, the turn passes. If both players pass in a row, the hand is redealt with the same grid sizes.',
  'The first player to have every spot face up and correctly filled wins the hand. The winner starts the next hand with one fewer spot (ten spots become Ace through 9, and Tens are no longer used for that player), while the opponent keeps their current number of spots. The winner of a one-spot hand wins the match.',
  'You may not skip a legal placement: if the held card has a legal spot, it must be placed there. Undo steps back through your actions, Hint highlights a draw or a legal spot, and New game starts a fresh match at ten spots each.',
  'Controls: tap the stock or playable discard to draw. When you are holding a card, tap the card, its highlighted spot, or the action button to place it; drag the held card onto its spot if you prefer. Tap or drag an unplayable held card onto the discard pile to finish your turn. Everything works with Tab, Enter, or Space.',
];

/* ------------------------------------------------------------------ *
 * Pure helpers
 * ------------------------------------------------------------------ */

const clone = value => JSON.parse(JSON.stringify(value));
const isCard = card => Boolean(
  card &&
  typeof card === 'object' &&
  typeof card.id === 'string' &&
  card.id.length > 0 &&
  Number.isInteger(card.rank) && card.rank >= 1 && card.rank <= 13 &&
  SUIT_KEYS.includes(card.suit)
);
const isCardArray = cards => Array.isArray(cards) && cards.every(isCard);
const cardText = card => `${rankLabel(card.rank)}${suits[card.suit]}`;
const slotName = index => (index === 0 ? 'A' : String(index + 1));
const gridSize = playerWins => GRID_MAX - playerWins;
const plural = (count, one, many = `${one}s`) => `${count} ${count === 1 ? one : many}`;

function isSlot(slot) {
  return Boolean(
    slot &&
    typeof slot === 'object' &&
    isCard(slot.card) &&
    typeof slot.faceUp === 'boolean'
  );
}

function layoutComplete(layout) {
  return layout.every(slot => slot.faceUp);
}

function legalSlots(card, layout) {
  if (!card || !Array.isArray(layout)) return [];
  if (card.rank === 11) {
    const slots = [];
    layout.forEach((slot, index) => { if (!slot.faceUp) slots.push(index); });
    return slots;
  }
  if (card.rank >= 1 && card.rank <= 10) {
    const index = card.rank - 1;
    const slot = layout[index];
    if (slot && (!slot.faceUp || slot.card.rank === 11)) return [index];
  }
  return [];
}

function canPlaceCard(card, layout) {
  return legalSlots(card, layout).length > 0;
}

function allCardsUnique(cards) {
  if (cards.length !== 52) return false;
  const ids = new Set();
  const faces = new Set();
  for (const card of cards) {
    if (!isCard(card)) return false;
    const face = `${card.suit}-${card.rank}`;
    if (ids.has(card.id) || faces.has(face)) return false;
    ids.add(card.id);
    faces.add(face);
  }
  return true;
}

function layoutValid(layout, size) {
  if (!Array.isArray(layout) || layout.length !== size) return false;
  for (let index = 0; index < layout.length; index++) {
    const slot = layout[index];
    if (!isSlot(slot)) return false;
    if (slot.faceUp) {
      const neededRank = index + 1;
      if (slot.card.rank !== neededRank && slot.card.rank !== 11) return false;
    }
  }
  return true;
}

function isValidState(state) {
  if (!state || typeof state !== 'object' || state.v !== 1 || state.game !== 'trash') return false;
  if (!['draw', 'active', 'handOver', 'matchOver'].includes(state.phase)) return false;
  if (!['player', 'bot'].includes(state.turn)) return false;
  if (!['player', 'bot'].includes(state.starter)) return false;
  if (!Number.isInteger(state.round) || state.round < 1) return false;
  if (!state.wins || !Number.isInteger(state.wins.player) || !Number.isInteger(state.wins.bot)) return false;
  if (state.wins.player < 0 || state.wins.player > 9 || state.wins.bot < 0 || state.wins.bot > 9) return false;
  if (state.round !== state.wins.player + state.wins.bot + 1) return false;
  if (!state.layouts || typeof state.layouts !== 'object') return false;
  if (!layoutValid(state.layouts.player, gridSize(state.wins.player))) return false;
  if (!layoutValid(state.layouts.bot, gridSize(state.wins.bot))) return false;
  if (!isCardArray(state.stock) || !isCardArray(state.discard)) return false;
  if (state.passes !== 0 && state.passes !== 1) return false;
  if (state.active !== null && !isCard(state.active)) return false;
  if (state.phase === 'active' && !state.active) return false;
  if (state.phase !== 'active' && state.active) return false;
  if (state.activeFrom !== null && state.activeFrom !== 'stock' && state.activeFrom !== 'discard') return false;

  const over = state.phase === 'handOver' || state.phase === 'matchOver';
  if (over) {
    const result = state.result;
    if (!result || typeof result !== 'object' || !['player', 'bot'].includes(result.winner)) return false;
    if (typeof result.headline !== 'string' || !Array.isArray(result.lines)) return false;
    if (state.phase === 'handOver' && result.kind !== 'hand') return false;
    if (state.phase === 'matchOver' && result.kind !== 'match') return false;
    if (state.phase === 'handOver' && state.wins[result.winner] >= 9) return false;
    if (state.phase === 'matchOver' && state.wins[result.winner] !== 9) return false;
  } else if (state.result !== null && state.result !== undefined) {
    return false;
  }

  const all = [
    ...state.layouts.player.map(slot => slot.card),
    ...state.layouts.bot.map(slot => slot.card),
    ...state.stock,
    ...state.discard,
    ...(state.active ? [state.active] : []),
  ];
  return allCardsUnique(all);
}

/* ------------------------------------------------------------------ *
 * Mount
 * ------------------------------------------------------------------ */

export function mountTrash(host, api = {}) {
  if (!host) throw new Error('mountTrash requires a host element');
  const root = document.createElement('div');
  root.className = 'trash';
  root.tabIndex = -1;
  host.replaceChildren(root);

  let state = null;
  let history = [];
  let hint = null;
  let timer = null;
  let disposed = false;

  const announce = message => {
    if (disposed) return;
    api.announce?.(message);
  };

  function save() {
    try {
      api.save?.(clone(state));
    } catch (error) {
      console.warn('Trash save failed', error);
    }
  }

  function clearTimer() {
    if (timer !== null) {
      clearTimeout(timer);
      timer = null;
    }
  }

  function scheduleBot(delay = 560) {
    clearTimer();
    if (disposed) return;
    if (state.turn !== 'bot' || (state.phase !== 'draw' && state.phase !== 'active')) return;
    timer = setTimeout(botStep, delay);
  }

  function pushHistory() {
    history.push(clone(state));
    if (history.length > HISTORY_LIMIT) history.shift();
  }

  function currentLayout(who) {
    return state.layouts[who];
  }

  function drawStockCard() {
    if (state.stock.length === 0 && state.discard.length > 1) {
      const top = state.discard.pop();
      state.stock = shuffle(state.discard);
      state.discard = [top];
    }
    return state.stock.pop() ?? null;
  }

  function canDrawStock() {
    return state.stock.length > 0 || state.discard.length > 1;
  }

  function canDrawDiscardFor(who) {
    const top = state.discard[state.discard.length - 1];
    return Boolean(top && canPlaceCard(top, currentLayout(who)));
  }

  function dealHand(nextState, starter) {
    const cards = deck(1);
    const playerSize = gridSize(nextState.wins.player);
    const botSize = gridSize(nextState.wins.bot);
    nextState.layouts.player = cards.splice(0, playerSize).map(card => ({ card, faceUp: false }));
    nextState.layouts.bot = cards.splice(0, botSize).map(card => ({ card, faceUp: false }));
    nextState.stock = cards;
    nextState.discard = [];
    nextState.active = null;
    nextState.activeFrom = null;
    nextState.turn = starter;
    nextState.starter = starter;
    nextState.phase = 'draw';
    nextState.passes = 0;
    nextState.result = null;
  }

  function createMatch() {
    const nextState = {
      v: 1,
      game: 'trash',
      round: 1,
      starter: 'player',
      turn: 'player',
      phase: 'draw',
      wins: { player: 0, bot: 0 },
      layouts: { player: [], bot: [] },
      stock: [],
      discard: [],
      active: null,
      activeFrom: null,
      passes: 0,
      result: null,
    };
    dealHand(nextState, 'player');
    return nextState;
  }

  function describeActiveForPlayer() {
    const card = state.active;
    if (!card) return 'Draw a card to begin your turn.';
    const slots = legalSlots(card, currentLayout('player'));
    if (slots.length === 0) return `No legal spot for ${cardText(card)}. Discard it to end your turn.`;
    if (slots.length === 1) return `Place ${cardText(card)} in the ${slotName(slots[0])} spot.`;
    return `Choose a face-down spot for the wild Jack (${cardText(card)}).`;
  }

  /* ----------------------------- Bot turn ---------------------------- */

  function botStep() {
    timer = null;
    if (disposed) return;
    if (state.turn !== 'bot') return;

    if (state.phase === 'draw') {
      const layout = currentLayout('bot');
      const top = state.discard[state.discard.length - 1];
      let source = null;
      if (top && canPlaceCard(top, layout)) source = 'discard';
      else if (canDrawStock()) source = 'stock';
      if (!source) {
        passTurn('bot');
        return;
      }
      let card = null;
      if (source === 'discard') card = state.discard.pop() ?? null;
      else card = drawStockCard();
      if (!card) {
        passTurn('bot');
        return;
      }
      state.active = card;
      state.activeFrom = source;
      state.phase = 'active';
      state.passes = 0;
      save();
      render({ focusKey: 'root' });
      announce(`${BOT_NAME} drew from the ${source}.`);
      scheduleBot(520);
      return;
    }

    if (state.phase === 'active') {
      const card = state.active;
      const layout = currentLayout('bot');
      const slots = legalSlots(card, layout);
      if (slots.length === 0) {
        state.discard.push(card);
        state.active = null;
        state.activeFrom = null;
        state.phase = 'draw';
        state.turn = 'player';
        state.passes = 0;
        save();
        render({ focusKey: 'stock' });
        announce(`${BOT_NAME} discarded ${cardText(card)}. Your turn.`);
        return;
      }
      const slotIndex = slots[0];
      const result = applyPlacement('bot', slotIndex);
      if (result === 'won') return;
      save();
      render({ focusKey: 'root' });
      announce(`${BOT_NAME} placed ${cardText(card)} in her ${slotName(slotIndex)} spot.`);
      scheduleBot(520);
    }
  }

  /* --------------------------- Hand resolution ----------------------- */

  function applyPlacement(who, index) {
    const layout = currentLayout(who);
    const slot = layout[index];
    const moving = state.active;
    const displaced = slot.card;
    slot.card = moving;
    slot.faceUp = true;
    state.active = displaced;
    if (layoutComplete(layout)) {
      finishHand(who);
      return 'won';
    }
    return 'continue';
  }

  function finishHand(winner) {
    clearTimer();
    hint = null;
    if (state.active) {
      state.discard.push(state.active);
      state.active = null;
      state.activeFrom = null;
    }
    const winnerName = winner === 'player' ? 'You' : BOT_NAME;
    const winnerPossessive = winner === 'player' ? 'your' : `${BOT_NAME}’s`;
    const currentSize = gridSize(state.wins[winner]);
    const match = currentSize === 1;

    if (match) {
      state.phase = 'matchOver';
      const wonHands = state.wins[winner] + 1;
      state.result = {
        kind: 'match',
        winner,
        headline: winner === 'player'
          ? 'You win the match!'
          : `${BOT_NAME} wins the match.`,
        lines: [
          `${winnerName} filled every spot in ${winnerPossessive} one-spot layout.`,
          `Match grids: you ${plural(gridSize(state.wins.player), 'spot')} · ${BOT_NAME} ${plural(gridSize(state.wins.bot), 'spot')}. ${winnerName === 'You' ? 'You' : BOT_NAME} completed ${wonHands} winning hands.`,
          'Start a new match to play again.',
        ],
      };
      save();
      render({ focusKey: 'result-action' });
      feedback('win');
      api.win?.(state.result.headline);
      return;
    }

    state.phase = 'handOver';
    const nextPlayerSize = gridSize(state.wins.player) - (winner === 'player' ? 1 : 0);
    const nextBotSize = gridSize(state.wins.bot) - (winner === 'bot' ? 1 : 0);
    state.result = {
      kind: 'hand',
      winner,
      headline: winner === 'player'
        ? 'You win the hand!'
        : `${BOT_NAME} wins the hand.`,
      lines: [
        `${winnerName} filled every spot in ${winnerPossessive} layout.`,
        `Next hand grids: you ${plural(nextPlayerSize, 'spot')} · ${BOT_NAME} ${plural(nextBotSize, 'spot')}.`,
        `${winner === 'player' ? 'You start' : `${BOT_NAME} starts`} the next hand.`,
      ],
    };
    save();
    render({ focusKey: 'result-action' });
    announce(`${state.result.headline} Next hand grids: you ${plural(nextPlayerSize, 'spot')}, ${BOT_NAME} ${plural(nextBotSize, 'spot')}.`);
  }

  /* -------------------------- Player actions ------------------------- */

  function drawPlayer(source) {
    if (state.turn !== 'player' || state.phase !== 'draw') {
      feedback('invalid');
      announce(`Wait for ${BOT_NAME} to finish her turn.`);
      return;
    }
    if (source === 'stock' && !canDrawStock()) {
      feedback('invalid');
      announce('The stock is empty and the discard pile has no spare cards to shuffle.');
      return;
    }
    if (source === 'discard' && !canDrawDiscardFor('player')) {
      feedback('invalid');
      const top = state.discard[state.discard.length - 1];
      announce(top
        ? `${cardText(top)} on the discard pile cannot be placed in your layout.`
        : 'The discard pile is empty.');
      return;
    }

    pushHistory();
    clearTimer();
    hint = null;
    const card = source === 'stock' ? drawStockCard() : state.discard.pop();
    if (!card) {
      history.pop();
      feedback('invalid');
      announce('No card is available to draw.');
      return;
    }
    state.active = card;
    state.activeFrom = source;
    state.phase = 'active';
    state.passes = 0;
    feedback('draw');
    save();
    render({ focusKey: 'active' });
    announce(describeActiveForPlayer());
  }

  function placePlayer(index) {
    if (state.turn !== 'player' || state.phase !== 'active' || !state.active) return false;
    const card = state.active;
    const layout = currentLayout('player');
    const slots = legalSlots(card, layout);
    if (!slots.includes(index)) {
      feedback('invalid');
      if (slots.length === 0) announce(`${cardText(card)} has no legal spot and must be discarded.`);
      else if (card.rank === 11) announce('Choose a face-down spot for the wild Jack.');
      else announce(`${cardText(card)} belongs in the ${slotName(slots[0])} spot.`);
      return false;
    }
    pushHistory();
    clearTimer();
    hint = null;
    feedback('move');
    const result = applyPlacement('player', index);
    if (result === 'won') return true;
    save();
    render({ focusKey: 'active' });
    announce(describeActiveForPlayer());
    return true;
  }

  function discardPlayer() {
    if (state.turn !== 'player' || state.phase !== 'active' || !state.active) return false;
    const card = state.active;
    const slots = legalSlots(card, currentLayout('player'));
    if (slots.length > 0) {
      feedback('invalid');
      announce(`${cardText(card)} has a legal spot, so it must be placed before your turn can end.`);
      return false;
    }
    pushHistory();
    clearTimer();
    hint = null;
    state.discard.push(card);
    state.active = null;
    state.activeFrom = null;
    state.phase = 'draw';
    state.turn = 'bot';
    state.passes = 0;
    feedback('move');
    save();
    render({ focusKey: 'root' });
    announce(`You discarded ${cardText(card)}. ${BOT_NAME} is thinking.`);
    scheduleBot(620);
    return true;
  }

  function primaryActiveAction() {
    if (state.turn !== 'player' || state.phase !== 'active' || !state.active) return;
    const card = state.active;
    const slots = legalSlots(card, currentLayout('player'));
    if (slots.length === 0) {
      discardPlayer();
      return;
    }
    if (slots.length === 1) {
      placePlayer(slots[0]);
      return;
    }
    feedback('select');
    announce('Choose a face-down spot for the wild Jack: tap a spot or drag the Jack onto it.');
    render({ focusKey: 'active' });
  }

  function passTurn(who) {
    if (state.phase !== 'draw' || state.turn !== who) return;
    clearTimer();
    hint = null;
    if (who === 'player') {
      if (canDrawStock() || canDrawDiscardFor('player')) {
        feedback('invalid');
        announce('You still have a legal draw.');
        return;
      }
      pushHistory();
    }
    state.passes += 1;
    if (state.passes >= 2) {
      const starter = state.starter;
      state.passes = 0;
      dealHand(state, starter);
      save();
      render({ focusKey: starter === 'player' ? 'stock' : 'root' });
      announce('Both piles were stuck, so the hand was redealt with the same grid sizes.');
      if (state.turn === 'bot') scheduleBot();
      return;
    }
    state.turn = who === 'player' ? 'bot' : 'player';
    state.phase = 'draw';
    state.active = null;
    state.activeFrom = null;
    save();
    render({ focusKey: state.turn === 'player' ? 'pass' : 'root' });
    announce(who === 'player'
      ? `No legal draw, so your turn passes to ${BOT_NAME}.`
      : `${BOT_NAME} had no legal draw, so the turn passes to you.`);
    if (state.turn === 'bot') scheduleBot();
  }

  function undo() {
    if (!history.length) {
      announce('Nothing to undo.');
      return;
    }
    clearTimer();
    hint = null;
    state = history.pop();
    save();
    if (state.phase === 'handOver' || state.phase === 'matchOver') {
      render({ focusKey: 'result-action' });
      announce('Undone.');
    } else if (state.turn === 'bot') {
      render({ focusKey: 'root' });
      announce('Undone.');
      scheduleBot();
    } else if (state.phase === 'active') {
      render({ focusKey: 'active' });
      announce(`Undone. ${describeActiveForPlayer()}`);
    } else {
      render({ focusKey: canDrawDiscardFor('player') ? 'discard' : 'stock' });
      announce('Undone. Choose the stock or the discard pile to draw.');
    }
  }

  function showHint() {
    if (state.phase === 'handOver' || state.phase === 'matchOver') {
      announce(state.phase === 'matchOver'
        ? 'The match is over. Start a new match or use Undo.'
        : 'The hand is over. Choose Next hand, or Undo to step back.');
      return;
    }
    if (state.turn !== 'player') {
      announce(`Wait for ${BOT_NAME} to finish her turn.`);
      return;
    }
    if (state.phase === 'draw') {
      if (canDrawDiscardFor('player')) {
        const top = state.discard[state.discard.length - 1];
        hint = { type: 'pile', pile: 'discard' };
        render();
        announce(`Hint: take ${cardText(top)} from the discard pile and place it in your layout.`);
      } else if (canDrawStock()) {
        hint = { type: 'pile', pile: 'stock' };
        render();
        announce('Hint: draw from the stock.');
      } else {
        hint = { type: 'pass' };
        render();
        announce('Hint: no card can be drawn, so pass the turn.');
      }
      return;
    }
    const card = state.active;
    const slots = legalSlots(card, currentLayout('player'));
    if (slots.length === 0) {
      hint = { type: 'discard' };
      render();
      announce(`Hint: discard ${cardText(card)} to end your turn.`);
    } else if (slots.length === 1) {
      hint = { type: 'slot', slots };
      render();
      announce(`Hint: place ${cardText(card)} in the ${slotName(slots[0])} spot.`);
    } else {
      hint = { type: 'slot', slots };
      render();
      announce('Hint: choose any face-down spot for the wild Jack.');
    }
  }

  function newGame() {
    clearTimer();
    history = [];
    hint = null;
    state = createMatch();
    api.begin?.();
    save();
    render({ focusKey: 'stock' });
    announce('New match. You go first: draw from the stock.');
  }

  function nextHand() {
    if (state.phase !== 'handOver') return;
    clearTimer();
    history = [];
    hint = null;
    const winner = state.result.winner;
    state.wins[winner] += 1;
    state.round = state.wins.player + state.wins.bot + 1;
    dealHand(state, winner);
    save();
    render({ focusKey: state.turn === 'player' ? 'stock' : 'root' });
    announce(state.turn === 'player'
      ? `Hand ${state.round}. You won the last hand and go first. Draw from the stock.`
      : `Hand ${state.round}. ${BOT_NAME} won the last hand and goes first.`);
    if (state.turn === 'bot') scheduleBot();
  }

  /* ------------------------------ Rendering -------------------------- */

  function makeButton(text, className, action, focus) {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = className;
    button.textContent = text;
    button.dataset.action = action;
    if (focus) button.dataset.focus = focus;
    return button;
  }

  function renderHead(who) {
    const head = document.createElement('div');
    head.className = 'trash-head';
    const nameWrap = document.createElement('div');
    nameWrap.className = 'trash-who';
    const name = document.createElement('span');
    name.className = 'trash-name';
    name.textContent = who === 'player' ? 'You' : BOT_NAME;
    nameWrap.append(name);
    if (who === 'bot') {
      const tag = document.createElement('span');
      tag.className = 'trash-tag';
      tag.textContent = 'Computer';
      nameWrap.append(tag);
    }
    const meta = document.createElement('span');
    meta.className = 'trash-grid-count';
    const size = gridSize(state.wins[who]);
    const faceDown = state.layouts[who].filter(slot => !slot.faceUp).length;
    const over = state.phase === 'handOver' || state.phase === 'matchOver';
    meta.textContent = over
      ? `${plural(size, 'spot')}`
      : `${plural(size, 'spot')} · ${faceDown} hidden`;
    head.append(nameWrap, meta);
    return head;
  }

  function renderLayout(who) {
    const layout = state.layouts[who];
    const player = who === 'player';
    const over = state.phase === 'handOver' || state.phase === 'matchOver';
    const grid = document.createElement('div');
    grid.className = 'trash-grid';
    grid.dataset.layout = who;
    grid.setAttribute('role', 'group');
    grid.setAttribute('aria-label', `${player ? 'Your' : `${BOT_NAME}’s`} layout`);

    const activeSlots = player && !over && state.turn === 'player' && state.phase === 'active' && state.active
      ? legalSlots(state.active, layout)
      : [];

    layout.forEach((slot, index) => {
      const cell = document.createElement('div');
      cell.className = 'trash-slot';
      if (player) cell.dataset.slot = String(index);
      const label = document.createElement('span');
      label.className = 'trash-slot-label';
      label.textContent = slotName(index);
      label.setAttribute('aria-hidden', 'true');

      const target = activeSlots.includes(index);
      let cardEl;
      if (!slot.faceUp) {
        cardEl = cardButton(slot.card, {
          faceDown: true,
          label: `Face-down card, slot ${slotName(index)}`,
        });
        cardEl.classList.add('trash-card-back');
      } else {
        cardEl = cardButton(slot.card);
        const short = cardText(slot.card);
        const name = cardName(slot.card);
        cardEl.setAttribute('aria-label', `${short}, ${name}, slot ${slotName(index)}${slot.card.rank === 11 ? ', wild Jack' : ''}`);
        if (slot.card.rank === 11) cardEl.classList.add('trash-wild-card');
      }

      if (target) {
        cell.classList.add('is-target');
        cardEl.disabled = false;
        cardEl.tabIndex = 0;
        cardEl.classList.add('is-playable');
        cardEl.dataset.action = 'place';
        cardEl.dataset.slot = String(index);
        cardEl.dataset.focus = `slot-${index}`;
        const currentLabel = cardEl.getAttribute('aria-label') || `Slot ${slotName(index)}`;
        cardEl.setAttribute('aria-label', `${currentLabel}, place ${cardName(state.active)} here`);
        if (hint && hint.type === 'slot' && hint.slots.includes(index)) cardEl.classList.add('is-hint');
      } else {
        cardEl.disabled = true;
        cardEl.tabIndex = -1;
        cardEl.classList.add('is-static');
      }
      if (player && hint && hint.type === 'slot' && hint.slots.includes(index) && target) {
        cell.classList.add('is-hint');
      }
      cell.append(cardEl, label);
      grid.append(cell);
    });
    return grid;
  }

  function renderPiles() {
    const center = document.createElement('section');
    center.className = 'trash-center';
    center.setAttribute('aria-label', 'Draw piles and held card');

    const over = state.phase === 'handOver' || state.phase === 'matchOver';
    if (over) {
      center.append(renderResult());
      return center;
    }

    const playerTurn = state.turn === 'player';
    const drawPhase = state.phase === 'draw';

    /* Stock pile */
    const stockPile = document.createElement('div');
    stockPile.className = 'trash-pile';
    if (hint && hint.type === 'pile' && hint.pile === 'stock') stockPile.classList.add('is-hint');
    const stockStack = document.createElement('div');
    stockStack.className = 'trash-pile-stack';
    const stockDrawable = playerTurn && drawPhase && canDrawStock();
    const stockRefreshes = state.stock.length === 0 && state.discard.length > 1;
    const stockButton = cardButton({ rank: 1, suit: 'S' }, {
      faceDown: true,
      label: stockDrawable
        ? (stockRefreshes
          ? `Draw from stock, reshuffle ${plural(state.discard.length - 1, 'discard card')}`
          : `Draw from stock, ${plural(state.stock.length, 'card')} remaining`)
        : `Stock pile, ${plural(state.stock.length, 'card')} remaining`,
    });
    stockButton.dataset.action = 'draw-stock';
    stockButton.dataset.focus = 'stock';
    stockButton.classList.add('trash-pile-card');
    if (!(playerTurn && drawPhase && canDrawStock())) {
      stockButton.disabled = true;
      stockButton.tabIndex = -1;
    }
    stockStack.append(stockButton);
    stockPile.append(stockStack);
    const stockLabel = document.createElement('span');
    stockLabel.className = 'trash-pile-label';
    stockLabel.textContent = `Stock · ${state.stock.length}`;
    stockPile.append(stockLabel);

    /* Middle: held card or turn prompt */
    const info = document.createElement('div');
    info.className = 'trash-info';
    const badge = document.createElement('span');
    badge.className = 'trash-turn-badge';
    if (playerTurn) badge.textContent = state.phase === 'active' ? 'Place your card' : 'Your turn';
    else {
      badge.textContent = `${BOT_NAME}’s turn`;
      badge.classList.add('is-bot');
    }
    info.append(badge);

    if (state.phase === 'active' && state.active) {
      const tray = document.createElement('div');
      tray.className = 'trash-tray';
      if (hint && hint.type === 'discard') tray.classList.add('is-hint');

      const card = state.active;
      const slots = legalSlots(card, currentLayout(state.turn));
      const activeButton = cardButton(card);
      const short = cardText(card);
      const name = cardName(card);
      activeButton.classList.add('trash-active-card');
      activeButton.dataset.trashActive = playerTurn ? '1' : '0';
      activeButton.dataset.action = 'active-card';
      activeButton.dataset.focus = 'active';
      let activeLabel = `${short}, ${name}`;
      if (slots.length === 0) activeLabel += ', unplayable, discard to end turn';
      else if (slots.length === 1) activeLabel += `, place in slot ${slotName(slots[0])}`;
      else activeLabel += ', wild Jack, choose a face-down slot';
      activeButton.setAttribute('aria-label', activeLabel);
      if (!playerTurn) {
        activeButton.disabled = true;
        activeButton.tabIndex = -1;
      } else if (hint && (hint.type === 'discard' || hint.type === 'slot')) {
        activeButton.classList.add('is-hint');
      }
      tray.append(activeButton);

      const prompt = document.createElement('p');
      prompt.className = 'trash-prompt';
      if (playerTurn) prompt.textContent = describeActiveForPlayer();
      else if (slots.length === 0) prompt.textContent = `${BOT_NAME} is holding ${short} and will discard it.`;
      else prompt.textContent = `${BOT_NAME} is placing ${short}…`;

      info.append(tray, prompt);

      if (playerTurn) {
        if (slots.length === 0) {
          const discard = makeButton(`Discard ${short}`, 'trash-btn is-primary', 'discard-active', 'discard-action');
          discard.setAttribute('aria-label', `Discard ${short}, ${name} to end your turn`);
          info.append(discard);
        } else if (slots.length === 1) {
          const place = makeButton(`Place ${short} in ${slotName(slots[0])}`, 'trash-btn is-primary', 'place', 'place-action');
          place.dataset.slot = String(slots[0]);
          place.setAttribute('aria-label', `Place ${short} in ${slotName(slots[0])}, ${name}`);
          info.append(place);
        } else {
          const note = document.createElement('p');
          note.className = 'trash-note';
          note.textContent = 'Tap a face-down spot in your layout, or drag the Jack onto one.';
          info.append(note);
        }
      }
    } else if (playerTurn) {
      const prompt = document.createElement('p');
      prompt.className = 'trash-prompt';
      if (canDrawStock() || canDrawDiscardFor('player')) {
        prompt.textContent = canDrawDiscardFor('player')
          ? `Draw from the stock or take ${cardText(state.discard[state.discard.length - 1])} from the discard pile.`
          : 'Draw the top card from the stock.';
        info.append(prompt);
      } else {
        prompt.textContent = 'Neither pile has a legal draw. Pass the turn.';
        const pass = makeButton('Pass turn', 'trash-btn', 'pass-turn', 'pass');
        pass.setAttribute('aria-label', 'Pass turn: no legal draw');
        if (hint && hint.type === 'pass') pass.classList.add('is-hint');
        info.append(prompt, pass);
      }
    } else {
      const prompt = document.createElement('p');
      prompt.className = 'trash-prompt';
      prompt.textContent = `${BOT_NAME} is thinking…`;
      info.append(prompt);
    }
    center.append(stockPile, info);

    /* Discard pile */
    const discardPile = document.createElement('div');
    discardPile.className = 'trash-pile';
    discardPile.dataset.drop = 'discard';
    if (hint && (hint.pile === 'discard' || hint.type === 'discard')) discardPile.classList.add('is-hint');
    const discardStack = document.createElement('div');
    discardStack.className = 'trash-pile-stack';
    const top = state.discard[state.discard.length - 1];
    if (top) {
      let label = `Discard pile top card, ${cardName(top)}`;
      if (playerTurn && drawPhase) {
        label = canDrawDiscardFor('player')
          ? `Take ${cardName(top)} from the discard pile`
          : `${label}, not playable in your layout`;
      } else if (playerTurn && state.phase === 'active') {
        label += legalSlots(state.active, currentLayout('player')).length === 0
          ? ', drop held card here to discard'
          : ', held card must be placed first';
      }
      const discardButton = cardButton(top, { label });
      discardButton.dataset.action = 'discard-pile';
      discardButton.dataset.focus = 'discard';
      discardButton.classList.add('trash-pile-card');
      if (!playerTurn || (!drawPhase && state.phase !== 'active')) {
        discardButton.disabled = true;
        discardButton.tabIndex = -1;
      }
      discardStack.append(discardButton);
    } else {
      const empty = document.createElement('div');
      empty.className = 'trash-empty';
      empty.setAttribute('aria-hidden', 'true');
      empty.textContent = '—';
      discardStack.append(empty);
    }
    discardPile.append(discardStack);
    const discardLabel = document.createElement('span');
    discardLabel.className = 'trash-pile-label';
    discardLabel.textContent = `Discard · ${state.discard.length}`;
    discardPile.append(discardLabel);
    center.append(discardPile);
    return center;
  }

  function renderResult() {
    const result = state.result;
    const panel = document.createElement('div');
    panel.className = 'trash-result';
    panel.setAttribute('role', 'region');
    panel.setAttribute('aria-label', result.kind === 'match' ? 'Match result' : 'Hand result');
    panel.dataset.focus = 'result-panel';
    if (result.winner === 'player') panel.classList.add('is-win');
    else panel.classList.add('is-loss');

    const headline = document.createElement('h2');
    headline.className = 'trash-result-headline';
    headline.textContent = result.headline;
    panel.append(headline);

    for (const line of result.lines || []) {
      const p = document.createElement('p');
      p.className = 'trash-result-line';
      p.textContent = line;
      panel.append(p);
    }

    const button = makeButton(
      result.kind === 'match' ? 'New match' : 'Next hand',
      'trash-btn is-primary trash-result-action',
      result.kind === 'match' ? 'new-match' : 'next-hand',
      'result-action',
    );
    panel.append(button);
    return panel;
  }

  function render(options = {}) {
    if (disposed) return;
    const active = document.activeElement;
    const explicit = Object.prototype.hasOwnProperty.call(options, 'focusKey');
    const wanted = explicit
      ? options.focusKey
      : (active && root.contains(active) ? active.dataset.focus : undefined);

    if (hint && (state.phase === 'handOver' || state.phase === 'matchOver')) hint = null;

    const fragment = document.createDocumentFragment();

    const botSection = document.createElement('section');
    botSection.className = 'trash-player trash-bot';
    botSection.setAttribute('aria-label', `${BOT_NAME}, computer opponent`);
    botSection.append(renderHead('bot'), renderLayout('bot'));

    const playerSection = document.createElement('section');
    playerSection.className = 'trash-player trash-you';
    playerSection.setAttribute('aria-label', 'You');
    playerSection.append(renderHead('player'));

    fragment.append(botSection, renderPiles(), playerSection);

    const playerGrid = renderLayout('player');
    playerSection.append(playerGrid);
    root.replaceChildren(fragment);

    if (wanted === undefined || wanted === null) return;
    let target = null;
    if (wanted === 'root') target = root;
    else {
      for (const node of root.querySelectorAll('[data-focus]')) {
        if (node.dataset.focus === wanted && !node.disabled) { target = node; break; }
      }
    }
    if (target && typeof target.focus === 'function') target.focus({ preventScroll: true });
    else root.focus({ preventScroll: true });
  }

  /* ------------------------------ Events ----------------------------- */

  function onClick(event) {
    const target = event.target.closest('[data-action]');
    if (!target || !root.contains(target) || target.disabled) return;
    const action = target.dataset.action;
    if (action === 'draw-stock') drawPlayer('stock');
    else if (action === 'discard-pile') {
      if (state.phase === 'draw') drawPlayer('discard');
      else if (state.phase === 'active') {
        if (legalSlots(state.active, currentLayout('player')).length === 0) discardPlayer();
        else {
          feedback('invalid');
          announce(`${cardText(state.active)} must be placed in your layout first.`);
        }
      }
    } else if (action === 'active-card') primaryActiveAction();
    else if (action === 'place') placePlayer(Number(target.dataset.slot));
    else if (action === 'discard-active') discardPlayer();
    else if (action === 'pass-turn') passTurn('player');
    else if (action === 'next-hand') nextHand();
    else if (action === 'new-match') newGame();
  }

  root.addEventListener('click', onClick);
  api.on?.('undo', undo);
  api.on?.('hint', showHint);
  api.on?.('new', newGame);

  const stopDrag = installDrag(root, {
    cardSelector: '.playing-card',
    canStart(card) {
      return Boolean(
        card.dataset.trashActive === '1' &&
        state &&
        state.turn === 'player' &&
        state.phase === 'active' &&
        state.active &&
        !card.disabled
      );
    },
    resolveTarget(hit) {
      const slot = hit?.closest?.('[data-slot]');
      if (slot) return slot;
      const discard = hit?.closest?.('[data-drop="discard"]');
      if (discard) return discard;
      return hit?.closest?.('.trash') ?? null;
    },
    onDrop(card, target) {
      if (!card.isConnected || !target) return;
      if (state.turn !== 'player' || state.phase !== 'active' || !state.active) return;
      if (target.dataset.drop === 'discard') {
        if (legalSlots(state.active, currentLayout('player')).length === 0) discardPlayer();
        else {
          feedback('invalid');
          announce(`${cardText(state.active)} must be placed in your layout first.`);
        }
        return;
      }
      if (target.dataset.slot !== undefined) {
        placePlayer(Number(target.dataset.slot));
        return;
      }
      if (hint !== null) {
        hint = null;
        render();
      }
      feedback('invalid');
      announce(legalSlots(state.active, currentLayout('player')).length === 0
        ? 'Drag the unplayable card onto the discard pile.'
        : 'Drag the held card onto its highlighted spot.');
    },
  });

  /* ----------------------------- Lifecycle --------------------------- */

  function resume() {
    if (state.phase === 'handOver' || state.phase === 'matchOver') {
      render({ focusKey: 'result-action' });
      if (state.phase === 'matchOver') {
        if (state.result?.winner === 'player') api.win?.(state.result.headline);
        else announce(state.result.headline);
      } else if (state.result?.headline) {
        announce(`${state.result.headline} Choose Next hand to continue.`);
      }
      return;
    }
    if (state.turn === 'player') {
      if (state.phase === 'active') {
        render({ focusKey: 'active' });
        announce(`Welcome back. ${describeActiveForPlayer()}`);
      } else {
        render({ focusKey: canDrawDiscardFor('player') ? 'discard' : 'stock' });
        announce('Welcome back. Your turn: draw from the stock or the discard pile.');
      }
      return;
    }
    render({ focusKey: 'root' });
    announce(`${BOT_NAME} is taking her turn.`);
    scheduleBot(620);
  }

  let saved = null;
  try {
    saved = api.load?.();
    if (typeof saved === 'string') saved = JSON.parse(saved);
  } catch {
    saved = null;
  }

  if (isValidState(saved)) {
    state = clone(saved);
    state.result = state.result ?? null;
    state.activeFrom = state.activeFrom ?? null;
    resume();
  } else {
    newGame();
  }

  return function cleanup() {
    disposed = true;
    clearTimer();
    stopDrag();
    root.removeEventListener('click', onClick);
    if (root.parentNode) root.remove();
  };
}
