/**
 * LinkedIn 채용공고 자동 수집기
 * - 기존 Chrome 프로필 사용 (로그인 불필요)
 * - 평일: 50건 / 전날이 주말·공휴일이면: 100건
 * - 중복 기준: 담당자프로필URL이 동일하면 수집하지 않음
 *
 * 수동 실행: node auto.js
 * 자동 실행: Windows 작업 스케줄러로 평일 실행
 */

import { chromium } from "playwright";
import { execSync } from "child_process";
import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";
import os from "os";

const __dirname = path.dirname(fileURLToPath(import.meta.url));

const GOOGLE_SHEET_URL =
  process.env.GOOGLE_SHEET_WEBHOOK_URL ||
  "https://script.google.com/macros/s/YOUR_GAS_DEPLOYMENT_ID/exec";

const CONFIG = {
  visitDelay: 3000,
  outputJson: path.join(__dirname, "auto-results.json"),
  // Edge 유저 데이터 경로 (기존 로그인 세션 사용)
  edgeUserDataDir: path.join(
    os.homedir(),
    "AppData",
    "Local",
    "Microsoft",
    "Edge",
    "User Data"
  ),
};

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function log(msg) {
  const time = new Date().toLocaleTimeString("ko-KR");
  console.log(`[${time}] ${msg}`);
}

function getMaxJobs() {
  const count = 100;
  log(`  수집 목표: ${count}건`);
  return count;
}

// 현재 페이지에서 채용공고 URL 수집
async function collectJobLinksFromPage(page) {
  return page.evaluate(() => {
    const links = [];
    const seen = new Set();

    const selectors = [
      "a[href*='/jobs/view/']",
      ".job-card-container a[href*='/jobs/']",
      ".jobs-job-board-list__item a[href*='/jobs/view/']",
    ];

    for (const selector of selectors) {
      const anchors = document.querySelectorAll(selector);
      for (const a of anchors) {
        const url = a.href?.split("?")[0];
        if (url && url.includes("/jobs/view/") && !seen.has(url)) {
          seen.add(url);
          links.push(url);
        }
      }
    }

    return links;
  });
}

// 검색 지역 설정
const SEARCH_REGIONS = [
  {
    name: "서울",
    url: "https://www.linkedin.com/jobs/search/?location=%EC%84%9C%EC%9A%B8%2C%20%EB%8C%80%ED%95%9C%EB%AF%BC%EA%B5%AD&geoId=105149562&f_TPR=r86400&sortBy=DD",
  },
];

// ── 1단계: LinkedIn 채용공고에서 URL 수집 (건수 기반, 스크롤+페이지 이동) ──
async function getLatestJobs(page, maxJobs, region) {
  log(`[수집] ${region.name} 지역 / 24시간 이내 채용공고 검색...`);

  await page.goto(region.url, {
    waitUntil: "domcontentloaded",
    timeout: 30000,
  });
  await sleep(3000);

  const allJobLinks = [];
  const seenUrls = new Set();
  let currentPage = 1;
  const maxPageAttempts = 10; // 무한 루프 방지

  while (allJobLinks.length < maxJobs && currentPage <= maxPageAttempts) {
    log(`  ${currentPage}페이지 수집 중... (현재 ${allJobLinks.length}/${maxJobs}건)`);

    // 현재 페이지의 모든 공고가 로드되도록 스크롤 (마우스 휠 + keyboard End)
    // 좌측 목록 영역 위에 마우스를 올린 후 휠 스크롤
    const listArea = await page.$(".jobs-search-results-list, .scaffold-layout__list, [class*='jobs-search-results']");
    if (listArea) {
      const box = await listArea.boundingBox();
      if (box) {
        // 목록 영역 중앙에 마우스 이동
        await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
      }
    }
    for (let i = 0; i < 10; i++) {
      await page.mouse.wheel(0, 600);
      await sleep(500);
    }
    // End 키로 목록 끝까지 스크롤
    await page.keyboard.press("End");
    await sleep(1000);

    // 현재 페이지의 공고 URL 수집
    const pageLinks = await collectJobLinksFromPage(page);
    let newCount = 0;
    for (const url of pageLinks) {
      if (!seenUrls.has(url)) {
        seenUrls.add(url);
        allJobLinks.push(url);
        newCount++;
      }
    }
    log(`  ${currentPage}페이지: ${newCount}건 새로 수집 (누적 ${allJobLinks.length}건)`);

    // 목표 달성 시 종료
    if (allJobLinks.length >= maxJobs) {
      break;
    }

    // 새로 수집된 게 0건이면 더 이상 공고가 없음
    if (newCount === 0) {
      log(`  더 이상 새 공고가 없습니다. ${allJobLinks.length}건으로 종료.`);
      break;
    }

    // 다음 페이지로 이동
    const nextClicked = await page.evaluate(() => {
      // 방법1: "다음" / "Next" 버튼
      const nextSelectors = [
        "button[aria-label*='다음']",
        "button[aria-label*='Next']",
        ".artdeco-pagination__button--next",
      ];
      for (const sel of nextSelectors) {
        const btn = document.querySelector(sel);
        if (btn && !btn.disabled) {
          btn.click();
          return "next";
        }
      }

      // 방법2: 페이지 번호 버튼 중 현재 선택되지 않은 다음 번호
      const allPageBtns = document.querySelectorAll(
        ".artdeco-pagination__pages li button, " +
        "li[data-test-pagination-page-btn] button"
      );
      let foundCurrent = false;
      for (const btn of allPageBtns) {
        if (btn.getAttribute("aria-current") === "true" ||
            btn.closest("li")?.classList?.contains("active") ||
            btn.closest("li")?.getAttribute("data-test-pagination-page-btn")?.includes("active")) {
          foundCurrent = true;
          continue;
        }
        if (foundCurrent) {
          btn.click();
          return "page-num";
        }
      }

      return null;
    });

    if (!nextClicked) {
      log(`  다음 페이지 버튼을 찾지 못했습니다. ${allJobLinks.length}건으로 종료.`);
      break;
    }

    log(`  다음 페이지로 이동 (${nextClicked})...`);
    await sleep(3000);
    currentPage++;
  }

  // 목표 건수로 자르기
  const finalLinks = allJobLinks.slice(0, maxJobs);
  log(`  총 ${finalLinks.length}개 채용공고 URL 수집 완료`);
  return finalLinks;
}

// ── 2단계: 각 공고 방문하여 정보 + 채용담당자 수집 ──
async function visitJobs(page, jobUrls) {
  log(`[2/3] ${jobUrls.length}개 공고에서 채용담당자 수집 중...`);

  const results = [];

  for (let i = 0; i < jobUrls.length; i++) {
    try {
      await page.goto(jobUrls[i], {
        waitUntil: "domcontentloaded",
        timeout: 15000,
      });
      await sleep(CONFIG.visitDelay);

      const jobData = await page.evaluate(() => {
        // 직무명 추출
        const titleEl =
          document.querySelector(
            ".job-details-jobs-unified-top-card__job-title a"
          ) ||
          document.querySelector(
            ".job-details-jobs-unified-top-card__job-title"
          ) ||
          document.querySelector("h1 a") ||
          document.querySelector("h1") ||
          document.querySelector("h2.t-24");

        // 회사명 추출 - 다양한 셀렉터로 시도
        const companySelectors = [
          ".job-details-jobs-unified-top-card__company-name a",
          ".job-details-jobs-unified-top-card__company-name",
          ".job-details-jobs-unified-top-card__primary-description-container a",
          ".jobs-unified-top-card__company-name a",
          ".jobs-unified-top-card__company-name",
          ".jobs-unified-top-card__subtitle-primary-grouping a",
          "a[href*='/company/']",
          ".topcard__org-name-link",
          ".top-card-layout__card a[data-tracking-control-name*='company']",
        ];

        let company = "";
        for (const sel of companySelectors) {
          const el = document.querySelector(sel);
          if (el) {
            const text = el.textContent?.trim();
            if (text && text.length > 0 && text.length < 100) {
              company = text;
              break;
            }
          }
        }

        // 위 셀렉터로 못찾으면, top-card 영역에서 회사 링크 찾기
        if (!company) {
          const topCard =
            document.querySelector("[class*='top-card']") ||
            document.querySelector("[class*='topcard']") ||
            document.querySelector("[class*='unified-top-card']");
          if (topCard) {
            const companyLink = topCard.querySelector("a[href*='/company/']");
            if (companyLink) {
              company = companyLink.textContent?.trim() || "";
            }
          }
        }

        const jobTitle = titleEl?.textContent?.trim() || "";

        const recruiters = [];
        const detailPanel =
          document.querySelector(".jobs-search__job-details") ||
          document.querySelector(".scaffold-layout__detail") ||
          document.querySelector(".job-view-layout") ||
          document.body;

        const sections = Array.from(
          detailPanel.querySelectorAll("section, div")
        );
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

            let name = "";
            const strongEl = link.querySelector("strong");
            if (strongEl) {
              name = strongEl.textContent?.trim() || "";
            } else {
              for (const node of link.childNodes) {
                if (node.nodeType === 3) {
                  const t = node.textContent?.trim();
                  if (t) {
                    name = t;
                    break;
                  }
                }
              }
              if (!name) name = link.textContent?.trim() || "";
            }
            name = name.split("•")[0].split("·")[0].split("\n")[0].trim();
            name = name
              .replace(/메시지$/, "")
              .replace(/아는 사람$/, "")
              .replace(/팔로우$/, "")
              .trim();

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

            let connection = "";
            const fullText =
              (link.textContent || "") + (container?.textContent || "");
            const connMatch = fullText.match(/(\d촌|1st|2nd|3rd)/);
            if (connMatch) connection = connMatch[1];

            if (name && name.length > 1 && name.length < 30) {
              recruiters.push({ name, headline, profileUrl, connection });
            }
          });
        }

        return { jobTitle, company, recruiters };
      });

      if (jobData.recruiters.length > 0) {
        results.push({
          ...jobData,
          url: jobUrls[i],
        });
        log(
          `  [${i + 1}/${jobUrls.length}] ${jobData.company} | ${jobData.jobTitle}`
        );
        jobData.recruiters.forEach((r) => {
          log(`    -> ${r.name} (${r.connection})`);
        });
      } else {
        log(
          `  [${i + 1}/${jobUrls.length}] ${jobData.company || "?"} | ${jobData.jobTitle || "?"} (담당자 없음)`
        );
      }
    } catch (err) {
      log(`  [${i + 1}/${jobUrls.length}] 오류: ${err.message}`);
    }
  }

  return results;
}

// ── 3단계: Google Sheets 저장 ──
async function saveToSheets(results) {
  log("[3/3] Google Sheets 저장 중...");

  const today = new Date().toLocaleDateString("ko-KR");
  const rows = [];

  results.forEach((job) => {
    job.recruiters.forEach((rec) => {
      rows.push({
        date: today,
        query: "자동수집(추천공고)",
        company: job.company,
        jobTitle: job.jobTitle,
        jobUrl: job.url,
        recruiterName: rec.name,
        recruiterHeadline: rec.headline,
        profileUrl: rec.profileUrl,
      });
    });
  });

  if (rows.length === 0) {
    log("  저장할 데이터가 없습니다.");
    return;
  }

  fs.writeFileSync(
    CONFIG.outputJson,
    JSON.stringify(results, null, 2),
    "utf-8"
  );

  try {
    const res = await fetch(GOOGLE_SHEET_URL, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ rows }),
      redirect: "follow",
    });

    const result = await res.json();

    if (result.success) {
      log(
        `  Sheets 저장 완료: ${result.added}건 추가, ${result.skipped}건 중복 스킵`
      );
    } else {
      log(`  Sheets 오류: ${result.error}`);
    }
  } catch (err) {
    log(`  Sheets 전송 실패: ${err.message} (로컬 JSON은 저장됨)`);
  }
}

// Edge 백그라운드 프로세스 종료 (시작 부스트 대응: 2회 종료)
async function killEdgeCompletely() {
  for (let attempt = 1; attempt <= 3; attempt++) {
    try {
      execSync("taskkill /f /im msedge.exe /t", {
        stdio: "ignore",
        shell: "cmd.exe",
      });
      log(`  Edge 프로세스 종료 (${attempt}차)`);
    } catch {
      // Edge가 실행 중이 아니면 무시
    }
    await sleep(2000);
  }
  // 시작 부스트가 재실행하는 시간 대기
  await sleep(3000);
  // 마지막으로 다시 한번 정리
  try {
    execSync("taskkill /f /im msedge.exe /t", {
      stdio: "ignore",
      shell: "cmd.exe",
    });
    log("  Edge 최종 정리 완료");
  } catch {}
  await sleep(2000);
}

// ── 메인 ──
async function main() {
  log("=== LinkedIn 채용공고 자동 수집 시작 ===");

  const maxJobs = getMaxJobs();

  // Edge 백그라운드 프로세스 완전 정리 (시작 부스트 대응)
  await killEdgeCompletely();

  let context;
  try {
    context = await chromium.launchPersistentContext(
      CONFIG.edgeUserDataDir,
      {
        headless: false,
        channel: "msedge",
        args: ["--profile-directory=Default"],
        viewport: { width: 1280, height: 900 },
        locale: "ko-KR",
      }
    );
  } catch (err) {
    log("Edge 프로필 로드 실패.");
    log(`오류: ${err.message}`);
    process.exit(1);
  }

  const page = context.pages()[0] || (await context.newPage());

  try {
    // 먼저 로그인 확인
    await page.goto("https://www.linkedin.com/jobs/", {
      waitUntil: "domcontentloaded",
      timeout: 30000,
    });
    await sleep(2000);

    if (page.url().includes("/login") || page.url().includes("/authwall")) {
      log("로그인이 필요합니다. Edge에서 LinkedIn에 먼저 로그인해주세요.");
      await context.close();
      return;
    }

    let allResults = [];

    // 서울 → 경기도 순차 수집
    for (const region of SEARCH_REGIONS) {
      log(`\n=== ${region.name} 지역 수집 시작 (${maxJobs}건) ===`);
      const jobUrls = await getLatestJobs(page, maxJobs, region);

      if (jobUrls.length === 0) {
        log(`  ${region.name}: 채용공고를 찾지 못했습니다.`);
        continue;
      }

      const results = await visitJobs(page, jobUrls);
      allResults = allResults.concat(results);
      log(`  ${region.name}: ${results.length}건 공고 수집 완료`);
    }

    if (allResults.length > 0) {
      await saveToSheets(allResults);
    }

    const total = allResults.reduce((s, j) => s + j.recruiters.length, 0);
    log(`\n=== 완료: ${allResults.length}건 공고, ${total}명 담당자 수집 ===`);
  } catch (err) {
    log(`실행 오류: ${err.message}`);
  }

  await context.close();
}

main().catch(console.error);
