import { prisma } from "@/lib/prisma";

const beats = { rock: "scissors", paper: "rock", scissors: "paper" } as const;
type Choice = keyof typeof beats;

// Both polling and submission must lock the same room before reading choices.
export async function resolveRound(id: string, userId: string, round: number, choice?: Choice) {
  return prisma.$transaction(async tx => {
    const rows = await tx.$queryRaw<{id: string}[]>`
      SELECT id FROM "Match" WHERE id = ${id} AND status = 'rps'
      AND "rpsRound" = ${round} FOR UPDATE
    `;
    if (!rows.length) return null;
    const room = await tx.match.findUnique({
      where: { id },
      select: { rpsDeadline: true, players: { select: { userId: true, rpsChoice: true } } },
    });
    const me = room?.players.find(p => p.userId === userId);
    if (!room?.rpsDeadline || !me || room.players.length !== 2) return null;
    const expired = room.rpsDeadline.getTime() <= Date.now();
    if (choice && !expired && !me.rpsChoice) {
      await tx.matchPlayer.update({
        where: { matchId_userId: { matchId: id, userId } },
        data: { rpsChoice: choice },
      });
      me.rpsChoice = choice;
    }
    const submitted = room.players.filter(p => p.rpsChoice);
    if (submitted.length < 2 && !expired) return { status: "rps" };
    const [a,b] = submitted;
    if (!a || a.rpsChoice === b?.rpsChoice) {
      if (a) await tx.matchPlayer.updateMany({ where: { matchId: id }, data: { rpsChoice: null } });
      await tx.match.update({ where: { id }, data: {
        rpsRound: { increment: 1 }, rpsDeadline: new Date(Date.now() + 15000),
      } });
      return choice && expired ? null : { status: "tie" };
    }
    const winner = !b || beats[a.rpsChoice as Choice] === b.rpsChoice ? a : b;
    await tx.match.update({ where: { id }, data: {
      status: "choosing", currentPhase: "choosing_order", rpsDeadline: null, rpsWinnerId: winner.userId,
    } });
    return { status: "choosing", winnerId: winner.userId };
  }, { maxWait: 4000, timeout: 6000 });
}
