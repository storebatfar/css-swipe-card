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

const states = (o) => Object.fromEntries(Object.entries(o).map(([k, v]) => [k, { state: v }]));
const RULES = { start_card: 2, start_card_rules: [{ card: 1, conditions: [
  { entity: 'binary_sensor.car_charging', state: 'on' }, { entity: 'switch.car_connected', state: 'on' }] }] };

test('rules pick the first matching card, else start_card', () => {
  assert.equal(Card.startCardNumber(RULES, states({ 'binary_sensor.car_charging': 'on', 'switch.car_connected': 'on' })), 1);
  assert.equal(Card.startCardNumber(RULES, states({ 'binary_sensor.car_charging': 'on', 'switch.car_connected': 'off' })), 2);
  assert.equal(Card.startCardNumber(RULES, states({})), 2);
  assert.equal(Card.startCardNumber({ start_card_rules: [] }, states({})), null);
});

test('shorthand rule, state lists and state_not', () => {
  const s = states({ 'sensor.x': 'b' });
  assert.ok(Card.ruleMatches({ entity: 'sensor.x', state: ['a', 'b'] }, s));
  assert.ok(!Card.ruleMatches({ entity: 'sensor.x', state_not: 'b' }, s));
  assert.ok(Card.ruleMatches({ entity: 'sensor.missing', state_not: 'on' }, s));
});

function fakeCard(width) {
  const c = Object.create(Card.prototype);
  c.config = { template: 'slider-horizontal', ...RULES };
  c.calls = [];
  const slider = { scrollTo: (o) => { c.calls.push(o); slider.scrollLeft = o.left; }, scrollLeft: 0, clientWidth: width };
  c.slider = slider;
  c.shadowRoot = { querySelector: () => slider };
  c._cards = [0, 1, 2].map(() => ({ clientWidth: width, clientHeight: 100 }));
  c.currentIndex = 0;
  c.updatePagination = () => {};
  c.publishCurrentSlide = () => {};
  c.publishSlideCssVariables = () => {};
  return c;
}

test('opens instantly on the rule page, then only moves when the result changes', () => {
  const c = fakeCard(300);
  c._hass = { states: states({ 'binary_sensor.car_charging': 'off', 'switch.car_connected': 'on' }) };
  c.applyStartCard();
  flush();
  assert.deepEqual(c.calls, [{ left: 316, behavior: 'instant' }]);
  assert.equal(c.currentIndex, 1);
  c.applyStartCard();
  assert.equal(c.calls.length, 1);
  c._hass = { states: states({ 'binary_sensor.car_charging': 'on', 'switch.car_connected': 'on' }) };
  c.applyStartCard();
  assert.deepEqual(c.calls[1], { left: 0, behavior: 'smooth' });
});

test('a swiper without layout waits and jumps once it has a width', () => {
  const c = fakeCard(0);
  c._hass = { states: states({}) };
  c.applyStartCard();
  assert.equal(c.calls.length, 0);
  c._cards.forEach((x) => { x.clientWidth = 300; });
  c.applyStartCard();
  assert.deepEqual(c.calls, [{ left: 316, behavior: 'instant' }]);
});

test('a slider put back on the first slide is corrected until the user touches it', () => {
  const c = fakeCard(300);
  c._hass = { states: states({}) };
  c.applyStartCard();
  flush();
  c.slider.scrollLeft = 0;
  c.applyStartCard();
  flush();
  assert.equal(c.slider.scrollLeft, 316);
  c._userMoved = true;
  c.slider.scrollLeft = 0;
  c.applyStartCard();
  flush();
  assert.equal(c.slider.scrollLeft, 0);
});

test('an instant jump the browser drops is retried on the next frame', () => {
  const c = fakeCard(300);
  let drop = true;
  const orig = c.slider.scrollTo;
  c.slider.scrollTo = (o) => { c.calls.push(o); if (!drop) c.slider.scrollLeft = o.left; drop = false; };
  c._hass = { states: states({}) };
  c.applyStartCard();
  flush();
  assert.equal(c.calls.length, 2);
  assert.equal(c.slider.scrollLeft, 316);
  assert.equal(c.currentIndex, 1);
});

test('touchAxis: first movement along the swipe axis is claimed', () => {
  const s = { x: 100, y: 100 };
  assert.equal(Card.touchAxis(s, 100, 100, true), null);
  assert.equal(Card.touchAxis(s, 112, 103, true), 'own');
  assert.equal(Card.touchAxis(s, 103, 112, true), 'other');
  assert.equal(Card.touchAxis(s, 103, 112, false), 'own');
});

test('claimSwipes stops sideways touchmoves before they reach a child, lets vertical ones and taps through', () => {
  const c = Object.create(Card.prototype);
  c.config = { template: 'slider-horizontal' };
  const handlers = {};
  const slider = { addEventListener: (type, fn, opts) => { handlers[type] = { fn, opts }; } };
  c.claimSwipes(slider);
  assert.equal(handlers.touchmove.opts.capture, true);
  const ev = (x, y) => { const e = { touches: [{ clientX: x, clientY: y }], stopped: false }; e.stopPropagation = () => { e.stopped = true; }; return e; };
  handlers.touchstart.fn({ touches: [{ clientX: 100, clientY: 100 }] });
  const m1 = ev(110, 102); handlers.touchmove.fn(m1);
  const m2 = ev(90, 140); handlers.touchmove.fn(m2);
  assert.ok(m1.stopped && m2.stopped, 'a gesture that starts sideways stays claimed');
  handlers.touchend.fn({});
  handlers.touchstart.fn({ touches: [{ clientX: 100, clientY: 100 }] });
  const v = ev(102, 120); handlers.touchmove.fn(v);
  assert.equal(v.stopped, false, 'vertical drags reach the child');
  handlers.touchend.fn({});
  const after = ev(150, 100); handlers.touchmove.fn(after);
  assert.equal(after.stopped, false, 'no touch in progress after touchend (taps never move)');
});
