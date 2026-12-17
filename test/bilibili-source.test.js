const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const {test} = require("node:test");
const vm = require("node:vm");

const code = fs.readFileSync(path.join(__dirname, "../dist/bilibili/index.js"), "utf8");
const primary = "https://upos-hz-mirrorakam.akamaized.net/audio.m4s?upsig=primary";
const backup = "https://upos-sz-mirrorcosov.bilivideo.com/audio.m4s?upsig=backup";

function load(audio) {
  const client = {
    async get(url) {
      if (url.endsWith("/spi")) {
        return {data: {data: {b_3: "test3", b_4: "test4"}}};
      }
      if (url.endsWith("/playurl")) {
        return {data: {code: 0, data: {dash: {audio}}}};
      }
      throw new Error(`unexpected request: ${url}`);
    },
  };
  const sandbox = {
    module: {exports: {}},
    exports: {},
    require(name) {
      return name === "axios" ? {default: client} : require(name);
    },
  };
  vm.runInNewContext(code, sandbox);
  return sandbox.module.exports;
}

const item = {id: "BV1B64y117yo", bvid: "BV1B64y117yo", cid: 123};

test("原生播放选择接口提供的 UPOS 备用地址，保留其签名和开放区间", async () => {
  const plugin = load([{baseUrl: primary, backupUrl: [backup], bandwidth: 128000}]);
  const source = await plugin.getMediaSource(item, "standard");
  assert.equal(source.url, backup);
  assert.equal(source.headers.Range, "bytes=0-");
  assert.equal(source.headers.referer, `https://www.bilibili.com/video/${item.bvid}`);
  assert.equal(source.maxAge, 0);
  assert.equal(plugin.cacheControl, "no-store");
});

test("支持 snake_case 备用字段，最高档不足四路时仍可解析", async () => {
  const plugin = load([{base_url: primary, backup_url: [backup], bandwidth: 128000}]);
  const source = await plugin.getMediaSource(item, "super");
  assert.equal(source.url, backup);
});

test("没有 UPOS 备用地址时保留 API 原地址，不伪造 CDN 或修改签名", async () => {
  const plugin = load([{baseUrl: primary, backupUrl: [], bandwidth: 128000}]);
  const source = await plugin.getMediaSource(item, "low");
  assert.equal(source.url, primary);
});

test("不把伪装成官方子域名的第三方备用地址当作 UPOS", async () => {
  const plugin = load([{
    baseUrl: primary,
    backupUrl: ["https://upos-other.bilivideo.com.example.org/audio.m4s"],
    bandwidth: 128000,
  }]);
  assert.equal((await plugin.getMediaSource(item, "standard")).url, primary);
});
