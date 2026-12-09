// Era system runtime. The inline head script already set <html data-era>; this file adds the HUD,
// upgrades the era on every link/button click, plays the boot and warp screens, and runs the
// per-era extras (ASCII avatar, 1998 marquee). The GPU era's effects live in gpu.js, which is only
// downloaded the first time the page enters that era.
(() => {
  const gpuSrc = new URL('gpu.js', document.currentScript?.src || location.origin + '/assets/eras.js').href;
  const ERAS = [
    { id: 'term', label: 'TERMINAL', year: '1978' },
    { id: '8bit', label: '8-BIT', year: '1985' },
    { id: '16bit', label: '16-BIT', year: '1991' },
    { id: '24bit', label: '24-BIT', year: '1998' },
    { id: '32bit', label: '32-BIT', year: '2007' },
    { id: '64bit', label: '64-BIT', year: '2015' },
    { id: 'gpu', label: 'GPU', year: '2026' },
  ];
  const STANDARD = 5;
  const LAST = ERAS.length - 1;
  const root = document.documentElement;
  let idx = ERAS.findIndex((x) => x.id === root.dataset.era);
  if (idx < 0) return;

  const zh = (root.lang || '').startsWith('zh');
  const T = zh ? {
    region: '網站世代', prev: '上一個世代', next: '下一個世代', standard: '一般版', hide: '收起世代計數器', show: '展開世代計數器',
    tip: '點任何連結或按鈕，網站就升級一代', upgrading: '升級中', pinned: '固定',
    pick: '選擇版面', pin: '固定這個版面（點擊不再升級）', unpin: '取消固定（點擊會繼續升級）',
    marquee: '★ 歡迎光臨黃鵬展的個人網頁 ★ 本站以 800×600、全彩 24-bit 最佳瀏覽 ★ 網站施工中，敬請期待 ★ 有任何建議歡迎來信 ★',
    skip: '按任意鍵或點一下略過',
    boot: (name, role) => [
      'KH-BIOS v14.0   (C) 1978-2026 Ken Huang',
      'CPU : HUMAN x1 @ 14 YEARS',
      '記憶體測試 ................ 640K OK',
      '偵測咖啡因 ................ OK',
      '載入 resume.sys ........... OK',
      '',
      '$ whoami',
      name,
      role,
      '',
      '$ ',
    ],
  } : {
    region: 'Site era', prev: 'Previous era', next: 'Next era', standard: 'Standard', hide: 'Hide the era counter', show: 'Show the era counter',
    tip: 'Click any link or button to upgrade the site', upgrading: 'UPGRADING', pinned: 'pinned',
    pick: 'Pick a look', pin: 'Pin this look (clicks stop upgrading)', unpin: 'Unpin (clicks upgrade again)',
    marquee: '★ Welcome to Ken Huang\'s Home Page ★ Best viewed at 800×600 in 24-bit true color ★ Under construction ★ Sign my guestbook ★',
    skip: 'Press any key or click to skip',
    boot: (name, role) => [
      'KH-BIOS v14.0   (C) 1978-2026 Ken Huang',
      'CPU : HUMAN x1 @ 14 YEARS',
      'MEMORY TEST ............... 640K OK',
      'DETECTING CAFFEINE ........ OK',
      'LOADING resume.sys ........ OK',
      '',
      '$ whoami',
      name,
      role,
      '',
      '$ ',
    ],
  };

  const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const get = (k) => { try { return localStorage.getItem(k); } catch { return null; } };
  const set = (k, v) => { try { localStorage.setItem(k, v); } catch {} };
  const sset = (k, v) => { try { sessionStorage.setItem(k, v); } catch {} };
  const stake = (k) => { try { const v = sessionStorage.getItem(k); sessionStorage.removeItem(k); return v; } catch { return null; } };
  // Pinned (for this tab) = clicks stop upgrading. Set by a ?era= link or the HUD's pin button; only the pin button clears it.
  const pinned = () => { try { return sessionStorage.getItem('ken-era-lock') === '1'; } catch { return false; } };
  let locked = pinned();

  // ---------- SVG filters used by the 8/16-bit image styles ----------
  const pixelate = (id, block, levels) => {
    const t = Array.from({ length: levels }, (_, i) => (i / (levels - 1)).toFixed(3)).join(' ');
    const half = block / 2;
    return `<filter id="${id}" x="0" y="0" width="100%" height="100%" color-interpolation-filters="sRGB">
      <feFlood x="${half - 1}" y="${half - 1}" width="2" height="2"/><feComposite width="${block}" height="${block}"/><feTile result="t"/>
      <feComposite in="SourceGraphic" in2="t" operator="in"/><feMorphology operator="dilate" radius="${half}"/>
      <feComponentTransfer><feFuncR type="discrete" tableValues="${t}"/><feFuncG type="discrete" tableValues="${t}"/><feFuncB type="discrete" tableValues="${t}"/></feComponentTransfer>
    </filter>`;
  };
  document.body.insertAdjacentHTML('beforeend', `<svg width="0" height="0" style="position:absolute" aria-hidden="true" focusable="false">${pixelate('era-px8', 8, 4)}${pixelate('era-px16', 4, 8)}</svg>`);

  // ---------- 1998 marquee (only visible in the 24-bit era) ----------
  const header = document.querySelector('.site-header');
  if (header) {
    const m = document.createElement('div');
    m.className = 'era-marquee';
    m.setAttribute('aria-hidden', 'true');
    m.innerHTML = `<span>${T.marquee}</span>`;
    header.after(m);
  }

  // ---------- "Hello, World" at the top of the home hero, written the way each era would ----------
  const hero = document.querySelector('.hero');
  const hello = hero && document.createElement('div');
  let helloTimers = [];
  const later = (fn, ms) => helloTimers.push(setTimeout(fn, ms));
  if (hello) {
    hello.className = 'era-hello';
    hello.setAttribute('aria-hidden', 'true');
    hero.prepend(hello);
  }
  // A tiny terminal: type() shows a line a character at a time, print() drops a whole line,
  // prompt() leaves the cursor on a fresh line. Only the last `rows` lines stay on screen.
  function session(pre, rows, caret, script) {
    const lines = [];
    const q = [];
    const render = (cur = '') => {
      pre.textContent = [...lines, cur].slice(-rows).join('\n');
      const c = document.createElement('span');
      c.className = 'hello-caret';
      c.textContent = caret;
      pre.append(c);
    };
    script({
      type(text, prefix = '', ms = 38) {
        for (let k = 0; k <= text.length; k += 1) q.push([k ? ms : 160, () => render(prefix + text.slice(0, k))]);
        q.push([200, () => { lines.push(prefix + text); render(); }]);
      },
      print(text, ms = 60) { q.push([ms, () => { lines.push(text); render(); }]); },
      prompt(prefix, ms = 200) { q.push([ms, () => render(prefix)]); },
    });
    if (reduce) { q.forEach(([, fn]) => fn()); return; }
    render();
    let t = 300;
    q.forEach(([ms, fn]) => { t += ms; later(fn, t); });
  }
  const HELLO = {
    // 1978: Kernighan & Ritchie's first example.
    term(el) {
      const pre = document.createElement('pre');
      el.append(pre);
      session(pre, 99, '▋', (s) => {
        s.type('cat hello.c', '$ ');
        s.print('main() { printf("hello, world\\n"); }', 120);
        s.type('cc hello.c && ./a.out', '$ ');
        s.print('hello, world', 450);
        s.prompt('$ ');
      });
    },
    // 1985: the BASIC loop every home computer showed off with, until someone hits BREAK.
    '8bit'(el) {
      const pre = document.createElement('pre');
      pre.className = 'hello-basic';
      el.append(pre);
      session(pre, 7, '█', (s) => {
        s.type('10 PRINT "HELLO, WORLD"');
        s.type('20 GOTO 10');
        s.type('RUN');
        for (let i = 0; i < 22; i += 1) s.print('HELLO, WORLD', 70);
        s.print('BREAK IN 20', 500);
        s.print('READY.', 160);
      });
    },
    // 1991: an RPG message window.
    '16bit'(el) {
      const win = document.createElement('div');
      win.className = 'hello-rpg';
      win.innerHTML = '<span class="hello-say"></span><span class="hello-more" hidden>▼</span>';
      el.append(win);
      const say = win.querySelector('.hello-say');
      const msg = '＊ Hello, World!';
      const end = () => { say.textContent = msg; win.querySelector('.hello-more').hidden = false; };
      if (reduce) { end(); return; }
      [...msg].forEach((_, k) => later(() => { say.textContent = msg.slice(0, k + 1); }, 400 + k * 60));
      later(end, 400 + msg.length * 60 + 200);
    },
    // 1998: window.alert(). Its OK button is a button like any other: it upgrades the site.
    '24bit'(el) {
      el.innerHTML = `<div class="hello-win"><div class="hello-win-title"><span>JavaScript Alert</span><span class="hello-win-x">×</span></div>
        <div class="hello-win-body"><span class="hello-win-icon">!</span><span>Hello, World!</span></div>
        <div class="hello-win-actions"><button type="button" tabindex="-1">OK</button></div></div>`;
    },
    // 2007: a glossy, reflected Web 2.0 logo.
    '32bit'(el) {
      el.innerHTML = '<span class="hello-logo"><span class="hello-gloss">Hello, World!</span><span class="hello-badge">2.0</span></span>';
    },
    // 2015: one line of JavaScript.
    '64bit'(el) {
      el.innerHTML = '<code class="hello-code">console.log(<span>"Hello, World"</span>)</code>';
    },
    // 2026: gpu.js turns this into particles.
    gpu(el) {
      el.innerHTML = '<span class="hello-gpu">Hello, World</span>';
    },
  };
  function sayHello(id) {
    if (!hello) return;
    helloTimers.forEach(clearTimeout);
    helloTimers = [];
    hello.textContent = '';
    HELLO[id]?.(hello);
  }

  // ---------- HUD ----------
  const dock = document.createElement('div');
  dock.className = 'era-dock';
  dock.innerHTML = `<p class="era-tip">${T.tip}</p>
    <div class="era-hud era-menu" role="menu" aria-label="${T.pick}" hidden>
      <p class="era-menu-title">${T.pick}</p>
      ${ERAS.map((x, i) => `<button type="button" role="menuitemradio" aria-checked="false" data-i="${i}"><span>${x.label}${i === STANDARD ? ` <em>${T.standard}</em>` : ''}</span><small>${x.year}</small></button>`).join('')}
    </div>
    <div class="era-hud" role="group" aria-label="${T.region}">
      <button type="button" class="era-prev" aria-label="${T.prev}">◀</button>
      <button type="button" class="era-meter" aria-haspopup="menu" aria-expanded="false" title="${T.pick}"><span class="era-name" aria-live="polite"></span><span class="era-sub"></span><span class="era-stat"></span><span class="era-pips" aria-hidden="true">${ERAS.map(() => '<i></i>').join('')}</span></button>
      <button type="button" class="era-next" aria-label="${T.next}">▶</button>
      <button type="button" class="era-pin" aria-pressed="false"><svg viewBox="0 0 16 16" width="15" height="15" aria-hidden="true"><path fill="currentColor" d="M9.8 1 15 6.2l-1.3.5-2.9 2.9.4 3.2-1.4 1.4-3-3-4.4 4.4H1v-1l4.4-4.4-3-3L3.8 5.8l3.2.4 2.9-2.9z"/></svg></button>
      <button type="button" class="era-skip">${T.standard}</button>
      <button type="button" class="era-min" aria-label="${T.hide}" title="${T.hide}">×</button>
    </div>
    <button type="button" class="era-hud era-pill" aria-label="${T.show}" title="${T.show}"></button>`;
  document.body.append(dock);
  const $ = (s) => dock.querySelector(s);
  // Collapsed = just a small "4/7" chip; remembered across pages. Auto-upgrade keeps working either way.
  const setMin = (on) => { dock.classList.toggle('min', on); set('ken-era-hud', on ? 'min' : 'open'); };
  dock.classList.toggle('min', get('ken-era-hud') === 'min');
  $('.era-min').addEventListener('click', () => setMin(true));
  $('.era-pill').addEventListener('click', () => setMin(false));

  function renderHud() {
    const era = ERAS[idx];
    $('.era-name').textContent = era.label;
    $('.era-pill').textContent = `${idx + 1}/${ERAS.length}`;
    $('.era-sub').textContent = `${idx + 1}/${ERAS.length} · ${era.year}${locked ? ` · ${T.pinned}` : ''}`;
    dock.querySelectorAll('.era-pips i').forEach((p, i) => p.classList.toggle('on', i <= idx));
    $('.era-prev').disabled = idx === 0;
    $('.era-next').disabled = idx === LAST;
    $('.era-skip').hidden = idx === STANDARD;
    $('.era-tip').hidden = locked || idx === LAST;
    const pin = $('.era-pin');
    pin.setAttribute('aria-pressed', String(locked));
    pin.title = locked ? T.unpin : T.pin;
    pin.setAttribute('aria-label', pin.title);
    dock.querySelectorAll('.era-menu [data-i]').forEach((b) => b.setAttribute('aria-checked', String(Number(b.dataset.i) === idx)));
  }

  function apply(i, at) {
    idx = i;
    root.dataset.era = ERAS[i].id;
    set('ken-era', String(i));
    renderHud();
    enter(ERAS[i].id, at);
  }

  // Into the GPU era in place: a View Transition that opens the new page as a circle from the click.
  function reveal(i, at) {
    if (reduce || !document.startViewTransition || !at) { warp(i, () => apply(i, at)); return; }
    const vt = document.startViewTransition(() => apply(i, at));
    vt.ready.then(() => {
      const r = Math.hypot(Math.max(at.x, innerWidth - at.x), Math.max(at.y, innerHeight - at.y));
      root.animate(
        { clipPath: [`circle(0px at ${at.x}px ${at.y}px)`, `circle(${r}px at ${at.x}px ${at.y}px)`] },
        { duration: 900, easing: 'cubic-bezier(.7, 0, .2, 1)', pseudoElement: '::view-transition-new(root)' },
      );
    }).catch(() => {});
  }

  // Full-screen "UPGRADING → 16-BIT" card; `done` switches the era underneath, then the card fades away.
  function warp(to, done) {
    if (reduce) { done(); return; }
    document.querySelectorAll('.era-warp').forEach((x) => x.remove());
    const w = document.createElement('div');
    w.className = 'era-warp';
    w.dataset.to = ERAS[to].id;
    w.setAttribute('aria-hidden', 'true');
    w.innerHTML = `<div class="era-warp-box"><span class="era-warp-up">${T.upgrading} ▸ ${to + 1}/${ERAS.length}</span><strong class="era-warp-label">${ERAS[to].label}</strong><span class="era-warp-year">${ERAS[to].year}</span><span class="era-warp-bar"><i></i></span></div>`;
    document.body.append(w);
    setTimeout(() => {
      done();
      w.classList.add('out');
      setTimeout(() => w.remove(), 320);
    }, 560);
  }

  // How long a click's result stays in the old era before the upgrade card plays.
  const HOLD = 2500;
  let upgradeTimer = 0;
  const jump = (i, at) => {
    if (i < 0 || i > LAST || i === idx) return;
    clearTimeout(upgradeTimer);
    if (i === LAST) reveal(i, at); else warp(i, () => apply(i));
  };
  const at = (ev) => (ev.clientX || ev.clientY ? { x: ev.clientX, y: ev.clientY } : null);
  $('.era-prev').addEventListener('click', () => jump(idx - 1));
  $('.era-next').addEventListener('click', (ev) => jump(idx + 1, at(ev)));
  $('.era-skip').addEventListener('click', () => jump(STANDARD));
  $('.era-pin').addEventListener('click', () => {
    locked = !locked;
    try { if (locked) sessionStorage.setItem('ken-era-lock', '1'); else sessionStorage.removeItem('ken-era-lock'); } catch {}
    if (locked) clearTimeout(upgradeTimer);
    renderHud();
  });

  // The era name opens a list of all seven looks.
  const menu = $('.era-menu');
  const meter = $('.era-meter');
  const items = [...menu.querySelectorAll('[data-i]')];
  const setMenu = (open) => {
    menu.hidden = !open;
    meter.setAttribute('aria-expanded', String(open));
    if (open) (items[idx] || items[0]).focus();
  };
  meter.addEventListener('click', () => setMenu(menu.hidden));
  menu.addEventListener('click', (ev) => {
    const b = ev.target.closest('[data-i]');
    if (!b) return;
    setMenu(false);
    const r = b.getBoundingClientRect();
    jump(Number(b.dataset.i), { x: r.left + r.width / 2, y: r.top + r.height / 2 });
  });
  menu.addEventListener('keydown', (ev) => {
    const k = items.indexOf(document.activeElement);
    if (ev.key === 'ArrowDown' || ev.key === 'ArrowUp') {
      ev.preventDefault();
      items[(k + (ev.key === 'ArrowDown' ? 1 : -1) + items.length) % items.length].focus();
    }
  });
  dock.addEventListener('keydown', (ev) => { if (ev.key === 'Escape' && !menu.hidden) { setMenu(false); meter.focus(); } });
  document.addEventListener('pointerdown', (ev) => { if (!menu.hidden && !ev.target.closest('.era-menu, .era-meter')) setMenu(false); });
  // gpu.js reads the era list, jumps from its command palette and prints its FPS into the HUD.
  window.kenEra = {
    list: ERAS,
    jump: (i) => jump(i, { x: innerWidth / 2, y: innerHeight / 2 }),
    stat: (text) => { $('.era-stat').textContent = text; },
  };

  // ---------- every link or button on the page upgrades one era ----------
  const isPageLink = (a, ev) => {
    if (ev.button !== 0 || ev.ctrlKey || ev.metaKey || ev.shiftKey || ev.altKey) return false;
    if (a.target && a.target !== '_self') return false;
    if (a.hasAttribute('download') || a.origin !== location.origin) return false;
    if (/\.(pdf|png|jpe?g|svg|webp|mp4|zip)$/i.test(a.pathname)) return false;
    if (a.pathname === location.pathname && a.hash) return false;
    return true;
  };
  document.addEventListener('click', (ev) => {
    if (locked || idx >= LAST) return;
    const el = ev.target.closest('a[href], button');
    if (!el || el.closest('.era-dock, .era-boot, .era-noup')) return;
    clearTimeout(upgradeTimer);
    const next = idx + 1;
    // The click does its normal thing in this era first; the upgrade follows HOLD ms later, so it reads as
    // "the site upgraded", not "this page has its own style". A page link hands that over to the next page,
    // which upgrades itself HOLD ms after it has loaded. More clicks meanwhile restart the wait.
    if (el.tagName === 'A' && !ev.defaultPrevented && isPageLink(el, ev)) {
      sset('ken-era-next', String(next));
      return;
    }
    const point = at(ev);
    upgradeTimer = setTimeout(() => {
      if (locked || idx + 1 !== next) return;
      if (next === LAST) reveal(next, point); else warp(next, () => apply(next));
    }, HOLD);
  });
  const queued = Number(stake('ken-era-next'));
  if (queued === idx + 1 && !locked) {
    const upgrade = () => {
      upgradeTimer = setTimeout(() => {
        if (locked || idx + 1 !== queued) return;
        if (queued === LAST) reveal(queued, { x: innerWidth / 2, y: innerHeight / 3 }); else warp(queued, () => apply(queued));
      }, HOLD);
    };
    if (document.readyState === 'complete') upgrade(); else addEventListener('load', upgrade, { once: true });
  }

  // Back/forward cache: drop a leftover warp card and pick up the era chosen meanwhile.
  addEventListener('pageshow', (ev) => {
    if (!ev.persisted) return;
    document.querySelectorAll('.era-warp').forEach((x) => x.remove());
    locked = pinned();
    const stored = Number(get('ken-era'));
    if (stored >= 0 && stored <= LAST && stored !== idx) apply(stored); else renderHud();
  });

  // ---------- boot screen (first terminal visit of a session) ----------
  function boot() {
    const el = document.querySelector('.era-boot');
    if (!el || !root.classList.contains('era-booting')) return;
    sset('ken-booted', '1');
    const pre = el.querySelector('pre');
    el.querySelector('.era-boot-skip').textContent = T.skip;
    const lines = T.boot(el.dataset.name || '', el.dataset.role || '');
    let done = false;
    let timer;
    const finish = () => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      removeEventListener('keydown', onKey, true);
      root.classList.add('era-boot-done');
      setTimeout(() => root.classList.remove('era-booting', 'era-boot-done'), 380);
    };
    const onKey = (e) => { e.preventDefault(); finish(); };
    addEventListener('keydown', onKey, true);
    el.addEventListener('click', (e) => { e.stopPropagation(); finish(); });
    if (reduce) { pre.textContent = lines.join('\n'); timer = setTimeout(finish, 1200); return; }
    let li = 0;
    let ci = 0;
    let text = '';
    const step = () => {
      if (done) return;
      if (li >= lines.length) {
        pre.innerHTML = '';
        pre.append(text);
        const caret = document.createElement('span');
        caret.className = 'caret';
        caret.textContent = '▋';
        pre.append(caret);
        timer = setTimeout(finish, 900);
        return;
      }
      const line = lines[li];
      const typed = line.startsWith('$');
      if (typed && ci < line.length) {
        ci += 1;
        pre.textContent = text + line.slice(0, ci);
        timer = setTimeout(step, 38);
        return;
      }
      text += `${line}\n`;
      pre.textContent = text;
      li += 1;
      ci = 0;
      timer = setTimeout(step, typed ? 160 : line ? 120 : 60);
    };
    step();
  }

  // ---------- terminal: the avatar as ASCII art ----------
  let asciiDone = false;
  function asciiAvatar() {
    if (asciiDone) return;
    const img = document.querySelector('.identity-card .avatar');
    if (!img) return;
    asciiDone = true;
    const src = new Image();
    src.crossOrigin = 'anonymous';
    src.onload = () => {
      const cols = 52;
      const rows = 26;
      const c = document.createElement('canvas');
      c.width = cols;
      c.height = rows;
      const g = c.getContext('2d', { willReadFrequently: true });
      g.drawImage(src, 0, 0, cols, rows);
      let data;
      try { data = g.getImageData(0, 0, cols, rows).data; } catch { return; }
      const lum = [];
      for (let i = 0; i < data.length; i += 4) lum.push(0.2126 * data[i] + 0.7152 * data[i + 1] + 0.0722 * data[i + 2]);
      const lo = Math.min(...lum);
      const hi = Math.max(...lum) || 1;
      const ramp = ' .,:;-=+*cox%#@';
      let out = '';
      for (let y = 0; y < rows; y += 1) {
        for (let x = 0; x < cols; x += 1) {
          const v = (lum[y * cols + x] - lo) / (hi - lo);
          out += ramp[Math.min(ramp.length - 1, Math.floor(v * ramp.length))];
        }
        out += '\n';
      }
      const pre = document.createElement('pre');
      pre.className = 'ascii-avatar';
      pre.setAttribute('aria-hidden', 'true');
      pre.textContent = out;
      img.after(pre);
      img.closest('.identity-card').classList.add('has-ascii');
    };
    src.src = img.currentSrc || img.src;
  }

  // ---------- GPU era: loaded on first entry ----------
  let gpuLoad = null;
  const loadGpu = () => gpuLoad ||= new Promise((resolve, reject) => {
    const sc = document.createElement('script');
    sc.src = gpuSrc;
    sc.onload = resolve;
    sc.onerror = reject;
    document.head.append(sc);
  });

  function enter(id, at) {
    sayHello(id);
    if (id === 'term') asciiAvatar();
    if (id === '64bit' && !document.querySelector(`link[href="${gpuSrc}"]`)) {
      document.head.insertAdjacentHTML('beforeend', `<link rel="prefetch" href="${gpuSrc}" as="script">`);
    }
    if (id === 'gpu') {
      loadGpu().then(() => { if (root.dataset.era === 'gpu') window.kenGpu?.start(at); }).catch(() => {});
    } else {
      window.kenGpu?.stop();
      $('.era-stat').textContent = '';
    }
  }

  renderHud();
  enter(ERAS[idx].id);
  boot();
  // The tip explains the mechanic once per page, then gets out of the way of the content.
  setTimeout(() => $('.era-tip').classList.add('fade'), root.classList.contains('era-booting') ? 9000 : 6000);
})();
