#!/usr/bin/env node
/* 资源版本自动打标（零依赖，npm run build 的最后一步；也可单独 npm run stamp）
   源码：scripts/stamp-assets.js（纯构建脚本，不参与运行时）

   为什么需要它：
   - GitHub Pages 对静态资源按 URL 缓存（实测 Cache-Control: max-age=600）。
     index.html 里的 ?v=4 以前靠手工维护，13 个改过浏览器资源的提交里只有 4 个记得改，
     漏改后老访客可能在新页面里拿到旧的 ui.js / solver.js / style.css。
   - 现在按「浏览器真正会加载的文件内容」算一个短哈希，构建时自动写进两处：
       index.html 的 <meta name="asset-version">  → ui.ts 读取后拼到 Worker URL 上
       index.html 的 style.css?v= / dist/*.js?v=   → 页面直接加载的资源
     Worker 再把 location.search 原样转给 importScripts('solver.js?v=…')，
     因此 index、样式、engine、solver、ui、worker 永远是同一套内容的版本号。

   幂等：哈希只由资源内容决定，不含 index.html 自身；重复运行不会产生新 diff。
   CI 的「重新构建后 git diff 必须为空」同时覆盖 index.html，忘跑构建会被拦下。 */
'use strict';

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const ROOT = path.resolve(__dirname, '..');
const INDEX = path.join(ROOT, 'index.html');
/** 浏览器端真正会请求的资源（不含只给 Node 用的 test/uitest/palette/layout 产物） */
const VERSIONED_FILES = ['style.css', 'dist/engine.js', 'dist/solver.js', 'dist/ui.js', 'dist/solver-worker.js'];
const HASH_LEN = 10;

function fail(msg) {
  console.error('[stamp] ' + msg);
  process.exit(1);
}

let html;
try {
  html = fs.readFileSync(INDEX, 'utf8');
} catch (e) {
  fail('读不到 index.html：' + e.message);
}
const original = html;

const hash = crypto.createHash('sha256');
for (const rel of VERSIONED_FILES) {
  let data;
  try {
    data = fs.readFileSync(path.join(ROOT, rel));
  } catch (e) {
    fail('缺少构建产物 ' + rel + '（请先运行 tsc / npm run build）：' + e.message);
  }
  // 文件名也参与哈希：两个文件内容互换时版本号也应改变。
  hash.update(rel);
  hash.update('\0');
  hash.update(data);
  hash.update('\0');
}
const version = hash.digest('hex').slice(0, HASH_LEN);

// ?v= 后面只接受「上一轮写入的 10 位十六进制」或首次构建时的占位符，避免误改无关查询参数。
const VERSION_TOKEN = '(?:__ASSET_VERSION__|[0-9a-f]{' + HASH_LEN + '})';
const queryRe = new RegExp('\\?v=' + VERSION_TOKEN, 'g');
const metaRe = new RegExp('(<meta\\s+name="asset-version"\\s+content=")' + VERSION_TOKEN + '(")');

const queryCount = (html.match(queryRe) || []).length;
if (queryCount !== 4) fail('index.html 中应有 4 处 ?v= 资源版本（style.css / engine / solver / ui），实际 ' + queryCount + ' 处');
if (!metaRe.test(html)) fail('index.html 缺少 <meta name="asset-version" content="…"> 占位');
html = html.replace(queryRe, '?v=' + version).replace(metaRe, '$1' + version + '$2');
if (html.includes('__ASSET_VERSION__')) fail('index.html 中仍有未替换的版本占位符');

if (html !== original) {
  fs.writeFileSync(INDEX, html, 'utf8');
  console.log('[stamp] 资源版本 → ' + version + '（已更新 index.html）');
} else {
  console.log('[stamp] 资源版本 ' + version + ' 已是最新');
}
