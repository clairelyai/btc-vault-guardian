// READ-ONLY tools for BTC Vault Guardian. Deliberately no tool can move
// funds, sign, or write anything on-chain: there is no execute/sign/send
// tool, no private key, and no secret anywhere in this server. Anything a
// tool reports as "live" was just read from a public testnet RPC; anything
// it could not read comes back as null with a reason — never invented.
import { TACHI, SEPOLIA, GUARDRAILS, DEMO_DECISIONS, demoDecisionWithLinks } from "./constants.mjs";
import { resolveEnsIdentityLive, getVaultStatusLive } from "./chain.mjs";

const VAULT_LINKS = {
  vaultExplorer: TACHI.addressUrl(TACHI.vault),
  tokenExplorer: TACHI.addressUrl(TACHI.token),
  agentExplorer: TACHI.addressUrl(TACHI.agent),
};

function textBlock(obj) {
  return JSON.stringify(obj, null, 2);
}

export const TOOL_DEFS = [
  {
    name: "get_vault_status",
    description:
      "Read-only status of the GuardedVault on Tachi Signet: vault and token addresses, live TestUSD balance (read via the public Tachi evmCall endpoint), live maxBps cap and agent address, plus explorer links. Testnet only; no execution.",
    inputSchema: { type: "object", properties: {}, additionalProperties: false },
  },
  {
    name: "get_guardrails",
    description:
      "The on-chain guardrail rules the GuardedVault enforces on every agent move: 10% single-move cap (maxBps 1000), whitelist-only destinations, agent-only execute(), and the four rejection reason codes. Violations emit Rejected and move no funds.",
    inputSchema: { type: "object", properties: {}, additionalProperties: false },
  },
  {
    name: "get_agent_identity",
    description:
      "The agent's ENS identity, resolved LIVE from Sepolia: btcvaultguardian.eth address, resolver, all text records, and the agent./strategy. subnames. Unset records (agent.registry, agent.lastDecision) are returned as null, never invented.",
    inputSchema: { type: "object", properties: {}, additionalProperties: false },
  },
  {
    name: "get_recent_decisions",
    description:
      "The agent's recorded demo decisions on Tachi Signet (2026-12-05): one EXECUTED move and two REJECTED moves with reason codes and explorer links. Rejections moved no funds.",
    inputSchema: { type: "object", properties: {}, additionalProperties: false },
  },
];

export async function callTool(name) {
  switch (name) {
    case "get_vault_status": {
      let live = null;
      let liveError = null;
      try {
        live = await getVaultStatusLive();
      } catch (e) {
        liveError = String(e?.message ?? e).slice(0, 300);
      }
      const data = {
        network: TACHI.name,
        chainIdHex: TACHI.chainIdHex,
        vault: TACHI.vault,
        token: TACHI.token,
        tokenSymbol: TACHI.tokenSymbol,
        tokenDecimals: TACHI.tokenDecimals,
        agent: TACHI.agent,
        live: live ? {
          balanceTestUSD: live.balanceTestUSD,
          balanceRaw: live.balanceRaw,
          maxBps: live.maxBps,
          maxSingleMove: `${live.maxBps / 100}% of vault balance`,
          agentOnChain: live.agent,
          agentMatchesKnownWallet: live.agent.toLowerCase() === TACHI.agent.toLowerCase(),
          maxBpsMatchesKnownRule: live.maxBps === GUARDRAILS.maxBps,
        } : null,
        liveError,
        links: VAULT_LINKS,
        note: live
          ? "Balance, maxBps and agent were read live from Tachi Signet just now."
          : "Live read failed (Tachi Signet evmCall is flaky); addresses and rules above are the verified deployment facts, balance is unknown right now — check the explorer link.",
      };
      return { content: [{ type: "text", text: textBlock(data) }], structuredContent: data };
    }
    case "get_guardrails": {
      const data = {
        contract: TACHI.vault,
        network: TACHI.name,
        maxBps: GUARDRAILS.maxBps,
        maxSingleMove: GUARDRAILS.maxSingleMove,
        whitelistOnlyDestinations: GUARDRAILS.whitelistOnly,
        onlyAgentCanExecute: GUARDRAILS.agentOnlyExecute,
        agentWallet: TACHI.agent,
        whitelistedDestinationKnown: TACHI.agent,
        rejectionBehaviour:
          "A rule violation does NOT revert and moves NO funds: execute() emits Rejected with a reason code and returns false, so the rejection is visible on the explorer.",
        reasonCodes: GUARDRAILS.reasonCodes,
        model: GUARDRAILS.model,
        repo: GUARDRAILS.repo,
        liveDemo: GUARDRAILS.liveDemo,
      };
      return { content: [{ type: "text", text: textBlock(data) }], structuredContent: data };
    }
    case "get_agent_identity": {
      const identity = await resolveEnsIdentityLive();
      const data = {
        ensName: identity.name,
        chain: identity.chain,
        chainId: identity.chainId,
        address: identity.address,
        resolver: identity.resolver,
        resolverMatchesKnown: identity.resolver?.toLowerCase() === SEPOLIA.resolver.toLowerCase(),
        addressMatchesKnownWallet: identity.address?.toLowerCase() === SEPOLIA.agentAddress.toLowerCase(),
        primaryName: identity.primaryName,
        primaryNameSet: identity.primaryNameSet,
        textRecords: identity.records,
        unsetRecords: Object.entries(identity.records)
          .filter(([, v]) => v === null).map(([k]) => k),
        subnames: identity.subnames,
        rpcUsed: identity.rpc,
        note: "Resolved live from Sepolia via the ENS Universal Resolver just now. agent.registry and agent.lastDecision are unset (null) — no registry entry or last-decision record exists yet.",
      };
      return { content: [{ type: "text", text: textBlock(data) }], structuredContent: data };
    }
    case "get_recent_decisions": {
      const data = {
        network: TACHI.name,
        recordedAt: "2026-12-05",
        decisions: DEMO_DECISIONS.map(demoDecisionWithLinks),
        reasonCodes: GUARDRAILS.reasonCodes,
        note: "Demo decisions from the Dec 5 run. The agent's on-chain last-decision record (ENS agent.lastDecision) is not set yet, so this list is the project's recorded history, not a live chain read.",
      };
      return { content: [{ type: "text", text: textBlock(data) }], structuredContent: data };
    }
    default:
      throw new Error(`unknown tool: ${name}`);
  }
}
