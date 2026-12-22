import { deck, cardButton, suits, rankLabel, cardName } from './cards.js';
import { feedback } from './feedback.js?v=8';

const SUIT_KEYS = ['S', 'H', 'D', 'C'];
const MIN_BET = 10;
const MAX_BET = 100;
const START_BANKROLL = 200;
const DEFAULT_BET = 20;
const BONUS_REWARD = 20;
const HISTORY_LIMIT = 50;
const DEALER_NAME = 'Dealer';

export const blackjackRules = [
  'Blackjack pits your hand against the dealer for the closest total to 21 without going over. You start with a $200 bankroll in chips and play hand after hand against one computer dealer using a single standard 52-card deck, reshuffled before every hand.',
  'Number cards count as their printed value, face cards count as 10, and Aces count as 1 or 11, whichever keeps your hand at or under 21 when possible. A two-card hand totaling 21 is a natural blackjack.',
  'Before each hand, choose a wager from $10 to $100 in $10 steps. Press Deal to take your bet from the bankroll and receive two cards face up. The dealer gets one card face up and one card face down.',
  'If you or the dealer have a natural blackjack right after the deal, the hand ends immediately. A natural blackjack pays 3 to 2, a pair of natural blackjacks is a push, and a dealer natural beats any non-blackjack hand.',
  'When play continues, choose Hit to take another card, Stand to keep your total, or Double down to double your wager, take exactly one more card, and then stand. Double down is available only on your first two cards and only when your bankroll covers the extra wager.',
  'If your hand goes over 21, you bust and lose your wager immediately. If you reach exactly 21 after hitting, the game stands you automatically and the dealer takes their turn.',
  'The dealer reveals the face-down card and draws cards until their total is 17 or more. The dealer stands on all 17s, including soft 17. If the dealer busts, you win. Otherwise the higher total wins, and equal totals push so your wager is returned.',
  'Winning hands pay even money, natural blackjack pays 3 to 2, and pushes return your bet. Your chosen bet carries over to the next hand unchanged even after a double down, while your bankroll carries over between hands.',
  'If your bankroll drops below $10, you can earn your way back in with a quick High Card bonus round. Beat the dealer’s face-up card with a higher card to earn $20, with ties and losses costing nothing. You can also start a new game for a fresh $200 bankroll at any time.',
  'Undo steps back through your actions in the current visit, Hint suggests a play using basic strategy, and New game starts over with a fresh $200 bankroll. Your bankroll, current hand, and High Card bonus round are saved on this device.',
  'Controls: use the bet minus and plus buttons before dealing, then tap Deal, Hit, Stand, or Double down. Every action works with Tab, Enter, or Space and the game announces hand totals and results as you play.',
];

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
const cardValue = card => (card.rank === 1 ? 11 : Math.min(card.rank, 10));
const bonusCardValue = card => (card.rank === 1 ? 14 : card.rank);

function handValue(cards) {
  let total = 0;
  let aces = 0;
  for (const card of cards) {
    total += cardValue(card);
    if (card.rank === 1) aces += 1;
  }
  let softAces = aces;
  while (total > 21 && softAces > 0) {
    total -= 10;
    softAces -= 1;
  }
  return { total, soft: softAces > 0, blackjack: cards.length === 2 && total === 21 };
}

function totalLabel(cards) {
  if (!cards.length) return '—';
  const value = handValue(cards);
  if (value.blackjack) return 'Blackjack';
  if (value.total > 21) return `Bust ${value.total}`;
  if (value.soft) return `Soft ${value.total}`;
  return String(value.total);
}

function maxBetFor(bankroll) {
  if (!Number.isInteger(bankroll) || bankroll < MIN_BET) return 0;
  return Math.min(MAX_BET, Math.floor(bankroll / MIN_BET) * MIN_BET);
}

function clampBet(bet, bankroll) {
  const max = maxBetFor(bankroll);
  if (max < MIN_BET) return 0;
  const rounded = Math.floor((Number.isFinite(bet) ? bet : DEFAULT_BET) / MIN_BET) * MIN_BET;
  return Math.min(max, Math.max(MIN_BET, rounded));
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

function normalizeState(value) {
  if (!value || typeof value !== 'object') return value;
  const state = clone(value);
  // Saves from before the double-down fix stored no separate hand wager.
  if (!Number.isInteger(state.wager)) {
    state.wager = state.phase === 'bet' || state.phase === 'bonus' ? 0 : state.bet;
  }
  if (!Object.prototype.hasOwnProperty.call(state, 'bonus')) state.bonus = null;
  return state;
}

function isValidState(state) {
  if (!state || typeof state !== 'object' || state.v !== 1 || state.game !== 'blackjack') return false;
  if (!['bet', 'player', 'dealer', 'roundOver', 'bonus'].includes(state.phase)) return false;
  if (!Number.isInteger(state.bankroll) || state.bankroll < 0) return false;
  if (!Number.isInteger(state.bet) || state.bet < 0) return false;
  if (!Number.isInteger(state.wager) || state.wager < 0) return false;
  if (!isCardArray(state.hand) || !isCardArray(state.dealer) || !isCardArray(state.deck)) return false;
  if (state.outcome !== null && typeof state.outcome !== 'object') return false;
  if (state.bonus !== null && typeof state.bonus !== 'object') return false;

  if (state.phase === 'bonus') {
    if (state.bet < 0) return false;
    if (state.wager !== 0) return false;
    if (state.hand.length || state.dealer.length || state.deck.length) return false;
    if (state.outcome !== null) return false;
    const bonus = state.bonus;
    if (!bonus || !isCard(bonus.dealer) || !Array.isArray(bonus.choices) || bonus.choices.length !== 3 || !bonus.choices.every(isCard)) return false;
    if (bonus.picked !== null && ![0, 1, 2].includes(bonus.picked)) return false;
    if (bonus.outcome !== null && !['win', 'lose', 'tie'].includes(bonus.outcome)) return false;
    if ((bonus.picked === null) !== (bonus.outcome === null)) return false;
    return true;
  }

  if (state.bonus !== null) return false;

  if (state.phase === 'bet') {
    if (state.wager !== 0) return false;
    if (state.hand.length || state.dealer.length || state.deck.length) return false;
    if (state.outcome !== null) return false;
  } else {
    if (state.bet < MIN_BET || state.wager < MIN_BET) return false;
    if (state.hand.length < 2 || state.dealer.length < 2) return false;
    if (!allCardsUnique([...state.hand, ...state.dealer, ...state.deck])) return false;
  }

  if (state.phase === 'roundOver') {
    const outcome = state.outcome;
    if (!outcome || typeof outcome !== 'object') return false;
    if (!['win', 'loss', 'push', 'blackjack'].includes(outcome.result)) return false;
    if (!Number.isInteger(outcome.net)) return false;
    if (typeof outcome.headline !== 'string' || !outcome.headline) return false;
    if (!Array.isArray(outcome.lines) || !outcome.lines.every(line => typeof line === 'string')) return false;
  } else if (state.outcome !== null) {
    return false;
  }
  return true;
}

function basicStrategy(cards, upcard, canDouble) {
  const value = handValue(cards);
  const up = cardValue(upcard);
  if (canDouble) {
    if (value.total === 11) return 'double';
    if (value.total === 10 && up <= 9) return 'double';
    if (value.total === 9 && up >= 3 && up <= 6) return 'double';
    if (value.soft) {
      if (value.total >= 13 && value.total <= 14 && up >= 5 && up <= 6) return 'double';
      if (value.total >= 15 && value.total <= 16 && up >= 4 && up <= 6) return 'double';
      if (value.total >= 17 && value.total <= 18 && up >= 3 && up <= 6) return 'double';
    }
  }
  if (value.soft) {
    if (value.total >= 19) return 'stand';
    if (value.total === 18) return up <= 8 ? 'stand' : 'hit';
    return 'hit';
  }
  if (value.total >= 17) return 'stand';
  if (value.total >= 13) return up <= 6 ? 'stand' : 'hit';
  if (value.total === 12) return up >= 4 && up <= 6 ? 'stand' : 'hit';
  return 'hit';
}

function createState() {
  return {
    v: 1,
    game: 'blackjack',
    phase: 'bet',
    bankroll: START_BANKROLL,
    bet: DEFAULT_BET,
    wager: 0,
    hand: [],
    dealer: [],
    deck: [],
    outcome: null,
    bonus: null,
  };
}

function createBonus() {
  const cards = deck(1);
  const dealer = cards.pop();
  const choices = [cards.pop(), cards.pop(), cards.pop()];
  return { dealer, choices, picked: null, outcome: null };
}

export function mountBlackjack(host, api = {}) {
  if (!host) throw new Error('mountBlackjack requires a host element');
  const root = document.createElement('div');
  root.className = 'bj';
  root.tabIndex = -1;
  host.replaceChildren(root);

  let state = createState();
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
      console.warn('Blackjack save failed', error);
    }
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

  function canDouble() {
    return state.phase === 'player' &&
      state.hand.length === 2 &&
      state.bankroll >= state.wager && state.wager >= MIN_BET;
  }

  function visibleDealerTotal() {
    if (!state.dealer.length) return 'Waiting';
    if (state.phase === 'player') {
      return `Showing ${rankLabel(state.dealer[0].rank)}`;
    }
    return totalLabel(state.dealer);
  }

  function playerPrompt() {
    if (!state.hand.length) return 'Place your bet and deal.';
    const value = handValue(state.hand);
    const handText = value.soft && value.total <= 21 ? `${value.total} soft` : String(value.total);
    return `Your hand is ${handText}. Dealer shows ${rankLabel(state.dealer[0].rank)}.`;
  }

  function totalLines(notes = []) {
    const player = handValue(state.hand);
    const dealer = handValue(state.dealer);
    const playerText = player.total > 21 ? `bust with ${player.total}` : `${player.total}${player.soft ? ' soft' : ''}`;
    const dealerText = dealer.total > 21 ? `bust with ${dealer.total}` : `${dealer.total}${dealer.soft ? ' soft' : ''}`;
    const lines = [`Your hand: ${playerText}.`, `Dealer: ${dealerText}.`, ...notes];
    if (state.bankroll < MIN_BET) {
      lines.push(`You’re out of chips. Win a High Card bonus round to get back in, or start over for a fresh $${START_BANKROLL} bankroll.`);
    }
    return lines;
  }

  function finishOutcome(result, { headline, notes = [] } = {}) {
    clearTimer();
    hint = null;
    const bet = state.wager;
    let payout = 0;
    let net = 0;
    if (result === 'win') {
      payout = bet * 2;
      net = bet;
    } else if (result === 'blackjack') {
      payout = (bet * 5) / 2;
      net = (bet * 3) / 2;
    } else if (result === 'push') {
      payout = bet;
      net = 0;
    } else {
      net = -bet;
    }
    state.bankroll += payout;
    state.phase = 'roundOver';
    state.outcome = {
      result,
      net,
      headline: headline || (result === 'push' ? 'Push.' : result === 'loss' ? 'You lose.' : 'You win!'),
      lines: totalLines(notes),
    };
    if (result === 'win' || result === 'blackjack') feedback('win');
    else if (result === 'push') feedback('select');
    else feedback('invalid');
    save();
    render({ focusKey: state.bankroll < MIN_BET ? 'bonus' : 'next-hand' });
    announce(`${state.outcome.headline} ${state.outcome.lines.join(' ')}`);
  }

  /* ----------------------------- Player actions ---------------------- */

  function deal() {
    if (state.phase !== 'bet') return;
    if (state.bankroll < MIN_BET || state.bet < MIN_BET || state.bet > state.bankroll) {
      feedback('invalid');
      announce('Choose an affordable bet or start over for a fresh bankroll.');
      return;
    }
    pushHistory();
    clearTimer();
    hint = null;
    state.wager = state.bet;
    state.bankroll -= state.bet;
    state.deck = deck(1);
    const draw = () => state.deck.pop();
    state.hand = [draw()];
    state.dealer = [draw()];
    state.hand.push(draw());
    state.dealer.push(draw());
    state.outcome = null;

    const player = handValue(state.hand);
    const dealer = handValue(state.dealer);
    if (player.blackjack || dealer.blackjack) {
      if (player.blackjack && dealer.blackjack) {
        finishOutcome('push', { headline: 'Push. Both have blackjack.' });
      } else if (player.blackjack) {
        finishOutcome('blackjack', { headline: `Blackjack! You win $${(state.wager * 3) / 2}.` });
      } else {
        finishOutcome('loss', { headline: `Dealer has blackjack. You lose $${state.wager}.` });
      }
      return;
    }

    state.phase = 'player';
    feedback('draw');
    save();
    render({ focusKey: 'hit' });
    announce(`You were dealt ${cardText(state.hand[0])} and ${cardText(state.hand[1])}. Dealer shows ${rankLabel(state.dealer[0].rank)}. Your turn.`);
  }

  function hit() {
    if (state.phase !== 'player') return;
    pushHistory();
    clearTimer();
    hint = null;
    const card = state.deck.pop();
    if (!card) {
      history.pop();
      feedback('invalid');
      announce('The deck is empty.');
      return;
    }
    state.hand.push(card);
    const value = handValue(state.hand);
    if (value.total > 21) {
      finishOutcome('loss', {
        headline: `Bust! You lose $${state.wager}.`,
        notes: [`You drew ${cardText(card)}.`],
      });
      return;
    }
    if (value.total === 21) {
      save();
      render({ focusKey: 'root' });
      feedback('draw');
      startDealer(`You drew ${cardText(card)} for 21. Dealer’s turn.`);
      return;
    }
    feedback('draw');
    save();
    render({ focusKey: 'hit' });
    announce(`You drew ${cardText(card)}. Your hand is ${value.total}${value.soft ? ' soft' : ''}.`);
  }

  function stand() {
    if (state.phase !== 'player') return;
    pushHistory();
    clearTimer();
    hint = null;
    feedback('move');
    startDealer(`You stand on ${handValue(state.hand).total}. Dealer’s turn.`);
  }

  function doubleDown() {
    if (state.phase !== 'player') return;
    if (!canDouble()) {
      feedback('invalid');
      announce('Double down is only available on your first two cards when your bankroll covers it.');
      return;
    }
    pushHistory();
    clearTimer();
    hint = null;
    state.bankroll -= state.wager;
    state.wager *= 2;
    const card = state.deck.pop();
    if (!card) {
      history.pop();
      state.wager /= 2;
      state.bankroll += state.wager;
      feedback('invalid');
      announce('The deck is empty.');
      return;
    }
    state.hand.push(card);
    const value = handValue(state.hand);
    if (value.total > 21) {
      finishOutcome('loss', {
        headline: `Bust! You lose $${state.wager}.`,
        notes: [`You doubled down and drew ${cardText(card)}.`],
      });
      return;
    }
    feedback('move');
    save();
    startDealer(`You doubled down and drew ${cardText(card)} for ${value.total}. Dealer’s turn.`);
  }

  function startDealer(message) {
    clearTimer();
    hint = null;
    state.phase = 'dealer';
    save();
    render({ focusKey: 'root' });
    announce(message || 'Dealer’s turn.');
    scheduleDealer(650);
  }

  function scheduleDealer(delay = 650) {
    clearTimer();
    if (disposed) return;
    if (state.phase !== 'dealer') return;
    timer = setTimeout(dealerStep, delay);
  }

  function dealerStep() {
    timer = null;
    if (disposed || state.phase !== 'dealer') return;
    const dealer = handValue(state.dealer);
    if (dealer.total < 17) {
      const card = state.deck.pop();
      if (!card) {
        resolveStand();
        return;
      }
      state.dealer.push(card);
      feedback('draw');
      save();
      render({ focusKey: 'root' });
      announce(`Dealer draws ${cardText(card)} and has ${handValue(state.dealer).total}.`);
      scheduleDealer(650);
      return;
    }
    resolveStand();
  }

  function resolveStand() {
    const player = handValue(state.hand);
    const dealer = handValue(state.dealer);
    if (dealer.total > 21) {
      finishOutcome('win', { headline: `Dealer busts! You win $${state.wager}.` });
    } else if (player.total > dealer.total) {
      finishOutcome('win', { headline: `You win $${state.wager}!` });
    } else if (player.total < dealer.total) {
      finishOutcome('loss', { headline: `Dealer wins. You lose $${state.wager}.` });
    } else {
      finishOutcome('push', { headline: `Push. Your $${state.wager} bet is returned.` });
    }
  }

  function changeBet(delta) {
    if (state.phase !== 'bet') return;
    const max = maxBetFor(state.bankroll);
    if (max < MIN_BET) {
      feedback('invalid');
      announce('You’re out of chips. Start over for a fresh bankroll.');
      return;
    }
    const current = state.bet > 0 ? state.bet : DEFAULT_BET;
    const next = Math.min(max, Math.max(MIN_BET, current + delta));
    if (next === state.bet) {
      feedback('invalid');
      announce(`Your bet is $${state.bet}.`);
      return;
    }
    state.bet = next;
    feedback('select');
    save();
    render({ focusKey: delta > 0 ? 'bet-plus' : 'bet-minus' });
    announce(`Bet set to $${state.bet}.`);
  }

  function startBonus() {
    if (state.bankroll >= MIN_BET) return;
    clearTimer();
    hint = null;
    history = [];
    state.hand = [];
    state.dealer = [];
    state.deck = [];
    state.outcome = null;
    state.wager = 0;
    state.phase = 'bonus';
    state.bonus = createBonus();
    feedback('draw');
    save();
    render({ focusKey: 'bonus-choice-0' });
    announce(`High Card bonus. Beat the dealer’s ${cardText(state.bonus.dealer)} to earn $${BONUS_REWARD}. Pick a card.`);
  }

  function pickBonus(index) {
    if (state.phase !== 'bonus' || !state.bonus || state.bonus.picked !== null) return;
    if (![0, 1, 2].includes(index)) return;
    const bonus = state.bonus;
    const picked = bonus.choices[index];
    bonus.picked = index;
    const player = bonusCardValue(picked);
    const dealer = bonusCardValue(bonus.dealer);
    if (player > dealer) {
      bonus.outcome = 'win';
      state.bankroll += BONUS_REWARD;
      feedback('win');
    } else if (player < dealer) {
      bonus.outcome = 'lose';
      feedback('invalid');
    } else {
      bonus.outcome = 'tie';
      feedback('select');
    }
    save();
    render({ focusKey: bonus.outcome === 'win' ? 'bonus-finish' : 'bonus-retry' });
    const message = bonus.outcome === 'win'
      ? `You won $${BONUS_REWARD}! Your ${cardText(picked)} beats the dealer’s ${cardText(bonus.dealer)}.`
      : bonus.outcome === 'tie'
        ? `Tie. Your ${cardText(picked)} matches the dealer’s ${cardText(bonus.dealer)}. Try again.`
        : `Dealer’s ${cardText(bonus.dealer)} beats your ${cardText(picked)}. Try again—it costs nothing.`;
    announce(message);
  }

  function retryBonus() {
    if (state.phase !== 'bonus' || !state.bonus || state.bonus.picked === null) return;
    state.bonus = createBonus();
    feedback('draw');
    save();
    render({ focusKey: 'bonus-choice-0' });
    announce(`Try again. Beat the dealer’s ${cardText(state.bonus.dealer)} to earn $${BONUS_REWARD}. Pick a card.`);
  }

  function finishBonus() {
    if (state.phase !== 'bonus' || state.bonus?.outcome !== 'win') return;
    clearTimer();
    hint = null;
    state.bonus = null;
    state.phase = 'bet';
    state.wager = 0;
    state.bet = clampBet(state.bet || DEFAULT_BET, state.bankroll);
    save();
    render({ focusKey: 'deal' });
    announce(`Welcome back to the table. Bankroll $${state.bankroll}. Place your bet and deal.`);
  }

  function nextHand() {
    if (state.phase !== 'roundOver') return;
    clearTimer();
    history = [];
    hint = null;
    state.hand = [];
    state.dealer = [];
    state.deck = [];
    state.outcome = null;
    state.bonus = null;
    state.wager = 0;
    state.phase = 'bet';
    state.bet = clampBet(state.bet || DEFAULT_BET, state.bankroll);
    save();
    render({ focusKey: state.bet > 0 ? 'deal' : 'bonus' });
    announce(state.bet > 0
      ? `Place your bet. Bankroll $${state.bankroll}.`
      : `You’re out of chips. Win a High Card bonus round to get back in, or start over.`);
  }

  function newGame() {
    clearTimer();
    history = [];
    hint = null;
    state = createState();
    api.begin?.();
    save();
    render({ focusKey: 'deal' });
    announce(`New game. Bankroll $${state.bankroll}. Place your bet and deal.`);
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
    if (state.phase === 'bonus') {
      render({ focusKey: state.bonus?.picked === null ? 'bonus-choice-0' : 'bonus-retry' });
      announce('Undone. High Card bonus round.');
    } else if (state.phase === 'dealer') {
      render({ focusKey: 'root' });
      announce('Undone. Dealer’s turn.');
      scheduleDealer(650);
    } else if (state.phase === 'player') {
      render({ focusKey: 'hit' });
      announce(`Undone. ${playerPrompt()}`);
    } else if (state.phase === 'bet') {
      render({ focusKey: 'deal' });
      announce('Undone. Place your bet and deal.');
    } else {
      render({ focusKey: state.bankroll < MIN_BET ? 'bonus' : 'next-hand' });
      announce('Undone.');
    }
  }

  function showHint() {
    if (state.phase === 'bet') {
      if (state.bet > 0) {
        hint = { action: 'deal' };
        render();
        announce(`Hint: deal for $${state.bet}.`);
      } else {
        announce(`You’re out of chips. Start over for a fresh $${START_BANKROLL} bankroll.`);
      }
      return;
    }
    if (state.phase === 'player') {
      const recommendation = basicStrategy(state.hand, state.dealer[0], canDouble());
      hint = { action: recommendation };
      render();
      const text = recommendation === 'hit'
        ? 'hit'
        : recommendation === 'stand'
          ? 'stand'
          : `double down for another $${state.wager}`;
      announce(`Hint: ${text}.`);
      return;
    }
    if (state.phase === 'dealer') {
      announce('Wait for the dealer to finish drawing.');
      return;
    }
    if (state.phase === 'bonus' && state.bonus) {
      if (state.bonus.picked === null) {
        announce(`Hint: pick any face-down card to try to beat the dealer’s ${cardText(state.bonus.dealer)}.`);
      } else if (state.bonus.outcome === 'win') {
        announce('Hint: choose Back to table to keep your winnings.');
      } else {
        announce('Hint: choose Try again for another free High Card round.');
      }
      return;
    }
    announce(state.bankroll < MIN_BET
      ? 'The hand is over. Play High Card to earn chips, or start over.'
      : 'The hand is over. Choose Next hand or start over.');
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

  function renderCard(card, options = {}) {
    const button = cardButton(card, options);
    button.disabled = true;
    button.tabIndex = -1;
    button.classList.add('is-static', 'bj-card');
    return button;
  }

  function renderHand(cards, { dealer = false } = {}) {
    const hand = document.createElement('div');
    hand.className = `bj-hand ${dealer ? 'bj-dealer-hand' : 'bj-player-hand'}`;
    hand.setAttribute('role', 'group');
    hand.setAttribute('aria-label', dealer ? `${DEALER_NAME} hand` : 'Your hand');
    const hintHidden = dealer && state.phase === 'player' && state.dealer.length > 1;
    cards.forEach((card, index) => {
      if (hintHidden && index === 1) {
        hand.append(renderCard(card, { faceDown: true, label: 'Dealer hole card, face down' }));
      } else {
        hand.append(renderCard(card));
      }
    });
    return hand;
  }

  function renderSide(who) {
    const dealer = who === 'dealer';
    const section = document.createElement('section');
    section.className = `bj-side ${dealer ? 'bj-dealer' : 'bj-player'}`;
    section.setAttribute('aria-label', dealer ? `${DEALER_NAME}, computer opponent` : 'You');
    const head = document.createElement('div');
    head.className = 'bj-head';
    const nameWrap = document.createElement('div');
    nameWrap.className = 'bj-who';
    const name = document.createElement('span');
    name.className = 'bj-name';
    name.textContent = dealer ? DEALER_NAME : 'You';
    nameWrap.append(name);
    if (dealer) {
      const tag = document.createElement('span');
      tag.className = 'bj-tag';
      tag.textContent = 'Computer';
      nameWrap.append(tag);
    }
    const total = document.createElement('span');
    total.className = 'bj-total';
    total.textContent = dealer ? visibleDealerTotal() : totalLabel(state.hand);
    head.append(nameWrap, total);
    section.append(head, renderHand(dealer ? state.dealer : state.hand, { dealer }));
    return section;
  }

  function highlighted(action) {
    return hint && hint.action === action ? ' is-hint' : '';
  }

  function renderOutcome() {
    const outcome = state.outcome;
    const panel = document.createElement('div');
    panel.className = 'bj-result';
    panel.setAttribute('role', 'region');
    panel.setAttribute('aria-label', 'Hand result');
    panel.dataset.focus = 'result-panel';
    if (outcome.result === 'win' || outcome.result === 'blackjack') panel.classList.add('is-win');
    else if (outcome.result === 'loss') panel.classList.add('is-loss');
    else panel.classList.add('is-push');

    const headline = document.createElement('h2');
    headline.className = 'bj-result-headline';
    headline.textContent = outcome.headline;
    panel.append(headline);
    for (const line of outcome.lines) {
      const p = document.createElement('p');
      p.className = 'bj-result-line';
      p.textContent = line;
      panel.append(p);
    }
    if (state.bankroll < MIN_BET) {
      const actions = document.createElement('div');
      actions.className = 'bj-result-actions';
      actions.append(
        makeButton('Play High Card', 'bj-btn is-primary bj-result-action', 'bonus', 'bonus'),
        makeButton('Start over', 'bj-btn bj-result-secondary', 'new-game', 'new-game'),
      );
      panel.append(actions);
    } else {
      panel.append(makeButton('Next hand', 'bj-btn is-primary bj-result-action', 'next-hand', 'next-hand'));
    }
    return panel;
  }

  function renderBonus() {
    const bonus = state.bonus;
    const wrap = document.createElement('div');
    wrap.className = 'bj-bonus';

    const dealerSide = document.createElement('section');
    dealerSide.className = 'bj-side bj-dealer';
    dealerSide.setAttribute('aria-label', 'Dealer bonus card');
    const dealerHead = document.createElement('div');
    dealerHead.className = 'bj-head';
    const dealerWho = document.createElement('div');
    dealerWho.className = 'bj-who';
    const dealerName = document.createElement('span');
    dealerName.className = 'bj-name';
    dealerName.textContent = DEALER_NAME;
    const dealerTag = document.createElement('span');
    dealerTag.className = 'bj-tag';
    dealerTag.textContent = 'High card';
    dealerWho.append(dealerName, dealerTag);
    const dealerTotal = document.createElement('span');
    dealerTotal.className = 'bj-total';
    dealerTotal.textContent = rankLabel(bonus.dealer.rank);
    dealerHead.append(dealerWho, dealerTotal);
    const dealerHand = document.createElement('div');
    dealerHand.className = 'bj-hand bj-dealer-hand';
    dealerHand.setAttribute('role', 'group');
    dealerHand.setAttribute('aria-label', 'Dealer card');
    dealerHand.append(renderCard(bonus.dealer));
    dealerSide.append(dealerHead, dealerHand);

    const center = document.createElement('div');
    center.className = 'bj-center';
    const prompt = document.createElement('p');
    prompt.className = 'bj-prompt';
    if (bonus.picked === null) {
      prompt.textContent = `High Card: beat the dealer’s ${cardText(bonus.dealer)} to earn $${BONUS_REWARD}. Pick one of the three cards.`;
    } else {
      prompt.textContent = `You picked ${cardText(bonus.choices[bonus.picked])} against the dealer’s ${cardText(bonus.dealer)}.`;
    }
    const choices = document.createElement('div');
    choices.className = 'bj-choices';
    choices.setAttribute('role', 'group');
    choices.setAttribute('aria-label', 'Bonus cards');
    bonus.choices.forEach((card, index) => {
      let button;
      if (bonus.picked === null) {
        button = cardButton(card, { faceDown: true, label: `Pick card ${index + 1} of 3` });
        button.classList.add('bj-choice');
        button.dataset.action = 'bonus-pick';
        button.dataset.index = String(index);
        button.dataset.focus = `bonus-choice-${index}`;
      } else if (bonus.picked === index) {
        button = renderCard(card);
        button.classList.add('bj-choice', 'is-selected');
        button.setAttribute('aria-label', `${cardText(card)}, ${cardName(card)}, your picked card`);
      } else {
        button = renderCard(card, { faceDown: true, label: `Unused card ${index + 1} of 3` });
        button.classList.add('bj-choice');
      }
      choices.append(button);
    });
    center.append(prompt, choices);

    if (bonus.picked === null) {
      wrap.append(dealerSide, center);
      return wrap;
    }

    const picked = bonus.choices[bonus.picked];
    const panel = document.createElement('div');
    panel.className = 'bj-result';
    panel.setAttribute('role', 'region');
    panel.setAttribute('aria-label', 'High Card result');
    if (bonus.outcome === 'win') panel.classList.add('is-win');
    else if (bonus.outcome === 'lose') panel.classList.add('is-loss');
    else panel.classList.add('is-push');
    const headline = document.createElement('h2');
    headline.className = 'bj-result-headline';
    headline.textContent = bonus.outcome === 'win'
      ? `You won $${BONUS_REWARD}!`
      : bonus.outcome === 'tie'
        ? 'Tie. Try again.'
        : 'Dealer’s card is higher.';
    panel.append(headline);
    const line = document.createElement('p');
    line.className = 'bj-result-line';
    line.textContent = bonus.outcome === 'win'
      ? `Your ${cardText(picked)} beats the dealer’s ${cardText(bonus.dealer)}. Bankroll is now $${state.bankroll}.`
      : bonus.outcome === 'tie'
        ? `Your ${cardText(picked)} matches the dealer’s ${cardText(bonus.dealer)}. Try again—it costs nothing.`
        : `Your ${cardText(picked)} loses to the dealer’s ${cardText(bonus.dealer)}. Try again—it costs nothing.`;
    panel.append(line);
    if (bonus.outcome === 'win') {
      panel.append(makeButton('Back to table', 'bj-btn is-primary bj-result-action', 'bonus-finish', 'bonus-finish'));
    } else {
      panel.append(makeButton('Try again', 'bj-btn is-primary bj-result-action', 'bonus-retry', 'bonus-retry'));
    }
    center.append(panel);
    wrap.append(dealerSide, center);
    return wrap;
  }

  function renderCenter() {
    const center = document.createElement('div');
    center.className = 'bj-center';

    if (state.phase === 'bet') {
      const max = maxBetFor(state.bankroll);
      const prompt = document.createElement('p');
      prompt.className = 'bj-prompt';
      if (max < MIN_BET) {
        prompt.textContent = `You’re out of chips. Win a High Card round for $${BONUS_REWARD}, or start over for a fresh $${START_BANKROLL} bankroll.`;
        const actions = document.createElement('div');
        actions.className = 'bj-actions';
        actions.setAttribute('role', 'group');
        actions.setAttribute('aria-label', 'Out of chips options');
        actions.append(
          makeButton('Play High Card', 'bj-btn is-primary', 'bonus', 'bonus'),
          makeButton('Start over', 'bj-btn', 'new-game', 'new-game'),
        );
        center.append(prompt, actions);
        return center;
      }
      prompt.textContent = 'Place your bet, then deal.';
      const panel = document.createElement('div');
      panel.className = 'bj-bet-panel';
      const minus = makeButton('−', 'bj-chip-btn', 'bet-minus', 'bet-minus');
      minus.setAttribute('aria-label', 'Decrease bet by $10');
      minus.disabled = state.bet <= MIN_BET;
      const value = document.createElement('span');
      value.className = 'bj-bet-value';
      value.textContent = `Bet $${state.bet}`;
      const plus = makeButton('+', 'bj-chip-btn', 'bet-plus', 'bet-plus');
      plus.setAttribute('aria-label', 'Increase bet by $10');
      plus.disabled = state.bet >= max;
      panel.append(minus, value, plus);
      const dealButton = makeButton(
        `Deal for $${state.bet}`,
        `bj-btn is-primary bj-deal${highlighted('deal')}`,
        'deal',
        'deal',
      );
      center.append(prompt, panel, dealButton);
      return center;
    }

    if (state.phase === 'player') {
      const prompt = document.createElement('p');
      prompt.className = 'bj-prompt';
      prompt.textContent = playerPrompt();
      const actions = document.createElement('div');
      actions.className = 'bj-actions';
      actions.setAttribute('role', 'group');
      actions.setAttribute('aria-label', 'Hand actions');
      actions.append(
        makeButton('Hit', `bj-btn${highlighted('hit')}`, 'hit', 'hit'),
        makeButton('Stand', `bj-btn${highlighted('stand')}`, 'stand', 'stand'),
      );
      const double = makeButton(
        `Double down ($${state.wager})`,
        `bj-btn${highlighted('double')}`,
        'double',
        'double',
      );
      double.disabled = !canDouble();
      actions.append(double);
      center.append(prompt, actions);
      return center;
    }

    if (state.phase === 'dealer') {
      const prompt = document.createElement('p');
      prompt.className = 'bj-prompt';
      prompt.textContent = 'Dealer reveals the hole card and draws to 17.';
      center.append(prompt);
      return center;
    }

    center.append(renderOutcome());
    return center;
  }

  function render(options = {}) {
    if (disposed) return;
    const active = document.activeElement;
    const explicit = Object.prototype.hasOwnProperty.call(options, 'focusKey');
    const wanted = explicit
      ? options.focusKey
      : (active && root.contains(active) ? active.dataset.focus : undefined);

    if (state.phase !== 'player') {
      if (hint && (state.phase === 'dealer' || state.phase === 'roundOver')) hint = null;
    }

    const fragment = document.createDocumentFragment();
    const table = document.createElement('div');
    table.className = 'bj-table';

    const stats = document.createElement('div');
    stats.className = 'bj-stats';
    const bankroll = document.createElement('span');
    bankroll.className = 'bj-chip';
    bankroll.innerHTML = `Bankroll <b>$${state.bankroll}</b>`;
    const bet = document.createElement('span');
    bet.className = 'bj-chip';
    if (state.phase === 'bonus') {
      bet.innerHTML = `Bonus <b>$${BONUS_REWARD}</b>`;
    } else if (state.phase === 'bet') {
      bet.innerHTML = `Bet <b>${state.bet > 0 ? `$${state.bet}` : '—'}</b>`;
    } else {
      bet.innerHTML = `Bet <b>${state.wager > 0 ? `$${state.wager}` : '—'}</b>`;
    }
    stats.append(bankroll, bet);
    table.append(stats);

    if (state.phase === 'bonus' && state.bonus) {
      table.append(renderBonus());
    } else if (state.dealer.length || state.hand.length) {
      table.append(renderSide('dealer'), renderCenter(), renderSide('player'));
    } else {
      const placeholder = document.createElement('div');
      placeholder.className = 'bj-empty';
      const deckCard = renderCard({ rank: 1, suit: 'S' }, {
        faceDown: true,
        label: 'Face-down deck, waiting for the deal',
      });
      placeholder.append(deckCard);
      table.append(placeholder, renderCenter());
    }

    fragment.append(table);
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
    if (action === 'bet-minus') changeBet(-MIN_BET);
    else if (action === 'bet-plus') changeBet(MIN_BET);
    else if (action === 'deal') deal();
    else if (action === 'hit') hit();
    else if (action === 'stand') stand();
    else if (action === 'double') doubleDown();
    else if (action === 'next-hand') nextHand();
    else if (action === 'bonus') startBonus();
    else if (action === 'bonus-pick') pickBonus(Number(target.dataset.index));
    else if (action === 'bonus-retry') retryBonus();
    else if (action === 'bonus-finish') finishBonus();
    else if (action === 'new-game') newGame();
  }

  root.addEventListener('click', onClick);
  api.on?.('undo', undo);
  api.on?.('hint', showHint);
  api.on?.('new', newGame);

  /* ----------------------------- Lifecycle --------------------------- */

  function resume() {
    if (state.phase === 'bonus' && state.bonus) {
      const focus = state.bonus.picked === null
        ? 'bonus-choice-0'
        : state.bonus.outcome === 'win' ? 'bonus-finish' : 'bonus-retry';
      render({ focusKey: focus });
      if (state.bonus.picked === null) {
        announce(`High Card bonus. Beat the dealer’s ${cardText(state.bonus.dealer)} to earn $${BONUS_REWARD}. Pick a card.`);
      } else {
        announce('Welcome back. Finish or retry the High Card bonus.');
      }
      return;
    }
    if (state.phase === 'roundOver') {
      render({ focusKey: state.bankroll < MIN_BET ? 'bonus' : 'next-hand' });
      if (state.outcome?.headline) announce(`${state.outcome.headline} ${state.outcome.lines.join(' ')}`);
      return;
    }
    if (state.phase === 'dealer') {
      render({ focusKey: 'root' });
      announce('Welcome back. Dealer’s turn.');
      scheduleDealer(650);
      return;
    }
    if (state.phase === 'player') {
      render({ focusKey: 'hit' });
      announce(`Welcome back. ${playerPrompt()}`);
      return;
    }
    state.bet = clampBet(state.bet || DEFAULT_BET, state.bankroll);
    render({ focusKey: state.bet > 0 ? 'deal' : 'bonus' });
    announce(state.bet > 0
      ? `Welcome back. Bankroll $${state.bankroll}. Place your bet and deal.`
      : `You’re out of chips. Win a High Card bonus round to get back in, or start over.`);
  }

  let saved = null;
  try {
    saved = api.load?.();
    if (typeof saved === 'string') saved = JSON.parse(saved);
  } catch {
    saved = null;
  }

  saved = normalizeState(saved);
  if (isValidState(saved)) {
    state = clone(saved);
  } else {
    state = createState();
    save();
  }
  resume();

  return function cleanup() {
    disposed = true;
    clearTimer();
    root.removeEventListener('click', onClick);
    if (root.parentNode) root.remove();
  };
}
