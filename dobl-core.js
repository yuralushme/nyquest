/* Логика карточек для мини-игры «Общий символ».
   Работает и в браузере (window.DoblCore), и в Node (require). */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.DoblCore = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  var POOL = ['🎄', '🎅', '⛄', '🎁', '🔔', '⭐', '❄️', '🕯️', '🧦', '🍊',
              '🦌', '🧸', '🥂', '🎊', '🛷', '🎈', '🍪', '🔮'];
  var CARD_SIZE = 6;

  function hash(s) {
    var h = 2166136261;
    for (var i = 0; i < s.length; i++) {
      h ^= s.charCodeAt(i);
      h = Math.imul(h, 16777619);
    }
    return h >>> 0;
  }

  function mulberry32(a) {
    return function () {
      a |= 0;
      a = (a + 0x6D2B79F5) | 0;
      var t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  function shuffle(arr, rnd) {
    for (var i = arr.length - 1; i > 0; i--) {
      var j = Math.floor(rnd() * (i + 1));
      var t = arr[i]; arr[i] = arr[j]; arr[j] = t;
    }
    return arr;
  }

  // Три карточки, у которых ровно один общий символ.
  // Одинаковый seedText => одинаковые карточки на всех устройствах.
  function deal(seedText) {
    var rnd = mulberry32(hash(String(seedText)));
    var idx = POOL.map(function (_, i) { return i; });
    shuffle(idx, rnd);

    var common = idx[0];
    var used = 1;
    var cards = [];

    for (var c = 0; c < 3; c++) {
      var card = [common];
      while (card.length < CARD_SIZE && used < idx.length) card.push(idx[used++]);
      shuffle(card, rnd);
      cards.push(card);
    }

    return { cards: cards, common: common, pool: POOL, size: CARD_SIZE };
  }

  function commonOf(cards) {
    return cards[0].filter(function (s) {
      return cards.every(function (c) { return c.indexOf(s) >= 0; });
    });
  }

  return { deal: deal, commonOf: commonOf, POOL: POOL, CARD_SIZE: CARD_SIZE };
});
