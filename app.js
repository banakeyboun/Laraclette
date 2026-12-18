import { categories, dateKey, parseDate, monthRange, calendarDays, sortMeals, validateMeal } from './calendar.mjs';
import { SUPABASE_URL, SUPABASE_PUBLIC_KEY } from './config.js';

const $ = (id) => document.getElementById(id);
const today = dateKey(new Date());
const state = { month: new Date(new Date().getFullYear(), new Date().getMonth(), 1), meals: [], category: 'all', mine: false, view: 'calendar', config: null, session: null, editing: null, busy: false, loading: false, request: 0 };
let toastTimer;

function message(id, text = '') {
  $(id).textContent = text;
  $(id).hidden = !text;
}

function toast(text) {
  clearTimeout(toastTimer);
  message('toast', text);
  toastTimer = setTimeout(() => message('toast'), 5000);
}

function readStorage(storage, key) {
  const value = storage.getItem(key);
  return value ? JSON.parse(value) : null;
}

function validateConfig(url, key) {
  const parsed = new URL(url);
  if (parsed.protocol !== 'https:' || !parsed.hostname.endsWith('.supabase.co') || parsed.username || parsed.password || parsed.pathname !== '/' || parsed.search || parsed.hash) throw new Error('Utilisez l’URL HTTPS de votre projet, au format https://votre-projet.supabase.co.');
  if (key.startsWith('sb_publishable_') && key.length > 20) return { url: parsed.origin, key };
  try {
    const payload = JSON.parse(atob(key.split('.')[1].replace(/-/g, '+').replace(/_/g, '/')));
    if (payload.role === 'anon') return { url: parsed.origin, key };
  } catch {
    throw new Error('Clé publique invalide. Copiez la clé publishable ou anon depuis Supabase.');
  }
  throw new Error('Clé refusée : utilisez uniquement une clé publique publishable ou anon, jamais service_role.');
}

function ownerId() { return state.config ? state.session?.user?.id : 'demo'; }
function canEdit(meal) { return meal.owner_id === ownerId(); }

function demoMeals() {
  const stored = readStorage(localStorage, 'raclette-demo');
  if (stored !== null) {
    if (!Array.isArray(stored)) throw new Error('Les données de démonstration sont invalides.');
    stored.forEach(validateMeal);
    return stored;
  }
  const month = state.month;
  const lastDay = new Date(month.getFullYear(), month.getMonth() + 1, 0).getDate();
  const base = Math.min(new Date().getDate(), lastDay - 6);
  const examples = [
    [0, 'Camille', 'Quiche aux légumes', 'sale', '12:00', 'Une quiche pour 6. Contient œufs, lait et gluten.'],
    [1, 'Thomas', 'Cookies maison', 'sucre', '10:00', 'Une douzaine de cookies. Contient gluten, œufs et lait.'],
    [2, 'Sarah', 'Pain & fromages', 'sale', '12:15', 'Pour la pause déjeuner. Contient gluten et lait.'],
    [2, 'Hugo', 'Jus de pommes', 'boisson', '12:00', 'Deux grandes bouteilles.'],
    [4, 'Léa', 'Gâteau au chocolat', 'sucre', '15:00', 'Contient œufs et lait.'],
    [6, 'Alex', 'Café pour l’équipe', 'boisson', '09:00', 'Pour bien commencer la journée !']
  ].map(([offset, name, food, category, time, note]) => ({ id: crypto.randomUUID(), date: dateKey(new Date(month.getFullYear(), month.getMonth(), base + offset)), name, food, category, time, note, owner_id: 'demo' }));
  localStorage.setItem('raclette-demo', JSON.stringify(examples));
  return examples;
}

async function request(path, { method = 'GET', body, token } = {}) {
  const headers = { apikey: state.config.key, 'Content-Type': 'application/json' };
  if (token) headers.Authorization = `Bearer ${token}`;
  if (path.startsWith('/rest/v1/') && method !== 'GET') headers.Prefer = 'return=representation';
  const response = await fetch(`${state.config.url}${path}`, { method, headers, body: body === undefined ? undefined : JSON.stringify(body), signal: AbortSignal.timeout(15000) });
  const text = await response.text();
  let data;
  try { data = text ? JSON.parse(text) : null; } catch { throw new Error('Réponse inattendue de Supabase. Vérifiez l’URL du projet.'); }
  if (!response.ok) {
    if (response.status === 401) throw new Error('Votre session a expiré ou vos identifiants sont incorrects. Reconnectez-vous.');
    if (response.status === 403 || data?.code === '42501') throw new Error('Accès refusé. Vérifiez que votre e-mail est autorisé dans la table raclette_members.');
    throw new Error(data?.msg || data?.error_description || data?.message || `Supabase a renvoyé une erreur (${response.status}).`);
  }
  return data;
}

function setSession(session) {
  if (session) {
    const next = { ...session, expires_at: session.expires_at || Math.floor(Date.now() / 1000) + session.expires_in };
    sessionStorage.setItem('raclette-session', JSON.stringify(next));
    state.session = next;
  } else {
    sessionStorage.removeItem('raclette-session');
    state.session = null;
  }
  updateConnection();
}

async function accessToken() {
  if (!state.session) throw new Error('Connectez-vous à votre compte pour accéder au calendrier partagé.');
  if (state.session.expires_at < Date.now() / 1000 + 60) {
    const renewed = await request('/auth/v1/token?grant_type=refresh_token', { method: 'POST', body: { refresh_token: state.session.refresh_token } });
    setSession(renewed);
  }
  return state.session.access_token;
}

function updateConnection() {
  $('connection-label').textContent = state.config ? (state.session ? 'Calendrier partagé' : 'Connexion requise') : 'Démo · sur cet appareil';
  $('account').textContent = state.session ? state.session.user.email.slice(0, 1).toUpperCase() : 'U';
  $('mode-message').textContent = state.config ? (state.session ? 'Supabase est configuré. Les contributions enregistrées sont partagées avec les membres autorisés.' : 'Supabase est configuré. Connectez-vous pour accéder au calendrier de l’équipe.') : 'Les exemples restent sur cet appareil. Connectez Supabase pour partager avec l’équipe.';
  $('setup-link').textContent = state.config ? 'Mon compte ↗' : 'Configurer ↗';
  $('auth-section').hidden = !state.config;
  $('auth-form').hidden = !!state.session;
  $('sign-out').hidden = !state.session;
  $('auth-state').textContent = state.session ? `Connecté : ${state.session.user.email}` : 'Utilisez l’e-mail autorisé par l’administrateur de votre calendrier.';
}

async function loadMeals() {
  const currentRequest = ++state.request;
  state.loading = true;
  $('refresh').disabled = true;
  message('load-error');
  state.meals = [];
  render();
  try {
    let meals;
    const [start, end] = monthRange(state.month);
    if (state.config) {
      if (!state.session) return;
      const token = await accessToken();
      const members = await request('/rest/v1/raclette_members?select=email', { token });
      if (!members.length) throw new Error('Votre e-mail n’est pas encore autorisé. Demandez à l’administrateur de l’ajouter dans raclette_members.');
      meals = await request(`/rest/v1/raclette_meals?select=*&date=gte.${start}&date=lt.${end}&order=date.asc,time.asc`, { token });
    } else meals = demoMeals().filter((meal) => meal.date >= start && meal.date < end);
    if (currentRequest !== state.request) return;
    state.meals = sortMeals(meals);
  } catch (error) {
    if (currentRequest !== state.request) return;
    message('load-error', `Impossible de charger le calendrier. ${error.message}`);
  } finally {
    if (currentRequest === state.request) {
      state.loading = false;
      $('refresh').disabled = false;
      render();
    }
  }
}

function visibleMeals() { return state.meals.filter((meal) => (state.category === 'all' || meal.category === state.category) && (!state.mine || canEdit(meal))); }

function element(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

function mealButton(meal) {
  const button = element('button', `event ${meal.category}`);
  button.type = 'button';
  button.append(element('span', 'event-name', `${categories[meal.category].emoji} ${meal.name}`), element('span', 'event-food', meal.food));
  button.setAttribute('aria-label', `${meal.name} apporte ${meal.food}, le ${parseDate(meal.date).toLocaleDateString('fr-FR')} à ${meal.time.slice(0, 5)}`);
  button.title = `${meal.name} · ${meal.food} · ${meal.time.slice(0, 5)}`;
  button.addEventListener('click', () => openMeal(meal.date, meal));
  return button;
}

function emptyText(container, text) {
  const empty = element('div', 'empty-state');
  empty.append(element('span', '', '🍽️'), document.createTextNode(text));
  container.append(empty);
}

function render() {
  const meals = visibleMeals();
  $('month-label').textContent = state.month.toLocaleDateString('fr-FR', { month: 'long', year: 'numeric' });
  $('meal-count').textContent = state.meals.length;
  $('people-count').textContent = new Set(state.meals.map((meal) => state.config ? meal.owner_id : meal.name.toLocaleLowerCase('fr-FR'))).size;
  $('days-count').textContent = new Set(state.meals.map((meal) => meal.date)).size;
  $('calendar-container').hidden = state.view !== 'calendar';
  $('agenda').hidden = state.view !== 'list';
  document.body.classList.toggle('mine-mode', state.mine);
  $('nav-calendar').classList.toggle('active', !state.mine);
  $('nav-mine').classList.toggle('active', state.mine);
  const grid = $('calendar-grid');
  grid.replaceChildren();
  for (const date of calendarDays(state.month)) {
    const key = dateKey(date);
    const outside = date.getMonth() !== state.month.getMonth();
    const day = element('div', `day${outside ? ' outside' : ''}${date.getDay() === 0 || date.getDay() === 6 ? ' weekend' : ''}${key === today ? ' is-today' : ''}`);
    const number = element('button', 'day-number', date.getDate());
    number.setAttribute('aria-label', `Ajouter une contribution le ${date.toLocaleDateString('fr-FR', { dateStyle: 'full' })}`);
    if (key === today) number.setAttribute('aria-current', 'date');
    number.addEventListener('click', () => openMeal(key));
    day.append(number);
    const contributions = meals.filter((meal) => meal.date === key);
    contributions.slice(0, 2).forEach((meal) => day.append(mealButton(meal)));
    if (contributions.length > 2) {
      const more = element('button', 'more-events', `+ ${contributions.length - 2} autres`);
      more.addEventListener('click', () => { setView('list'); $('agenda').querySelector(`[data-date="${key}"]`)?.scrollIntoView({ block: 'center' }); });
      day.append(more);
    }
    grid.append(day);
  }
  const agenda = $('agenda');
  agenda.replaceChildren();
  for (const key of [...new Set(meals.map((meal) => meal.date))]) {
    const group = element('section', 'agenda-group');
    group.dataset.date = key;
    group.append(element('h3', '', parseDate(key).toLocaleDateString('fr-FR', { weekday: 'long', day: 'numeric', month: 'long' })));
    for (const meal of meals.filter((item) => item.date === key)) {
      const button = element('button', 'agenda-event');
      const info = element('div');
      info.append(element('strong', '', meal.food), element('small', '', `${meal.name} · ${categories[meal.category].label}`));
      button.append(element('span', 'food-emoji', categories[meal.category].emoji), info, element('span', 'agenda-time', meal.time.slice(0, 5)));
      button.addEventListener('click', () => openMeal(key, meal));
      group.append(button);
    }
    agenda.append(group);
  }
  if (!meals.length) emptyText(agenda, state.loading ? 'Chargement du calendrier…' : state.config && !state.session ? 'Connectez-vous pour retrouver les contributions de l’équipe.' : 'Rien au menu avec ces filtres. À vous de jouer !');
  const upcoming = $('upcoming');
  upcoming.replaceChildren();
  const next = meals.filter((meal) => meal.date >= today).slice(0, 3);
  for (const meal of next) {
    const button = element('button', 'upcoming-item');
    const tile = element('span', 'date-tile');
    const date = parseDate(meal.date);
    tile.append(element('small', '', date.toLocaleDateString('fr-FR', { weekday: 'short' }).replace('.', '')), element('strong', '', date.getDate()));
    const info = element('span', 'upcoming-info');
    info.append(element('strong', '', `${categories[meal.category].emoji} ${meal.food}`), element('small', '', `${date.toLocaleDateString('fr-FR', { day: 'numeric', month: 'short' })} · ${meal.time.slice(0, 5)}`), element('span', 'person', `Par ${meal.name}`));
    button.append(tile, info);
    button.addEventListener('click', () => openMeal(meal.date, meal));
    upcoming.append(button);
  }
  if (!next.length) emptyText(upcoming, state.loading ? 'Chargement…' : 'La prochaine petite attention n’attend que vous.');
}

function setView(view) {
  state.view = view;
  for (const item of ['calendar', 'list']) {
    $(`${item}-view`).classList.toggle('selected', view === item);
    $(`${item}-view`).setAttribute('aria-pressed', String(view === item));
  }
  render();
}

function openSettings() {
  message('settings-error');
  message('settings-success');
  $('supabase-url').value = state.config?.url || '';
  $('supabase-key').value = state.config?.key || '';
  updateConnection();
  $('settings-dialog').showModal();
}

function openMeal(date = today, meal = null) {
  if (state.loading) { toast('Le calendrier se charge. Réessayez dans un instant.'); return; }
  if (state.config && !state.session) { openSettings(); return; }
  state.editing = meal;
  $('meal-form').reset();
  message('meal-error');
  $('meal-title').textContent = meal ? 'Au menu ce jour-là' : 'Je ramène quelque chose';
  $('meal-date').value = date;
  $('meal-name').value = meal?.name || localStorage.getItem('raclette-name') || '';
  $('meal-time').value = meal?.time.slice(0, 5) || '12:00';
  $('meal-food').value = meal?.food || '';
  $('meal-category').value = meal?.category || 'sale';
  $('meal-note').value = meal?.note || '';
  const editable = !meal || canEdit(meal);
  for (const id of ['meal-date', 'meal-name', 'meal-time', 'meal-food', 'meal-category', 'meal-note']) $(id).disabled = !editable;
  $('save-meal').hidden = !editable;
  $('delete-meal').hidden = !meal || !editable;
  $('ownership-hint').hidden = editable;
  $('meal-dialog').showModal();
}

function setBusy(busy) {
  state.busy = busy;
  document.querySelectorAll('dialog button').forEach((button) => { button.disabled = busy; });
  $('save-meal').textContent = busy ? 'Enregistrement…' : 'C’est noté !';
}

async function saveMeal(event) {
  event.preventDefault();
  if (state.busy) return;
  message('meal-error');
  setBusy(true);
  try {
    if (state.editing && !canEdit(state.editing)) throw new Error('Vous ne pouvez pas modifier cette contribution.');
    const meal = validateMeal({ date: $('meal-date').value, name: $('meal-name').value.trim(), time: $('meal-time').value, food: $('meal-food').value.trim(), category: $('meal-category').value, note: $('meal-note').value.trim() });
    if (state.config) {
      const token = await accessToken();
      const id = state.editing?.id;
      const saved = await request(`/rest/v1/raclette_meals${id ? `?id=eq.${encodeURIComponent(id)}` : ''}`, { method: id ? 'PATCH' : 'POST', body: id ? meal : { ...meal, owner_id: ownerId() }, token });
      if (!Array.isArray(saved) || saved.length !== 1) throw new Error('Aucune contribution enregistrée. Elle a peut-être été supprimée ou votre accès a changé. Actualisez le calendrier.');
    } else {
      const all = demoMeals();
      const id = state.editing?.id || crypto.randomUUID();
      const updated = { ...meal, id, owner_id: 'demo' };
      localStorage.setItem('raclette-demo', JSON.stringify([...all.filter((item) => item.id !== id), updated]));
    }
    // A preference failure must not invite a duplicate submission of an already saved meal.
    let preferenceWarning = '';
    try { localStorage.setItem('raclette-name', meal.name); } catch { preferenceWarning = ' Le navigateur n’a pas pu mémoriser votre prénom.'; }
    $('meal-dialog').close();
    state.month = new Date(parseDate(meal.date).getFullYear(), parseDate(meal.date).getMonth(), 1);
    toast((state.config ? 'C’est noté ! Votre contribution est partagée avec l’équipe.' : 'C’est noté ! Contribution enregistrée en démo sur cet appareil.') + preferenceWarning);
    await loadMeals();
  } catch (error) { message('meal-error', `Enregistrement impossible. ${error.message}`); }
  finally { setBusy(false); }
}

async function deleteMeal() {
  if (!state.editing || state.busy || !canEdit(state.editing)) return;
  if (!confirm('Supprimer cette contribution du calendrier ?')) return;
  setBusy(true);
  message('meal-error');
  try {
    if (state.config) {
      const deleted = await request(`/rest/v1/raclette_meals?id=eq.${encodeURIComponent(state.editing.id)}`, { method: 'DELETE', token: await accessToken() });
      if (!Array.isArray(deleted) || deleted.length !== 1) throw new Error('Aucune contribution supprimée. Elle a peut-être déjà disparu ou votre accès a changé. Actualisez le calendrier.');
    } else localStorage.setItem('raclette-demo', JSON.stringify(demoMeals().filter((meal) => meal.id !== state.editing.id)));
    $('meal-dialog').close();
    toast('Contribution supprimée.');
    await loadMeals();
  } catch (error) { message('meal-error', `Suppression impossible. ${error.message}`); }
  finally { setBusy(false); }
}

async function authenticate(signup) {
  if (state.busy || !$('auth-form').reportValidity()) return;
  setBusy(true);
  message('settings-error');
  message('settings-success');
  try {
    const body = { email: $('auth-email').value.trim(), password: $('auth-password').value };
    const data = await request(signup ? '/auth/v1/signup' : '/auth/v1/token?grant_type=password', { method: 'POST', body });
    $('auth-password').value = '';
    if (data.access_token) {
      setSession(data);
      message('settings-success', 'Vous êtes connecté. Les éventuels problèmes d’accès s’affichent dans le calendrier.');
      await loadMeals();
    } else message('settings-success', 'Consultez votre boîte mail pour confirmer votre compte, puis connectez-vous ici. Si le compte existe déjà, utilisez « Se connecter ».');
  } catch (error) { message('settings-error', error.message); }
  finally { setBusy(false); }
}

function changeMonth(offset) {
  const next = new Date(state.month.getFullYear(), state.month.getMonth() + offset, 1);
  if (next.getFullYear() < 1900 || next.getFullYear() > 2100) return;
  state.month = next;
  loadMeals();
}

$('previous').addEventListener('click', () => changeMonth(-1));
$('next').addEventListener('click', () => changeMonth(1));
$('today').addEventListener('click', () => { state.month = new Date(new Date().getFullYear(), new Date().getMonth(), 1); loadMeals(); });
$('refresh').addEventListener('click', loadMeals);
$('calendar-view').addEventListener('click', () => setView('calendar'));
$('list-view').addEventListener('click', () => setView('list'));
for (const id of ['add-meal', 'add-side']) $(id).addEventListener('click', () => {
  const [start, end] = monthRange(state.month);
  openMeal(today >= start && today < end ? today : start);
});
for (const id of ['nav-settings', 'connection', 'account', 'setup-link']) $(id).addEventListener('click', openSettings);
$('nav-calendar').addEventListener('click', () => { state.mine = false; render(); });
$('nav-mine').addEventListener('click', () => { state.mine = true; render(); });
document.querySelectorAll('.filter').forEach((button) => button.addEventListener('click', () => {
  state.category = button.dataset.category;
  document.querySelectorAll('.filter').forEach((item) => { item.classList.toggle('selected', item === button); item.setAttribute('aria-pressed', String(item === button)); });
  render();
}));
document.querySelectorAll('.close-dialog').forEach((button) => button.addEventListener('click', () => { if (!state.busy) button.closest('dialog').close(); }));
document.querySelectorAll('dialog').forEach((dialog) => dialog.addEventListener('cancel', (event) => { if (state.busy) event.preventDefault(); }));
$('meal-form').addEventListener('submit', saveMeal);
$('delete-meal').addEventListener('click', deleteMeal);
$('auth-form').addEventListener('submit', (event) => { event.preventDefault(); authenticate(false); });
$('sign-up').addEventListener('click', () => authenticate(true));
$('config-form').addEventListener('submit', async (event) => {
  event.preventDefault();
  if (state.busy) return;
  message('settings-error');
  message('settings-success');
  try {
    const config = validateConfig($('supabase-url').value.trim(), $('supabase-key').value.trim());
    const changed = state.config?.url !== config.url || state.config?.key !== config.key;
    localStorage.setItem('raclette-config', JSON.stringify(config));
    if (changed) setSession(null);
    state.config = config;
    updateConnection();
    message('settings-success', 'Configuration enregistrée. Connectez-vous pour vérifier l’accès à Supabase.');
    await loadMeals();
  } catch (error) { message('settings-error', error.message); }
});
$('sign-out').addEventListener('click', async () => {
  if (state.busy) return;
  setBusy(true);
  message('settings-error');
  try {
    await request('/auth/v1/logout', { method: 'POST', token: await accessToken() });
    setSession(null);
    await loadMeals();
    message('settings-success', 'Vous êtes déconnecté.');
  } catch (error) { message('settings-error', `Déconnexion impossible. ${error.message}`); }
  finally { setBusy(false); }
});
$('use-demo').addEventListener('click', async () => {
  if (state.busy) return;
  try {
    localStorage.setItem('raclette-config', JSON.stringify({ demo: true }));
    setSession(null);
    state.config = null;
    updateConnection();
    $('settings-dialog').close();
    await loadMeals();
  } catch (error) { message('settings-error', error.message); }
});
window.addEventListener('storage', (event) => {
  if (event.key === 'raclette-demo' && !state.config) loadMeals();
  if (event.key === 'raclette-config') toast('Les réglages ont changé dans un autre onglet. Rechargez cette page avant de continuer.');
});

try {
  const saved = readStorage(localStorage, 'raclette-config');
  state.config = saved?.demo ? null : saved ? validateConfig(saved.url, saved.key) : SUPABASE_URL && SUPABASE_PUBLIC_KEY ? validateConfig(SUPABASE_URL, SUPABASE_PUBLIC_KEY) : null;
  state.session = state.config ? readStorage(sessionStorage, 'raclette-session') : null;
  updateConnection();
  loadMeals();
} catch (error) {
  render();
  message('load-error', `Initialisation impossible. ${error.message} Ouvrez les réglages pour reconfigurer l’application.`);
}
