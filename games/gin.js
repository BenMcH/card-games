import { deck, cardButton, cardName, suits, rankLabel } from './cards.js';
import { feedback, installDrag } from './feedback.js?v=5';

export const ginRules = [
  'Gin Rummy is a two-player game. You play against Mia, a computer opponent. Each round uses one standard 52-card deck, and the first player to reach 100 points wins the match.',
  'Card values: aces count 1, number cards count their face value, and jacks, queens, and kings count 10.',
  'Each player is dealt 10 cards. One more card is turned face up to start the discard pile, and the rest become the face-down stock. You go first in round 1; the first player alternates each round.',
  'On your turn, draw one card: either the top card of the stock or the top card of the discard pile. Then discard one card from your hand, leaving 10 cards. You may not discard the same card you just took from the discard pile on that turn.',
  'A meld is a set of 3 or 4 cards of the same rank (one of each suit), or a run of 3 or more consecutive cards of the same suit. Aces are low only: A-2-3 is a valid run, but Q-K-A is not.',
  'Cards that do not fit into melds are deadwood. Your hand is always scored using the arrangement that gives it the least possible deadwood.',
  'After drawing, tap a card in your hand to select it as your discard. The panel shows how much deadwood the other 10 cards would have.',
  'Knocking: if the 10 cards left after your discard have 10 or less deadwood, you may knock instead of making an ordinary discard. Mia may then lay off her unmatched cards onto your melds to reduce her deadwood.',
  'Scoring a knock: if Mia still has more deadwood than you after layoffs, you score the difference. If her deadwood after layoffs is lower than yours, you are undercut: Mia scores the difference plus a 20-point undercut bonus. If the deadwoods are equal, you win the round but score 0 points.',
  'Going gin: if the 10 cards left after your discard are all in melds (0 deadwood), you go gin and score Mia’s deadwood plus a 25-point gin bonus. No layoffs are allowed against gin.',
  'If you draw the last card in the stock and do not knock or go gin, your discard ends the round. Compare both hands’ deadwood with no layoffs: the lower deadwood scores the difference, and equal deadwood is a wash with no points.',
  'Mia draws, discards, knocks, and goes gin using only her own hand and public information: face-up discards, pile sizes, and scores. She minimizes her deadwood, takes a discard when it immediately improves her hand, and generally knocks at 10 or less deadwood.',
  'Controls: tap the stock or face-up discard to draw. After drawing, tap a card to select it, then press Discard, Knock, or Go Gin. Every card and button works with Enter or Space and the Tab key.',
  'Undo steps back through your last move (and Mia’s reply). Hint suggests a draw or discard. New game starts a fresh match at 0–0.',
];

const TARGET_SCORE = 100;
const GIN_BONUS = 25;
const UNDERCUT_BONUS = 20;
const BOT_NAME = 'Mia';
const HISTORY_LIMIT = 30;
const SUIT_ORDER = { S: 0, H: 1, C: 2, D: 3 };

/* ------------------------------------------------------------------ *
 * Pure card, meld and scoring helpers
 * ------------------------------------------------------------------ */

export function cardValue(card) {
  return card.rank === 1 ? 1 : Math.min(card.rank, 10);
}

function cardLabel(card) {
  return `${rankLabel(card.rank)}${suits[card.suit]}`;
}

function sortCards(cards) {
  return cards.slice().sort((a, b) => (SUIT_ORDER[a.suit] - SUIT_ORDER[b.suit]) || (a.rank - b.rank));
}

function other(who) {
  return who === 'player' ? 'bot' : 'player';
}

function popcount(mask) {
  let count = 0;
  while (mask) { mask &= mask - 1; count++; }
  return count;
}

/**
 * Build every valid meld that can be made from the given cards and run the
 * exact maximum-covered-value DP over all subsets. With at most 11 cards the
 * subset table has at most 2048 entries.
 */
function buildMeldTable(cards) {
  const n = cards.length;
  const total = 1 << n;
  const values = cards.map(cardValue);
  const sumValue = new Int32Array(total);
  for (let mask = 1; mask < total; mask++) {
    const lsb = mask & -mask;
    const i = 31 - Math.clz32(lsb);
    sumValue[mask] = sumValue[mask ^ lsb] + values[i];
  }

  const melds = [];
  const meldsByIndex = Array.from({ length: n }, () => []);
  for (let mask = 0; mask < total; mask++) {
    const count = popcount(mask);
    if (count < 3) continue;
    const indices = [];
    for (let i = 0; i < n; i++) if (mask & (1 << i)) indices.push(i);
    let type = null;

    if (count <= 4) {
      const rank = cards[indices[0]].rank;
      if (indices.every(i => cards[i].rank === rank)) {
        const suitSet = new Set(indices.map(i => cards[i].suit));
        if (suitSet.size === count) type = 'set';
      }
    }
    if (!type) {
      const suit = cards[indices[0]].suit;
      if (indices.every(i => cards[i].suit === suit)) {
        const ranks = indices.map(i => cards[i].rank).sort((a, b) => a - b);
        let consecutive = true;
        for (let k = 1; k < ranks.length; k++) {
          if (ranks[k] !== ranks[k - 1] + 1) { consecutive = false; break; }
        }
        if (consecutive) type = 'run';
      }
    }

    if (type) {
      const meld = {
        mask,
        type,
        indices,
        value: sumValue[mask],
        cards: indices.map(i => cards[i]),
      };
      melds.push(meld);
      for (const i of indices) meldsByIndex[i].push(meld);
    }
  }
  return { cards, n, total, values, sumValue, melds, meldsByIndex };
}

function solveTable(table) {
  const { total, meldsByIndex } = table;
  const dp = new Int32Array(total);
  const choice = new Int32Array(total);
  for (let mask = 1; mask < total; mask++) {
    const lsb = mask & -mask;
    const i = 31 - Math.clz32(lsb);
    let best = dp[mask ^ lsb];
    let pick = 0;
    for (const meld of meldsByIndex[i]) {
      if ((meld.mask & mask) === meld.mask) {
        const candidate = meld.value + dp[mask ^ meld.mask];
        if (candidate > best) {
          best = candidate;
          pick = meld.mask;
        }
      }
    }
    dp[mask] = best;
    choice[mask] = pick;
  }
  return { dp, choice };
}

function meldsFromMask(table, mask) {
  const byMask = new Map(table.melds.map(meld => [meld.mask, meld]));
  const unwanted = [];
  let remaining = mask;
  while (remaining) {
    const pick = table.choice[remaining];
    if (pick) {
      const meld = byMask.get(pick);
      unwanted.push({ type: meld.type, cards: meld.cards });
      remaining ^= pick;
    } else {
      remaining ^= (remaining & -remaining);
    }
  }
  return unwanted;
}

const analysisCache = new Map();

function computeAnalysis(sorted) {
  if (!sorted.length) return { deadwood: 0, melds: [], deadwoodCards: [] };
  const table = buildMeldTable(sorted);
  const { dp, choice } = solveTable(table);
  const full = table.total - 1;
  const coveredValue = dp[full];
  const byMask = new Map(table.melds.map(meld => [meld.mask, meld]));

  const melds = [];
  let uncoveredMask = 0;
  let remaining = full;
  while (remaining) {
    const pick = choice[remaining];
    if (pick) {
      const meld = byMask.get(pick);
      melds.push({ type: meld.type, cards: meld.cards });
      remaining ^= pick;
    } else {
      const lsb = remaining & -remaining;
      uncoveredMask |= lsb;
      remaining ^= lsb;
    }
  }

  return {
    deadwood: table.sumValue[full] - coveredValue,
    melds,
    deadwoodCards: sorted.filter((_, i) => (uncoveredMask & (1 << i)) !== 0),
  };
}

/**
 * Exact meld search for up to 11 cards. Returns the minimum deadwood, the
 * melds in one arrangement that achieves it, and the unmatched cards.
 */
export function analyzeHand(cards) {
  const sorted = sortCards((cards || []).filter(Boolean));
  const key = sorted.map(card => `${card.suit}${card.rank}`).join(',');
  const cached = analysisCache.get(key);
  if (cached) return cached;
  const result = computeAnalysis(sorted);
  if (analysisCache.size > 1500) analysisCache.clear();
  analysisCache.set(key, result);
  return result;
}

function maxLayoff(defCards, remMask, knockerMelds) {
  const remCards = [];
  for (let i = 0; i < defCards.length; i++) {
    if (remMask & (1 << i)) remCards.push({ card: defCards[i], bit: 1 << i });
  }
  if (!remCards.length || !knockerMelds.length) return { value: 0, assignments: [] };

  const states = knockerMelds.map((meld, index) => {
    if (meld.type === 'set') {
      return { type: 'set', index, rank: meld.cards[0].rank, cards: meld.cards };
    }
    const ranks = meld.cards.map(card => card.rank).sort((a, b) => a - b);
    return {
      type: 'run',
      index,
      suit: meld.cards[0].suit,
      low: ranks[0],
      high: ranks[ranks.length - 1],
      cards: meld.cards,
    };
  });

  function optionsFor(state, usedMask) {
    const options = [];
    if (state.type === 'set') {
      if (state.cards.length >= 4) return options;
      const suitsUsed = new Set(state.cards.map(card => card.suit));
      for (const entry of remCards) {
        if (usedMask & entry.bit) continue;
        if (entry.card.rank !== state.rank || suitsUsed.has(entry.card.suit)) continue;
        options.push({ mask: entry.bit, value: cardValue(entry.card), cards: [entry.card] });
      }
      return options;
    }

    const left = [];
    for (let rank = state.low - 1; rank >= 1; rank--) {
      const entry = remCards.find(item => item.card.suit === state.suit && item.card.rank === rank);
      if (!entry) break;
      left.push(entry);
    }
    const right = [];
    for (let rank = state.high + 1; rank <= 13; rank++) {
      const entry = remCards.find(item => item.card.suit === state.suit && item.card.rank === rank);
      if (!entry) break;
      right.push(entry);
    }

    let leftMask = 0;
    let leftValue = 0;
    const leftCards = [];
    for (let l = 0; l <= left.length; l++) {
      if (l > 0) {
        const entry = left[l - 1];
        leftMask |= entry.bit;
        leftValue += cardValue(entry.card);
        leftCards.push(entry.card);
      }
      if (leftMask & usedMask) break;
      let rightMask = 0;
      let rightValue = 0;
      const rightCards = [];
      for (let r = 0; r <= right.length; r++) {
        if (r > 0) {
          const entry = right[r - 1];
          rightMask |= entry.bit;
          rightValue += cardValue(entry.card);
          rightCards.push(entry.card);
        }
        if (rightMask & usedMask) break;
        options.push({
          mask: leftMask | rightMask,
          value: leftValue + rightValue,
          cards: [...leftCards, ...rightCards],
        });
      }
    }
    return options;
  }

  const memo = new Map();
  function bestFrom(mi, usedMask) {
    if (mi === states.length) return 0;
    const key = `${mi}:${usedMask}`;
    if (memo.has(key)) return memo.get(key);
    let best = bestFrom(mi + 1, usedMask);
    for (const option of optionsFor(states[mi], usedMask)) {
      const candidate = option.value + bestFrom(mi + 1, usedMask | option.mask);
      if (candidate > best) best = candidate;
    }
    memo.set(key, best);
    return best;
  }

  const totalValue = bestFrom(0, 0);
  const assignments = [];
  let mi = 0;
  let usedMask = 0;
  let remaining = totalValue;
  while (mi < states.length) {
    const skipValue = bestFrom(mi + 1, usedMask);
    if (skipValue === remaining) { mi++; continue; }
    let chosen = null;
    for (const option of optionsFor(states[mi], usedMask)) {
      if (option.value + bestFrom(mi + 1, usedMask | option.mask) === remaining) {
        chosen = option;
        break;
      }
    }
    if (!chosen) { mi++; continue; }
    for (const card of chosen.cards) assignments.push({ meldIndex: states[mi].index, card });
    usedMask |= chosen.mask;
    remaining -= chosen.value;
    mi++;
  }

  return { value: totalValue, assignments };
}

/**
 * Defender's optimal result against a knocker's melds. The defender may
 * choose any fully-melded subset of their own hand, then lay off remaining
 * cards onto the knocker's sets (up to four cards) and runs (at either end).
 */
export function bestLayoff(defenderHand, knockerMelds) {
  const sorted = sortCards(defenderHand || []);
  const table = buildMeldTable(sorted);
  const { dp, choice } = solveTable(table);
  table.choice = choice;
  const full = table.total - 1;
  let best = null;

  for (let ownMask = 0; ownMask <= full; ownMask++) {
    if (dp[ownMask] !== table.sumValue[ownMask]) continue;
    const remMask = full ^ ownMask;
    const lay = maxLayoff(sorted, remMask, knockerMelds || []);
    const finalDeadwood = table.sumValue[full] - table.sumValue[ownMask] - lay.value;
    if (!best || finalDeadwood < best.finalDeadwood) {
      best = { ownMask, remMask, lay, finalDeadwood, initialDeadwood: table.sumValue[full] - table.sumValue[ownMask] };
    }
  }

  const ownMelds = meldsFromMask(table, best.ownMask);
  let remainingMask = best.remMask;
  for (const assignment of best.lay.assignments) {
    const index = sorted.findIndex(card => card.suit === assignment.card.suit && card.rank === assignment.card.rank);
    if (index >= 0) remainingMask &= ~(1 << index);
  }

  return {
    initialDeadwood: best.initialDeadwood,
    initialDeadwoodCards: sorted.filter((_, i) => (best.remMask & (1 << i)) !== 0),
    deadwood: best.finalDeadwood,
    deadwoodCards: sorted.filter((_, i) => (remainingMask & (1 << i)) !== 0),
    ownMelds,
    layoffs: best.lay.assignments,
  };
}

function potentialScore(cards) {
  let score = 0;
  for (let i = 0; i < cards.length; i++) {
    for (let j = i + 1; j < cards.length; j++) {
      const a = cards[i];
      const b = cards[j];
      if (a.rank === b.rank) {
        score += 2.2;
      } else if (a.suit === b.suit) {
        const gap = Math.abs(a.rank - b.rank);
        if (gap === 1) score += 2.4;
        else if (gap === 2) score += 1.2;
      }
    }
  }
  return score;
}

/**
 * Choose the discard from a hand (10 or 11 cards), ignoring `excludeId`.
 * Primary objective: lowest deadwood. Tie-break: most useful deadwood cards
 * (pairs and near-runs) so the next draw is more likely to help.
 */
export function bestDiscard(hand, excludeId = null) {
  let best = null;
  for (const card of hand) {
    if (excludeId && card.id === excludeId) continue;
    const remaining = hand.filter(item => item !== card);
    const analysis = analyzeHand(remaining);
    const potential = potentialScore(analysis.deadwoodCards);
    const better = !best
      || analysis.deadwood < best.deadwood
      || (analysis.deadwood === best.deadwood && potential > best.potential + 1e-9);
    if (better) {
      best = { discard: card, remaining, analysis, deadwood: analysis.deadwood, potential };
    }
  }
  return best;
}

/**
 * Bot draw decision. Uses only its own hand and public information:
 * { topDiscard, discardCount, stockCount, scores, target, round }.
 * Returns 'discard' to take the top discard or 'stock' to draw face down.
 */
export function decideBotDraw(hand, publicInfo = {}) {
  const top = publicInfo && publicInfo.topDiscard;
  if (!top) return 'stock';
  const current = analyzeHand(hand).deadwood;
  const choice = bestDiscard([...hand, top], top.id);
  return choice && choice.deadwood < current ? 'discard' : 'stock';
}

/**
 * Bot turn plan using only its own 11 cards and public info. `takenId` is the
 * card the bot just took from the discard pile (which it must keep this turn).
 */
export function decideBotAction(hand, publicInfo = {}, takenId = null) {
  const choice = bestDiscard(hand, takenId);
  if (!choice) return null;
  const dead = choice.deadwood;
  const stockCount = Number.isFinite(publicInfo?.stockCount) ? publicInfo.stockCount : 0;
  let knock = false;
  if (dead === 0) {
    knock = true;
  } else if (dead <= 10) {
    knock = true;
    // With a borderline knock, plenty of stock left, and real room to improve,
    // keep playing instead of locking in a risky 8-10 deadwood knock.
    if (dead >= 8 && stockCount > 20 && choice.potential >= 4) knock = false;
  }
  return {
    discard: choice.discard,
    knock,
    gin: dead === 0,
    deadwood: dead,
    potential: choice.potential,
  };
}

/* ------------------------------------------------------------------ *
 * State helpers
 * ------------------------------------------------------------------ */

function deepClone(value) {
  return JSON.parse(JSON.stringify(value));
}

function createMatchState() {
  const state = {
    v: 1,
    round: 1,
    starter: 'player',
    target: TARGET_SCORE,
    scores: { player: 0, bot: 0 },
    turn: 'player',
    phase: 'draw',
    playerHand: [],
    botHand: [],
    stock: [],
    discard: [],
    takenId: null,
    drawnId: null,
    botDrawnFrom: null,
    botTookCard: null,
    roundResult: null,
    matchWinner: null,
  };
  dealRound(state);
  return state;
}

function dealRound(state) {
  const cards = deck(1);
  state.playerHand = cards.slice(0, 10);
  state.botHand = cards.slice(10, 20);
  state.discard = [cards[20]];
  state.stock = cards.slice(21);
  state.takenId = null;
  state.drawnId = null;
  state.botDrawnFrom = null;
  state.botTookCard = null;
  state.roundResult = null;
  state.matchWinner = null;
  state.turn = state.starter;
  state.phase = 'draw';
}

function isCard(card) {
  return Boolean(card)
    && typeof card === 'object'
    && typeof card.id === 'string'
    && Number.isInteger(card.rank) && card.rank >= 1 && card.rank <= 13
    && typeof card.suit === 'string' && Object.prototype.hasOwnProperty.call(suits, card.suit);
}

function isValidState(state) {
  if (!state || typeof state !== 'object' || state.v !== 1) return false;
  if (!Number.isInteger(state.round) || state.round < 1) return false;
  if (!['player', 'bot'].includes(state.turn)) return false;
  if (!['draw', 'act', 'roundOver', 'matchOver'].includes(state.phase)) return false;
  if (!Number.isFinite(state.target) || state.target <= 0) return false;
  if (!state.scores || !Number.isFinite(state.scores.player) || !Number.isFinite(state.scores.bot)) return false;
  if (!Array.isArray(state.playerHand) || !Array.isArray(state.botHand)) return false;
  if (!Array.isArray(state.stock) || !Array.isArray(state.discard)) return false;
  if (state.discard.length === 0 && state.phase !== 'act') return false;
  if (!state.playerHand.every(isCard) || !state.botHand.every(isCard)) return false;
  if (!state.stock.every(isCard) || !state.discard.every(isCard)) return false;
  const over = state.phase === 'roundOver' || state.phase === 'matchOver';
  const playerExpected = state.phase === 'act' && state.turn === 'player' ? 11 : 10;
  const botExpected = state.phase === 'act' && state.turn === 'bot' ? 11 : 10;
  if (state.playerHand.length !== playerExpected || state.botHand.length !== botExpected) return false;
  if (over) {
    const result = state.roundResult;
    if (!result || typeof result !== 'object' || !result.breakdown || !result.points) return false;
    if (!result.breakdown.player || !result.breakdown.bot) return false;
    if (typeof result.headline !== 'string') return false;
    if (state.phase === 'matchOver' && !['player', 'bot'].includes(state.matchWinner)) return false;
  }
  return true;
}

/* ------------------------------------------------------------------ *
 * Mount
 * ------------------------------------------------------------------ */

export function mountGin(host, api) {
  const root = document.createElement('div');
  root.className = 'gin';
  root.tabIndex = -1;
  host.replaceChildren(root);

  let state;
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
      api.save?.(deepClone(state));
    } catch (error) {
      console.warn('Gin save failed', error);
    }
  }

  function clearTimer() {
    if (timer !== null) {
      clearTimeout(timer);
      timer = null;
    }
  }

  function scheduleBot(delay = 750) {
    clearTimer();
    if (disposed) return;
    if (state.turn !== 'bot' || (state.phase !== 'draw' && state.phase !== 'act')) return;
    timer = setTimeout(botStep, delay);
  }

  function pushHistory() {
    history.push(deepClone(state));
    if (history.length > HISTORY_LIMIT) history.shift();
  }

  function isOver() {
    return state.phase === 'roundOver' || state.phase === 'matchOver';
  }

  function publicInfo() {
    return {
      round: state.round,
      target: state.target,
      scores: { ...state.scores },
      stockCount: state.stock.length,
      discardCount: state.discard.length,
      topDiscard: state.discard.length ? state.discard[state.discard.length - 1] : null,
      playerCardCount: state.playerHand.length,
    };
  }

  function getPreview() {
    if (state.turn !== 'player' || state.phase !== 'act' || !selectedId) return null;
    const card = state.playerHand.find(item => item.id === selectedId);
    if (!card) return null;
    const remaining = state.playerHand.filter(item => item.id !== card.id);
    const analysis = analyzeHand(remaining);
    return {
      card,
      remaining,
      analysis,
      deadwood: analysis.deadwood,
      locked: card.id === state.takenId,
    };
  }

  /* ---------------------------- Bot turn ---------------------------- */

  function botStep() {
    timer = null;
    if (disposed) return;
    if (state.turn !== 'bot' || (state.phase !== 'draw' && state.phase !== 'act')) return;

    if (state.phase === 'draw') {
      const plan = decideBotDraw(state.botHand, publicInfo());
      let card = null;
      let from = 'stock';
      if (plan === 'discard' && state.discard.length) {
        card = state.discard.pop();
        from = 'discard';
      } else if (state.stock.length) {
        card = state.stock.pop();
      } else if (state.discard.length) {
        card = state.discard.pop();
        from = 'discard';
      }
      if (!card) {
        resolveStock();
        return;
      }
      state.botHand.push(card);
      state.takenId = from === 'discard' ? card.id : null;
      state.botDrawnFrom = from;
      state.botTookCard = from === 'discard' ? card : null;
      state.phase = 'act';
      save();
      render();
      announce(from === 'discard'
        ? `${BOT_NAME} took ${cardLabel(card)} from the discard pile.`
        : `${BOT_NAME} drew from the stock.`);
      scheduleBot(800);
      return;
    }

    let plan = decideBotAction(state.botHand, publicInfo(), state.takenId);
    if (!plan || !plan.discard) {
      // Defensive fallback; should not happen with a valid 11-card hand.
      const fallback = state.botHand[state.botHand.length - 1];
      plan = { discard: fallback, knock: false };
    }
    const index = state.botHand.findIndex(card => card.id === plan.discard.id);
    if (index < 0) {
      resolveStock();
      return;
    }
    const [discarded] = state.botHand.splice(index, 1);
    state.discard.push(discarded);
    state.takenId = null;
    state.botDrawnFrom = null;
    state.botTookCard = null;

    if (plan.knock && analyzeHand(state.botHand).deadwood <= 10) {
      resolveKnock('bot');
      return;
    }
    if (state.stock.length === 0) {
      resolveStock();
      return;
    }

    state.turn = 'player';
    state.phase = 'draw';
    save();
    render({ focusKey: 'stock' });
    const top = state.discard[state.discard.length - 1];
    announce(`${BOT_NAME} discarded ${cardLabel(discarded)}. Your turn: draw from the stock or take ${top ? cardLabel(top) : 'the discard'}.`);
  }

  /* --------------------------- Round ending -------------------------- */

  function finishRound(result) {
    clearTimer();
    state.roundResult = result;
    state.botDrawnFrom = null;
    state.botTookCard = null;
    state.takenId = null;
    state.drawnId = null;
    state.scores = {
      player: state.scores.player + (result.points.player || 0),
      bot: state.scores.bot + (result.points.bot || 0),
    };
    result.scores = { ...state.scores };

    let matchWinner = null;
    if (state.scores.player >= state.target || state.scores.bot >= state.target) {
      if (state.scores.player === state.scores.bot) matchWinner = result.winner || 'player';
      else matchWinner = state.scores.player > state.scores.bot ? 'player' : 'bot';
    }
    state.matchWinner = matchWinner;
    if (matchWinner) {
      state.phase = 'matchOver';
      result.match = {
        winner: matchWinner,
        text: matchWinner === 'player'
          ? `You win the match, ${state.scores.player} to ${state.scores.bot}!`
          : `${BOT_NAME} wins the match, ${state.scores.bot} to ${state.scores.player}.`,
      };
    } else {
      state.phase = 'roundOver';
      result.match = null;
    }

    selectedId = null;
    hint = null;
    save();
    render({ focusKey: 'result-action' });

    if (result.match) {
      if (matchWinner === 'player') api.win?.(result.match.text);
      else announce(result.match.text);
    } else {
      announce(`${result.headline} Scores: you ${state.scores.player}, ${BOT_NAME} ${state.scores.bot}. Choose Next round to continue.`);
    }
  }

  function resolveKnock(knocker) {
    const defender = other(knocker);
    const knockerCards = state[`${knocker}Hand`];
    const defenderCards = state[`${defender}Hand`];
    const knockerAnalysis = analyzeHand(knockerCards);
    const knockerDeadwood = knockerAnalysis.deadwood;
    const points = { player: 0, bot: 0 };
    const breakdown = {};
    let winner;
    let kind;
    let headline;
    const lines = [];
    const knockerName = knocker === 'player' ? 'You' : BOT_NAME;
    const defenderName = defender === 'player' ? 'You' : BOT_NAME;
    const knockerPossessive = knocker === 'player' ? 'your' : `${BOT_NAME}’s`;

    if (knockerDeadwood === 0) {
      kind = 'gin';
      winner = knocker;
      const defenderAnalysis = analyzeHand(defenderCards);
      const defenderDeadwood = defenderAnalysis.deadwood;
      points[knocker] = defenderDeadwood + GIN_BONUS;
      breakdown[knocker] = {
        melds: knockerAnalysis.melds,
        deadwoodCards: knockerAnalysis.deadwoodCards,
        deadwood: 0,
        layoffs: [],
      };
      breakdown[defender] = {
        melds: defenderAnalysis.melds,
        deadwoodCards: defenderAnalysis.deadwoodCards,
        deadwood: defenderDeadwood,
        layoffs: [],
      };
      headline = knocker === 'player'
        ? `Gin! You win the round for ${points.player} points.`
        : `${BOT_NAME} goes gin and wins the round for ${points.bot} points.`;
      lines.push(`${knockerName} went gin with all 10 cards in melds. ${defenderName} had ${defenderDeadwood} deadwood. No layoffs are allowed against gin.`);
      lines.push(`Scoring: ${defenderDeadwood} deadwood + ${GIN_BONUS} gin bonus = ${points[knocker]} points.`);
    } else {
      const lay = bestLayoff(defenderCards, knockerAnalysis.melds);
      const initial = lay.initialDeadwood;
      const final = lay.deadwood;
      breakdown[knocker] = {
        melds: knockerAnalysis.melds,
        deadwoodCards: knockerAnalysis.deadwoodCards,
        deadwood: knockerDeadwood,
        layoffs: [],
      };
      breakdown[defender] = {
        melds: lay.ownMelds,
        deadwoodCards: lay.deadwoodCards,
        deadwood: final,
        layoffs: lay.layoffs,
        initialDeadwood: initial,
        initialDeadwoodCards: lay.initialDeadwoodCards,
      };

      const knockLine = `${knockerName} knocked with ${knockerDeadwood} deadwood. ${defenderName} had ${final} deadwood${lay.layoffs.length ? ` after layoffs (${initial} before layoffs)` : ''}.`;
      const layLine = lay.layoffs.length
        ? `${defenderName} laid off ${lay.layoffs.map(item => cardLabel(item.card)).join(' ')} onto ${knockerPossessive} melds, cutting deadwood from ${initial} to ${final}.`
        : null;

      if (final < knockerDeadwood) {
        kind = 'undercut';
        winner = defender;
        points[defender] = knockerDeadwood - final + UNDERCUT_BONUS;
        headline = defender === 'player'
          ? `Undercut! You win the round for ${points.player} points.`
          : `${BOT_NAME} undercuts you and wins the round for ${points.bot} points.`;
        lines.push(knockLine);
        if (layLine) lines.push(layLine);
        lines.push(`Scoring: ${knockerDeadwood} − ${final} + ${UNDERCUT_BONUS} undercut bonus = ${points[defender]} points.`);
      } else {
        kind = 'knock';
        winner = knocker;
        points[knocker] = final - knockerDeadwood;
        if (points[knocker] > 0) {
          headline = knocker === 'player'
            ? `You win the round for ${points.player} points.`
            : `${BOT_NAME} wins the round for ${points.bot} points.`;
        } else {
          headline = knocker === 'player'
            ? 'You win the round, but deadwood is level so no points are scored.'
            : `${BOT_NAME} wins the round, but deadwood is level so no points are scored.`;
        }
        lines.push(knockLine);
        if (layLine) lines.push(layLine);
        lines.push(`Scoring: ${final} − ${knockerDeadwood} = ${points[knocker]} points.`);
      }
    }

    finishRound({ kind, winner, knocker, points, breakdown, headline, lines });
  }

  function resolveStock() {
    const playerAnalysis = analyzeHand(state.playerHand);
    const botAnalysis = analyzeHand(state.botHand);
    const playerDeadwood = playerAnalysis.deadwood;
    const botDeadwood = botAnalysis.deadwood;
    const points = { player: 0, bot: 0 };
    let winner = null;
    let headline;
    const lines = [];

    if (playerDeadwood < botDeadwood) {
      winner = 'player';
      points.player = botDeadwood - playerDeadwood;
      headline = `Stock empty. You win the round for ${points.player} points.`;
    } else if (botDeadwood < playerDeadwood) {
      winner = 'bot';
      points.bot = playerDeadwood - botDeadwood;
      headline = `Stock empty. ${BOT_NAME} wins the round for ${points.bot} points.`;
    } else {
      headline = 'Stock empty — wash. No points scored.';
    }

    lines.push(`Deadwood: you ${playerDeadwood}, ${BOT_NAME} ${botDeadwood}. No layoffs are allowed when the stock runs out.`);
    if (winner) {
      const difference = winner === 'player' ? points.player : points.bot;
      lines.push(`Scoring: ${Math.max(playerDeadwood, botDeadwood)} − ${Math.min(playerDeadwood, botDeadwood)} = ${difference} points.`);
    } else {
      lines.push('Both players have the same deadwood, so the round is a wash.');
    }

    const breakdown = {
      player: { melds: playerAnalysis.melds, deadwoodCards: playerAnalysis.deadwoodCards, deadwood: playerDeadwood, layoffs: [] },
      bot: { melds: botAnalysis.melds, deadwoodCards: botAnalysis.deadwoodCards, deadwood: botDeadwood, layoffs: [] },
    };
    finishRound({ kind: winner ? 'stock' : 'wash', winner, knocker: null, points, breakdown, headline, lines });
  }

  /* --------------------------- Player actions ------------------------ */

  function drawPlayer(source) {
    if (state.turn !== 'player' || state.phase !== 'draw') {
      feedback('invalid');
      announce(`Wait for ${BOT_NAME} to finish her turn.`);
      return;
    }
    let from = source;
    if (from === 'stock' && !state.stock.length) from = state.discard.length ? 'discard' : null;
    if (from === 'discard' && !state.discard.length) from = state.stock.length ? 'stock' : null;
    if (!from) {
      feedback('invalid');
      announce('No cards are left to draw.');
      return;
    }

    pushHistory();
    clearTimer();
    let card;
    if (from === 'stock') {
      card = state.stock.pop();
      state.takenId = null;
    } else {
      card = state.discard.pop();
      state.takenId = card.id;
    }
    state.playerHand.push(card);
    state.drawnId = card.id;
    state.phase = 'act';
    selectedId = null;
    hint = null;
    feedback('draw');
    save();

    const first = sortCards(state.playerHand)[0];
    render({ focusKey: first ? `card-${first.id}` : 'root' });
    announce(from === 'stock'
      ? `You drew ${cardLabel(card)} from the stock. Select a card to discard.`
      : `You took ${cardLabel(card)} from the discard pile. Select another card to discard; ${cardLabel(card)} must stay in your hand this turn.`);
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
      announce(`You can’t discard ${cardLabel(card)} because you just took it from the discard pile. Choose another card.`);
      return;
    }
    selectedId = selectedId === id ? null : id;
    hint = null;
    feedback('select');
    render();
    if (selectedId) {
      const preview = getPreview();
      if (preview) {
        const deadwood = preview.analysis.deadwood;
        if (deadwood === 0) announce(`${cardLabel(card)} selected. Discarding it leaves 0 deadwood — you can go gin.`);
        else if (deadwood <= 10) announce(`${cardLabel(card)} selected. Discarding it leaves ${deadwood} deadwood — you can knock.`);
        else announce(`${cardLabel(card)} selected. Discarding it leaves ${deadwood} deadwood.`);
      }
    } else {
      announce('Selection cleared. Choose a card to discard.');
    }
  }

  function playerDiscard(knock) {
    if (state.turn !== 'player' || state.phase !== 'act') return false;
    const card = state.playerHand.find(item => item.id === selectedId);
    if (!card) {
      feedback('invalid');
      announce('Select a card from your hand first.');
      return false;
    }
    if (card.id === state.takenId) {
      feedback('invalid');
      announce(`You can’t discard ${cardLabel(card)} because you just took it from the discard pile. Choose another card.`);
      return false;
    }
    const remaining = state.playerHand.filter(item => item.id !== card.id);
    const analysis = analyzeHand(remaining);
    if (knock && analysis.deadwood > 10) {
      feedback('invalid');
      announce(`You need 10 or less deadwood to knock. Discarding ${cardLabel(card)} leaves ${analysis.deadwood}.`);
      return false;
    }

    pushHistory();
    clearTimer();
    state.playerHand = remaining;
    state.discard.push(card);
    state.drawnId = null;
    state.takenId = null;
    state.botDrawnFrom = null;
    state.botTookCard = null;
    selectedId = null;
    hint = null;
    feedback('move');

    if (knock) {
      resolveKnock('player');
      return true;
    }
    if (state.stock.length === 0) {
      resolveStock();
      return true;
    }

    state.turn = 'bot';
    state.phase = 'draw';
    save();
    render({ focusKey: 'root' });
    announce(`You discarded ${cardLabel(card)}. ${BOT_NAME} is thinking.`);
    scheduleBot(700);
    return true;
  }

  function undo() {
    if (!history.length) {
      announce('Nothing to undo.');
      return;
    }
    clearTimer();
    hint = null;
    state = history.pop();
    selectedId = null;
    save();
    if (state.turn === 'player' && state.phase === 'act') {
      const first = sortCards(state.playerHand)[0];
      render({ focusKey: first ? `card-${first.id}` : 'stock' });
      announce('Undone. You have your 11 cards back. Select a card to discard.');
    } else if (state.turn === 'player' && state.phase === 'draw') {
      const top = state.discard[state.discard.length - 1];
      render({ focusKey: 'stock' });
      announce(`Undone. Draw from the stock or take ${top ? cardLabel(top) : 'the discard'}.`);
    } else {
      render({ focusKey: 'root' });
      if (state.turn === 'bot' && (state.phase === 'draw' || state.phase === 'act')) {
        announce('Undone.');
        scheduleBot();
      } else {
        announce('Undone.');
      }
    }
  }

  function showHint() {
    if (isOver()) {
      if (state.phase === 'matchOver') announce('The match is over. Choose New match, Undo, or start a new game.');
      else announce('The round is over. Choose Next round, or Undo to try a different final move.');
      return;
    }
    if (state.turn !== 'player') {
      announce(`Wait for ${BOT_NAME} to finish her turn.`);
      return;
    }
    if (state.phase === 'draw') {
      const hand = state.playerHand;
      const top = state.discard[state.discard.length - 1];
      const current = analyzeHand(hand).deadwood;
      const take = top ? bestDiscard([...hand, top], top.id) : null;
      if (top && take && take.deadwood < current) {
        hint = { pile: 'discard' };
        render();
        announce(`Hint: take ${cardLabel(top)} from the discard pile. It lowers your best deadwood from ${current} to ${take.deadwood}.`);
      } else {
        hint = { pile: 'stock' };
        render();
        announce(`Hint: draw from the stock.${top ? ` Taking ${cardLabel(top)} wouldn’t lower your ${current} deadwood.` : ''}`);
      }
      return;
    }
    if (state.phase === 'act') {
      const choice = bestDiscard(state.playerHand, state.takenId);
      if (!choice) {
        announce('No hint available.');
        return;
      }
      hint = { cardId: choice.discard.id };
      render();
      const deadwood = choice.analysis.deadwood;
      if (deadwood === 0) announce(`Hint: discard ${cardLabel(choice.discard)} and go gin!`);
      else if (deadwood <= 10) announce(`Hint: discard ${cardLabel(choice.discard)} and knock with ${deadwood} deadwood.`);
      else announce(`Hint: discard ${cardLabel(choice.discard)}. That leaves ${deadwood} deadwood; you need 10 or less to knock, so keep playing.`);
    }
  }

  function announceTurnStart(prefix) {
    const top = state.discard[state.discard.length - 1];
    if (state.turn === 'player') {
      announce(`${prefix}Your turn. Draw from the stock or take ${top ? cardLabel(top) : 'the discard'}.`);
    } else {
      announce(`${prefix}${BOT_NAME} goes first.`);
    }
  }

  function newGame() {
    clearTimer();
    history = [];
    selectedId = null;
    hint = null;
    state = createMatchState();
    api.begin?.();
    save();
    render({ focusKey: 'stock' });
    announceTurnStart('New game. Round 1. ');
    if (state.turn === 'bot') scheduleBot();
  }

  function nextRound() {
    if (state.phase !== 'roundOver') return;
    clearTimer();
    history = [];
    selectedId = null;
    hint = null;
    state.round += 1;
    state.starter = state.starter === 'player' ? 'bot' : 'player';
    dealRound(state);
    save();
    if (state.turn === 'player') render({ focusKey: 'stock' });
    else render({ focusKey: 'root' });
    announceTurnStart(`Round ${state.round}. `);
    if (state.turn === 'bot') scheduleBot();
  }

  /* ------------------------------ Rendering -------------------------- */

  function makeButton(text, className, action) {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = className;
    button.textContent = text;
    button.dataset.action = action;
    return button;
  }

  function makeHead(who) {
    const head = document.createElement('div');
    head.className = 'gin-head';
    const person = document.createElement('div');
    person.className = 'gin-who';
    const name = document.createElement('span');
    name.className = 'gin-name';
    name.textContent = who === 'player' ? 'You' : BOT_NAME;
    person.append(name);
    if (who === 'bot') {
      const tag = document.createElement('span');
      tag.className = 'gin-tag';
      tag.textContent = 'Computer';
      person.append(tag);
    }
    const score = document.createElement('div');
    score.className = 'gin-score';
    score.textContent = `Score ${state.scores[who]}`;
    head.append(person, score);
    return head;
  }

  function shortNote(who) {
    const breakdown = state.roundResult?.breakdown?.[who];
    if (!breakdown) return '';
    const lay = breakdown.layoffs && breakdown.layoffs.length ? ` after layoffs (${breakdown.initialDeadwood} before)` : '';
    return `${breakdown.deadwood} deadwood${lay}`;
  }

  function renderOpponent() {
    const over = isOver();
    const section = document.createElement('section');
    section.className = 'gin-opponent';
    section.setAttribute('aria-label', `${BOT_NAME}, computer opponent`);
    section.append(makeHead('bot'));

    const hand = document.createElement('div');
    hand.className = 'gin-bot-hand';
    if (over && state.roundResult) {
      hand.classList.add('gin-bot-reveal');
      hand.setAttribute('role', 'group');
      hand.setAttribute('aria-label', `${BOT_NAME}’s revealed hand`);
      const deadIds = new Set((state.roundResult.breakdown?.bot?.deadwoodCards || []).map(card => card.id));
      for (const card of sortCards(state.botHand)) {
        const isDead = deadIds.has(card.id);
        const button = cardButton(card, { label: isDead ? 'deadwood' : 'in a meld or laid off' });
        button.disabled = true;
        button.tabIndex = -1;
        button.classList.add('gin-bot-card');
        button.classList.add(isDead ? 'gin-card-deadwood' : 'gin-card-melded');
        hand.append(button);
      }
    } else {
      hand.setAttribute('role', 'img');
      hand.setAttribute('aria-label', `${BOT_NAME} has ${state.botHand.length} cards`);
      for (let i = 0; i < state.botHand.length; i++) {
        const back = document.createElement('span');
        back.className = 'playing-card card-back gin-back';
        back.setAttribute('aria-hidden', 'true');
        hand.append(back);
      }
    }
    section.append(hand);

    const note = document.createElement('p');
    note.className = 'gin-bot-note';
    if (over) {
      note.textContent = `Revealed: ${shortNote('bot')}.`;
    } else if (state.turn === 'bot' && state.phase === 'act') {
      note.textContent = state.botDrawnFrom === 'discard' && state.botTookCard
        ? `${BOT_NAME} took ${cardLabel(state.botTookCard)} from the discard pile and is choosing a discard…`
        : `${BOT_NAME} drew from the stock and is choosing a discard…`;
    } else if (state.turn === 'bot') {
      note.textContent = `${BOT_NAME} is thinking…`;
    } else {
      note.textContent = `${BOT_NAME} has ${state.botHand.length} cards.`;
    }
    section.append(note);
    return section;
  }

  function renderPile(kind) {
    const isStock = kind === 'stock';
    const canDraw = state.turn === 'player' && state.phase === 'draw'
      && (isStock ? state.stock.length > 0 : state.discard.length > 0);
    const pile = document.createElement('div');
    pile.className = 'gin-pile';
    pile.dataset.drop = kind;
    if (hint && hint.pile === kind) pile.classList.add('gin-pile-hint');

    const stack = document.createElement('div');
    stack.className = 'gin-pile-stack';
    let button;
    if (isStock) {
      button = cardButton({ rank: 1, suit: 'S' }, {
        faceDown: true,
        label: canDraw
          ? `Draw from stock, ${state.stock.length} cards remaining`
          : `Stock pile, ${state.stock.length} cards remaining`,
      });
      button.dataset.action = 'draw-stock';
      button.dataset.focus = 'stock';
    } else {
      const top = state.discard.at(-1);
      button = top
        ? cardButton(top, { label: canDraw ? 'Draw from discard pile' : 'Discard pile top card' })
        : makeButton('—', 'playing-card gin-empty', 'draw-discard');
      if (!top) button.setAttribute('aria-label', 'Discard pile empty');
      button.dataset.action = 'draw-discard';
      button.dataset.focus = 'discard';
    }
    if (!canDraw) button.disabled = true;
    stack.append(button);
    pile.append(stack);

    const label = document.createElement('span');
    label.className = 'gin-pile-label';
    label.textContent = isStock ? `Stock · ${state.stock.length}` : `Discard · ${state.discard.length}`;
    pile.append(label);
    return pile;
  }

  function renderCenter() {
    const section = document.createElement('section');
    section.className = 'gin-center';
    if (isOver()) {
      section.append(renderResult());
      return section;
    }

    section.append(renderPile('stock'));

    const info = document.createElement('div');
    info.className = 'gin-turn-info';
    const badge = document.createElement('span');
    badge.className = 'gin-turn-badge';
    const prompt = document.createElement('p');
    prompt.className = 'gin-prompt';
    const round = document.createElement('span');
    round.className = 'gin-round';
    round.textContent = `Round ${state.round} · first to ${state.target}`;

    if (state.turn === 'player' && state.phase === 'draw') {
      const top = state.discard[state.discard.length - 1];
      badge.textContent = 'Your turn';
      prompt.textContent = `Draw from the stock or take ${top ? cardLabel(top) : 'the discard'}.`;
    } else if (state.turn === 'player' && state.phase === 'act') {
      badge.textContent = 'Your turn';
      const preview = getPreview();
      if (!preview) prompt.textContent = 'Tap a card in your hand to choose your discard.';
      else if (preview.locked) prompt.textContent = 'Choose another card: the card you just took must stay in your hand.';
      else if (preview.deadwood === 0) prompt.textContent = 'Discard it and go gin!';
      else if (preview.deadwood <= 10) prompt.textContent = `Discard it and knock with ${preview.deadwood} deadwood.`;
      else prompt.textContent = `Discard leaves ${preview.deadwood} deadwood; keep playing.`;
    } else {
      badge.textContent = `${BOT_NAME}’s turn`;
      badge.classList.add('is-bot');
      prompt.textContent = state.phase === 'act' ? `${BOT_NAME} is choosing a discard…` : `${BOT_NAME} is thinking…`;
    }
    info.append(badge, prompt, round);
    section.append(info);

    section.append(renderPile('discard'));
    return section;
  }

  function renderResult() {
    const result = state.roundResult;
    const panel = document.createElement('div');
    panel.className = 'gin-result';
    panel.setAttribute('role', 'region');
    panel.setAttribute('aria-label', 'Round result');
    panel.dataset.focus = 'result-panel';

    const match = result.match;
    if (match) {
      panel.classList.add(match.winner === 'player' ? 'is-win' : 'is-loss');
      const banner = document.createElement('p');
      banner.className = 'gin-match-banner';
      banner.textContent = match.text;
      panel.append(banner);
    } else if (result.winner === 'player') {
      panel.classList.add('is-win');
    } else if (result.winner === 'bot') {
      panel.classList.add('is-loss');
    } else {
      panel.classList.add('is-wash');
    }

    const headline = document.createElement('h2');
    headline.className = 'gin-result-headline';
    headline.textContent = result.headline;
    panel.append(headline);

    for (const line of result.lines || []) {
      const p = document.createElement('p');
      p.className = 'gin-result-line';
      p.textContent = line;
      panel.append(p);
    }

    const scores = document.createElement('p');
    scores.className = 'gin-result-scores';
    scores.textContent = `Scores: You ${state.scores.player} · ${BOT_NAME} ${state.scores.bot} · First to ${state.target}`;
    panel.append(scores);

    const reports = document.createElement('div');
    reports.className = 'gin-reports';
    for (const who of ['player', 'bot']) {
      const breakdown = result.breakdown?.[who];
      if (!breakdown) continue;
      const report = document.createElement('div');
      report.className = 'gin-report';
      const title = document.createElement('strong');
      title.textContent = who === 'player'
        ? `You — ${breakdown.deadwood} deadwood`
        : `${BOT_NAME} — ${breakdown.deadwood} deadwood`;
      report.append(title);

      const melds = document.createElement('p');
      melds.textContent = `Melds: ${breakdown.melds && breakdown.melds.length
        ? breakdown.melds.map(meld => meld.cards.map(cardLabel).join(' ')).join(' · ')
        : 'none'}`;
      report.append(melds);

      const deadwood = document.createElement('p');
      deadwood.textContent = `Deadwood: ${breakdown.deadwoodCards && breakdown.deadwoodCards.length
        ? sortCards(breakdown.deadwoodCards).map(cardLabel).join(' ')
        : 'none'} (${breakdown.deadwood})`;
      report.append(deadwood);

      if (breakdown.layoffs && breakdown.layoffs.length) {
        const layoffs = document.createElement('p');
        layoffs.textContent = `Laid off onto the knocker’s melds: ${breakdown.layoffs.map(item => cardLabel(item.card)).join(' ')}`;
        report.append(layoffs);
      }
      reports.append(report);
    }
    panel.append(reports);

    const action = makeButton(
      state.phase === 'matchOver' ? 'New match' : 'Next round',
      'gin-btn is-primary gin-result-action',
      state.phase === 'matchOver' ? 'new-match' : 'next-round',
    );
    action.dataset.focus = 'result-action';
    panel.append(action);
    return panel;
  }

  function renderYou() {
    const over = isOver();
    const playerTurn = state.turn === 'player' && !over;
    const section = document.createElement('section');
    section.className = 'gin-you';
    section.setAttribute('aria-label', 'Your hand');
    section.append(makeHead('player'));

    const summary = document.createElement('p');
    summary.className = 'gin-hand-summary';
    const preview = getPreview();
    if (over) {
      summary.textContent = state.roundResult?.breakdown?.player
        ? `Revealed: ${shortNote('player')}. Highlighted cards are deadwood.`
        : 'Round complete.';
    } else if (playerTurn && state.phase === 'act') {
      if (!preview) {
        summary.textContent = `Your hand: ${analyzeHand(state.playerHand).deadwood} deadwood. Select a card to discard.`;
      } else if (preview.locked) {
        summary.textContent = `You took ${cardLabel(preview.card)} from the discard pile — it must stay in your hand this turn.`;
      } else if (preview.deadwood === 0) {
        summary.textContent = `Discard ${cardLabel(preview.card)} → 0 deadwood · gin!`;
      } else if (preview.deadwood <= 10) {
        summary.textContent = `Discard ${cardLabel(preview.card)} → ${preview.deadwood} deadwood · knock available.`;
      } else {
        summary.textContent = `Discard ${cardLabel(preview.card)} → ${preview.deadwood} deadwood.`;
      }
    } else if (playerTurn && state.phase === 'draw') {
      summary.textContent = `Your hand: ${analyzeHand(state.playerHand).deadwood} deadwood. Draw a card to start your turn.`;
    } else {
      summary.textContent = 'Your hand is ready.';
    }
    section.append(summary);

    const hand = document.createElement('div');
    hand.className = 'gin-hand';
    hand.setAttribute('role', 'group');
    hand.setAttribute('aria-label', over ? 'Your revealed hand' : 'Your hand');
    const deadIds = over && state.roundResult?.breakdown?.player
      ? new Set(state.roundResult.breakdown.player.deadwoodCards.map(card => card.id))
      : null;

    for (const card of sortCards(state.playerHand)) {
      const selectable = playerTurn && state.phase === 'act';
      const selected = selectable && selectedId === card.id;
      const button = cardButton(card, { selected });
      const accessibleCard = button.getAttribute('aria-label');
      button.dataset.cardId = card.id;
      button.dataset.action = 'select-card';
      button.dataset.focus = `card-${card.id}`;

      if (selectable) {
        let label = `${accessibleCard}, ${cardValue(card)} points`;
        if (card.id === state.drawnId) label += ', just drawn';
        if (card.id === state.takenId) label += ', just taken from the discard pile, must stay this turn';
        if (card.id === state.takenId) button.classList.add('gin-locked');
        if (card.id === state.drawnId) button.classList.add('gin-drawn');
        if (selected) label += ', selected';
        if (hint && hint.cardId === card.id) label += ', suggested discard';
        if (!selected && hint && hint.cardId === card.id) button.classList.add('gin-hint');
        button.setAttribute('aria-label', label);
        button.setAttribute('aria-pressed', selected ? 'true' : 'false');
      } else {
        button.disabled = true;
        button.tabIndex = -1;
        if (over && deadIds) {
          const isDead = deadIds.has(card.id);
          button.classList.add(isDead ? 'gin-card-deadwood' : 'gin-card-melded');
          button.setAttribute('aria-label', `${accessibleCard}, ${cardValue(card)} points, ${isDead ? 'deadwood' : 'in a meld or laid off'}`);
        } else {
          button.setAttribute('aria-label', `${accessibleCard}, ${cardValue(card)} points, not selectable right now`);
        }
      }
      hand.append(button);
    }
    section.append(hand);

    if (!over && playerTurn && state.phase === 'act') {
      const actions = document.createElement('div');
      actions.className = 'gin-actions';
      actions.setAttribute('role', 'group');
      actions.setAttribute('aria-label', 'Turn actions');
      if (!preview) {
        const note = document.createElement('p');
        note.className = 'gin-action-note';
        note.textContent = 'Select a card above to see your options.';
        actions.append(note);
      } else if (preview.locked) {
        const note = document.createElement('p');
        note.className = 'gin-action-note';
        note.textContent = 'Choose a different card. The card you just took from the discard pile cannot be discarded this turn.';
        actions.append(note);
      } else {
        const canKnock = preview.deadwood <= 10;
        const isGin = preview.deadwood === 0;
        if (canKnock) {
          const knock = makeButton(
            isGin ? 'Go Gin!' : `Knock · ${preview.deadwood}`,
            'gin-btn is-primary',
            'knock',
          );
          knock.dataset.focus = 'knock';
          knock.setAttribute('aria-label', isGin
            ? `Go gin by discarding ${cardName(preview.card)}`
            : `Knock · ${preview.deadwood} deadwood, discard ${cardName(preview.card)}`);
          actions.append(knock);
        }
        if (!isGin) {
          const discard = makeButton(
            `Discard ${cardLabel(preview.card)}`,
            canKnock ? 'gin-btn' : 'gin-btn is-primary',
            'discard',
          );
          discard.dataset.focus = 'discard-action';
          discard.setAttribute('aria-label', canKnock
            ? `Discard ${cardLabel(preview.card)}, ${cardName(preview.card)}, without knocking`
            : `Discard ${cardLabel(preview.card)}, ${cardName(preview.card)}`);
          actions.append(discard);
        }
      }
      if (actions.childNodes.length) section.append(actions);
    }
    return section;
  }

  function render(options = {}) {
    if (disposed) return;
    const activeInside = root.contains(document.activeElement);
    const explicit = Object.prototype.hasOwnProperty.call(options, 'focusKey');
    const wanted = explicit
      ? options.focusKey
      : (activeInside && document.activeElement !== root ? document.activeElement.getAttribute('data-focus') : undefined);

    if (selectedId && !(state.phase === 'act' && state.turn === 'player' && state.playerHand.some(card => card.id === selectedId))) {
      selectedId = null;
    }
    if (hint && isOver()) hint = null;

    const fragment = document.createDocumentFragment();
    fragment.append(renderOpponent(), renderCenter(), renderYou());
    root.replaceChildren(fragment);

    if (wanted === undefined || wanted === null) return;
    const target = wanted === 'root' ? root : root.querySelector(`[data-focus="${wanted}"]`);
    if (target && typeof target.focus === 'function') target.focus({ preventScroll: true });
    else root.focus({ preventScroll: true });
  }

  /* ------------------------------ Events ----------------------------- */

  function onClick(event) {
    const target = event.target.closest('[data-action]');
    if (!target || !root.contains(target)) return;
    const action = target.dataset.action;
    if (action === 'draw-stock') drawPlayer('stock');
    else if (action === 'draw-discard') drawPlayer('discard');
    else if (action === 'select-card') selectCard(target.dataset.cardId);
    else if (action === 'discard') playerDiscard(false);
    else if (action === 'knock') playerDiscard(true);
    else if (action === 'next-round') nextRound();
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
        card.dataset.action === 'select-card' &&
        card.dataset.cardId &&
        !card.disabled &&
        state &&
        state.turn === 'player' &&
        state.phase === 'act'
      );
    },
    resolveTarget(hit) {
      const discard = hit.closest?.('[data-drop="discard"]');
      if (discard) return discard;
      return hit.closest?.('.gin') ?? null;
    },
    onDrop(card, target) {
      if (!card.isConnected || !target) return;
      if (state.turn !== 'player' || state.phase !== 'act') return;
      const cardData = state.playerHand.find(item => item.id === card.dataset.cardId);
      if (!cardData) return;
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
      selectedId = cardData.id;
      const ok = playerDiscard(false);
      if (!ok) {
        selectedId = null;
        hint = null;
        render();
      }
    },
  });

  /* ------------------------------ Startup ---------------------------- */

  function resume() {
    if (isOver()) {
      render({ focusKey: 'result-action' });
      const result = state.roundResult;
      if (state.phase === 'matchOver' && result?.match) {
        if (result.match.winner === 'player') api.win?.(result.match.text);
        else announce(result.match.text);
      } else if (result?.headline) {
        announce(`${result.headline} Choose Next round to continue.`);
      }
    } else if (state.turn === 'player') {
      if (state.phase === 'act') {
        const first = sortCards(state.playerHand)[0];
        render({ focusKey: first ? `card-${first.id}` : 'root' });
        announce('Welcome back. Select a card to discard.');
      } else {
        const top = state.discard[state.discard.length - 1];
        render({ focusKey: 'stock' });
        announce(`Welcome back. Your turn: draw from the stock or take ${top ? cardLabel(top) : 'the discard'}.`);
      }
    } else {
      render({ focusKey: 'root' });
      if (state.phase === 'act') announce(`${BOT_NAME} is choosing a discard.`);
      else announce(`${BOT_NAME} is thinking.`);
      scheduleBot(650);
    }
  }

  let saved = null;
  try {
    saved = api.load?.();
    if (typeof saved === 'string') saved = JSON.parse(saved);
  } catch (error) {
    saved = null;
  }

  if (isValidState(saved)) {
    state = deepClone(saved);
    state.takenId = state.takenId ?? null;
    state.drawnId = state.drawnId ?? null;
    state.botDrawnFrom = state.botDrawnFrom ?? null;
    state.botTookCard = state.botTookCard ?? null;
    resume();
  } else {
    newGame();
  }

  return function cleanup() {
    disposed = true;
    stopDrag();
    clearTimer();
    root.removeEventListener('click', onClick);
  };
}
