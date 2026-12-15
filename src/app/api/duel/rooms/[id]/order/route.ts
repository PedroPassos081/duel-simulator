import { withRoomLock } from "@/lib/duel/room-lock";
import { NextResponse } from "next/server";
import { randomInt } from "node:crypto";
import { z } from "zod";
import { auth } from "@/lib/auth/auth";
import { prisma } from "@/lib/prisma";
import type { DuelPlayerState } from "@/lib/duel/game-state";
import { createOcgDuelSession } from "@/lib/duel/ocgcore-session";
import { checkClockTimeout, syncClock } from "@/lib/duel/clock";

const schema = z.object({ goFirst: z.boolean() });

function shuffle(cards: number[]) {
  const result = [...cards];
  for (let index = result.length - 1; index > 0; index -= 1) {
    const target = randomInt(index + 1);
    [result[index], result[target]] = [result[target], result[index]];
  }
  return result;
}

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
    return NextResponse.json({ error: "Ordem inválida." }, { status: 400 });
  }

  const participant = await prisma.matchPlayer.findUnique({
    where: { matchId_userId: { matchId: params.id, userId } }, select: { id: true },
  });
  if (!participant) return NextResponse.json({ error: "Sala não encontrada." }, { status: 404 });
  if (await checkClockTimeout(params.id)) {
    return NextResponse.json({ error: "O tempo acabou." }, { status: 409 });
  }
  const room = await prisma.match.findFirst({
    where: { id: params.id, status: "choosing", rpsWinnerId: userId },
    include: { players: true },
  });
  if (!room || room.players.length !== 2) {
    return NextResponse.json(
      { error: "Somente o vencedor pode escolher a ordem." },
      { status: 403 }
    );
  }
  const opponent = room.players.find((player) => player.userId !== userId)!;
  const firstPlayerId = parsed.data.goFirst ? userId : opponent.userId;
  const decks = await prisma.deck.findMany({
    where: { id: { in: room.players.map((player) => player.deckId) } },
    include: { cards: true },
  });
  const deckById = new Map(decks.map((deck) => [deck.id, deck]));
  const enginePlayers: Record<
    string,
    DuelPlayerState
  > = {};
  const ocgDecks: Record<string, { main: number[]; extra: number[] }> = {};

  for (const player of room.players) {
    const deck = deckById.get(player.deckId);
    if (!deck) {
      return NextResponse.json(
        { error: "O deck de um dos jogadores não foi encontrado." },
        { status: 409 }
      );
    }
    const expand = (section: string) =>
      deck.cards
        .filter((entry) => entry.section === section)
        .flatMap((entry) =>
          Array.from({ length: entry.quantity }, () => entry.cardId)
        );
    const main = shuffle(expand("main"));
    const extra = shuffle(expand("extra"));
    ocgDecks[player.userId] = { main: [...main], extra: [...extra] };
    enginePlayers[player.userId] = {
      hand: main.splice(0, 5),
      deck: main,
      extra,
      monsters: [],
      spellTraps: [],
      graveyard: [],
      banished: [],
      lifePoints: 8_000,
      normalSummoned: false,
    };
  }

  await prisma.match.update({
    where: { id: room.id },
    data: {
      status: "active",
      startedAt: new Date(),
      currentTurn: 1,
      // O primeiro jogador não compra no turno 1 e o OCGCore já processa
      // Draw/Standby automaticamente até a primeira decisão real (Main
      // Phase 1) em createOcgDuelSession. Começar direto em "main1" evita
      // dois cliques em "Próxima fase" que não fazem nada no motor.
      currentPhase: "main1",
      firstPlayerId,
      engineState: {
        players: enginePlayers,
        turnPlayerId: firstPlayerId,
        turn: 1,
      },
    },
  });

  let ocgCore = null;
  try {
    ocgCore = await createOcgDuelSession({
      matchId: room.id,
      firstPlayerId,
      secondPlayerId:
        room.players.find((player) => player.userId !== firstPlayerId)!.userId,
      decks: ocgDecks,
    });
  } catch (error) {
    console.error(`Falha ao iniciar OCGCore na sala ${room.id}:`, error);
  }

  // O duelo começou: o tempo passa a correr para quem joga primeiro
  await syncClock(room.id).catch((err) => console.error("[clock]", room.id, err));
  return NextResponse.json({ status: "active", firstPlayerId, ocgCore });

  });
}
