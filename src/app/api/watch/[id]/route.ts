import { auth } from "@/lib/auth/auth";
import { NextResponse } from "next/server";
import { getSpectatorState } from "@/lib/duel/spectate";

export const dynamic = "force-dynamic";

// Um duelo ao vivo: campo, cemitérios, banidas e pontos de vida (a mão fica escondida)
export async function GET(_req: Request, { params }: { params: { id: string } }) {
  if (!(await auth())?.user) return NextResponse.json({ error: "Não autenticado." }, { status: 401 });
  const state = await getSpectatorState(params.id);
  return state ? NextResponse.json(state) : NextResponse.json({ error: "Duelo não encontrado." }, { status: 404 });
}
