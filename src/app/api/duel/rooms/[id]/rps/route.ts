import { withRoomLock } from "@/lib/duel/room-lock";
import { NextResponse } from "next/server";
import { z } from "zod";
import { auth } from "@/lib/auth/auth";
import { prisma } from "@/lib/prisma";
import { checkClockTimeout, syncClock } from "@/lib/duel/clock";

const schema = z.object({
  choice: z.enum(["rock", "paper", "scissors"]),
});

const beats = {
  rock: "scissors",
  paper: "rock",
  scissors: "paper",
} as const;

export async function POST(
  request: Request,
  { params }: { params: { id: string } }
) {
  return withRoomLock(params.id, async () => {
  const session = await auth();
  const userId = session?.user?.id;
  if (!userId) {
    return NextResponse.json({ error: "Não autorizado." }, { status: 401 });
  }
  const parsed = schema.safeParse(await request.json().catch(() => null).catch(() => null));
  if (!parsed.success) {
    return NextResponse.json({ error: "Escolha inválida." }, { status: 400 });
  }

  const participant = await prisma.matchPlayer.findUnique({
    where: { matchId_userId: { matchId: params.id, userId } }, select: { id: true },
  });
  if (!participant) return NextResponse.json({ error: "Sala não encontrada." }, { status: 404 });
  if (await checkClockTimeout(params.id)) {
    return NextResponse.json({ error: "O tempo acabou." }, { status: 409 });
  }
  const result = await prisma.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT 1 FROM "Match" WHERE id = ${params.id} FOR UPDATE`;
    const room = await tx.match.findFirst({
      where: { id: params.id, status: "rps", players: { some: { userId } } },
      include: { players: true },
    });
    if (
      !room ||
      room.players.length !== 2 ||
      !room.rpsDeadline ||
      room.rpsDeadline.getTime() <= Date.now()
    ) {
      return null;
    }

    await tx.matchPlayer.update({
      where: { matchId_userId: { matchId: room.id, userId } },
      data: { rpsChoice: parsed.data.choice },
    });
    const players = await tx.matchPlayer.findMany({
      where: { matchId: room.id },
    });
    if (!players.every((player) => player.rpsChoice)) {
      return { status: "rps" };
    }

    const [first, second] = players;
    if (first.rpsChoice === second.rpsChoice) {
      await tx.matchPlayer.updateMany({
        where: { matchId: room.id },
        data: { rpsChoice: null },
      });
      await tx.match.update({
        where: { id: room.id },
        data: {
          rpsRound: { increment: 1 },
          rpsDeadline: new Date(Date.now() + 15_000),
        },
      });
      return { status: "tie" };
    }

    const winner =
      beats[first.rpsChoice as keyof typeof beats] === second.rpsChoice
        ? first
        : second;
    await tx.match.update({
      where: { id: room.id },
      data: {
        status: "choosing",
        currentPhase: "choosing_order",
        rpsWinnerId: winner.userId,
        rpsDeadline: null,
      },
    });
    return { status: "choosing", winnerId: winner.userId };
  });

  if (!result) {
    return NextResponse.json(
      { error: "Sala indisponível para esta escolha." },
      { status: 409 }
    );
  }
  // Quem já escolheu para de gastar tempo; no empate, volta a correr para os dois
  await syncClock(params.id).catch((err) => console.error("[clock]", params.id, err));
  return NextResponse.json(result);

  });
}
