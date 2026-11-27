import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";

// pnpm dev / build / start 는 web/ 에서 실행하므로 docs/guide 는 한 단계 위에 있다
const GUIDE_DIR = path.join(process.cwd(), "..", "docs", "guide");
// 하위 경로(../ 등)를 막기 위해 파일 이름 형식을 고정한다
const FILE_PATTERN = /^[a-z0-9-]+\.(html|css|js)$/;
const TITLE_PATTERN = /<title>([^<]*)<\/title>/i;

export type GuideEntry = { file: string; title: string };

// 동기 읽기: Cache Components 환경에서 빌드 시 정적 프리렌더에 포함된다
export function listGuides(): GuideEntry[] {
  return readdirSync(GUIDE_DIR)
    .filter((file) => file.endsWith(".html") && FILE_PATTERN.test(file))
    .sort()
    .map((file) => {
      const html = readFileSync(path.join(GUIDE_DIR, file), "utf8");
      return { file, title: TITLE_PATTERN.exec(html)?.[1].trim() || file };
    });
}

// 파일 이름이 형식에 맞지 않거나 파일이 없으면 null
export function readGuideFile(file: string): string | null {
  if (!FILE_PATTERN.test(file)) return null;
  try {
    return readFileSync(path.join(GUIDE_DIR, file), "utf8");
  } catch {
    return null;
  }
}
