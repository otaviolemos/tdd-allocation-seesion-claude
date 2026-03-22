---
description: Functional Core / Imperative Shell architecture pattern
globs: 
alwaysApply: true
---

# Functional Core, Imperative Shell

Architecture pattern for separating pure business logic from side effects. Based on Scott Wlaschin's teachings on functional architecture.

Reference: [Scott Wlaschin - Functional Design Patterns](https://www.youtube.com/watch?v=P1vES9AgfC4)

## Core Principle

**Push I/O to the edges. Keep business logic pure.**

```
┌─────────────────────────────────────────┐
│         IMPERATIVE SHELL                │
│  (I/O, DB, Network, File System, Time)  │
│                                         │
│    ┌─────────────────────────────┐      │
│    │     FUNCTIONAL CORE         │      │
│    │  (Pure Business Logic)      │      │
│    │  - No side effects          │      │
│    │  - Deterministic            │      │
│    │  - Easy to test             │      │
│    └─────────────────────────────┘      │
│                                         │
└─────────────────────────────────────────┘
```

## Functional Core Rules

The core contains ALL business logic and decision-making:

### Must Be Pure
- **No I/O**: No database, network, file system, console
- **No mutation**: Return new values, don't modify inputs
- **No randomness**: No `Math.random()`, no `Date.now()` calls
- **No exceptions for control flow**: Return Result types instead
- **Deterministic**: Same input → same output, always

### What Goes in the Core
- Domain models and types
- Validation logic
- Business rules and calculations
- State transitions
- Decision functions (what to do, not how to do it)

### Example: Pure Core Function

```typescript
// ✅ GOOD - Pure function in core
type ValidationResult = { valid: true; user: User } | { valid: false; errors: string[] };

function validateUserRegistration(input: UserInput): ValidationResult {
  const errors: string[] = [];
  
  if (input.name.length < 2) {
    errors.push('Name must be at least 2 characters');
  }
  if (!isValidEmail(input.email)) {
    errors.push('Invalid email format');
  }
  if (input.age < 18) {
    errors.push('Must be 18 or older');
  }
  
  if (errors.length > 0) {
    return { valid: false, errors };
  }
  
  return { 
    valid: true, 
    user: { id: input.id, name: input.name, email: input.email, age: input.age }
  };
}
```

```typescript
// ❌ BAD - Impure, belongs in shell
function validateUserRegistration(input: UserInput): User {
  if (input.name.length < 2) {
    throw new Error('Name too short'); // Side effect: exceptions
  }
  
  const existingUser = await db.user.findByEmail(input.email); // Side effect: I/O
  if (existingUser) {
    throw new Error('Email taken');
  }
  
  console.log('Validating user...'); // Side effect: I/O
  return { ...input, createdAt: new Date() }; // Side effect: time
}
```

## Imperative Shell Rules

The shell is a thin orchestration layer:

### Responsibilities
- All I/O operations (database, network, file system)
- Dependency injection
- Getting current time, random values
- Orchestrating calls to pure functions
- Error handling and logging
- Converting between external formats and domain types

### What Goes in the Shell
- API handlers / Controllers
- Database queries
- External service calls
- Message queue producers/consumers
- File operations
- Logging

### Shell Should Be Thin
- Minimal logic - just wiring
- No business decisions
- Easy to see the flow at a glance
- Almost no branching (if/else lives in core)

### Example: Shell Orchestration

```typescript
// ✅ GOOD - Thin shell orchestrating pure functions
async function registerUserHandler(req: Request): Promise<Response> {
  // 1. Get data from outside world (I/O)
  const input = parseRequest(req);
  const existingUser = await db.user.findByEmail(input.email);
  const currentTime = new Date();
  
  // 2. Call pure core functions (no I/O here)
  const validation = validateUserRegistration(input);
  if (!validation.valid) {
    return errorResponse(400, validation.errors);
  }
  
  const availability = checkEmailAvailability(existingUser);
  if (!availability.available) {
    return errorResponse(409, availability.reason);
  }
  
  const userToCreate = prepareUserForCreation(validation.user, currentTime);
  
  // 3. Perform side effects based on decisions (I/O)
  const created = await db.user.create(userToCreate);
  await emailService.sendWelcome(created.email);
  logger.info({ userId: created.id }, 'User registered');
  
  return successResponse(201, created);
}
```

## Decision Functions Pattern

Core returns WHAT to do, shell does HOW:

```typescript
// Core: Decides what actions are needed (pure)
type UserAction = 
  | { type: 'CREATE_USER'; user: User }
  | { type: 'SEND_WELCOME_EMAIL'; email: string }
  | { type: 'NOTIFY_ADMIN'; reason: string }
  | { type: 'REJECT'; errors: string[] };

function decideRegistrationActions(
  input: UserInput,
  existingUser: User | null,
  config: RegistrationConfig
): UserAction[] {
  if (existingUser) {
    return [{ type: 'REJECT', errors: ['Email already registered'] }];
  }
  
  const actions: UserAction[] = [
    { type: 'CREATE_USER', user: buildUser(input) },
    { type: 'SEND_WELCOME_EMAIL', email: input.email }
  ];
  
  if (config.notifyAdminOnSignup) {
    actions.push({ type: 'NOTIFY_ADMIN', reason: 'New user signup' });
  }
  
  return actions;
}

// Shell: Executes the actions (impure)
async function executeActions(actions: UserAction[]): Promise<void> {
  for (const action of actions) {
    switch (action.type) {
      case 'CREATE_USER':
        await db.user.create(action.user);
        break;
      case 'SEND_WELCOME_EMAIL':
        await emailService.sendWelcome(action.email);
        break;
      case 'NOTIFY_ADMIN':
        await adminNotifier.notify(action.reason);
        break;
      case 'REJECT':
        throw new ValidationError(action.errors);
    }
  }
}
```

## Testing Benefits

### Core Tests: No Mocks Needed
```typescript
// Pure function = trivial to test
it('rejects users under 18', () => {
  const input = { name: 'John', email: 'john@test.com', age: 16 };
  
  const result = validateUserRegistration(input);
  
  expect(result.valid).toBe(false);
  expect(result.errors).toContain('Must be 18 or older');
});
```

### Shell Tests: Integration Only
```typescript
// Shell tests are integration tests - fewer needed
// because business logic is tested in core
it('persists valid user to database', async () => {
  const input = validUserInput();
  
  await registerUserHandler(mockRequest(input));
  
  const saved = await db.user.findByEmail(input.email);
  expect(saved).toBeDefined();
});
```

## Dependency Injection for Purity

When core needs external data, inject it as parameters:

```typescript
// ❌ BAD - Core depends on I/O
function calculateShippingCost(order: Order): number {
  const rates = await shippingService.getRates(); // I/O in core!
  return calculateFromRates(order, rates);
}

// ✅ GOOD - Data injected, core stays pure
function calculateShippingCost(order: Order, rates: ShippingRates): number {
  return calculateFromRates(order, rates);
}

// Shell fetches and injects
async function processOrderHandler(orderId: string) {
  const order = await db.order.findById(orderId);
  const rates = await shippingService.getRates();
  
  const cost = calculateShippingCost(order, rates); // Pure call
  
  await db.order.update(orderId, { shippingCost: cost });
}
```

## Time and Randomness

Never call `Date.now()` or `Math.random()` in core:

```typescript
// ❌ BAD - Impure
function createUser(input: UserInput): User {
  return { ...input, createdAt: new Date(), id: crypto.randomUUID() };
}

// ✅ GOOD - Time/ID injected
function createUser(input: UserInput, createdAt: Date, id: string): User {
  return { ...input, createdAt, id };
}

// Shell provides values
const user = createUser(input, new Date(), crypto.randomUUID());
```

## File Structure Convention

```
src/
├── core/                    # Functional Core
│   ├── user/
│   │   ├── validation.ts    # Pure validation functions
│   │   ├── calculations.ts  # Pure business calculations
│   │   └── types.ts         # Domain types
│   └── order/
│       ├── pricing.ts
│       └── types.ts
│
├── shell/                   # Imperative Shell
│   ├── handlers/            # API handlers
│   ├── repositories/        # Database access
│   ├── services/            # External service integrations
│   └── jobs/                # Background job handlers
│
└── shared/                  # Shared utilities (can be pure or impure)
    ├── types/
    └── utils/
```

## The Dependency Rule

**Dependencies point inward. Inner layers never know about outer layers.**

```
┌─────────────────────────────────────────────────┐
│  Infrastructure (DB schemas, Stripe SDK, HTTP)  │
│  ┌───────────────────────────────────────────┐  │
│  │  Adapters (DAOs, gateway impls, API)      │  │
│  │  ┌─────────────────────────────────────┐  │  │
│  │  │  Use Cases (orchestration, shell)   │  │  │
│  │  │  ┌───────────────────────────────┐  │  │  │
│  │  │  │  Domain (types, pure logic)   │  │  │  │
│  │  │  └───────────────────────────────┘  │  │  │
│  │  └─────────────────────────────────────┘  │  │
│  └───────────────────────────────────────────┘  │
└─────────────────────────────────────────────────┘
```

### Import Direction

Each layer may only import from layers **inside** it (closer to the center):

| Layer | May import from | Must NOT import from |
|-------|----------------|---------------------|
| Domain (`logic/`, types) | Nothing (self-contained) | Use cases, DAOs, adapters, infra |
| Use Cases (`use-cases/`) | Domain types, DAO/port **interfaces** | DAO implementations, DB schema, external SDKs |
| Adapters (`dao/*.rdbms.ts`, `external/`) | Domain types, DAO interfaces, infra | Use cases |
| Infrastructure (`db/schema.ts`, config) | Nothing domain-specific | Use cases, adapters |

### In This Project

- **Domain**: `logic/` (pure functions like `decideReconciliation`, `computeFinancialState`), domain types, error types
- **Use Cases**: `use-cases/` (orchestration via Effect generators, depends on DAO/port interfaces via `Context.Tag`)
- **Adapters**: `dao/*.rdbms.ts`, `external/stripe-gateway.ts`, API handlers
- **Infrastructure**: `db/schema.ts`, `db/index.ts`, Drizzle config

### Key Rules

- Use cases depend on **DAO interfaces** (`Context.Tag`), never on RDBMS implementations
- Storage details (table names, index names, constraint names) stay in the adapter layer
- Domain types and error tags are the shared vocabulary — they flow outward, not inward
- When a use case needs to react to a storage-level event (e.g., constraint violation), the DAO should translate it into a domain-meaningful error tag

### Accepted Trade-offs

Pragmatism over purity when the cost of abstraction outweighs the benefit:

- **Safety-net constraint handling**: `captureHnhlSecondHalf` references a constraint name (`idx_payment_attempts_active_installment`) directly — the constraint only fires in a rare race window already guarded at the application level. Adding a dedicated DAO error type for an edge case that should almost never happen was deemed over-engineering. If the pattern recurs, refactor into the DAO layer.

Document any new trade-offs here so they remain visible and can be revisited.

## Quick Reference

| Aspect | Functional Core | Imperative Shell |
|--------|-----------------|------------------|
| I/O | ❌ Never | ✅ Yes |
| Side effects | ❌ None | ✅ All here |
| Business logic | ✅ All here | ❌ Minimal |
| Testability | Unit tests, no mocks | Integration tests |
| Size | Large, complex | Thin, simple |
| Decisions | Makes them | Executes them |

## Anti-Patterns to Avoid

- ❌ Business logic in handlers/controllers
- ❌ Database calls inside validation functions
- ❌ `new Date()` in core functions
- ❌ Throwing exceptions for expected cases in core
- ❌ Mocking in unit tests (sign of impure core)
- ❌ Thick shell with conditionals and business rules
- ❌ Core importing shell modules
- ❌ Use cases importing DAO implementations or DB schema directly
- ❌ Storage details (table/index/constraint names) leaking into use cases without documented trade-off

## Summary

1. **Core is pure**: No I/O, no side effects, deterministic
2. **Shell is thin**: Only orchestration and I/O
3. **Dependencies point inward**: Inner layers never import from outer layers
4. **Inject dependencies**: Pass external data as parameters
5. **Return decisions**: Core says what, shell does how
6. **Test easily**: Core with unit tests, shell with integration tests
7. **Document trade-offs**: When pragmatism wins, record it in Accepted Trade-offs

## Input Validation: Invariants vs Sanitization

The codebase follows the Functional Core / Imperative Shell pattern. An
important distinction applies to `Math.max(0, ...)` clamps found in core logic:

The shell rejects invalid inputs with clear error messages so integration bugs
surface immediately. The core trusts its inputs are valid and only enforces
domain invariants that hold regardless of input correctness.

# Test-Driven Development

TDD is the fundamental practice. Every line of production code must be written in response to a failing test.

**For how to write good tests**, load the `testing` skill. This skill focuses on the TDD workflow/process.

---

## TEST LIST → RED-GREEN-REFACTOR

### Step 0: TEST LIST (Before Any Code)

Before writing any code or tests, **think about the behavior** you need to implement and create a concrete test list.

#### Why a Test List?

- Forces you to think about behavior **before** implementation
- Provides a roadmap so you don't get lost mid-cycle
- Reveals edge cases and boundary conditions upfront
- Prevents "what do I test next?" paralysis
- Keeps scope focused — you know when you're done

#### How to Create a Test List

1. **Start from the desired behavior** — What should the feature do?
2. **List the happy path(s)** — The main success scenarios
3. **List edge cases** — Boundaries, empty inputs, invalid data, error conditions
4. **List any rejection/validation cases** — What should be refused?
5. **Order by complexity** — Start with the simplest case, build up

#### Test List Format

Write each item as a short behavior description (not implementation):

```
Test List: User Registration
- [x] should create a user with valid name and email
- [x] should reject empty name
- [ ] should reject name shorter than 2 characters
- [ ] should reject invalid email format
- [ ] should reject duplicate email
- [ ] should assign default role when none specified
- [ ] should reject users under 18
```

Check items off (`[x]`) as you complete each RED-GREEN-REFACTOR cycle.

#### Rules for the Test List

- **Write the list BEFORE the first test** — This is a thinking step, not a coding step
- **Each item = one RED-GREEN-REFACTOR cycle** — Keep items small and focused
- **The list is a living document** — Add items as you discover new cases during implementation
- **Don't over-plan** — You don't need to capture every possible test upfront; add as you learn
- **Remove items** if they turn out to be unnecessary or duplicated

---

### Step 1: RED — Write ONE Failing Test
- Pick the **next unchecked item** from your test list
- Write **exactly ONE test** — never write multiple tests at once
- NO production code until you have a failing test
- Test describes desired behavior, not implementation
- Test should fail for the right reason
- **STOP after writing one test** — do NOT proceed to write the next test until this one is GREEN and committed

### Step 2: GREEN — Minimum Code to Pass
- Write ONLY enough code to make the test pass
- Resist adding functionality not demanded by a test
- Commit immediately after green

### Step 3: REFACTOR — Assess Improvements
- Assess AFTER every green (but only refactor if it adds value)
- Commit before refactoring
- All tests must pass after refactoring

### Step 4: Repeat (ONE test at a time)
- Check off the completed item in your test list
- Pick the **next single item** and go back to RED
- **NEVER batch multiple tests** — the cycle is always: one test → make it pass → refactor → next test
- Continue until the entire test list is checked off
- If new cases were discovered, add them and continue

---

## ONE TEST AT A TIME — Non-Negotiable

**This is the most important rule of TDD in this project.**

### The Rule

Write **exactly one failing test**, make it pass, refactor, commit. Only **then** write the next test.

### Why This Matters

- Multiple failing tests at once means you're **guessing** at the design, not discovering it
- You lose the fast feedback loop — the whole point of TDD
- You can't take the simplest step when multiple tests are demanding different things
- It creates merge-conflict-sized changes instead of small, safe increments

### What "One Test at a Time" Means in Practice

1. **Write ONE `it(...)` block** — not two, not three, ONE
2. **Run the test suite** — confirm exactly ONE new failure
3. **Write the minimum code** to make that ONE test pass
4. **All tests green** → commit
5. **Only NOW** write the next `it(...)` block

### Common Violations to Watch For

- ❌ Writing all tests from the test list at once, then implementing
- ❌ Writing 2-3 "related" tests before implementing any of them
- ❌ Adding the next test before committing the current GREEN
- ❌ Writing a test, then "while I'm here" adding another
- ❌ Scaffolding multiple `it(...)` blocks with `// TODO` or `.skip`

### If Tempted to Write Multiple Tests

**Stop. Pick the ONE simplest test. Write it. Make it pass. Commit. Then write the next.**

The test list already captures what you need to do — it exists so you don't have to hold everything in your head. Trust the list, work through it one item at a time.

### AI Agent: No Batching for Efficiency

This rule applies to AI coding agents (Cursor, Copilot, etc.) equally. The temptation to "save round-trips" by writing 5 tests at once, running them all, and committing is **not TDD** — it is batch-and-verify.

**Explicitly forbidden for AI agents:**
- ❌ Writing all tests from a test list section in one edit, then running them together
- ❌ Writing the implementation upfront and then adding tests that pass immediately (no RED phase)
- ❌ Combining multiple test list items into a single RED-GREEN cycle "because they're related"
- ❌ Justifying batching with "the DB isn't running" or "to reduce latency"

**Required behavior for AI agents:**
1. Write exactly ONE `Deno.test(...)` / `it(...)` block
2. Run the test suite — confirm exactly ONE new failure (RED)
3. Write the minimum production code to pass
4. Run the test suite — confirm all GREEN
5. Commit
6. Only then move to the next test list item

If infrastructure (DB, services) is unavailable, **stop and resolve that first** — do not skip RED/GREEN verification.

---

## TDD Evidence in Commit History

### Default Expectation

Commit history should show clear TEST LIST → RED → GREEN → REFACTOR progression.

**Ideal progression:**
```
commit 000111: test: add test list for user authentication
commit abc123: test: add failing test for user authentication
commit def456: feat: implement user authentication to pass test
commit ghi789: refactor: extract validation logic for clarity
```

### Rare Exceptions

TDD evidence may not be linearly visible in commits in these cases:

**1. Multi-Session Work**
- Feature spans multiple development sessions
- Work done with TDD in each session
- Commits organized for PR clarity rather than strict TDD phases
- **Evidence**: Tests exist, all passing, implementation matches test requirements

**2. Context Continuation**
- Resuming from previous work
- Original RED phase done in previous session/commit
- Current work continues from that point
- **Evidence**: Reference to RED commit in PR description

**3. Refactoring Commits**
- Large refactors after GREEN
- Multiple small refactors combined into single commit
- All tests remained green throughout
- **Evidence**: Commit message notes "refactor only, no behavior change"

### Documenting Exceptions in PRs

When exception applies, document in PR description:

```markdown
## TDD Evidence

TEST LIST: commit a1b2c3d (test list for shopping cart)
RED phase: commit c925187 (added failing tests for shopping cart)
GREEN phase: commits 5e0055b, 9a246d0 (implementation + bug fixes)
REFACTOR: commit 11dbd1a (test isolation improvements)

Test Evidence:
✅ 4/4 tests passing (7.7s with 4 workers)
```

**Important**: Exception is for EVIDENCE presentation, not TDD practice. TDD process must still be followed - these are cases where commit history doesn't perfectly reflect the process that was actually followed.

---

## Coverage Verification - CRITICAL

### NEVER Trust Coverage Claims Without Verification

**Always run coverage yourself before approving PRs.**

### Verification Process

**Before approving any PR claiming "100% coverage":**

1. Check out the branch
   ```bash
   git checkout feature-branch
   ```

2. Run coverage verification:
   ```bash
   cd packages/core
   pnpm test:coverage
   # OR
   pnpm exec vitest run --coverage
   ```

3. Verify ALL metrics hit 100%:
   - Lines: 100% ✅
   - Statements: 100% ✅
   - Branches: 100% ✅
   - Functions: 100% ✅

4. Check that tests are behavior-driven (not testing implementation details)

**For anti-patterns that create fake coverage (coverage theater)**, see the `testing` skill.

### Reading Coverage Output

Look for the "All files" line in coverage summary:

```
File           | % Stmts | % Branch | % Funcs | % Lines | Uncovered Line #s
---------------|---------|----------|---------|---------|-------------------
All files      |     100 |      100 |     100 |     100 |
setup.ts       |     100 |      100 |     100 |     100 |
context.ts     |     100 |      100 |     100 |     100 |
endpoints.ts   |     100 |      100 |     100 |     100 |
```

✅ This is 100% coverage - all four metrics at 100%.

### Red Flags

Watch for these signs of incomplete coverage:

❌ **PR claims "100% coverage" but you haven't verified**
- Never trust claims without running coverage yourself

❌ **Coverage summary shows <100% on any metric**
```
All files      |   97.11 |    93.97 |   81.81 |   97.11 |
```
- This is NOT 100% coverage (Functions: 81.81%, Lines: 97.11%)

❌ **"Uncovered Line #s" column shows line numbers**
```
setup.ts       |   95.23 |      100 |      60 |   95.23 | 45-48, 52-55
```
- Lines 45-48 and 52-55 are not covered

❌ **Coverage gaps without explicit exception documentation**
- If coverage <100%, exception should be documented (see Exception Process below)

### When Coverage Drops, Ask

**"What business behavior am I not testing?"**

NOT "What line am I missing?"

Add tests for behavior, and coverage follows naturally.

---

## 100% Coverage Exception Process

### Default Rule: 100% Coverage Required

No exceptions without explicit approval and documentation.

### Requesting an Exception

If 100% coverage cannot be achieved:

**Step 1: Document in package README**

Explain:
- Current coverage metrics
- WHY 100% cannot be achieved in this package
- WHERE the missing coverage will come from (integration tests, E2E, etc.)

**Step 2: Get explicit approval**

From project maintainer or team lead

**Step 3: Document in CLAUDE.md**

Under "Test Coverage: 100% Required" section, list the exception

**Example Exception:**

```markdown
## Current Exceptions

- **Next.js Adapter**: 86% function coverage
  - Documented in `/packages/nextjs-adapter/README.md`
  - Missing coverage from SSR functions (tested in E2E layer)
  - Approved: 2024-11-15
```

### Remember

The burden of proof is on the requester. 100% is the default expectation.

---

## Development Workflow

### Adding a New Feature

1. **Create test list** - think about all behaviors and edge cases
2. **Pick first item** - start with the simplest case
3. **Write failing test** - describe expected behavior
4. **Run test** - confirm it fails (`pnpm test:watch`)
5. **Implement minimum** - just enough to pass
6. **Run test** - confirm it passes
7. **Refactor if valuable** - improve code structure
8. **Commit** - with conventional commit message
9. **Check off item** - mark as done in test list
10. **Repeat from step 2** - until test list is complete

### Workflow Example

```markdown
# 0. Create test list
Test List: Create User
- [ ] should create a user with valid name
- [ ] should reject empty user names
- [ ] should reject names shorter than 2 characters
```

```bash
# 1. Pick first item: "should create a user with valid name"

# 2. Write failing test
it('should create a user with valid name', () => {
  const result = createUser({ id: 'user-123', name: 'Alice' });
  expect(result.success).toBe(true);
}); # ❌ Test fails (no implementation)

# 3. Implement minimum code
function createUser(input) {
  return { success: true, user: input };
} # ✅ Test passes

# 4. Commit
git commit -m "feat: create user with valid name"

# 5. Check off and pick next: "should reject empty user names"

# 6. Write failing test
it('should reject empty user names', () => {
  const result = createUser({ id: 'user-123', name: '' });
  expect(result.success).toBe(false);
}); # ❌ Test fails

# 7. Implement minimum code
if (user.name === '') {
  return { success: false, error: 'Name required' };
} # ✅ Test passes

# 8. Refactor if needed, commit, check off, continue...
```

---

### Fixing a Bug

Bug fixes follow the same RED-GREEN-REFACTOR cycle. **Never fix a bug without first writing a failing test that reproduces it.**

1. **Write a failing test** that exposes the bug (RED)
2. **Run test** — confirm it fails for the right reason (the bug)
3. **Fix the bug** — minimum change to make the test pass (GREEN)
4. **Run all tests** — confirm no regressions
5. **Refactor if valuable**
6. **Commit** — with `fix:` conventional commit message

**Why test-first for bugs:**
- The failing test **proves** the bug exists (not just a hunch)
- The passing test **proves** the fix works
- The test **prevents** the bug from recurring (regression test)
- Without a test first, you can't be sure the fix actually addresses the reported behavior

**This applies equally to bugs found by:**
- Code review (e.g. BugBot findings)
- Manual testing
- Production incidents
- Reading code and spotting a logic error

**Common violation:** Fixing the code first "because it's obvious," then adding a test after. This skips the RED phase — you never verified the test would have caught the bug.

---

## Commit Messages

Use conventional commits format:

```
feat: add user role-based permissions
fix: correct email validation regex
refactor: extract user validation logic
test: add edge cases for permission checks
docs: update architecture documentation
```

**Format:**
- `feat:` - New feature
- `fix:` - Bug fix
- `refactor:` - Code change that neither fixes bug nor adds feature
- `test:` - Adding or updating tests
- `docs:` - Documentation changes

---

## Pull Request Requirements

Before submitting PR:

- [ ] All tests must pass
- [ ] All linting and type checks must pass
- [ ] **Coverage verification REQUIRED** - claims must be verified before review/approval
- [ ] PRs focused on single feature or fix
- [ ] Include behavior description (not implementation details)

**Example PR Description:**

```markdown
## Summary

Adds support for user role-based permissions with configurable access levels.

## Behavior Changes

- Users can now have multiple roles with fine-grained permissions
- Permission check via `hasPermission(user, resource, action)`
- Default role assigned if not specified

## Test Evidence

✅ 42/42 tests passing
✅ 100% coverage verified (see coverage report)

## TDD Evidence

TEST LIST: commit 3b2a1c0 (test list for permission system)
RED: commit 4a3b2c1 (failing tests for permission system)
GREEN: commit 5d4e3f2 (implementation)
REFACTOR: commit 6e5f4a3 (extract permission resolution logic)
```

---

## Refactoring Priority

After green, classify any issues:

| Priority | Action | Examples |
|----------|--------|----------|
| Critical | Fix now | Mutations, knowledge duplication, >3 levels nesting |
| High | This session | Magic numbers, unclear names, >30 line functions |
| Nice | Later | Minor naming, single-use helpers |
| Skip | Don't change | Already clean code |

For detailed refactoring methodology, load the `refactoring` skill.

---

## Test Infrastructure Is Not Production Code

TDD applies to **production code** — code that implements business behavior. Test infrastructure (harnesses, factories, mocks, stubs, helpers) is exempt from the RED-GREEN-REFACTOR cycle.

### What Counts as Test Infrastructure

- **Test factories** (`*DaoTest`, `PaymentGatewayTest`, `getMockUser`, etc.)
- **Mock/stub Layer builders** for Effect services
- **Test helpers** (DB setup/teardown, request builders, assertion helpers)
- **Fixture data** and shared test constants

### Why It's Exempt

- Test infrastructure has no business behavior to drive with tests
- Testing a mock tests the framework (`Layer.succeed`, `??` operator), not your code
- The real validation happens when production tests *use* the infrastructure — if the mock is wrong, those tests will fail
- Writing tests for test helpers leads to an infinite regression (who tests the test tests?)

### What to Do Instead

- **Just write it.** Create the factory/mock/helper directly, no RED phase needed.
- **Trust implicit validation.** The production-code tests that use the infrastructure will catch any issues.
- **Keep it simple.** Factories should be thin wrappers with obvious defaults — if it's complex enough to need its own tests, it's probably doing too much.

---

## Anti-Patterns to Avoid

- ❌ Jumping into RED without a test list
- ❌ **Writing more than one failing test at a time** (most common violation!)
- ❌ Writing production code without failing test
- ❌ Testing implementation details (spies on internal methods)
- ❌ 1:1 mapping between test files and implementation files
- ❌ Using `let`/`beforeEach` for test data
- ❌ Trusting coverage claims without verification
- ❌ Mocking the function being tested
- ❌ Redefining schemas in test files
- ❌ Factories returning partial/incomplete objects
- ❌ Speculative code ("just in case" logic without tests)

**For detailed testing anti-patterns**, load the `testing` skill.

---

## Summary Checklist

Before marking work complete:

- [ ] Test list created before first test
- [ ] Only ONE test written per RED-GREEN-REFACTOR cycle (never batched)
- [ ] All test list items checked off (or explicitly removed with reason)
- [ ] Every production code line has a failing test that demanded it
- [ ] Commit history shows TDD evidence (or documented exception)
- [ ] All tests pass
- [ ] Coverage verified at 100% (or exception documented)
- [ ] Test factories used (no `let`/`beforeEach`)
- [ ] Tests verify behavior (not implementation details)
- [ ] Refactoring assessed and applied if valuable
- [ ] Conventional commit messages used

# Testing Patterns

## Core Principle

**Test behavior, not implementation.** 100% coverage through business behavior, not implementation details.

**Example:** Validation code in `payment-validator.ts` gets 100% coverage by testing `processPayment()` behavior, NOT by directly testing validator functions.

---

## Test Through Public API Only

Never test implementation details. Test behavior through public APIs.

**Why this matters:**
- Tests remain valid when refactoring
- Tests document intended behavior
- Tests catch real bugs, not implementation changes

### Examples

❌ **WRONG - Testing implementation:**
```typescript
// ❌ Testing HOW (implementation detail)
it('should call validateAmount', () => {
  const spy = jest.spyOn(validator, 'validateAmount');
  processPayment(payment);
  expect(spy).toHaveBeenCalled(); // Tests HOW, not WHAT
});

// ❌ Testing private methods
it('should validate CVV format', () => {
  const result = validator._validateCVV('123'); // Private method!
  expect(result).toBe(true);
});

// ❌ Testing internal state
it('should set isValidated flag', () => {
  processPayment(payment);
  expect(processor.isValidated).toBe(true); // Internal state
});
```

✅ **CORRECT - Testing behavior through public API:**
```typescript
it('should reject negative amounts', () => {
  const payment = getMockPayment({ amount: -100 });
  const result = processPayment(payment);
  expect(result.success).toBe(false);
  expect(result.error).toContain('Amount must be positive');
});

it('should reject invalid CVV', () => {
  const payment = getMockPayment({ cvv: '12' }); // Only 2 digits
  const result = processPayment(payment);
  expect(result.success).toBe(false);
  expect(result.error).toContain('Invalid CVV');
});

it('should process valid payments', () => {
  const payment = getMockPayment({ amount: 100, cvv: '123' });
  const result = processPayment(payment);
  expect(result.success).toBe(true);
  expect(result.data.transactionId).toBeDefined();
});
```

---

## Coverage Through Behavior

Validation code gets 100% coverage by testing the behavior it protects:

```typescript
// Tests covering validation WITHOUT testing validator directly
describe('processPayment', () => {
  it('should reject negative amounts', () => {
    const payment = getMockPayment({ amount: -100 });
    const result = processPayment(payment);
    expect(result.success).toBe(false);
  });

  it('should reject amounts over 10000', () => {
    const payment = getMockPayment({ amount: 15000 });
    const result = processPayment(payment);
    expect(result.success).toBe(false);
  });

  it('should reject invalid CVV', () => {
    const payment = getMockPayment({ cvv: '12' });
    const result = processPayment(payment);
    expect(result.success).toBe(false);
  });

  it('should process valid payments', () => {
    const payment = getMockPayment({ amount: 100, cvv: '123' });
    const result = processPayment(payment);
    expect(result.success).toBe(true);
  });
});

// ✅ Result: payment-validator.ts has 100% coverage through behavior
```

**Key insight:** When coverage drops, ask **"What business behavior am I not testing?"** not "What line am I missing?"

---

## Test Factory Pattern

For test data, use factory functions with optional overrides.

### Core Principles

1. Return complete objects with sensible defaults
2. Accept `Partial<T>` overrides for customization
3. Validate with real schemas (don't redefine)
4. NO `let`/`beforeEach` - use factories for fresh state

### Basic Pattern

```typescript
const getMockUser = (overrides?: Partial<User>): User => {
  return UserSchema.parse({
    id: 'user-123',
    name: 'Test User',
    email: 'test@example.com',
    role: 'user',
    ...overrides,
  });
};

// Usage
it('creates user with custom email', () => {
  const user = getMockUser({ email: 'custom@example.com' });
  const result = createUser(user);
  expect(result.success).toBe(true);
});
```

### Complete Factory Example

```typescript
import { UserSchema } from '@/schemas'; // Import real schema

const getMockUser = (overrides?: Partial<User>): User => {
  return UserSchema.parse({
    id: 'user-123',
    name: 'Test User',
    email: 'test@example.com',
    role: 'user',
    isActive: true,
    createdAt: new Date('2024-01-01'),
    ...overrides,
  });
};
```

**Why validate with schema?**
- Ensures test data is valid according to production schema
- Catches breaking changes early (schema changes fail tests)
- Single source of truth (no schema redefinition)

### Factory Composition

For nested objects, compose factories:

```typescript
const getMockItem = (overrides?: Partial<Item>): Item => {
  return ItemSchema.parse({
    id: 'item-1',
    name: 'Test Item',
    price: 100,
    ...overrides,
  });
};

const getMockOrder = (overrides?: Partial<Order>): Order => {
  return OrderSchema.parse({
    id: 'order-1',
    items: [getMockItem()],      // ✅ Compose factories
    customer: getMockCustomer(),  // ✅ Compose factories
    payment: getMockPayment(),    // ✅ Compose factories
    ...overrides,
  });
};

// Usage - override nested objects
it('calculates total with multiple items', () => {
  const order = getMockOrder({
    items: [
      getMockItem({ price: 100 }),
      getMockItem({ price: 200 }),
    ],
  });
  expect(calculateTotal(order)).toBe(300);
});
```

### Anti-Patterns

❌ **WRONG: Using `let` and `beforeEach`**
```typescript
let user: User;
beforeEach(() => {
  user = { id: 'user-123', name: 'Test User', ... };  // Shared mutable state!
});

it('test 1', () => {
  user.name = 'Modified User';  // Mutates shared state
});

it('test 2', () => {
  expect(user.name).toBe('Test User');  // Fails! Modified by test 1
});
```

✅ **CORRECT: Factory per test**
```typescript
it('test 1', () => {
  const user = getMockUser({ name: 'Modified User' });  // Fresh state
  // ...
});

it('test 2', () => {
  const user = getMockUser();  // Fresh state, not affected by test 1
  expect(user.name).toBe('Test User');  // ✅ Passes
});
```

❌ **WRONG: Incomplete objects**
```typescript
const getMockUser = () => ({
  id: 'user-123',  // Missing name, email, role!
});
```

✅ **CORRECT: Complete objects**
```typescript
const getMockUser = (overrides?: Partial<User>): User => {
  return UserSchema.parse({
    id: 'user-123',
    name: 'Test User',
    email: 'test@example.com',
    role: 'user',
    ...overrides,  // All required fields present
  });
};
```

❌ **WRONG: Redefining schemas in tests**
```typescript
// ❌ Schema already defined in src/schemas/user.ts!
const UserSchema = z.object({ ... });
const getMockUser = () => UserSchema.parse({ ... });
```

✅ **CORRECT: Import real schema**
```typescript
import { UserSchema } from '@/schemas/user';

const getMockUser = (overrides?: Partial<User>): User => {
  return UserSchema.parse({
    id: 'user-123',
    name: 'Test User',
    email: 'test@example.com',
    ...overrides,
  });
};
```

---

## Coverage Theater Detection

Watch for these patterns that give fake 100% coverage:

### Pattern 1: Mock the function being tested

❌ **WRONG** - Gives 100% coverage but tests nothing:
```typescript
it('calls validator', () => {
  const spy = jest.spyOn(validator, 'validate');
  validate(payment);
  expect(spy).toHaveBeenCalled(); // Meaningless assertion
});
```

✅ **CORRECT** - Test actual behavior:
```typescript
it('should reject invalid payment', () => {
  const payment = getMockPayment({ amount: -100 });
  const result = validate(payment);
  expect(result.success).toBe(false);
  expect(result.error).toContain('Amount must be positive');
});
```

### Pattern 2: Test only that function was called

❌ **WRONG** - No behavior validation:
```typescript
it('processes payment', () => {
  const spy = jest.spyOn(processor, 'process');
  handlePayment(payment);
  expect(spy).toHaveBeenCalledWith(payment); // So what?
});
```

✅ **CORRECT** - Verify the outcome:
```typescript
it('should process payment and return transaction ID', () => {
  const payment = getMockPayment();
  const result = handlePayment(payment);
  expect(result.success).toBe(true);
  expect(result.transactionId).toBeDefined();
});
```

### Pattern 3: Test trivial getters/setters

❌ **WRONG** - Testing implementation, not behavior:
```typescript
it('sets amount', () => {
  payment.setAmount(100);
  expect(payment.getAmount()).toBe(100); // Trivial
});
```

✅ **CORRECT** - Test meaningful behavior:
```typescript
it('should calculate total with tax', () => {
  const order = createOrder({ items: [item1, item2] });
  const total = order.calculateTotal();
  expect(total).toBe(230); // 200 + 15% tax
});
```

### Pattern 4: 100% line coverage, 0% branch coverage

❌ **WRONG** - Missing edge cases:
```typescript
it('validates payment', () => {
  const result = validate(getMockPayment());
  expect(result.success).toBe(true); // Only happy path!
});
// Missing: negative amounts, invalid CVV, missing fields, etc.
```

✅ **CORRECT** - Test all branches:
```typescript
describe('validate payment', () => {
  it('should reject negative amounts', () => {
    const payment = getMockPayment({ amount: -100 });
    expect(validate(payment).success).toBe(false);
  });

  it('should reject amounts over limit', () => {
    const payment = getMockPayment({ amount: 15000 });
    expect(validate(payment).success).toBe(false);
  });

  it('should reject invalid CVV', () => {
    const payment = getMockPayment({ cvv: '12' });
    expect(validate(payment).success).toBe(false);
  });

  it('should accept valid payments', () => {
    const payment = getMockPayment();
    expect(validate(payment).success).toBe(true);
  });
});
```

---

## No 1:1 Mapping Between Tests and Implementation

Don't create test files that mirror implementation files.

❌ **WRONG:**
```
src/
  payment-validator.ts
  payment-processor.ts
  payment-formatter.ts
tests/
  payment-validator.test.ts  ← 1:1 mapping
  payment-processor.test.ts  ← 1:1 mapping
  payment-formatter.test.ts  ← 1:1 mapping
```

✅ **CORRECT:**
```
src/
  payment-validator.ts
  payment-processor.ts
  payment-formatter.ts
tests/
  process-payment.test.ts  ← Tests behavior, not implementation files
```

**Why:** Implementation details can be refactored without changing tests. Tests verify behavior remains correct regardless of how code is organized internally.

---

## Summary Checklist

When writing tests, verify:

- [ ] Testing behavior through public API (not implementation details)
- [ ] No mocks of the function being tested
- [ ] No tests of private methods or internal state
- [ ] Factory functions return complete, valid objects
- [ ] Factories validate with real schemas (not redefined in tests)
- [ ] Using Partial<T> for type-safe overrides
- [ ] No `let`/`beforeEach` - use factories for fresh state
- [ ] Edge cases covered (not just happy path)
- [ ] Tests would pass even if implementation is refactored
- [ ] No 1:1 mapping between test files and implementation files
