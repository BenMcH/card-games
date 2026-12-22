import { deck, shuffle, cardButton, suits, rankLabel, cardName } from './cards.js';
import { feedback } from './feedback.js?v=9';

const SUIT_KEYS = ['S', 'H', 'D', 'C'];
const HISTORY_LIMIT = 50;
const GO_FISH_BOT = 'Nell';
const OLD_MAID_BOT = 'Mia';
const WAR_BOT = 'Remy';

export const goFishRules = [
  'Go Fish is a two-player set-collecting game against Nell, a computer opponent. You play with one standard 52-card deck. Each player starts with seven cards, and the rest of the deck becomes the face-down stock.',
  'On your turn, ask Nell for a rank you already hold in your hand. Tap any card of that rank in your hand to ask. If Nell has one or more cards of that rank, she must give you all of them, and you keep asking again.',
  'If Nell has none of the rank you asked for, she says “Go fish” and you draw the top card of the stock. If the drawn card matches the rank you asked for, you keep your turn; otherwise the turn passes to Nell.',
  'Whenever you collect all four cards of a rank, those four cards form a book and leave your hand. If your hand is empty after making a book and cards remain in the stock, draw one replacement card automatically.',
  'Nell follows the same rules on her turn. She asks for a rank from her own hand, takes matching cards from you when she can, and draws from the stock when she cannot. Her hand stays face down.',
  'The game continues until all thirteen ranks have been made into books. The player with the most books wins. Since there are thirteen books, there are no ties.',
  'Undo steps back through your actions in the current visit, Hint suggests a rank with the most copies in your hand, and New game starts a fresh deal. Your current hands, stock, and books are saved on this device.',
  'Controls: tap or press Enter on a card in your hand to ask Nell for that rank. Use the toolbar for Undo, Hint, and New game. Everything works with Tab, Enter, or Space and the game announces each ask, draw, and completed book.',
];

export const oldMaidRules = [
  'Old Maid is a two-player drawing game against Mia, a computer opponent. One queen is removed from a standard 52-card deck, leaving 51 cards. The leftover unmatched queen is the Old Maid.',
  'The deck is dealt between both players. Any two cards of the same rank in one hand form a pair and are discarded immediately. Because one queen was removed, one queen can never be paired and becomes the Old Maid.',
  'On your turn, pick one face-down card from Mia’s hand. The card is added to your hand, and any pair it makes is discarded right away. Then it is Mia’s turn to draw a card from your hand.',
  'Mia chooses a card from your face-up hand and adds it to hers, discarding a pair immediately if she makes one. Then the turn returns to you. Your own hand stays face up, while Mia’s hand stays face down.',
  'The game ends as soon as one player’s hand is empty. That player is safe and wins; the other player is left holding the Old Maid and loses. Because the deck has an odd number of cards, both hands can never empty together.',
  'Undo steps back through your actions in the current visit, Hint reminds you that Mia’s cards are hidden, and New game starts a fresh deal. Your hands, discarded-pair counts, and result are saved on this device.',
  'Controls: tap or press Enter on a face-down card in Mia’s hand to draw it. Use the toolbar for Undo, Hint, and New game. Everything works with Tab, Enter, or Space and the game announces each draw and discarded pair.',
];

export const warRules = [
  'War is a two-player game of chance against Remy, a computer opponent. One standard 52-card deck is split evenly into two 26-card piles. Aces are high, followed by kings, queens, jacks, tens, and down to twos.',
  'Press Flip cards to play a battle. You and Remy each turn up the top card of your pile. The higher rank wins the battle and takes both cards, placing them face down at the bottom of the winning pile.',
  'If the two cards have the same rank, it is a war. The tied cards stay in the pot, and each player turns up one more card. Keep turning up cards until one side plays a higher rank.',
  'If a player runs out of cards while a war is still tied, the other player wins the entire pot. If both players run out on the same tie, the higher suit breaks the tie, with spades highest, then hearts, diamonds, and clubs.',
  'Won cards are shuffled before going to the bottom of the winner’s pile, which keeps battles moving and avoids endless loops. The number of cards in each pile is shown above each hand.',
  'The game ends when one player has collected every card. The last battle stays visible so you can see how the game finished. Undo steps back through your flips, Hint reminds you that War has no choices, and New game starts a fresh split.',
  'Controls: press Flip cards to play the next battle. Use the toolbar for Undo, Hint, and New game. Everything works with Tab, Enter, or Space and the game announces each battle, war, and final result.',
];

/* ------------------------------------------------------------------ *
 * Shared helpers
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
const plural = (count, one, many = `${one}s`) => `${count} ${count === 1 ? one : many}`;
const rankWord = rank => ({ 1: 'ace', 11: 'jack', 12: 'queen', 13: 'king' })[rank] ?? String(rank);
const rankPlural = rank => ({ 1: 'aces', 11: 'jacks', 12: 'queens', 13: 'kings' })[rank] ?? `${rank}s`;
const suitOrder = suit => SUIT_KEYS.indexOf(suit);
const sortCards = cards => cards.slice().sort((a, b) => a.rank - b.rank || suitOrder(a.suit) - suitOrder(b.suit));
const sortRanks = ranks => ranks.slice().sort((a, b) => a - b);

function isResult(result, winners = ['player', 'bot']) {
  if (!result || typeof result !== 'object') return false;
  if (!winners.includes(result.winner)) return false;
  if (typeof result.headline !== 'string' || !result.headline) return false;
  if (!Array.isArray(result.lines) || !result.lines.every(line => typeof line === 'string')) return false;
  return true;
}

function isBookList(list) {
  return Array.isArray(list) &&
    list.every(rank => Number.isInteger(rank) && rank >= 1 && rank <= 13) &&
    new Set(list).size === list.length;
}

function cardsUnique(cards) {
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

function makeButton(text, className, action, focus) {
  const button = document.createElement('button');
  button.type = 'button';
  button.className = className;
  button.textContent = text;
  button.dataset.action = action;
  if (focus) button.dataset.focus = focus;
  return button;
}

function renderResultPanel(result, actionLabel = 'New game') {
  const panel = document.createElement('div');
  panel.className = 'family-result';
  panel.setAttribute('role', 'region');
  panel.setAttribute('aria-label', 'Game result');
  if (result.winner === 'player') panel.classList.add('is-win');
  else panel.classList.add('is-loss');
  const headline = document.createElement('h2');
  headline.className = 'family-result-headline';
  headline.textContent = result.headline;
  panel.append(headline);
  for (const line of result.lines) {
    const p = document.createElement('p');
    p.className = 'family-result-line';
    p.textContent = line;
    panel.append(p);
  }
  panel.append(makeButton(actionLabel, 'family-btn is-primary family-result-action', 'new-game', 'result-action'));
  return panel;
}

function staticCard(card, options = {}) {
  const button = cardButton(card, options);
  button.disabled = true;
  button.tabIndex = -1;
  button.classList.add('is-static');
  return button;
}

function renderSide(name, tag, meta, hand) {
  const section = document.createElement('section');
  section.className = `family-side ${name === 'You' ? 'family-you' : 'family-bot'}`;
  section.setAttribute('aria-label', name === 'You' ? 'You' : `${name}, computer opponent`);
  const head = document.createElement('div');
  head.className = 'family-head';
  const who = document.createElement('div');
  who.className = 'family-who';
  const nameSpan = document.createElement('span');
  nameSpan.className = 'family-name';
  nameSpan.textContent = name;
  who.append(nameSpan);
  if (tag) {
    const tagSpan = document.createElement('span');
    tagSpan.className = 'family-tag';
    tagSpan.textContent = tag;
    who.append(tagSpan);
  }
  const metaSpan = document.createElement('span');
  metaSpan.className = 'family-meta';
  metaSpan.textContent = meta;
  head.append(who, metaSpan);
  section.append(head, hand);
  return section;
}

function finishRender(root, wanted) {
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

function wantedFocus(root, options) {
  const active = document.activeElement;
  const explicit = Object.prototype.hasOwnProperty.call(options, 'focusKey');
  return explicit
    ? options.focusKey
    : (active && root.contains(active) ? active.dataset.focus : undefined);
}

/* ------------------------------------------------------------------ *
 * Go Fish
 * ------------------------------------------------------------------ */

function extractBooks(hand) {
  const groups = new Map();
  for (const card of hand) {
    if (!groups.has(card.rank)) groups.set(card.rank, []);
    groups.get(card.rank).push(card);
  }
  const kept = [];
  const books = [];
  for (const [rank, group] of groups) {
    if (group.length === 4) books.push(rank);
    else kept.push(...group);
  }
  return { hand: sortCards(kept), books: sortRanks(books) };
}

function goFishAccountingValid(state) {
  const all = [...state.playerHand, ...state.botHand, ...state.stock];
  if (!all.every(isCard) || !cardsUnique(all)) return false;
  if (!isBookList(state.books.player) || !isBookList(state.books.bot)) return false;
  const booked = [...state.books.player, ...state.books.bot];
  if (new Set(booked).size !== booked.length) return false;
  if (all.length + booked.length * 4 !== 52) return false;
  for (let rank = 1; rank <= 13; rank++) {
    const remaining = all.filter(card => card.rank === rank).length;
    const hasBook = booked.includes(rank);
    if (hasBook && remaining !== 0) return false;
    if (!hasBook && remaining !== 4) return false;
  }
  return true;
}

function isValidGoFish(state) {
  if (!state || typeof state !== 'object' || state.v !== 1 || state.game !== 'go-fish') return false;
  if (!['player', 'bot', 'roundOver'].includes(state.phase)) return false;
  if (!isCardArray(state.playerHand) || !isCardArray(state.botHand) || !isCardArray(state.stock)) return false;
  if (!state.books || typeof state.books !== 'object' || !isBookList(state.books.player) || !isBookList(state.books.bot)) return false;
  if (!goFishAccountingValid(state)) return false;
  if (state.phase === 'roundOver') {
    if (!isResult(state.result, ['player', 'bot'])) return false;
    if (state.books.player.length + state.books.bot.length !== 13) return false;
    const leader = state.books.player.length > state.books.bot.length ? 'player' : 'bot';
    if (state.result.winner !== leader) return false;
  } else if (state.result !== null) {
    return false;
  }
  return true;
}

export function mountGoFish(host, api = {}) {
  if (!host) throw new Error('mountGoFish requires a host element');
  const root = document.createElement('div');
  root.className = 'family gf';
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
    try { api.save?.(clone(state)); } catch (error) { console.warn('Go Fish save failed', error); }
  }

  function clearTimer() {
    if (timer !== null) {
      clearTimeout(timer);
      timer = null;
    }
  }

  function pushHistory() {
    history.push(clone(state));
    if (history.length > HISTORY_LIMIT) history.shift();
  }

  function handKey(who) {
    return who === 'player' ? 'playerHand' : 'botHand';
  }

  function autoBook(who) {
    const key = handKey(who);
    const extracted = extractBooks(state[key]);
    state[key] = extracted.hand;
    const fresh = extracted.books.filter(rank => !state.books[who].includes(rank));
    state.books[who] = sortRanks([...state.books[who], ...fresh]);
    let replacement = null;
    if (state[key].length === 0 && state.stock.length > 0) {
      replacement = state.stock.pop();
      state[key] = [replacement];
    }
    return { fresh, replacement };
  }

  function refillIfEmpty(who) {
    const key = handKey(who);
    if (state[key].length === 0 && state.stock.length > 0) {
      const card = state.stock.pop();
      state[key] = [card];
      return card;
    }
    return null;
  }

  function newGame() {
    clearTimer();
    history = [];
    hint = null;
    const cards = deck(1);
    state = {
      v: 1,
      game: 'go-fish',
      phase: 'player',
      playerHand: sortCards(cards.splice(0, 7)),
      botHand: sortCards(cards.splice(0, 7)),
      stock: cards,
      books: { player: [], bot: [] },
      result: null,
    };
    autoBook('player');
    autoBook('bot');
    api.begin?.();
    save();
    const firstRank = state.playerHand[0]?.rank;
    render({ focusKey: firstRank ? `gf-rank-${firstRank}` : 'root' });
    announce(`New game of Go Fish. You hold ${state.playerHand.length} cards. Tap a card to ask ${GO_FISH_BOT} for its rank.`);
  }

  function scheduleBot(delay = 650) {
    clearTimer();
    if (disposed || state.phase !== 'bot') return;
    timer = setTimeout(botStep, delay);
  }

  function finishIfDone() {
    if (state.books.player.length + state.books.bot.length < 13) return false;
    const winner = state.books.player.length > state.books.bot.length ? 'player' : 'bot';
    state.phase = 'roundOver';
    const score = `${state.books.player.length} books to ${state.books.bot.length}`;
    state.result = {
      winner,
      headline: winner === 'player' ? `You win! ${score}.` : `${GO_FISH_BOT} wins, ${score}.`,
      lines: [
        winner === 'player' ? 'You collected the most books.' : `${GO_FISH_BOT} collected the most books.`,
        'Start a new game to play again.',
      ],
    };
    clearTimer();
    hint = null;
    save();
    render({ focusKey: 'result-action' });
    if (winner === 'player') {
      feedback('win');
      api.win?.(state.result.headline);
    } else {
      feedback('invalid');
      announce(`${state.result.headline} ${state.result.lines.join(' ')}`);
    }
    return true;
  }

  function performAsk(asker, rank) {
    const target = asker === 'player' ? 'bot' : 'player';
    const fromKey = handKey(target);
    const toKey = handKey(asker);
    const taken = state[fromKey].filter(card => card.rank === rank);
    if (taken.length) {
      state[fromKey] = state[fromKey].filter(card => card.rank !== rank);
      state[toKey] = sortCards([...state[toKey], ...taken]);
      const { fresh, replacement } = autoBook(asker);
      const parts = [];
      if (asker === 'player') {
        parts.push(`${GO_FISH_BOT} gave you ${plural(taken.length, 'card')} of ${rankPlural(rank)}.`);
      } else {
        parts.push(`${GO_FISH_BOT} asked for ${rankPlural(rank)} and took ${plural(taken.length, 'card')} from you.`);
      }
      if (fresh.length) {
        parts.push(asker === 'player'
          ? `You completed a book of ${rankPlural(fresh[0])}.`
          : `${GO_FISH_BOT} completed a book of ${rankPlural(fresh[0])}.`);
      }
      if (replacement) {
        parts.push(asker === 'player'
          ? 'Your hand was empty, so you drew a replacement card.'
          : `${GO_FISH_BOT} drew a replacement card.`);
      }
      return { got: true, drawn: null, sameTurn: true, message: parts.join(' ') };
    }
    if (state.stock.length) {
      const card = state.stock.pop();
      state[toKey] = sortCards([...state[toKey], card]);
      const { fresh, replacement } = autoBook(asker);
      const matched = card.rank === rank;
      const parts = [];
      if (asker === 'player') {
        parts.push(`${GO_FISH_BOT} had no ${rankPlural(rank)}. You went fishing and drew ${cardText(card)}.`);
      } else {
        parts.push(`${GO_FISH_BOT} asked for ${rankPlural(rank)}. You had none, so she went fishing.`);
      }
      if (fresh.length) {
        parts.push(asker === 'player'
          ? `You completed a book of ${rankPlural(fresh[0])}.`
          : `${GO_FISH_BOT} completed a book of ${rankPlural(fresh[0])}.`);
      }
      if (replacement) {
        parts.push(asker === 'player'
          ? 'Your hand was empty, so you drew a replacement card.'
          : `${GO_FISH_BOT} drew a replacement card.`);
      }
      if (matched) parts.push(asker === 'player' ? 'It matches, so ask again.' : `${GO_FISH_BOT} keeps her turn.`);
      return { got: false, drawn: card, sameTurn: matched, message: parts.join(' ') };
    }
    return {
      got: false,
      drawn: null,
      sameTurn: false,
      message: asker === 'player'
        ? `${GO_FISH_BOT} had no ${rankPlural(rank)}, and the stock is empty. Your turn passes.`
        : `${GO_FISH_BOT} asked for ${rankPlural(rank)}. You had none, the stock is empty, and her turn passes.`,
    };
  }

  function playerAsk(rank) {
    if (state.phase !== 'player') {
      feedback('invalid');
      announce(`Wait for ${GO_FISH_BOT} to finish her turn.`);
      return;
    }
    if (!state.playerHand.some(card => card.rank === rank)) {
      feedback('invalid');
      announce('Ask only for a rank you hold in your hand.');
      return;
    }
    pushHistory();
    clearTimer();
    hint = null;
    const outcome = performAsk('player', rank);
    feedback(outcome.got || outcome.drawn ? 'move' : 'draw');
    if (finishIfDone()) return;
    if (outcome.sameTurn) {
      state.phase = 'player';
      save();
      render({ focusKey: `gf-rank-${rank}` });
      announce(outcome.message);
    } else {
      state.phase = 'bot';
      save();
      render({ focusKey: 'root' });
      announce(`${outcome.message} ${GO_FISH_BOT} is thinking.`);
      scheduleBot();
    }
  }

  function chooseBotRank() {
    if (!state.botHand.length) return null;
    const counts = new Map();
    for (const card of state.botHand) counts.set(card.rank, (counts.get(card.rank) || 0) + 1);
    return [...counts.entries()].sort((a, b) => b[1] - a[1] || a[0] - b[0])[0][0];
  }

  function botStep() {
    timer = null;
    if (disposed || state.phase !== 'bot') return;
    const refilled = refillIfEmpty('bot');
    const rank = chooseBotRank();
    if (rank === null) {
      state.phase = 'player';
      const playerRefill = refillIfEmpty('player');
      save();
      render({ focusKey: 'root' });
      announce(`${refilled ? `${GO_FISH_BOT} refilled her hand from the stock. ` : ''}${GO_FISH_BOT} has no cards to ask with.${playerRefill ? ' You refilled your hand from the stock.' : ''} Your turn.`);
      return;
    }
    const outcome = performAsk('bot', rank);
    const prefix = refilled ? `${GO_FISH_BOT} had an empty hand, so she drew from the stock. ` : '';
    feedback(outcome.got || outcome.drawn ? 'move' : 'draw');
    if (finishIfDone()) return;
    if (outcome.sameTurn) {
      save();
      render({ focusKey: 'root' });
      announce(`${prefix}${outcome.message}`);
      scheduleBot(600);
    } else {
      state.phase = 'player';
      const playerRefill = refillIfEmpty('player');
      save();
      const first = state.playerHand[0]?.rank ?? 'root';
      render({ focusKey: first === 'root' ? 'root' : `gf-rank-${first}` });
      announce(`${prefix}${outcome.message} ${playerRefill ? 'Your hand was empty, so you drew a card from the stock. ' : ''}Your turn.`);
    }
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
    if (state.phase === 'roundOver') {
      render({ focusKey: 'result-action' });
      announce('Undone.');
    } else if (state.phase === 'bot') {
      render({ focusKey: 'root' });
      announce('Undone.');
      scheduleBot();
    } else {
      refillIfEmpty('player');
      const first = state.playerHand[0]?.rank;
      render({ focusKey: first ? `gf-rank-${first}` : 'root' });
      announce('Undone. Choose a rank to ask for.');
    }
  }

  function showHint() {
    if (state.phase === 'roundOver') {
      announce('The game is over. Start a new game or use Undo.');
      return;
    }
    if (state.phase !== 'player') {
      announce(`Wait for ${GO_FISH_BOT} to finish her turn.`);
      return;
    }
    const counts = new Map();
    for (const card of state.playerHand) counts.set(card.rank, (counts.get(card.rank) || 0) + 1);
    const best = [...counts.entries()].sort((a, b) => b[1] - a[1] || a[0] - b[0])[0];
    if (!best) {
      announce('You have no cards to ask with.');
      return;
    }
    const [rank, count] = best;
    hint = { rank };
    render();
    announce(`Hint: ask ${GO_FISH_BOT} for ${rankPlural(rank)}. You hold ${plural(count, 'card')} of that rank.`);
  }

  function renderHand(who) {
    const key = handKey(who);
    const cards = state[key];
    const hand = document.createElement('div');
    hand.className = `family-hand ${who === 'player' ? 'family-player-hand' : 'family-bot-hand'}`;
    hand.setAttribute('role', 'group');
    hand.setAttribute('aria-label', who === 'player' ? 'Your hand' : `${GO_FISH_BOT}’s hand`);
    if (who === 'player' && hint && state.phase === 'player') hand.classList.add('is-hint');
    cards.forEach((card) => {
      if (who === 'bot') {
        hand.append(staticCard(card, { faceDown: true, label: `Face-down card in ${GO_FISH_BOT}’s hand` }));
        return;
      }
      const interactive = state.phase === 'player';
      const button = cardButton(card);
      button.classList.add('family-ask-card');
      if (interactive) {
        button.dataset.action = 'ask';
        button.dataset.rank = String(card.rank);
        button.dataset.focus = `gf-rank-${card.rank}`;
        button.setAttribute('aria-label', `${cardText(card)}, ${cardName(card)}, ask ${GO_FISH_BOT} for ${rankPlural(card.rank)}`);
        if (hint && hint.rank === card.rank) button.classList.add('is-hint-card');
      } else {
        button.disabled = true;
        button.tabIndex = -1;
        button.classList.add('is-static');
      }
      hand.append(button);
    });
    if (!cards.length) {
      const empty = document.createElement('span');
      empty.className = 'family-empty';
      empty.textContent = 'No cards';
      hand.append(empty);
    }
    return hand;
  }

  function renderBooks(label, ranks) {
    const group = document.createElement('div');
    group.className = 'family-book-group';
    const title = document.createElement('span');
    title.className = 'family-book-title';
    title.textContent = `${label} · ${ranks.length}`;
    const list = document.createElement('span');
    list.className = 'family-book-list';
    if (ranks.length) {
      for (const rank of ranks) {
        const chip = document.createElement('span');
        chip.className = 'family-book-chip';
        chip.textContent = rankLabel(rank);
        list.append(chip);
      }
    } else {
      const none = document.createElement('span');
      none.className = 'family-book-none';
      none.textContent = 'None yet';
      list.append(none);
    }
    group.append(title, list);
    return group;
  }

  function renderCenter() {
    const center = document.createElement('div');
    center.className = 'family-center';
    if (state.phase === 'roundOver') {
      center.append(renderResultPanel(state.result));
      return center;
    }
    const prompt = document.createElement('p');
    prompt.className = 'family-prompt';
    prompt.textContent = state.phase === 'player'
      ? `Your turn. Tap a card in your hand to ask ${GO_FISH_BOT} for that rank.`
      : `${GO_FISH_BOT} is thinking…`;
    const row = document.createElement('div');
    row.className = 'family-row';
    const stockPile = document.createElement('div');
    stockPile.className = 'family-stock-pile';
    const stockCard = staticCard({ rank: 1, suit: 'S' }, {
      faceDown: true,
      label: `Stock pile, ${plural(state.stock.length, 'card')} remaining`,
    });
    stockCard.classList.add('family-stock-card');
    const stockLabel = document.createElement('span');
    stockLabel.className = 'family-stock-label';
    stockLabel.textContent = `Stock · ${state.stock.length}`;
    stockPile.append(stockCard, stockLabel);
    const books = document.createElement('div');
    books.className = 'family-books';
    books.append(
      renderBooks('Your books', state.books.player),
      renderBooks(`${GO_FISH_BOT}’s books`, state.books.bot),
    );
    row.append(stockPile, books);
    center.append(prompt, row);
    return center;
  }

  function render(options = {}) {
    if (disposed) return;
    const wanted = wantedFocus(root, options);
    if (state.phase !== 'player') hint = null;
    const fragment = document.createDocumentFragment();
    const botMeta = `${plural(state.botHand.length, 'card')} · ${plural(state.books.bot.length, 'book')}`;
    const playerMeta = `${plural(state.playerHand.length, 'card')} · ${plural(state.books.player.length, 'book')}`;
    fragment.append(
      renderSide(GO_FISH_BOT, 'Computer', botMeta, renderHand('bot')),
      renderCenter(),
      renderSide('You', '', playerMeta, renderHand('player')),
    );
    root.replaceChildren(fragment);
    finishRender(root, wanted);
  }

  function onClick(event) {
    const target = event.target.closest('[data-action]');
    if (!target || !root.contains(target) || target.disabled) return;
    const action = target.dataset.action;
    if (action === 'ask') playerAsk(Number(target.dataset.rank));
    else if (action === 'new-game') newGame();
  }

  root.addEventListener('click', onClick);
  api.on?.('undo', undo);
  api.on?.('hint', showHint);
  api.on?.('new', newGame);

  let saved = null;
  try {
    saved = api.load?.();
    if (typeof saved === 'string') saved = JSON.parse(saved);
  } catch {
    saved = null;
  }
  if (isValidGoFish(saved)) {
    state = clone(saved);
    if (state.phase === 'bot') {
      render({ focusKey: 'root' });
      announce(`${GO_FISH_BOT} is taking her turn.`);
      scheduleBot(650);
    } else if (state.phase === 'roundOver') {
      render({ focusKey: 'result-action' });
      if (state.result.winner === 'player') api.win?.(state.result.headline);
      else announce(`${state.result.headline} ${state.result.lines.join(' ')}`);
    } else {
      refillIfEmpty('player');
      const first = state.playerHand[0]?.rank;
      render({ focusKey: first ? `gf-rank-${first}` : 'root' });
      announce(`Welcome back. Tap a card in your hand to ask ${GO_FISH_BOT} for that rank.`);
    }
  } else {
    newGame();
  }

  return function cleanup() {
    disposed = true;
    clearTimer();
    root.removeEventListener('click', onClick);
    if (root.parentNode) root.remove();
  };
}

/* ------------------------------------------------------------------ *
 * Old Maid
 * ------------------------------------------------------------------ */

function discardPairsFrom(hand) {
  const groups = new Map();
  for (const card of hand) {
    if (!groups.has(card.rank)) groups.set(card.rank, []);
    groups.get(card.rank).push(card);
  }
  const kept = [];
  let pairs = 0;
  for (const group of groups.values()) {
    pairs += Math.floor(group.length / 2);
    if (group.length % 2 === 1) kept.push(group[0]);
  }
  return { hand: sortCards(kept), pairs };
}

function oldMaidHandNoPairs(hand) {
  return new Set(hand.map(card => card.rank)).size === hand.length;
}

function isValidOldMaid(state) {
  if (!state || typeof state !== 'object' || state.v !== 1 || state.game !== 'old-maid') return false;
  if (!['player', 'bot', 'roundOver'].includes(state.phase)) return false;
  if (!isCardArray(state.playerHand) || !isCardArray(state.botHand)) return false;
  if (!state.pairs || typeof state.pairs !== 'object') return false;
  if (!Number.isInteger(state.pairs.player) || state.pairs.player < 0) return false;
  if (!Number.isInteger(state.pairs.bot) || state.pairs.bot < 0) return false;
  const all = [...state.playerHand, ...state.botHand];
  if (!cardsUnique(all)) return false;
  if (!oldMaidHandNoPairs(state.playerHand) || !oldMaidHandNoPairs(state.botHand)) return false;
  if (all.length + 2 * (state.pairs.player + state.pairs.bot) !== 51) return false;
  if (state.phase === 'roundOver') {
    if (!isResult(state.result, ['player', 'bot'])) return false;
    if (state.result.winner === 'player') {
      if (state.playerHand.length !== 0 || state.botHand.length !== 1) return false;
    } else if (state.botHand.length !== 0 || state.playerHand.length !== 1) {
      return false;
    }
  } else if (state.result !== null) {
    return false;
  }
  return true;
}

export function mountOldMaid(host, api = {}) {
  if (!host) throw new Error('mountOldMaid requires a host element');
  const root = document.createElement('div');
  root.className = 'family om';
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
    try { api.save?.(clone(state)); } catch (error) { console.warn('Old Maid save failed', error); }
  }

  function clearTimer() {
    if (timer !== null) {
      clearTimeout(timer);
      timer = null;
    }
  }

  function pushHistory() {
    history.push(clone(state));
    if (history.length > HISTORY_LIMIT) history.shift();
  }

  function newGame() {
    clearTimer();
    history = [];
    hint = null;
    const cards = deck(1).filter(card => !(card.rank === 12 && card.suit === 'S'));
    const playerHand = sortCards(cards.splice(0, 26));
    const botHand = sortCards(cards);
    const player = discardPairsFrom(playerHand);
    const bot = discardPairsFrom(botHand);
    state = {
      v: 1,
      game: 'old-maid',
      phase: 'player',
      playerHand: player.hand,
      botHand: bot.hand,
      pairs: { player: player.pairs, bot: bot.pairs },
      result: null,
    };
    api.begin?.();
    save();
    const firstReady = state.botHand.length ? 'om-pick-0' : 'root';
    render({ focusKey: firstReady });
    announce(`New game of Old Maid. You hold ${plural(state.playerHand.length, 'card')}. Pick a card from ${OLD_MAID_BOT}’s hand.`);
  }

  function scheduleBot(delay = 650) {
    clearTimer();
    if (disposed || state.phase !== 'bot') return;
    timer = setTimeout(botStep, delay);
  }

  function finishIfOver() {
    let winner = null;
    if (state.playerHand.length === 0) winner = 'player';
    else if (state.botHand.length === 0) winner = 'bot';
    if (!winner) return false;
    state.phase = 'roundOver';
    state.result = {
      winner,
      headline: winner === 'player'
        ? `You win! ${OLD_MAID_BOT} is left holding the Old Maid.`
        : `${OLD_MAID_BOT} wins. You’re left holding the Old Maid.`,
      lines: [
        `Pairs discarded: you ${state.pairs.player} · ${OLD_MAID_BOT} ${state.pairs.bot}.`,
        winner === 'player' ? 'You emptied your hand first.' : `${OLD_MAID_BOT} emptied her hand first.`,
        'Start a new game to play again.',
      ],
    };
    clearTimer();
    hint = null;
    save();
    render({ focusKey: 'result-action' });
    if (winner === 'player') {
      feedback('win');
      api.win?.(state.result.headline);
    } else {
      feedback('invalid');
      announce(`${state.result.headline} ${state.result.lines.join(' ')}`);
    }
    return true;
  }

  function pickFromBot(index) {
    if (state.phase !== 'player') {
      feedback('invalid');
      announce(`Wait for ${OLD_MAID_BOT} to finish her turn.`);
      return;
    }
    if (!Number.isInteger(index) || index < 0 || index >= state.botHand.length) return;
    pushHistory();
    clearTimer();
    hint = null;
    const card = state.botHand[index];
    state.botHand = state.botHand.filter((_, position) => position !== index);
    state.playerHand = sortCards([...state.playerHand, card]);
    const discarded = discardPairsFrom(state.playerHand);
    state.playerHand = discarded.hand;
    state.pairs.player += discarded.pairs;
    const parts = [`You drew ${cardText(card)} from ${OLD_MAID_BOT}’s hand.`];
    if (discarded.pairs) parts.push(`You discarded ${plural(discarded.pairs, 'pair')}.`);
    feedback(discarded.pairs ? 'move' : 'draw');
    if (finishIfOver()) return;
    state.phase = 'bot';
    save();
    render({ focusKey: 'root' });
    announce(`${parts.join(' ')} ${OLD_MAID_BOT} is thinking.`);
    scheduleBot();
  }

  function botStep() {
    timer = null;
    if (disposed || state.phase !== 'bot') return;
    if (!state.playerHand.length) {
      finishIfOver();
      return;
    }
    const index = Math.floor(Math.random() * state.playerHand.length);
    const card = state.playerHand[index];
    state.playerHand = state.playerHand.filter((_, position) => position !== index);
    state.botHand = sortCards([...state.botHand, card]);
    const discarded = discardPairsFrom(state.botHand);
    state.botHand = discarded.hand;
    state.pairs.bot += discarded.pairs;
    const parts = [`${OLD_MAID_BOT} drew ${cardText(card)} from your hand.`];
    if (discarded.pairs) parts.push(`She discarded ${plural(discarded.pairs, 'pair')}.`);
    feedback(discarded.pairs ? 'move' : 'draw');
    if (finishIfOver()) return;
    state.phase = 'player';
    save();
    const focus = state.botHand.length ? 'om-pick-0' : 'root';
    render({ focusKey: focus });
    announce(`${parts.join(' ')} Your turn: pick a card from ${OLD_MAID_BOT}’s hand.`);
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
    if (state.phase === 'roundOver') {
      render({ focusKey: 'result-action' });
      announce('Undone.');
    } else if (state.phase === 'bot') {
      render({ focusKey: 'root' });
      announce('Undone.');
      scheduleBot();
    } else {
      const focus = state.botHand.length ? 'om-pick-0' : 'root';
      render({ focusKey: focus });
      announce(`Undone. Pick a card from ${OLD_MAID_BOT}’s hand.`);
    }
  }

  function showHint() {
    if (state.phase === 'roundOver') {
      announce('The game is over. Start a new game or use Undo.');
      return;
    }
    if (state.phase !== 'player') {
      announce(`Wait for ${OLD_MAID_BOT} to finish her turn.`);
      return;
    }
    hint = { type: 'pick' };
    render();
    announce(`Hint: pick any face-down card from ${OLD_MAID_BOT}’s hand. The Old Maid is hidden somewhere in the deck.`);
  }

  function renderBotHand() {
    const hand = document.createElement('div');
    hand.className = 'family-hand family-bot-hand';
    hand.setAttribute('role', 'group');
    hand.setAttribute('aria-label', `${OLD_MAID_BOT}’s hand`);
    if (hint && hint.type === 'pick' && state.phase === 'player') hand.classList.add('is-hint');
    state.botHand.forEach((card, index) => {
      if (state.phase === 'player') {
        const button = cardButton(card, { faceDown: true, label: `Pick card ${index + 1} of ${state.botHand.length} from ${OLD_MAID_BOT}’s hand` });
        button.dataset.action = 'pick';
        button.dataset.index = String(index);
        button.dataset.focus = `om-pick-${index}`;
        button.classList.add('family-pick-card');
        hand.append(button);
      } else {
        hand.append(staticCard(card, { faceDown: true, label: `Face-down card in ${OLD_MAID_BOT}’s hand` }));
      }
    });
    if (!state.botHand.length) {
      const empty = document.createElement('span');
      empty.className = 'family-empty';
      empty.textContent = 'No cards';
      hand.append(empty);
    }
    return hand;
  }

  function renderPlayerHand() {
    const hand = document.createElement('div');
    hand.className = 'family-hand family-player-hand';
    hand.setAttribute('role', 'group');
    hand.setAttribute('aria-label', 'Your hand');
    for (const card of state.playerHand) hand.append(staticCard(card));
    if (!state.playerHand.length) {
      const empty = document.createElement('span');
      empty.className = 'family-empty';
      empty.textContent = 'No cards';
      hand.append(empty);
    }
    return hand;
  }

  function renderCenter() {
    const center = document.createElement('div');
    center.className = 'family-center';
    if (state.phase === 'roundOver') {
      center.append(renderResultPanel(state.result));
      return center;
    }
    const prompt = document.createElement('p');
    prompt.className = 'family-prompt';
    if (state.phase === 'player') {
      prompt.textContent = state.botHand.length === 1
        ? `${OLD_MAID_BOT} has one card left. Tap it to draw.`
        : `Pick a card from ${OLD_MAID_BOT}’s hand. Try to avoid the Old Maid.`;
    } else {
      prompt.textContent = `${OLD_MAID_BOT} is thinking…`;
    }
    const note = document.createElement('p');
    note.className = 'family-note';
    note.textContent = `You have ${plural(state.playerHand.length, 'card')} · ${OLD_MAID_BOT} has ${plural(state.botHand.length, 'card')}`;
    center.append(prompt, note);
    return center;
  }

  function render(options = {}) {
    if (disposed) return;
    const wanted = wantedFocus(root, options);
    if (state.phase !== 'player') hint = null;
    const fragment = document.createDocumentFragment();
    const botMeta = `${plural(state.botHand.length, 'card')} · ${plural(state.pairs.bot, 'pair')}`;
    const playerMeta = `${plural(state.playerHand.length, 'card')} · ${plural(state.pairs.player, 'pair')}`;
    fragment.append(
      renderSide(OLD_MAID_BOT, 'Computer', botMeta, renderBotHand()),
      renderCenter(),
      renderSide('You', '', playerMeta, renderPlayerHand()),
    );
    root.replaceChildren(fragment);
    finishRender(root, wanted);
  }

  function onClick(event) {
    const target = event.target.closest('[data-action]');
    if (!target || !root.contains(target) || target.disabled) return;
    const action = target.dataset.action;
    if (action === 'pick') pickFromBot(Number(target.dataset.index));
    else if (action === 'new-game') newGame();
  }

  root.addEventListener('click', onClick);
  api.on?.('undo', undo);
  api.on?.('hint', showHint);
  api.on?.('new', newGame);

  let saved = null;
  try {
    saved = api.load?.();
    if (typeof saved === 'string') saved = JSON.parse(saved);
  } catch {
    saved = null;
  }
  if (isValidOldMaid(saved)) {
    state = clone(saved);
    if (state.phase === 'bot') {
      render({ focusKey: 'root' });
      announce(`${OLD_MAID_BOT} is taking her turn.`);
      scheduleBot(650);
    } else if (state.phase === 'roundOver') {
      render({ focusKey: 'result-action' });
      if (state.result.winner === 'player') api.win?.(state.result.headline);
      else announce(`${state.result.headline} ${state.result.lines.join(' ')}`);
    } else {
      const focus = state.botHand.length ? 'om-pick-0' : 'root';
      render({ focusKey: focus });
      announce(`Welcome back. Pick a card from ${OLD_MAID_BOT}’s hand.`);
    }
  } else {
    newGame();
  }

  return function cleanup() {
    disposed = true;
    clearTimer();
    root.removeEventListener('click', onClick);
    if (root.parentNode) root.remove();
  };
}

/* ------------------------------------------------------------------ *
 * War
 * ------------------------------------------------------------------ */

const warValue = card => (card.rank === 1 ? 14 : card.rank);
const warCardTotals = state => state.playerDeck.length + state.botDeck.length;

function isValidWar(state) {
  if (!state || typeof state !== 'object' || state.v !== 1 || state.game !== 'war') return false;
  if (!['ready', 'roundOver'].includes(state.phase)) return false;
  if (!isCardArray(state.playerDeck) || !isCardArray(state.botDeck)) return false;
  if (!cardsUnique([...state.playerDeck, ...state.botDeck])) return false;
  if (warCardTotals(state) !== 52) return false;
  if (state.battle !== null) {
    const battle = state.battle;
    if (!battle || typeof battle !== 'object') return false;
    if (!isCardArray(battle.playerCards) || !isCardArray(battle.botCards)) return false;
    if (!battle.playerCards.length || !battle.botCards.length) return false;
    if (typeof battle.war !== 'boolean') return false;
    if (!['player', 'bot'].includes(battle.winner)) return false;
  }
  if (state.phase === 'roundOver') {
    if (!isResult(state.result, ['player', 'bot'])) return false;
    if (state.result.winner === 'player' && state.botDeck.length !== 0) return false;
    if (state.result.winner === 'bot' && state.playerDeck.length !== 0) return false;
  } else if (state.result !== null) {
    return false;
  }
  return true;
}

export function mountWar(host, api = {}) {
  if (!host) throw new Error('mountWar requires a host element');
  const root = document.createElement('div');
  root.className = 'family war';
  root.tabIndex = -1;
  host.replaceChildren(root);

  let state = null;
  let history = [];
  let hint = null;
  let disposed = false;

  const announce = message => {
    if (disposed) return;
    api.announce?.(message);
  };

  function save() {
    try { api.save?.(clone(state)); } catch (error) { console.warn('War save failed', error); }
  }

  function pushHistory() {
    history.push(clone(state));
    if (history.length > HISTORY_LIMIT) history.shift();
  }

  function newGame() {
    history = [];
    hint = null;
    const cards = deck(1);
    state = {
      v: 1,
      game: 'war',
      phase: 'ready',
      playerDeck: cards.slice(0, 26),
      botDeck: cards.slice(26),
      battle: null,
      result: null,
    };
    api.begin?.();
    save();
    render({ focusKey: 'flip' });
    announce(`New game of War. You have ${state.playerDeck.length} cards and ${WAR_BOT} has ${state.botDeck.length}. Flip the top cards.`);
  }

  function finishWar(winner, message) {
    hint = null;
    state.phase = 'roundOver';
    state.result = {
      winner,
      headline: winner === 'player' ? 'You win the war!' : `${WAR_BOT} wins the war.`,
      lines: [
        message,
        `Final piles: you ${plural(state.playerDeck.length, 'card')} · ${WAR_BOT} ${plural(state.botDeck.length, 'card')}.`,
        'Start a new game to play again.',
      ],
    };
    save();
    render({ focusKey: 'result-action' });
    if (winner === 'player') {
      feedback('win');
      api.win?.(state.result.headline);
    } else {
      feedback('invalid');
      announce(`${state.result.headline} ${state.result.lines.join(' ')}`);
    }
  }

  function playBattle() {
    if (state.phase !== 'ready') {
      feedback('invalid');
      return;
    }
    pushHistory();
    hint = null;
    const playerCards = [];
    const botCards = [];
    const draw = who => {
      const pile = who === 'player' ? state.playerDeck : state.botDeck;
      if (!pile.length) return null;
      const card = pile.pop();
      (who === 'player' ? playerCards : botCards).push(card);
      return card;
    };
    let playerCard = draw('player');
    let botCard = draw('bot');
    let war = false;
    let forcedWinner = null;
    let resolution = 'rank';
    while (playerCard && botCard && warValue(playerCard) === warValue(botCard)) {
      war = true;
      if (!state.playerDeck.length && !state.botDeck.length) {
        forcedWinner = suitOrder(playerCard) <= suitOrder(botCard) ? 'player' : 'bot';
        resolution = 'bothOut';
        break;
      }
      if (!state.playerDeck.length) {
        forcedWinner = 'bot';
        resolution = 'playerOut';
        break;
      }
      if (!state.botDeck.length) {
        forcedWinner = 'player';
        resolution = 'botOut';
        break;
      }
      playerCard = draw('player');
      botCard = draw('bot');
    }
    const winner = forcedWinner ?? (warValue(playerCard) > warValue(botCard) ? 'player' : 'bot');
    const pot = shuffle([...playerCards, ...botCards]);
    if (winner === 'player') state.playerDeck.unshift(...pot);
    else state.botDeck.unshift(...pot);
    state.battle = { playerCards, botCards, war, winner };

    let message;
    if (resolution === 'playerOut') {
      message = `War! You ran out of cards during the war, so ${WAR_BOT} takes ${plural(pot.length, 'card')}.`;
    } else if (resolution === 'botOut') {
      message = `War! ${WAR_BOT} ran out of cards during the war, so you take ${plural(pot.length, 'card')}.`;
    } else if (resolution === 'bothOut') {
      message = `War! Both of you ran out on the tie; the higher suit gives you the pot of ${plural(pot.length, 'card')}.`;
      if (winner !== 'player') message = `War! Both of you ran out on the tie; the higher suit gives ${WAR_BOT} the pot of ${plural(pot.length, 'card')}.`;
    } else {
      const prefix = war ? 'War! ' : '';
      if (winner === 'player') {
        message = `${prefix}Your ${cardText(playerCard)} beat ${WAR_BOT}’s ${cardText(botCard)}. You took ${plural(pot.length, 'card')}.`;
      } else {
        message = `${prefix}${WAR_BOT}’s ${cardText(botCard)} beat your ${cardText(playerCard)}. ${WAR_BOT} took ${plural(pot.length, 'card')}.`;
      }
    }

    if (state.playerDeck.length === 0) finishWar('bot', message);
    else if (state.botDeck.length === 0) finishWar('player', message);
    else {
      state.phase = 'ready';
      feedback(winner === 'player' ? 'move' : 'draw');
      save();
      render({ focusKey: 'flip' });
      announce(message);
    }
  }

  function undo() {
    if (!history.length) {
      announce('Nothing to undo.');
      return;
    }
    hint = null;
    state = history.pop();
    save();
    if (state.phase === 'roundOver') {
      render({ focusKey: 'result-action' });
      announce('Undone.');
    } else {
      render({ focusKey: 'flip' });
      announce('Undone. Flip the top cards to play the next battle.');
    }
  }

  function showHint() {
    if (state.phase === 'roundOver') {
      announce('The war is over. Start a new game or use Undo.');
      return;
    }
    hint = { action: 'flip' };
    render();
    announce('Hint: flip the top cards. War is all luck, so there is no better choice.');
  }

  function deckHand(who) {
    const deckCards = who === 'player' ? state.playerDeck : state.botDeck;
    const name = who === 'player' ? 'You' : WAR_BOT;
    const hand = document.createElement('div');
    hand.className = 'family-hand war-deck-hand';
    hand.setAttribute('role', 'group');
    hand.setAttribute('aria-label', `${name === 'You' ? 'Your' : `${WAR_BOT}’s`} deck`);
    if (deckCards.length) {
      const top = deckCards[deckCards.length - 1];
      const card = staticCard(top, {
        faceDown: true,
        label: `${name === 'You' ? 'Your' : `${WAR_BOT}’s`} deck, ${plural(deckCards.length, 'card')} remaining, face down`,
      });
      card.classList.add('war-deck-card');
      hand.append(card);
    } else {
      const empty = document.createElement('span');
      empty.className = 'family-empty';
      empty.textContent = 'Empty pile';
      hand.append(empty);
    }
    return hand;
  }

  function renderBattle() {
    const battle = state.battle;
    const wrap = document.createElement('div');
    wrap.className = 'war-battle';
    const title = document.createElement('p');
    title.className = 'war-battle-title';
    title.textContent = battle.war
      ? `War! ${battle.winner === 'player' ? 'You' : WAR_BOT} won the battle.`
      : `${battle.winner === 'player' ? 'You' : WAR_BOT} won the last battle.`;
    wrap.append(title);
    for (const who of ['player', 'bot']) {
      const row = document.createElement('div');
      row.className = 'war-battle-row';
      const label = document.createElement('span');
      label.className = 'war-battle-label';
      label.textContent = who === 'player' ? 'You played' : `${WAR_BOT} played`;
      const cards = document.createElement('div');
      cards.className = 'war-battle-hand';
      cards.setAttribute('role', 'group');
      cards.setAttribute('aria-label', who === 'player' ? 'Your battle cards' : `${WAR_BOT}’s battle cards`);
      const played = who === 'player' ? battle.playerCards : battle.botCards;
      for (const card of played) cards.append(staticCard(card));
      row.append(label, cards);
      wrap.append(row);
    }
    return wrap;
  }

  function renderCenter() {
    const center = document.createElement('div');
    center.className = 'family-center';
    if (state.battle) center.append(renderBattle());
    if (state.phase === 'roundOver') {
      center.append(renderResultPanel(state.result));
      return center;
    }
    const prompt = document.createElement('p');
    prompt.className = 'family-prompt';
    prompt.textContent = state.battle
      ? 'Flip again when you are ready for the next battle.'
      : 'Flip the top card of each pile to start a battle.';
    const flip = makeButton('Flip cards', `family-btn is-primary${hint && hint.action === 'flip' ? ' is-hint' : ''}`, 'flip', 'flip');
    center.append(prompt, flip);
    return center;
  }

  function render(options = {}) {
    if (disposed) return;
    const wanted = wantedFocus(root, options);
    if (state.phase !== 'ready') hint = null;
    const fragment = document.createDocumentFragment();
    const botMeta = `${plural(state.botDeck.length, 'card')}`;
    const playerMeta = `${plural(state.playerDeck.length, 'card')}`;
    fragment.append(
      renderSide(WAR_BOT, 'Computer', botMeta, deckHand('bot')),
      renderCenter(),
      renderSide('You', '', playerMeta, deckHand('player')),
    );
    root.replaceChildren(fragment);
    finishRender(root, wanted);
  }

  function onClick(event) {
    const target = event.target.closest('[data-action]');
    if (!target || !root.contains(target) || target.disabled) return;
    const action = target.dataset.action;
    if (action === 'flip') playBattle();
    else if (action === 'new-game') newGame();
  }

  root.addEventListener('click', onClick);
  api.on?.('undo', undo);
  api.on?.('hint', showHint);
  api.on?.('new', newGame);

  let saved = null;
  try {
    saved = api.load?.();
    if (typeof saved === 'string') saved = JSON.parse(saved);
  } catch {
    saved = null;
  }
  if (isValidWar(saved)) {
    state = clone(saved);
    if (state.phase === 'roundOver') {
      render({ focusKey: 'result-action' });
      if (state.result.winner === 'player') api.win?.(state.result.headline);
      else announce(`${state.result.headline} ${state.result.lines.join(' ')}`);
    } else {
      render({ focusKey: 'flip' });
      announce(`Welcome back. You have ${plural(state.playerDeck.length, 'card')} and ${WAR_BOT} has ${plural(state.botDeck.length, 'card')}. Flip the top cards.`);
    }
  } else {
    newGame();
  }

  return function cleanup() {
    disposed = true;
    root.removeEventListener('click', onClick);
    if (root.parentNode) root.remove();
  };
}
