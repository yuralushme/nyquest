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

const norm = s => String(s).toUpperCase().replace(/Ё/g, 'Е').replace(/[^А-ЯA-Z0-9]/g, '');

/* ---------- базовая структура ---------- */
if (N !== 9) errors.push(`станций ${N}, ожидалось 9`);
if (P.length !== 3) errors.push(`игроков ${P.length}, ожидалось 3`);

const tokens = [Q.startToken, ...Q.stations.map(s => s.token)];
if (new Set(tokens.map(t => String(t).toUpperCase())).size !== tokens.length) errors.push('токены не уникальны');
tokens.forEach(t => { if (!/^[A-Z0-9]{4}$/.test(String(t))) errors.push(`токен "${t}" не 4 символа`); });

/* ---------- игроки ---------- */
const digits = [];
for (const id of P) {
  const p = Q.players[id];
  digits.push(String(p.digit));
  if (!p.photo) warns.push(`${id}: нет фото`);
  else if (!fs.existsSync(path.join(dir, p.photo))) errors.push(`${id}: файл фото "${p.photo}" не найден`);
  if (p.letters.length !== N) errors.push(`${id}: букв ${p.letters.length}, станций ${N}`);
  const a = p.letters.map(x => x.toUpperCase()).sort().join('');
  const b = p.word.toUpperCase().replace(/Ё/g, 'Е').split('').sort().join('');
  if (a !== b) errors.push(`${id}: буквы не складываются в "${p.word}"`);
  if (p.word.length !== N) errors.push(`${id}: в слове не ${N} букв`);
}
if (new Set(digits).size !== 3) errors.push('цифры игроков повторяются');
if (Q.safeOrder.length !== 3 || new Set(Q.safeOrder).size !== 3) errors.push('safeOrder должен содержать 3 разных игрока');
Q.safeOrder.forEach(id => { if (!Q.players[id]) errors.push(`safeOrder: неизвестный игрок ${id}`); });

/* ---------- станции и варианты ---------- */
const seenRiddles = [];
Q.stations.forEach((st, i) => {
  const num = i + 1;
  if (!st.place) errors.push(`станция ${num}: нет place`);
  if (st.kind === 'physical' && (!st.physical || !st.physical.text)) errors.push(`станция ${num}: physical без текста`);
  for (const id of P) {
    const v = st.variants && st.variants[id];
    if (!v) { errors.push(`станция ${num}: нет варианта для ${id}`); continue; }
    if (!v.riddle || v.riddle.length < 20) errors.push(`станция ${num}/${id}: загадка пустая или слишком короткая`);
    if (!v.task || !v.task.q) errors.push(`станция ${num}/${id}: нет задания`);
    if (v.task && (!Array.isArray(v.task.a) || !v.task.a.length)) errors.push(`станция ${num}/${id}: нет ответов`);
    if (v.task && !v.task.hint) warns.push(`станция ${num}/${id}: нет подсказки`);
    seenRiddles.push(v.riddle);
  }
  const r = P.map(id => st.variants[id] && st.variants[id].riddle);
  if (new Set(r).size !== r.length) errors.push(`станция ${num}: загадки у игроков совпадают`);
});
if (new Set(seenRiddles).size !== seenRiddles.length) errors.push('есть полностью одинаковые загадки на разных станциях');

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
  P.forEach(id => {
    const v = st.variants[id];
    if (v && v.task) checkAnswer(st, id, v.task.q, v.task.a[0]);
  });
});

/* ---------- синтаксис inline-скриптов ---------- */
for (const file of ['index.html', 'qr.html']) {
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
console.log(`Станций: ${N}, вариантов заданий: ${N * 3}`);
P.forEach(id => {
  const p = Q.players[id];
  console.log(`  ${p.name.padEnd(8)} ${p.role.padEnd(9)} слово ${p.word.padEnd(10)} цифра ${p.digit}`);
});
console.log(`Код замка: ${Q.safeOrder.map(id => Q.players[id].digit).join(' ')}`);
console.log('');
if (warns.length) { console.log('Предупреждения:'); warns.forEach(w => console.log('  ~ ' + w)); }
if (errors.length) {
  console.log('ОШИБКИ:'); errors.forEach(e => console.log('  x ' + e));
  process.exit(1);
}
console.log('OK: данные согласованы, все шифры и анаграммы сходятся с ответами.');
