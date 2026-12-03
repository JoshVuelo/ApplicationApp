import { useEffect, useState } from "react";
import type { Session } from "@supabase/supabase-js";
import { configured, supabase } from "./lib/supabase";
import { SignIn } from "./components/SignIn";
import { Dashboard } from "./components/Dashboard";
import { Settings } from "./components/Settings";

type View = "jobs" | "settings";

export default function App() {
  const [session, setSession] = useState<Session | null>(null);
  const [ready, setReady] = useState(false);
  const [view, setView] = useState<View>("jobs");

  useEffect(() => {
    supabase.auth.getSession().then(({ data }) => {
      setSession(data.session);
      setReady(true);
    });
    const { data } = supabase.auth.onAuthStateChange((_e, s) => setSession(s));
    return () => data.subscription.unsubscribe();
  }, []);

  if (!configured) {
    return (
      <main className="center">
        <div className="card narrow">
          <h1>Setup needed</h1>
          <p>Set VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY (see README).</p>
        </div>
      </main>
    );
  }
  if (!ready) return null;
  if (!session) return <SignIn />;

  return (
    <div className="app">
      <header className="topbar">
        <strong className="brand">Job Search</strong>
        <nav>
          <button className={view === "jobs" ? "tab active" : "tab"} onClick={() => setView("jobs")}>
            Jobs
          </button>
          <button className={view === "settings" ? "tab active" : "tab"} onClick={() => setView("settings")}>
            Profile &amp; criteria
          </button>
        </nav>
        <button className="link" onClick={() => supabase.auth.signOut()}>
          Sign out
        </button>
      </header>
      {view === "jobs" ? <Dashboard /> : <Settings />}
    </div>
  );
}
