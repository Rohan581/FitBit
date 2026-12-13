import test from 'node:test';
import assert from 'node:assert';
import { formatQuantity } from '../client/src/lib/formatQuantity.js';

// The regression: scaling produced numbers rounded to 1/8 tsp and then
// converted upward, printing "6¾ tbsp" of curd and "3⅜ tbsp" of milk.
test('scaled volumes come out as measurements a kitchen has', () => {
  assert.strictEqual(formatQuantity(6.75, 'tbsp', 'curd'), '7 tbsp');
  assert.strictEqual(formatQuantity(3.375, 'tbsp', 'milk'), '3½ tbsp');
  assert.strictEqual(formatQuantity(1.125, 'tbsp', 'hot sauce'), '1 tbsp');
  assert.strictEqual(formatQuantity(1.125, 'tsp', 'salt'), '1¼ tsp');
});

test('never prints an eighth of a tablespoon or a cup', () => {
  const awkward = ['⅛', '⅜', '⅝', '⅞', '⅓', '⅔'];
  for (let n = 0.1; n <= 24; n += 0.07) {
    for (const unit of ['tsp', 'tbsp', 'cup']) {
      const out = formatQuantity(n, unit, 'water');
      if (/tbsp|cup/.test(out)) {
        for (const ch of awkward) {
          assert.ok(!out.includes(ch), `${n} ${unit} -> "${out}" uses an unmeasurable fraction`);
        }
      }
    }
  }
});

test('teaspoons snap to quarters', () => {
  assert.strictEqual(formatQuantity(0.3, 'tsp', 'salt'), '¼ tsp');
  assert.strictEqual(formatQuantity(0.6, 'tsp', 'salt'), '½ tsp');
  assert.strictEqual(formatQuantity(2, 'tsp', 'paprika'), '2 tsp');
});

test('tablespoons snap to halves up to 4, then whole', () => {
  assert.strictEqual(formatQuantity(1.3, 'tbsp', 'oil'), '1½ tbsp');
  assert.strictEqual(formatQuantity(2.2, 'tbsp', 'oil'), '2 tbsp');
  assert.strictEqual(formatQuantity(5.4, 'tbsp', 'curd'), '5 tbsp');
  assert.strictEqual(formatQuantity(6.75, 'tbsp', 'curd'), '7 tbsp');
});

test('a cup and over snaps to quarter cups', () => {
  assert.strictEqual(formatQuantity(1, 'cup', 'curd'), '1 cup');
  assert.strictEqual(formatQuantity(1.2, 'cup', 'curd'), '1¼ cups');
  assert.strictEqual(formatQuantity(16.9, 'tbsp', 'curd'), '1 cup');
});

test('weights stay in 5 g steps and eggs stay whole', () => {
  assert.strictEqual(formatQuantity(57, 'g', 'panko'), '55g');
  assert.strictEqual(formatQuantity(452, 'g', 'chicken thighs'), '450g');
  assert.strictEqual(formatQuantity(1.4, 'count', '1 egg, beaten'), '1');
  assert.strictEqual(formatQuantity(1.6, 'count', 'egg'), '2');
  assert.strictEqual(formatQuantity(0.4, 'count', 'egg'), '1', 'never ask for 0 eggs');
});

test('a trace amount reads as a pinch rather than zero', () => {
  assert.strictEqual(formatQuantity(0.05, 'tsp', 'cayenne'), 'a pinch');
  assert.strictEqual(formatQuantity(1, 'pinch', 'salt'), 'a pinch');
});
