import { deck, shuffle, cardButton } from './cards.js';
import { feedback, installDrag } from './feedback.js?v=6';

const SUIT_KEYS = ['S', 'H', 'D', 'C'];
const SUIT_ORDER = ['C', 'D', 'S', 'H'];
const SUIT_SYMBOL = { S: '♠', H: '♥', D: '♦', C: '♣' };
const SUIT_NAME = { S: 'spades', H: 'hearts', D: 'diamonds', C: 'clubs' };
const SUIT_NAME_CAP = { S: 'Spades', H: 'Hearts', D: 'Diamonds', C: 'Clubs' };
const RANK_LABEL = { 1: 'A', 11: 'J', 12: 'Q', 13: 'K' };
const rankLabel = rank => RANK_LABEL[rank] ?? String(rank);
const cardText = card => `${rankLabel(card.rank)}${SUIT_SYMBOL[card.suit]}`;
const cardName = card => {
  const rank = { 1: 'Ace', 11: 'Jack', 12: 'Queen', 13: 'King' }[card.rank] ?? card.rank;
  return `${rank} of ${SUIT_NAME[card.suit]}`;
};
const clone = value => JSON.parse(JSON.stringify(value));
const plural = (count, one, many = `${one}s`) => `${count} ${count === 1 ? one : many}`;
const isRedSuit = suit => suit === 'H' || suit === 'D';

const isCard = card => Boolean(
  card &&
  typeof card === 'object' &&
  typeof card.id === 'string' &&
  Number.isInteger(card.rank) && card.rank >= 1 && card.rank <= 13 &&
  SUIT_KEYS.includes(card.suit)
);
const isCardArray = cards => Array.isArray(cards) && cards.every(isCard);

export const crazyEightsRules = [
  'You and one bot each get 7 cards. The rest of the deck is the draw pile. Empty your hand first to win.',
  'On your turn, play a card that matches the top discard by suit or rank.',
  'Eights are wild: play an 8 on any card, then name the suit the next player must match.',
  'If you cannot play, or choose not to, tap Draw a card. You may draw once per turn. After drawing, play a matching card or tap Pass.',
  'You may play a matching card before drawing, or draw first. Passing is only allowed after a draw, or when the draw pile is empty.',
  'When the draw pile runs out, the discard pile (except its top card) is shuffled back into the draw pile. If there is still nothing to draw, pass.',
  'Undo returns to the start of your current turn, or to an earlier turn if you have not acted yet. Hint highlights a legal move.',
];

export const heartsRules = [
  'Four players: you and three bots. Everyone gets 13 cards. Each heart is 1 point and the queen of spades is 13 points. The lowest total score wins.',
  'Before each hand, pass 3 cards: hand 1 pass left (to West), hand 2 pass right (to East), hand 3 pass across (to North), hand 4 no passing. The pattern repeats.',
  'The player holding the 2♣ leads the first trick. Follow the suit led if you can; otherwise discard any card, but on the first trick you cannot play a heart or the queen of spades unless you have no other legal card.',
  'Hearts cannot be led until a heart has been discarded or played ("hearts broken"). If you only hold hearts, you may lead one.',
  'The highest card of the suit led wins the trick. Aces are high. The winner takes all points in the trick and leads the next one.',
  'Shooting the moon: if one player takes all 13 hearts and the queen of spades (all 26 points), that player scores 0 and every other player scores 26.',
  'The game ends when any player reaches 100 points after a hand is scored. The lowest total wins; tied low scores share the win.',
  'Undo steps back through your decisions, including partial turns. Hint suggests a legal play or three cards to pass.',
];

// ---------------------------------------------------------------------------
// Shared DOM helpers
// ---------------------------------------------------------------------------

function appendChildren(node, children) {
  for (const child of children) {
    if (child === null || child === undefined || child === false) continue;
    if (Array.isArray(child)) appendChildren(node, child);
    else if (typeof Node !== 'undefined' && child instanceof Node) node.append(child);
    else node.append(document.createTextNode(String(child)));
  }
}

function el(tag, props = {}, ...children) {
  const node = document.createElement(tag);
  for (const [key, value] of Object.entries(props)) {
    if (value === null || value === undefined || value === false) continue;
    if (key === 'class') node.className = value;
    else if (key === 'text') node.textContent = value;
    else if (key === 'dataset') Object.assign(node.dataset, value);
    else if (key === 'on') {
      for (const [event, handler] of Object.entries(value)) node.addEventListener(event, handler);
    } else if (value === true) node.setAttribute(key, '');
    else node.setAttribute(key, String(value));
  }
  appendChildren(node, children);
  return node;
}

function staticCard(card, options, ...classes) {
  const button = cardButton(card, options);
  button.disabled = true;
  button.tabIndex = -1;
  button.classList.add('is-static', ...classes);
  return button;
}

function backCard(label, ...classes) {
  return staticCard({ id: `back-${label}`, rank: 1, suit: 'S' }, { faceDown: true, label }, 'card-back-static', ...classes);
}

function actionButton(label, className, onClick, { focusKey, disabled = false, hint = false, title = null } = {}) {
  const button = el('button', { type: 'button', class: className, text: label });
  if (focusKey) button.dataset.focusKey = focusKey;
  if (title) button.title = title;
  button.disabled = Boolean(disabled);
  if (hint) button.classList.add('is-hint');
  button.addEventListener('click', onClick);
  return button;
}

function readLoaded(api) {
  try {
    let loaded = typeof api?.load === 'function' ? api.load() : null;
    if (typeof loaded === 'string') loaded = JSON.parse(loaded);
    return loaded && typeof loaded === 'object' ? loaded : null;
  } catch {
    return null;
  }
}

function createApiBridge(api) {
  return {
    announce(message) {
      if (message && typeof api?.announce === 'function') api.announce(message);
    },
    win(message) {
      if (typeof api?.win === 'function') api.win(message);
      else if (message && typeof api?.announce === 'function') api.announce(message);
    },
    save(snapshot) {
      if (typeof api?.save === 'function') {
        try { api.save(snapshot); } catch { /* The shell reports storage errors. */ }
      }
    },
    listen(action, handler, unsubs) {
      if (typeof api?.on !== 'function') return;
      const off = api.on(action, handler);
      if (typeof off === 'function') unsubs.push(off);
    },
  };
}

function makeRenderer(root, build) {
  let lastFocusKey = null;
  return function render() {
    if (!root || !root.parentNode) return;
    const active = document.activeElement;
    if (active && root.contains(active)) lastFocusKey = active.dataset?.focusKey ?? null;
    else lastFocusKey = null;
    root.replaceChildren();
    appendChildren(root, build());
    if (lastFocusKey) {
      const candidates = [...root.querySelectorAll('[data-focus-key]')].filter(node => !node.disabled);
      const match = candidates.find(node => node.dataset.focusKey === lastFocusKey)
        || candidates.find(node => node.classList.contains('is-playable'))
        || candidates.find(node => !node.classList.contains('playing-card'))
        || candidates[0];
      if (match) match.focus({ preventScroll: true });
      lastFocusKey = null;
    }
  };
}

// ---------------------------------------------------------------------------
// Crazy Eights
// ---------------------------------------------------------------------------

function crazyCanPlay(card, top, wildSuit) {
  if (card.rank === 8) return true;
  if (wildSuit) return card.suit === wildSuit;
  return card.suit === top.suit || card.rank === top.rank;
}

function crazyIsValidSnapshot(snapshot) {
  if (!snapshot || snapshot.game !== 'crazy-eights' || snapshot.version !== 1) return false;
  if (!['playing', 'gameOver'].includes(snapshot.phase)) return false;
  if (!isCardArray(snapshot.hand) || !isCardArray(snapshot.botHand) || !isCardArray(snapshot.stock) || !isCardArray(snapshot.discard)) return false;
  if (snapshot.discard.length === 0) return false;
  if (snapshot.wildSuit !== null && snapshot.wildSuit !== undefined && !SUIT_KEYS.includes(snapshot.wildSuit)) return false;
  if (snapshot.phase === 'playing' && !['human', 'bot'].includes(snapshot.turn)) return false;
  if (!['human', 'bot', null, undefined, 'none'].includes(snapshot.winner)) return false;
  return true;
}

function crazyIsValidCore(core) {
  return Boolean(
    core && ['playing', 'gameOver'].includes(core.phase) &&
    isCardArray(core.hand) && isCardArray(core.botHand) && isCardArray(core.stock) && isCardArray(core.discard) &&
    core.discard.length > 0
  );
}

export function mountCrazyEights(host, api = {}) {
  if (!host) throw new Error('mountCrazyEights requires a host element');
  const bridge = createApiBridge(api);
  const unsubs = [];
  let destroyed = false;
  let state = null;
  let terminalNotified = false;
  let root = null;
  let render = null;

  function addLog(message) {
    state.log.push(message);
    if (state.log.length > 24) state.log.shift();
  }

  function coreSnapshot() {
    const { undoStack, ...core } = state;
    return clone(core);
  }

  function pushTurnStart() {
    state.hasActedThisTurn = false;
    state.hint = false;
    state.undoStack.push(coreSnapshot());
    if (state.undoStack.length > 20) state.undoStack.shift();
  }

  function createFreshState() {
    const pool = deck(1);
    const hand = pool.splice(0, 7);
    const botHand = pool.splice(0, 7);
    let top = pool.pop();
    while (top && top.rank === 8) {
      pool.unshift(top);
      top = pool.pop();
    }
    const fresh = {
      version: 1,
      game: 'crazy-eights',
      phase: 'playing',
      hand,
      botHand,
      stock: pool,
      discard: [top],
      wildSuit: null,
      turn: 'human',
      drewThisTurn: false,
      drawnCardId: null,
      pendingWild: null,
      winner: null,
      message: 'Your turn. Play a matching card, or tap Draw a card.',
      hint: false,
      log: [],
      hasActedThisTurn: false,
      undoStack: [],
    };
    return fresh;
  }

  function save() {
    bridge.save({ ...clone(state) });
  }

  function settle() {
    save();
    render();
    const terminal = state.phase === 'gameOver';
    if (terminal && !terminalNotified) {
      terminalNotified = true;
      bridge.win(state.message);
    } else {
      bridge.announce(state.message);
    }
  }

  function ensureStock() {
    if (state.stock.length === 0 && state.discard.length > 1) {
      const top = state.discard[state.discard.length - 1];
      state.stock = shuffle(state.discard.slice(0, -1));
      state.discard = [top];
      addLog('The discard pile was shuffled into a new draw pile.');
      return true;
    }
    return false;
  }

  function takeFromStock() {
    ensureStock();
    return state.stock.pop() ?? null;
  }

  function finishGame(winner) {
    state.phase = 'gameOver';
    state.winner = winner;
    state.turn = 'none';
    state.pendingWild = null;
    state.drewThisTurn = false;
    state.drawnCardId = null;
    state.hint = false;
    if (winner === 'human') {
      state.message = 'You win! You played your last card first. Tap New game to play again.';
    } else {
      state.message = 'Bot wins! It played its last card first. Tap New game to play again.';
    }
    addLog(winner === 'human' ? 'You emptied your hand and won.' : 'Bot emptied its hand and won.');
  }

  function chooseBotCard(legal) {
    const nonEights = legal.filter(card => card.rank !== 8);
    if (nonEights.length === 0) return legal[0];
    const top = state.discard[state.discard.length - 1];
    const effectiveSuit = state.wildSuit ?? top.suit;
    const counts = {};
    for (const card of state.botHand) {
      if (card.rank !== 8) counts[card.suit] = (counts[card.suit] ?? 0) + 1;
    }
    return nonEights.slice().sort((a, b) => {
      const aSuit = a.suit === effectiveSuit ? 0 : 1;
      const bSuit = b.suit === effectiveSuit ? 0 : 1;
      if (aSuit !== bSuit) return aSuit - bSuit;
      const countDiff = (counts[a.suit] ?? 0) - (counts[b.suit] ?? 0);
      if (countDiff !== 0) return countDiff;
      return b.rank - a.rank;
    })[0];
  }

  function chooseBotSuit() {
    const counts = { S: 0, H: 0, D: 0, C: 0 };
    for (const card of state.botHand) {
      if (card.rank !== 8) counts[card.suit] += 1;
    }
    let best = 'S';
    for (const suit of ['S', 'H', 'D', 'C']) {
      if (counts[suit] > counts[best]) best = suit;
    }
    return best;
  }

  function botPlayCard(card, drewFirst) {
    state.botHand = state.botHand.filter(item => item.id !== card.id);
    state.discard.push(card);
    let message;
    if (card.rank === 8) {
      const suit = chooseBotSuit();
      state.wildSuit = suit;
      message = `${drewFirst ? 'Bot drew and played' : 'Bot played'} ${cardText(card)} and named ${SUIT_NAME[suit]}.`;
    } else {
      state.wildSuit = null;
      message = `${drewFirst ? 'Bot drew and played' : 'Bot played'} ${cardText(card)}.`;
    }
    addLog(message);
    if (state.botHand.length === 0) {
      finishGame('bot');
      return state.message;
    }
    return message;
  }

  // Only the bot's own hand plus public table information is consulted here.
  function runBotTurn() {
    const top = state.discard[state.discard.length - 1];
    const legal = state.botHand.filter(card => crazyCanPlay(card, top, state.wildSuit));
    if (legal.length > 0) {
      return botPlayCard(chooseBotCard(legal), false);
    }
    const drew = takeFromStock();
    if (drew) state.botHand.push(drew);
    const currentTop = state.discard[state.discard.length - 1];
    if (drew && crazyCanPlay(drew, currentTop, state.wildSuit)) {
      return botPlayCard(drew, true);
    }
    const message = drew ? 'Bot drew a card and passed.' : 'Bot could not draw and passed.';
    addLog(message);
    return message;
  }

  function startHumanTurnAfterBots(botMessage) {
    state.turn = 'human';
    pushTurnStart();
    state.message = `${botMessage} Your turn.`;
  }

  function humanPlayCard(card, namedSuit) {
    state.hasActedThisTurn = true;
    state.drewThisTurn = false;
    state.drawnCardId = null;
    state.pendingWild = null;
    state.hint = false;
    state.hand = state.hand.filter(item => item.id !== card.id);
    state.discard.push(card);
    if (card.rank === 8) {
      state.wildSuit = namedSuit;
      addLog(`You played ${cardText(card)} and named ${SUIT_NAME[namedSuit]}.`);
    } else {
      state.wildSuit = null;
      addLog(`You played ${cardText(card)}.`);
    }
    if (state.hand.length === 0) {
      finishGame('human');
      return;
    }
    state.turn = 'bot';
    const botMessage = runBotTurn();
    if (state.phase === 'playing') startHumanTurnAfterBots(botMessage);
  }

  function handleCardClick(card) {
    if (state.phase !== 'playing' || state.turn !== 'human' || state.pendingWild) return;
    const top = state.discard[state.discard.length - 1];
    if (!crazyCanPlay(card, top, state.wildSuit)) {
      state.hint = false;
      feedback('invalid');
      if (state.wildSuit) {
        state.message = `${cardText(card)} can't be played. The named suit is ${SUIT_NAME[state.wildSuit]} — match it or play an 8.`;
      } else {
        state.message = `${cardText(card)} can't be played. Match ${SUIT_NAME[top.suit]} or rank ${rankLabel(top.rank)}, or play an 8.`;
      }
      render();
      bridge.announce(state.message);
      return;
    }
    if (card.rank === 8) {
      state.pendingWild = card.id;
      state.hint = false;
      feedback('select');
      state.message = `You chose ${cardText(card)}. Choose the suit the bot must match next.`;
      settle();
      return;
    }
    humanPlayCard(card, null);
    feedback(state.phase === 'gameOver' && state.winner === 'human' ? 'win' : 'move');
    settle();
  }

  function chooseSuit(suit) {
    if (state.phase !== 'playing' || state.turn !== 'human' || !state.pendingWild) return;
    const card = state.hand.find(item => item.id === state.pendingWild);
    if (!card || card.rank !== 8) {
      state.pendingWild = null;
      feedback('invalid');
      state.message = 'That wild card is no longer in your hand. Your turn continues.';
      settle();
      return;
    }
    humanPlayCard(card, suit);
    feedback(state.phase === 'gameOver' && state.winner === 'human' ? 'win' : 'move');
    settle();
  }

  function cancelSuitChoice() {
    if (!state.pendingWild) return;
    state.pendingWild = null;
    state.hint = false;
    feedback('select');
    state.message = state.drewThisTurn ? 'Suit choice cancelled. Play a matching card or tap Pass.' : 'Suit choice cancelled. Choose a card to play.';
    settle();
  }

  function handleDraw() {
    if (state.phase !== 'playing' || state.turn !== 'human' || state.pendingWild || state.drewThisTurn) return;
    const canRecycle = state.stock.length > 0 || state.discard.length > 1;
    if (!canRecycle) {
      feedback('invalid');
      state.message = 'The draw pile is empty. Tap Pass to end your turn.';
      render();
      bridge.announce(state.message);
      return;
    }
    const card = takeFromStock();
    if (!card) {
      feedback('invalid');
      state.message = 'No cards could be drawn. Tap Pass to end your turn.';
      render();
      bridge.announce(state.message);
      return;
    }
    state.hand.push(card);
    state.drewThisTurn = true;
    state.drawnCardId = card.id;
    state.hasActedThisTurn = true;
    state.hint = false;
    feedback('draw');
    addLog(`You drew ${cardText(card)}.`);
    const top = state.discard[state.discard.length - 1];
    const anyPlayable = state.hand.some(item => crazyCanPlay(item, top, state.wildSuit));
    if (crazyCanPlay(card, top, state.wildSuit)) {
      state.message = `You drew ${cardText(card)}. Play it or tap Pass.`;
    } else if (anyPlayable) {
      state.message = `You drew ${cardText(card)} — not a match. You can play another matching card or tap Pass.`;
    } else {
      state.message = `You drew ${cardText(card)} — it doesn't match. Tap Pass to end your turn.`;
    }
    settle();
  }

  function handlePass() {
    if (state.phase !== 'playing' || state.turn !== 'human' || state.pendingWild) return;
    const canRecycle = state.stock.length > 0 || state.discard.length > 1;
    if (!state.drewThisTurn && canRecycle) {
      feedback('invalid');
      state.message = 'Tap Draw a card before passing.';
      render();
      bridge.announce(state.message);
      return;
    }
    state.hasActedThisTurn = true;
    state.drewThisTurn = false;
    state.drawnCardId = null;
    state.pendingWild = null;
    state.hint = false;
    feedback('move');
    addLog('You passed.');
    state.turn = 'bot';
    const botMessage = runBotTurn();
    if (state.phase === 'playing') startHumanTurnAfterBots(botMessage);
    settle();
  }

  function restoreFromSnapshot(snapshot) {
    const stack = state.undoStack;
    state = { ...clone(snapshot), undoStack: stack, hint: false, pendingWild: null };
    if (!state.hand.some(card => card.id === state.drawnCardId)) state.drawnCardId = null;
  }

  function handleUndo() {
    if (state.pendingWild) {
      state.pendingWild = null;
      state.hint = false;
      state.message = 'Suit choice cancelled. Choose a card to play.';
      settle();
      return;
    }
    if (state.hasActedThisTurn && state.undoStack.length > 0) {
      restoreFromSnapshot(state.undoStack[state.undoStack.length - 1]);
      state.message = 'Your move was undone. Your turn continues.';
      terminalNotified = state.phase === 'gameOver';
      settle();
      return;
    }
    if (state.undoStack.length > 1) {
      state.undoStack.pop();
      restoreFromSnapshot(state.undoStack[state.undoStack.length - 1]);
      state.message = 'Your last turn was undone. Play your turn again.';
      terminalNotified = state.phase === 'gameOver';
      settle();
      return;
    }
    state.hint = false;
    state.message = 'Nothing to undo yet.';
    render();
    bridge.announce(state.message);
  }

  function handleHint() {
    if (state.phase === 'gameOver') {
      state.hint = false;
      state.message = 'The game is over. Tap New game in the toolbar to play again.';
      settle();
      return;
    }
    if (state.turn !== 'human') {
      state.hint = false;
      state.message = 'Wait for the bot to finish its turn.';
      settle();
      return;
    }
    state.hint = true;
    if (state.pendingWild) {
      state.message = 'Hint: choose a suit for your 8. Pick the suit you hold most of.';
      settle();
      return;
    }
    const top = state.discard[state.discard.length - 1];
    const playable = state.hand.filter(card => crazyCanPlay(card, top, state.wildSuit));
    if (playable.length > 0) {
      const labels = playable.slice(0, 4).map(card => `${cardText(card)}${card.rank === 8 ? ' (wild)' : ''}`);
      const more = playable.length > 4 ? ` and ${playable.length - 4} more` : '';
      state.message = `Hint: play ${labels.join(', ')}${more}${state.drewThisTurn ? ', or tap Pass to end your turn' : ''}.`;
    } else if (state.drewThisTurn) {
      state.message = 'Hint: no matching card. Tap Pass to end your turn.';
    } else if (state.stock.length > 0 || state.discard.length > 1) {
      state.message = 'Hint: no matching card — tap Draw a card.';
    } else {
      state.message = 'Hint: no matching card and the draw pile is empty — tap Pass.';
    }
    settle();
  }

  function newGame() {
    state = createFreshState();
    pushTurnStart();
    terminalNotified = false;
    state.message = 'New game. Your turn — play a matching card or tap Draw a card.';
    settle();
  }

  // ---------------------------- Rendering ---------------------------------

  function buildTop() {
    const isOver = state.phase === 'gameOver';
    const badge = isOver ? (state.winner === 'human' ? 'You won' : 'Bot won') : (state.turn === 'human' ? 'Your turn' : "Bot's turn");
    const badgeClass = isOver ? (state.winner === 'human' ? 'is-win' : 'is-loss') : (state.turn === 'human' ? 'is-turn' : 'is-wait');
    return el('header', { class: 'bots-top' },
      el('div', { class: 'bots-badges' },
        el('span', { class: `bots-badge ${badgeClass}`, text: badge }),
        el('span', { class: 'bots-badge bots-badge-soft', text: `Draw pile ${plural(state.stock.length, 'card')}` })
      )
    );
  }

  function buildOpponent() {
    const backs = state.botHand.slice(0, 10).map((_, index) => backCard(`Bot card ${index + 1}, face down`, 'cx-back'));
    return el('section', { class: 'cx-opponent', 'aria-label': `Bot opponent with ${plural(state.botHand.length, 'card')}` },
      el('div', { class: 'cx-player-head' },
        el('div', { class: 'cx-player-name' },
          el('span', { class: 'cx-avatar', 'aria-hidden': 'true', text: 'B' }),
          el('strong', { text: 'Bot' })
        ),
        el('span', { class: 'cx-count', text: plural(state.botHand.length, 'card') })
      ),
      el('div', { class: 'cx-bot-cards' }, backs)
    );
  }

  function buildTable() {
    const top = state.discard[state.discard.length - 1];
    const discard = staticCard(top, { label: `Discard pile top: ${cardName(top)}` }, 'cx-discard-card');
    const stock = backCard(`Draw pile, ${plural(state.stock.length, 'card')}`, 'cx-stock-card');
    const wildText = state.wildSuit
      ? `Wild suit: ${SUIT_SYMBOL[state.wildSuit]} ${SUIT_NAME[state.wildSuit]}`
      : 'Match suit or rank · 8s wild';
    return el('section', { class: 'cx-table', 'aria-label': 'Table' },
      el('div', { class: 'cx-pile', dataset: { drop: 'discard' } },
        el('span', { class: 'cx-pile-label', text: 'Discard' }),
        discard,
        el('span', { class: `cx-wild ${state.wildSuit ? 'is-wild' : ''}`, text: wildText })
      ),
      el('div', { class: 'cx-pile' },
        el('span', { class: 'cx-pile-label', text: 'Draw pile' }),
        stock,
        el('span', { class: 'cx-pile-count', text: plural(state.stock.length, 'card') })
      )
    );
  }

  function buildSuitPicker() {
    if (!state.pendingWild) return null;
    const pending = state.hand.find(card => card.id === state.pendingWild);
    const suitButtons = ['S', 'H', 'C', 'D'].map(suit => actionButton(
      `${SUIT_SYMBOL[suit]} ${SUIT_NAME_CAP[suit]}`,
      `bots-btn bots-secondary cx-suit-btn ${isRedSuit(suit) ? 'suit-red' : 'suit-dark'}`,
      () => chooseSuit(suit),
      { focusKey: `cx-suit-${suit}`, hint: state.hint }
    ));
    return el('section', { class: 'cx-suit-picker', 'aria-label': 'Choose a suit for your eight' },
      el('p', { class: 'cx-suit-title', text: `Choose the next suit for ${pending ? cardText(pending) : 'your 8'}:` }),
      el('div', { class: 'cx-suit-buttons' }, suitButtons),
      actionButton('Cancel', 'bots-btn bots-cancel cx-suit-cancel', cancelSuitChoice, { focusKey: 'cx-suit-cancel' })
    );
  }

  function buildHand() {
    const top = state.discard[state.discard.length - 1];
    const humanCanAct = state.phase === 'playing' && state.turn === 'human' && !state.pendingWild;
    const canPlayCard = card => state.phase === 'playing' && crazyCanPlay(card, top, state.wildSuit);
    const anyPlayable = state.hand.some(canPlayCard);
    const cards = state.hand.map(card => {
      const playable = canPlayCard(card);
      const selected = state.pendingWild === card.id;
      const labelParts = [cardName(card)];
      if (card.rank === 8) labelParts.push('wild eight');
      if (humanCanAct) labelParts.push(playable ? 'playable' : 'cannot play');
      const button = cardButton(card, { selected, label: labelParts.join(', ') });
      button.dataset.focusKey = `cx-card-${card.id}`;
      button.dataset.cardId = card.id;
      button.classList.add('cx-hand-card');
      if (!humanCanAct) button.disabled = true;
      else if (playable) button.classList.add('is-playable');
      else button.classList.add('is-unplayable');
      if (state.hint && humanCanAct && playable) button.classList.add('is-hint');
      if (humanCanAct) button.addEventListener('click', () => handleCardClick(card));
      return button;
    });
    return el('section', { class: 'cx-hand-panel', 'aria-label': `Your hand, ${plural(state.hand.length, 'card')}` },
      el('div', { class: 'bots-panel-head' },
        el('h2', { class: 'bots-panel-title', text: `Your hand · ${plural(state.hand.length, 'card')}` }),
        el('span', { class: 'cx-hand-tip', text: humanCanAct ? (anyPlayable ? 'Tap a highlighted card to play it.' : 'No match? Draw a card.') : '' })
      ),
      el('div', { class: 'cx-hand' }, cards)
    );
  }

  function buildControls() {
    const top = state.discard[state.discard.length - 1];
    const humanCanAct = state.phase === 'playing' && state.turn === 'human' && !state.pendingWild;
    const canRecycle = state.stock.length > 0 || state.discard.length > 1;
    const canDraw = humanCanAct && !state.drewThisTurn && canRecycle;
    const canPass = humanCanAct && (state.drewThisTurn || !canRecycle);
    const anyPlayable = state.hand.some(card => crazyCanPlay(card, top, state.wildSuit));
    let help;
    if (state.phase === 'gameOver') help = 'The game is over. Tap New game in the toolbar to play again.';
    else if (state.pendingWild) help = 'Pick a suit above, or tap Cancel to choose a different card.';
    else if (state.turn !== 'human') help = 'The bot is taking its turn.';
    else if (state.drewThisTurn) help = anyPlayable ? 'You drew a card. Play a matching card or tap Pass.' : 'You drew a card with no matching play. Tap Pass to end your turn.';
    else if (!canRecycle) help = anyPlayable ? 'Play a matching card. The draw pile is empty, so you can also tap Pass.' : 'The draw pile is empty and you have no match. Tap Pass to end your turn.';
    else help = anyPlayable ? 'Play a matching card, or tap Draw a card to draw one.' : 'No matching card in hand — tap Draw a card.';
    const drawHint = state.hint && canDraw && !anyPlayable;
    const passHint = state.hint && canPass && !anyPlayable && (state.drewThisTurn || !canRecycle);
    return el('section', { class: 'cx-controls', 'aria-label': 'Turn actions' },
      el('div', { class: 'cx-action-row' },
        actionButton('Draw a card', 'bots-btn bots-primary cx-draw', handleDraw, { focusKey: 'cx-draw', disabled: !canDraw, hint: drawHint }),
        actionButton('Pass', 'bots-btn bots-secondary cx-pass', handlePass, { focusKey: 'cx-pass', disabled: !canPass, hint: passHint })
      ),
      el('p', { class: 'cx-turn-help', text: help })
    );
  }

  function buildLog() {
    if (state.log.length === 0) return null;
    return el('section', { class: 'bots-log-panel', 'aria-label': 'Recent moves' },
      el('h2', { class: 'bots-panel-title', text: 'Recent moves' }),
      el('ul', { class: 'bots-log' }, state.log.slice(-5).reverse().map(entry => el('li', { text: entry })))
    );
  }

  function build() {
    return [
      buildTop(),
      buildOpponent(),
      buildTable(),
      buildSuitPicker(),
      buildHand(),
      buildControls(),
      buildLog(),
    ];
  }

  // ---------------------------- Lifecycle ---------------------------------

  root = el('section', { class: 'bots-root cx-game', 'aria-label': 'Crazy Eights game' });
  host.append(root);
  render = makeRenderer(root, build);

  const loaded = readLoaded(api);
  if (crazyIsValidSnapshot(loaded)) {
    state = { ...clone(loaded), hint: false };
    state.log = Array.isArray(state.log) ? state.log.filter(item => typeof item === 'string').slice(-24) : [];
    state.undoStack = Array.isArray(state.undoStack) ? state.undoStack.filter(crazyIsValidCore).map(clone) : [];
    state.pendingWild = state.pendingWild ?? null;
    state.drewThisTurn = Boolean(state.drewThisTurn);
    state.drawnCardId = state.drawnCardId ?? null;
    state.wildSuit = state.wildSuit ?? null;
    state.hasActedThisTurn = Boolean(state.hasActedThisTurn);
    if (state.pendingWild && !state.hand.some(card => card.id === state.pendingWild)) state.pendingWild = null;
    if (state.drawnCardId && !state.hand.some(card => card.id === state.drawnCardId)) {
      state.drawnCardId = null;
      state.drewThisTurn = false;
    }
    terminalNotified = state.phase === 'gameOver';
    if (state.phase === 'playing' && state.turn === 'bot') {
      const botMessage = runBotTurn();
      if (state.phase === 'playing') {
        state.turn = 'human';
        state.hasActedThisTurn = false;
        state.hint = false;
        state.undoStack.push(coreSnapshot());
        state.message = `${botMessage} Your turn.`;
      }
      save();
      if (state.phase === 'gameOver') {
        bridge.win(state.message);
        terminalNotified = true;
      }
    }
    if (state.phase === 'playing' && state.undoStack.length === 0) pushTurnStart();
    if (!state.message) state.message = state.phase === 'gameOver' ? 'Game over. Tap New game to play again.' : 'Your turn.';
  } else {
    state = createFreshState();
    pushTurnStart();
    terminalNotified = false;
    save();
  }

  const doNew = () => { if (!destroyed) newGame(); };
  const doUndo = () => { if (!destroyed) handleUndo(); };
  const doHint = () => { if (!destroyed) handleHint(); };
  bridge.listen('new', doNew, unsubs);
  bridge.listen('undo', doUndo, unsubs);
  bridge.listen('hint', doHint, unsubs);

  render();
  bridge.announce(state.message);
  if (state.phase === 'gameOver') terminalNotified = true;

  const stopDrag = installDrag(root, {
    cardSelector: '.cx-hand-card',
    canStart(card) {
      return Boolean(
        card.dataset.cardId &&
        state &&
        state.phase === 'playing' &&
        state.turn === 'human' &&
        !state.pendingWild &&
        !card.disabled
      );
    },
    resolveTarget(hit) {
      const discard = hit.closest?.('[data-drop="discard"]');
      if (discard) return discard;
      return hit.closest?.('.cx-game') ?? null;
    },
    onDrop(card, target) {
      if (!card.isConnected || !target) return;
      if (state.phase !== 'playing' || state.turn !== 'human' || state.pendingWild) return;
      if (target.dataset.drop !== 'discard') {
        state.hint = false;
        feedback('invalid');
        state.message = 'Drag a card onto the discard pile to play it.';
        render();
        bridge.announce(state.message);
        return;
      }
      const cardData = state.hand.find(item => item.id === card.dataset.cardId);
      if (cardData) handleCardClick(cardData);
    },
  });

  return function cleanupCrazyEights() {
    destroyed = true;
    stopDrag();
    for (const off of unsubs) {
      try { off(); } catch { /* ignore cleanup errors */ }
    }
    if (root?.parentNode) root.remove();
    root = null;
  };
}

// ---------------------------------------------------------------------------
// Hearts
// ---------------------------------------------------------------------------

const HEARTS_NAMES = ['You', 'West bot', 'North bot', 'East bot'];
const HEARTS_SHORT = ['You', 'West', 'North', 'East'];
const PASS_CYCLE = ['left', 'right', 'across', 'hold'];
const PASS_WORD = { left: 'left', right: 'right', across: 'across', hold: 'no pass' };
const PASS_LABEL = {
  left: 'to the left (West bot)',
  right: 'to the right (East bot)',
  across: 'across (North bot)',
  hold: 'no passing this round',
};
const PASS_OFFSET = { left: 1, right: -1, across: 2 };

const heartsDirection = round => PASS_CYCLE[(round - 1) % 4];
const heartsRank = card => (card.rank === 1 ? 14 : card.rank);
const heartsCardPoints = card => (card.suit === 'H' ? 1 : card.suit === 'S' && card.rank === 12 ? 13 : 0);
const trickCardPoints = trick => trick.reduce((sum, play) => sum + heartsCardPoints(play.card), 0);
const sortHeartsHand = hand => hand.slice().sort((a, b) => {
  const suitDiff = SUIT_ORDER.indexOf(a.suit) - SUIT_ORDER.indexOf(b.suit);
  return suitDiff !== 0 ? suitDiff : heartsRank(a) - heartsRank(b);
});
const heartsName = seat => HEARTS_NAMES[seat] ?? 'Player';

function heartsLegalMoves(state, seat) {
  const hand = state.hands[seat];
  if (!hand || hand.length === 0) return [];
  const trick = state.trick;
  if (trick.length === 0) {
    if (state.firstTrick) {
      const twoClubs = hand.find(card => card.suit === 'C' && card.rank === 2);
      if (twoClubs) return [twoClubs];
    }
    if (!state.heartsBroken) {
      const nonHearts = hand.filter(card => card.suit !== 'H');
      if (nonHearts.length > 0) return nonHearts;
    }
    return hand.slice();
  }
  const ledSuit = trick[0].card.suit;
  const following = hand.filter(card => card.suit === ledSuit);
  if (following.length > 0) return following;
  if (state.firstTrick) {
    const allowed = hand.filter(card => card.suit !== 'H' && !(card.suit === 'S' && card.rank === 12));
    if (allowed.length > 0) return allowed;
    return hand.slice();
  }
  return hand.slice();
}

function heartsIllegalReason(state, card) {
  const hand = state.hands[0];
  if (state.trick.length === 0) {
    if (state.firstTrick && hand.some(item => item.suit === 'C' && item.rank === 2)) {
      return 'The first trick must be led with the 2♣. Tap the 2♣ to lead it.';
    }
    if (!state.heartsBroken && card.suit === 'H' && hand.some(item => item.suit !== 'H')) {
      return "Hearts haven't been broken yet. Lead a non-heart card.";
    }
    return "You can't play that card right now.";
  }
  const ledSuit = state.trick[0].card.suit;
  if (card.suit !== ledSuit && hand.some(item => item.suit === ledSuit)) {
    return `You must follow ${SUIT_NAME[ledSuit]} if you can. Play a ${SUIT_NAME[ledSuit]} card.`;
  }
  if (state.firstTrick && (card.suit === 'H' || (card.suit === 'S' && card.rank === 12))) {
    return "On the first trick you can't play a heart or the queen of spades unless you have no other legal card.";
  }
  return "You can't play that card right now.";
}

// Bot passing only looks at the bot's own hand.
function chooseHeartsPass(hand) {
  const scored = hand.map(card => {
    const rankStrength = heartsRank(card);
    let value;
    if (card.suit === 'S' && card.rank === 12) value = 200;
    else if (card.suit === 'H') value = 100 + rankStrength;
    else if (card.suit === 'S') value = 60 + rankStrength;
    else value = rankStrength + (rankStrength >= 10 ? 20 : 0);
    return { card, value };
  });
  scored.sort((a, b) => (
    b.value - a.value ||
    SUIT_ORDER.indexOf(a.card.suit) - SUIT_ORDER.indexOf(b.card.suit) ||
    heartsRank(b.card) - heartsRank(a.card)
  ));
  return scored.slice(0, 3).map(entry => entry.card);
}

// Bot play uses only its own hand plus public information: the trick,
// heartsBroken, and firstTrick. Other players' hands are never inspected.
function chooseHeartsCard(state, seat) {
  const legal = heartsLegalMoves(state, seat);
  if (legal.length === 0) return null;
  if (legal.length === 1) return legal[0];
  const hand = state.hands[seat];
  const trick = state.trick;

  if (trick.length === 0) {
    const safe = legal.filter(card => card.suit !== 'H' && !(card.suit === 'S' && card.rank === 12));
    if (safe.length > 0) {
      const counts = {};
      for (const card of hand) counts[card.suit] = (counts[card.suit] ?? 0) + 1;
      return safe.slice().sort((a, b) => (
        (counts[b.suit] - counts[a.suit]) || (heartsRank(a) - heartsRank(b))
      ))[0];
    }
    const hearts = legal.filter(card => card.suit === 'H');
    if (hearts.length > 0) return hearts.slice().sort((a, b) => heartsRank(a) - heartsRank(b))[0];
    return legal.slice().sort((a, b) => heartsRank(a) - heartsRank(b))[0];
  }

  const ledSuit = trick[0].card.suit;
  const canFollow = legal.some(card => card.suit === ledSuit);

  if (canFollow) {
    let currentRank = -1;
    for (const play of trick) {
      if (play.card.suit === ledSuit && heartsRank(play.card) > currentRank) currentRank = heartsRank(play.card);
    }
    const pointsOnTable = trickCardPoints(trick);
    const scored = legal.map(card => {
      const wins = heartsRank(card) > currentRank;
      const captured = wins ? pointsOnTable + heartsCardPoints(card) : 0;
      const shed = wins ? 0 : heartsCardPoints(card);
      return { card, wins, captured, shed };
    });
    const safe = scored.filter(item => !item.wins);
    if (safe.length > 0) {
      safe.sort((a, b) => (b.shed - a.shed) || (heartsRank(b.card) - heartsRank(a.card)));
      return safe[0].card;
    }
    scored.sort((a, b) => (a.captured - b.captured) || (heartsRank(a.card) - heartsRank(b.card)));
    return scored[0].card;
  }

  // Void in the led suit: every discard loses the trick, so shed the most
  // dangerous cards (queen of spades, high hearts) onto whoever wins it.
  const scored = legal.map(card => ({ card, points: heartsCardPoints(card) }));
  scored.sort((a, b) => (
    (b.points - a.points) ||
    (heartsRank(b.card) - heartsRank(a.card)) ||
    (SUIT_ORDER.indexOf(a.card.suit) - SUIT_ORDER.indexOf(b.card.suit))
  ));
  return scored[0].card;
}

function heartsFindTwoClubs(state) {
  for (let seat = 0; seat < 4; seat += 1) {
    if (state.hands[seat].some(card => card.suit === 'C' && card.rank === 2)) return seat;
  }
  return 0;
}

function heartsIsValidCore(core) {
  return Boolean(
    core &&
    ['passing', 'playing', 'handEnd', 'gameEnd'].includes(core.phase) &&
    Array.isArray(core.hands) && core.hands.length === 4 && core.hands.every(isCardArray) &&
    Array.isArray(core.scores) && core.scores.length === 4 &&
    Array.isArray(core.handPoints) && core.handPoints.length === 4 &&
    Array.isArray(core.trick)
  );
}

function heartsIsValidSnapshot(snapshot) {
  if (!snapshot || snapshot.game !== 'hearts' || snapshot.version !== 1) return false;
  if (!heartsIsValidCore(snapshot)) return false;
  if (!Number.isInteger(snapshot.round) || snapshot.round < 1) return false;
  if (!PASS_CYCLE.includes(snapshot.passDirection)) return false;
  if (!Array.isArray(snapshot.passSelection)) return false;
  if (snapshot.phase === 'playing' && ![0, 1, 2, 3].includes(snapshot.turn)) return false;
  return true;
}

export function mountHearts(host, api = {}) {
  if (!host) throw new Error('mountHearts requires a host element');
  const bridge = createApiBridge(api);
  const unsubs = [];
  let destroyed = false;
  let state = null;
  let terminalNotified = false;
  let root = null;
  let render = null;

  function addLog(message) {
    state.log.push(message);
    if (state.log.length > 40) state.log.shift();
  }

  function coreSnapshot() {
    const { undoStack, ...core } = state;
    return clone(core);
  }

  function pushTurnStart() {
    state.hasActedThisTurn = false;
    state.hint = false;
    state.undoStack.push(coreSnapshot());
    if (state.undoStack.length > 28) state.undoStack.shift();
  }

  function save() {
    bridge.save({ ...clone(state) });
  }

  function settle() {
    save();
    render();
    const terminal = state.phase === 'gameEnd';
    if (terminal && !terminalNotified) {
      terminalNotified = true;
      bridge.win(state.message);
    } else {
      bridge.announce(state.message);
    }
  }

  function startHeartsPlay(noPass) {
    state.phase = 'playing';
    state.trick = [];
    state.lastTrick = null;
    state.heartsBroken = false;
    state.firstTrick = true;
    state.passSelection = [];
    state.hint = false;
    const leader = heartsFindTwoClubs(state);
    state.leader = leader;
    state.turn = leader;
    state.message = '';

    if (leader === 0) {
      state.message = noPass
        ? 'No passing this round. You have the 2♣ — lead it.'
        : 'Cards passed. You have the 2♣ — lead it.';
      pushTurnStart();
      return;
    }

    resolveHeartsBots();
    if (state.phase === 'playing' && state.turn === 0) {
      if (!/your turn|lead next/i.test(state.message)) {
        state.message = `${state.message} Your turn.`.trim();
      }
      pushTurnStart();
    }
  }

  function startHand() {
    const freshDeck = deck(1);
    state.hands = [0, 1, 2, 3].map(seat => sortHeartsHand(freshDeck.slice(seat * 13, seat * 13 + 13)));
    state.phase = 'passing';
    state.passSelection = [];
    state.passDirection = heartsDirection(state.round);
    state.received = null;
    state.trick = [];
    state.lastTrick = null;
    state.leader = null;
    state.turn = null;
    state.heartsBroken = false;
    state.firstTrick = true;
    state.handPoints = [0, 0, 0, 0];
    state.handResult = null;
    state.winner = null;
    state.hint = false;
    state.hasActedThisTurn = false;
    state.undoStack = [];
    state.log = [];
    state.message = '';

    if (state.passDirection === 'hold') {
      addLog(`Hand ${state.round}: no passing.`);
      startHeartsPlay(true);
    } else {
      state.phase = 'passing';
      state.message = `Pass 3 cards ${PASS_LABEL[state.passDirection]}. Tap 3 cards in your hand, then confirm.`;
      addLog(`Hand ${state.round}: pass 3 cards ${PASS_WORD[state.passDirection]}.`);
      pushTurnStart();
    }
  }

  function createFreshState(round = 1, scores = [0, 0, 0, 0]) {
    return {
      version: 1,
      game: 'hearts',
      phase: 'passing',
      round,
      scores: scores.slice(),
      hands: [[], [], [], []],
      passSelection: [],
      passDirection: heartsDirection(round),
      received: null,
      trick: [],
      lastTrick: null,
      leader: null,
      turn: null,
      heartsBroken: false,
      firstTrick: true,
      handPoints: [0, 0, 0, 0],
      handResult: null,
      winner: null,
      message: '',
      hint: false,
      log: [],
      hasActedThisTurn: false,
      undoStack: [],
    };
  }

  function playHeartsCard(seat, card) {
    const hand = state.hands[seat];
    const index = hand.findIndex(item => item.id === card.id);
    if (index < 0) return;
    hand.splice(index, 1);
    state.trick.push({ player: seat, card });
    if (card.suit === 'H') state.heartsBroken = true;
    state.hint = false;
    const line = seat === 0 ? `You played ${cardText(card)}.` : `${heartsName(seat)} played ${cardText(card)}.`;
    state.message = line;
    addLog(line);

    if (state.trick.length === 4) {
      resolveHeartsTrick();
      return;
    }
    state.turn = (seat + 1) % 4;
  }

  function resolveHeartsTrick() {
    const completed = state.trick.slice();
    const ledSuit = completed[0].card.suit;
    let winner = completed[0].player;
    let bestRank = heartsRank(completed[0].card);
    for (let index = 1; index < completed.length; index += 1) {
      const play = completed[index];
      if (play.card.suit === ledSuit && heartsRank(play.card) > bestRank) {
        bestRank = heartsRank(play.card);
        winner = play.player;
      }
    }
    const points = completed.reduce((sum, play) => sum + heartsCardPoints(play.card), 0);
    state.handPoints[winner] += points;
    state.lastTrick = { cards: completed, winner, points };
    state.trick = [];
    state.firstTrick = false;

    const winnerName = heartsName(winner);
    if (points > 0) {
      addLog(`${winnerName} took the trick for ${plural(points, 'point')}.`);
    } else {
      addLog(`${winnerName} took the trick with no points.`);
    }

    if (state.hands[0].length === 0) {
      finishHand();
      return;
    }

    state.leader = winner;
    state.turn = winner;
    if (winner === 0) {
      state.message = points > 0
        ? `You took the trick (+${plural(points, 'point')}). Lead next.`
        : 'You took the trick with no points. Lead next.';
    } else {
      state.message = points > 0
        ? `${winnerName} took the trick (+${plural(points, 'point')}) and leads next.`
        : `${winnerName} took the trick with no points and leads next.`;
    }
  }

  function finishHand() {
    const raw = state.handPoints.slice();
    const scoresBefore = state.scores.slice();
    const moon = raw.findIndex(points => points === 26);
    const gained = moon >= 0
      ? raw.map((_, seat) => (seat === moon ? 0 : 26))
      : raw.slice();
    state.scores = state.scores.map((score, seat) => score + gained[seat]);
    state.handResult = {
      raw,
      gained,
      moon,
      scoresBefore,
      scoresAfter: state.scores.slice(),
    };
    state.turn = null;
    state.leader = null;
    state.hint = false;
    state.phase = 'handEnd';

    let message;
    if (moon >= 0) {
      message = moon === 0
        ? 'You shot the moon! Taking all 13 hearts and the queen of spades scores you 0 and gives everyone else 26.'
        : `${heartsName(moon)} shot the moon! They score 0 and everyone else gets 26.`;
      addLog(moon === 0 ? 'You shot the moon!' : `${heartsName(moon)} shot the moon!`);
    } else {
      message = 'Hand complete. Scores updated.';
    }

    const reachedTarget = state.scores.some(score => score >= 100);
    if (reachedTarget) {
      state.phase = 'gameEnd';
      const low = Math.min(...state.scores);
      const winners = [0, 1, 2, 3].filter(seat => state.scores[seat] === low);
      state.winner = winners;
      let outcome;
      if (winners.length === 1) {
        outcome = winners[0] === 0 ? 'You win!' : `${heartsName(winners[0])} wins!`;
      } else if (winners.includes(0)) {
        outcome = `You tie for lowest at ${low} points with ${winners.filter(seat => seat !== 0).map(heartsName).join(' and ')}.`;
      } else {
        outcome = `${winners.map(heartsName).join(' and ')} tie for lowest at ${low} points.`;
      }
      const scoreLine = state.scores.map((score, seat) => `${heartsShortScore(seat)} ${score}`).join(', ');
      state.message = `${message} ${outcome} Final scores: ${scoreLine}. Lowest total wins. Tap New game to play again.`;
      addLog('Game over.');
    } else {
      const scoreLine = state.scores.map((score, seat) => `${heartsShortScore(seat)} ${score}`).join(', ');
      state.message = `${message} Scores: ${scoreLine}. Tap Next hand to keep playing.`;
    }
  }

  function heartsShortScore(seat) {
    return seat === 0 ? 'You' : HEARTS_SHORT[seat];
  }

  function resolveHeartsBots() {
    let guard = 0;
    while (state.phase === 'playing' && state.turn !== 0 && state.turn !== null && guard < 220) {
      guard += 1;
      const seat = state.turn;
      const legal = heartsLegalMoves(state, seat);
      if (legal.length === 0) break;
      const choice = chooseHeartsCard(state, seat);
      const card = choice && legal.some(item => item.id === choice.id) ? choice : legal[0];
      playHeartsCard(seat, card);
    }
  }

  function togglePassCard(card) {
    if (state.phase !== 'passing') return;
    const index = state.passSelection.indexOf(card.id);
    if (index >= 0) {
      state.passSelection.splice(index, 1);
      feedback('select');
    } else if (state.passSelection.length >= 3) {
      const message = 'You can pass exactly 3 cards. Tap a selected card to remove it first.';
      state.hint = false;
      feedback('invalid');
      state.message = message;
      render();
      bridge.announce(message);
      return;
    } else {
      state.passSelection.push(card.id);
      feedback('select');
    }
    state.hint = false;
    const count = state.passSelection.length;
    if (count === 3) {
      state.message = `3 cards selected. Tap "Pass 3 cards ${PASS_WORD[state.passDirection]}" to confirm, or change a pick.`;
    } else {
      state.message = `${count} of 3 cards selected to pass ${PASS_LABEL[state.passDirection]}.`;
    }
    settle();
  }

  function confirmPass() {
    if (state.phase !== 'passing' || state.passDirection === 'hold') return;
    const chosen = state.passSelection.map(id => state.hands[0].find(card => card.id === id)).filter(Boolean);
    if (chosen.length !== 3) {
      feedback('invalid');
      state.message = `Select exactly 3 cards to pass ${PASS_LABEL[state.passDirection]}.`;
      render();
      bridge.announce(state.message);
      return;
    }
    const direction = state.passDirection;
    const offset = PASS_OFFSET[direction];
    const passLists = [
      chosen,
      chooseHeartsPass(state.hands[1]),
      chooseHeartsPass(state.hands[2]),
      chooseHeartsPass(state.hands[3]),
    ];
    const outgoingIds = passLists.map(list => new Set(list.map(card => card.id)));
    const newHands = state.hands.map((hand, seat) => {
      const fromSeat = (seat - offset + 4) % 4;
      const kept = hand.filter(card => !outgoingIds[seat].has(card.id));
      return sortHeartsHand(kept.concat(passLists[fromSeat]));
    });
    if (newHands.some(hand => hand.length !== 13)) {
      feedback('invalid');
      state.message = 'The pass could not be completed. Please confirm your 3 cards again.';
      render();
      bridge.announce(state.message);
      return;
    }
    const fromSeat = (4 - offset) % 4;
    const toSeat = (offset + 4) % 4;
    const receivedCards = passLists[fromSeat].slice();
    state.hands = newHands;
    state.received = { from: fromSeat, cards: receivedCards.map(card => clone(card)) };
    state.passSelection = [];
    state.hasActedThisTurn = true;
    state.hint = false;
    feedback('move');
    addLog(`You passed 3 cards to ${heartsName(toSeat)} and received 3 from ${heartsName(fromSeat)}.`);

    state.phase = 'playing';
    state.trick = [];
    state.lastTrick = null;
    state.heartsBroken = false;
    state.firstTrick = true;
    const leader = heartsFindTwoClubs(state);
    state.leader = leader;
    state.turn = leader;
    state.message = '';
    const receivedText = `You received ${receivedCards.map(cardText).join(', ')} from ${heartsName(fromSeat)}.`;

    if (leader === 0) {
      state.message = `Passes complete. ${receivedText} You have the 2♣ — lead it.`;
      pushTurnStart();
    } else {
      resolveHeartsBots();
      if (state.phase === 'playing' && state.turn === 0) {
        state.message = `Passes complete. ${receivedText} ${state.message} Your turn.`.replace(/\s+/g, ' ').trim();
        pushTurnStart();
      }
    }
    settle();
  }

  function handleHeartsCardClick(card) {
    if (state.phase === 'passing') {
      togglePassCard(card);
      return;
    }
    if (state.phase !== 'playing' || state.turn !== 0) return;
    const legal = heartsLegalMoves(state, 0);
    if (!legal.some(item => item.id === card.id)) {
      state.hint = false;
      feedback('invalid');
      state.message = heartsIllegalReason(state, card);
      render();
      bridge.announce(state.message);
      return;
    }
    state.hasActedThisTurn = true;
    state.hint = false;
    playHeartsCard(0, card);
    if (state.phase === 'playing' && state.turn !== 0) resolveHeartsBots();
    if (state.phase === 'playing' && state.turn === 0) {
      if (!/your turn|lead next/i.test(state.message)) {
        state.message = `${state.message} Your turn.`.trim();
      }
      pushTurnStart();
    }
    const humanWon = state.phase === 'gameEnd' && Array.isArray(state.winner) && state.winner.includes(0);
    feedback(humanWon ? 'win' : 'move');
    settle();
  }

  function restoreHearts(snapshot) {
    const stack = state.undoStack;
    const next = { ...clone(snapshot), undoStack: stack, hint: false };
    if (next.phase === 'passing') {
      next.passSelection = (next.passSelection ?? []).filter(id => next.hands[0].some(card => card.id === id));
    }
    state = next;
  }

  function undoHearts() {
    if (state.phase === 'passing' && state.passSelection.length > 0 && !state.hasActedThisTurn) {
      state.passSelection = [];
      state.hint = false;
      state.message = `Pass selection cleared. Select 3 cards to pass ${PASS_LABEL[state.passDirection]}.`;
      settle();
      return;
    }
    if (state.undoStack.length === 0) {
      state.hint = false;
      state.message = 'Nothing to undo yet.';
      render();
      bridge.announce(state.message);
      return;
    }
    if (state.hasActedThisTurn) {
      restoreHearts(state.undoStack[state.undoStack.length - 1]);
      state.message = 'Your move was undone.';
      terminalNotified = state.phase === 'gameEnd';
      settle();
      return;
    }
    if (state.undoStack.length > 1) {
      state.undoStack.pop();
      restoreHearts(state.undoStack[state.undoStack.length - 1]);
      state.message = state.phase === 'passing'
        ? `Last turn undone. Pass 3 cards ${PASS_LABEL[state.passDirection]}.`
        : 'Last turn undone. Your turn continues.';
      terminalNotified = state.phase === 'gameEnd';
      settle();
      return;
    }
    state.hint = false;
    state.message = 'Nothing to undo yet.';
    render();
    bridge.announce(state.message);
  }

  function hintHearts() {
    if (state.phase === 'gameEnd') {
      state.hint = false;
      state.message = 'The game is over. Tap New game in the toolbar to play again.';
      settle();
      return;
    }
    if (state.phase === 'handEnd') {
      state.hint = false;
      state.message = 'Hint: tap Next hand to keep playing, or New game to start over.';
      settle();
      return;
    }
    if (state.phase === 'passing') {
      const picks = chooseHeartsPass(state.hands[0]);
      state.hint = true;
      if (state.passSelection.length === 3) {
        state.message = `Hint: your 3 picks are ready. Tap "Pass 3 cards ${PASS_WORD[state.passDirection]}" to confirm, or change a pick.`;
      } else {
        state.message = `Hint: consider passing ${picks.map(cardText).join(', ')}.`;
      }
      settle();
      return;
    }
    if (state.turn !== 0) {
      state.hint = false;
      state.message = 'Wait for the bots to finish their plays.';
      settle();
      return;
    }
    const legal = heartsLegalMoves(state, 0);
    const recommendation = chooseHeartsCard(state, 0);
    state.hint = true;
    if (recommendation) {
      state.message = `Hint: play ${cardText(recommendation)}. Legal cards: ${legal.map(cardText).join(', ')}.`;
    } else {
      state.message = 'Hint: no legal play was found.';
    }
    settle();
  }

  function nextHand() {
    if (state.phase !== 'handEnd') return;
    const scores = state.scores.slice();
    const round = state.round + 1;
    terminalNotified = false;
    state = createFreshState(round, scores);
    startHand();
    settle();
  }

  function newGame() {
    terminalNotified = false;
    state = createFreshState(1, [0, 0, 0, 0]);
    startHand();
    settle();
  }

  // ---------------------------- Rendering ---------------------------------

  function buildTop() {
    const direction = state.passDirection;
    const passLabel = direction === 'hold' ? 'No passing' : `Pass ${PASS_WORD[direction]}`;
    let badge;
    let badgeClass = 'is-wait';
    if (state.phase === 'passing') {
      badge = `Passing ${PASS_WORD[direction]}`;
      badgeClass = 'is-turn';
    } else if (state.phase === 'playing') {
      if (state.turn === 0) {
        badge = 'Your turn';
        badgeClass = 'is-turn';
      } else {
        badge = `${HEARTS_SHORT[state.turn] ?? 'Bot'} bot's turn`;
      }
    } else if (state.phase === 'handEnd') {
      badge = 'Hand complete';
      badgeClass = 'is-win';
    } else {
      const humanWon = Array.isArray(state.winner) && state.winner.includes(0);
      badge = humanWon ? 'You won' : 'Game over';
      badgeClass = humanWon ? 'is-win' : 'is-loss';
    }
    return el('header', { class: 'bots-top' },
      el('div', { class: 'bots-badges' },
        el('span', { class: `bots-badge ${badgeClass}`, text: badge }),
        el('span', { class: 'bots-badge bots-badge-soft', text: `Hand ${state.round} · ${passLabel}` })
      )
    );
  }

  function buildScoreboard() {
    const activeSeat = state.phase === 'playing' ? state.turn : null;
    const items = [0, 1, 2, 3].map(seat => el('span', {
      class: `ht-score ${seat === 0 ? 'is-you' : ''} ${activeSeat === seat ? 'is-active' : ''}`,
      'aria-label': `${heartsName(seat)}: ${plural(state.scores[seat], 'point')}`,
    },
      el('span', { class: 'ht-score-name', text: heartsShortScore(seat) }),
      el('strong', { class: 'ht-score-value', text: String(state.scores[seat]) })
    ));
    return el('section', { class: 'ht-scoreboard', 'aria-label': 'Scores, target 100' },
      el('span', { class: 'ht-scoreboard-title', text: 'Total scores · target 100' }),
      el('div', { class: 'ht-score-list' }, items)
    );
  }

  function buildSeat(seat, placement) {
    const isTurn = state.phase === 'playing' && state.turn === seat;
    const score = state.scores[seat];
    const taken = state.handPoints[seat];
    const count = state.hands[seat].length;
    const label = heartsName(seat);
    const panel = el('section', {
      class: `ht-seat ht-seat-${placement} ${isTurn ? 'is-turn' : ''}`,
      'aria-label': `${label}: ${plural(score, 'point')} total, ${plural(taken, 'point')} this hand, ${plural(count, 'card')}`,
    },
      el('div', { class: 'ht-seat-info' },
        el('span', { class: 'ht-seat-name' },
          el('span', { class: 'ht-turn-dot', 'aria-hidden': 'true' }),
          el('strong', { text: label })
        ),
        el('span', { class: 'ht-seat-meta', text: `${score} pts${taken > 0 ? ` · +${taken} now` : ''}` })
      ),
      el('div', { class: 'ht-seat-cards' },
        backCard(`${label}, ${plural(count, 'card')} remaining`, 'ht-mini-back'),
        el('span', { class: 'ht-seat-count', text: `×${count}` })
      )
    );
    return panel;
  }

  function buildTrick() {
    const showingCurrent = state.trick.length > 0;
    const last = state.lastTrick;
    const entries = showingCurrent
      ? state.trick
      : last
        ? last.cards
        : [];
    const isLast = !showingCurrent && Boolean(last);
    const placement = ['bottom', 'left', 'top', 'right'];
    const cells = [];
    for (let seat = 0; seat < 4; seat += 1) {
      const entry = entries.find(play => play.player === seat);
      const cell = el('div', { class: `ht-trick-cell ht-trick-${placement[seat]}` });
      if (entry) {
        const wonLast = isLast && last.winner === seat;
        const card = staticCard(entry.card, {
          label: `${heartsName(seat)} played ${cardName(entry.card)}${wonLast ? ', won the trick' : ''}`,
        }, 'ht-trick-card');
        if (wonLast) card.classList.add('is-winner');
        cell.append(card);
      }
      cells.push(cell);
    }

    const flagText = state.heartsBroken ? '♥ hearts broken' : '♥ hearts not broken';

    return el('section', { class: 'ht-center', 'aria-label': 'Trick', dataset: { drop: 'trick' } },
      el('div', { class: 'ht-center-head' },
        el('span', { class: 'ht-trick-label', text: isLast ? 'Last trick' : 'Current trick' }),
        el('span', { class: `ht-flag ${state.heartsBroken ? 'is-on' : ''}`, text: flagText })
      ),
      el('div', { class: 'ht-trick', role: 'group', 'aria-label': isLast ? 'Cards in the last completed trick' : 'Cards in the current trick' }, cells)
    );
  }

  function buildPassPanel() {
    if (state.phase !== 'passing') return null;
    const count = state.passSelection.length;
    const direction = state.passDirection;
    const button = actionButton(
      `Pass 3 cards ${PASS_WORD[direction]}`,
      'bots-btn bots-primary ht-confirm-pass',
      confirmPass,
      { focusKey: 'ht-confirm-pass', disabled: count !== 3, hint: state.hint && count === 3 }
    );
    const selectedNames = state.passSelection
      .map(id => state.hands[0].find(card => card.id === id))
      .filter(Boolean)
      .map(cardText);
    return el('section', { class: 'ht-pass-panel', 'aria-label': 'Pass cards controls' },
      el('div', { class: 'ht-pass-copy' },
        el('strong', { text: `Pass 3 cards ${PASS_LABEL[direction]}` }),
        el('span', { text: `${count} of 3 selected${selectedNames.length ? `: ${selectedNames.join(', ')}` : ''}` })
      ),
      button
    );
  }

  function buildHand() {
    if (state.phase === 'handEnd' || state.phase === 'gameEnd') return null;
    const passing = state.phase === 'passing';
    const playing = state.phase === 'playing' && state.turn === 0;
    const legal = playing ? heartsLegalMoves(state, 0) : [];
    const legalIds = new Set(legal.map(card => card.id));
    const recommended = playing && state.hint ? chooseHeartsCard(state, 0) : null;
    const hintPicks = passing && state.hint ? new Set(chooseHeartsPass(state.hands[0]).map(card => card.id)) : new Set();
    const selectedIds = new Set(state.passSelection);

    const cards = state.hands[0].map(card => {
      const selected = passing && selectedIds.has(card.id);
      const isLegal = playing && legalIds.has(card.id);
      const interactive = passing || playing;
      const labelParts = [cardName(card)];
      if (passing) labelParts.push(selected ? 'selected to pass' : 'tap to select for passing');
      else if (playing) labelParts.push(isLegal ? 'legal play' : 'cannot play now');
      const button = cardButton(card, { selected, label: labelParts.join(', ') });
      button.dataset.focusKey = `ht-card-${card.id}`;
      button.dataset.cardId = card.id;
      button.classList.add('ht-hand-card');
      if (passing) button.setAttribute('aria-pressed', selected ? 'true' : 'false');
      if (!interactive) button.disabled = true;
      if (passing) {
        if (hintPicks.has(card.id) && !selected) button.classList.add('is-hint');
      } else if (playing) {
        if (isLegal) button.classList.add('is-playable');
        else button.classList.add('is-unplayable');
        if (recommended && recommended.id === card.id) button.classList.add('is-hint');
      }
      if (interactive) button.addEventListener('click', () => handleHeartsCardClick(card));
      return button;
    });

    let tip = '';
    if (passing) tip = state.passSelection.length === 3 ? 'Ready — confirm your pass below.' : 'Tap cards to select them. Tap again to remove.';
    else if (playing) tip = 'Tap a highlighted card to play it.';
    const heads = [
      el('h2', { class: 'bots-panel-title', text: `Your hand · ${plural(state.hands[0].length, 'card')}` }),
      el('span', { class: 'ht-hand-tip', text: tip }),
    ];
    if (passing) heads.push(el('span', { class: 'ht-hand-progress', text: `${state.passSelection.length}/3 selected` }));

    return el('section', { class: 'ht-hand-panel', 'aria-label': `Your hand, ${plural(state.hands[0].length, 'card')}` },
      el('div', { class: 'bots-panel-head' }, heads),
      el('div', { class: 'ht-hand' }, cards)
    );
  }

  function buildResult() {
    if (state.phase !== 'handEnd' && state.phase !== 'gameEnd') return null;
    const result = state.handResult;
    if (!result) return null;
    const rows = [0, 1, 2, 3].map(seat => {
      const thisHand = result.moon >= 0
        ? (seat === result.moon ? '26 → 0 (moon)' : '+26')
        : `+${result.raw[seat]}`;
      return el('tr', { class: seat === 0 ? 'is-you' : '' },
        el('th', { scope: 'row', text: heartsShortScore(seat) }),
        el('td', { text: thisHand }),
        el('td', { text: String(state.scores[seat]) })
      );
    });
    const note = result.moon >= 0
      ? `${heartsName(result.moon)} took all 13 hearts and the queen of spades. Shooting the moon gives them 0 points and everyone else 26.`
      : 'Each heart is 1 point and the queen of spades is 13. Lowest total wins.';
    const actions = state.phase === 'handEnd'
      ? actionButton('Next hand', 'bots-btn bots-primary ht-next-hand', nextHand, { focusKey: 'ht-next-hand' })
      : el('p', { class: 'ht-result-note', text: 'Game over. Tap New game in the toolbar to play again.' });
    return el('section', { class: 'ht-result', 'aria-label': 'Hand score' },
      el('h2', { class: 'bots-panel-title', text: state.phase === 'gameEnd' ? 'Final score' : `Hand ${state.round} score` }),
      el('div', { class: 'ht-result-table-wrap' },
        el('table', { class: 'ht-result-table' },
          el('caption', { text: 'Points this hand and running totals' }),
          el('thead', {},
            el('tr', {},
              el('th', { scope: 'col', text: 'Player' }),
              el('th', { scope: 'col', text: 'This hand' }),
              el('th', { scope: 'col', text: 'Total' })
            )
          ),
          el('tbody', {}, rows)
        )
      ),
      el('p', { class: 'ht-result-note', text: note }),
      actions
    );
  }

  function buildLog() {
    if (state.log.length === 0) return null;
    return el('section', { class: 'bots-log-panel', 'aria-label': 'Recent moves' },
      el('h2', { class: 'bots-panel-title', text: 'Recent moves' }),
      el('ul', { class: 'bots-log' }, state.log.slice(-5).reverse().map(entry => el('li', { text: entry })))
    );
  }

  function build() {
    return [
      buildTop(),
      buildScoreboard(),
      state.phase === 'passing' ? null : el('div', { class: 'ht-table' },
        buildSeat(2, 'top'),
        buildSeat(1, 'left'),
        buildTrick(),
        buildSeat(3, 'right')
      ),
      buildResult(),
      buildHand(),
      buildPassPanel(),
      buildLog(),
    ];
  }

  // ---------------------------- Lifecycle ---------------------------------

  root = el('section', { class: 'bots-root ht-game', 'aria-label': 'Hearts game' });
  host.append(root);
  render = makeRenderer(root, build);

  function normalizeLoadedHearts(snapshot) {
    const next = { ...clone(snapshot), hint: false };
    next.scores = next.scores.map(value => (Number.isFinite(value) ? value : 0));
    next.handPoints = next.handPoints.map(value => (Number.isFinite(value) ? value : 0));
    next.undoStack = Array.isArray(next.undoStack) ? next.undoStack.filter(heartsIsValidCore).map(clone) : [];
    next.passSelection = Array.isArray(next.passSelection)
      ? next.passSelection.filter(id => next.hands[0].some(card => card.id === id))
      : [];
    next.log = Array.isArray(next.log) ? next.log.filter(item => typeof item === 'string').slice(-40) : [];
    next.turn = next.turn ?? null;
    next.leader = next.leader ?? null;
    next.hasActedThisTurn = Boolean(next.hasActedThisTurn);
    next.heartsBroken = Boolean(next.heartsBroken);
    next.firstTrick = Boolean(next.firstTrick);
    next.received = next.received ?? null;
    next.lastTrick = next.lastTrick ?? null;
    next.handResult = next.handResult ?? null;
    next.winner = next.winner ?? null;
    next.trick = Array.isArray(next.trick)
      ? next.trick.filter(play => play && [0, 1, 2, 3].includes(play.player) && isCard(play.card))
      : [];
    if (next.phase === 'passing' && next.passDirection === 'hold') {
      next.phase = 'playing';
      next.passSelection = [];
      next.turn = heartsFindTwoClubs(next);
      next.leader = next.turn;
      if (!next.message) next.message = 'No passing this round.';
    }
    if (next.phase === 'playing' && (next.turn === null || next.turn === undefined)) {
      next.turn = next.trick.length ? (next.trick[next.trick.length - 1].player + 1) % 4 : heartsFindTwoClubs(next);
    }
    return next;
  }

  const loaded = readLoaded(api);
  if (heartsIsValidSnapshot(loaded)) {
    state = normalizeLoadedHearts(loaded);
    terminalNotified = state.phase === 'gameEnd';
    if (state.phase === 'playing' && state.turn !== 0) {
      resolveHeartsBots();
      if (state.phase === 'playing' && state.turn === 0) {
        if (!/your turn|lead next/i.test(state.message)) state.message = `${state.message} Your turn.`.trim();
        state.hasActedThisTurn = false;
        state.hint = false;
        state.undoStack.push(coreSnapshot());
      }
      save();
      if (state.phase === 'gameEnd' && !terminalNotified) {
        terminalNotified = true;
        bridge.win(state.message);
      }
    }
    if (state.phase === 'passing' && state.undoStack.length === 0) pushTurnStart();
    if (state.phase === 'playing' && state.turn === 0 && state.undoStack.length === 0) pushTurnStart();
    if (!state.message) state.message = state.phase === 'passing' ? 'Select 3 cards to pass.' : 'Your turn.';
  } else {
    state = createFreshState(1, [0, 0, 0, 0]);
    startHand();
    terminalNotified = false;
    save();
  }

  const doNew = () => { if (!destroyed) newGame(); };
  const doUndo = () => { if (!destroyed) undoHearts(); };
  const doHint = () => { if (!destroyed) hintHearts(); };
  bridge.listen('new', doNew, unsubs);
  bridge.listen('undo', doUndo, unsubs);
  bridge.listen('hint', doHint, unsubs);

  render();
  bridge.announce(state.message);
  if (state.phase === 'gameEnd') terminalNotified = true;

  const stopDrag = installDrag(root, {
    cardSelector: '.ht-hand-card',
    canStart(card) {
      return Boolean(
        card.dataset.cardId &&
        state &&
        state.phase === 'playing' &&
        state.turn === 0 &&
        !card.disabled
      );
    },
    resolveTarget(hit) {
      const trick = hit.closest?.('[data-drop="trick"]');
      if (trick) return trick;
      return hit.closest?.('.ht-game') ?? null;
    },
    onDrop(card, target) {
      if (!card.isConnected || !target) return;
      if (state.phase !== 'playing' || state.turn !== 0) return;
      if (target.dataset.drop !== 'trick') {
        state.hint = false;
        feedback('invalid');
        state.message = 'Drag a card onto the trick to play it.';
        render();
        bridge.announce(state.message);
        return;
      }
      const cardData = state.hands[0].find(item => item.id === card.dataset.cardId);
      if (cardData) handleHeartsCardClick(cardData);
    },
  });

  return function cleanupHearts() {
    destroyed = true;
    stopDrag();
    for (const off of unsubs) {
      try { off(); } catch { /* ignore cleanup errors */ }
    }
    if (root?.parentNode) root.remove();
    root = null;
  };
}
