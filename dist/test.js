"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
/* 纸牌接龙引擎测试（源码 src/test.ts → 编译产物 dist/test.js）
   测试直接 require 同目录的 dist/engine.js 产物——测的就是浏览器实际加载的那份代码。
   随机发牌全部用种子 PRNG，牌局可复现；规则边界用 planted() 显式构造。 */
const SOL = require('./engine.js');
const V = require('./solver.js');
const EngineCtor = SOL.Solitaire;
const SUITS = SOL.SUITS;
const isRed = SOL.isRed;
const rankLabel = SOL.rankLabel;
let pass = 0, fail = 0;
const ok = (c, m) => { c ? (pass++, console.log('  PASS ' + m)) : (fail++, console.log('  FAIL ' + m)); };
function section(name, fn) {
    console.log('\n[' + name + ']');
    try {
        fn();
    }
    catch (e) {
        fail++;
        console.log('  FAIL 段落异常 [' + name + ']：' + e.message);
    }
}
/** 种子 PRNG：mulberry32 的等价 LCG，种子相同则牌局完全一致 */
function lcg(seed) {
    let s = seed >>> 0;
    return () => {
        s = (s + 0x6D2B79F5) | 0;
        let t = Math.imul(s ^ (s >>> 15), 1 | s);
        t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
}
const CardOf = (suit, rank, faceUp = true) => ({ suit, rank, faceUp });
const STOCK = { kind: 'stock' };
const WASTE = { kind: 'waste' };
const FOUND = (suit) => ({ kind: 'foundation', suit });
const COL = (index) => ({ kind: 'tableau', index });
/** 完整 52 张牌（派发一致性检查用） */
function allCards(e) {
    const out = e.cardsAt(STOCK);
    for (const s of SUITS)
        out.push(...e.cardsAt(FOUND(s)));
    out.push(...e.cardsAt(WASTE));
    for (let i = 0; i < 7; i++)
        out.push(...e.cardsAt(COL(i)));
    return out;
}
/** 牌面清单（用于对拍/去重） */
function signature(c) { return c.suit + c.rank; }
/* ---------- [1] 发牌 ---------- */
section('1 发牌与初始布局', () => {
    const e = new EngineCtor(lcg(1), () => 0);
    const counts = [];
    for (let i = 0; i < 7; i++)
        counts.push(e.tableauCount(i));
    ok(counts.join(',') === '1,2,3,4,5,6,7', '牌阵列数依次为 1..7');
    ok(e.stockCount === 24 && e.wasteCount === 0, '牌库 24 张、废牌堆为空');
    ok(e.moves === 0 && e.phase === 'playing', '初始步数 0、状态 playing');
    ok(e.elapsed() === 0, '未操作时计时为 0');
    let faceUpOk = true;
    for (let i = 0; i < 7; i++) {
        const pile = e.cardsAt(COL(i));
        pile.forEach((c, idx) => { if (c.faceUp !== (idx === pile.length - 1))
            faceUpOk = false; });
    }
    ok(faceUpOk, '每列只有最上面一张是明牌');
    const cards = allCards(e);
    ok(cards.length === 52, '总共 52 张牌');
    ok(new Set(cards.map(signature)).size === 52, '没有重复牌');
    const perSuit = {};
    for (const c of cards)
        perSuit[c.suit] = (perSuit[c.suit] ?? 0) + 1;
    ok(SUITS.every((s) => perSuit[s] === 13), '每种花色 13 张');
});
/* ---------- [2] 核心叠放规则 ---------- */
section('2 牌阵/收牌区叠放规则', () => {
    // 空列只接 K；红黑交替；点数递减
    const e = EngineCtor.planted({
        tableau: [
            [['H', 13], ['S', 12], ['H', 11]],
            [['D', 10]],
            [],
        ],
    });
    ok(e.canMove(COL(0), 2, COL(1)) === false, '红 11 不能压红方 10（同色拒绝）');
    ok(e.canMove(COL(0), 1, COL(2)) === false, 'Q 不能移到空列（空列只接 K）');
    ok(e.canMove(COL(0), 1, COL(0)) === false, '不能移到自身（U 型回归）');
    const e2 = EngineCtor.planted({ tableau: [[['S', 7]], [['H', 8]], [], [['D', 13]]] });
    ok(e2.canMove(COL(0), 1, COL(1)) === true, '黑 7 可压红 8（红黑交替、递减）');
    ok(e2.canMove(COL(1), 1, COL(0)) === false, '红 8 不能压黑 7（递增拒绝）');
    ok(e2.canMove(COL(3), 1, COL(2)) === true, 'K 可以移入空列');
    const e3 = EngineCtor.planted({ tableau: [[['S', 5, true], ['H', 4, false]]] });
    ok(e3.canMove(COL(0), 2, COL(1)) === false, '含暗牌的牌组不能整组移动');
    ok(e3.canMove(COL(0), 1, COL(1)) === false, '暗牌不能单独移动');
    // 整组不仅要全明，组内也必须满足红黑交替、点数递减。
    const sequence = EngineCtor.planted({
        tableau: [
            [['S', 7], ['H', 6], ['S', 5]], [['D', 8]],
            [['S', 7], ['D', 5], ['S', 4]],
            [['S', 7], ['D', 6], ['D', 5]],
        ],
    });
    ok(sequence.canMove(COL(0), 3, COL(1)) === true, '合法明牌序列可以整组移动');
    ok(sequence.canMove(COL(2), 3, COL(1)) === false, '组内点数断层时拒绝整组移动');
    ok(sequence.canMove(COL(3), 3, COL(1)) === false, '组内颜色未交替时拒绝整组移动');
    ok(sequence.canMove(WASTE, 2, COL(1)) === false, '废牌堆不能一次移走多张');
    ok(sequence.canMove(FOUND('S'), 2, COL(1)) === false, '收牌区不能一次移走多张');
    // 收牌区：同花色、从 A 起递增、一次一张
    const e4 = EngineCtor.planted({
        foundations: { S: [['S', 1], ['S', 2]] },
        tableau: [[['S', 3]], [['H', 2]], [['S', 4], ['H', 2]]],
    });
    ok(e4.canMove(COL(0), 1, FOUND('S')) === true, '黑桃 3 可接到黑桃 2 上');
    ok(e4.canMove(COL(0), 1, FOUND('H')) === false, '花色不符不能进收牌区');
    ok(e4.canMove(COL(1), 1, FOUND('S')) === false, '点数不符不能进收牌区');
    ok(e4.canMove(COL(2), 2, FOUND('S')) === false, '收牌区不能一次收多张');
});
/* ---------- [3] 移动与自动翻牌 ---------- */
section('3 移动执行的副作用', () => {
    const e = EngineCtor.planted({
        tableau: [[['S', 9, false], ['H', 8, true]], [['C', 9, true]]],
    });
    ok(e.move(COL(0), 1, COL(1)).ok === true, '合法移动返回 ok');
    ok(e.cardsAt(COL(0))[0].faceUp === true, '移走顶部牌后新的顶牌自动翻开');
    ok(e.moves === 1, '移动计入步数');
    ok(e.tableauCount(0) === 1, '源列少了一张');
    const before = e.cardsAt(COL(1));
    ok(e.move(COL(0), 1, COL(1)).ok === false, '暗牌无法移动');
    ok(e.cardsAt(COL(1)).length === before.length, '非法移动不改变牌局');
    // canMove 是只读的
    const e2 = EngineCtor.planted({ tableau: [[['S', 7]], [['H', 8]]] });
    const n0 = e2.tableauCount(0), n1 = e2.tableauCount(1);
    e2.canMove(COL(0), 1, COL(1));
    ok(e2.tableauCount(0) === n0 && e2.tableauCount(1) === n1, 'canMove 不改变状态');
    // 牌库与废牌堆不能作为目标
    ok(e2.canMove(COL(0), 1, WASTE) === false && e2.canMove(COL(0), 1, STOCK) === false, '牌库/废牌堆不能叠牌');
    ok(e2.canMove(STOCK, 1, COL(1)) === false, '牌库的牌不能直接拖动');
    ok(e2.canMove(COL(0), 1, COL(0)) === false, '不能移到自身');
});
/* ---------- [4] 翻牌与回收 ---------- */
section('4 牌库翻牌与回收', () => {
    const e = EngineCtor.planted({
        stock: [['S', 1], ['S', 2], ['S', 3], ['S', 4]],
    }, () => 0, 1);
    ok(e.draw().drawn === 1, '翻 1 张模式每次取 1 张');
    ok(e.wasteCount === 1 && e.stockCount === 3, '废牌堆 +1、牌库 -1');
    ok(e.cardsAt(WASTE)[0].faceUp === true, '翻出的牌是明牌');
    const e3 = EngineCtor.planted({ stock: [['S', 1], ['S', 2], ['S', 3], ['S', 4]] }, () => 0, 3);
    ok(e3.draw().drawn === 3 && e3.stockCount === 1, '翻 3 张模式一次取 3 张');
    ok(e3.draw().drawn === 1, '余 1 张时只取到 1 张');
    // 回收顺序：废牌堆顶（最后翻出的）变成新牌库顶，翻牌顺序与原来一致
    const r = EngineCtor.planted({ stock: [['S', 1], ['S', 2], ['S', 3]] }, () => 0, 1);
    r.draw();
    r.draw();
    r.draw();
    const wasteOrder = r.cardsAt(WASTE).map(signature).join(',');
    ok(wasteOrder === 'S3,S2,S1', '三张依次翻出，废牌堆顶是 S3');
    const rec = r.draw();
    ok(rec.recycled === true && rec.drawn === 0, '牌库空时 draw() 触发回收');
    ok(r.stockCount === 3 && r.wasteCount === 0, '回收后废牌堆清空、牌库复原');
    r.draw();
    ok(signature(r.cardsAt(WASTE)[0]) === 'S3', '回收后先翻开的是废牌堆底部（整叠翻面，物理顺序不变）');
    const empty = EngineCtor.planted({});
    const nothing = empty.draw();
    ok(nothing.drawn === 0 && nothing.recycled === false, '无牌可翻时返回空结果');
});
/* ---------- [5] 撤销 ---------- */
section('5 撤销', () => {
    const e = EngineCtor.planted({
        stock: [['S', 1]], tableau: [[['H', 13, true]], [['S', 12, true]]],
    });
    ok(e.undo() === false, '无历史时撤销返回 false');
    e.move(COL(1), 1, COL(0));
    ok(e.tableauCount(0) === 2 && e.moves === 1, '移动生效');
    ok(e.undo() === true, '撤销成功');
    ok(e.tableauCount(0) === 1 && e.tableauCount(1) === 1 && e.moves === 0, '撤销恢复牌局与步数');
    // 自动翻牌也要一起撤回
    const f = EngineCtor.planted({ tableau: [[['S', 9, false], ['H', 8, true]], [['C', 9, true]]] });
    f.move(COL(0), 1, COL(1));
    ok(f.cardsAt(COL(0))[0].faceUp === true, '移动后翻开了暗牌');
    f.undo();
    ok(f.cardsAt(COL(0))[1].faceUp === true && f.cardsAt(COL(0))[0].faceUp === false, '撤销后暗牌重新盖回');
    // 翻牌也能撤销
    const g = EngineCtor.planted({ stock: [['S', 1], ['S', 2]] });
    g.draw();
    ok(g.wasteCount === 1, '翻牌后废牌堆 1 张');
    g.undo();
    ok(g.wasteCount === 0 && g.stockCount === 2, '撤销翻牌：牌回到牌库');
    // 撤销胜利状态
    const w = EngineCtor.planted({
        foundations: { S: Array.from({ length: 12 }, (_, i) => ['S', i + 1]), H: Array.from({ length: 13 }, (_, i) => ['H', i + 1]),
            D: Array.from({ length: 13 }, (_, i) => ['D', i + 1]), C: Array.from({ length: 13 }, (_, i) => ['C', i + 1]) },
        tableau: [[['S', 13]]],
    });
    w.move(COL(0), 1, FOUND('S'));
    ok(w.phase === 'won', '集齐 52 张即胜利');
    ok(w.undo() === true && w.phase === 'playing', '撤销可以从胜利状态退回');
});
/* ---------- [6] 双击送牌 ---------- */
section('6 双击自动收牌', () => {
    const e = EngineCtor.planted({
        foundations: { H: [['H', 1]] },
        tableau: [[['H', 2, true]], [['S', 5, true]], []],
        waste: [['H', 3, true]],
    });
    ok(e.autoMove(COL(0)) === 'H', '牌阵顶牌送入收牌区');
    ok(e.foundationCount('H') === 2, '收牌区计数增加');
    ok(e.autoMove(COL(1)) === null, '不满足条件时返回 null');
    ok(e.autoMove(WASTE) === 'H', '废牌堆顶牌也能双击收走');
    ok(e.autoMove(WASTE) === null, '废牌堆空后返回 null');
});
/* ---------- [7] 计时 ---------- */
section('7 计时', () => {
    let now = 1000;
    const e = new EngineCtor(lcg(7), () => now);
    ok(e.elapsed() === 0, '首次操作前为 0');
    e.draw();
    now += 5000;
    ok(e.elapsed() === 5, '首次操作后开始计时');
    now -= 3000; // 时钟回拨
    ok(e.elapsed() === 2, '时钟回拨不产生负秒（钳到 0 后仍是单调结果）');
    now = 0;
    ok(e.elapsed() >= 0, '时钟回到 0 也不出现负秒');
    // 回归：第一张可操作的牌就完成全局时，不能一直显示 0 秒。
    const fill = (suit, n) => Array.from({ length: n }, (_, i) => [suit, i + 1]);
    let clockCalls = 0;
    const immediateWin = EngineCtor.planted({
        foundations: { S: fill('S', 12), H: fill('H', 13), D: fill('D', 13), C: fill('C', 13) },
        tableau: [[['S', 13]]],
    }, () => 1000 + (clockCalls++) * 5000);
    immediateWin.move(COL(0), 1, FOUND('S'));
    ok(immediateWin.phase === 'won' && immediateWin.elapsed() === 5, '首次操作即获胜时建立计时起止点并正常冻结');
});
/* ---------- [8] 自动完成 ---------- */
section('9 自动完成', () => {
    const ready = EngineCtor.planted({
        // 四张 K 分放四列，才能逐张送进各自花色的收牌区
        tableau: [[['S', 13, true]], [['H', 13, true]], [['D', 13, true]], [['C', 13, true]]],
        foundations: {
            S: Array.from({ length: 12 }, (_, i) => ['S', i + 1]),
            H: Array.from({ length: 12 }, (_, i) => ['H', i + 1]),
            D: Array.from({ length: 12 }, (_, i) => ['D', i + 1]),
            C: Array.from({ length: 12 }, (_, i) => ['C', i + 1]),
        },
    });
    ok(ready.canAutoFinish() === true, '牌库清空且全明时可自动完成');
    let steps = 0;
    while (ready.autoFinishStep())
        steps++;
    ok(steps === 4 && ready.phase === 'won', '四张 K 依次收完后胜利');
    const busy = EngineCtor.planted({ stock: [['S', 1]], tableau: [[['H', 2, true]]] });
    ok(busy.canAutoFinish() === false, '牌库还有牌时不可自动完成');
});
/* ---------- [10] 随机整局对拍 ---------- */
section('10 随机对拍（200 局发牌 → 打乱 → 校验不变量）', () => {
    let dealtOk = true, moveOk = true, undoOk = true;
    for (let seed = 1; seed <= 200; seed++) {
        const rand = lcg(seed);
        const e = new EngineCtor(rand, () => 0);
        if (allCards(e).length !== 52 || new Set(allCards(e).map(signature)).size !== 52)
            dealtOk = false;
        if (e.stockCount !== 24)
            dealtOk = false;
        // 随机做 40 步操作（翻牌 / 移动 / 双击），每步检查牌数守恒
        const before = e.moves;
        const initialSig = allCards(e).map((c) => signature(c) + (c.faceUp ? 'u' : 'd')).sort().join(',');
        for (let step = 0; step < 40; step++) {
            const roll = rand();
            if (roll < 0.4)
                e.draw();
            else if (roll < 0.7) {
                const from = Math.floor(rand() * 7);
                const to = Math.floor(rand() * 7);
                const cnt = 1 + Math.floor(rand() * 3);
                e.move(COL(from), cnt, COL(to));
            }
            else {
                e.autoMove(COL(Math.floor(rand() * 7)));
            }
            if (allCards(e).length !== 52)
                moveOk = false;
            if (new Set(allCards(e).map(signature)).size !== 52)
                moveOk = false;
        }
        // 全部撤销应回到初始状态
        let guard = 0;
        while (e.undo() && guard++ < 1000) { /* 撤销到底 */ }
        if (e.moves !== before)
            undoOk = false;
        const cards = allCards(e);
        const finalSig = cards.map((c) => signature(c) + (c.faceUp ? 'u' : 'd')).sort().join(',');
        if (cards.length !== 52 || finalSig !== initialSig)
            undoOk = false;
    }
    ok(dealtOk, '每局发牌都是 52 张不重复、牌库 24 张');
    ok(moveOk, '随机操作后牌数守恒、无重复');
    ok(undoOk, '撤销到底后步数归零、每张牌的位置与明暗完全复原');
});
/* ---------- [11] 边界与非法输入 ---------- */
section('11 边界与参数校验', () => {
    let threw = false;
    try {
        new EngineCtor(lcg(1), () => 0, 2);
    }
    catch (e) {
        threw = true;
    }
    ok(threw, '非法的抽牌模式被拒绝');
    const e = EngineCtor.planted({ tableau: [[['S', 5, true]]] });
    ok(e.move(COL(0), 0, COL(1)).ok === false, '移动 0 张被拒绝');
    ok(e.move(COL(0), 2, COL(1)).ok === false, '移动超过牌数的张数被拒绝');
    ok(e.move(COL(99), 1, COL(0)).ok === false, '不存在的列被拒绝');
    ok(e.move(COL(0), 1, COL(99)).ok === false, '目标列不存在被拒绝');
    ok(e.topCard(COL(0)) !== null && e.topCard(COL(1)) === null, '空列 topCard 为 null');
    ok(e.cardsAt(COL(42)).length === 0, '越界列返回空数组');
    // 只读视图不能改内部状态
    const view = e.cardsAt(COL(0));
    view[0].rank = 13;
    ok(e.cardsAt(COL(0))[0].rank === 5, 'cardsAt 返回副本，外部修改不影响引擎');
});
/* ---------- [12] 工具函数 ---------- */
section('12 工具函数', () => {
    ok(isRed(CardOf('H', 1)) && isRed(CardOf('D', 1)), '红桃/方块是红色');
    ok(!isRed(CardOf('S', 1)) && !isRed(CardOf('C', 1)), '黑桃/梅花是黑色');
    ok(rankLabel(1) === 'A' && rankLabel(11) === 'J' && rankLabel(13) === 'K' && rankLabel(10) === '10', '点数标签');
    ok(SOL.suitLabel('S') === '黑桃' && SOL.suitLabel('D') === '方块', '花色标签');
    ok(SOL.sameLocation(COL(1), COL(1)) && !SOL.sameLocation(COL(1), COL(2)), '位置比较');
});
/* ---------- 求解器 ---------- */
/** 把走法列表规范成可比较的字符串集合 */
function mvKey(m) {
    switch (m.kind) {
        case 'draw': return 'draw';
        case 'w2f': return 'w2f';
        case 'w2t': return 'w2t:' + m.to;
        case 't2f': return 't2f:' + m.from;
        case 't2t': return 't2t:' + m.from + ':' + m.count + ':' + m.to;
        case 'f2t': return 'f2t:' + m.suit + ':' + m.to;
        default: return '?';
    }
}
/** 把求解器走法应用到真实引擎；返回 false 表示求解器给出了引擎拒绝的走法。 */
function applySolverMoveToEngine(e, mv) {
    switch (mv.kind) {
        case 'draw': {
            if (e.stockCount === 0 && e.wasteCount === 0)
                return false;
            const r = e.draw();
            return r.drawn > 0 || r.recycled;
        }
        case 'w2f': {
            const card = e.topCard(WASTE);
            return card !== null && e.move(WASTE, 1, FOUND(card.suit)).ok;
        }
        case 'w2t': return e.move(WASTE, 1, COL(mv.to)).ok;
        case 't2f': {
            const card = e.topCard(COL(mv.from));
            return card !== null && e.move(COL(mv.from), 1, FOUND(card.suit)).ok;
        }
        case 't2t': return e.move(COL(mv.from), mv.count, COL(mv.to)).ok;
        case 'f2t': return e.move(FOUND(mv.suit), 1, COL(mv.to)).ok;
        default: return false;
    }
}
section('13 canAutoFinish 真的能收完才算数', () => {
    // 回归：以前只看「空库 + 全明」，导致真死局里按钮也亮着
    const dead = EngineCtor.planted({ tableau: [[['S', 2], ['H', 7]], [['D', 8], ['C', 9]]] });
    ok(dead.allFaceUp() && dead.stockCount === 0 && dead.wasteCount === 0, '前提：全明且牌库空（旧版会误判为可自动完成）');
    ok(dead.canAutoFinish() === false, '真死局时 canAutoFinish 返回 false（回归）');
    ok(dead.autoFinishStep() === false, '同时 autoFinishStep 也确实走不动');
    const ready = EngineCtor.planted({
        tableau: [[['S', 13]], [['H', 13]]],
        foundations: {
            S: Array.from({ length: 12 }, (_, i) => ['S', i + 1]),
            H: Array.from({ length: 12 }, (_, i) => ['H', i + 1]),
            D: Array.from({ length: 13 }, (_, i) => ['D', i + 1]),
            C: Array.from({ length: 13 }, (_, i) => ['C', i + 1]),
        },
    });
    ok(ready.canAutoFinish() === true, '真的收得完时才返回 true');
    // 废牌堆非空时也可以自动完成：autoFinishStep 会从 waste 顶继续收牌。
    const wasteReady = EngineCtor.planted({
        foundations: {
            S: Array.from({ length: 12 }, (_, i) => ['S', i + 1]),
            H: Array.from({ length: 13 }, (_, i) => ['H', i + 1]),
            D: Array.from({ length: 13 }, (_, i) => ['D', i + 1]),
            C: Array.from({ length: 13 }, (_, i) => ['C', i + 1]),
        },
        waste: [['S', 13, true]],
    });
    ok(wasteReady.canAutoFinish() === true, '牌库空、全明但废牌堆有牌时也能自动完成');
    ok(wasteReady.autoFinishStep() === true && wasteReady.phase === 'won', '自动完成可以从废牌堆顶收下最后一张牌');
});
section('14 求解器与引擎的走法及状态转移必须一致（对拍）', () => {
    let mismatch = 0, checked = 0;
    let transitionMismatch = 0, rejected = 0, transitions = 0;
    for (let seed = 1; seed <= 60; seed++) {
        const e = new EngineCtor(lcg(seed), () => 0, (seed % 2 ? 1 : 3));
        for (let step = 0; step < 12; step++) {
            const st = V.fromEngine(e);
            const solverSet = new Set(V.moves(st, e.passCount).map(mvKey));
            // 引擎侧枚举全部候选走法，逐一比对
            const expect = new Set();
            const w = { kind: 'waste' };
            for (const s of SUITS) {
                if (e.canMove(w, 1, { kind: 'foundation', suit: s }))
                    expect.add('w2f');
                for (let j = 0; j < 7; j++) {
                    if (e.canMove(w, 1, COL(j)))
                        expect.add('w2t:' + j);
                    if (e.canMove(FOUND(s), 1, COL(j)))
                        expect.add('f2t:' + s + ':' + j);
                }
            }
            for (let i = 0; i < 7; i++) {
                const n = e.tableauCount(i);
                for (const s of SUITS)
                    if (e.canMove(COL(i), 1, FOUND(s)))
                        expect.add('t2f:' + i);
                for (let cnt = 1; cnt <= n; cnt++) {
                    for (let j = 0; j < 7; j++) {
                        if (j === i)
                            continue;
                        if (e.canMove(COL(i), cnt, COL(j)))
                            expect.add('t2t:' + i + ':' + cnt + ':' + j);
                    }
                }
            }
            if (e.stockCount > 0 || e.wasteCount > 0)
                expect.add('draw');
            checked++;
            if (expect.size !== solverSet.size || [...expect].some((k) => !solverSet.has(k))
                || [...solverSet].some((k) => !expect.has(k))) {
                mismatch++;
                if (mismatch <= 2) {
                    console.log('    差异 seed=' + seed + ' step=' + step);
                    console.log('      引擎:' + [...expect].sort().join(' '));
                    console.log('      求解器:' + [...solverSet].sort().join(' '));
                }
            }
            // 随机挑一条走法，同时应用到引擎和求解器；除走法集合外，完整后继状态也必须一致。
            const all = V.moves(st, e.passCount);
            const pick = all[Math.floor(lcg(seed * 100 + step)() * all.length)];
            if (pick) {
                transitions++;
                const solverNext = V.applyMove(st, pick, e.passCount);
                if (!applySolverMoveToEngine(e, pick)) {
                    rejected++;
                    if (rejected <= 2)
                        console.log('    引擎拒绝走法 seed=' + seed + ' step=' + step + ' move=' + mvKey(pick));
                }
                else {
                    const engineKey = V.stateKey(V.fromEngine(e));
                    const solverKey = V.stateKey(solverNext);
                    if (engineKey !== solverKey) {
                        transitionMismatch++;
                        if (transitionMismatch <= 2) {
                            console.log('    后继状态差异 seed=' + seed + ' step=' + step + ' move=' + mvKey(pick));
                        }
                    }
                }
            }
        }
    }
    ok(checked > 0, '跑完了 ' + checked + ' 个状态的对拍');
    ok(mismatch === 0, '求解器与引擎的合法走法完全一致（0 处差异）');
    ok(transitions > 0, '实际执行了 ' + transitions + ' 个状态转移对拍');
    ok(rejected === 0, '求解器走法都能被真实引擎执行（0 次拒绝）');
    ok(transitionMismatch === 0, '执行后牌库/废牌堆/收牌区/牌阵及明暗状态完全一致');
});
section('15 求解器判定', () => {
    const F = (s, n) => Array.from({ length: n }, (_, i) => [s, i + 1]);
    // 一步可胜
    const win = EngineCtor.planted({
        foundations: { S: F('S', 12), H: F('H', 13), D: F('D', 13), C: F('C', 13) },
        tableau: [[['S', 13]], [], [], [], [], [], []],
    });
    const w = V.analyze(V.fromEngine(win), 1, {});
    ok(w.verdict === 'win', '一步可胜的局面判为 win');
    ok(w.nodes < 200, '找到胜利不需要大规模搜索（nodes=' + w.nodes + '）');
    // 52 张齐全的真死局：关键牌埋在暗牌下
    const dead = EngineCtor.planted({
        foundations: { S: F('S', 8), H: F('H', 8), D: F('D', 8), C: F('C', 8) },
        tableau: [
            [['S', 9, false], ['H', 13, false], ['C', 12, false], ['D', 11, false], ['S', 10, true]],
            [['H', 9, false], ['S', 13, false], ['D', 12, false], ['C', 11, false], ['H', 10, true]],
            [['D', 9, false], ['C', 13, false], ['S', 12, false], ['H', 11, false], ['D', 10, true]],
            [['C', 9, false], ['D', 13, false], ['H', 12, false], ['S', 11, false], ['C', 10, true]],
        ],
    });
    const st = V.fromEngine(dead);
    const total = st.found.reduce((a, b) => a + b, 0) + st.tab.reduce((a, c) => a + c.length, 0);
    ok(total === 52, '死局测试用的是完整 52 张牌');
    const d = V.analyze(st, 1, {});
    ok(d.verdict === 'dead', '真死局判为 dead');
    ok(d.reasons.length > 0 && d.reasons.length <= 6, '给出的原因条数合理（' + d.reasons.length + ' 条）');
    ok(d.reasons.some((r) => r.includes('无处可去')), '原因里点名了卡住的牌');
    ok(d.reasons.some((r) => r.includes('收牌停在')), '原因里指出了收牌卡在哪一步');
    // quick 模式：没得走就是 dead
    ok(V.analyze(st, 1, { quick: true }).verdict === 'dead', 'quick 模式也能识别无路可走');
    // 不谎报：有得走但搜不出结论时返回 unknown
    const mid = new EngineCtor(lcg(42), () => 0, 1);
    const mm = V.analyze(V.fromEngine(mid), 1, { nodeLimit: 200, timeLimit: 20 });
    ok(mm.verdict === 'unknown' && (mm.limit === 'node' || mm.limit === 'time'), '极小预算下返回 unknown 并说明触发的上限（实际=' + mm.verdict + '/' + mm.limit + '）');
});
section('16 死局原因诊断', () => {
    const F = (s, n) => Array.from({ length: n }, (_, i) => [s, i + 1]);
    const dead = EngineCtor.planted({
        foundations: { S: F('S', 8), H: F('H', 8), D: F('D', 8), C: F('C', 8) },
        tableau: [
            [['S', 9, false], ['H', 13, false], ['C', 12, false], ['D', 11, false], ['S', 10, true]],
            [['H', 9, false], ['S', 13, false], ['D', 12, false], ['C', 11, false], ['H', 10, true]],
            [['D', 9, false], ['C', 13, false], ['S', 12, false], ['H', 11, false], ['D', 10, true]],
            [['C', 9, false], ['D', 13, false], ['H', 12, false], ['S', 11, false], ['C', 10, true]],
        ],
    });
    const reasons = V.diagnose(V.fromEngine(dead), 1);
    ok(reasons.length > 0, 'diagnose 返回非空原因');
    ok(reasons.every((r) => typeof r === 'string' && r.length > 4), '每条原因都是可读的中文句子');
    ok(reasons.some((r) => r.includes('黑桃10')), '点名了被卡住的黑桃10');
    ok(reasons.some((r) => r.includes('红桃J') || r.includes('方块J')), '说清楚了它在等哪张牌');
    ok(reasons.some((r) => r.includes('还需要 黑桃9') || r.includes('还需要 红桃9')), '说清楚了收牌卡在第几步');
});
section('17 quick 死局判定不能冤枉活局（两种抽牌模式的完整回收）', () => {
    // 牌阵 [♥3]；废牌堆（底→顶）[♣2, ♠Q, ♥Q, ♠Q]，顶牌 ♠Q 无处可去。
    // 旧版 hasAnyMove 把「回收」一律当原地打转 → 误报 dead；
    // 但 draw-1 回收后整叠掉头，第一张翻出的是 ♣2，可以压到 ♥3 上。
    const live = EngineCtor.planted({
        waste: [['C', 2], ['S', 12], ['H', 12], ['S', 12]],
        tableau: [[['H', 3]]],
    }, () => 0, 1);
    ok(V.analyze(V.fromEngine(live), 1, { quick: true }).verdict !== 'dead', 'draw-1 下回收能翻出新牌时，quick 不得判死局（回归）');
    // 这组牌在 draw-3 下完整回收一轮，每个能成为顶牌的牌都无处可去 → 确实是死局
    const dead3 = EngineCtor.planted({
        waste: [['C', 2], ['S', 12], ['H', 12], ['S', 12]],
        tableau: [[['H', 3]]],
    }, () => 0, 3);
    ok(V.analyze(V.fromEngine(dead3), 3, { quick: true }).verdict === 'dead', 'draw-3 完整回收后仍无任何走法时，仍判死局');
    // 废牌堆只有一张时，回收后顶牌还是它自己 → 也是死局
    const single = EngineCtor.planted({ waste: [['S', 12]], tableau: [[['H', 3]]] }, () => 0, 1);
    ok(V.analyze(V.fromEngine(single), 1, { quick: true }).verdict === 'dead', 'draw-1 但废牌堆只剩一张时，回收后顶牌不变 → 死局');
    // 回收后首张虽然变了，但仍无处可去 → 依然是死局（不能反向误报活）
    // 废牌堆（底→顶）[♣5, ♠Q, ♥Q]，回收后首张是 ♣5，压不上 ♥3，也没别的去处
    const stuck = EngineCtor.planted({
        waste: [['C', 5], ['S', 12], ['H', 12]],
        tableau: [[['H', 3]]],
    }, () => 0, 1);
    ok(V.analyze(V.fromEngine(stuck), 1, { quick: true }).verdict === 'dead', '回收后新顶牌也无处可去时仍判死局');
    // 回归：回收后的第一张不能走，不代表后面的牌也不能走。
    // draw-1 废牌堆（底→顶）[♣5, ♣2, ♠Q]：先翻出 ♣5 无处可去，再翻 ♣2 才能压到 ♥3。
    const buried1 = EngineCtor.planted({
        waste: [['C', 5], ['C', 2], ['S', 12]],
        tableau: [[['H', 3]]],
    }, () => 0, 1);
    ok(V.analyze(V.fromEngine(buried1), 1, { quick: true }).verdict !== 'dead', 'draw-1 回收后第二张才可行动时，quick 不得判死局（回归）');
    buried1.draw(); // 回收
    buried1.draw(); // ♣5
    buried1.draw(); // ♣2
    ok(buried1.move(WASTE, 1, COL(0)).ok, 'draw-1 按真实引擎回收并翻两次后，♣2 确实可以移动');
    // 回归：draw-3 也不能直接忽略回收。四张废牌回收后，第一组的顶牌是 ♣2。
    const buried3 = EngineCtor.planted({
        waste: [['S', 5], ['H', 4], ['C', 2], ['S', 12]],
        tableau: [[['H', 3]]],
    }, () => 0, 3);
    ok(V.analyze(V.fromEngine(buried3), 3, { quick: true }).verdict !== 'dead', 'draw-3 回收后某一组顶牌可行动时，quick 不得判死局（回归）');
    const recycleHint = V.recommend(V.fromEngine(buried3), 3);
    ok(recycleHint?.move?.kind === 'draw', '回收能解锁后续走法时，有限前瞻会建议回收而不是放弃');
    buried3.draw(); // 回收
    buried3.draw(); // 一组三张，顶牌 ♣2
    ok(buried3.move(WASTE, 1, COL(0)).ok, 'draw-3 按真实引擎回收并翻一组后，♣2 确实可以移动');
    // 引擎的 peekDraw 视图与实际 draw() 必须一致（draw 回收时只回收不翻牌）
    const pk = EngineCtor.planted({
        waste: [['C', 2], ['S', 12], ['H', 12], ['S', 12]],
        tableau: [[['H', 3]]],
    }, () => 0, 1);
    const peek = pk.peekDraw();
    ok(peek.recycled === true && peek.recycleTop?.suit === 'C' && peek.recycleTop?.rank === 2, 'peekDraw 预测回收后首张是废牌堆底 ♣2');
    const rec = pk.draw();
    ok(rec.recycled === true && rec.drawn === 0, 'draw 回收时只回收、不順便翻牌');
    pk.draw(); // 回收后的第一次真翻牌
    const drawnTop = pk.topCard(WASTE);
    ok(drawnTop?.suit === peek.recycleTop?.suit && drawnTop?.rank === peek.recycleTop?.rank, 'peekDraw 的预测与回收后第一次 draw() 翻出的牌一致');
});
section('18 求解器 f2t 与引擎一致（回归：全明局面不得剪枝）', () => {
    // 全明局面：牌阵 [♥K] [♠K]，收牌区 ♠A..♠Q。
    // 引擎允许把收牌区顶牌 ♠Q 拉回压到 ♥K 上；旧版求解器在全明时剪掉了 f2t → 走法集合不一致。
    const e = EngineCtor.planted({
        foundations: { S: Array.from({ length: 12 }, (_, i) => ['S', i + 1]) },
        tableau: [[['H', 13]], [['S', 13]]],
    });
    ok(e.canMove(FOUND('S'), 1, COL(0)) === true, '前提：引擎允许 ♠Q 拉回压 ♥K');
    const kinds = V.moves(V.fromEngine(e), 1).map((m) => m.kind);
    ok(kinds.includes('f2t'), '全明局面求解器也生成 f2t（回归：以前被 hasHidden 剪掉）');
    // 全明局面下的一步可胜仍然要能判出来，且不能被 f2t 拉成 unknown
    const F = (s, n) => Array.from({ length: n }, (_, i) => [s, i + 1]);
    const win = EngineCtor.planted({
        foundations: { S: F('S', 12), H: F('H', 13), D: F('D', 13), C: F('C', 13) },
        tableau: [[['S', 13]], [], [], [], [], [], []],
    });
    const rep = V.analyze(V.fromEngine(win), 1, {});
    ok(rep.verdict === 'win', '加入 f2t 后一步可胜仍判为 win');
    ok(rep.nodes < 400, '搜索规模没有爆炸（nodes=' + rep.nodes + '）');
});
section('19 winningLine 必须真的给出一条能赢的路线', () => {
    const F = (s, n) => Array.from({ length: n }, (_, i) => [s, i + 1]);
    const win = EngineCtor.planted({
        foundations: { S: F('S', 12), H: F('H', 13), D: F('D', 13), C: F('C', 13) },
        tableau: [[['S', 13]], [], [], [], [], [], []],
    });
    const st = V.fromEngine(win);
    const rep = V.analyze(st, 1, {});
    ok(rep.verdict === 'win', '前提：判为可胜');
    ok(Array.isArray(rep.winningLine) && rep.winningLine.length > 0, 'win 时给出 winningLine（回归：以前永远是 undefined）');
    ok(rep.reasons.some((r) => r.includes('必胜第一步')), '原因里带上了第一步的说明');
    ok(!!rep.suggestion && Array.isArray(rep.suggestion.winningPath) && rep.suggestion.winningPath.length > 0, 'win 时 suggestion 也带可执行路线');
    // winningLine 必须同时通过求解器状态与真实引擎验证，避免用同一个错误模型自证正确。
    let cur = st;
    let steps = 0;
    let engineOK = true;
    for (const mv of rep.winningLine ?? []) {
        cur = V.applyMove(cur, mv, 1);
        if (!applySolverMoveToEngine(win, mv))
            engineOK = false;
        steps++;
    }
    const total = cur.found.reduce((a, b) => a + b, 0);
    ok(total === 52 && engineOK && win.phase === 'won', '按 winningLine 走到底，求解器收满 52 张且真实引擎也获胜（走了 ' + steps + ' 步）');
    // 回归：t2f 收走 ♠Q 后必须翻开下面的 ♠K，否则这个只需两步的胜利会被漏报。
    const flipWin = EngineCtor.planted({
        foundations: {
            S: Array.from({ length: 11 }, (_, i) => ['S', i + 1]),
            H: Array.from({ length: 13 }, (_, i) => ['H', i + 1]),
            D: Array.from({ length: 13 }, (_, i) => ['D', i + 1]),
            C: Array.from({ length: 13 }, (_, i) => ['C', i + 1]),
        },
        tableau: [[['S', 13, false], ['S', 12, true]], [], [], [], [], [], []],
    }, () => 0, 1);
    const flipState = V.fromEngine(flipWin);
    const flipReport = V.analyze(flipState, 1, { nodeLimit: 60000, timeLimit: 700 });
    ok(flipReport.verdict === 'win', 't2f 自动翻牌后，两步可胜局面必须判为 win（回归）');
    let flipEngineOK = true;
    let flipStateOK = true;
    let flipSolverState = flipState;
    for (const mv of flipReport.winningLine ?? []) {
        flipSolverState = V.applyMove(flipSolverState, mv, 1);
        if (!applySolverMoveToEngine(flipWin, mv))
            flipEngineOK = false;
        if (V.stateKey(flipSolverState) !== V.stateKey(V.fromEngine(flipWin)))
            flipStateOK = false;
    }
    ok(flipEngineOK && flipWin.phase === 'won', '两步胜利路线在真实引擎中可执行并获胜');
    ok(flipStateOK, '胜利路线每一步的明暗牌状态都与真实引擎一致');
});
section('20 有限前瞻建议：搜索不确定时仍给出合法可执行一步', () => {
    const e = new EngineCtor(lcg(2026), () => 0, 1);
    const st = V.fromEngine(e);
    const rep = V.analyze(st, 1, { nodeLimit: 1, timeLimit: 1 });
    ok(rep.verdict === 'unknown', '前提：极低搜索上限返回 unknown');
    ok(!!rep.suggestion, 'unknown 时仍带 suggestion，而不是只丢一句太复杂');
    ok(rep.reasons.some((r) => r.includes('建议先走')), '原因里给出可执行建议');
    ok(!rep.reasons.some((r) => r.includes('永远翻不开')), '未知状态不把当前卡点说成已证明死因');
    const legal = new Set(V.moves(st, 1).map(mvKey));
    ok(!!rep.suggestion && legal.has(mvKey(rep.suggestion.move)), '建议必须是当前局面的合法走法');
    ok(!!rep.suggestion && rep.suggestion.text.length > 0, '建议带可读文案');
    const after = rep.suggestion ? V.applyMove(st, rep.suggestion.move, 1) : null;
    ok(after !== null, '建议走法可以真正应用到求解状态');
    if (rep.suggestion) {
        const firstNext = V.applyMove(st, rep.suggestion.move, 1);
        const firstNextKey = V.stateKey(firstNext);
        const guarded = V.recommend(st, 1, {
            depth: 2, width: 10, nodeLimit: 100, avoid: new Set([firstNextKey]),
        });
        const guardedNextKey = guarded ? V.stateKey(V.applyMove(st, guarded.move, 1)) : null;
        ok(guardedNextKey !== firstNextKey, '带避免状态时不会重复把玩家送回刚走过的局面');
    }
    const direct = V.recommend(st, 1, { depth: 2, width: 10, nodeLimit: 100 });
    const pointless = direct && direct.move.kind === 't2t'
        && direct.move.count === st.tab[direct.move.from].length
        && st.tab[direct.move.to].length === 0;
    ok(!pointless, '建议不会推荐「整列搬到另一个空列」这种原地循环');
});
section('21 可逆左右倒牌不会形成无限建议循环', () => {
    // 红桃6 可以从第 1 列移到第 2 列，也可以原路移回；所有局面特征完全一样。
    const e = EngineCtor.planted({
        tableau: [
            [['S', 7, true], ['H', 6, true]],
            [['C', 7, true]],
            [], [], [], [], [],
        ],
    });
    const st = V.fromEngine(e);
    const quick = V.analyze(st, 1, { quick: true });
    ok(quick.verdict === 'unknown' && quick.stalled === true, 'quick 能识别「只剩可逆移动」，不再误判为还能推进');
    ok(V.recommend(st, 1, { depth: 6, width: 60, nodeLimit: 12000 }) === null, '没有净进展时不推荐左右倒牌，避免无限循环');
    const full = V.analyze(st, 1, {});
    ok(full.verdict === 'dead', '完整可达性搜索能处理状态环并证明该局面死局（实际：' + full.verdict + '）');
    ok(full.suggestion === undefined, '死局不输出误导性的下一步建议');
});
section('22 搜索不再被 600 层截断，能给出可验证的长胜利路线', () => {
    // 种子 4：新走法排序下仍需要 967 步的长路线（旧版 600 层深度上限会在找到它之前放弃）。
    const e = new EngineCtor(lcg(4), () => 0, 1);
    const rep = V.analyze(V.fromEngine(e), 1, { nodeLimit: 200000, timeLimit: 2000 });
    ok(rep.verdict === 'win', '固定种子 4 判为 win（实际：' + rep.verdict + '）');
    ok(rep.nodes > 601, '搜索展开的节点数超过旧版 601 层截断（实际：' + rep.nodes + '）');
    ok(Array.isArray(rep.winningLine) && rep.winningLine.length > 601, '给出超过旧深度的完整路线（实际：' + (rep.winningLine?.length ?? 0) + ' 步）');
    let engineOK = true;
    for (const mv of rep.winningLine ?? []) {
        if (!applySolverMoveToEngine(e, mv)) {
            engineOK = false;
            break;
        }
    }
    ok(engineOK && e.phase === 'won', '完整路线能在真实引擎上执行并获胜');
});
section('23 死局诊断看最上面暗牌，不把更下面的暗牌当成可翻牌', () => {
    const e = EngineCtor.planted({
        foundations: { H: Array.from({ length: 13 }, (_, i) => ['H', i + 1]),
            D: Array.from({ length: 13 }, (_, i) => ['D', i + 1]),
            C: Array.from({ length: 13 }, (_, i) => ['C', i + 1]) },
        tableau: [
            [['S', 5, false], ['C', 6, false], ['S', 7, true]],
            [['D', 7, true]], [], [], [], [], [],
        ],
    });
    const reasons = V.diagnose(V.fromEngine(e), 1);
    ok(reasons.some((r) => r.includes('梅花6')), '点名真正压住暗牌的梅花6');
    ok(!reasons.some((r) => r.includes('黑桃5')), '不把更底下的黑桃5误报成当前可翻的牌');
});
section('24 回收解锁不会把 f2t 当成净进展', () => {
    const e = EngineCtor.planted({
        foundations: { S: [['S', 1]] },
        waste: [['C', 5], ['C', 6]],
        tableau: [[['H', 2, true]]],
    });
    const q = V.analyze(V.fromEngine(e), 1, { quick: true });
    ok(q.verdict === 'unknown' && q.stalled === true, '只剩 f2t/回收时 quick 应标记 stalled，而不是「还能推进」');
});
section('25 玩家视角提示不读取暗牌身份', () => {
    const a = EngineCtor.planted({
        tableau: [[['S', 9, false], ['H', 8, true]], [['C', 7, true]], [], [], [], [], []],
    });
    const b = EngineCtor.planted({
        tableau: [[['S', 5, false], ['H', 8, true]], [['C', 7, true]], [], [], [], [], []],
    });
    const ra = V.recommendVisible(V.fromEngine(a), 1);
    const rb = V.recommendVisible(V.fromEngine(b), 1);
    ok(ra !== null && rb !== null && mvKey(ra.move) === mvKey(rb.move), '同一可见牌面、不同暗牌时，玩家视角建议相同');
    const reversible = EngineCtor.planted({
        tableau: [[['S', 7, true], ['H', 6, true]], [['C', 7, true]], [], [], [], [], []],
    });
    ok(V.recommendVisible(V.fromEngine(reversible), 1) === null, '只有可逆左右倒牌时不给出玩家视角建议');
});
section('26 牌阵列置换视为同一搜索状态', () => {
    const a = EngineCtor.planted({
        tableau: [[['S', 7, true]], [['H', 8, true]], [], [], [], [], []],
    });
    const b = EngineCtor.planted({
        tableau: [[['H', 8, true]], [['S', 7, true]], [], [], [], [], []],
    });
    ok(V.stateKey(V.fromEngine(a)) === V.stateKey(V.fromEngine(b)), '交换两列后的状态 key 相同，减少对称状态搜索');
});
section('27 分析 Worker 能加载 solver 并返回报告；资产版本号会传给 importScripts', () => {
    const fs = require('fs');
    const vm = require('vm');
    const source = fs.readFileSync(__dirname + '/solver-worker.js', 'utf8');
    const loadWorker = (location) => {
        const out = { imported: [], messages: [], ctx: null };
        const ctx = {
            Set, console,
            postMessage: (m) => { out.messages.push(m); },
        };
        if (location !== undefined)
            ctx.location = location;
        ctx.self = ctx;
        ctx.importScripts = (url) => { out.imported.push(url); ctx.SolitaireSolver = V; };
        vm.createContext(ctx);
        vm.runInContext(source, ctx);
        out.ctx = ctx;
        return out;
    };
    const F = (s, n) => Array.from({ length: n }, (_, i) => [s, i + 1]);
    const e = EngineCtor.planted({
        foundations: { S: F('S', 12), H: F('H', 13), D: F('D', 13), C: F('C', 13) },
        tableau: [[['S', 13]]],
    });
    // 页面用 dist/solver-worker.js?v=<hash> 创建 Worker 时，location.search 原样转发给 solver.js，
    // 这样 worker 与 solver 不会被浏览器各自缓存成不同版本。
    const versioned = loadWorker({ search: '?v=abc12345' });
    ok(versioned.imported.length === 1 && versioned.imported[0] === 'solver.js?v=abc12345', 'Worker 把 ?v= 版本号转发给 importScripts（实际：' + versioned.imported.join(',') + '）');
    versioned.ctx.onmessage({ data: { id: 7, st: V.fromEngine(e), pass: 1, opts: { nodeLimit: 20000, timeLimit: 1000 } } });
    const out = versioned.messages[0];
    ok(out?.id === 7 && out?.report?.verdict === 'win' && out?.report?.winningLine?.length === 1, 'Worker 脚本能执行 analyze 并回传胜利路线');
    // 没有 location（Node VM / 旧环境）时保持原有裸文件名。
    const plain = loadWorker();
    ok(plain.imported.length === 1 && plain.imported[0] === 'solver.js', '无版本号时 importScripts 仍加载 solver.js');
});
console.log(`\n结果：${pass} 通过，${fail} 失败`);
process.exit(fail ? 1 : 0);
