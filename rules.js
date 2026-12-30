// Pure game rules: no sockets or timers, so they are easy to test
function scoreVote(votes, odd) {
  const tally = {}, points = {};
  votes.forEach(t => tally[t] = (tally[t] || 0) + 1);
  const top = Math.max(0, ...Object.values(tally));
  const caught = top > 0 && tally[odd] === top && Object.values(tally).filter(n => n === top).length === 1;
  votes.forEach((target, voter) => { if (target === odd) points[voter] = 2; });
  if (!caught) points[odd] = (points[odd] || 0) + 3;
  return { tally, caught, points };
}
const letters = s => s.toLowerCase().replace(/[^\p{L}\p{N}]/gu, "");
const givesAway = (clue, word) => letters(clue).includes(letters(word));
module.exports = { scoreVote, letters, givesAway };
