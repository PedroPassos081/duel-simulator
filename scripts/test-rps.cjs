// Run with node --import tsx scripts/test-rps.cjs. No database writes.
const assert = require("node:assert/strict");
const { prisma } = require("../src/lib/prisma");
const { resolveRound } = require("../src/lib/duel/rps");
let room;
function reset() {
  room = { status: "rps", rpsRound: 1, rpsDeadline: new Date(Date.now()+15000),
    players: ["a","b"].map(userId => ({userId, rpsChoice:null})) };
}
let queue = Promise.resolve();
prisma.$transaction = fn => {
  const result = queue.then(() => fn({
    $queryRaw: async (sql,id,round) => {
      assert.match(sql.join("?"), /FOR UPDATE/);
      return room.status === "rps" && room.rpsRound === round ? [{id}] : [];
    },
    match: {
      findUnique: async () => structuredClone(room),
      update: async ({data}) => Object.assign(room, data, {rpsRound:room.rpsRound+(data.rpsRound?.increment||0)}),
    },
    matchPlayer: {
      update: async ({where,data}) => Object.assign(room.players.find(p=>p.userId===where.matchId_userId.userId),data),
      updateMany: async ({data}) => room.players.forEach(p=>Object.assign(p,data)),
    },
  }));
  queue = result;
  return result;
};
(async()=>{
  reset();
  await Promise.all([resolveRound("x","a",1,"rock"),resolveRound("x","b",1,"paper")]);
  assert.equal(room.rpsWinnerId,"b");
  reset();
  await resolveRound("x","a",1,"paper");
  await resolveRound("x","b",1,"paper");
  assert.equal(room.rpsRound,2);
  assert.equal(await resolveRound("x","a",1,"rock"),null);
  assert.ok(room.players.every(p=>!p.rpsChoice));
  room.rpsDeadline = new Date(0);
  await Promise.all([resolveRound("x","a",2),resolveRound("x","b",2)]);
  assert.equal(room.rpsRound,3);
  await resolveRound("x","a",3,"rock");
  room.rpsDeadline = new Date(0);
  await resolveRound("x","b",3);
  assert.equal(room.rpsWinnerId,"a");
  reset();
  room.players[0].rpsChoice="scissors";
  room.players[1].rpsChoice="paper";
  await resolveRound("x","b",1);
  assert.equal(room.rpsWinnerId,"a");
  console.log("OK: winner, tie, stale round, timeouts, recovery");
})();
