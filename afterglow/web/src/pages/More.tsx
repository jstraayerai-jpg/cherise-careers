/** The phone's menu: everything that is not on the tab bar, plus the way out. */
import { useState } from "react";
import { Link } from "react-router-dom";
import { ChevronRight } from "lucide-react";
import { api, useMe, useOverview } from "../api";
import { Busy, ErrorNote, fail, Loading } from "../ui";
import "../pages-people.css";

const SECTIONS = [
  { to: "/studio", title: "Postcard studio", about: "The nine designs, and every card's layout, crop and words." },
  { to: "/recipients", title: "Recipients", about: "Who receives postcards, where, how often and in which language." },
  { to: "/automation", title: "Delivery & automation", about: "The weekly schedule, orders in the post, and the pause switch." },
  { to: "/costs", title: "Costs", about: "What printing, postage, AI and storage come to." },
  { to: "/settings", title: "Settings & privacy", about: "Consent, what AI may see, your photographs' connection, your data." },
];

export function More() {
  const me = useMe();
  const overview = useOverview();
  const [busy, setBusy] = useState<"" | "out" | "demo">("");

  const leave = async (kind: "out" | "demo") => {
    setBusy(kind);
    try {
      await api(kind === "out" ? "/auth/logout" : "/demo/enter", { method: "POST" });
      window.location.assign("/");
    } catch (err) {
      fail(err);
      setBusy("");
    }
  };

  if (me.isLoading) return <div className="page narrow"><Loading lines={4} /></div>;
  if (me.error || !me.data) return <div className="page narrow"><ErrorNote error={me.error} retry={() => me.refetch()} /></div>;
  const demo = me.data.household.isDemo;
  const needs = overview.data?.attention.filter((a) => a.level !== "info").length ?? 0;

  return (
    <div className="page narrow">
      <header className="pagehead">
        <span className="label">{demo ? "Demonstration" : "Your Afterglow"}</span>
        <h1>{me.data.household.name}</h1>
        <p className="muted">
          {demo ? "Illustrated, invented memories. Nothing here is printed, mailed or sent to an AI." : me.data.user.guest ? "You are looking around as a guest." : `Signed in as ${me.data.user.name}.`}
        </p>
      </header>

      <nav aria-label="More sections">
        <ul className="more-list">
          {SECTIONS.map((s) => (
            <li key={s.to}>
              <Link to={s.to} className="more-row">
                <span className="grow stack s">
                  <span className="more-title">
                    {s.title}
                    {s.to === "/automation" && needs > 0 && (
                      <span className="navdot" aria-label={`${needs} need attention`}>
                        {needs}
                      </span>
                    )}
                  </span>
                  <span className="small muted">{s.about}</span>
                </span>
                <ChevronRight aria-hidden />
              </Link>
            </li>
          ))}
        </ul>
      </nav>

      <div className="more-foot">
        {!demo && (
          <Busy busy={busy === "demo"} className="btn ghost block" onClick={() => leave("demo")}>
            {busy === "demo" ? "Preparing the demonstration…" : "Open the demonstration"}
          </Busy>
        )}
        <Busy busy={busy === "out"} className="btn ghost block" onClick={() => leave("out")}>
          {demo && me.data.user.guest ? "Close the demonstration" : "Sign out"}
        </Busy>
        <p className="tiny faint">Life happens. Memories arrive.</p>
      </div>
    </div>
  );
}
