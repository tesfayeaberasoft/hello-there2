# SSMS Roadmap

## Current request: architectural and domain workflows
- [ ] Resume completion directive: finish remaining modal/dynamic form gaps and add regression coverage
- [ ] Standardize dashboard navigation labels across roles
- [ ] Membership attendance recording and source-isolated history
- [ ] Open every dashboard quick action in place
- [ ] Chairperson oversight of both attendance streams
- [ ] Custom divisions with optional levels and dynamic assignments
- [ ] Offline mutation regressions, full tests and signed-in viewport verification

## v1.2 Phase 3
- [ ] Independent Mezmur and Arts dashboards, records, practices and media
- [ ] Targeted and scheduled communication workspace
- [ ] Secretary meetings, minutes, document versions, member files and printable ID cards
- [ ] Tenant-aware mutations, offline persistence, isolated navigation and sign-in destinations
- [ ] Regression suite and signed-in desktop/phone verification

## v1.2 Phase 1
- [ ] Tenant department configuration and independent Mezmur/Arts units
- [ ] Tenant educational divisions/levels and historical class/student links
- [ ] Expanded organizational roles and grouped navigation
- [ ] Versioned migration, regression tests, and desktop/tablet/phone verification


- [ ] Audit every app modal for viewport-safe fields/actions and fix any remaining overflow without changing settled records or permissions

- [x] Make Register/Edit School modals viewport-safe with fixed actions, scrollable fields, responsive columns, and device verification

- [x] Unify every tenant login into the Woliso two-column layout with isolated logo/background rendering and regression verification

- [ ] Add compressed per-school logo/background uploads, isolated IndexedDB persistence, login/header display, and regression verification

- [ ] Fix school-root redirects and verify registered/updated schools and assigned managers survive direct navigation and reload

- [ ] Apply six Sunday School domain updates and verify saved-data upgrades and regression tests

- [x] Design system, fonts (ported from archive)
- [x] Core libs: Ethiopian calendar, Amharic search, ETB format, permissions, i18n
- [x] Data types, mock data, store + business rules
- [x] Logo, favicon/manifest
- [x] App shell: sidebar, bottom nav, topbar, role switcher, online/offline + sync queue drawer
- [x] `/api/v1` service (src/services/api.ts) with local mock adapter + IndexedDB sync queue
- [x] Login page (/) and role dashboards
- [x] Students & classes (registration, import preview, promotion)
- [x] Attendance
- [x] Finance (ledger, reversal/adjustment, transfers, contributions, reconciliation)
- [x] Assets & inventory
- [x] Departments, development, mezmur & arts
- [x] Events, tasks, announcements, notifications
- [x] Reports & administration (users, academic years, settings, audit, backup)
- [x] Tests for business rules
- [x] Use school name ቅዱስ ሚካአል ሰንበት ትምህርት ቤት
- [x] Data stays on-device sample data; PHP backend later
- [x] Blend the supplied church photo into the login page with subtle motion and accessible mobile controls
- [x] Verify the photo, login controls, and layout on phone, tablet, and desktop
- [x] Option 4 palette: white cards on off-white canvas, obsidian sidebar/top bar/table headers, amber-orange accents
- [x] Modal-first: forms, student profile and filters open as modals (desktop) / bottom sheets (phone)
- [x] Android-style phone shell (bottom nav, More sheet, FAB, 48px taps) + tablet icon rail + desktop sidebar
- [x] Merge System Administrator role into School Manager (remove admin role)
- [x] Students: whole row/card clickable → detail modal with suspend/reactivate + reset password
- [x] Admin: hide student accounts & student role from Users; clickable rows → detail modals for users, academic years, settings
- [x] Attendance history: 2-column grid, clickable session cards → detail modal
- [x] Global audit: clickable rows/cards → detail modals on remaining pages
- [ ] Dashboard quick actions open their forms in modals on top of the dashboard (all roles)
- [ ] Compact rows (3–4 columns) everywhere; full details + actions move into the row's detail modal

## Current request: Phase 3 layout stabilization
- [x] Separate all four executive dashboards from single-purpose subviews and compact records
- [x] Verify in-place creation/detail dialogs at desktop, 375px and 320px
- [x] Run full regression suite and inspect automatic build/typecheck results

## Current request: shared navigation and role-menu alignment
- [x] Separate the shared Mezmur reading library from department management
- [x] Add Mezmur, Announcements, Events and Tasks to every school role and workspace guard
- [x] Remove the four standalone department management links from the Chairperson menu
- [x] Run navigation regressions, full Vitest, automatic typecheck/build and signed-in browser checks
