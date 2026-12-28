const fetch = require('node-fetch');
const fs = require('fs');

// ========= 源列表 =========
const SOURCE_LIST = [
  { url: "https://streamshare.wireway.ch/download/t3q46cmo" },
  { url: "11111111" }
];
const GLOBAL_TIMEOUT = 15000;
const adKeywords = ["广告", "购物", "付费", "商城", "游戏推广", "财经广告", "弹窗", "TG频道"];

// 强制分组规则，从上往下优先匹配
const AUTO_GROUP_RULES = [
  { reg: /CCTV|中央/, group: "央视" },
  { reg: /卫视/, group: "卫视" },
  { reg: /浙江|江苏|广东|山东|湖南|北京|上海|安徽|福建|四川|重庆|河南|河北/, group: "地方频道" },
  { reg: /体育|足球|篮球/, group: "体育" },
  { reg: /电影/, group: "电影" },
  { reg: /少儿|动画/, group: "少儿" },
];
// 固定输出顺序
const PRIOR_GROUPS = ["央视", "卫视", "地方频道", "体育", "电影", "少儿", "其他频道"];

// 强制重分组：忽略源自带分组，只按频道名匹配
function autoGetGroup(name) {
  for (const rule of AUTO_GROUP_RULES) {
    if (rule.reg.test(name)) return rule.group;
  }
  return "其他频道";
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

      let channelName = "未知频道";

      for (const line of lines) {
        const rawLine = line.trim();
        if (!rawLine) continue;

        if (rawLine.startsWith("#EXTINF:")) {
          const nMatch = rawLine.match(/,(.*)$/);
          if (nMatch && nMatch[1].trim()) {
            channelName = nMatch[1].trim();
          } else {
            channelName = "未知频道";
          }
          continue;
        }
        // 源自带的 #genre# 分组直接跳过，不读取
        if (rawLine.endsWith(",#genre#")) {
          continue;
        }

        let cName, cUrl;
        if (rawLine.includes(',') && !rawLine.startsWith("#")) {
          const parts = rawLine.split(',');
          cName = parts[0].trim() || "未知频道";
          cUrl = parts[1].trim();
        } else if (rawLine.startsWith("http")) {
          cName = channelName;
          cUrl = rawLine;
        } else {
          continue;
        }

        // 广告、非http过滤
        const isAd = adKeywords.some(word => cName.includes(word));
        const invalidUrl = !cUrl.startsWith("http");
        if (isAd || invalidUrl) continue;

        const realGroup = autoGetGroup(cName);

        if (!groupMap.has(realGroup)) groupMap.set(realGroup, new Map());
        const nameMap = groupMap.get(realGroup);
        if (!nameMap.has(cName)) nameMap.set(cName, []);
        nameMap.get(cName).push(cUrl);
      }
    } catch (err) {
      if (err.name === "AbortError") {
        console.error(`⏱️读取源超时`);
      } else {
        console.error(`❌读取源出错：${err.message}`);
      }
    }
  }

  // 按固定顺序输出
  let finalText = "";
  for (const g of PRIOR_GROUPS) {
    if (groupMap.has(g)) {
      finalText += `${g},#genre#\n`;
      const nameMap = groupMap.get(g);
      for (const [name, urlArr] of nameMap) {
        finalText += `${name},${urlArr.join("#")}\n`;
      }
    }
  }

  fs.writeFileSync("./live.txt", finalText, "utf8");
  console.log("\n✅完成，输出 live.txt");
}

run();
