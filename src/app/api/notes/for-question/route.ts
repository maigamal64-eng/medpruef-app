import { NextRequest, NextResponse } from "next/server";
import { getServiceClient } from "@/lib/supabase";
import { requireUser, isFreeAccess } from "@/lib/auth-guard";
import { noteKindFromMetadata } from "@/lib/notes";
import { noteReviewFromMetadata } from "@/lib/notes-review";
import { withDbUnavailable } from "@/lib/db-unavailable-route";
import { canFreeUserReadQuestion } from "@/lib/free-access";

export const dynamic = "force-dynamic";
export const maxDuration = 30;

const EXPLORE_ENABLED =
  (process.env.NOTES_EXPLORE_ENABLED ?? "false").toLowerCase() === "true";

/**
 * GET /api/notes/for-question?question_id=N — public (community + curated)
 * flash-notes linked to one question via source_ref.question_id (2026-07-03).
 *
 * Powers the "Notizen zu dieser Frage" section on the quiz page. Same flag +
 * privacy posture as /api/notes/explore: gated by NOTES_EXPLORE_ENABLED and
 * returns the anonymous projection only (no user_id, no metadata beyond the
 * curated marker). Backed by the notes_qref_idx partial index.
 */
const PUBLIC_COLUMNS = "id, title, content, tags, exam_type, topic, source_type, published_at, metadata";

async function handleGET(req: NextRequest) {
  const guard = await requireUser(req);
  if ("error" in guard) return guard.error;

  if (!EXPLORE_ENABLED) {
    return NextResponse.json({ enabled: false, notes: [] });
  }

  const qid = Number(req.nextUrl.searchParams.get("question_id"));
  if (!Number.isInteger(qid) || qid <= 0) {
    return NextResponse.json({ error: "Invalid question_id" }, { status: 400 });
  }

  try {
    const sb = getServiceClient();
    // Free callers on a question outside their allowance get the answer of a
    // question with no notes, except for their own notes (no oracle beyond
    // what /api/questions already tells them). A failed read throws, never opens.
    const ownOnly = isFreeAccess(guard) && !(await canFreeUserReadQuestion(sb, guard.userId, qid));
    let query = sb
      .from("notes")
      .select(PUBLIC_COLUMNS)
      .eq("visibility", "public")
      .eq("is_active", true)
      .eq("source_ref->>question_id", String(qid));
    if (ownOnly) query = query.eq("user_id", guard.userId);
    const { data, error } = await query
      .order("published_at", { ascending: false })
      .limit(5);
    if (error) {
      console.error("[notes/for-question]", error);
      return NextResponse.json({ error: "Failed to load notes" }, { status: 500 });
    }
    return NextResponse.json({
      enabled: true,
      notes: (data ?? []).map((n) => {
        // Existing fields {id,title,content,tags,curated} are preserved verbatim
        // (the QuestionNotes card consumes them). `kind` is ADDED for the shared
        // reader; consumers that don't read it are unaffected.
        const { curated, kind } = noteKindFromMetadata(
          n.metadata as Record<string, unknown> | null,
        );
        return {
          id: n.id,
          title: n.title,
          content: n.content,
          tags: n.tags,
          curated,
          kind,
          review: noteReviewFromMetadata(n.metadata as Record<string, unknown> | null, n.source_type),
        };
      }),
    });
  } catch {
    return NextResponse.json({ error: "Failed to load notes" }, { status: 500 });
  }
}

export const GET = withDbUnavailable(handleGET);
