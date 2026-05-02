/**
 * LinkedIn 채용공고 통합 크롤러
 * 1단계: SerpAPI로 LinkedIn 채용공고 URL 수집
 * 2단계: Playwright로 각 공고에 접속하여 채용담당자 프로필 수집
 *
 * 사용법: node run.js "검색어"
 * 예시: node run.js "브랜드 디렉터 서울"
 *       node run.js "마케팅 매니저 서울"
 */

import { chromium } from "playwright";
import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";
import readline from "readline";

const __dirname = path.dirname(fileURLToPath(import.meta.url));

const SERP_API_KEY = process.env.SERP_API_KEY;
const GOOGLE_SHEET_URL =
  process.env.GOOGLE_SHEET_WEBHOOK_URL ||
  "https://script.google.com/macros/s/YOUR_GAS_DEPLOYMENT_ID/exec";

if (!SERP_API_KEY) {
  console.error("환경변수 SERP_API_KEY가 설정되지 않았습니다. .env.example 참고.");
  process.exit(1);
}

const CONFIG = {
  // 각 공고 방문 후 대기 시간 (ms)
  visitDelay: 3000,
  // 결과 저장
  outputJson: path.join(__dirname, "final-results.json"),
  outputCsv: path.join(__dirname, "final-results.csv"),
};

function askQuestion(question) {
  const rl = readline.createInterface({
    input: process.stdin,
    output: process.stdout,
  });
  return new Promise((resolve) => {
    rl.question(question, (answer) => {
      rl.close();
      resolve(answer.trim());
    });
  });
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

// ── 1단계: SerpAPI로 채용공고 URL 수집 ──
async function searchJobs(keyword) {
  console.log(`\n[1/3] SerpAPI로 "${keyword}" 검색 중...\n`);

  const params = new URLSearchParams({
    api_key: SERP_API_KEY,
    engine: "google",
    q: `site:linkedin.com/jobs/view ${keyword}`,
    hl: "ko",
    gl: "kr",
    num: "10",
  });

  const res = await fetch(`https://serpapi.com/search.json?${params}`);
  if (!res.ok) {
    console.error("SerpAPI 오류:", await res.text());
    process.exit(1);
  }

  const data = await res.json();
  const organic = data.organic_results || [];

  const jobs = organic
    .filter((item) => item.link?.includes("linkedin.com/jobs/view"))
    .map((item) => {
      let jobTitle = item.title || "";
      let company = "";

      // 제목 파싱: "직무 at 회사" 또는 "회사 직무" 패턴
      if (jobTitle.includes(" at ")) {
        const idx = jobTitle.toLowerCase().lastIndexOf(" at ");
        company = jobTitle.substring(idx + 4).replace(/\s*\|.*$/, "").trim();
        jobTitle = jobTitle.substring(0, idx).trim();
      } else if (jobTitle.includes(" - ")) {
        const parts = jobTitle.split(" - ");
        jobTitle = parts[0].trim();
        company = parts.slice(1).join(" - ").replace(/\s*\|.*$/, "").trim();
      }

      return {
        jobTitle,
        company,
        url: item.link,
        snippet: (item.snippet || "").substring(0, 150),
      };
    });

  console.log(`  ${jobs.length}개 채용공고 URL 수집 완료\n`);
  jobs.forEach((j, i) =>
    console.log(`  ${i + 1}. ${j.company} | ${j.jobTitle}`)
  );

  return jobs;
}

// ── 2단계: Playwright로 채용담당자 수집 ──
async function collectRecruiters(jobs) {
  console.log(`\n[2/3] LinkedIn에 로그인하여 채용담당자를 수집합니다...\n`);

  const browser = await chromium.launch({
    headless: false,
    slowMo: 50,
  });

  const context = await browser.newContext({
    viewport: { width: 1280, height: 900 },
    locale: "ko-KR",
  });

  const page = await context.newPage();

  // 로그인
  await page.goto("https://www.linkedin.com/login");

  console.log("╔══════════════════════════════════════════════╗");
  console.log("║  브라우저에서 LinkedIn에 직접 로그인하세요.  ║");
  console.log("║  로그인 완료 후 여기서 Enter를 눌러주세요.   ║");
  console.log("╚══════════════════════════════════════════════╝\n");

  await askQuestion("로그인 완료 후 Enter: ");

  // 로그인 확인
  await sleep(2000);
  if (page.url().includes("/login")) {
    await askQuestion("아직 로그인 페이지입니다. 로그인 후 다시 Enter: ");
  }
  console.log("  로그인 확인됨\n");

  // 각 공고 방문
  const results = [];

  for (let i = 0; i < jobs.length; i++) {
    const job = jobs[i];
    console.log(
      `  [${i + 1}/${jobs.length}] ${job.company} | ${job.jobTitle}`
    );

    try {
      await page.goto(job.url, { waitUntil: "domcontentloaded", timeout: 15000 });
      await sleep(CONFIG.visitDelay);

      // 채용담당자 정보 추출
      const recruiterInfo = await page.evaluate(() => {
        const recruiters = [];

        // 전체 상세 패널
        const detailPanel =
          document.querySelector(".jobs-search__job-details") ||
          document.querySelector(".scaffold-layout__detail") ||
          document.querySelector(".job-view-layout") ||
          document.body;

        // "채용팀 살펴보기" / "Meet the hiring team" 섹션 찾기
        const sections = Array.from(detailPanel.querySelectorAll("section, div"));
        const hiringSection = sections.find((el) => {
          const text = el.textContent || "";
          return (
            (text.includes("채용팀 살펴보기") ||
              text.includes("Meet the hiring team") ||
              text.includes("채용공고 게시자")) &&
            el.querySelector("a[href*='/in/']")
          );
        });

        if (hiringSection) {
          const links = hiringSection.querySelectorAll("a[href*='/in/']");
          const seen = new Set();

          links.forEach((link) => {
            const profileUrl = link.href.split("?")[0];
            if (seen.has(profileUrl)) return;
            seen.add(profileUrl);

            // 이름 추출: 링크의 직접 자식 텍스트만 사용
            let name = "";
            const strongEl = link.querySelector("strong");
            if (strongEl) {
              name = strongEl.textContent?.trim() || "";
            } else {
              // 첫 번째 텍스트 노드만 추출
              for (const node of link.childNodes) {
                if (node.nodeType === 3) { // TEXT_NODE
                  const t = node.textContent?.trim();
                  if (t) { name = t; break; }
                }
              }
              if (!name) name = link.textContent?.trim() || "";
            }
            // "•" 이후 제거, 이모지/특수문자 정리
            name = name.split("•")[0].split("·")[0].split("\n")[0].trim();
            // 불필요한 접미사 제거
            name = name.replace(/메시지$/, "").replace(/아는 사람$/, "").replace(/팔로우$/, "").trim();

            // 직함 추출
            let headline = "";
            const container =
              link.closest(".hirer-card__hirer-information") ||
              link.closest("[class*='hiring-team']") ||
              link.parentElement?.parentElement;
            if (container) {
              const headlineEl = container.querySelector(
                ".hirer-card__hirer-job-title, " +
                  ".artdeco-entity-lockup__subtitle, " +
                  ".text-body-xsmall"
              );
              if (headlineEl) {
                headline = headlineEl.textContent?.trim() || "";
                headline = headline.split("\n")[0].trim();
                headline = headline.replace(/채용공고 게시자.*$/, "").trim();
              }
            }

            // 연결 상태 추출
            let connection = "";
            const fullText = (link.textContent || "") + (container?.textContent || "");
            const connMatch = fullText.match(/(\d촌|1st|2nd|3rd)/);
            if (connMatch) connection = connMatch[1];

            if (name && name.length > 1 && name.length < 30) {
              recruiters.push({ name, headline, profileUrl, connection });
            }
          });
        }

        // 메시지 보내기 버튼 존재 여부
        const hasMessageBtn = !!detailPanel.querySelector(
          'button[aria-label*="메시지"], button[aria-label*="Message"]'
        );

        return { recruiters, hasMessageBtn };
      });

      if (recruiterInfo.recruiters.length > 0) {
        const entry = {
          ...job,
          recruiters: recruiterInfo.recruiters,
          canMessage: recruiterInfo.hasMessageBtn,
        };
        results.push(entry);

        recruiterInfo.recruiters.forEach((r) => {
          console.log(`    -> ${r.name} ${r.connection}`);
          console.log(`       ${r.profileUrl}`);
        });
      } else {
        console.log(`    -> 채용담당자 정보 없음 (스킵)`);
      }
    } catch (err) {
      console.log(`    -> 오류: ${err.message}`);
    }
  }

  await browser.close();
  return results;
}

// ── 3단계: 결과 저장 (로컬 + Google Sheets) ──
async function saveResults(results, query) {
  console.log(`\n[3/3] 결과 저장\n`);

  // 로컬 JSON 저장
  fs.writeFileSync(
    CONFIG.outputJson,
    JSON.stringify(results, null, 2),
    "utf-8"
  );

  // 요약
  const totalRecruiters = results.reduce(
    (sum, j) => sum + j.recruiters.length,
    0
  );

  console.log("=== 최종 결과 ===\n");
  console.log(`  채용담당자가 있는 공고: ${results.length}건`);
  console.log(`  총 채용담당자 수: ${totalRecruiters}명\n`);

  results.forEach((job, i) => {
    console.log(`${i + 1}. ${job.company} | ${job.jobTitle}`);
    console.log(`   ${job.url}`);
    job.recruiters.forEach((r) => {
      console.log(`   -> ${r.name} (${r.headline}) ${r.connection}`);
      console.log(`      ${r.profileUrl}`);
    });
    console.log("");
  });

  // Google Sheets 전송
  console.log("Google Sheets에 저장 중...");

  const today = new Date().toLocaleDateString("ko-KR");
  const rows = [];

  results.forEach((job) => {
    job.recruiters.forEach((rec) => {
      rows.push({
        date: today,
        query: query,
        company: job.company,
        jobTitle: job.jobTitle,
        jobUrl: job.url,
        recruiterName: rec.name,
        recruiterHeadline: rec.headline,
        profileUrl: rec.profileUrl,
      });
    });
  });

  try {
    const res = await fetch(GOOGLE_SHEET_URL, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ rows }),
      redirect: "follow",
    });

    const result = await res.json();

    if (result.success) {
      console.log(
        `  Sheets 저장 완료: ${result.added}건 추가, ${result.skipped}건 중복 스킵`
      );
    } else {
      console.log(`  Sheets 오류: ${result.error}`);
    }
  } catch (err) {
    console.log(`  Sheets 전송 실패: ${err.message}`);
    console.log("  (로컬 JSON은 정상 저장됨)");
  }

  console.log(`\nJSON: ${CONFIG.outputJson}`);
  console.log("\n완료!");
}

// ── 메인 ──
async function main() {
  const query = process.argv[2];

  if (!query) {
    console.log('사용법: node run.js "검색어"');
    console.log('예시:   node run.js "브랜드 디렉터 서울"');
    process.exit(1);
  }

  console.log("=== LinkedIn 채용담당자 수집기 ===");

  // 1단계: 검색
  const jobs = await searchJobs(query);

  if (jobs.length === 0) {
    console.log("검색 결과가 없습니다.");
    return;
  }

  // 2단계: 담당자 수집
  const results = await collectRecruiters(jobs);

  // 3단계: 저장
  await saveResults(results, query);
}

main().catch(console.error);
