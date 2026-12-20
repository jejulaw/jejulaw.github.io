// 네이버 블로그 RSS를 읽어 index.html의 '최근 글' 목록을 새로 고칩니다.
// '꼭 읽어야 할 글'에 이미 있는 글은 '최근 글'에서 뺍니다.
import { readFile, writeFile } from "node:fs/promises";
import { fileURLToPath, pathToFileURL } from "node:url";
import { join } from "node:path";

const FEED = "https://rss.blog.naver.com/fivze02.xml";
const COUNT = 5; // 최근 글 개수
const START = "<!-- 최근글:시작 (자동으로 바뀌는 부분이므로 직접 고치지 마세요) -->";
const END = "<!-- 최근글:끝 -->";
const MONTHS = ["Jan","Feb","Mar","Apr","May","Jun","Jul","Aug","Sep","Oct","Nov","Dec"];

const decode = (s) => s
  .replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"')
  .replace(/&#0*39;|&apos;/g, "'").replace(/&nbsp;/g, " ").replace(/&amp;/g, "&");
const escape = (s) => s
  .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const field = (item, name) => {
  const m = item.match(new RegExp(`<${name}>\\s*(?:<!\\[CDATA\\[([\\s\\S]*?)\\]\\]>|([\\s\\S]*?))\\s*</${name}>`));
  return m ? decode(m[1] ?? m[2]).trim() : "";
};

export function parseFeed(xml) {
  return [...xml.matchAll(/<item>([\s\S]*?)<\/item>/g)].map(([, item]) => {
    const id = field(item, "link").match(/^https:\/\/blog\.naver\.com\/fivze02\/(\d+)/)?.[1];
    const title = field(item, "title").replace(/\s*\|\s*제주법무사 오영국\s*$/, "");
    const d = field(item, "pubDate").match(/(\d{1,2}) ([A-Z][a-z]{2}) (\d{4})/);
    const month = d ? MONTHS.indexOf(d[2]) + 1 : 0;
    return id && title && month ? { id, title, y: +d[3], m: month, d: +d[1] } : null;
  }).filter(Boolean);
}

export async function sync({ root, feed = FEED }) {
  const res = await fetch(feed, { signal: AbortSignal.timeout(30000) });
  if (!res.ok) throw new Error(`RSS 응답 오류: ${res.status}`);
  const posts = parseFeed(await res.text());

  const file = join(root, "index.html");
  const html = await readFile(file, "utf8");
  const a = html.indexOf(START), b = html.indexOf(END);
  if (a < 0 || b < a) throw new Error("index.html에서 최근 글 표시를 찾지 못했습니다.");

  const outside = html.slice(0, a) + html.slice(b);
  const recent = posts.filter((p) => !outside.includes(`/fivze02/${p.id}"`)).slice(0, COUNT);
  // 글을 제대로 못 읽었으면 기존 목록을 그대로 둡니다.
  if (recent.length < COUNT) throw new Error(`최근 글을 ${recent.length}개만 읽어 중단합니다.`);

  const pad = (n) => String(n).padStart(2, "0");
  const list = recent.map((p) =>
    `      <li><a href="https://blog.naver.com/fivze02/${p.id}" target="_blank" rel="noopener"><time datetime="${p.y}-${pad(p.m)}-${pad(p.d)}">${p.y}. ${p.m}. ${p.d}.</time><span>${escape(p.title)}</span></a></li>`
  ).join("\n");
  const next = html.slice(0, a) + START + "\n" + list + "\n      " + html.slice(b);
  if (next === html) return { changed: false, recent };

  await writeFile(file, next, "utf8");
  const map = join(root, "sitemap.xml");
  const today = new Date(Date.now() + 9 * 3600e3).toISOString().slice(0, 10); // 한국 날짜
  const xml = await readFile(map, "utf8");
  await writeFile(map, xml.replace(/<lastmod>.*?<\/lastmod>/, `<lastmod>${today}</lastmod>`), "utf8");
  return { changed: true, recent };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const { changed, recent } = await sync({ root: fileURLToPath(new URL("..", import.meta.url)) });
  console.log(changed ? "최근 글을 새로 고쳤습니다." : "바뀐 글이 없습니다.");
  for (const p of recent) console.log("-", p.title);
}
