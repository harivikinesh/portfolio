import { writeFile } from "node:fs/promises";
import { pathToFileURL } from "node:url";

const username = "harivikinesh";
const organization = "MTech-EE-25-28";

const viewerQuery = `
  query ViewerStats($from: DateTime!, $to: DateTime!) {
    viewer {
      id
      login
      createdAt
      followers { totalCount }
      repositories(first: 100, privacy: PUBLIC, ownerAffiliations: OWNER) {
        totalCount
        nodes { stargazerCount }
        pageInfo { hasNextPage endCursor }
      }
      contributionsCollection(from: $from, to: $to) {
        contributionCalendar {
          totalContributions
          weeks { contributionDays { date contributionCount } }
        }
        totalCommitContributions
        totalPullRequestContributions
        totalIssueContributions
      }
    }
  }
`;

const organizationQuery = `
  query OrganizationCommits($org: String!, $author: ID!, $from: GitTimestamp!, $to: GitTimestamp!, $cursor: String) {
    organization(login: $org) {
      repositories(first: 25, after: $cursor) {
        nodes {
          defaultBranchRef {
            target {
              ... on Commit {
                history(author: {id: $author}, since: $from, until: $to) { totalCount }
              }
            }
          }
        }
        pageInfo { hasNextPage endCursor }
      }
    }
  }
`;

const publicRepositoriesQuery = `
  query PublicRepositories($cursor: String!) {
    viewer {
      repositories(first: 100, after: $cursor, privacy: PUBLIC, ownerAffiliations: OWNER) {
        nodes { stargazerCount }
        pageInfo { hasNextPage endCursor }
      }
    }
  }
`;

const calendarQuery = `
  query ContributionCalendar($from: DateTime!, $to: DateTime!) {
    viewer {
      contributionsCollection(from: $from, to: $to) {
        contributionCalendar { weeks { contributionDays { date contributionCount } } }
      }
    }
  }
`;

function nextCursor(pageInfo, previous) {
  if (!pageInfo.hasNextPage) return null;
  if (!pageInfo.endCursor || pageInfo.endCursor === previous) {
    throw new Error("GitHub did not return a valid next page cursor.");
  }
  return pageInfo.endCursor;
}

async function getCurrentStreak(graphql, calendar, now, createdAt) {
  const counts = new Map();
  const loadedYears = new Set([now.getUTCFullYear()]);
  const addDays = (data) => {
    for (const week of data.weeks) {
      for (const day of week.contributionDays) counts.set(day.date, day.contributionCount);
    }
  };
  addDays(calendar);

  async function countFor(date) {
    const dateString = date.toISOString().slice(0, 10);
    if (dateString < createdAt.slice(0, 10)) return 0;
    const year = date.getUTCFullYear();
    if (!loadedYears.has(year)) {
      const { viewer } = await graphql(calendarQuery, {
        from: `${year}-01-01T00:00:00Z`,
        to: `${year}-12-31T23:59:59Z`,
      });
      addDays(viewer.contributionsCollection.contributionCalendar);
      loadedYears.add(year);
    }
    if (!counts.has(dateString)) throw new Error("GitHub returned an incomplete contribution calendar.");
    return counts.get(dateString);
  }

  const date = new Date(`${now.toISOString().slice(0, 10)}T00:00:00Z`);
  if (await countFor(date) === 0) date.setUTCDate(date.getUTCDate() - 1);
  let streak = 0;
  while (await countFor(date) > 0) {
    streak++;
    date.setUTCDate(date.getUTCDate() - 1);
  }
  return streak;
}

export async function collectStats(graphql, now = new Date()) {
  const year = now.getUTCFullYear();
  const from = `${year}-01-01T00:00:00Z`;
  const to = now.toISOString();
  const { viewer } = await graphql(viewerQuery, { from, to });
  if (!viewer || viewer.login.toLowerCase() !== username) {
    throw new Error(`The stats token must belong to ${username}.`);
  }

  let publicRepos = viewer.repositories;
  let stars = 0;
  let repoCursor = null;
  do {
    stars += publicRepos.nodes.reduce((total, repo) => total + repo.stargazerCount, 0);
    repoCursor = nextCursor(publicRepos.pageInfo, repoCursor);
    if (repoCursor) {
      const data = await graphql(publicRepositoriesQuery, { cursor: repoCursor });
      publicRepos = data.viewer.repositories;
    }
  } while (repoCursor);

  const streak = await getCurrentStreak(
    graphql, viewer.contributionsCollection.contributionCalendar, now, viewer.createdAt,
  );

  let commits = 0;
  let cursor = null;
  let missingBranches = 0;
  do {
    const data = await graphql(organizationQuery, { org: organization, author: viewer.id, from, to, cursor });
    if (!data.organization) {
      throw new Error(`Cannot access organization ${organization} with the stats token.`);
    }
    const repositories = data.organization.repositories;
    for (const repo of repositories.nodes) {
      if (!repo.defaultBranchRef) {
        missingBranches++;
        continue;
      }
      const count = repo.defaultBranchRef.target?.history?.totalCount;
      if (!Number.isInteger(count)) {
        throw new Error("Could not read the default-branch commit history of an organization repository.");
      }
      commits += count;
    }
    cursor = nextCursor(repositories.pageInfo, cursor);
  } while (cursor);

  if (missingBranches) {
    console.warn(`${missingBranches} accessible organization repositories have no default branch and were skipped.`);
  }

  return {
    year,
    updated: now.toISOString().slice(0, 10),
    contributions: viewer.contributionsCollection.contributionCalendar.totalContributions,
    commitContributions: viewer.contributionsCollection.totalCommitContributions,
    organizationCommits: commits,
    pullRequests: viewer.contributionsCollection.totalPullRequestContributions,
    issues: viewer.contributionsCollection.totalIssueContributions,
    streak,
    stars,
    publicRepositories: viewer.repositories.totalCount,
    followers: viewer.followers.totalCount,
  };
}

export function renderStats(stats) {
  const streakLabel = `${stats.streak} ${stats.streak === 1 ? "day" : "days"}`;
  return `<svg xmlns="http://www.w3.org/2000/svg" width="650" height="380" viewBox="0 0 650 380" role="img" aria-labelledby="title description">
  <title id="title">GitHub statistics for ${username}, ${stats.year}</title>
  <desc id="description">${stats.contributions} contributions, ${stats.commitContributions} GitHub-recorded commits, ${stats.organizationCommits} organization commits, ${stats.pullRequests} pull requests and ${stats.issues} issues in ${stats.year}; current streak ${streakLabel}; ${stats.stars} stars, ${stats.publicRepositories} public repositories and ${stats.followers} followers.</desc>
  <rect x="1" y="1" width="648" height="378" rx="14" fill="#22272e" stroke="#444c56"/>
  <text x="26" y="39" fill="#6cb6ff" font-family="Arial, sans-serif" font-size="13" font-weight="700" letter-spacing="1">GITHUB ACTIVITY · ${stats.year}</text>
  <text x="26" y="69" fill="#cdd9e5" font-family="Arial, sans-serif" font-size="18" font-weight="700">${username}</text>
  <g fill="#cdd9e5" font-family="Arial, sans-serif" font-size="25" font-weight="700">
    <text x="26" y="110">${stats.contributions}</text><text x="236" y="110">${stats.commitContributions}</text><text x="446" y="110">${stats.organizationCommits}</text>
    <text x="26" y="183">${stats.pullRequests}</text><text x="236" y="183">${stats.issues}</text><text x="446" y="183">${streakLabel}</text>
    <text x="26" y="256">${stats.stars}</text><text x="236" y="256">${stats.publicRepositories}</text><text x="446" y="256">${stats.followers}</text>
  </g>
  <g fill="#adbac7" font-family="Arial, sans-serif" font-size="12">
    <text x="26" y="130">Contributions this year</text><text x="236" y="130">Commits this year</text><text x="446" y="130">Organization commits*</text>
    <text x="26" y="203">Pull requests this year</text><text x="236" y="203">Issues this year</text><text x="446" y="203">Current streak</text>
    <text x="26" y="276">Stars on public repos</text><text x="236" y="276">Public repositories</text><text x="446" y="276">Followers</text>
  </g>
  <line x1="26" y1="300" x2="624" y2="300" stroke="#444c56"/>
  <text x="26" y="325" fill="#adbac7" font-family="Arial, sans-serif" font-size="12">* ${organization} · accessible default branches</text>
  <text x="26" y="349" fill="#adbac7" font-family="Arial, sans-serif" font-size="11">Updated ${stats.updated} UTC · Private activity shown as totals only</text>
</svg>
`;
}

async function main() {
  const token = process.env.STATS_GITHUB_TOKEN;
  if (!token) throw new Error("STATS_GITHUB_TOKEN is required to read GitHub statistics.");

  async function graphql(query, variables) {
    const response = await fetch("https://api.github.com/graphql", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${token}`,
        "Content-Type": "application/json",
        "User-Agent": "portfolio-github-stats",
      },
      body: JSON.stringify({ query, variables }),
    });
    if (!response.ok) throw new Error(`GitHub GraphQL request failed with HTTP ${response.status}.`);
    const body = await response.json();
    if (body.errors?.length) throw new Error(`GitHub GraphQL: ${body.errors.map((error) => error.message).join("; ")}`);
    return body.data;
  }

  const stats = await collectStats(graphql);
  await writeFile("assets/github-stats.svg", renderStats(stats));
  console.log(`Updated aggregate GitHub stats for ${stats.year}.`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((error) => {
    console.error(error.message);
    process.exitCode = 1;
  });
}
