// The sound module must load and stay silent outside a browser, and must turn the rules' events into the right sounds.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createGame, step, TYPES } from '../public/game/sim.mjs';
import * as Sound from '../public/game/sound.mjs';

test('sound: loads without a browser, and play() is a quiet no-op there', () => {
  assert.ok(Sound.names.length >= 25);
  assert.equal(Sound.play('rifle'), false);
  assert.equal(Sound.play('no such sound'), false);
});

test('sound: events and firing become sounds; nothing out of sight is heard; the battle is not changed', () => {
  const heard = [];
  Sound._test((name, o) => heard.push([name, o]));
  const fake = (events, units = []) => ({ tick: 1, units, events });
  const unit = (type, side, more = {}) => ({ id: 0, type, side, alive: true, x: 10, y: 10, shield: 0, lastHitTick: -99, firing: false, models: [{ alive: true, tu: -1 }], ...more });
  const names = () => heard.splice(0).map(h => h[0]);

  Sound.frame(fake([{ type: 'down', x: 5, y: 5, side: 1, unitType: 'grazer' }, { type: 'down', x: 5, y: 5, side: 0, unitType: 'line' }]), { me: 0, danger: false });
  assert.deepEqual(names(), ['feralDie', 'mechDown']);
  Sound.frame(fake([{ type: 'down', x: 5, y: 5, side: 1, unitType: 'grazer' }, { type: 'bomb', x: 5, y: 5 }]), { me: 0, danger: false, sees: () => false });
  assert.deepEqual(names(), [], 'out of sight is silent');
  Sound.frame(fake([{ type: 'captured', side: 0, from: 1 }, { type: 'captured', side: 1, from: 0 }, { type: 'captured', side: 1, from: 2 },
    { type: 'built', side: 0 }, { type: 'built', side: 1 }, { type: 'research', side: 0 }, { type: 'refit', side: 0 }]), { me: 0, danger: false });
  assert.deepEqual(names(), ['capture', 'lost', 'built', 'research', 'refit']);
  Sound.frame(fake([{ type: 'destroyed', unit: 0, side: 1, unitType: 'nest' }, { type: 'over', winner: 0 }, { type: 'over', winner: 0 }], [unit('nest', 1, { alive: false })]), { me: 0, danger: false });
  assert.deepEqual(names(), ['nestDown', 'victory'], 'the ending sounds once');
  Sound.frame(fake([{ type: 'out', side: 0 }]), { me: 0, raid: true, danger: true });
  assert.deepEqual(names(), ['defeat', 'raid', 'alarm']);

  // a siege battalion firing is heard at once and its shell lands a moment later
  const b = fake([], [unit('siege', 0, { firing: true })]);
  for (let i = 0; i < 40; i++) { b.tick = i; Sound.frame(b, { me: 0, danger: false }); }
  const got = names();
  assert.ok(got.includes('siegeFire') && got.includes('shell') && got.indexOf('siegeFire') < got.indexOf('shell'));

  // a real game: every sound asked for exists, and listening changes nothing
  const a = createGame({ seed: 7 }), c = createGame({ seed: 7 });
  for (let i = 0; i < 1500; i++) { step(a, []); step(c, []); Sound.frame(a, { me: 0, danger: false }); }
  assert.deepEqual(JSON.stringify(a.units), JSON.stringify(c.units));
  for (const [name] of heard) assert.ok(Sound.names.includes(name), name);
  for (const t of Object.keys(TYPES)) assert.equal(t, t.toLowerCase());
  Sound._test(null);
});
