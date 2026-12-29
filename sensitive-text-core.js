// 文章の中から、書かないほうがよい番号らしいものを見つける。通信はしない。見逃しはあり、番号に見えるだけのものも拾う。
(function installSensitiveTextCore(root) {
  'use strict';
  if (root.WorkBoardSensitiveText) return;
  const KINDS = Object.freeze({ digits: '患者番号などの番号', phone: '電話番号', mail: 'メールアドレス', number: 'マイナンバーやカードの番号' });
  // 全角の数字と、ハイフンに見える記号をそろえる。URLの中の数字は番号とみなさない。
  const plain = text => String(text ?? '').normalize('NFKC').replace(/[‐‑‒–—―−ー－]/g, '-').replace(/https?:\/\/\S+/g, ' ');
  const only = value => value.replace(/\D/g, '');
  const isDate = value => /^(19|20)\d{2}(0[1-9]|1[0-2])(0[1-9]|[12]\d|3[01])$/.test(value) || /^(\d{2})(0[1-9]|1[0-2])(0[1-9]|[12]\d|3[01])$/.test(value);
  // マイナンバーの最後の1桁は、ほかの11桁から決まる。
  function isMyNumber(value) {
    if (!/^\d{12}$/.test(value)) return false;
    const sum = [...value.slice(0, 11)].reverse().reduce((total, digit, at) => total + Number(digit) * (at < 6 ? at + 2 : at - 4), 0), rest = sum % 11;
    return Number(value[11]) === (rest <= 1 ? 0 : 11 - rest);
  }
  // カードの番号の確かめ算（Luhn）。
  function isCard(value) {
    if (!/^[2-6]\d{13,15}$/.test(value)) return false;
    return [...value].reverse().reduce((total, digit, at) => { const doubled = Number(digit) * (at % 2 ? 2 : 1); return total + (doubled > 9 ? doubled - 9 : doubled); }, 0) % 10 === 0;
  }
  const all = (text, pattern) => [...text.matchAll(pattern)].map(match => match[0]);
  /** rules は {digits: 桁数, phone, mail, number}。見つけた順に [{kind, text}] を返す。同じものは1回だけ。 */
  function find(text, rules = {}) {
    let rest = plain(text);
    const found = [], take = (kind, values) => { for (const value of values) { found.push({ kind, text: value }); rest = rest.replaceAll(value, ' '); } };
    if (rules.mail) take('mail', all(rest, /[A-Za-z0-9._%+-]+@[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)+/g));
    const numbers = all(rest, /(?<![\d-])\d{4}(?:[- ]?\d{4}){2}(?![\d-])|(?<![\d-])\d{4}(?:[- ]?\d{4}){2}[- ]?\d{2,4}(?![\d-])|(?<![\d-])\d{4}[- ]?\d{6}[- ]?\d{4,5}(?![\d-])/g).filter(value => isMyNumber(only(value)) || isCard(only(value)));
    if (rules.number) take('number', numbers);
    const phones = all(rest, /(?<![\d-])0\d{1,4}-\d{1,4}-\d{3,4}(?![\d-])|(?<![\d-])0\d{9,10}(?![\d-])|(?<![\d-])0\d{1,4}\(\d{1,4}\)\d{3,4}(?![\d-])/g).filter(value => [10, 11].includes(only(value).length));
    if (rules.phone) take('phone', phones);
    if (Number(rules.digits) >= 4) take('digits', all(rest, new RegExp(`(?<![\\d.,/:#¥\\\\-])\\d{${Number(rules.digits)}}(?![\\d/:-]|[.,]\\d|\\s*(?:円|件|人|個|台|枚|時間|分|kg|MB|GB|KB))`, 'g')).filter(value => !isDate(value)));
    return found.filter((item, at) => found.findIndex(other => other.kind === item.kind && other.text === item.text) === at);
  }
  root.WorkBoardSensitiveText = Object.freeze({ KINDS, find });
})(typeof window === 'undefined' ? globalThis : window);
