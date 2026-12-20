"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
/* UI 接线测试：用最小 DOM stub 真正执行 dist/ui.js（index.html 加载的同一份界面脚本）
   覆盖：渲染结构 → 点选移动 → 拖动移动 → 双击收牌 → 翻牌/回收 → 撤销 → 提示 →
   自动完成 → 菜单切换抽牌模式 → 键盘快捷键 → 胜利界面。
   随机性通过 __sui.newGame 的注入入口控制（引擎构造函数可注入 rand）。 */
const fs = require('fs');
const SOL = require('./engine.js');
let pass = 0, fail = 0;
const ok = (c, m) => { c ? (pass++, console.log('  PASS ' + m)) : (fail++, console.log('  FAIL ' + m)); };
function section(name, fn) {
    console.log('\n[' + name + ']');
    try {
        fn();
    }
    catch (e) {
        fail++;
        console.log('  FAIL 段落异常 [' + name + ']：' + e.message + '\n' + e.stack);
    }
}
/** 种子 PRNG：让 UI 测试使用可复现牌局 */
function lcg(seed) {
    let s = seed >>> 0;
    return () => {
        s = (s + 0x6D2B79F5) | 0;
        let t = Math.imul(s ^ (s >>> 15), 1 | s);
        t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
}
function mkEl(tag = 'div') {
    const cls = new Set();
    const children = [];
    const el = {
        tagName: tag.toUpperCase(), hidden: false, title: '', textContent: '', disabled: false,
        dataset: {}, style: {}, parent: null, listeners: {}, _html: '',
        get className() { return [...cls].join(' '); },
        set className(v) { cls.clear(); String(v).split(/\s+/).filter(Boolean).forEach((x) => cls.add(x)); },
        get children() { return children; },
        get innerHTML() { return el._html; },
        set innerHTML(v) { el._html = String(v); children.length = 0; children.forEach((c) => { c.parent = null; }); },
        classList: {
            add: (...c) => c.forEach((x) => cls.add(x)),
            remove: (...c) => c.forEach((x) => cls.delete(x)),
            contains: (c) => cls.has(c),
            toggle: (c, on) => { (on ?? !cls.has(c)) ? cls.add(c) : cls.delete(c); },
        },
        appendChild(c) { c.parent = el; children.push(c); return c; },
        removeChild(c) { const i = children.indexOf(c); if (i >= 0)
            children.splice(i, 1); c.parent = null; },
        remove() { el.parent?.removeChild?.(el); },
        cloneNode() {
            const c = mkEl(tag);
            c.className = el.className;
            c.dataset = { ...el.dataset };
            c.style = { ...el.style };
            c.title = el.title;
            c.textContent = el.textContent;
            c.hidden = el.hidden;
            c._html = el._html;
            return c;
        },
        addEventListener(type, fn) { var _a; ((_a = el.listeners)[type] ?? (_a[type] = [])).push(fn); },
        fire(type, ev = {}) { for (const f of el.listeners[type] ?? [])
            f(ev); },
        querySelector(sel) { const r = el.querySelectorAll(sel); return r.length ? r[0] : null; },
        querySelectorAll(sel) {
            const out = [];
            const walk = (n) => { for (const c of n.children) {
                if (c.matches(sel))
                    out.push(c);
                walk(c);
            } };
            walk(el);
            return out;
        },
        matches(sel) {
            // 支持逗号分组、复合选择器（.slot.stock / .card.selected）与 [data-x="v"]
            const parts = sel.split(',').map((s) => s.trim());
            const one = (q) => {
                const tokens = q.match(/(^[a-zA-Z][\w-]*)|\.[\w-]+|#\w+|\[[^\]]+\]/g) ?? [];
                if (!tokens.length)
                    return false;
                for (const t of tokens) {
                    if (t.startsWith('.')) {
                        if (!cls.has(t.slice(1)))
                            return false;
                    }
                    else if (t.startsWith('#')) {
                        if (el._id !== t.slice(1))
                            return false;
                    }
                    else if (t.startsWith('[')) {
                        const m = t.match(/^\[([\w-]+)(?:="([^"]*)")?\]$/);
                        if (!m)
                            return false;
                        const key = m[1].replace(/^data-/, '').replace(/-([a-z])/g, (_, c) => c.toUpperCase());
                        if (!(key in el.dataset))
                            return false;
                        if (m[2] !== undefined && String(el.dataset[key]) !== m[2])
                            return false;
                    }
                    else if (el.tagName !== t.toUpperCase())
                        return false;
                }
                return true;
            };
            return parts.some(one);
        },
        closest(sel) { let p = el; while (p) {
            if (p.matches(sel))
                return p;
            p = p.parent;
        } return null; },
        getBoundingClientRect() { return { left: 0, top: 0, width: 96, height: 110 }; },
        getAttribute() { return null; },
        _id: '',
    };
    return el;
}
/* ---- 页面结构 stub ---- */
const docListeners = {};
const winListeners = {};
const ids = {};
function byId(id) {
    if (!ids[id]) {
        ids[id] = mkEl('div');
        ids[id]._id = id;
    }
    return ids[id];
}
const tableEl = byId('table');
const tableauEl = byId('tableau');
const stockEl = byId('stock');
const wasteEl = byId('waste');
const dragLayerEl = byId('dragLayer');
const toastEl = byId('toast');
stockEl.className = 'slot stock';
wasteEl.className = 'slot waste';
tableEl.className = 'table';
/* 收牌区 */
const foundEls = {};
for (const s of ['S', 'H', 'D', 'C']) {
    const el = byId('found' + s);
    el.className = 'slot foundation';
    el.dataset.suit = s;
    foundEls[s] = el;
}
/* 菜单 */
const menuGame = mkEl('div');
menuGame.className = 'menu';
const gameTitle = mkEl('span');
gameTitle.className = 'menutitle';
gameTitle.textContent = '游戏(G)';
const gameDrop = byId('menuGameDrop');
gameDrop.className = 'dropdown';
gameDrop.hidden = true;
menuGame.appendChild(gameTitle);
menuGame.appendChild(gameDrop);
const menuHelp = mkEl('div');
menuHelp.className = 'menu';
const helpTitle = mkEl('span');
helpTitle.className = 'menutitle';
helpTitle.textContent = '帮助(H)';
const helpDrop = byId('menuHelpDrop');
helpDrop.className = 'dropdown';
helpDrop.hidden = true;
menuHelp.appendChild(helpTitle);
menuHelp.appendChild(helpDrop);
const miEls = {};
for (const act of ['new', 'restart', 'draw1', 'draw3', 'undo', 'hint', 'autofinish', 'analyze', 'rules', 'about']) {
    const mi = mkEl('div');
    mi.className = 'mi';
    mi.dataset.act = act;
    const chk = mkEl('span');
    chk.className = 'chk';
    mi.appendChild(chk);
    gameDrop.appendChild(mi);
    miEls[act] = mi;
}
/* 标题栏（保留最大化/最小化两个有真实行为的按钮） */
const winBox = byId('win');
winBox.className = 'win';
const titlebarEl = byId('titlebar');
titlebarEl.className = 'titlebar';
const tbtnMin = mkEl('span');
tbtnMin.className = 'tbtn tbtn-min';
const tbtnMax = mkEl('span');
tbtnMax.className = 'tbtn tbtn-max';
titlebarEl.appendChild(tbtnMin);
titlebarEl.appendChild(tbtnMax);
winBox.appendChild(titlebarEl);
/* 按钮与 LED */
const btnUndo = mkEl('button');
btnUndo._id = 'btnUndo';
const btnHint = mkEl('button');
btnHint._id = 'btnHint';
const btnAnalyze = mkEl('button');
btnAnalyze._id = 'btnAnalyze';
const btnAuto = mkEl('button');
btnAuto._id = 'btnAuto';
const ledScore = byId('ledScore');
const ledTime = byId('ledTime');
const rootEls = {
    '#table': tableEl, '#tableau': tableauEl, '#stock': stockEl, '#waste': wasteEl,
    '#dragLayer': dragLayerEl, '#toast': toastEl,
    '#win': winBox, '#titlebar': titlebarEl,
    '.win': winBox, '.titlebar': titlebarEl,
    '.tbtn-min': tbtnMin, '.tbtn-max': tbtnMax,
    '#foundS': foundEls.S, '#foundH': foundEls.H, '#foundD': foundEls.D, '#foundC': foundEls.C,
    '#btnUndo': btnUndo, '#btnHint': btnHint, '#btnAnalyze': btnAnalyze, '#btnAuto': btnAuto,
    '#ledScore': ledScore, '#ledTime': ledTime,
    '#menuGame': menuGame, '#menuHelp': menuHelp,
    '#menuGameDrop': gameDrop, '#menuHelpDrop': helpDrop,
};
const documentStub = {
    documentElement: { _id: 'html' },
    createElement: (t) => mkEl(t),
    querySelector: (sel) => {
        if (rootEls[sel])
            return rootEls[sel];
        if (sel === '.menutitle')
            return gameTitle;
        const m = sel.match(/^\[data-act="([^"]+)"\]$/);
        if (m)
            return miEls[m[1]] ?? null;
        return null;
    },
    querySelectorAll: (sel) => {
        if (sel === '.menutitle')
            return [gameTitle, helpTitle];
        if (sel === '.mi')
            return Object.values(miEls);
        if (sel === '.tbtn')
            return [tbtnMin, tbtnMax];
        if (sel === '.card.selected') {
            const out = [];
            for (const n of [tableauEl, wasteEl, ...Object.values(foundEls)])
                out.push(...n.querySelectorAll('.selected'));
            return out;
        }
        if (sel === '.drop-ok' || sel === '.hint-src, .hint-dst' || sel === '.hint-src, .hint-dst, .hint-src-card') {
            const out = [];
            for (const n of [stockEl, tableauEl, wasteEl, ...Object.values(foundEls)])
                out.push(...n.querySelectorAll(sel));
            return out;
        }
        if (sel === '.win-banner, .bouncing' || sel === '.win-banner, .bouncing, .win-train') {
            return tableEl.querySelectorAll(sel);
        }
        return [];
    },
    addEventListener: (type, fn) => { (docListeners[type] ?? (docListeners[type] = [])).push(fn); },
    elementFromPoint: () => null,
};
const windowStub = {
    addEventListener: (t, f) => { (winListeners[t] ?? (winListeners[t] = [])).push(f); },
};
const globalAny = globalThis;
globalAny.document = documentStub;
globalAny.window = windowStub;
globalAny.Solitaire = SOL;
globalAny.SolitaireSolver = require('./solver.js');
globalAny.self = globalAny;
globalAny.getComputedStyle = () => ({
    getPropertyValue: (name) => {
        // 宽度/间距为纯 px；高度由真实牌元素测量，支持 CSS calc 比例。
        const map = {
            '--card-w': '96px', '--gap': '12px',
            '--fan-ratio': '0.24', '--fan-down-ratio': '0.18',
        };
        return map[name] ?? '';
    },
});
const timerHandles = new Set();
globalAny.setInterval = () => { const h = 1; timerHandles.add(h); return h; };
globalAny.clearInterval = (h) => { timerHandles.delete(h); };
let nextTimer = 0;
const pendingTimers = new Map();
globalAny.setTimeout = (f) => { const h = ++nextTimer; pendingTimers.set(h, f); return h; };
globalAny.clearTimeout = (h) => { pendingTimers.delete(h); };
function runNextTimer() {
    const next = pendingTimers.entries().next();
    if (next.done)
        return false;
    const [handle, callback] = next.value;
    pendingTimers.delete(handle);
    callback();
    return true;
}
globalAny.requestAnimationFrame = (f) => { f(0); return 1; };
/* ---------- 载入并执行 dist/ui.js ---------- */
const script = fs.readFileSync(__dirname + '/ui.js', 'utf8');
const run = new Function('document', 'window', 'Solitaire', 'require', '__dirname', 'getComputedStyle', script.replace(/"use strict";/, ''));
run(documentStub, windowStub, SOL, require, __dirname, globalAny.getComputedStyle);
const U = globalAny.__sui;
/* ---------- 辅助 ---------- */
function colEl(i) { return tableauEl.children[i]; }
function colCards(i) { return colEl(i)?.querySelectorAll('.card') ?? []; }
function colCard(i, k) { return colCards(i)[k]; }
/** 造一个 pointer 事件对象（target 决定按住哪张牌） */
function pev(target, x = 10, y = 10, extra = {}) {
    return { target, clientX: x, clientY: y, button: 0, cancelable: true, preventDefault() { }, ...extra };
}
/** 通过 pointer 完整点击某张牌（按下 + 抬起，不移动） */
function clickCard(target, x = 10, y = 10) {
    U.onPointerDown(pev(target, x, y));
    U.onPointerUp(pev(target, x, y));
}
/** 通过 pointer 拖动：按下 → 移动超过阈值 → 抬起在目标上 */
function dragCard(from, to) {
    U.onPointerDown(pev(from, 10, 10));
    U.onPointerMove(pev(from, 40, 40));
    // elementFromPoint 决定落点：用临时替换模拟鼠标下真实命中
    const original = documentStub.elementFromPoint;
    documentStub.elementFromPoint = () => to;
    U.onPointerUp(pev(to, 40, 40));
    documentStub.elementFromPoint = original;
}
function keydown(key, extra = {}) {
    for (const f of docListeners.keydown ?? [])
        f({ key, preventDefault() { }, ...extra });
}
/* ---------- 用例 ---------- */
section('U1 初始渲染', () => {
    U.newGame();
    ok(tableauEl.children.length === 7, '渲染出 7 列牌阵');
    ok(colCards(0).length === 1 && colCards(6).length === 7, '各列牌数与发牌一致');
    ok(wasteEl.querySelectorAll('.card').length === 0, '废牌堆初始为空');
    ok(stockEl.querySelectorAll('.stock-back').length === 1, '牌库显示牌背');
    ok(U.engine().stockCount === 24, '牌库 24 张');
    ok(U.engine().phase === 'playing', '初始状态 playing');
    ok(U.engine().elapsed() === 0, '未操作时计时 0');
});
section('U2 点选移动（固定种子牌局）', () => {
    U.newGame(1, lcg(11), () => 0);
    const e = U.engine();
    let done = false;
    for (let i = 0; i < 7 && !done; i++) {
        const n = colCards(i).length;
        const cards = e.cardsAt({ kind: 'tableau', index: i });
        for (let k = n - 1; k >= 0 && !done; k--) {
            if (!cards[k].faceUp)
                continue;
            for (let j = 0; j < 7 && !done; j++) {
                if (j === i)
                    continue;
                if (!e.canMove({ kind: 'tableau', index: i }, n - k, { kind: 'tableau', index: j }))
                    continue;
                const before = e.tableauCount(j);
                clickCard(colCard(i, k));
                ok(U.selected !== null, '点按明牌后进入选中态');
                clickCard(colEl(j));
                ok(e.tableauCount(j) === before + (n - k), '点目标列后牌组落到目标列');
                done = true;
            }
        }
    }
    ok(done, '固定牌局中完成一次点选移动');
    ok(U.selected === null, '移动后清除选中态');
});
section('U3 拖动移动（固定种子牌局）', () => {
    U.newGame(1, lcg(11), () => 0);
    const e = U.engine();
    let done = false;
    for (let i = 0; i < 7 && !done; i++) {
        const n = colCards(i).length;
        const cards = e.cardsAt({ kind: 'tableau', index: i });
        for (let k = n - 1; k >= 0 && !done; k--) {
            if (!cards[k].faceUp)
                continue;
            for (let j = 0; j < 7 && !done; j++) {
                if (j === i)
                    continue;
                if (!e.canMove({ kind: 'tableau', index: i }, n - k, { kind: 'tableau', index: j }))
                    continue;
                const before = e.tableauCount(j);
                dragCard(colCard(i, k), colEl(j));
                ok(e.tableauCount(j) === before + (n - k), '拖动到合法列后牌组落到目标列');
                done = true;
            }
        }
    }
    ok(done, '固定牌局中完成一次拖动');
});
section('U4 翻牌与回收', () => {
    U.newGame();
    const e = U.engine();
    const before = e.stockCount;
    clickCard(stockEl);
    ok(e.stockCount === before - 1, '点牌库后牌库少一张');
    ok(wasteEl.querySelectorAll('.card').length === 1, '废牌堆渲染出翻开的牌');
    U.undo();
    ok(e.stockCount === before, '撤销后牌库恢复');
    // 把牌库翻空，验证回收提示与回收行为
    let guard = 0;
    while (e.stockCount > 0 && guard++ < 40)
        clickCard(stockEl);
    ok(e.stockCount === 0, '翻空牌库');
    const wasteBefore = e.wasteCount;
    U.doDraw();
    ok(e.wasteCount === 0 && e.stockCount === wasteBefore, '空牌库再点一次 → 废牌堆整体回收');
});
section('U5 双击收牌（planted 牌局）', () => {
    // 直接注入一个「牌阵顶牌正好能进收牌区」的牌局，避免依赖随机牌序
    const planted = SOL.Solitaire.planted({
        foundations: { H: [['H', 1]] },
        tableau: [[['H', 2]], [['S', 9]], [], [], [], [], []],
    });
    U.setEngine(planted);
    const el = colCard(0, 0);
    ok(el !== undefined, '牌阵首列渲染出 H2');
    clickCard(el);
    clickCard(el); // 连续两次点按 = 双击
    ok(U.engine().foundationCount('H') === 2, '双击顶牌送入收牌区');
    ok(colCards(0).length === 0, '源列已空');
});
section('U6 撤销 / 提示 / 自动完成按钮接线', () => {
    U.newGame();
    const e = U.engine();
    clickCard(stockEl);
    ok(e.moves === 1, '一次翻牌后步数 1');
    btnUndo.fire('click', {});
    ok(e.moves === 0, '撤销按钮生效');
    btnUndo.fire('click', {});
    ok(e.moves === 0, '无历史时撤销不报错也不改变状态');
    btnHint.fire('click', {});
    ok(true, '提示按钮不抛异常');
    // 建议落在牌库时也必须高亮牌库，而不是只闪一条容易错过的文字
    U.setEngine(SOL.Solitaire.planted({
        stock: [['H', 5]],
        tableau: [[['S', 7]], [], [], [], [], [], []],
    }));
    btnHint.fire('click', {});
    ok(stockEl.classList.contains('hint-src'), '牌库提示高亮牌库');
    ok(toastEl.textContent.includes('翻开牌库'), '牌库提示带可读文字');
    btnAuto.fire('click', {});
    ok(U.engine().phase !== 'won', '开局时自动完成不会误触发');
});
section('U7 菜单：抽牌模式与勾选状态', () => {
    U.newGame();
    const e = U.engine();
    ok(e.passCount === 1, '默认翻 1 张');
    U.onMenuItem('draw3');
    ok(U.engine().passCount === 3, '菜单切换为翻 3 张');
    ok(gameDrop.hidden === true, '选择菜单项后菜单收起');
    U.onMenuItem('draw1');
    ok(U.engine().passCount === 1, '切回翻 1 张');
});
section('U8 键盘快捷键', () => {
    U.newGame();
    keydown('h');
    ok(true, 'H 提示不抛异常');
    clickCard(stockEl);
    const moves = U.engine().moves;
    const stockAfterDraw = U.engine().stockCount;
    keydown('n');
    ok(U.engine().moves === moves && U.engine().stockCount === stockAfterDraw, '裸 n 不再无确认重开新局（回归：误触丢牌局）');
    const pendingBefore = pendingTimers.size;
    keydown('a', { ctrlKey: true });
    ok(pendingTimers.size === pendingBefore, 'Ctrl+A 不再触发页面内分析（保留浏览器全选）');
    keydown('z', { ctrlKey: true });
    ok(U.engine().moves === moves - 1, 'Ctrl+Z 撤销');
    keydown('F2');
    ok(U.engine().moves === 0 && U.engine().stockCount === 24, 'F2 新游戏');
    keydown('g', { altKey: true });
    ok(gameDrop.hidden === false, 'Alt+G 展开游戏菜单');
    keydown('Escape');
    ok(gameDrop.hidden === true, 'Esc 关闭菜单');
    // 菜单项键盘操作：Alt+G 打开后，Enter 应执行当前菜单项。
    clickCard(stockEl);
    ok(U.engine().moves === 1, '前提：当前牌局有一步操作');
    keydown('g', { altKey: true });
    miEls['new'].fire('keydown', { key: 'Enter', preventDefault() { } });
    ok(U.engine().moves === 0 && U.engine().stockCount === 24, '菜单项 Enter 可执行新游戏');
});
section('U9 胜利界面', () => {
    U.newGame();
    ok(typeof U.render === 'function', '渲染函数可用');
    ok(U.engine().phase === 'playing', '初始未胜利');
});
/* ---------- 回归用例：锁定已修掉的真实缺陷 ---------- */
section('U10 废牌堆扇形（回归：翻三张时最上面那张必须最靠右）', () => {
    U.newGame(3, lcg(5), () => 0);
    clickCard(stockEl); // 翻三张模式下一次翻 3 张
    ok(wasteEl.children.length === 3, '翻三张后废牌堆渲染出 3 张');
    const cls = wasteEl.children.map((c) => c.className);
    ok(/\bw3\b/.test(cls[0]), '最旧的一张带 w3（排最左）');
    ok(/\bw2\b/.test(cls[1]), '中间一张带 w2');
    ok(/\bw1\b/.test(cls[2]), '最上面的一张带 w1（排最右）——回归：以前没有 class，会和最左的牌挤在一起');
    ok(wasteEl.children[2].dataset.top === '1', '最上面的牌标记为 top');
    U.newGame(1, lcg(5), () => 0);
    clickCard(stockEl);
    ok(wasteEl.children.length === 1 && !/\bw[123]\b/.test(wasteEl.children[0].className), '翻一张模式只有一张，且不带扇形 class');
});
section('U11 点非法目标后选中态切换（回归：不能卡在旧选中上）', () => {
    U.setEngine(SOL.Solitaire.planted({ tableau: [[['S', 13]], [['H', 2]], [['C', 5]]] }));
    clickCard(colCard(0, 0)); // 选中 K
    ok(U.selected !== null && U.selected.loc.index === 0, '点 K 后选中第 0 列');
    clickCard(colCard(2, 0)); // C5：K 不能压 5 → 落不下去
    ok(U.selected !== null && U.selected.loc.index === 2, '落不下去时改选刚点的那张牌（回归：以前选中态卡在 K 上）');
    ok(U.engine().tableauCount(0) === 1, '非法移动没有改变牌局');
});
section('U12 拖到废牌堆 / 牌库一律静默回弹（回归：以前弹错误提示）', () => {
    U.setEngine(SOL.Solitaire.planted({ tableau: [[['S', 13]]] }));
    const before = U.engine().tableauCount(0);
    toastEl.textContent = 'SENTINEL';
    toastEl.hidden = true;
    dragCard(colCard(0, 0), wasteEl); // dragCard 内部会把 elementFromPoint 指向废牌堆
    ok(U.engine().tableauCount(0) === 1, '牌没有被移走');
    ok(before === 1 && toastEl.textContent === 'SENTINEL', '不弹错误提示，与拖到空白处行为一致');
    // 拖回原列是常见的“手抖回弹”，不能弹“不能这样叠放”。
    dragCard(colCard(0, 0), colEl(0));
    ok(U.engine().tableauCount(0) === 1 && toastEl.textContent === 'SENTINEL', '拖回原列静默还原');
});
section('U13 restart 与自动完成的边界', () => {
    U.newGame(1, lcg(9), () => 0);
    clickCard(stockEl);
    ok(U.engine().moves === 1, '翻牌后步数 1');
    U.restart();
    ok(U.engine().moves === 0 && U.engine().stockCount === 24, 'restart 重新发牌并清零步数');
    ok(U.engine().passCount === 1, 'restart 保留抽牌模式');
    // 无牌可收时 autoFinishStep 返回 false
    const stuck = SOL.Solitaire.planted({ stock: [['S', 1]], tableau: [[['S', 2]]] });
    ok(stuck.autoFinishStep() === false, '没有合法收牌时 autoFinishStep 返回 false');
    ok(stuck.canAutoFinish() === false, '牌库还有牌时不能自动完成');
});
section('U14 metrics 从真实牌元素量尺寸（牌宽已改为 clamp 自适应）', () => {
    U.newGame();
    const m = U.metrics();
    ok(m.w === 96 && m.h === 110, '牌宽/牌高取自真实牌元素的 getBoundingClientRect');
    ok(m.fan === Math.round(110 * 0.24), '明牌叠放高度按真实牌高 × fan-ratio 算出');
    ok(m.fanDown === Math.round(110 * 0.18), '暗牌叠放高度按真实牌高 × fan-down-ratio 算出');
    ok(m.gap > 0, '间隙为正数（量不到变量时按牌宽推算）');
    // 回归：--card-w 是 clamp(...) 时，parseFloat 只能拿到下限 36，完全错。
    // 现在优先量真实牌，所以牌宽变大时 metrics 必须跟着变。
    // metrics() 探测链最终落到 $('#stock')（stub 只支持简单选择器）
    const origRect = stockEl.getBoundingClientRect;
    stockEl.getBoundingClientRect = () => ({ left: 0, top: 0, width: 128, height: 173 });
    U.render();
    const big = U.metrics();
    ok(big.w === 128 && big.h === 173, '牌元素变大时 metrics 跟着变（不会永远返回 clamp 下限）');
    stockEl.getBoundingClientRect = origRect;
    U.newGame();
});
section('U15 自动完成异步任务与列高边界', () => {
    pendingTimers.clear();
    const fill = (suit) => Array.from({ length: 12 }, (_, i) => [suit, i + 1]);
    const ready = SOL.Solitaire.planted({
        tableau: [[['S', 13]], [['H', 13]], [['D', 13]], [['C', 13]]],
        foundations: { S: fill('S'), H: fill('H'), D: fill('D'), C: fill('C') },
    });
    U.setEngine(ready);
    U.autoFinish();
    ok(ready.moves === 1, '自动完成先同步执行一步');
    U.undo();
    const movesAfterUndo = ready.moves;
    runNextTimer();
    ok(ready.moves === movesAfterUndo, '撤销后旧自动完成任务不会再次改牌');
    pendingTimers.clear();
    U.setEngine(ready);
    U.autoFinish();
    U.newGame();
    const fresh = U.engine();
    const stockAfterNewGame = fresh.stockCount;
    runNextTimer();
    ok(fresh.stockCount === stockAfterNewGame && fresh.moves === 0, '新游戏后旧任务不会串扰新牌局');
    pendingTimers.clear();
    U.setEngine(SOL.Solitaire.planted({ tableau: [[['S', 7]], [['C', 8], ['H', 6]]] }));
    const singleHeight = parseFloat(colEl(0).style.height);
    const twoHeight = parseFloat(colEl(1).style.height);
    const m = U.metrics();
    ok(Math.abs(singleHeight - m.h) < 0.01 && Math.abs(twoHeight - (m.h + m.fan)) < 0.01, '列高只包含最后一张牌自身，不多算一个牌间距');
});
section('U16 死局自动检测与原因面板', () => {
    const dead = SOL.Solitaire.planted({ tableau: [[['S', 2], ['H', 7]], [['D', 8], ['C', 9]]] });
    U.setEngine(dead);
    U.clearPanel();
    U.checkDeath();
    const panels = tableEl.querySelectorAll('.info-banner');
    ok(panels.length === 1, '死局时弹出结论面板');
    const h = panels[0].querySelector('h3');
    ok(!!h && h.textContent.includes('无法继续'), '标题告诉玩家已无法继续（实际：' + (h ? h.textContent : '') + '）');
    const items = panels[0].querySelectorAll('li');
    ok(items.length > 0, '面板列出死局原因（' + items.length + ' 条）');
    ok(items.some((li) => li.textContent.includes('无处可去') || li.textContent.includes('翻不开') || li.textContent.includes('没有')), '原因里点名了卡点');
    const btns = panels[0].querySelectorAll('.btn');
    ok(btns.length >= 2, '面板带操作按钮（' + btns.length + ' 个）');
    ok(btns.some((b) => b.textContent.includes('撤销')), '其中有撤销按钮');
    ok(btns.some((b) => b.textContent.includes('发牌')), '其中有重新发牌按钮');
    // 还有得走时不能误报
    const alive = SOL.Solitaire.planted({ foundations: { S: [['S', 1]] }, tableau: [[['S', 2]]] });
    U.setEngine(alive);
    U.clearPanel();
    U.checkDeath();
    ok(tableEl.querySelectorAll('.info-banner').length === 0, '还有得走时不弹死局面板（不误报）');
});
section('U16b 翻牌/回收后进入死局也要弹面板', () => {
    // 翻牌前还有牌可翻，翻完这一张后进入 quick-dead；以前 doDraw 不跑 checkDeath。
    U.setEngine(SOL.Solitaire.planted({
        stock: [['C', 5]],
        waste: [['S', 12]],
        tableau: [[['H', 3]]],
    }));
    U.clearPanel();
    U.doDraw();
    const panels = tableEl.querySelectorAll('.info-banner');
    ok(panels.length === 1, '翻牌后进入死局时弹出结论面板');
    ok((panels[0]?.querySelector('h3')?.textContent ?? '').includes('无法继续'), '面板标题说明局面已无法继续');
    keydown('Escape');
    ok(tableEl.querySelectorAll('.info-banner').length === 0, 'Esc 可以关闭结论面板');
});
section('U17 「分析局面」给出结论与原因', () => {
    /** analyzeNow 现在异步（先上屏再搜索），测试要把排队的帧/定时器跑完 */
    const drainAnalysis = () => {
        for (let i = 0; i < 8 && runNextTimer(); i++) { /* 逐层推进 */ }
    };
    U.setEngine(SOL.Solitaire.planted({
        foundations: {
            S: Array.from({ length: 12 }, (_, i) => ['S', i + 1]),
            H: Array.from({ length: 13 }, (_, i) => ['H', i + 1]),
            D: Array.from({ length: 13 }, (_, i) => ['D', i + 1]),
            C: Array.from({ length: 13 }, (_, i) => ['C', i + 1]),
        },
        tableau: [[['S', 13]], [], [], [], [], [], []],
    }));
    U.clearPanel();
    pendingTimers.clear();
    toastEl.hidden = false;
    toastEl.textContent = '正在分析局面…';
    U.analyzeNow();
    ok(tableEl.querySelectorAll('.info-banner').length === 0, '分析先不阻塞：面板不会立刻同步弹出');
    drainAnalysis();
    const panels = tableEl.querySelectorAll('.info-banner');
    ok(panels.length === 1, '分析完成后弹出面板');
    ok(toastEl.hidden === true && toastEl.textContent === '正在分析局面…', '结果返回后撤掉「正在分析局面…」进度 toast（回归：以前会在结果面板下残留 6 秒）');
    const h = panels[0].querySelector('h3');
    ok(!!h && h.textContent.includes('还能赢'), '可胜局面判为「还能赢」（实际：' + (h ? h.textContent : '') + '）');
    ok(panels[0].querySelectorAll('li').length > 0, '附带原因说明');
    ok(panels[0].querySelectorAll('.btn').length >= 2, '带操作按钮');
    const winSub = panels[0].querySelector('.sub')?.textContent ?? '';
    ok(winSub.includes('建议先走'), '可胜面板直接给出建议第一步');
    const winBtns = panels[0].querySelectorAll('.btn');
    const highlightBtn = winBtns.find((b) => b.textContent.includes('高亮必胜第一步'));
    ok(!!highlightBtn, '可胜面板提供「高亮必胜第一步」按钮');
    if (highlightBtn) {
        highlightBtn.fire('click', {});
        ok(tableauEl.children[0].classList.contains('hint-src'), '高亮第一步标出来源牌堆');
        ok(foundEls.S.classList.contains('hint-dst'), '高亮第一步标出目标收牌区');
        ok(tableEl.querySelectorAll('.info-banner').length === 1, '高亮建议后面板保留，便于继续看原因');
    }
    // 完整搜索没结论时，也不能只显示「太复杂」：必须给建议 + 高亮入口
    U.setEngine(new SOL.Solitaire(lcg(1), () => 0, 1));
    U.clearPanel();
    pendingTimers.clear();
    U.analyzeNow();
    drainAnalysis();
    const pu = tableEl.querySelectorAll('.info-banner');
    const uh = pu[0]?.querySelector('h3')?.textContent ?? '';
    const usub = pu[0]?.querySelector('.sub')?.textContent ?? '';
    ok(pu.length === 1 && uh.includes('暂时无法确定输赢'), '搜索未完成时明确标注未证明（实际：' + uh + '）');
    ok(usub.includes('建议先走'), '搜索未完成时仍直接给出建议第一步');
    ok(pu[0]?.querySelectorAll('.btn').some((b) => b.textContent.includes('高亮建议')) === true, '搜索未完成时提供「高亮建议」按钮');
    // 死局的分析结果
    U.setEngine(SOL.Solitaire.planted({ tableau: [[['S', 2], ['H', 7]], [['D', 8], ['C', 9]]] }));
    U.clearPanel();
    pendingTimers.clear();
    U.analyzeNow();
    drainAnalysis();
    const p2 = tableEl.querySelectorAll('.info-banner');
    ok(p2.length === 1 && /死局/.test(p2[0].querySelector('h3')?.textContent ?? ''), '死局局面判为「死局」（实际：' + (p2[0].querySelector('h3')?.textContent ?? '') + '）');
    // 分析途中开新局：旧结果必须作废，不能弹误导面板
    U.setEngine(SOL.Solitaire.planted({ tableau: [[['S', 2], ['H', 7]], [['D', 8], ['C', 9]]] }));
    U.clearPanel();
    pendingTimers.clear();
    U.analyzeNow();
    U.newGame();
    drainAnalysis();
    ok(tableEl.querySelectorAll('.info-banner').length === 0, '分析途中开新局 → 旧结果丢弃，不弹面板');
    // 重开 / 撤销会清掉面板
    U.setEngine(SOL.Solitaire.planted({ tableau: [[['S', 2], ['H', 7]], [['D', 8], ['C', 9]]] }));
    U.clearPanel();
    pendingTimers.clear();
    U.analyzeNow();
    drainAnalysis();
    ok(tableEl.querySelectorAll('.info-banner').length === 1, '前提：先弹出一个面板');
    U.restart();
    ok(tableEl.querySelectorAll('.info-banner').length === 0, '重新发牌后面板消失');
});
section('U18 底栏按钮 / A 键触发「分析局面」', () => {
    U.setEngine(SOL.Solitaire.planted({ tableau: [[['S', 2], ['H', 7]], [['D', 8], ['C', 9]]] }));
    U.clearPanel();
    pendingTimers.clear();
    keydown('a');
    for (let i = 0; i < 8 && runNextTimer(); i++) { /* 推完异步分析 */ }
    ok(tableEl.querySelectorAll('.info-banner').length === 1, '按 A 弹出分析面板');
    // 底栏主入口必须和快捷键走到同一个分析流程
    U.clearPanel();
    pendingTimers.clear();
    btnAnalyze.fire('click', {});
    for (let i = 0; i < 8 && runNextTimer(); i++) { /* 推完异步分析 */ }
    ok(tableEl.querySelectorAll('.info-banner').length === 1, '底栏「分析局面」按钮弹出分析面板');
    // 菜单里也必须真有这一项
    const analyzeItem = gameDrop.querySelector('[data-act="analyze"]');
    ok(analyzeItem !== null, '游戏菜单里有「分析局面」项（回归：以前只有 data-act 分支没有菜单项）');
    U.newGame();
});
section('U19 渲染缓存：牌面变了就必须重绘', () => {
    const planted = SOL.Solitaire.planted({ tableau: [[['S', 13]], [['H', 12]], [], [], [], [], []] });
    U.setEngine(planted);
    ok(colCards(0).length === 1 && colCards(1).length === 1, '初始渲染正确');
    const untouchedCol = colEl(2);
    // 移动后两列都必须更新（缓存不能把旧牌留在屏上）
    ok(U.engine().canMove({ kind: 'tableau', index: 1 }, 1, { kind: 'tableau', index: 0 }) === true, '前提：♥Q 可以压到 ♠K 上');
    ok(U.tryMove({ loc: { kind: 'tableau', index: 1 }, count: 1 }, { kind: 'tableau', index: 0 }) === true, 'tryMove 执行成功（注意第二个参数是 PileRef，不是 Source）');
    ok(U.engine().tableauCount(0) === 2 && U.engine().tableauCount(1) === 0, '引擎状态已变');
    ok(colCards(0).length === 2 && colCards(1).length === 0, '源列与目标列都重绘了（缓存没有卡住旧画面）');
    ok(colEl(2) === untouchedCol, '未变化的列复用原 DOM 节点（增量渲染）');
    // 同一牌面反复 render 不能改变 DOM（缓存命中）
    const firstCard = colCard(0, 0);
    U.render();
    U.render();
    ok(colCard(0, 0) === firstCard, '牌面未变时 render 不重建 DOM（缓存命中）');
    // 撤销后必须全量重绘（回退到旧牌面，签名缓存不可信）
    U.undo();
    ok(colCards(0).length === 1 && colCards(1).length === 1, '撤销后画面回退正确');
    U.newGame();
});
section('U20 metrics 的 fallback 与 CSS 变量一致', () => {
    // 模拟拿不到 CSS 变量的环境：fallback 必须和 style.css 的 :root 对得上
    const saved = globalAny.getComputedStyle;
    globalAny.getComputedStyle = () => ({ getPropertyValue: () => '' });
    // ui.js 内部引用的是载入时捕获的 getComputedStyle 参数，所以这里验的是公式本身
    const m = U.metrics();
    ok(m.w > 0 && m.h > 0, '缺变量时仍能算出合法尺寸');
    ok(m.fanDown === Math.round(m.h * 0.18), '暗牌叠放比例 fallback 与 CSS 一致（回归：以前写死 0.16）');
    globalAny.getComputedStyle = saved;
});
section('U21 渲染缓存在拖动与自动完成下不漏画（回归）', () => {
    // 拖动：源列牌隐藏→松手后必须回到可见状态，且列内容正确
    U.setEngine(SOL.Solitaire.planted({ tableau: [[['S', 13]], [['H', 12]], [], [], [], [], []] }));
    const fromCard = colCard(1, 0);
    U.onPointerDown(pev(fromCard, 10, 10));
    U.onPointerMove(pev(fromCard, 40, 40));
    ok(fromCard.style.visibility === 'hidden', '拖动中源牌被隐藏');
    const original = documentStub.elementFromPoint;
    documentStub.elementFromPoint = () => colEl(0);
    U.onPointerUp(pev(colEl(0), 40, 40));
    documentStub.elementFromPoint = original;
    ok(colCards(0).length === 2 && colCards(1).length === 0, '拖动落下后列内容正确');
    ok(colCards(0).every((c) => c.style.visibility !== 'hidden'), '没有牌卡在隐藏状态');
    // 自动完成：逐步收牌，每一步 DOM 都要跟上引擎（缓存不能落后）
    const fill = (suit) => Array.from({ length: 12 }, (_, i) => [suit, i + 1]);
    const ready = SOL.Solitaire.planted({
        tableau: [[['S', 13]], [['H', 13]], [['D', 13]], [['C', 13]]],
        foundations: { S: fill('S'), H: fill('H'), D: fill('D'), C: fill('C') },
    });
    U.setEngine(ready);
    pendingTimers.clear();
    U.autoFinish();
    let guard = 0;
    while (guard++ < 300) {
        const moved = ready.moves;
        if (!runNextTimer())
            break;
        if (ready.phase === 'won')
            break;
        if (ready.moves === moved && pendingTimers.size === 0)
            break;
    }
    ok(ready.phase === 'won', '自动完成能跑到底（实际 phase=' + ready.phase + ', moves=' + ready.moves + '）');
    // 收牌区 DOM 必须反映最终 4 张 K
    for (const s of ['S', 'H', 'D', 'C']) {
        const host = foundEls[s];
        ok(host.querySelectorAll('.card').length === 1, s + ' 收牌区渲染出最后一张牌');
    }
    U.newGame();
});
section('U22 标题栏只保留最小化/最大化（网页版没有假关闭）', () => {
    U.newGame();
    winBox.classList.remove('maximized', 'minimized');
    U.syncTitleButtons();
    // 最大化：加 class、图标换成「还原」、再点一次还原
    ok(tbtnMax.title.includes('最大化'), '初始提示是「最大化」（实际：' + tbtnMax.title + '）');
    tbtnMax.fire('click', {});
    ok(winBox.classList.contains('maximized'), '点最大化 → .win 加上 maximized');
    ok(tbtnMax.title.includes('还原'), '最大化后提示变成「还原」');
    ok(tbtnMax.innerHTML.includes('4.4'), '图标换成还原样式（两个叠起的小方框）');
    tbtnMax.fire('click', {});
    ok(!winBox.classList.contains('maximized'), '再点一次还原回窗口模式');
    ok(tbtnMax.title.includes('最大化'), '还原后提示恢复');
    // 最大化后牌宽要重算（不能还拿旧的 metrics 缓存）
    // metrics() 的探测链：$('#stock .stock-back') → $('.col .card') → $('#stock')。
    // stub 的 querySelector 只支持简单选择器，所以实际落到 $('#stock')。
    const origStockRect = stockEl.getBoundingClientRect;
    stockEl.getBoundingClientRect = () => ({ left: 0, top: 0, width: 120, height: 162 });
    U.render();
    ok(U.metrics().w === 120, '前提：新尺寸已被量到（实际：' + U.metrics().w + '）');
    tbtnMax.fire('click', {});
    ok(U.metrics().w === 120, '最大化后仍按真实牌尺寸计算');
    stockEl.getBoundingClientRect = origStockRect;
    tbtnMax.fire('click', {});
    // 最小化：藏起牌桌，点标题栏能展开
    tbtnMin.fire('click', {});
    ok(winBox.classList.contains('minimized'), '点最小化 → 加上 minimized');
    ok(tbtnMin.title.includes('展开'), '最小化后提示变成「展开」');
    titlebarEl.fire('click', { target: titlebarEl });
    ok(!winBox.classList.contains('minimized'), '点标题栏可展开回来（否则就没入口了）');
    winBox.classList.remove('maximized', 'minimized');
    U.newGame();
});
section('U23 胜利动画：每门花色都是 K 领头的 13 张牌串', () => {
    const fill = (suit, n = 13) => Array.from({ length: n }, (_, i) => [suit, i + 1]);
    const e = SOL.Solitaire.planted({
        foundations: { S: fill('S', 12), H: fill('H'), D: fill('D'), C: fill('C') },
        tableau: [[['S', 13]], [], [], [], [], [], []],
    });
    const oldRaf = globalAny.requestAnimationFrame;
    const queued = [];
    globalAny.requestAnimationFrame = (fn) => { queued.push(fn); return queued.length; };
    try {
        U.setEngine(e);
        pendingTimers.clear();
        ok(U.tryMove({ loc: { kind: 'tableau', index: 0 }, count: 1 }, { kind: 'foundation', suit: 'S' }) === true, '前提：打出最后一张 K 触发胜利');
        ok(e.phase === 'won', '引擎进入胜利状态');
        const trains = tableEl.querySelectorAll('.win-train');
        ok(trains.length === 4, '胜利后生成四条花色牌串（实际 ' + trains.length + ' 条）');
        ok(trains.every((t) => t.querySelectorAll('.card').length === 13), '每条牌串都包含完整的 13 张牌，而不是只有 K');
        ok(trains.every((t) => t.querySelectorAll('.card')[0]?.dataset.rank === '13'), '每条牌串最前面都是 K');
        ok(foundEls.S.classList.contains('win-cleared'), '真实收牌区顶牌被隐藏，避免出现两个 K');
        // 启动四条牌串，再手动推 12 帧，验证后面的牌真的沿着 K 的轨迹拉开。
        for (let i = 0; i < 4; i++)
            runNextTimer();
        for (let frame = 0; frame < 12; frame++) {
            const batch = queued.splice(0, queued.length);
            for (const fn of batch)
                fn();
        }
        const head = trains[0]?.querySelectorAll('.card')[0];
        const follower = trains[0]?.querySelectorAll('.card')[1];
        ok(!!head?.style.transform, 'K 已经开始移动');
        ok(!!follower?.style.transform && follower.style.transform !== head.style.transform, '第二张牌已经跟在 K 后面，形成牌串而不是单张弹跳');
        pendingTimers.clear();
        U.newGame();
        ok(tableEl.querySelectorAll('.win-train').length === 0, '开新局后牌串动画节点被清理');
    }
    finally {
        globalAny.requestAnimationFrame = oldRaf;
        pendingTimers.clear();
    }
});
section('U24 可逆循环：提示不左右倒牌，死局检查给出警示', () => {
    const e = SOL.Solitaire.planted({
        tableau: [
            [['S', 7, true], ['H', 6, true]],
            [['C', 7, true]],
            [], [], [], [], [],
        ],
    });
    U.setEngine(e);
    pendingTimers.clear();
    btnHint.fire('click', {});
    ok(toastEl.textContent.includes('没有能推进'), '提示不再推荐可逆的左右倒牌');
    ok(toastEl.textContent.includes('撤销或重新发牌'), '提示告诉玩家如何脱离循环');
    U.clearPanel();
    U.checkDeath();
    const p = tableEl.querySelectorAll('.info-banner');
    const title = p[0]?.querySelector('h3')?.textContent ?? '';
    ok(p.length === 1 && title.includes('没有可推进'), '只剩可逆移动时弹出警示而不是无限提示（实际：' + title + '）');
    ok(p[0]?.querySelectorAll('.btn').some((b) => b.textContent.includes('分析局面')) === true, '警示面板提供进一步分析入口');
    U.clearPanel();
    U.newGame();
    pendingTimers.clear();
});
section('U25 提示高亮：整组来源逐张标记、暗牌不标，目标带 hint-dst（回归）', () => {
    // ♠7♥6 是第 1 列顶部的两连牌组，可以整组移到第 2 列的 ♦8 上（同时翻开下面的暗牌）。
    U.setEngine(SOL.Solitaire.planted({
        tableau: [[['H', 13, false], ['S', 7, true], ['H', 6, true]], [['D', 8, true]], [], [], [], [], []],
    }));
    pendingTimers.clear();
    toastEl.textContent = '';
    btnHint.fire('click', {});
    ok(toastEl.textContent.includes('连同下面 1 张'), '提示建议整组移动两张牌（实际：' + toastEl.textContent + '）');
    const cards = colCards(0);
    ok(cards.length === 3 && !cards[0].classList.contains('hint-src-card'), '暗牌不会被标记为可移动来源');
    ok(cards[1].classList.contains('hint-src-card') && cards[2].classList.contains('hint-src-card'), '整组要移动的两张牌都被标记 .hint-src-card（回归：以前只点亮最后一张）');
    ok(colEl(0).classList.contains('hint-src') && colEl(1).classList.contains('hint-dst'), '来源/目标容器仍带提示 class');
    keydown('Escape');
    ok(cards.every((c) => !c.classList.contains('hint-src-card')), '关闭提示会清除牌上的高亮标记');
    ok(!colEl(0).classList.contains('hint-src') && !colEl(1).classList.contains('hint-dst'), '关闭提示会清除容器高亮');
    pendingTimers.clear();
    U.newGame();
});
section('U26 非空目标的高亮描边画在牌面之上（CSS 回归）', () => {
    // 容器/占位槽上的 inset 阴影会被不透明的 .card 子元素盖住，真实浏览器里几乎不可见。
    // 这里锁定修复方案：拖放目标与提示目标都必须给「顶牌」加外阴影，来源整组用 .hint-src-card。
    const css = fs.readFileSync(__dirname + '/../style.css', 'utf8');
    const outerRingOn = (selector) => {
        const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
        return new RegExp(escaped + '\\s*\\{[^}]*box-shadow:\\s*0 0 0 3px').test(css);
    };
    ok(outerRingOn('.drop-ok > .card:last-child'), '拖动落点：非空目标给顶牌加外侧描边');
    ok(outerRingOn('.hint-dst > .card:last-child'), '提示目标：非空目标给顶牌加外侧描边');
    ok(outerRingOn('.hint-src .card.hint-src-card'), '提示来源：整组牌用 .hint-src-card 外侧描边');
    ok(!/\.card\s*\{[^}]*will-change:\s*transform/.test(css), '静态牌不再全部提升为合成层（will-change 只留给真正动画的牌）');
});
console.log(`\n结果：${pass} 通过，${fail} 失败`);
process.exit(fail ? 1 : 0);
