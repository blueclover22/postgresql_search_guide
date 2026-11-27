import { readGuideFile } from "@/lib/guide";

// docs/guide 의 HTML·CSS·JS 를 원본 그대로 응답한다 (파일을 직접 열었을 때와 같은 화면)
const CONTENT_TYPES: Record<string, string> = {
  html: "text/html; charset=utf-8",
  css: "text/css; charset=utf-8",
  js: "text/javascript; charset=utf-8",
};

export async function GET(_request: Request, { params }: RouteContext<"/guide/[file]">) {
  const { file } = await params;
  const content = readGuideFile(file);
  if (content === null) {
    return new Response("Not Found", { status: 404, headers: { "Content-Type": "text/plain; charset=utf-8" } });
  }
  const extension = file.slice(file.lastIndexOf(".") + 1);
  return new Response(content, { headers: { "Content-Type": CONTENT_TYPES[extension] } });
}
