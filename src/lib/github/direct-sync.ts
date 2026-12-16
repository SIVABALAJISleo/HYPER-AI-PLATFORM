import { Octokit } from "octokit";
import { generateHyperCiWorkflow } from "./actions-scaffold";

export interface GitHubSyncPayload {
  owner: string;
  repo: string;
  branch?: string;
  message: string;
  files: Record<string, string>;
  token?: string;
}

export interface GitHubSyncResult {
  ok: boolean;
  status: "synced" | "unconfigured" | "error";
  commitSha?: string;
  message: string;
}

export function prepareCommitFiles(
  files: Record<string, string>
): Record<string, string> {
  return {
    ...files,
    ".github/workflows/hyper-ci.yml": generateHyperCiWorkflow(),
  };
}

export async function pushDirectToGitHub(
  payload: GitHubSyncPayload
): Promise<GitHubSyncResult> {
  const token = (payload.token || process.env.GITHUB_TOKEN || "").trim();
  if (!token) {
    return {
      ok: false,
      status: "unconfigured",
      message: "GITHUB_TOKEN is not configured. Connect GitHub OAuth or provide a personal access token.",
    };
  }

  const branch = payload.branch || "main";
  const octokit = new Octokit({ auth: token });
  const filesWithCi = prepareCommitFiles(payload.files);

  try {
    const { data: refData } = await octokit.rest.git.getRef({
      owner: payload.owner,
      repo: payload.repo,
      ref: `heads/${branch}`,
    });
    const parentSha = refData.object.sha;

    const { data: commitData } = await octokit.rest.git.getCommit({
      owner: payload.owner,
      repo: payload.repo,
      commit_sha: parentSha,
    });

    const tree = Object.entries(filesWithCi).map(([path, content]) => ({
      path: path.replace(/^\/+/, ""),
      mode: "100644" as const,
      type: "blob" as const,
      content,
    }));

    const { data: newTree } = await octokit.rest.git.createTree({
      owner: payload.owner,
      repo: payload.repo,
      base_tree: commitData.tree.sha,
      tree,
    });

    const { data: newCommit } = await octokit.rest.git.createCommit({
      owner: payload.owner,
      repo: payload.repo,
      message: payload.message,
      tree: newTree.sha,
      parents: [parentSha],
    });

    await octokit.rest.git.updateRef({
      owner: payload.owner,
      repo: payload.repo,
      ref: `heads/${branch}`,
      sha: newCommit.sha,
    });

    return {
      ok: true,
      status: "synced",
      commitSha: newCommit.sha,
      message: `Synced ${tree.length} files to ${payload.owner}/${payload.repo}@${branch}`,
    };
  } catch (err) {
    return {
      ok: false,
      status: "error",
      message: err instanceof Error ? err.message : String(err),
    };
  }
}
