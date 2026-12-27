import { heartbeat } from "@/lib/duel/presence";
import { NextResponse } from "next/server";
import { z } from "zod";
import { auth } from "@/lib/auth";
import { resolveRound } from "@/lib/duel/rps";

const schema = z.object({
  round: z.number().int().positive(),
  choice: z.enum(["rock", "paper", "scissors"]),
});

export async function POST(
  request: Request,
  { params }: { params: { id: string } }
) {
  const session = await auth();
  const userId = session?.user?.id;
  if (!userId) {
    return NextResponse.json({ error: "Não autorizado." }, { status: 401 });
  }
  const parsed = schema.safeParse(await request.json());
  if (!parsed.success) {
    return NextResponse.json({ error: "Escolha inválida." }, { status: 400 });
  }

  if (await heartbeat(params.id, userId) !== "rps") {
    return NextResponse.json({ error: "A sala mudou. Atualize a partida." }, { status: 409 });
  }
  const result = await resolveRound(params.id, userId, parsed.data.round, parsed.data.choice);
  if (!result) {
    return NextResponse.json(
      { error: "A rodada mudou. Confira a sala antes de escolher de novo." },
      { status: 409 }
    );
  }
  return NextResponse.json(result);
}
