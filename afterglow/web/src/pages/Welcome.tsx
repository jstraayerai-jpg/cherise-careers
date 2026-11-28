import { useState, type FormEvent } from "react";
import { api, useRefresh } from "../api";
import { Busy, Field } from "../ui";

export function Welcome({ hasOwner, demoAvailable }: { hasOwner: boolean; demoAvailable: boolean }) {
  const refresh = useRefresh();
  const [mode, setMode] = useState<"intro" | "form">(hasOwner ? "form" : "intro");
  const [busy, setBusy] = useState<"" | "form" | "demo">("");
  const [error, setError] = useState<string | null>(null);

  const submit = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const f = Object.fromEntries(new FormData(e.currentTarget)) as Record<string, string>;
    setBusy("form");
    setError(null);
    try {
      if (hasOwner) await api("/auth/login", { body: { email: f.email, password: f.password } });
      else await api("/auth/setup", { body: { ...f, timezone: Intl.DateTimeFormat().resolvedOptions().timeZone } });
      await refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "That didn't work.");
      setBusy("");
    }
  };

  const demo = async () => {
    setBusy("demo");
    setError(null);
    try {
      await api("/demo/enter", { method: "POST" });
      await refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "The demonstration could not be opened.");
      setBusy("");
    }
  };

  return (
    <div className="welcome">
      <div className="welcome-art" aria-hidden>
        <div className="sun" />
        <div className="card c1" />
        <div className="card c2" />
        <div className="card c3" />
      </div>
      <div className="welcome-copy">
        <span className="wordmark">
          afterglow
          <i aria-hidden />
        </span>
        {mode === "intro" ? (
          <div className="stack l fade-in">
            <h1 className="display-xl">
              Life happens.
              <br />
              <em>Memories arrive.</em>
            </h1>
            <p className="lede">You take photographs the way you always do. Each week Afterglow chooses the ones that mattered, designs a postcard, writes a few warm lines, and — once you have had a look — puts it in the post to the people who love them.</p>
            <div className="row wrap">
              <button className="btn big" onClick={() => setMode("form")}>
                Set up your household
              </button>
              {demoAvailable && (
                <Busy busy={busy === "demo"} className="btn big ghost" onClick={demo}>
                  {busy === "demo" ? "Preparing nine weeks of memories…" : "Explore the demonstration"}
                </Busy>
              )}
            </div>
            {error && <p className="error-text" role="alert">{error}</p>}
            <p className="small faint">Private by default. Your photographs stay on this server, behind your passphrase.</p>
          </div>
        ) : (
          <form className="stack l fade-in" onSubmit={submit} noValidate>
            <div className="stack s">
              <h1>{hasOwner ? "Welcome back" : "Set up your household"}</h1>
              <p className="muted">{hasOwner ? "Sign in to see this week's memories." : "One account for you. Everything else can wait until later."}</p>
            </div>
            <div className="stack">
              {!hasOwner && (
                <div className="cols-2 collapse">
                  <Field label="Your name">
                    <input className="input" name="name" autoComplete="name" required />
                  </Field>
                  <Field label="Family name" hint="shown in the app">
                    <input className="input" name="householdName" placeholder="Our family" />
                  </Field>
                </div>
              )}
              <Field label="Email">
                <input className="input" name="email" type="email" autoComplete="email" inputMode="email" required />
              </Field>
              <Field label="Passphrase" hint={hasOwner ? undefined : "at least 10 characters"}>
                <input className="input" name="password" type="password" autoComplete={hasOwner ? "current-password" : "new-password"} minLength={hasOwner ? undefined : 10} required />
              </Field>
              {!hasOwner && (
                <div className="cols-2 collapse">
                  <Field label="Whose memories are these?" hint="optional">
                    <input className="input" name="childName" placeholder="Noah" />
                  </Field>
                  <Field label="Their birthday" hint="optional">
                    <input className="input" name="childBirthDate" type="date" />
                  </Field>
                </div>
              )}
            </div>
            {error && <p className="error-text" role="alert">{error}</p>}
            <div className="row wrap">
              <Busy busy={busy === "form"} className="btn big" type="submit">
                {hasOwner ? "Sign in" : "Create my Afterglow"}
              </Busy>
              {!hasOwner && (
                <button type="button" className="link quiet" onClick={() => setMode("intro")}>
                  Back
                </button>
              )}
              {hasOwner && demoAvailable && (
                <Busy busy={busy === "demo"} type="button" className="link quiet" onClick={demo}>
                  {busy === "demo" ? "Preparing the demonstration…" : "Explore the demonstration instead"}
                </Busy>
              )}
            </div>
          </form>
        )}
      </div>
    </div>
  );
}
