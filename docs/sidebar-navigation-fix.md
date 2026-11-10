# Sidebar access and employee upload emphasis

The complete sidebar now owns its vertical scroll area, independently of the selected page and of document scrolling. Its brand, navigation and support sections keep their intrinsic height; lower Settings and Audit links remain reachable at short viewport heights. The sidebar has an opaque, continuous version of its existing neutral background, preventing overflow links from painting over the workspace background. RTL/LTR, desktop sticky positioning and the mobile drawer remain intact.

The optional Add employee files button uses the brand gold gradient and a 44px minimum target. No employee, document or business-data handling changed.

The full-height gold-sidebar image is a proposal only. Its gold surface, dark labels/icons and pale active-row treatment are not in the deployed stylesheet; the user explicitly requested design approval before applying that palette.

Browser validation covers independent wheel scrolling from Employees, Requests, Reports and Overview in Arabic and English, native focus scrolling and touch navigation in mobile WebKit, and no page-wide horizontal overflow. The first mobile test used an unsupported mouse-wheel operation on mobile WebKit; it was corrected to native focus scrolling and tap, without changing product behavior or removing the reachability assertions.

## Published verification — 2026-11-10

Frontend release `f4753750a621f3b7d20dafea1ff42b3fbe86b904` passed workflow [42836843445](https://github.com/Eyadnour90/transition-attend-saas/actions/runs/42836843445): SQL concurrency, 37 browser scenarios, 416 unit/database tests, typecheck, static build, 100-file verified TLS upload and actual public release verification. The desktop sidebar screenshot was visually reviewed. All scoped functional/style fixes are published; the full gold sidebar remains pending the user's design approval.
