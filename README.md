# LinkedIn Recruiter Scraper — 채용담당자 직접 컨택용 데이터 수집기

LinkedIn 채용공고 중 **"채용담당자가 노출된 공고만"** 골라 회사·공고·담당자 프로필을 묶어 CSV/JSON으로 떨어뜨리는 Playwright 기반 크롤러. 사람과 유사한 랜덤 딜레이로 봇 탐지 위험을 낮추고, 본인 계정으로 헤드풀 모드로 동작한다.

자세한 기획은 [docs/기획안.md](docs/기획안.md), 단계별 설정은 [설정가이드.md](설정가이드.md) 참조.

## 핵심 기능

- "채용팀 살펴보기" 섹션 노출 공고만 자동 필터
- 회사명 / 공고명 / 공고 URL / 담당자 이름·직함·LinkedIn 프로필 추출
- 결과 동시 저장: `results.json` (프로그래밍용) + `results.csv` (Excel 한글 호환)
- 사람처럼 자연스러운 랜덤 딜레이 (1~3초) + 헤드풀 chromium
- Windows 작업 스케줄러 등록 스크립트 포함 (`setup-scheduler.bat` / `setup-scheduler.ps1`)
- 보조 도구: Google Custom Search · SERP API 기반 검색

## 빠른 시작

요구사항: **Node.js 20.6 이상** (`--env-file` 플래그 사용). 그 이하 버전은 `dotenv` 패키지를 직접 추가하거나 OS 환경변수로 export.

```bash
npm install
npx playwright install chromium

cp .env.example .env
# .env 편집 — SERP_API_KEY 등 입력

# SerpAPI + Playwright 통합 실행 (검색 → 담당자 수집 → Sheets 적재)
npm run search -- "브랜드 디렉터 서울"

# Edge 기존 프로필 기반 자동 수집
npm run auto

# 또는 환경변수 없이 대화형 모드
node scraper.js
```

`auto.js`는 본인의 Edge 브라우저 프로필을 사용해 별도 로그인 없이 동작합니다.

## 환경 변수

[`.env.example`](.env.example) 참고:

| 키 | 용도 |
|---|---|
| `SERP_API_KEY` | `run.js`, `serp-search.js` (필수) — [serpapi.com](https://serpapi.com) 무료 250회/월 |
| `GOOGLE_API_KEY`, `GOOGLE_CSE_ID` | `google-search.js` 보조 검색 |
| `GOOGLE_SHEET_WEBHOOK_URL` | Google Apps Script 자동 적재 (선택) |

```bash
cp .env.example .env
# .env 편집 후 키 입력
node --env-file=.env run.js "브랜드 디렉터 서울"
```

Node 20 미만이면 `dotenv` 등을 직접 추가하거나 OS 환경변수로 export 후 실행.

## 윤리 / 한계

- LinkedIn 이용약관 준수 — 개인 용도·소량(일 100~300건) 운영 전제
- 빠른 클릭은 계정 제한으로 이어질 수 있어 `slowMo`·`maxScrolls` 보수적 운영 권장
- 보안상 ID/PW 자동화는 의도적으로 빼두었으며, 사용자가 직접 로그인합니다
- 수집된 담당자 정보는 LinkedIn에 공개된 정보에 한정 — **무단 재배포·DB 판매 금지**

## 기술 스택

- Node.js 18+ (ESM)
- Playwright + chromium
- Google Custom Search API · SERP API (보조)

## 라이선스

개인 프로젝트 — 자유롭게 참고·재사용 가능.
