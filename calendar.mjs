export const categories = {
  sale: { label: 'Salé', emoji: '🥖' },
  sucre: { label: 'Sucré', emoji: '🍰' },
  boisson: { label: 'Boissons', emoji: '☕' },
  autre: { label: 'Autres', emoji: '✨' }
};

export function dateKey(date) {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
}

export function parseDate(value) {
  const [year, month, day] = value.split('-').map(Number);
  return new Date(year, month - 1, day, 12);
}

export function monthRange(month) {
  return [dateKey(new Date(month.getFullYear(), month.getMonth(), 1)), dateKey(new Date(month.getFullYear(), month.getMonth() + 1, 1))];
}

export function calendarDays(month) {
  const start = new Date(month.getFullYear(), month.getMonth(), 1, 12);
  const offset = (start.getDay() + 6) % 7;
  const count = Math.ceil((offset + new Date(month.getFullYear(), month.getMonth() + 1, 0).getDate()) / 7) * 7;
  start.setDate(start.getDate() - offset);
  return Array.from({ length: count }, (_, index) => new Date(start.getFullYear(), start.getMonth(), start.getDate() + index, 12));
}

export function sortMeals(meals) {
  return [...meals].sort((a, b) => `${a.date}T${a.time}`.localeCompare(`${b.date}T${b.time}`) || a.name.localeCompare(b.name, 'fr'));
}

export function validateMeal(meal) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(meal.date) || dateKey(parseDate(meal.date)) !== meal.date || meal.date < '1900-01-01' || meal.date > '2100-12-31') throw new Error('Choisissez une date valide entre 1900 et 2100.');
  if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(meal.time)) throw new Error('Choisissez une heure valide.');
  if (!meal.name.trim() || meal.name.length > 40) throw new Error('Indiquez votre prénom (40 caractères maximum).');
  if (!meal.food.trim() || meal.food.length > 80) throw new Error('Indiquez ce que vous ramenez (80 caractères maximum).');
  if (!Object.hasOwn(categories, meal.category)) throw new Error('Choisissez une catégorie valide.');
  if (meal.note.length > 300) throw new Error('La précision doit faire 300 caractères maximum.');
  return meal;
}
