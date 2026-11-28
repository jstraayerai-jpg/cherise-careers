/**
 * The postcard studio. Most weeks nobody needs it — the design is chosen automatically —
 * but everything about a card can be changed here, and the preview is exactly what prints.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { ArrowLeft, Download, Palette as PaletteIcon } from "lucide-react";
import type { Language, Media, PaletteId, PhotoPlacement, PostcardDesign, Voice } from "@shared/types";
import { LANGUAGES } from "@shared/types";
import { dateRange, weekLabel } from "@shared/i18n";
import { placePhoto, type RenderPlan } from "@shared/postcard/render";
import { rankTemplates } from "@shared/postcard/select";
import { getSpec, PRINT_SPECS } from "@shared/postcard/specs";
import { getTemplate, PALETTES, TEMPLATES, VOICES } from "@shared/postcard/templates";
import { api, useEdition, useEditions, useMe, usePostcard, useRefresh, type PostcardBundle } from "../api";
import { PostcardFace } from "../postcard";
import { Empty, ErrorNote, fail, Field, Loading, ModeTag, Photo, Segmented, Sheet, toast } from "../ui";

export function Studio() {
  const { postcardId } = useParams();
  return postcardId ? <Editor key={postcardId} id={postcardId} /> : <Stationery />;
}

// ───────────────────────────── the range ─────────────────────────────

function Stationery() {
  const current = useEdition("current");
  const editions = useEditions();
  const card = current.data?.edition?.postcards[0] ?? editions.data?.editions.flatMap((e) => e.postcards)[0];
  const candidates = current.data?.candidates ?? [];
  if (current.isLoading || editions.isLoading) return <div className="page"><Loading lines={4} /></div>;
  const recent = editions.data?.editions.flatMap((e) => e.postcards.map((p) => ({ p, e }))).slice(0, 12) ?? [];
  if (!card) {
    return (
      <div className="page narrow">
        <Empty icon={<PaletteIcon />} title="The studio opens with your first postcard" action={<Link to="/review" className="btn">Go to this week</Link>}>
          Once a week has been prepared you can change its layout, crop, colours and words here.
        </Empty>
      </div>
    );
  }
  const spec = getSpec(card.specId);
  const pool = [...card.design.photos, ...candidates.filter((m) => m.sharing === "eligible" && !card.design.photos.some((p) => p.mediaId === m.id)).map(toPlacement)];
  return (
    <div className="page stack xl">
      <header className="pagehead">
        <span className="label">Postcard studio</span>
        <h1>The stationery</h1>
        <p className="lede">Nine designs, each in landscape and portrait. Afterglow picks the one that keeps most of each photograph in frame and differs from last week's — you only come here when you want something else.</p>
      </header>
      <section className="gallery">
        {TEMPLATES.filter((t) => pool.length >= t.photos).map((t) => {
          const choice = rankTemplates(pool.slice(0, t.photos), spec, { only: t.id })[0];
          const design: PostcardDesign = { ...card.design, templateId: t.id, orientation: choice.orientation, photos: choice.order.map((i) => pool[i]), text: { ...card.design.text, caption: card.design.text.caption || "A week worth keeping" } };
          return (
            <figure key={t.id}>
              <Link to={`/studio/${card.id}`} className="thumbwrap" aria-label={`${t.name} — open the editor`}>
                <div style={{ width: choice.orientation === "portrait" ? "58%" : "100%" }}>
                  <PostcardFace design={design} specId={card.specId} side="front" quality="thumb" />
                </div>
              </Link>
              <figcaption className="stack s" style={{ textAlign: "center" }}>
                <span className="serif" style={{ fontSize: "1.2rem" }}>{t.name}</span>
                <span className="tiny muted">{t.description}</span>
              </figcaption>
            </figure>
          );
        })}
      </section>
      <section className="section">
        <header>
          <h2 className="display-s">Recent cards</h2>
        </header>
        <div className="gallery">
          {recent.map(({ p, e }) => (
            <figure key={p.id}>
              <Link to={`/studio/${p.id}`} className="thumbwrap">
                <div style={{ width: p.design.orientation === "portrait" ? "58%" : "100%" }}>
                  <PostcardFace design={p.design} specId={p.specId} side="front" quality="thumb" />
                </div>
              </Link>
              <figcaption className="tiny muted">
                {e.label} · {p.recipientName} · {p.status}
              </figcaption>
            </figure>
          ))}
        </div>
      </section>
    </div>
  );
}

const toPlacement = (m: Media): PhotoPlacement => ({ mediaId: m.id, width: m.width, height: m.height, focus: m.analysis?.focus ?? m.metrics?.focus ?? { x: 0.5, y: 0.45 }, zoom: 1 });

// ───────────────────────────── the editor ─────────────────────────────

function Editor({ id }: { id: string }) {
  const { data, error, isLoading, refetch } = usePostcard(id);
  if (isLoading) return <div className="page"><Loading lines={5} /></div>;
  if (error || !data) return <div className="page"><ErrorNote error={error} retry={() => refetch()} /></div>;
  return <EditorBody bundle={data} />;
}

function EditorBody({ bundle }: { bundle: PostcardBundle }) {
  const { postcard: card, edition, candidates, recipient } = bundle;
  const me = useMe();
  const refresh = useRefresh();
  const navigate = useNavigate();
  const editable = card.status === "draft";
  const [design, setDesign] = useState<PostcardDesign>(card.design);
  const [side, setSide] = useState<"front" | "back">("front");
  const [slot, setSlot] = useState(0);
  const [saving, setSaving] = useState<"idle" | "saving" | "saved" | "error">("idle");
  const [picker, setPicker] = useState<number | null>(null);
  const [plan, setPlan] = useState<RenderPlan | null>(null);
  const saved = useRef(JSON.stringify(card.design));
  const spec = getSpec(card.specId);
  const template = getTemplate(design.templateId);
  const zone = me.data?.settings.household.timezone ?? "Europe/Lisbon";
  const providerLabel = me.data?.fulfillment.providers.find((p) => p.id === card.provider)?.label;

  const eligible = useMemo(() => candidates.filter((m) => m.sharing === "eligible" && m.kind === "photo" && !m.blockedRecipientIds.includes(card.recipientId)), [candidates, card.recipientId]);

  // Save a moment after the last change, so the card on the server is always what you see.
  useEffect(() => {
    if (!editable) return;
    const body = JSON.stringify(design);
    if (body === saved.current) return;
    setSaving("saving");
    const t = setTimeout(async () => {
      try {
        await api(`/postcards/${card.id}/design`, { method: "PUT", body: design });
        saved.current = body;
        setSaving("saved");
        void refresh(["overview"], ["edition", "current"], ["edition", edition.id]);
      } catch (err) {
        setSaving("error");
        fail(err);
      }
    }, 650);
    return () => clearTimeout(t);
  }, [design, editable, card.id, edition.id, refresh]);

  const set = (patch: Partial<PostcardDesign>) => editable && setDesign((d) => ({ ...d, ...patch }));
  const setText = (patch: Partial<PostcardDesign["text"]>) => editable && setDesign((d) => ({ ...d, text: { ...d.text, ...patch } }));
  const setPhoto = (i: number, patch: Partial<PhotoPlacement>) => editable && setDesign((d) => ({ ...d, photos: d.photos.map((p, j) => (j === i ? { ...p, ...patch } : p)) }));

  const chooseTemplate = (templateId: string) => {
    const t = getTemplate(templateId);
    const pool = [...design.photos, ...eligible.filter((m) => !design.photos.some((p) => p.mediaId === m.id)).map(toPlacement)];
    if (pool.length < t.photos) return toast(`${t.name} needs ${t.photos} photographs; only ${pool.length} from this week may be shared.`, { bad: true });
    const choice = rankTemplates(pool.slice(0, t.photos), spec, { only: t.id })[0];
    set({ templateId, orientation: choice.orientation, photos: choice.order.map((i) => pool[i]) });
    setSlot(0);
    setSide("front");
  };

  const chooseLanguage = (language: Language) => {
    const week = Number(edition.weekKey.split("-W")[1]);
    setDesign((d) => ({ ...d, language, text: { ...d.text, kicker: weekLabel(language, week), dateline: dateRange(language, edition.periodStart, new Date(Date.parse(edition.periodEnd) - 1).toISOString(), zone) } }));
  };

  const onPlan = useCallback((p: RenderPlan) => setPlan(p), []);

  return (
    <div className="page">
      <header className="pagehead">
        <button className="link quiet small" onClick={() => navigate(-1)} style={{ justifySelf: "start" }}>
          <ArrowLeft size={14} style={{ display: "inline", verticalAlign: -2, marginRight: 6 }} aria-hidden />
          Back
        </button>
        <div className="row between wrap">
          <div className="stack s">
            <span className="label">
              Postcard studio · {edition.label} · {card.recipientName}
            </span>
            <h1>{template.name}</h1>
          </div>
          <span className="small muted row" aria-live="polite">
            {card.estimate && <ModeTag mode={card.estimate.mode} />}
            {!editable ? `This card is ${card.status} and can no longer be changed here.` : saving === "saving" ? "Saving…" : saving === "saved" ? "Saved" : saving === "error" ? "Not saved" : "Changes save by themselves"}
          </span>
        </div>
      </header>

      <div className="studio">
        <div className="canvas">
          <Segmented label="Side of the card" value={side} onChange={setSide} options={[{ id: "front", label: "Front" }, { id: "back", label: "Back" }]} />
          <div className="stage">
            <div style={{ width: "100%", maxWidth: side === "front" && design.orientation === "portrait" ? 420 : 720 }}>
              <PostcardFace design={design} specId={card.specId} side={side} addressee={recipient.addressee} address={recipient.address} providerLabel={providerLabel} lift onPlan={side === "front" ? onPlan : undefined}>
                {side === "front" && editable && plan?.side === "front" && plan.photos.map((p, i) => <CropWindow key={`${p.mediaId}-${i}`} plan={plan} index={i} active={slot === i} placement={design.photos[i]} onSelect={() => setSlot(i)} onChange={(patch) => setPhoto(i, patch)} />)}
              </PostcardFace>
            </div>
          </div>
          {side === "front" && editable && design.photos[slot] && (
            <div className="row wrap">
              <label className="row grow small muted" style={{ minWidth: 220 }}>
                Zoom
                <input type="range" min={1} max={3} step={0.02} value={design.photos[slot].zoom} onChange={(e) => setPhoto(slot, { zoom: Number(e.target.value) })} style={{ flex: 1, accentColor: "var(--ink)" }} aria-label={`Zoom photograph ${slot + 1}`} />
              </label>
              <button className="btn small ghost" onClick={() => setPicker(slot)}>
                Change this photograph
              </button>
            </div>
          )}
          <p className="tiny faint">
            {side === "front" ? (editable ? "Drag a photograph to move it within its window. Arrow keys work too." : "") : spec.addressing === "provider" ? `The dashed area is where ${providerLabel ?? "the printer"} prints the address and postage. It is left blank in the print file.` : "The address is typeset by Afterglow; add a stamp when you post it."}{" "}
            Printed at {spec.size}, {spec.dpi} dpi.
          </p>
          {plan?.warnings.map((w) => (
            <div key={w} className="notice warn small">
              {w}
            </div>
          ))}
        </div>

        <div className="stack l">
          <section className="section">
            <header>
              <h2 className="display-s">Layout</h2>
              {template.orientations.length > 1 && (
                <Segmented label="Orientation" value={design.orientation} onChange={(orientation) => set({ orientation })} options={[{ id: "landscape", label: "Landscape" }, { id: "portrait", label: "Portrait" }]} />
              )}
            </header>
            <div className="templates">
              {TEMPLATES.map((t) => (
                <button key={t.id} className="template" aria-pressed={t.id === design.templateId} disabled={!editable} onClick={() => chooseTemplate(t.id)} title={t.description}>
                  <TemplateThumb id={t.id} photos={t.photos} />
                  <span className="tiny" style={{ textAlign: "center" }}>
                    {t.name}
                  </span>
                </button>
              ))}
            </div>
          </section>

          <section className="section">
            <header>
              <h2 className="display-s">Paper and voice</h2>
            </header>
            <div className="swatches" role="group" aria-label="Paper colour">
              {PALETTES.map((p) => (
                <button key={p.id} className="swatch" style={{ background: p.paper }} aria-pressed={design.palette === p.id} aria-label={p.label} title={p.label} disabled={!editable} onClick={() => set({ palette: p.id as PaletteId })} />
              ))}
            </div>
            <Segmented label="Lettering" value={design.voice} onChange={(voice: Voice) => (set({ voice }), setSide("back"))} options={VOICES.map((v) => ({ id: v.id, label: v.label }))} />
            <Segmented label="Language" value={design.language} onChange={chooseLanguage} options={LANGUAGES.map((l) => ({ id: l.id, label: l.native }))} />
            <p className="tiny faint">Changing the language updates the week and date lines. Your message stays exactly as written.</p>
          </section>

          <section className="section">
            <header>
              <h2 className="display-s">Words</h2>
            </header>
            <div className="cols-2 collapse">
              <Field label="Name">
                <input className="input" value={design.text.title} maxLength={40} disabled={!editable} onChange={(e) => setText({ title: e.target.value })} onFocus={() => setSide("front")} />
              </Field>
              <Field label="Small label">
                <input className="input" value={design.text.kicker} maxLength={40} disabled={!editable} onChange={(e) => setText({ kicker: e.target.value })} />
              </Field>
            </div>
            <Field label="Caption on the front" hint="optional">
              <input className="input" value={design.text.caption} maxLength={120} disabled={!editable} onChange={(e) => setText({ caption: e.target.value })} onFocus={() => setSide("front")} />
            </Field>
            <Field label="Date line">
              <input className="input" value={design.text.dateline} maxLength={60} disabled={!editable} onChange={(e) => setText({ dateline: e.target.value })} />
            </Field>
            <Field label="Greeting">
              <input className="input" value={design.text.greeting} maxLength={80} disabled={!editable} onChange={(e) => setText({ greeting: e.target.value })} onFocus={() => setSide("back")} />
            </Field>
            <Field label="Message" hint={`${design.text.message.trim().split(/\s+/).filter(Boolean).length} words`}>
              <textarea className="textarea letter" value={design.text.message} maxLength={700} disabled={!editable} onChange={(e) => setText({ message: e.target.value })} onFocus={() => setSide("back")} />
            </Field>
            <Field label="Sign-off">
              <input className="input" value={design.text.signoff} maxLength={80} disabled={!editable} onChange={(e) => setText({ signoff: e.target.value })} onFocus={() => setSide("back")} />
            </Field>
          </section>

          <section className="section">
            <header>
              <h2 className="display-s">Print files</h2>
            </header>
            <p className="small muted">300 dpi, with bleed and trim marks set in the PDF. Photographs carry no location or device data.</p>
            <div className="stack s">
              {PRINT_SPECS.filter((s) => s.id === card.specId || s.provider === "self").map((s) => (
                <a key={s.id} className="btn ghost" href={`/api/postcards/${card.id}/export?kind=pdf&spec=${s.id}`} download>
                  <Download aria-hidden />
                  {s.id === card.specId ? `For ${providerLabel ?? "the printer"} (${s.size})` : s.label}
                </a>
              ))}
            </div>
            <p className="tiny faint">“Print it yourself” files include the address and a stamp box, for any print shop or home printer.</p>
          </section>
        </div>
      </div>

      {picker != null && (
        <Sheet title="Change this photograph" onClose={() => setPicker(null)} wide>
          {eligible.length === 0 ? (
            <p className="muted">No other photographs from this week may be shared.</p>
          ) : (
            <div className="mosaic">
              {eligible.map((m) => (
                <button
                  key={m.id}
                  className="photo-btn"
                  aria-label={m.analysis?.description || "Photograph"}
                  onClick={() => {
                    setDesign((d) => {
                      const photos = [...d.photos];
                      const other = photos.findIndex((p) => p.mediaId === m.id);
                      if (other >= 0 && other !== picker) photos[other] = photos[picker];
                      photos[picker] = toPlacement(m);
                      return { ...d, photos };
                    });
                    setPicker(null);
                  }}
                >
                  <Photo media={m} className={design.photos[picker]?.mediaId === m.id ? "selected" : ""}>
                    {design.photos.slice(0, template.photos).some((p) => p.mediaId === m.id) && <span className="badge">On the card</span>}
                  </Photo>
                </button>
              ))}
            </div>
          )}
        </Sheet>
      )}
    </div>
  );
}

/** A tiny schematic of a layout: grey windows on paper. Cheap to draw, easy to read. */
function TemplateThumb({ id }: { id: string; photos: number }) {
  const W = 60;
  const H = 40;
  const p = "#fbf8f1";
  const g = "#b9ad9c";
  const t = "#8f8475";
  const shapes: Record<string, React.ReactNode> = {
    full: <rect width={W} height={H} fill={g} />,
    gallery: (<><rect x="6" y="5" width="48" height="24" fill={g} /><rect x="22" y="33" width="16" height="1.6" fill={t} /></>),
    column: (<><rect width="38" height={H} fill={g} /><rect x="42" y="6" width="12" height="3" fill={t} /><rect x="42" y="13" width="14" height="1.3" fill={t} /><rect x="42" y="17" width="11" height="1.3" fill={t} /></>),
    arch: (<><path d="M8 35V17a11 11 0 0 1 22 0v18z" fill={g} /><rect x="36" y="14" width="16" height="3" fill={t} /><rect x="36" y="21" width="13" height="1.3" fill={t} /></>),
    duo: (<><rect x="5" y="5" width="24" height="26" fill={g} /><rect x="31" y="5" width="24" height="26" fill={g} /><rect x="5" y="34" width="18" height="1.5" fill={t} /></>),
    pair: (<><rect width="35" height={H} fill={g} /><rect x="39" y="5" width="16" height="18" fill={g} /><rect x="39" y="27" width="14" height="1.3" fill={t} /></>),
    trio: (<><rect width="35" height={H} fill={g} /><rect x="36" y="0" width="24" height="19.5" fill={g} /><rect x="36" y="20.5" width="24" height="19.5" fill={g} /></>),
    strip: (<><rect x="5" y="5" width="15.6" height="26" fill={g} /><rect x="22.2" y="5" width="15.6" height="26" fill={g} /><rect x="39.4" y="5" width="15.6" height="26" fill={g} /><rect x="22" y="34" width="16" height="1.5" fill={t} /></>),
    weekly: (<><rect x="5" y="5" width="9" height="9" fill={t} /><rect x="22" y="5" width="33" height="18" fill={g} /><rect x="22" y="24.5" width="16" height="10.5" fill={g} /><rect x="39" y="24.5" width="16" height="10.5" fill={g} /></>),
  };
  return (
    <span className="thumbwrap">
      <svg viewBox={`0 0 ${W} ${H}`} width="100%" style={{ boxShadow: "0 1px 2px rgba(38,34,30,.2)", background: p }} aria-hidden>
        <rect width={W} height={H} fill={p} />
        {shapes[id]}
      </svg>
    </span>
  );
}

function CropWindow({ plan, index, placement, active, onSelect, onChange }: { plan: RenderPlan; index: number; placement: PhotoPlacement; active: boolean; onSelect: () => void; onChange: (patch: Partial<PhotoPlacement>) => void }) {
  const photo = plan.photos[index];
  const ref = useRef<HTMLDivElement>(null);
  const drag = useRef<{ x: number; y: number; fx: number; fy: number } | null>(null);
  if (!photo || !placement) return null;
  const t = plan.trim;
  const clampPct = (v: number) => Math.max(0, Math.min(100, v));
  const left = clampPct(((photo.slot.x - t.x) / t.w) * 100);
  const top = clampPct(((photo.slot.y - t.y) / t.h) * 100);
  const right = clampPct(((photo.slot.x + photo.slot.w - t.x) / t.w) * 100);
  const bottom = clampPct(((photo.slot.y + photo.slot.h - t.y) / t.h) * 100);

  // Where the photograph's focus effectively sits now, and how far it can travel.
  const effective = () => {
    const placed = placePhoto(photo.slot, placement);
    return {
      fx: (photo.slot.x + photo.slot.w / 2 - placed.draw.x) / placed.draw.w,
      fy: (photo.slot.y + photo.slot.h / 2 - placed.draw.y) / placed.draw.h,
      dw: placed.draw.w,
      dh: placed.draw.h,
    };
  };
  const move = (dxCanvas: number, dyCanvas: number, from?: { fx: number; fy: number }) => {
    const e = effective();
    const base = from ?? e;
    const minX = photo.slot.w / 2 / e.dw;
    const minY = photo.slot.h / 2 / e.dh;
    onChange({ focus: { x: Math.max(minX, Math.min(1 - minX, base.fx - dxCanvas / e.dw)), y: Math.max(minY, Math.min(1 - minY, base.fy - dyCanvas / e.dh)) } });
  };
  const scale = () => plan.trim.w / (ref.current?.parentElement?.getBoundingClientRect().width ?? plan.trim.w);

  return (
    <div
      ref={ref}
      className={`crop-window ${active ? "active" : ""}`}
      style={{ left: `${left}%`, top: `${top}%`, width: `${right - left}%`, height: `${bottom - top}%` }}
      role="slider"
      tabIndex={0}
      aria-label={`Photograph ${index + 1}: drag or use the arrow keys to reposition`}
      aria-valuetext={`focus ${Math.round(placement.focus.x * 100)}% across, ${Math.round(placement.focus.y * 100)}% down`}
      aria-valuenow={Math.round(placement.focus.x * 100)}
      onPointerDown={(e) => {
        onSelect();
        e.currentTarget.setPointerCapture(e.pointerId);
        const eff = effective();
        drag.current = { x: e.clientX, y: e.clientY, fx: eff.fx, fy: eff.fy };
      }}
      onPointerMove={(e) => {
        if (!drag.current) return;
        const k = scale();
        move((e.clientX - drag.current.x) * k, (e.clientY - drag.current.y) * k, drag.current);
      }}
      onPointerUp={() => (drag.current = null)}
      onPointerCancel={() => (drag.current = null)}
      onKeyDown={(e) => {
        const step = plan.trim.w * 0.02;
        const by: Record<string, [number, number]> = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] };
        const d = by[e.key];
        if (d) {
          e.preventDefault();
          onSelect();
          move(d[0], d[1]);
        }
      }}
    />
  );
}
