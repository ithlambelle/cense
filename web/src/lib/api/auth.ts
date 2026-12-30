import { createStudentClient } from "@/lib/supabase/server";

// The signed-in student. src/proxy.ts has already asked Supabase Auth about
// this session on every page and API route (getUser, which refreshes or clears
// it), so here the token is only checked locally: its signature and expiry,
// against signing keys cached for 10 minutes (getClaims). One round trip fewer.
// https://supabase.com/docs/reference/javascript/auth-getclaims
export async function authenticatedStudent() {
  const supabase = await createStudentClient();
  const { data, error } = await supabase.auth.getClaims();
  if (error || !data?.claims.sub) return null;
  return { supabase, studentId: data.claims.sub, email: data.claims.email || null };
}

// A signed-in student, as returned by authenticatedStudent.
export type Student = NonNullable<Awaited<ReturnType<typeof authenticatedStudent>>>;
