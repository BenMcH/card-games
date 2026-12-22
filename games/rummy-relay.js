import { deck, shuffle, cardButton, cardName, suits, rankLabel } from './cards.js';
import { feedback, installDrag } from './feedback.js?v=7';

const BOT_NAME = 'Remy';
const HAND_SIZE = 8;
const TARGET_CONTRACTS = 3;
const HISTORY_LIMIT = 40;
const SUIT_KEYS = ['S', 'H', 'D', 'C'];
const SUIT_ORDER = { S: 0, H: 1, C: 2, D: 3 };

export const CONTRACTS = Object.freeze([
  Object.freeze({
    id: 'stair',
    name: 'Suited Stair',
    short: '3-card run in one suit',
    detail: 'Three consecutive cards in one suit. Ace can be low (A-2-3) or high (Q-K-A).',
  }),
  Object.freeze({
    id: 'pairs',
    name: 'Twin Pairs',
    short: 'Two different pairs',
    detail: 'Two pairs of different ranks, four cards total.',
  }),
  Object.freeze({
    id: 'triple',
    name: 'Triple & Pair',
    short: 'Three of a rank + a pair',
    detail: 'Three cards of one rank plus two cards of a different rank.',
  }),
  Object.freeze({
    id: 'flush',
    name: 'Suit Five',
    short: 'Five cards of one suit',
    detail: 'Any five cards of the same suit.',
  }),
]);
const CONTRACT_BY_ID = Object.freeze(Object.fromEntries(CONTRACTS.map(contract => [contract.id, contract])));
const STAIR_WINDOWS = Object.freeze([
  [1, 2, 3], [2, 3, 4], [3, 4, 5], [4, 5, 6], [5, 6, 7], [6, 7, 8],
  [7, 8, 9], [8, 9, 10], [9, 10, 11], [10, 11, 12], [11, 12, 13], [12, 13, 1],
]);

export const rummyRelayRules = [
  'Rummy Relay is an original two-player game using one standard 52-card deck. You play against Remy, a computer opponent. Each deal gives both players eight cards. One more card starts the face-up discard pile, and the rest become the face-down stock. You go first in deal 1, and the starting player alternates each deal.',
  'Four contracts sit on a shared board, each available once: Suited Stair (three consecutive cards in one suit; Ace may be low as A-2-3 or high as Q-K-A), Twin Pairs (two pairs of different ranks), Triple & Pair (three cards of one rank plus two of another rank), and Suit Five (any five cards of one suit).',
  'On your turn, draw one card: either the top card of the stock or the top card of the discard pile. Then you may claim any open contract that your nine-card hand can complete. Claiming immediately wins the deal and uses any valid set of cards from your hand; the deal ends at once.',
  'If you do not claim a contract, discard one card from your hand, leaving eight cards. You may not discard the card you just took from the discard pile on that same turn.',
  'A claimed contract belongs to the player who claimed it and is closed to both players. The first player to own three contracts wins the match. If all four contracts are claimed and split 2–2, the match goes to a sudden-death deal: all four contracts reopen and the first claim wins the match.',
  'When the stock runs out and you draw from it, shuffle the discard pile except for its top card to make a new stock, leaving the top discard face up in place.',
  'Remy uses only her own hand and public information. She takes a discard that completes or clearly improves an open contract, claims an open contract as soon as her hand completes one, and otherwise discards to improve her remaining chances.',
  'Controls: tap the stock or top discard to draw. After drawing, tap Claim on a completed contract, or select a card and press Discard; you can also drag a card onto the discard pile. Undo steps back through your actions, Hint suggests a claim or discard, and New game starts a fresh match.',
];

/* ------------------------------------------------------------------ *
 * Card and contract helpers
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

function sortCards(cards) {
  return cards.slice().sort((a, b) => (SUIT_ORDER[a.suit] - SUIT_ORDER[b.suit]) || (a.rank - b.rank));
}

function groupBy(cards, key) {
  const groups = new Map();
  for (const card of cards) {
    const value = key(card);
    const list = groups.get(value) ?? [];
    list.push(card);
    groups.set(value, list);
  }
  return groups;
}

function findStair(hand) {
  for (const suit of SUIT_KEYS) {
    const byRank = new Map(hand.filter(card => card.suit === suit).map(card => [card.rank, card]));
    for (const window of STAIR_WINDOWS) {
      const combo = window.map(rank => byRank.get(rank));
      if (combo.every(Boolean)) return combo;
    }
  }
  return null;
}

function findPairs(hand) {
  const byRank = groupBy(hand, card => card.rank);
  const ranks = [...byRank.keys()].sort((a, b) => a - b);
  const paired = ranks.filter(rank => byRank.get(rank).length >= 2);
  if (paired.length < 2) return null;
  const first = byRank.get(paired[0]).slice(0, 2);
  const second = byRank.get(paired[1]).slice(0, 2);
  return [...first, ...second];
}

function findTriplePair(hand) {
  const byRank = groupBy(hand, card => card.rank);
  const ranks = [...byRank.keys()].sort((a, b) => a - b);
  for (const tripleRank of ranks) {
    if (byRank.get(tripleRank).length < 3) continue;
    for (const pairRank of ranks) {
      if (pairRank === tripleRank) continue;
      if (byRank.get(pairRank).length < 2) continue;
      return [...byRank.get(tripleRank).slice(0, 3), ...byRank.get(pairRank).slice(0, 2)];
    }
  }
  return null;
}

function findSuitFive(hand) {
  for (const suit of SUIT_KEYS) {
    const cards = hand.filter(card => card.suit === suit);
    if (cards.length >= 5) return cards.slice(0, 5);
  }
  return null;
}

/** Return one valid set of cards for the contract, or null when the hand lacks it. */
export function findContract(contractId, hand) {
  if (!Array.isArray(hand)) return null;
  if (contractId === 'stair') return findStair(hand);
  if (contractId === 'pairs') return findPairs(hand);
  if (contractId === 'triple') return findTriplePair(hand);
  if (contractId === 'flush') return findSuitFive(hand);
  return null;
}

function contractProgress(contractId, hand) {
  if (contractId === 'stair') {
    let best = 0;
    for (const suit of SUIT_KEYS) {
      const ranks = new Set(hand.filter(card => card.suit === suit).map(card => card.rank));
      for (const window of STAIR_WINDOWS) {
        let present = 0;
        for (const rank of window) if (ranks.has(rank)) present++;
        const score = present / 3;
        if (score > best) best = score;
      }
    }
    return best;
  }
  if (contractId === 'pairs') {
    const byRank = groupBy(hand, card => card.rank);
    const paired = [...byRank.values()].filter(cards => cards.length >= 2).length;
    if (paired >= 2) return 1;
    if (paired === 1) return 0.66 + Math.min(0.16, byRank.size * 0.015);
    return Math.min(0.28, byRank.size * 0.025);
  }
  if (contractId === 'triple') {
    const byRank = groupBy(hand, card => card.rank);
    let best = 0;
    for (const [rankA, cardsA] of byRank) {
      for (const [rankB, cardsB] of byRank) {
        if (rankA === rankB) continue;
        const score = Math.min(1, cardsA.length / 3) * 0.64 + Math.min(1, cardsB.length / 2) * 0.36;
        if (score > best) best = score;
      }
    }
    return best;
  }
  if (contractId === 'flush') {
    let best = 0;
    for (const suit of SUIT_KEYS) {
      const count = hand.filter(card => card.suit === suit).length;
      best = Math.max(best, Math.min(1, count / 5));
    }
    return best;
  }
  return 0;
}

function handPotential(hand, openIds) {
  let total = 0;
  for (const id of openIds) total += contractProgress(id, hand);
  return total;
}

function openContractIds(state) {
  return state.contracts.filter(contract => contract.ownedBy === null).map(contract => contract.id);
}

function contractScores(state) {
  const scores = { player: 0, bot: 0 };
  for (const contract of state.contracts) {
    if (contract.ownedBy === 'player') scores.player++;
    else if (contract.ownedBy === 'bot') scores.bot++;
  }
  return scores;
}

function chooseBotDraw(state) {
  const openIds = openContractIds(state);
  const top = state.discard[state.discard.length - 1];
  if (top) {
    const withTop = [...state.botHand, top];
    if (openIds.some(id => findContract(id, withTop))) return 'discard';
    const before = handPotential(state.botHand, openIds);
    const after = handPotential(withTop, openIds);
    if (after - before >= 0.2) return 'discard';
  }
  if (state.stock.length > 0 || state.discard.length > 1) return 'stock';
  if (top) return 'discard';
  return null;
}

function chooseBotDiscard(hand, takenId, openIds) {
  const candidates = hand.filter(card => card.id !== takenId);
  const pool = candidates.length ? candidates : hand;
  let best = null;
  let bestScore = -Infinity;
  for (const card of pool) {
    const remaining = hand.filter(item => item.id !== card.id);
    const score = handPotential(remaining, openIds);
    if (score > bestScore) {
      bestScore = score;
      best = card;
    }
  }
  return best;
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

function isValidState(state) {
  if (!state || typeof state !== 'object' || state.v !== 1 || state.game !== 'rummy-relay') return false;
  if (!['draw', 'act', 'dealOver', 'matchOver'].includes(state.phase)) return false;
  if (!['player', 'bot'].includes(state.turn)) return false;
  if (!['player', 'bot'].includes(state.starter)) return false;
  if (!Number.isInteger(state.round) || state.round < 1) return false;
  if (!isCardArray(state.playerHand) || !isCardArray(state.botHand)) return false;
  if (!isCardArray(state.stock) || !isCardArray(state.discard)) return false;
  if (state.takenId !== null && typeof state.takenId !== 'string') return false;
  if (state.drawnId !== null && typeof state.drawnId !== 'string') return false;
  if (typeof state.tiebreak !== 'boolean') return false;
  if (!Array.isArray(state.contracts) || state.contracts.length !== CONTRACTS.length) return false;
  const ids = new Set();
  for (const contract of state.contracts) {
    if (!contract || !CONTRACT_BY_ID[contract.id] || ids.has(contract.id)) return false;
    ids.add(contract.id);
    if (![null, 'player', 'bot'].includes(contract.ownedBy)) return false;
  }
  for (const { id } of CONTRACTS) if (!ids.has(id)) return false;

  if (state.phase === 'draw') {
    if (state.playerHand.length !== HAND_SIZE || state.botHand.length !== HAND_SIZE) return false;
  } else if (state.phase === 'act') {
    if (state.turn === 'player' && (state.playerHand.length !== HAND_SIZE + 1 || state.botHand.length !== HAND_SIZE)) return false;
    if (state.turn === 'bot' && (state.playerHand.length !== HAND_SIZE || state.botHand.length !== HAND_SIZE + 1)) return false;
  } else {
    const overHands = [state.playerHand.length, state.botHand.length].sort((a, b) => a - b);
    if (overHands[0] !== HAND_SIZE || overHands[1] !== HAND_SIZE + 1) return false;
  }

  if (state.phase === 'dealOver' || state.phase === 'matchOver') {
    const result = state.result;
    if (!result || typeof result !== 'object') return false;
    if (!['player', 'bot'].includes(result.winner)) return false;
    if (!CONTRACT_BY_ID[result.contractId]) return false;
    if (!Array.isArray(result.combo) || !result.combo.every(isCard)) return false;
    if (typeof result.headline !== 'string' || !Array.isArray(result.lines)) return false;
    if (state.phase === 'dealOver' && result.matchWinner) return false;
    if (state.phase === 'matchOver' && !['player', 'bot'].includes(result.matchWinner)) return false;
  } else if (state.result !== null && state.result !== undefined) {
    return false;
  }

  return allCardsUnique([...state.playerHand, ...state.botHand, ...state.stock, ...state.discard]);
}

/* ------------------------------------------------------------------ *
 * Mount
 * ------------------------------------------------------------------ */

export function mountRummyRelay(host, api = {}) {
  if (!host) throw new Error('mountRummyRelay requires a host element');
  const root = document.createElement('div');
  root.className = 'rr';
  root.tabIndex = -1;
  host.replaceChildren(root);

  let state = null;
  let history = [];
  let selectedId = null;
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
      console.warn('Rummy Relay save failed', error);
    }
  }

  function clearTimer() {
    if (timer !== null) {
      clearTimeout(timer);
      timer = null;
    }
  }

  function scheduleBot(delay = 620) {
    clearTimer();
    if (disposed) return;
    if (state.turn !== 'bot' || (state.phase !== 'draw' && state.phase !== 'act')) return;
    timer = setTimeout(botStep, delay);
  }

  function pushHistory() {
    history.push(clone(state));
    if (history.length > HISTORY_LIMIT) history.shift();
  }

  function isOver() {
    return state.phase === 'dealOver' || state.phase === 'matchOver';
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

  function dealCards(nextState, starter) {
    const cards = deck(1);
    nextState.playerHand = cards.splice(0, HAND_SIZE);
    nextState.botHand = cards.splice(0, HAND_SIZE);
    nextState.discard = [cards.splice(0, 1)[0]];
    nextState.stock = cards;
    nextState.takenId = null;
    nextState.drawnId = null;
    nextState.turn = starter;
    nextState.phase = 'draw';
    nextState.result = null;
  }

  function createMatch() {
    const nextState = {
      v: 1,
      game: 'rummy-relay',
      round: 1,
      starter: 'player',
      turn: 'player',
      phase: 'draw',
      playerHand: [],
      botHand: [],
      stock: [],
      discard: [],
      takenId: null,
      drawnId: null,
      contracts: CONTRACTS.map(contract => ({ id: contract.id, ownedBy: null })),
      tiebreak: false,
      result: null,
    };
    dealCards(nextState, 'player');
    return nextState;
  }

  function eligibleContracts(hand) {
    return openContractIds(state).filter(id => Boolean(findContract(id, hand)));
  }

  /* ----------------------------- Bot turn ---------------------------- */

  function botStep() {
    timer = null;
    if (disposed) return;
    if (state.turn !== 'bot') return;

    if (state.phase === 'draw') {
      const source = chooseBotDraw(state);
      if (!source) return;
      let card = null;
      if (source === 'discard') card = state.discard.pop() ?? null;
      else card = drawStockCard();
      if (!card) return;
      state.botHand.push(card);
      state.takenId = source === 'discard' ? card.id : null;
      state.drawnId = card.id;
      state.phase = 'act';
      save();
      render({ focusKey: 'root' });
      announce(source === 'discard'
        ? `${BOT_NAME} took ${cardText(card)} from the discard pile.`
        : `${BOT_NAME} drew from the stock.`);
      scheduleBot(640);
      return;
    }

    if (state.phase === 'act') {
      const claims = eligibleContracts(state.botHand);
      if (claims.length) {
        resolveClaim('bot', claims[0]);
        return;
      }
      const openIds = openContractIds(state);
      const discard = chooseBotDiscard(state.botHand, state.takenId, openIds);
      if (!discard) return;
      const index = state.botHand.findIndex(card => card.id === discard.id);
      if (index < 0) return;
      const [removed] = state.botHand.splice(index, 1);
      state.discard.push(removed);
      state.takenId = null;
      state.drawnId = null;
      state.turn = 'player';
      state.phase = 'draw';
      save();
      render({ focusKey: 'stock' });
      const top = state.discard[state.discard.length - 1];
      announce(`${BOT_NAME} discarded ${cardText(removed)}. Your turn: draw from the stock or take ${top ? cardText(top) : 'the discard'}.`);
    }
  }

  /* --------------------------- Claim resolution ---------------------- */

  function resolveClaim(who, contractId) {
    const hand = who === 'player' ? state.playerHand : state.botHand;
    const card = findContract(contractId, hand);
    if (!card) return false;
    const contract = state.contracts.find(item => item.id === contractId);
    if (!contract || contract.ownedBy !== null) return false;

    clearTimer();
    hint = null;
    selectedId = null;
    contract.ownedBy = who;
    const def = CONTRACT_BY_ID[contractId];
    const scores = contractScores(state);
    const allOwned = state.contracts.every(item => item.ownedBy !== null);
    const tiebreakNext = !state.tiebreak && allOwned && scores.player === 2 && scores.bot === 2;
    let matchWinner = null;
    if (state.tiebreak) matchWinner = who;
    else if (scores[who] >= TARGET_CONTRACTS) matchWinner = who;

    const name = who === 'player' ? 'You' : BOT_NAME;
    const verb = who === 'player' ? 'claim' : 'claims';
    const headline = `${name} ${verb} ${def.name} and win${who === 'player' ? '' : 's'} the deal!`;
    const lines = [
      `${def.detail} Cards used: ${card.map(cardText).join(' ')}.`,
      `Contracts: You ${scores.player} · ${BOT_NAME} ${scores.bot}. First to ${TARGET_CONTRACTS} wins.`,
    ];

    const result = {
      winner: who,
      contractId,
      combo: card,
      headline,
      lines,
      scores: { ...scores },
      matchWinner: null,
      matchText: null,
      tiebreakNext: false,
    };

    if (matchWinner) {
      const matchText = matchWinner === 'player'
        ? (state.tiebreak ? 'Sudden death! You make the first claim and win the match.' : `You win the match, ${scores.player} contracts to ${scores.bot}!`)
        : (state.tiebreak ? `${BOT_NAME} makes the first claim in sudden death and wins the match.` : `${BOT_NAME} wins the match, ${scores.bot} contracts to ${scores.player}.`);
      state.phase = 'matchOver';
      result.matchWinner = matchWinner;
      result.matchText = matchText;
      state.result = result;
      state.takenId = null;
      state.drawnId = null;
      feedback('win');
      save();
      render({ focusKey: 'result-action' });
      api.win?.(matchText);
      return true;
    }

    if (tiebreakNext) {
      result.tiebreakNext = true;
      result.lines.push('All four contracts are claimed at 2–2. The next deal is sudden death: every contract reopens and the first claim wins.');
    }
    state.phase = 'dealOver';
    state.result = result;
    state.takenId = null;
    state.drawnId = null;
    save();
    render({ focusKey: 'result-action' });
    announce(`${headline} Contracts: you ${scores.player}, ${BOT_NAME} ${scores.bot}.${tiebreakNext ? ' Sudden death is next.' : ''}`);
    return true;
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
    if (source === 'discard' && state.discard.length === 0) {
      feedback('invalid');
      announce('The discard pile is empty.');
      return;
    }
    pushHistory();
    clearTimer();
    hint = null;
    selectedId = null;
    const card = source === 'stock' ? drawStockCard() : state.discard.pop();
    if (!card) {
      history.pop();
      feedback('invalid');
      announce('No card is available to draw.');
      return;
    }
    state.playerHand.push(card);
    state.takenId = source === 'discard' ? card.id : null;
    state.drawnId = card.id;
    state.phase = 'act';
    feedback('draw');
    save();
    const sorted = sortCards(state.playerHand);
    render({ focusKey: farFirstFocus(sorted) });
    const claims = eligibleContracts(state.playerHand);
    const claimNote = claims.length
      ? ` You can claim ${claims.map(id => CONTRACT_BY_ID[id].name).join(' or ')}.`
      : '';
    announce(source === 'discard'
      ? `You took ${cardText(card)} from the discard pile. It must stay in your hand this turn.${claimNote || ' Select another card to discard.'}`
      : `You drew ${cardText(card)} from the stock.${claimNote || ' Select a card to discard.'}`);
  }

  function farFirstFocus(cards) {
    const first = cards[0];
    return first ? `card-${first.id}` : 'stock';
  }

  function selectCard(id) {
    if (state.turn !== 'player' || state.phase !== 'act') return;
    const card = state.playerHand.find(item => item.id === id);
    if (!card) return;
    if (card.id === state.takenId) {
      feedback('invalid');
      if (selectedId !== null) {
        selectedId = null;
        hint = null;
        render();
      }
      announce(`You can’t discard ${cardText(card)} because you just took it from the discard pile. Choose another card.`);
      return;
    }
    selectedId = selectedId === id ? null : id;
    hint = null;
    feedback('select');
    render();
    if (selectedId) {
      const claims = eligibleContracts(state.playerHand);
      const claimNote = claims.length ? ` You can also claim ${claims.map(item => CONTRACT_BY_ID[item].name).join(' or ')}.` : '';
      announce(`${cardName(card)} selected. Press Discard to discard it.${claimNote}`);
    } else {
      announce('Selection cleared. Choose a card to discard or claim a contract.');
    }
  }

  function playerClaim(contractId) {
    if (state.turn !== 'player' || state.phase !== 'act') {
      feedback('invalid');
      announce(`Wait for ${BOT_NAME} to finish her turn.`);
      return false;
    }
    const contract = state.contracts.find(item => item.id === contractId);
    if (!contract || contract.ownedBy !== null) {
      feedback('invalid');
      announce('That contract is no longer open.');
      return false;
    }
    if (!findContract(contractId, state.playerHand)) {
      feedback('invalid');
      announce(`Your hand does not complete ${CONTRACT_BY_ID[contractId].name}.`);
      return false;
    }
    pushHistory();
    return resolveClaim('player', contractId);
  }

  function playerDiscard() {
    if (state.turn !== 'player' || state.phase !== 'act') return false;
    const card = state.playerHand.find(item => item.id === selectedId);
    if (!card) {
      feedback('invalid');
      announce('Select a card from your hand first.');
      return false;
    }
    if (card.id === state.takenId) {
      feedback('invalid');
      announce(`You can’t discard ${cardText(card)} because you just took it from the discard pile. Choose another card.`);
      return false;
    }
    pushHistory();
    clearTimer();
    hint = null;
    state.playerHand = state.playerHand.filter(item => item.id !== card.id);
    state.discard.push(card);
    state.takenId = null;
    state.drawnId = null;
    selectedId = null;
    state.turn = 'bot';
    state.phase = 'draw';
    feedback('move');
    save();
    render({ focusKey: 'root' });
    announce(`You discarded ${cardText(card)}. ${BOT_NAME} is thinking.`);
    scheduleBot(650);
    return true;
  }

  function undo() {
    if (!history.length) {
      announce('Nothing to undo.');
      return;
    }
    clearTimer();
    hint = null;
    selectedId = null;
    state = history.pop();
    save();
    if (isOver()) {
      render({ focusKey: 'result-action' });
      announce('Undone.');
    } else if (state.turn === 'bot') {
      render({ focusKey: 'root' });
      announce('Undone.');
      scheduleBot();
    } else if (state.phase === 'act') {
      render({ focusKey: farFirstFocus(sortCards(state.playerHand)) });
      announce('Undone. You have your nine cards back. Claim a contract or discard a card.');
    } else {
      render({ focusKey: 'stock' });
      const top = state.discard[state.discard.length - 1];
      announce(`Undone. Draw from the stock or take ${top ? cardText(top) : 'the discard'}.`);
    }
  }

  function showHint() {
    if (isOver()) {
      announce(state.phase === 'matchOver'
        ? 'The match is over. Start a new match or use Undo.'
        : 'The deal is over. Choose Next deal, or Undo to step back.');
      return;
    }
    if (state.turn !== 'player') {
      announce(`Wait for ${BOT_NAME} to finish her turn.`);
      return;
    }
    const openIds = openContractIds(state);
    if (state.phase === 'draw') {
      const top = state.discard[state.discard.length - 1];
      if (top) {
        const withTop = [...state.playerHand, top];
        const completes = openIds.filter(id => findContract(id, withTop));
        if (completes.length) {
          hint = { type: 'pile', pile: 'discard' };
          render();
          announce(`Hint: take ${cardText(top)} from the discard pile — it completes ${completes.map(id => CONTRACT_BY_ID[id].name).join(' or ')}.`);
          return;
        }
        const before = handPotential(state.playerHand, openIds);
        const after = handPotential(withTop, openIds);
        if (after - before >= 0.2) {
          hint = { type: 'pile', pile: 'discard' };
          render();
          announce(`Hint: take ${cardText(top)} from the discard pile. It improves your open-contract chances.`);
          return;
        }
      }
      if (canDrawStock()) {
        hint = { type: 'pile', pile: 'stock' };
        render();
        announce('Hint: draw from the stock.');
      } else if (top) {
        hint = { type: 'pile', pile: 'discard' };
        render();
        announce(`Hint: take ${cardText(top)} from the discard pile; it is the only draw left.`);
      }
      return;
    }
    const claims = eligibleContracts(state.playerHand);
    if (claims.length) {
      hint = { type: 'claim', contractId: claims[0] };
      render();
      announce(`Hint: claim ${CONTRACT_BY_ID[claims[0]].name} to win this deal.`);
      return;
    }
    const choice = chooseBotDiscard(state.playerHand, state.takenId, openIds);
    if (!choice) {
      announce('No hint available.');
      return;
    }
    hint = { type: 'discard', cardId: choice.id };
    render();
    announce(`Hint: discard ${cardText(choice)}. Select it, then press Discard.`);
  }

  function newGame() {
    clearTimer();
    history = [];
    selectedId = null;
    hint = null;
    state = createMatch();
    api.begin?.();
    save();
    render({ focusKey: 'stock' });
    announce('New match. You go first in deal 1: draw from the stock or take the discard.');
  }

  function nextDeal() {
    if (state.phase !== 'dealOver') return;
    clearTimer();
    history = [];
    selectedId = null;
    hint = null;
    if (state.result?.tiebreakNext) {
      state.contracts.forEach(contract => { contract.ownedBy = null; });
      state.tiebreak = true;
    }
    const previousStarter = state.starter;
    state.starter = previousStarter === 'player' ? 'bot' : 'player';
    state.round += 1;
    dealCards(state, state.starter);
    save();
    render({ focusKey: state.turn === 'player' ? 'stock' : 'root' });
    announce(state.turn === 'player'
      ? `Deal ${state.round}.${state.tiebreak ? ' Sudden death: all four contracts are open and the first claim wins.' : ''} You go first. Draw from the stock or take the discard.`
      : `Deal ${state.round}.${state.tiebreak ? ' Sudden death: all four contracts are open and the first claim wins.' : ''} ${BOT_NAME} goes first.`);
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

  function renderBoard() {
    const scores = contractScores(state);
    const section = document.createElement('section');
    section.className = 'rr-board';
    section.setAttribute('aria-label', 'Contracts');

    const head = document.createElement('div');
    head.className = 'rr-board-head';
    const title = document.createElement('h2');
    title.className = 'rr-board-title';
    title.textContent = 'Contracts';
    const score = document.createElement('span');
    score.className = 'rr-score-chip';
    score.textContent = `You ${scores.player} · ${BOT_NAME} ${scores.bot} · first to ${TARGET_CONTRACTS}`;
    head.append(title, score);
    section.append(head);

    const list = document.createElement('div');
    list.className = 'rr-contracts';
    list.setAttribute('role', 'list');
    for (const def of CONTRACTS) {
      const owned = state.contracts.find(item => item.id === def.id)?.ownedBy ?? null;
      const tile = document.createElement('div');
      tile.className = 'rr-contract';
      tile.setAttribute('role', 'listitem');
      if (owned === 'player') tile.classList.add('is-yours');
      else if (owned === 'bot') tile.classList.add('is-bots');

      const name = document.createElement('strong');
      name.className = 'rr-contract-name';
      name.textContent = def.name;
      const requirement = document.createElement('span');
      requirement.className = 'rr-contract-req';
      requirement.textContent = def.short;
      const badge = document.createElement('span');
      badge.className = 'rr-contract-status';
      if (owned === 'player') badge.textContent = 'Yours';
      else if (owned === 'bot') badge.textContent = `${BOT_NAME}’s`;
      else badge.textContent = 'Open';
      tile.append(name, requirement, badge);
      list.append(tile);
    }
    section.append(list);

    if (state.tiebreak) {
      const note = document.createElement('p');
      note.className = 'rr-tiebreak-note';
      note.textContent = 'Sudden death: all four contracts are open — the first claim wins the match.';
      section.append(note);
    }
    return section;
  }

  function renderOpponent() {
    const scores = contractScores(state);
    const over = isOver();
    const section = document.createElement('section');
    section.className = 'rr-opponent';
    section.setAttribute('aria-label', `${BOT_NAME}, computer opponent`);

    const head = document.createElement('div');
    head.className = 'rr-head';
    const who = document.createElement('div');
    who.className = 'rr-who';
    const name = document.createElement('span');
    name.className = 'rr-name';
    name.textContent = BOT_NAME;
    const tag = document.createElement('span');
    tag.className = 'rr-tag';
    tag.textContent = 'Computer';
    who.append(name, tag);
    const count = document.createElement('span');
    count.className = 'rr-contract-count';
    count.textContent = `${plural(scores.bot, 'contract')}`;
    head.append(who, count);
    section.append(head);

    const hand = document.createElement('div');
    hand.className = 'rr-bot-hand';
    if (over) {
      hand.classList.add('rr-bot-reveal');
      hand.setAttribute('role', 'group');
      hand.setAttribute('aria-label', `${BOT_NAME}’s revealed hand`);
      const used = new Set((state.result?.winner === 'bot' ? state.result.combo : []).map(card => card.id));
      for (const card of sortCards(state.botHand)) {
        const claimed = used.has(card.id);
        const label = claimed ? `${cardName(card)}, part of the claimed contract` : undefined;
        const button = cardButton(card, { label });
        button.disabled = true;
        button.tabIndex = -1;
        button.classList.add('rr-bot-card');
        if (claimed) button.classList.add('rr-claim-card');
        hand.append(button);
      }
    } else {
      hand.setAttribute('role', 'img');
      hand.setAttribute('aria-label', `${BOT_NAME} has ${plural(state.botHand.length, 'card')}`);
      for (let i = 0; i < state.botHand.length; i++) {
        const back = document.createElement('span');
        back.className = 'playing-card card-back rr-back';
        back.setAttribute('aria-hidden', 'true');
        hand.append(back);
      }
    }
    section.append(hand);

    const note = document.createElement('p');
    note.className = 'rr-bot-note';
    if (over) {
      note.textContent = `${BOT_NAME} has ${plural(state.botHand.length, 'card')}.`;
    } else if (state.turn === 'bot' && state.phase === 'act') {
      note.textContent = state.takenId
        ? `${BOT_NAME} took a card from the discard pile and is choosing a claim or discard…`
        : `${BOT_NAME} drew a card and is choosing a claim or discard…`;
    } else if (state.turn === 'bot') {
      note.textContent = `${BOT_NAME} is thinking…`;
    } else {
      note.textContent = `${BOT_NAME} has ${plural(state.botHand.length, 'card')}.`;
    }
    section.append(note);
    return section;
  }

  function renderPile(kind) {
    const isStock = kind === 'stock';
    const playerTurn = state.turn === 'player' && !isOver();
    const drawPhase = state.phase === 'draw';
    const canDraw = playerTurn && drawPhase && (isStock ? canDrawStock() : state.discard.length > 0);
    const pile = document.createElement('div');
    pile.className = 'rr-pile';
    if (!isStock) pile.dataset.drop = 'discard';
    if (hint && hint.type === 'pile' && hint.pile === kind) pile.classList.add('is-hint');

    const stack = document.createElement('div');
    stack.className = 'rr-pile-stack';
    let button;
    if (isStock) {
      const refreshes = state.stock.length === 0 && state.discard.length > 1;
      button = cardButton({ rank: 1, suit: 'S' }, {
        faceDown: true,
        label: canDraw
          ? (refreshes
            ? `Draw from stock, reshuffle ${plural(state.discard.length - 1, 'discard card')}`
            : `Draw from stock, ${plural(state.stock.length, 'card')} remaining`)
          : `Stock pile, ${plural(state.stock.length, 'card')} remaining`,
      });
      button.dataset.action = 'draw-stock';
      button.dataset.focus = 'stock';
    } else {
      const top = state.discard.at(-1);
      if (top) {
        let label = `Discard pile top card, ${cardName(top)}`;
        if (canDraw) {
          label = `Take ${cardName(top)} from the discard pile`;
        } else if (playerTurn && state.phase === 'act' && selectedId) {
          label += ', drop selected card here to discard';
        }
        button = cardButton(top, { label });
        button.dataset.action = 'discard-pile';
        button.dataset.focus = 'discard';
      } else {
        button = makeButton('—', 'playing-card rr-empty', 'discard-pile', 'discard');
        button.setAttribute('aria-label', 'Discard pile empty');
      }
    }
    if (!isStock) {
      if (!(playerTurn && drawPhase && canDraw) && !(playerTurn && state.phase === 'act')) {
        button.disabled = true;
        button.tabIndex = -1;
      }
    } else if (!canDraw) {
      button.disabled = true;
      button.tabIndex = -1;
    }
    stack.append(button);
    pile.append(stack);

    const label = document.createElement('span');
    label.className = 'rr-pile-label';
    label.textContent = isStock ? `Stock · ${state.stock.length}` : `Discard · ${state.discard.length}`;
    pile.append(label);
    return pile;
  }

  function renderResult() {
    const result = state.result;
    const panel = document.createElement('div');
    panel.className = 'rr-result';
    panel.setAttribute('role', 'region');
    panel.setAttribute('aria-label', state.phase === 'matchOver' ? 'Match result' : 'Deal result');
    panel.dataset.focus = 'result-panel';
    if (result.matchWinner) {
      panel.classList.add(result.matchWinner === 'player' ? 'is-win' : 'is-loss');
    } else {
      panel.classList.add(result.winner === 'player' ? 'is-win' : 'is-loss');
    }

    if (result.matchText) {
      const banner = document.createElement('p');
      banner.className = 'rr-match-banner';
      banner.textContent = result.matchText;
      panel.append(banner);
    }

    const headline = document.createElement('h2');
    headline.className = 'rr-result-headline';
    headline.textContent = result.headline;
    panel.append(headline);

    const claimWrap = document.createElement('div');
    claimWrap.className = 'rr-claim-cards';
    claimWrap.setAttribute('role', 'group');
    claimWrap.setAttribute('aria-label', 'Cards used for the claimed contract');
    for (const card of result.combo || []) {
      const el = cardButton(card);
      el.disabled = true;
      el.tabIndex = -1;
      el.classList.add('rr-claim-card');
      claimWrap.append(el);
    }
    panel.append(claimWrap);

    for (const line of result.lines || []) {
      const p = document.createElement('p');
      p.className = 'rr-result-line';
      p.textContent = line;
      panel.append(p);
    }

    const scores = contractScores(state);
    const scoresLine = document.createElement('p');
    scoresLine.className = 'rr-result-scores';
    scoresLine.textContent = `Contracts: You ${scores.player} · ${BOT_NAME} ${scores.bot}${state.tiebreak ? ' · sudden death' : ` · first to ${TARGET_CONTRACTS}`}`;
    panel.append(scoresLine);

    const action = makeButton(
      state.phase === 'matchOver' ? 'New match' : 'Next deal',
      'rr-btn is-primary rr-result-action',
      state.phase === 'matchOver' ? 'new-match' : 'next-deal',
      'result-action',
    );
    panel.append(action);
    return panel;
  }

  function renderCenter() {
    const section = document.createElement('section');
    section.className = 'rr-center';
    section.setAttribute('aria-label', 'Draw piles and turn');
    if (isOver()) {
      section.append(renderResult());
      return section;
    }
    section.append(renderPile('stock'));

    const info = document.createElement('div');
    info.className = 'rr-turn-info';
    const badge = document.createElement('span');
    badge.className = 'rr-turn-badge';
    const prompt = document.createElement('p');
    prompt.className = 'rr-prompt';
    const round = document.createElement('span');
    round.className = 'rr-round';
    round.textContent = `Deal ${state.round} · ${state.tiebreak ? 'sudden death' : `first to ${TARGET_CONTRACTS}`}`;

    if (state.turn === 'player' && state.phase === 'draw') {
      const top = state.discard.at(-1);
      badge.textContent = 'Your turn';
      prompt.textContent = `Draw from the stock or take ${top ? cardText(top) : 'the discard'}.`;
    } else if (state.turn === 'player' && state.phase === 'act') {
      badge.textContent = 'Your turn';
      const claims = eligibleContracts(state.playerHand);
      prompt.textContent = claims.length
        ? `Claim ${claims.map(id => CONTRACT_BY_ID[id].name).join(' or ')} to win the deal, or discard a card.`
        : 'No open contract in your 9 cards. Select a card to discard.';
    } else if (state.turn === 'bot' && state.phase === 'act') {
      badge.textContent = `${BOT_NAME}’s turn`;
      badge.classList.add('is-bot');
      prompt.textContent = `${BOT_NAME} is choosing a claim or discard…`;
    } else {
      badge.textContent = `${BOT_NAME}’s turn`;
      badge.classList.add('is-bot');
      prompt.textContent = `${BOT_NAME} is thinking…`;
    }
    info.append(badge, prompt, round);
    section.append(info);
    section.append(renderPile('discard'));
    return section;
  }

  function renderYou() {
    const over = isOver();
    const playerTurn = state.turn === 'player' && !over;
    const scores = contractScores(state);
    const section = document.createElement('section');
    section.className = 'rr-you';
    section.setAttribute('aria-label', 'Your hand');

    const head = document.createElement('div');
    head.className = 'rr-head';
    const who = document.createElement('div');
    who.className = 'rr-who';
    const name = document.createElement('span');
    name.className = 'rr-name';
    name.textContent = 'You';
    who.append(name);
    const count = document.createElement('span');
    count.className = 'rr-contract-count';
    count.textContent = `${plural(scores.player, 'contract')}`;
    head.append(who, count);
    section.append(head);

    const summary = document.createElement('p');
    summary.className = 'rr-hand-summary';
    if (over) {
      summary.textContent = state.phase === 'matchOver'
        ? 'Match complete. Start a new match to play again.'
        : `Deal complete. ${state.result?.winner === 'player' ? 'You claimed the contract.' : `${BOT_NAME} claimed the contract.`}`;
    } else if (playerTurn && state.phase === 'act') {
      const selected = state.playerHand.find(card => card.id === selectedId);
      if (selected && selected.id === state.takenId) {
        summary.textContent = `You took ${cardText(selected)} from the discard pile — it must stay this turn.`;
      } else if (selected) {
        summary.textContent = `${cardName(selected)} selected. Press Discard, or claim an open contract.`;
      } else {
        const claims = eligibleContracts(state.playerHand);
        summary.textContent = claims.length
          ? `Your 9 cards complete ${claims.map(id => CONTRACT_BY_ID[id].name).join(' and ')}. Claim one or discard a card.`
          : 'Select a card from your hand to discard, or drag it to the discard pile.';
      }
    } else if (playerTurn && state.phase === 'draw') {
      summary.textContent = 'Draw a card to start your turn. Your hand has 8 cards.';
    } else {
      summary.textContent = `${BOT_NAME} is taking her turn. You have ${plural(state.playerHand.length, 'card')}.`;
    }
    section.append(summary);

    const hand = document.createElement('div');
    hand.className = 'rr-hand';
    hand.setAttribute('role', 'group');
    hand.setAttribute('aria-label', over ? 'Your final hand' : 'Your hand');
    const used = new Set((state.result?.winner === 'player' ? state.result.combo : []).map(card => card.id));
    for (const card of sortCards(state.playerHand)) {
      const selectable = playerTurn && state.phase === 'act';
      const selected = selectable && selectedId === card.id;
      const button = cardButton(card, { selected });
      const base = button.getAttribute('aria-label') || cardName(card);
      button.dataset.cardId = card.id;
      button.dataset.focus = `card-${card.id}`;
      if (selectable) {
        let label = base;
        if (card.id === state.takenId) {
          label += ', just taken from the discard pile, must stay this turn';
          button.classList.add('rr-locked');
        }
        if (card.id === state.drawnId) {
          label += ', just drawn';
          button.classList.add('rr-drawn');
        }
        if (selected) label += ', selected';
        if (hint && hint.type === 'discard' && hint.cardId === card.id && !selected) {
          label += ', suggested discard';
          button.classList.add('rr-hint');
        }
        button.setAttribute('aria-label', label);
        button.setAttribute('aria-pressed', selected ? 'true' : 'false');
        button.dataset.action = 'select-card';
      } else {
        button.disabled = true;
        button.tabIndex = -1;
        button.classList.add('is-static');
        if (over && used.has(card.id)) {
          button.classList.add('rr-claim-card');
          button.setAttribute('aria-label', `${base}, part of the claimed contract`);
        } else if (!over) {
          button.setAttribute('aria-label', `${base}, not selectable right now`);
        } else {
          button.setAttribute('aria-label', base);
        }
      }
      hand.append(button);
    }
    section.append(hand);

    if (!over && playerTurn && state.phase === 'act') {
      const actions = document.createElement('div');
      actions.className = 'rr-actions';
      actions.setAttribute('role', 'group');
      actions.setAttribute('aria-label', 'Turn actions');

      const claims = eligibleContracts(state.playerHand);
      if (claims.length) {
        const note = document.createElement('p');
        note.className = 'rr-action-note';
        note.textContent = 'Completed contract ready — claim it to win the deal:';
        actions.append(note);
        for (const contractId of claims) {
          const def = CONTRACT_BY_ID[contractId];
          const claim = makeButton(`Claim ${def.name}`, 'rr-btn is-primary', 'claim', `claim-${contractId}`);
          claim.dataset.contract = contractId;
          claim.setAttribute('aria-label', `Claim ${def.name}: ${def.detail}`);
          if (hint && hint.type === 'claim' && hint.contractId === contractId) claim.classList.add('is-hint');
          actions.append(claim);
        }
      }

      const selected = state.playerHand.find(card => card.id === selectedId);
      if (selected && selected.id === state.takenId) {
        const note = document.createElement('p');
        note.className = 'rr-action-note';
        note.textContent = 'Choose a different card. The card you took from the discard pile cannot be discarded this turn.';
        actions.append(note);
      } else if (selected) {
        const discard = makeButton(`Discard ${cardText(selected)}`, 'rr-btn' + (claims.length ? '' : ' is-primary'), 'discard', 'discard-action');
        discard.setAttribute('aria-label', `Discard ${cardText(selected)}, ${cardName(selected)}`);
        if (hint && hint.type === 'discard' && hint.cardId === selected.id) discard.classList.add('is-hint');
        actions.append(discard);
      } else if (!claims.length) {
        const note = document.createElement('p');
        note.className = 'rr-action-note';
        note.textContent = 'Select a card from your hand to discard. The card you just took from the discard pile stays this turn.';
        actions.append(note);
      }
      if (actions.childNodes.length) section.append(actions);
    }
    return section;
  }

  function render(options = {}) {
    if (disposed) return;
    const active = document.activeElement;
    const explicit = Object.prototype.hasOwnProperty.call(options, 'focusKey');
    const wanted = explicit
      ? options.focusKey
      : (active && root.contains(active) ? active.dataset.focus : undefined);

    if (selectedId && !(state.phase === 'act' && state.turn === 'player' && state.playerHand.some(card => card.id === selectedId))) {
      selectedId = null;
    }
    if (hint && isOver()) hint = null;

    const fragment = document.createDocumentFragment();
    fragment.append(renderBoard(), renderOpponent(), renderCenter(), renderYou());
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
      if (state.phase === 'draw' && state.turn === 'player') drawPlayer('discard');
      else if (state.phase === 'act' && state.turn === 'player') {
        if (selectedId) playerDiscard();
        else {
          feedback('invalid');
          announce('Select a card from your hand first, then tap the discard pile or press Discard.');
        }
      }
    } else if (action === 'select-card') selectCard(target.dataset.cardId);
    else if (action === 'claim') playerClaim(target.dataset.contract);
    else if (action === 'discard') playerDiscard();
    else if (action === 'next-deal') nextDeal();
    else if (action === 'new-match') newGame();
  }

  root.addEventListener('click', onClick);
  api.on?.('undo', undo);
  api.on?.('hint', showHint);
  api.on?.('new', newGame);

  const stopDrag = installDrag(root, {
    cardSelector: '.rr-hand .playing-card',
    canStart(card) {
      return Boolean(
        card.dataset.cardId &&
        state &&
        state.turn === 'player' &&
        state.phase === 'act' &&
        !card.disabled
      );
    },
    resolveTarget(hit) {
      const discard = hit?.closest?.('[data-drop="discard"]');
      if (discard) return discard;
      return hit?.closest?.('.rr') ?? null;
    },
    onDrop(card, target) {
      if (!card.isConnected || !target) return;
      if (state.turn !== 'player' || state.phase !== 'act') return;
      if (target.dataset.drop !== 'discard') {
        if (selectedId !== null) {
          selectedId = null;
          hint = null;
          render();
        }
        feedback('invalid');
        announce('Drag a card onto the discard pile to discard it.');
        return;
      }
      const cardData = state.playerHand.find(item => item.id === card.dataset.cardId);
      if (!cardData) return;
      selectedId = cardData.id;
      const ok = playerDiscard();
      if (!ok) {
        selectedId = null;
        hint = null;
        render();
      }
    },
  });

  /* ----------------------------- Lifecycle --------------------------- */

  function resume() {
    if (isOver()) {
      render({ focusKey: 'result-action' });
      if (state.phase === 'matchOver' && state.result?.matchText) {
        if (state.result.matchWinner === 'player') api.win?.(state.result.matchText);
        else announce(state.result.matchText);
      } else if (state.result?.headline) {
        announce(`${state.result.headline} Choose Next deal to continue.`);
      }
      return;
    }
    if (state.turn === 'player') {
      if (state.phase === 'act') {
        render({ focusKey: farFirstFocus(sortCards(state.playerHand)) });
        const claims = eligibleContracts(state.playerHand);
        announce(claims.length
          ? `Welcome back. You can claim ${claims.map(id => CONTRACT_BY_ID[id].name).join(' or ')}, or discard a card.`
          : 'Welcome back. Select a card to discard.');
      } else {
        const top = state.discard[state.discard.length - 1];
        render({ focusKey: 'stock' });
        announce(`Welcome back. Your turn: draw from the stock or take ${top ? cardText(top) : 'the discard'}.`);
      }
      return;
    }
    render({ focusKey: 'root' });
    announce(state.phase === 'act' ? `${BOT_NAME} is choosing a claim or discard.` : `${BOT_NAME} is thinking.`);
    scheduleBot(650);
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
    state.takenId = state.takenId ?? null;
    state.drawnId = state.drawnId ?? null;
    state.result = state.result ?? null;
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
