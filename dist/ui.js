"use strict";
/* 纸牌接龙 · 界面（源码 src/ui.ts → 编译产物 dist/ui.js）
   浏览器由 index.html 依次加载 dist/engine.js（挂载全局 Solitaire）与本文件；
   uitest.ts 用最小 DOM stub 真正执行同一份 dist/ui.js 做接线测试。

   交互模型：
   - 指针按下在可拖牌上 → 进入「待定」；移动超过阈值才真正开始拖动（避免点按误拖）
   - 拖动中实时高亮合法落点；松手落在合法目标即执行移动
   - 没有拖动时是点按：点牌选中、点目标放下；双击顶牌送收牌区；点牌库翻牌
   - 触屏走同一套 pointer 事件（pointerdown/move/up） */
/* ---- 运行时入口（dist/engine.js 挂载的全局） ---- */
const ENGINE = Solitaire.Solitaire;
/** 求解器（dist/solver.js 挂载的全局）：死局判定与原因诊断 */
const Solver = SolitaireSolver;
const SUITS = Solitaire.SUITS;
const isRed = Solitaire.isRed;
const rankLabel = Solitaire.rankLabel;
const suitLabel = Solitaire.suitLabel;
const sameLocation = Solitaire.sameLocation;
const $ = (s) => document.querySelector(s);
const $$ = (s, root) => (root ?? document).querySelectorAll(s);
/** 资源版本：由 scripts/stamp-assets.js 按文件内容哈希写入 index.html 的 meta。
    用于给 Worker 及其 importScripts 的 URL 带上版本号，避免旧缓存与新脚本混用。 */
const assetVersion = (() => {
    try {
        return $('meta[name="asset-version"]')?.getAttribute?.('content') ?? '';
    }
    catch {
        return '';
    }
})();
/* ---- 花色图形：纯内联 SVG，currentColor 上色，零字体/图片 ----
   四种花色轮廓刻意拉开差异（尖顶黑桃 vs 三叶梅花、尖角方块 vs 圆弧红桃）
   并配四种可区分的墨色/红色，让「红黑交替」规则一眼可判。 */
const SUIT_PATH = {
    S: '<path d="M16 2C16 2 3 13.4 3 20.2c0 3.7 2.8 6.4 6.4 6.4 1.9 0 3.5-.8 4.5-2-.2 2.5-.8 4.3-1.7 5.8h7.6c-.9-1.5-1.5-3.3-1.7-5.8 1 1.2 2.6 2 4.5 2 3.6 0 6.4-2.7 6.4-6.4C29 13.4 16 2 16 2z"/>',
    H: '<path d="M16 30.4C16 30.4 2 21.2 2 11.2 2 6 6.1 1.6 11.2 1.6c2.7 0 4.3 1.4 4.8 2.7.5-1.3 2.1-2.7 4.8-2.7C25.9 1.6 30 6 30 11.2c0 10-14 19.2-14 19.2z"/>',
    D: '<path d="M16 .8c2.9 7.4 7 11.8 13.3 15.2C23 19.4 18.9 23.8 16 31.2 13.1 23.8 9 19.4 2.7 16 9 12.6 13.1 8.2 16 .8z"/>',
    C: '<circle cx="16" cy="10" r="6.4"/><circle cx="8.3" cy="20" r="6.4"/><circle cx="23.7" cy="20" r="6.4"/>'
        + '<path d="M14.2 31.2h3.6l-.6-9.2c.8 1.2 2.1 2 3.5 2.4-.9 2.5-1.7 4.4-2.4 5.8h-5.2c-.7-1.4-1.5-3.3-2.4-5.8 1.4-.4 2.7-1.2 3.5-2.4z"/>',
};
/** 花色 SVG。size 控制视觉大小，shape 用不同 class 让四种花色形态更易区分 */
function suitSvg(suit, cls = '') {
    return '<svg class="ps ' + cls + '" viewBox="0 0 32 32" aria-hidden="true">' + SUIT_PATH[suit] + '</svg>';
}
/* ---- 七段 LED（与扫雷同款；显示步数与用时） ---- */
const SEG_ON = '#f00', SEG_OFF = '#3d0000';
const SEG_POS = {
    a: 'left:23.0769%;top:0;width:53.8462%;height:8.6957%', d: 'left:23.0769%;top:91.3043%;width:53.8462%;height:8.6957%',
    g: 'left:23.0769%;top:45.6522%;width:53.8462%;height:8.6957%',
    f: 'left:0;top:8.6957%;width:15.3846%;height:36.9565%', b: 'left:84.6154%;top:8.6957%;width:15.3846%;height:36.9565%',
    e: 'left:0;top:54.3478%;width:15.3846%;height:36.9565%', c: 'left:84.6154%;top:54.3478%;width:15.3846%;height:36.9565%',
};
const SEG_MAP = {
    '0': 'abcdef', '1': 'bc', '2': 'abged', '3': 'abgcd', '4': 'fgbc', '5': 'afgcd',
    '6': 'afgedc', '7': 'abc', '8': 'abcdefg', '9': 'abfgcd', '-': 'g', ' ': '',
};
function makeLed(el) {
    const digits = [], segs = [];
    for (let d = 0; d < 3; d++) {
        const dig = document.createElement('div');
        dig.className = 'led-digit';
        const row = [];
        for (const s of 'abcdefg') {
            const seg = document.createElement('div');
            seg.className = 'seg';
            seg.style.cssText = SEG_POS[s];
            dig.appendChild(seg);
            row.push(seg);
        }
        el.appendChild(dig);
        digits.push(dig);
        segs.push(row);
    }
    const set = (v) => {
        const clean = Math.max(-99, Math.min(999, Math.floor(Number(v) || 0)));
        const neg = clean < 0;
        const text = (neg ? '-' : '') + String(Math.abs(clean)).padStart(neg ? 2 : 3, '0');
        const shown = text.slice(-3);
        for (let d = 0; d < 3; d++) {
            const ch = shown[d] ?? ' ';
            const on = SEG_MAP[ch] ?? '';
            const row = segs[d];
            for (let i = 0; i < row.length; i++) {
                row[i].style.backgroundColor = on.includes('abcdefg'[i]) ? SEG_ON : SEG_OFF;
            }
        }
    };
    return { el, segs, set };
}
/* ---- 牌元素 ---- */
/** 中央花色排布：双列固定在 40% / 60%，为两侧角标（尤其 10）留出空间。 */
const PIP_LAYOUT = {
    2: [[50, 22], [50, 78]],
    3: [[50, 20], [50, 50], [50, 80]],
    4: [[40, 22], [60, 22], [40, 78], [60, 78]],
    5: [[40, 22], [60, 22], [50, 50], [40, 78], [60, 78]],
    6: [[40, 20], [60, 20], [40, 50], [60, 50], [40, 80], [60, 80]],
    7: [[40, 20], [60, 20], [50, 35], [40, 50], [60, 50], [40, 80], [60, 80]],
    8: [[40, 20], [60, 20], [50, 35], [40, 50], [60, 50], [50, 65], [40, 80], [60, 80]],
    9: [[40, 18], [60, 18], [40, 36], [60, 36], [50, 50], [40, 64], [60, 64], [40, 82], [60, 82]],
    10: [[40, 16], [60, 16], [50, 28], [40, 40], [60, 40], [40, 60], [60, 60], [50, 72], [40, 84], [60, 84]],
};
function cardInner(card) {
    const r = rankLabel(card.rank);
    const sm = suitSvg(card.suit);
    const cornerHtml = '<span class="r">' + r + '</span><span class="s">' + sm + '</span>';
    const corners = '<div class="corner tl">' + cornerHtml + '</div><div class="corner br">' + cornerHtml + '</div>';
    if (card.rank === 1)
        return corners + '<div class="pip ace">' + suitSvg(card.suit) + '</div>';
    if (card.rank >= 11) {
        // J / Q / K：中央画框 + 大字母 + 花色徽记（零人物图、零资源）
        return corners + '<div class="court"><span class="letter">' + r + '</span><span class="s">' + sm + '</span></div>';
    }
    const layout = PIP_LAYOUT[card.rank];
    if (!layout)
        return corners;
    let pips = '';
    for (const [x, y] of layout) {
        pips += '<div class="pip' + (y > 50 ? ' flip' : '') + '" style="left:' + x + '%;top:' + y + '%">' + suitSvg(card.suit) + '</div>';
    }
    return corners + pips;
}
function cardEl(card, extraClass = '') {
    const el = document.createElement('div');
    const suitCls = 's-' + card.suit;
    el.className = 'card ' + (card.faceUp ? 'face-up ' + (isRed(card) ? 'red ' : 'black ') + suitCls : 'back') + (extraClass ? ' ' + extraClass : '');
    el.innerHTML = card.faceUp ? cardInner(card) : '<div class="back-inner"></div>';
    return el;
}
/* ---- 应用状态 ---- */
let engine;
let ledScore, ledTime;
let selected = null;
let drag = null;
let lastClick = null;
/** 「可以自动完成了」的提示每局只弹一次 */
let autoPromptShown = false;
/** 自动完成定时器及所属牌局；撤销/新局时必须使旧回调失效。 */
let autoFinishTimer = null;
let gameGeneration = 0;
/** 连续点击「分析局面」时，旧分析结果必须作废。 */
let analysisSeq = 0;
/** 分析用 Web Worker；浏览器不支持或 file:// 禁止时回退同步搜索。 */
let analysisWorker = null;
let hintTimer = null;
/** 分析过的局面；后续有限前瞻建议会避开这些状态。
    「提示」按钮另用下面的 hintVisibleVisited（玩家视角）防止来回倒牌循环。 */
let hintVisited = new Set();
let lastHintKey = null;
/** 玩家视角提示走过的可见局面（不含暗牌身份，避免提示偷看暗牌）。 */
let hintVisibleVisited = new Set();
let winTimer = null;
let clockTimer = null;
let toastTimer = null;
let passCount = 1;
let menuOpen = null;
const tableEl = () => $('#table');
const dragLayer = () => $('#dragLayer');
const tableauEl = () => $('#tableau');
/* ---- 尺寸：牌宽现在是 CSS clamp() 响应式的，**必须测量真实牌元素**。
       注意：getPropertyValue('--card-w') 对自定义属性返回的是未解析的原始字符串
       （形如 "clamp(36px, calc((var(--viewport-w) - 96px) / 7), 132px)"），parseFloat 只会拿到
       下限 36，完全错。所以这里优先用 getBoundingClientRect 量真牌。
       量不到时（非浏览器环境、牌库未渲染）才退回读变量的纯 px 值。
       fallback 值与 style.css 的 :root 保持一致。 */
/** 用 clientWidth（不含经典滚动条）覆盖 CSS 的 100vw 兜底，避免窄窗口右侧被裁。 */
function syncViewportWidth() {
    const root = document.documentElement;
    const width = root?.clientWidth;
    if (typeof width === 'number' && width > 0)
        root?.style?.setProperty?.('--viewport-w', width + 'px');
}
function metrics() {
    const cs = typeof getComputedStyle === 'function' ? getComputedStyle(document.documentElement) : null;
    const read = (name, fallback) => {
        const v = parseFloat(String(cs?.getPropertyValue?.(name) ?? ''));
        return Number.isFinite(v) ? v : fallback;
    };
    // 优先量真实牌：牌库的牌背 → 牌阵里的任意一张 → 空槽
    const probe = $('#stock .stock-back') ?? $('.col .card') ?? $('#stock');
    const rect = probe?.getBoundingClientRect?.();
    const measuredW = rect?.width;
    const measuredH = rect?.height;
    const w = Number.isFinite(measuredW) && measuredW > 0 ? measuredW : read('--card-w', 96);
    const h = Number.isFinite(measuredH) && measuredH > 0
        ? measuredH
        : Math.round(w * read('--card-ratio', 1.35));
    const fan = Math.round(h * read('--fan-ratio', 0.24));
    const fanDown = Math.round(h * read('--fan-down-ratio', 0.18));
    // gap 也可能被 clamp 过，量不到时用牌宽推算（CSS 里 gap = card-w * 0.1，上限 13）
    const gap = read('--gap', Math.min(13, Math.round(w * 0.1)));
    return { w, h, fan, fanDown, gap };
}
/* ---- 渲染 ----
   全量重建几百个 DOM 节点代价不小（拖动、自动完成每秒会调十几次 render）。
   这里给每个牌堆算一个「签名」，签名没变就跳过重绘——牌没动的列不再重建。 */
/* metrics 缓存：只在**同一次渲染内**复用。
   牌宽是 CSS clamp() 响应式的，窗口缩放/最大化都会变，所以不能跨渲染持久缓存；
   但 renderTableau 里要多次用同一组尺寸，那次渲染内复用是安全的。
   任何布局变化都必须调 invalidateMetrics()。 */
let metricCache = null;
/** 读取当前尺寸（带缓存；布局变化后必须调 invalidateMetrics()） */
function metricsCached() {
    if (!metricCache)
        metricCache = metrics();
    return metricCache;
}
function invalidateMetrics() { metricCache = null; }
/** 牌堆签名：内容或朝向一变就重绘 */
function pileSig(cards, extra = '') {
    let s = extra;
    for (const c of cards)
        s += '|' + c.suit + c.rank + (c.faceUp ? 'u' : 'd');
    return s;
}
const lastSig = {};
/** 签名变了才重建该牌堆的 DOM */
function renderIfChanged(key, sig, draw) {
    if (lastSig[key] === sig)
        return;
    lastSig[key] = sig;
    draw();
}
function invalidateRenderCache() {
    for (const k of Object.keys(lastSig))
        delete lastSig[k];
}
function render() {
    // 每次渲染都重算尺寸：牌宽由 CSS clamp() 随视口变化，
    // 上一帧的缓存对当前布局不保证有效（窗口缩放、最大化、字体加载都会改变它）。
    invalidateMetrics();
    renderStock();
    renderWaste();
    renderFoundations();
    renderTableau();
    renderStatus();
    syncMenuChecks();
    syncButtons();
    if (selected)
        markSelected();
}
function renderStock() {
    const sig = engine.stockCount + ':' + engine.wasteCount;
    renderIfChanged('stock', sig, () => {
        const el = $('#stock');
        el.innerHTML = '';
        const empty = engine.stockCount === 0;
        el.classList.toggle('empty', empty);
        el.classList.toggle('recycle', empty && engine.wasteCount > 0);
        el.title = empty ? (engine.wasteCount ? '回收废牌堆（点击重翻）' : '牌库已空') : '牌库（点击翻牌）';
        if (engine.stockCount) {
            const back = document.createElement('div');
            back.className = 'stock-back';
            el.appendChild(back);
            const n = document.createElement('span');
            n.className = 'stock-count';
            n.textContent = String(engine.stockCount);
            el.appendChild(n);
        }
        else if (engine.wasteCount) {
            const n = document.createElement('span');
            n.className = 'stock-count';
            n.textContent = String(engine.wasteCount);
            el.appendChild(n);
        }
    });
}
function renderWaste() {
    const cards = engine.cardsAt({ kind: 'waste' });
    const sig = pileSig(cards, engine.passCount + ':' + cards.length);
    renderIfChanged('waste', sig, () => {
        const el = $('#waste');
        el.innerHTML = '';
        const start = Math.max(0, cards.length - 3);
        for (let i = start; i < cards.length; i++) {
            const c = cards[i];
            const offset = cards.length - 1 - i; // 0 = 最上面
            // 三张扇形：最上面那张必须给 w1（最右 26%），否则它会和最下面的牌挤在一起（修过的 bug）
            const cls = engine.passCount === 3 && cards.length > 1 ? 'w' + (offset + 1) : '';
            const ce = cardEl(c, cls);
            ce.dataset.pile = 'waste';
            ce.dataset.index = String(i);
            ce.style.zIndex = String(i - start + 1);
            if (i === cards.length - 1)
                ce.dataset.top = '1';
            el.appendChild(ce);
        }
    });
}
function renderFoundations() {
    for (const s of SUITS) {
        const cards = engine.cardsAt({ kind: 'foundation', suit: s });
        renderIfChanged('found' + s, pileSig(cards), () => {
            const el = $('#found' + s);
            el.innerHTML = '';
            el.classList.add('s-' + s); // 空位花色底纹靠 class 定位（CSS ::before 用 data-URI SVG）
            if (cards.length) {
                const ce = cardEl(cards[cards.length - 1]);
                ce.dataset.pile = 'foundation';
                ce.dataset.suit = s;
                ce.dataset.top = '1';
                el.appendChild(ce);
            }
        });
    }
}
function renderTableau() {
    const root = tableauEl();
    const { h, fan, fanDown } = metricsCached();
    // 七列各自算签名：只重建牌面真的变了的列（拖动/收牌时大多数列没动）
    const sigs = [];
    const piles = [];
    for (let i = 0; i < 7; i++) {
        const cards = engine.cardsAt({ kind: 'tableau', index: i });
        piles.push(cards);
        sigs.push(pileSig(cards, fan + ':' + fanDown + ':' + h));
    }
    const cols = Array.from(root.children);
    const full = cols.length !== 7 || cols.some((c) => !c.classList?.contains?.('col'));
    if (!full && sigs.every((s, i) => lastSig['tab' + i] === s))
        return;
    if (full)
        root.innerHTML = '';
    for (let i = 0; i < 7; i++) {
        const cards = piles[i];
        let col;
        if (full) {
            col = document.createElement('div');
            col.className = 'col';
            root.appendChild(col);
        }
        else {
            if (lastSig['tab' + i] === sigs[i])
                continue; // 这一列没变，保留原 DOM
            col = root.children[i];
            col.innerHTML = '';
        }
        lastSig['tab' + i] = sigs[i];
        col.className = 'col';
        col.dataset.col = String(i);
        const slot = document.createElement('div');
        slot.className = 'col-slot';
        col.appendChild(slot);
        let y = 0;
        for (let k = 0; k < cards.length; k++) {
            const c = cards[k];
            const ce = cardEl(c);
            ce.style.top = y + 'px';
            ce.dataset.pile = 'tableau';
            ce.dataset.col = String(i);
            ce.dataset.index = String(k);
            if (k === cards.length - 1)
                ce.dataset.top = '1';
            col.appendChild(ce);
            y += c.faceUp ? fan : fanDown;
        }
        // 列高随牌数增长：给父容器撑开滚动/布局高度
        // y 已包含每张牌（含最后一张）的偏移，最后一张只需再补自身高度。
        const lastStep = cards.length ? (cards[cards.length - 1].faceUp ? fan : fanDown) : 0;
        const columnHeight = cards.length ? y - lastStep + h : h;
        col.style.height = columnHeight + 'px';
        col.style.minHeight = columnHeight + 'px';
    }
}
function renderStatus() {
    ledScore.set(engine.moves);
    ledTime.set(engine.elapsed());
}
function syncButtons() {
    const hintBtn = $('#btnHint');
    const analyzeBtn = $('#btnAnalyze');
    const autoBtn = $('#btnAuto');
    // 撤销在胜利后仍可用：按钮行为与引擎、菜单、快捷键保持一致。
    if (hintBtn)
        hintBtn.disabled = engine.phase === 'won';
    if (analyzeBtn)
        analyzeBtn.disabled = engine.phase === 'won';
    if (autoBtn)
        autoBtn.disabled = !engine.canAutoFinish();
}
function syncMenuChecks() {
    const d1 = $('[data-act="draw1"]');
    const d3 = $('[data-act="draw3"]');
    const setChk = (el, on) => {
        const chk = el?.querySelector?.('.chk');
        if (chk)
            chk.textContent = on ? '●' : ' ';
    };
    setChk(d1, engine.passCount === 1);
    setChk(d3, engine.passCount === 3);
}
function markSelected() {
    clearSelectionMarks();
    if (!selected)
        return;
    const { loc, count } = selected;
    const cards = topCardsOf(loc, count);
    for (const ce of cards)
        ce.classList.add('selected');
}
function clearSelectionMarks() {
    for (const ce of $$('.card.selected'))
        ce.classList.remove('selected');
}
function topCardsOf(loc, count) {
    if (loc.kind === 'tableau') {
        const col = tableauEl().children[loc.index];
        if (!col)
            return [];
        const cards = Array.from(col.querySelectorAll('.card'));
        return cards.slice(Math.max(0, cards.length - count));
    }
    if (loc.kind === 'waste') {
        const cards = Array.from($('#waste').querySelectorAll('.card'));
        return cards.slice(Math.max(0, cards.length - count));
    }
    if (loc.kind === 'foundation') {
        const el = $('#found' + loc.suit);
        const card = el?.querySelector('.card');
        return card ? [card] : [];
    }
    return [];
}
/* ---- 选中与移动 ---- */
function selectSource(src) {
    selected = src;
    markSelected();
}
function clearTransient() {
    clearHint();
    hideToast();
    clearSelectionMarks();
    selected = null;
    $$('.drop-ok').forEach((n) => n.classList.remove('drop-ok'));
}
function tryMove(src, dst) {
    stopAutoFinish();
    const res = engine.move(src.loc, src.count, dst);
    if (!res.ok) {
        toast(res.reason, 1400);
        return false;
    }
    clearPanel();
    clearTransient();
    render();
    checkAutoFinishPrompt();
    if (engine.phase === 'won')
        winSequence();
    else
        checkDeath();
    return true;
}
/** 元素 → 所属牌堆。
    牌元素自身带 data-pile；空槽/整列元素靠 class 与 data-suit / data-col 识别。
    两者都要支持：点空白列、点收牌区空位都是常见操作。 */
function pileFromElement(el) {
    if (!el)
        return null;
    // 从最近的「牌」或「槽/列」节点取语义
    const host = el.closest?.('.card, .slot, .col') ?? el;
    const kind = host.dataset?.pile;
    if (kind === 'stock' || host.classList?.contains('stock'))
        return { kind: 'stock' };
    if (kind === 'waste' || host.classList?.contains('waste'))
        return { kind: 'waste' };
    if (kind === 'foundation' || host.classList?.contains('foundation')) {
        const suit = host.dataset?.suit;
        return suit ? { kind: 'foundation', suit: suit } : null;
    }
    if (kind === 'tableau' || host.classList?.contains('card') || host.classList?.contains('col')) {
        // 牌元素本身带 data-col；空槽/整列靠祖先 .col 的 data-col
        const colEl = host.dataset?.col !== undefined ? host : host.closest?.('.col');
        const idx = colEl?.dataset?.col;
        return idx === undefined ? null : { kind: 'tableau', index: Number(idx) };
    }
    return null;
}
/** 从事件目标回溯出「被按住的那张牌」以及可移动的牌组 */
function sourceAt(target) {
    const card = target?.closest?.('.card');
    if (card) {
        const pile = card.dataset.pile;
        if (pile === 'stock')
            return null;
        if (pile === 'waste') {
            if (card.dataset.top !== '1')
                return null;
            return { loc: { kind: 'waste' }, count: 1 };
        }
        if (pile === 'foundation') {
            return { loc: { kind: 'foundation', suit: card.dataset.suit }, count: 1 };
        }
        if (pile === 'tableau') {
            const col = Number(card.dataset.col);
            const idx = Number(card.dataset.index);
            const cards = engine.cardsAt({ kind: 'tableau', index: col });
            if (!cards[idx]?.faceUp)
                return null;
            const count = cards.length - idx;
            for (let k = idx; k < cards.length; k++)
                if (!cards[k].faceUp)
                    return null;
            return { loc: { kind: 'tableau', index: col }, count };
        }
    }
    // 点空白列：只有空列能作为「无牌可拖」的目标（由调用方处理）
    const col = target?.closest?.('.col');
    if (col)
        return null;
    return null;
}
/** 指针位置 → 目标牌堆（以元素命中为准，触摸也一样） */
function dropTargetAt(x, y) {
    const el = document.elementFromPoint ? document.elementFromPoint(x, y) : null;
    if (!el)
        return null;
    const pile = pileFromElement(el);
    if (!pile)
        return null;
    // 牌库永远不能作为落点；废牌堆也不收牌（统一行为：非法落点一律静默回弹，
    // 不要让「拖到废牌堆」弹错误 toast 而「拖到空白处」却无反应）
    if (pile.kind === 'stock' || pile.kind === 'waste')
        return null;
    return pile;
}
/* ---- 指针事件 ---- */
function onPointerDown(e) {
    if (e.button !== undefined && e.button !== 0)
        return;
    closeMenu();
    const target = e.target;
    const src = sourceAt(target);
    if (!src) {
        // 点牌库 → 翻牌
        const stock = target?.closest?.('.slot.stock');
        if (stock) {
            doDraw();
            return;
        }
        // 点空白列：若已有选中牌，尝试放下
        if (selected) {
            const pile = pileFromElement(target?.closest?.('.slot, .col'));
            if (pile)
                tryMove(selected, pile);
            else
                clearTransient();
            return;
        }
        clearTransient();
        return;
    }
    if (engine.phase === 'won')
        return;
    // 用户可能按在牌内部的角标/pip/SVG 上；偏移必须以整张牌为基准，
    // 否则拖动克隆层会从牌面左上角跳一下。
    const dragCard = target?.closest?.('.card') ?? target;
    const rect = dragCard.getBoundingClientRect?.() ?? { left: 0, top: 0 };
    drag = {
        source: src,
        el: null,
        startX: e.clientX ?? 0, startY: e.clientY ?? 0,
        offsetX: (e.clientX ?? 0) - rect.left,
        offsetY: (e.clientY ?? 0) - rect.top,
        moved: false,
    };
    // 拖拽期间持续收到指针事件（鼠标移出窗口也能正确收尾）
    try {
        tableEl().setPointerCapture?.(e.pointerId);
    }
    catch { /* 忽略不支持的环境 */ }
    // 阻止触屏滚动与文本选择
    if (e.cancelable)
        e.preventDefault?.();
}
function onPointerMove(e) {
    if (!drag)
        return;
    const x = e.clientX ?? 0, y = e.clientY ?? 0;
    const dx = x - drag.startX, dy = y - drag.startY;
    if (!drag.moved) {
        if (Math.abs(dx) < 6 && Math.abs(dy) < 6)
            return;
        drag.moved = true;
        beginDragVisual();
    }
    moveDragVisual(x, y);
    highlightDrop(dropTargetAt(x, y));
}
function onPointerUp(e) {
    if (!drag)
        return;
    const d = drag;
    drag = null;
    const x = e.clientX ?? d.startX, y = e.clientY ?? d.startY;
    if (!d.moved) {
        // 双击判定必须放在「再点同一张取消选中」之前，
        // 否则第一次点击已经选中，第二次只会取消选中，双击永远收不了牌。
        const now = Date.now();
        const dblHit = lastClick !== null && now - lastClick.at < 400 && sameLocation(lastClick.loc, d.source.loc);
        lastClick = { loc: d.source.loc, at: now };
        if (dblHit && d.source.count === 1 && autoCollect(d.source.loc))
            return;
        // 已有选中牌 → 点目标放下（点同一张则取消选中）
        if (selected && !sameLocation(selected.loc, d.source.loc) && d.source.loc.kind !== 'stock') {
            if (tryMove(selected, d.source.loc))
                return;
            // 落不下去时不能让选中态卡住：改选刚点的这张牌（与经典 Klondike 一致）
            selectSource(d.source);
            return;
        }
        if (selected && sameLocation(selected.loc, d.source.loc)) {
            selectSource(null);
            return;
        }
        selectSource(d.source);
        return;
    }
    // 拖动结束：落点合法就移动，否则回弹。
    // 落回原牌堆不是非法操作，应静默还原，不能弹「不能这样叠放」的 toast。
    const dst = dropTargetAt(x, y);
    clearDragVisual();
    clearDropHighlights();
    if (dst && sameLocation(d.source.loc, dst)) {
        render();
        return;
    }
    if (dst)
        tryMove(d.source, dst);
    else
        render();
}
function onPointerCancel() {
    if (!drag)
        return;
    drag = null;
    clearDragVisual();
    clearDropHighlights();
    render();
}
function beginDragVisual() {
    if (!drag)
        return;
    const { loc, count } = drag.source;
    const els = topCardsOf(loc, count);
    const layer = dragLayer();
    layer.innerHTML = '';
    layer.hidden = false;
    const stack = document.createElement('div');
    stack.className = 'drag-stack';
    const { fan } = metrics();
    els.forEach((ce, i) => {
        const clone = ce.cloneNode ? ce.cloneNode(true) : ce;
        clone.classList?.remove?.('selected');
        clone.style.top = (i * fan) + 'px';
        clone.style.left = '0';
        clone.style.position = 'absolute';
        clone.style.visibility = 'visible';
        stack.appendChild(clone);
        ce.style.visibility = 'hidden';
    });
    layer.appendChild(stack);
    drag.el = stack;
}
function moveDragVisual(x, y) {
    if (!drag?.el)
        return;
    const rect = tableEl().getBoundingClientRect?.() ?? { left: 0, top: 0 };
    drag.el.style.left = (x - rect.left - drag.offsetX) + 'px';
    drag.el.style.top = (y - rect.top - drag.offsetY) + 'px';
}
function clearDragVisual() {
    const layer = dragLayer();
    if (layer) {
        layer.innerHTML = '';
        layer.hidden = true;
    }
    // 只把被临时隐藏的原牌恢复，不重建 DOM（避免拖动结束时闪一下）
    for (const n of $$('.card'))
        if (n.style.visibility === 'hidden')
            n.style.visibility = '';
}
function highlightDrop(dst) {
    clearDropHighlights();
    if (!dst)
        return;
    if (!engine.canMove(drag.source.loc, drag.source.count, dst))
        return;
    const el = dst.kind === 'tableau' ? tableauEl().children[dst.index]
        : dst.kind === 'foundation' ? $('#found' + dst.suit)
            : dst.kind === 'waste' ? $('#waste') : null;
    if (el)
        el.classList.add('drop-ok');
    else if (dst.kind === 'tableau')
        tableauEl().children[dst.index]?.classList.add('drop-ok');
}
function clearDropHighlights() {
    for (const n of $$('.drop-ok'))
        n.classList.remove('drop-ok');
}
/* ---- 双击收牌 ---- */
function autoCollect(loc) {
    stopAutoFinish();
    const suit = engine.autoMove(loc);
    if (!suit)
        return false;
    clearPanel();
    clearTransient();
    render();
    checkAutoFinishPrompt();
    if (engine.phase === 'won')
        winSequence();
    else
        checkDeath();
    return true;
}
/* ---- 牌库 ---- */
function doDraw() {
    if (engine.phase === 'won')
        return;
    stopAutoFinish();
    const r = engine.draw();
    clearPanel();
    clearTransient();
    render();
    if (r.recycled)
        toast('废牌堆已回收，重新翻牌', 1200);
    else if (engine.stockCount === 0 && engine.wasteCount > 0)
        toast('牌库已空，点击牌库可回收废牌堆', 1600);
    // 翻牌/回收也可能把局面推进到「可自动完成」或「已经死局」。
    // 之前只在移牌后检查，导致翻完最后一张后玩家看不到任何结论。
    checkAutoFinishPrompt();
    checkDeath();
}
/* ---- 提示 ---- */
function clearHint() {
    if (hintTimer) {
        clearTimeout(hintTimer);
        hintTimer = null;
    }
    for (const n of $$('.hint-src, .hint-dst, .hint-src-card'))
        n.classList.remove('hint-src', 'hint-dst', 'hint-src-card');
}
/** 求解器的有限前瞻建议 → UI 可直接高亮的来源/目标。
    这一步只做坐标转换，不改变牌局。 */
function hintFromSuggestion(st, suggestion) {
    const mv = suggestion?.move;
    if (!mv)
        return null;
    const text = suggestion.text;
    const wasteTop = () => st.waste[st.waste.length - 1];
    const tabTop = (i) => st.tab[i][st.tab[i].length - 1];
    switch (mv.kind) {
        case 'draw':
            return { from: { kind: 'stock' }, count: 0, to: { kind: 'stock' }, text };
        case 'w2f':
            return {
                from: { kind: 'waste' }, count: 1,
                to: { kind: 'foundation', suit: SUITS[Math.floor(wasteTop() / 13)] }, text,
            };
        case 'w2t':
            return { from: { kind: 'waste' }, count: 1, to: { kind: 'tableau', index: mv.to }, text };
        case 't2f':
            return {
                from: { kind: 'tableau', index: mv.from }, count: 1,
                to: { kind: 'foundation', suit: SUITS[Math.floor(tabTop(mv.from) / 13)] }, text,
            };
        case 't2t':
            return {
                from: { kind: 'tableau', index: mv.from }, count: mv.count,
                to: { kind: 'tableau', index: mv.to }, text,
            };
        case 'f2t':
            return {
                from: { kind: 'foundation', suit: mv.suit }, count: 1,
                to: { kind: 'tableau', index: mv.to }, text,
            };
        default:
            return null;
    }
}
/** 统一呈现一条高亮提示：文字 toast + 来源/目标青色描边。
    来源若是整组移动的牌，组内每张都标 .hint-src-card；
    目标已有牌时由 CSS 把描边画到目标顶牌外侧（画在容器上的 inset 会被牌面盖住）。 */
function showHintObject(h) {
    clearHint();
    toast(h.text, 2600);
    const srcHost = h.from.kind === 'stock' ? $('#stock')
        : h.from.kind === 'tableau' ? tableauEl().children[h.from.index]
            : h.from.kind === 'foundation' ? $('#found' + h.from.suit)
                : h.from.kind === 'waste' ? $('#waste') : null;
    if (srcHost)
        srcHost.classList.add('hint-src');
    if (h.from.kind !== 'stock') {
        for (const ce of topCardsOf(h.from, Math.max(1, h.count)))
            ce.classList.add('hint-src-card');
    }
    const dstHost = h.to.kind === 'stock' ? $('#stock')
        : h.to.kind === 'tableau' ? tableauEl().children[h.to.index]
            : h.to.kind === 'foundation' ? $('#found' + h.to.suit)
                : h.to.kind === 'waste' ? $('#waste') : null;
    if (dstHost && !sameLocation(h.from, h.to))
        dstHost.classList.add('hint-dst');
    hintTimer = setTimeout(clearHint, 2800);
}
function resetHintHistory() {
    hintVisited = new Set();
    hintVisibleVisited = new Set();
    lastHintKey = null;
}
/** 分析只记录新状态，不阻断分析；循环检测用于它内部的建议生成。 */
function rememberHintState(st) {
    const key = Solver.stateKey(st);
    if (key !== lastHintKey && !hintVisited.has(key)) {
        hintVisited.add(key);
        lastHintKey = key;
    }
}
function showHint() {
    if (engine.phase === 'won')
        return;
    // 提示默认走「玩家视角」：只用当前可见信息选一步，不读取暗牌点数，也不做深层搜索。
    // 这样建议是玩家自己也能推导出来的，不会出现“求解器偷看牌库”的感觉。
    const st = Solver.fromEngine(engine);
    const visibleKey = Solver.visibleStateKey(st);
    const sug = Solver.recommendVisible(st, engine.passCount, { avoid: hintVisibleVisited });
    const h = sug ? hintFromSuggestion(st, sug) : null;
    if (!h) {
        toast('玩家视角下当前没有能推进局面的走法，可能只剩可逆移动；建议撤销或重新发牌', 2800);
        return;
    }
    hintVisibleVisited.add(visibleKey);
    // 把「为什么推荐」和视角也放进提示，避免只看到移动文案却不知道价值。
    h.text = '玩家视角：' + h.text + '（' + sug.reason + '）';
    showHintObject(h);
}
/* ---- 自动完成 ---- */
function checkAutoFinishPrompt() {
    if (autoPromptShown)
        return;
    if (engine.canAutoFinish() && engine.phase === 'playing') {
        autoPromptShown = true;
        toast('全部牌已翻开，可以点「自动完成」收尾', 2600);
    }
}
function stopAutoFinish() {
    if (autoFinishTimer !== null) {
        clearTimeout(autoFinishTimer);
        autoFinishTimer = null;
    }
    // 主动停掉仍在跑的分析 Worker，避免切局/撤销后还有旧结果回来。
    if (analysisWorker) {
        try {
            analysisWorker.terminate();
        }
        catch { /* 忽略环境差异 */ }
        analysisWorker = null;
    }
    // 即使当前正处于同步 step 中，也让尚未排队的旧回调失效。
    gameGeneration++;
}
function autoFinish() {
    if (engine.phase === 'won')
        return;
    if (!engine.canAutoFinish()) {
        toast('牌库清空、所有牌翻开后才能自动完成', 2000);
        return;
    }
    stopAutoFinish();
    clearPanel();
    clearTransient();
    const generation = gameGeneration;
    let guard = 0;
    const step = () => {
        autoFinishTimer = null;
        if (generation !== gameGeneration || engine.phase === 'won' || guard++ > 200) {
            if (generation !== gameGeneration)
                return;
            render();
            if (engine.phase === 'won')
                winSequence();
            return;
        }
        if (!engine.autoFinishStep()) {
            render();
            return;
        }
        render();
        autoFinishTimer = setTimeout(step, 90);
    };
    step();
}
/* ---- 新游戏 / 撤销 ---- */
function newGame(pass, rand, clock) {
    stopAutoFinish();
    clearPanel();
    resetHintHistory();
    if (pass !== undefined)
        passCount = pass;
    autoPromptShown = false;
    if (winTimer) {
        clearTimeout(winTimer);
        winTimer = null;
    }
    clearWinArtifacts();
    engine = new ENGINE(rand ?? Math.random, clock, passCount);
    invalidateRenderCache();
    clearTransient();
    render();
    startClock();
}
function restart() {
    stopAutoFinish();
    clearPanel();
    resetHintHistory();
    autoPromptShown = false;
    if (winTimer) {
        clearTimeout(winTimer);
        winTimer = null;
    }
    clearWinArtifacts();
    engine.restart(passCount);
    invalidateRenderCache();
    clearTransient();
    render();
    startClock();
}
function undo() {
    stopAutoFinish();
    clearPanel();
    if (!engine.undo()) {
        toast('没有可撤销的操作', 1200);
        return;
    }
    resetHintHistory();
    clearWinArtifacts();
    if (winTimer) {
        clearTimeout(winTimer);
        winTimer = null;
    }
    clearTransient();
    invalidateRenderCache(); // 撤销会回退到任意旧牌面，签名缓存不可信
    render();
    // 从胜利状态撤销后恢复时钟刷新。
    if (!clockTimer)
        startClock();
}
/* ---- 计时刷新 ---- */
function startClock() {
    if (clockTimer) {
        clearInterval(clockTimer);
        clockTimer = null;
    }
    clockTimer = setInterval(() => {
        ledTime.set(engine.elapsed());
        if (engine.phase === 'won' && clockTimer) {
            clearInterval(clockTimer);
            clockTimer = null;
        }
    }, 500);
}
/* ---- 胜利动画：经典纸牌弹跳 ---- */
function winSequence() {
    if (winTimer || engine.phase !== 'won')
        return;
    const generation = gameGeneration;
    const table = tableEl();
    const { w, h } = metrics();
    const layer = document.createElement('div');
    layer.className = 'bouncing';
    layer.style.inset = '0';
    layer.style.position = 'absolute';
    table.appendChild(layer);
    const tRect = table.getBoundingClientRect?.() ?? { left: 0, top: 0 };
    const W = table.clientWidth || (w * 7 + 64);
    const H = table.clientHeight || 440;
    const raf = typeof requestAnimationFrame === 'function'
        ? (fn) => requestAnimationFrame(fn)
        : (fn) => setTimeout(fn, 16);
    // 每门花色是一列火车：K 在最前面，Q/J/.../A 沿着 K 走过的轨迹排队跟随。
    for (const s of SUITS) {
        const host = $('#found' + s);
        const stack = engine.cardsAt({ kind: 'foundation', suit: s });
        if (!stack.length)
            continue;
        const visible = host?.querySelector('.card');
        const rect = visible?.getBoundingClientRect?.() ?? host?.getBoundingClientRect?.() ?? { left: 0, top: 0, width: w, height: h };
        const x0 = rect.left - tRect.left, y0 = rect.top - tRect.top;
        // 收牌区本身也是 13 张叠在一起，但 DOM 只显示最上面的 K。
        // 这里按 K → A 建出整串牌，隐藏真实顶牌，避免出现两个 K。
        const ordered = stack.slice().reverse();
        const train = document.createElement('div');
        train.className = 'win-train';
        train.dataset.suit = s;
        const cardEls = [];
        for (let i = 0; i < ordered.length; i++) {
            const c = cardEl(ordered[i]);
            c.classList.add('win-train-card');
            c.dataset.suit = s;
            c.dataset.rank = String(ordered[i].rank);
            c.style.position = 'absolute';
            c.style.left = x0 + 'px';
            c.style.top = y0 + 'px';
            c.style.margin = '0';
            // K 在最上层，后面的牌依次被前一张压住，形成连贯牌串。
            c.style.zIndex = String(30 - i);
            train.appendChild(c);
            cardEls.push(c);
        }
        layer.appendChild(train);
        host?.classList.add('win-cleared');
        const dir = s === 'S' || s === 'H' ? -1 : 1;
        let vx = dir * Math.max(3.2, w * 0.035);
        let vy = -(Math.max(5.2, h * 0.04) + Math.random() * 1.2);
        let x = x0, y = y0;
        let alive = true;
        let frames = 0;
        const spacing = Math.max(18, w * 0.22);
        const frameGap = Math.max(3, Math.round(spacing / Math.max(2.4, Math.abs(vx))));
        const maxHistory = frameGap * Math.max(1, cardEls.length - 1) + 2;
        // 先填满起点，起跑第一帧时后面的牌仍留在收牌区，随后逐张被拉出。
        const path = [];
        for (let i = 0; i < maxHistory; i++)
            path.push({ x: x0, y: y0 });
        const place = (el, px, py) => {
            el.style.transform = 'translate(' + Math.round(px - x0) + 'px,' + Math.round(py - y0) + 'px)';
        };
        const tick = () => {
            if (!alive || generation !== gameGeneration || engine.phase !== 'won')
                return;
            frames++;
            vy += 0.34;
            x += vx;
            y += vy;
            if (x < 0) {
                x = 0;
                vx = Math.abs(vx) * 0.94;
            }
            else if (x + w > W) {
                x = Math.max(0, W - w);
                vx = -Math.abs(vx) * 0.94;
            }
            if (y < 0) {
                y = 0;
                vy = Math.abs(vy) * 0.65;
            }
            if (y + h > H) {
                y = H - h;
                vy = -Math.abs(vy) * 0.76;
                vx *= 0.985;
                if (Math.abs(vy) < 1.4 && Math.abs(vx) < 2.2)
                    alive = false;
            }
            if (frames > 260)
                alive = false;
            path.push({ x, y });
            if (path.length > maxHistory)
                path.shift();
            place(cardEls[0], x, y);
            for (let i = 1; i < cardEls.length; i++) {
                const at = Math.max(0, path.length - 1 - i * frameGap);
                const p = path[at];
                place(cardEls[i], p.x, p.y);
            }
            if (alive)
                raf(tick);
        };
        const suitIndex = SUITS.indexOf(s);
        setTimeout(() => {
            if (generation === gameGeneration && engine.phase === 'won')
                raf(tick);
        }, suitIndex * 80 + Math.random() * 120);
    }
    winTimer = setTimeout(() => {
        layer.remove?.();
        const banner = document.createElement('div');
        banner.className = 'win-banner';
        banner.setAttribute?.('role', 'dialog');
        banner.setAttribute?.('aria-modal', 'true');
        banner.setAttribute?.('aria-label', '你赢了');
        banner.innerHTML = '<h3>你赢了！</h3><p>用时 ' + engine.elapsed() + ' 秒 · ' + engine.moves + ' 步</p>';
        const btn = document.createElement('button');
        btn.className = 'btn';
        btn.textContent = '再来一局';
        btn.addEventListener('click', () => newGame());
        banner.appendChild(btn);
        table.appendChild(banner);
        btn.focus?.();
    }, 3400);
}
/** 清掉胜利动画留下的临时节点与收牌区隐藏状态。 */
function clearWinArtifacts() {
    for (const n of $$('.win-banner, .bouncing, .win-train'))
        n.remove?.();
    for (const s of SUITS)
        $('#found' + s)?.classList.remove('win-cleared');
}
/* ---- Toast ---- */
function toast(text, ms = 1600) {
    const el = $('#toast');
    if (!el)
        return;
    el.textContent = text;
    el.hidden = false;
    if (toastTimer)
        clearTimeout(toastTimer);
    toastTimer = setTimeout(() => { el.hidden = true; toastTimer = null; }, ms);
}
function hideToast() {
    const el = $('#toast');
    if (el)
        el.hidden = true;
    if (toastTimer) {
        clearTimeout(toastTimer);
        toastTimer = null;
    }
}
/* ---- 菜单 ---- */
function closeMenu() {
    if (!menuOpen)
        return;
    const { drop, title } = menuOpen;
    drop.hidden = true;
    title.classList.remove('active');
    title.setAttribute?.('aria-expanded', 'false');
    // 键盘焦点还留在菜单里时，关闭后送回菜单标题，避免焦点落到隐藏节点。
    const active = document.activeElement;
    if (active && drop.contains?.(active))
        title.focus?.();
    menuOpen = null;
}
function openMenuOf(menu) {
    const drop = menu?.querySelector?.('.dropdown');
    const title = menu?.querySelector?.('.menutitle');
    if (!drop || !title)
        return;
    if (menuOpen && menuOpen.drop === drop) {
        closeMenu();
        return;
    }
    closeMenu();
    drop.hidden = false;
    title.classList.add('active');
    title.setAttribute?.('aria-expanded', 'true');
    menuOpen = { menu, drop, title };
    // 鼠标和键盘打开走同一路径；把焦点放进第一个菜单项，Tab/Enter 才能继续操作。
    drop.querySelector?.('.mi')?.focus?.();
}
/** 在同一个下拉菜单里循环移动焦点（供键盘 ↑/↓ 使用）。 */
function moveMenuFocus(current, delta) {
    const drop = current?.closest?.('.dropdown');
    const items = (drop?.querySelectorAll?.('.mi') ?? []);
    if (!items.length)
        return;
    const idx = items.indexOf(current);
    const next = items[(idx + delta + items.length) % items.length];
    next?.focus?.();
}
function toggleMenuById(id) {
    openMenuOf($('#' + id));
}
function onMenuItem(act) {
    closeMenu();
    switch (act) {
        case 'new':
            newGame();
            break;
        case 'restart':
            restart();
            break;
        case 'draw1':
            newGame(1);
            break;
        case 'draw3':
            newGame(3);
            break;
        case 'undo':
            undo();
            break;
        case 'hint':
            showHint();
            break;
        case 'autofinish':
            autoFinish();
            break;
        case 'rules':
            showRules();
            break;
        case 'about':
            showAbout();
            break;
        case 'analyze':
            analyzeNow();
            break;
    }
}
/* ---- 死局检测与局面分析 ----
   两层：
   1. 每次走子后跑 quick 检查（只看还有没有得走），卡死就弹面板——这是玩家最常遇到的
   2. 底栏按钮 / 菜单「分析局面」跑真正的求解器，给出 可胜 / 死局 / 搜不出来 三态与原因 */
function clearPanel() {
    // 面板总是挂在牌桌下；从牌桌内查找比全局选择器更稳（也不依赖 stub 的 document.querySelectorAll）
    for (const n of tableEl()?.querySelectorAll?.('.info-banner') ?? [])
        n.remove?.();
}
/** 弹出结论面板：标题 + 副标题 + 原因清单 + 按钮 */
function showPanel(title, subtitle, reasons, buttons) {
    clearPanel();
    const table = tableEl();
    const panel = document.createElement('div');
    panel.className = 'info-banner';
    panel.setAttribute?.('role', 'dialog');
    panel.setAttribute?.('aria-modal', 'true');
    const h = document.createElement('h3');
    h.id = 'panel-title';
    h.textContent = title;
    panel.setAttribute?.('aria-labelledby', 'panel-title');
    panel.appendChild(h);
    const sub = document.createElement('p');
    sub.className = 'sub';
    sub.textContent = subtitle;
    panel.appendChild(sub);
    if (reasons.length) {
        const ul = document.createElement('ul');
        for (const r of reasons) {
            const li = document.createElement('li');
            li.textContent = r;
            ul.appendChild(li);
        }
        panel.appendChild(ul);
    }
    const row = document.createElement('div');
    row.className = 'btn-row';
    for (const [label, fn, keepOpen] of buttons) {
        const b = document.createElement('button');
        b.className = 'btn';
        b.textContent = label;
        b.addEventListener('click', () => {
            // 行为由调用方显式指定，不再靠按钮文案里是否含「高亮」来判断。
            if (!keepOpen)
                clearPanel();
            fn();
        });
        row.appendChild(b);
    }
    panel.appendChild(row);
    table.appendChild(panel);
    row.querySelector?.('.btn')?.focus?.();
}
/** 走子后调用：真没得走了就直接告诉玩家，并说清楚为什么 */
function checkDeath() {
    if (engine.phase !== 'playing')
        return;
    const st = Solver.fromEngine(engine);
    const rep = Solver.analyze(st, engine.passCount, { quick: true });
    if (rep.verdict === 'dead') {
        showPanel('这局已经无法继续', '没有任何能推进局面的走法了。可以撤销几步试试，或者重新发牌。', rep.reasons, [
            ['撤销一步', () => undo()],
            ['重新发牌', () => restart()],
            ['关闭', () => { }],
        ]);
        return;
    }
    if (rep.stalled) {
        showPanel('当前没有可推进的走法', '还有合法移动，但只剩可逆或没有净收益的来回倒牌，继续移动不会带来进展。这不等于已经证明死局；可以让求解器进一步分析，或撤销/重新发牌。', rep.reasons, [
            ['撤销一步', () => undo()],
            ['重新发牌', () => restart()],
            ['分析局面', () => analyzeNow()],
            ['关闭', () => { }],
        ]);
    }
}
/** 底栏按钮 / 菜单「分析局面」：跑求解器，给出可胜 / 死局 / 搜不出来 三态。
    求解是 CPU 密集任务，直接跑会卡死界面（拖牌、按钮全部无响应）。
    因此优先放进 Web Worker，并先让「正在分析」上屏；只有 Worker 不可用时
    （如 file:// 限制）才在下一帧回退到主线程同步搜索。
    若完整搜索没能证明输赢，求解器仍会用有限前瞻给出一条可执行建议。 */
function analyzeNow() {
    if (engine.phase === 'won') {
        toast('这局已经赢了。', 1500);
        return;
    }
    // 分析期间不能让自动完成继续改牌；同时让之前排队的分析/自动完成失效。
    stopAutoFinish();
    const seq = ++analysisSeq;
    clearPanel();
    toast('正在分析局面…', 6000);
    const st = Solver.fromEngine(engine);
    rememberHintState(st);
    const pass = engine.passCount;
    const generation = gameGeneration;
    const finish = (rep) => {
        // 分析期间可能已经撤销/开新局，或又点了一次分析：结果作废，不能弹出误导面板
        if (generation !== gameGeneration || seq !== analysisSeq)
            return;
        // 「正在分析局面…」的进度提示只属于进行中的分析；结果出来就撤掉，不能留在面板下面误导玩家。
        hideToast();
        const head = rep.verdict === 'win' ? '这局还能赢'
            : rep.verdict === 'dead' ? '这局已经死局'
                : '暂时无法确定输赢';
        const suggestion = rep.suggestion;
        const suggestedHint = suggestion ? hintFromSuggestion(st, suggestion) : null;
        const suggestionText = suggestion ? ' 建议先走：' + suggestion.text + '。' : '';
        const sub = rep.verdict === 'win' ? '求解器已找到完整胜利路线。'
            : rep.verdict === 'dead' ? '无论怎么走都赢不了了。建议撤销几步，或重新发牌。'
                : '完整搜索没有在限定时间内结束，但下面给出了可执行的有限前瞻建议。';
        const perspective = '分析基于完整牌局（含暗牌）；「提示」按钮则只看玩家可见的牌。';
        const buttons = [];
        if (suggestedHint) {
            // 第三个参数 true：点击高亮后面板保留，方便继续看原因。
            buttons.push([rep.verdict === 'win' ? '高亮必胜第一步' : '高亮建议', () => showHintObject(suggestedHint), true]);
        }
        buttons.push(['重新发牌', () => restart()], ['关闭', () => { }]);
        showPanel(head, sub + suggestionText + '（搜索 ' + rep.nodes + ' 个局面，耗时 ' + rep.elapsedMs + 'ms。' + perspective + '）', rep.reasons, buttons);
    };
    const heavy = () => {
        if (generation !== gameGeneration || seq !== analysisSeq)
            return;
        const rep = Solver.analyze(st, pass, {
            nodeLimit: 60000, timeLimit: 700, avoidSuggestionStates: hintVisited,
        });
        finish(rep);
    };
    const nextFrame = (fn) => {
        if (typeof requestAnimationFrame === 'function')
            requestAnimationFrame(() => setTimeout(fn, 0));
        else
            setTimeout(fn, 0);
    };
    /** 优先把搜索放到 Worker；浏览器不支持 Worker / file:// 限制时回退同步。 */
    const startWorker = () => {
        if (typeof Worker !== 'function')
            return false;
        let w;
        try {
            // 带上资产版本号，保证新页面不会从缓存里捡到旧 Worker。
            const url = 'dist/solver-worker.js' + (assetVersion ? '?v=' + encodeURIComponent(assetVersion) : '');
            w = new Worker(url);
        }
        catch {
            return false;
        }
        analysisWorker = w;
        w.onmessage = (ev) => {
            if (analysisWorker !== w)
                return;
            analysisWorker = null;
            try {
                w.terminate();
            }
            catch { /* 忽略环境差异 */ }
            if (ev?.data?.error) {
                toast('分析线程出错，改用同步分析', 1800);
                nextFrame(heavy);
                return;
            }
            finish(ev?.data?.report);
        };
        w.onerror = () => {
            if (analysisWorker !== w)
                return;
            analysisWorker = null;
            try {
                w.terminate();
            }
            catch { /* 忽略环境差异 */ }
            nextFrame(heavy);
        };
        try {
            w.postMessage({
                st,
                pass,
                opts: {
                    nodeLimit: 60000,
                    timeLimit: 700,
                    // Set 不保证在所有环境的 structured clone 中一致，显式转数组。
                    avoidSuggestionStates: Array.from(hintVisited),
                },
            });
        }
        catch {
            analysisWorker = null;
            try {
                w.terminate();
            }
            catch { /* 忽略环境差异 */ }
            return false;
        }
        return true;
    };
    // Worker 能把搜索移出主线程；不可用时才退回原来的同步路径。
    if (!startWorker())
        nextFrame(heavy);
}
function showRules() {
    const el = $('.rules');
    if (el?.scrollIntoView)
        el.scrollIntoView({ behavior: 'smooth', block: 'start' });
    else
        toast('目标：把四门花色从 A 到 K 收齐。牌阵红黑交替、点数递减；空列只能放 K。', 4200);
}
function showAbout() {
    toast('经典纸牌接龙 · TypeScript + 原生 DOM，零运行时依赖', 3600);
}
/* ---- 事件绑定 ---- */
/* ---- 标题栏按钮 ----
   网页版只保留两个真正有意义的窗口动作：最大化=铺满视口；最小化=收起牌桌只留标题栏。
   浏览器标签页本身负责关闭，页面内不再画一个只能「假关闭」的叉号。 */
function winEl() { return $('.win'); }
function isMaximized() {
    const w = winEl();
    return !!w?.classList?.contains?.('maximized');
}
/** 最大化/还原：切换 .maximized，并让牌宽重新计算 */
function toggleMaximize() {
    const w = winEl();
    if (!w)
        return;
    const on = !isMaximized();
    w.classList.toggle('maximized', on);
    syncTitleButtons();
    syncViewportWidth();
    // 牌宽由 CSS clamp 依据视口算出，切换后真实尺寸变了，必须清掉缓存重绘
    invalidateMetrics();
    invalidateRenderCache();
    render();
    toast(on ? '已最大化（再点一次还原）' : '已还原窗口', 1200);
}
function isMinimized() {
    return !!winEl()?.classList?.contains?.('minimized');
}
/** 最小化/展开：把牌桌、状态栏藏起来，只留标题栏（点击标题栏恢复） */
function toggleMinimize() {
    const w = winEl();
    if (!w)
        return;
    const on = !isMinimized();
    w.classList.toggle('minimized', on);
    syncTitleButtons();
    if (!on) {
        syncViewportWidth();
        invalidateMetrics();
        invalidateRenderCache();
        render();
    }
}
/** 让按钮的图标/提示与当前状态一致 */
function syncTitleButtons() {
    const maxBtn = $('.tbtn-max');
    const minBtn = $('.tbtn-min');
    const maxed = isMaximized();
    if (maxBtn) {
        maxBtn.title = maxed ? '还原（恢复窗口大小）' : '最大化（铺满屏幕）';
        // 最大化后图标改成「两个叠起来的小方框」（Win95 的还原图标）
        maxBtn.innerHTML = maxed
            ? '<svg viewBox="0 0 8 7"><rect x="2.6" y="0.8" width="4.4" height="3.8" fill="none" stroke="#000"/><rect x="1" y="2.4" width="4.4" height="3.8" fill="#c0c0c0" stroke="#000"/></svg>'
            : '<svg viewBox="0 0 8 7"><rect x="1.2" y="1.2" width="5.6" height="4.6" fill="none" stroke="#000"/></svg>';
    }
    if (minBtn)
        minBtn.title = isMinimized() ? '展开牌桌' : '最小化（收起牌桌）';
}
function bindEvents() {
    const table = tableEl();
    table.addEventListener('pointerdown', onPointerDown);
    // 用 pointer capture 保证移出牌桌/窗口后仍能收到 move/up（触屏尤其重要）
    table.addEventListener('lostpointercapture', () => onPointerCancel());
    document.addEventListener('pointermove', onPointerMove);
    document.addEventListener('pointerup', onPointerUp);
    document.addEventListener('pointercancel', onPointerCancel);
    // 标题栏只保留对本页有意义的两个按钮；网页没有可安全模拟的「关闭窗口」语义。
    $('.tbtn-max')?.addEventListener('click', toggleMaximize);
    $('.tbtn-min')?.addEventListener('click', toggleMinimize);
    // 最小化后点标题栏可以展开回来（否则牌桌藏起来就没入口了）
    $('.titlebar')?.addEventListener('click', (e) => {
        if (e.target?.closest?.('.tbtn'))
            return; // 点按钮交给按钮自己处理
        if (isMinimized())
            toggleMinimize();
    });
    // 键盘可达：聚焦按钮后回车/空格触发
    for (const btn of $$('.tbtn')) {
        btn.addEventListener('keydown', (e) => {
            if (e.key !== 'Enter' && e.key !== ' ')
                return;
            e.preventDefault?.();
            btn.click?.();
        });
    }
    // 菜单标题
    for (const title of $$('.menutitle')) {
        title.addEventListener('mousedown', (e) => {
            e.preventDefault?.();
            e.stopPropagation?.();
            openMenuOf(title.closest('.menu'));
        });
        title.addEventListener('keydown', (e) => {
            if (e.key === 'Enter' || e.key === ' ' || e.key === 'ArrowDown') {
                e.preventDefault?.();
                openMenuOf(title.closest('.menu'));
            }
            else if (e.key === 'Escape') {
                e.preventDefault?.();
                closeMenu();
            }
        });
    }
    // 菜单项：Tab 可进入，Enter/Space 执行，↑/↓ 循环移动，Esc 关闭。
    for (const mi of $$('.mi')) {
        mi.addEventListener('keydown', (e) => {
            if (e.key === 'Enter' || e.key === ' ') {
                e.preventDefault?.();
                const act = mi.dataset.act;
                if (act)
                    onMenuItem(act);
            }
            else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
                e.preventDefault?.();
                moveMenuFocus(mi, e.key === 'ArrowDown' ? 1 : -1);
            }
            else if (e.key === 'Escape') {
                e.preventDefault?.();
                closeMenu();
            }
        });
    }
    // 菜单项
    document.addEventListener('mousedown', (e) => {
        const mi = e.target?.closest?.('.mi');
        if (mi) {
            e.preventDefault?.();
            const act = mi.dataset.act;
            if (act)
                onMenuItem(act);
            return;
        }
        if (!e.target?.closest?.('.menu'))
            closeMenu();
    });
    // 按钮
    $('#btnUndo')?.addEventListener('click', undo);
    $('#btnHint')?.addEventListener('click', showHint);
    $('#btnAnalyze')?.addEventListener('click', analyzeNow);
    $('#btnAuto')?.addEventListener('click', autoFinish);
    // 键盘
    document.addEventListener('keydown', (e) => {
        const k = (e.key ?? '').toLowerCase();
        if (e.key === 'F2') {
            e.preventDefault();
            newGame();
            return;
        }
        if ((e.ctrlKey || e.metaKey) && k === 'z') {
            e.preventDefault();
            undo();
            return;
        }
        if (e.altKey && k === 'g') {
            e.preventDefault();
            toggleMenuById('menuGame');
            return;
        }
        if (e.altKey && k === 'h') {
            e.preventDefault();
            toggleMenuById('menuHelp');
            return;
        }
        if (e.key === 'Escape') {
            clearPanel();
            clearTransient();
            closeMenu();
            return;
        }
        // 单键快捷键必须是“裸键”：否则 Ctrl+F/Ctrl+A/Ctrl+H 等浏览器快捷键
        // 会被页面抢走；尤其原来无确认的 n 会直接把当前牌局重开。
        const plain = !e.ctrlKey && !e.metaKey && !e.altKey;
        if (!plain)
            return;
        if (menuOpen) {
            // 菜单展开时：字母直接触发对应项；G/H 收起当前菜单（与原版一致）。
            // 「帮助」菜单里的 H 既是展开键又是「玩法说明」的助记键，这里以菜单项优先。
            const inHelp = menuOpen.menu === $('#menuHelp');
            const map = inHelp
                ? { r: 'rules', a: 'about', g: 'close', h: 'close' }
                : { n: 'new', r: 'restart', u: 'undo', f: 'autofinish', a: 'analyze', '1': 'draw1', '3': 'draw3', h: 'hint', g: 'close' };
            const act = map[k];
            if (act === 'close') {
                closeMenu();
                return;
            }
            if (act) {
                e.preventDefault();
                onMenuItem(act);
                return;
            }
            return;
        }
        if (k === 'h') {
            e.preventDefault();
            showHint();
            return;
        }
        if (k === 'f') {
            e.preventDefault();
            autoFinish();
            return;
        }
        if (k === 'u') {
            e.preventDefault();
            undo();
            return;
        }
        if (k === 'a') {
            e.preventDefault();
            analyzeNow();
            return;
        }
    });
    window.addEventListener('blur', () => {
        stopAutoFinish();
        if (drag) {
            drag = null;
            clearDragVisual();
            clearDropHighlights();
        }
        closeMenu();
    });
    window.addEventListener('resize', () => {
        syncViewportWidth(); // 滚动条出现/消失会改变 clientWidth
        invalidateMetrics();
        invalidateRenderCache(); // 牌宽/叠放比例变了，必须全量重绘
        render();
    });
}
/* ---- 启动 ---- */
function init() {
    ledScore = makeLed($('#ledScore'));
    ledTime = makeLed($('#ledTime'));
    engine = new ENGINE(Math.random, undefined, 1);
    syncViewportWidth();
    invalidateRenderCache();
    bindEvents();
    render();
    startClock();
}
init();
/* 测试钩子：uitest 以最小 DOM stub 执行本文件后，借它驱动流程（生产环境无害） */
globalThis.__sui = {
    newGame, restart, undo, doDraw, showHint, autoFinish,
    analyzeNow, checkDeath, clearPanel, showPanel, winSequence,
    setEngine(e) { engine = e; autoPromptShown = false; invalidateRenderCache(); render(); },
    engine: () => engine,
    render,
    metrics,
    get selected() { return selected; },
    selectSource,
    tryMove,
    onPointerDown, onPointerMove, onPointerUp, onPointerCancel,
    onMenuItem,
    closeMenu, openMenuOf, toggleMenuById,
    toggleMaximize, toggleMinimize, syncTitleButtons,
    get passCount() { return passCount; },
    set passCount(v) { passCount = v; },
    ledScore: () => ledScore,
    ledTime: () => ledTime,
    toast,
};
