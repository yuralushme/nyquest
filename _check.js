const fs = require('fs');
const vm = require('vm');
const path = require('path');

const dir = __dirname;
const errors = [];
const warns = [];
const ABC = 'АБВГДЕЁЖЗИЙКЛМНОПРСТУФХЦЧШЩЪЫЬЭЮЯ';

/* ---------- загрузка данных ---------- */
const sandbox = { window: {} };
vm.createContext(sandbox);
try {
  vm.runInContext(fs.readFileSync(path.join(dir, 'quest-data.js'), 'utf8'), sandbox);
} catch (e) {
  console.error('quest-data.js не парсится:', e.message);
  process.exit(1);
}
const Q = sandbox.window.QUEST;
const N = Q.stations.length;
const P = Object.keys(Q.players);
const MAIN = P.filter(id => Q.players[id].digit);
const VARY = P.filter(id => MAIN.includes(id) || id === 'lyusya');

const norm = s => String(s).toUpperCase().replace(/Ё/g, 'Е').replace(/[^А-ЯA-Z0-9]/g, '');

/* ---------- базовая структура ---------- */
if (N < 8 || N > 12) errors.push(`станций ${N}, ожидалось от 8 до 12`);
if (P.length < 3) errors.push(`игроков ${P.length}, нужно хотя бы 3`);
if (MAIN.length !== 3) errors.push(`главных игроков с цифрой ${MAIN.length}, должно быть 3`);
if (Q.safeOrder.length !== 3 || new Set(Q.safeOrder).size !== 3) errors.push('safeOrder должен содержать 3 разных игрока');

const safeOrders = [Q.safeOrder].concat(Q.safeAlternates || []);
safeOrders.forEach((order, idx) => {
  const label = idx === 0 ? 'safeOrder' : `safeAlternates[${idx - 1}]`;
  if (!Array.isArray(order) || order.length !== 3 || new Set(order).size !== 3) {
    errors.push(`${label} должен содержать 3 разных игрока`);
    return;
  }
  order.forEach(id => {
    if (!Q.players[id]) errors.push(`${label}: неизвестный игрок ${id}`);
    else if (!Q.players[id].digit) errors.push(`${label}: у ${id} нет цифры`);
  });
});
const lockCodes = safeOrders.map(order => order.map(id => String(Q.players[id].digit)).join(''));
if (new Set(lockCodes).size !== lockCodes.length) errors.push('коды замка из safeOrder и safeAlternates совпадают');

const active = Q.activePlayers || P;
if (!Array.isArray(active)) errors.push('activePlayers должен быть массивом');
else {
  if (active.length < 3) errors.push('activePlayers: меньше 3 игроков');
  active.forEach(id => { if (!Q.players[id]) errors.push(`activePlayers: неизвестный игрок ${id}`); });
  MAIN.forEach(id => { if (active.indexOf(id) < 0) errors.push(`activePlayers: нет главного игрока ${id}`); });
}

const tokens = [Q.startToken, ...Q.stations.map(s => s.token)];
if (new Set(tokens.map(t => String(t).toUpperCase())).size !== tokens.length) errors.push('токены не уникальны');
tokens.forEach(t => { if (!/^[A-Z0-9]{4}$/.test(String(t))) errors.push(`токен "${t}" не 4 символа`); });

/* ---------- игроки ---------- */
const allDigits = [];
const allSkips = [];
for (const id of P) {
  const p = Q.players[id];
  if (p.digit) allDigits.push(String(p.digit));
  else if (!p.bonus) warns.push(`${id}: помощник без bonus`);
  if (!p.photo) warns.push(`${id}: нет фото`);
  else if (!fs.existsSync(path.join(dir, p.photo))) errors.push(`${id}: файл фото "${p.photo}" не найден`);
  if (p.giftVideo && !fs.existsSync(path.join(dir, p.giftVideo))) errors.push(`${id}: файл видео "${p.giftVideo}" не найден`);
  if (!Array.isArray(p.letters) || p.letters.length !== N) errors.push(`${id}: букв ${p.letters && p.letters.length}, станций ${N}`);
  else {
    const a = p.letters.map(x => x.toUpperCase()).sort().join('');
    const b = p.word.toUpperCase().replace(/Ё/g, 'Е').split('').sort().join('');
    if (a !== b) errors.push(`${id}: буквы не складываются в "${p.word}"`);
  }
  if (!p.word || p.word.length !== N) errors.push(`${id}: в слове не ${N} букв`);
}
if (allDigits.length !== 3) errors.push(`цифр ${allDigits.length}, должно быть 3`);
if (new Set(allDigits).size !== allDigits.length) errors.push('цифры игроков повторяются');
Q.safeOrder.forEach(id => { if (!Q.players[id]) errors.push(`safeOrder: неизвестный игрок ${id}`); else if (!Q.players[id].digit) errors.push(`safeOrder: у ${id} нет цифры`); });

/* ---------- станции и варианты ---------- */
const seenRiddles = [];
let extraTaskCount = 0;
Q.stations.forEach((st, i) => {
  const num = i + 1;
  if (!st.place) errors.push(`станция ${num}: нет place`);
  if (!st.story) warns.push(`станция ${num}: нет сюжетной строки (story)`);
  if (!st.skip) errors.push(`станция ${num}: нет кода пропуска (skip)`);
  else {
    if (!/^[A-Z0-9]{4}$/.test(String(st.skip))) errors.push(`станция ${num}: код пропуска не 4 символа`);
    allSkips.push(String(st.skip).toUpperCase());
  }
  if (st.kind === 'physical' && (!st.physical || !st.physical.text)) errors.push(`станция ${num}: physical без текста`);
  if (st.kind === 'nfc' && (!st.hunt || !st.hunt.title)) errors.push(`станция ${num}: nfc без hunt.title`);
  if (st.kind === 'dobl' && (!st.dobl || !st.dobl.text || !st.dobl.host)) errors.push(`станция ${num}: dobl без текста или host`);

  // собственные варианты обязательны для главных игроков и Люси;
  // остальные помощники получают запасной вариант Миланы автоматически
  const ids = VARY;
  if (st.kind !== 'dobl') {
    for (const id of ids) {
      const v = st.variants && st.variants[id];
      if (!v) { errors.push(`станция ${num}: нет варианта для ${id}`); continue; }
      if (!v.riddle || v.riddle.length < 20) errors.push(`станция ${num}/${id}: загадка пустая или слишком короткая`);
      if (!v.task || !v.task.q) errors.push(`станция ${num}/${id}: нет задания`);
      if (v.task && (!Array.isArray(v.task.a) || !v.task.a.length)) errors.push(`станция ${num}/${id}: нет ответов`);
      if (v.task && !v.task.hint) warns.push(`станция ${num}/${id}: нет подсказки`);
      if (v.extraTask) {
        extraTaskCount++;
        if (!v.extraTask.q) errors.push(`станция ${num}/${id}: дополнительное задание без текста`);
        if (!Array.isArray(v.extraTask.a) || !v.extraTask.a.length) errors.push(`станция ${num}/${id}: у дополнительного задания нет ответов`);
        if (!v.extraTask.hint) warns.push(`станция ${num}/${id}: у дополнительного задания нет подсказки`);
      }
      seenRiddles.push(v.riddle);
    }
    const r = ids.map(id => st.variants && st.variants[id] && st.variants[id].riddle);
    if (new Set(r).size !== r.length) errors.push(`станция ${num}: загадки у игроков совпадают`);
  }
});
if (new Set(seenRiddles).size !== seenRiddles.length) errors.push('есть полностью одинаковые загадки на разных станциях');
if (new Set(allSkips).size !== allSkips.length) errors.push('коды пропуска повторяются');
const tokenSet = new Set(tokens.map(t => String(t).toUpperCase()));
allSkips.forEach(s => { if (tokenSet.has(s)) errors.push(`код пропуска "${s}" совпадает с кодом станции`); });

/* ---------- автопроверка типов заданий ---------- */
function checkAnswer(st, id, q, ans) {
  const nq = q.replace(/\s+/g, ' ');
  const num = `станция ${Q.stations.indexOf(st) + 1}/${id}`;

  // "Собери слово из букв: Д О Х О Л"
  let m = nq.match(/Собери слово из букв:\s*([А-ЯЁ\s]+)/i);
  if (m) {
    const letters = norm(m[1]).split('').sort().join('');
    const answer = norm(ans).split('').sort().join('');
    if (letters !== answer) errors.push(`${num}: буквы «${m[1].trim()}» не дают «${ans}»`);
    return;
  }

  // "Прочитай слово наоборот: ТЕВС"
  m = nq.match(/наоборот:\s*([А-ЯЁ]+)/i);
  if (m) {
    const rev = m[1].toUpperCase().replace(/Ё/g, 'Е').split('').reverse().join('');
    if (rev !== norm(ans)) errors.push(`${num}: «${m[1]}» наоборот даёт «${rev}», а ответ «${ans}»`);
    return;
  }

  // "Разгадай слово (А=1, Б=2 ...): 9 10 14 1"
  if (/А=1/.test(nq)) {
    const tail = nq.split('Я=33)')[1] || nq.split('Я=33):')[1] || '';
    const nums = (tail.match(/\d+/g) || []).map(Number);
    if (nums.length) {
      const decoded = nums.map(x => ABC[x - 1] || '?').join('');
      if (decoded !== norm(ans)) errors.push(`${num}: числа дают «${decoded}», а ответ «${ans}»`);
      return;
    }
  }
}

Q.stations.forEach(st => {
  VARY.forEach(id => {
    const v = st.variants && st.variants[id];
    if (v && v.task) checkAnswer(st, id, v.task.q, v.task.a[0]);
    if (v && v.extraTask) checkAnswer(st, id, v.extraTask.q, v.extraTask.a[0]);
  });
});

/* ---------- синтаксис inline-скриптов ---------- */
for (const file of ['index.html', 'qr.html', 'tasks.html', 'gift.html', 'gift-qr.html', 'dobl-demo.html']) {
  const html = fs.readFileSync(path.join(dir, file), 'utf8');
  const re = /<script(?![^>]*\bsrc=)[^>]*>([\s\S]*?)<\/script>/gi;
  let m, n = 0;
  while ((m = re.exec(html))) {
    n++;
    try { new vm.Script(m[1], { filename: `${file}#${n}` }); }
    catch (e) { errors.push(`${file}: синтаксис #${n}: ${e.message}`); }
  }
}

/* ---------- отчёт ---------- */
console.log(`Станций: ${N}, вариантов заданий: ${Q.stations.filter(st => st.kind !== 'dobl').length * VARY.length} + ${extraTaskCount} доп.`);
P.forEach(id => {
  const p = Q.players[id];
  const role = (p.role || '—') + (p.nickname ? ' · ' + p.nickname : '');
  const digit = p.digit || '—';
  console.log(`  ${p.name.padEnd(8)} ${role.padEnd(28)} слово ${p.word.padEnd(10)} цифра ${digit}`);
});
console.log(`Играют: ${(Q.activePlayers || P).join(', ')}`);
console.log(`Код замка: ${lockCodes.join(' или ')}`);
console.log('');
if (warns.length) { console.log('Предупреждения:'); warns.forEach(w => console.log('  ~ ' + w)); }
if (errors.length) {
  console.log('ОШИБКИ:'); errors.forEach(e => console.log('  x ' + e));
  process.exit(1);
}
console.log('OK: данные согласованы, все шифры и анаграммы сходятся с ответами.');
