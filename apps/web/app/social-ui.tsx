"use client";
import { useState, useEffect, useRef } from "react";
import { denominations, intents, genders } from "@mrl/shared/profile";
import type { Room } from "livekit-client";
import { PrivateImage } from "./private-image";
type Profile = {
  photoLinks: Record<string, string>;
  id: string;
  name: string;
  age: number;
  km: number;
  score: number;
  city: string;
  denomination: string;
  photos: string[];
  badges: string[];
  intents: string[];
  interests: string[];
  prompts: { question: string; answer: string }[];
  matched: boolean;
  request?: string;
  unread: number;
};
type Result = {
  cards?: Profile[];
  cursor?: string;
  settings?: Record<string, boolean>;
  paid?: boolean;
  features?: { requests: boolean; advanced: boolean };
  matched?: boolean;
  openers?: string[];
  source?: string;
  messages?: {
    id: string;
    mine: boolean;
    read: boolean;
    text?: string;
    image?: string;
    imageUrl?: string;
    voice?: string;
  }[];
  typing?: boolean;
  call?: { mine: boolean; state: string };
  token?: string;
  url?: string;
  links?: { id: string; url: string; href: string; contact: string }[];
  error?: string;
  gone?: boolean;
  id?: string;
  notifications?: { type: string; time: string }[];
};
export default function Social({
  simulated,
  verified,
}: {
  simulated: boolean;
  verified: boolean;
}) {
  const [tab, setTab] = useState("Discover"),
    [view, setView] = useState<Result>({}),
    [prefs, setPrefs] = useState<Result>({}),
    [person, select] = useState<Profile>(),
    [note, say] = useState(""),
    [busy, setBusy] = useState(false),
    [filters, filter] = useState({}),
    [draft, write] = useState(""),
    [ideas, suggest] = useState<Result>({}),
    [choice, choose] = useState<number>(),
    [share, links] = useState<Result>({}),
    [recording, record] = useState(false),
    [video, show] = useState(false);
  const room = useRef<Room | null>(null),
    stage = useRef<HTMLDivElement>(null),
    mic = useRef<MediaRecorder | null>(null),
    last = useRef(0),
    generation = useRef(0),
    pending = useRef(false);
  function leave() {
    void room.current?.disconnect();
    room.current = null;
    stage.current?.replaceChildren();
    show(false);
    if (mic.current) {
      mic.current.onstop = null;
      mic.current.stream.getTracks().forEach((t) => t.stop());
      mic.current = null;
      record(false);
    }
  }
  function go(next: string, p?: Profile) {
    generation.current++;
    leave();
    setBusy(false);
    pending.current = false;
    select(p);
    setView({});
    links({});
    suggest({});
    write("");
    choose(undefined);
    say("");
    setTab(next);
  }
  async function run(
    op: string,
    data?: unknown,
    done?: (r: Result) => void,
    quiet = false,
  ) {
    if (pending.current) return;
    if (!quiet) {
      pending.current = true;
      setBusy(true);
      say("");
    }
    const g = quiet ? generation.current : ++generation.current;
    try {
      const response = await fetch("/api/member", {
        method: "POST",
        ...(data instanceof FormData
          ? { body: data }
          : {
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({ op, data }),
            }),
      });
      const r: Result = await response.json();
      if (g !== generation.current) return;
      if (r.gone) {
        go("Inbox");
        say("This connection is unavailable.");
        return;
      }
      if (!response.ok && response.status !== 429) throw Error();
      if (r.error || !response.ok) {
        if (op === "like" || op === "pass") setView(view);
        say(r.error || "Please wait before trying again.");
        return;
      }
      if (!quiet) {
        pending.current = false;
        setBusy(false);
      }
      done?.(r);
    } catch {
      if (g === generation.current) {
        go("Paused");
        say(
          "We couldn’t safely refresh this page. Please try again in a moment.",
        );
      }
    } finally {
      if (!quiet && g === generation.current) {
        pending.current = false;
        setBusy(false);
      }
    }
  }
  const target = person?.id;
  useEffect(() => {
    const refresh = () => {
      if (tab === "Chat")
        void run(
          "chat",
          { target },
          (r) => {
            setView(r);
            if (!r.call && room.current) {
              leave();
              say("Call ended. Report anything concerning under Safety.");
            }
          },
          true,
        );
      else if (tab === "Inbox") void run("inbox", undefined, setView, true);
      else if (tab === "Discover") void run("browse", filters, setView, true);
    };
    void run("settings", undefined, setPrefs, true);
    refresh();
    let stream: EventSource | undefined;
    if (!simulated) {
      stream = new EventSource("/api/events");
      stream.onmessage = refresh;
    }
    const timer = setInterval(refresh, tab === "Chat" ? 5000 : 20000);
    return () => {
      clearInterval(timer);
      stream?.close();
      generation.current++;
      leave();
    };
  }, [tab, target, filters]);
  function safety(p: Profile) {
    return (
      <details>
        <summary>Safety</summary>
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void run(
              "report",
              {
                target: p.id,
                reason: new FormData(e.currentTarget).get("reason"),
              },
              () => {
                go("Inbox");
                say("Report received. This connection has been removed.");
              },
            );
          }}
        >
          <select aria-label="Report reason" name="reason">
            {[
              "Harassment",
              "Impersonation",
              "Underage",
              "Scam",
              "Unsafe image",
              "Other",
            ].map((s) => (
              <option key={s}>{s}</option>
            ))}
          </select>
          <button>Report and remove</button>
        </form>
        <button
          onClick={() => run("block", { target: p.id }, () => go("Inbox"))}
        >
          Block
        </button>
        {p.matched && (
          <button
            onClick={() => run("unmatch", { target: p.id }, () => go("Inbox"))}
          >
            Unmatch
          </button>
        )}
      </details>
    );
  }
  function decide(p: Profile, op: string) {
    setView({ ...view, cards: view.cards?.slice(1) });
    void run(op, { target: p.id }, (r) => {
      if (r.matched) go("It’s a match!", { ...p, matched: true });
    });
  }
  function send(payload: object) {
    void run(
      "chat",
      { target, clientId: crypto.randomUUID(), ...payload },
      (r) => {
        setView(r);
        write("");
        choose(undefined);
        suggest({});
      },
    );
  }
  function photo(file?: File) {
    const form = new FormData();
    form.set("purpose", "chat");
    if (file) form.set("photo", file);
    else form.set("demo", "illustration");
    form.set("x", ".5");
    form.set("y", ".5");
    form.set("zoom", "0");
    void run("upload", form, (r) => {
      if (r.id) send({ image: r.id });
      else say("Image awaiting approval.");
    });
  }
  async function voice() {
    if (mic.current) {
      mic.current.stop();
      return;
    }
    const g = generation.current;
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      if (g !== generation.current) {
        stream.getTracks().forEach((t) => t.stop());
        return;
      }
      const rec = new MediaRecorder(stream, { audioBitsPerSecond: 48000 });
      mic.current = rec;
      record(true);
      let blob: Blob;
      rec.ondataavailable = (e) => {
        blob = e.data;
      };
      rec.onstop = () => {
        record(false);
        mic.current = null;
        stream.getTracks().forEach((t) => t.stop());
        const reader = new FileReader();
        reader.onload = () => {
          if (g === generation.current) send({ voice: reader.result });
        };
        reader.readAsDataURL(blob);
      };
      rec.start();
      setTimeout(() => {
        if (rec.state === "recording") rec.stop();
      }, 20000);
    } catch {
      leave();
      say("Microphone unavailable.");
    }
  }
  function call(action: string) {
    void run("call", { target, action }, async (r) => {
      if (action === "end") {
        leave();
        say("Call ended. Did anything feel unsafe? Open Safety to report.");
        setView((old) => ({ ...old, call: undefined }));
        return;
      }
      if (!r.token || !r.url) {
        setView((old) => ({ ...old, call: { state: "ringing", mine: true } }));
        return;
      }
      const g = generation.current;
      try {
        const { Room, RoomEvent } = await import("livekit-client");
        if (g !== generation.current) return;
        const live = new Room();
        room.current = live;
        show(true);
        live
          .on(RoomEvent.TrackSubscribed, (t) =>
            stage.current?.append(t.attach()),
          )
          .on(RoomEvent.LocalTrackPublished, (p) => {
            if (p.videoTrack) stage.current?.append(p.videoTrack.attach());
          });
        await live.connect(r.url, r.token);
        if (room.current !== live) {
          await live.disconnect();
          return;
        }
        await live.localParticipant.enableCameraAndMicrophone();
      } catch {
        leave();
        say("Couldn’t connect. Check camera and microphone permissions.");
      }
    });
  }
  const p = view.cards?.[0];
  return (
    <>
      <a href="/account">Membership &amp; incoming likes</a>
      <div className="row tabs">
        {["Discover", "Inbox", "Settings"].map((t) => (
          <button key={t} aria-pressed={t === tab} onClick={() => go(t)}>
            {t}
          </button>
        ))}
      </div>
      <h1>{tab === "Chat" ? person?.name : tab}</h1>
      {note && <p role="status">{note}</p>}
      <fieldset disabled={busy}>
        {tab === "Discover" && (
          <>
            <details>
              <summary>Filter profiles</summary>
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  const f = new FormData(e.currentTarget);
                  const selected = f.getAll("denomination").filter(Boolean);
                  if (selected.length > 1) f.delete("denomination");
                  filter({
                    ...(selected.length > 1 ? { denominations: selected } : {}),
                    ...Object.fromEntries(
                      [...f]
                        .filter(([, v]) => v)
                        .map(([k, v]) => [
                          k,
                          ["min", "max", "distance"].includes(k)
                            ? Number(v)
                            : v,
                        ]),
                    ),
                  });
                  setView({});
                }}
              >
                {Object.entries({
                  min: "Minimum age",
                  max: "Maximum age",
                  distance: "Within km",
                }).map(([k, label]) => (
                  <label key={k}>
                    {label}
                    {k === "distance" && !prefs.features?.advanced ? (
                      <select name={k} defaultValue="300">
                        {[10, 25, 50, 100, 300].map((n) => (
                          <option key={n}>{n}</option>
                        ))}
                      </select>
                    ) : (
                      <input
                        name={k}
                        type="number"
                        min={k === "distance" ? 1 : 18}
                        max={k === "distance" ? 300 : 119}
                      />
                    )}
                  </label>
                ))}
                {Object.entries({
                  gender: genders,
                  denomination: denominations,
                  intent: intents,
                }).map(([k, values]) => (
                  <label key={k}>
                    {k}
                    <select
                      name={k}
                      multiple={
                        k === "denomination" && !!prefs.features?.advanced
                      }
                    >
                      <option value="">Any</option>
                      {values.map((v) => (
                        <option key={v}>{v}</option>
                      ))}
                    </select>
                  </label>
                ))}
                <button>Apply filters</button>
              </form>
            </details>
            {p ? (
              <article key={p.id}>
                <div
                  className="profileStrip"
                  role="region"
                  aria-label={p.name + " profile photos"}
                  tabIndex={0}
                >
                  {p.photos.map((i) => (
                    <PrivateImage
                      key={i}
                      alt={p.name + " profile photo"}
                      url={p.photoLinks[i]}
                    />
                  ))}
                </div>
                <h2>
                  {p.name}, {p.age}
                </h2>
                <span>
                  {p.city} · {Math.round(p.km)} km · {p.denomination}
                </span>
                <span className="hint">{p.badges.join(" · ")}</span>
                <div className="fit">
                  <div className="row">
                    <strong>Compatibility</strong>
                    <b>{p.score} / 100</b>
                  </div>
                  <meter min={0} max={100} value={p.score} />
                  <a href="/community#compatibility">How we compare profiles</a>
                </div>
                <ul className="goals">
                  {p.intents.map((goal) => (
                    <li key={goal}>{goal}</li>
                  ))}
                </ul>
                <p>{p.interests.join(" · ")}</p>
                {p.prompts.map((x) => (
                  <div key={x.question}>
                    <strong>{x.question}</strong>
                    <p>{x.answer}</p>
                  </div>
                ))}
                <div className="row">
                  <button onClick={() => decide(p, "pass")}>Pass</button>
                  <button onClick={() => decide(p, "like")}>♡ Like</button>
                </div>
                {prefs.features?.requests && (
                  <form
                    onSubmit={(e) => {
                      e.preventDefault();
                      void run(
                        "request",
                        {
                          target: p.id,
                          message: new FormData(e.currentTarget).get("body"),
                        },
                        () => say("Request sent."),
                      );
                    }}
                  >
                    <input
                      required
                      aria-label="Message request"
                      name="body"
                      placeholder="Introduce yourself"
                    />
                    <button>Send request</button>
                  </form>
                )}
                {safety(p)}
              </article>
            ) : view.cursor ? (
              <button
                onClick={() =>
                  run("browse", { ...filters, cursor: view.cursor }, setView)
                }
              >
                More profiles
              </button>
            ) : (
              <p>{view.cards ? "You’re caught up." : "Finding profiles…"}</p>
            )}
            {prefs.paid && (
              <button
                onClick={() =>
                  run("rewind", undefined, () => filter({ ...filters }))
                }
              >
                Rewind last pass
              </button>
            )}
          </>
        )}
        {tab === "It’s a match!" && (
          <>
            <p>You and {person?.name} both liked each other.</p>
            <button onClick={() => go("Chat", person)}>Say hello</button>
          </>
        )}
        {tab === "Inbox" && (
          <>
            {view.notifications?.map((n, i) => (
              <small key={i}>
                New {n.type} · {new Date(n.time).toLocaleString()}
              </small>
            ))}
            {view.cards?.length === 0 && (
              <p>Your matches and requests will appear here.</p>
            )}
            {view.cards?.map((c) => (
              <article key={c.id}>
                <h2>{c.name}</h2>
                {c.matched ? (
                  <button onClick={() => go("Chat", c)}>
                    Chat {c.unread || ""}
                  </button>
                ) : (
                  <>
                    <p>{c.request}</p>
                    <button
                      onClick={() =>
                        run("acceptRequest", { target: c.id }, () =>
                          go("Chat", { ...c, matched: true }),
                        )
                      }
                    >
                      Accept
                    </button>
                    <button
                      onClick={() =>
                        run("declineRequest", { target: c.id }, () =>
                          run("inbox", undefined, setView),
                        )
                      }
                    >
                      Decline
                    </button>
                  </>
                )}
                {safety(c)}
              </article>
            ))}
          </>
        )}
        {tab === "Settings" && (
          <>
            {Object.entries(prefs.settings ?? {}).map(([k, v]) => (
              <label key={k}>
                <input
                  type="checkbox"
                  checked={v}
                  onChange={() =>
                    run("settings", { ...prefs.settings, [k]: !v }, setPrefs)
                  }
                />
                {k === "receipts"
                  ? "Allow read receipts (view with Premium)"
                  : k}
              </label>
            ))}
            <p>External delivery is disabled in the test environment.</p>
          </>
        )}
        {tab === "Chat" && person && (
          <>
            <div className="thread" aria-live="polite">
              {view.messages?.map((m) => (
                <div key={m.id} className={m.mine ? "mine" : ""}>
                  {m.text}
                  {m.image && (
                    <PrivateImage alt="Shared photo" url={m.imageUrl} />
                  )}
                  {m.voice && (
                    <audio controls aria-label="Voice note" src={m.voice} />
                  )}
                  {m.read && <small> · Read</small>}
                </div>
              ))}
            </div>
            {view.typing && <small>Typing…</small>}
            <button onClick={() => run("openers", { target }, suggest)}>
              Suggest an opener
            </button>
            {ideas.source}
            {ideas.openers?.map((v, i) => (
              <button
                key={i}
                onClick={() => {
                  write(v);
                  choose(i);
                }}
              >
                {v}
              </button>
            ))}
            <form
              onSubmit={(e) => {
                e.preventDefault();
                send({ message: draft, opener: choice });
              }}
            >
              <input
                required
                aria-label="Message"
                placeholder="Write a message"
                value={draft}
                onChange={(e) => {
                  write(e.target.value);
                  if (Date.now() - last.current > 3000) {
                    last.current = Date.now();
                    void run("typing", { target }, undefined, true);
                  }
                }}
              />
              <button>Send</button>
            </form>
            <label>
              Send a photo
              <input
                type="file"
                accept="image/*"
                onChange={(e) => {
                  if (e.target.files?.[0]) photo(e.target.files[0]);
                }}
              />
            </label>
            {simulated && (
              <button onClick={() => photo()}>Send sample image</button>
            )}
            <button onClick={voice}>
              {recording ? "Stop and send" : "Record and send up to 20 seconds"}
            </button>
            <p>
              Video is never recorded by the app. Keep personal details private
              and leave at any time.
            </p>
            <div className="stage" ref={stage} />
            {!view.call ? (
              <button disabled={!verified} onClick={() => call("invite")}>
                Invite to video {verified ? "" : "· badge required"}
              </button>
            ) : (
              <>
                {!video &&
                  (view.call.state === "active" ? (
                    <button onClick={() => call("join")}>Join video</button>
                  ) : view.call.mine ? (
                    <p>Waiting for consent…</p>
                  ) : (
                    <button onClick={() => call("accept")}>Accept video</button>
                  ))}
                <button onClick={() => call("end")}>End call</button>
              </>
            )}
            {verified && (
              <details>
                <summary>Share Date</summary>
                <p>
                  Share your match’s name and photo, time and place with up to
                  three trusted contacts. Links expire 12 hours after the date
                  or after 72 hours, whichever comes first.
                </p>
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    const f = new FormData(e.currentTarget);
                    void run(
                      "share",
                      {
                        contacts: String(f.get("contacts"))
                          .split(",")
                          .map((v) => v.trim()),
                        time: new Date(String(f.get("time"))).toISOString(),
                        venue: f.get("venue"),
                        target,
                      },
                      links,
                    );
                  }}
                >
                  <input
                    aria-label="Trusted contacts"
                    name="contacts"
                    required
                    placeholder="Email or +phone, comma separated"
                  />
                  <input
                    aria-label="Planned date and time"
                    type="datetime-local"
                    required
                    name="time"
                  />
                  <input
                    aria-label="Meeting place"
                    name="venue"
                    required
                    placeholder="Meeting place"
                  />
                  <button>Create private links</button>
                </form>
                {share.links?.map((l) => (
                  <p key={l.id}>
                    <a href={l.href}>Compose for {l.contact}</a> ·{" "}
                    <a href={l.url}>Preview link</a>
                  </p>
                ))}
                <button
                  onClick={() =>
                    run("revoke", { target }, () => {
                      links({});
                      say("Links revoked.");
                    })
                  }
                >
                  Revoke all links
                </button>
              </details>
            )}
            {safety(person)}
          </>
        )}
      </fieldset>
    </>
  );
}
