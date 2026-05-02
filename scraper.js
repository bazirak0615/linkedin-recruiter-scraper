/**
 * LinkedIn 채용공고 크롤러
 * - "채용팀 살펴보기" 섹션이 있는 공고만 필터링
 * - 수집: 회사명, 공고명, 채용담당자 LinkedIn 프로필 링크
 *
 * 사용법:
 *   1. npm install
 *   2. npx playwright install chromium
 *   3. node scraper.js
 */

import { chromium } from "playwright";
import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";
import readline from "readline";

const __dirname = path.dirname(fileURLToPath(import.meta.url));

// ── 설정 ──────────────────────────────────────────
const CONFIG = {
  // LinkedIn 채용공고 검색 URL (로그인 후 리다이렉트됨)
  // 원하는 검색 조건으로 LinkedIn에서 검색 후 URL을 복사해서 붙여넣기
  searchUrl: "", // 실행 시 입력받음

  // 최대 스크롤 횟수 (한 번에 약 25개 공고 로드, 10회 = ~250개)
  maxScrolls: 10,

  // 결과 저장 파일
  outputFile: path.join(__dirname, "results.json"),
  outputCsv: path.join(__dirname, "results.csv"),
};

// ── 유틸 ──────────────────────────────────────────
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

// 사람처럼 자연스러운 랜덤 딜레이 (봇 탐지 방지)
function humanDelay(minMs = 1000, maxMs = 3000) {
  const delay = Math.floor(Math.random() * (maxMs - minMs + 1)) + minMs;
  return sleep(delay);
}

function toCsv(results) {
  const header = "회사명,공고명,공고URL,담당자이름,담당자직함,담당자프로필URL";
  const rows = results.map((r) => {
    if (r.recruiters.length === 0) return "";
    return r.recruiters
      .map(
        (rec) =>
          `"${r.company.replace(/"/g, '""')}","${r.jobTitle.replace(/"/g, '""')}","${r.jobUrl}","${rec.name.replace(/"/g, '""')}","${rec.headline.replace(/"/g, '""')}","${rec.profileUrl}"`
      )
      .join("\n");
  });
  return [header, ...rows.filter(Boolean)].join("\n");
}

// ── 메인 ──────────────────────────────────────────
async function main() {
  console.log("=== LinkedIn 채용공고 크롤러 ===\n");

  // 브라우저를 사용자가 볼 수 있게 실행 (headful)
  const browser = await chromium.launch({
    headless: false,
  });

  try {
  const context = await browser.newContext({
    viewport: { width: 1280, height: 900 },
    locale: "ko-KR",
  });

  const page = await context.newPage();

  // ── 1단계: LinkedIn 로그인 ──
  console.log("[1/4] LinkedIn 로그인 페이지로 이동합니다...");
  await page.goto("https://www.linkedin.com/login");

  console.log("\n╔══════════════════════════════════════════════╗");
  console.log("║  브라우저에서 LinkedIn에 직접 로그인하세요.  ║");
  console.log("║  로그인 완료 후 여기서 Enter를 눌러주세요.   ║");
  console.log("╚══════════════════════════════════════════════╝\n");

  await askQuestion("로그인 완료 후 Enter: ");

  // 로그인 확인
  await page.waitForTimeout(2000);
  const currentUrl = page.url();
  if (currentUrl.includes("/login")) {
    console.log("⚠ 아직 로그인 페이지에 있습니다. 로그인을 완료해주세요.");
    await askQuestion("로그인 완료 후 Enter: ");
  }

  console.log("✓ 로그인 확인됨\n");

  // ── 2단계: 검색 URL 입력 ──
  console.log("[2/4] 채용공고 검색");
  console.log(
    '  LinkedIn에서 원하는 조건으로 "채용공고"를 검색한 뒤 URL을 복사해주세요.'
  );
  console.log(
    '  예: https://www.linkedin.com/jobs/search/?keywords=마케팅&location=서울\n'
  );
  console.log(
    '  또는 "추천 채용공고" 페이지를 사용하려면 그냥 Enter를 누르세요.\n'
  );

  const searchUrl = await askQuestion("검색 URL (또는 Enter로 추천공고): ");

  const targetUrl = searchUrl || "https://www.linkedin.com/jobs/";

  console.log(`\n→ 이동: ${targetUrl}\n`);
  await page.goto(targetUrl, { waitUntil: "domcontentloaded" });
  await page.waitForTimeout(3000);

  // ── 3단계: 공고 목록 수집 ──
  console.log("[3/4] 채용공고 목록을 수집합니다...\n");

  // 스크롤하여 더 많은 공고 로드
  const jobListContainer = await page.$(".jobs-search-results-list");
  if (jobListContainer) {
    for (let i = 0; i < CONFIG.maxScrolls; i++) {
      await jobListContainer.evaluate((el) =>
        el.scrollTo(0, el.scrollHeight)
      );
      await humanDelay(1500, 3000);
      console.log(`  스크롤 ${i + 1}/${CONFIG.maxScrolls}`);
    }
  }

  // 공고 카드 수집
  const jobCards = await page.$$(".job-card-container, .jobs-search-results__list-item, [data-job-id]");
  console.log(`\n  총 ${jobCards.length}개 공고 발견\n`);

  if (jobCards.length === 0) {
    console.log("공고를 찾을 수 없습니다. 페이지 구조가 변경되었을 수 있습니다.");
    console.log("현재 URL:", page.url());

    // 디버깅: 페이지 스크린샷 저장
    await page.screenshot({
      path: path.join(__dirname, "debug-screenshot.png"),
    });
    console.log("debug-screenshot.png 저장됨 (디버깅용)");

    await browser.close();
    return;
  }

  // ── 4단계: 각 공고 상세 확인 ──
  console.log("[4/4] 각 공고의 채용담당자 정보를 확인합니다...\n");

  const results = [];
  let withRecruiter = 0;
  let withoutRecruiter = 0;

  // 봇 탐지 방지: 다음 휴식까지 처리할 공고 수 (30~50건 랜덤)
  let nextBreakAt = Math.floor(Math.random() * 21) + 30;

  for (let i = 0; i < jobCards.length; i++) {
    // 주기적 휴식 (매 30~50건마다 5~10초 대기)
    if (i > 0 && i >= nextBreakAt) {
      const breakSec = Math.floor(Math.random() * 6) + 5;
      console.log(`\n  [휴식] ${breakSec}초 대기 중... (봇 탐지 방지)\n`);
      await sleep(breakSec * 1000);
      nextBreakAt = i + Math.floor(Math.random() * 21) + 30;
    }

    try {
      // 공고 클릭
      const card = jobCards[i];
      await card.scrollIntoViewIfNeeded();
      await card.click();

      // 상세 패널 로딩 대기 (고정 sleep 대신 조건부 대기)
      await page.waitForSelector(
        '.job-details-jobs-unified-top-card__job-title, .jobs-unified-top-card__job-title, h2.t-24',
        { timeout: 5000 }
      ).catch(() => {});
      await humanDelay(800, 2000);

      // 공고 정보 추출
      const jobInfo = await page.evaluate(() => {
        const titleEl =
          document.querySelector(".job-details-jobs-unified-top-card__job-title a") ||
          document.querySelector(".jobs-unified-top-card__job-title a") ||
          document.querySelector(".t-24.job-details-jobs-unified-top-card__job-title") ||
          document.querySelector("h1 a") ||
          document.querySelector("h2.t-24");

        const companyEl =
          document.querySelector(".job-details-jobs-unified-top-card__company-name a") ||
          document.querySelector(".jobs-unified-top-card__company-name a") ||
          document.querySelector(".job-details-jobs-unified-top-card__company-name");

        const jobTitle = titleEl?.textContent?.trim() || "제목 없음";
        const company = companyEl?.textContent?.trim() || "회사명 없음";
        const jobUrl = titleEl?.href || window.location.href;

        // 채용팀 살펴보기 섹션 찾기
        // "채용팀 살펴보기" 또는 "Meet the hiring team" 텍스트가 있는 섹션
        const allSections = document.querySelectorAll(
          ".job-details-jobs-unified-top-card__hiring-team, " +
          "[class*='hiring-team'], " +
          ".jobs-poster__container"
        );

        const recruiters = [];

        // 방법 1: hiring team 섹션에서 찾기
        allSections.forEach((section) => {
          const links = section.querySelectorAll("a[href*='/in/']");
          links.forEach((link) => {
            const name =
              link.querySelector(".hiring-team-member-name, .text-body-small-open") ?.textContent?.trim() ||
              link.textContent?.trim() ||
              "";
            const headline =
              section.querySelector(".hiring-team-member-headline, .text-body-xsmall")?.textContent?.trim() || "";
            if (name && link.href) {
              recruiters.push({
                name: name.split("\n")[0].trim(),
                headline,
                profileUrl: link.href.split("?")[0],
              });
            }
          });
        });

        // 방법 2: 상세 패널에서 "채용팀 살펴보기" 텍스트 근처 프로필 링크 찾기
        if (recruiters.length === 0) {
          const detailArea = document.querySelector(
            '.scaffold-layout__detail, .jobs-search__job-details, .job-details-module'
          );
          const searchText = (detailArea || document.body).innerText;
          const hasHiringTeam =
            searchText.includes("채용팀 살펴보기") ||
            searchText.includes("Meet the hiring team") ||
            searchText.includes("채용공고 게시자");

          if (hasHiringTeam) {
            // 모든 섹션에서 프로필 카드 찾기
            const profileCards = document.querySelectorAll(
              ".hirer-card__hirer-information a[href*='/in/'], " +
              ".job-details-jobs-unified-top-card__hiring-team-member a[href*='/in/'], " +
              "[data-test-hiring-team] a[href*='/in/']"
            );

            profileCards.forEach((link) => {
              const container = link.closest(
                ".hirer-card__hirer-information, " +
                ".job-details-jobs-unified-top-card__hiring-team-member, " +
                "[data-test-hiring-team]"
              ) || link.parentElement;

              const name = link.textContent?.trim() || "";
              const headline =
                container?.querySelector(
                  ".hirer-card__hirer-job-title, .text-body-xsmall"
                )?.textContent?.trim() || "";

              if (name && link.href) {
                recruiters.push({
                  name: name.split("\n")[0].trim(),
                  headline,
                  profileUrl: link.href.split("?")[0],
                });
              }
            });
          }
        }

        // 방법 3: 더 넓은 범위에서 hiring team 관련 프로필 찾기
        if (recruiters.length === 0) {
          const detailPanel = document.querySelector(
            ".jobs-search__job-details, .job-details-module, .scaffold-layout__detail"
          );
          if (detailPanel) {
            // XPath로 텍스트 포함 요소를 직접 검색 (전체 순회 방지)
            const xpathQuery = ".//section[contains(., '채용팀 살펴보기') or contains(., 'Meet the hiring team') or contains(., '채용공고 게시자')]";
            const xpathResult = document.evaluate(xpathQuery, detailPanel, null, XPathResult.FIRST_ORDERED_NODE_TYPE, null);
            const hiringSection = xpathResult.singleNodeValue;

            if (hiringSection) {
              const links = hiringSection.querySelectorAll("a[href*='/in/']");
              links.forEach((link) => {
                const name = link.textContent?.trim() || "";
                if (name && name.length < 50 && link.href) {
                  recruiters.push({
                    name: name.split("\n")[0].trim(),
                    headline: "",
                    profileUrl: link.href.split("?")[0],
                  });
                }
              });
            }
          }
        }

        return { jobTitle, company, jobUrl, recruiters };
      });

      if (jobInfo.recruiters.length > 0) {
        results.push(jobInfo);
        withRecruiter++;
        console.log(
          `  ✓ [${i + 1}/${jobCards.length}] ${jobInfo.company} - ${jobInfo.jobTitle}`
        );
        jobInfo.recruiters.forEach((r) => {
          console.log(`    → ${r.name} | ${r.profileUrl}`);
        });
      } else {
        withoutRecruiter++;
        console.log(
          `  ✗ [${i + 1}/${jobCards.length}] ${jobInfo.company} - ${jobInfo.jobTitle} (담당자 없음)`
        );
      }
    } catch (err) {
      console.log(`  ⚠ [${i + 1}/${jobCards.length}] 오류: ${err.message}`);
    }
  }

  // ── 결과 저장 ──
  console.log("\n=== 결과 ===");
  console.log(`  채용담당자 있음: ${withRecruiter}건`);
  console.log(`  채용담당자 없음: ${withoutRecruiter}건`);
  console.log(`  총: ${jobCards.length}건\n`);

  // JSON 저장
  fs.writeFileSync(CONFIG.outputFile, JSON.stringify(results, null, 2), "utf-8");
  console.log(`  JSON 저장: ${CONFIG.outputFile}`);

  // CSV 저장
  const csvContent = "\uFEFF" + toCsv(results); // BOM for Excel 한글 호환
  fs.writeFileSync(CONFIG.outputCsv, csvContent, "utf-8");
  console.log(`  CSV 저장: ${CONFIG.outputCsv}`);

  // 결과 요약 출력
  if (results.length > 0) {
    console.log("\n=== 수집된 채용담당자 목록 ===\n");
    results.forEach((r, idx) => {
      console.log(`${idx + 1}. ${r.company} | ${r.jobTitle}`);
      r.recruiters.forEach((rec) => {
        console.log(`   담당자: ${rec.name} (${rec.headline})`);
        console.log(`   프로필: ${rec.profileUrl}`);
      });
      console.log("");
    });
  }

  console.log("완료!");
  } finally {
    await browser.close();
  }
}

main().catch((err) => {
  console.error("치명적 오류:", err);
  process.exit(1);
});
