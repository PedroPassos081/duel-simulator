import { notFound } from "next/navigation";
import { prisma } from "@/lib/prisma";
import { getViewer } from "@/lib/admin/admin-server";
import { GlassPanel } from "@/components/theme/PageBackdrop";
import { PostForm } from "../../PostForm";

export default async function EditPostPage({ params }: { params: { id: string } }) {
  const viewer = await getViewer();
  if (!viewer?.isAdmin) notFound();

  const post = await prisma.newsPost.findUnique({ where: { id: params.id } });
  if (!post) notFound();

  return (
    <GlassPanel className="max-w-3xl">
      <h1 className="mb-6 text-3xl font-bold tracking-tight text-zinc-100">Editar publicação</h1>
      <PostForm
        postId={post.id}
        initial={{
          type: post.type as "news" | "notice" | "tournament",
          title: post.title,
          summary: post.summary ?? "",
          content: post.content,
          imageUrl: post.imageUrl ?? "",
          pinned: post.pinned,
        }}
      />
    </GlassPanel>
  );
}
