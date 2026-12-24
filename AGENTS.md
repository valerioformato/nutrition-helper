# Nutrition Helper — AI Agent Instructions

Guidance for AI coding agents (Copilot, Claude, etc.) working in this repository. For complete architecture details, data model, and the phased roadmap, always refer to `DEVELOPMENT_PLAN.md`.

## Current Status (updated December 2026)

**Completed phases:**

- ✅ Phase 0: Project setup & scaffolding (incl. CI/CD configuration)
- ✅ Phase 1: Core data layer (41 Tauri commands, repository pattern, validation service)
- ✅ Phase 2: Basic daily view (5 meal slots, entry display)
- ✅ Phase 3: Meal selection & filtering (two-step wizard: template → option)
- ✅ Phase 5: Templates manager (full CRUD for templates, options, tags) — except Task 10 (routing)

**Next up:**

- Phase 4: Meal details & editing (detail editor is the only `TODO` left in code: `src/views/DailyView.tsx`)
- Phase 5 Task 10: React Router to replace the temporary `useState` navigation in `src/App.tsx`
- Phase 6: Weekly view & analytics
- Phase 7: Polish & enhancement

**Known issues (as of December 2026 — verify before relying on these):**

- **7 backend lib tests fail due to a real bug**: migration `20251117000002_fix_monday_weeks.sql` shifts dates back 1 day before `strftime('%W')`, but SQLite's `%W` is *already* Monday-first. Result: Monday entries are classified into the previous week, so weekly-limit validation undercounts. The failing tests encode the correct expectation; the view SQL is wrong.
- Latent: the weekly SQL views use `%W` while `ValidationService::get_week_string` uses chrono ISO week — the two conventions diverge at year boundaries.
- `src-tauri/tests/db_tests/` and `src-tauri/tests/integration/` are orphaned, mostly commented-out scaffolding. Cargo only compiles `tests/command_integration_tests.rs` plus inline `#[cfg(test)]` modules — don't assume tests in those directories run.
- GitHub Actions has never run on this repo (0 workflow runs) — the CI badges in README prove nothing. Run the gates locally (commands below).
- Lockfiles are gitignored (`package-lock.json`, `Cargo.lock`) — dependency versions can drift between machines.

## Project Context

This is a Tauri-based desktop application for managing daily nutrition plans with meal tracking, built around a real doctor-prescribed nutrition plan (source PDF in `.refs/`). The app enforces nothing: it helps the user follow weekly frequency guidelines (e.g., "pesce 2 volte a settimana") through soft suggestions and usage tracking.

## Core Architecture Decisions

### Technology Stack

- **Frontend**: React + TypeScript + Tailwind CSS + Vite
- **Backend**: Rust (Tauri 2)
- **Database**: SQLite initially, designed to migrate to PostgreSQL/MySQL on NAS later
- **State Management**: Zustand (installed; barely used so far — views hold local state)
- **ORM**: sqlx

### Key Design Patterns

1. **Repository Pattern**: Abstract database operations to support multiple DB backends
2. **Card-Based UI**: Meal templates are visual cards that fill meal slots
3. **Four-Level Hierarchy**: Slot → Template → Option → Entry
   - **Slots**: 5 fixed meal slots per day (Breakfast, Morning Snack, Lunch, Afternoon Snack, Dinner)
   - **Templates**: Meal cards that can fill slots (the "Oppure" choices in nutrition plans)
   - **Options**: Ingredient/variation choices within templates (e.g., "philadelphia", "ricotta", "crema spalmabile")
   - **Entries**: Actual logged meal options (snapshot of which option was chosen at specific date/slot)
4. **Real-world example**:
   - Slot: COLAZIONE → Template: "Pane con marmellata" → Options: ["philadelphia", "ricotta", "crema spalmabile"] → Entry: logged "ricotta" on a given date
5. **Dual Navigation**: Slot-first (plan by slot) and template-first (search for specific template)

### Important Rules

- **Weeks start on Monday** for weekly limit calculations
- **Entries are snapshots**: Editing a template does NOT affect past meal entries
- **Weekly frequency suggestions**: Soft recommendations (show warnings), not hard limits
- **Tags system**: Relational tags with hierarchies (e.g., pasta_integrale → pasta)
  - Tags must exist in database before use (no typos)
  - Multiple tags per meal option
  - Parent/child relationships for ingredient hierarchies
  - Weekly suggestions tracked per tag
- **Location-aware**: Meals have different options for Home/Office/Restaurant
- **Database agnostic**: Write queries that work with both SQLite and PostgreSQL

## Build & Test Commands

### Frontend (repo root)

- `npm install` — install dependencies (no committed lockfile; expect drift)
- `npm run dev` / `npm run tauri:dev` — Vite dev server / full Tauri dev app
- `npm run check` — TypeScript check (`tsc --noEmit`)
- `npm test` — Vitest (currently 18 tests); `npm run test:coverage` for coverage
- `npm run build` — production frontend build

### Backend (`src-tauri/`)

- `cargo test --no-fail-fast` — full suite (119 lib + 12 IPC integration tests)
- `cargo clippy --lib --tests -- -D warnings -A dead_code -A unused_imports` — required before committing
- `cargo fmt --all -- --check` — CI runs this; format before committing

### Linux system dependencies (required to build the backend)

Same list as `.github/workflows/ci.yml`:
`libwebkit2gtk-4.1-dev build-essential libssl-dev libgtk-3-dev libayatana-appindicator3-dev librsvg2-dev`

## Coding Standards

### Rust Backend

- Use Tauri commands for IPC
- Implement proper error handling with Result<T, E>
- Keep business logic separate from Tauri command handlers
- Use repository pattern for all database operations
- Add #[derive(Serialize, Deserialize)] to models that cross IPC boundary
- **Write comprehensive tests for all code** (unit + integration)
- **Target 85%+ test coverage** for backend business logic (command wrappers are excluded via `tarpaulin.toml`)
- Include test modules inline with `#[cfg(test)]`

### TypeScript Frontend

- Use TypeScript strictly (no `any` types)
- Components in PascalCase, files match component names
- Use Tailwind utility classes for styling
- Wrap Tauri commands in typed API functions (in `lib/api.ts`)
- Keep components small and focused
- **Write tests for utilities and components** (Vitest + React Testing Library are configured; see `TESTING_FRONTEND.md`)
- **Target 70%+ test coverage** for frontend code

### Database

- Use sqlx with parameterized queries (never string concatenation)
- Design schema to be compatible with both SQLite and PostgreSQL
- Include timestamps (created_at, updated_at) on all tables
- Schema changes go through numbered migrations in `src-tauri/migrations/`
- **Write tests for all database operations** (migrations, queries, constraints)

## Testing Standards

**Backend:**

- Write unit tests for all business logic
- Write integration tests for repository/command operations
- Use temporary in-memory SQLite databases for test isolation
- Test both happy paths and error cases
- Run tests before committing: `cargo test`

**Frontend:**

- **Testing framework**: Vitest + React Testing Library (configured, `src/test/setup.ts`)
- Mock Tauri commands using `vi.mock('@tauri-apps/api/core')`
- Run tests: `npm test` or `npm run test:coverage`
- See `TESTING_FRONTEND.md` for the detailed guide

**Test organization (actual, verified):**

```
src-tauri/
├── src/
│   ├── models/ commands/ repository/ services/
│   │   └── …            # Unit tests inline with #[cfg(test)] (majority of suite)
│   └── …
└── tests/
    ├── command_integration_tests.rs   # IPC serialization tests (12)
    ├── helpers/                       # Test utilities (used by inline tests)
    ├── db_tests/                      # ORPHANED scaffolding — cargo never compiles it
    └── integration/                   # ORPHANED scaffolding — cargo never compiles it
```

**Test naming:**

- Descriptive names: `test_weekly_limit_enforced_correctly`
- Arrange-Act-Assert pattern; one logical assertion per test
- `#[tokio::test]` for async tests

**Integration testing lessons (from Phase 1):**

1. **Don't fight the framework** — Tauri State is hard to mock; command modules are the right place for end-to-end tests
2. **Test what can break** — the IPC boundary is the critical integration point; serialization failures are runtime disasters
3. **Avoid duplication** — command module tests already cover Command → Repository → Database; keep separate integration tests focused on IPC serialization

## Development Workflow

- **Test-Driven Development**: Write tests alongside or before implementation
- **Run tests frequently**: backend `cargo test` after every significant change; frontend `npm test`
- **Run clippy and fmt before committing**: both are CI gates and currently pass on `main`
- **Manual UI/UX testing required**: After ANY UI/UX change (components, views, styling, interactions), ALWAYS stop and ask the user to test manually before proceeding
- **Test before moving on**: After completing any task, ALWAYS ask the user to test the app before moving to the next task
- Build incrementally and verify each step works
- Don't proceed to new features until current ones are confirmed working
- **All code must have tests** — no exceptions for backend code

## File Organization

Follow the structure outlined in DEVELOPMENT_PLAN.md Section 6:

- `src-tauri/src/`: Rust backend (commands, models, db, repository, services)
- `src/`: React frontend (components, views, lib, store, styles)
- Keep concerns separated (presentation, business logic, data access)

## Future Considerations

- Remote database on NAS (PostgreSQL) — planned post-launch
- Mobile app support (Tauri Mobile or React Native)
- Meal images/photos, shopping lists, nutritional analysis, AI meal suggestions

## Quick Reminders

- Always check DEVELOPMENT_PLAN.md when making architectural decisions
- User will provide their own meal templates (no default/seed data needed)
- Portion sizes are flexible (any positive number)
- The app works offline with the local database
- The doctor's actual plan (the domain source for templates, options, and weekly frequencies) is in `.refs/`

## Platform-Specific Notes

- **Linux**: On systems with graphics driver issues, run dev mode with `WEBKIT_DISABLE_DMABUF_RENDERER=1 npm run tauri:dev` (disables hardware acceleration to work around GBM buffer issues)