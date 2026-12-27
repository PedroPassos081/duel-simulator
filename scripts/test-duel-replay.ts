import assert from "node:assert/strict";
import { createOcgDuelSession, performOcgMonsterAction, performOcgEndTurn,
  restoreDuel, saveDuel, withDuelSession, readDuelView } from "../src/lib/duel/ocgcore-session";

async function test() {
  const deck = { main: Array(40).fill(89631139) as number[], extra: [] as number[] };
  deck.main[0] = 46986414;
  deck.main[1] = 91152256;
  const start = await withDuelSession(async () => {
    await createOcgDuelSession({ matchId: "test", firstPlayerId: "a", secondPlayerId: "b", decks: { a: deck, b: deck } });
    return saveDuel("test");
  });
  const summon = await withDuelSession(async () => {
    await restoreDuel("test", start);
    assert.deepEqual(JSON.parse(saveDuel("test")), JSON.parse(start));
    const result = await performOcgMonsterAction({ matchId: "test", userId: "a", action: "summon", cardId: 91152256, zone: 2 });
    assert.ok(result?.events.some(e => e.type === "move"));
    return saveDuel("test");
  });
  assert.notDeepEqual(readDuelView(start,"a"), readDuelView(summon,"a"));
  const end = await withDuelSession(async () => {
    await restoreDuel("test", summon);
    assert.deepEqual(JSON.parse(saveDuel("test")), JSON.parse(summon));
    assert.ok(await performOcgEndTurn("test", "a"));
    return saveDuel("test");
  });
  await withDuelSession(async () => {
    await restoreDuel("test", end);
    assert.deepEqual(JSON.parse(saveDuel("test")), JSON.parse(end));
    assert.equal(readDuelView(end,"b")?.snapshot?.pendingPlayerId, "b");
  });
}
test().then(() => console.log("OK: summon, restore, end turn, restore"));
