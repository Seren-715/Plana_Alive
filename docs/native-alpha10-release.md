# Native alpha.10 release

Release pending publication verification.

The character context menu now supports a persisted ordered list of 21 available shortcuts. A settings editor under Desktop and Character supports adding, removing and reordering items. The menu includes a direct link to the editor, current checked states, busy protection, scrolling, monitor-work-area positioning, outside-click dismissal and Escape dismissal. Open panel, hide and quit remain available.

A shared JSON catalog defines frontend labels and backend IDs. Native validation rejects unknown, duplicate and nonstring items. Character windows use a dedicated command that only executes currently selected known shortcuts; general settings writes remain limited to the panel. Toggle calculation and persistence share the settings lock, preserving unrelated settings and avoiding stale read/modify/write operations. Settings changes use the existing broadcast to update the panel, companion and character together.

Validation: 33 frontend tests, 28 Rust tests, TypeScript/Vite production build. Added Rust coverage for selection ordering and serialization, invalid configurations, toggling all supported switches twice, shortcut boundaries, zoom clamps and reset. Menu appearance and mouse interaction have not been visually verified in a running desktop window.
