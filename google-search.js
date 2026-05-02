/**
 * Google Custom Search API로 LinkedIn 채용공고 검색
 *
 * 사용법: node google-search.js "검색어"
 * 예시: node google-search.js "브랜드 디렉터 서울"
 *       node google-search.js "마케팅 매니저"
 *       node google-search.js "CEO Staff"
 */

const API_KEY = "YOUR_GOOGLE_API_KEY_HERE";
const CX = "YOUR_GOOGLE_CSE_ID_HERE";

const query = process.argv[2];

if (!query) {
  console.log('사용법: node google-search.js "검색어"');
  console.log('예시:   node google-search.js "브랜드 디렉터 서울"');
  process.exit(1);
}

async function searchLinkedInJobs(keyword, startIndex = 1) {
  const params = new URLSearchParams({
    key: API_KEY,
    cx: CX,
    q: keyword,
    start: startIndex.toString(),
    num: "10",
  });

  const url = `https://www.googleapis.com/customsearch/v1?${params}`;
  const res = await fetch(url);

  if (!res.ok) {
    const err = await res.json();
    console.error("API 오류:", err.error?.message || res.statusText);
    process.exit(1);
  }

  return res.json();
}

async function main() {
  console.log(`\n=== LinkedIn 채용공고 검색: "${query}" ===\n`);

  const results = [];

  // 최대 3페이지 (30건) 조회 — 무료 일 100건 제한 주의
  for (let page = 0; page < 3; page++) {
    const startIndex = page * 10 + 1;
    const data = await searchLinkedInJobs(query, startIndex);

    if (!data.items || data.items.length === 0) break;

    for (const item of data.items) {
      results.push({
        title: item.title,
        link: item.link,
        snippet: item.snippet,
      });
    }

    const totalResults = parseInt(data.searchInformation?.totalResults || "0");
    if (startIndex + 10 > totalResults) break;
  }

  if (results.length === 0) {
    console.log("검색 결과가 없습니다.");
    return;
  }

  console.log(`총 ${results.length}건 발견\n`);
  console.log("─".repeat(60));

  results.forEach((r, i) => {
    console.log(`\n${i + 1}. ${r.title}`);
    console.log(`   ${r.link}`);
    console.log(`   ${r.snippet}\n`);
  });

  // CSV 저장
  const fs = await import("fs");
  const path = await import("path");
  const { fileURLToPath } = await import("url");

  const csvHeader = "번호,제목,URL,설명";
  const csvRows = results.map(
    (r, i) =>
      `${i + 1},"${r.title.replace(/"/g, '""')}","${r.link}","${r.snippet.replace(/"/g, '""')}"`
  );
  const csvContent = "\uFEFF" + [csvHeader, ...csvRows].join("\n");

  const __dirname = path.dirname(fileURLToPath(import.meta.url));
  const csvPath = path.join(__dirname, "google-search-results.csv");
  fs.writeFileSync(csvPath, csvContent, "utf-8");
  console.log("─".repeat(60));
  console.log(`\nCSV 저장: ${csvPath}`);
}

main().catch(console.error);
