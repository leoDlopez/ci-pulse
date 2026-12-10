(() => {
    "use strict";
    // Invented data for ?demo (previews and screenshots): three repositories of two owners, one without CI, and two
    // watched builds. It goes through the same rules as live data. Nothing here runs unless the URL asks for it.
    if (!/[?&]demo\b/.test(location.search)) return;
    const q = new URLSearchParams(location.search);
    if (q.get("style")) window.widgetStyle = q.get("style");
    if (q.get("t")) window.transparency = Number(q.get("t"));

    window.CiPulseDemo = C => {
        const m = 60000, at = min => new Date(Date.now() - min * m).toISOString();
        const S = { p: "pass", r: "run", f: "fail", q: "queue", a: "approval" };
        const checks = (names, states) => names.map((name, i) => ({ name, state: S[states[i]] }));
        const API = ["build", "Docker image", "Conventional Commit title"], WEB = ["lint", "build"];
        const pr = (repo, number, title, author, min, extra) => ({ repo: `${repo}`, number, title, author, createdAt: at(min),
            url: `https://github.com/${repo}/pull/${number}`, hasCi: true, checks: [], merge: "", review: "", ...extra });
        const prs = [
            pr("northwind/api-gateway", 142, "Rate limiter on the auth routes", "ana-r", 38, { checks: checks(API, "pfp"), merge: "BLOCKED", changedAt: Date.now() }),
            pr("northwind/api-gateway", 139, "Structured logs for the worker queue", "claude-code", 95, { checks: checks(API, "ppp"), merge: "BLOCKED", review: "REVIEW_REQUIRED", reviewRequested: true }),
            pr("northwind/web-app", 146, "Bump vite from 6.0.7 to 6.1.0", "dependabot", 6, { checks: checks(WEB, "pr"), merge: "UNKNOWN", isNew: true }),
            pr("northwind/api-gateway", 137, "Refactor billing webhooks", "ana-r", 320, { checks: checks(API, "ppp"), merge: "CLEAN", review: "APPROVED" }),
            pr("mara-dev/notes-sync", 12, "Export notes to Markdown", "mara-dev", 180, { hasCi: false, merge: "CLEAN", review: "APPROVED" }),
            pr("northwind/web-app", 144, "Fix the date picker on Safari", "jkowal", 55, { checks: checks(WEB, "aa"), merge: "BLOCKED", approvalSuite: true }),
            pr("northwind/web-app", 133, "Move settings to the new router", "leo-l", 1440, { checks: checks(WEB, "pp"), merge: "DIRTY" }),
            pr("mara-dev/notes-sync", 11, "Sync over WebDAV", "mara-dev", 2900, { hasCi: false, draft: true, merge: "DRAFT" })
        ].map(p => ({ ...p, ...C.classify(p) })).sort(C.order);

        const job = (name, status, conclusion, steps) => ({ name, status, conclusion, steps: steps || [] });
        const watch = (repo, workflow, jobName) => ({ repo, owner: repo.split("/")[0], name: repo.split("/")[1], branch: "main", workflow, job: jobName });
        const deploy = (w, run, jobs, sha, min, n) => ({ watch: w, repo: w.repo, ...C.deployState(w, run, jobs),
            run: { url: `https://github.com/${w.repo}/actions/runs/${n}`, sha, number: n, at: at(min) } });
        const deploys = [
            deploy(watch("northwind/api-gateway", "Publish image", "push to ghcr.io"), { status: "in_progress" },
                [job("build", "completed", "success"), job("test", "completed", "success"), job("push to ghcr.io", "in_progress", null, [{ name: "Pushing layers", status: "in_progress" }])], "9c41e0b", 4, 412),
            deploy(watch("northwind/web-app", "Release", "publish"), { status: "completed", conclusion: "success" },
                [job("build", "completed", "success"), job("publish", "completed", "success")], "3f2a9c1", 22, 208)
        ];
        const kind = q.getAll("demo").join("");
        if (kind === "quiet") return { prs: [], problems: [], deploys: [], elsewhere: 0, merge: true, at: Date.now() };
        if (kind === "states") {
            // The states live data can reach: settings and access errors, no CI, checks not started, checks
            // unreadable, a refused token on a build, and stale data.
            const odd = [
                pr("mara-dev/notes-sync", 13, "Add a dark theme", "mara-dev", 40, { hasCi: false }),
                pr("northwind/web-app", 147, "Fix flaky login test", "ana-r", 2, {}),
                pr("northwind/api-gateway", 148, "Cache the user lookup", "leo-l", 70, { unknown: true })
            ].map(p => ({ ...p, ...C.classify(p) }));
            const bad = deploy(watch("northwind/api-gateway", "Publish image", "push"), null, [], "", 0, 0);
            return { prs: odd.sort(C.order), deploys: [{ ...bad, run: null, status: "error", why: "Give this owner's token read access to Actions", failure: { status: 401 } }],
                problems: [{ kind: "error", title: "“northwind/” is not owner/repo.", sub: "Settings · Repositories", url: "" },
                    { kind: "error", title: "The token for mara-dev is not a GitHub token.", sub: "Settings · Tokens", url: "" }],
                elsewhere: 0, merge: true, at: Date.now() - 14 * m, stale: "Rate limited" };
        }
        return { prs, problems: [], deploys, elsewhere: 2, merge: true, at: Date.now() - 20000 };
    };
})();
