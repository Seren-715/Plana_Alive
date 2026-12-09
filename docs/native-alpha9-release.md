# Native alpha.9 release

Published: 2026-12-02T15:52:33.586Z (23:52 China Standard Time).

- Version: 0.4.0-alpha.9
- Executable: desktop-next/release/PlanaAlive-0.4.0-alpha.9-Next.exe
- SHA256: ef077e2763fe963721a968fd943e9cc4ba7eb21727d205b51a7281061af3e535
- Size: 13897728 bytes
- Delta base: 0.4.0-alpha.8, SHA256 4b70a6fc78b907591ed4a4943687a3e1691345d1c4e3d0d364e754a6c4f25f37
- Delta SHA256: 2c284ffeae5fa6afc0d08eae155069e81930d87c14b59d27eae70535169f27c9
- Delta size: 13422425 bytes
- Rollback metadata: C:/PLANA_ALIVE_CLOUD/backups/native-alpha9-20261202-235233/release.json

Proactive perception now offers a process-memory-only switch to approve existing Plana permission requests for the current run. Restart resets it; revocation restores individual prompts, cancels active work, clears cached observations, and discards delayed reads/captures. Feature switches and tool boundaries remain effective. Enabled session consent permits scheduled background perception.

Native proactive and idle speech now let the model choose interest and quiet without a two-unanswered-turn cutoff. Recent utterances and unanswered count supply context. Existing timing, cooldown, fullscreen, busy, away and pause gates remain. The shared controller keeps the old default policy for legacy clients; native explicitly selects modelDecides.

Headpat clears blink and look-end tracks that could overwrite eyelids, and prevents blinking while held. Normal blink uses the model's actual duration. Touch_Point local Y is inverted relative to face movement; screen-direction mapping now compensates for this and mirrored views.

Validation: 33 native frontend tests, 25 Rust tests, 20 shared awareness/protocol tests, 14 model/headpat/interaction/emotion tests, and 10 display/render-quality/pose/speech tests passed. Headpat tests execute the renderer frame loop with actual Spine model data, including 598 held frames and normal/mirrored directional movement for both characters; GPU draw calls are stubbed, so this does not constitute visual verification in a running desktop window. TypeScript/Vite/Tauri production build passed. Only existing dead-code warnings remain.

Full and delta hashes and exact reconstruction verified locally and on the server. Signed public manifest independently verified from development machine. Server full executable, patch download/apply, and portable HEAD verified. Existing announcement preserved. Clients discover updates on startup, every 30 minutes, or through manual checks; delivery to each running client is not confirmed.
