import { NextRequest, NextResponse } from "next/server";
import { pushDirectToGitHub } from "@/lib/github/direct-sync";

export async function POST(req: NextRequest) {
  const body = (await req.json().catch(() => ({}))) as {
    owner?: string;
    repo?: string;
    branch?: string;
    message?: string;
    files?: Record<string, string>;
    token?: string;
  };
  if (!body.owner || !body.repo || !body.message || !body.files) {
    return NextResponse.json(
      { ok: false, error: "owner, repo, message, and files are required" },
      { status: 400 }
    );
  }
  const result = await pushDirectToGitHub({
    owner: body.owner,
    repo: body.repo,
    branch: body.branch,
    message: body.message,
    files: body.files,
    token: body.token,
  });
  return NextResponse.json(result, { status: result.ok ? 200 : result.status === "unconfigured" ? 503 : 400 });
}
