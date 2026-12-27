import { prisma } from "@/lib/prisma";

export async function heartbeat(matchId: string, userId: string) {
  const [row] = await prisma.$queryRaw<{ status: string | null }[]>`
    SELECT duel_internal.presence(${matchId}, ${userId}) AS status
  `;
  return row?.status;
}

export async function resumableRoom(userId: string) {
  const room = await prisma.match.findFirst({
    where: {
      players: { some: { userId } }, status: { in: ["active", "rps", "choosing"] },
      finishedAt: null,
    },
    orderBy: { createdAt: "desc" },
    select: { id: true },
  });
  if (!room) return null;
  const [row] = await prisma.$queryRaw<{status: string}[]>`
    SELECT duel_internal.presence(${room.id}) AS status
  `;
  return ["active", "rps", "choosing"].includes(row.status) ? room.id : null;
}
