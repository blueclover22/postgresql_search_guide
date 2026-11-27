import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";

// pnpm dev / build / start 는 web/ 에서 실행하므로 docs/guide 는 한 단계 위에 있다
const GUIDE_DIR = path.join(process.cwd(), "..", "docs", "guide");
const SLUG_PATTERN = /^[a-z0-9-]+$/;

// 동기 읽기: Cache Components 환경에서 빌드 시 정적 프리렌더에 포함된다
export function listGuides(): string[] {
  return readdirSync(GUIDE_DIR)
    .filter((file) => file.endsWith(".md"))
    .map((file) => file.slice(0, -".md".length))
    .filter((slug) => SLUG_PATTERN.test(slug))
    .sort();
}

// slug 가 형식에 맞지 않거나 파일이 없으면 null
export function readGuide(slug: string): string | null {
  if (!SLUG_PATTERN.test(slug)) return null;
  try {
    return readFileSync(path.join(GUIDE_DIR, `${slug}.md`), "utf8");
  } catch {
    return null;
  }
}
