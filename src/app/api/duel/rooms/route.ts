import { resumableRoom } from "@/lib/duel/presence";
import { NextResponse } from "next/server";
import { auth } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { validateDeck } from "@/lib/validate-deck";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
  const userId = (await auth())?.user?.id;
  if (!userId) return NextResponse.json({ error: "Não autorizado." }, { status: 401 });
  return NextResponse.json({ roomId: await resumableRoom(userId) }, {
    headers: { "Cache-Control": "no-store" },
  });
}

export async function POST() {
  const session = await auth();
  const userId = session?.user?.id;
  if (!userId) {
    return NextResponse.json({ error: "Não autorizado." }, { status: 401 });
  }

  const existing = await resumableRoom(userId);
  if (existing) return NextResponse.json({ roomId: existing });

  const deck = await prisma.deck.findFirst({
    where: { userId, isEquipped: true },
    include: { cards: true },
  });
  if (!deck) {
    return NextResponse.json(
      { error: "Equipe um deck antes de procurar um duelo." },
      { status: 400 }
    );
  }

  const [banlist, ownerships] = await Promise.all([
    prisma.banlistEntry.findMany({ where: { format: deck.format } }),
    prisma.userCardOwnership.findMany({ where: { userId } }),
  ]);
  const issues = validateDeck(
    deck.cards.map((card) => ({
      cardId: card.cardId,
      section: card.section as "main" | "extra" | "side",
      quantity: card.quantity,
    })),
    banlist.map((entry) => ({
      cardId: entry.cardId,
      status: entry.status as "forbidden" | "limited" | "semi-limited" | "unlimited",
    })),
    ownerships.map((entry) => ({
      cardId: entry.cardId,
      quantity: entry.quantity,
    }))
  );
  const errors = issues.filter((issue) => issue.level === "error");
  if (errors.length) {
    return NextResponse.json(
      { error: "O deck equipado é inválido.", issues: errors },
      { status: 400 }
    );
  }

  const room = await prisma.$transaction(async (tx) => {
    // Uma nova busca substitui qualquer fila antiga desta conta.
    const ownWaitingRooms = await tx.match.findMany({
      where: {
        status: "waiting",
        players: { some: { userId } },
      },
      include: { players: true },
    });
    for (const staleRoom of ownWaitingRooms) {
      if (staleRoom.players.length !== 1) continue;
      await tx.matchPlayer.deleteMany({ where: { matchId: staleRoom.id } });
      await tx.match.delete({ where: { id: staleRoom.id } });
    }

    const activeSince = new Date(Date.now() - 5_000);
    const waiting = await tx.match.findFirst({
      where: {
        status: "waiting",
        format: deck.format,
        players: {
          none: { userId },
          some: { lastSeenAt: { gte: activeSince } },
        },
      },
      orderBy: { createdAt: "asc" },
      include: { players: true },
    });

    if (waiting && waiting.players.length === 1) {
      await tx.matchPlayer.create({
        data: {
          matchId: waiting.id,
          userId,
          deckId: deck.id,
          lastSeenAt: new Date(),
        },
      });
      // Quem caiu num duelo pelo lobby sai da fila do Random (salas Slifer/Obelisco)
      await tx.matchQueueEntry.deleteMany({
        where: { userId: { in: [userId, waiting.players[0].userId] } },
      });
      return tx.match.update({
        where: { id: waiting.id },
        data: {
          status: "rps",
          currentPhase: "rps",
          rpsDeadline: new Date(Date.now() + 15_000),
        },
        include: { players: true },
      });
    }

    return tx.match.create({
      data: {
        format: deck.format,
        players: {
          create: { userId, deckId: deck.id, lastSeenAt: new Date() },
        },
      },
      include: { players: true },
    });
  });

  return NextResponse.json({
    roomId: room.id,
    status: room.status,
    playerCount: room.players.length,
  });
}
