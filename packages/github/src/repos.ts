import type { GithubClient, RepoRef } from './client';

/** What a repo scan needs to know before cloning (spec 4.3: the size gate). */
export type RepositoryInfo = {
  id: number;
  /** owner/name */
  fullName: string;
  /** GitHub's size of the repository, in KB. */
  size: number;
  defaultBranch: string;
  private: boolean;
};

/** GET /repos/{owner}/{repo}. Throws GitHub's error (404 when the App cannot see it). */
export async function getRepository(octokit: GithubClient, ref: RepoRef): Promise<RepositoryInfo> {
  const { data } = await octokit.request('GET /repos/{owner}/{repo}', ref);
  return {
    id: Number(data.id),
    fullName: data.full_name,
    size: data.size,
    defaultBranch: data.default_branch,
    private: data.private,
  };
}
