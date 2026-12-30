import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

globalThis.HTMLElement = class { attachShadow() { this.shadowRoot = { innerHTML: '', querySelector: () => null }; } };
globalThis.customElements = { define: (n, c) => { globalThis.__card = c; } };
globalThis.window = globalThis;
globalThis.getComputedStyle = () => ({ columnGap: '16px', rowGap: '16px' });
const frames = [];
globalThis.requestAnimationFrame = (fn) => frames.push(fn);
const flush = () => { while (frames.length) frames.shift()(); };
new Function(readFileSync(new URL('../dist/css-swipe-card.js', import.meta.url), 'utf8'))();
const Card = globalThis.__card;

function makeCard() {
  const c = Object.create(Card.prototype);
  c.config = { template: 'slider-horizontal', cardId: 'swipe_test' };
  c.currentIndex = 0;
  c.shadowRoot = { querySelector: () => null };
  c.scrolled = [];
  c.scrollToCardByIndex = (i) => { c.scrolled.push(i); return Promise.resolve(); };
  return c;
}

function makeHass(value, subscriptions) {
  return {
    states: { 'input_number.swipe_test': { state: String(value) } },
    connection: { subscribeEvents: (...args) => { subscriptions.push(args); return Promise.resolve(() => {}); } },
    callService: () => Promise.resolve(),
  };
}

test('the card never subscribes to Home Assistant events', () => {
  const subs = [];
  const card = makeCard();
  card.hass = makeHass(0, subs);
  card.hass = makeHass(0, subs);
  card.hass = makeHass(0, subs);
  assert.equal(subs.length, 0);
});

test('a change of input_number.<cardId> still moves the slider', () => {
  const subs = [];
  const card = makeCard();
  card.hass = makeHass(0, subs);
  flush();
  assert.deepEqual(card.scrolled, []);
  card.hass = makeHass(3, subs);
  flush();
  assert.deepEqual(card.scrolled, [2]);
});

test('the card reports the new version', () => {
  assert.equal(Card.version, 'v2026.11');
});
