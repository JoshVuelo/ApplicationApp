import { useCallback, useEffect, useState } from "react";
import { supabase } from "./supabase";
import type { ApplicationDocs, CoverLetter, Job, Profile } from "../../supabase/functions/_shared/types.ts";

export type { ApplicationDocs, CoverLetter, Job, Profile };

export function useProfile() {
  const [profile, setProfile] = useState<Profile | null>(null);
  const [error, setError] = useState("");

  const reload = useCallback(async () => {
    const { data, error } = await supabase.from("profile").select("candidate, criteria, search").eq("id", 1).single();
    if (error) setError(error.message);
    else setProfile(data as Profile);
  }, []);

  useEffect(() => {
    reload();
  }, [reload]);

  const save = useCallback(async (p: Profile) => {
    const { error } = await supabase
      .from("profile")
      .update({ ...p, updated_at: new Date().toISOString() })
      .eq("id", 1);
    if (error) throw new Error(error.message);
    setProfile(p);
  }, []);

  return { profile, error, reload, save };
}

const JOB_COLUMNS =
  "id, source, sources, source_id, url, title, company, location, description, posted_at, status, score_status, analysis, score_error, created_at";

export function useJobs() {
  const [jobs, setJobs] = useState<Job[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  const reload = useCallback(async () => {
    const since = new Date(Date.now() - 45 * 86_400_000).toISOString();
    const all: Job[] = [];
    // Page through results (PostgREST caps responses at 1000 rows).
    for (let from = 0; ; from += 1000) {
      const { data, error } = await supabase
        .from("jobs")
        .select(JOB_COLUMNS)
        .neq("score_status", "skipped")
        .or(`posted_at.gte.${since},posted_at.is.null,status.eq.applied,status.eq.saved`)
        .order("posted_at", { ascending: false })
        .range(from, from + 999);
      if (error) {
        setError(error.message);
        break;
      }
      all.push(...(data as Job[]));
      if (!data || data.length < 1000) break;
    }
    setJobs(all);
    setLoading(false);
  }, []);

  useEffect(() => {
    reload();
  }, [reload]);

  const setStatus = useCallback(async (id: string, status: Job["status"]) => {
    setJobs((js) => js.map((j) => (j.id === id ? { ...j, status } : j)));
    const { error } = await supabase.from("jobs").update({ status, updated_at: new Date().toISOString() }).eq("id", id);
    if (error) setError(error.message);
  }, []);

  const upsertLocal = useCallback((job: Job) => {
    setJobs((js) => (js.some((j) => j.id === job.id) ? js.map((j) => (j.id === job.id ? job : j)) : [job, ...js]));
  }, []);

  return { jobs, loading, error, reload, setStatus, upsertLocal };
}

export async function loadApplication(jobId: string): Promise<ApplicationDocs | null> {
  const { data } = await supabase
    .from("applications")
    .select("cover_letter, cv, cv_changes")
    .eq("job_id", jobId)
    .maybeSingle();
  return (data as ApplicationDocs | null) ?? null;
}

export async function saveApplication(jobId: string, docs: ApplicationDocs) {
  const { error } = await supabase
    .from("applications")
    .update({ ...docs, updated_at: new Date().toISOString() })
    .eq("job_id", jobId);
  if (error) throw new Error(error.message);
}
