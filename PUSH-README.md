# 推上去步驟 — BTC Vault Guardian 同步包（2026-12-06 17:10 MYT）

## 這個包是什麼

`btc-vault-guardian-sync-dec6.zip` 是 sandbox 這邊的最新檔案。公開的 GitHub repo 目前只有你 Mac 上 Dec 5 的內容，**ENS 的程式、MCP 伺服器、EAC 寫入程式、agent.json、更新過的 README 都還沒進去**。解開這個包、複製進你 Mac 的 repo、commit、push，評審才看得到。

**比對過了，不會蓋掉你的東西：** sandbox 的 README（503 行）和 dashboard 是 GitHub 上那版的完整超集（你 13:23 推的 e29d419 改的 9 行 README、38 行 dashboard 都已經在裡面了，只差在 sandbox 多了 ENS/MCP/EAC 的章節）。dashboard 沒有任何一行是你那邊有、這邊沒有的。

## 步驟（在你 Mac 的 repo 目錄裡做）

```bash
# 1. 先確認你在 repo 裡，而且是乾淨的
cd ~/path/to/btc-vault-guardian   # 改成你自己的路徑
git status                        # 應該是乾淨的；如果有未 commit 的改動，先 commit 或 stash

# 2. 解開這個 zip，複製進 repo（蓋掉同名檔案）
unzip ~/Downloads/btc-vault-guardian-sync-dec6.zip -d /tmp/btc-sync
cp -R /tmp/btc-sync/. .

# 3. 檢查一下（應該只看到新增和修改，沒有刪東西）
git status

# 4. 確認 .env 沒有被加進去（最重要！）
git status --short | grep -i env
# 應該只看到 .env.example，沒有 .env。如果看到 .env，停下來，先檢查。

# 5. Commit + push
git add -A
git commit -m "ENS: MCP server, EAC writer, ERC-8004 registration file, updated README"
git push
```

## 推完之後檢查

- 打開 https://github.com/clairelyai/btc-vault-guardian，確認看得到：`mcp/`、`lib/ens-write.mjs`、`scripts/set-last-decision.mjs`、`docs/`、`dashboard/agent.json`、`ENS-REGISTRATION.md`、`lib/ens.mjs`。
- README 最上面應該有 `Status (2026-12-06, 17:10 MYT)` 那段。
- 測試應該還是過的（可選）：`npm install && npm test`（40/40）。

## 這個包沒有包含的東西（本來就不該進 repo）

- `.env`（裡面有 Tachi 私鑰和臨時的 OpenAI key）— 絕對不要 push。
- `node_modules/`、`contracts/out/`、`mcp/dist/`（build 出來的東西）。
- `.git`（你 Mac 本來的 repo 設定不動）。

## 推完之後還剩下的（都不擋交件，交完再做也行）

1. 轉 0.01 Sepolia ETH 給 agent 錢包 `0x707c46b9573b50bb6508af7abea4babf3d9c0af5`（OKX Wallet）。
2. EAC 授權（`ENS-REGISTRATION.md` 第 5 步），再 `npm run ens:set-last-decision` 第一次寫入。
3. `agent.interface` 紀錄改成 `MCP server at https://btc-vault-guardian-mcp.pages.dev/mcp; Node.js CLI (agent/agent.mjs)`。
4. ERC-8004 `register()` + `setAgentURI` + ENS 紀錄（要先重新部署 dashboard，agent.json 才會上線）。
