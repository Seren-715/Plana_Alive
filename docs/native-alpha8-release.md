# Native alpha.8 release

Published: 2026-12-02T15:23:46.340Z

- Version: 0.4.0-alpha.8
- Native executable: desktop-next/release/PlanaAlive-0.4.0-alpha.8-Next.exe
- SHA256: 4b70a6fc78b907591ed4a4943687a3e1691345d1c4e3d0d364e754a6c4f25f37
- Size: 13909504 bytes
- Delta base: 0.4.0-alpha.7 (18047a88693458ac8162cbaf90c589275e3a287a465d21346411ecc1f6ea811e)
- Delta SHA256: bf09cfb486945d612059811b27a30c039a46f8a4195cd84c1e7cb32458c6fbc7
- Delta size: 13437099 bytes
- Server rollback metadata: C:/PLANA_ALIVE_CLOUD/backups/native-alpha8-20261202-232346/release.json

70 registered failure codes cover native speech generation, custom text/vision requests, window capture and its consent. UI and exported formatVersion 2 logs share a static error catalog with stage, Chinese reason and recovery hint. Export records distinguish service and event version without retaining upstream response bodies, request arguments, Key, endpoint URL or pictures. Unknown errors outside the covered paths keep coarse categories.

Speech validation reports missing URL/model/voice individually. OpenAI model/voice requirements apply to OpenAI speech only; GPT-SoVITS and Plana use their own protocol parameters.

Validation: 28 frontend tests including real native bridge error propagation; 24 Rust tests including exact configuration codes, safe exported reasons, HTTP mapping and invalid target window; TypeScript/Vite/Tauri release build; full and delta SHA256 and reconstruction verified. Live manifest signature, full executable download, delta download/apply and portable HEAD verified on server, and public manifest independently verified from development machine. Existing announcement preserved.

Clients check on startup, every 30 minutes and through manual update checks. Users must reproduce and re-export after updating: existing alpha.7 logs cannot recover missing failure reasons.
