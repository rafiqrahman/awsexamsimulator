# Shareable Question Bank (`bank/`)

This folder holds **sanitized, Git-tracked JSON question banks** so you and your study partner can share verified AWS SAA-C03 questions cleanly via `git pull` / `git push` without ever committing:

- `.env` or API keys
- Encrypted credential blobs
- Personal exam attempts or scores
- Binary SQLite `.db` files (which cannot be merged in Git)

## Workflow

```powershell
# Export your local human-approved questions to bank/approved-bank.json
npm run bank:export

# Preview importing bank/approved-bank.json into local SQLite
npm run bank:import

# Commit non-duplicate imported items into HUMAN_REVIEW queue
npm run bank:import -- --commit
```

Imported items always enter `HUMAN_REVIEW` and require explicit local human approval before entering strict exam assembly.
