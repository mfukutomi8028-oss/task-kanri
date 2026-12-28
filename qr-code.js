// QRコードを作る（バイト形式・誤り訂正レベルM・型番1〜10）。外部へは送信しない。
(function installQrCode(root) {
  'use strict';
  if (root.WorkBoardQrCode) return;
  // 型番ごとの [ブロックあたりの誤り訂正語数, [ブロック数, データ語数], …]
  const BLOCKS = [null, [10, [1, 16]], [16, [1, 28]], [26, [1, 44]], [18, [2, 32]], [24, [2, 43]], [16, [4, 27]], [18, [4, 31]],
    [22, [2, 38], [2, 39]], [22, [3, 36], [2, 37]], [26, [4, 43], [1, 44]]];
  const ALIGN = [null, [], [6, 18], [6, 22], [6, 26], [6, 30], [6, 34], [6, 22, 38], [6, 24, 42], [6, 26, 46], [6, 28, 50]];
  const MASKS = [(x, y) => (x + y) % 2, (x, y) => y % 2, x => x % 3, (x, y) => (x + y) % 3, (x, y) => (Math.floor(x / 3) + Math.floor(y / 2)) % 2,
    (x, y) => x * y % 2 + x * y % 3, (x, y) => (x * y % 2 + x * y % 3) % 2, (x, y) => ((x + y) % 2 + x * y % 3) % 2];

  function multiply(a, b) {
    let result = 0;
    for (let bit = 7; bit >= 0; bit -= 1) { result = (result << 1) ^ ((result >>> 7) * 0x11d); result ^= ((b >>> bit) & 1) * a; }
    return result;
  }
  function errorWords(data, count) {
    const divisor = Array(count).fill(0);
    divisor[count - 1] = 1;
    for (let i = 0, power = 1; i < count; i += 1, power = multiply(power, 2)) {
      for (let j = 0; j < count; j += 1) divisor[j] = multiply(divisor[j], power) ^ (divisor[j + 1] || 0);
    }
    const rest = Array(count).fill(0);
    for (const byte of data) {
      const factor = byte ^ rest.shift();
      rest.push(0);
      divisor.forEach((value, index) => { rest[index] ^= multiply(value, factor); });
    }
    return rest;
  }
  function codewords(bytes, version) {
    const [ecc, ...groups] = BLOCKS[version], capacity = groups.reduce((sum, [count, size]) => sum + count * size, 0), bits = [];
    const push = (value, length) => { for (let i = length - 1; i >= 0; i -= 1) bits.push((value >>> i) & 1); };
    push(4, 4); push(bytes.length, version < 10 ? 8 : 16); bytes.forEach(byte => push(byte, 8));
    push(0, Math.min(4, capacity * 8 - bits.length)); push(0, (8 - bits.length % 8) % 8);
    const data = [];
    for (let i = 0; i < bits.length; i += 8) data.push(parseInt(bits.slice(i, i + 8).join(''), 2));
    for (let pad = 0xec; data.length < capacity; pad ^= 0xec ^ 0x11) data.push(pad);
    const blocks = [];
    let offset = 0;
    for (const [count, size] of groups) for (let i = 0; i < count; i += 1) { blocks.push(data.slice(offset, offset + size)); offset += size; }
    const checks = blocks.map(block => errorWords(block, ecc)), result = [];
    for (let i = 0; i < Math.max(...blocks.map(block => block.length)); i += 1) for (const block of blocks) if (i < block.length) result.push(block[i]);
    for (let i = 0; i < ecc; i += 1) for (const check of checks) result.push(check[i]);
    return result;
  }

  function matrix(text) {
    const bytes = [...new TextEncoder().encode(text)];
    const version = BLOCKS.findIndex((block, index) => block && block.slice(1).reduce((sum, [count, size]) => sum + count * size, 0) >= bytes.length + (index < 10 ? 2 : 3));
    if (version < 1) throw new RangeError('QRコードにするには長すぎます。');
    const size = version * 4 + 17, grid = Array.from({ length: size }, () => Array(size).fill(false)), fixed = Array.from({ length: size }, () => Array(size).fill(false));
    const set = (x, y, dark) => { if (x >= 0 && y >= 0 && x < size && y < size) { grid[y][x] = Boolean(dark); fixed[y][x] = true; } };
    for (let i = 0; i < size; i += 1) { set(6, i, i % 2 === 0); set(i, 6, i % 2 === 0); }
    for (const [cx, cy] of [[3, 3], [size - 4, 3], [3, size - 4]]) for (let dy = -4; dy <= 4; dy += 1) for (let dx = -4; dx <= 4; dx += 1) {
      const distance = Math.max(Math.abs(dx), Math.abs(dy)); set(cx + dx, cy + dy, distance !== 2 && distance !== 4);
    }
    const spots = ALIGN[version], last = spots.length - 1;
    spots.forEach((cy, i) => spots.forEach((cx, j) => {
      if ((i === 0 && j === 0) || (i === 0 && j === last) || (i === last && j === 0)) return;
      for (let dy = -2; dy <= 2; dy += 1) for (let dx = -2; dx <= 2; dx += 1) set(cx + dx, cy + dy, Math.max(Math.abs(dx), Math.abs(dy)) !== 1);
    }));
    function format(mask) {
      let rest = mask;
      for (let i = 0; i < 10; i += 1) rest = (rest << 1) ^ ((rest >>> 9) * 0x537);
      const bits = ((mask << 10) | rest) ^ 0x5412, bit = i => (bits >>> i) & 1;
      for (let i = 0; i <= 5; i += 1) set(8, i, bit(i));
      set(8, 7, bit(6)); set(8, 8, bit(7)); set(7, 8, bit(8));
      for (let i = 9; i < 15; i += 1) set(14 - i, 8, bit(i));
      for (let i = 0; i < 8; i += 1) set(size - 1 - i, 8, bit(i));
      for (let i = 8; i < 15; i += 1) set(8, size - 15 + i, bit(i));
      set(8, size - 8, true);
    }
    format(0);
    if (version >= 7) {
      let rest = version;
      for (let i = 0; i < 12; i += 1) rest = (rest << 1) ^ ((rest >>> 11) * 0x1f25);
      const bits = (version << 12) | rest;
      for (let i = 0; i < 18; i += 1) { const a = size - 11 + i % 3, b = Math.floor(i / 3); set(a, b, (bits >>> i) & 1); set(b, a, (bits >>> i) & 1); }
    }
    const words = codewords(bytes, version);
    let index = 0;
    for (let right = size - 1; right >= 1; right -= 2) {
      if (right === 6) right = 5;
      for (let step = 0; step < size; step += 1) for (let j = 0; j < 2; j += 1) {
        const x = right - j, y = ((right + 1) & 2) === 0 ? size - 1 - step : step;
        if (!fixed[y][x] && index < words.length * 8) { grid[y][x] = Boolean((words[index >>> 3] >>> (7 - (index & 7))) & 1); index += 1; }
      }
    }
    const flip = mask => { for (let y = 0; y < size; y += 1) for (let x = 0; x < size; x += 1) if (!fixed[y][x] && MASKS[mask](x, y) === 0) grid[y][x] = !grid[y][x]; };
    let best = 0, lowest = Infinity;
    for (let mask = 0; mask < 8; mask += 1) {
      flip(mask); format(mask);
      const score = penalty(grid);
      if (score < lowest) { lowest = score; best = mask; }
      flip(mask);
    }
    flip(best); format(best);
    return grid;
  }
  // 読み取りにくい模様ほど大きくなる点数。いちばん小さいマスクを使う。
  function penalty(grid) {
    const size = grid.length, lines = [...grid, ...grid.map((_, x) => grid.map(row => row[x]))];
    let score = 0, dark = 0;
    for (const line of lines) {
      let run = 1;
      for (let i = 1; i <= size; i += 1) { if (i < size && line[i] === line[i - 1]) run += 1; else { if (run >= 5) score += run - 2; run = 1; } }
      const text = line.map(Number).join('');
      for (const pattern of ['10111010000', '00001011101']) for (let at = text.indexOf(pattern); at >= 0; at = text.indexOf(pattern, at + 1)) score += 40;
    }
    for (let y = 0; y < size; y += 1) for (let x = 0; x < size; x += 1) {
      dark += grid[y][x];
      if (x && y && grid[y][x] === grid[y][x - 1] && grid[y][x] === grid[y - 1][x] && grid[y][x] === grid[y - 1][x - 1]) score += 3;
    }
    return score + Math.floor(Math.abs(dark * 20 - size * size * 10) / (size * size)) * 10;
  }
  // まわりの余白（4マス）を含むSVG。印刷しても角が崩れない。
  function svg(text, label = 'QRコード') {
    const grid = matrix(text), size = grid.length + 8, path = grid.flatMap((row, y) => row.map((dark, x) => dark ? `M${x + 4} ${y + 4}h1v1h-1z` : '')).join('');
    return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${size} ${size}" role="img" aria-label="${label}" shape-rendering="crispEdges"><path fill="#fff" d="M0 0h${size}v${size}H0z"/><path fill="#000" d="${path}"/></svg>`;
  }
  root.WorkBoardQrCode = Object.freeze({ matrix, svg });
})(globalThis);
