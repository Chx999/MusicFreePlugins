const axios = require("axios");

const userAgent =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";
const api = "https://api.bilibili.com";

function host(url) {
  return String(url).match(/^https?:\/\/([^/]+)/)?.[1] ?? "未知域名";
}

function apiData(response) {
  if (response.data?.code !== 0 || response.data?.data == null) {
    throw new Error(
      `API ${response.data?.code ?? "响应非 JSON"}：${response.data?.message ?? "没有数据"}`
    );
  }
  return response.data.data;
}

// 每个结果就是一条检查记录，不需要点击播放，也不会输出 Cookie 或签名 URL。
async function search(query, page) {
  if (page > 1) {
    return {isEnd: true, data: []};
  }
  const rows = [];
  const stamp = Date.now();
  function record(label, ok, detail) {
    rows.push({
      id: `${stamp}-${rows.length}`,
      title: `${ok ? "成功" : "失败"}｜${label}`,
      artist: detail,
      album: "B站网络诊断 0.1.0",
    });
  }

  async function check(label, url, config = {}, parse = apiData) {
    const start = Date.now();
    try {
      const response = await axios.get(url, {
        timeout: 3000,
        withCredentials: false,
        ...config,
      });
      const value = parse(response);
      record(label, true, `${host(url)} · HTTP ${response.status} · ${Date.now() - start}ms`);
      return value;
    } catch (error) {
      const reason = error.response
        ? `HTTP ${error.response.status}`
        : error.code === "ECONNABORTED" || error.code === "ETIMEDOUT"
          ? "请求超时（3秒）"
          : error.message ?? "未知错误";
      record(label, false, `${host(url)} · ${reason}`);
      return null;
    }
  }

  const baseHeaders = {"user-agent": userAgent};
  const session = await check("匿名会话", `${api}/x/frontend/finger/spi`, {
    headers: baseHeaders,
  }, response => {
    const value = apiData(response);
    if (!value.b_3 || !value.b_4) {
      throw new Error("匿名会话缺少 buvid");
    }
    return value;
  });
  const headers = {
    ...baseHeaders,
    ...(session ? {cookie: `buvid3=${session.b_3}; buvid4=${session.b_4}`} : {}),
    referer: "https://www.bilibili.com/",
  };

  // 固定测试稿件也可用于与 B站 App 对照；输入 BV 号可检查指定稿件。
  let bvid = String(query).match(/BV[0-9a-zA-Z]{10}/)?.[0];
  if (!bvid) {
    const result = await check("搜索接口", `${api}/x/web-interface/search/type`, {
      headers: {...headers, referer: "https://search.bilibili.com/"},
      params: {search_type: "video", keyword: query || "晴天", page: 1, page_size: 20, platform: "pc"},
    });
    bvid = result?.result?.find(item => item.type === "video" && item.bvid)?.bvid;
  }
  bvid = bvid || "BV1d4411N7zD";
  const pages = await check("视频分P", `${api}/x/player/pagelist`, {
    headers,
    params: {bvid, jsonp: "jsonp"},
  });
  const cid = pages?.[0]?.cid;
  if (!cid) {
    record("停止检查", false, `${bvid} · 未取得 cid，无法请求音源`);
    return {isEnd: true, data: rows};
  }

  const play = await check("音源接口", `${api}/x/player/playurl`, {
    headers: {...headers, referer: `https://www.bilibili.com/video/${bvid}`},
    params: {bvid, cid, qn: 127, fnver: 0, fnval: 4048, fourk: 1, platform: "pc"},
  });
  if (!play) {
    return {isEnd: true, data: rows};
  }
  const audios = (play.dash?.audio ?? []).slice().sort((a, b) => a.bandwidth - b.bandwidth);
  const audio = audios[Math.min(1, audios.length - 1)];
  const url = audio?.baseUrl ?? audio?.base_url ?? play.durl?.[0]?.url;
  if (!url) {
    record("音频流", false, `${bvid} · 接口未提供可用音频`);
    return {isEnd: true, data: rows};
  }
  const urls = [url, ...(audio?.backupUrl ?? audio?.backup_url ?? [])]
    .filter((value, index, list) => list.indexOf(value) === index)
    .slice(0, 3);
  for (let index = 0; index < urls.length; index++) {
    await check(index === 0 ? "主 CDN 读取" : `备用 CDN ${index}`, urls[index], {
      headers: {...baseHeaders, referer: `https://www.bilibili.com/video/${bvid}`, Range: "bytes=0-1023"},
      responseType: "arraybuffer",
    }, response => {
      if (response.status !== 206) {
        throw new Error(`媒体未返回分段响应（HTTP ${response.status}）`);
      }
      return true;
    });
  }
  record("测试完成", true, `${bvid} · 请截图以上结果，无需点击播放`);
  return {isEnd: true, data: rows};
}

module.exports = {
  platform: "B站网络诊断",
  version: "0.1.0",
  author: "Chx999",
  srcUrl: "https://raw.githubusercontent.com/Chx999/MusicFreePlugins/master/example/bilibili-diagnostic.js",
  supportedSearchType: ["music"],
  description: "输入歌曲名或 BV 号搜索，搜索结果即诊断记录，请截图，无需播放。",
  search,
};
