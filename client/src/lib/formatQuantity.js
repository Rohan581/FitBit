/* ── Measuring-spoon quantities ─────────────────────────────────────────────
 *
 * Scaling a recipe produces arbitrary numbers; a cook needs numbers they own a
 * spoon for. This used to round everything to the nearest 1/8 teaspoon and
 * then convert upward, so a scaled 20.25 tsp of curd printed as "6¾ tbsp" and
 * 10.125 tsp of milk as "3⅜ tbsp" — technically fractions, useless in a
 * kitchen.
 *
 * Round in the unit the number will be shown in, at the granularity real
 * measuring spoons have:
 *   under 1 tbsp        → quarter teaspoons
 *   1 tbsp to 4 tbsp    → half tablespoons
 *   4 tbsp to 1 cup     → whole tablespoons
 *   1 cup and up        → quarter cups
 *
 * This file is the single copy. It was duplicated across CookMode and
 * CookRecipeDetail, which is how the bug outlived being noticed.
 */

const FRACS = {
  0.125: '⅛', 0.25: '¼', 0.333: '⅓', 0.375: '⅜',
  0.5: '½', 0.625: '⅝', 0.667: '⅔', 0.75: '¾', 0.875: '⅞',
};

export function toFraction(val) {
  const whole = Math.floor(val);
  const frac = val - whole;
  let bestKey = null;
  let bestDist = Infinity;
  for (const k of Object.keys(FRACS)) {
    const d = Math.abs(frac - Number(k));
    if (d < bestDist) { bestDist = d; bestKey = k; }
  }
  if (bestDist > 0.06) {
    return whole > 0 ? String(whole) : '0';
  }
  const fracChar = FRACS[bestKey];
  return whole > 0 ? `${whole}${fracChar}` : fracChar;
}

/** Round to the nearest 1/step, e.g. step 4 gives quarters. */
const snap = (value, step) => Math.round(value * step) / step;

/** Render a number that may or may not have a fractional part. */
const render = (value) => (value % 1 === 0 ? String(value) : toFraction(value));

export function formatQuantity(amount, unit, ingredientName) {
  if (!unit || !amount) return '';
  const u = unit.toLowerCase();
  const name = (ingredientName || '').toLowerCase();

  if (u === 'pinch') return 'a pinch';

  // Weights are read off a scale, so 5 g steps are fine and always will be.
  if (u === 'g') {
    const rounded = Math.round(amount / 5) * 5;
    return `${Math.max(5, rounded)}g`;
  }

  // Eggs come whole; everything else countable can be halved.
  if (u === 'count') {
    const isEgg = /\begg\b/.test(name) || /\begg white/.test(name);
    const rounded = isEgg ? Math.max(1, Math.round(amount)) : snap(amount, 2);
    return render(rounded);
  }

  let tsp = amount;
  if (u === 'tbsp') tsp = amount * 3;
  else if (u === 'cup') tsp = amount * 48;

  if (tsp >= 48) {
    const cups = snap(tsp / 48, 4);
    return `${render(cups)} cup${cups > 1 ? 's' : ''}`;
  }
  if (tsp >= 12) {
    // 4 tbsp and up: whole tablespoons. Eighths of a cup read worse than
    // "7 tbsp" does, and nobody measures ⅜ of a cup.
    return `${Math.round(tsp / 3)} tbsp`;
  }
  if (tsp >= 3) {
    const tbsp = snap(tsp / 3, 2);
    return `${render(tbsp)} tbsp`;
  }
  const quarters = snap(tsp, 4);
  if (quarters < 0.25) return 'a pinch';
  return `${render(quarters)} tsp`;
}
