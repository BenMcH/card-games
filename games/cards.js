export const suits = Object.freeze({ S: '♠', H: '♥', C: '♣', D: '♦' });
export const suitNames = Object.freeze({ S: 'spades', H: 'hearts', C: 'clubs', D: 'diamonds' });
export const rankLabel = rank => ({ 1: 'A', 11: 'J', 12: 'Q', 13: 'K' })[rank] ?? String(rank);
export const cardName = ({ rank, suit }) =>
  `${({ 1: 'Ace', 11: 'Jack', 12: 'Queen', 13: 'King' })[rank] ?? rank} of ${suitNames[suit]}`;
export const isRed = suit => suit === 'H' || suit === 'D';

export function shuffle(cards) {
  const result = cards.slice();
  for (let i = result.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [result[i], result[j]] = [result[j], result[i]];
  }
  return result;
}

export function deck(copies = 1) {
  const cards = [];
  for (let copy = 0; copy < copies; copy++) {
    for (const suit of Object.keys(suits)) {
      for (let rank = 1; rank <= 13; rank++) {
        cards.push({ id: `${copy}-${suit}-${rank}`, rank, suit });
      }
    }
  }
  return shuffle(cards);
}

export function cardButton(card, { faceDown = false, selected = false, label } = {}) {
  const button = document.createElement('button');
  button.type = 'button';
  button.className = 'playing-card';
  const name = label ?? (faceDown ? 'Face-down card' : cardName(card));
  button.setAttribute('aria-label', faceDown ? name : `${rankLabel(card.rank)}${suits[card.suit]}, ${name}`);

  if (faceDown) {
    button.classList.add('card-back');
  } else {
    button.classList.toggle('red', isRed(card.suit));
    if (selected) {
      button.classList.add('is-selected');
      button.setAttribute('aria-pressed', 'true');
    }
    const corner = document.createElement('span');
    corner.className = 'card-corner';
    const rank = document.createElement('span');
    rank.textContent = rankLabel(card.rank);
    const pip = document.createElement('span');
    pip.textContent = suits[card.suit];
    corner.append(rank, pip);
    const center = document.createElement('span');
    center.className = 'card-pip';
    center.textContent = suits[card.suit];
    corner.setAttribute('aria-hidden', 'true');
    center.setAttribute('aria-hidden', 'true');
    button.append(corner, center);
  }

  return button;
}
