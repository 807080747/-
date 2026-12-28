const fetch = require('node-fetch');
const fs = require('fs');

// ========= 源列表 =========
const SOURCE_LIST = [
  { url: "https://hrtv.118138.xyz/tv_proxy.m3u" },
  { url: "https://freetv.us.ci/live.m3u" }
];
const GLOBAL_TIMEOUT = 15000;   // 拉取源文件超时
const CHECK_TIMEOUT = 6000;     // 单条播放地址检测超时
const adKeywords = ["广告", "购物", "付费", "商城", "游戏推广", "财经广告", "弹窗", "TG频道"];

// 自动分组匹配规则：仅【未分组】频道才走这里，从上往下优先匹配
const AUTO_GROUP_RULES = [
  { reg: /CCTV|中央/, group: "央视" },
  { reg: /卫视/, group: "卫视" },
  { reg: /浙江|江苏|广东|山东|湖南|北京|上海|安徽|福建|四川|重庆|河南|河北/, group: "地方频道" },
  { reg: /体育|足球|篮球/, group: "体育" },
  { reg: /电影/, group: "电影" },
  { reg: /少儿|动画/, group: "少儿" },
];

// 固定优先排序
const PRIOR_GROUPS = ["央视", "卫视", "地方频道", "体育", "电影", "少儿", "其他频道"];

/**
 * 方案一逻辑：
 * 有原始分组 且 不是“未分组” → 返回原分组
 * 否则，按频道名自动匹配分组
 */
function autoGetGroup(name, originalGroup) {
  if (originalGroup && originalGroup !== "未分组") {
    return originalGroup;
  }
  for (const rule of AUTO_GROUP_RULES) {
    if (rule.reg.test(name)) return rule.group;
  }
  return "其他频道";
}

async function checkUrlAlive(url) {
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), CHECK_TIMEOUT);
    const res = await fetch(url, {
      method: "HEAD",
      headers: { "User-Agent": "Mozilla/5.0" },
      signal: controller.signal
    });
    clearTimeout(timer);
    return res.ok;
  } catch {
    return false;
  }
}

function pushChannel(name, url, group, groupMap) {
  const isAd = adKeywords.some(word => name.includes(word) || group.includes(word));
  const invalidUrl = !url.startsWith("http");
  if (isAd || invalidUrl) return;

  if (!groupMap.has(group)) {
    groupMap.set(group, []);
  }
  groupMap.get(group).push(`${name},${url}\n`);
}

async function run() {
  const groupMap = new Map();

  for (const source of SOURCE_LIST) {
    const sourceUrl = source.url;
    console.log(`\n=====正在读取源：${sourceUrl}=====`);
    try {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), GLOBAL_TIMEOUT);
      const res = await fetch(sourceUrl, {
        headers: {
          "User-Agent": "Mozilla/5.0",
          "Cache-Control": "no-cache, no-store, must-revalidate",
          "Pragma": "no-cache",
          "Expires": "0"
        },
        signal: controller.signal
      });
      clearTimeout(timer);

      if (!res.ok) {
        console.log(`❌访问失败，状态码:${res.status}`);
        continue;
      }
      const content = await res.text();
      console.log(`✅读取成功，文件长度：${content.length}`);
      const lines = content.split(/\r?\n/);

      let nowGroup = "未分组";
      let channelName = "未知频道";

      for (const line of lines) {
        const rawLine = line.trim();
        if (!rawLine) continue;

        if (rawLine.startsWith("#EXTINF:")) {
          const gMatch = rawLine.match(/group-title="([^"]+)"/);
          if (gMatch) nowGroup = gMatch[1].trim();
          const nMatch = rawLine.match(/,(.*)$/);
          if (nMatch && nMatch[1].trim()) {
            channelName = nMatch[1].trim();
          } else {
            channelName = "未知频道";
          }
          continue;
        }

        if (rawLine.endsWith(",#genre#")) {
          nowGroup = rawLine.split(',')[0].trim();
          channelName = "未知频道";
          continue;
        }

        if (rawLine.includes(',') && !rawLine.startsWith("#")) {
          const parts = rawLine.split(',');
          const cName = parts[0].trim() || "未知频道";
          const cUrl = parts[1].trim();
          const realGroup = autoGetGroup(cName, nowGroup);
          const ok = await checkUrlAlive(cUrl);
          if (ok) pushChannel(cName, cUrl, realGroup, groupMap);
          else console.log(`🔴失效：${cName}`);
          continue;
        }

        if (rawLine.startsWith("http")) {
          const realGroup = autoGetGroup(channelName, nowGroup);
          const ok = await checkUrlAlive(rawLine);
          if (ok) pushChannel(channelName, rawLine, realGroup, groupMap);
          else console.log(`🔴失效：${channelName}`);
        }
      }
    } catch (err) {
      if (err.name === "AbortError") {
        console.error(`⏱️读取超时：${sourceUrl}`);
      } else {
        console.error(`❌读取源出错：${sourceUrl}，${err.message}`);
      }
    }
  }

  // 组装输出：先优先分组，再剩下自定义分组
  let finalText = "";
  // 优先分组
  for (const g of PRIOR_GROUPS) {
    if (groupMap.has(g)) {
      finalText += `${g},#genre#\n`;
      finalText += groupMap.get(g).join("");
      groupMap.delete(g);
    }
  }
  // 剩下自定义分组
  for (const [g, list] of groupMap) {
    finalText += `${g},#genre#\n`;
    finalText += list.join("");
  }

  fs.writeFileSync("./live.txt", finalText, "utf8");
  console.log("\n✅全部源处理完成！输出 live.txt");
}

run();
