/**
 * Context Telemetry Summary Helper for AGY Pilot.
 *
 * Computes the 4 simplified context composition buckets and latest-turn token
 * delta in O(1) without redundant string or full-history scans.
 */

export const DEFAULT_CNY_PER_USD = 6.65;

function computeSimplifiedCategories(contextSnap) {
  const c = contextSnap?.categories;
  if (!c) {
    return {
      tools: 0,
      dialogue: 0,
      baseline: 0,
      compacted: 0,
      free: contextSnap?.freeTokens || 0,
    };
  }
  return {
    tools: Number(c.toolCalls) || 0,
    dialogue:
      (Number(c.messages) || 0) +
      (Number(c.agentResponses) || 0) +
      (Number(c.systemMessages) || 0),
    baseline:
      (Number(c.systemPrompt) || 0) +
      (Number(c.systemTools) || 0) +
      (Number(c.rulesFiles) || 0) +
      (Number(c.skills) || 0) +
      (Number(c.mcpTools) || 0) +
      (Number(c.mcpInstructions) || 0) +
      (Number(c.customAgents) || 0),
    compacted: Number(c.checkpointBuffer) || 0,
    free: Number(contextSnap.freeTokens) || 0,
  };
}

function computeLastTurnDelta(contextSnap) {
  const turns = contextSnap?.details?.turnsHistory || [];
  if (turns.length < 2) return null;
  const last = turns[turns.length - 1];
  const prev = turns[turns.length - 2];
  if (last?.compacted) return null;
  const diff = (Number(last?.promptTokens) || 0) - (Number(prev?.promptTokens) || 0);
  return Number.isFinite(diff) ? diff : null;
}

export function buildAdvisor({ contextSnap, cnyPerUsd = DEFAULT_CNY_PER_USD }) {
  const fx =
    Number.isFinite(Number(cnyPerUsd)) && Number(cnyPerUsd) > 0
      ? Number(cnyPerUsd)
      : DEFAULT_CNY_PER_USD;
  return {
    simplifiedCategories: computeSimplifiedCategories(contextSnap),
    lastTurnDelta: computeLastTurnDelta(contextSnap),
    cnyPerUsd: fx,
  };
}
