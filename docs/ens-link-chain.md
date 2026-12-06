# ENS ↔ ERC-8004 link chain

The agent's identity is linked in both directions between its ENS name and its ERC-8004 registration (Sepolia testnet).

- Name: `btcvaultguardian.eth` (registered 2026-12-06, 1 year, to 2027-12-06)
- Identity Registry: `0x8004A818BFB912233c491871b3d84c89A494BD9e`, agent ID **11999**
- Registration file: https://btcvaultguardian.pages.dev/agent.json

## Name → registry (ENS text records)

One transaction set both records ([tx](https://sepolia.etherscan.io/tx/0x59eb09e5b6693d93fd24e86bdf52661d424883c6957a8fc7c2556e709f294196)):

- `agent.registry` = `eip155:11155111:0x8004A818BFB912233c491871b3d84c89A494BD9e:11999`
- `agent-registration[0x0001000003aa36a7148004a818bfb912233c491871b3d84c89a494bd9e][11999]` = `1` (ENSIP-25)

## Registry → name (tokenURI)

`setAgentURI(11999, "https://btcvaultguardian.pages.dev/agent.json")` ([tx](https://sepolia.etherscan.io/tx/0xf9d63c39e3683a280cbf34a7e67b84e59235aa6baae85c535c683c98f46e22cb)).

## Verify

- `npm run ens:resolve -- btcvaultguardian.eth agent.registry` (and `agent-registration[0x0001000003aa36a7148004a818bfb912233c491871b3d84c89a494bd9e][11999]`)
- Read `tokenURI(11999)` on the Identity Registry (`0x8004A818BFB912233c491871b3d84c89A494BD9e`, Read as Proxy tab on Sepolia Etherscan).
- The ENS App profile for `btcvaultguardian.eth` shows the Agents section (Registry + Agent ID 11999).
