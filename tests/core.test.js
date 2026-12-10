// Rules of CI Pulse (widget/scripts/core.js), run with: node --test tests
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

const window = {};
vm.runInNewContext(fs.readFileSync(path.join(__dirname, "../widget/scripts/core.js"), "utf8"), { window });
const core = window.CiPulseCore;
// Results come from another realm (vm): copy them into this one so deepEqual compares values only.
const plain = v => JSON.parse(JSON.stringify(v));
const C = new Proxy(core, { get: (o, k) => typeof o[k] === "function" ? (...a) => { const r = o[k](...a); return r && typeof r === "object" ? plain(r) : r; } : o[k] });
const TOKEN = "github_pat_" + "a".repeat(40);
const now = Date.parse("2026-12-08T12:00:00Z");
const pr = extra => ({ checks: [], hasCi: true, createdAt: "2026-12-08T09:00:00Z", merge: "", review: "", ...extra });
const ck = (name, state) => ({ name, state });

test("repositories: valid ones kept, bad ones named, at most eight", () => {
    const r = C.parseRepos("a/one, a/one, nope, b/two , " + Array.from({ length: 9 }, (_, i) => `c/r${i}`).join(","));
    assert.equal(r.repos[0].full, "a/one");
    assert.equal(r.repos.length, 8);
    assert.ok(r.errors.some(e => e.includes("“nope” is not owner/repo")));
    assert.ok(r.errors.some(e => e.includes("only the first 8")));
});

test("tokens: one per owner, a bare one for the rest, never echoed in errors", () => {
    const t = core.parseTokens(`Northwind=${TOKEN}, mara-dev=short, ${TOKEN.replace("a", "b")}`);
    assert.equal(t.for("northwind"), TOKEN);
    assert.equal(t.for("someone"), TOKEN.replace("a", "b"));
    assert.equal(t.errors.length, 1);
    assert.ok(!t.errors[0].includes("short"));
    assert.ok(t.errors[0].includes("mara-dev"));
});

test("deploy watch: repo@branch: workflow > job; the job is optional; bad entries explained", () => {
    // Entries split only before the next owner/repo@, so a matrix job name may hold a comma.
    const w = C.parseWatches("bad entry, northwind/api@main: Publish image > push (amd64, ghcr), northwind/web@release/2: Release, x/y@main:");
    assert.deepEqual(w.watches.map(x => [x.repo, x.branch, x.workflow, x.job]),
        [["northwind/api", "main", "Publish image", "push (amd64, ghcr)"], ["northwind/web", "release/2", "Release", ""]]);
    assert.equal(w.errors.length, 2);
    assert.ok(w.errors.some(e => e.includes("names no workflow")));
});

test("checks from REST and GraphQL read the same", () => {
    assert.equal(C.checkState("completed", "success"), "pass");
    assert.equal(C.checkState("COMPLETED", "FAILURE"), "fail");
    assert.equal(C.checkState("IN_PROGRESS", null), "run");
    assert.equal(C.checkState("queued", null), "queue");
    assert.equal(C.checkState("WAITING", null), "approval");
    assert.equal(C.checkState("completed", "action_required"), "approval");
    assert.equal(C.statusState("pending"), "run");
});

test("a failed check outranks everything, and says which", () => {
    const s = C.classify(pr({ checks: [ck("build", "pass"), ck("Docker image", "fail"), ck("lint", "fail")], merge: "CLEAN" }), now);
    assert.deepEqual(s, { status: "failed", why: "Docker image failed (+1)" });
});

test("ready to merge needs GitHub's merge state, not just green checks", () => {
    const green = [ck("build", "pass"), ck("test", "pass")];
    assert.equal(C.classify(pr({ checks: green, merge: "CLEAN" }), now).status, "ready");
    assert.equal(C.classify(pr({ checks: green, merge: "BLOCKED", review: "REVIEW_REQUIRED" }), now).why, "Needs an approving review");
    assert.equal(C.classify(pr({ checks: green, merge: "DIRTY" }), now).why, "Merge conflicts");
    assert.equal(C.classify(pr({ checks: green, merge: "BEHIND" }), now).status, "blocked");
    assert.equal(C.classify(pr({ checks: green, merge: "" }), now).status, "passed");
    assert.equal(C.classify(pr({ checks: green, merge: "UNKNOWN" }), now).status, "passed");
});

test("no CI, checks not started yet and an unreadable pull request are three different things", () => {
    assert.deepEqual(C.classify(pr({ hasCi: false, merge: "CLEAN" }), now), { status: "ready", why: "No CI" });
    assert.deepEqual(C.classify(pr({ hasCi: false }), now), { status: "noci", why: "No CI" });
    assert.equal(C.classify(pr({ createdAt: "2026-12-08T11:57:00Z" }), now).why, "Checks not started yet");
    assert.equal(C.classify(pr({ unknown: true }), now).status, "unknown");
    assert.ok(!core.NEEDS.includes("unknown"));
});

test("drafts sit last whatever their checks say", () => {
    const d = C.classify(pr({ draft: true, checks: [ck("build", "fail")] }), now);
    assert.deepEqual(d, { status: "draft", why: "Draft · build failed" });
    assert.ok(C.rank(d) > C.rank({ status: "noci" }));
});

test("running shows the check, approval and review are told apart", () => {
    assert.equal(C.classify(pr({ checks: [ck("lint", "pass"), ck("build", "run")] }), now).why, "build running");
    assert.equal(C.classify(pr({ checks: [ck("lint", "approval")], approvalSuite: true }), now).status, "approval");
    assert.equal(C.classify(pr({ checks: [ck("lint", "pass")], reviewRequested: true, merge: "BLOCKED" }), now).status, "review");
});

test("attention order follows the owner's list; a new pull request sits above running ones", () => {
    const list = ["draft", "noci", "blocked", "approval", "running", "ready", "review", "failed"].map(status => ({ status }));
    list.push({ status: "passed", isNew: true });
    const got = list.sort(C.order).map(p => p.status + (p.isNew ? "*" : ""));
    assert.deepEqual(got, ["failed", "review", "ready", "passed*", "running", "approval", "blocked", "noci", "draft"]);
});

test("image ready only when the named publishing job succeeded", () => {
    const run = { status: "completed", conclusion: "success" };
    const jobs = [{ name: "build", status: "completed", conclusion: "success" }, { name: "push", status: "completed", conclusion: "success" }];
    const w = { workflow: "Publish", branch: "main", job: "push" };
    assert.equal(C.deployState(w, run, jobs).status, "ready");
    assert.equal(C.deployState({ ...w, job: "" }, run, jobs).status, "passed");
    assert.equal(C.deployState({ ...w, job: "deploy" }, run, jobs).status, "error");
    const skipped = [jobs[0], { name: "push", status: "completed", conclusion: "skipped" }];
    assert.equal(C.deployState(w, run, skipped).status, "passed");
});

test("a build in progress reports its job, step and progress", () => {
    const d = C.deployState({ workflow: "Publish", branch: "main", job: "push" }, { status: "in_progress" }, [
        { name: "build", status: "completed", conclusion: "success" },
        { name: "push", status: "in_progress", steps: [{ name: "Login", status: "completed" }, { name: "Pushing layers", status: "in_progress" }] }]);
    assert.deepEqual([d.status, d.why, d.done, d.total], ["building", "push · Pushing layers", 1, 2]);
    assert.equal(C.deployState({ workflow: "Publish", branch: "main" }, null, []).status, "none");
    assert.equal(C.deployState({ workflow: "P", branch: "main", job: "push" }, { status: "completed", conclusion: "failure" },
        [{ name: "push", status: "completed", conclusion: "failure" }]).why, "Publishing failed");
});

test("age reads an ISO time or a number", () => {
    assert.equal(core.ago("2026-12-08T11:46:00Z", now), "14 min");
    assert.equal(core.ago(now - 14 * 60000, now), "14 min");
    assert.equal(core.ago(now, now), "now");
    assert.equal(core.ago("nonsense", now), "");
});
