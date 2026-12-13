/* The progress ring: every shape must have the same number of points (so one can turn into another),
   keep its corners, and the wave must settle flat as the progress reaches 100%. */
import { resample, SHAPES, wave, ringHtml } from '../js/ring.js';

let fails = 0;
const ok = (c, m) => { if (c) console.log('  ok ' + m); else { console.log('FAIL ' + m); fails++; } };
const N = SHAPES.idle.length;

console.log('shapes');
ok(Object.values(SHAPES).every(s => s.length === N), `every shape has ${N} points`);
ok(wave(0, 4).length === N, 'the wave has the same number of points');
const tick = SHAPES.done;
ok(tick.some(q => q[0] === 29 && q[1] === 41), 'the tick keeps its corner');
ok(tick[0][0] === 21 && tick[N - 1][0] === 43, 'the tick starts and ends where it should');
const arrow = SHAPES.idle;
ok(arrow.some(q => q[0] === 24 && q[1] === 34) && arrow.some(q => q[0] === 40 && q[1] === 34), 'the arrow keeps both wings');
ok(SHAPES.fail.every(q => q[1] === 32), 'the failed dash is flat');
ok(resample([[0, 0], [10, 0]], 5).map(q => q[0]).join() === '0,2.5,5,7.5,10', 'points are evenly spread along a line');

console.log('wave');
const flat = wave(1.3, 0);
ok(flat.every(q => Math.abs(q[1] - 32) < 1e-9), 'an amplitude of 0 gives a flat line');
const w = wave(0.7, 4.6);
ok(Math.abs(w[0][1] - 32) < 1e-9 && Math.abs(w[N - 1][1] - 32) < 1e-9, 'the ends of the wave stay on the middle line');
ok(Math.max(...w.map(q => Math.abs(q[1] - 32))) > 2, 'a wave with an amplitude moves up and down');

console.log('markup');
const h = ringHtml({ key: 'f1', state: 'busy', p: 0.5, size: 'lg' });
ok(/data-st="busy"/.test(h) && /data-rk="f1"/.test(h) && /stroke-dasharray="50\.0 100"/.test(h), 'a busy ring at 50% has half its arc drawn');
ok(/aria-label="In progress"/.test(h) && /role="img"/.test(h), 'the ring has an accessible name');
ok(/aria-label="Failed"/.test(ringHtml({ key: 'x', state: 'fail', p: 0.3 })), 'a failed ring says so');
ok(/data-st="idle"/.test(ringHtml({ key: 'x', state: 'nonsense' })), 'an unknown state falls back to idle');

if (fails) { console.log(`\n${fails} FAILED`); process.exit(1); }
console.log('OK ring');
