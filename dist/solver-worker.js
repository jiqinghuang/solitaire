"use strict";
/* 求解器 Web Worker：把完整搜索移出主线程，避免「分析局面」冻结界面。
   页面通过 new Worker('dist/solver-worker.js') 启动；worker 内加载同目录的 solver.js。
   若浏览器不支持 Worker / file:// 环境禁止 Worker，ui.ts 会自动回退到同步搜索。 */
const workerScope = self;
// 页面创建 Worker 时带上的资产版本号（?v=<hash>）；加载同目录 solver.js 时原样传递，
// 否则浏览器可能从独立缓存里取到旧版求解器，与新版 Worker/页面不匹配。
const workerQuery = workerScope.location?.search ? String(workerScope.location.search) : '';
workerScope.importScripts('solver.js' + workerQuery);
workerScope.onmessage = (e) => {
    const data = e.data ?? {};
    try {
        const opts = { ...(data.opts ?? {}) };
        if (Array.isArray(opts.avoidSuggestionStates)) {
            opts.avoidSuggestionStates = new Set(opts.avoidSuggestionStates);
        }
        const report = workerScope.SolitaireSolver.analyze(data.st, data.pass, opts);
        workerScope.postMessage({ id: data.id, report });
    }
    catch (err) {
        workerScope.postMessage({ id: data.id, error: String(err) });
    }
};
