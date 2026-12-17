# bilibili 0.3.1

安装地址：

```text
https://raw.githubusercontent.com/Chx999/MusicFreePlugins/master/dist/bilibili/index.js
```

## 0.3.1 修复

针对“能搜索、短字节诊断成功，但播放器无法播放”的连续读取问题：

- 仅在 API 返回的候选地址中，优先使用 UPOS 的 `bilivideo.com/cn` 地址，不拼接或改写签名地址。
- 首次请求使用开放区间 `Range: bytes=0-`，不把前 1024 字节的成功当作整首可读。
- 不缓存临时签名地址（`cacheControl: no-store`、`maxAge: 0`）。

2026-12-17 对 `BV1B64y117yo` 的实测：

| 请求方式 | 主地址 Akamai | API 返回的 UPOS 备用地址 |
| --- | --- | --- |
| `bytes=0-1023` | 206 | 206 |
| `bytes=0-` | 403 | 206 |
| 不带 Range | 403 | 567 |

备用地址开放区间完整读取 2,946,971 字节后，FFmpeg 解码整首 AAC 成功。
MusicFree 1.0.1 的 Media3 OkHttpDataSource 在 seek 时追加实际 Range；对该备用地址模拟
`Range: bytes=0-` 加 `Range: bytes=65536-` / `bytes=65536-131071`，均返回正确的非零区间。
这些结果是本机网络验证，仍需要设备实测确认；CDN 的响应可能随网络和时间变化。

## 检查

```sh
npx tsc plugins/bilibili/index.ts types/global.d.ts types/mediaType.d.ts types/plugin.d.ts --module CommonJS --target ES2017 --skipLibCheck --outDir dist/bilibili
node --test test/bilibili-source.test.js test/bilibili-diagnostic.test.js
```

`example/bilibili-diagnostic.js` 的搜索结果检查的是有限字节 Range，只用于定位 API/CDN
的短请求失败，不能据此判定原生播放、完整读取或 seek 一定成功。
