import assert from "node:assert/strict";
import test from "node:test";
import { collectStats, renderStats } from "./update-github-stats.mjs";

const now = new Date("2026-07-12T12:00:00Z");
const viewer = {
  id: "user-id",
  login: "harivikinesh",
  createdAt: "2020-01-01T00:00:00Z",
  followers: { totalCount: 6 },
  repositories: {
    totalCount: 2,
    nodes: [{ stargazerCount: 3 }],
    pageInfo: { hasNextPage: true, endCursor: "repos-next" },
  },
  contributionsCollection: {
    contributionCalendar: { totalContributions: 42, weeks: [{ contributionDays: [
      { date: "2026-07-12", contributionCount: 0 },
      { date: "2026-07-11", contributionCount: 2 },
      { date: "2026-07-10", contributionCount: 1 },
      { date: "2026-07-09", contributionCount: 0 },
    ] }] },
    totalCommitContributions: 10,
    totalPullRequestContributions: 4,
    totalIssueContributions: 2,
  },
};

test("collects activity, current streak, and paginated repository totals", async () => {
  const calls = [];
  const graphql = async (query, variables) => {
    calls.push({ query, variables });
    if (query.includes("ViewerStats")) return { viewer };
    if (query.includes("PublicRepositories")) return { viewer: { repositories: {
      nodes: [{ stargazerCount: 4 }],
      pageInfo: { hasNextPage: false, endCursor: null },
    } } };
    if (!variables.cursor) {
      return { organization: { repositories: {
        nodes: [{ defaultBranchRef: { target: { history: { totalCount: 7 } } } }],
        pageInfo: { hasNextPage: true, endCursor: "next" },
      } } };
    }
    return { organization: { repositories: {
      nodes: [{ defaultBranchRef: { target: { history: { totalCount: 5 } } } }],
      pageInfo: { hasNextPage: false, endCursor: null },
    } } };
  };
  const stats = await collectStats(graphql, now);
  assert.deepEqual(stats, {
    year: 2026, updated: "2026-07-12", contributions: 42, commitContributions: 10, organizationCommits: 12,
    pullRequests: 4, issues: 2, streak: 2, stars: 7, publicRepositories: 2, followers: 6,
  });
  assert.equal(calls[0].variables.from, "2026-01-01T00:00:00Z");
  assert.ok(calls.some(({ variables }) => variables.cursor === "next"));
  assert.match(renderStats(stats), />2 days<\/text>/);
});

test("rejects a token belonging to another user", async () => {
  await assert.rejects(collectStats(async () => ({ viewer: { ...viewer, login: "someone-else" } }), now), /must belong to harivikinesh/);
});

test("fails rather than publishing an incomplete organization count on history errors", async () => {
  const graphql = async (query) => {
    if (query.includes("ViewerStats")) return { viewer };
    if (query.includes("PublicRepositories")) return { viewer: { repositories: {
      nodes: [], pageInfo: { hasNextPage: false, endCursor: null },
    } } };
    return { organization: { repositories: {
      nodes: [{ defaultBranchRef: { target: {} } }],
      pageInfo: { hasNextPage: false, endCursor: null },
    } } };
  };
  await assert.rejects(collectStats(graphql, now), /Could not read.*commit history/);
});

test("counts a streak crossing the year boundary when today has no contributions", async () => {
  const newYearViewer = {
    ...viewer,
    repositories: { totalCount: 0, nodes: [], pageInfo: { hasNextPage: false, endCursor: null } },
    contributionsCollection: {
      ...viewer.contributionsCollection,
      contributionCalendar: { totalContributions: 0, weeks: [{ contributionDays: [
        { date: "2026-01-01", contributionCount: 0 },
      ] }] },
    },
  };
  const graphql = async (query, variables) => {
    if (query.includes("ViewerStats")) return { viewer: newYearViewer };
    if (query.includes("ContributionCalendar")) {
      assert.equal(variables.from, "2025-01-01T00:00:00Z");
      return { viewer: { contributionsCollection: { contributionCalendar: { weeks: [{ contributionDays: [
        { date: "2025-12-31", contributionCount: 1 },
        { date: "2025-12-30", contributionCount: 3 },
        { date: "2025-12-29", contributionCount: 0 },
      ] }] } } } };
    }
    return { organization: { repositories: { nodes: [], pageInfo: { hasNextPage: false, endCursor: null } } } };
  };
  const stats = await collectStats(graphql, new Date("2026-01-01T12:00:00Z"));
  assert.equal(stats.streak, 2);
});
