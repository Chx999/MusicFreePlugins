const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const {test} = require("node:test");
const vm = require("node:vm");

const code = fs.readFileSync(path.join(__dirname, "../example/bilibili-diagnostic.js"), "utf8");
const primary = "https://primary.example/audio.m4s?signature=secret";
const backup = "https://backup.example/audio.m4s?signature=secret";

function load(failures = {}) {
  const calls = [];
  const sandbox = {
    module: {exports: {}},
    require(name) {
      assert.equal(name, "axios");
      return {
        async get(url, config) {
          calls.push({url, config});
          if (failures[url]) {
            throw failures[url];
          }
          let data;
          if (url.endsWith("/spi")) {
            data = {b_3: "private-session3", b_4: "private-session4"};
          } else if (url.endsWith("/type")) {
            data = {result: [{type: "video", bvid: "BV1d4411N7zD"}]};
          } else if (url.endsWith("/pagelist")) {
            data = [{cid: 123}];
          } else if (url.endsWith("/playurl")) {
            data = {dash: {audio: [{baseUrl: primary, backupUrl: [backup]}]}};
          } else {
            return {status: 206, data: new ArrayBuffer(1024)};
          }
          return {status: 200, data: {code: 0, data}};
        },
      };
    },
  };
  vm.runInNewContext(code, sandbox);
  return {plugin: sandbox.module.exports, calls};
}

test("CDN 主地址 503 时显示具体域名，并独立检查备用地址", async () => {
  const {plugin, calls} = load({[primary]: {response: {status: 503}}});
  const result = await plugin.search("晴天", 1);
  const failed = result.data.find(row => row.title === "失败｜主 CDN 读取");
  assert.match(failed.artist, /primary\.example · HTTP 503/);
  assert.ok(result.data.some(row => row.title === "成功｜备用 CDN 1"));
  assert.equal(calls.find(call => call.url === primary).config.headers.Range, "bytes=0-1023");
  assert.doesNotMatch(JSON.stringify(result), /secret|private-session|signature=/);
});

test("分P接口失败时显示接口错误，不继续请求音源", async () => {
  const {plugin, calls} = load({
    "https://api.bilibili.com/x/player/pagelist": {response: {status: 503}},
  });
  const result = await plugin.search("BV1d4411N7zD", 1);
  assert.ok(result.data.some(row => row.title === "失败｜视频分P"));
  assert.equal(calls.some(call => call.url.endsWith("/playurl")), false);
  assert.equal(calls.some(call => call.url.endsWith("/type")), false);
});

test("设备超时与网络错误保留为可见诊断记录，分页不重复请求", async () => {
  const {plugin, calls} = load({
    [primary]: {code: "ECONNABORTED"},
    [backup]: {message: "Network Error"},
  });
  const result = await plugin.search("晴天", 1);
  assert.ok(result.data.some(row => row.artist.includes("请求超时（3秒）")));
  assert.ok(result.data.some(row => row.artist.includes("Network Error")));
  const count = calls.length;
  const next = await plugin.search("晴天", 2);
  assert.equal(next.data.length, 0);
  assert.equal(calls.length, count);
});
