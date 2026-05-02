/**
 * SerpAPI + Google 검색으로 LinkedIn 채용공고 수집
 *
 * 사용법: node serp-search.js "검색어"
 * 예시: node serp-search.js "브랜드 디렉터 서울"
 *       node serp-search.js "마케팅 매니저 서울"
 *       node serp-search.js "CEO Staff 서울"
 */

import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";

const API_KEY = process.env.SERP_API_KEY;
const __dirname = path.dirname(fileURLToPath(import.meta.url));

if (!API_KEY) {
  console.error("환경변수 SERP_API_KEY가 설정되지 않았습니다. .env.example 참고.");
  process.exit(1);
}

const query = process.argv[2];

if (!query) {
  console.log('사용법: node serp-search.js "검색어"');
  console.log('예시:   node serp-search.js "브랜드 디렉터 서울"');
  process.exit(1);
}

async function searchLinkedInJobs(keyword, start = 0) {
  const params = new URLSearchParams({
    api_key: API_KEY,
    engine: "google",
    q: `site:linkedin.com/jobs/view ${keyword}`,
    hl: "ko",
    gl: "kr",
    num: "10",
    start: start.toString(),
  });

  const url = `https://serpapi.com/search.json?${params}`;
  const res = await fetch(url);

  if (!res.ok) {
    const err = await res.text();
    console.error("API 오류:", err);
    process.exit(1);
  }

  return res.json();
}

function extractJobInfo(result) {
  const title = result.title || "";
  const link = result.link || "";
  const snippet = result.snippet || "";

  // 제목에서 회사명과 직무 분리 (LinkedIn 형식: "직무 at 회사명" 또는 "회사명 직무")
  let jobTitle = title;
  let company = "";

  // "직무 - 회사명" 패턴
  if (title.includes(" - ")) {
    const parts = title.split(" - ");
    jobTitle = parts[0].trim();
    company = parts.slice(1).join(" - ").replace(/\s*\|.*$/, "").trim();
  }
  // "직무 at 회사명" 패턴
  else if (title.toLowerCase().includes(" at ")) {
    const atIndex = title.toLowerCase().lastIndexOf(" at ");
    jobTitle = title.substring(0, atIndex).trim();
    company = title.substring(atIndex + 4).replace(/\s*\|.*$/, "").trim();
  }

  // LinkedIn 공고 URL인지 확인
  const isJobView = link.includes("linkedin.com/jobs/view");

  return {
    jobTitle,
    company,
    url: link,
    snippet: snippet.substring(0, 200),
    isJobView,
  };
}

async function main() {
  console.log(`\n=== LinkedIn 채용공고 검색: "${query}" ===\n`);

  const results = [];

  // 1페이지만 검색 (10건) — 크레딧 절약
  const data = await searchLinkedInJobs(query);
  const organic = data.organic_results || [];

  if (organic.length === 0) {
    console.log("검색 결과가 없습니다.");
    if (data.error) console.log("에러:", data.error);
    return;
  }

  // 개별 채용공고만 필터 (목록 페이지 제외)
  for (const item of organic) {
    const info = extractJobInfo(item);
    if (info.isJobView) {
      results.push(info);
    }
  }

  console.log(`총 ${organic.length}건 중 개별 채용공고 ${results.length}건\n`);
  console.log("─".repeat(60));

  results.forEach((job, i) => {
    console.log(`\n${i + 1}. ${job.company} | ${job.jobTitle}`);
    console.log(`   URL: ${job.url}`);
    console.log(`   ${job.snippet}`);
  });

  // JSON 저장
  const jsonPath = path.join(__dirname, "serp-results.json");
  fs.writeFileSync(jsonPath, JSON.stringify(results, null, 2), "utf-8");

  // CSV 저장
  const csvHeader = "번호,회사명,공고명,LinkedIn URL,설명";
  const csvRows = results.map(
    (job, i) =>
      `${i + 1},"${job.company.replace(/"/g, '""')}","${job.jobTitle.replace(/"/g, '""')}","${job.url}","${job.snippet.replace(/"/g, '""')}"`
  );
  const csvContent = "\uFEFF" + [csvHeader, ...csvRows].join("\n");
  const csvPath = path.join(__dirname, "serp-results.csv");
  fs.writeFileSync(csvPath, csvContent, "utf-8");

  console.log("\n" + "─".repeat(60));
  console.log(`\nJSON 저장: ${jsonPath}`);
  console.log(`CSV 저장: ${csvPath}`);
  console.log(`\nSerpAPI 크레딧 사용: 1회 (월 250회 무료)`);
}

main().catch(console.error);
