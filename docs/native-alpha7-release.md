# Native alpha.7 release

Published: 2026-12-02T15:03:24.154Z

- Version: 0.4.0-alpha.7
- Native executable: desktop-next/release/PlanaAlive-0.4.0-alpha.7-Next.exe
- SHA256: 18047a88693458ac8162cbaf90c589275e3a287a465d21346411ecc1f6ea811e
- Size: 13882368 bytes
- Delta base: 0.4.0-alpha.6 (19041a445fe1ea065157760347be9d89215718fcd4a4363181a4473ca8b864a6)
- Delta SHA256: 55bbcc1ac2547abfc806543ed6c62cd1c206c009adb72299cbaad75bf0de31ac
- Delta size: 13395090 bytes
- Server rollback metadata: C:/PLANA_ALIVE_CLOUD/backups/native-alpha7-20261202-230324/release.json

Adds offline diagnostic JSON export in Feedback and a shortcut from chat errors. Bounded local records survive restart and exclude raw error messages, request arguments, conversations, API keys and images.

Validation: Tauri release build; 25 frontend tests and 19 Rust tests from implementation; 2 release/delta tests; local delta reconstruction; live Ed25519 signature, full executable download/hash, delta download/reconstruction and portable download availability verified. The public manifest was independently fetched and verified from the development machine. Existing announcement preserved.

Clients check at startup and every 30 minutes while running; manual update checks are available. Publication enables an update prompt; installation still follows the client's update workflow.
