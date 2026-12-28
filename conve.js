const fetch = require('node-fetch');
const fs = require('fs');

// ========= 源列表 =========
const SOURCE_LIST = [
  { url: "https://gh-proxy.org/https://raw.githubusercontent.com/807080747/ss/refs/heads/main/455625.txt" },
  { url: "https://streamshare.wireway.ch/download/6arw16rn" }
];
const GLOBAL_TIMEOUT = 15000;
const adKeywords = ["广告", "购物", "付费", "商城", "游戏推广", "财经广告", "弹窗", "TG频道"];

// 自动分组匹配规则，从上往下匹配
const AUTO_GROUP_RULES = [
  { reg: /联通|unicom/i, group: "联通" },
  { reg: /CCTV|中央/, group: "央视" },
  { reg: /卫视/, group: "卫视" },
  { reg: /浙江|江苏|广东|山东|湖南|北京|上海|安徽|福建|四川|重庆|河南|河北/, group: "地方频道" },
  { reg: /体育|足球|篮球/, group: "体育" },
  { reg: /电影/, group: "电影" },
  { reg: /少儿|动画/, group: "少儿" },
];

// 返回 null = 该频道直接丢弃不输出
function autoGetGroup(name) {
  for (const rule of AUTO_GROUP_RULES) {
    if (rule.reg.test(name)) return rule.group;
  }
  return null;
}

async function run() {
  const groupLines = new Map();
  const groupOrder = [];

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
        if (rawLine.endsWith(",#genre#")) continue;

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

        const isAd = adKeywords.some(word => cName.includes(word));
        const invalidUrl = !cUrl.startsWith("http");
        if (isAd || invalidUrl) continue;

        const realGroup = autoGetGroup(cName);
        // 匹配不到规则直接跳过，不再生成其他频道
        if (realGroup === null) continue;

        if (!groupLines.has(realGroup)) {
          groupLines.set(realGroup, []);
          groupOrder.push(realGroup);
        }
        groupLines.get(realGroup).push(`${cName},${cUrl}`);
      }
    } catch (err) {
      if (err.name === "AbortError") {
        console.error(`⏱️读取源超时`);
      } else {
        console.error(`❌读取源出错：${err.message}`);
      }
    }
  }

  let finalText = "";
  for (const g of groupOrder) {
    const arr = groupLines.get(g);
    if(arr.length === 0) continue;
    finalText += `${g},#genre#\n`;
    for(const item of arr){
      finalText += item + "\n";
    }
  }

  fs.writeFileSync("./live.txt", finalText, "utf8");
  console.log("\n✅完成，输出 live.txt");
}

run();
