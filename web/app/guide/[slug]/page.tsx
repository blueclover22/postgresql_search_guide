import Link from "next/link";
import { notFound } from "next/navigation";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import { listGuides, readGuide } from "@/lib/guide";

// 목록에 없는 slug 도 응답 전에 렌더를 끝내야 notFound() 가 404 상태 코드로 나간다
export const ensureStatic = "navigation";

export function generateStaticParams() {
  return listGuides().map((slug) => ({ slug }));
}

export default async function GuidePage({ params }: PageProps<"/guide/[slug]">) {
  const { slug } = await params;
  const content = readGuide(slug);
  if (content === null) notFound();

  return (
    <main className="mx-auto w-full max-w-3xl px-6 py-12">
      <Link href="/" className="text-sm text-blue-600 underline">
        ← 홈으로
      </Link>
      <article className="mt-6 space-y-4 leading-7 [&_code]:font-mono [&_code]:text-sm [&_h1]:text-3xl [&_h1]:font-semibold [&_h2]:mt-8 [&_h2]:text-xl [&_h2]:font-semibold [&_li]:ml-6 [&_ol]:list-decimal [&_pre]:overflow-x-auto [&_pre]:rounded [&_pre]:bg-zinc-100 dark:[&_pre]:bg-zinc-900 [&_pre]:p-4 [&_table]:border-collapse [&_td]:border [&_td]:px-2 [&_th]:border [&_th]:px-2 [&_ul]:list-disc [&_blockquote]:border-l-4 [&_blockquote]:pl-4 [&_a]:text-blue-600 [&_a]:underline">
        <ReactMarkdown remarkPlugins={[remarkGfm]}>{content}</ReactMarkdown>
      </article>
    </main>
  );
}
