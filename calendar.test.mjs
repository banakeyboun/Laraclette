import test from 'node:test';
import assert from 'node:assert/strict';
import { calendarDays, dateKey, monthRange, sortMeals, validateMeal } from './calendar.mjs';

test('Calendrier du lundi au dimanche, février bissextile et mois sur six semaines', () => {
  const february = calendarDays(new Date(2024, 1, 1));
  assert.equal(february[0].getDay(), 1);
  assert.equal(february.at(-1).getDay(), 0);
  assert.equal(february.filter((date) => date.getMonth() === 1).length, 29);
  assert.equal(calendarDays(new Date(2026, 7, 1)).length, 42);
  assert.equal(calendarDays(new Date(2027, 1, 1)).length, 28);
});

test('Les bornes de décembre passent à janvier sans décalage UTC', () => {
  assert.deepEqual(monthRange(new Date(2026, 11, 1)), ['2026-12-01', '2027-01-01']);
  assert.equal(dateKey(new Date(2026, 11, 18, 0, 1)), '2026-12-18');
});

test('Contributions triées par date puis heure, sans modifier le tableau', () => {
  const meals = [{ date: '2026-12-19', time: '09:00', name: 'Alex' }, { date: '2026-12-18', time: '12:00', name: 'Camille' }, { date: '2026-12-18', time: '09:00', name: 'Léa' }];
  assert.deepEqual(sortMeals(meals).map((meal) => meal.name), ['Léa', 'Camille', 'Alex']);
  assert.equal(meals[0].name, 'Alex');
});

test('Validation des dates impossibles, champs vides et catégories inconnues', () => {
  const valid = { date: '2024-02-29', time: '12:00', name: 'Camille', food: 'Quiche', category: 'sale', note: '' };
  assert.equal(validateMeal(valid), valid);
  for (const change of [{ date: '2025-02-29' }, { date: '2026-04-31' }, { date: '2101-01-01' }, { time: '24:00' }, { name: '   ' }, { food: '' }, { category: 'inconnue' }, { category: 'toString' }, { note: 'a'.repeat(301) }]) assert.throws(() => validateMeal({ ...valid, ...change }));
});
